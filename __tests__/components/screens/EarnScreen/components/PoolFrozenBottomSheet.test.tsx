import { fireEvent } from "@testing-library/react-native";
import { PoolFrozenBottomSheet } from "components/screens/EarnScreen/components/PoolFrozenBottomSheet";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const renderSheet = (title = "Why can't I deposit?") => {
  const onClose = jest.fn();
  const utils = renderWithProviders(
    <PoolFrozenBottomSheet title={title} onClose={onClose} />,
  );
  return { ...utils, onClose };
};

describe("PoolFrozenBottomSheet", () => {
  it("says what a frozen pool means and what still works", () => {
    const { getByText } = renderSheet();

    expect(
      getByText(
        "This pool is currently frozen and isn't accepting new deposits.",
      ),
    ).toBeTruthy();
    expect(
      getByText(
        "You can still withdraw your existing deposits, subject to available liquidity.",
        { exact: false },
      ),
    ).toBeTruthy();
    expect(
      getByText("New deposits will be available once the pool is unfrozen.", {
        exact: false,
      }),
    ).toBeTruthy();
  });

  it("takes its title from where it opens", () => {
    const { getByText, queryByText } = renderSheet(
      "Deposits temporarily unavailable",
    );

    expect(getByText("Deposits temporarily unavailable")).toBeTruthy();
    expect(queryByText("Why can't I deposit?")).toBeNull();
  });

  it("closes with its X", () => {
    const { getByTestId, onClose } = renderSheet();

    fireEvent.press(getByTestId("earn-pool-frozen-sheet-close"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes with Got it, its one button", () => {
    const { getByTestId, getByText, queryByText, onClose } = renderSheet();

    expect(getByText("Got it")).toBeTruthy();
    expect(queryByText("Back to home")).toBeNull();
    fireEvent.press(getByTestId("earn-pool-frozen-sheet-action"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
