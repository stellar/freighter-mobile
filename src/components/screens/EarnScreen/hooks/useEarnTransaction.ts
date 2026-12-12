import BigNumber from "bignumber.js";
import {
  EarnTransactionStatus,
  useSignAndSubmitEarnTransaction,
} from "components/screens/EarnScreen/hooks/useSignAndSubmitEarnTransaction";
import { buildAwaitedDeposit } from "components/screens/PositionsScreen/helpers/awaitedPositionChange";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import { logger } from "config/logger";
import { Balance, PricedBalance, Token } from "config/types";
import { ActiveAccount } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useEarnStore } from "ducks/earn";
import { usePositionsStore } from "ducks/positions";
import { formatTokenIdentifier, getTokenIdentifier } from "helpers/balances";
import { startConfirmationPriceSnapshot } from "helpers/confirmationPriceSnapshot";
import {
  canonicalIdFromIdentity,
  classifyAssetIdentity,
  deriveLegUsd,
  getFailureCategory,
  pickReasonCode,
} from "helpers/usdVolume";
import { useCallback } from "react";
import { analytics } from "services/analytics";
import { PaymentVolume } from "services/analytics/types";

export type { EarnTransactionStatus };

/** What Confirm deposits, as Review showed it. */
export interface EarnDepositSubmission {
  /** The amount the staged deposit was built with. */
  amount: string;
  /**
   * The balance being deposited. Its price is the one Review showed, which
   * the deposit's USD value falls back to.
   */
  balance: PricedBalance | undefined;
}

/**
 * Starts measuring an Earn transaction's USD volume the way Send measures a
 * payment's: one price fetch, begun once signing has succeeded and right
 * before the submit, falling back to the price the flow showed (a priced
 * balance's; none for a bare token). `amount` is the amount shown.
 * `resolve()` freezes the volume for the outcome event; `cancel()` drops the
 * fetch of a transaction that never reached the network.
 */
export const startEarnVolume = (
  {
    amount,
    token,
  }: {
    amount: string;
    token: PricedBalance | Balance | Token;
  },
  network: NETWORKS,
) => {
  const { tokenCode, issuer } = formatTokenIdentifier(
    getTokenIdentifier(token),
  );
  // The token is the one the reserve's contract wraps, so the transaction is
  // reported under the identity a payment of that token would have.
  const identity = classifyAssetIdentity(
    tokenCode,
    issuer || undefined,
    mapNetworkToNetworkDetails(network),
    Object.values(useBalancesStore.getState().balances),
  );
  const canonicalId = canonicalIdFromIdentity(identity);
  const snapshotHandle = startConfirmationPriceSnapshot({
    canonicalIds: [canonicalId],
    network,
    cachedDisplayPrices: {
      [canonicalId]: {
        currentPrice:
          "currentPrice" in token ? (token.currentPrice ?? null) : null,
      },
    },
  });

  return {
    resolve: (): PaymentVolume => {
      const snapshot = snapshotHandle.resolve();
      return {
        identity,
        amount: new BigNumber(amount || 0).toNumber(),
        sourceLeg: deriveLegUsd(
          amount,
          snapshot.pricesById?.[canonicalId]?.currentPrice,
        ),
        priceSource: snapshot.source,
        priceFreshness: snapshot.freshness,
      };
    },
    cancel: () => snapshotHandle.cancel(),
  };
};

/**
 * A deposit's USD volume (`startEarnVolume`), priced from the deposited
 * balance. Null when that balance is missing.
 */
const startDepositVolume = (
  { amount, balance }: EarnDepositSubmission,
  network: NETWORKS,
) => (balance ? startEarnVolume({ amount, token: balance }, network) : null);

interface UseEarnTransactionParams {
  account: ActiveAccount | null;
  network: NETWORKS;
}

interface UseEarnTransactionResult {
  status: EarnTransactionStatus;
  transactionHash: string | null;
  error: string | null;
  /**
   * Signs and submits the deposit XDR already staged in `transactionBuilder`
   * (built by `useSimulateEarnDeposit` and confirmed to still match the
   * displayed amount by `EarnAmountScreen`'s CTA handler before Review ever
   * opened — see the INVARIANT comment there). No staleness re-check happens
   * here by design; that invariant is what makes one unnecessary.
   *
   * Setting `status` to "submitting" IS the processing flag:
   * `EarnAmountScreen` renders its inline `EarnProcessingScreen` whenever
   * `status` is "submitting" or "success", so calling `submit()` both flips
   * that flag and kicks off the sign/submit work in a single call.
   *
   * `submission` is what Review showed: the outcome events report its
   * amount and USD value as the deposit's volume.
   */
  submit: (submission: EarnDepositSubmission) => Promise<void>;
  /**
   * Returns `status` to "idle". This is not part of the brief's literal
   * `{ submit, status, transactionHash, error }` shape, but is needed to
   * drop back to the normal amount screen on failure: without it,
   * `EarnAmountScreen`'s inline gate (`status === "submitting" ||
   * "success"`) would have no way back from "error". Called automatically by
   * an effect in `EarnAmountScreen` as soon as `status` becomes "error",
   * which also shows the failure's toast — the design has no failure screen
   * with a user-facing "back to amount" button for this to live behind.
   *
   * A no-op while `status === "submitting"` — there is no call site that
   * reaches `reset()` mid-submit today (the only caller fires on the
   * "error" transition), but this closes off that class of bug rather than
   * relying on today's single call site staying that way. Abandoning an
   * in-flight submit is `abandon()`'s job, not this one's.
   */
  reset: () => void;
  /**
   * Marks any submit currently in flight as abandoned: when it eventually
   * settles, it will skip writing `status`/`error`/`transactionHash`, so a
   * submit abandoned by navigating Home mid-flight can't resolve later into
   * a failure toast the user has left behind. Its outcome is still reported
   * to analytics, as the extension does.
   *
   * Mirrors the `get().requestId === newRequestId` guard already used
   * around every async write in `ducks/transactionBuilder.ts` (see e.g. its
   * `buildTransaction`/`submitTransaction`), except the comparison lives in
   * a ref in `useSignAndSubmitEarnTransaction` rather than the (also global)
   * transactionBuilder store, since status/hash/error are local to the hook.
   *
   * Called both from the hook's own unmount cleanup (defense in depth —
   * unmount timing during a navigation transition isn't guaranteed to be
   * synchronous) and explicitly by
   * `EarnAmountScreen.handleCloseEarnProcessingWhileSubmitting`, so the
   * abandonment is recorded at the moment the user acts, not only whenever
   * React gets around to tearing the component down.
   */
  abandon: () => void;
}

