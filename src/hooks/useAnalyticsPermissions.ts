import { MIN_IOS_VERSION_FOR_ATT_REQUEST } from "config/constants";
import { logger } from "config/logger";
import { AUTH_STATUS } from "config/types";
import { useAnalyticsStore } from "ducks/analytics";
import { useAuthenticationStore } from "ducks/auth";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { isE2ETest } from "helpers/isEnv";
import useDebounce from "hooks/useDebounce";
import { useEffect, useRef, useCallback, useState } from "react";
import { Platform, AppState, AppStateStatus } from "react-native";
import {
  PERMISSIONS,
  RESULTS,
  check,
  request,
  openSettings,
} from "react-native-permissions";
import { analytics } from "services/analytics";
import { initAnalytics } from "services/analytics/core";
import { reconcileAnalyticsUserId } from "services/analytics/reconcileUserId";

interface UseAnalyticsPermissionsParams {
  previousState?: AppStateStatus | "none";
}

interface UseAnalyticsPermissionsReturn {
  isTrackingEnabled: boolean;
  isAttRequested: boolean;
  handleAnalyticsToggle: () => Promise<void>;
  syncTrackingPermission: () => void;
  isPermissionLoading: boolean;
  showPermissionModal: boolean;
  setShowPermissionModal: (visible: boolean) => void;
  handleOpenSettings: () => Promise<void>;
  permissionAction: "enable" | "disable";
}

type PermissionAction = "enable" | "disable";

const SYNC_DEBOUNCE_DELAY = 100;

const shouldMarkAttAsRequested = (result: string): boolean =>
  result === RESULTS.GRANTED ||
  result === RESULTS.DENIED ||
  result === RESULTS.BLOCKED;

const isAttSupported = (): boolean =>
  Platform.OS === "ios" &&
  parseFloat(Platform.Version) >= MIN_IOS_VERSION_FOR_ATT_REQUEST;

/**
 * Custom hook for managing analytics tracking permissions across platforms.
 *
 * Handles App Tracking Transparency (ATT) on iOS 14.5 and higher using device settings.
 * and store settings for android and older iOS versions.
 *
 * NOTE: we currently uses iOS 15 as the minimum version for our app
 * But we should keep the fallback for lower versions nontheless
 *
 * @param params - Configuration parameters
 * @param params.previousState - Previous app state for analytics tracking
 * @returns Object containing permission state and management functions
 *
 * @example
 * ```typescript
 * const {
 *   isTrackingEnabled,
 *   handleAnalyticsToggle,
 *   isPermissionLoading
 * } = useAnalyticsPermissions({ previousState: 'background' });
 * ```
 */
