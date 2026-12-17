import { HomeErrorTab } from "components/screens/HomeScreen/HomeTabErrorPanel";
import { AnalyticsEvent } from "config/analyticsConfig";
import { HomeTotalReason } from "helpers/homeTotal";
import { track } from "services/analytics/core";

/**
 * Home's total and tab error panels, with the extension's event names and
 * properties.
 */

type HomeTotalInfoLook = "partial" | "partialLoading" | "unknown";

/**
 * The Balance information sheet was opened from the total. `reasons` are in
 * the sheet's order.
 */
export const trackHomeTotalInfoOpened = ({
  look,
  reasons,
}: {
  look: HomeTotalInfoLook;
  reasons: HomeTotalReason[];
}): void => {
  track(AnalyticsEvent.HOME_TOTAL_INFO_OPENED, {
    look: look === "partialLoading" ? "partial_loading" : look,
    reasons,
  });
};

/** A tab's warning panel came on screen. */
export const trackHomeTabErrorShown = (tab: HomeErrorTab): void => {
  track(AnalyticsEvent.HOME_TAB_ERROR_SHOWN, { tab });
};
