import { isPoolFrozen } from "components/screens/EarnScreen/helpers/poolStatus";
import { toPositionTokenRows } from "components/screens/PositionsScreen/helpers/positionRows";
import { getRowRawAmounts } from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { useAccountPositions } from "components/screens/PositionsScreen/hooks/useAccountPositions";
import { useEarnPool } from "components/screens/PositionsScreen/hooks/useCatalogPool";
import {
  useIsEarnDepositAvailable,
  useIsEarnWithdrawAvailable,
} from "components/screens/PositionsScreen/hooks/useEarnAvailability";
import { useWithdrawLiquidity } from "components/screens/PositionsScreen/hooks/useWithdrawLiquidity";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import { getWithdrawState, isPoolRestricted } from "helpers/blendLiquidity";
import { useMemo } from "react";

/**
 * The pool Home's Positions tab marks "Restricted": Earn's pool, when it is
 * frozen and the account can't withdraw one of its tokens in full. Null
 * otherwise, and while the liquidity is unread or unknown.
 *
 * Restricted shows only where Deposit is offered, as on the pool and token
 * screens, since the frozen notice explains a disabled Deposit. Nothing is
 * read unless that holds, so an ordinary pool costs no requests. It reads
 * once when the pool and tokens are known, and again on `refresh`, which
 * Home's pull calls.
 */
export const useHomeRestrictedPool = ({
  publicKey,
  network,
}: {
  publicKey: string | undefined;
  network: NETWORKS;
}): { restrictedPoolId: string | null; refresh: () => Promise<void> } => {
  const isWithdrawAvailable = useIsEarnWithdrawAvailable();
  const isDepositAvailable = useIsEarnDepositAvailable();
  const earnPool = useEarnPool();
  const isFrozen = isPoolFrozen(earnPool);
  const isEnabled = isWithdrawAvailable && isDepositAvailable && isFrozen;

  const { positions } = useAccountPositions();
  const position = positions.find((pool) => pool.poolId === earnPool?.id);
  const rows = useMemo(
    () =>
      position
        ? toPositionTokenRows({
            position,
            networkDetails: mapNetworkToNetworkDetails(network),
          })
        : [],
    [position, network],
  );
  const assets = useMemo(
    () =>
      rows.map((row) => ({
        assetId: row.assetId,
        totalRaw: getRowRawAmounts(row).totalRaw,
      })),
    [rows],
  );

  const { availableByAsset, refresh } = useWithdrawLiquidity({
    poolId: earnPool?.id,
    publicKey,
    network,
    assets,
    isEnabled,
  });

  const states = assets.map(({ assetId, totalRaw }) =>
    getWithdrawState(totalRaw, availableByAsset[assetId]),
  );
  const isRestricted = isEnabled && isPoolRestricted(true, states);

  return {
    restrictedPoolId: isRestricted && earnPool ? earnPool.id : null,
    refresh,
  };
};
