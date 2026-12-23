import { logger } from "config/logger";
import { PROMO_BANNER_IMAGE_HOSTS } from "config/promoBanner";
import { useNetworkStore } from "ducks/networkInfo";
import { isAndroid } from "helpers/device";
import { isDev } from "helpers/isEnv";
import {
  ON_VARIANT_VALUES,
  PromoBannerState,
  readPromoBannerFlags,
} from "helpers/promoBannerFlags";
import { syncBannerTranslations } from "helpers/promoBannerText";
import { getBundleId, getVersion } from "react-native-device-info";
import { ANALYTICS_CONFIG } from "services/analytics/constants";
import { getExperimentClient } from "services/analytics/core";
import { reportRejectedPromoBanners } from "services/promoBannerReports";
import { create } from "zustand";

// Section refs (§N) below are to the token-price-graphs design doc:
// wallet-eng-monorepo/design-docs/token-price-graphs/token-price-graphs-design.md

const ONE_HOUR_IN_MS = 60 * 60 * 1000;

// Feature flags configuration arrays
const BOOLEAN_FLAGS = [
  "swap_enabled",
  "discover_enabled",
  "onramp_enabled",
  // Token price chart + stats on TokenDetailsScreen: the §11 kill switch.
  // Defaults ON in every build, like the extension's flag of the same name.
  "use_token_price_history",
  "use_balances_v2",
  // Earn's Home entry point. OFF in production until Amplitude turns it on.
  "earn_deposit",
  // Home's Positions tab, the extension's flag of the same name. OFF in
  // production until Amplitude turns it on.
  "positions_enabled",
] as const;

const VERSION_FLAGS = ["required_app_version", "latest_app_version"] as const;

const COMPLEX_FLAGS = [
  "app_update_banner_text",
  "maintenance_banner",
  "maintenance_screen",
] as const;

// Derive types from the flag arrays
type BooleanFeatureFlags = {
  [K in (typeof BOOLEAN_FLAGS)[number]]: boolean;
};

type StringFeatureFlags = {
  [K in (typeof VERSION_FLAGS)[number]]: string;
};

type ComplexFeatureFlags = {
  [K in (typeof COMPLEX_FLAGS)[number]]: {
    enabled: boolean;
    payload: Record<string, unknown> | undefined;
  };
};

// Combined feature flags type
type FeatureFlags = BooleanFeatureFlags &
  StringFeatureFlags &
  ComplexFeatureFlags;

interface RemoteConfigState extends FeatureFlags, PromoBannerState {
  // State
  isInitialized: boolean;
  // Actions
  fetchFeatureFlags: () => Promise<void>;
  initFetchFeatureFlagsPoll: () => void;
  setInitialized: (initialized: boolean) => void;
}

// Get current app version for default values
const currentAppVersion = getVersion();

// In any dev context (the dev app — local Metro, CI previews, TestFlight dev, e2e —
// or a debug build) Amplitude keys are not configured so feature flags can't be
// fetched — default all features to enabled. isE2ETest is subsumed by isDev.
const INITIAL_REMOTE_CONFIG_STATE =
  isDev || __DEV__
    ? {
        swap_enabled: true,
        discover_enabled: true,
        onramp_enabled: true,
        use_token_price_history: true,
        // Defaults to v1 until the wallet-backend indexer is deployed for
        // every network; Amplitude flips this on to roll out v2 balances
        // without a release.
        use_balances_v2: false,
        // OFF until Amplitude turns Earn on, dev included, while the Blend
        // backend is not deployed to production.
        earn_deposit: false,
        // Positions too: it reads the same backend.
        positions_enabled: false,
        required_app_version: currentAppVersion,
        latest_app_version: currentAppVersion,
        app_update_banner_text: {
          enabled: false,
          payload: undefined,
        },
        maintenance_banner: {
          enabled: false,
          payload: undefined,
        },
        maintenance_screen: {
          enabled: false,
          payload: undefined,
        },
        isInitialized: false,
      }
    : {
        swap_enabled: isAndroid,
        discover_enabled: isAndroid,
        onramp_enabled: isAndroid,
        // ON, matching the extension: a kill switch, not launch choreography.
        // A release must not reach users before /token-price-history and
        // /token-stats are live, since `isInitialized` is also set on a
        // failed flag fetch and nothing else would hold the feature back.
        use_token_price_history: true,
        // Defaults to v1 until the wallet-backend indexer is deployed for
        // every network; Amplitude flips this on to roll out v2 balances
        // without a release.
        use_balances_v2: false,
        // OFF until Amplitude turns Earn on.
        earn_deposit: false,
        // OFF until Amplitude turns Positions on.
        positions_enabled: false,
        required_app_version: currentAppVersion,
        latest_app_version: currentAppVersion,
        app_update_banner_text: {
          enabled: false,
          payload: undefined,
        },
        maintenance_banner: {
          enabled: false,
          payload: undefined,
        },
        maintenance_screen: {
          enabled: false,
          payload: undefined,
        },
        isInitialized: false,
      };

const INITIAL_PROMO_BANNER_STATE: PromoBannerState = {
  promoBanners: [],
  rejectedPromoBanners: [],
};

