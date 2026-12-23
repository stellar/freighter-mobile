import { useNavigation } from "@react-navigation/native";
import { fireEvent, screen } from "@testing-library/react-native";
import { PromoBannerPreviewSection } from "components/promoBanner/PromoBannerPreviewSection";
import { usePromoBannerPreviewStore } from "ducks/promoBannerPreview";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { validPayload } from "helpers/promoBanner/fixtures";
import { syncBannerTranslations } from "helpers/promoBannerText";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

jest.mock("config/promoBanner", () => ({
  PROMO_BANNER_IMAGE_HOSTS: ["banners.example.org"],
  PROMO_BANNER_MAX_PAYLOAD_BYTES: 32768,
}));

const mockUseNavigation = useNavigation as jest.Mock;

const translatedPayload = {
  ...validPayload,
  translations: {
    pt: { [validPayload.card.title]: "Conheça a Ethena na Stellar" },
  },
};

describe("PromoBannerPreviewSection", () => {
  const onOpenPage = jest.fn();
  const navigation = { navigate: jest.fn() };

  const paste = (bannerId: string, payload: unknown) => {
    fireEvent.changeText(
      screen.getByTestId("promo-banner-preview-id"),
      bannerId,
    );
    fireEvent.changeText(
      screen.getByTestId("promo-banner-preview-json"),
      typeof payload === "string" ? payload : JSON.stringify(payload),
    );
    fireEvent.press(screen.getByTestId("promo-banner-preview-check"));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseNavigation.mockReturnValue(navigation);
    usePromoBannerPreviewStore.setState({ banner: null, language: "en" });
    useRemoteConfigStore.setState({ promoBanners: [] });
    renderWithProviders(<PromoBannerPreviewSection onOpenPage={onOpenPage} />);
  });

  afterEach(() => {
    syncBannerTranslations([]);
  });

  it("draws the real card from the sample payload", () => {
    paste("ethena", validPayload);

    expect(screen.getByTestId("promo-banner-card-preview.ethena")).toBeTruthy();
    expect(screen.getByText(validPayload.card.title)).toBeTruthy();
    expect(screen.getByTestId("promo-banner-preview-size")).toBeTruthy();
    expect(screen.queryByTestId("promo-banner-preview-errors")).toBeNull();
  });

  it("lists every failed path of a broken payload and draws nothing", () => {
    paste("ethena", {
      ...validPayload,
      card: { ...validPayload.card, title: "" },
      surprise: true,
    });

    expect(screen.getByTestId("promo-banner-preview-errors")).toBeTruthy();
    expect(screen.getByText(/card\.title: /)).toBeTruthy();
    expect(screen.getByText(/surprise: /)).toBeTruthy();
    expect(screen.queryByTestId("promo-banner-card-preview.ethena")).toBeNull();
    expect(usePromoBannerPreviewStore.getState().banner).toBeNull();
  });

  it("reports text that is not JSON", () => {
    paste("ethena", "{ nope");

    expect(screen.getByText(/payload: is not valid JSON/)).toBeTruthy();
  });

  it("opens the page preview with the pasted banner", () => {
    paste("ethena", validPayload);

    fireEvent.press(screen.getByTestId("promo-banner-preview-open-page"));

    expect(onOpenPage).toHaveBeenCalledTimes(1);
    expect(navigation.navigate).toHaveBeenCalledWith(
      "PromoBannerPreviewScreen",
    );
    expect(usePromoBannerPreviewStore.getState().banner?.id).toBe(
      "preview.ethena",
    );
  });

  it("offers no page preview for a banner with only an action", () => {
    paste("ethena", {
      schema_version: 1,
      card: { title: "Receive tokens" },
      action: { type: "screen", screen: "receive" },
    });

    expect(screen.queryByTestId("promo-banner-preview-open-page")).toBeNull();
    expect(screen.getByText(/its action: receive/)).toBeTruthy();
  });

  it("lists untranslated strings and switches the preview's language", () => {
    paste("ethena", translatedPayload);

    expect(screen.getByTestId("promo-banner-preview-missing-pt")).toBeTruthy();
    // English first.
    expect(screen.getAllByText(validPayload.card.title).length).toBeGreaterThan(
      0,
    );

    fireEvent.press(screen.getByTestId("promo-banner-preview-language-pt"));

    expect(screen.getByText("Conheça a Ethena na Stellar")).toBeTruthy();
    expect(usePromoBannerPreviewStore.getState().language).toBe("pt");
    // A string with no translation stays in English on the card.
    expect(
      screen.getAllByText(validPayload.card.subtitle as string).length,
    ).toBeGreaterThan(0);
  });

  it("shows an edited translation when it is checked again", () => {
    paste("ethena", translatedPayload);
    fireEvent.press(screen.getByTestId("promo-banner-preview-language-pt"));
    expect(screen.getByText("Conheça a Ethena na Stellar")).toBeTruthy();

    paste("ethena", {
      ...validPayload,
      translations: {
        pt: { [validPayload.card.title]: "Descubra a Ethena na Stellar" },
      },
    });

    expect(usePromoBannerPreviewStore.getState().language).toBe("pt");
    expect(screen.getByText("Descubra a Ethena na Stellar")).toBeTruthy();
  });

  it("never touches the live banners", () => {
    paste("ethena", validPayload);

    expect(useRemoteConfigStore.getState().promoBanners).toEqual([]);
  });

  it("clears the preview", () => {
    paste("ethena", validPayload);

    fireEvent.press(screen.getByTestId("promo-banner-preview-clear"));

    expect(screen.queryByTestId("promo-banner-card-preview.ethena")).toBeNull();
    expect(usePromoBannerPreviewStore.getState().banner).toBeNull();
    expect(screen.getByTestId("promo-banner-preview-json").props.value).toBe(
      "",
    );
  });
});
