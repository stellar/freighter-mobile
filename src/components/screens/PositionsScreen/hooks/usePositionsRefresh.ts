import { useFocusEffect } from "@react-navigation/native";
import {
  AWAITED_DEPOSIT_POLL_MS,
  hasDepositLanded,
} from "components/screens/PositionsScreen/helpers/awaitedDeposit";
import {
  BALANCES_FETCH_POLLING_INTERVAL,
  NETWORKS,
  mapNetworkToNetworkDetails,
} from "config/constants";
import { positionsKeyFor, usePositionsStore } from "ducks/positions";
import { useCallback, useEffect } from "react";
import { AppState } from "react-native";

/** Positions refresh on the balances' cadence, as in the extension. */
export const POSITIONS_REFRESH_MS = BALANCES_FETCH_POLLING_INTERVAL;

interface PositionsRefreshParams {
  publicKey: string | undefined;
  network: NETWORKS;
  /** Positions are on for this network (see `useArePositionsAvailable`). */
  isAvailable: boolean;
}

/** How long a read of the pool catalog stays fresh (see `usePoolsCatalog`). */
export const POOLS_REFRESH_MS = POSITIONS_REFRESH_MS;

/**
 * Reads the pool catalog while `isNeeded`: Positions use it for a token's
 * Deposit and a pool's status, and Home checks Earn's pool is not frozen
 * before opening Earn.
 *
 * It reads when the calling screen gains focus, or the app comes back to
 * the foreground, unless this network's catalog was read less than
 * `POOLS_REFRESH_MS` ago. A pool that freezes or unfreezes while the app
 * stays open shows on the next visit, and a failed read is tried again
 * then, as the extension reads the catalog whenever its popup opens. Home's
 * pull to refresh reads it at once.
 */
export const usePoolsCatalog = ({
  network,
  isNeeded,
}: {
  network: NETWORKS;
  isNeeded: boolean;
}) => {
  const fetchPools = usePositionsStore((state) => state.fetchPools);

  useFocusEffect(
    useCallback(() => {
      if (!isNeeded) {
        return undefined;
      }

      const readIfStale = () => {
        const { poolsNetwork, poolsReadAt } = usePositionsStore.getState();
        const age = Date.now() - poolsReadAt;
        // A read from before a clock change counts as stale.
        if (poolsNetwork === network && age >= 0 && age < POOLS_REFRESH_MS) {
          return;
        }
        fetchPools(network).catch(() => {
          // The store reports its own failures.
        });
      };

      readIfStale();
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") {
          readIfStale();
        }
      });
      return () => subscription.remove();
    }, [isNeeded, network, fetchPools]),
  );
};

/**
 * Keeps the positions fresh while the calling screen is focused: Home, and
 * the pool and token screens it opens, which read the same store. Reads at
 * once when the last read is older than the interval (or another account's),
 * otherwise when the interval runs out, then every interval while focused.
 *
 * Also keeps the pool catalog fresh (`usePoolsCatalog`), which a token's
 * Deposit and the frozen-pool warnings need, and reads the earn catalog once
 * positions land empty, which only the empty tab's "Earn up to" uses.
 */
export const usePositionsRefresh = ({
  publicKey,
  network,
  isAvailable,
}: PositionsRefreshParams) => {
  const fetchPositions = usePositionsStore((state) => state.fetchPositions);
  const fetchEarnOptions = usePositionsStore((state) => state.fetchEarnOptions);
  const earnOptionsNetwork = usePositionsStore(
    (state) => state.earnOptionsNetwork,
  );
  const fetchedKey = usePositionsStore((state) => state.fetchedKey);
  const hasLoaded = usePositionsStore((state) => state.hasLoaded);
  const isEmpty = usePositionsStore((state) => state.positions.length === 0);

  useFocusEffect(
    useCallback(() => {
      if (!isAvailable || !publicKey) {
        return undefined;
      }

      const read = () => {
        fetchPositions({ publicKey, network }).catch(() => {
          // The store reports its own failures.
        });
      };

      const { fetchedKey: lastKey, lastReadStartedAt } =
        usePositionsStore.getState();
      const lastReadAt =
        lastKey === positionsKeyFor(publicKey, network) ? lastReadStartedAt : 0;
      // Never longer than the interval, even after the device's clock went
      // back past the last read.
      const wait = Math.min(
        POSITIONS_REFRESH_MS,
        Math.max(0, lastReadAt + POSITIONS_REFRESH_MS - Date.now()),
      );

      let intervalId: ReturnType<typeof setInterval> | undefined;
      const timeoutId = setTimeout(() => {
        read();
        intervalId = setInterval(read, POSITIONS_REFRESH_MS);
      }, wait);

      return () => {
        clearTimeout(timeoutId);
        if (intervalId) {
          clearInterval(intervalId);
        }
      };
    }, [isAvailable, publicKey, network, fetchPositions]),
  );

  usePoolsCatalog({ network, isNeeded: isAvailable });

  const hasLoadedEmpty =
    !!publicKey &&
    fetchedKey === positionsKeyFor(publicKey, network) &&
    hasLoaded &&
    isEmpty;

  useEffect(() => {
    if (isAvailable && hasLoadedEmpty && earnOptionsNetwork !== network) {
      fetchEarnOptions(network).catch(() => {
        // The store reports its own failures.
      });
    }
  }, [
    isAvailable,
    hasLoadedEmpty,
    earnOptionsNetwork,
    network,
    fetchEarnOptions,
  ]);
};

/**
 * Follows a deposit that just landed until Positions show it: the positions
 * indexer can trail the ledger by a few seconds, so the account's positions
 * are re-read every few seconds, each read going on screen, until the
 * deposited token reaches the balance the deposit should have brought it to,
 * or the wait expires. It always reads at least once, even after expiry.
 *
 * Runs while the caller is mounted, focused or not: Home mounts it, and a
 * deposit's Done or close returns there.
 */
export const useAwaitedDepositFollow = ({
  publicKey,
  network,
  isAvailable,
}: PositionsRefreshParams) => {
  const awaitedDeposit = usePositionsStore((state) => state.awaitedDeposit);
  const fetchPositions = usePositionsStore((state) => state.fetchPositions);
  const setAwaitedDeposit = usePositionsStore(
    (state) => state.setAwaitedDeposit,
  );

  useEffect(() => {
    if (
      !isAvailable ||
      !publicKey ||
      !awaitedDeposit ||
      awaitedDeposit.publicKey !== publicKey ||
      awaitedDeposit.network !== network
    ) {
      return undefined;
    }

    const networkDetails = mapNetworkToNetworkDetails(network);
    let isCancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = async () => {
      const positions = await fetchPositions({ publicKey, network });
      if (isCancelled) {
        return;
      }
      if (
        positions &&
        hasDepositLanded(positions, awaitedDeposit, networkDetails)
      ) {
        setAwaitedDeposit(null);
        return;
      }
      if (Date.now() >= awaitedDeposit.expiresAt) {
        setAwaitedDeposit(null);
        return;
      }
      timer = setTimeout(() => {
        check().catch(() => {
          // The store reports its own failures.
        });
      }, AWAITED_DEPOSIT_POLL_MS);
    };

    check().catch(() => {
      // The store reports its own failures.
    });

    return () => {
      isCancelled = true;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [
    isAvailable,
    publicKey,
    network,
    awaitedDeposit,
    fetchPositions,
    setAwaitedDeposit,
  ]);
};
