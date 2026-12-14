import { NATIVE_TOKEN_CODE } from "config/constants";
import { isRequirementMet } from "helpers/bannerRequirements";
import { BannerAction, BannerRequirement } from "helpers/promoBanner";

// What a swap started from a banner reports as its `source`.
export const PROMO_BANNER_SOURCE = "promo_banner";

// The id a card reports when a tap runs the banner's own action, which has
// no button id.
export const PROMO_BANNER_CARD_CTA_ID = "card";

/** Which banner and which button started a flow. */
export interface PromoBannerAttribution {
  bannerId: string;
  ctaId: string;
}

const PAYLOAD_NATIVE_TOKEN = "native";

export interface BannerToken {
  tokenId: string;
  tokenSymbol: string;
}

/**
 * Splits a payload token, `native` or `CODE:ISSUER`, into its code and
 * issuer. The validator has already checked its form.
 */
export const parseBannerToken = (
  token: string,
): { code: string; issuer?: string } => {
  if (token === PAYLOAD_NATIVE_TOKEN) {
    return { code: NATIVE_TOKEN_CODE };
  }
  const separator = token.indexOf(":");

  return {
    code: token.slice(0, separator),
    issuer: token.slice(separator + 1),
  };
};

/**
 * Finds the id the app's balances use for a payload token the account
 * holds. Balances are keyed `XLM`, `CODE:ISSUER` or `SYMBOL:CONTRACT`, and a
 * contract's symbol can differ from the code a publisher wrote, so a
 * contract is matched by its address alone.
 *
 * @returns The held token, or null when the account does not hold it
 */
export const findHeldBannerToken = (
  token: string,
  balanceIds: string[],
): BannerToken | null => {
  const { code, issuer } = parseBannerToken(token);

  if (!issuer) {
    return balanceIds.includes(NATIVE_TOKEN_CODE)
      ? { tokenId: NATIVE_TOKEN_CODE, tokenSymbol: NATIVE_TOKEN_CODE }
      : null;
  }

  const exactId = `${code}:${issuer}`;
  const heldId =
    balanceIds.find((id) => id === exactId) ??
    (issuer.startsWith("C")
      ? balanceIds.find((id) => id.endsWith(`:${issuer}`))
      : undefined);

  return heldId
    ? { tokenId: heldId, tokenSymbol: heldId.slice(0, heldId.indexOf(":")) }
    : null;
};

/** The id the swap screen uses for a payload token it may not hold yet. */
export const toSwapTokenId = (token: string): string => {
  const { code, issuer } = parseBannerToken(token);

  return issuer ? `${code}:${issuer}` : NATIVE_TOKEN_CODE;
};

/**
 * Where an action leads, for metrics: a link's host, the screen's name, or
 * `close` for a button that closes the page.
 */
export const getBannerActionDestination = (action: BannerAction): string => {
  if (action.type === "screen") {
    return action.screen;
  }
  if (action.type === "close") {
    return "close";
  }
  // The validator only lets an https URL with a host through.
  const match = /^https:\/\/([^/?#:]+)/i.exec(action.url);

  return match ? match[1].toLowerCase() : "";
};

/**
 * The requirement an action declares that the account does not meet, or
 * null when it can run as it is. The kind's own rules decide.
 */
export const getUnmetRequirement = (
  action: BannerAction,
  balanceIds: string[],
): BannerRequirement | null => {
  if (action.type !== "screen" || action.requires === undefined) {
    return null;
  }

  return isRequirementMet(action.requires, { heldIds: balanceIds })
    ? null
    : action.requires;
};
