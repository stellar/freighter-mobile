import {
  Asset as SdkToken,
  Contract,
  Memo,
  Operation,
  Transaction,
  TransactionBuilder,
  Address,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import { AxiosError } from "axios";
import { BigNumber } from "bignumber.js";
import {
  DEFAULT_DECIMALS,
  MINIMUM_CREATE_ACCOUNT_XLM,
  NETWORKS,
  NetworkDetails,
  mapNetworkToNetworkDetails,
} from "config/constants";
import { logger } from "config/logger";
import { PricedBalance } from "config/types";
import {
  isNativeBalance,
  isNativeToken,
  getNativeContractId,
} from "helpers/assetIdentity";
import { isLiquidityPool } from "helpers/balances";
import {
  BlendRequestType,
  buildBlendRequestScVal,
  buildBlendSubmitOp,
  getBlendWithdrawRequests,
} from "helpers/blend";
import { assertBlendWithdrawAuth } from "helpers/blendWithdrawGuard";
import { getBalanceInWholeUnits, xlmToStroop } from "helpers/formatAmount";
import {
  determineMuxedDestination,
  checkContractMuxedSupport,
} from "helpers/muxedAddress";
import {
  getMuxedContractBaseId,
  isContractDestination,
  isMuxedContract,
} from "helpers/muxedContract";
import { addInstructionMargin } from "helpers/soroban";
import {
  isValidStellarAddress,
  isSameAccount,
  getBaseAccount,
  isMuxedAccount,
} from "helpers/stellar";
import { t } from "i18next";
import { analytics } from "services/analytics";
import { SimulationTransactionType } from "services/analytics/types";
import { isApiError } from "services/apiFactory";
import { simulateTokenTransfer, simulateTransaction } from "services/backend";
import { stellarSdkServer } from "services/stellar";

export interface BuildPaymentTransactionParams {
  tokenAmount: string;
  selectedBalance?: PricedBalance;
  recipientAddress?: string;
  transactionMemo?: string;
  transactionMemoType?: string;
  transactionFee?: string;
  transactionTimeout?: number;
  network?: NETWORKS;
  senderAddress?: string;
}

export interface BuildSendCollectibleParams {
  collectionAddress: string;
  recipientAddress: string;
  transactionMemo?: string;
  transactionFee?: string;
  transactionTimeout?: number;
  tokenId: number;
  network?: NETWORKS;
  senderAddress?: string;
}

interface IValidateTransactionParams {
  senderAddress: string;
  balance: PricedBalance;
  amount: string;
  destination: string;
  fee: string;
  timeout: number;
  skipAmountValidation?: boolean;
}

/**
 * Validates all transaction parameters
 * Returns an error message if any validation fails
 */
export const validateTransactionParams = (
  params: IValidateTransactionParams,
): string | null => {
  const { senderAddress, balance, amount, destination, fee, timeout } = params;
  // Validate amount is positive (skipped for Soroban fee estimation with amount 0)
  if (!params.skipAmountValidation && Number(amount) <= 0) {
    return t("transaction.errors.amountRequired");
  }

  // Validate fee is positive
  if (Number(fee) <= 0) {
    return t("transaction.errors.feeRequired");
  }

  // Validate timeout
  if (timeout <= 0) {
    return t("transaction.errors.timeoutRequired");
  }

  // Check if the recipient address is valid
  if (!isValidStellarAddress(destination)) {
    return t("transaction.errors.invalidRecipientAddress");
  }

  // Prevent sending to self
  if (isSameAccount(senderAddress, destination)) {
    return t("transaction.errors.cannotSendToSelf");
  }

  // Validate sufficient balance
  const transactionAmount = new BigNumber(amount);
  const balanceAmount = new BigNumber(balance.total);

  if (transactionAmount.isGreaterThan(balanceAmount)) {
    return t("transaction.errors.insufficientBalance");
  }

  return null;
};

/**
 * Validates swap transaction parameters
 * Returns an error message if any validation fails
 */
export const validateSwapTransactionParams = (params: {
  sourceBalance: PricedBalance;
  destinationBalance: PricedBalance;
  sourceAmount: string;
  destinationAmount: string;
  fee: string;
  timeout: number;
}): string | null => {
  const {
    sourceBalance,
    destinationBalance,
    sourceAmount,
    destinationAmount,
    fee,
    timeout,
  } = params;

  // Validate amount is positive
  if (Number(sourceAmount) <= 0) {
    return t("transaction.errors.amountRequired");
  }

  // Validate destination amount is positive
  if (Number(destinationAmount) <= 0) {
    return t("transaction.errors.destinationAmountRequired");
  }

  // Validate fee is positive
  if (Number(fee) <= 0) {
    return t("transaction.errors.feeRequired");
  }

  // Validate timeout
  if (timeout <= 0) {
    return t("transaction.errors.timeoutRequired");
  }

  // Validate sufficient balance
  const transactionAmount = new BigNumber(sourceAmount);
  const balanceAmount = getBalanceInWholeUnits(sourceBalance);

  if (transactionAmount.isGreaterThan(balanceAmount)) {
    return t("transaction.errors.insufficientBalanceForSwap");
  }

  // Validate different tokens
  if (sourceBalance.id === destinationBalance.id) {
    return t("transaction.errors.cannotSwapSameToken");
  }

  return null;
};

/**
 * Validates send collectible transaction parameters
 * Returns an error message if any validation fails
 */
export const validateSendCollectibleTransactionParams = (params: {
  fee: string;
  timeout: number;
}): string | null => {
  const { fee, timeout } = params;

  // Validate fee is positive
  if (Number(fee) <= 0) {
    return t("transaction.errors.feeRequired");
  }

  // Validate timeout
  if (timeout <= 0) {
    return t("transaction.errors.timeoutRequired");
  }

  return null;
};

/**
 * Gets the appropriate token for payment
 */
export const getTokenForPayment = (balance: PricedBalance): SdkToken => {
  if (isNativeBalance(balance)) {
    return SdkToken.native();
  }

  // For non-native tokens and non-liquidity pools
  if (!isLiquidityPool(balance) && "token" in balance && balance.token) {
    if (
      "type" in balance.token &&
      typeof balance.token.type === "string" &&
      !isNativeToken(balance.token) &&
      "code" in balance.token &&
      "issuer" in balance.token &&
      balance.token.issuer &&
      "key" in balance.token.issuer
    ) {
      return new SdkToken(balance.token.code, balance.token.issuer.key);
    }
  }

  throw new Error("Unsupported token type for payment");
};

/**
 * Returns the native token contract ID for a given network.
 * Derived from the network passphrase so it is correct on every network.
 */
export const getContractIdForNativeToken = (network: NETWORKS): string =>
  getNativeContractId(mapNetworkToNetworkDetails(network).networkPassphrase);

/**
 * Gets the Stellar Asset Contract (SAC) that moves a balance: the native SAC
 * for XLM, otherwise the classic asset's own SAC, which derives from its code,
 * its issuer and the network passphrase.
 *
 * The token contract is a property of the asset being sent, never of the
 * recipient.
 *
 * @param balance The native or classic balance being sent
 * @param network The network the SAC is derived for
 * @returns The SAC's contract ID (`C...`)
 * @throws Error if no SAC is derived for the balance. A balance with a
 * `contractId` is a custom token, which is sent through its own contract
 * (even when that contract is itself a SAC), and a liquidity pool share is
 * not an asset that can be sent.
 */
export const getSacContractIdForBalance = (
  balance: PricedBalance,
  network: NETWORKS,
): string => {
  if ("contractId" in balance && balance.contractId) {
    throw new Error(
      "A custom token is sent through its own contract, not a derived Stellar Asset Contract",
    );
  }

  const token = getTokenForPayment(balance);

  return token.isNative()
    ? getContractIdForNativeToken(network)
    : token.contractId(mapNetworkToNetworkDetails(network).networkPassphrase);
};

interface IBuildSorobanTransferOperation {
  sourceAccount: string;
  destinationAddress: string;
  amount: string;
  contractId: string; // Contract ID for the token (custom token contractId or native token contractId)
  transactionBuilder: TransactionBuilder;
  memo?: string; // Optional memo for creating muxed address
  contractSupportsMuxed?: boolean; // Whether contract supports muxed addresses
}

/**
 * Builds a Soroban token transfer operation for sending to contract addresses
 * Supports muxed addresses (M... format) for CAP-0067 memo support
 *
 * @param params Transfer operation parameters
 * @returns Final destination address (may be muxed if memo was provided and contract supports it)
 * @note transactionBuilder is mutated in place, so it doesn't need to be returned
 */
const buildSorobanTransferOperation = (
  params: IBuildSorobanTransferOperation,
): string => {
  const {
    sourceAccount,
    destinationAddress,
    amount,
    contractId,
    transactionBuilder,
    memo,
    contractSupportsMuxed = false,
  } = params;

  try {
    const contract = new Contract(contractId);

    // Determine final destination at the very last step - right before building the operation
    const finalDestination = determineMuxedDestination({
      recipientAddress: destinationAddress,
      transactionMemo: memo,
      contractSupportsMuxed,
    });

    const transaction = contract.call(
      "transfer",
      new Address(sourceAccount).toScVal(),
      new Address(finalDestination).toScVal(),
      nativeToScVal(amount, { type: "i128" }),
    );

    // transactionBuilder is mutated in place
    transactionBuilder.addOperation(transaction);

    return finalDestination;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    throw new Error(
      `Error building Soroban transfer operation: ${errorMessage}`,
    );
  }
};

interface BuildPaymentTransactionResult {
  tx: Transaction;
  xdr: string;
  contractId?: string;
  finalDestination?: string;
  amountInBaseUnits?: string;
}

/**
 * Builds the transaction that sends a token, down one of two paths.
 *
 * - Classic: native XLM or a classic asset sent to a `G...` or `M...` becomes
 *   an `Operation.payment`, or an `Operation.createAccount` when XLM funds an
 *   account that does not exist yet (the destination is loaded to find out).
 * - SAC transfer (Soroban): a custom token, or any contract destination
 *   (`C...` or muxed contract `W...`), becomes a `transfer(from, to, amount)`
 *   call on the token's contract: a custom token's own contract, otherwise the
 *   asset's Stellar Asset Contract (see `getSacContractIdForBalance`). Only the
 *   sender's account is loaded. It carries no transaction memo: when the token
 *   contract supports muxed addresses, a memo for a `G...` becomes the id of
 *   an `M...` destination instead. A memo or an `M...` the transfer can't
 *   carry is refused (see `determineMuxedDestination`).
 *
 * A `W...` always takes the SAC transfer, and is sent to exactly as given. It
 * is never re-encoded, stripped to its `C...` or rebuilt as an `M...`, and it
 * never reaches `Operation.payment`. Its mux id is already in the address, so
 * it takes no memo. Three refusals, each thrown with the message for the i18n
 * key shown:
 * - a custom token (a balance with a `contractId`):
 *   `transaction.errors.muxedContractNotSupported`, before any network call.
 * - a non-empty memo:
 *   `transactionSettings.memoInfo.memoDisabledForTransaction`, before any
 *   network call. The memo is disabled for a `W...` upstream (see
 *   `getMemoDisabledState`), so this is the fail-closed backstop that stops a
 *   memo from being dropped silently.
 * - a `W...` whose base `C...` is the token contract:
 *   `transaction.errors.recipientIsTokenContract`, the refusal a `C...` that is
 *   the token contract already gets.
 *
 * @param params The amount, the balance and the recipient, the memo, fee and
 * timeout, and the network and sender
 * @returns The transaction, its XDR and the final destination, on both paths.
 * A SAC transfer also returns the token contract and the amount in base
 * units, which the caller simulates it with.
 * @throws Error `Failed to build payment transaction: ...` when a parameter is
 * missing or invalid, a refusal above applies, or building fails
 */
export const buildPaymentTransaction = async (
  params: BuildPaymentTransactionParams,
): Promise<BuildPaymentTransactionResult> => {
  const {
    tokenAmount: amount,
    selectedBalance,
    recipientAddress,
    transactionMemo: memo,
    transactionMemoType: memoType,
    transactionFee,
    transactionTimeout,
    network,
    senderAddress,
  } = params;
  try {
    if (
      !senderAddress ||
      !network ||
      !selectedBalance ||
      !recipientAddress ||
      !transactionFee ||
      !transactionTimeout
    ) {
      throw new Error("Missing required parameters for building transaction");
    }

    // Soroban fee estimation can use amount 0 — resource fees are
    // independent of the transfer amount. Skip only the amount check;
    // all other validations (fee, timeout, address, balance) still run.
    const isSorobanTransfer =
      (selectedBalance &&
        "contractId" in selectedBalance &&
        Boolean(selectedBalance.contractId)) ||
      isContractDestination(recipientAddress);

    const validationError = validateTransactionParams({
      senderAddress,
      balance: selectedBalance,
      amount,
      destination: recipientAddress,
      fee: transactionFee,
      timeout: transactionTimeout,
      skipAmountValidation: isSorobanTransfer && Number(amount) === 0,
    });

    if (validationError) {
      throw new Error(validationError);
    }

    const isCustomToken =
      selectedBalance &&
      "contractId" in selectedBalance &&
      selectedBalance.contractId;
    const isRecipientMuxedContract = isMuxedContract(recipientAddress);

    // A muxed contract (W...) is only ever sent through an asset's SAC, so a
    // custom token's own contract is refused. Both guards below run before any
    // network call, and in this order.
    if (isRecipientMuxedContract && isCustomToken) {
      throw new Error(t("transaction.errors.muxedContractNotSupported"));
    }

    // Fail closed on a memo: the W already carries its mux id and
    // determineMuxedDestination ignores the memo for it, so a memo that got
    // this far would be dropped without a word. The memo is disabled for a W
    // upstream (see getMemoDisabledState); this only fires if one slips through.
    if (isRecipientMuxedContract && memo) {
      throw new Error(
        t("transactionSettings.memoInfo.memoDisabledForTransaction"),
      );
    }

    const networkDetails = mapNetworkToNetworkDetails(network);
    const server = stellarSdkServer(networkDetails.networkUrl);
    const sourceAccount = await server.loadAccount(senderAddress);
    const fee = xlmToStroop(transactionFee).toString();

    const transactionBuilder = new TransactionBuilder(sourceAccount, {
      fee,
      timebounds: await server.fetchTimebounds(transactionTimeout),
      networkPassphrase: networkDetails.networkPassphrase,
    });

    const isToContractAddress = isContractDestination(recipientAddress);
    const shouldUseSorobanTransfer = isToContractAddress || isCustomToken;
    const isRecipientMuxed = isMuxedAccount(recipientAddress);
    // Don't add memo for M addresses (memo is encoded in the address)
    // For normal transactions (non-Soroban), only add memo if recipient is not M address
    // For Soroban transactions, memo handling is done in buildSorobanTransferOperation
    if (memo && !shouldUseSorobanTransfer && !isRecipientMuxed) {
      // Honour the memo type returned by the federation server so that exchange
      // destinations that require memo_type:"id" receive the correct Stellar memo.
      if (memoType === "id") {
        // Memo.id validates numeric range (0..2^64-1); throw on invalid value so
        // the send is aborted rather than silently downgraded to a text memo.
        // A silent downgrade would cause exchange deposits to arrive at the omnibus
        // address without being credited to the user's sub-account.
        if (!/^\d+$/.test(memo)) {
          throw new Error(t("transaction.errors.invalidFederationMemo"));
        }
        try {
          transactionBuilder.addMemo(Memo.id(memo));
        } catch {
          throw new Error(t("transaction.errors.invalidFederationMemo"));
        }
      } else if (memoType === "hash") {
        try {
          const hashBytes = Buffer.from(memo, "base64");
          if (hashBytes.length !== 32) {
            throw new Error(t("transaction.errors.invalidFederationMemo"));
          }
          transactionBuilder.addMemo(Memo.hash(hashBytes));
        } catch (error) {
          throw error instanceof Error
            ? error
            : new Error(t("transaction.errors.invalidFederationMemo"));
        }
      } else {
        transactionBuilder.addMemo(Memo.text(memo));
      }
    }

    if (shouldUseSorobanTransfer) {
      let contractId: string;

      if (isCustomToken) {
        contractId = selectedBalance.contractId;
      } else {
        // The token contract is a property of the ASSET being sent, never of
        // the recipient. For a classic asset that contract is its Stellar
        // Asset Contract, whose address derives deterministically from
        // (code, issuer, network passphrase). Using the recipient here would
        // invoke an arbitrary contract chosen by the destination address and
        // move whichever asset that contract governs, not the selected one.
        contractId = getSacContractIdForBalance(selectedBalance, network);
      }

      // Defence in depth against the above being wired wrongly again: a token
      // transferred to its own token contract is credited to the contract's
      // own address, where nothing can ever spend it again — the SAC only
      // moves a balance on `from.require_auth()` and never authorizes on
      // behalf of itself. Refuse rather than build an irreversible burn.
      // A W is credited to its base C, so that is the contract to compare.
      const recipientContract = isRecipientMuxedContract
        ? getMuxedContractBaseId(recipientAddress)
        : recipientAddress;

      if (contractId === recipientContract) {
        throw new Error(t("transaction.errors.recipientIsTokenContract"));
      }

      const contractSupportsMuxed = await checkContractMuxedSupport({
        contractId,
        networkDetails,
      });

      // For custom tokens, use the token's decimals; for native tokens, use DEFAULT_DECIMALS
      // The amount parameter is in human-readable format (e.g., "1.33" for 1.33 tokens)
      // We need to convert it to base units by multiplying by 10^decimals
      let decimals: number;
      if (isCustomToken) {
        // For SorobanBalance, decimals is a required property
        const balanceDecimals =
          "decimals" in selectedBalance ? selectedBalance.decimals : undefined;

        if (
          typeof balanceDecimals === "number" &&
          !Number.isNaN(balanceDecimals) &&
          balanceDecimals >= 0
        ) {
          decimals = balanceDecimals;
        } else {
          // Track error and throw - decimals is required for custom tokens
          const errorMessage = t("transaction.errors.invalidDecimals");
          logger.error(
            "buildPaymentTransaction",
            errorMessage,
            new Error(errorMessage),
          );
          throw new Error(errorMessage);
        }
      } else {
        // For native tokens or non-custom tokens, use DEFAULT_DECIMALS
        decimals = DEFAULT_DECIMALS;
      }

      // Convert human-readable amount to base units
      // Example: 1.33 tokens with 6 decimals = 1.33 * 10^6 = 1,330,000 base units
      const amountInBaseUnits = BigNumber(amount)
        .shiftedBy(decimals)
        .toFixed(0);

      const finalDestination = buildSorobanTransferOperation({
        sourceAccount: senderAddress,
        destinationAddress: recipientAddress,
        amount: amountInBaseUnits,
        contractId,
        transactionBuilder,
        memo,
        contractSupportsMuxed,
      });

      const transaction = transactionBuilder.build();
      const transactionXDR = transaction.toXdr();

      return {
        tx: transaction,
        xdr: transactionXDR,
        contractId,
        finalDestination,
        amountInBaseUnits,
      };
    }

    const token = getTokenForPayment(selectedBalance);
    const paymentDestination = recipientAddress;

    const baseAccount = getBaseAccount(recipientAddress)!;

    if (token.isNative()) {
      try {
        await server.loadAccount(baseAccount);
      } catch (e) {
        const error = e as AxiosError;

        if (error.response && error.response.status === 404) {
          // If destination is unfunded and amount < 1 XLM, let the transaction proceed
          // so Blockaid can flag it as expected-to-fail during review instead of failing early.
          if (BigNumber(amount).isLessThan(MINIMUM_CREATE_ACCOUNT_XLM)) {
            // Skip createAccount and fall through to add a standard payment operation below.
          } else {
            transactionBuilder.addOperation(
              Operation.createAccount({
                destination: baseAccount,
                startingBalance: amount,
              }),
            );

            const transaction = transactionBuilder.build();

            return {
              tx: transaction,
              xdr: transaction.toXdr(),
              finalDestination: recipientAddress,
            };
          }
        } else {
          throw error;
        }
      }
    }

    // If account is funded or asset is not XLM, use standard payment
    transactionBuilder.addOperation(
      Operation.payment({
        destination: paymentDestination,
        asset: token,
        amount,
      }),
    );

    const transaction = transactionBuilder.build();

    return {
      tx: transaction,
      xdr: transaction.toXdr(),
      finalDestination: recipientAddress,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    throw new Error(`Failed to build payment transaction: ${errorMessage}`);
  }
};

interface BuildSendCollectibleTransactionResult {
  tx: Transaction;
  xdr: string;
  finalDestination?: string;
}

/**
 * Builds a collectible transfer transaction: a `transfer(from, to, token_id)`
 * call on the collection contract. See `determineMuxedDestination` for how a
 * memo folds into the destination, and when a memo or an `M...` recipient is
 * refused.
 *
 * A muxed contract (`W...`) recipient is refused with
 * `transaction.errors.muxedContractNotSupported`, before any network call: no
 * account is loaded and no contract spec is looked up.
 *
 * @param params The collection, token id and recipient, the memo, fee and
 * timeout, and the network and sender
 * @returns The transaction, its XDR and the final destination
 * @throws Error `Failed to build send collectible transaction: ...` when a
 * parameter is missing or invalid, the recipient is a `W...`, the recipient or
 * memo can't be carried, or building fails
 */
export const buildSendCollectibleTransaction = async (
  params: BuildSendCollectibleParams,
): Promise<BuildSendCollectibleTransactionResult> => {
  const {
    collectionAddress,
    transactionFee,
    transactionTimeout,
    tokenId,
    network,
    recipientAddress,
    senderAddress,
    transactionMemo,
  } = params;

  try {
    if (!senderAddress || !network || !transactionFee || !transactionTimeout) {
      throw new Error("Missing required parameters for building transaction");
    }

    const validationError = validateSendCollectibleTransactionParams({
      fee: transactionFee,
      timeout: transactionTimeout,
    });

    if (validationError) {
      throw new Error(validationError);
    }

    // A muxed contract (W...) is not a collectible destination. Refuse it
    // before the first network call.
    if (isMuxedContract(recipientAddress)) {
      throw new Error(t("transaction.errors.muxedContractNotSupported"));
    }

    const networkDetails = mapNetworkToNetworkDetails(network);
    const server = stellarSdkServer(networkDetails.networkUrl);
    const sourceAccount = await server.loadAccount(senderAddress);
    const fee = xlmToStroop(transactionFee).toString();
    const contract = new Contract(collectionAddress);

    const txBuilder = new TransactionBuilder(sourceAccount, {
      fee,
      timebounds: await server.fetchTimebounds(transactionTimeout),
      networkPassphrase: networkDetails.networkPassphrase,
    });

    const contractSupportsMuxed = await checkContractMuxedSupport({
      contractId: collectionAddress,
      networkDetails,
    });

    const finalDestination = determineMuxedDestination({
      recipientAddress,
      transactionMemo,
      contractSupportsMuxed,
    });

    const transferParams = [
      new Address(senderAddress).toScVal(), // from
      new Address(finalDestination).toScVal(), // to
      xdr.ScVal.scvU32(tokenId), // token_id
    ];

    txBuilder.addOperation(contract.call("transfer", ...transferParams));

    const transaction = txBuilder.build();

    return {
      tx: transaction,
      xdr: transaction.toXdr(),
      finalDestination,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    throw new Error(
      `Failed to build send collectible transaction: ${errorMessage}`,
    );
  }
};

interface SimulateContractTransferParams {
  transaction: Transaction;
  networkDetails: NetworkDetails;
  memo: string;
  fee?: string;
  params: {
    publicKey: string;
    destination: string;
    amount: string;
  };
  contractAddress: string;
}

export const simulateContractTransfer = async ({
  transaction,
  networkDetails,
  memo,
  fee,
  params,
  contractAddress,
}: SimulateContractTransferParams) => {
  if (!transaction.source) {
    throw new Error("Transaction source is not defined");
  }

  if (!networkDetails.sorobanRpcUrl) {
    throw new Error("Soroban RPC URL is not defined for this network");
  }

  try {
    // Follow the extension pattern: use /simulate-token-transfer which
    // builds and simulates the transaction on the backend.
    const result = await simulateTokenTransfer({
      address: contractAddress,
      pub_key: transaction.source,
      memo, // This may be redundant if destination is muxed, but kept for compatibility
      fee: fee ? xlmToStroop(fee).toString() : undefined,
      params,
      network_url: networkDetails.sorobanRpcUrl,
      network_passphrase: networkDetails.networkPassphrase,
    });

    // Use the preparedTransaction XDR directly from the backend
    // The backend builds, simulates, and prepares the transaction
    return {
      preparedTransaction: result.preparedTransaction,
      minResourceFee: result.simulationResponse?.minResourceFee,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    analytics.trackSimulationError(
      errorMessage,
      SimulationTransactionType.ContractTransfer,
    );

    throw error;
  }
};

interface SimulateCollectibleTransferParams {
  transactionXdr: string;
  networkDetails: NetworkDetails;
  analyticsCategory?: SimulationTransactionType;
}

export const simulateCollectibleTransfer = async ({
  transactionXdr,
  networkDetails,
  analyticsCategory = SimulationTransactionType.CollectibleTransfer,
}: SimulateCollectibleTransferParams) => {
  if (!networkDetails.sorobanRpcUrl) {
    throw new Error("Soroban RPC URL is not defined for this network");
  }

  try {
    const result = await simulateTransaction({
      xdr: transactionXdr,
      network_url: networkDetails.sorobanRpcUrl,
      network_passphrase: networkDetails.networkPassphrase,
    });

    return {
      preparedTransaction: result.preparedTransaction,
      minResourceFee: result.simulationResponse?.minResourceFee,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    analytics.trackSimulationError(errorMessage, analyticsCategory);
    throw error;
  }
};

interface BuildBlendDepositParams {
  senderAddress: string;
  /**
   * The pool to deposit into: the one the flow chose and shows on Review,
   * never re-derived here, so the transaction can't fund a pool other than
   * the one the user was shown.
   */
  poolId: string;
  /** The reserve's asset contract address (a SAC for every current reserve). */
  assetId: string;
  /** Human-readable amount, e.g. "500.00". */
  amount: string;
  decimals: number;
  network: NETWORKS;
  /** Inclusion fee in XLM; the resource fee is added by the prepared tx. */
  transactionFee: string;
  transactionTimeout: number;
}

interface BuildBlendDepositTransactionResult {
  xdr: string;
  preparedXdr: string;
  /**
   * Resource fee in stroops that `preparedXdr` declares, margin included: the
   * fee the user signs for, never the simulation's own `minResourceFee`.
   */
  minResourceFee: string;
}

/**
 * The reason the v1 backend's `/simulate-tx` gave for rejecting a
 * simulation, or null when the error carries no body to read.
 *
 * The backend replies 400 with plain text: `Error: <name> - <message>`, then
 * the stack on the following lines. When the simulation itself failed (a
 * frozen pool, a supply cap, a stale oracle), the message is the SDK's
 * `simulation incorrect: <simulation JSON>`, whose `error` field opens with
 * the host error, e.g. "HostError: Error(Contract, #1206)", followed by the
 * event log. Only that first line is kept.
 */
const getSimulateTxFailureReason = (error: unknown): string | null => {
  if (!isApiError(error) || typeof error.data !== "string") {
    return null;
  }

  // JSON escapes its newlines, so the first real one starts the stack.
  const [firstLine] = error.data.split("\n");
  const message = firstLine.replace(/^Error: \w+ - /, "").trim();

  const SIMULATION_PREFIX = "simulation incorrect: ";
  if (message.startsWith(SIMULATION_PREFIX)) {
    try {
      const simulation: unknown = JSON.parse(
        message.slice(SIMULATION_PREFIX.length),
      );
      const simulationError =
        simulation && typeof simulation === "object" && "error" in simulation
          ? simulation.error
          : undefined;
      if (typeof simulationError === "string" && simulationError.trim()) {
        return simulationError.split("\n")[0].trim();
      }
    } catch {
      // Not JSON after all: fall through to the message itself.
    }
  }

  return message || null;
};

interface BuildBlendSubmitParams {
  senderAddress: string;
  poolId: string;
  /** Names the transaction in the "no prepared transaction" error. */
  label: "deposit" | "withdrawal";
  requests: {
    requestType: BlendRequestType;
    assetId: string;
    /** Base-10 string in the asset's smallest unit. */
    amount: string;
  }[];
  network: NETWORKS;
  transactionFee: string;
  transactionTimeout: number;
}

/**
 * Builds and simulates a Blend `pool.submit` with the given requests.
 *
 * Returns the built XDR, and the prepared (assembled) XDR ready to sign with
 * `INSTRUCTION_MARGIN_PERCENT` added to its instructions and resource fee
 * (`addInstructionMargin`). `minResourceFee` is the resource fee that XDR
 * declares, so the fee breakdown and the fee checks use what gets signed.
 *
 * The account is loaded from Horizon rather than soroban-rpc: the app does not
 * call Soroban RPC directly, which is why simulation goes through the v1
 * backend's `/simulate-tx` proxy.
 */
const buildBlendSubmitTransaction = async ({
  senderAddress,
  poolId,
  label,
  requests,
  network,
  transactionFee,
  transactionTimeout,
}: BuildBlendSubmitParams): Promise<BuildBlendDepositTransactionResult> => {
  const networkDetails = mapNetworkToNetworkDetails(network);

  if (!poolId) {
    throw new Error("Earn is not supported on this network");
  }

  // Simulation goes through the Soroban RPC endpoint, matching the other two
  // simulateTransaction callers in this file (simulateContractTransfer,
  // simulateCollectibleTransfer) — the Horizon URL used for loadAccount below
  // is not the right URL for the RPC proxy.
  if (!networkDetails.sorobanRpcUrl) {
    throw new Error("Soroban RPC URL is not defined for this network");
  }

  const server = stellarSdkServer(networkDetails.networkUrl);
  const sourceAccount = await server.loadAccount(senderAddress);

  const builtTx = new TransactionBuilder(sourceAccount, {
    // Inclusion fee only — the prepared transaction carries the resource fee
    // once simulation reports it.
    fee: xlmToStroop(transactionFee).toString(),
    // A finite expiry, so a transaction priced against a live APY expires
    // rather than sitting signable. Taken from the server's clock, as the
    // other builders do, so a phone whose clock is off can't skew it.
    timebounds: await server.fetchTimebounds(transactionTimeout),
    networkPassphrase: networkDetails.networkPassphrase,
  })
    .addOperation(
      buildBlendSubmitOp({
        poolId,
        publicKey: senderAddress,
        requests: requests.map((request) => buildBlendRequestScVal(request)),
      }),
    )
    .build();

  let simulation;
  try {
    simulation = await simulateTransaction({
      xdr: builtTx.toXdr(),
      network_url: networkDetails.sorobanRpcUrl,
      network_passphrase: networkDetails.networkPassphrase,
    });
  } catch (error) {
    // Without this the user saw only axios's "Request failed with status
    // code 400", never why the pool refused the request.
    const reason = getSimulateTxFailureReason(error);
    if (reason) {
      throw new Error(reason);
    }
    throw error;
  }

  if (!simulation?.preparedTransaction) {
    // simulateTransaction throws on HTTP failure (it's an axios call), so
    // this only guards a 200 response that lacks preparedTransaction.
    // There is no `error` field on SimulateTransactionResponse to surface.
    throw new Error(`Failed to simulate the Blend ${label}`);
  }

  const margined = addInstructionMargin(
    simulation.preparedTransaction,
    networkDetails.networkPassphrase,
  );

  return {
    xdr: builtTx.toXdr(),
    preparedXdr: margined.xdr,
    minResourceFee: margined.resourceFee,
  };
};

/**
 * Builds and simulates a Blend deposit — `pool.submit` with one
 * SupplyCollateral request.
 */
export const buildBlendDepositTransaction = async ({
  senderAddress,
  poolId,
  assetId,
  amount,
  decimals,
  network,
  transactionFee,
  transactionTimeout,
}: BuildBlendDepositParams): Promise<BuildBlendDepositTransactionResult> =>
  buildBlendSubmitTransaction({
    senderAddress,
    poolId,
    label: "deposit",
    requests: [
      {
        requestType: BlendRequestType.SupplyCollateral,
        assetId,
        // Blend takes the amount in the asset's smallest unit. toFixed(0)
        // because an i128 cannot carry a fraction, and exponential notation
        // would not parse.
        amount: new BigNumber(amount).multipliedBy(10 ** decimals).toFixed(0),
      },
    ],
    network,
    transactionFee,
    transactionTimeout,
  });

export type BuildBlendWithdrawParams = {
  senderAddress: string;
  /** The pool the flow chose and shows on Review. */
  poolId: string;
  assetId: string;
  /** Raw token units, as in `getBlendWithdrawRequests`. */
  amountRaw: bigint;
  totalRaw: bigint;
  collateralRaw: bigint;
  plainRaw: bigint;
  network: NETWORKS;
  transactionFee: string;
  transactionTimeout: number;
};

/**
 * Builds and simulates a Blend withdrawal — `pool.submit` with the requests
 * `getBlendWithdrawRequests` derives — then checks the prepared transaction
 * authorizes nothing but that call. A failed simulation rejects with the host
 * error's first line, so `getBlendContractErrorCode` can read it.
 */
export const buildBlendWithdrawTransaction = async ({
  senderAddress,
  poolId,
  assetId,
  amountRaw,
  totalRaw,
  collateralRaw,
  plainRaw,
  network,
  transactionFee,
  transactionTimeout,
}: BuildBlendWithdrawParams): Promise<BuildBlendDepositTransactionResult> => {
  const requests = getBlendWithdrawRequests({
    amountRaw,
    totalRaw,
    collateralRaw,
    plainRaw,
  });

  const built = await buildBlendSubmitTransaction({
    senderAddress,
    poolId,
    label: "withdrawal",
    requests: requests.map((request) => ({
      requestType: request.requestType,
      assetId,
      amount: request.amount.toString(),
    })),
    network,
    transactionFee,
    transactionTimeout,
  });

  assertBlendWithdrawAuth({
    builtXdr: built.xdr,
    preparedXdr: built.preparedXdr,
    networkPassphrase: mapNetworkToNetworkDetails(network).networkPassphrase,
    poolId,
    publicKey: senderAddress,
  });

  return built;
};
