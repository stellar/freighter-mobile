/* eslint-disable react/jsx-props-no-spreading */
import { Theme } from "config/theme";
import { fs, fsValue } from "helpers/dimensions";
import { useInAppBrowser } from "hooks/useInAppBrowser";
import useTheme from "hooks/useTheme";
import React from "react";
import {
  Text as RNText,
  AccessibilityRole,
  LayoutChangeEvent,
  Platform,
  StyleProp,
  TextStyle,
} from "react-native";
import styled from "styled-components/native";

// =============================================================================
// Constants and types
// =============================================================================

const FONT_WEIGHTS = {
  light: "300",
  regular: "400",
  medium: "500",
  semiBold: "600",
  bold: "700",
} as const;

type FontWeightKey = keyof typeof FONT_WEIGHTS;

const ANDROID_FONT_WEIGHTS: Record<FontWeightKey, string> = {
  light: "Light",
  regular: "Regular",
  medium: "Medium",
  semiBold: "SemiBold",
  bold: "Bold",
} as const;

export type FontWeight = keyof typeof FONT_WEIGHTS;

/**
 * Inter is the app's text face. Funnel Sans is the Varial display face, used
 * for large headings; it ships as static weights on both platforms.
 */
export type FontFamily = "inter" | "funnelSans";

const fontFamilyFor = (family: FontFamily, weight: FontWeight): string => {
  if (family === "funnelSans") {
    return `FunnelSans-${ANDROID_FONT_WEIGHTS[weight]}`;
  }

  return Platform.select({
    ios: "Inter-Variable",
    android: `Inter-${ANDROID_FONT_WEIGHTS[weight]}`,
  }) as string;
};

const fontWeightFor = (family: FontFamily, weight: FontWeight): string => {
  // Static files carry their weight; only the variable Inter on iOS needs it.
  if (family === "inter" && Platform.OS === "ios") {
    return FONT_WEIGHTS[weight];
  }

  return "normal";
};

/**
 * Base props for Typography components (Display and Text)
 *
 * @prop {string} [color] - Explicit color value (e.g. theme.colors.text.primary)
 * @prop {TextSize} [size] - Explicit size value (xs, sm, md, lg, xl)
 * @prop {FontWeight} [weight] - Explicit weight value (light, regular, medium, semiBold, bold)
 *
 * Size shorthands (alternative to size prop):
 * - xs - Extra small text
 * - sm - Small text
 * - md - Medium text (default for Text)
 * - lg - Large text
 * - xl - Extra large text
 *
 * Weight shorthands (alternative to weight prop):
 * - light - 300
 * - regular - 400 (default)
 * - medium - 500
 * - semiBold - 600
 * - bold - 700
 *
 * Color shorthands (alternative to color prop):
 * - primary - theme.colors.text.primary (default)
 * - secondary - theme.colors.text.secondary
 *
 * Colors resolve from the active color scheme via the `useTheme` hook.
 *
 * Examples:
 * ```tsx
 * // Using explicit props
 * <Text
 *   size="md"
 *   weight="semiBold"
 *   color={theme.colors.text.primary}
 * >
 *   Hello World
 * </Text>
 *
 * // Using shorthands
 * <Text md semiBold primary>Hello World</Text>
 *
 * // Mixing styles
 * <Text size="lg" bold secondary>Hello World</Text>
 * ```
 */
interface TypographyBaseProps extends SizeProps, WeightProps, ColorProps {
  color?: string;
  children: React.ReactNode;
  size?: TextSize;
  weight?: FontWeight;
  testID?: string;
}

export const DISPLAY_SIZES = {
  xl: { fontSize: 56, lineHeight: 64 },
  lg: { fontSize: 48, lineHeight: 56 },
  md: { fontSize: 40, lineHeight: 48 },
  sm: { fontSize: 32, lineHeight: 40 },
  xs: { fontSize: 24, lineHeight: 32 },
} as const;

export const TEXT_SIZES = {
  xl: { fontSize: 20, lineHeight: 28 },
  lg: { fontSize: 18, lineHeight: 26 },
  md: { fontSize: 16, lineHeight: 24 },
  sm: { fontSize: 14, lineHeight: 22 },
  xs: { fontSize: 12, lineHeight: 20 },
} as const;

/**
 * Figma's Text/SM and Text/XS line heights, 14/20 and 12/18: 2pt tighter than
 * `TEXT_SIZES`, which the rest of the app keeps. For the screens whose
 * designs set them; apply with `tightLineHeight`.
 */
