import { PositionTokenRow } from "components/screens/PositionsScreen/helpers/positionRows";
import { NETWORKS } from "config/constants";
import { getDevWithdrawLiquidityMode } from "config/devWithdrawLiquidity";
import {
  WithdrawLiquidityRead,
  getReserveLiquidity,
  toRawAmount,
} from "helpers/blendLiquidity";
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

/** A development-only switch's value: offered and payable alike, no margin. */
const devRead = (raw: bigint): WithdrawLiquidityRead => ({
  availableRaw: raw,
  payableRaw: raw,
});

/**
 * One token's liquidity in a pool right now, in raw units: what the app
 * offers of it and what the pool can pay (`getReserveLiquidity`); null when
 * it can't be read. Every liquidity read in the app goes through here.
 */
export const readWithdrawAvailable = async ({
  poolId,
  assetId,
  publicKey,
  network,
  totalRaw,
  amountRaw,
}: ReadWithdrawAvailableParams): Promise<WithdrawLiquidityRead | null> => {
  // The development-only switch. "off" in every build but Freighter Dev.
  switch (getDevWithdrawLiquidityMode()) {
    case "limited":
      return devRead(totalRaw / BigInt(2));
    case "zero":
      return devRead(BigInt(0));
    case "drops_at_review":
      if (amountRaw !== undefined) return devRead(amountRaw / BigInt(2));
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
  return reserve ? getReserveLiquidity(reserve) : null;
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
