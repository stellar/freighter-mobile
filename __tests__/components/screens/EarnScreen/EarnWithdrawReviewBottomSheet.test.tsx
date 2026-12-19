import Blockaid from "@blockaid/client";
import { userEvent } from "@testing-library/react-native";
import {
  findMockSheet,
  resetMockSheets,
} from "__tests__/support/bottomSheetMock";
import { sacTransferTransactionXdr } from "__tests__/support/sacTransferFixtures";
import { EarnWithdrawReviewBottomSheet } from "components/screens/EarnScreen/components/EarnWithdrawReviewBottomSheet";
import SignTransactionDetailsBottomSheet from "components/screens/SignTransactionDetails/components/SignTransactionDetailsBottomSheet";
import { AnalyticsEvent } from "config/analyticsConfig";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { BLOCKAID_RESULT_TYPES } from "services/blockaid/constants";
import { assessTransactionSecurity } from "services/blockaid/helper";

jest.mock("ducks/auth", () => ({
  useAuthenticationStore: jest.fn(() => ({
    network: "TESTNET",
    verifyActionWithBiometrics: jest.fn((callback: () => void) => callback()),
  })),
}));

jest.mock("components/BottomSheet", () =>
  jest.requireActual("__tests__/support/bottomSheetMock"),
);

