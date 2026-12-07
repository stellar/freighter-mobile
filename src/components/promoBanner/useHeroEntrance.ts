import { pxValue } from "helpers/dimensions";
import { BannerHeroEntrance } from "helpers/promoBanner";
import { useLayoutEffect, useRef } from "react";
import { Platform } from "react-native";
import {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

/**
 * How long the page's route fades in and out, in ms: each platform's own
 * fade (the native stack's default on iOS, react-native-screens' fixed fade
 * on Android). The entrance starts as it ends.
 */
export const PROMO_BANNER_PAGE_FADE_MS = Platform.OS === "ios" ? 500 : 150;

/**
 * How long the route takes to fade out when the page closes, in ms. Shorter
 * than the fade in, which is paced for the hero's entrance. iOS only: the
 * fade on Android has a fixed length.
 */
export const PROMO_BANNER_PAGE_CLOSE_FADE_MS = 200;

export const DEFAULT_HERO_ENTRANCE: BannerHeroEntrance = "rise";

// The one-second entrance: the backdrop slides in from the left and the
// image rises while both fade in, then the intro and the scroll cue fade
// in. `fade` keeps the timing and drops the movement. The durations,
// distances and easing are the app's, the same for every banner.
const MOVE = Easing.bezier(0.22, 1, 0.36, 1);
const FADE = Easing.bezier(0.16, 1, 0.3, 1);
const ART_DURATION = 800;
const INTRO = { delay: 200, duration: 500 };
const CUE = { delay: 400, duration: 500 };
const BACKDROP_SHIFT = pxValue(20);
const IMAGE_RISE = pxValue(40);

interface HeroEntranceOptions {
  // Time to wait before the timeline starts, for the route's own fade.
  startDelayMs?: number;
}

/**
 * Animated styles for the hero's entrance. The timeline is handed to the UI
 * thread as the page mounts, so a busy JS thread can't hold it back. It
 * plays once: the page stays mounted under a screen a button opens, so
 * coming back does not replay it. With `none`, or under the system's Reduce
 * Motion setting, every part starts at its end frame.
 */
export const useHeroEntrance = (
  entrance: BannerHeroEntrance = DEFAULT_HERO_ENTRANCE,
  { startDelayMs = PROMO_BANNER_PAGE_FADE_MS }: HeroEntranceOptions = {},
) => {
  const isReduceMotionEnabled = useReducedMotion();
  const isStill = isReduceMotionEnabled || entrance === "none";
  const moves = entrance === "rise";
  const artMove = useSharedValue(isStill || !moves ? 1 : 0);
  const artFade = useSharedValue(isStill ? 1 : 0);
  const introFade = useSharedValue(isStill ? 1 : 0);
  const cueFade = useSharedValue(isStill ? 1 : 0);
  const hasPlayed = useRef(isStill);

  // A layout effect runs as the page commits, before any JS work queued
  // behind it.
  useLayoutEffect(() => {
    if (hasPlayed.current) {
      return;
    }
    hasPlayed.current = true;

    const after = (delay: number, duration: number, easing: typeof MOVE) =>
      withDelay(startDelayMs + delay, withTiming(1, { duration, easing }));

    if (moves) {
      artMove.value = after(0, ART_DURATION, MOVE);
    }
    artFade.value = after(0, ART_DURATION, FADE);
    introFade.value = after(INTRO.delay, INTRO.duration, FADE);
    cueFade.value = after(CUE.delay, CUE.duration, FADE);
  }, [artMove, artFade, introFade, cueFade, moves, startDelayMs]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: artFade.value,
    transform: [{ translateX: BACKDROP_SHIFT * (artMove.value - 1) }],
  }));
  const imageStyle = useAnimatedStyle(() => ({
    opacity: artFade.value,
    transform: [{ translateY: IMAGE_RISE * (1 - artMove.value) }],
  }));
  const introStyle = useAnimatedStyle(() => ({ opacity: introFade.value }));
  const cueStyle = useAnimatedStyle(() => ({ opacity: cueFade.value }));

  return { backdropStyle, imageStyle, introStyle, cueStyle };
};
