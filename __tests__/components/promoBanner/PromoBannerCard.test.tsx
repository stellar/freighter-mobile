import { fireEvent, screen } from "@testing-library/react-native";
import { PromoBannerCard } from "components/promoBanner/PromoBannerCard";
import { getRawDeviceLanguage } from "helpers/localeUtils";
import { PromoBanner } from "helpers/promoBanner";
import { validPayload } from "helpers/promoBanner/fixtures";
import { syncBannerTranslations } from "helpers/promoBannerText";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import * as RN from "react-native";
import { StyleSheet } from "react-native";

const makeBanner = (overrides: Partial<PromoBanner> = {}): PromoBanner =>
  ({
    ...validPayload,
    id: "ethena",
    priority: 0,
    networks: ["PUBLIC"],
    dismissible: true,
    translations: {},
    ...overrides,
  }) as PromoBanner;

const layout = (width: number, height: number) => ({
  nativeEvent: { layout: { x: 0, y: 0, width, height } },
});

describe("PromoBannerCard", () => {
  const onPress = jest.fn();
  const onDismiss = jest.fn();

  const renderCard = (banner: PromoBanner) =>
    renderWithProviders(
      <PromoBannerCard
        banner={banner}
        onPress={onPress}
        onDismiss={onDismiss}
      />,
    );

  const background = () =>
    screen.getByTestId("promo-banner-card-ethena-background");

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    // The translation test's language and bundles, even when it fails.
    syncBannerTranslations([]);
    (getRawDeviceLanguage as jest.Mock).mockReturnValue("en");
  });

  it("renders the title and subtitle", () => {
    renderCard(makeBanner());

    expect(screen.getByText("Meet Ethena on Stellar")).toBeTruthy();
    expect(screen.getByText("USDe and sUSDe are now available.")).toBeTruthy();
  });

  it("renders without a subtitle", () => {
    renderCard(makeBanner({ card: { title: "Only a title" } }));

    expect(screen.getByText("Only a title")).toBeTruthy();
    expect(screen.queryByText("USDe and sUSDe are now available.")).toBeNull();
  });

  it("reports a tap with its banner", () => {
    const banner = makeBanner();
    renderCard(banner);

    fireEvent.press(screen.getByTestId("promo-banner-card-ethena-open"));

    expect(onPress).toHaveBeenCalledWith(banner);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("dismisses from the ✕ without opening", () => {
    const banner = makeBanner();
    renderCard(banner);

    fireEvent.press(screen.getByTestId("promo-banner-card-ethena-dismiss"));

    expect(onDismiss).toHaveBeenCalledWith(banner);
    expect(onPress).not.toHaveBeenCalled();
  });

  it("has no dismiss button when the banner is not dismissible", () => {
    renderCard(makeBanner({ dismissible: false }));

    expect(screen.queryByTestId("promo-banner-card-ethena-dismiss")).toBeNull();
  });

  it("draws the default dark card when there is no theme", () => {
    renderCard(makeBanner({ card: { title: "Plain" } }));

    expect(StyleSheet.flatten(background().props.style).backgroundColor).toBe(
      "#070908",
    );
    expect(
      screen.queryByTestId("promo-banner-card-ethena-background-image"),
    ).toBeNull();
  });

  it("draws a color theme's fill, gradient and glow", () => {
    renderCard(
      makeBanner({
        card: {
          title: "Color",
          theme: {
            type: "color",
            background_color: "#101010",
            gradient: { to: "#1A1A40", angle: 120 },
            glow: { color: "#013CB9", opacity: 0.67, position: "top_right" },
          },
        },
      }),
    );

    fireEvent(background(), "layout", layout(343, 72));

    expect(StyleSheet.flatten(background().props.style).backgroundColor).toBe(
      "#101010",
    );
    expect(
      screen.getByTestId("promo-banner-card-ethena-background-gradient"),
    ).toBeTruthy();
    expect(
      screen.getByTestId("promo-banner-card-ethena-background-glow"),
    ).toBeTruthy();
  });

  it("draws neither gradient nor glow when a color theme has none", () => {
    renderCard(
      makeBanner({
        card: {
          title: "Flat",
          theme: { type: "color", background_color: "#101010" },
        },
      }),
    );

    fireEvent(background(), "layout", layout(343, 72));

    expect(
      screen.queryByTestId("promo-banner-card-ethena-background-layers"),
    ).toBeNull();
  });

  it("covers the card with an image theme's image over its fill", () => {
    renderCard(
      makeBanner({
        card: {
          title: "Image",
          theme: {
            type: "image",
            image_url: "https://banners.example.org/card.png",
            background_color: "#223344",
          },
        },
      }),
    );

    const image = screen.getByTestId(
      "promo-banner-card-ethena-background-image",
    );
    expect(image.props.source).toEqual({
      uri: "https://banners.example.org/card.png",
    });
    expect(image.props.resizeMode).toBe("cover");
    expect(StyleSheet.flatten(background().props.style).backgroundColor).toBe(
      "#223344",
    );
  });

  it("falls back to the fill when the image fails", () => {
    renderCard(
      makeBanner({
        card: {
          title: "Image",
          theme: {
            type: "image",
            image_url: "https://banners.example.org/card.png",
            background_color: "#223344",
          },
        },
      }),
    );

    fireEvent(
      screen.getByTestId("promo-banner-card-ethena-background-image"),
      "error",
    );

    expect(
      screen.queryByTestId("promo-banner-card-ethena-background-image"),
    ).toBeNull();
    expect(StyleSheet.flatten(background().props.style).backgroundColor).toBe(
      "#223344",
    );
  });

  it("outlines the card in dark mode only", () => {
    const scheme = jest.spyOn(RN, "useColorScheme");

    scheme.mockReturnValue("light");
    const { unmount } = renderCard(makeBanner());
    expect(screen.queryByTestId("promo-banner-card-ethena-outline")).toBeNull();
    unmount();

    scheme.mockReturnValue("dark");
    renderCard(makeBanner());
    expect(screen.getByTestId("promo-banner-card-ethena-outline")).toBeTruthy();
  });

  it("shows its translations, and English for a string without one", () => {
    (getRawDeviceLanguage as jest.Mock).mockReturnValue("pt");
    const banner = makeBanner({
      translations: {
        pt: { "Meet Ethena on Stellar": "Conheça a Ethena na Stellar" },
      },
    });
    syncBannerTranslations([banner]);

    renderCard(banner);

    expect(screen.getByText("Conheça a Ethena na Stellar")).toBeTruthy();
    expect(screen.getByText("USDe and sUSDe are now available.")).toBeTruthy();
  });
});
