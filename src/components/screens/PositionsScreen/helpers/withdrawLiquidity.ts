import { PositionTokenRow } from "components/screens/PositionsScreen/helpers/positionRows";
import { NETWORKS } from "config/constants";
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
};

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
}: ReadWithdrawAvailableParams): Promise<WithdrawLiquidityRead | null> => {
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
