import { DEFAULT_REFRESH_DELAY, NETWORKS } from "config/constants";
import { useHistoryStore } from "ducks/history";
import { usePositionsStore } from "ducks/positions";
import { useCallback, useState } from "react";

/**
 * A position screen's pull to refresh: it reads the account's positions and
 * History, where a token's Activity comes from, again, and the pool catalog
 * where `readsCatalog`, for a pool frozen or unfrozen since. History's read
 * takes the balances first. `alsoRefresh` is one more read the screen owns,
 * e.g. its liquidity, awaited with the rest so one spinner covers them all.
 *
 * The spinner outlasts the reads by `DEFAULT_REFRESH_DELAY`, as History's
 * pull does, so a quick read doesn't flicker it. A failed read ends it too:
 * each store reports its own failures.
 */
export const usePositionPullRefresh = ({
  publicKey,
  network,
  readsCatalog,
  alsoRefresh,
}: {
  publicKey: string | undefined;
  network: NETWORKS;
  readsCatalog: boolean;
  alsoRefresh?: () => Promise<unknown>;
}) => {
  const fetchPositions = usePositionsStore((state) => state.fetchPositions);
  const fetchPools = usePositionsStore((state) => state.fetchPools);
  const fetchAccountHistory = useHistoryStore(
    (state) => state.fetchAccountHistory,
  );
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    if (!publicKey) {
      return;
    }
    setIsRefreshing(true);
    await Promise.allSettled([
      fetchPositions({ publicKey, network }),
      // In the background, as History's poll reads it, so the History tab
      // keeps showing what it has meanwhile.
      fetchAccountHistory({ publicKey, network, isBackgroundRefresh: true }),
      readsCatalog ? fetchPools(network) : Promise.resolve(),
      alsoRefresh ? alsoRefresh() : Promise.resolve(),
    ]);
    setTimeout(() => setIsRefreshing(false), DEFAULT_REFRESH_DELAY);
  }, [
    publicKey,
    network,
    readsCatalog,
    alsoRefresh,
    fetchPositions,
    fetchPools,
    fetchAccountHistory,
  ]);

  return { isRefreshing, refresh };
};
