import { PromoBannerCard } from "components/promoBanner/PromoBannerCard";
import { PromoBanner } from "helpers/promoBanner";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";

interface PromoBannerSlotProps {
  banner: PromoBanner;
  onPress: (banner: PromoBanner) => void;
  onDismiss: (banner: PromoBanner) => void;
  // Reports the card when at least half of it is on screen. Called again on
  // every check, so the caller dedupes.
  onCardViewed?: (banner: PromoBanner) => void;
  // False while Home is not the screen in front, when nothing is viewed.
  isActive?: boolean;
  // Changes when the card may have come into view by other means, such as
  // Home scrolling, so the card is checked again.
  viewCheckKey?: number;
}

/** Whether at least half of a box is inside the window, top to bottom. */
export const isHalfVisible = (
  y: number,
  height: number,
  windowHeight: number,
): boolean => {
  if (height <= 0) {
    return false;
  }
  const visible = Math.min(y + height, windowHeight) - Math.max(y, 0);

  return visible >= height / 2;
};

/**
 * Home's banner slot. It draws one card. The list of live banners, their
 * order and their dismissals are kept by the code that feeds this, so a
 * layout for several banners can take this component's place.
 */
export const PromoBannerSlot: React.FC<PromoBannerSlotProps> = ({
  banner,
  onPress,
  onDismiss,
  onCardViewed,
  isActive = true,
  viewCheckKey = 0,
}) => {
  const { height: windowHeight } = useWindowDimensions();
  const containerRef = useRef<View>(null);
  const [layoutVersion, setLayoutVersion] = useState(0);

  const handleLayout = useCallback(() => {
    setLayoutVersion((version) => version + 1);
  }, []);

  // Checks the card each time it changes, the slot is laid out, Home comes
  // back to the front, or the caller asks for another look.
  useEffect(() => {
    if (!isActive || !onCardViewed || layoutVersion === 0) {
      return;
    }
    containerRef.current?.measureInWindow((_x, y, _width, height) => {
      if (isHalfVisible(y, height, windowHeight)) {
        onCardViewed(banner);
      }
    });
  }, [
    isActive,
    banner,
    onCardViewed,
    layoutVersion,
    windowHeight,
    viewCheckKey,
  ]);

  return (
    <View ref={containerRef} testID="promo-banner-slot" onLayout={handleLayout}>
      <PromoBannerCard
        banner={banner}
        onPress={onPress}
        onDismiss={onDismiss}
      />
    </View>
  );
};
