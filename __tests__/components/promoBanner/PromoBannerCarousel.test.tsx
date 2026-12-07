import { fireEvent, screen } from "@testing-library/react-native";
import { PromoBannerCarousel } from "components/promoBanner/PromoBannerCarousel";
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

describe("PromoBannerCarousel", () => {
  const onPress = jest.fn();
  const onDismiss = jest.fn();
  const onActiveIndexChange = jest.fn();

  const renderCarousel = (banners: PromoBanner[]) =>
    renderWithProviders(
      <PromoBannerCarousel
        banners={banners}
        onPress={onPress}
        onDismiss={onDismiss}
        onActiveIndexChange={onActiveIndexChange}
      />,
    );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders nothing without banners", () => {
    renderCarousel([]);

    expect(screen.queryByTestId("promo-banner-carousel")).toBeNull();
  });

  it("shows a single banner with no dots", () => {
    renderCarousel([makeBanner("a")]);

    expect(screen.getByText("Banner a")).toBeTruthy();
    expect(screen.queryByTestId("promo-banner-carousel-dots")).toBeNull();
    expect(screen.queryByTestId("promo-banner-carousel-scroll")).toBeNull();
  });

  it("shows every banner in order with a dot each", () => {
    renderCarousel([makeBanner("a"), makeBanner("b"), makeBanner("c")]);

    expect(screen.getByText("Banner a")).toBeTruthy();
    expect(screen.getByText("Banner b")).toBeTruthy();
    expect(screen.getByText("Banner c")).toBeTruthy();
    expect(screen.getByTestId("promo-banner-carousel-dot-2")).toBeTruthy();
    expect(screen.queryByTestId("promo-banner-carousel-dot-3")).toBeNull();
  });

  it("follows a swipe to the next banner", () => {
    renderCarousel([makeBanner("a"), makeBanner("b")]);

    fireEvent(screen.getByTestId("promo-banner-carousel"), "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 72 } },
    });
    fireEvent.scroll(screen.getByTestId("promo-banner-carousel-scroll"), {
      nativeEvent: { contentOffset: { x: 300, y: 0 } },
    });

    expect(onActiveIndexChange).toHaveBeenLastCalledWith(1);
  });

  it("passes taps and dismissals through with their banner", () => {
    const banners = [makeBanner("a"), makeBanner("b")];
    renderCarousel(banners);

    fireEvent.press(screen.getByTestId("promo-banner-card-b-open"));
    fireEvent.press(screen.getByTestId("promo-banner-card-a-dismiss"));

    expect(onPress).toHaveBeenCalledWith(banners[1]);
    expect(onDismiss).toHaveBeenCalledWith(banners[0]);
  });

  it("stays on a valid banner after the last one is dismissed", () => {
    const banners = [makeBanner("a"), makeBanner("b")];
    const { rerender } = renderCarousel(banners);

    fireEvent(screen.getByTestId("promo-banner-carousel"), "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 72 } },
    });
    fireEvent.scroll(screen.getByTestId("promo-banner-carousel-scroll"), {
      nativeEvent: { contentOffset: { x: 300, y: 0 } },
    });

    rerender(
      <PromoBannerCarousel
        banners={[banners[0]]}
        onPress={onPress}
        onDismiss={onDismiss}
        onActiveIndexChange={onActiveIndexChange}
      />,
    );

    expect(onActiveIndexChange).toHaveBeenLastCalledWith(0);
    expect(screen.getByText("Banner a")).toBeTruthy();
  });

  it("starts at the first banner again after dropping to one", () => {
    const banners = [makeBanner("a"), makeBanner("b")];
    const carousel = (shown: PromoBanner[]) => (
      <PromoBannerCarousel
        banners={shown}
        onPress={onPress}
        onDismiss={onDismiss}
        onActiveIndexChange={onActiveIndexChange}
      />
    );
    const { rerender } = renderCarousel(banners);

    fireEvent(screen.getByTestId("promo-banner-carousel"), "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 72 } },
    });
    fireEvent.scroll(screen.getByTestId("promo-banner-carousel-scroll"), {
      nativeEvent: { contentOffset: { x: 300, y: 0 } },
    });
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(1);

    // One banner has no scroll view. The next one mounts at the first card.
    rerender(carousel([banners[0]]));
    rerender(carousel(banners));

    expect(onActiveIndexChange).toHaveBeenLastCalledWith(0);
  });
});
