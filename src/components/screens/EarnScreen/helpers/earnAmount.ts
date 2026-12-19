import BigNumber from "bignumber.js";
import type { PercentageOption } from "components/PercentageButtons";
import { DEFAULT_DECIMALS } from "config/constants";
import { PricedBalance } from "config/types";
import { isNativeBalance } from "helpers/assetIdentity";
import { calculateSpendableAmount } from "helpers/balances";
import { hasDecimals } from "helpers/formatAmount";
import type { UseTokenFiatConverterResult } from "hooks/useTokenFiatConverter";

/**
 * Whether the wallet has some of a token to deposit, as the extension decides
 * it: XLM counts what is spendable once the minimum balance and the fee are
 * set aside; any other token counts its whole balance, even what open offers
 * hold. The token picker lists such a token as held, and a position's Deposit
 * opens on the amount screen for it.
 */
export const hasDepositableBalance = ({
  balance,
  subentryCount,
  transactionFee,
}: {
  balance: PricedBalance | undefined;
  subentryCount?: number;
  transactionFee?: string;
}): boolean => {
  if (!balance) {
    return false;
  }
  if (isNativeBalance(balance)) {
    return calculateSpendableAmount({
      balance,
      subentryCount,
      transactionFee,
    }).gt(0);
  }
  return new BigNumber(balance.total).gt(0);
};

/**
 * Earn offers 25% / 50% / Max, without main Swap's 75%: on the deposit and the
 * withdrawal amount screens. The extension's Earn screens keep 75% (25% / 50%
 * / 75% / Max): a deliberate difference between the platforms, by design.
 */
export const EARN_PERCENTAGES: PercentageOption[] = [25, 50, 100];

/**
 * The amount a percentage button commits, on the deposit screen and in the
 * Earn swap.
 *
 * `PercentageButtons` reports whole percents — 25/50/75, and 100 for Max — so
 * the fraction has to be derived here; multiplying by the raw value asks for 25x
 * the balance and every button trips the insufficient-balance check.
 *
 * Rounds DOWN at the asset's precision, so Max lands on the maximum spendable
 * rather than a hair above it, and a fraction of the balance never carries
 * more decimals than the asset has (Stellar rejects more than 7 for a classic
 * asset).
 */
export const getPercentageAmount = ({
  maxAmount,
  pct,
  decimals,
}: {
  maxAmount: string;
  pct: number;
  decimals: number;
}) =>
  new BigNumber(maxAmount)
    .multipliedBy(new BigNumber(pct).dividedBy(100))
    .decimalPlaces(decimals, BigNumber.ROUND_DOWN)
    .toFixed();

/**
 * Puts a token amount in an Earn amount field, as a percentage button does,
 * on the deposit and the withdrawal amount screens. In fiat mode the fiat
 * line follows it, at the token's price.
 */
export const setFieldTokenAmount = ({
  converter,
  amount,
  tokenPrice,
}: {
  converter: Pick<
    UseTokenFiatConverterResult,
    "showFiatAmount" | "updateFiatDisplay" | "setTokenAmount"
  >;
  amount: string;
  /** The token's price; none (null or undefined) leaves the fiat line. */
  tokenPrice: BigNumber | null | undefined;
}): void => {
  if (converter.showFiatAmount && tokenPrice && !tokenPrice.isZero()) {
    converter.updateFiatDisplay(
      new BigNumber(amount).multipliedBy(tokenPrice).toFixed(2),
    );
  }
  converter.setTokenAmount(amount);
};

/**
 * The precision a deposit is scaled to before it is signed, taken from the
 * user's own balance record, as Send does: a Soroban token's own `decimals`,
 * and 7 for native XLM and classic assets (their SACs always use 7).
 *
 * The backend catalog's `decimals` is not used: a wrong value there would
 * scale the signed amount by a power of ten while Review still shows the
 * typed one. Returns null without a usable balance record, so the caller can
 * refuse to build the deposit rather than guess.
 */
export const getDepositDecimals = (
  balance: PricedBalance | undefined,
): number | null => {
  if (!balance) {
    return null;
  }
  if (!("decimals" in balance)) {
    return DEFAULT_DECIMALS;
  }
  return hasDecimals(balance) && Number.isInteger(balance.decimals)
    ? balance.decimals
    : null;
};
