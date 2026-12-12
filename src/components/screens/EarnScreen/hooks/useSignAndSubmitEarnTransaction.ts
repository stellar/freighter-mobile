import { NETWORKS } from "config/constants";
import { ActiveAccount, useAuthenticationStore } from "ducks/auth";
import { useHistoryStore } from "ducks/history";
import {
  SubmitTransactionOutcome,
  useTransactionBuilderStore,
} from "ducks/transactionBuilder";
import { isWalletUnlocked } from "hooks/useGetActiveAccount";
import { useCallback, useEffect, useRef, useState } from "react";
import { analytics } from "services/analytics";

export type EarnTransactionStatus = "idle" | "submitting" | "success" | "error";

/**
 * What one Earn transaction adds around the shared sign and submit steps.
 *
 * Every step runs even when the user has closed away from the request, so
 * its outcome is still reported; only the hook's own state ignores a stale
 * request (see `abandon()`). `Failure` is what the flow shows for a failed
 * transaction.
 */
export interface SignAndSubmitEarnSteps<Failure> {
  /** Runs once signing has succeeded, right before the submit. */
  onSigned?: () => void;
  /**
   * The transaction landed. History is read again right after. `isActive` is
   * whether this account and network are still the active ones, the same
   * check that gates the History read: a flow that keeps state for the
   * active account only gates it on this.
   */
  onSuccess?: (isActive: boolean) => void;
  /**
   * The network refused the transaction, or gave no verdict. Returns the
   * failure to show. Like every step, it runs to the end for a request the
   * user has closed away from, so that failure is still reported.
   */
  onSubmitFailed: (
    outcome: SubmitTransactionOutcome,
  ) => Failure | Promise<Failure>;
  /**
   * Anything thrown on the way: signing failed, or the submit threw (the
   * debug forced-failure override), so nothing reached the network. Returns
   * the failure to show.
   */
  onThrown: (error: unknown) => Failure;
}

interface UseSignAndSubmitEarnTransactionParams {
  account: ActiveAccount | null;
  network: NETWORKS;
}

/**
 * The sign and submit steps Earn's deposit and withdrawal share: the
 * wallet-lock check, signing and its analytics, the submit, routing its
 * outcome to the flow's steps, and History after a landed transaction.
 * Mirrors `useSwapTransaction`'s sign/submit path (biometrics guard, error
 * sourcing from the `transactionBuilder` store), with no build or scan of its
 * own: the flow built and scanned the staged transaction before Review.
 *
 * Every state write is guarded by an active-request check (see `abandon()`),
 * so a request the user has closed away from cannot resolve later into a
 * failure they never see the context of.
 */
