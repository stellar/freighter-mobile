import { userEvent } from "@testing-library/react-native";
import {
  findMockSheet,
  resetMockSheets,
} from "__tests__/support/bottomSheetMock";
import { sacTransferTransactionXdr } from "__tests__/support/sacTransferFixtures";
import { EarnTransactionDetailsRow } from "components/screens/EarnScreen/components/EarnReviewParts";
import SignTransactionDetailsBottomSheet from "components/screens/SignTransactionDetails/components/SignTransactionDetailsBottomSheet";
import { AnalyticsEvent } from "config/analyticsConfig";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

jest.mock("ducks/auth", () => ({
  useAuthenticationStore: jest.fn(() => ({ network: "TESTNET" })),
}));

jest.mock("components/BottomSheet", () =>
  jest.requireActual("__tests__/support/bottomSheetMock"),
);

/** The details sheet the row mounts, with the props it was given. */
const findDetailsSheet = () => {
  const sheet = findMockSheet(SignTransactionDetailsBottomSheet);
  return sheet && { ...sheet, props: sheet.props as Record<string, unknown> };
};

describe("EarnTransactionDetailsRow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetMockSheets();
  });

  it("opens the transaction's details, tracked as the view it's given", async () => {
    const user = userEvent.setup();
    const { getByTestId } = renderWithProviders(
      <EarnTransactionDetailsRow
        transactionXdr={sacTransferTransactionXdr()}
        analyticsEvent={AnalyticsEvent.VIEW_EARN_TRANSACTION_DETAILS}
      />,
    );

    await user.press(getByTestId("earn-review-transaction-details"));

    const detailsSheet = findDetailsSheet();
    expect(detailsSheet?.ref.present).toHaveBeenCalledTimes(1);
    expect(detailsSheet?.props.analyticsEvent).toBe(
      AnalyticsEvent.VIEW_EARN_TRANSACTION_DETAILS,
    );
  });

  it("tracks no view without one", async () => {
    const user = userEvent.setup();
    const { getByTestId } = renderWithProviders(
      <EarnTransactionDetailsRow
        transactionXdr={sacTransferTransactionXdr()}
      />,
    );

    await user.press(getByTestId("earn-review-transaction-details"));

    const detailsSheet = findDetailsSheet();
    expect(detailsSheet?.ref.present).toHaveBeenCalledTimes(1);
    expect(detailsSheet?.props.analyticsEvent).toBeUndefined();
  });

  it("has no details to open without a transaction", async () => {
    const user = userEvent.setup();
    const { getByTestId } = renderWithProviders(
      <EarnTransactionDetailsRow
        transactionXdr=""
        analyticsEvent={AnalyticsEvent.VIEW_EARN_TRANSACTION_DETAILS}
      />,
    );

    await user.press(getByTestId("earn-review-transaction-details"));

    expect(findDetailsSheet()).toBeUndefined();
  });
});
