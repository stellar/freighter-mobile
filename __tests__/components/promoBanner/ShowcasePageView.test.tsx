import { useIsFocused } from "@react-navigation/native";
import { fireEvent, screen } from "@testing-library/react-native";
import { ShowcasePageView } from "components/promoBanner/ShowcasePageView";
import { getThemeColors } from "config/colors";
import { BannerActionAvailability } from "helpers/bannerActionAvailability";
import { pxValue } from "helpers/dimensions";
import { getRawDeviceLanguage } from "helpers/localeUtils";
import { BannerAction, PromoBanner, ShowcasePage } from "helpers/promoBanner";
import { validPayload } from "helpers/promoBanner/fixtures";
import { syncBannerTranslations } from "helpers/promoBannerText";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import * as RN from "react-native";
import { Dimensions, ScrollView, StatusBar, StyleSheet } from "react-native";

jest.mock("@react-native-async-storage/async-storage");

const mockUseIsFocused = useIsFocused as jest.Mock;

const basePage = validPayload.page as ShowcasePage;

const makeBanner = (page: ShowcasePage = basePage): PromoBanner =>
  ({
    ...validPayload,
    page,
    id: "ethena",
    priority: 0,
    networks: ["PUBLIC"],
    dismissible: true,
    translations: {},
  }) as PromoBanner;

const styleOf = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID).props.style);

