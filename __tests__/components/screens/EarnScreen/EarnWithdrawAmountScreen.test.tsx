import { act, fireEvent, within } from "@testing-library/react-native";
import {
  findMockSheet,
  resetMockSheets,
} from "__tests__/support/bottomSheetMock";
import {
  FOO_CONTRACT,
  POOL_ID,
  USDC_ISSUER,
  USDC_SAC,
  liquidityRead,
  pricedUsdcBalance,
} from "__tests__/support/positionFixtures";
import { sacTransferTransactionXdr } from "__tests__/support/sacTransferFixtures";
import BigNumber from "bignumber.js";
import TransactionSettingsBottomSheet from "components/TransactionSettingsBottomSheet";
import { SecurityDetailBottomSheet } from "components/blockaid";
import { EarnWithdrawReviewBottomSheet } from "components/screens/EarnScreen/components/EarnWithdrawReviewBottomSheet";
import { NotEnoughTokenBottomSheet } from "components/screens/EarnScreen/components/NotEnoughTokenBottomSheet";
import { decideWithdrawReview } from "components/screens/EarnScreen/helpers/withdrawReview";
import EarnWithdrawAmountScreen from "components/screens/EarnScreen/screens/EarnWithdrawAmountScreen";
import { WithdrawLiquidityBottomSheet } from "components/screens/PositionsScreen/components/WithdrawLiquidityBottomSheet";
import { PositionTokenRow } from "components/screens/PositionsScreen/helpers/positionRows";
import { readWithdrawAvailable } from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { usePoolPosition } from "components/screens/PositionsScreen/hooks/usePoolPosition";
import { AnalyticsEvent } from "config/analyticsConfig";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import {
  EARN_ROUTES,
  MAIN_TAB_ROUTES,
  ROOT_NAVIGATOR_ROUTES,
} from "config/routes";
import { useBalancesStore } from "ducks/balances";
import { TabType, useHomeTabsStore } from "ducks/homeTabs";
import { useTransactionBuilderStore } from "ducks/transactionBuilder";
import { useTransactionSettingsStore } from "ducks/transactionSettings";
import { WithdrawLiquidityRead } from "helpers/blendLiquidity";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

jest.mock("components/BottomSheet", () =>
  jest.requireActual("__tests__/support/bottomSheetMock"),
);

jest.mock("components/screens/PositionsScreen/hooks/usePoolPosition", () => ({
  usePoolPosition: jest.fn(),
}));

jest.mock(
  "components/screens/PositionsScreen/helpers/withdrawLiquidity",
  () => ({
    ...jest.requireActual(
      "components/screens/PositionsScreen/helpers/withdrawLiquidity",
    ),
    readWithdrawAvailable: jest.fn(),
  }),
);

jest.mock("components/screens/EarnScreen/helpers/withdrawReview", () => ({
  ...jest.requireActual("components/screens/EarnScreen/helpers/withdrawReview"),
  decideWithdrawReview: jest.fn(),
}));

const mockSimulate = jest.fn();
jest.mock(
  "components/screens/EarnScreen/hooks/useSimulateEarnWithdraw",
  () => ({
    useSimulateEarnWithdraw: () => ({
      simulate: mockSimulate,
      isSimulating: false,
    }),
  }),
);

type MockTransaction = {
  status: "idle" | "submitting" | "success" | "error";
  transactionHash: string | null;
  failure: { kind: "liquidity" | "other"; availableRaw: bigint | null } | null;
};
const IDLE: MockTransaction = {
  status: "idle",
  transactionHash: null,
  failure: null,
};
let mockTransaction: MockTransaction = IDLE;
const mockSubmit = jest.fn();
const mockReset = jest.fn();
const mockAbandon = jest.fn();
jest.mock("components/screens/EarnScreen/hooks/useWithdrawTransaction", () => ({
  useWithdrawTransaction: () => ({
    ...mockTransaction,
    submit: mockSubmit,
    reset: mockReset,
    abandon: mockAbandon,
  }),
}));

// The processing screen has tests of its own; this one only needs its exits.
jest.mock("components/screens/EarnScreen/screens/EarnProcessingScreen", () => {
  // eslint-disable-next-line global-require, @typescript-eslint/no-var-requires
  const RN = require("react-native");
  return {
    __esModule: true,
    default: ({
      status,
      onDone,
      onCloseWhileSubmitting,
    }: {
      status: string;
      onDone: () => void;
      onCloseWhileSubmitting: () => void;
    }) => (
      <RN.View testID="earn-processing-mock" accessibilityLabel={status}>
        <RN.Pressable testID="earn-processing-done" onPress={onDone} />
        <RN.Pressable
          testID="earn-processing-close"
          onPress={onCloseWhileSubmitting}
        />
      </RN.View>
    ),
  };
});

// Sheets this screen only opens: stand-ins it can still be found by.
jest.mock("components/TransactionSettingsBottomSheet", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock(
  "components/screens/EarnScreen/components/ReceiveFundsBottomSheet",
  () => ({ ReceiveFundsBottomSheet: () => null }),
);
jest.mock("components/blockaid", () => ({
  ...jest.requireActual("components/blockaid"),
  SecurityDetailBottomSheet: () => null,
}));

jest.mock("hooks/useNetworkFees", () => ({
  useNetworkFees: () => ({
    recommendedFee: "",
    networkCongestion: "low",
    feePresets: {},
  }),
  clearNetworkFeesCache: jest.fn(),
}));
jest.mock("hooks/useInitialRecommendedFee", () => ({
  useInitialRecommendedFee: jest.fn(),
}));

const mockShowToast = jest.fn();
const mockDismissToast = jest.fn();
jest.mock("providers/ToastProvider", () => {
  /* eslint-disable global-require, @typescript-eslint/no-var-requires */
  const ReactModule = require("react");
  const RN = require("react-native");
  /* eslint-enable global-require, @typescript-eslint/no-var-requires */
  return {
    ToastProvider: ({ children }: { children: React.ReactNode }) =>
      ReactModule.createElement(RN.View, null, children),
    useToast: () => ({
      showToast: mockShowToast,
      dismissToast: mockDismissToast,
    }),
  };
});

const mockRead = readWithdrawAvailable as jest.Mock;
const mockDecide = decideWithdrawReview as jest.Mock;
const { analytics: mockAnalytics } = jest.requireMock("services/analytics");
const { track: mockTrack } = jest.requireMock("services/analytics/core");

/** The props of every `event` tracked, in order. */
const tracked = (event: string) =>
  (mockTrack as jest.Mock).mock.calls
    .filter(([name]) => name === event)
    .map(([, props]) => props);

/** 500.12 USDC supplied: 300.12 as collateral, 200 as plain supply. */
const usdcRow = (
  overrides: Partial<PositionTokenRow> = {},
): PositionTokenRow => ({
  poolId: POOL_ID,
  poolName: "Fixed v2.1",
  protocol: "blend",
  assetId: USDC_SAC,
  code: "USDC",
  issuer: USDC_ISSUER,
  isNative: false,
  decimals: 7,
  suppliedTokens: "500.12",
  collateralTokens: "300.12",
  plainSupplyTokens: "200",
  suppliedUsd: 500.12,
  apy: 0.1694,
  ...overrides,
});

/** In USDC's raw units (7 decimals). */
const usdc = (amount: string) =>
  BigInt(new BigNumber(amount).shiftedBy(7).toFixed());

const XLM_BALANCE = (total: string) => ({
  token: { type: "native", code: "XLM" },
  total: new BigNumber(total),
  available: new BigNumber(total),
});

const ACCOUNT = { publicKey: "GACCOUNT", subentryCount: 1 };
const XDR = sacTransferTransactionXdr();

const setRows = (rows: PositionTokenRow[]) =>
  (usePoolPosition as jest.Mock).mockReturnValue({
    account: ACCOUNT,
    network: NETWORKS.PUBLIC,
    networkDetails: mapNetworkToNetworkDetails(NETWORKS.PUBLIC),
    isAvailable: true,
    hasLoaded: true,
    position: null,
    rows,
  });

const parentNavigation = { setOptions: jest.fn() };
const navigation = {
  goBack: jest.fn(),
  reset: jest.fn(),
  setOptions: jest.fn(),
  getParent: jest.fn(() => parentNavigation),
};

const screenElement = (assetId = USDC_SAC, tokenCode = "USDC") => (
  <EarnWithdrawAmountScreen
    navigation={navigation as never}
    route={
      {
        key: "withdraw-route",
        name: EARN_ROUTES.EARN_WITHDRAW_AMOUNT_SCREEN,
        params: { poolId: POOL_ID, assetId, tokenCode },
      } as never
    }
  />
);

/** Lets the pending promises, and the renders they cause, run. */
const flush = () =>
  act(async () => {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  });

/** Opens the screen; its liquidity read resolves with `read`. */
const renderAfterRead = async (read: WithdrawLiquidityRead | null) => {
  mockRead.mockResolvedValueOnce(read);
  const screen = renderWithProviders(screenElement());
  await flush();
  return screen;
};

/** Opens the screen with its liquidity read still in flight. */
const renderWhileReading = () => {
  let finishRead: (value: WithdrawLiquidityRead | null) => void = () => {};
  mockRead.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishRead = resolve;
      }),
  );
  const screen = renderWithProviders(screenElement());
  return {
    screen,
    finishRead: async (value: WithdrawLiquidityRead | null) => {
      finishRead(value);
      await flush();
    },
  };
};

