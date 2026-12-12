import Blockaid from "@blockaid/client";
import { getDevWithdrawLiquidityMode } from "config/devWithdrawLiquidity";
import { logger } from "config/logger";
import { useTransactionBuilderStore } from "ducks/transactionBuilder";
import { getBlendContractErrorCode } from "helpers/blend";
import { isBlendWithdrawAuthMismatchMessage } from "helpers/blendWithdrawGuard";
import { isMainnet } from "helpers/networks";
import { useBlockaidTransaction } from "hooks/blockaid/useBlockaidTransaction";
import { useCallback, useState } from "react";
import { BuildBlendWithdrawParams } from "services/transactionService";

/**
 * The message of a withdrawal the signing guard refused. The guard's own text
 * names what it compared; nothing downstream needs more than "this wasn't
 * the transaction the app built".
 */
const UNEXPECTED_TRANSACTION = "unexpected_transaction";

export type SimulateWithdrawResult =
  | {
      ok: true;
      preparedXdr: string;
      /** Null when the scan failed, or off mainnet, where there is no scan. */
      scanResult: Blockaid.StellarTransactionScanResponse | null;
    }
  | {
      ok: false;
      /** The contract error in the failure, e.g. 1207, or null. */
      contractErrorCode: number | null;
      /** The builder store's error, or "unexpected_transaction" for the guard. */
      message: string | null;
    };

/**
 * Builds, simulates and scans a Blend withdrawal, as `useSimulateEarnDeposit`
 * does a deposit.
 *
 * The prepared XDR lands in the transactionBuilder duck, which is where the
 * submit step reads it from. A failure is returned with its contract error
 * code, which the Review tap's decision reads.
 *
 * The Blockaid scan has its own try/catch: an unavailable scan must never
 * fail the withdrawal. It resolves with `scanResult: null` instead: no
 * verdict, which means "unable to scan", never a clean result. Blockaid
 * scans mainnet only, so elsewhere the scan isn't asked for and nothing is
 * reported: `scanResult` is null, as for a failed scan.
 */
export const useSimulateEarnWithdraw = () => {
  const buildBlendWithdrawTransaction = useTransactionBuilderStore(
    (state) => state.buildBlendWithdrawTransaction,
  );
  const { scanTransaction } = useBlockaidTransaction();
  const [isSimulating, setIsSimulating] = useState(false);

  const simulate = useCallback(
    async (
      params: BuildBlendWithdrawParams,
    ): Promise<SimulateWithdrawResult> => {
      // The development-only switch: the pool's liquidity refusal, as the
      // chain words it, without building anything.
      if (getDevWithdrawLiquidityMode() === "refused_at_review") {
        return {
          ok: false,
          contractErrorCode: 1207,
          message: "HostError: Error(Contract, #1207)",
        };
      }

      setIsSimulating(true);

      try {
        const preparedXdr = await buildBlendWithdrawTransaction(params);

        if (!preparedXdr) {
          // The duck keeps the failure as text and has already logged it.
          const { error } = useTransactionBuilderStore.getState();
          if (isBlendWithdrawAuthMismatchMessage(error)) {
            return {
              ok: false,
              contractErrorCode: null,
              message: UNEXPECTED_TRANSACTION,
            };
          }
          return {
            ok: false,
            contractErrorCode: getBlendContractErrorCode(error),
            message: error,
          };
        }

        // Scanned on the prepared (assembled) transaction, the one the user
        // signs. The service casts the backend's data unchecked, so a missing
        // verdict can arrive as undefined.
        let scanResult: Blockaid.StellarTransactionScanResponse | null = null;
        if (isMainnet(params.network)) {
          try {
            scanResult =
              (await scanTransaction(preparedXdr, "internal")) ?? null;
          } catch (scanError) {
            logger.error(
              "useSimulateEarnWithdraw",
              "Transaction scan failed",
              scanError,
            );
          }
        }

        return { ok: true, preparedXdr, scanResult };
      } finally {
        setIsSimulating(false);
      }
    },
    [buildBlendWithdrawTransaction, scanTransaction],
  );

  return { simulate, isSimulating };
};
