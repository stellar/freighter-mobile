import { ColorScheme, PALETTE } from "config/theme";
import {
  BannerGlowPosition,
  BannerTextTone,
  BannerTheme,
} from "helpers/promoBanner";

// The card drawn when a banner names no theme: the wallet's dark card.
export const DEFAULT_CARD_BACKGROUND = "#070908";
export const DEFAULT_TEXT_TONE: BannerTextTone = "light";

export interface BannerGradientLayer {
  to: string;
  // Degrees, read the way CSS does: 0 points up and 90 points right.
  angle: number;
}

export interface BannerGlowLayer {
  color: string;
  opacity: number;
  position: BannerGlowPosition;
}

/**
 * Everything a banner surface needs to draw its background, and nothing
 * else from the payload. The card and the expanded page both draw from it.
 */
export interface BannerThemeLayers {
  // Undefined only when a page has no theme and follows the app's own.
  backgroundColor?: string;
  imageUrl?: string;
  gradient?: BannerGradientLayer;
  glow?: BannerGlowLayer;
  tone: BannerTextTone;
}

/**
 * Turns a validated theme into the layers the app draws. The validator has
 * already checked every value, so nothing is checked again here.
 */
export const getBannerThemeLayers = (
  theme: BannerTheme | undefined,
  fallback: { backgroundColor?: string; tone: BannerTextTone },
): BannerThemeLayers => {
  if (!theme) {
    return { backgroundColor: fallback.backgroundColor, tone: fallback.tone };
  }

  const tone = theme.text ?? DEFAULT_TEXT_TONE;

  if (theme.type === "image") {
    return {
      backgroundColor: theme.background_color,
      imageUrl: theme.image_url,
      tone,
    };
  }

  return {
    backgroundColor: theme.background_color,
    gradient: theme.gradient
      ? { to: theme.gradient.to, angle: theme.gradient.angle }
      : undefined,
    glow: theme.glow
      ? {
          color: theme.glow.color,
          opacity: theme.glow.opacity,
          position: theme.glow.position,
        }
      : undefined,
    tone,
  };
};

/** Layers for the Home card, where no theme means the default dark card. */
export const getCardThemeLayers = (
  theme: BannerTheme | undefined,
): BannerThemeLayers =>
  getBannerThemeLayers(theme, {
    backgroundColor: DEFAULT_CARD_BACKGROUND,
    tone: DEFAULT_TEXT_TONE,
  });

/**
 * Light text sits on a dark surface, so a `light` tone takes the dark
 * scheme's colors, and a `dark` tone the light scheme's.
 */
export const getToneColorScheme = (tone: BannerTextTone): ColorScheme =>
  tone === "light" ? "dark" : "light";

/**
 * A banner keeps its look whatever the device's scheme is, so its text
 * colors come from the palette of the scheme its tone names.
 */
export const getBannerToneColors = (tone: BannerTextTone) => {
  const palette = PALETTE[getToneColorScheme(tone)];

  return {
    cardTitle: palette.base["01"],
    cardSubtitle: palette.gray[10],
    cardDismiss: palette.gray[10],
    textPrimary: palette.gray[12],
    textSecondary: palette.gray[11],
    icon: palette.gray["09"],
    outline: palette.gray["04"],
  };
};

/**
 * The two ends of a CSS linear gradient at `angle` across a box, so the app
 * and the extension draw the same gradient from the same payload.
 */
export const getGradientLine = (
  angle: number,
  width: number,
  height: number,
) => {
  const radians = (angle * Math.PI) / 180;
  const dx = Math.sin(radians);
  const dy = -Math.cos(radians);
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  const centerX = width / 2;
  const centerY = height / 2;

  return {
    x1: centerX - dx * half,
    y1: centerY - dy * half,
    x2: centerX + dx * half,
    y2: centerY + dy * half,
  };
};

/**
 * A glow is a disc, blurred, with its center a fixed distance in from the
 * two edges of its corner. The sizes belong to the surface that draws it,
 * and they match the extension's.
 */
export interface BannerGlowSpec {
  diameter: number;
  blur: number;
  inset: number;
}

// The Ethena card's glow.
export const CARD_GLOW: BannerGlowSpec = {
  diameter: 143,
  blur: 30,
  inset: 51.5,
};

export const PAGE_GLOW: BannerGlowSpec = {
  diameter: 320,
  blur: 80,
  inset: 80,
};

/** The center of a glow's disc for the corner it is pinned to. */
export const getGlowCenter = (
  position: BannerGlowPosition,
  inset: number,
  width: number,
  height: number,
) => ({
  cx:
    position === "top_left" || position === "bottom_left"
      ? inset
      : width - inset,
  cy:
    position === "top_left" || position === "top_right"
      ? inset
      : height - inset,
});

/**
 * A blurred disc drawn as a radial gradient: full strength inside, half at
 * the disc's own edge, and gone two blur widths past it.
 */
export const getGlowFalloff = (spec: BannerGlowSpec) => {
  const discRadius = spec.diameter / 2;
  const radius = discRadius + 2 * spec.blur;

  return {
    radius,
    stops: [
      { offset: 0, strength: 1 },
      { offset: Math.max(discRadius - spec.blur, 0) / radius, strength: 0.9 },
      { offset: discRadius / radius, strength: 0.5 },
      { offset: (discRadius + spec.blur) / radius, strength: 0.1 },
      { offset: 1, strength: 0 },
    ],
  };
};
