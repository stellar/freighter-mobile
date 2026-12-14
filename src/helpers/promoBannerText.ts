import { PROMO_BANNER_FLAG_PREFIX, PromoBanner } from "helpers/promoBanner";
import i18n from "i18n";
import en from "i18n/locales/en/translations.json";

const WALLET_NAMESPACE = "translations";
const SOURCE_LANGUAGE = "en";

// Ids the development preview registers its banner under. No flag can have
// one, since a flag's id holds no dot.
export const PREVIEW_ID_PREFIX = "preview.";

// The languages each registered banner has a bundle for, so the bundles can
// be removed when the banner goes away.
const registered = new Map<string, string[]>();

/** A banner's own i18next namespace, named after its flag. */
export const getBannerNamespace = (bannerId: string): string =>
  `${PROMO_BANNER_FLAG_PREFIX}${bannerId}`;

/** Removes a banner's translations from i18next. */
export const unregisterBannerTranslations = (bannerId: string): void => {
  const namespace = getBannerNamespace(bannerId);
  (registered.get(bannerId) ?? []).forEach((language) => {
    i18n.removeResourceBundle(language, namespace);
  });
  registered.delete(bannerId);
};

/**
 * Adds a banner's `translations` block to i18next under the banner's own
 * namespace, one bundle per language. A block for a language the app does
 * not ship is added like any other. Registering again replaces what was
 * there, so an edited payload leaves no stale strings.
 */
export const registerBannerTranslations = (
  banner: Pick<PromoBanner, "id" | "translations">,
): void => {
  unregisterBannerTranslations(banner.id);

  const namespace = getBannerNamespace(banner.id);
  // The payload's English is the source text, so a block for English has
  // nothing to translate and is left out.
  const languages = Object.keys(banner.translations).filter(
    (language) => language !== SOURCE_LANGUAGE,
  );
  languages.forEach((language) => {
    i18n.addResourceBundle(
      language,
      namespace,
      banner.translations[language],
      false,
      true,
    );
  });
  if (languages.length > 0) {
    registered.set(banner.id, languages);
  }
};

/**
 * Makes i18next hold exactly the translations of the given banners: every
 * one is registered, and a banner that is no longer in the list is removed.
 */
export const syncBannerTranslations = (
  banners: Pick<PromoBanner, "id" | "translations">[],
): void => {
  const liveIds = new Set(banners.map((banner) => banner.id));
  [...registered.keys()]
    // A banner in the development preview is not a live one, and stays.
    .filter(
      (bannerId) =>
        !liveIds.has(bannerId) && !bannerId.startsWith(PREVIEW_ID_PREFIX),
    )
    .forEach(unregisterBannerTranslations);
  banners.forEach(registerBannerTranslations);
};

// The app's own English text mapped back to the keys that hold it, built on
// first use. Text with a placeholder or a nested key is left out: a banner
// has no values to fill it with.
let walletKeysByEnglish: Map<string, string[]> | undefined;

const getWalletKeysByEnglish = (): Map<string, string[]> => {
  if (walletKeysByEnglish) {
    return walletKeysByEnglish;
  }
  const map = new Map<string, string[]>();
  const walk = (node: unknown, path: string) => {
    if (typeof node === "string") {
      if (!node.includes("{{") && !node.includes("$t(")) {
        map.set(node, [...(map.get(node) ?? []), path]);
      }
      return;
    }
    if (typeof node === "object" && node !== null) {
      Object.entries(node).forEach(([key, value]) =>
        walk(value, path ? `${path}.${key}` : key),
      );
    }
  };
  walk(en, "");
  walletKeysByEnglish = map;

  return map;
};

/**
 * The app's own translation of an English string in one language, or
 * undefined when it has none. The same English can sit under several keys,
 * and their translations can differ ("Rate" is a price in one place and a
 * fee in another). The app's text counts only when every key has a
 * translation and they all agree.
 */
const getWalletTranslation = (
  english: string,
  language: string,
): string | undefined => {
  const keys = getWalletKeysByEnglish().get(english) ?? [];
  const translations = new Set<string>();
  let translatedKeys = 0;
  keys.forEach((key) => {
    const translated: unknown = i18n.getResource(
      language,
      WALLET_NAMESPACE,
      key,
    );
    if (typeof translated === "string" && translated.trim() !== "") {
      translations.add(translated);
      translatedKeys += 1;
    }
  });

  // Several keys with the same translation are one entry in the set, so the
  // keys are counted apart from the distinct translations.
  return keys.length > 0 &&
    translatedKeys === keys.length &&
    translations.size === 1
    ? [...translations][0]
    : undefined;
};

/**
 * Resolves one piece of a banner's English text for a language, in three
 * steps: the banner's own translation, then the app's existing translation
 * of the same English text, then the English itself. Each string falls back
 * on its own, so one missing translation leaves the rest translated.
 *
 * English text is the key. It can hold dots and colons, so it is read with
 * i18next's key and namespace separators off.
 *
 * @param language - Two-letter code or a regional variant such as `pt-BR`
 */
export const resolveBannerText = (
  bannerId: string,
  english: string,
  language: string,
): string => {
  const namespace = getBannerNamespace(bannerId);
  // A regional variant falls back to its language: `pt-BR`, then `pt`.
  const candidates = [...new Set([language, language.split("-")[0]])];

  for (let index = 0; index < candidates.length; index += 1) {
    const own: unknown = i18n.getResource(
      candidates[index],
      namespace,
      english,
      { keySeparator: false },
    );
    if (typeof own === "string" && own.trim() !== "") {
      return own;
    }
  }

  // The app's own bundle for the language, never a fallback language: only
  // a real translation counts.
  for (let index = 0; index < candidates.length; index += 1) {
    const fromWallet = getWalletTranslation(english, candidates[index]);
    if (fromWallet !== undefined) {
      return fromWallet;
    }
  }

  return english;
};
