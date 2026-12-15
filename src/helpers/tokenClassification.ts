import { mapNetworkToNetworkDetails, NETWORKS } from "config/constants";
import { TokenIdentifier } from "config/types";
import { isNativeAssetId, isNativeContract } from "helpers/assetIdentity";
import { isContractId } from "helpers/soroban";
import { truncateAddress } from "helpers/stellar";

// Section refs (§N) below are to the token-price-graphs design doc:
// wallet-eng-monorepo/design-docs/token-price-graphs/token-price-graphs-design.md

/**
 * The About card's Type row and the `token_type` analytics property. Closed
 * and shared with the extension — the values must not change.
 */
export type TokenKind = "native" | "classic" | "soroban";

/**
 * Comparing a resolved `TokenKind` is not an asset-code comparison, but the
 * asset-identity lint rule cannot tell it from Horizon's native asset-type
 * string — so the value is named once rather than spelled at each site.
 */
const NATIVE_KIND: TokenKind = "native";

/**
 * True when `classifyToken` placed the identifier in the native kind. Prefer
 * this over comparing a `TokenKind` to a literal.
 */
export const isNativeKind = (kind: TokenKind): boolean => kind === NATIVE_KIND;

/**
 * Splits on the LAST colon: a contract token's symbol may contain one, an
 * issuer never does. Same contract as the extension's `splitCanonical`.
 */
export const splitTokenId = (
  tokenId: TokenIdentifier,
): { code: string; issuer: string } => {
  const separator = tokenId.lastIndexOf(":");
  if (separator === -1) {
    return { code: tokenId, issuer: "" };
  }
  return {
    code: tokenId.slice(0, separator),
    issuer: tokenId.slice(separator + 1),
  };
};

export interface ClassifiedToken {
  kind: TokenKind;
  /**
   * The issuer G-address (classic) or contract ID (Soroban), when the
   * identifier carries one; null for XLM and for a bare token code.
   */
  address: string | null;
}

/**
 * Every identifier form the detail screen can hold — "native"/"XLM",
 * CODE:ISSUER, SYMBOL:CONTRACTID, bare contract id — to a kind and address.
 * One implementation on purpose: the About card and the chart analytics used
 * to classify the same identifier by subtly different rules.
 */
export const classifyToken = (
  tokenId: TokenIdentifier,
  network?: NETWORKS,
): ClassifiedToken => {
  if (isNativeAssetId(tokenId)) {
    return { kind: NATIVE_KIND, address: null };
  }

  // Not `getTokenFromTokenId`: it splits on the first colon, so a symbol
  // containing one would lose its contract id.
  const { issuer } = splitTokenId(tokenId);
  const contractId = issuer || tokenId;

  if (isContractId(contractId)) {
    // XLM's own SAC is a contract id by shape but IS the native asset;
    // falling through would label it "Soroban" on the card and in a frozen
    // analytics dimension. The SAC id derives from the passphrase, hence the
    // optional parameter.
    if (
      network &&
      isNativeContract(
        contractId,
        mapNetworkToNetworkDetails(network).networkPassphrase,
      )
    ) {
      return { kind: NATIVE_KIND, address: null };
    }
    return { kind: "soroban", address: contractId };
  }

  // A C-prefixed issuer that isn't a decodable contract ID still counts as a
  // custom token at the balance layer (`getTokenType`'s CUSTOM_TOKEN rule);
  // keep that classification here too.
  const kind = issuer.startsWith("C") ? "soroban" : "classic";

  return { kind, address: issuer || null };
};

/**
 * The asset_code analytics reports. A contract token listed without a code is
 * shown by its shortened contract id; analytics names it by the full id, as
 * the extension does, so every flow on both apps reports the same code.
 */
export const metricAssetCode = (
  code: string | undefined,
  issuer: string | undefined,
): string | undefined =>
  issuer && isContractId(issuer) && (!code || code === truncateAddress(issuer))
    ? issuer
    : code;

/**
 * Asset-identity properties for a chart event, byte-for-byte identical to the
 * extension's `getChartAssetIdentity`. `asset_issuer` is the ASSET's issuer,
 * identical for every holder — not the viewer's key, which rides on every
 * event as the hashed `account_id_hash`. Absent halves are omitted rather
 * than sent empty: a bare `C…` id reports an issuer and no code.
 */
export const getChartAssetIdentity = (
  tokenId: TokenIdentifier,
  network?: NETWORKS,
): { asset_code?: string; asset_issuer?: string; token_type: TokenKind } => {
  // The emitted property is snake_case per the analytics property model; the
  // local binding is camelCase per the lint rule. Both are deliberate.
  const tokenType = classifyToken(tokenId, network).kind;

  // Branch on the RESOLVED kind, never the identifier's shape: XLM's SAC
  // arrives as `XLM:<contract id>`, and a shape check would emit an
  // `asset_issuer` beside `token_type: "native"`, splitting native XLM into
  // two identities depending on how the user reached it.
  if (tokenType === NATIVE_KIND) {
    return { asset_code: "XLM", token_type: tokenType };
  }
  if (tokenId.includes(":")) {
    const { code, issuer } = splitTokenId(tokenId);
    return {
      ...(code ? { asset_code: metricAssetCode(code, issuer) } : {}),
      ...(issuer ? { asset_issuer: issuer } : {}),
      token_type: tokenType,
    };
  }
  return { asset_issuer: tokenId, token_type: tokenType };
};
