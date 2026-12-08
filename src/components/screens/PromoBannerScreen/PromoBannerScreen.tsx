import { useIsFocused } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  ShowcasePageView,
  ShowcaseScrollInfo,
} from "components/promoBanner/ShowcasePageView";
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
import {
  trackPromoBannerCtaTapped,
  trackPromoBannerOpened,
  trackPromoBannerPageClosed,
} from "services/analytics/promoBanner";

/**
 * How far down the page the bottom of the window has reached, 0 to 100. A
 * page that fits the window is fully seen without scrolling.
 */
export const getScrollPct = ({
  offsetY,
  contentHeight,
  viewportHeight,
}: ShowcaseScrollInfo): number => {
  if (contentHeight <= 0) {
    return 0;
  }

  return Math.min(
    100,
    Math.max(0, ((offsetY + viewportHeight) / contentHeight) * 100),
  );
};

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

  // The page's engagement events. One visit is the time the page is the
  // screen in front. `opened` is sent when it appears and `page_closed`
  // when the user leaves it, by any route: the ✕, the back gesture, the
  // page closing itself, or a wallet screen opening over it. Coming back
  // from that screen is another visit.
  //
  // A visit needs the live banner. The page stays drawn from the last one
  // while it closes after its flag went away, and that is not a visit.
  const hasLivePage = !!liveBanner?.page;
  const scrollPct = useRef(0);
  const maxScrollPct = useRef(0);
  useEffect(() => {
    if (!hasLivePage || !isFocused) {
      return undefined;
    }
    const openedAt = Date.now();
    // A visit starts where the page is scrolled to, which on a return is
    // where it was left.
    maxScrollPct.current = scrollPct.current;
    trackPromoBannerOpened(bannerId);

    return () => {
      trackPromoBannerPageClosed({
        bannerId,
        maxScrollPct: maxScrollPct.current,
        durationMs: Date.now() - openedAt,
      });
    };
  }, [bannerId, hasLivePage, isFocused]);

  const handleScrollInfo = useCallback((info: ShowcaseScrollInfo) => {
    scrollPct.current = getScrollPct(info);
    maxScrollPct.current = Math.max(maxScrollPct.current, scrollPct.current);
  }, []);

  const handleClose = useCallback(() => navigation.goBack(), [navigation]);
  const runBannerAction = useBannerActionRunner();
  const handleAction = useCallback(
    (action: BannerAction, ctaId: string) => {
      // Only a tap that did something counts. The runner drops a second
      // press, and an action whose screen stopped being available after
      // the button was drawn.
      if (runBannerAction(action, { bannerId, ctaId })) {
        trackPromoBannerCtaTapped({ bannerId, ctaId, action });
      }
    },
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
          onScrollInfo={handleScrollInfo}
          entranceDelayMs={PROMO_BANNER_PAGE_FADE_MS}
        />
      );
  }
};
