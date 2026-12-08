import { useIsFocused } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ShowcasePageView } from "components/promoBanner/ShowcasePageView";
import {
  PROMO_BANNER_PAGE_CLOSE_FADE_MS,
  PROMO_BANNER_PAGE_FADE_MS,
} from "components/promoBanner/useHeroEntrance";
import { ROOT_NAVIGATOR_ROUTES, RootStackParamList } from "config/routes";
import { BannerAction } from "helpers/promoBanner";
import { useBannerActionAvailability } from "hooks/useBannerActionAvailability";
import { useBannerActionRunner } from "hooks/useBannerActionRunner";
import { usePromoBanners } from "hooks/usePromoBanners";
import React, { useCallback, useEffect, useRef } from "react";

type PromoBannerScreenProps = NativeStackScreenProps<
  RootStackParamList,
  typeof ROOT_NAVIGATOR_ROUTES.PROMO_BANNER_SCREEN
>;

/**
 * A remote banner's expanded page, opened from its Home card. The route
 * carries only the banner's id, and the page draws the layout its payload
 * names. If the banner is gone, for example because its flag was switched
 * off while the page was open, the page closes.
 */
export const PromoBannerScreen: React.FC<PromoBannerScreenProps> = ({
  navigation,
  route,
}) => {
  const { bannerId } = route.params;
  const banners = usePromoBanners();
  const liveBanner = banners.find((item) => item.id === bannerId);
  // Keeps the page drawn while it closes after its banner went away.
  const lastBanner = useRef(liveBanner);
  if (liveBanner) {
    lastBanner.current = liveBanner;
  }
  const banner = liveBanner ?? lastBanner.current;
  const isGone = !liveBanner?.page;

  // goBack closes the screen in front, so the page only closes itself while
  // it is that screen. Under another screen it waits until it is back.
  const isFocused = useIsFocused();
  useEffect(() => {
    if (isGone && isFocused && navigation.canGoBack()) {
      navigation.goBack();
    }
  }, [isGone, isFocused, navigation]);

  // The route has one fade length for both directions. Once the page is in,
  // it is switched to the shorter one for the way out.
  useEffect(
    () =>
      navigation.addListener("transitionEnd", (event) => {
        if (!event.data.closing) {
          navigation.setOptions({
            animationDuration: PROMO_BANNER_PAGE_CLOSE_FADE_MS,
          });
        }
      }),
    [navigation],
  );

  const handleClose = useCallback(() => navigation.goBack(), [navigation]);
  const runBannerAction = useBannerActionRunner();
  const handleAction = useCallback(
    (action: BannerAction, ctaId: string) =>
      runBannerAction(action, { bannerId, ctaId }),
    [runBannerAction, bannerId],
  );

  const getActionAvailability = useBannerActionAvailability();

  if (!banner?.page) {
    return null;
  }

  // `showcase` is the only layout in schema version 1. A new layout is a
  // new case here.
  switch (banner.page.type) {
    case "showcase":
    default:
      return (
        <ShowcasePageView
          banner={banner}
          page={banner.page}
          onClose={handleClose}
          onAction={handleAction}
          getActionAvailability={getActionAvailability}
          entranceDelayMs={PROMO_BANNER_PAGE_FADE_MS}
        />
      );
  }
};