export const useAnalyticsPermissions = ({
  previousState,
}: UseAnalyticsPermissionsParams = {}): UseAnalyticsPermissionsReturn => {
  const isAttRequested = useAnalyticsStore((state) => state.attRequested);
  const isEnabled = useAnalyticsStore((state) => state.isEnabled);
  const authStatus = useAuthenticationStore((state) => state.authStatus);

  const [isPermissionLoading, setIsPermissionLoading] = useState(false);
  const [showPermissionModal, setShowPermissionModal] = useState(false);
  const [permissionAction, setPermissionAction] =
    useState<PermissionAction>("enable");

  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const isInitialLaunchRef = useRef(true);

  /**
   * Checks current tracking permission status and updates analytics state.
   *
   * For ATT platforms: Queries device settings and sets analytics state accordingly.
   * For non-ATT platforms: Returns GRANTED (no device permissions to check).
   *
   * @returns Promise resolving to permission status
   */
  const checkTrackingPermission = useCallback(async (): Promise<string> => {
    setIsPermissionLoading(true);

    try {
      if (!isAttSupported()) {
        return RESULTS.GRANTED;
      }

      // E2E: Skip native ATT check; we don't use analytics in E2E and avoid unnecessary permission API calls.
      if (isE2ETest) {
        analytics.setAnalyticsEnabled(false);
        setIsPermissionLoading(false);
        return RESULTS.DENIED;
      }

      const result = await check(PERMISSIONS.IOS.APP_TRACKING_TRANSPARENCY);
      const shouldEnableAnalytics = result === RESULTS.GRANTED;

      analytics.setAnalyticsEnabled(shouldEnableAnalytics);

      return result;
    } catch (error) {
      logger.error(
        "Analytics",
        "Error checking app tracking transparency",
        error,
      );

      analytics.setAnalyticsEnabled(false);

      return RESULTS.UNAVAILABLE;
    } finally {
      setIsPermissionLoading(false);
    }
  }, []);

  /**
   * Requests tracking permission from the user (one-time operation).
   *
   * ATT platforms: Shows system permission dialog and verifies result.
   * Non-ATT platforms: Returns GRANTED immediately.
   *
   * @returns Promise resolving to permission status
   */
  const requestTrackingPermission = useCallback(async (): Promise<string> => {
    setIsPermissionLoading(true);

    // E2E: Skip ATT prompt entirely; we don't use analytics in E2E and the system dialog causes long delays in automated runs.
    if (isE2ETest) {
      analytics.setAttRequested(true);
      setIsPermissionLoading(false);
      return RESULTS.DENIED;
    }

    if (isAttRequested) {
      try {
        return await checkTrackingPermission();
      } finally {
        setIsPermissionLoading(false);
      }
    }

    if (!isAttSupported()) {
      try {
        return RESULTS.GRANTED;
      } finally {
        setIsPermissionLoading(false);
      }
    }

    try {
      const result = await request(PERMISSIONS.IOS.APP_TRACKING_TRANSPARENCY);

      if (shouldMarkAttAsRequested(result)) {
        analytics.setAttRequested(true);
      }

      return await checkTrackingPermission();
    } catch (error) {
      logger.error(
        "Analytics",
        "Error requesting app tracking transparency",
        error,
      );

      return RESULTS.UNAVAILABLE;
    } finally {
      setIsPermissionLoading(false);
    }
  }, [isAttRequested, checkTrackingPermission]);

  /**
   * Opens device settings for permission management.
   */
  const handleOpenSettings = useCallback(async (): Promise<void> => {
    try {
      await openSettings();
    } catch (error) {
      logger.error("Analytics", "Error opening device settings", error);
    }
  }, []);

  /**
   * Handles analytics toggle with platform-specific behavior.
   *
   * ATT platforms: Shows guidance modal for device settings navigation.
   * Non-ATT platforms: Toggles analytics state directly.
   */
  const handleAnalyticsToggle = useCallback(async (): Promise<void> => {
    setIsPermissionLoading(true);

    try {
      if (!isAttSupported()) {
        const newAnalyticsState = !isEnabled;

        analytics.setAnalyticsEnabled(newAnalyticsState);

        return;
      }

      if (isEnabled) {
        setPermissionAction("disable");
        setShowPermissionModal(true);

        return;
      }

      const currentStatus = await checkTrackingPermission();

      if (currentStatus === RESULTS.GRANTED) {
        return;
      }

      if (currentStatus === RESULTS.BLOCKED) {
        setPermissionAction("enable");
        setShowPermissionModal(true);

        return;
      }

      if (currentStatus === RESULTS.UNAVAILABLE) {
        return;
      }

      if (!isAttRequested) {
        const requestResult = await requestTrackingPermission();

        if (requestResult === RESULTS.BLOCKED) {
          setPermissionAction("enable");
          setShowPermissionModal(true);
        }

        return;
      }

      setPermissionAction("enable");
      setShowPermissionModal(true);
    } catch (error) {
      logger.error("Analytics", "Error in handleAnalyticsToggle", error);
    } finally {
      setIsPermissionLoading(false);
    }
  }, [
    isEnabled,
    isAttRequested,
    checkTrackingPermission,
    requestTrackingPermission,
  ]);

  /**
   * Synchronizes permission state with device settings (ATT platforms only).
   */
  const performSync = useCallback(async (): Promise<void> => {
    if (!isAttSupported()) {
      return;
    }

    try {
      await checkTrackingPermission();
    } catch (error) {
      logger.error("Analytics", "Error syncing tracking permission", error);
    }
  }, [checkTrackingPermission]);

  const syncTrackingPermission = useDebounce(() => {
    performSync();
  }, SYNC_DEBOUNCE_DELAY);

  // Initialize analytics and set up app state monitoring
  useEffect(() => {
    const initializeAnalytics = async (): Promise<void> => {
      // E2E: Don't request ATT on launch; the prompt is skipped in requestTrackingPermission when isE2ETest.
      if (isAttSupported() && !isAttRequested && !isE2ETest) {
        await requestTrackingPermission();
      } else if (isAttSupported()) {
        await checkTrackingPermission();
      }

      initAnalytics();

      await analytics.identifyUser();

      // Only track app-opened once the app is fully initialized (network + auth
      // status loaded). RootNavigator passes `undefined` while initializing and
      // a real value ("none") once ready, so this prevents a spurious event
      // with the wrong network context.
      if (previousState !== undefined) {
        analytics.trackAppOpened({ previousState });
      }

      // Initialize feature flags after analytics is ready
      useRemoteConfigStore.getState().initFetchFeatureFlagsPoll();
    };

    const handleAppStateChange = (nextAppState: AppStateStatus): void => {
      const prevState = appStateRef.current;

      if (nextAppState === "active" && !isInitialLaunchRef.current) {
        analytics.trackAppOpened({ previousState: prevState });

        if (isAttSupported()) {
          syncTrackingPermission();
        }
      }

      appStateRef.current = nextAppState;
      isInitialLaunchRef.current = false;
    };

    initializeAnalytics();

    const subscription = AppState.addEventListener(
      "change",
      handleAppStateChange,
    );

    return () => subscription.remove();
  }, [
    isAttRequested,
    previousState,
    requestTrackingPermission,
    checkTrackingPermission,
    syncTrackingPermission,
  ]);

  // Reconcile the analytics/Sentry identity when the session unlocks. The
  // initialize effect above runs once on mount, which on a cold start happens
  // while the wallet is still locked — the seed-derived auth id is only
  // derivable from an unlocked session. This host (RootNavigator) stays mounted
  // across the lock→unlock transition, so nothing else re-runs identification.
  // Once auth transitions to AUTHENTICATED the auth id becomes available;
  // reconcile so existing users migrate from their random id to the stable auth
  // id (and it reaches Sentry in-session). reconcileAnalyticsUserId is a no-op
  // once already migrated and never throws into this fire-and-forget caller.
  useEffect(() => {
    if (authStatus === AUTH_STATUS.AUTHENTICATED) {
      // Fire-and-forget: reconcileAnalyticsUserId never throws into callers.
      reconcileAnalyticsUserId();
    }
  }, [authStatus]);

  // Identify again when analytics turns on or off after launch (the Android
  // settings toggle, or ATT consent changed on iOS). On, identifyUser sends
  // the wallet id: an onboarding that ran with analytics off left it unsent.
  // Off, identifyUser clears the Amplitude user id, so the Experiment client
  // does not send it. Only a change triggers this: the launch path above
  // already identifies once init has run.
  const wasEnabledRef = useRef(isEnabled);
  useEffect(() => {
    const wasEnabled = wasEnabledRef.current;
    wasEnabledRef.current = isEnabled;
    if (isEnabled !== wasEnabled) {
      // identifyUser never throws and bails until analytics is initialized.
      analytics.identifyUser();
    }
  }, [isEnabled]);

  return {
    isTrackingEnabled: isEnabled,
    isAttRequested,
    handleAnalyticsToggle,
    syncTrackingPermission,
    isPermissionLoading,
    showPermissionModal,
    setShowPermissionModal,
    handleOpenSettings,
    permissionAction,
  };
};
