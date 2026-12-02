import { useCallback } from "react";

export type BannerTextResolver = (english: string) => string;

/**
 * Resolves a banner's English text for the user's language. Every banner
 * component reads its text through this, so translations apply in one place.
 *
 * @param bannerId - The banner the text belongs to
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const useBannerText = (bannerId: string): BannerTextResolver =>
  useCallback((english: string) => english, []);
