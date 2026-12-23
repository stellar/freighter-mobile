import { Easing, FadeOut, LinearTransition } from "react-native-reanimated";

/**
 * Home's banner slot going away, for example when the last card is
 * dismissed. The slot fades out while the content under it slides up to
 * close the gap, so nothing jumps. Both stand down under the system's Reduce
 * Motion setting, which is Reanimated's default for layout animations.
 */
export const BANNER_SLOT_FADE_OUT_MS = 150;
export const BANNER_SLOT_SLIDE_MS = 200;

export const BANNER_SLOT_EXIT = FadeOut.duration(BANNER_SLOT_FADE_OUT_MS);

/** For the content under the slot. Also eases it down when a banner arrives. */
export const BANNER_SLOT_REFLOW = LinearTransition.duration(
  BANNER_SLOT_SLIDE_MS,
).easing(Easing.inOut(Easing.cubic));