type Screen = ReturnType<typeof renderWithProviders>;

const typeAmount = (screen: Screen, amount: string) =>
  fireEvent.changeText(
    screen.getByTestId("earn-withdraw-amount-input"),
    amount,
  );

const amountValue = (screen: Screen) =>
  screen.getByTestId("earn-withdraw-amount-input").props.value;

/** The card's "{amount} {code} available" line reads `text`. */
const expectAvailable = (screen: Screen, text: string) =>
  expect(screen.getByText(text)).toBeTruthy();

const reviewSheet = () => findMockSheet(EarnWithdrawReviewBottomSheet);

const reviewProps = () =>
  (reviewSheet()?.props.customContent as React.ReactElement)
    .props as React.ComponentProps<typeof EarnWithdrawReviewBottomSheet>;

const securitySheet = () => findMockSheet(SecurityDetailBottomSheet);

const securityProps = () =>
  (
    securitySheet()?.props.customContent as React.ReactElement<{
      onProceedAnyway: () => void;
      proceedAnywayText: string;
    }>
  ).props;

/** Taps "Review withdraw" for `amount`, the decision being `decision`. */
const tapReview = async (
  screen: Screen,
  amount: string,
  decision: Record<string, unknown>,
) => {
  typeAmount(screen, amount);
  mockDecide.mockResolvedValueOnce(decision);
  fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
  await flush();
};

/** The submit Confirm started fails with `failure`; the screen comes back. */
const failSubmit = (screen: Screen, failure: MockTransaction["failure"]) => {
  mockTransaction = { status: "error", transactionHash: null, failure };
  screen.rerender(screenElement());
  mockTransaction = IDLE;
  screen.rerender(screenElement());
};

/** The tap decides for real, reading through the screen's own read. */
const decideForReal = () =>
  mockDecide.mockImplementationOnce(
    jest.requireActual("components/screens/EarnScreen/helpers/withdrawReview")
      .decideWithdrawReview,
  );

const toastWith = (fields: Record<string, unknown>) =>
  expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining(fields));

const ABOVE_LIQUIDITY = (available: string) =>
  `Only ${available} USDC is available to withdraw right now. Please try a smaller amount.`;

