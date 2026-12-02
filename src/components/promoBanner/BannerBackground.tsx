import {
  BannerGlowSpec,
  BannerThemeLayers,
  getGlowCenter,
  getGlowFalloff,
  getGradientLine,
} from "components/promoBanner/bannerTheme";
import { pxValue } from "helpers/dimensions";
import React, { useId, useState } from "react";
import { Image, LayoutChangeEvent, StyleSheet, View } from "react-native";
import Svg, {
  Defs,
  LinearGradient,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";

const styles = StyleSheet.create({
  fill: {
    ...StyleSheet.absoluteFillObject,
    overflow: "hidden",
  },
});

interface BannerBackgroundProps {
  layers: BannerThemeLayers;
  // The glow's size on this surface. Fixed by the app, never by the payload.
  glowSpec: BannerGlowSpec;
  testID?: string;
}

/**
 * The background of a banner surface, bottom to top: the fill, the image,
 * the gradient and the glow. It fills its parent and takes no touches. The
 * gradient and the glow are drawn with react-native-svg.
 */
export const BannerBackground: React.FC<BannerBackgroundProps> = ({
  layers,
  glowSpec,
  testID = "promo-banner-background",
}) => {
  const id = useId();
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [failedImageUrl, setFailedImageUrl] = useState<string>();
  const { backgroundColor, imageUrl, gradient, glow } = layers;

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((current) =>
      current?.width === width && current.height === height
        ? current
        : { width, height },
    );
  };

  const showsImage = !!imageUrl && failedImageUrl !== imageUrl;
  const gradientLine =
    gradient && size
      ? getGradientLine(gradient.angle, size.width, size.height)
      : undefined;
  const glowCenter =
    glow && size
      ? getGlowCenter(
          glow.position,
          pxValue(glowSpec.inset),
          size.width,
          size.height,
        )
      : undefined;
  const glowFalloff = getGlowFalloff(glowSpec);

  return (
    <View
      testID={testID}
      pointerEvents="none"
      style={[styles.fill, { backgroundColor }]}
      onLayout={handleLayout}
    >
      {showsImage && (
        // The fill under it shows while the image loads and if it fails.
        <Image
          testID={`${testID}-image`}
          source={{ uri: imageUrl }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          onError={() => setFailedImageUrl(imageUrl)}
        />
      )}
      {size && (gradientLine || glowCenter) && (
        <Svg
          testID={`${testID}-layers`}
          width={size.width}
          height={size.height}
          style={StyleSheet.absoluteFill}
        >
          <Defs>
            {gradient && gradientLine && backgroundColor && (
              <LinearGradient
                id={`${id}-gradient`}
                gradientUnits="userSpaceOnUse"
                x1={gradientLine.x1}
                y1={gradientLine.y1}
                x2={gradientLine.x2}
                y2={gradientLine.y2}
              >
                <Stop offset={0} stopColor={backgroundColor} />
                <Stop offset={1} stopColor={gradient.to} />
              </LinearGradient>
            )}
            {glow && glowCenter && (
              // A disc that fades out past its edge stands in for a blur.
              <RadialGradient
                id={`${id}-glow`}
                gradientUnits="userSpaceOnUse"
                cx={glowCenter.cx}
                cy={glowCenter.cy}
                r={pxValue(glowFalloff.radius)}
                fx={glowCenter.cx}
                fy={glowCenter.cy}
              >
                {glowFalloff.stops.map((stop) => (
                  <Stop
                    key={stop.offset}
                    offset={stop.offset}
                    stopColor={glow.color}
                    stopOpacity={glow.opacity * stop.strength}
                  />
                ))}
              </RadialGradient>
            )}
          </Defs>
          {gradient && gradientLine && backgroundColor && (
            <Rect
              testID={`${testID}-gradient`}
              width={size.width}
              height={size.height}
              fill={`url(#${id}-gradient)`}
            />
          )}
          {glow && glowCenter && (
            <Rect
              testID={`${testID}-glow`}
              width={size.width}
              height={size.height}
              fill={`url(#${id}-glow)`}
            />
          )}
        </Svg>
      )}
    </View>
  );
};
