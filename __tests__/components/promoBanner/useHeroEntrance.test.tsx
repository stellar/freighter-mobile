import { act, render, screen } from "@testing-library/react-native";
import {
  PROMO_BANNER_PAGE_FADE_MS,
  useHeroEntrance,
} from "components/promoBanner/useHeroEntrance";
import { pxValue } from "helpers/dimensions";
import { BannerHeroEntrance } from "helpers/promoBanner";
import React from "react";
import Animated, { getAnimatedStyle } from "react-native-reanimated";

// Reduce Motion comes from Reanimated, which knows it from launch.
const mockReduceMotion = jest.fn(() => false);
jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  ...jest.requireActual<object>("react-native-reanimated"),
  useReducedMotion: () => mockReduceMotion(),
}));

// The entrance starts as the page's route finishes fading in.
const FADE_IN = PROMO_BANNER_PAGE_FADE_MS;

const Harness = ({ entrance }: { entrance?: BannerHeroEntrance }) => {
  const { backdropStyle, imageStyle, introStyle, cueStyle } =
    useHeroEntrance(entrance);

  return (
    <>
      <Animated.View testID="backdrop" style={backdropStyle} />
      <Animated.View testID="image" style={imageStyle} />
      <Animated.View testID="intro" style={introStyle} />
      <Animated.View testID="cue" style={cueStyle} />
    </>
  );
};

type Element = Parameters<typeof getAnimatedStyle>[0];
const styleOf = (testID: string) =>
  getAnimatedStyle(screen.getByTestId(testID) as unknown as Element) as {
    opacity?: number;
    transform?: readonly Record<string, number>[];
  };
const transformOf = (testID: string): Record<string, number> =>
  Object.assign({}, ...(styleOf(testID).transform ?? []));
const opacityOf = (testID: string) => styleOf(testID).opacity ?? 1;

const advance = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

const expectEndFrame = () => {
  expect(opacityOf("backdrop")).toBe(1);
  expect(transformOf("backdrop").translateX).toBeCloseTo(0);
  expect(opacityOf("image")).toBe(1);
  expect(transformOf("image").translateY).toBeCloseTo(0);
  expect(opacityOf("intro")).toBe(1);
  expect(opacityOf("cue")).toBe(1);
};

describe("useHeroEntrance", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockReduceMotion.mockReturnValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe("rise", () => {
    it("is the default", () => {
      render(<Harness />);
      advance(FADE_IN - 10);

      expect(transformOf("backdrop").translateX).toBeCloseTo(-pxValue(20));
      expect(transformOf("image").translateY).toBeCloseTo(pxValue(40));
    });

    it("holds every part at its start frame while the page fades in", () => {
      render(<Harness entrance="rise" />);
      advance(FADE_IN - 10);

      expect(opacityOf("backdrop")).toBe(0);
      expect(transformOf("backdrop").translateX).toBeCloseTo(-pxValue(20));
      expect(opacityOf("image")).toBe(0);
      expect(transformOf("image").translateY).toBeCloseTo(pxValue(40));
      expect(opacityOf("intro")).toBe(0);
      expect(opacityOf("cue")).toBe(0);
    });

    it("ends a second after the fade-in", () => {
      render(<Harness entrance="rise" />);
      advance(FADE_IN + 1000);

      expectEndFrame();
    });

    it("moves the art in over the 800ms after the fade-in", () => {
      render(<Harness entrance="rise" />);
      advance(FADE_IN + 400);

      const backdropShift = transformOf("backdrop").translateX;
      const imageRise = transformOf("image").translateY;
      expect(backdropShift).toBeLessThan(0);
      expect(backdropShift).toBeGreaterThan(-pxValue(20));
      expect(imageRise).toBeGreaterThan(0);
      expect(imageRise).toBeLessThan(pxValue(40));
      expect(opacityOf("backdrop")).toBeGreaterThan(0);
      expect(opacityOf("backdrop")).toBeLessThan(1);

      advance(450);
      expect(transformOf("backdrop").translateX).toBeCloseTo(0);
      expect(opacityOf("image")).toBe(1);
    });

    it("fades the intro in from 200ms and the cue from 400ms", () => {
      render(<Harness entrance="rise" />);

      advance(FADE_IN + 150);
      expect(opacityOf("intro")).toBe(0);
      expect(opacityOf("cue")).toBe(0);

      advance(200); // 350ms into the entrance
      expect(opacityOf("intro")).toBeGreaterThan(0);
      expect(opacityOf("intro")).toBeLessThan(1);
      expect(opacityOf("cue")).toBe(0);

      advance(400); // 750ms
      expect(opacityOf("intro")).toBe(1);
      expect(opacityOf("cue")).toBeGreaterThan(0);
      expect(opacityOf("cue")).toBeLessThan(1);

      advance(200); // 950ms
      expect(opacityOf("cue")).toBe(1);
    });
  });

  describe("fade", () => {
    it("keeps the timing and moves nothing", () => {
      render(<Harness entrance="fade" />);

      advance(FADE_IN - 10);
      expect(opacityOf("backdrop")).toBe(0);
      expect(opacityOf("image")).toBe(0);
      expect(transformOf("backdrop").translateX).toBeCloseTo(0);
      expect(transformOf("image").translateY).toBeCloseTo(0);

      advance(410); // 400ms into the entrance
      expect(opacityOf("backdrop")).toBeGreaterThan(0);
      expect(opacityOf("backdrop")).toBeLessThan(1);
      expect(transformOf("backdrop").translateX).toBeCloseTo(0);
      expect(transformOf("image").translateY).toBeCloseTo(0);
      expect(opacityOf("intro")).toBeGreaterThan(0);

      advance(600);
      expectEndFrame();
    });
  });

  describe("none", () => {
    it("shows everything at once", () => {
      render(<Harness entrance="none" />);

      expectEndFrame();
    });
  });

  it("shows the end frame at once under Reduce Motion", () => {
    mockReduceMotion.mockReturnValue(true);

    render(<Harness entrance="rise" />);

    expectEndFrame();
  });

  it("does not replay when the page renders again", () => {
    const { rerender } = render(<Harness entrance="rise" />);
    advance(FADE_IN + 1000);

    rerender(<Harness entrance="rise" />);
    advance(10);

    expectEndFrame();
  });
});
