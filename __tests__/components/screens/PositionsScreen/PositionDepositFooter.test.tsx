import { fireEvent, within } from "@testing-library/react-native";
import { PositionDepositFooter } from "components/screens/PositionsScreen/components/PositionDepositFooter";
import { getButtonColors } from "components/sds/Button/theme";
import { Text } from "components/sds/Typography";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const LIGHT_BUTTON_COLORS = getButtonColors("light");

type FooterProps = React.ComponentProps<typeof PositionDepositFooter>;

const withdraw = (
  overrides: Partial<NonNullable<FooterProps["withdraw"]>> = {},
): NonNullable<FooterProps["withdraw"]> => ({
  onPress: jest.fn(),
  isDisabled: false,
  isPrimary: false,
  ...overrides,
});

const renderFooter = (props: Partial<FooterProps> = {}) => {
  const handlers = {
    onFrozenNoticePress: jest.fn(),
    onDepositPress: jest.fn(),
    onLayout: jest.fn(),
  };
  const utils = renderWithProviders(
    <PositionDepositFooter
      isFrozen={false}
      testIDPrefix="footer"
      {...handlers}
      {...props}
    />,
  );
  return { ...utils, ...handlers };
};

describe("PositionDepositFooter", () => {
  describe("without Withdraw", () => {
    it("is Deposit alone", () => {
      const { getByTestId, queryByTestId, onDepositPress } = renderFooter();

      expect(getByTestId("footer-deposit")).toHaveTextContent("Deposit");
      expect(getByTestId("footer-deposit")).not.toBeDisabled();
      expect(queryByTestId("footer-withdraw-button")).toBeNull();
      expect(queryByTestId("earn-pool-frozen-notice")).toBeNull();

      fireEvent.press(getByTestId("footer-deposit"));
      expect(onDepositPress).toHaveBeenCalledTimes(1);
    });

    it("disables Deposit under the frozen notice while the pool is frozen", () => {
      const { getByTestId, onFrozenNoticePress } = renderFooter({
        isFrozen: true,
      });

      const footer = getByTestId("footer-cta");
      expect(
        within(footer).getByTestId("earn-pool-frozen-notice"),
      ).toBeTruthy();
      expect(getByTestId("footer-deposit")).toBeDisabled();

      fireEvent.press(getByTestId("earn-pool-frozen-notice"));
      expect(onFrozenNoticePress).toHaveBeenCalledTimes(1);
    });
  });

  describe("with Withdraw", () => {
    it("puts Withdraw beside Deposit", () => {
      const { getByTestId } = renderFooter({ withdraw: withdraw() });

      expect(getByTestId("footer-deposit")).toHaveTextContent("Deposit");
      expect(getByTestId("footer-withdraw-button")).toHaveTextContent(
        "Withdraw",
      );
    });

    it("leaves Withdraw alone where Deposit isn't offered", () => {
      const { getByTestId, queryByTestId } = renderFooter({
        withdraw: withdraw(),
        isDepositOffered: false,
      });

      expect(getByTestId("footer-withdraw-button")).toHaveTextContent(
        "Withdraw",
      );
      expect(queryByTestId("footer-deposit")).toBeNull();
    });

    it("runs Withdraw's action", () => {
      const onPress = jest.fn();
      const { getByTestId, onDepositPress } = renderFooter({
        withdraw: withdraw({ onPress }),
      });

      fireEvent.press(getByTestId("footer-withdraw-button"));

      expect(onPress).toHaveBeenCalledTimes(1);
      expect(onDepositPress).not.toHaveBeenCalled();
    });

    it("disables Withdraw on its own, and Deposit while the pool is frozen", () => {
      const { getByTestId, rerender } = renderFooter({
        withdraw: withdraw({ isDisabled: true }),
      });
      expect(getByTestId("footer-withdraw-button")).toBeDisabled();
      expect(getByTestId("footer-deposit")).not.toBeDisabled();

      rerender(
        <PositionDepositFooter
          isFrozen
          onFrozenNoticePress={jest.fn()}
          onDepositPress={jest.fn()}
          onLayout={jest.fn()}
          testIDPrefix="footer"
          withdraw={withdraw()}
        />,
      );
      expect(getByTestId("footer-deposit")).toBeDisabled();
      expect(getByTestId("footer-withdraw-button")).not.toBeDisabled();
    });

    it("spins Withdraw while it loads, which also disables it", () => {
      const { getByTestId } = renderFooter({
        withdraw: withdraw({ isLoading: true }),
      });

      const withdrawButton = getByTestId("footer-withdraw-button");
      expect(
        within(withdrawButton).getByTestId("button-loading-indicator"),
      ).toBeTruthy();
      expect(withdrawButton).toBeDisabled();
      expect(getByTestId("footer-deposit")).not.toBeDisabled();
    });

    it("fills Withdraw when it's the primary action, and outlines it beside Deposit", () => {
      const { getByTestId, rerender } = renderFooter({
        withdraw: withdraw({ isPrimary: true }),
      });
      expect(getByTestId("footer-withdraw-button").props.style).toMatchObject({
        backgroundColor: LIGHT_BUTTON_COLORS.secondary.background,
      });

      rerender(
        <PositionDepositFooter
          isFrozen={false}
          onFrozenNoticePress={jest.fn()}
          onDepositPress={jest.fn()}
          onLayout={jest.fn()}
          testIDPrefix="footer"
          withdraw={withdraw({ isPrimary: false })}
        />,
      );
      expect(getByTestId("footer-withdraw-button").props.style).toMatchObject({
        backgroundColor: LIGHT_BUTTON_COLORS.tertiary.background,
      });
      // Deposit stays the filled one.
      expect(getByTestId("footer-deposit").props.style).toMatchObject({
        backgroundColor: LIGHT_BUTTON_COLORS.secondary.background,
      });
    });
  });

  describe("with a line", () => {
    it("shows it in the frozen notice's place", () => {
      const { getByText, queryByTestId } = renderFooter({
        isFrozen: true,
        withdraw: withdraw(),
        line: <Text>x</Text>,
      });

      expect(getByText("x")).toBeTruthy();
      expect(queryByTestId("earn-pool-frozen-notice")).toBeNull();
    });

    it("drops the frozen notice when the line is null", () => {
      const { getByTestId, queryByTestId } = renderFooter({
        isFrozen: true,
        line: null,
      });

      expect(queryByTestId("earn-pool-frozen-notice")).toBeNull();
      expect(getByTestId("footer-deposit")).toBeDisabled();
    });
  });
});
