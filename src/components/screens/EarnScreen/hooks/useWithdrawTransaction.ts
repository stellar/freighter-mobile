import { startEarnVolume } from "components/screens/EarnScreen/hooks/useEarnTransaction";
import {
  EarnTransactionStatus,
  useSignAndSubmitEarnTransaction,
} from "components/screens/EarnScreen/hooks/useSignAndSubmitEarnTransaction";
import { buildAwaitedWithdrawal } from "components/screens/PositionsScreen/helpers/awaitedPositionChange";
import { readWithdrawAvailable } from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { NETWORKS } from "config/constants";
import { logger } from "config/logger";
import { PricedBalance, Token } from "config/types";
import { ActiveAccount } from "ducks/auth";
import { usePositionsStore } from "ducks/positions";
import { SubmitTransactionOutcome } from "ducks/transactionBuilder";
import {
  BLEND_INVALID_UTIL_RATE,
  getBlendContractErrorCode,
} from "helpers/blend";
import { BlendWithdrawAuthMismatchError } from "helpers/blendWithdrawGuard";
import { getFailureCategory, pickReasonCode } from "helpers/usdVolume";
import { useCallback } from "react";
import { analytics } from "services/analytics";
import { buildBlendWithdrawTransaction } from "services/transactionService";

/**
 * What Confirm withdraws, as Review showed it. Signing uses the transaction
 * staged in the transaction builder, the one Review showed, so none is
 * handed in here.
 */
export type WithdrawSubmission = {
  poolId: string;
  assetId: string;
  tokenCode: string;
  /** The amount as shown, e.g. "500.12". */
  amountText: string;
  /**
   * The amount as shown, in raw units: for "withdraw everything" it is the
   * position, never the 1.005× request the transaction carries.
   */
  amountRaw: bigint;
  totalRaw: bigint;
  collateralRaw: bigint;
  plainRaw: bigint;
  /** The position's total before the withdrawal, as the row showed it. */
  beforeTokens: string;
  transactionFee: string;
  transactionTimeout: number;
  /**
   * The token withdrawn, which the outcome's USD value is priced from: the
   * user's balance of it, with the price the amount screen showed, or the
   * position's token, with none, when they hold no balance of it.
   */
  token: PricedBalance | Token;
};

/**
 * Why a withdrawal failed after Confirm: `liquidity` when the pool can no
 * longer pay out the amount, else `other`. `availableRaw` is what the fresh
 * liquidity read offers, when one landed.
 */
export type WithdrawFailure = {
  kind: "liquidity" | "other";
  availableRaw: bigint | null;
};

/** Horizon's result code for a contract call that failed. */
const FUNCTION_TRAPPED = "function_trapped";

const otherFailure = (availableRaw: bigint | null = null): WithdrawFailure => ({
  kind: "other",
  availableRaw,
});

/**
 * Classifies a withdrawal the network refused. A failed contract call carries
 * no reason, so a `function_trapped` result reads the pool's liquidity again:
 * it's a liquidity failure when the amount shown is more than the pool can
 * pay (`payableRaw`), whatever the read offers. Only when that read is
 * unknown is the pool asked again with the same withdrawal, and
 * only its #1207 then means liquidity (re-asking when the read shows enough
 * couldn't return #1207 from the same ledger state). Anything else is
 * `other`. It runs to the end even when the user has closed away from the
 * request, so that failure is still classified for reporting.
 */
const classifyWithdrawFailure = async ({
  outcome,
  submission,
  publicKey,
  network,
}: {
  outcome: SubmitTransactionOutcome;
  submission: WithdrawSubmission;
  publicKey: string;
  network: NETWORKS;
}): Promise<WithdrawFailure> => {
  if (!outcome.resultCodes?.operations?.includes(FUNCTION_TRAPPED)) {
    return otherFailure();
  }

  const { poolId, assetId, amountRaw, totalRaw } = submission;
  const liquidity = await readWithdrawAvailable({
    poolId,
    assetId,
    publicKey,
    network,
    totalRaw,
    amountRaw,
  });
  if (liquidity !== null) {
    return liquidity.payableRaw < amountRaw
      ? { kind: "liquidity", availableRaw: liquidity.availableRaw }
      : otherFailure(liquidity.availableRaw);
  }

  // The service, not the duck: the duck would replace the staged
  // transaction and its error.
  try {
    await buildBlendWithdrawTransaction({
      senderAddress: publicKey,
      poolId,
      assetId,
      amountRaw,
      totalRaw,
      collateralRaw: submission.collateralRaw,
      plainRaw: submission.plainRaw,
      network,
      transactionFee: submission.transactionFee,
      transactionTimeout: submission.transactionTimeout,
    });
    return otherFailure();
  } catch (error) {
    // A guard refusal means the backend's simulation authorizes something
    // other than the call built here: logged, as the builder store logs it at
    // the Review tap. Nothing else is: #1207 is the answer this asks for, and
    // any other failure is classified as `other`.
    if (error instanceof BlendWithdrawAuthMismatchError) {
      logger.error(
        "useWithdrawTransaction",
        "Re-simulated withdrawal failed the auth guard",
        error,
      );
    }

    const message = error instanceof Error ? error.message : String(error);
    return getBlendContractErrorCode(message) === BLEND_INVALID_UTIL_RATE
      ? { kind: "liquidity", availableRaw: null }
      : otherFailure();
  }
};

