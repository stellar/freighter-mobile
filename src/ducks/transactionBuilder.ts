import BigNumber from "bignumber.js";
import {
  DecodedSwapTx,
  decodeSwapTx,
} from "components/screens/SwapScreen/helpers/decodeSwapTx";
import {
  MIN_TRANSACTION_FEE,
  NETWORKS,
  mapNetworkToNetworkDetails,
} from "config/constants";
import { logger } from "config/logger";
import { PricedBalance } from "config/types";
import { useDebugStore } from "ducks/debug";
import { getBlendContractErrorCode } from "helpers/blend";
import { getTokenDecimals, stroopToXlm } from "helpers/formatAmount";
import { isContractDestination, isMuxedContract } from "helpers/muxedContract";
import { isMuxedAccount } from "helpers/stellar";
import { t } from "i18next";
import { SimulationTransactionType } from "services/analytics/types";
import { isApiError } from "services/apiFactory";
import { BuildSwapTxParams, buildSwapTx } from "services/backend";
import { isHorizonError, signTransaction, submitTx } from "services/stellar";
import {
  buildBlendDepositTransaction,
  buildBlendWithdrawTransaction,
  BuildBlendWithdrawParams,
  buildPaymentTransaction,
  buildSendCollectibleTransaction,
  simulateCollectibleTransfer,
  simulateContractTransfer,
  validateSwapTransactionParams,
} from "services/transactionService";
import { create } from "zustand";

/**
 * Extracts a human-readable error message from any thrown value.
 * Handles native Error instances, ApiError plain objects (from apiFactory),
 * and arbitrary values. Prevents "[object Object]" from reaching the UI.
 */
const extractErrorMessage = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { message: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }
  return String(error);
};

/** Horizon `result_codes` extras, as the submit error carries them. */
export interface SubmitResultCodes {
  transaction?: string;
  operations?: string[];
}

/**
 * The outcome of ONE submit attempt, returned to the caller that awaited it.
 *
 * The store keeps only what the UI renders (`transactionHash`, `error`,
 * `submitErrorResultCodes`), and writes it only while the attempt is still
 * the current one (`requestId`) so a late response cannot repaint a newer
 * transaction. That guard means the store is empty for an attempt whose flow
 * was closed mid-submit, so anything that must describe the attempt itself —
 * telemetry above all — reads it from here instead.
 */
export interface SubmitTransactionOutcome {
  /** Transaction hash on success; `null` when the submit failed. */
  hash: string | null;
  /** Horizon `result_xdr` from a successful submit. */
  resultXdr: string | null;
  /** Error message when the submit failed. */
  error: string | null;
  /** Horizon `result_codes` from a 4xx protocol rejection. */
  resultCodes: SubmitResultCodes | null;
  /** HTTP status of a failed submit, when the error carried one. */
  httpStatus: number | null;
  /** Whether a failed submit carried a genuine Horizon problem+json body. */
  isProtocolAnswer: boolean;
}

/**
 * A resource fee in stroops, as XLM: a send's simulated minimum, or the
 * margined fee a Blend build's prepared transaction declares, which a
 * successful Blend build always returns. Null when there is none or it
 * doesn't parse: unknown, rather than "0", which would understate the real
 * cost.
 */
const resourceFeeToXlm = (minResourceFee?: string | null): string | null => {
  if (!minResourceFee) {
    return null;
  }
  const resourceFeeBn = new BigNumber(minResourceFee);
  return resourceFeeBn.isNaN() ? null : stroopToXlm(resourceFeeBn).toFixed(7);
};

const FAILED_SUBMIT_OUTCOME: SubmitTransactionOutcome = {
  hash: null,
  resultXdr: null,
  error: null,
  resultCodes: null,
  httpStatus: null,
  isProtocolAnswer: false,
};

interface TransactionBuilderState {
  transactionXDR: string | null;
  signedTransactionXDR: string | null;
  isBuilding: boolean;
  isSubmitting: boolean;
  transactionHash: string | null;
  error: string | null;
  submitErrorResultCodes: {
    transaction?: string;
    operations?: string[];
  } | null;
  requestId: string | null;
  isSoroban: boolean;
  sorobanResourceFeeXlm: string | null;
  sorobanInclusionFeeXlm: string | null;
  /** The review values of `transactionXDR` when it is a swap from `/swap/tx`. */
  swapReview: DecodedSwapTx | null;