export const TIGHT_LINE_HEIGHTS = { sm: 20, xs: 18 } as const;

/** A `style` setting Figma's tighter line height for `sm` or `xs` text. */
export const tightLineHeight = (size: keyof typeof TIGHT_LINE_HEIGHTS) => ({
  lineHeight: fsValue(TIGHT_LINE_HEIGHTS[size]),
});

export type DisplaySize = keyof typeof DISPLAY_SIZES;
export type TextSize = keyof typeof TEXT_SIZES;

type SizeShorthand = TextSize;
type WeightShorthand = FontWeight;

// Create union type of all size shorthands
type SizeProps = {
  [K in SizeShorthand as K]?: boolean;
};

// Create union type of all weight shorthands
type WeightProps = {
  [K in WeightShorthand as K]?: boolean;
};

// Add color shorthands
type ColorProps = {
  primary?: boolean;
  secondary?: boolean;
};

// Get size from props, with priority to explicit prop
const getSize = <T extends string>(
  props: { size?: T } & SizeProps,
  defaultSize: T,
): T => {
  if (props.size) return props.size;
  if (props.xl) return "xl" as T;
  if (props.lg) return "lg" as T;
  if (props.md) return "md" as T;
  if (props.sm) return "sm" as T;
  if (props.xs) return "xs" as T;
  return defaultSize;
};

// Get weight from props, with priority to explicit prop
const getWeight = (
  props: { weight?: FontWeight } & WeightProps,
  defaultWeight: FontWeight,
): FontWeight => {
  if (props.weight) return props.weight;
  if (props.bold) return "bold";
  if (props.semiBold) return "semiBold";
  if (props.medium) return "medium";
  if (props.regular) return "regular";
  if (props.light) return "light";
  return defaultWeight;
};

// Get color from props, with priority to explicit prop
const getColor = (
  props: { color?: string } & ColorProps,
  theme: Theme,
): string => {
  if (props.color) return props.color;
  if (props.secondary) return theme.colors.text.secondary;
  return theme.colors.text.primary;
};

// =============================================================================
// Base styled components
// =============================================================================

const BaseText = styled(RNText)<{
  $weight: FontWeight;
  $color: string;
  $family?: FontFamily;
}>`
  font-family: ${({
    $family = "inter",
    $weight,
  }: {
    $family?: FontFamily;
    $weight: FontWeight;
  }) => fontFamilyFor($family, $weight)};
  font-weight: ${({
    $family = "inter",
    $weight,
  }: {
    $family?: FontFamily;
    $weight: FontWeight;
  }) => fontWeightFor($family, $weight)};
  color: ${({ $color }: { $color: string }) => $color};
`;

// =============================================================================
// Display
// =============================================================================

export interface DisplayProps extends TypographyBaseProps {
  size?: TextSize;
  /** Typeface; defaults to Inter. */
  family?: FontFamily;
  style?: StyleProp<TextStyle>;
  adjustsFontSizeToFit?: boolean;
  numberOfLines?: number;
  minimumFontScale?: number;
}

const StyledDisplay = styled(BaseText)<{ $size: DisplaySize }>`
  font-size: ${({ $size }: { $size: DisplaySize }) =>
    fs(DISPLAY_SIZES[$size].fontSize)};
  line-height: ${({ $size }: { $size: DisplaySize }) =>
    fs(DISPLAY_SIZES[$size].lineHeight)};
`;

/**
 * Display component for large, prominent text elements
 *
 * Sizes (fontSize/lineHeight):
 * - xl: 56px/64px - Main headlines
 * - lg: 48px/56px - Secondary headlines
 * - md: 40px/48px - Section headers
 * - sm: 32px/40px - Subsection headers (default)
 * - xs: 24px/32px - Smallest display text
 *
 * Responsive props:
 * - adjustsFontSizeToFit: Automatically scales text to fit available space
 * - numberOfLines: Limits text to specified number of lines
 * - minimumFontScale: Sets minimum scale factor (0.0 - 1.0) for font scaling
 *
 * @example
 * ```tsx
 * // Extra large bold display text
 * <Display xl bold>Welcome</Display>
 *
 * // Medium display with secondary color
 * <Display md secondary>Section Title</Display>
 *
 * // Responsive text that scales to fit in one line
 * <Display
 *   xl
 *   medium
 *   adjustsFontSizeToFit
 *   numberOfLines={1}
 *   minimumFontScale={0.6}
 * >
 *   Very long amount: 1,234,567.89 XLM
 * </Display>
 *
 * // Explicit props with custom color
 * <Display
 *   size="lg"
 *   weight="semiBold"
 *   color={theme.colors.status.success}
 * >
 *   Custom Display
 * </Display>
 * ```
 */
