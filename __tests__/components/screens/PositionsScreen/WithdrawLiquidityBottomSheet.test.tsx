import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { act, fireEvent, renderHook } from "@testing-library/react-native";
import {
  findMockSheet,
  resetMockSheets,
} from "__tests__/support/bottomSheetMock";
import {
  WithdrawInfoSheet,
  WithdrawInfoSheetParams,
  WithdrawLiquidityBottomSheet,
  WithdrawLiquiditySheet,
  useWithdrawLiquiditySheet,
} from "components/screens/PositionsScreen/components/WithdrawLiquidityBottomSheet";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

jest.mock("components/BottomSheet", () =>
  jest.requireActual("__tests__/support/bottomSheetMock"),
);

const { track: mockTrack } = jest.requireMock("services/analytics/core");

/** Each sheet's title, intro and closing paragraph (its lead, then the rest). */
const COPY: Record<
  WithdrawInfoSheet,
  { title: string; intro: string; paragraph: string }
> = {
  limited: {
    title: "Why is my withdrawal limited?",
    intro:
      "The pool is currently experiencing high borrowing demand, limiting how much you can withdraw.",
    paragraph:
      "Your remaining balance continues to earn interest. More funds become available as borrowers repay loans or new deposits are made.",
  },
  unavailable: {
    title: "Why can't I withdraw?",
    intro:
      "The pool is currently experiencing high borrowing demand, leaving no liquidity available for withdrawals.",
    paragraph:
      "Your deposited funds continue to earn interest. Withdrawals become available as borrowers repay loans or others deposit into the pool.",
  },
  restricted: {
    title: "Why are deposits and withdrawals restricted?",
    intro: "This pool is currently frozen and isn't accepting new deposits.",
    paragraph:
      "You can still withdraw a portion of your existing deposits, subject to available liquidity.",
  },
  restricted_unavailable: {
    title: "Why can't I deposit or withdraw?",
    intro: "This pool is currently frozen and isn't accepting new deposits.",
    paragraph:
      "Withdrawals are also unavailable due to insufficient liquidity. New deposits may resume once the pool is unfrozen, and withdrawals depend on available liquidity.",
  },
};

const SHEETS = Object.keys(COPY) as WithdrawInfoSheet[];

const params = (
  overrides: Partial<WithdrawInfoSheetParams> = {},
): WithdrawInfoSheetParams => ({
  sheet: "limited",
  source: "token_screen",
  poolId: "CPOOL",
  assetCode: "USDC",
  totalText: "500.12 USDC",
  availableText: "280 USDC",
  ...overrides,
});

const renderContent = (sheet: WithdrawInfoSheet, onClose = jest.fn()) => {
  const utils = renderWithProviders(
    <WithdrawLiquidityBottomSheet
      sheet={sheet}
      totalText="500.12 USDC"
      availableText="280 USDC"
      onClose={onClose}
    />,
  );
  return { ...utils, onClose };
};

