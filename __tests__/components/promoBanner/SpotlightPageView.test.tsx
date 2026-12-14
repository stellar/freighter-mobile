import { useIsFocused } from "@react-navigation/native";
import { fireEvent, screen } from "@testing-library/react-native";
import { SpotlightPageView } from "components/promoBanner/SpotlightPageView";
import { PromoBanner, SpotlightPage } from "helpers/promoBanner";
import { validPayload } from "helpers/promoBanner/fixtures";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { StyleSheet } from "react-native";

jest.mock("@react-native-async-storage/async-storage");

const mockUseIsFocused = useIsFocused as jest.Mock;

const basePage: SpotlightPage = {
  type: "spotlight",
  theme: { type: "color", background_color: "#0B4FC4", text: "light" },
  hero: {
    title: "Receive USDC across networks",
    subtitle: "From Ethereum, Polygon, or Base to your Stellar wallet.",
    image_url: "https://banners.example.org/usdc/networks.png",
  },
  buttons: [
    {
      id: "start",
      style: "primary",
      label: "Get started",
      action: { type: "screen", screen: "receive" },
    },
    {
      id: "later",
      style: "secondary",
      label: "Maybe later",
      action: { type: "close" },
    },
  ],
};

const makeBanner = (page: SpotlightPage): PromoBanner =>
  ({
    ...validPayload,
    page,
    id: "usdc",
    priority: 0,
    networks: ["PUBLIC"],
    dismissible: true,
    translations: { pt: { "Get started": "Começar" } },
  }) as PromoBanner;

describe("SpotlightPageView", () => {
  const onClose = jest.fn();
  const onAction = jest.fn();
  const onScrollInfo = jest.fn();

  const renderPage = (page: SpotlightPage = basePage) =>
    renderWithProviders(
      <SpotlightPageView
        banner={makeBanner(page)}
        page={page}
        onClose={onClose}
        onAction={onAction}
        onScrollInfo={onScrollInfo}
      />,
    );

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseIsFocused.mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("renders the hero and both buttons, with no scroll cue or rows", () => {
    renderPage();

    expect(screen.getByText(basePage.hero.title)).toBeTruthy();
    expect(screen.getByText(basePage.hero.subtitle as string)).toBeTruthy();
    // The art is hidden from screen readers, as decoration.
    expect(
      screen.getByTestId("promo-banner-hero-image", {
        includeHiddenElements: true,
      }),
    ).toBeTruthy();
    expect(screen.getByTestId("promo-banner-button-start")).toBeTruthy();
    expect(screen.getByTestId("promo-banner-button-later")).toBeTruthy();
    expect(screen.queryByTestId("promo-banner-hero-cue")).toBeNull();
    expect(screen.queryByTestId("promo-banner-footer-link")).toBeNull();
  });

  it("keeps the buttons outside the scrolling hero", () => {
    renderPage();

    const scroll = screen.getByTestId("promo-banner-page-scroll");
    const buttons = screen.getByTestId("promo-banner-page-buttons");
    expect(
      scroll.findAll(
        (node) => node.props.testID === "promo-banner-button-start",
      ),
    ).toHaveLength(0);
    expect(
      buttons.findAll(
        (node) => node.props.testID === "promo-banner-button-start",
      ).length,
    ).toBeGreaterThan(0);
    // The hero fills the room above the buttons and no more.
    const hero = StyleSheet.flatten(
      screen.getByTestId("promo-banner-hero").props.style,
    );
    expect(hero.flexGrow).toBe(1);
    expect(hero.minHeight).toBeUndefined();
  });

  it("draws the theme behind the whole page", () => {
    renderPage();

    expect(screen.getByTestId("promo-banner-page-background")).toBeTruthy();
    expect(
      StyleSheet.flatten(screen.getByTestId("promo-banner-page").props.style)
        .backgroundColor,
    ).toBe("#0B4FC4");
  });

  it("uses the app's page when there is no theme", () => {
    renderPage({ ...basePage, theme: undefined });

    expect(screen.queryByTestId("promo-banner-page-background")).toBeNull();
  });

  it("hands a tapped button's action and id to the page's owner", () => {
    renderPage();

    fireEvent.press(screen.getByTestId("promo-banner-button-later"));

    expect(onAction).toHaveBeenCalledWith({ type: "close" }, "later");
  });

  it("ignores a second tap that follows at once", () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(10_000);
    renderPage();

    fireEvent.press(screen.getByTestId("promo-banner-button-start"));
    now.mockReturnValue(10_300);
    fireEvent.press(screen.getByTestId("promo-banner-button-start"));
    expect(onAction).toHaveBeenCalledTimes(1);

    now.mockReturnValue(11_500);
    fireEvent.press(screen.getByTestId("promo-banner-button-start"));
    expect(onAction).toHaveBeenCalledTimes(2);
  });

  it("closes from the ✕", () => {
    renderPage();

    fireEvent.press(screen.getByTestId("promo-banner-page-close"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("reports the page as fully in view once its sizes are known", () => {
    renderPage();
    const scroll = screen.getByTestId("promo-banner-page-scroll");

    fireEvent(scroll, "layout", { nativeEvent: { layout: { height: 700 } } });
    fireEvent(scroll, "contentSizeChange", 390, 700);

    expect(onScrollInfo).toHaveBeenLastCalledWith({
      offsetY: 0,
      contentHeight: 700,
      viewportHeight: 700,
    });
  });

  describe("the bar over the page", () => {
    const scrollTo = (y: number) =>
      fireEvent.scroll(screen.getByTestId("promo-banner-page-scroll"), {
        nativeEvent: {
          contentOffset: { x: 0, y },
          contentSize: { width: 390, height: 1200 },
          layoutMeasurement: { width: 390, height: 600 },
        },
      });

    it("fills with the theme's background color once the hero scrolls", () => {
      renderPage();
      expect(screen.queryByTestId("promo-banner-page-bar-fill")).toBeNull();

      scrollTo(40);
      expect(
        StyleSheet.flatten(
          screen.getByTestId("promo-banner-page-bar-fill").props.style,
        ).backgroundColor,
      ).toBe("#0B4FC4");

      // Back at the top the hero art runs up behind the button again.
      scrollTo(0);
      expect(screen.queryByTestId("promo-banner-page-bar-fill")).toBeNull();
    });

    it("gets Home's header fade on a page with no theme", () => {
      renderPage({ ...basePage, theme: undefined });
      expect(screen.queryByTestId("header-fade")).toBeNull();

      scrollTo(40);

      expect(screen.getByTestId("header-fade")).toBeTruthy();
      expect(screen.queryByTestId("promo-banner-page-bar-fill")).toBeNull();
    });
  });
});
