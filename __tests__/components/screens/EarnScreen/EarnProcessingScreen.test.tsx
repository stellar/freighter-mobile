import { fireEvent } from "@testing-library/react-native";
import {
  findMockSheet,
  resetMockSheets,
} from "__tests__/support/bottomSheetMock";
import { EarnDepositDetailsBottomSheet } from "components/screens/EarnScreen/components/EarnDepositDetailsBottomSheet";
import EarnProcessingScreen from "components/screens/EarnScreen/screens/EarnProcessingScreen";
import { AnalyticsEvent, buildScreenViewedProps } from "config/analyticsConfig";
import { NETWORKS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { useEarnStore } from "ducks/earn";
import { useTransactionBuilderStore } from "ducks/transactionBuilder";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { track } from "services/analytics/core";

jest.mock("components/BottomSheet", () =>
  jest.requireActual("__tests__/support/bottomSheetMock"),
);

// The screen hides the amount screen's header while it shows.
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ setOptions: jest.fn() }),
}));

// The receipt reads the date and fee from the network once the hash is known.
jest.mock("services/stellar", () => ({
  getTransactionDetails: jest.fn(() => Promise.resolve(null)),
}));

const HASH = "b".repeat(64);
const XDR = "AAAAwithdrawal";

// Circle's USDC, which TokenIcon draws from its bundled logo.
const USDC = {
  code: "USDC",
  issuer: { key: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" },
};

const WITHDRAWAL = { poolName: "Fixed v2.1", tokenCode: "USDC", token: USDC };

const renderScreen = (
  props: Partial<React.ComponentProps<typeof EarnProcessingScreen>> = {},
) =>
  renderWithProviders(
    <EarnProcessingScreen
      status="submitting"
      tokenAmount="500.12"
      transactionHash={null}
      onCloseWhileSubmitting={jest.fn()}
      onDone={jest.fn()}
      {...props}
    />,
  );

const screenViews = () =>
  (track as jest.Mock).mock.calls.filter(
    ([event]) => event === AnalyticsEvent.SCREEN_VIEWED,
  );

describe("EarnProcessingScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetMockSheets();
    useAuthenticationStore.setState({ network: NETWORKS.PUBLIC });
    useTransactionBuilderStore.setState({ transactionXDR: XDR });
    useEarnStore.getState().resetEarn();
  });

  describe("a withdrawal", () => {
    it("says it's withdrawing the amount from the pool", () => {
      const { getByText, getByTestId } = renderScreen({
        withdrawal: WITHDRAWAL,
      });

      expect(getByText("Withdraw in progress")).toBeTruthy();
      expect(getByTestId("earn-processing-caption")).toHaveTextContent(
        "Withdrawing 500.12 USDC from Fixed v2.1 Pool",
      );
    });

    it("says it withdrew the amount from the pool once it lands", () => {
      const { getByText, getByTestId } = renderScreen({
        status: "success",
        transactionHash: HASH,
        withdrawal: WITHDRAWAL,
      });

      expect(getByText("Withdraw complete")).toBeTruthy();
      expect(getByTestId("earn-processing-caption")).toHaveTextContent(
        "Withdrew 500.12 USDC from Fixed v2.1 Pool",
      );
    });

    it("opens the withdrawal's receipt from View transaction", () => {
      const { getByText } = renderScreen({
        status: "success",
        transactionHash: HASH,
        withdrawal: WITHDRAWAL,
      });

      fireEvent.press(getByText("View transaction"));

      const receipt = findMockSheet(EarnDepositDetailsBottomSheet);
      expect(receipt?.ref.present).toHaveBeenCalledTimes(1);
      expect(
        (receipt?.props.customContent as React.ReactElement).props,
      ).toMatchObject({
        type: "withdraw",
        tokenAmount: "500.12",
        tokenCode: "USDC",
        token: USDC,
        poolName: "Fixed v2.1",
        transactionHash: HASH,
        transactionXdr: XDR,
      });
      expect(getByText("Withdrew USDC")).toBeTruthy();
    });

    it("tracks its own processing and success views, once each, and none of the deposit's", () => {
      const { rerender } = renderScreen({ withdrawal: WITHDRAWAL });
      const landed = (
        <EarnProcessingScreen
          status="success"
          tokenAmount="500.12"
          transactionHash={HASH}
          onCloseWhileSubmitting={jest.fn()}
          onDone={jest.fn()}
          withdrawal={WITHDRAWAL}
        />
      );
      rerender(landed);
      rerender(landed);

      expect(screenViews()).toEqual([
        [
          AnalyticsEvent.SCREEN_VIEWED,
          buildScreenViewedProps(AnalyticsEvent.VIEW_EARN_WITHDRAW_PROCESSING),
        ],
        [
          AnalyticsEvent.SCREEN_VIEWED,
          buildScreenViewedProps(AnalyticsEvent.VIEW_EARN_WITHDRAW_SUCCESS),
        ],
      ]);
    });
  });

  describe("a deposit", () => {
    beforeEach(() => {
      useEarnStore
        .getState()
        .setPool({ id: "CPOOL", name: "Fixed v2.1" } as never);
      useEarnStore.getState().selectAsset({
        assetId: "CASSET",
        apy: 0.1,
        code: "USDC",
        decimals: 7,
      });
    });

    it("keeps its own copy", () => {
      const { getByText, getByTestId, rerender } = renderScreen({
        tokenAmount: "10",
      });

      expect(getByText("Deposit in progress")).toBeTruthy();
      expect(getByTestId("earn-processing-caption")).toHaveTextContent(
        "10.00 USDC to Fixed v2.1 Pool",
      );

      rerender(
        <EarnProcessingScreen
          status="success"
          tokenAmount="10"
          transactionHash={HASH}
          onCloseWhileSubmitting={jest.fn()}
          onDone={jest.fn()}
        />,
      );

      expect(getByText("Deposit complete")).toBeTruthy();
    });

    it("keeps its receipt", () => {
      const { getByText } = renderScreen({
        status: "success",
        tokenAmount: "10",
        transactionHash: HASH,
      });

      fireEvent.press(getByText("View transaction"));

      const receipt = findMockSheet(EarnDepositDetailsBottomSheet);
      expect(receipt?.ref.present).toHaveBeenCalledTimes(1);
      expect(getByText("Deposited USDC")).toBeTruthy();
    });

    it("tracks its processing and success views", () => {
      const { rerender } = renderScreen();
      rerender(
        <EarnProcessingScreen
          status="success"
          tokenAmount="500.12"
          transactionHash={HASH}
          onCloseWhileSubmitting={jest.fn()}
          onDone={jest.fn()}
        />,
      );

      expect(screenViews()).toEqual([
        [
          AnalyticsEvent.SCREEN_VIEWED,
          buildScreenViewedProps(AnalyticsEvent.VIEW_EARN_PROCESSING),
        ],
        [
          AnalyticsEvent.SCREEN_VIEWED,
          buildScreenViewedProps(AnalyticsEvent.VIEW_EARN_SUCCESS),
        ],
      ]);
    });
  });
});
