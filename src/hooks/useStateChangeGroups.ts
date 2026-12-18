import BigNumber from "bignumber.js";
import { toIconToken } from "components/StateChanges/StateChangeTokenIcon";
import { processCallsNotPreviewed } from "components/StateChanges/helpers/processCallsNotPreviewed";
import { processRawStateChanges } from "components/StateChanges/helpers/processRawStateChanges";
import {
  NotPreviewedCall,
  StateChangeGroup,
} from "components/StateChanges/types";
import { NETWORKS } from "config/constants";
import { TokenIdentifier } from "config/types";
import { useAuthenticationStore } from "ducks/auth";
import { usePricesForNetwork, usePricesStore } from "ducks/prices";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { getTokenIdentifier } from "helpers/balances";
import { formatFiatAmount } from "helpers/formatAmount";
import useAppTranslation from "hooks/useAppTranslation";
import { useSimulatedStateChanges } from "hooks/useSimulatedStateChanges";
import { useTokenLegitimacy } from "hooks/useTokenLegitimacy";
import { useCallback, useEffect, useMemo } from "react";
import {
  SimulatedToken,
  StateChangesViewState,
} from "services/simulateStateChanges/types";

interface UseStateChangeGroupsParams {
  /** The transaction to simulate. Set this or `authEntryXdr`, not both. */
  transactionXdr?: string;
  /** The auth entry preimage to simulate. */
  authEntryXdr?: string;
  /** The account asked to sign. */
  accountAddress?: string;
  network: NETWORKS;
}

interface UseStateChangeGroupsResult {
  /** False while the feature is turned off. Nothing is simulated then. */
  isEnabled: boolean;
  state: StateChangesViewState;
  isLoading: boolean;
  groups: StateChangeGroup[];
  /** The calls the request allows that the simulation did not use. */
  callsNotPreviewed: NotPreviewedCall[];
}

/**
 * The state changes section of a sign sheet, ready to draw: simulates the
 * request and turns the result into groups, with fiat values where the app
 * has a price.
 */
export const useStateChangeGroups = ({
  transactionXdr,
  authEntryXdr,
  accountAddress,
  network,
}: UseStateChangeGroupsParams): UseStateChangeGroupsResult => {
  const { t } = useAppTranslation();
  const isEnabled = useRemoteConfigStore(
    (state) => state.sign_state_changes_enabled,
  );
  const allAccounts = useAuthenticationStore((state) => state.allAccounts);
  const prices = usePricesForNetwork(network);

  const { state, isLoading, changes, tokens, callsNotPreviewed } =
    useSimulatedStateChanges({
      transactionXdr: isEnabled ? transactionXdr : undefined,
      authEntryXdr: isEnabled ? authEntryXdr : undefined,
      accountAddress,
      network,
    });

  const priceId = useCallback(
    (token: SimulatedToken): TokenIdentifier =>
      getTokenIdentifier(toIconToken(token, network)),
    [network],
  );

  const changeTokens = useMemo(() => {
    const byId = new Map<string, SimulatedToken>();
    changes.forEach((change) => {
      const token =
        "token_id" in change && change.token_id
          ? tokens.get(change.token_id)
          : undefined;
      if (token) byId.set(token.token_id, token);
    });

    return [...byId.values()];
  }, [changes, tokens]);

  const priceIds = useMemo(
    () => [...new Set(changeTokens.map(priceId))],
    [changeTokens, priceId],
  );

  const { legitimacy, isLoading: isLegitimacyLoading } = useTokenLegitimacy(
    changeTokens,
    network,
  );

  useEffect(() => {
    if (priceIds.length === 0) return;
    // The store handles its own errors. A token without a price shows no
    // fiat value.
    // eslint-disable-next-line @typescript-eslint/no-floating-promises
    usePricesStore
      .getState()
      .fetchPricesForTokenIds({ tokens: priceIds, network });
  }, [priceIds, network]);

  const ownAccounts = useMemo(
    () =>
      (Array.isArray(allAccounts) ? allAccounts : []).map((account) => ({
        publicKey: account.publicKey,
        name: account.name,
      })),
    [allAccounts],
  );

  // The keys are built in the helpers, so they are plain strings here.
  const translate = useCallback(
    (key: string, options?: Record<string, string>) =>
      String(t(key as never, options as never)),
    [t],
  );

  const notPreviewed = useMemo(
    () =>
      processCallsNotPreviewed({
        calls: callsNotPreviewed,
        tokens,
        ownAccounts,
        t: translate,
      }),
    [callsNotPreviewed, tokens, ownAccounts, translate],
  );

  const groups = useMemo(
    () =>
      processRawStateChanges({
        changes,
        tokens,
        ownAccounts,
        t: translate,
        getFiatValue: (token: SimulatedToken, amount: BigNumber) => {
          const price = prices[priceId(token)]?.currentPrice;

          return price ? formatFiatAmount(price.multipliedBy(amount)) : null;
        },
        getLegitimacy: (token: SimulatedToken) =>
          legitimacy.get(token.token_id),
      }),
    [changes, tokens, ownAccounts, translate, prices, priceId, legitimacy],
  );

  // The rows wait for the marks, so a token is never shown before its warning.
  if (state === StateChangesViewState.CHANGES && isLegitimacyLoading) {
    return {
      isEnabled,
      state: StateChangesViewState.LOADING,
      isLoading: true,
      groups: [],
      callsNotPreviewed: [],
    };
  }

  return {
    isEnabled,
    state,
    isLoading,
    groups,
    callsNotPreviewed: notPreviewed,
  };
};
