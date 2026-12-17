import BigNumber from "bignumber.js";
import { getPoolPositionSummary } from "components/screens/PositionsScreen/helpers/positionSummaries";
import { isEarnSupportedNetwork } from "config/blend";
import { BlendPoolPosition } from "config/blendTypes";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import { NO_FIAT_VALUE, formatFiatAmount } from "helpers/formatAmount";
import { isMainnet } from "helpers/networks";

export type HomeTotalLook =
  | "complete"
  | "loading"
  | "partialLoading"
  | "partial"
  | "unknown";

export type HomeTotalReason =
  | "positions_loading"
  | "positions_updating"
  | "tokens_loading"
  | "positions_failed"
  | "positions_unpriced"
  | "prices_failed"
  | "tokens_failed";

/** Every reason, in the order any list of reasons keeps. */
export const HOME_TOTAL_REASONS: readonly HomeTotalReason[] = [
  "positions_loading",
  "positions_updating",
  "tokens_loading",
  "positions_failed",
  "positions_unpriced",
  "prices_failed",
  "tokens_failed",
];

const LOADING_REASONS: readonly HomeTotalReason[] = [
  "positions_loading",
  "positions_updating",
  "tokens_loading",
];

/** A reason that means a read behind the total is still in flight. */
export const isLoadingReason = (reason: HomeTotalReason): boolean =>
  LOADING_REASONS.includes(reason);

const FAILED_REASONS: readonly HomeTotalReason[] = [
  "positions_failed",
  "prices_failed",
  "tokens_failed",
];

/** A read behind the total failed, so the next trigger should retry it. */
export const hasFailedReason = (total: HomeTotal): boolean =>
  total.reasons.some((reason) => FAILED_REASONS.includes(reason));

/**
 * Whether the total has a Positions part: on mainnet, where Earn has a pool,
 * unless the flags have loaded with `positions_enabled` off. Flags still
 * loading count as offered, so a tokens-only figure never shows as complete
 * just because the flags were slower than the balances.
 */
export const isPositionsOffered = ({
  network,
  isInitialized,
  positionsEnabled,
}: {
  network: NETWORKS;
  isInitialized: boolean;
  positionsEnabled: boolean;
}): boolean =>
  isMainnet(network) &&
  isEarnSupportedNetwork(mapNetworkToNetworkDetails(network)) &&
  (!isInitialized || positionsEnabled);

export type HomeTotalPartState = "loading" | "loaded" | "failed";

export interface HomeTotalTokensPart {
  state: HomeTotalPartState;
  isFunded: boolean;
  /** Visible priced sum (sumVisibleFiatTotals / the rows' computeFiatTotal). */
  totalUsd: BigNumber;
  /** At least one visible token priced. */
  hasPrices: boolean;
}

export interface HomeTotalPositionsPart {
  state: HomeTotalPartState | "not_offered";
  positions: BlendPoolPosition[];
  /** A deposit or withdrawal is awaited for this account and network. */
  isUpdating: boolean;
}

export interface HomeTotalInput {
  /** isMainnet(network): only then are prices and positions counted. */
  hasPriceFeed: boolean;
  tokens: HomeTotalTokensPart;
  positions: HomeTotalPositionsPart;
  /** The wait ran out, or a figure already showed for this account and network. */
  isPastWait: boolean;
}

export interface HomeTotal {
  look: HomeTotalLook;
  /** Null when nothing could be counted. */
  totalUsd: BigNumber | null;
  reasons: HomeTotalReason[];
}

/**
 * Decides what the Home total shows and why it may fall short of the whole.
 *
 * A pool counts as its supplied value (else its net), never less borrows.
 * A figure exists only when some part contributed a priced amount.
 */
export const getHomeTotal = ({
  hasPriceFeed,
  tokens,
  positions,
  isPastWait,
}: HomeTotalInput): HomeTotal => {
  if (tokens.state === "loaded" && (!hasPriceFeed || !tokens.isFunded)) {
    return { look: "complete", totalUsd: new BigNumber(0), reasons: [] };
  }
  if (!hasPriceFeed) {
    return tokens.state === "failed"
      ? { look: "unknown", totalUsd: null, reasons: ["tokens_failed"] }
      : { look: "loading", totalUsd: null, reasons: [] };
  }

  const found = new Set<HomeTotalReason>();
  let total = new BigNumber(0);
  let isCountable = false;

  if (tokens.state === "loading") {
    found.add("tokens_loading");
  } else if (tokens.state === "failed") {
    found.add("tokens_failed");
  } else if (!tokens.hasPrices) {
    found.add("prices_failed");
  } else {
    total = total.plus(tokens.totalUsd);
    isCountable = true;
  }

  if (positions.state === "loading") {
    found.add("positions_loading");
  } else if (positions.state === "failed") {
    found.add("positions_failed");
  } else if (positions.state === "loaded") {
    if (positions.isUpdating) {
      found.add("positions_updating");
    }
    let hasPricedPool = false;
    positions.positions.forEach((pool) => {
      const { totalUsd } = getPoolPositionSummary(pool);
      if (
        totalUsd === null ||
        pool.supply?.some((row) => row.usdValue === null)
      ) {
        found.add("positions_unpriced");
      }
      if (totalUsd !== null) {
        total = total.plus(totalUsd);
        hasPricedPool = true;
      }
    });
    if (hasPricedPool) {
      isCountable = true;
    }
  }
  // "not_offered" adds nothing and raises nothing.

  const reasons = HOME_TOTAL_REASONS.filter((reason) => found.has(reason));
  const totalUsd = isCountable ? total : null;

  const isTokensLoading = tokens.state === "loading";
  const isPositionsLoading = positions.state === "loading";
  const isOnePartLoading = isTokensLoading !== isPositionsLoading;
  if (
    (isTokensLoading && isPositionsLoading) ||
    (isTokensLoading && positions.state === "not_offered") ||
    (isOnePartLoading && !isPastWait)
  ) {
    return { look: "loading", totalUsd: null, reasons: [] };
  }

  if (reasons.some(isLoadingReason)) {
    return { look: "partialLoading", totalUsd, reasons };
  }
  if (reasons.length) {
    return {
      look: totalUsd === null ? "unknown" : "partial",
      totalUsd,
      reasons,
    };
  }
  return { look: "complete", totalUsd: total, reasons };
};

/** A row's label: "--" for unknown, else the figure, plainly. */
export const getAccountTotalLabel = (total: HomeTotal): string =>
  total.totalUsd === null ? NO_FIAT_VALUE : formatFiatAmount(total.totalUsd);
