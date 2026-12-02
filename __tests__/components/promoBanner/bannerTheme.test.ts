import {
  CARD_GLOW,
  DEFAULT_CARD_BACKGROUND,
  getBannerThemeLayers,
  getBannerToneColors,
  getCardThemeLayers,
  getGlowCenter,
  getGlowFalloff,
  getGradientLine,
  getToneColorScheme,
} from "components/promoBanner/bannerTheme";
import { PALETTE } from "config/theme";

describe("bannerTheme", () => {
  it("draws the default dark card when there is no theme", () => {
    expect(getCardThemeLayers(undefined)).toEqual({
      backgroundColor: DEFAULT_CARD_BACKGROUND,
      tone: "light",
    });
  });

  it("leaves a page with no theme to the app", () => {
    expect(getBannerThemeLayers(undefined, { tone: "dark" })).toEqual({
      backgroundColor: undefined,
      tone: "dark",
    });
  });

  it("maps an image theme and defaults its text to light", () => {
    expect(
      getCardThemeLayers({
        type: "image",
        image_url: "https://banners.example.org/card.png",
        background_color: "#112233",
      }),
    ).toEqual({
      backgroundColor: "#112233",
      imageUrl: "https://banners.example.org/card.png",
      tone: "light",
    });
  });

  it("maps a color theme with its gradient, glow and text", () => {
    expect(
      getCardThemeLayers({
        type: "color",
        background_color: "#FFFFFF",
        gradient: { to: "#1A1A40", angle: 120 },
        glow: { color: "#013CB9", opacity: 0.67, position: "top_right" },
        text: "dark",
      }),
    ).toEqual({
      backgroundColor: "#FFFFFF",
      gradient: { to: "#1A1A40", angle: 120 },
      glow: { color: "#013CB9", opacity: 0.67, position: "top_right" },
      tone: "dark",
    });
  });

  it("maps a plain color theme with no optional layers", () => {
    expect(
      getCardThemeLayers({ type: "color", background_color: "#070908" }),
    ).toEqual({
      backgroundColor: "#070908",
      gradient: undefined,
      glow: undefined,
      tone: "light",
    });
  });

  it("takes light text from the dark scheme and dark text from the light", () => {
    expect(getToneColorScheme("light")).toBe("dark");
    expect(getToneColorScheme("dark")).toBe("light");
    expect(getBannerToneColors("light").textPrimary).toBe(
      PALETTE.dark.gray[12],
    );
    expect(getBannerToneColors("dark").textPrimary).toBe(
      PALETTE.light.gray[12],
    );
  });

  describe("getGradientLine", () => {
    // Adding 0 turns a rounded -0 into 0.
    const round = (line: ReturnType<typeof getGradientLine>) => ({
      x1: Math.round(line.x1) + 0,
      y1: Math.round(line.y1) + 0,
      x2: Math.round(line.x2) + 0,
      y2: Math.round(line.y2) + 0,
    });

    it("runs bottom to top at 0 degrees", () => {
      expect(round(getGradientLine(0, 200, 100))).toEqual({
        x1: 100,
        y1: 100,
        x2: 100,
        y2: 0,
      });
    });

    it("runs left to right at 90 degrees", () => {
      expect(round(getGradientLine(90, 200, 100))).toEqual({
        x1: 0,
        y1: 50,
        x2: 200,
        y2: 50,
      });
    });

    it("runs top to bottom at 180 degrees", () => {
      expect(round(getGradientLine(180, 200, 100))).toEqual({
        x1: 100,
        y1: 0,
        x2: 100,
        y2: 100,
      });
    });

    it("uses the CSS line length on a diagonal", () => {
      const line = getGradientLine(45, 100, 100);

      // |w sin a| + |h cos a| for a square at 45 degrees is its diagonal.
      expect(Math.hypot(line.x2 - line.x1, line.y2 - line.y1)).toBeCloseTo(
        Math.SQRT2 * 100,
      );
    });
  });

  it("pins a glow's center a fixed distance in from its corner", () => {
    expect(getGlowCenter("top_left", 50, 300, 80)).toEqual({ cx: 50, cy: 50 });
    expect(getGlowCenter("top_right", 50, 300, 80)).toEqual({
      cx: 250,
      cy: 50,
    });
    expect(getGlowCenter("bottom_left", 50, 300, 80)).toEqual({
      cx: 50,
      cy: 30,
    });
    expect(getGlowCenter("bottom_right", 50, 300, 80)).toEqual({
      cx: 250,
      cy: 30,
    });
  });

  it("fades a glow out two blur widths past its disc", () => {
    const falloff = getGlowFalloff(CARD_GLOW);

    expect(falloff.radius).toBe(71.5 + 60);
    expect(falloff.stops[0]).toEqual({ offset: 0, strength: 1 });
    expect(falloff.stops[falloff.stops.length - 1]).toEqual({
      offset: 1,
      strength: 0,
    });
    const offsets = falloff.stops.map((stop) => stop.offset);
    expect([...offsets].sort((a, b) => a - b)).toEqual(offsets);
  });
});
