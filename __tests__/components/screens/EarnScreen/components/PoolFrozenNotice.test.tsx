import { fireEvent } from "@testing-library/react-native";
import { PoolFrozenNotice } from "components/screens/EarnScreen/components/PoolFrozenNotice";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

describe("PoolFrozenNotice", () => {
  it("says deposits are paused, in one line", () => {
    const { getByTestId } = renderWithProviders(
      <PoolFrozenNotice onPress={jest.fn()} />,
    );

    expect(getByTestId("earn-pool-frozen-notice")).toHaveTextContent(
      "Deposits temporarily unavailable",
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
});
