import { fireEvent } from "@testing-library/react-native";
import { PositionWarningAlert } from "components/screens/PositionsScreen/components/PositionWarningAlert";
import { getThemeColors } from "config/colors";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const COLORS = getThemeColors(DEFAULT_COLOR_SCHEME);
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

  it("without onPress is a plain notice: no button role, same copy", () => {
    const { getByTestId, getByText, queryByRole } = renderAlert({
      onPress: undefined,
    });

    expect(queryByRole("button")).toBeNull();
    expect(getByTestId("alert")).not.toHaveProp("accessibilityRole", "button");
    expect(getByText(TITLE)).toBeTruthy();
    expect(getByTestId("alert-body")).toHaveTextContent(BODY);
  });

  it("without onPress is one accessible element announcing title and body", () => {
    const { getByTestId } = renderAlert({ onPress: undefined });

    expect(getByTestId("alert")).toHaveProp("accessible", true);
    expect(getByTestId("alert")).toHaveProp(
      "accessibilityLabel",
      `${TITLE} ${BODY}`,
    );
  });

  it("is an amber card, its title in amber after the warning icon", () => {
    const { getByTestId, getByText } = renderAlert();

    expect(getByTestId("alert")).toHaveStyle({
      backgroundColor: COLORS.amber[2],
      borderColor: COLORS.amber[6],
      borderWidth: 1,
    });
    expect(getByTestId("alert-icon")).toHaveProp("color", COLORS.amber[9]);
    expect(getByText(TITLE)).toHaveStyle({ color: COLORS.amber[11] });
  });

  it("runs its link on from the body by default", () => {
    const { getByTestId, getByText } = renderAlert({ linkText: LINK });

    expect(getByTestId("alert-body")).toHaveTextContent(`${BODY} ${LINK}`);
    expect(getByText(LINK)).toHaveStyle({ color: COLORS.lilac[9] });
  });

  it("puts its link on a line of its own, in amber, when it isn't inline", () => {
    const link = "Why is my withdrawal limited?";
    const { getByTestId } = renderAlert({
      linkText: link,
      isLinkInline: false,
    });

    expect(getByTestId("alert-body")).toHaveTextContent(BODY);
    expect(getByTestId("alert-link")).toHaveTextContent(link);
    expect(getByTestId("alert-link")).toHaveStyle({
      color: COLORS.amber[11],
    });
  });

  it("shows no link without one", () => {
    const { queryByTestId } = renderAlert();

    expect(queryByTestId("alert-link")).toBeNull();
  });

  it("opens from anywhere on it, its title and body as much as its link", () => {
    const { getByText, getByTestId, onPress } = renderAlert({
      linkText: LINK,
    });

    fireEvent.press(getByText(TITLE));
    expect(onPress).toHaveBeenCalledTimes(1);

    fireEvent.press(getByTestId("alert-body"));
    expect(onPress).toHaveBeenCalledTimes(2);

    fireEvent.press(getByText(LINK));
    expect(onPress).toHaveBeenCalledTimes(3);
  });

  it("opens from its own-line link too", () => {
    const { getByTestId, onPress } = renderAlert({
      linkText: LINK,
      isLinkInline: false,
    });

    fireEvent.press(getByTestId("alert-link"));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("reads as one button, announcing all of it", () => {
    const { getByRole } = renderAlert({ linkText: LINK });

    expect(getByRole("button")).toHaveProp(
      "accessibilityLabel",
      `${TITLE} ${BODY} ${LINK}`,
    );
  });
});
