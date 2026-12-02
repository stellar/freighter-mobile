import { fireEvent, screen } from "@testing-library/react-native";
import {
  isHalfVisible,
  PromoBannerSlot,
} from "components/promoBanner/PromoBannerSlot";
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

  describe("the viewed card", () => {
    const onCardViewed = jest.fn();
    const windowHeight = Dimensions.get("window").height;
    let cardY = 300;

    const layoutEvent = {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 72 } },
    };

    const element = (
      banner: PromoBanner,
      props: { isActive?: boolean; viewCheckKey?: number } = {},
    ) => (
      <PromoBannerSlot
        banner={banner}
        onPress={onPress}
        onDismiss={onDismiss}
        onCardViewed={onCardViewed}
        {...props}
      />
    );
    const layOut = () =>
      fireEvent(screen.getByTestId("promo-banner-slot"), "layout", layoutEvent);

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

    it("reports the card once the slot is laid out", () => {
      const banner = makeBanner("a");
      renderWithProviders(element(banner));
      expect(onCardViewed).not.toHaveBeenCalled();

      layOut();

      expect(onCardViewed).toHaveBeenCalledWith(banner);
    });

    it("reports the next banner when it takes the slot", () => {
      const next = makeBanner("b");
      const { rerender } = renderWithProviders(element(makeBanner("a")));
      layOut();

      rerender(element(next));

      expect(onCardViewed).toHaveBeenLastCalledWith(next);
    });

    it("reports nothing for a card scrolled off screen", () => {
      cardY = windowHeight;
      renderWithProviders(element(makeBanner("a")));

      layOut();

      expect(onCardViewed).not.toHaveBeenCalled();
    });

    it("looks again when asked, for a card that scrolled into view", () => {
      cardY = windowHeight;
      const banner = makeBanner("a");
      const { rerender } = renderWithProviders(element(banner));
      layOut();
      expect(onCardViewed).not.toHaveBeenCalled();

      // Home scrolled, and the card is now on screen.
      cardY = 300;
      rerender(element(banner, { viewCheckKey: 1 }));

      expect(onCardViewed).toHaveBeenCalledWith(banner);
    });

    it("reports nothing while Home is not in front", () => {
      renderWithProviders(element(makeBanner("a"), { isActive: false }));

      layOut();

      expect(onCardViewed).not.toHaveBeenCalled();
    });
  });
});
