import React, { useId } from "react";
import { View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

/**
 * The backdrop of a footer pinned over scrolling content, as `HeaderFade` is
 * a header's: `color` fading in over the top `fadeHeight` points, then solid
 * to the bottom, so the content dissolves before the footer's first line.
 *
 * Fills its parent, behind its siblings; it takes no touches. Give the parent
 * a top padding of `fadeHeight`, so its content starts where the fade ends.
 */
export const FooterFade: React.FC<{ color: string; fadeHeight: number }> = ({
  color,
  fadeHeight,
}) => {
  const gradientId = `footer-fade-${useId().replace(/:/g, "")}`;

  return (
    <>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          left: 0,
          height: fadeHeight,
        }}
      >
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={color} stopOpacity={0} />
              <Stop offset="1" stopColor={color} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${gradientId})`} />
        </Svg>
      </View>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: fadeHeight,
          right: 0,
          bottom: 0,
          left: 0,
          backgroundColor: color,
        }}
      />
    </>
  );
};

export default FooterFade;
