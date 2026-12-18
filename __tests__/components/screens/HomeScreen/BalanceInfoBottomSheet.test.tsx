import { fireEvent, renderHook } from "@testing-library/react-native";
import {
  BalanceInfoBottomSheet,
  BalanceInfoSheet,
  useBalanceInfoSheet,
} from "components/screens/HomeScreen/BalanceInfoBottomSheet";
import { getThemeColors } from "config/colors";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { HomeTotal, HomeTotalReason } from "helpers/homeTotal";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { trackHomeTotalInfoOpened } from "services/analytics/home";

const COLORS = getThemeColors(DEFAULT_COLOR_SCHEME);

jest.mock("services/analytics/home", () => ({
  trackHomeTotalInfoOpened: jest.fn(),
}));

jest.mock("components/BottomSheet", () => {
  // eslint-disable-next-line global-require, @typescript-eslint/no-var-requires
  const { View: RNView } = require("react-native");
  return {
    __esModule: true,
    default: (props: any) => (
      <RNView testID="mock-bottom-sheet">{props.customContent}</RNView>
    ),
  };
});

const renderSheet = (reasons: HomeTotalReason[]) => {
  const onClose = jest.fn();
  const utils = renderWithProviders(
    <BalanceInfoBottomSheet reasons={reasons} onClose={onClose} />,
  );
  return { ...utils, onClose };
};

const totalWith = (reasons: HomeTotalReason[]): HomeTotal => ({
  look: reasons.length ? "partial" : "complete",
  totalUsd: null,
  reasons,
});

describe("BalanceInfoBottomSheet", () => {
  it("renders the title, intro, callout and Got it", () => {
    const { getByText } = renderSheet(["prices_failed"]);

    expect(getByText("Balance information")).toBeTruthy();
    expect(
      getByText(
        "The total balance may be incomplete or inaccurate for the following reasons:",
      ),
    ).toBeTruthy();
    expect(getByText("This does not affect your actual funds.")).toBeTruthy();
    expect(getByText("Got it")).toBeTruthy();
  });

  it("sets the callout in the neutral alert card, without an icon", () => {
    const { getByTestId, queryByTestId } = renderSheet(["prices_failed"]);

    expect(getByTestId("balance-info-callout")).toHaveStyle({
      backgroundColor: COLORS.gray[2],
      borderColor: COLORS.gray[6],
    });
    expect(getByTestId("balance-info-callout-message")).toHaveTextContent(
      "This does not affect your actual funds.",
    );
    expect(queryByTestId("balance-info-callout-icon")).toBeNull();
  });

  it("lists exactly the given reasons, in order, with the info icon", () => {
    const { getByTestId, queryByTestId, getAllByTestId } = renderSheet([
      "positions_unpriced",
      "prices_failed",
    ]);

    const lines = getAllByTestId(/^balance-info-reason-[a-z_]+$/);
    expect(lines.map((l) => l.props.testID)).toEqual([
      "balance-info-reason-positions_unpriced",
      "balance-info-reason-prices_failed",
    ]);
    expect(
      getByTestId("balance-info-reason-positions_unpriced").findByProps({
        children: "Some of your positions don't have a price right now.",
      }),
    ).toBeTruthy();
    expect(getByTestId("balance-info-reason-prices_failed-icon")).toBeTruthy();
    expect(queryByTestId("balance-info-reason-tokens_failed")).toBeNull();
  });

  it("uses the loading icon for a loading reason", () => {
    const { getByTestId, getByText } = renderSheet(["positions_loading"]);

    expect(getByText("Your positions are still loading.")).toBeTruthy();
    const icon = getByTestId("balance-info-reason-positions_loading-icon");
    expect(icon.props.color).toBe(COLORS.gray[9]);
  });

  it("closes with Got it and with the X", () => {
    const { getByTestId, onClose } = renderSheet(["tokens_failed"]);

    fireEvent.press(getByTestId("balance-info-sheet-action"));
    fireEvent.press(getByTestId("balance-info-sheet-close"));

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("shows new reasons as they change while open", () => {
    const modalRef = { current: null };
    const { getByText, queryByText, rerender } = renderWithProviders(
      <BalanceInfoSheet modalRef={modalRef} reasons={["tokens_loading"]} />,
    );
    expect(getByText("Your tokens are still loading.")).toBeTruthy();

    rerender(
      <BalanceInfoSheet modalRef={modalRef} reasons={["tokens_failed"]} />,
    );

    expect(queryByText("Your tokens are still loading.")).toBeNull();
    expect(getByText("Your tokens couldn't be loaded.")).toBeTruthy();
  });
});

describe("useBalanceInfoSheet", () => {
  const attachModal = (result: { current: { modalRef: any } }) => {
    const modal = { present: jest.fn(), dismiss: jest.fn() };
    Object.assign(result.current.modalRef, { current: modal });
    return modal;
  };

  it("presents on open", () => {
    const { result } = renderHook(() =>
      useBalanceInfoSheet(totalWith(["prices_failed"])),
    );
    const modal = attachModal(result);

    result.current.open();

    expect(modal.present).toHaveBeenCalledTimes(1);
  });

  it("dismisses once the total has no reasons, and not before", () => {
    const { result, rerender } = renderHook(
      ({ total }: { total: HomeTotal }) => useBalanceInfoSheet(total),
      { initialProps: { total: totalWith(["prices_failed"]) } },
    );
    const modal = attachModal(result);

    rerender({ total: totalWith(["prices_failed"]) });
    expect(modal.dismiss).not.toHaveBeenCalled();

    rerender({ total: totalWith(["prices_failed", "tokens_failed"]) });
    expect(modal.dismiss).not.toHaveBeenCalled();

    rerender({ total: totalWith([]) });
    expect(modal.dismiss).toHaveBeenCalledTimes(1);
  });

  describe("analytics", () => {
    beforeEach(() => {
      (trackHomeTotalInfoOpened as jest.Mock).mockClear();
    });

    it("tracks an open once, with the reasons in sheet order, before presenting", () => {
      const { result } = renderHook(() =>
        useBalanceInfoSheet(totalWith(["positions_unpriced", "prices_failed"])),
      );
      const modal = attachModal(result);
      modal.present.mockImplementation(() => {
        expect(trackHomeTotalInfoOpened).toHaveBeenCalledTimes(1);
      });

      result.current.open();

      expect(trackHomeTotalInfoOpened).toHaveBeenCalledTimes(1);
      expect(trackHomeTotalInfoOpened).toHaveBeenCalledWith({
        look: "partial",
        reasons: ["positions_unpriced", "prices_failed"],
      });
      expect(modal.present).toHaveBeenCalledTimes(1);
    });

    it("tracks each open as its own event", () => {
      const { result } = renderHook(() =>
        useBalanceInfoSheet(totalWith(["prices_failed"])),
      );
      attachModal(result);

      result.current.open();
      result.current.open();

      expect(trackHomeTotalInfoOpened).toHaveBeenCalledTimes(2);
    });

    it("tracks nothing for rerenders and reason changes while open", () => {
      const { result, rerender } = renderHook(
        ({ total }: { total: HomeTotal }) => useBalanceInfoSheet(total),
        { initialProps: { total: totalWith(["prices_failed"]) } },
      );
      attachModal(result);
      result.current.open();
      (trackHomeTotalInfoOpened as jest.Mock).mockClear();

      rerender({ total: totalWith(["prices_failed"]) });
      rerender({ total: totalWith(["prices_failed", "tokens_failed"]) });
      rerender({ total: totalWith([]) });

      expect(trackHomeTotalInfoOpened).not.toHaveBeenCalled();
    });
  });
});
