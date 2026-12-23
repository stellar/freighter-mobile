import { useAuthenticationStore } from "ducks/auth";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { PromoBanner } from "helpers/promoBanner";
import { selectPromoBannersForNetwork } from "helpers/promoBannerFlags";
import { useMemo } from "react";

/**
 * The valid remote banners for the active network, highest priority first.
 * Dismissed banners are still in the list.
 */
export const usePromoBanners = (): PromoBanner[] => {
  const network = useAuthenticationStore((state) => state.network);
  const promoBanners = useRemoteConfigStore((state) => state.promoBanners);

  return useMemo(
    () => selectPromoBannersForNetwork(promoBanners ?? [], network),
    [promoBanners, network],
  );
};
