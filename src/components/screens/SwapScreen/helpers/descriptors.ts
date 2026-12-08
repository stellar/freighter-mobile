import { DestinationTokenDescriptor } from "components/screens/SwapScreen/helpers/types";
import { DEFAULT_DECIMALS, NATIVE_TOKEN_CODE } from "config/constants";
import {
  BalanceMap,
  FormattedSearchTokenRecord,
  TokenTypeWithCustomToken,
} from "config/types";
import { isNativeAssetId } from "helpers/assetIdentity";
import { isPublicKeyValid } from "helpers/balances";
import { type HeldBalanceItem } from "hooks/useBalancesList";
import { assessTokenSecurity } from "services/blockaid/helper";

/**
 * Project a held balance into a DestinationTokenDescriptor.
 * `requiresTrustline` is always false because the user already has a trustline.
 *
 * Some PricedBalance variants (Soroban) carry `decimals` / `blockaidData`
 * that the union doesn't expose unconditionally — we read them via
 * `in`-narrowing rather than the previous over-permissive BalanceInput
 * shim that re-declared every field as optional + widened
 * `token.type` to `string`.
 */
export const descriptorFromBalance = (
  balance: HeldBalanceItem,
): DestinationTokenDescriptor => {
  const { id } = balance;
  const isNative = isNativeAssetId(id);

  if (isNative) {
    // Use NATIVE_TOKEN_CODE ("XLM") not "native" so the descriptor id
    // matches the production balance store id (services/backend.ts
    // converts Horizon's "native" → "XLM" before storage). Lookups
    // like `balanceItems.find(b => b.id === descriptor.id)` then
    // succeed for XLM-as-destination — without this, the swap-direction
    // toggle stays disabled and the balance line below the Receive
    // pill stays empty when XLM is selected.
    return {
      id: NATIVE_TOKEN_CODE,
      tokenCode: NATIVE_TOKEN_CODE,
      issuer: undefined,
      decimals: DEFAULT_DECIMALS,
      tokenType: TokenTypeWithCustomToken.NATIVE,
      requiresTrustline: false,
    };
  }

  // "USDC:GA5Z..." or "SYMBOL:C..." for a Soroban token
  const [tokenCode, issuer] = id.includes(":")
    ? id.split(":")
    : [balance.tokenCode ?? "", ""];

  // Project Blockaid signal from the held balance's bulk-scan blob so
  // downstream callers see a consistent securityLevel shape regardless
  // of whether the descriptor came from a balance or a search record.
  const heldSecurityLevel =
    "blockaidData" in balance && balance.blockaidData
      ? assessTokenSecurity(balance.blockaidData).level
      : undefined;

  // `decimals` lives on SorobanBalance only (the union doesn't expose
  // it unconditionally); classic + native balances use the default.
  const decimals =
    "decimals" in balance && typeof balance.decimals === "number"
      ? balance.decimals
      : DEFAULT_DECIMALS;

  return {
    id,
    tokenCode: tokenCode || balance.tokenCode || "",
    issuer: issuer || undefined,
    decimals,
    tokenType: balance.tokenType,
    requiresTrustline: false,
    securityLevel: heldSecurityLevel,
  };
};

/**
 * Project a stellar.expert / verified-list record into a descriptor.
 * `requiresTrustline` is true for a classic token not already in the user's
 * balances (hasTrustline flag set by `useSwapTokenLookup`).
 */
