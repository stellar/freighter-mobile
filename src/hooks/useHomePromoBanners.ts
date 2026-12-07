import {
  isPromoBannerDismissed,
  usePromoBannerDismissalStore,
} from "ducks/promoBannerDismissal";
import { PromoBanner } from "helpers/promoBanner";
import { usePromoBanners } from "hooks/usePromoBanners";
import { useCallback, useEffect, useMemo } from "react";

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
      dismissBanner(banner.id);
    },
    [dismissBanner],
  );

  return { banners, dismiss };
};
