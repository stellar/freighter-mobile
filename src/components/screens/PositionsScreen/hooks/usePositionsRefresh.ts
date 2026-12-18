import { useFocusEffect } from "@react-navigation/native";
import {
  AWAITED_CHANGE_POLL_MS,
  hasPositionChangeLanded,
} from "components/screens/PositionsScreen/helpers/awaitedPositionChange";
import {
  BALANCES_FETCH_POLLING_INTERVAL,
  NETWORKS,
  mapNetworkToNetworkDetails,
} from "config/constants";
import { useBalancesStore } from "ducks/balances";
import { isDeviceDisconnected } from "ducks/networkInfo";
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
 *
 * With no connection the rounds are skipped, except one read for a network
 * whose catalogs were never read, so its failure shows.
 *
 * Call it once per screen: two on one screen fall out of step once either
 * restarts alone, as when one flag turns on, and then both read.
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

      const hasBothCatalogs = () => {
        const state = usePositionsStore.getState();
        return (
          state.poolsNetwork === network && state.earnOptionsNetwork === network
        );
      };

      // With no connection, only the first read for this network goes ahead, so a
      // failure shows as for any first read; the rounds after it wait.
      let triedOffline = false;

      // The store reports its own failures.
      const read = () => {
        if (isDeviceDisconnected()) {
          if (hasBothCatalogs() || triedOffline) {
            return;
          }
          triedOffline = true;
        }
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
 * With no connection the rounds after a key's first read are skipped; the
 * first read still runs, so its failure shows.
 *
 * The Blend catalogs are the screen's to keep, with `useBlendCatalogs`.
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

      const key = positionsKeyFor(publicKey, network);

      const read = () => {
        // With no connection, only the rounds after a key's first read wait: the first
        // one runs, as the balances' does, so its failure shows.
        if (
          isDeviceDisconnected() &&
          usePositionsStore.getState().fetchedKey === key
        ) {
          return;
        }
        fetchPositions({ publicKey, network }).catch(() => {
          // The store reports its own failures.
        });
      };

      const { fetchedKey: lastKey, lastReadStartedAt } =
        usePositionsStore.getState();
      const lastReadAt = lastKey === key ? lastReadStartedAt : 0;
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
};

/**
 * Follows a deposit or withdrawal that just landed until Positions show it:
 * the positions indexer can trail the ledger by a few seconds, so the
 * account's positions are re-read every few seconds, each read going on
 * screen, until the changed token reaches the balance the change should have
 * brought it to, or the wait expires. It always reads at least once, even
 * after expiry.
 *
 * Once the change shows, the account's balances are read again too, as
 * Home's poll reads them, and the wait ends when that read has landed or
 * failed: the change moved the account's tokens as well, and when the flow
 * was closed while it processed, nothing else reads them before the next
 * poll. Until then the total stays updating, rather than adding the new
 * position to the old balances.
 *
 * Runs while the caller is mounted, focused or not: Home mounts it, and a
 * deposit's or withdrawal's Done or close returns there.
 */
export const useAwaitedPositionChangeFollow = ({
  publicKey,
  network,
  isAvailable,
}: PositionsRefreshParams) => {
  const awaitedChange = usePositionsStore((state) => state.awaitedChange);
  const fetchPositions = usePositionsStore((state) => state.fetchPositions);
  const setAwaitedChange = usePositionsStore((state) => state.setAwaitedChange);
  const fetchAccountBalances = useBalancesStore(
    (state) => state.fetchAccountBalances,
  );

  useEffect(() => {
    if (
      !isAvailable ||
      !publicKey ||
      !awaitedChange ||
      awaitedChange.publicKey !== publicKey ||
      awaitedChange.network !== network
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
        hasPositionChangeLanded(positions, awaitedChange, networkDetails)
      ) {
        // The store reports its own failures, and settles either way.
        await fetchAccountBalances({ publicKey, network });
        // Moved on (another account on screen, or another change awaited),
        // the wait is left to the follow-up that took over: an account's
        // starts over when it is back on screen.
        if (!isCancelled) {
          setAwaitedChange(null);
        }
        return;
      }
      if (Date.now() >= awaitedChange.expiresAt) {
        setAwaitedChange(null);
        return;
      }
      timer = setTimeout(() => {
        check().catch(() => {
          // The store reports its own failures.
        });
      }, AWAITED_CHANGE_POLL_MS);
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
    awaitedChange,
    fetchPositions,
    setAwaitedChange,
    fetchAccountBalances,
  ]);
};
