import { BALANCES_FETCH_POLLING_INTERVAL, NETWORKS } from "config/constants";
import { logger } from "config/logger";
import { useBalancesStore } from "ducks/balances";
import { collectiblesKeyFor, useCollectiblesStore } from "ducks/collectibles";
import { isDeviceDisconnected } from "ducks/networkInfo";
import { useFocusedPolling } from "hooks/useFocusedPolling";
import { useCallback } from "react";

interface UsePricedBalancesPollingParams {
  publicKey: string;
  network: NETWORKS;
}

/**
 * Hook to manage polling of priced balances, which also retries a collectibles
 * read that never succeeded
 * Uses focused polling to start and stop polling when the screen is focused and app is active
 * @param params - Parameters for the polling
 * @param params.publicKey - The public key to fetch balances for
 * @param params.network - The network to fetch balances from
 */
export const usePricedBalancesPolling = ({
  publicKey,
  network,
}: UsePricedBalancesPollingParams) => {
  const { fetchAccountBalances } = useBalancesStore();
  const fetchCollectibles = useCollectiblesStore((s) => s.fetchCollectibles);

  const handlePoll = useCallback(() => {
    // Nothing to fetch without a connection; the screen refreshes once when
    // it returns. A failed reachability probe doesn't stop the poll.
    if (isDeviceDisconnected()) {
      return;
    }

    fetchAccountBalances({
      publicKey,
      network,
    });

    // "Will update automatically" holds for the collectibles tab too: while
    // its first read keeps failing for this account, each poll retries it.
    // Composed here rather than in a duck, so no store calls another's action.
    const collectibles = useCollectiblesStore.getState();
    if (
      collectibles.error &&
      collectibles.fetchedKey === collectiblesKeyFor(publicKey, network) &&
      !collectibles.isLoading
    ) {
      // The store records its own error; log so the retry is never floating.
      fetchCollectibles({ publicKey, network }).catch((error) => {
        logger.error(
          "usePricedBalancesPolling",
          "Failed to retry collectibles",
          error,
        );
      });
    }
  }, [publicKey, network, fetchAccountBalances, fetchCollectibles]);

  useFocusedPolling({
    onPoll: handlePoll,
    interval: BALANCES_FETCH_POLLING_INTERVAL,
  });
};
