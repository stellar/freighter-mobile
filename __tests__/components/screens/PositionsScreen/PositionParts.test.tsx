import { PositionTokenLine } from "components/screens/PositionsScreen/components/PositionParts";
import { getThemeColors } from "config/colors";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { View } from "react-native";

const COLORS = getThemeColors(DEFAULT_COLOR_SCHEME);

const renderLine = (
  props: Partial<React.ComponentProps<typeof PositionTokenLine>> = {},
) =>
  renderWithProviders(
    <PositionTokenLine
      icon={<View />}
      name="USDC"
      subtitle="Withdrawals temporarily limited"
      value="$500.12"
      amount="500.12 USDC"
      testID="line"
      {...props}
    />,
  );

describe("PositionTokenLine", () => {
  it("draws its subtitle in green by default", () => {
    const { getByTestId } = renderLine();

    expect(getByTestId("line-subtitle")).toHaveStyle({
      color: COLORS.green[11],
    });
  });

  it("draws its subtitle in the colour it's given", () => {
    const { getByTestId } = renderLine({ subtitleColor: COLORS.amber[11] });

    expect(getByTestId("line-subtitle")).toHaveTextContent(
      "Withdrawals temporarily limited",
    );
    expect(getByTestId("line-subtitle")).toHaveStyle({
      color: COLORS.amber[11],
    });
  });

  it("wraps a subtitle that doesn't fit instead of cutting it short", () => {
    const { getByTestId } = renderLine();

    expect(getByTestId("line-subtitle").props.numberOfLines).toBeUndefined();
  });
});
