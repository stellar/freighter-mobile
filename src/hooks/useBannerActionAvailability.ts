import { NETWORKS } from "config/constants";
import { BalanceMap } from "config/types";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import {
  BannerActionAvailability,
  BannerActionAvailabilityState,
  getBannerActionAvailability,
} from "helpers/bannerActionAvailability";
import { BannerAction } from "helpers/promoBanner";
import { useCallback, useMemo } from "react";

interface BalancesSnapshot {
  publicKey: string | undefined;
  network: NETWORKS;
  balances: BalanceMap;
  isFunded: boolean;
  fetchedPublicKey: string | null;
  fetchedNetwork: NETWORKS | null;
  hiddenTokenIds?: string[];
}

/**
 * Reads what the account can do from a balances snapshot. A snapshot left
 * over from another account or network counts as an empty account.
 *
 * A token the user hid is left out of `heldIds`, as the Send and Swap pickers
 * leave it out, so a banner cannot preselect it.
 */
const readFunds = ({
  publicKey,
  network,
  balances,
  isFunded,
  fetchedPublicKey,
  fetchedNetwork,
  hiddenTokenIds = [],
}: BalancesSnapshot) => {
  const isCurrent =
    !!publicKey && fetchedPublicKey === publicKey && fetchedNetwork === network;

  return {
    heldIds: isCurrent
      ? Object.keys(balances).filter((id) => !hiddenTokenIds.includes(id))
      : [],
    isFunded: isCurrent && isFunded,
    // As Home's Send and Swap tiles: there has to be something to spend.
    // Those tiles count a hidden balance, so this does too.
    hasFunds:
      isCurrent &&
      Object.values(balances).some((balance) =>
        balance.total?.isGreaterThan(0),
      ),
  };
};

/**
 * The same reading for code that runs outside render, such as a press
 * handler. It takes the stores as they are at the moment of the call.
 */
export const readBannerActionState = (): BannerActionAvailabilityState & {
  heldIds: string[];
} => {
  const { account, network } = useAuthenticationStore.getState();
  const { swap_enabled: swapEnabled, discover_enabled: discoverEnabled } =
    useRemoteConfigStore.getState();

  return {
    ...readFunds({
      ...useBalancesStore.getState(),
      publicKey: account?.publicKey,
      network,
    }),
    swapEnabled,
    discoverEnabled,
  };
};

/**
 * Tells a banner page how to offer each of its buttons. The answer follows
 * the stores, so a button becomes usable when the balance arrives.
 */
export const useBannerActionAvailability = (): ((
  action: BannerAction,
) => BannerActionAvailability) => {
  const publicKey = useAuthenticationStore((state) => state.account?.publicKey);
  const network = useAuthenticationStore((state) => state.network);
  const balances = useBalancesStore((state) => state.balances);
  const isFunded = useBalancesStore((state) => state.isFunded);
  const fetchedPublicKey = useBalancesStore((state) => state.fetchedPublicKey);
  const fetchedNetwork = useBalancesStore((state) => state.fetchedNetwork);
  const swapEnabled = useRemoteConfigStore((state) => state.swap_enabled);
  const discoverEnabled = useRemoteConfigStore(
    (state) => state.discover_enabled,
  );

  const state = useMemo<BannerActionAvailabilityState>(() => {
    const funds = readFunds({
      publicKey,
      network,
      balances,
      isFunded,
      fetchedPublicKey,
      fetchedNetwork,
    });

    return {
      swapEnabled,
      discoverEnabled,
      isFunded: funds.isFunded,
      hasFunds: funds.hasFunds,
    };
  }, [
    publicKey,
    network,
    balances,
    isFunded,
    fetchedPublicKey,
    fetchedNetwork,
    swapEnabled,
    discoverEnabled,
  ]);

  return useCallback(
    (action: BannerAction) => getBannerActionAvailability(action, state),
    [state],
  );
};
