import BigNumber from "bignumber.js";
import { logger } from "config/logger";
import { PricedBalance } from "config/types";
import { calculateSpendableAmount } from "helpers/balances";

/**
 * Pure CTA state machine for the deposit amount screen. Precedence matters:
 * each guard short-circuits, so the label reflects the most specific blocker.
 */
export type EarnCtaLabelKey = "enter" | "insufficient" | "review";

export interface EarnCtaInputs {
  /** Spendable balance of the deposit asset, net of reserve and fee. */
  availableBalanceIsZero: boolean;
  amountIsZero: boolean;
  isAmountTooHigh: boolean;
}

export const getEarnCtaState = ({
  availableBalanceIsZero,
  amountIsZero,
  isAmountTooHigh,
}: EarnCtaInputs): { disabled: boolean; labelKey: EarnCtaLabelKey } => {
  // Nothing enterable is valid with zero spendable balance, so surface the
  // blocker directly rather than inviting an amount that cannot work.
  if (availableBalanceIsZero) {
    return { disabled: true, labelKey: "insufficient" };
  }
  if (amountIsZero) {
    return { disabled: true, labelKey: "enter" };
  }
  if (isAmountTooHigh) {
    return { disabled: true, labelKey: "insufficient" };
  }
  return { disabled: false, labelKey: "review" };
};

/**
 * Does the account lack the XLM to pay this transaction's fee?
 *
 * A Soroban invoke's fee is XLM-only and no trustline is involved, so this is
 * simply "spendable XLM < fee".
 *
 * Order this AFTER the CTA's insufficient-funds check: when the deposit asset
 * IS XLM, an unaffordable amount should read as insufficient funds on the
 * button, and this sheet should only fire for an otherwise-affordable amount
 * that leaves no fee headroom.
 */
export const needsXlmForFee = ({
  spendableXlm,
  fee,
}: {
  spendableXlm: string;
  fee: string;
}) => new BigNumber(spendableXlm).lt(new BigNumber(fee));

/**
 * How much XLM a deposit is short of its network fee, or "0" if it fits.
 *
 * A Blend `submit` is dominated by its resource fee — ~0.0546 XLM against the
 * live pool, roughly 5,000x the inclusion fee — and that figure is only known
 * once simulation returns. Rather than hold a guessed buffer back from the
 * balance (which locks XLM the user may well want to deposit), the deposit
 * screen offers the whole spendable balance and checks the *measured* fee
 * here, after simulation and before the review sheet.
 *
 * `spendableXlm` is expected to come from `calculateSpendableAmount`, which
 * already nets out the base reserve and the inclusion fee, so only the
 * resource fee is left to cover.
 *
 * For a deposit of any other asset, pass `amount` "0": the deposit leaves the
 * XLM untouched, but the fee must still fit in what is spendable.
 */
export const getXlmFeeShortfall = ({
  spendableXlm,
  amount,
  resourceFee,
}: {
  spendableXlm: string;
  /**
   * Cleaned XLM deposit amount — no group separators. "0" for a deposit of
   * any other asset.
   */
  amount: string;
  /** Measured resource fee from simulation, in XLM. */
  resourceFee: string;
}): string => {
  const remaining = new BigNumber(spendableXlm).minus(new BigNumber(amount));
  const shortfall = new BigNumber(resourceFee).minus(remaining);
  return BigNumber.max(shortfall, new BigNumber(0)).toFixed();
};

/**
 * Fallback fee fed to `getXlmFeeShortfall` when the builder store holds no
 * resource fee (`sorobanResourceFeeXlm === null`). A successful Blend build
 * always stores the margined fee its prepared transaction declares, so null
 * only means the build hasn't run yet.
 *
 * `null` means UNKNOWN, not zero. Feeding "0" in that case would make
 * `getXlmFeeShortfall` report "0" any time `amount <= spendableXlm` — which,
 * given the CTA's own `isAmountTooHigh` guard, is every single time it would
 * be called — silently disabling the shortfall check entirely rather than
 * skipping it visibly. This floor is a stand-in fee, not a stand-in "no fee":
 * it sits comfortably above the ~0.0546 XLM resource fee measured against the
 * live pool, so an unreported fee still gets caught here instead of passing
 * through undetected.
 *
 * This is NOT the removed Max-deposit buffer come back. That buffer applied
 * unconditionally and reduced the amount Max/the percentage buttons offered.
 * This floor applies only on the rare unknown-fee branch of the
 * post-simulation shortfall check — it never changes what amount is
 * enterable.
 */
export const UNKNOWN_RESOURCE_FEE_FLOOR_XLM = "0.1";

/**
 * The XLM left to pay an Earn transaction's fees with at inclusion fee `fee`:
 * the spendable balance, net of the reserve and that fee. No XLM balance at
 * all can't cover any fee.
 */
export const getSpendableXlm = ({
  xlmBalance,
  subentryCount,
  fee,
}: {
  xlmBalance: PricedBalance | undefined;
  subentryCount: number;
  fee: string;
}): BigNumber =>
  xlmBalance
    ? calculateSpendableAmount({
        balance: xlmBalance,
        subentryCount,
        transactionFee: fee,
      })
    : new BigNumber(0);

/**
 * How much XLM an Earn transaction just built is short of its fees, or "0",
 * by `getXlmFeeShortfall`. Called right after a successful simulation, when
 * `resourceFeeXlm` (the builder store's `sorobanResourceFeeXlm`) is the REAL,
 * measured resource fee, never a pre-simulation guess.
 *
 * A successful Blend build always stores the margined fee its prepared
 * transaction declares, so a null fee only means the build hasn't run yet:
 * the fee is UNKNOWN, not zero. For an XLM deposit the amount is already
 * within the spendable XLM (the CTA's own guard), so feeding "0" would make
 * the check report "0" in every case that reaches it: silently disabling it
 * rather than skipping it visibly, and letting a transaction sign and only
 * fail at submission. It falls back to `UNKNOWN_RESOURCE_FEE_FLOOR_XLM`
 * instead, and logs the gap.
 *
 * @param p.amount The XLM the transaction itself takes from the balance: an
 *   XLM deposit's amount, else "0".
 * @param p.logSource The screen, for the log.
 */
export const getBuiltXlmFeeShortfall = ({
  spendableXlm,
  amount,
  resourceFeeXlm,
  logSource,
}: {
  spendableXlm: string;
  amount: string;
  resourceFeeXlm: string | null;
  logSource: string;
}): string => {
  if (resourceFeeXlm === null) {
    logger.warn(
      logSource,
      "sorobanResourceFeeXlm is null after a successful simulation; falling back to the unknown-fee floor for the shortfall check",
    );
  }
  return getXlmFeeShortfall({
    spendableXlm,
    amount,
    resourceFee: resourceFeeXlm ?? UNKNOWN_RESOURCE_FEE_FLOOR_XLM,
  });
};

/**
 * Does a failed simulation read as "this account cannot cover the transfer"?
 *
 * Deliberately narrow: the Stellar Asset Contract's BalanceError (contract
 * error #10) and the classic insufficient-balance result code are the only
 * signals that mean the amount itself is the problem. Everything else —
 * supply caps, a frozen pool, a stale oracle — must keep surfacing the pool's
 * own message.
 */
export const isInsufficientBalanceFailure = (message: string): boolean =>
  /Error\(Contract, #10\)|insufficient[ _]balance/i.test(message);
