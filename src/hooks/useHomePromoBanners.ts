import {
  isPromoBannerDismissed,
  usePromoBannerDismissalStore,
} from "ducks/promoBannerDismissal";
import { PromoBanner } from "helpers/promoBanner";
import { usePromoBanners } from "hooks/usePromoBanners";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, AppStateStatus } from "react-native";
import {
  resetPromoBannerViews,
  trackPromoBannerDismissed,
  trackPromoBannerViewed,
} from "services/analytics/promoBanner";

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
  // one, so it is the first of one.
  const reportViewed = useCallback(
    (banner: PromoBanner) =>
      trackPromoBannerViewed({
        bannerId: banner.id,
        position: 0,
        bannerCount: 1,
      }),
    [],
  );

  // Home asks for another look at the card when it may have come into view
  // without the slot knowing, as when Home's own scroll settles.
  const [viewCheckKey, setViewCheckKey] = useState(0);
  const recheckViewed = useCallback(
    () => setViewCheckKey((key) => key + 1),
    [],
  );

  // Coming back from the background is opening the app again, so the cards
  // on screen count as viewed again. A pause that never left the app, such
  // as the control center, is not.
  const lastAppState = useRef<AppStateStatus>(AppState.currentState);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active" && lastAppState.current === "background") {
        resetPromoBannerViews();
        recheckViewed();
      }
      lastAppState.current = nextState;
    });

    return () => subscription.remove();
  }, [recheckViewed]);

  return { banners, dismiss, reportViewed, viewCheckKey, recheckViewed };
};
