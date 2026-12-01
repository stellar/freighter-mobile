import { fireEvent } from "@testing-library/react-native";
import { PoolFrozenBottomSheet } from "components/screens/EarnScreen/components/PoolFrozenBottomSheet";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const renderSheet = () => {
  const onClose = jest.fn();
  const onBackToHome = jest.fn();
  const utils = renderWithProviders(
    <PoolFrozenBottomSheet onClose={onClose} onBackToHome={onBackToHome} />,
  );
  return { ...utils, onClose, onBackToHome };
};

describe("PoolFrozenBottomSheet", () => {
  it("says what a frozen pool means and what still works", () => {
    const { getByText } = renderSheet();

    expect(getByText("Why can't I deposit?")).toBeTruthy();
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

  it("closes with its X", () => {
    const { getByTestId, onClose, onBackToHome } = renderSheet();

    fireEvent.press(getByTestId("earn-pool-frozen-sheet-close"));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onBackToHome).not.toHaveBeenCalled();
  });

  it("takes the user home", () => {
    const { getByTestId, getByText, onBackToHome } = renderSheet();

    expect(getByText("Back to home")).toBeTruthy();
    fireEvent.press(getByTestId("earn-pool-frozen-sheet-action"));

    expect(onBackToHome).toHaveBeenCalledTimes(1);
  });
});
