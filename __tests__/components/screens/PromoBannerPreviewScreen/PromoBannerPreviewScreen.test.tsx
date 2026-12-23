import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { fireEvent, screen } from "@testing-library/react-native";
import { PromoBannerPreviewScreen } from "components/screens/PromoBannerPreviewScreen";
import { ROOT_NAVIGATOR_ROUTES, RootStackParamList } from "config/routes";
import { usePromoBannerPreviewStore } from "ducks/promoBannerPreview";
import { PromoBanner } from "helpers/promoBanner";
import { validPayload } from "helpers/promoBanner/fixtures";
import {
  registerBannerTranslations,
  syncBannerTranslations,
  unregisterBannerTranslations,
} from "helpers/promoBannerText";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { Alert } from "react-native";
import {
  trackPromoBannerCtaTapped,
  trackPromoBannerOpened,
  trackPromoBannerPageClosed,
} from "services/analytics/promoBanner";

jest.mock("@react-native-async-storage/async-storage");

jest.mock("services/analytics/promoBanner", () => ({
  trackPromoBannerOpened: jest.fn(),
  trackPromoBannerCtaTapped: jest.fn(),
  trackPromoBannerPageClosed: jest.fn(),
}));

type ScreenProps = NativeStackScreenProps<
  RootStackParamList,
  typeof ROOT_NAVIGATOR_ROUTES.PROMO_BANNER_PREVIEW_SCREEN
>;

const banner = {
  ...validPayload,
  id: "preview.ethena",
  priority: 0,
  networks: ["PUBLIC"],
  dismissible: true,
  translations: {
    pt: { [validPayload.card.title]: "Conheça a Ethena na Stellar" },
  },
} as PromoBanner;

const renderScreen = () => {
  const navigation = { goBack: jest.fn(), canGoBack: jest.fn(() => true) };
  const view = renderWithProviders(
    <PromoBannerPreviewScreen
      {...({
        navigation,
        route: {
          key: "preview",
          name: ROOT_NAVIGATOR_ROUTES.PROMO_BANNER_PREVIEW_SCREEN,
        },
      } as unknown as ScreenProps)}
    />,
  );

  return { navigation, ...view };
};

describe("PromoBannerPreviewScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    registerBannerTranslations(banner);
    usePromoBannerPreviewStore.setState({ banner, language: "en" });
  });

  afterEach(() => {
    unregisterBannerTranslations(banner.id);
    syncBannerTranslations([]);
  });

  it("draws the real page from the pasted banner", () => {
    renderScreen();

    expect(screen.getByTestId("promo-banner-page")).toBeTruthy();
    expect(screen.getByText(validPayload.card.title)).toBeTruthy();
  });

  it("draws it in the language the preview selected", () => {
    usePromoBannerPreviewStore.setState({ language: "pt" });

    renderScreen();

    expect(screen.getByText("Conheça a Ethena na Stellar")).toBeTruthy();
  });

  it("names what a button would open and goes nowhere", () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    renderScreen();
    const button = validPayload.page?.items[0].buttons[0];

    fireEvent.press(screen.getByTestId(`promo-banner-button-${button?.id}`));

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0][1]).toContain(button?.id);
    alert.mockRestore();
  });

  it("sends no engagement events", () => {
    const { unmount } = renderScreen();
    const button = validPayload.page?.items[0].buttons[0];
    jest.spyOn(Alert, "alert").mockImplementation(() => {});

    fireEvent.press(screen.getByTestId(`promo-banner-button-${button?.id}`));
    unmount();

    expect(trackPromoBannerOpened).not.toHaveBeenCalled();
    expect(trackPromoBannerCtaTapped).not.toHaveBeenCalled();
    expect(trackPromoBannerPageClosed).not.toHaveBeenCalled();
  });

  it("goes back when there is nothing to preview", () => {
    usePromoBannerPreviewStore.setState({ banner: null });

    const { navigation } = renderScreen();

    expect(screen.queryByTestId("promo-banner-page")).toBeNull();
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it("closes from the ✕", () => {
    const { navigation } = renderScreen();

    fireEvent.press(screen.getByTestId("promo-banner-page-close"));

    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });
});
