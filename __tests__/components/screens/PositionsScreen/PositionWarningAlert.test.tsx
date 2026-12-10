import { fireEvent } from "@testing-library/react-native";
import { PositionWarningAlert } from "components/screens/PositionsScreen/components/PositionWarningAlert";
import { getThemeColors } from "config/colors";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const TITLE = "Deposits and withdrawals restrictions";
const BODY =
  "Deposits are temporarily unavailable. Only partial withdrawals are available.";
const LINK = "View details";

const renderAlert = (
  props: Partial<React.ComponentProps<typeof PositionWarningAlert>> = {},
) => {
  const onPress = jest.fn();
  const utils = renderWithProviders(
    <PositionWarningAlert
      title={TITLE}
      body={BODY}
      onPress={onPress}
      testID="alert"
      {...props}
    />,
  );
  return { ...utils, onPress };
};

describe("PositionWarningAlert", () => {
  it("says what's wrong in its title and body", () => {
    const { getByText, getByTestId } = renderAlert();

    expect(getByText(TITLE)).toBeTruthy();
    expect(getByTestId("alert-body")).toHaveTextContent(BODY);
  });

  it("runs its link on from the body by default", () => {
    const { getByTestId, getByText } = renderAlert({ linkText: LINK });

    expect(getByTestId("alert-body")).toHaveTextContent(`${BODY} ${LINK}`);
    expect(getByText(LINK)).toHaveStyle({
      color: getThemeColors(DEFAULT_COLOR_SCHEME).lilac[9],
    });
  });

  it("puts its link on a line of its own when it isn't inline", () => {
    const link = "Why is my withdrawal limited?";
    const { getByTestId } = renderAlert({
      linkText: link,
      isLinkInline: false,
    });

    expect(getByTestId("alert-body")).toHaveTextContent(BODY);
    expect(getByTestId("alert-link")).toHaveTextContent(link);
    expect(getByTestId("alert-link")).toHaveStyle({
      color: getThemeColors(DEFAULT_COLOR_SCHEME).lilac[9],
    });
  });

  it("shows no link without one", () => {
    const { queryByTestId } = renderAlert();

    expect(queryByTestId("alert-link")).toBeNull();
  });

  it("opens from anywhere on it, its title as much as its link", () => {
    const { getByText, onPress } = renderAlert({ linkText: LINK });

    fireEvent.press(getByText(TITLE));
    expect(onPress).toHaveBeenCalledTimes(1);

    fireEvent.press(getByText(LINK));
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("reads as one button, announcing all of it", () => {
    const { getByRole } = renderAlert({ linkText: LINK });

    expect(getByRole("button")).toHaveProp(
      "accessibilityLabel",
      `${TITLE} ${BODY} ${LINK}`,
    );
  });
});
