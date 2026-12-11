import Blockaid from "@blockaid/client";
import { SimulateWithdrawResult } from "components/screens/EarnScreen/hooks/useSimulateEarnWithdraw";
import { BLEND_INVALID_UTIL_RATE, SAC_TRUSTLINE_MISSING } from "helpers/blend";
import { WithdrawLiquidityRead } from "helpers/blendLiquidity";

/**
 * How the pool refused a withdrawal's simulation, as the app words it: ask for
 * a smaller amount, ask to add the token, or the generic refusal.
 */
export type WithdrawRefusal =
  | "poolRefusedSmaller"
  | "poolRefused"
  | "addTrustline";

/**
 * The refusal a failed withdrawal simulation's contract error stands for: the
 * pool's liquidity refusal (#1207) asks for a smaller amount, a missing
 * trustline (#13) asks to add the token, and anything else, the signing
 * guard's refusal included, is the generic one.
 */
export const getWithdrawRefusal = (
  contractErrorCode: number | null,
): WithdrawRefusal => {
  switch (contractErrorCode) {
    case BLEND_INVALID_UTIL_RATE:
      return "poolRefusedSmaller";
    case SAC_TRUSTLINE_MISSING:
      return "addTrustline";
    default:
      return "poolRefused";
  }
};

/** What the "Review withdraw" tap leads to. */
export type WithdrawReviewDecision = (
  | {
      kind: "review";
      preparedXdr: string;
      scanResult: Blockaid.StellarTransactionScanResponse | null;
    }
  /**
   * Review in its warning state: the amount no longer fits, and the read
   * offers `availableRaw`.
   */
  | { kind: "warning"; availableRaw: bigint }
  | { kind: "error"; error: WithdrawRefusal }
) & {
  /** The failed simulation's message, else null. */
  simulationFailure: string | null;
};

/**
 * Decides what the "Review withdraw" tap opens. An amount fits a read while
 * the pool can pay it (`payableRaw`), even when that's more than the read
 * offers (`availableRaw`); the warning shows what the read offers.
 *
 * 1. Reads liquidity again: an amount that no longer fits opens Review in its
 *    warning state, with nothing built. An unknown read leaves it to the
 *    simulation.
 * 2. Otherwise builds and simulates: a success opens Review.
 * 3. The pool's liquidity refusal (#1207) means liquidity dropped in between:
 *    a fresh read the amount no longer fits opens the warning with that read;
 *    any other read asks for a smaller amount, since "Only 500 … is
 *    available" would mislead someone asking for 500.
 * 4. A missing trustline (#13) asks to add the token; anything else, the
 *    signing guard's refusal included, is the pool's generic refusal.
 *
 * `amountRaw` is the amount shown, in raw units. `readAvailable` is a
 * submit-stage read; the caller also keeps what it offers, unless that's
 * below `amountRaw` while the pool can still pay it: the caller's limit then
 * stays.
 */
export const decideWithdrawReview = async ({
  amountRaw,
  readAvailable,
  simulate,
}: {
  amountRaw: bigint;
  readAvailable: () => Promise<WithdrawLiquidityRead | null>;
  simulate: () => Promise<SimulateWithdrawResult>;
}): Promise<WithdrawReviewDecision> => {
  const liquidity = await readAvailable();
  if (liquidity !== null && liquidity.payableRaw < amountRaw) {
    return {
      kind: "warning",
      availableRaw: liquidity.availableRaw,
      simulationFailure: null,
    };
  }

  const simulation = await simulate();
  if (simulation.ok) {
    return {
      kind: "review",
      preparedXdr: simulation.preparedXdr,
      scanResult: simulation.scanResult,
      simulationFailure: null,
    };
  }

  const simulationFailure = simulation.message;
  const refusal = getWithdrawRefusal(simulation.contractErrorCode);
  if (refusal === "poolRefusedSmaller") {
    const fresh = await readAvailable();
    if (fresh !== null && fresh.payableRaw < amountRaw) {
      return {
        kind: "warning",
        availableRaw: fresh.availableRaw,
        simulationFailure,
      };
    }
  }
  return { kind: "error", error: refusal, simulationFailure };
};