describe("ShowcasePageView", () => {
  const onClose = jest.fn();
  const onAction = jest.fn();
  const onScrollInfo = jest.fn();

  const renderPage = (
    page: ShowcasePage = basePage,
    getActionAvailability?: (action: BannerAction) => BannerActionAvailability,
  ) =>
    renderWithProviders(
      <ShowcasePageView
        banner={makeBanner(page)}
        page={page}
        onClose={onClose}
        onAction={onAction}
        getActionAvailability={getActionAvailability}
        onScrollInfo={onScrollInfo}
      />,
    );

  const scrollTo = (y: number) =>
    fireEvent.scroll(screen.getByTestId("promo-banner-page-scroll"), {
      nativeEvent: {
        contentOffset: { x: 0, y },
        contentSize: { width: 390, height: 2000 },
        layoutMeasurement: { width: 390, height: 800 },
      },
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseIsFocused.mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    syncBannerTranslations([]);
    (getRawDeviceLanguage as jest.Mock).mockReturnValue("en");
  });

  it("renders the hero, every row and the footer link", () => {
    renderPage();

    expect(screen.getByText(basePage.hero.title)).toBeTruthy();
    expect(screen.getByText(basePage.hero.subtitle as string)).toBeTruthy();
    expect(screen.getByText(basePage.hero.scroll_cue as string)).toBeTruthy();
    basePage.items.forEach((item) => {
      expect(screen.getByText(item.title)).toBeTruthy();
      item.buttons.forEach((button) => {
        expect(
          screen.getByTestId(`promo-banner-button-${button.id}`),
        ).toBeTruthy();
      });
    });
    expect(screen.getByTestId("promo-banner-footer-link")).toBeTruthy();
  });

  it("makes the hero at least one screen tall", () => {
    renderPage();

    expect(styleOf("promo-banner-hero").minHeight).toBe(
      Dimensions.get("window").height,
    );
  });

  it("draws the backdrop and the image from the payload", () => {
    renderPage();

    // The art is decorative, so it is hidden from screen readers.
    expect(
      screen.getByTestId("promo-banner-hero-backdrop", {
        includeHiddenElements: true,
      }),
    ).toBeTruthy();
    expect(
      screen.getByTestId("promo-banner-hero-image", {
        includeHiddenElements: true,
      }),
    ).toBeTruthy();
  });

  it("leaves out the parts a hero does not have", () => {
    renderPage({
      ...basePage,
      hero: { title: "Only a title", entrance: "none" },
      footer_link: undefined,
    });

    expect(screen.getByText("Only a title")).toBeTruthy();
    expect(
      screen.queryByTestId("promo-banner-hero-backdrop", {
        includeHiddenElements: true,
      }),
    ).toBeNull();
    expect(
      screen.queryByTestId("promo-banner-hero-image", {
        includeHiddenElements: true,
      }),
    ).toBeNull();
    expect(screen.queryByTestId("promo-banner-hero-cue")).toBeNull();
    expect(screen.queryByTestId("promo-banner-footer-link")).toBeNull();
  });

  it("reports a button tap with its action and id", () => {
    renderPage();
    const button = basePage.items[0].buttons[0];

    fireEvent.press(screen.getByTestId(`promo-banner-button-${button.id}`));

    expect(onAction).toHaveBeenCalledWith(button.action, button.id);
  });

  it("reports a footer link tap with its action and id", () => {
    renderPage();

    fireEvent.press(screen.getByTestId("promo-banner-footer-link"));

    expect(onAction).toHaveBeenCalledWith(
      basePage.footer_link?.action,
      basePage.footer_link?.id,
    );
  });

  it("draws a button the account cannot use as disabled", () => {
    // The fixture's first button opens Swap.
    const swap = basePage.items[0].buttons[0];
    renderPage(basePage, (action) =>
      action.type === "screen" && action.screen === "swap"
        ? "disabled"
        : "available",
    );
    const button = screen.getByTestId(`promo-banner-button-${swap.id}`);

    expect(button.props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: true }),
    );
    fireEvent.press(button);
    expect(onAction).not.toHaveBeenCalled();

    // The row's other buttons are untouched.
    const receive = basePage.items[0].buttons[1];
    fireEvent.press(screen.getByTestId(`promo-banner-button-${receive.id}`));
    expect(onAction).toHaveBeenCalledWith(receive.action, receive.id);
  });

  it("leaves out a button and a footer link that are hidden", () => {
    const swap = basePage.items[0].buttons[0];
    const footerAction = basePage.footer_link?.action;
    renderPage(basePage, (action) =>
      action === footerAction ||
      (action.type === "screen" && action.screen === "swap")
        ? "hidden"
        : "available",
    );

    expect(screen.queryByTestId(`promo-banner-button-${swap.id}`)).toBeNull();
    expect(screen.queryByTestId("promo-banner-footer-link")).toBeNull();
    // The row keeps its title and its other buttons.
    expect(screen.getByText(basePage.items[0].title)).toBeTruthy();
    expect(
      screen.getByTestId(
        `promo-banner-button-${basePage.items[0].buttons[1].id}`,
      ),
    ).toBeTruthy();
  });

  it("shows the sample page in Portuguese, string by string", () => {
    (getRawDeviceLanguage as jest.Mock).mockReturnValue("pt");
    // The footer link's text is one the app already translates, and the
    // sample's block has no entry for it.
    const page: ShowcasePage = {
      ...basePage,
      footer_link: basePage.footer_link && {
        ...basePage.footer_link,
        label: "Receive",
      },
    };
    const banner = makeBanner(page);
    syncBannerTranslations([
      { id: banner.id, translations: validPayload.translations ?? {} },
    ]);

    renderWithProviders(
      <ShowcasePageView
        banner={banner}
        page={page}
        onClose={onClose}
        onAction={onAction}
      />,
    );

    // From the banner's own block.
    expect(screen.getByText("Conheça a Ethena na Stellar")).toBeTruthy();
    expect(screen.getByText("Trocar para USDe")).toBeTruthy();
    // From the app's own translations.
    expect(screen.getByText("Receber")).toBeTruthy();
    // Left out of both, so it stays English while the rest is translated.
    expect(screen.getByText("Receive USDe")).toBeTruthy();
  });

  it("ignores a second tap in quick succession", () => {
    renderPage();
    const [first, second] = basePage.items[0].buttons;

    fireEvent.press(screen.getByTestId(`promo-banner-button-${first.id}`));
    fireEvent.press(screen.getByTestId(`promo-banner-button-${second.id}`));

    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("closes from the pinned ✕", () => {
    renderPage();

    fireEvent.press(screen.getByTestId("promo-banner-page-close"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("scrolls the rows into view from the cue", () => {
    const scrollToSpy = jest
      .spyOn(ScrollView.prototype, "scrollTo")
      .mockImplementation(() => {});
    renderPage();

    fireEvent(screen.getByTestId("promo-banner-page-bar"), "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 100 } },
    });
    fireEvent(
      screen.getByTestId("promo-banner-hero-cue").parent?.parent as never,
      "layout",
      { nativeEvent: { layout: { x: 0, y: 700, width: 390, height: 50 } } },
    );
    fireEvent.press(screen.getByTestId("promo-banner-hero-cue"));

    expect(scrollToSpy).toHaveBeenCalledWith({
      y: 700 - 100 - pxValue(5),
      animated: true,
    });
  });

  it("reports scrolling for the page's metrics", () => {
    renderPage();

    scrollTo(300);

    expect(onScrollInfo).toHaveBeenCalledWith({
      offsetY: 300,
      contentHeight: 2000,
      viewportHeight: 800,
    });
  });

  describe("color theme", () => {
    const page: ShowcasePage = {
      ...basePage,
      theme: {
        type: "color",
        background_color: "#101820",
        gradient: { to: "#1A1A40", angle: 160 },
        glow: { color: "#013CB9", opacity: 0.5, position: "top_right" },
        text: "light",
      },
    };

    it("fixes the fill, gradient and glow behind the scroll content", () => {
      renderPage(page);

      const background = screen.getByTestId("promo-banner-page-background");
      fireEvent(background, "layout", {
        nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 800 } },
      });

      expect(styleOf("promo-banner-page").backgroundColor).toBe("#101820");
      expect(
        screen.getByTestId("promo-banner-page-background-gradient"),
      ).toBeTruthy();
      expect(
        screen.getByTestId("promo-banner-page-background-glow"),
      ).toBeTruthy();
      // Outside the scroll view, so it stays put while the content moves.
      expect(
        screen
          .getByTestId("promo-banner-page-scroll")
          .findAllByProps({ testID: "promo-banner-page-background" }),
      ).toHaveLength(0);
    });

    it("fills the bar with the background color once scrolled", () => {
      renderPage(page);
      expect(screen.queryByTestId("promo-banner-page-bar-fill")).toBeNull();

      scrollTo(40);

      expect(styleOf("promo-banner-page-bar-fill").backgroundColor).toBe(
        "#101820",
      );
    });

    it("uses light text and a light status bar whatever the device's scheme", () => {
      jest.spyOn(RN, "useColorScheme").mockReturnValue("light");
      renderPage(page);

      expect(
        StyleSheet.flatten(screen.getByText(basePage.hero.title).props.style)
          .color,
      ).toBe("#ededed");
      expect(screen.UNSAFE_getByType(StatusBar).props.barStyle).toBe(
        "light-content",
      );
    });

    it("uses dark text when the theme asks for it", () => {
      jest.spyOn(RN, "useColorScheme").mockReturnValue("dark");
      renderPage({
        ...page,
        theme: { type: "color", background_color: "#FFFFFF", text: "dark" },
      });

      expect(
        StyleSheet.flatten(screen.getByText(basePage.hero.title).props.style)
          .color,
      ).toBe("#171717");
      expect(screen.UNSAFE_getByType(StatusBar).props.barStyle).toBe(
        "dark-content",
      );
    });
  });

  describe("image theme", () => {
    const page: ShowcasePage = {
      ...basePage,
      theme: {
        type: "image",
        image_url: "https://banners.example.org/page.png",
        background_color: "#070908",
      },
    };

    it("puts the image at the top of the scroll content, one screen tall", () => {
      renderPage(page);

      const image = screen.getByTestId("promo-banner-page-image");
      expect(StyleSheet.flatten(image.props.style).height).toBe(
        Dimensions.get("window").height,
      );
      expect(
        screen
          .getByTestId("promo-banner-page-scroll")
          .findAllByProps({ testID: "promo-banner-page-image" }).length,
      ).toBeGreaterThan(0);
      expect(styleOf("promo-banner-page").backgroundColor).toBe("#070908");
    });

    it("keeps the image out of the fixed background", () => {
      renderPage(page);

      expect(
        screen.queryByTestId("promo-banner-page-background-image"),
      ).toBeNull();
    });
  });

  describe("no theme", () => {
    const page: ShowcasePage = { ...basePage, theme: undefined };

    it("uses the app's background and follows a light device", () => {
      jest.spyOn(RN, "useColorScheme").mockReturnValue("light");
      renderPage(page);

      expect(styleOf("promo-banner-page").backgroundColor).toBe(
        getThemeColors("light").background.primary,
      );
      expect(screen.queryByTestId("promo-banner-page-background")).toBeNull();
      expect(
        StyleSheet.flatten(screen.getByText(basePage.hero.title).props.style)
          .color,
      ).toBe("#171717");
    });

    it("follows a dark device", () => {
      jest.spyOn(RN, "useColorScheme").mockReturnValue("dark");
      renderPage(page);

      expect(styleOf("promo-banner-page").backgroundColor).toBe(
        getThemeColors("dark").background.primary,
      );
      expect(
        StyleSheet.flatten(screen.getByText(basePage.hero.title).props.style)
          .color,
      ).toBe("#ededed");
    });
  });

  it("gives the status bar back while another screen is on top", () => {
    mockUseIsFocused.mockReturnValue(false);
    renderPage();

    expect(screen.UNSAFE_queryByType(StatusBar)).toBeNull();
  });
});
