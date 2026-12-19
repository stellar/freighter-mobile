import { fireEvent } from "@testing-library/react-native";
import { PoolFrozenNotice } from "components/screens/EarnScreen/components/PoolFrozenNotice";
import { getThemeColors } from "config/colors";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

describe("PoolFrozenNotice", () => {
  it("says deposits are limited, in one line", () => {
    const { getByTestId } = renderWithProviders(
      <PoolFrozenNotice onPress={jest.fn()} />,
    );

    expect(getByTestId("earn-pool-frozen-notice")).toHaveTextContent(
      "Deposits temporarily limited",
    );
  });

  it("opens the reason on a tap", () => {
    const onPress = jest.fn();
    const { getByTestId } = renderWithProviders(
      <PoolFrozenNotice onPress={onPress} />,
    );

    fireEvent.press(getByTestId("earn-pool-frozen-notice"));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("leads with the alert icon, in amber", () => {
    const { getByTestId, getByText, queryByTestId } = renderWithProviders(
      <PoolFrozenNotice onPress={jest.fn()} />,
    );
    const colors = getThemeColors(DEFAULT_COLOR_SCHEME);

    expect(getByTestId("earn-pool-frozen-notice-alert-icon")).toHaveProp(
      "color",
      colors.status.warning,
    );
    expect(queryByTestId("earn-pool-frozen-notice-info-icon")).toBeNull();
    expect(getByText("Deposits temporarily limited")).toHaveStyle({
      color: colors.amber[11],
    });
  });
});
