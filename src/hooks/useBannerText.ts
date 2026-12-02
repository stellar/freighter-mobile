import { getRawDeviceLanguage } from "helpers/localeUtils";
import { resolveBannerText } from "helpers/promoBannerText";
import { useCallback } from "react";

export type BannerTextResolver = (english: string) => string;

/**
 * Resolves a banner's English text for the user's language. Every banner
 * component reads its text through this, so translations apply in one place.
 *
 * The language is the device's own, even one the app does not ship, since a
 * banner can carry translations the app has none for. The app reads it at
 * launch and has no setting to change it, so there is nothing to follow.
 *
 * @param bannerId - The banner the text belongs to
 */
export const useBannerText = (bannerId: string): BannerTextResolver => {
  const language = getRawDeviceLanguage() || "en";

  return useCallback(
    (english: string) => resolveBannerText(bannerId, english, language),
    [bannerId, language],
  );
};
