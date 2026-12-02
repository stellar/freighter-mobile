import { renderHook } from "@testing-library/react-native";
import { getRawDeviceLanguage } from "helpers/localeUtils";
import { syncBannerTranslations } from "helpers/promoBannerText";
import { BannerLanguageContext, useBannerText } from "hooks/useBannerText";
import React from "react";

jest.mock("helpers/localeUtils", () => ({
  getRawDeviceLanguage: jest.fn(() => "pt"),
  getDeviceLanguage: jest.fn(() => "pt"),
  isSupportedLanguage: jest.fn(() => true),
}));

const mockLanguage = getRawDeviceLanguage as jest.Mock;

describe("useBannerText", () => {
  beforeEach(() => {
    mockLanguage.mockReturnValue("pt");
    syncBannerTranslations([
      {
        id: "ethena",
        translations: {
          pt: { "Meet Ethena on Stellar": "Conheça a Ethena na Stellar" },
          fr: { "Meet Ethena on Stellar": "Découvrez Ethena sur Stellar" },
        },
      },
    ]);
  });

  afterEach(() => {
    syncBannerTranslations([]);
  });

  it("resolves text in the device's language", () => {
    const { result } = renderHook(() => useBannerText("ethena"));

    expect(result.current("Meet Ethena on Stellar")).toBe(
      "Conheça a Ethena na Stellar",
    );
    expect(result.current("Not translated")).toBe("Not translated");
  });

  it("uses a device language the app does not ship", () => {
    mockLanguage.mockReturnValue("fr");

    const { result } = renderHook(() => useBannerText("ethena"));

    expect(result.current("Meet Ethena on Stellar")).toBe(
      "Découvrez Ethena sur Stellar",
    );
  });

  it("follows a language override from the preview", () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <BannerLanguageContext.Provider value="en">
        {children}
      </BannerLanguageContext.Provider>
    );

    const { result } = renderHook(() => useBannerText("ethena"), { wrapper });

    expect(result.current("Meet Ethena on Stellar")).toBe(
      "Meet Ethena on Stellar",
    );
  });
});
