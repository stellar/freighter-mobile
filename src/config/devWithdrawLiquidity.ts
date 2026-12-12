import { isDev } from "helpers/isEnv";

/*
 * NOTE: The contents of this file should only be used for the "Freighter Dev" builds.
 * It is inert elsewhere: the getter always answers "off" and the setter does
 * nothing unless `isDev`.
 */

/**
 * What the Positions withdraw flow sees as the pool's liquidity.
 *
 * - off: the real read.
 * - limited: half of the position, on every read.
 * - zero: nothing, on every read.
 * - drops_at_review: the real read until the Review tap, which sees half of
 *   the amount asked for.
 * - refused_at_review: the real read until the Review tap, whose reads return
 *   nothing and whose simulation fails with the pool's liquidity refusal.
 */
export type DevWithdrawLiquidityMode =
  | "off"
  | "limited"
  | "zero"
  | "drops_at_review"
  | "refused_at_review";

export const DEV_WITHDRAW_LIQUIDITY_MODES: DevWithdrawLiquidityMode[] = [
  "off",
  "limited",
  "zero",
  "drops_at_review",
  "refused_at_review",
];

// Kept in memory on purpose: it resets when the app restarts.
let devWithdrawLiquidityMode: DevWithdrawLiquidityMode = "off";

export const getDevWithdrawLiquidityMode = (): DevWithdrawLiquidityMode =>
  isDev ? devWithdrawLiquidityMode : "off";

export const setDevWithdrawLiquidityMode = (
  mode: DevWithdrawLiquidityMode,
): void => {
  if (!isDev) return;
  devWithdrawLiquidityMode = mode;
};
