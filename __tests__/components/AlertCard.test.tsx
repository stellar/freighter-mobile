import { AlertCard } from "components/AlertCard";
import { getThemeColors } from "config/colors";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const COLORS = getThemeColors(DEFAULT_COLOR_SCHEME);
const MESSAGE = "You're offline. Balances may be out of date.";

describe("AlertCard", () => {
  it("is a grey card with a grey border, its message in medium primary text", () => {
    const { getByTestId } = renderWithProviders(
      <AlertCard message={MESSAGE} testID="card" />,
    );

    expect(getByTestId("card")).toHaveStyle({
      backgroundColor: COLORS.gray[2],
      borderColor: COLORS.gray[6],
      borderWidth: 1,
    });
    expect(getByTestId("card-message")).toHaveTextContent(MESSAGE);
    expect(getByTestId("card-message")).toHaveStyle({
      color: COLORS.text.primary,
      fontWeight: "500",
    });
  });

  it("shows no icon by default", () => {
    const { queryByTestId } = renderWithProviders(
      <AlertCard message={MESSAGE} testID="card" />,
    );

    expect(queryByTestId("card-icon")).toBeNull();
  });

  it("leads with a grey info icon when asked", () => {
    const { getByTestId } = renderWithProviders(
      <AlertCard hasIcon message={MESSAGE} testID="card" />,
    );

    expect(getByTestId("card-icon")).toHaveProp("color", COLORS.gray[9]);
  });

  it("is one accessible element announcing its message", () => {
    const { getByTestId } = renderWithProviders(
      <AlertCard hasIcon message={MESSAGE} testID="card" />,
    );

    expect(getByTestId("card")).toHaveProp("accessible", true);
    expect(getByTestId("card")).toHaveProp("accessibilityLabel", MESSAGE);
  });
});
