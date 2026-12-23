import { fireEvent, screen } from "@testing-library/react-native";
import { PromoBannerSlot } from "components/promoBanner/PromoBannerSlot";
import { PromoBanner } from "helpers/promoBanner";
import { validPayload } from "helpers/promoBanner/fixtures";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const makeBanner = (id: string): PromoBanner =>
  ({
    ...validPayload,
    id,
    card: { title: `Banner ${id}` },
    priority: 0,
    networks: ["PUBLIC"],
    dismissible: true,
    translations: {},
  }) as PromoBanner;

describe("PromoBannerSlot", () => {
  const onPress = jest.fn();
  const onDismiss = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("draws the banner as one card", () => {
    renderWithProviders(
      <PromoBannerSlot
        banner={makeBanner("a")}
        onPress={onPress}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByTestId("promo-banner-slot")).toBeTruthy();
    expect(screen.getByText("Banner a")).toBeTruthy();
  });

  it("passes a tap and a dismissal through with the banner", () => {
    const banner = makeBanner("a");
    renderWithProviders(
      <PromoBannerSlot
        banner={banner}
        onPress={onPress}
        onDismiss={onDismiss}
      />,
    );

    fireEvent.press(screen.getByTestId("promo-banner-card-a-open"));
    fireEvent.press(screen.getByTestId("promo-banner-card-a-dismiss"));

    expect(onPress).toHaveBeenCalledWith(banner);
    expect(onDismiss).toHaveBeenCalledWith(banner);
  });

  it("draws the next banner when it is handed one", () => {
    const view = renderWithProviders(
      <PromoBannerSlot
        banner={makeBanner("a")}
        onPress={onPress}
        onDismiss={onDismiss}
      />,
    );

    view.rerender(
      <PromoBannerSlot
        banner={makeBanner("b")}
        onPress={onPress}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByText("Banner b")).toBeTruthy();
    expect(screen.queryByText("Banner a")).toBeNull();
  });
});