// Circle's USDC, which TokenIcon draws from its bundled logo.
const USDC = {
  code: "USDC",
  issuer: { key: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" },
};

const scanWithResult = (resultType: string) =>
  ({
    validation: { result_type: resultType },
  }) as unknown as Blockaid.StellarTransactionScanResponse;

// The verdicts the amount screen computes once from each scan and passes in.
const BENIGN = assessTransactionSecurity(
  scanWithResult(BLOCKAID_RESULT_TYPES.BENIGN),
);
const MALICIOUS = assessTransactionSecurity(
  scanWithResult(BLOCKAID_RESULT_TYPES.MALICIOUS),
);
/** No scan: "unable to scan", never a clean result. */
const UNSCANNED = assessTransactionSecurity(undefined);

const renderReview = (
  props: Partial<
    React.ComponentProps<typeof EarnWithdrawReviewBottomSheet>
  > = {},
) => {
  const handlers = {
    onAlertPress: jest.fn(),
    onBackToEdit: jest.fn(),
    onCancel: jest.fn(),
    onConfirm: jest.fn(),
    onSettingsPress: jest.fn(),
    onSecurityWarningPress: jest.fn(),
  };
  const utils = renderWithProviders(
    <EarnWithdrawReviewBottomSheet
      mode="normal"
      token={USDC}
      tokenCode="USDC"
      poolName="Fixed v2.1"
      amountText="500.12"
      fiatText="$500.12"
      positionBeforeText="500.12"
      positionAfterText="0"
      availableText={null}
      isAvailableZero={false}
      transactionXdr={sacTransferTransactionXdr()}
      transactionSecurityAssessment={BENIGN}
      isRebuilding={false}
      {...handlers}
      {...props}
    />,
  );
  return { ...utils, ...handlers };
};

/** The warning state: the tap's read found 280 of the 500.12 asked for. */
const renderWarning = (
  props: Partial<
    React.ComponentProps<typeof EarnWithdrawReviewBottomSheet>
  > = {},
) =>
  renderReview({
    mode: "warning",
    availableText: "280",
    transactionXdr: null,
    transactionSecurityAssessment: UNSCANNED,
    ...props,
  });

describe("EarnWithdrawReviewBottomSheet", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetMockSheets();
  });

  describe("normal", () => {
    it("shows the withdrawal from its pool, the position after it and the transaction", () => {
      const { getByText, getByTestId } = renderReview();

      expect(getByText("Review withdraw")).toBeTruthy();
      expect(getByText("You are withdrawing")).toBeTruthy();
      expect(getByText("From")).toBeTruthy();
      expect(getByTestId("earn-withdraw-review-pool")).toHaveTextContent(
        "Fixed v2.1 Pool",
      );
      expect(getByText("500.12 USDC")).toBeTruthy();
      expect(getByText("$500.12")).toBeTruthy();
      expect(getByText("Position")).toBeTruthy();
      expect(getByTestId("earn-withdraw-review-position")).toHaveTextContent(
        "500.12 → 0 USDC",
      );
      expect(getByTestId("earn-review-transaction-details")).toHaveTextContent(
        "Transaction details",
      );
    });

    it("offers the settings, Cancel and Confirm", async () => {
      const user = userEvent.setup();
      const { getByTestId, getByText, onSettingsPress, onCancel, onConfirm } =
        renderReview();

      await user.press(getByTestId("earn-review-settings-button"));
      await user.press(getByText("Cancel"));
      await user.press(getByText("Confirm"));

      expect(onSettingsPress).toHaveBeenCalledTimes(1);
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it("waits for a settings rebuild before Confirm or the settings work", async () => {
      const user = userEvent.setup();
      const { getByTestId, onSettingsPress, onConfirm } = renderReview({
        isRebuilding: true,
      });

      await user.press(getByTestId("earn-review-confirm-button"));
      await user.press(getByTestId("earn-review-settings-button"));

      expect(onConfirm).not.toHaveBeenCalled();
      expect(onSettingsPress).not.toHaveBeenCalled();
    });

    it("has nothing to confirm after a rebuild failed", async () => {
      const user = userEvent.setup();
      const { getByTestId, onConfirm } = renderReview({
        transactionXdr: null,
      });

      await user.press(getByTestId("earn-review-confirm-button"));

      expect(getByTestId("earn-review-confirm-button")).toBeDisabled();
      expect(onConfirm).not.toHaveBeenCalled();
    });

    it("shows the deposit's security banner, asking for Confirm anyway", async () => {
      const user = userEvent.setup();
      const { getByText, getByTestId, queryByTestId, onSecurityWarningPress } =
        renderReview({ transactionSecurityAssessment: MALICIOUS });

      await user.press(getByText("This address was flagged as malicious"));

      expect(onSecurityWarningPress).toHaveBeenCalledTimes(1);
      expect(getByTestId("earn-review-confirm-anyway-button")).toBeTruthy();
      expect(queryByTestId("earn-review-confirm-button")).toBeNull();
    });

    it("says to proceed with caution when the scan couldn't run", () => {
      const { getByText } = renderReview({
        transactionSecurityAssessment: UNSCANNED,
      });

      expect(getByText("Proceed with caution")).toBeTruthy();
    });

    it("tracks its Transaction details as the withdrawal's own view, never the deposit's", async () => {
      const user = userEvent.setup();
      const { getByTestId } = renderReview();

      await user.press(getByTestId("earn-review-transaction-details"));

      const detailsSheet = findMockSheet(SignTransactionDetailsBottomSheet);
      expect(detailsSheet?.ref.present).toHaveBeenCalledTimes(1);
      expect(
        (detailsSheet?.props as Record<string, unknown>).analyticsEvent,
      ).toBe(AnalyticsEvent.VIEW_EARN_WITHDRAW_TRANSACTION_DETAILS);
    });
  });

  describe("warning", () => {
    it("says the liquidity changed and how much is left, with no transaction", () => {
      const { getByText, getByTestId, queryByTestId } = renderWarning();

      expect(getByText("Available liquidity changed")).toBeTruthy();
      expect(getByTestId("earn-withdraw-review-alert-body")).toHaveTextContent(
        "Only 280 USDC is available to withdraw right now. Please try a smaller amount.",
      );
      expect(getByTestId("earn-withdraw-review-alert-link")).toHaveTextContent(
        "Why is my withdrawal limited?",
      );
      // The amount and the position stay.
      expect(getByText("500.12 USDC")).toBeTruthy();
      expect(getByTestId("earn-withdraw-review-position")).toHaveTextContent(
        "500.12 → 0 USDC",
      );
      // Nothing was built, so there's nothing to detail or to scan.
      expect(queryByTestId("earn-review-transaction-details")).toBeNull();
      expect(queryByTestId("security-warning-banner")).toBeNull();
    });

    it("links to why nothing can be withdrawn when nothing is left", () => {
      const { getByTestId } = renderWarning({
        availableText: "0",
        isAvailableZero: true,
      });

      expect(getByTestId("earn-withdraw-review-alert-body")).toHaveTextContent(
        "Only 0 USDC is available to withdraw right now. Please try a smaller amount.",
      );
      expect(getByTestId("earn-withdraw-review-alert-link")).toHaveTextContent(
        "Why can't I withdraw?",
      );
    });

    it("goes back to edit, with Confirm disabled", async () => {
      const user = userEvent.setup();
      const {
        getByText,
        getByTestId,
        queryByText,
        onBackToEdit,
        onCancel,
        onConfirm,
      } = renderWarning();

      await user.press(getByText("Back to edit"));
      await user.press(getByTestId("earn-review-confirm-button"));

      expect(onBackToEdit).toHaveBeenCalledTimes(1);
      expect(onCancel).not.toHaveBeenCalled();
      expect(getByTestId("earn-review-confirm-button")).toBeDisabled();
      expect(onConfirm).not.toHaveBeenCalled();
      expect(queryByText("Cancel")).toBeNull();
    });

    it("opens the alert's sheet from anywhere on the alert", async () => {
      const user = userEvent.setup();
      const { getByText, onAlertPress } = renderWarning();

      await user.press(getByText("Available liquidity changed"));

      expect(onAlertPress).toHaveBeenCalledTimes(1);
    });
  });

  it("shows no fiat line for a token with no price", () => {
    const { getByText, queryByText } = renderReview({ fiatText: null });

    expect(getByText("500.12 USDC")).toBeTruthy();
    expect(queryByText(/^\$/)).toBeNull();
    expect(queryByText("--")).toBeNull();
  });
});