export const Display: React.FC<DisplayProps> = ({
  size,
  weight,
  family,
  color,
  children,
  adjustsFontSizeToFit,
  numberOfLines,
  minimumFontScale,
  ...props
}) => {
  const theme = useTheme();

  return (
    <StyledDisplay
      $size={getSize({ size, ...props }, "sm")}
      $weight={getWeight({ weight, ...props }, "regular")}
      $family={family}
      $color={getColor({ color, ...props }, theme)}
      adjustsFontSizeToFit={adjustsFontSizeToFit}
      numberOfLines={numberOfLines}
      minimumFontScale={minimumFontScale}
      {...props}
    >
      {children}
    </StyledDisplay>
  );
};

// =============================================================================
// Text
// =============================================================================

export interface TextProps extends TypographyBaseProps {
  size?: TextSize;
  /** Forwarded to the native Text, for callers that must measure the text. */
  onLayout?: (event: LayoutChangeEvent) => void;
  isVerticallyCentered?: boolean;
  url?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  onPress?: () => void;
  textAlign?: "left" | "center" | "right";
  /**
   * Forwarded to the native Text so interactive spans (e.g. an inline
   * "Learn more" link) can announce themselves to screen readers.
   */
  accessibilityRole?: AccessibilityRole;
  /**
   * Forwarded to the native Text. Lets a block built from many nested spans
   * still be announced as one value rather than as a run of fragments.
   */
  accessibilityLabel?: string;
}

const StyledText = styled(BaseText)<{
  $size: TextSize;
  $isVerticallyCentered?: boolean;
  $textAlign?: "left" | "center" | "right";
}>`
  font-size: ${({ $size }: { $size: TextSize }) =>
    fs(TEXT_SIZES[$size].fontSize)};
  line-height: ${({ $size }: { $size: TextSize }) =>
    fs(TEXT_SIZES[$size].lineHeight)};
  // The longhand: the text-decoration shorthand also sets the decoration
  // color to black, and iOS then paints any underline black, whatever the
  // text color
  text-decoration-line: none;
  text-align: ${({
    $textAlign,
  }: {
    $textAlign?: "left" | "center" | "right";
  }) => $textAlign || "left"};
  // This will make sure button titles are vertically centered,
  // but we should avoid using this for long copies since the fixed
  // height prevents line breaks
  ${({
    $isVerticallyCentered,
    $size,
  }: {
    $isVerticallyCentered?: boolean;
    $size: TextSize;
  }) =>
    $isVerticallyCentered
      ? `
  display: flex;
  align-items: center;
  height: ${fs(TEXT_SIZES[$size].lineHeight)};
      `
      : ""};
`;

/**
 * Text component for general purpose text content
 *
 * Sizes (fontSize/lineHeight):
 * - xl: 20px/28px - Emphasized body text
 * - lg: 18px/26px - Large body text
 * - md: 16px/24px - Default body text
 * - sm: 14px/22px - Secondary text, captions
 * - xs: 12px/20px - Small labels, footnotes
 *
 * Additional props:
 * @prop {boolean} [isVerticallyCentered] - Centers text vertically (useful for button titles)
 *
 * @example
 * ```tsx
 * // Basic body text
 * <Text md>Regular body text</Text>
 *
 * // Small secondary color text
 * <Text sm secondary>Caption text</Text>
 *
 * // Explicit props with custom color
 * <Text
 *   size="lg"
 *   weight="bold"
 *   color={theme.colors.status.warning}
 * >
 *   Custom Text
 * </Text>
 * ```
 */
export const Text: React.FC<TextProps> = ({
  size,
  weight,
  color,
  children,
  isVerticallyCentered = false,
  url,
  onPress,
  textAlign,
  ...props
}) => {
  const { open: openInAppBrowser } = useInAppBrowser();
  const theme = useTheme();

  const handleOnPressUrl = () => {
    if (url) {
      openInAppBrowser(url);
    }
  };

  return (
    <StyledText
      $size={getSize({ size, ...props }, "md")}
      $weight={getWeight({ weight, ...props }, "regular")}
      $color={getColor({ color, ...props }, theme)}
      $isVerticallyCentered={isVerticallyCentered}
      $textAlign={textAlign}
      {...(url && { onPress: () => handleOnPressUrl() })}
      {...(!url && onPress && { onPress: () => onPress() })}
      {...props}
    >
      {children}
    </StyledText>
  );
};
