import { AnalyticsEvent } from "config/analyticsConfig";
import {
  DEFAULT_DECIMALS,
  NETWORKS,
  STORAGE_KEYS,
  VISUAL_DELAY_MS,
} from "config/constants";
import { logger } from "config/logger";
import {
  TokenTypeWithCustomToken,
  CustomToken,
  CustomTokenStorage,
  FormattedSearchTokenRecord,
} from "config/types";
import { ActiveAccount } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { formatTokenIdentifier } from "helpers/balances";
import useAppTranslation from "hooks/useAppTranslation";
import { isWalletUnlocked } from "hooks/useGetActiveAccount";
import { ToastOptions, useToast } from "providers/ToastProvider";
import { useState } from "react";
import { analytics } from "services/analytics";
import {
  buildChangeTrustTx,
  isHorizonError,
  signTransaction,
  submitTx,
} from "services/stellar";
import { dataStorage } from "services/storage/storageFactory";

const WALLET_LOCKED_ERROR = "Wallet is locked";

// Extract the Horizon CHANGE_TRUST operation result codes (op_low_reserve,
// op_no_trust, op_invalid_limit, ...) from a thrown error, if present.
const opResultCodesOf = (error: unknown): string[] | undefined =>
  isHorizonError(error)
    ? (
        error as {
          response?: {
            data?: { extras?: { result_codes?: { operations?: string[] } } };
          };
        }
      ).response?.data?.extras?.result_codes?.operations
    : undefined;

// asset.operation_failed.reason_code = the first machine-readable op result
// code, or "unknown". Deliberately bounded (NOT the free-text error message) so
// it buckets with the extension's `opCodes[0] || "unknown"` on a shared
// failure dashboard, matching the discipline already applied to
// payment.failed/swap.failed.
const operationFailedReasonCode = (error: unknown): string =>
  opResultCodesOf(error)?.[0] ?? "unknown";

interface UseManageTokensProps {
  network: NETWORKS;
  account: ActiveAccount | null;
  onSuccess?: () => void;
}

interface UseManageTokensReturn {
  addToken: (token: AddTokenParams, onComplete?: () => void) => Promise<void>;
  removeToken: (input: RemoveTokenParams) => Promise<void>;
  isAddingToken: boolean;
  isRemovingToken: boolean;
}

export interface RemoveTokenParams {
  tokenId?: string;
  tokenRecord?: FormattedSearchTokenRecord;
  tokenType?: TokenTypeWithCustomToken;
}

export interface AddTokenParams {
  issuer: string;
  name?: string;
  decimals?: number;
  tokenCode: string;
  tokenType?: TokenTypeWithCustomToken;
  /**
   * A trustline's fee in XLM, for a caller that showed it to the user; the
   * build reads the network's recommended fee without one.
   */
  fee?: string;
}

/**
 * Helper to get CustomTokenStorage from storage
 * @returns The current custom token storage, or an empty object if none exists
 */
const getCustomTokenStorage = async (): Promise<CustomTokenStorage> => {
  const storageData = await dataStorage.getItem(STORAGE_KEYS.CUSTOM_TOKEN_LIST);
  if (!storageData) {
    return {};
  }

  try {
    return JSON.parse(storageData) as CustomTokenStorage;
  } catch (e) {
    logger.error(
      "getCustomTokenStorage",
      "Error parsing custom token storage",
      e,
    );

    return {};
  }
};

/**
 * Helper to save CustomTokenStorage to storage
 * @param storage The updated storage to save
 */
const saveCustomTokenStorage = async (
  storage: CustomTokenStorage,
): Promise<void> => {
  await dataStorage.setItem(
    STORAGE_KEYS.CUSTOM_TOKEN_LIST,
    JSON.stringify(storage),
  );
};

