import { AnalyticsEvent } from "config/analyticsConfig";
import { NETWORKS } from "config/constants";
import { useEffect, useMemo, useState } from "react";
import { analytics } from "services/analytics";
import {
  simulateStateChanges,
  SIMULATE_STATE_CHANGES_TIMEOUT_MS,
} from "services/simulateStateChanges/api";
import {
  getDisplayableStateChanges,
  getStateChangeTokens,
  getStateChangesViewState,
} from "services/simulateStateChanges/helper";
import {
  CallNotPreviewed,
  SimulatedStateChange,
  SimulatedToken,
  SimulateStateChangesResult,
  SimulateStateChangesStatus,
  StateChangesViewState,
} from "services/simulateStateChanges/types";

interface UseSimulatedStateChangesParams {
  /** The transaction to simulate. Set this or `authEntryXdr`, not both. */
  transactionXdr?: string;
  /** The auth entry preimage to simulate. */
  authEntryXdr?: string;
  /** The account asked to sign. */
  accountAddress?: string;
  network: NETWORKS;
}

export interface SimulatedStateChangesView {
  state: StateChangesViewState;
  isLoading: boolean;
  /** The rows to show. Empty unless `state` is `CHANGES`. */
  changes: SimulatedStateChange[];
  tokens: Map<string, SimulatedToken>;
  /** False when the allowed calls could not be compared with the response. */
  callsCompared: boolean;
  callsNotPreviewed: CallNotPreviewed[];
}

const UNAVAILABLE: SimulateStateChangesResult = {
  status: SimulateStateChangesStatus.UNAVAILABLE,
};

const NO_TOKENS = new Map<string, SimulatedToken>();

/**
 * Simulates what a request would change on the signing account.
 *
 * The request is simulated once and not again while the inputs stay the same.
 * After `SIMULATE_STATE_CHANGES_TIMEOUT_MS` without an answer the result is
 * unavailable, so a slow backend never keeps a user from signing.
 */
export const useSimulatedStateChanges = ({
  transactionXdr,
  authEntryXdr,
  accountAddress,
  network,
}: UseSimulatedStateChangesParams): SimulatedStateChangesView => {
  const [settled, setSettled] = useState<{
    key: string;
    result: SimulateStateChangesResult;
  } | null>(null);

  // Two requests at once is a caller error: neither is simulated.
  const hasBothRequests = !!authEntryXdr && !!transactionXdr;
  const xdr = hasBothRequests ? undefined : authEntryXdr || transactionXdr;
  const requestType = authEntryXdr ? "auth_entry" : "transaction";
  const key =
    xdr && accountAddress
      ? [network, accountAddress, requestType, xdr].join(":")
      : null;

  useEffect(() => {
    if (!key || !xdr || !accountAddress) return undefined;

    const controller = new AbortController();
    const startedAt = Date.now();
    let isDone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const settle = (result: SimulateStateChangesResult, timedOut: boolean) => {
      if (isDone) return;
      isDone = true;
      clearTimeout(timer);
      setSettled({ key, result });

      analytics.track(AnalyticsEvent.STATE_CHANGES_SIMULATED, {
        request_type: requestType,
        result: getStateChangesViewState(result, network),
        timed_out: timedOut,
        duration_ms: Date.now() - startedAt,
      });
    };

    timer = setTimeout(() => {
      settle(UNAVAILABLE, true);
      controller.abort();
    }, SIMULATE_STATE_CHANGES_TIMEOUT_MS);

    simulateStateChanges({
      ...(requestType === "auth_entry"
        ? { authEntryXdr: xdr }
        : { transactionXdr: xdr }),
      accountAddress,
      network,
      signal: controller.signal,
    })
      .then((result) => settle(result, false))
      .catch(() => settle(UNAVAILABLE, false));

    return () => {
      isDone = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, xdr, accountAddress, network, requestType]);

  return useMemo(() => {
    const empty = {
      changes: [],
      tokens: NO_TOKENS,
      callsCompared: false,
      callsNotPreviewed: [],
    };

    if (!key) {
      return {
        ...empty,
        state: StateChangesViewState.UNAVAILABLE,
        isLoading: false,
      };
    }

    if (settled?.key !== key) {
      return {
        ...empty,
        state: StateChangesViewState.LOADING,
        isLoading: true,
      };
    }

    const { result } = settled;
    const state = getStateChangesViewState(result, network);
    if (
      result.status !== SimulateStateChangesStatus.OK ||
      state === StateChangesViewState.UNAVAILABLE
    ) {
      return { ...empty, state, isLoading: false };
    }

    return {
      state,
      isLoading: false,
      changes: getDisplayableStateChanges(result.response),
      tokens: getStateChangeTokens(result.response, network),
      callsCompared: result.response.calls_compared,
      callsNotPreviewed: result.response.calls_not_previewed,
    };
  }, [key, settled, network]);
};
