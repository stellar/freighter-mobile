import { fireEvent } from "@testing-library/react-native";
import { PositionNoticeLine } from "components/screens/EarnScreen/components/PositionNoticeLine";
import { getThemeColors } from "config/colors";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const LINE = "Withdrawals temporarily limited";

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
