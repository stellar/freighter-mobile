import { NETWORKS } from "config/constants";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { useStateChangeGroups } from "hooks/useStateChangeGroups";
import { useEffect, useLayoutEffect, useState } from "react";
import { SIMULATE_STATE_CHANGES_TIMEOUT_MS } from "services/simulateStateChanges/api";
import { StateChangesViewState } from "services/simulateStateChanges/types";

interface UseSignSheetStateChangesParams {
  /** The transaction to simulate. Set this or `authEntryXdr`, not both. */
  transactionXdr?: string;
  /** The auth entry preimage to simulate. */
  authEntryXdr?: string;
  /** The account asked to sign. */
  accountAddress?: string;
  network: NETWORKS;
  /** Tells the sheet's owner whether approving has to wait. */
  onStateChangesLoadingChange?: (isLoading: boolean) => void;
}

/**
 * The state changes of a sign sheet, with what the sheet decides from them.
 *
 * Confirm waits for the state changes, so the user sees them first, and for
 * the flags that decide whether there are any to show. Neither wait is longer
 * than `SIMULATE_STATE_CHANGES_TIMEOUT_MS`.
 */
export const useSignSheetStateChanges = ({
  transactionXdr,
  authEntryXdr,
  accountAddress,
  network,
  onStateChangesLoadingChange,
}: UseSignSheetStateChangesParams) => {
  const stateChanges = useStateChangeGroups({
    transactionXdr,
    authEntryXdr,
    accountAddress,
    network,
  });
  const hasStateChanges = stateChanges.isEnabled;

  const isRemoteConfigReady = useRemoteConfigStore(
    (state) => state.isInitialized,
  );
  const [hasWaitedForFlags, setHasWaitedForFlags] = useState(false);
  useEffect(() => {
    if (isRemoteConfigReady) return undefined;

    const timer = setTimeout(
      () => setHasWaitedForFlags(true),
      SIMULATE_STATE_CHANGES_TIMEOUT_MS,
    );

    return () => clearTimeout(timer);
  }, [isRemoteConfigReady]);

  const isConfirmBlocked =
    (!isRemoteConfigReady && !hasWaitedForFlags) ||
    (hasStateChanges && stateChanges.isLoading);

  // Every path that can approve waits, not only the sheet's own button.
  useLayoutEffect(() => {
    onStateChangesLoadingChange?.(isConfirmBlocked);

    return () => onStateChangesLoadingChange?.(false);
  }, [isConfirmBlocked, onStateChangesLoadingChange]);

  // The warnings sit above the state changes. When the changes cannot be
  // shown, the section's own warning takes their place and the others join it.
  const hasWarningsInSection =
    hasStateChanges &&
    (stateChanges.state === StateChangesViewState.MAY_FAIL ||
      stateChanges.state === StateChangesViewState.UNAVAILABLE);

  return {
    stateChanges,
    hasStateChanges,
    /** The request allows calls the simulation did not use. */
    hasCallsNotPreviewed:
      hasStateChanges && stateChanges.callsNotPreviewed.length > 0,
    isConfirmBlocked,
    hasWarningsInSection,
  };
};
