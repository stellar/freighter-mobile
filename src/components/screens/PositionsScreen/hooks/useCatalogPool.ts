import { getBlendPoolId } from "config/blend";
import { BlendCatalogPool } from "config/blendTypes";
import { mapNetworkToNetworkDetails } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { usePositionsStore } from "ducks/positions";

/**
 * The pool catalog for the active network: null until it's read, and while
 * the store still holds another network's.
 */
export const useCatalogPools = (): BlendCatalogPool[] | null => {
  const network = useAuthenticationStore((state) => state.network);
  const pools = usePositionsStore((state) => state.pools);
  const poolsNetwork = usePositionsStore((state) => state.poolsNetwork);
  return poolsNetwork === network ? pools : null;
};

/** One pool's catalog entry on the active network; null until it's known. */
export const useCatalogPool = (
  poolId: string | undefined,
): BlendCatalogPool | null => {
  const pools = useCatalogPools();
  if (!poolId) {
    return null;
  }
  return pools?.find((pool) => pool.id === poolId) ?? null;
};

/** The catalog entry of the pool Earn deposits into on the active network. */
export const useEarnPool = (): BlendCatalogPool | null => {
  const network = useAuthenticationStore((state) => state.network);
  return useCatalogPool(getBlendPoolId(mapNetworkToNetworkDetails(network)));
};
