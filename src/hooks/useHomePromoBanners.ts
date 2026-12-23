import {
  isPromoBannerDismissed,
  usePromoBannerDismissalStore,
} from "ducks/promoBannerDismissal";
import {
  isPrivacyShieldVisible,
  onPrivacyShieldHidden,
} from "helpers/privacyShield";
import { PromoBanner } from "helpers/promoBanner";
import { usePromoBanners } from "hooks/usePromoBanners";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, AppStateStatus } from "react-native";
import {
  resetPromoBannerViews,
  trackPromoBannerDismissed,
  trackPromoBannerViewed,
} from "services/analytics/promoBanner";

// How long the app must be in the background for the return to count as
// opening it again.
export const PROMO_BANNER_REOPEN_MS = 30 * 1000;

/**
 * The banners Home shows: valid, on the active network and not dismissed,
 * highest priority first. Nothing shows until the stored dismissals have
 * been read, so a closed banner never flashes back.
 */
export const useHomePromoBanners = () => {
  const allBanners = usePromoBanners();
  const dismissedIds = usePromoBannerDismissalStore(
    (state) => state.dismissedIds,
  );
  const loadDismissedIds = usePromoBannerDismissalStore(
    (state) => state.loadDismissedIds,
  );
  const dismissBanner = usePromoBannerDismissalStore((state) => state.dismiss);

  useEffect(() => {
    loadDismissedIds();
  }, [loadDismissedIds]);

  const banners = useMemo(
    () =>
      allBanners.filter(
        (banner) => !isPromoBannerDismissed(dismissedIds, banner.id),
      ),
    [allBanners, dismissedIds],
  );

  const dismiss = useCallback(
    (banner: PromoBanner) => {
      // The card goes at once. The event waits for the dismissal to be
      // saved, so it is never sent for one that did not stick.
      dismissBanner(banner.id).then((isSaved) => {
        if (isSaved) {
          trackPromoBannerDismissed(banner.id);
        }
      });
    },
    [dismissBanner],
  );

  // `position` and `bannerCount` describe the cards in the slot. Home draws
  // one, so it is the first of one. Nothing is viewed under the privacy
  // shield; the cards are checked again when it lifts.
  const reportViewed = useCallback((banner: PromoBanner) => {
    if (isPrivacyShieldVisible()) {
      return;
    }
    trackPromoBannerViewed({
      bannerId: banner.id,
      position: 0,
      bannerCount: 1,
    });
  }, []);

  // Home asks for another look at the card when it may have come into view
  // without the slot knowing, as when Home's own scroll settles.
  const [viewCheckKey, setViewCheckKey] = useState(0);
  const recheckViewed = useCallback(
    () => setViewCheckKey((key) => key + 1),
    [],
  );

  // Coming back after PROMO_BANNER_REOPEN_MS in the background is opening the
  // app again, so the cards on screen count as viewed again. A shorter trip
  // is the same visit: Android reports the in-app browser and system dialogs
  // as the background. A pause that never left the app, such as the control
  // center, is not the background at all.
  //
  // The cards are checked when the privacy shield lifts, which is after the
  // lock decision, so a return that lands on the lock screen counts nothing
  // until the wallet is unlocked.
  const backgroundedAt = useRef<number | null>(null);
  useEffect(() => {
    const subscription = AppState.addEventListener(
      "change",
      (nextState: AppStateStatus) => {
        if (nextState === "background" && backgroundedAt.current === null) {
          backgroundedAt.current = Date.now();
        }
      },
    );
    const unsubscribeShield = onPrivacyShieldHidden(() => {
      const leftAt = backgroundedAt.current;
      backgroundedAt.current = null;
      if (leftAt !== null && Date.now() - leftAt >= PROMO_BANNER_REOPEN_MS) {
        resetPromoBannerViews();
      }
      recheckViewed();
    });

    return () => {
      subscription.remove();
      unsubscribeShield();
    };
  }, [recheckViewed]);

  return { banners, dismiss, reportViewed, viewCheckKey, recheckViewed };
};
