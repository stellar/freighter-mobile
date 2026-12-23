import { AnalyticsEvent } from "config/analyticsConfig";
import { BannerAction } from "helpers/promoBanner";
import { getBannerActionDestination } from "helpers/promoBannerActions";
import { track } from "services/analytics/core";

// The banners whose card was already reported as viewed since the app was
// last opened. A card is reported once per banner each time the app is
// opened, which is a launch or a return from a real stay in the background.
const viewedBannerIds = new Set<string>();

/**
 * Forgets which cards were viewed, so they are reported again. Called when
 * the app comes back from the background after long enough to count as
 * opening it again.
 */
export const resetPromoBannerViews = (): void => {
  viewedBannerIds.clear();
};

/**
 * A banner's card is at least half visible on Home. Sent once per banner
 * each time the app is opened, however often the card comes back into view.
 *
 * @param position - The card's place in the slot, from 0
 * @param bannerCount - How many cards the slot holds
 */
export const trackPromoBannerViewed = ({
  bannerId,
  position,
  bannerCount,
}: {
  bannerId: string;
  position: number;
  bannerCount: number;
}): void => {
  if (viewedBannerIds.has(bannerId)) {
    return;
  }
  viewedBannerIds.add(bannerId);

  track(AnalyticsEvent.PROMO_BANNER_VIEWED, {
    banner_id: bannerId,
    position,
    banner_count: bannerCount,
  });
};

/** A banner's expanded page appeared. */
export const trackPromoBannerOpened = (bannerId: string): void => {
  track(AnalyticsEvent.PROMO_BANNER_OPENED, { banner_id: bannerId });
};

/**
 * A button was tapped, on the card or on the page. `destination` is the
 * link's host or the screen's name, never the full URL.
 *
 * @param ctaId - The button's id, or `card` for a card that runs its action
 */
export const trackPromoBannerCtaTapped = ({
  bannerId,
  ctaId,
  action,
}: {
  bannerId: string;
  ctaId: string;
  action: BannerAction;
}): void => {
  track(AnalyticsEvent.PROMO_BANNER_CTA_TAPPED, {
    banner_id: bannerId,
    cta_id: ctaId,
    action_type: action.type,
    destination: getBannerActionDestination(action),
  });
};

/** The user closed a banner's card, and the dismissal was saved. */
export const trackPromoBannerDismissed = (bannerId: string): void => {
  track(AnalyticsEvent.PROMO_BANNER_DISMISSED, { banner_id: bannerId });
};

/**
 * The user left a banner's expanded page.
 *
 * @param maxScrollPct - How far down the page they got, 0 to 100
 * @param durationMs - How long the page was open
 */
export const trackPromoBannerPageClosed = ({
  bannerId,
  maxScrollPct,
  durationMs,
}: {
  bannerId: string;
  maxScrollPct: number;
  durationMs: number;
}): void => {
  track(AnalyticsEvent.PROMO_BANNER_PAGE_CLOSED, {
    banner_id: bannerId,
    max_scroll_pct: Math.min(100, Math.max(0, Math.round(maxScrollPct))),
    duration_ms: Math.max(0, Math.round(durationMs)),
  });
};
