import { AnalyticsEvent } from "config/analyticsConfig";
import {
  trackHomeTabErrorShown,
  trackHomeTotalInfoOpened,
} from "services/analytics/home";

jest.mock("services/analytics/core", () => ({
  track: jest.fn(),
}));

const { track } = jest.requireMock("services/analytics/core");

describe("Home events", () => {
  beforeEach(() => {
    track.mockClear();
  });

  it("names the events as the extension does", () => {
    expect(AnalyticsEvent.HOME_TOTAL_INFO_OPENED).toBe(
      "home.total_info_opened",
    );
    expect(AnalyticsEvent.HOME_TAB_ERROR_SHOWN).toBe("home.tab_error_shown");
  });

  it("reports partialLoading as partial_loading, with the reasons in order", () => {
    trackHomeTotalInfoOpened({
      look: "partialLoading",
      reasons: ["positions_loading"],
    });

    expect(track).toHaveBeenCalledWith("home.total_info_opened", {
      look: "partial_loading",
      reasons: ["positions_loading"],
    });
  });

  it.each(["partial", "unknown"] as const)("passes %s through", (look) => {
    trackHomeTotalInfoOpened({ look, reasons: ["prices_failed"] });

    expect(track).toHaveBeenCalledWith("home.total_info_opened", {
      look,
      reasons: ["prices_failed"],
    });
  });

  it("reports the tab of an error panel", () => {
    trackHomeTabErrorShown("collectibles");

    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("home.tab_error_shown", {
      tab: "collectibles",
    });
  });
});
