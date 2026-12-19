import { fireEvent } from "@testing-library/react-native";
import BigNumber from "bignumber.js";
import { HomeTotal } from "components/screens/HomeScreen/HomeTotal";
import { getThemeColors } from "config/colors";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { HomeTotal as HomeTotalData } from "helpers/homeTotal";
import { renderWithProviders } from "helpers/testUtils";
import useIsReduceMotionEnabled from "hooks/useIsReduceMotionEnabled";
import React from "react";
import { withRepeat } from "react-native-reanimated";

jest.mock("hooks/useIsReduceMotionEnabled", () => ({
  __esModule: true,
  default: jest.fn(() => false),
}));

jest.mock("react-native-reanimated", () => {
  const actual = jest.requireActual("react-native-reanimated");
  return {
    ...actual,
    __esModule: true,
    default: actual.default,
    withRepeat: jest.fn(actual.withRepeat),
  };
});

const themeColors = getThemeColors(DEFAULT_COLOR_SCHEME);
const mockReduceMotion = useIsReduceMotionEnabled as jest.Mock;

const total = (
  look: HomeTotalData["look"],
  usd: string | null,
): HomeTotalData => ({
  look,
  totalUsd: usd === null ? null : new BigNumber(usd),
  reasons: [],
});

const renderTotal = (t: HomeTotalData) => {
  const onInfoPress = jest.fn();
  const utils = renderWithProviders(
    <HomeTotal total={t} onInfoPress={onInfoPress} />,
  );
  return { ...utils, onInfoPress };
};

describe("HomeTotal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReduceMotion.mockReturnValue(false);
  });

  it("shows only the shimmer while loading", () => {
    const { getByTestId, queryByTestId } = renderTotal(total("loading", null));

    expect(
      getByTestId("home-total-shimmer", { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(queryByTestId("home-total-amount")).toBeNull();
    expect(queryByTestId("home-total-info-marker")).toBeNull();
    expect(queryByTestId("home-total-spinner")).toBeNull();
    expect(queryByTestId("home-total-button")).toBeNull();
    let node = getByTestId("home-total-shimmer", {
      includeHiddenElements: true,
    }).parent;
    while (node && !node.props.accessibilityState) {
      node = node.parent;
    }
    expect(node?.props.accessibilityState).toEqual({ busy: true });
  });

  it("shows a complete total in the primary colour, not pressable", () => {
    const { getByTestId, queryByTestId } = renderTotal(
      total("complete", "1437.32"),
    );

    const amount = getByTestId("home-total-amount");
    expect(amount.props.children).toBe("$1,437.32");
    expect(amount).toHaveStyle({ color: themeColors.text.primary });
    expect(queryByTestId("home-total-info-marker")).toBeNull();
    expect(queryByTestId("home-total-spinner")).toBeNull();
    expect(queryByTestId("home-total-button")).toBeNull();
  });

  it("shows a partial total muted with the marker, pressable across the figure", () => {
    const { getByTestId, queryByTestId, onInfoPress } = renderTotal(
      total("partial", "795.10"),
    );

    const amount = getByTestId("home-total-amount");
    expect(amount.props.children).toBe("$795.10");
    expect(amount).toHaveStyle({ color: themeColors.text.secondary });
    expect(getByTestId("home-total-info-marker")).toBeTruthy();
    expect(queryByTestId("home-total-spinner")).toBeNull();

    const button = getByTestId("home-total-button");
    expect(button.props.accessibilityRole).toBe("button");
    expect(button.props.accessibilityLabel).toBe(
      "$795.10, Balance information",
    );

    fireEvent.press(amount);
    expect(onInfoPress).toHaveBeenCalledTimes(1);
  });

  it("shows a partial-loading total muted with the spinner and no marker", () => {
    const { getByTestId, queryByTestId, onInfoPress } = renderTotal(
      total("partialLoading", "795.10"),
    );

    expect(getByTestId("home-total-amount")).toHaveStyle({
      color: themeColors.text.secondary,
    });
    expect(getByTestId("home-total-spinner")).toBeTruthy();
    expect(queryByTestId("home-total-info-marker")).toBeNull();
    expect(getByTestId("home-total-button").props.accessibilityState).toEqual(
      expect.objectContaining({ busy: true }),
    );

    fireEvent.press(getByTestId("home-total-button"));
    expect(onInfoPress).toHaveBeenCalledTimes(1);
  });

  it("shows $-- muted with the marker when nothing could be counted", () => {
    const { getByTestId } = renderTotal(total("unknown", null));

    const amount = getByTestId("home-total-amount");
    expect(amount.props.children).toBe("$--");
    expect(amount).toHaveStyle({ color: themeColors.text.secondary });
    expect(getByTestId("home-total-info-marker")).toBeTruthy();
    expect(getByTestId("home-total-button").props.accessibilityLabel).toBe(
      "$--, Balance information",
    );
  });

  it("shows $-- with the spinner when loading with no figure yet", () => {
    const { getByTestId } = renderTotal(total("partialLoading", null));

    expect(getByTestId("home-total-amount").props.children).toBe("$--");
    expect(getByTestId("home-total-spinner")).toBeTruthy();
  });

  it("turns the spinner into the marker when the load fails", () => {
    const onInfoPress = jest.fn();
    const { getByTestId, queryByTestId, rerender } = renderWithProviders(
      <HomeTotal
        total={total("partialLoading", "795.10")}
        onInfoPress={onInfoPress}
      />,
    );
    expect(getByTestId("home-total-spinner")).toBeTruthy();

    rerender(
      <HomeTotal
        total={total("partial", "795.10")}
        onInfoPress={onInfoPress}
      />,
    );

    expect(queryByTestId("home-total-spinner")).toBeNull();
    expect(getByTestId("home-total-info-marker")).toBeTruthy();
  });

  it("turns the spinner when motion is allowed", () => {
    renderTotal(total("partialLoading", "795.10"));

    expect(withRepeat).toHaveBeenCalled();
  });

  it("keeps the spinner still under reduced motion", () => {
    mockReduceMotion.mockReturnValue(true);
    const { getByTestId } = renderTotal(total("partialLoading", "795.10"));

    expect(getByTestId("home-total-spinner")).toBeTruthy();
    expect(withRepeat).not.toHaveBeenCalled();
  });

  it("keeps the hero's one-line, shrink-to-fit props", () => {
    const { getByTestId } = renderTotal(total("complete", "1.00"));

    const amount = getByTestId("home-total-amount");
    expect(amount.props.numberOfLines).toBe(1);
    expect(amount.props.adjustsFontSizeToFit).toBe(true);
    expect(amount.props.minimumFontScale).toBe(0.6);
  });
});