export const useManageTokens = ({
  network,
  account,
  onSuccess,
}: UseManageTokensProps): UseManageTokensReturn => {
  const { t } = useAppTranslation();
  const { showToast } = useToast();
  const [isAddingToken, setIsAddingToken] = useState(false);
  const [isRemovingToken, setIsRemovingToken] = useState(false);

  /**
   * Drops a token identifier from the hidden list when it is there. Best
   * effort: unhideToken logs a storage failure, and callers already finished
   * the operation this cleans up after.
   */
  const clearHiddenFlag = async (tokenIdentifier: string) => {
    const { hiddenTokenIds, unhideToken } = useBalancesStore.getState();

    if (!account || !hiddenTokenIds?.includes(tokenIdentifier)) {
      return;
    }

    await unhideToken({
      publicKey: account.publicKey,
      network,
      tokenId: tokenIdentifier,
    }).catch(() => undefined);
  };

  if (!account) {
    return {
      addToken: () => Promise.resolve(),
      removeToken: () => Promise.resolve(),
      isAddingToken: false,
      isRemovingToken: false,
    };
  }

  const { publicKey, privateKey } = account;

  const addToken = async (token: AddTokenParams, onComplete?: () => void) => {
    if (!token) {
      return;
    }

    setIsAddingToken(true);

    const { tokenCode, issuer } = token;

    let toastOptions: ToastOptions = {
      title: t("addTokenScreen.toastSuccess", {
        tokenCode,
      }),
      variant: "success",
    };

    try {
      if (token.tokenType === TokenTypeWithCustomToken.CUSTOM_TOKEN) {
        // Create new custom token entry
        const customToken: CustomToken = {
          contractId: token.issuer,
          symbol: token.tokenCode,
          name: token.name ?? token.tokenCode,
          decimals: token.decimals ?? DEFAULT_DECIMALS,
        };

        // Get current storage
        const storage = await getCustomTokenStorage();

        // Initialize nested structure if needed
        if (!storage[publicKey]) {
          storage[publicKey] = {};
        }

        if (!storage[publicKey][network]) {
          storage[publicKey][network] = [];
        }

        // Add the new token
        storage[publicKey][network].push(customToken);

        // Save back to storage
        await saveCustomTokenStorage(storage);

        // Add visual delay for custom token addition
        await new Promise((resolve) => {
          setTimeout(resolve, VISUAL_DELAY_MS);
        });
      } else {
        // Handle regular token trustline
        const addTokenTrustlineTx = await buildChangeTrustTx({
          tokenIdentifier: `${tokenCode}:${issuer}`,
          network,
          publicKey,
          fee: token.fee,
        });

        // Re-check auth after the async build: an auto-lock may have engaged
        // mid-await, and this path signs with a captured privateKey
        if (!isWalletUnlocked()) {
          throw new Error(WALLET_LOCKED_ERROR);
        }

        // A trustline change is a wallet-composed transaction, so it reports
        // its signing outcome like a send or a swap does. Signing can throw,
        // and the enclosing handler reports only the operation failure, so
        // catch here, report the signing fault, and rethrow.
        let signedTx;
        try {
          signedTx = signTransaction({
            tx: addTokenTrustlineTx,
            secretKey: privateKey,
            network,
          });
        } catch (signingError) {
          analytics.trackInternalSignedTransactionError(
            signingError instanceof Error
              ? signingError.message
              : String(signingError),
          );
          throw signingError;
        }

        analytics.trackInternalSignedTransaction();

        await submitTx({
          network,
          tx: signedTx,
        });
      }
      analytics.track(AnalyticsEvent.ADD_TOKEN_SUCCESS, {
        asset_code: tokenCode,
        asset_issuer: issuer,
      });

      // A token the user adds on purpose must show up. If it was hidden before
      // being removed (and the removal-time cleanup failed), clear the flag
      // now. The add already succeeded, so a failure here is logged by
      // unhideToken and otherwise ignored.
      await clearHiddenFlag(`${tokenCode}:${issuer}`);

      // Fire onSuccess only on a confirmed success. Delay slightly so the
      // bottom sheet finishes dismissing before any navigation runs.
      setTimeout(() => {
        onSuccess?.();
      }, 100);
    } catch (error) {
      analytics.track(AnalyticsEvent.TOKEN_MANAGEMENT_FAIL, {
        reason_code: operationFailedReasonCode(error),
        operation: "add",
        asset_code: tokenCode,
        asset_issuer: issuer,
      });

      logger.error(
        "useManageTokens.addToken",
        "Error adding token trustline",
        error,
      );

      toastOptions = {
        title: t("addTokenScreen.toastError", {
          tokenCode,
        }),
        variant: "error",
      };
    } finally {
      setIsAddingToken(false);
      showToast(toastOptions);

      // Execute onComplete callback if provided
      onComplete?.();
    }
  };

  const removeToken = async (input: RemoveTokenParams) => {
    const { tokenId, tokenRecord, tokenType } = input;

    let tokenCode: string;
    let tokenIssuer: string;
    let tokenIdentifier: string;

    if (tokenId) {
      const formattedToken = formatTokenIdentifier(tokenId);
      tokenCode = formattedToken.tokenCode;
      tokenIssuer = formattedToken.issuer;
      tokenIdentifier = tokenId;
    } else if (tokenRecord) {
      tokenCode = tokenRecord.tokenCode;
      tokenIssuer = tokenRecord.issuer;
      tokenIdentifier = `${tokenRecord.tokenCode}:${tokenRecord.issuer}`;
    } else {
      throw new Error("No token ID or token record provided");
    }

    setIsRemovingToken(true);

    let toastOptions: ToastOptions = {
      title: t("manageTokensScreen.removeTokenSuccess", {
        tokenCode,
      }),
      variant: "success",
    };

    try {
      if (tokenType === TokenTypeWithCustomToken.CUSTOM_TOKEN) {
        // Get current storage
        const storage = await getCustomTokenStorage();

        // No custom tokens stored for this account/network. Treat it as a
        // failure (not a silent no-op) so the user gets an error toast and
        // onSuccess is skipped — otherwise `finally` would show the default
        // success toast while nothing was removed.
        if (!storage[publicKey] || !storage[publicKey][network]) {
          throw new Error("No custom tokens found for this account");
        }

        // Filter out the token to remove
        const tokens = storage[publicKey][network];
        const updatedTokens = tokens.filter(
          (token) =>
            token.contractId !== tokenIssuer || token.symbol !== tokenCode,
        );

        if (updatedTokens.length === 0) {
          // If no tokens left for this network, clean up
          delete storage[publicKey][network];

          // If no networks left for this public key, clean up
          if (Object.keys(storage[publicKey]).length === 0) {
            delete storage[publicKey];
          }
        } else {
          // Update with filtered tokens
          storage[publicKey][network] = updatedTokens;
        }

        // Save back to storage
        await saveCustomTokenStorage(storage);

        // Add visual delay for custom token removal
        await new Promise((resolve) => {
          setTimeout(resolve, VISUAL_DELAY_MS);
        });
      } else {
        // Handle regular token trustline removal
        const removeTokenTrustlineTx = await buildChangeTrustTx({
          tokenIdentifier,
          network,
          publicKey,
          isRemove: true,
        });

        // Re-check auth after the async build: an auto-lock may have engaged
        // mid-await, and this path signs with a captured privateKey
        if (!isWalletUnlocked()) {
          throw new Error(WALLET_LOCKED_ERROR);
        }

        // A trustline change is a wallet-composed transaction, so it reports
        // its signing outcome like a send or a swap does. Signing can throw,
        // and the enclosing handler reports only the operation failure, so
        // catch here, report the signing fault, and rethrow.
        let signedTx;
        try {
          signedTx = signTransaction({
            tx: removeTokenTrustlineTx,
            secretKey: privateKey,
            network,
          });
        } catch (signingError) {
          analytics.trackInternalSignedTransactionError(
            signingError instanceof Error
              ? signingError.message
              : String(signingError),
          );
          throw signingError;
        }

        analytics.trackInternalSignedTransaction();

        await submitTx({
          network,
          tx: signedTx,
        });
      }
      analytics.track(AnalyticsEvent.REMOVE_TOKEN_SUCCESS, {
        asset_code: tokenCode,
        asset_issuer: tokenIssuer,
      });

      // A removed token should not linger in the hidden list. The removal
      // already succeeded, so a failure here is logged by unhideToken and
      // otherwise ignored; addToken clears the flag again on re-add, so a
      // failed cleanup cannot make the token come back hidden.
      await clearHiddenFlag(tokenIdentifier);

      // Fire onSuccess only on a confirmed success. Delay slightly so the
      // bottom sheet finishes dismissing before any navigation runs.
      setTimeout(() => {
        onSuccess?.();
      }, 100);
    } catch (error) {
      analytics.track(AnalyticsEvent.TOKEN_MANAGEMENT_FAIL, {
        reason_code: operationFailedReasonCode(error),
        operation: "remove",
        asset_code: tokenCode,
        asset_issuer: tokenIssuer,
      });

      // Additionally emit the granular trustline_remove.failed, mirroring
      // the extension. Derive reason_code from the CHANGE_TRUST op result codes
      // (op_low_reserve -> low_reserve; op_invalid_limit split by whether the
      // asset carries buying liabilities). Only fires for the trustline-specific
      // failures — wallet-locked/build/sign errors won't set a reason.
      const opResultCodes = opResultCodesOf(error);
      let trustlineReason: string | undefined;
      if (opResultCodes?.includes("op_low_reserve")) {
        trustlineReason = "low_reserve";
      } else if (opResultCodes?.includes("op_invalid_limit")) {
        const balance = useBalancesStore.getState().balances[tokenIdentifier];
        const buyingLiabilities =
          balance && "buyingLiabilities" in balance
            ? Number(balance.buyingLiabilities ?? 0)
            : 0;
        trustlineReason =
          buyingLiabilities > 0 ? "buying_liabilities" : "has_balance";
      }
      if (trustlineReason) {
        analytics.track(AnalyticsEvent.TRUSTLINE_REMOVE_FAILED, {
          reason_code: trustlineReason,
          asset_code: tokenCode,
          asset_issuer: tokenIssuer,
        });
      }

      logger.error(
        "useManageTokens.removeToken",
        "Error removing token",
        error,
      );

      toastOptions = {
        title: t("manageTokensScreen.removeTokenError", {
          tokenCode,
        }),
        variant: "error",
      };
    } finally {
      setIsRemovingToken(false);
      showToast(toastOptions);
    }
  };

  return {
    addToken,
    removeToken,
    isAddingToken,
    isRemovingToken,
  };
};
