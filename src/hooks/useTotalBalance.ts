import { useAccountPositions } from "components/screens/PositionsScreen/hooks/useAccountPositions";
import { HOME_TOTAL_PARTIAL_WAIT_MS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { balancesKeyFor, useBalancesStore } from "ducks/balances";
import { usePositionsStore } from "ducks/positions";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { sumVisibleFiatTotals } from "helpers/balances";
import {
  HomeTotal,
  HomeTotalPartState,
  HomeTotalPositionsPart,
  getHomeTotal,
  isPositionsOffered,
} from "helpers/homeTotal";
import { isMainnet } from "helpers/networks";
import useGetActiveAccount from "hooks/useGetActiveAccount";
import { useEffect, useMemo, useState } from "react";

const isIn = (state: HomeTotalPositionsPart["state"]) =>
  state === "loaded" || state === "failed";

/**
 * The Home total for the account and network on screen: tokens plus
 * positions, with its look and the reasons it may fall short.
 *
 * On a fresh load, once one part is in, it waits up to
 * `HOME_TOTAL_PARTIAL_WAIT_MS` for the other before showing what is in.
 * Once anything but the shimmer has shown for this account and network, the
 * wait counts as over, so refreshes and late flags update it in place, until
 * the account data is cleared (an account switch), which starts a fresh load.
 *
 * Returns the same object while the look, the figure and the reasons are
 * unchanged, so a poll that changes nothing re-renders nothing.
 */
export const useTotalBalance = (): HomeTotal => {
  const { account } = useGetActiveAccount();
  const publicKey = account?.publicKey ?? "";
  const network = useAuthenticationStore((state) => state.network);
  const key = balancesKeyFor(publicKey, network);

  const pricedBalances = useBalancesStore((state) => state.pricedBalances);
  const hiddenTokenIds = useBalancesStore((state) => state.hiddenTokenIds);
  const isFunded = useBalancesStore((state) => state.isFunded);
  const tokensState = useBalancesStore((state): HomeTotalPartState => {
    if (state.loadedKey === key) {
      return "loaded";
    }
    return state.error && state.errorKey === key ? "failed" : "loading";
  });

  const isFlagsInitialized = useRemoteConfigStore(
    (state) => state.isInitialized,
  );
  const positionsEnabled = useRemoteConfigStore(
    (state) => state.positions_enabled,
  );
  const accountPositions = useAccountPositions();
  const isUpdating = usePositionsStore(
    (state) =>
      state.awaitedChange?.publicKey === publicKey &&
      state.awaitedChange.network === network,
  );

  let positionsState: HomeTotalPositionsPart["state"];
  if (
    !isPositionsOffered({
      network,
      isInitialized: isFlagsInitialized,
      positionsEnabled,
    })
  ) {
    positionsState = "not_offered";
  } else if (!isFlagsInitialized) {
    // Flags still loading count as positions not in yet.
    positionsState = "loading";
  } else if (accountPositions.hasLoaded) {
    positionsState = "loaded";
  } else if (accountPositions.error) {
    positionsState = "failed";
  } else {
    positionsState = "loading";
  }

  // The tokens part, and the account.funded detection's sum.
  const visibleSum = useMemo(
    () => sumVisibleFiatTotals(pricedBalances, hiddenTokenIds),
    [pricedBalances, hiddenTokenIds],
  );

  const [pastWaitKey, setPastWaitKey] = useState<string | null>(null);

  // Refreshes keep the tokens part in, so it only drops back to loading for
  // the same key when the account data is cleared: an account switch clears
  // it while the old account is still on screen. That is a fresh load, so the
  // wait starts over instead of showing the positions alone. Adjusted during
  // render so the old look never paints.
  const [lastTokens, setLastTokens] = useState({ key, state: tokensState });
  let isCleared = false;
  if (lastTokens.key !== key || lastTokens.state !== tokensState) {
    isCleared =
      lastTokens.key === key &&
      isIn(lastTokens.state) &&
      tokensState === "loading";
    setLastTokens({ key, state: tokensState });
    if (isCleared && pastWaitKey === key) {
      setPastWaitKey(null);
    }
  }
  const isPastWait = pastWaitKey === key && !isCleared;

  const total = useMemo(
    () =>
      getHomeTotal({
        hasPriceFeed: isMainnet(network),
        tokens: {
          state: tokensState,
          isFunded,
          totalUsd: visibleSum.total,
          hasPrices: visibleSum.hasPrices,
        },
        positions: {
          state: positionsState,
          positions: accountPositions.positions,
          isUpdating,
        },
        isPastWait,
      }),
    [
      network,
      tokensState,
      isFunded,
      visibleSum,
      positionsState,
      accountPositions.positions,
      isUpdating,
      isPastWait,
    ],
  );

  const isWaiting =
    !isPastWait &&
    ((isIn(tokensState) && positionsState === "loading") ||
      (isIn(positionsState) && tokensState === "loading"));

  useEffect(() => {
    if (!isWaiting) {
      return undefined;
    }
    const timer = setTimeout(
      () => setPastWaitKey(key),
      HOME_TOTAL_PARTIAL_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [isWaiting, key]);

  // Once a figure has shown, the wait is over for this account and network.
  useEffect(() => {
    if (total.look !== "loading" && !isPastWait) {
      setPastWaitKey(key);
    }
  }, [total.look, isPastWait, key]);

  return useMemo(
    () => total,
    // Keyed on what shows, so an equal recomputation keeps the object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [total.look, total.totalUsd?.toFixed() ?? "", total.reasons.join(",")],
  );
};
