import { AnalyticsEvent } from "config/analyticsConfig";
import {
  resetPromoBannerViews,
  trackPromoBannerCtaTapped,
  trackPromoBannerDismissed,
  trackPromoBannerOpened,
  trackPromoBannerPageClosed,
  trackPromoBannerViewed,
} from "services/analytics/promoBanner";

jest.mock("services/analytics/core", () => ({
  track: jest.fn(),
}));

const { track } = jest.requireMock("services/analytics/core");

describe("promo banner analytics", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetPromoBannerViews();
  });

  it("uses the event names the extension sends", () => {
    expect(AnalyticsEvent.PROMO_BANNER_VIEWED).toBe("promo_banner.viewed");
    expect(AnalyticsEvent.PROMO_BANNER_OPENED).toBe("promo_banner.opened");
    expect(AnalyticsEvent.PROMO_BANNER_CTA_TAPPED).toBe(
      "promo_banner.cta_tapped",
    );
    expect(AnalyticsEvent.PROMO_BANNER_DISMISSED).toBe(
      "promo_banner.dismissed",
    );
    expect(AnalyticsEvent.PROMO_BANNER_PAGE_CLOSED).toBe(
      "promo_banner.page_closed",
    );
  });

  it("reports a viewed card with its position and the banner count", () => {
    trackPromoBannerViewed({ bannerId: "ethena", position: 1, bannerCount: 3 });

    expect(track).toHaveBeenCalledWith("promo_banner.viewed", {
      banner_id: "ethena",
      position: 1,
      banner_count: 3,
    });
  });

  it("reports a card as viewed once per banner", () => {
    trackPromoBannerViewed({ bannerId: "ethena", position: 0, bannerCount: 2 });
    trackPromoBannerViewed({ bannerId: "ethena", position: 0, bannerCount: 2 });
    trackPromoBannerViewed({ bannerId: "earn", position: 1, bannerCount: 2 });

    expect(track).toHaveBeenCalledTimes(2);
    expect(track).toHaveBeenLastCalledWith(
      "promo_banner.viewed",
      expect.objectContaining({ banner_id: "earn" }),
    );
  });

  it("reports the page opening", () => {
    trackPromoBannerOpened("ethena");

    expect(track).toHaveBeenCalledWith("promo_banner.opened", {
      banner_id: "ethena",
    });
  });

  it("reports a link tap with the link's host and never its path", () => {
    trackPromoBannerCtaTapped({
      bannerId: "ethena",
      ctaId: "swap_usde",
      action: {
        type: "url",
        url: "https://www.sushi.com/stellar/swap?token0=abc",
      },
    });

    expect(track).toHaveBeenCalledWith("promo_banner.cta_tapped", {
      banner_id: "ethena",
      cta_id: "swap_usde",
      action_type: "url",
      destination: "www.sushi.com",
    });
  });

  it("reports a screen tap with the screen's name", () => {
    trackPromoBannerCtaTapped({
      bannerId: "ethena",
      ctaId: "card",
      action: { type: "screen", screen: "receive" },
    });

    expect(track).toHaveBeenCalledWith("promo_banner.cta_tapped", {
      banner_id: "ethena",
      cta_id: "card",
      action_type: "screen",
      destination: "receive",
    });
  });

  it("reports a dismissal", () => {
    trackPromoBannerDismissed("ethena");

    expect(track).toHaveBeenCalledWith("promo_banner.dismissed", {
      banner_id: "ethena",
    });
  });

  it("reports the page closing with whole numbers in range", () => {
    trackPromoBannerPageClosed({
      bannerId: "ethena",
      maxScrollPct: 62.6,
      durationMs: 5400.4,
    });
    trackPromoBannerPageClosed({
      bannerId: "ethena",
      maxScrollPct: 140,
      durationMs: -5,
    });

    expect(track).toHaveBeenNthCalledWith(1, "promo_banner.page_closed", {
      banner_id: "ethena",
      max_scroll_pct: 63,
      duration_ms: 5400,
    });
    expect(track).toHaveBeenNthCalledWith(2, "promo_banner.page_closed", {
      banner_id: "ethena",
      max_scroll_pct: 100,
      duration_ms: 0,
    });
  });
});
