import { fireEvent } from "@testing-library/react-native";
import {
  PoolFrozenNotice,
  PositionNoticeLine,
} from "components/screens/EarnScreen/components/PoolFrozenNotice";
import { getThemeColors } from "config/colors";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const LINE = "Withdrawals temporarily limited";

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

describe("PositionNoticeLine", () => {
  it("is plain text, with no icon and no button, by default", () => {
    const { getByTestId, queryByRole, queryByTestId } = renderWithProviders(
      <PositionNoticeLine text={LINE} testID="line" />,
    );

    expect(getByTestId("line")).toHaveTextContent(LINE);
    expect(queryByRole("button")).toBeNull();
    expect(queryByTestId("line-alert-icon")).toBeNull();
    expect(queryByTestId("line-info-icon")).toBeNull();
  });

  it("leads with the info icon when asked for it", () => {
    const { getByTestId, queryByTestId } = renderWithProviders(
      <PositionNoticeLine text={LINE} icon="info" testID="line" />,
    );

    expect(getByTestId("line-info-icon")).toHaveProp(
      "color",
      getThemeColors(DEFAULT_COLOR_SCHEME).status.warning,
    );
    expect(queryByTestId("line-alert-icon")).toBeNull();
  });

  it("is a button when it opens something", () => {
    const onPress = jest.fn();
    const { getByRole } = renderWithProviders(
      <PositionNoticeLine text={LINE} icon="info" onPress={onPress} />,
    );

    fireEvent.press(getByRole("button"));

    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