/**
 * Signs and submits an Earn deposit through the steps Earn's flows share
 * (`useSignAndSubmitEarnTransaction`: the wallet-lock check, signing, the
 * submit, History, the active-request guard). Adds the deposit's own parts:
 * its USD volume, its outcome events and Home's wait for the landed deposit.
 * Has no build/scan step of its own — that already happened in
 * `useSimulateEarnDeposit` by the time this runs.
 */
export const useEarnTransaction = ({
  account,
  network,
}: UseEarnTransactionParams): UseEarnTransactionResult => {
  const { status, transactionHash, failure, signAndSubmit, reset, abandon } =
    useSignAndSubmitEarnTransaction<string>({ account, network });

  const submit = useCallback(
    async (submission: EarnDepositSubmission) => {
      if (!account) {
        return;
      }

      // The outcome is reported even when the user closes before it settles,
      // and leaving Earn resets the earn duck, so read what the deposit is
      // about now.
      const {
        pool,
        selectedAssetId,
        selectedAssetCode,
        selectedAssetApy,
        selectedAssetDecimals,
        currentPositionTokens,
        didSwapInFlow,
        source,
      } = useEarnStore.getState();
      const depositIdentifiers = {
        assetCode: selectedAssetCode,
        poolId: pool?.id,
        source,
      };

      // Started once signing succeeds, so a deposit that never reached the
      // network can drop its price fetch.
      let depositVolume: ReturnType<typeof startDepositVolume> = null;

      await signAndSubmit({
        onSigned: () => {
          depositVolume = startDepositVolume(submission, network);
        },
        onSubmitFailed: (submitOutcome) => {
          const volume = depositVolume?.resolve();
          // The first result code that explains the failure, as on
          // payment.failed.
          const reasonCode = pickReasonCode(submitOutcome.resultCodes);
          analytics.trackEarnDepositFail({
            ...depositIdentifiers,
            errorCode: reasonCode,
            volume: volume && {
              ...volume,
              reasonCode,
              failureCategory: getFailureCategory(
                submitOutcome.isProtocolAnswer,
                submitOutcome.httpStatus,
                reasonCode,
              ),
            },
          });

          return submitOutcome.error || "Failed to submit transaction";
        },
        onSuccess: () => {
          const volume = depositVolume?.resolve();
          // Only the success carries the APY, as in the extension.
          analytics.trackEarnDepositSuccess({
            ...depositIdentifiers,
            apy: selectedAssetApy,
            viaSwap: didSwapInFlow,
            volume,
          });

          // The positions indexer can lag a landed deposit, so Home's
          // Positions re-reads until the row shows it or the wait expires
          // (see AwaitedPositionChange). Recorded even when the user closed away,
          // which is when Home needs it most, and never allowed to turn a
          // landed deposit into a failure.
          if (pool) {
            try {
              usePositionsStore.getState().setAwaitedChange(
                buildAwaitedDeposit({
                  publicKey: account.publicKey,
                  network,
                  poolId: pool.id,
                  assetId: selectedAssetId,
                  beforeTokens: currentPositionTokens,
                  decimals: selectedAssetDecimals,
                  amount: submission.amount,
                }),
              );
            } catch (awaitError) {
              logger.error(
                "useEarnTransaction",
                "Failed to record the awaited deposit",
                awaitError,
              );
            }
          }
        },
        onThrown: (err) => {
          // Signing failed, or the debug override threw: the deposit never
          // reached the network, so there's no volume and no result code to
          // report (reason_code falls back to "unknown", as on Send), and its
          // price fetch is dropped.
          depositVolume?.cancel();
          analytics.trackEarnDepositFail(depositIdentifiers);

          // The amount screen shows the user a plain error toast.
          return err instanceof Error ? err.message : String(err);
        },
      });
    },
    [account, network, signAndSubmit],
  );

  return { status, transactionHash, error: failure, submit, reset, abandon };
};
