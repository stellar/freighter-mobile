import { StrKey } from "@stellar/stellar-sdk";
import { getCatalogTokenCode } from "components/screens/EarnScreen/helpers/catalogTokenCode";
import { parseCanonicalAsset } from "components/screens/EarnScreen/helpers/earnSwapDestination";
import { BlendPoolPosition, BlendSupplyPosition } from "config/blendTypes";
import {
  DEFAULT_DECIMALS,
  NATIVE_TOKEN_CODE,
  NATIVE_TOKEN_NAME,
  NetworkDetails,
} from "config/constants";
import { Token } from "config/types";
import { isNativeContract } from "helpers/assetIdentity";
import { isSacContractForAsset } from "helpers/balances";
import { compareByValueDesc } from "helpers/compareByValue";
import { toWholeUnits } from "helpers/formatAmount";

/** One supplied token on a pool's position screen. */
export interface PositionTokenRow {
  poolId: string;
  poolName: string | null;
  protocol: string;
  assetId: string;
  code: string;
  /** A classic token's issuer, or a Soroban-only token's own contract. */
  issuer?: string;
  isNative: boolean;
  /** Null when the token's scale is unknown (see `getSupplyRowIdentity`). */
  decimals: number | null;
  /** Display units, already scaled by `decimals`; null when that is unknown. */
  suppliedTokens: string | null;
  /**
   * The collateral and plain-supply parts of `suppliedTokens`, in display
   * units. They read "0" while the decimals are unknown, which is when
   * `suppliedTokens` is null.
   */
  collateralTokens: string;
  plainSupplyTokens: string;
  suppliedUsd: number | null;
  /** Supply interest rate, without emissions; null when genuinely unknown. */
  apy: number | null;
}

/**
 * The most decimals a token's scale can have, as wallet-backend caps a
 * token's own `decimals()`. No real token comes close: an i128 amount has at
 * most 39 digits.
 */
const MAX_TOKEN_DECIMALS = 70;

/**
 * Whether a pool's reported decimals can be a token's scale: a whole number
 * from 0 to `MAX_TOKEN_DECIMALS`. Anything else reads as unknown, as a
 * missing value does. An amount scaled by an absurd value would turn into a
 * digit string as long as the value, far too long to format.
 */
const isTokenDecimals = (decimals: number | null): decimals is number =>
  decimals !== null &&
  Number.isInteger(decimals) &&
  decimals >= 0 &&
  decimals <= MAX_TOKEN_DECIMALS;

/**
 * A supply row's token: its code, issuer, decimals and whether it's native
 * XLM. Every Positions figure names its token through this, as the extension
 * does:
 * - native XLM arrives with a null symbol AND a null name, so it is known by
 *   its SAC, never by a code the backend might report;
 * - a classic token's canonical name ("USDC:GA5Z…") counts only from that
 *   token's own SAC: the name is whatever the contract reports, so a
 *   lookalike could otherwise take a real token's issuer and icon, as
 *   History's `resolveSorobanDisplayIdentity` also checks;
 * - the code falls back as the token picker's does (`getCatalogTokenCode`);
 * - a token with no classic asset behind it (SEP-41) that names itself has
 *   its own contract as issuer, as the contract tokens an account holds do;
 * - the decimals are the payload's, else 7 for a SAC or native XLM, whose
 *   contracts always use 7. A Soroban-only token can use any scale, so
 *   without the payload's it is unknown: scaling it by 7 would misstate every
 *   amount by orders of magnitude. The pool reports them, so only a whole
 *   number up to `MAX_TOKEN_DECIMALS` counts (see `isTokenDecimals`).
 */
export const getSupplyRowIdentity = (
  row: Pick<BlendSupplyPosition, "assetId" | "symbol" | "name" | "decimals">,
  networkDetails: NetworkDetails,
) => {
  const { networkPassphrase } = networkDetails;
  const canonical = parseCanonicalAsset(row.name);
  const classic =
    canonical &&
    isSacContractForAsset(row.name ?? "", row.assetId, networkPassphrase)
      ? canonical
      : null;
  const isNative = isNativeContract(row.assetId, networkPassphrase);
  const code = getCatalogTokenCode({
    assetId: row.assetId,
    symbol: row.symbol,
    canonicalCode: classic?.code,
    isNative,
  });
  const isContractToken =
    !classic &&
    !isNative &&
    !!row.name &&
    !!(row.symbol || classic) &&
    StrKey.isValidContract(row.assetId);
  const issuer = classic?.issuer || (isContractToken ? row.assetId : undefined);

  let decimals: number | null = isTokenDecimals(row.decimals)
    ? row.decimals
    : null;
  if (decimals === null && (isNative || !!classic)) {
    decimals = DEFAULT_DECIMALS;
  }

  return { code, issuer, decimals, isNative };
};

/**
 * An integer amount in the token's smallest unit, in display units. Null when
 * either the amount or the token's decimals are unknown.
 */
export const toDisplayTokens = (
  raw: string | null,
  decimals: number | null,
): string | null =>
  raw === null || decimals === null
    ? null
    : toWholeUnits(raw, decimals).toFixed();

/**
 * The token a row's icon draws, keyed as the icon cache keys a held one:
 * native XLM, a classic token by its code and issuer, and a Soroban-only
 * token by its contract. Positions can hold a token the wallet no longer
 * does, so this never needs a balance.
 */
export const getPositionRowToken = (
  row: Pick<PositionTokenRow, "assetId" | "code" | "issuer" | "isNative">,
): Token =>
  row.isNative
    ? { type: "native" as const, code: NATIVE_TOKEN_CODE as "XLM" }
    : { code: row.code, issuer: { key: row.issuer ?? row.assetId } };

/**
 * A row's primary line: "Stellar Lumens" for native XLM and the code for
 * anything else, as the wallet's own token rows name them.
 */
export const getPositionRowName = (
  row: Pick<PositionTokenRow, "code" | "isNative">,
): string => (row.isNative ? NATIVE_TOKEN_NAME : row.code);

/**
 * One pool's supplied tokens, one row each, carrying the pool they're in.
 * The highest USD value comes first, then the tokens with no price, by
 * amount (see `compareByValueDesc`). Equal values keep the backend's order.
 */
export const toPositionTokenRows = ({
  position,
  networkDetails,
}: {
  position: BlendPoolPosition;
  networkDetails: NetworkDetails;
}): PositionTokenRow[] =>
  (position.supply || [])
    .map((row) => {
      const { code, issuer, decimals, isNative } = getSupplyRowIdentity(
        row,
        networkDetails,
      );

      return {
        poolId: position.poolId,
        poolName: position.name,
        protocol: position.protocol,
        assetId: row.assetId,
        code,
        issuer,
        isNative,
        decimals,
        suppliedTokens: toDisplayTokens(row.totalTokens, decimals),
        collateralTokens:
          toDisplayTokens(row.collateralTokens, decimals) ?? "0",
        plainSupplyTokens:
          toDisplayTokens(row.plainSupplyTokens, decimals) ?? "0",
        suppliedUsd: row.usdValue,
        // Interest only: BLND emissions are left out, as everywhere in Earn.
        apy: row.apy,
      };
    })
    .sort((a, b) =>
      compareByValueDesc(
        { usd: a.suppliedUsd, amount: a.suppliedTokens },
        { usd: b.suppliedUsd, amount: b.suppliedTokens },
      ),
    );