  buildTransaction: (params: {
    tokenAmount: string;
    selectedBalance?: PricedBalance;
    recipientAddress?: string;
    transactionMemo?: string;
    transactionMemoType?: string;
    transactionFee?: string;
    transactionTimeout?: number;
    network?: NETWORKS;
    senderAddress?: string;
  }) => Promise<string | null>;

  /**
   * Builds the swap on the backend and decodes it for review. Throws on
   * failure, with the backend's `ApiError` (and its status) passed through.
   */
  buildSwapTransaction: (params: {
    request: BuildSwapTxParams;
    sourceBalance: PricedBalance;
    destinationBalance: PricedBalance;
    /** The quoted amount received */
    destinationAmount: string;
  }) => Promise<{ xdr: string; review: DecodedSwapTx }>;

  buildSendCollectibleTransaction: (params: {
    collectionAddress: string;
    destinationAccount: string;
    tokenId: number;
    transactionFee: string;
    transactionTimeout: number;
    transactionMemo?: string;
    network: NETWORKS;
    senderAddress: string;
  }) => Promise<string | null>;

  buildBlendDepositTransaction: (params: {
    /** The pool the flow chose; the deposit is built for it. */
    poolId: string;
    assetId: string;
    amount: string;
    decimals: number;
    transactionFee: string;
    transactionTimeout: number;
    network: NETWORKS;
    senderAddress: string;
  }) => Promise<string | null>;

  buildBlendWithdrawTransaction: (
    params: BuildBlendWithdrawParams,
  ) => Promise<string | null>;

  signTransaction: (params: {
    secretKey: string;
    network: NETWORKS;
  }) => string | null;

  submitTransaction: (params: {
    network: NETWORKS;
  }) => Promise<SubmitTransactionOutcome>;

  resetTransaction: () => void;
}

const initialState: Omit<
  TransactionBuilderState,
  | "buildTransaction"
  | "buildSwapTransaction"
  | "buildSendCollectibleTransaction"
  | "buildBlendDepositTransaction"
  | "buildBlendWithdrawTransaction"
  | "signTransaction"
  | "submitTransaction"
  | "resetTransaction"
> = {
  transactionXDR: null,
  signedTransactionXDR: null,
  isBuilding: false,
  isSubmitting: false,
  transactionHash: null,
  error: null,
  submitErrorResultCodes: null,
  requestId: null,
  isSoroban: false,
  sorobanResourceFeeXlm: null,
  sorobanInclusionFeeXlm: null,
  swapReview: null,
};

