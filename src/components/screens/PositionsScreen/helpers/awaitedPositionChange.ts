import BigNumber from "bignumber.js";
import { getSupplyRowIdentity } from "components/screens/PositionsScreen/helpers/positionRows";
import { BlendPoolPosition } from "config/blendTypes";
import { NETWORKS, NetworkDetails } from "config/constants";
import { toWholeUnits } from "helpers/formatAmount";

/** How long Home waits for a position change to show before giving up. */
export const AWAITED_CHANGE_MS = 30_000;

/** How often Home re-reads Positions while it waits. */
export const AWAITED_CHANGE_POLL_MS = 3_000;

/**
 * A deposit or withdrawal that just landed, which the positions indexer may
 * not show yet.
 */
export interface AwaitedPositionChange {
  kind: "deposit" | "withdraw";
  publicKey: string;
  network: NETWORKS;
  poolId: string;
  assetId: string;
  /**
   * In display units. A deposit has landed once the row holds at least this:
   * its balance before plus half the amount deposited. A withdrawal has
   * landed once the row holds at most this: its balance before less half the
   * amount withdrawn. Half, so a change that reads a rounding unit short
   * still ends the wait. Null when the balance before a deposit is unknown
   * (its read failed, or hadn't landed): with no bar, Home reads until the
   * wait expires, as the extension does.
   */
  barTokens: string | null;
  /** Epoch ms after which Home stops waiting. */
  expiresAt: number;
}

/**
 * Whether these positions already include the awaited change. A deposit has
 * landed when the token holds at least the amount it should have brought it
 * to; one with no bar (the balance before it is unknown) or a token whose
 * scale is unknown can't be measured, so the wait carries on until it
 * expires. A withdrawal has landed when the token's row, or its pool, is gone
 * or holds at most the amount it should have been brought down to. A pool
 * listed without its supply (its detail failed to load) can't tell either
 * way, so the wait carries on. Call it only with a successfully loaded list,
 * so a failed read never counts as "gone". Every read along the way still
 * updates Positions.
 */
export const hasPositionChangeLanded = (
  positions: BlendPoolPosition[],
  awaited: AwaitedPositionChange,
  networkDetails: NetworkDetails,
): boolean => {
  const pool = positions.find((position) => position.poolId === awaited.poolId);
  if (pool && !pool.supply) {
    return false;
  }
  const row = pool?.supply?.find(
    (supply) => supply.assetId === awaited.assetId,
  );

  if (awaited.kind === "withdraw" && !row) {
    return true;
  }
  if (!row || awaited.barTokens === null) {
    return false;
  }

  const { decimals } = getSupplyRowIdentity(row, networkDetails);
  if (decimals === null) {
    return false;
  }
  const total = toWholeUnits(row.totalTokens, decimals);
  return awaited.kind === "withdraw"
    ? total.lte(awaited.barTokens)
    : total.gte(awaited.barTokens);
};

/**
 * The deposit to wait for once one lands: the row's balance before it (raw,
 * in the token's smallest unit; "0" before a first deposit, null when it's
 * unknown) plus half the amount deposited (whole tokens), for
 * `AWAITED_CHANGE_MS` from `now`. An unknown balance sets no bar.
 */
export const buildAwaitedDeposit = ({
  publicKey,
  network,
  poolId,
  assetId,
  beforeTokens,
  decimals,
  amount,
  now = Date.now(),
}: {
  publicKey: string;
  network: NETWORKS;
  poolId: string;
  assetId: string;
  beforeTokens: string | null;
  decimals: number;
  amount: string;
  now?: number;
}): AwaitedPositionChange => ({
  kind: "deposit",
  publicKey,
  network,
  poolId,
  assetId,
  barTokens:
    beforeTokens === null
      ? null
      : toWholeUnits(beforeTokens, decimals)
          .plus(new BigNumber(amount).dividedBy(2))
          .toFixed(),
  expiresAt: now + AWAITED_CHANGE_MS,
});

/**
 * The withdrawal to wait for once one lands: the row's balance before it
 * (whole tokens, as the row showed it) less half the amount withdrawn, for
 * `AWAITED_CHANGE_MS` from `now`.
 */
export const buildAwaitedWithdrawal = ({
  publicKey,
  network,
  poolId,
  assetId,
  beforeTokens,
  amount,
  now = Date.now(),
}: {
  publicKey: string;
  network: NETWORKS;
  poolId: string;
  assetId: string;
  beforeTokens: string;
  amount: string;
  now?: number;
}): AwaitedPositionChange => ({
  kind: "withdraw",
  publicKey,
  network,
  poolId,
  assetId,
  barTokens: new BigNumber(beforeTokens)
    .minus(new BigNumber(amount).dividedBy(2))
    .toFixed(),
  expiresAt: now + AWAITED_CHANGE_MS,
});