export const descriptorFromSearchRecord = (
  record: FormattedSearchTokenRecord,
): DestinationTokenDescriptor => {
  if (record.isNative) {
    // See descriptorFromBalance's native branch for the rationale —
    // the canonical native id is NATIVE_TOKEN_CODE ("XLM"), matching
    // the production balance store.
    return {
      id: NATIVE_TOKEN_CODE,
      tokenCode: NATIVE_TOKEN_CODE,
      issuer: undefined,
      decimals: DEFAULT_DECIMALS,
      tokenType: TokenTypeWithCustomToken.NATIVE,
      requiresTrustline: false,
    };
  }

  if (
    record.tokenType === TokenTypeWithCustomToken.CUSTOM_TOKEN &&
    record.decimals === undefined
  ) {
    throw new Error(
      `descriptorFromSearchRecord: Soroban token ${record.issuer} has unknown decimals`,
    );
  }

  const tokenType =
    record.tokenType ??
    (record.tokenCode.length <= 4
      ? TokenTypeWithCustomToken.CREDIT_ALPHANUM4
      : TokenTypeWithCustomToken.CREDIT_ALPHANUM12);

  return {
    id: `${record.tokenCode}:${record.issuer}`,
    tokenCode: record.tokenCode,
    issuer: record.issuer,
    decimals: record.decimals ?? DEFAULT_DECIMALS,
    tokenType,
    // Only a classic asset has a trustline.
    requiresTrustline:
      !record.hasTrustline &&
      tokenType !== TokenTypeWithCustomToken.CUSTOM_TOKEN,
    securityLevel: record.securityLevel,
    // Real Blockaid warnings from the search record's bulk scan — needed
    // because the destination side has no PricedBalance for non-held
    // tokens, so useSwapSecurityAssessments otherwise has to synthesise
    // a scan from securityLevel alone (which omits the feature rows).
    securityWarnings: record.securityWarnings,
    // Carry the search-record's tomlInfo.image-derived iconUrl through to
    // the swap store so the SwapAmountScreen Receive chip can render the
    // same logo the picker row already showed. Undefined when stellar.expert
    // didn't return a tomlInfo.image for the asset (the chip stays on its
    // 2-letter fallback in that case, matching the picker row).
    iconUrl: record.iconUrl,
  };
};

/**
 * Builds the destination a caller asked the swap to start on, given as
 * "XLM" or "CODE:ISSUER" (a remote banner's Swap button names one).
 *
 * Returns null when the screen cannot use it, and the usual default is
 * seeded: the token is the swap's source, the user hid it, its issuer is
 * not a valid account, or it is a contract token the account does not hold,
 * whose decimals are unknown here. A classic token the account does not hold is fine: it gets a
 * trustline as part of the swap, like the default does.
 */
export const descriptorFromPreferredId = ({
  preferredId,
  balances,
  hiddenTokenIds,
  swapFromTokenId,
}: {
  preferredId: string;
  balances: BalanceMap;
  hiddenTokenIds: string[];
  swapFromTokenId: string | undefined;
}): DestinationTokenDescriptor | null => {
  if (isNativeAssetId(preferredId)) {
    if (swapFromTokenId !== undefined && isNativeAssetId(swapFromTokenId)) {
      return null;
    }
    return {
      id: NATIVE_TOKEN_CODE,
      tokenCode: NATIVE_TOKEN_CODE,
      decimals: DEFAULT_DECIMALS,
      tokenType: TokenTypeWithCustomToken.NATIVE,
      requiresTrustline: false,
    };
  }

  const separator = preferredId.indexOf(":");
  if (separator <= 0) {
    return null;
  }
  const tokenCode = preferredId.slice(0, separator);
  const issuer = preferredId.slice(separator + 1);
  const isContract = issuer.startsWith("C");
  // A contract's symbol can differ from the code the caller wrote, so a
  // held contract token is matched by its address.
  const heldId = Object.keys(balances).find((id) =>
    isContract ? id.endsWith(`:${issuer}`) : id === preferredId,
  );
  const id = heldId ?? preferredId;

  if (id === swapFromTokenId || hiddenTokenIds.includes(id)) {
    return null;
  }

  // A classic issuer has to be a real account for a trustline to it. The
  // payload is checked for its form alone, so a mistyped key gets this far.
  if (!isContract && !heldId && !isPublicKeyValid(issuer)) {
    return null;
  }

  if (isContract) {
    if (!heldId) {
      return null;
    }
    const balance = balances[heldId];

    return {
      id: heldId,
      tokenCode: heldId.slice(0, heldId.indexOf(":")),
      issuer,
      decimals:
        "decimals" in balance && typeof balance.decimals === "number"
          ? balance.decimals
          : DEFAULT_DECIMALS,
      tokenType: TokenTypeWithCustomToken.CUSTOM_TOKEN,
      requiresTrustline: false,
    };
  }

  return {
    id,
    tokenCode,
    issuer,
    decimals: DEFAULT_DECIMALS,
    tokenType:
      tokenCode.length <= 4
        ? TokenTypeWithCustomToken.CREDIT_ALPHANUM4
        : TokenTypeWithCustomToken.CREDIT_ALPHANUM12,
    requiresTrustline: !heldId,
  };
};
