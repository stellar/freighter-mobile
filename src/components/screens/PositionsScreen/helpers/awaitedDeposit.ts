import BigNumber from "bignumber.js";
import { getSupplyRowIdentity } from "components/screens/PositionsScreen/helpers/positionRows";
import { BlendPoolPosition } from "config/blendTypes";
import { NETWORKS, NetworkDetails } from "config/constants";
import { toWholeUnits } from "helpers/formatAmount";

/** How long Home waits for a deposit to show in Positions before giving up. */
export const AWAITED_DEPOSIT_MS = 30_000;

/** How often Home re-reads Positions while it waits. */
export const AWAITED_DEPOSIT_POLL_MS = 3_000;

/** A deposit that just landed, which the positions indexer may not show yet. */
export interface AwaitedDeposit {
  publicKey: string;
  network: NETWORKS;
  poolId: string;
  assetId: string;
  /**
   * In display units: the row's balance before the deposit plus half the
   * amount deposited. Half, so a little interest or a rounded figure can't
   * keep the wait from ending. Null when the balance before it is unknown
   * (its read failed, or hadn't landed): with no bar, Home reads until the
   * wait expires, as the extension does.
   */
  minTokens: string | null;
  /** Epoch ms after which Home stops waiting. */
  expiresAt: number;
}

/**
 * Whether these positions already include the awaited deposit: the deposited
 * token holds at least the amount the deposit should have brought it to. A
 * deposit with no bar (the balance before it is unknown) or a token whose
 * scale is unknown can't be measured, so the wait carries on until it
 * expires; every read along the way still updates Positions.
 */
export const hasDepositLanded = (
  positions: BlendPoolPosition[],
  awaited: AwaitedDeposit,
  networkDetails: NetworkDetails,
): boolean => {
  if (awaited.minTokens === null) {
    return false;
  }
  const row = positions
    .find((position) => position.poolId === awaited.poolId)
    ?.supply?.find((supply) => supply.assetId === awaited.assetId);
  if (!row) {
    return false;
  }

  const { decimals } = getSupplyRowIdentity(row, networkDetails);
  if (decimals === null) {
    return false;
  }
  return toWholeUnits(row.totalTokens, decimals).gte(awaited.minTokens);
};

/**
 * The deposit to wait for once one lands: the row's balance before it (raw,
 * in the token's smallest unit; "0" before a first deposit, null when it's
 * unknown) plus half the amount deposited (whole tokens), for
 * `AWAITED_DEPOSIT_MS` from `now`. An unknown balance sets no bar.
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
}): AwaitedDeposit => ({
  publicKey,
  network,
  poolId,
  assetId,
  minTokens:
    beforeTokens === null
      ? null
      : toWholeUnits(beforeTokens, decimals)
          .plus(new BigNumber(amount).dividedBy(2))
          .toFixed(),
  expiresAt: now + AWAITED_DEPOSIT_MS,
});
