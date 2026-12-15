import {
  formatAccountUsd,
  formatRate,
} from "components/screens/EarnScreen/helpers";
import { getPoolDisplayName } from "components/screens/EarnScreen/helpers/poolDisplayName";
import { TFunction } from "i18next";

/**
 * A position's pool as the app names pools, e.g. "Fixed v2 Pool", or "Blend
 * pool" when the backend sent no name.
 */
export const getPositionPoolName = (
  name: string | null,
  t: TFunction<"translations", undefined>,
): string =>
  name?.trim() ? getPoolDisplayName(name, t) : t("positions.unnamedPool");

/** Whether a figure, as shown, is zero: it has no digit but 0. */
const showsZero = (figure: string) => !/[1-9]/.test(figure);

/**
 * A position's gain: "+$31.75 (2.53%)", the interest in dollars and its share
 * of principal. Null when the interest is unknown. A known interest with no
 * measurable share (no principal left) keeps the amount alone.
 *
 * A loss too small to show (under a cent, and under 0.005%) reads as none,
 * "+$0.00 (0.00%)": Blend rounds a deposit's pool shares down, so a fresh
 * deposit can be worth a unit or two less than went in until interest
 * catches up, and "-$0.00" would show only the sign.
 */
export const formatPositionGain = (
  interestUsd: number | null,
  gainPercent: number | null,
): string | null => {
  if (interestUsd === null) {
    return null;
  }

  const amount = formatAccountUsd(Math.abs(interestUsd));
  const share = gainPercent === null ? null : formatRate(Math.abs(gainPercent));
  const isLoss =
    interestUsd < 0 &&
    !(showsZero(amount) && (share === null || showsZero(share)));
  const sign = isLoss ? "-" : "+";

  return share === null ? `${sign}${amount}` : `${sign}${amount} (${share})`;
};

/**
 * The pool card's gain badge, "+2.53%". Null when the share is unknown. A
 * loss too small to show reads as none, "+0.00%", as in `formatPositionGain`.
 */
export const formatGainBadge = (gainPercent: number | null): string | null => {
  if (gainPercent === null) {
    return null;
  }
  const share = formatRate(Math.abs(gainPercent));
  return `${gainPercent < 0 && !showsZero(share) ? "-" : "+"}${share}`;
};

export type GainTone = "gain" | "loss" | "unknown";

/**
 * How a gain figure is coloured, read off the figure as shown so its colour
 * always matches its sign: green for a gain (zero included), grey for a loss
 * ("-"), so a negative figure never reads as a green gain, and grey when it's
 * unknown (null).
 */
export const getGainTone = (figure: string | null): GainTone => {
  if (figure === null) {
    return "unknown";
  }
  return figure.startsWith("-") ? "loss" : "gain";
};
