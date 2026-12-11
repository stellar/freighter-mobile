import { PositionTokenRow } from "components/screens/PositionsScreen/helpers/positionRows";
import { NETWORKS } from "config/constants";
import { getDevWithdrawLiquidityMode } from "config/devWithdrawLiquidity";
import { getReserveAvailableRaw, toRawAmount } from "helpers/blendLiquidity";
import { readBlendReserve } from "services/blend";

export type ReadWithdrawAvailableParams = {
  poolId: string;
  assetId: string;
  publicKey: string;
  network: NETWORKS;
  totalRaw: bigint;
  /**
   * Set on a submit-stage read: the Review tap, the re-read after a pool
   * error and the read after a failed Confirm. Passed through only.
   */
  amountRaw?: bigint;
};

/**
 * What the pool can pay out of one token right now, in raw units; null when
 * it can't be read. Every liquidity read in the app goes through here.
 */
export const readWithdrawAvailable = async ({
  poolId,
  assetId,
  publicKey,
  network,
  totalRaw,
  amountRaw,
}: ReadWithdrawAvailableParams): Promise<bigint | null> => {
  // The development-only switch. "off" in every build but Freighter Dev.
  switch (getDevWithdrawLiquidityMode()) {
    case "limited":
      return totalRaw / BigInt(2);
    case "zero":
      return BigInt(0);
    case "drops_at_review":
      if (amountRaw !== undefined) return amountRaw / BigInt(2);
      break;
    case "refused_at_review":
      if (amountRaw !== undefined) return null;
      break;
    default:
      break;
  }

  const reserve = await readBlendReserve({
    poolId,
    assetId,
    publicKey,
    network,
  });
  return reserve ? getReserveAvailableRaw(reserve) : null;
};

/** A row's holdings in raw units, in total and by bucket. */
export const getRowRawAmounts = (row: PositionTokenRow) => {
  const decimals = row.decimals ?? 0;
  return {
    totalRaw: toRawAmount(row.suppliedTokens ?? "0", decimals),
    collateralRaw: toRawAmount(row.collateralTokens, decimals),
    plainRaw: toRawAmount(row.plainSupplyTokens, decimals),
  };
};
