import { StrKey } from "@stellar/stellar-sdk";
import { BalanceMap } from "config/types";
import { WithdrawState } from "helpers/blendLiquidity";

/**
 * The line a token's screen shows above its buttons, at most one: the
 * missing trustline, the frozen pool's notice, or how much can be withdrawn.
 */
export type TokenWithdrawLine =
  | "trustline"
  | "frozen"
  | "limited"
  | "unavailable";

/**
 * The alert a token's screen shows under its balance when its pool is
 * restricted: frozen, with only part of the token withdrawable, or none of
 * it. Each is also the name of the sheet that explains it.
 */
export type TokenWithdrawAlert = "restricted" | "restricted_unavailable";

/** How a token's screen presents its withdrawal and its Withdraw button. */
export type TokenWithdrawView = {
  alert: TokenWithdrawAlert | null;
  line: TokenWithdrawLine | null;
  isWithdrawDisabled: boolean;
  /**
   * Withdraw takes the filled style when it's the one action left: Deposit
   * isn't offered, or the pool is frozen and Deposit is disabled.
   */
  isWithdrawPrimary: boolean;
};

/** A frozen pool's alert, for a token that can't be withdrawn in full. */
const getRestrictedAlert = (
  state: WithdrawState,
  isFrozen: boolean,
): TokenWithdrawAlert | null => {
  if (!isFrozen || state === "normal") {
    return null;
  }

  return state === "limited" ? "restricted" : "restricted_unavailable";
};

/**
 * What a token's position screen shows about withdrawing it.
 *
 * - The alert shows while the pool is frozen and the token can't be
 *   withdrawn in full: "restricted" with some liquidity, and
 *   "restricted_unavailable" with none. A missing trustline doesn't hide it.
 * - The line, by precedence: the missing trustline, since nothing can be
 *   withdrawn until it's added; none under the restricted alert, which
 *   already says it all; the frozen notice; then how much can be withdrawn.
 * - Withdraw is disabled with nothing to withdraw, or with no trustline to
 *   receive it.
 *
 * @param p.state What the pool's liquidity lets the token withdraw.
 * @param p.isFrozen The pool takes no deposits, so Deposit is disabled.
 * @param p.isDepositOffered Deposit shows beside Withdraw.
 * @param p.isTrustlineMissing A classic token the account has no trustline
 *   for, so the pool can't pay it out.
 */
export const getTokenWithdrawView = ({
  state,
  isFrozen,
  isDepositOffered,
  isTrustlineMissing,
}: {
  state: WithdrawState;
  isFrozen: boolean;
  isDepositOffered: boolean;
  isTrustlineMissing: boolean;
}): TokenWithdrawView => {
  const alert = getRestrictedAlert(state, isFrozen);

  const getLine = (): TokenWithdrawLine | null => {
    if (isTrustlineMissing) {
      return "trustline";
    }
    if (alert) {
      return null;
    }
    if (isFrozen) {
      return "frozen";
    }
    return state === "normal" ? null : state;
  };

  return {
    alert,
    line: getLine(),
    isWithdrawDisabled: state === "unavailable" || isTrustlineMissing,
    isWithdrawPrimary: !isDepositOffered || isFrozen,
  };
};

/**
 * Whether the account lacks the trustline a token's withdrawal pays into, so
 * the pool can't pay it out (the token contract's `#13`). Only a classic
 * token needs one: native XLM and contract-only tokens never do. The token
 * is classic when its issuer is a G… account, and its trustline is the
 * balance `CODE:ISSUER`, which shows even with nothing held.
 *
 * @param p.identity The position row's token, or null to skip the check,
 *   e.g. while the account's balances haven't loaded.
 * @param p.balances The balances store's map for the account.
 */
export const isWithdrawTrustlineMissing = ({
  identity,
  balances,
}: {
  identity: { code: string; issuer?: string; isNative: boolean } | null;
  balances: BalanceMap;
}): boolean => {
  if (
    !identity ||
    identity.isNative ||
    !identity.issuer ||
    !StrKey.isValidEd25519PublicKey(identity.issuer)
  ) {
    return false;
  }

  return !(`${identity.code}:${identity.issuer}` in balances);
};

/**
 * The label a token's row on its pool's screen shows in place of its APY:
 * "limited" when only part of it can be withdrawn, "unavailable" when none
 * of it can, and none otherwise.
 */
export const getPoolRowWithdrawLabel = (
  state: WithdrawState,
): "limited" | "unavailable" | null => (state === "normal" ? null : state);

/**
 * The sheet that explains a token's liquidity: "Why can't I withdraw?" only
 * when none of it can be withdrawn, "Why is my withdrawal limited?"
 * otherwise.
 */
export const getInfoSheetForState = (
  state: WithdrawState,
): "limited" | "unavailable" =>
  state === "unavailable" ? "unavailable" : "limited";