describe("WithdrawLiquidityBottomSheet", () => {
  it.each(SHEETS)("explains the %s state", (sheet) => {
    const { getByText } = renderContent(sheet);

    expect(getByText(COPY[sheet].title)).toBeTruthy();
    expect(getByText(COPY[sheet].intro)).toBeTruthy();
    expect(getByText(COPY[sheet].paragraph)).toBeTruthy();
  });

  it.each<WithdrawInfoSheet>(["limited", "unavailable"])(
    "shows the position and what can be withdrawn of it on the %s sheet",
    (sheet) => {
      const { getByText, getByTestId } = renderContent(sheet);

      expect(getByText("Total position")).toBeTruthy();
      expect(getByTestId("withdraw-liquidity-sheet-total")).toHaveTextContent(
        "500.12 USDC",
      );
      expect(getByText("Available to withdraw")).toBeTruthy();
      expect(
        getByTestId("withdraw-liquidity-sheet-available"),
      ).toHaveTextContent("280 USDC");
    },
  );

  it.each<WithdrawInfoSheet>(["restricted", "restricted_unavailable"])(
    "shows no amounts on the %s sheet",
    (sheet) => {
      const { queryByText, queryByTestId } = renderContent(sheet);

      expect(queryByText("Total position")).toBeNull();
      expect(queryByText("Available to withdraw")).toBeNull();
      expect(queryByTestId("withdraw-liquidity-sheet-total")).toBeNull();
      expect(queryByTestId("withdraw-liquidity-sheet-available")).toBeNull();
    },
  );

  it("reads -- for an amount it isn't given", () => {
    const { getByTestId } = renderWithProviders(
      <WithdrawLiquidityBottomSheet sheet="limited" onClose={jest.fn()} />,
    );

    expect(getByTestId("withdraw-liquidity-sheet-total")).toHaveTextContent(
      "--",
    );
    expect(getByTestId("withdraw-liquidity-sheet-available")).toHaveTextContent(
      "--",
    );
  });

  it("closes with its X", () => {
    const { getByTestId, onClose } = renderContent("limited");

    fireEvent.press(getByTestId("withdraw-liquidity-sheet-close"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes with Got it, its one button, and links nowhere", () => {
    const { getByTestId, getByText, queryByText, onClose } =
      renderContent("limited");

    expect(getByText("Got it")).toBeTruthy();
    expect(queryByText("Learn more")).toBeNull();
    fireEvent.press(getByTestId("withdraw-liquidity-sheet-action"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("WithdrawLiquiditySheet", () => {
  beforeEach(() => {
    resetMockSheets();
  });

  it("shows the sheet its params name, and Got it dismisses it", () => {
    const modalRef = React.createRef<BottomSheetModal>();
    const { getByText } = renderWithProviders(
      <WithdrawLiquiditySheet
        modalRef={modalRef}
        params={params({ sheet: "unavailable", availableText: "0 USDC" })}
      />,
    );

    expect(getByText("Why can't I withdraw?")).toBeTruthy();
    fireEvent.press(getByText("Got it"));

    expect(
      findMockSheet(WithdrawLiquidityBottomSheet)?.ref.dismiss,
    ).toHaveBeenCalledTimes(1);
  });

  it("shows nothing before it has been opened", () => {
    const modalRef = React.createRef<BottomSheetModal>();
    const { queryByTestId } = renderWithProviders(
      <WithdrawLiquiditySheet modalRef={modalRef} params={null} />,
    );

    expect(queryByTestId("withdraw-liquidity-sheet")).toBeNull();
  });

  // gorhom makes a sheet one accessibility element unless it's told
  // otherwise, which hides its buttons from VoiceOver on iOS.
  it("lets VoiceOver reach its buttons", () => {
    const modalRef = React.createRef<BottomSheetModal>();
    renderWithProviders(
      <WithdrawLiquiditySheet modalRef={modalRef} params={params()} />,
    );

    expect(
      (
        findMockSheet(WithdrawLiquidityBottomSheet)?.props as {
          bottomSheetModalProps?: { accessible?: boolean };
        }
      ).bottomSheetModalProps?.accessible,
    ).toBe(false);
  });
});

describe("useWithdrawLiquiditySheet", () => {
  beforeEach(() => {
    resetMockSheets();
  });

  it("keeps what it's opened with and presents the sheet", () => {
    const { result } = renderHook(() => useWithdrawLiquiditySheet());
    const present = jest.fn();
    result.current.modalRef.current = {
      present,
      dismiss: jest.fn(),
    } as unknown as BottomSheetModal;

    expect(result.current.params).toBeNull();
    act(() => {
      result.current.open(params({ sheet: "restricted", assetCode: null }));
    });

    expect(result.current.params).toEqual(
      params({ sheet: "restricted", assetCode: null }),
    );
    expect(present).toHaveBeenCalledTimes(1);
  });

  // Every screen opens its sheets here, so each opening is reported once.
  it("reports each opening, with the sheet, what opened it, the pool and the token, before presenting it", () => {
    (mockTrack as jest.Mock).mockClear();
    const { result } = renderHook(() => useWithdrawLiquiditySheet());
    const present = jest.fn();
    result.current.modalRef.current = {
      present,
      dismiss: jest.fn(),
    } as unknown as BottomSheetModal;

    act(() => {
      result.current.open(
        params({ sheet: "restricted", source: "pool_screen", assetCode: null }),
      );
    });
    act(() => {
      result.current.open(params());
    });

    expect((mockTrack as jest.Mock).mock.calls).toEqual([
      [
        "earn.withdraw_limited_info_opened",
        {
          protocol: "blend",
          asset_code: null,
          pool_id: "CPOOL",
          sheet: "restricted",
          source: "pool_screen",
        },
      ],
      [
        "earn.withdraw_limited_info_opened",
        {
          protocol: "blend",
          asset_code: "USDC",
          pool_id: "CPOOL",
          sheet: "limited",
          source: "token_screen",
        },
      ],
    ]);
    const tracks = (mockTrack as jest.Mock).mock.invocationCallOrder;
    const presents = present.mock.invocationCallOrder;
    expect(tracks[0]).toBeLessThan(presents[0]);
    expect(tracks[1]).toBeLessThan(presents[1]);
  });

  it("opens a screen's sheet with the copy it asks for", () => {
    let open: ((next: WithdrawInfoSheetParams) => void) | undefined;
    const Screen: React.FC = () => {
      const sheet = useWithdrawLiquiditySheet();
      open = sheet.open;
      return (
        <WithdrawLiquiditySheet
          modalRef={sheet.modalRef}
          params={sheet.params}
        />
      );
    };
    const { getByText, getByTestId } = renderWithProviders(<Screen />);

    act(() => {
      open?.(params());
    });

    expect(
      findMockSheet(WithdrawLiquidityBottomSheet)?.ref.present,
    ).toHaveBeenCalledTimes(1);
    expect(getByText("Why is my withdrawal limited?")).toBeTruthy();
    expect(getByTestId("withdraw-liquidity-sheet-total")).toHaveTextContent(
      "500.12 USDC",
    );
    expect(getByTestId("withdraw-liquidity-sheet-available")).toHaveTextContent(
      "280 USDC",
    );
  });
});
