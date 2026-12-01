import { fireEvent } from "@testing-library/react-native";
import { PoolFrozenBanner } from "components/screens/EarnScreen/components/PoolFrozenBanner";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

describe("PoolFrozenBanner", () => {
  it("says deposits are unavailable and offers the reason", () => {
    const { getByText } = renderWithProviders(
      <PoolFrozenBanner onPress={jest.fn()} />,
    );

    expect(getByText("Deposits temporarily unavailable")).toBeTruthy();
    expect(
      getByText(
        "This pool is currently frozen and isn't accepting new deposits.",
      ),
    ).toBeTruthy();
    expect(getByText("Why can't I deposit?")).toBeTruthy();
  });

  it("opens the reason when tapped", () => {
    const onPress = jest.fn();
    const { getByTestId } = renderWithProviders(
      <PoolFrozenBanner onPress={onPress} />,
    );

    fireEvent.press(getByTestId("earn-pool-frozen-banner"));

    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
