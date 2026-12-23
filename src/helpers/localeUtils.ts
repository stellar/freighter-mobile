import { I18nManager, Platform, Settings } from "react-native";

const SUPPORTED_LANGUAGES = ["pt", "en"];

export const isSupportedLanguage = (language: string): boolean =>
  SUPPORTED_LANGUAGES.includes(language);

/**
 * The device's language as a two-letter code, whether or not the app ships
 * that language. Remote text (promo banners, the app-update banner,
 * maintenance content) can carry a language the app does not, so it is
 * looked up with this.
 *
 * @returns {string} Two-letter language code or 'en' as fallback
 */
export function getRawDeviceLanguage(): string {
  let locale = "en"; // fallback

  if (Platform.OS === "android") {
    const androidLocale = I18nManager.getConstants().localeIdentifier;
    if (androidLocale) {
      locale = androidLocale;
    }
  }

  if (Platform.OS === "ios") {
    const deviceLanguage =
      (Settings.get("AppleLanguages") as string[])[0] ||
      (Settings.get("AppleLocale") as string);

    if (deviceLanguage) {
      locale = deviceLanguage;
    }
  }

  // Normalize locale format: convert underscores to hyphens for BCP 47 compliance
  // e.g., "en_US" -> "en-US", "de_DE" -> "de-DE"
  const normalizedLocale = locale.replace(/_/g, "-");

  // The language is the part before the region: 'pt-BR' -> 'pt'. A code
  // that is not two letters, such as 'fil', is not cut down to two, since
  // that would name another language ('fi').
  const languageCode = normalizedLocale.split("-")[0].toLowerCase();

  return /^[a-z]{2}$/.test(languageCode) ? languageCode : "en";
}

/**
 * Retrieves the current device language as a two-letter language code
 *
 * This function detects the device's language setting and returns it as an ISO 639-1
 * two-letter language code (e.g., 'en', 'pt'). The implementation varies by platform
 * to accommodate the different ways Android and iOS expose language settings.
 *
 * @returns {string} Two-letter language code or 'en' as fallback
 *
 * @example
 * // Get the user's device language
 * const language = getDeviceLanguage(); // Returns 'en', 'pt', etc.
 *
 * // Use the language for localization
 */
export function getDeviceLanguage(): string {
  const languageCode = getRawDeviceLanguage();

  if (!isSupportedLanguage(languageCode)) {
    return "en";
  }

  return languageCode;
}
