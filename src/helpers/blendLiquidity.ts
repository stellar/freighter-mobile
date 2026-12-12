import { BigNumber } from "bignumber.js";

/** The four reserve fields the withdrawable amount depends on, in raw units. */
export type BlendReserveData = {
  bRate: bigint;
  bSupply: bigint;
  dRate: bigint;
  dSupply: bigint;
};

/**
 * A token's liquidity in a pool, in raw units. `availableRaw` is what the app
 * offers: what the screens show and size, and what a tap or a failed Confirm
 * stores, except a tap's read below the amount while the pool can still pay
 * it, which leaves the screen's limit as it was. `payableRaw` is what the
 * pool could pay out in this ledger, used only to tell whether an amount
 * still fits.
 */
export type WithdrawLiquidityRead = {
  availableRaw: bigint;
  payableRaw: bigint;
};

/**
 * What a token's withdraw can do: everything it holds, only part of it, or
 * nothing, because the pool has less liquid than the account supplied.
 */
export type WithdrawState = "normal" | "limited" | "unavailable";

type RetvalEntry = { key?: { symbol?: unknown }; val?: unknown };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const getMapEntries = (value: unknown): RetvalEntry[] | null =>
  isRecord(value) && Array.isArray(value.map)
    ? (value.map as RetvalEntry[])
    : null;

const findBySymbol = (entries: RetvalEntry[], symbol: string): unknown =>
  entries.find((entry) => isRecord(entry) && entry.key?.symbol === symbol)?.val;

const parseI128 = (value: unknown): bigint | null => {
  if (!isRecord(value)) {
    return null;
  }
  const digits = value.i128;
  return typeof digits === "string" && /^\d+$/.test(digits)
    ? BigInt(digits)
    : null;
};

/**
 * Reads `get_reserve`'s simulated return value, as the backend serializes it
 * to JSON, into the four fields the formula needs. Anything that doesn't have
 * the expected shape gives null: the liquidity is then unknown, not zero.
 */
export const parseReserveRetval = (
  retval: unknown,
): BlendReserveData | null => {
  const top = getMapEntries(retval);
  const data = top && getMapEntries(findBySymbol(top, "data"));
  if (!data) {
    return null;
  }

  const bRate = parseI128(findBySymbol(data, "b_rate"));
  const bSupply = parseI128(findBySymbol(data, "b_supply"));
  const dRate = parseI128(findBySymbol(data, "d_rate"));
  const dSupply = parseI128(findBySymbol(data, "d_supply"));
  if (
    bRate === null ||
    bSupply === null ||
    dRate === null ||
    dSupply === null
  ) {
    return null;
  }

  return { bRate, bSupply, dRate, dSupply };
};

const RATE_SCALE = BigInt(1_000_000_000_000);
const UTIL_SCALE = BigInt(10_000_000);
const UTIL_MAX = BigInt(9_999_999);
const SLACK = BigInt(2);
// 10 ppm of what's owed: interest lowers what the pool can pay every ledger.
const DRIFT_MARGIN_DIVISOR = BigInt(100_000);
const ceilDiv = (a: bigint, b: bigint) => (a + b - BigInt(1)) / b; // a >= 0, b > 0
const atLeastZero = (value: bigint) => (value > BigInt(0) ? value : BigInt(0));

/**
 * A reserve's liquidity, in raw units. What the pool can pay out right now
 * (`payableRaw`) is what suppliers own, less what must stay to keep
 * utilization under the pool's cap, with a little slack for rounding. Each
 * ledger's interest then lowers it, so what the app offers (`availableRaw`)
 * is that less 10 ppm of what borrowers owe: about 5 minutes of that drift
 * at 100% utilization. Both round against the withdrawer at every step and
 * never go below zero.
 */
export const getReserveLiquidity = ({
  bRate,
  bSupply,
  dRate,
  dSupply,
}: BlendReserveData): WithdrawLiquidityRead => {
  const supplied = (bSupply * bRate) / RATE_SCALE; // floor: what suppliers own
  const owed = ceilDiv(dSupply * dRate, RATE_SCALE); // ceil: what borrowers owe
  if (owed === BigInt(0)) {
    return { availableRaw: supplied, payableRaw: supplied };
  }
  const payableRaw = atLeastZero(
    supplied - ceilDiv(owed * UTIL_SCALE, UTIL_MAX) - SLACK,
  );
  return {
    availableRaw: atLeastZero(payableRaw - ceilDiv(owed, DRIFT_MARGIN_DIVISOR)),
    payableRaw,
  };
};

/**
 * The most that can be withdrawn of a holding: the pool's liquidity, capped
 * at what the account holds. An unknown liquidity caps nothing.
 */
export const getWithdrawableRaw = (
  totalRaw: bigint,
  availableRaw: bigint | null | undefined,
): bigint =>
  availableRaw === null || availableRaw === undefined || availableRaw > totalRaw
    ? totalRaw
    : availableRaw;

export const getWithdrawState = (
  totalRaw: bigint,
  availableRaw: bigint | null | undefined,
): WithdrawState => {
  if (availableRaw === null || availableRaw === undefined) {
    return "normal";
  }
  if (availableRaw >= totalRaw) {
    return "normal";
  }
  return availableRaw > BigInt(0) ? "limited" : "unavailable";
};

/**
 * A frozen pool where some token can't be withdrawn in full: limited or
 * unavailable.
 */
export const isPoolRestricted = (
  isFrozen: boolean,
  states: WithdrawState[],
): boolean => isFrozen && states.some((state) => state !== "normal");

/**
 * A display amount in the token's smallest unit, rounded down; 0 when it isn't
 * a finite number.
 */
export const toRawAmount = (amount: string, decimals: number): bigint => {
  const value = new BigNumber(amount);
  if (!value.isFinite()) {
    return BigInt(0);
  }
  return BigInt(
    value.shiftedBy(decimals).integerValue(BigNumber.ROUND_DOWN).toFixed(),
  );
};

/** A raw amount in display units, never in exponential notation. */
export const fromRawAmount = (raw: bigint, decimals: number): string =>
  new BigNumber(raw.toString()).shiftedBy(-decimals).toFixed();