describe("EarnWithdrawAmountScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetMockSheets();
    mockTransaction = IDLE;
    setRows([usdcRow()]);
    mockRead.mockResolvedValue(null);
    useBalancesStore.setState({
      pricedBalances: {
        ...pricedUsdcBalance(25),
        XLM: XLM_BALANCE("10"),
      } as never,
    });
    useTransactionSettingsStore.getState().resetSettings();
    useTransactionBuilderStore.getState().resetTransaction();
    useTransactionBuilderStore.setState({
      transactionXDR: XDR,
      sorobanResourceFeeXlm: "0.05",
    });
    useHomeTabsStore.getState().setActiveTab(TabType.TOKENS);
  });

  describe("the liquidity read", () => {
    it("reads the token's liquidity on open", async () => {
      await renderAfterRead(null);

      expect(mockRead).toHaveBeenCalledWith({
        poolId: POOL_ID,
        assetId: USDC_SAC,
        publicKey: "GACCOUNT",
        network: NETWORKS.PUBLIC,
      });
    });

    it("shows the whole position with the chips off while it reads, then updates it in place", async () => {
      const { screen, finishRead } = renderWhileReading();

      expectAvailable(screen, "500.12 USDC available");
      expect(screen.getByTestId("percentage-100")).toBeDisabled();

      await finishRead(liquidityRead(usdc("280")));

      expectAvailable(screen, "280 USDC available");
      expect(screen.getByTestId("percentage-100")).not.toBeDisabled();
    });

    it("waits for it with the chips off, then limits by the position when it fails", async () => {
      const { screen, finishRead } = renderWhileReading();

      expect(screen.getByTestId("percentage-100")).toBeDisabled();

      await finishRead(null);

      expectAvailable(screen, "500.12 USDC available");
      expect(screen.getByTestId("percentage-100")).not.toBeDisabled();
      fireEvent.press(screen.getByTestId("percentage-100"));
      expect(amountValue(screen)).toBe("500.12");
    });

    it("holds Review withdraw loading until it lands", async () => {
      const { screen, finishRead } = renderWhileReading();

      typeAmount(screen, "100");
      const cta = screen.getByTestId("earn-withdraw-amount-cta");
      expect(within(cta).getByTestId("button-loading-indicator")).toBeTruthy();
      expect(cta).toHaveTextContent("Review withdraw");

      await finishRead(null);

      expect(
        within(screen.getByTestId("earn-withdraw-amount-cta")).queryByTestId(
          "button-loading-indicator",
        ),
      ).toBeNull();
      expect(screen.getByTestId("earn-withdraw-amount-cta")).not.toBeDisabled();
    });

    it("offers no limit line or info while the whole position can be withdrawn", async () => {
      const screen = await renderAfterRead(liquidityRead(usdc("900")));

      expectAvailable(screen, "500.12 USDC available");
      expect(
        screen.queryByTestId(
          "earn-withdraw-amount-card-available-balance-info-icon",
        ),
      ).toBeNull();
      expect(
        screen.queryByTestId("earn-withdraw-amount-limit-line"),
      ).toBeNull();
    });
  });

  describe("limited liquidity", () => {
    it("shows what can be withdrawn, explaining why from the available text", async () => {
      const screen = await renderAfterRead(liquidityRead(usdc("280")));

      expectAvailable(screen, "280 USDC available");
      expect(
        screen.getByTestId(
          "earn-withdraw-amount-card-available-balance-info-icon",
        ),
      ).toBeTruthy();

      fireEvent.press(
        screen.getByTestId("earn-withdraw-amount-card-available-balance"),
      );
      await flush();

      const sheet = findMockSheet(WithdrawLiquidityBottomSheet);
      expect(sheet?.ref.present).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Why is my withdrawal limited?")).toBeTruthy();
      expect(
        screen.getByTestId("withdraw-liquidity-sheet-total"),
      ).toHaveTextContent("500.12 USDC");
      expect(
        screen.getByTestId("withdraw-liquidity-sheet-available"),
      ).toHaveTextContent("280 USDC");
    });

    it("says withdrawals are limited under the fiat row", async () => {
      const screen = await renderAfterRead(liquidityRead(usdc("280")));

      expect(
        screen.getByTestId("earn-withdraw-amount-limit-line"),
      ).toHaveTextContent("Withdrawals temporarily limited");
    });

    // The pool could pay 281 this ledger, but interest lowers that every
    // ledger: the read offers 280.
    it("sizes the chips by what the read offers, never by what the pool can pay", async () => {
      const screen = await renderAfterRead(
        liquidityRead(usdc("280"), usdc("281")),
      );

      fireEvent.press(screen.getByTestId("percentage-100"));
      expect(amountValue(screen)).toBe("280");

      typeAmount(screen, "");
      fireEvent.press(screen.getByTestId("percentage-50"));
      expect(amountValue(screen)).toBe("140");
    });

    it("keeps the limit's explanation shut while Review withdraw decides", async () => {
      const screen = await renderAfterRead(liquidityRead(usdc("280")));
      typeAmount(screen, "200");
      mockDecide.mockReturnValueOnce(new Promise(() => {}));
      fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
      await flush();

      fireEvent.press(
        screen.getByTestId("earn-withdraw-amount-card-available-balance"),
      );
      await flush();

      expect(findMockSheet(WithdrawLiquidityBottomSheet)).toBeUndefined();
      expect(screen.queryByText("Why is my withdrawal limited?")).toBeNull();
    });

    it("says withdrawals are unavailable when nothing can be withdrawn", async () => {
      const screen = await renderAfterRead(liquidityRead(BigInt(0)));

      expect(
        screen.getByTestId("earn-withdraw-amount-limit-line"),
      ).toHaveTextContent("Withdrawals temporarily unavailable");
      expectAvailable(screen, "0 USDC available");

      fireEvent.press(
        screen.getByTestId("earn-withdraw-amount-card-available-balance"),
      );
      await flush();

      expect(
        findMockSheet(WithdrawLiquidityBottomSheet)?.ref.present,
      ).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Why can't I withdraw?")).toBeTruthy();
    });
  });

  describe("an amount above the limits", () => {
    it("says how much the pool can pay out, with Review withdraw off", async () => {
      const screen = await renderAfterRead(liquidityRead(usdc("280")));

      typeAmount(screen, "300");

      toastWith({
        variant: "error",
        title: ABOVE_LIQUIDITY("280"),
        toastId: "earn-insufficient-balance",
        duration: 3000,
      });
      expect(screen.getByTestId("earn-withdraw-amount-cta")).toBeDisabled();
    });

    it("says what Deposit says above the position", async () => {
      const screen = await renderAfterRead(liquidityRead(usdc("280")));

      typeAmount(screen, "600");

      toastWith({
        title: "Insufficient balance. Maximum spendable: 500.12 USDC",
        toastId: "earn-insufficient-balance",
      });
      expect(screen.getByTestId("earn-withdraw-amount-cta")).toBeDisabled();
    });

    it("takes the message down once the amount fits", async () => {
      const screen = await renderAfterRead(liquidityRead(usdc("280")));

      typeAmount(screen, "300");
      typeAmount(screen, "200");

      expect(mockDismissToast).toHaveBeenCalledWith(
        "earn-insufficient-balance",
      );
      expect(screen.getByTestId("earn-withdraw-amount-cta")).not.toBeDisabled();
    });
  });

  describe("Review withdraw", () => {
    it("decides on the amount, with a submit-stage read it keeps and the row's buckets", async () => {
      const screen = await renderAfterRead(null);
      typeAmount(screen, "300");
      mockDecide.mockReturnValueOnce(new Promise(() => {}));

      fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
      await flush();

      const [{ amountRaw, readAvailable, simulate }] = mockDecide.mock.calls[0];
      expect(amountRaw).toBe(usdc("300"));

      mockRead.mockResolvedValueOnce(liquidityRead(usdc("200")));
      await act(async () => {
        await readAvailable();
      });
      expect(mockRead).toHaveBeenLastCalledWith({
        poolId: POOL_ID,
        assetId: USDC_SAC,
        publicKey: "GACCOUNT",
        network: NETWORKS.PUBLIC,
      });
      expectAvailable(screen, "200 USDC available");

      mockSimulate.mockResolvedValueOnce({
        ok: true,
        preparedXdr: XDR,
        scanResult: null,
      });
      await act(async () => {
        await simulate();
      });
      expect(mockSimulate).toHaveBeenCalledWith({
        senderAddress: "GACCOUNT",
        poolId: POOL_ID,
        assetId: USDC_SAC,
        amountRaw: usdc("300"),
        totalRaw: usdc("500.12"),
        collateralRaw: usdc("300.12"),
        plainRaw: usdc("200"),
        network: NETWORKS.PUBLIC,
        transactionFee: "0.00001",
        transactionTimeout:
          useTransactionSettingsStore.getState().transactionTimeout,
      });
    });

    it("opens Review for the built withdrawal", async () => {
      const screen = await renderAfterRead(null);

      await tapReview(screen, "300", {
        kind: "review",
        scanResult: null,
      });

      expect(reviewSheet()?.ref.present).toHaveBeenCalledTimes(1);
      expect(reviewProps().mode).toBe("normal");
      expect(reviewProps().amountText).toBe("300");
      expect(reviewProps().poolName).toBe("Fixed v2.1");
      expect(
        screen.getByTestId("earn-withdraw-review-position"),
      ).toHaveTextContent("500.12 → 200.12 USDC");
      expect(screen.getByTestId("earn-withdraw-review-pool")).toHaveTextContent(
        "Fixed v2.1 Pool",
      );
    });

    it("opens Review in its warning state with the number the read found", async () => {
      const screen = await renderAfterRead(null);

      await tapReview(screen, "300", {
        kind: "warning",
        availableRaw: usdc("200"),
      });

      expect(reviewSheet()?.ref.present).toHaveBeenCalledTimes(1);
      expect(reviewProps().mode).toBe("warning");
      expect(screen.getByText("Available liquidity changed")).toBeTruthy();
      expect(
        screen.getByTestId("earn-withdraw-review-alert-body"),
      ).toHaveTextContent(ABOVE_LIQUIDITY("200"));
    });

    it("says a shortfall its read finds once, in the warning, and the limit's toast after an edit", async () => {
      const screen = await renderAfterRead(null);
      typeAmount(screen, "300");
      decideForReal();
      mockRead.mockResolvedValueOnce(liquidityRead(usdc("280")));

      fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
      await flush();

      expect(reviewProps().mode).toBe("warning");
      expect(
        screen.getByTestId("earn-withdraw-review-alert-body"),
      ).toHaveTextContent(ABOVE_LIQUIDITY("280"));
      expectAvailable(screen, "280 USDC available");
      expect(mockShowToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ toastId: "earn-insufficient-balance" }),
      );

      act(() => {
        reviewProps().onBackToEdit();
      });
      typeAmount(screen, "290");

      toastWith({
        title: ABOVE_LIQUIDITY("280"),
        toastId: "earn-insufficient-balance",
      });
    });

    // Max on a limited pool, then Review a few ledgers later: interest has
    // lowered what the read offers below the amount, but the pool can still
    // pay it.
    it("opens Review for an amount the pool can still pay though its read offers less, keeping the limit, with Review withdraw still on after Cancel", async () => {
      const screen = await renderAfterRead(
        liquidityRead(usdc("300"), usdc("300.91")),
      );
      fireEvent.press(screen.getByTestId("percentage-100"));
      expect(amountValue(screen)).toBe("300");
      decideForReal();
      mockRead.mockResolvedValueOnce(
        liquidityRead(usdc("299.95"), usdc("300.86")),
      );
      mockSimulate.mockResolvedValueOnce({
        ok: true,
        preparedXdr: XDR,
        scanResult: null,
      });

      fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
      await flush();

      expect(mockSimulate).toHaveBeenCalledTimes(1);
      expect(reviewSheet()?.ref.present).toHaveBeenCalledTimes(1);
      expect(reviewProps().mode).toBe("normal");
      expectAvailable(screen, "300 USDC available");
      expect(
        (
          reviewSheet()?.props as {
            bottomSheetModalProps: { accessible: boolean };
          }
        ).bottomSheetModalProps.accessible,
      ).toBe(false);

      act(() => {
        reviewProps().onCancel();
      });
      act(() => {
        (
          reviewSheet()?.props as {
            bottomSheetModalProps: { onDismiss: () => void };
          }
        ).bottomSheetModalProps.onDismiss();
      });

      expect(amountValue(screen)).toBe("300");
      expectAvailable(screen, "300 USDC available");
      expect(screen.getByTestId("earn-withdraw-amount-cta")).not.toBeDisabled();
      expect(mockShowToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ toastId: "earn-insufficient-balance" }),
      );
    });

    it("says a shortfall the read after the pool's liquidity refusal finds once too", async () => {
      const screen = await renderAfterRead(null);
      typeAmount(screen, "300");
      decideForReal();
      mockRead
        .mockResolvedValueOnce(liquidityRead(usdc("400")))
        .mockResolvedValueOnce(liquidityRead(usdc("200")));
      mockSimulate.mockResolvedValueOnce({
        ok: false,
        contractErrorCode: 1207,
        message: "HostError: Error(Contract, #1207)",
      });

      fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
      await flush();

      expect(reviewProps().mode).toBe("warning");
      expect(
        screen.getByTestId("earn-withdraw-review-alert-body"),
      ).toHaveTextContent(ABOVE_LIQUIDITY("200"));
      expect(mockShowToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ toastId: "earn-insufficient-balance" }),
      );
    });

    it("explains the warning's limit from its alert", async () => {
      const screen = await renderAfterRead(null);
      await tapReview(screen, "300", {
        kind: "warning",
        availableRaw: BigInt(0),
      });

      act(() => {
        reviewProps().onAlertPress();
      });

      expect(
        findMockSheet(WithdrawLiquidityBottomSheet)?.ref.present,
      ).toHaveBeenCalledTimes(1);
      expect(
        screen.getAllByText("Why can't I withdraw?").length,
      ).toBeGreaterThan(0);
    });

    it.each([
      [
        "poolRefused",
        "The pool can't process this withdrawal right now. Try again later.",
      ],
      [
        "poolRefusedSmaller",
        "The pool can't process this withdrawal right now. Please try again with a smaller amount.",
      ],
      ["addTrustline", "Add USDC to your wallet to withdraw it."],
    ])("says why the pool refused it (%s)", async (error, title) => {
      const screen = await renderAfterRead(null);

      await tapReview(screen, "300", { kind: "error", error });

      toastWith({
        variant: "error",
        title,
        toastId: "earn-simulate-failed",
        duration: 0,
      });
      expect(reviewSheet()).toBeUndefined();
    });

    it("decides once for a second tap while the first runs", async () => {
      const screen = await renderAfterRead(null);
      typeAmount(screen, "300");
      mockDecide.mockReturnValue(new Promise(() => {}));
      const cta = screen.getByTestId("earn-withdraw-amount-cta");

      // Both before the screen re-renders.
      act(() => {
        fireEvent.press(cta);
        fireEvent.press(cta);
      });
      await flush();

      expect(mockDecide).toHaveBeenCalledTimes(1);
    });

    it("shows nothing once the screen has closed", async () => {
      const screen = await renderAfterRead(null);
      typeAmount(screen, "300");
      let decide: (decision: unknown) => void = () => {};
      mockDecide.mockReturnValueOnce(
        new Promise((resolve) => {
          decide = resolve;
        }),
      );
      fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
      await flush();

      screen.unmount();
      decide({ kind: "error", error: "poolRefused" });
      await flush();

      expect(mockShowToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ toastId: "earn-simulate-failed" }),
      );
      expect(reviewSheet()).toBeUndefined();
    });
  });

  describe("not enough XLM for the fee", () => {
    const FEE_BODY =
      "You don't have enough available XLM to cover the transaction fee. Add XLM to continue with your withdrawal.";

    it("asks for XLM before reading or building anything", async () => {
      useBalancesStore.setState({
        pricedBalances: pricedUsdcBalance(25) as never,
      });
      const screen = await renderAfterRead(null);
      typeAmount(screen, "100");

      fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
      await flush();

      expect(
        findMockSheet(NotEnoughTokenBottomSheet)?.ref.present,
      ).toHaveBeenCalledTimes(1);
      expect(
        within(screen.getByTestId("not-enough-token-bottom-sheet")).getByText(
          FEE_BODY,
        ),
      ).toBeTruthy();
      expect(mockDecide).not.toHaveBeenCalled();
      expect(mockSimulate).not.toHaveBeenCalled();
      // Only the screen's own read, on open.
      expect(mockRead).toHaveBeenCalledTimes(1);
    });

    it("asks for XLM when the built withdrawal's fee doesn't fit", async () => {
      // 0.05 XLM spendable against a 0.0546 XLM resource fee.
      useBalancesStore.setState({
        pricedBalances: {
          ...pricedUsdcBalance(25),
          XLM: XLM_BALANCE("1.55001"),
        } as never,
      });
      useTransactionBuilderStore.setState({ sorobanResourceFeeXlm: "0.0546" });
      const screen = await renderAfterRead(null);

      await tapReview(screen, "100", {
        kind: "review",
        scanResult: null,
      });

      expect(
        findMockSheet(NotEnoughTokenBottomSheet)?.ref.present,
      ).toHaveBeenCalledTimes(1);
      expect(reviewSheet()).toBeUndefined();
    });
  });

  describe("the fiat amount", () => {
    it("offers the fiat toggle for a priced token", async () => {
      const screen = await renderAfterRead(null);

      expect(
        screen.getByTestId("earn-withdraw-amount-fiat-toggle"),
      ).toBeTruthy();
    });

    it("offers no fiat toggle without a price", async () => {
      useBalancesStore.setState({
        pricedBalances: { XLM: XLM_BALANCE("10") } as never,
      });

      const screen = await renderAfterRead(null);

      expect(
        screen.queryByTestId("earn-withdraw-amount-fiat-toggle"),
      ).toBeNull();
    });
  });

  it("keeps every digit of an 18-decimal token", async () => {
    setRows([
      usdcRow({
        assetId: FOO_CONTRACT,
        code: "FOO",
        issuer: FOO_CONTRACT,
        decimals: 18,
        suppliedTokens: "200000000",
        collateralTokens: "200000000",
        plainSupplyTokens: "0",
      }),
    ]);
    mockRead.mockResolvedValueOnce(
      liquidityRead(BigInt("123456789123456789123456789")),
    );
    const screen = renderWithProviders(screenElement(FOO_CONTRACT, "FOO"));
    await flush();

    fireEvent.press(screen.getByTestId("percentage-100"));

    expect(amountValue(screen)).toBe("123456789.123456789123456789");
  });

  describe("Confirm", () => {
    const openNormalReview = async (scanResult: unknown = null) => {
      const screen = await renderAfterRead(null);
      await tapReview(screen, "300", {
        kind: "review",
        scanResult,
      });
      return screen;
    };

    it("submits the withdrawal Review showed, with the row's amounts", async () => {
      await openNormalReview();

      act(() => {
        reviewProps().onConfirm();
      });

      expect(reviewSheet()?.ref.dismiss).toHaveBeenCalledTimes(1);
      expect(mockSubmit).toHaveBeenCalledWith({
        poolId: POOL_ID,
        assetId: USDC_SAC,
        tokenCode: "USDC",
        amountText: "300",
        amountRaw: usdc("300"),
        totalRaw: usdc("500.12"),
        collateralRaw: usdc("300.12"),
        plainRaw: usdc("200"),
        beforeTokens: "500.12",
        transactionFee: "0.00001",
        transactionTimeout:
          useTransactionSettingsStore.getState().transactionTimeout,
        // The user's own USDC, priced: the outcome's USD value falls back to
        // the price this screen showed.
        token: pricedUsdcBalance(25)[`USDC:${USDC_ISSUER}`],
      });
    });

    // The biometric Confirm stays enabled while it verifies, so a second
    // press can land before the system's prompt covers the screen.
    it("signs and submits once for a second Confirm in the same Review", async () => {
      await openNormalReview();
      const { onConfirm } = reviewProps();

      act(() => {
        onConfirm();
      });
      act(() => {
        onConfirm();
      });

      expect(mockSubmit).toHaveBeenCalledTimes(1);
      expect(reviewSheet()?.ref.dismiss).toHaveBeenCalledTimes(1);
    });

    it("confirms again in the Review a retry opens after a failure", async () => {
      const screen = await openNormalReview();
      act(() => {
        reviewProps().onConfirm();
      });
      failSubmit(screen, { kind: "other", availableRaw: null });

      await tapReview(screen, "300", {
        kind: "review",
        scanResult: null,
      });
      act(() => {
        reviewProps().onConfirm();
      });

      expect(mockSubmit).toHaveBeenCalledTimes(2);
    });

    it("submits the position's token when the user holds none of it", async () => {
      useBalancesStore.setState({
        pricedBalances: { XLM: XLM_BALANCE("10") } as never,
      });
      await openNormalReview();

      act(() => {
        reviewProps().onConfirm();
      });

      expect(mockSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          token: { code: "USDC", issuer: { key: USDC_ISSUER } },
        }),
      );
    });

    it("reports leaving Review without confirming as a rejection", async () => {
      await openNormalReview();

      act(() => {
        reviewProps().onCancel();
      });
      expect(reviewSheet()?.ref.dismiss).toHaveBeenCalledTimes(1);

      act(() => {
        (
          reviewSheet()?.props as {
            bottomSheetModalProps: { onDismiss: () => void };
          }
        ).bottomSheetModalProps.onDismiss();
      });

      expect(
        mockAnalytics.trackInternalSignedTransactionRejected,
      ).toHaveBeenCalledTimes(1);
    });

    it("reports no rejection for a warning, which had nothing to sign", async () => {
      const screen = await renderAfterRead(null);
      await tapReview(screen, "300", {
        kind: "warning",
        availableRaw: usdc("200"),
      });

      act(() => {
        reviewProps().onBackToEdit();
      });
      expect(reviewSheet()?.ref.dismiss).toHaveBeenCalledTimes(1);

      act(() => {
        (
          reviewSheet()?.props as {
            bottomSheetModalProps: { onDismiss: () => void };
          }
        ).bottomSheetModalProps.onDismiss();
      });

      expect(
        mockAnalytics.trackInternalSignedTransactionRejected,
      ).not.toHaveBeenCalled();
    });

    // Review's security banner opens Blockaid's details over Review.
    describe("from the security sheet", () => {
      const openSecuritySheet = () =>
        act(() => {
          reviewProps().onSecurityWarningPress();
        });

      // Review's Confirm, with its biometric prompt, stays the only way to
      // sign a withdrawal Blockaid couldn't scan.
      it("only closes it on Continue for an unable-to-scan verdict, signing nothing", async () => {
        await openNormalReview();
        openSecuritySheet();
        expect(securityProps().proceedAnywayText).toBe("Continue");

        act(() => {
          securityProps().onProceedAnyway();
        });

        expect(mockSubmit).not.toHaveBeenCalled();
        expect(securitySheet()?.ref.dismiss).toHaveBeenCalledTimes(1);
        expect(reviewSheet()?.ref.dismiss).not.toHaveBeenCalled();
      });

      it("submits once on Confirm anyway for a Malicious verdict, as Review's Confirm does", async () => {
        await openNormalReview({ validation: { result_type: "Malicious" } });
        openSecuritySheet();
        expect(securityProps().proceedAnywayText).toBe("Confirm anyway");
        const { onProceedAnyway } = securityProps();

        act(() => {
          onProceedAnyway();
        });
        act(() => {
          onProceedAnyway();
        });

        expect(mockSubmit).toHaveBeenCalledTimes(1);
        expect(mockSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            amountText: "300",
            amountRaw: usdc("300"),
          }),
        );
        expect(reviewSheet()?.ref.dismiss).toHaveBeenCalledTimes(1);
        expect(securitySheet()?.ref.dismiss).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe("a settings change in Review", () => {
    const changeSettings = () =>
      act(() => {
        (
          findMockSheet(TransactionSettingsBottomSheet)?.props
            .customContent as React.ReactElement<{
            onSettingsChange: () => void;
          }>
        ).props.onSettingsChange();
      });

    it("rebuilds the withdrawal with the saved fee", async () => {
      const screen = await renderAfterRead(null);
      await tapReview(screen, "300", {
        kind: "review",
        scanResult: null,
      });
      mockSimulate.mockResolvedValueOnce({
        ok: true,
        preparedXdr: XDR,
        scanResult: null,
      });
      useTransactionSettingsStore.setState({ transactionFee: "0.001" });

      changeSettings();
      await flush();

      expect(mockSimulate).toHaveBeenCalledWith(
        expect.objectContaining({
          amountRaw: usdc("300"),
          transactionFee: "0.001",
        }),
      );
      expect(reviewSheet()?.ref.dismiss).not.toHaveBeenCalled();
    });

    it("reports the fee a saved setting leaves uncovered once, as Review closes for it", async () => {
      // 0.05 XLM spendable: enough for the fee built at the tap, not for the
      // one rebuilt.
      useBalancesStore.setState({
        pricedBalances: {
          ...pricedUsdcBalance(25),
          XLM: XLM_BALANCE("1.55001"),
        } as never,
      });
      useTransactionBuilderStore.setState({ sorobanResourceFeeXlm: "0.01" });
      const screen = await renderAfterRead(null);
      await tapReview(screen, "300", {
        kind: "review",
        scanResult: null,
      });
      mockSimulate.mockResolvedValueOnce({
        ok: true,
        preparedXdr: XDR,
        scanResult: null,
      });
      useTransactionBuilderStore.setState({ sorobanResourceFeeXlm: "0.0546" });

      changeSettings();
      await flush();
      expect(reviewSheet()?.ref.dismiss).toHaveBeenCalledTimes(1);
      act(() => {
        (
          reviewSheet()?.props as {
            bottomSheetModalProps: { onDismiss: () => void };
          }
        ).bottomSheetModalProps.onDismiss();
      });
      await flush();

      expect(
        findMockSheet(NotEnoughTokenBottomSheet)?.ref.present,
      ).toHaveBeenCalledTimes(1);
      expect(tracked("earn.withdraw_xlm_fee_insufficient_shown")).toEqual([
        {
          protocol: "blend",
          asset_code: "USDC",
          pool_id: POOL_ID,
          reason: "fee_not_covered",
        },
      ]);
    });

    it("rebuilds nothing in the warning state", async () => {
      const screen = await renderAfterRead(null);
      await tapReview(screen, "300", {
        kind: "warning",
        availableRaw: usdc("200"),
      });

      changeSettings();
      await flush();

      expect(mockSimulate).not.toHaveBeenCalled();
    });

    describe("a rebuild whose simulation fails", () => {
      const SIMULATION_FAILED = {
        protocol: "blend",
        asset_code: "USDC",
        pool_id: POOL_ID,
      };

      /** Review is open for a built 300 USDC withdrawal. */
      const openReview = async () => {
        const screen = await renderAfterRead(null);
        await tapReview(screen, "300", {
          kind: "review",
          scanResult: null,
        });
        return screen;
      };

      it.each([
        {
          failure: "the pool's refusal, with any address masked",
          result: {
            ok: false,
            contractErrorCode: 1205,
            message: `HostError: pool ${POOL_ID} Error(Contract, #1205)`,
          },
          reasonCode: "HostError: pool C*** Error(Contract, #1205)",
        },
        {
          failure: "the signing guard's refusal, as an unexpected transaction",
          result: {
            ok: false,
            contractErrorCode: null,
            message: "unexpected_transaction",
          },
          reasonCode: "unexpected_transaction",
        },
        {
          failure: "a failure the builder kept no message for, as unknown",
          result: { ok: false, contractErrorCode: null, message: null },
          reasonCode: "unknown",
        },
      ])(
        "is reported once, as a Review tap's is: $failure",
        async ({ result, reasonCode }) => {
          await openReview();
          mockSimulate.mockResolvedValueOnce(result);
          useTransactionSettingsStore.setState({ transactionFee: "0.001" });

          changeSettings();
          await flush();

          expect(mockSimulate).toHaveBeenCalledTimes(1);
          expect(tracked("earn.withdraw_simulation_failed")).toEqual([
            { ...SIMULATION_FAILED, reason_code: reasonCode },
          ]);
          // Never as a deposit.
          expect(tracked("earn.deposit_simulation_failed")).toEqual([]);
        },
      );

      it("is reported even when the screen closed before it settled", async () => {
        const screen = await openReview();
        let finishSimulation: (result: unknown) => void = () => {};
        mockSimulate.mockReturnValueOnce(
          new Promise((resolve) => {
            finishSimulation = resolve;
          }),
        );
        changeSettings();
        await flush();

        screen.unmount();
        finishSimulation({
          ok: false,
          contractErrorCode: 1205,
          message: "HostError: Error(Contract, #1205)",
        });
        await flush();

        expect(tracked("earn.withdraw_simulation_failed")).toEqual([
          {
            ...SIMULATION_FAILED,
            reason_code: "HostError: Error(Contract, #1205)",
          },
        ]);
        expect(mockShowToast).not.toHaveBeenCalledWith(
          expect.objectContaining({ toastId: "earn-simulate-failed" }),
        );
      });

      it("isn't reported for a rebuild that succeeds", async () => {
        await openReview();
        mockSimulate.mockResolvedValueOnce({
          ok: true,
          preparedXdr: XDR,
          scanResult: null,
        });
        useTransactionSettingsStore.setState({ transactionFee: "0.001" });

        changeSettings();
        await flush();

        expect(mockSimulate).toHaveBeenCalledTimes(1);
        expect(tracked("earn.withdraw_simulation_failed")).toEqual([]);
      });
    });
  });

  describe("after Confirm", () => {
    it("comes back with the amount kept when liquidity changed, holding the limit message until the amount changes", async () => {
      const screen = await renderAfterRead(null);
      await tapReview(screen, "300", {
        kind: "review",
        scanResult: null,
      });
      act(() => {
        reviewProps().onConfirm();
      });

      mockTransaction = {
        status: "error",
        transactionHash: null,
        failure: { kind: "liquidity", availableRaw: usdc("200") },
      };
      screen.rerender(screenElement());
      mockTransaction = IDLE;
      screen.rerender(screenElement());

      expect(mockReset).toHaveBeenCalledTimes(1);
      toastWith({
        variant: "error",
        title:
          "Transaction failed due to liquidity change, please try again with a smaller amount.",
        toastId: "earn-withdraw-failed",
        duration: 0,
      });
      expect(amountValue(screen)).toBe("300");
      expectAvailable(screen, "200 USDC available");
      expect(screen.getByTestId("earn-withdraw-amount-cta")).toBeDisabled();
      expect(mockShowToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ toastId: "earn-insufficient-balance" }),
      );

      // The amount is above the limit now, so no tap takes the toast down.
      mockDismissToast.mockClear();
      fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
      await flush();
      expect(mockDismissToast).not.toHaveBeenCalledWith("earn-withdraw-failed");

      typeAmount(screen, "250");

      toastWith({
        title: ABOVE_LIQUIDITY("200"),
        toastId: "earn-insufficient-balance",
      });
      expect(mockDismissToast).toHaveBeenCalledWith("earn-withdraw-failed");
    });

    it("says any other failure didn't go through", async () => {
      mockTransaction = {
        status: "error",
        transactionHash: null,
        failure: { kind: "other", availableRaw: null },
      };

      await renderAfterRead(null);

      toastWith({
        variant: "error",
        title: "Your withdrawal didn't go through. Try again.",
        toastId: "earn-withdraw-failed",
        duration: 0,
      });
      expect(mockReset).toHaveBeenCalledTimes(1);
    });

    // The toast is about the attempt that failed, so it mustn't stay up over
    // the next one's Review and processing screen.
    describe("a retry with the same amount", () => {
      const failConfirm = async () => {
        const screen = await renderAfterRead(null);
        await tapReview(screen, "300", {
          kind: "review",
          scanResult: null,
        });
        act(() => {
          reviewProps().onConfirm();
        });
        failSubmit(screen, { kind: "other", availableRaw: null });
        toastWith({
          title: "Your withdrawal didn't go through. Try again.",
          toastId: "earn-withdraw-failed",
        });
        mockDismissToast.mockClear();
        return screen;
      };

      it("takes the failure's toast down once Review withdraw is tapped", async () => {
        const screen = await failConfirm();
        mockDecide.mockResolvedValueOnce({
          kind: "review",
          scanResult: null,
        });

        fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
        await flush();

        expect(amountValue(screen)).toBe("300");
        expect(mockDismissToast.mock.calls).toEqual([
          ["earn-simulate-failed"],
          ["earn-withdraw-failed"],
        ]);
        expect(reviewSheet()?.ref.present).toHaveBeenCalledTimes(2);
      });

      it("leaves it up when a guard stops the tap", async () => {
        const screen = await failConfirm();
        // No XLM left for the fee.
        act(() => {
          useBalancesStore.setState((state) => ({
            pricedBalances: {
              ...state.pricedBalances,
              XLM: XLM_BALANCE("0"),
            } as never,
          }));
        });

        fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
        await flush();

        expect(
          findMockSheet(NotEnoughTokenBottomSheet)?.ref.present,
        ).toHaveBeenCalledTimes(1);
        expect(mockDecide).toHaveBeenCalledTimes(1);
        expect(mockDismissToast).not.toHaveBeenCalled();
      });
    });

    it("goes Home to the Positions tab on Done", async () => {
      mockTransaction = {
        status: "success",
        transactionHash: "hash",
        failure: null,
      };
      const screen = await renderAfterRead(null);

      fireEvent.press(screen.getByTestId("earn-processing-done"));

      expect(useHomeTabsStore.getState().activeTab).toBe(TabType.POSITIONS);
      expect(navigation.reset).toHaveBeenCalledWith({
        index: 0,
        routes: [
          {
            name: ROOT_NAVIGATOR_ROUTES.MAIN_TAB_STACK,
            state: { routes: [{ name: MAIN_TAB_ROUTES.TAB_HOME }], index: 0 },
          },
        ],
      });
    });

    it("can't be left by going back while it submits, only closed to Positions", async () => {
      mockTransaction = {
        status: "submitting",
        transactionHash: null,
        failure: null,
      };
      const screen = await renderAfterRead(null);

      expect(navigation.setOptions).toHaveBeenLastCalledWith({
        gestureEnabled: false,
      });
      expect(parentNavigation.setOptions).toHaveBeenLastCalledWith({
        gestureEnabled: false,
      });

      fireEvent.press(screen.getByTestId("earn-processing-close"));

      expect(mockAbandon).toHaveBeenCalledTimes(1);
      expect(useHomeTabsStore.getState().activeTab).toBe(TabType.POSITIONS);
      expect(navigation.reset).toHaveBeenCalledTimes(1);
    });
  });

  // Each step is reported once per occurrence, through Earn's tracker, as
  // Deposit's are, with the pool it's in.
  describe("analytics", () => {
    const POOL_EVENT = {
      protocol: "blend",
      asset_code: "USDC",
      pool_id: POOL_ID,
    };

    describe("Max", () => {
      it.each([
        ["while the whole position can be withdrawn", null, false],
        ["when liquidity limits it", liquidityRead(usdc("280")), true],
      ])(
        "is reported once, saying whether liquidity limited it, %s",
        async (_, available, limited) => {
          const screen = await renderAfterRead(available);

          fireEvent.press(screen.getByTestId("percentage-100"));

          expect(tracked("earn.withdraw_max_amount_selected")).toEqual([
            { ...POOL_EVENT, limited },
          ]);
          // Never as a deposit.
          expect(tracked("earn.deposit_max_amount_selected")).toEqual([]);
        },
      );

      // The chips show only while the field holds no amount, so Max can be
      // tapped on its own amount only when that amount is 0.
      it("is not reported when Max leaves the field at 0, however often it's tapped", async () => {
        const screen = await renderAfterRead(liquidityRead(BigInt(0)));

        fireEvent.press(screen.getByTestId("percentage-100"));
        fireEvent.press(screen.getByTestId("percentage-100"));

        expect(tracked("earn.withdraw_max_amount_selected")).toEqual([]);
      });

      it("is reported again once the amount is cleared after Max", async () => {
        const screen = await renderAfterRead(null);

        fireEvent.press(screen.getByTestId("percentage-100"));
        typeAmount(screen, "");
        fireEvent.press(screen.getByTestId("percentage-100"));

        expect(tracked("earn.withdraw_max_amount_selected")).toEqual([
          { ...POOL_EVENT, limited: false },
          { ...POOL_EVENT, limited: false },
        ]);
      });

      it("is the only chip reported", async () => {
        const screen = await renderAfterRead(null);

        fireEvent.press(screen.getByTestId("percentage-25"));
        typeAmount(screen, "");
        fireEvent.press(screen.getByTestId("percentage-50"));

        expect(tracked("earn.withdraw_max_amount_selected")).toEqual([]);
      });
    });

    it("reports the limit's explanation from the available text once, with the sheet", async () => {
      const screen = await renderAfterRead(liquidityRead(usdc("280")));

      fireEvent.press(
        screen.getByTestId("earn-withdraw-amount-card-available-balance"),
      );
      await flush();

      expect(tracked("earn.withdraw_limited_info_opened")).toEqual([
        { ...POOL_EVENT, sheet: "limited", source: "amount_screen" },
      ]);
    });

    it("reports the warning's explanation from Review", async () => {
      const screen = await renderAfterRead(null);
      await tapReview(screen, "300", {
        kind: "warning",
        availableRaw: BigInt(0),
      });

      act(() => {
        reviewProps().onAlertPress();
      });

      expect(tracked("earn.withdraw_limited_info_opened")).toEqual([
        { ...POOL_EVENT, sheet: "unavailable", source: "review" },
      ]);
    });

    describe("Review", () => {
      it("is tracked as the withdrawal's own view", async () => {
        const screen = await renderAfterRead(null);

        await tapReview(screen, "300", {
          kind: "review",
          scanResult: null,
        });

        expect(
          (reviewSheet()?.props as Record<string, unknown>).analyticsEvent,
        ).toBe(AnalyticsEvent.VIEW_EARN_WITHDRAW_REVIEW);
        expect(tracked("earn.withdraw_liquidity_changed_shown")).toEqual([]);
      });

      it("reports its warning once, however often it re-renders", async () => {
        const screen = await renderAfterRead(null);

        await tapReview(screen, "300", {
          kind: "warning",
          availableRaw: usdc("200"),
        });
        screen.rerender(screenElement());
        screen.rerender(screenElement());

        expect(tracked("earn.withdraw_liquidity_changed_shown")).toEqual([
          POOL_EVENT,
        ]);
      });
    });

    describe("a failed simulation", () => {
      const tapWithSimulation = async (
        screen: Screen,
        result: Record<string, unknown>,
      ) => {
        decideForReal();
        mockRead.mockResolvedValueOnce(liquidityRead(usdc("400")));
        mockSimulate.mockResolvedValueOnce(result);
        fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
        await flush();
      };

      it("is reported once per tap, with any address masked", async () => {
        const screen = await renderAfterRead(null);
        typeAmount(screen, "300");
        const refusal = {
          ok: false,
          contractErrorCode: 1205,
          message: `HostError: pool ${POOL_ID} Error(Contract, #1205)`,
        };

        await tapWithSimulation(screen, refusal);
        await tapWithSimulation(screen, refusal);

        expect(tracked("earn.withdraw_simulation_failed")).toEqual([
          {
            ...POOL_EVENT,
            reason_code: "HostError: pool C*** Error(Contract, #1205)",
          },
          {
            ...POOL_EVENT,
            reason_code: "HostError: pool C*** Error(Contract, #1205)",
          },
        ]);
        // Never as a deposit.
        expect(tracked("earn.deposit_simulation_failed")).toEqual([]);
      });

      it("is reported once for the pool's liquidity refusal, though the tap reads liquidity twice", async () => {
        const screen = await renderAfterRead(null);
        typeAmount(screen, "300");
        decideForReal();
        mockRead
          .mockResolvedValueOnce(liquidityRead(usdc("400")))
          .mockResolvedValueOnce(liquidityRead(usdc("200")));
        mockSimulate.mockResolvedValueOnce({
          ok: false,
          contractErrorCode: 1207,
          message: "HostError: Error(Contract, #1207)",
        });

        fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
        await flush();

        expect(reviewProps().mode).toBe("warning");
        expect(tracked("earn.withdraw_simulation_failed")).toEqual([
          { ...POOL_EVENT, reason_code: "HostError: Error(Contract, #1207)" },
        ]);
        expect(tracked("earn.withdraw_liquidity_changed_shown")).toEqual([
          POOL_EVENT,
        ]);
      });

      it("reports the signing guard's refusal as an unexpected transaction", async () => {
        const screen = await renderAfterRead(null);
        typeAmount(screen, "300");

        await tapWithSimulation(screen, {
          ok: false,
          contractErrorCode: null,
          message: "unexpected_transaction",
        });

        expect(tracked("earn.withdraw_simulation_failed")).toEqual([
          { ...POOL_EVENT, reason_code: "unexpected_transaction" },
        ]);
      });

      it("reports a failure the builder kept no message for as unknown", async () => {
        const screen = await renderAfterRead(null);
        typeAmount(screen, "300");

        await tapWithSimulation(screen, {
          ok: false,
          contractErrorCode: null,
          message: null,
        });

        expect(tracked("earn.withdraw_simulation_failed")).toEqual([
          { ...POOL_EVENT, reason_code: "unknown" },
        ]);
      });

      it("is reported even when the screen closed before the tap decided", async () => {
        const screen = await renderAfterRead(null);
        typeAmount(screen, "300");
        decideForReal();
        mockRead.mockResolvedValueOnce(liquidityRead(usdc("400")));
        let finishSimulation: (result: unknown) => void = () => {};
        mockSimulate.mockReturnValueOnce(
          new Promise((resolve) => {
            finishSimulation = resolve;
          }),
        );
        fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
        await flush();

        screen.unmount();
        finishSimulation({
          ok: false,
          contractErrorCode: 1205,
          message: "HostError: Error(Contract, #1205)",
        });
        await flush();

        expect(tracked("earn.withdraw_simulation_failed")).toHaveLength(1);
        expect(mockShowToast).not.toHaveBeenCalledWith(
          expect.objectContaining({ toastId: "earn-simulate-failed" }),
        );
      });

      it("isn't reported for a tap that simulated nothing", async () => {
        const screen = await renderAfterRead(null);
        typeAmount(screen, "300");
        decideForReal();
        mockRead.mockResolvedValueOnce(liquidityRead(usdc("200")));

        fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
        await flush();

        expect(mockSimulate).not.toHaveBeenCalled();
        expect(tracked("earn.withdraw_simulation_failed")).toEqual([]);
      });
    });

    describe("not enough XLM for the fee", () => {
      it("is reported once when there's no XLM to speak of", async () => {
        useBalancesStore.setState({
          pricedBalances: pricedUsdcBalance(25) as never,
        });
        const screen = await renderAfterRead(null);
        typeAmount(screen, "100");

        fireEvent.press(screen.getByTestId("earn-withdraw-amount-cta"));
        await flush();

        expect(tracked("earn.withdraw_xlm_fee_insufficient_shown")).toEqual([
          { ...POOL_EVENT, reason: "no_xlm" },
        ]);
        // Never as a deposit.
        expect(tracked("earn.deposit_xlm_fee_insufficient_shown")).toEqual([]);
      });

      it("is reported once when the built withdrawal's fee doesn't fit", async () => {
        useBalancesStore.setState({
          pricedBalances: {
            ...pricedUsdcBalance(25),
            XLM: XLM_BALANCE("1.55001"),
          } as never,
        });
        useTransactionBuilderStore.setState({
          sorobanResourceFeeXlm: "0.0546",
        });
        const screen = await renderAfterRead(null);

        await tapReview(screen, "100", {
          kind: "review",
          scanResult: null,
        });

        expect(tracked("earn.withdraw_xlm_fee_insufficient_shown")).toEqual([
          { ...POOL_EVENT, reason: "fee_not_covered" },
        ]);
      });
    });

    it("reports closing the processing screen once, as a withdrawal", async () => {
      mockTransaction = {
        status: "submitting",
        transactionHash: null,
        failure: null,
      };
      const screen = await renderAfterRead(null);

      fireEvent.press(screen.getByTestId("earn-processing-close"));

      expect(tracked("earn.withdraw_processing_dismissed")).toEqual([
        POOL_EVENT,
      ]);
      expect(tracked("earn.deposit_processing_dismissed")).toEqual([]);
    });

    it("reports no dismissal for Done", async () => {
      mockTransaction = {
        status: "success",
        transactionHash: "hash",
        failure: null,
      };
      const screen = await renderAfterRead(null);

      fireEvent.press(screen.getByTestId("earn-processing-done"));

      expect(tracked("earn.withdraw_processing_dismissed")).toEqual([]);
    });
  });

  describe("without the row", () => {
    it("closes when the position is gone on open", async () => {
      setRows([]);

      renderWithProviders(screenElement());
      await flush();

      expect(navigation.goBack).toHaveBeenCalledTimes(1);
      expect(mockRead).not.toHaveBeenCalled();
    });

    it("closes when the token's decimals are unknown", async () => {
      setRows([
        usdcRow({
          decimals: null,
          suppliedTokens: null,
          collateralTokens: "0",
          plainSupplyTokens: "0",
        }),
      ]);

      renderWithProviders(screenElement());
      await flush();

      expect(navigation.goBack).toHaveBeenCalledTimes(1);
    });

    it("keeps the row it opened with while positions re-poll", async () => {
      const screen = await renderAfterRead(null);

      setRows([]);
      screen.rerender(screenElement());

      expect(navigation.goBack).not.toHaveBeenCalled();
      expectAvailable(screen, "500.12 USDC available");
    });
  });
});