export const useSignAndSubmitEarnTransaction = <Failure>({
  account,
  network,
}: UseSignAndSubmitEarnTransactionParams) => {
  const [status, setStatus] = useState<EarnTransactionStatus>("idle");
  const [transactionHash, setTransactionHash] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const { signTransaction, submitTransaction } = useTransactionBuilderStore();

  // `nextRequestIdRef` hands out a fresh id per `signAndSubmit()` call;
  // `activeRequestIdRef` names the id (if any) still allowed to write
  // state. `abandon()` — and this hook's own unmount cleanup below — clear
  // the latter, so a request whose id no longer matches skips its writes
  // entirely when it settles. Local to this hook (unlike
  // `transactionBuilder.ts`'s equivalent, which lives on its shared store),
  // since nothing outside this hook needs to read it.
  const nextRequestIdRef = useRef(0);
  const activeRequestIdRef = useRef<number | null>(null);

  /**
   * Marks the request in flight, if any, as abandoned: when it settles, it
   * skips writing `status`, `transactionHash` and `failure`. The flow's
   * steps still run, so its outcome is still reported, as the extension
   * does.
   */
  const abandon = useCallback(() => {
    activeRequestIdRef.current = null;
  }, []);

  // Defense in depth alongside the explicit `abandon()` calls: if this hook's
  // owning component unmounts for any other reason while a request is in
  // flight, that request is abandoned too.
  useEffect(
    () => () => {
      activeRequestIdRef.current = null;
    },
    [],
  );

  /**
   * Signs and submits the transaction staged in `transactionBuilder`, with
   * the flow's own steps around it. Setting `status` to "submitting" is the
   * flow's processing flag.
   */
  const signAndSubmit = useCallback(
    async (steps: SignAndSubmitEarnSteps<Failure>) => {
      if (!account) {
        return;
      }

      nextRequestIdRef.current += 1;
      const requestId = nextRequestIdRef.current;
      activeRequestIdRef.current = requestId;
      const isCurrent = () => activeRequestIdRef.current === requestId;

      setStatus("submitting");
      setFailure(null);
      setTransactionHash(null);

      try {
        // Abort cleanly if an auto-lock engaged after Review was confirmed.
        // Return (don't throw): being locked isn't a failed transaction, so
        // skip the catch's error path — a hard-coded throw would also surface
        // as a non-localized error message. Verbatim guard from
        // `useSwapTransaction.executeSwap`. No await has happened yet at this
        // point, so there is no abandonment window to check for here.
        if (!isWalletUnlocked()) {
          setStatus("idle");
          return;
        }

        const signedXDR = signTransaction({
          secretKey: account.privateKey,
          network,
        });

        if (!signedXDR) {
          // Read the real reason off the store rather than inventing one.
          const { error: signingError } = useTransactionBuilderStore.getState();
          // The signing action failed after the user approved at Review: a
          // fault, not a decision. Reported as Send and Swap report it.
          analytics.trackInternalSignedTransactionError(signingError);
          throw new Error(signingError || "Failed to sign transaction");
        }

        // A signature exists, so the signing action succeeded.
        analytics.trackInternalSignedTransaction();

        steps.onSigned?.();

        // submitTransaction throws only for the debug forced-failure override;
        // otherwise it resolves with this attempt's own outcome. The flow
        // reads the reason and result codes off that outcome, never off the
        // store: a mid-submit Close resets the store, so it may not hold this
        // attempt's result.
        const submitOutcome = await submitTransaction({ network });
        const { hash } = submitOutcome;

        if (!hash) {
          const submitFailure = await steps.onSubmitFailed(submitOutcome);

          // The `await`s above are the abandonment window (see below).
          if (!isCurrent()) {
            return;
          }

          // As in Swap: the transaction builder store logs a failed submit at
          // the right level, so it isn't logged again here.
          setFailure(submitFailure);
          setStatus("error");
          return;
        }

        // Whether the user has since switched account or network.
        const active = useAuthenticationStore.getState();
        const isActive =
          active.account?.publicKey === account.publicKey &&
          active.network === network;

        steps.onSuccess?.(isActive);

        // Horizon answers a submit once the transaction is in a ledger, so
        // History already has it: read it now, as Send and Swap do when they
        // finish, so a position's Activity lists it without waiting for
        // History's 30-second poll. The read refreshes the balances first.
        // Also when the user closed away, but only while this account and
        // network are still the active ones: History holds one account's
        // records, and the user may have switched since. The store handles
        // its own failures.
        if (isActive) {
          useHistoryStore.getState().fetchAccountHistory({
            publicKey: account.publicKey,
            network,
            isBackgroundRefresh: true,
            hasRecentTransaction: true,
          });
        }

        // The `await` above is the abandonment window: the user may have
        // closed away from this request (or, in principle, started another)
        // while it was in flight. Skip every write below if so.
        if (!isCurrent()) {
          return;
        }

        setTransactionHash(hash);
        setStatus("success");
      } catch (err) {
        const thrownFailure = steps.onThrown(err);

        if (!isCurrent()) {
          return;
        }

        // As in Swap: the transaction builder store logs signing and submit
        // failures at the right level (a network rejection with result codes
        // is a warn breadcrumb, anything else an error). Logging again here
        // would send each one to Sentry twice.
        setFailure(thrownFailure);
        setStatus("error");
      }
    },
    [account, network, signTransaction, submitTransaction],
  );

  /**
   * Returns `status` to "idle" and clears the failure. A no-op while
   * `status === "submitting"`: abandoning a request in flight is
   * `abandon()`'s job, not this one's.
   */
  const reset = useCallback(() => {
    if (status === "submitting") {
      return;
    }

    setStatus("idle");
    setFailure(null);
  }, [status]);

  return { status, transactionHash, failure, signAndSubmit, reset, abandon };
};