interface UseWithdrawTransactionParams {
  account: ActiveAccount | null;
  network: NETWORKS;
}

interface UseWithdrawTransactionResult {
  status: EarnTransactionStatus;
  transactionHash: string | null;
  failure: WithdrawFailure | null;
  /**
   * Signs and submits the withdrawal staged in `transactionBuilder`, the one
   * Review showed. Setting `status` to "submitting" is the processing flag.
   */
  submit: (submission: WithdrawSubmission) => Promise<void>;
  /** Returns `status` to "idle" and clears the failure; a no-op mid-submit. */
  reset: () => void;
  /**
   * Abandons the submit in flight: when it settles it writes no state. Its
   * outcome is still handled: a landed withdrawal still refreshes History
   * while its account is the active one, a failure is still classified, and
   * either is still reported.
   */
  abandon: () => void;
}

/**
 * Signs and submits a Blend withdrawal through the steps Earn's flows share
 * (`useSignAndSubmitEarnTransaction`, as the deposit does), tells a liquidity
 * failure from any other, and reports the outcome as the deposit reports its
 * own: once, with the amount shown and its USD value.
 */
export const useWithdrawTransaction = ({
  account,
  network,
}: UseWithdrawTransactionParams): UseWithdrawTransactionResult => {
  const { status, transactionHash, failure, signAndSubmit, reset, abandon } =
    useSignAndSubmitEarnTransaction<WithdrawFailure>({ account, network });

  const submit = useCallback(
    async (submission: WithdrawSubmission) => {
      if (!account) {
        return;
      }

      const withdrawIdentifiers = {
        assetCode: submission.tokenCode,
        poolId: submission.poolId,
      };

      // Started once signing succeeds, as a deposit's is, so a withdrawal
      // that never reached the network can drop its price fetch.
      let withdrawVolume: ReturnType<typeof startEarnVolume> | null = null;

      await signAndSubmit({
        onSigned: () => {
          withdrawVolume = startEarnVolume(
            { amount: submission.amountText, token: submission.token },
            network,
          );
        },
        onSubmitFailed: async (outcome) => {
          // Priced as the network answered, as a deposit's failure is.
          const volume = withdrawVolume?.resolve();
          const withdrawFailure = await classifyWithdrawFailure({
            outcome,
            submission,
            publicKey: account.publicKey,
            network,
          });

          // Reported once it's classified, even when the user has closed
          // away from it. The first result code that explains the failure,
          // as on payment.failed.
          const reasonCode = pickReasonCode(outcome.resultCodes);
          analytics.trackEarnWithdrawFail({
            ...withdrawIdentifiers,
            errorCode: reasonCode,
            liquidityFailure: withdrawFailure.kind === "liquidity",
            volume: volume && {
              ...volume,
              reasonCode,
              failureCategory: getFailureCategory(
                outcome.isProtocolAnswer,
                outcome.httpStatus,
                reasonCode,
              ),
            },
          });

          return withdrawFailure;
        },
        onSuccess: (isActive) => {
          // Reported even when the user closed away, or another account or
          // network is active by now.
          analytics.trackEarnWithdrawSuccess({
            ...withdrawIdentifiers,
            volume: withdrawVolume?.resolve(),
          });

          // The positions indexer can lag a landed withdrawal, so Home's
          // Positions re-reads until the row shows it or the wait expires.
          // Recorded even when the user closed away, but only for the
          // active account and network, and never allowed to turn a landed
          // withdrawal into a failure.
          if (!isActive) {
            return;
          }
          try {
            usePositionsStore.getState().setAwaitedChange(
              buildAwaitedWithdrawal({
                publicKey: account.publicKey,
                network,
                poolId: submission.poolId,
                assetId: submission.assetId,
                beforeTokens: submission.beforeTokens,
                amount: submission.amountText,
              }),
            );
          } catch (awaitError) {
            logger.error(
              "useWithdrawTransaction",
              "Failed to record the awaited withdrawal",
              awaitError,
            );
          }
        },
        onThrown: () => {
          // Signing failed, or the submit threw: nothing reached the network,
          // so there's no volume and no result code to report (reason_code
          // falls back to "unknown", as for a deposit), and the price fetch
          // is dropped.
          withdrawVolume?.cancel();
          analytics.trackEarnWithdrawFail({
            ...withdrawIdentifiers,
            liquidityFailure: false,
          });
          return otherFailure();
        },
      });
    },
    [account, network, signAndSubmit],
  );

  return { status, transactionHash, failure, submit, reset, abandon };
};