// Unique id to correlate async responses to the latest request
const createRequestId = () =>
  `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const useTransactionBuilderStore = create<TransactionBuilderState>(
  (set, get) => {
    /**
     * Runs a Blend build (always a Soroban invoke) and stores its prepared
     * XDR and fees, unless a newer build has started since. A successful
     * build's `minResourceFee` is the margined fee its prepared XDR declares,
     * never null, so the fee stored here is null only until a build succeeds.
     *
     * A failure whose message carries a contract error code is the pool
     * refusing the request in simulation (too much utilization, a supply cap,
     * no trustline for the payout, ...). The flows show it to the user, so
     * it's logged as a warning; any other failure is an error.
     */
    const runBlendBuild = async (
      label: string,
      transactionFee: string,
      build: () => Promise<{
        preparedXdr: string;
        minResourceFee: string | null;
      }>,
    ): Promise<string | null> => {
      const newRequestId = createRequestId();

      // The fee UI should show the inclusion/resource split from the start.
      // Clear stale Soroban fees so the UI does not show outdated numbers
      // mid-build.
      set({
        isBuilding: true,
        error: null,
        requestId: newRequestId,
        isSoroban: true,
        sorobanResourceFeeXlm: null,
        sorobanInclusionFeeXlm: null,
      });

      try {
        const built = await build();

        const sorobanResourceFeeXlm = resourceFeeToXlm(built.minResourceFee);

        // Only update the store if this build is still the latest one.
        if (get().requestId === newRequestId) {
          set({
            transactionXDR: built.preparedXdr,
            isBuilding: false,
            signedTransactionXDR: null,
            transactionHash: null,
            sorobanInclusionFeeXlm: transactionFee,
            sorobanResourceFeeXlm,
          });
        }

        return built.preparedXdr;
      } catch (error) {
        const errorMessage = extractErrorMessage(error);
        if (getBlendContractErrorCode(errorMessage) !== null) {
          logger.warn("TransactionBuilderStore", label, errorMessage);
        } else {
          logger.error("TransactionBuilderStore", label, error);
        }

        if (get().requestId === newRequestId) {
          set({ error: errorMessage, isBuilding: false, transactionXDR: null });
        }

        return null;
      }
    };

    return {
      ...initialState,

      /**
       * Builds the transaction for a token send and, for a Soroban send,
       * simulates it to get the prepared XDR and the fees.
       *
       * A send is Soroban when the token is a custom token or the recipient is a
       * contract destination (`C...` or muxed contract `W...`). The flag is set
       * before the build, so the fee label is right while it runs.
       *
       * Which simulate endpoint a Soroban send uses:
       * - Amount 0 (fee estimation): `/simulate-tx`, with the XDR built on the
       *   device (`simulateCollectibleTransfer`). `/simulate-token-transfer`
       *   rejects amount 0 because it rebuilds the transaction server-side.
       * - A real amount: `/simulate-token-transfer`, where the backend builds and
       *   simulates the transfer (`simulateContractTransfer`).
       *
       * The memo sent to `/simulate-token-transfer` is empty when the final
       * destination is an `M...` or a `W...`, because the mux id is already in
       * the address. For any other destination it is the user's memo.
       *
       * DEV stub: in a debug build (`__DEV__`), with the debug store's
       * `stubMuxedContractSimulation` on and a `W...` final destination, neither
       * endpoint is called and the device-built XDR is kept as is, with no
       * resource fee. That transaction can't be submitted. Any other destination
       * still simulates. The stub only ever applies in a debug build: a release
       * build simulates a `W...` as normal, even a dev-bundle one, such as a PR
       * preview, that kept the flag from an earlier debug build.
       *
       * @returns The XDR to sign (prepared for a Soroban send; the device-built
       * one when the DEV stub applies), or `null` when the build or the
       * simulation fails. The store only takes the result while this is still
       * the latest request: a stale request returns `null` without storing its
       * error, and a stale success returns its XDR without storing it.
       */
      buildTransaction: async (params) => {
        const newRequestId = createRequestId();

        // Determine Soroban status early from params so the UI can show the
        // correct fee label ("Inclusion Fee" vs "Transaction Fee") before
        // the build/simulation completes.
        const isSorobanTx = Boolean(
          (params.selectedBalance &&
            "contractId" in params.selectedBalance &&
            params.selectedBalance.contractId) ||
            (params.recipientAddress &&
              isContractDestination(params.recipientAddress)),
        );

        // Mark new cycle and reset flags (clear stale Soroban fees so UI doesn't
        // show outdated data while the new build is in progress)
        set({
          isBuilding: true,
          error: null,
          requestId: newRequestId,
          isSoroban: isSorobanTx,
          sorobanResourceFeeXlm: null,
          sorobanInclusionFeeXlm: null,
        });

        try {
          const builtTxResult = await buildPaymentTransaction({
            tokenAmount: params.tokenAmount,
            selectedBalance: params.selectedBalance,
            recipientAddress: params.recipientAddress,
            transactionMemo: params.transactionMemo,
            transactionMemoType: params.transactionMemoType,
            transactionFee: params.transactionFee,
            transactionTimeout: params.transactionTimeout,
            network: params.network,
            senderAddress: params.senderAddress,
          });

          if (!builtTxResult) {
            throw new Error("Failed to build transaction");
          }

          let finalXdr = builtTxResult.xdr;
          let sorobanResourceFeeXlm: string | null = null;
          let sorobanInclusionFeeXlm: string | null = null;
          const isRecipientContract =
            params.recipientAddress &&
            isContractDestination(params.recipientAddress);

          // Check if this is a custom token (SorobanBalance with contractId)
          const isCustomToken =
            params.selectedBalance &&
            "contractId" in params.selectedBalance &&
            params.selectedBalance.contractId;

          // If sending to a contract OR using a custom token, prepare (simulate) the transaction
          // Custom tokens (SorobanBalance) always need simulation for proper fees and resources
          const shouldSimulate =
            (isRecipientContract || isCustomToken) && builtTxResult.contractId;

          if (shouldSimulate && params.network && params.senderAddress) {
            const networkDetails = mapNetworkToNetworkDetails(params.network);
            const isFeeEstimation = Number(params.tokenAmount) === 0;
            const finalDestination =
              builtTxResult.finalDestination || params.recipientAddress!;

            let simulateResult: {
              preparedTransaction: string;
              minResourceFee?: string;
            };

            if (
              __DEV__ &&
              useDebugStore.getState().stubMuxedContractSimulation &&
              isMuxedContract(finalDestination)
            ) {
              // The debug store's stub, which only ever applies in a debug
              // build. `__DEV__` is checked first because a dev-bundle release
              // build, such as a PR preview, keeps any value an earlier debug
              // build persisted on the same install, and has no debug sheet to
              // turn it off. It keeps the device-built XDR, which has no
              // resources or footprint, so the network rejects it if it's ever
              // submitted.
              simulateResult = { preparedTransaction: builtTxResult.xdr };
              logger.warn(
                "TransactionBuilderStore",
                "DEV: stubbed simulation for a muxed contract destination",
              );
            } else if (isFeeEstimation) {
              // Fee estimation with amount 0: use /simulate-tx with the
              // locally-built XDR. The /simulate-token-transfer endpoint
              // rejects amount 0 because it rebuilds the tx server-side.
              simulateResult = await simulateCollectibleTransfer({
                transactionXdr: builtTxResult.xdr,
                networkDetails,
                analyticsCategory: SimulationTransactionType.ContractTransfer,
              });
            } else {
              // Real amount: use /simulate-token-transfer matching the
              // extension's flow (backend builds + simulates the tx).
              const isDestinationMuxed =
                isMuxedAccount(finalDestination) ||
                isMuxedContract(finalDestination);
              const memoForSimulation = isDestinationMuxed
                ? ""
                : params.transactionMemo || "";

              if (builtTxResult.amountInBaseUnits === undefined) {
                throw new Error(
                  "simulateContractTransfer requires amountInBaseUnits — cannot simulate with an undefined amount",
                );
              }
              simulateResult = await simulateContractTransfer({
                transaction: builtTxResult.tx,
                networkDetails,
                memo: memoForSimulation,
                fee: params.transactionFee,
                params: {
                  publicKey: params.senderAddress,
                  destination: finalDestination,
                  amount: String(builtTxResult.amountInBaseUnits),
                },
                contractAddress: builtTxResult.contractId!,
              });
            }

            if (!simulateResult.preparedTransaction) {
              throw new Error(
                "Simulation returned no prepared transaction XDR",
              );
            }
            finalXdr = simulateResult.preparedTransaction;

            sorobanInclusionFeeXlm =
              params.transactionFee || MIN_TRANSACTION_FEE;

            sorobanResourceFeeXlm = resourceFeeToXlm(
              simulateResult.minResourceFee,
            );
          }

          // Only update store if this build request is still the latest one.
          // This prevents race conditions where a slow async response from
          // an older transaction overwrites state from a newer one.
          if (get().requestId === newRequestId) {
            set({
              transactionXDR: finalXdr,
              isBuilding: false,
              signedTransactionXDR: null,
              transactionHash: null,
              isSoroban: Boolean(shouldSimulate),
              sorobanResourceFeeXlm,
              sorobanInclusionFeeXlm,
            });
          }

          return finalXdr;
        } catch (error) {
          const errorMessage = extractErrorMessage(error);

          logger.error(
            "TransactionBuilderStore",
            "Failed to build transaction",
            error,
          );
          // Only set error state if this build request is still current.
          // Prevents stale error from overwriting newer transaction state.
          if (get().requestId === newRequestId) {
            set({
              error: errorMessage,
              isBuilding: false,
              transactionXDR: null,
            });
          }

          return null;
        }
      },

      buildSwapTransaction: async (params) => {
        const newRequestId = createRequestId();
        const { request } = params;

        // Mark new cycle and reset flags (include Soroban fields so they don't carry over from a prior Soroban build)
        set({
          isBuilding: true,
          error: null,
          requestId: newRequestId,
          isSoroban: false,
          sorobanResourceFeeXlm: null,
          sorobanInclusionFeeXlm: null,
        });

        try {
          const { forceBuildTransactionFailure } = useDebugStore.getState();

          if (forceBuildTransactionFailure) {
            throw new Error(t("debug.debugMessages.buildFailure"));
          }

          const validationError = validateSwapTransactionParams({
            sourceBalance: params.sourceBalance,
            destinationBalance: params.destinationBalance,
            sourceAmount: request.amount,
            destinationAmount: params.destinationAmount,
            fee: request.fee,
            timeout: request.timeout,
          });
          if (validationError) {
            throw new Error(validationError);
          }

          const { xdr } = await buildSwapTx(request);
          const review = decodeSwapTx({
            transactionXdr: xdr,
            networkPassphrase: mapNetworkToNetworkDetails(request.network)
              .networkPassphrase,
            account: request.account,
            fromAsset: request.fromAsset,
            toAsset: request.toAsset,
            minOut: request.minOut,
            amount: request.amount,
            fromDecimals: getTokenDecimals(params.sourceBalance),
          });

          // Only update store if this swap build is still the latest one.
          // Prevents race conditions from concurrent swap transactions.
          if (get().requestId === newRequestId) {
            set({
              transactionXDR: xdr,
              swapReview: review,
              isBuilding: false,
              signedTransactionXDR: null,
              transactionHash: null,
            });
          }

          return { xdr, review };
        } catch (error) {
          const errorMessage = extractErrorMessage(error);
          // A moved quote (409) is an answer, not a fault. A 400 is ours: the
          // body is built from the client's own state.
          if (!isApiError(error) || error.status !== 409) {
            logger.error(
              "TransactionBuilderStore",
              "Failed to build swap transaction",
              error,
            );
          }

          // Only set error state if this swap build is still current.
          // Prevents stale swap error from overwriting newer transaction state.
          if (get().requestId === newRequestId) {
            set({
              error: errorMessage,
              isBuilding: false,
              transactionXDR: null,
              swapReview: null,
            });
          }

          throw error;
        }
      },

      buildSendCollectibleTransaction: async (params) => {
        const newRequestId = createRequestId();

        // Mark new cycle and reset flags (clear stale Soroban fees so UI doesn't
        // show outdated data while the new build is in progress)
        // Collectibles are always Soroban transactions.
        set({
          isBuilding: true,
          error: null,
          requestId: newRequestId,
          isSoroban: true,
          sorobanResourceFeeXlm: null,
          sorobanInclusionFeeXlm: null,
        });

        try {
          const builtTxResult = await buildSendCollectibleTransaction({
            collectionAddress: params.collectionAddress,
            tokenId: params.tokenId,
            recipientAddress: params.destinationAccount,
            transactionMemo: params.transactionMemo,
            transactionFee: params.transactionFee,
            transactionTimeout: params.transactionTimeout,
            network: params.network,
            senderAddress: params.senderAddress,
          });

          if (!builtTxResult) {
            throw new Error("Failed to build send collectible transaction");
          }

          const networkDetails = mapNetworkToNetworkDetails(params.network);

          // Simulate the collectible transfer transaction to get proper fees and resources
          // The transaction XDR already contains the muxed address (if applicable) from buildSendCollectibleTransaction
          // which checks contract muxed support and creates muxed addresses according to the behavior matrix
          const simulateResult = await simulateCollectibleTransfer({
            transactionXdr: builtTxResult.tx.toXdr(),
            networkDetails,
          });

          if (!simulateResult.preparedTransaction) {
            throw new Error(
              "Collectible simulation returned no prepared transaction XDR",
            );
          }
          const finalXdr = simulateResult.preparedTransaction;
          const sorobanResourceFeeXlm = resourceFeeToXlm(
            simulateResult.minResourceFee,
          );
          const sorobanInclusionFeeXlm =
            params.transactionFee || MIN_TRANSACTION_FEE;

          // Only update store if this build request is still the latest one.
          // This prevents race conditions where a slow async response from
          // an older transaction overwrites state from a newer one.
          if (get().requestId === newRequestId) {
            set({
              transactionXDR: finalXdr,
              isBuilding: false,
              signedTransactionXDR: null,
              transactionHash: null,
              isSoroban: true,
              sorobanResourceFeeXlm,
              sorobanInclusionFeeXlm,
            });
          }

          return finalXdr;
        } catch (error) {
          const errorMessage = extractErrorMessage(error);
          logger.error(
            "TransactionBuilderStore",
            "Failed to build send collectible transaction",
            error,
          );
          // Only set error state if this send collectible build is still current.
          // Prevents stale send collectible error from overwriting newer transaction state.
          if (get().requestId === newRequestId) {
            set({
              error: errorMessage,
              isBuilding: false,
              transactionXDR: null,
            });
          }

          return null;
        }
      },

      buildBlendDepositTransaction: (params) =>
        runBlendBuild(
          "Failed to build Blend deposit transaction",
          params.transactionFee,
          () =>
            buildBlendDepositTransaction({
              senderAddress: params.senderAddress,
              poolId: params.poolId,
              assetId: params.assetId,
              amount: params.amount,
              decimals: params.decimals,
              network: params.network,
              transactionFee: params.transactionFee,
              transactionTimeout: params.transactionTimeout,
            }),
        ),

      buildBlendWithdrawTransaction: (params) =>
        runBlendBuild(
          "Failed to build Blend withdraw transaction",
          params.transactionFee,
          () => buildBlendWithdrawTransaction(params),
        ),

      signTransaction: (params) => {
        try {
          const { forceSignTransactionFailure } = useDebugStore.getState();

          if (forceSignTransactionFailure) {
            throw new Error(t("debug.debugMessages.signFailure"));
          }

          const { transactionXDR } = get();

          if (!transactionXDR) {
            throw new Error("No transaction to sign");
          }

          const signedXDR = signTransaction({
            tx: transactionXDR,
            secretKey: params.secretKey,
            network: params.network,
          });

          set({ signedTransactionXDR: signedXDR });
          return signedXDR;
        } catch (error) {
          const errorMessage = extractErrorMessage(error);
          logger.error(
            "TransactionBuilderStore",
            "Failed to sign transaction",
            error,
          );

          set({ error: errorMessage });

          return null;
        }
      },

      submitTransaction: async (params) => {
        // Tag this submit cycle (reuse current id if exists)
        const currentRequestId = get().requestId || createRequestId();
        set({
          isSubmitting: true,
          error: null,
          submitErrorResultCodes: null,
          requestId: currentRequestId,
        });

        // Check debug override for forced submit failure BEFORE the try-catch
        // so the error propagates directly to the caller
        const { forceSubmitTransactionFailure } = useDebugStore.getState();

        if (forceSubmitTransactionFailure) {
          // Simulate network submission delay
          await new Promise((resolve) => {
            setTimeout(resolve, 5000);
          });

          const debugErrorMessage = t("debug.debugMessages.submitFailure");

          logger.error(
            "TransactionBuilderStore",
            "DEBUG: About to throw submit error:",
            debugErrorMessage,
          );

          set({ error: debugErrorMessage, isSubmitting: false });
          throw new Error(debugErrorMessage);
        }

        try {
          const { signedTransactionXDR } = get();

          if (!signedTransactionXDR) {
            throw new Error("No signed transaction to submit");
          }

          const result = await submitTx({
            tx: signedTransactionXDR,
            network: params.network,
          });

          const { hash, result_xdr: resultXdr } = result;

          // Only update with success if this submit is still the latest one.
          // Guards against late responses from previous submits showing wrong hash.
          if (get().requestId === currentRequestId) {
            set({
              transactionHash: hash,
              isSubmitting: false,
            });
          }

          // Returned per-attempt, not read back from the store: the writes above
          // are skipped when the flow was closed mid-submit (requestId reset),
          // and telemetry still needs this attempt's settled result.
          return {
            ...FAILED_SUBMIT_OUTCOME,
            hash,
            resultXdr: resultXdr ?? null,
          };
        } catch (error) {
          const errorMessage = extractErrorMessage(error);

          // Demote ONLY user-correctable Horizon protocol rejections
          // (HTTP 4xx with `result_codes` populated — tx_bad_seq,
          // op_underfunded, op_under_dest_min, etc.). The user sees a
          // toast and analytics.trackTransactionError fires, so a
          // breadcrumb is enough.
          //
          // 4xx WITHOUT result_codes are operational failures
          // (403/429/proxy, generic auth) and stay as logger.error.
          // 5xx (server overload, outages — submitTx already retries
          // 504 before bubbling) and non-Horizon errors (bad XDR,
          // network unreachable, SDK exceptions) also stay as
          // logger.error.
          //
          // result_codes lives on `error.response.data.extras.result_codes`
          // from the underlying Horizon SDK error, but the project's
          // narrow HorizonError type guard only exposes status. Pull
          // through the data optionally without widening the type guard.
          /* eslint-disable @typescript-eslint/no-explicit-any */
          /* eslint-disable @typescript-eslint/no-unsafe-member-access */
          const horizon4xxResultCodes =
            isHorizonError(error) &&
            error.response.status >= 400 &&
            error.response.status < 500
              ? (error as any).response.data?.extras?.result_codes
              : undefined;
          /* eslint-enable @typescript-eslint/no-unsafe-member-access */
          /* eslint-enable @typescript-eslint/no-explicit-any */

          // Volume telemetry's failure_category needs to distinguish "Horizon
          // answered with a verdict" from "we never got a definitive outcome"
          // (network/fetch exception, or a 5xx/408/429/403 that never reached
          // the transaction itself) — independent of whether that answer was a
          // 4xx result-codes payload. `isProtocolAnswer` checks the same
          // problem+json markers as `horizon4xxResultCodes` above but across
          // any status, not just 4xx.
          /* eslint-disable @typescript-eslint/no-explicit-any */
          /* eslint-disable @typescript-eslint/no-unsafe-member-access */
          const submitErrorHttpStatus = isHorizonError(error)
            ? error.response.status
            : null;
          const responseData = isHorizonError(error)
            ? (error as any).response.data
            : undefined;
          const submitErrorIsProtocolAnswer =
            !!responseData &&
            typeof responseData === "object" &&
            ("extras" in responseData ||
              "status" in responseData ||
              "title" in responseData);
          /* eslint-enable @typescript-eslint/no-unsafe-member-access */
          /* eslint-enable @typescript-eslint/no-explicit-any */

          if (horizon4xxResultCodes) {
            const horizonStatus = (error as { response: { status: number } })
              .response.status;
            logger.warn(
              "TransactionBuilderStore",
              `Network rejected transaction (HTTP ${horizonStatus})`,
              horizon4xxResultCodes,
            );
          } else {
            logger.error(
              "TransactionBuilderStore",
              "Failed to submit transaction",
              error,
            );
          }

          // Only set error state if this submit request is still current.
          // Prevents stale submit error from affecting newer transaction flows.
          if (get().requestId === currentRequestId) {
            set({
              error: errorMessage,
              isSubmitting: false,
              submitErrorResultCodes:
                (horizon4xxResultCodes as SubmitResultCodes | undefined) ??
                null,
            });
          }

          // As on the success path: returned per-attempt so a flow closed
          // mid-submit still classifies its own failure instead of falling back
          // to the reset store's "unknown" / "transport".
          return {
            hash: null,
            resultXdr: null,
            error: errorMessage,
            resultCodes:
              (horizon4xxResultCodes as SubmitResultCodes | undefined) ?? null,
            httpStatus: submitErrorHttpStatus,
            isProtocolAnswer: submitErrorIsProtocolAnswer,
          };
        }
      },

      resetTransaction: () => {
        set({
          ...initialState,
        });
      },
    };
  },
);