let featureFlagsPollInterval: NodeJS.Timeout | null = null;
let isPollingStarted = false;

export const useRemoteConfigStore = create<RemoteConfigState>()((set, get) => ({
  ...INITIAL_REMOTE_CONFIG_STATE,
  ...INITIAL_PROMO_BANNER_STATE,

  fetchFeatureFlags: async () => {
    try {
      const experimentClient = getExperimentClient();

      if (!experimentClient) {
        logger.debug(
          "remoteConfig.fetchFeatureFlags",
          "Experiment client not initialized yet, skipping fetch",
        );
        // Mark as initialized even without experiment client to prevent infinite loading
        set({ isInitialized: true });
        return;
      }

      await experimentClient.fetch({
        user_properties: {
          // We need to explicitly pass the "Bundle Id" here to make sure the
          // correct flag values will be assigned regardless if (iOS) users
          // have ever enabled tracking permission or not.
          // Other common properties like "Platform" and "Version" appear to be
          // always forwarded regardless of tracking permission.
          [ANALYTICS_CONFIG.BUNDLE_ID_KEY]: getBundleId(),
        },
      });

      const updates: Partial<FeatureFlags> = {};

      const allVariants = experimentClient.all();

      Object.entries(allVariants).forEach(([key, variant]) => {
        if (variant?.value !== undefined) {
          // Handle boolean flags - direct value check
          if (BOOLEAN_FLAGS.includes(key as (typeof BOOLEAN_FLAGS)[number])) {
            const booleanKey = key as keyof BooleanFeatureFlags;
            (updates as BooleanFeatureFlags)[booleanKey] =
              ON_VARIANT_VALUES.includes(variant.value);
          }
          // Handle version flags - use value directly after parsing version strings
          else if (
            VERSION_FLAGS.includes(key as (typeof VERSION_FLAGS)[number])
          ) {
            const stringKey = key as keyof StringFeatureFlags;
            // Parse version strings from underscore format (1_6_23) to dot format (1.6.23)
            const parsedValue = variant.value.replace(/_/g, ".");
            (updates as StringFeatureFlags)[stringKey] = parsedValue;
          }
          // Handle complex flags - check enabled and use payload if enabled
          else if (
            COMPLEX_FLAGS.includes(key as (typeof COMPLEX_FLAGS)[number])
          ) {
            const complexKey = key as keyof ComplexFeatureFlags;
            const enabled = ON_VARIANT_VALUES.includes(variant.value);
            const flagValue = {
              enabled,
              payload: enabled ? variant.payload : undefined,
            };
            (updates as ComplexFeatureFlags)[complexKey] = flagValue;
          }
        }
      });

      if (Object.keys(updates).length > 0) {
        set(updates);
        logger.debug(
          "remoteConfig.fetchFeatureFlags",
          "Feature flags updated",
          updates,
        );
      }

      // Set on every successful fetch, so a banner whose flag was switched
      // off goes away. A failed fetch never reaches this line and keeps the
      // banners from the last good one.
      const bannerState = readPromoBannerFlags(
        allVariants,
        PROMO_BANNER_IMAGE_HOSTS,
      );
      // Before the banners reach the store, so a card never draws ahead of
      // its translations.
      syncBannerTranslations(bannerState.promoBanners);
      set(bannerState);
      try {
        reportRejectedPromoBanners(bannerState.rejectedPromoBanners);
      } catch (error) {
        // A failed report must not undo a good fetch.
        logger.warn(
          "remoteConfig.fetchFeatureFlags",
          "Failed to report rejected banners",
          error,
        );
      }

      // Mark as initialized after successful fetch
      set({ isInitialized: true });
    } catch (error) {
      // Feature flags are load-bearing for runtime behavior - we want
      // visibility on real SDK / backend / config failures - but the
      // poll runs hourly, so reporting every transient connectivity
      // loss as an error would generate exactly the noise pattern we
      // are trying to remove. Split: device offline → warn breadcrumb
      // (not actionable, self-resolves when connectivity returns); any
      // other failure → logger.error (real SDK / config / outage).
      const { isOffline } = useNetworkStore.getState();
      if (isOffline) {
        logger.warn(
          "remoteConfig.fetchFeatureFlags",
          "Failed to fetch feature flags (device offline)",
          error,
        );
      } else {
        logger.error(
          "remoteConfig.fetchFeatureFlags",
          "Failed to fetch feature flags",
          error,
        );
      }

      // Mark as initialized even on error to prevent infinite loading
      set({ isInitialized: true });
    }
  },

  initFetchFeatureFlagsPoll: () => {
    if (isPollingStarted) {
      return;
    }

    if (featureFlagsPollInterval) {
      clearInterval(featureFlagsPollInterval);
    }

    isPollingStarted = true;

    // Fetch immediately on start
    get().fetchFeatureFlags();

    featureFlagsPollInterval = setInterval(() => {
      get().fetchFeatureFlags();
    }, ONE_HOUR_IN_MS);
  },

  setInitialized: (initialized: boolean) => set({ isInitialized: initialized }),
}));
