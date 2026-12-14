import {
  getBannerNamespace,
  registerBannerTranslations,
  resolveBannerText,
  syncBannerTranslations,
  unregisterBannerTranslations,
} from "helpers/promoBannerText";
import i18n from "i18n";

const banner = {
  id: "ethena",
  translations: {
    pt: {
      "Meet Ethena on Stellar": "Conheça a Ethena na Stellar",
      "USDe and sUSDe are now available.": "USDe e sUSDe já estão disponíveis.",
      // The app has its own Portuguese for this text. The banner's wins.
      Send: "Mandar",
    },
    fr: {
      "Meet Ethena on Stellar": "Découvrez Ethena sur Stellar",
    },
  },
};

describe("promoBannerText", () => {
  afterEach(() => {
    syncBannerTranslations([]);
  });

  it("names a banner's namespace after its flag", () => {
    expect(getBannerNamespace("ethena")).toBe("promo_banner_ethena");
  });

  it("registers one bundle per language and removes them again", () => {
    registerBannerTranslations(banner);

    expect(i18n.hasResourceBundle("pt", "promo_banner_ethena")).toBe(true);
    expect(i18n.hasResourceBundle("fr", "promo_banner_ethena")).toBe(true);

    unregisterBannerTranslations("ethena");

    expect(i18n.hasResourceBundle("pt", "promo_banner_ethena")).toBe(false);
    expect(i18n.hasResourceBundle("fr", "promo_banner_ethena")).toBe(false);
  });

  it("uses the banner's own translation first", () => {
    registerBannerTranslations(banner);

    expect(resolveBannerText("ethena", "Meet Ethena on Stellar", "pt")).toBe(
      "Conheça a Ethena na Stellar",
    );
    expect(resolveBannerText("ethena", "Send", "pt")).toBe("Mandar");
  });

  it("reads text that holds dots and colons as one key", () => {
    registerBannerTranslations(banner);

    expect(
      resolveBannerText("ethena", "USDe and sUSDe are now available.", "pt"),
    ).toBe("USDe e sUSDe já estão disponíveis.");

    registerBannerTranslations({
      id: "colon",
      translations: {
        pt: { "Note: fees apply. See docs.": "Nota: há taxas." },
      },
    });
    expect(
      resolveBannerText("colon", "Note: fees apply. See docs.", "pt"),
    ).toBe("Nota: há taxas.");
  });

  it("falls back to the app's translation of the same English text", () => {
    registerBannerTranslations({ id: "plain", translations: {} });
    const english = i18n.getResource("en", "translations", "home.send");
    const portuguese = i18n.getResource("pt", "translations", "home.send");

    expect(english).not.toBe(portuguese);
    expect(resolveBannerText("plain", english, "pt")).toBe(portuguese);
  });

  it("falls back to the English, one string at a time", () => {
    registerBannerTranslations(banner);

    expect(resolveBannerText("ethena", "Scroll to discover tokens", "pt")).toBe(
      "Scroll to discover tokens",
    );
    // The rest of the banner stays translated.
    expect(resolveBannerText("ethena", "Meet Ethena on Stellar", "pt")).toBe(
      "Conheça a Ethena na Stellar",
    );
  });

  it("resolves a regional variant to its language", () => {
    registerBannerTranslations(banner);

    expect(resolveBannerText("ethena", "Meet Ethena on Stellar", "pt-BR")).toBe(
      "Conheça a Ethena na Stellar",
    );
  });

  it("translates into a language the app does not ship", () => {
    registerBannerTranslations(banner);

    expect(resolveBannerText("ethena", "Meet Ethena on Stellar", "fr")).toBe(
      "Découvrez Ethena sur Stellar",
    );
    // Nothing else exists in French, so the rest is English.
    expect(resolveBannerText("ethena", "Send", "fr")).toBe("Send");
  });

  it("returns the English for English and for an unknown banner", () => {
    registerBannerTranslations(banner);

    expect(resolveBannerText("ethena", "Meet Ethena on Stellar", "en")).toBe(
      "Meet Ethena on Stellar",
    );
    expect(resolveBannerText("missing", "Meet Ethena on Stellar", "pt")).toBe(
      "Meet Ethena on Stellar",
    );
  });

  it("keeps one banner's translations apart from another's", () => {
    registerBannerTranslations(banner);
    registerBannerTranslations({
      id: "other",
      translations: { pt: { "Meet Ethena on Stellar": "Outro texto" } },
    });

    expect(resolveBannerText("other", "Meet Ethena on Stellar", "pt")).toBe(
      "Outro texto",
    );
    expect(resolveBannerText("ethena", "Meet Ethena on Stellar", "pt")).toBe(
      "Conheça a Ethena na Stellar",
    );
  });

  it("drops strings an edited payload no longer has", () => {
    registerBannerTranslations(banner);
    registerBannerTranslations({
      id: "ethena",
      translations: { pt: { "New title": "Novo título" } },
    });

    expect(resolveBannerText("ethena", "New title", "pt")).toBe("Novo título");
    expect(resolveBannerText("ethena", "Meet Ethena on Stellar", "pt")).toBe(
      "Meet Ethena on Stellar",
    );
    expect(i18n.hasResourceBundle("fr", "promo_banner_ethena")).toBe(false);
  });

  it("syncs to the live banners and removes the ones that are gone", () => {
    syncBannerTranslations([banner, { id: "other", translations: { pt: {} } }]);
    expect(i18n.hasResourceBundle("pt", "promo_banner_other")).toBe(true);

    syncBannerTranslations([banner]);

    expect(i18n.hasResourceBundle("pt", "promo_banner_other")).toBe(false);
    expect(i18n.hasResourceBundle("pt", "promo_banner_ethena")).toBe(true);
  });

  it("uses the app's translation only when every key for the text agrees", () => {
    // "Swap" is "Trocar" under each of its keys.
    expect(resolveBannerText("ethena", "Swap", "pt")).toBe("Trocar");
    // "Rate" is a price under one key and a fee under another.
    expect(resolveBannerText("ethena", "Rate", "pt")).toBe("Rate");
  });

  it("does not use the app's translation when one key for the text has none", () => {
    // "Swap" sits under several keys. One of them loses its Portuguese.
    const getResource = i18n.getResource.bind(i18n);
    let isFirstWalletKey = true;
    const spy = jest
      .spyOn(i18n, "getResource")
      .mockImplementation((language, namespace, key, options) => {
        // The first lookup is the banner's own text. The app's keys follow.
        if (namespace === "translations" && isFirstWalletKey) {
          isFirstWalletKey = false;
          return undefined;
        }
        return getResource(language, namespace, key, options);
      });

    expect(resolveBannerText("plain", "Swap", "pt")).toBe("Swap");

    spy.mockRestore();
    expect(resolveBannerText("plain", "Swap", "pt")).toBe("Trocar");
  });

  it("leaves the app's text with a placeholder alone", () => {
    expect(resolveBannerText("ethena", "Version {{version}}", "pt")).toBe(
      "Version {{version}}",
    );
  });

  it("leaves out a block for English, the payload's own language", () => {
    registerBannerTranslations({
      id: "english",
      translations: {
        en: { "Meet Ethena on Stellar": "EN block" },
        pt: { "Meet Ethena on Stellar": "Conheça a Ethena na Stellar" },
      },
    });

    expect(i18n.hasResourceBundle("en", "promo_banner_english")).toBe(false);
    expect(resolveBannerText("english", "Meet Ethena on Stellar", "en")).toBe(
      "Meet Ethena on Stellar",
    );
    expect(resolveBannerText("english", "Meet Ethena on Stellar", "pt")).toBe(
      "Conheça a Ethena na Stellar",
    );
  });

  it("does not cut a three-letter language down to another one", () => {
    registerBannerTranslations({
      id: "finnish",
      translations: { fi: { "Meet Ethena on Stellar": "Tutustu Ethenaan" } },
    });

    expect(
      resolveBannerText("finnish", "Meet Ethena on Stellar", "fil-PH"),
    ).toBe("Meet Ethena on Stellar");
    expect(
      resolveBannerText("finnish", "Meet Ethena on Stellar", "fi-FI"),
    ).toBe("Tutustu Ethenaan");
  });

  it("leaves a previewed banner in place when the live banners sync", () => {
    registerBannerTranslations({
      id: "preview.ethena",
      translations: { pt: { "Meet Ethena on Stellar": "Prévia" } },
    });

    syncBannerTranslations([]);

    expect(
      resolveBannerText("preview.ethena", "Meet Ethena on Stellar", "pt"),
    ).toBe("Prévia");
    unregisterBannerTranslations("preview.ethena");
  });
});
