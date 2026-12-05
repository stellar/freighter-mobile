import { fireEvent } from "@testing-library/react-native";
import { SwapVenueIcon } from "components/screens/SwapScreen/components/SwapVenueIcon";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { Image } from "react-native";

describe("SwapVenueIcon", () => {
  it("renders the venue's icon URL", () => {
    const screen = renderWithProviders(
      <SwapVenueIcon
        venue={{ name: "Curve", iconUrl: "https://icons.example/curve.png" }}
        size={24}
      />,
    );

    expect(screen.getByTestId("swap-venue-icon")).toBeTruthy();
    expect(screen.UNSAFE_getByType(Image).props.source).toEqual({
      uri: "https://icons.example/curve.png",
    });
  });

  it("falls back to the generic icon when the image fails to load", () => {
    const screen = renderWithProviders(
      <SwapVenueIcon
        venue={{ name: "Curve", iconUrl: "https://icons.example/curve.png" }}
        size={24}
      />,
    );

    fireEvent(screen.UNSAFE_getByType(Image), "error");

    expect(screen.getByTestId("swap-venue-icon-generic")).toBeTruthy();
    expect(screen.queryByTestId("swap-venue-icon")).toBeNull();
  });

  it("tries again when a later quote gives the venue a different URL", () => {
    const screen = renderWithProviders(
      <SwapVenueIcon
        venue={{ name: "Curve", iconUrl: "https://icons.example/curve.png" }}
        size={24}
      />,
    );
    fireEvent(screen.UNSAFE_getByType(Image), "error");
    expect(screen.getByTestId("swap-venue-icon-generic")).toBeTruthy();

    screen.rerender(
      <SwapVenueIcon
        venue={{ name: "Curve", iconUrl: "https://icons.example/curve-v2.png" }}
        size={24}
      />,
    );

    expect(screen.getByTestId("swap-venue-icon")).toBeTruthy();
    expect(screen.UNSAFE_getByType(Image).props.source).toEqual({
      uri: "https://icons.example/curve-v2.png",
    });
  });

  it("shows the generic icon for a venue with no icon at all", () => {
    const { getByTestId } = renderWithProviders(
      <SwapVenueIcon venue={{ name: "Nowhere" }} size={24} />,
    );

    expect(getByTestId("swap-venue-icon-generic")).toBeTruthy();
  });
});
