import { fireEvent, screen } from "@testing-library/react-native";
import {
  isHalfVisible,
  PromoBannerCarousel,
} from "components/promoBanner/PromoBannerCarousel";
import { PromoBanner } from "helpers/promoBanner";
import { validPayload } from "helpers/promoBanner/fixtures";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { Dimensions, View } from "react-native";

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

  describe("viewed cards", () => {
    const onCardViewed = jest.fn();
    const windowHeight = Dimensions.get("window").height;
    let cardY = 300;

    const layoutEvent = {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 72 } },
    };

    const renderViewed = (banners: PromoBanner[], isActive = true) =>
      renderWithProviders(
        <PromoBannerCarousel
          banners={banners}
          onPress={onPress}
          onDismiss={onDismiss}
          onCardViewed={onCardViewed}
          isActive={isActive}
        />,
      );

    beforeEach(() => {
      cardY = 300;
      jest
        .spyOn(View.prototype, "measureInWindow")
        .mockImplementation((callback) => callback(0, cardY, 300, 72));
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("counts half a card as visible, and less as not", () => {
      expect(isHalfVisible(300, 72, 800)).toBe(true);
      expect(isHalfVisible(-36, 72, 800)).toBe(true);
      expect(isHalfVisible(-37, 72, 800)).toBe(false);
      expect(isHalfVisible(764, 72, 800)).toBe(true);
      expect(isHalfVisible(765, 72, 800)).toBe(false);
      expect(isHalfVisible(300, 0, 800)).toBe(false);
    });

    it("reports the card in view once the carousel is laid out", () => {
      const banners = [makeBanner("a"), makeBanner("b")];
      renderViewed(banners);
      expect(onCardViewed).not.toHaveBeenCalled();

      fireEvent(
        screen.getByTestId("promo-banner-carousel"),
        "layout",
        layoutEvent,
      );

      expect(onCardViewed).toHaveBeenCalledWith(banners[0], 0);
      expect(onCardViewed).not.toHaveBeenCalledWith(banners[1], 1);
    });

    it("reports the next card after a swipe to it", () => {
      const banners = [makeBanner("a"), makeBanner("b")];
      renderViewed(banners);
      fireEvent(
        screen.getByTestId("promo-banner-carousel"),
        "layout",
        layoutEvent,
      );

      fireEvent.scroll(screen.getByTestId("promo-banner-carousel-scroll"), {
        nativeEvent: { contentOffset: { x: 300, y: 0 } },
      });

      expect(onCardViewed).toHaveBeenLastCalledWith(banners[1], 1);
    });

    it("reports nothing for a card scrolled off screen", () => {
      cardY = windowHeight;
      renderViewed([makeBanner("a")]);

      fireEvent(
        screen.getByTestId("promo-banner-carousel"),
        "layout",
        layoutEvent,
      );

      expect(onCardViewed).not.toHaveBeenCalled();
    });

    it("looks again when asked, for a card that scrolled into view", () => {
      cardY = windowHeight;
      const banners = [makeBanner("a")];
      const element = (viewCheckKey: number) => (
        <PromoBannerCarousel
          banners={banners}
          onPress={onPress}
          onDismiss={onDismiss}
          onCardViewed={onCardViewed}
          viewCheckKey={viewCheckKey}
        />
      );
      const { rerender } = renderWithProviders(element(0));
      fireEvent(
        screen.getByTestId("promo-banner-carousel"),
        "layout",
        layoutEvent,
      );
      expect(onCardViewed).not.toHaveBeenCalled();

      // Home scrolled, and the card is now on screen.
      cardY = 300;
      rerender(element(1));

      expect(onCardViewed).toHaveBeenCalledWith(banners[0], 0);
    });

    it("measures the cards, and leaves the dots under them out", () => {
      // The whole carousel is the card and its dots. With its top cut off,
      // half of that box can be on screen while less than half the card is.
      const measured: (string | undefined)[] = [];
      jest
        .spyOn(View.prototype, "measureInWindow")
        .mockImplementation(function measure(
          this: { props: { testID?: string } },
          callback,
        ) {
          measured.push(this.props.testID);
          callback(0, 300, 300, 72);
        });
      renderViewed([makeBanner("a"), makeBanner("b")]);

      fireEvent(
        screen.getByTestId("promo-banner-carousel"),
        "layout",
        layoutEvent,
      );

      expect(measured).toEqual(["promo-banner-carousel-cards"]);
      expect(onCardViewed).toHaveBeenCalledTimes(1);
    });

    it("reports nothing while Home is not in front", () => {
      renderViewed([makeBanner("a")], false);

      fireEvent(
        screen.getByTestId("promo-banner-carousel"),
        "layout",
        layoutEvent,
      );

      expect(onCardViewed).not.toHaveBeenCalled();
    });
  });
});
