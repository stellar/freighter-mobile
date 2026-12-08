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

/** How often the Blend catalogs are read again (see `useBlendCatalogs`). */
export const CATALOGS_REFRESH_MS = POSITIONS_REFRESH_MS;

/**
 * How long until a catalog read at `readAt` is due another read, in ms: none
 * for one never read, or stamped after the device's clock.
 */
const msUntilReadDue = (readAt: number) => {
  const age = Date.now() - readAt;
  return age >= 0 && age < CATALOGS_REFRESH_MS ? CATALOGS_REFRESH_MS - age : 0;
};

/**
 * Keeps the Blend catalogs, the pools and the earn options, fresh while
 * `isNeeded` and the calling screen is focused. Positions use the pool
 * catalog for a token's Deposit and a pool's status, Home checks Earn's pool
 * is not frozen before opening Earn, and Earn's token picker opens on both,
 * so it lists the tokens at once.
 *
 * Both are read at once when either is older than `CATALOGS_REFRESH_MS` or
 * another network's, otherwise when the older one reaches that age, then
 * every interval while focused. Timers don't run in the background, so they
 * are also read on coming back to the foreground once stale. Home's pull to
 * refresh reads both at once.
 */
export const useBlendCatalogs = ({
  network,
  isNeeded,
}: {
  network: NETWORKS;
  isNeeded: boolean;
}) => {
  const fetchPools = usePositionsStore((state) => state.fetchPools);
  const fetchEarnOptions = usePositionsStore((state) => state.fetchEarnOptions);

  useFocusEffect(
    useCallback(() => {
      if (!isNeeded) {
        return undefined;
      }

      // The store reports its own failures.
      const read = () => {
        fetchPools(network);
        fetchEarnOptions(network);
      };

      const msUntilDue = () => {
        const state = usePositionsStore.getState();
        return Math.min(
          msUntilReadDue(
            state.poolsNetwork === network ? state.poolsReadAt : 0,
          ),
          msUntilReadDue(
            state.earnOptionsNetwork === network ? state.earnOptionsReadAt : 0,
          ),
        );
      };

      let intervalId: ReturnType<typeof setInterval> | undefined;
      const timeoutId = setTimeout(() => {
        read();
        intervalId = setInterval(read, CATALOGS_REFRESH_MS);
      }, msUntilDue());

      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active" && msUntilDue() === 0) {
          read();
        }
      });

      return () => {
        clearTimeout(timeoutId);
        if (intervalId) {
          clearInterval(intervalId);
        }
        subscription.remove();
      };
    }, [isNeeded, network, fetchPools, fetchEarnOptions]),
  );
};

/**
 * Keeps the positions fresh while the calling screen is focused: Home, and
 * the pool and token screens it opens, which read the same store. Reads at
 * once when the last read is older than the interval (or another account's),
 * otherwise when the interval runs out, then every interval while focused.
 *
 * Also keeps the Blend catalogs fresh (`useBlendCatalogs`), which a token's
 * Deposit, the frozen-pool warnings, the empty tab's "Earn up to" and Earn's
 * token picker need.
 */
export const usePositionsRefresh = ({
  publicKey,
  network,
  isAvailable,
}: PositionsRefreshParams) => {
  const fetchPositions = usePositionsStore((state) => state.fetchPositions);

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

  useBlendCatalogs({ network, isNeeded: isAvailable });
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
