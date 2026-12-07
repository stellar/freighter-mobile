import { PromoBannerCard } from "components/promoBanner/PromoBannerCard";
import { pxValue } from "helpers/dimensions";
import { PromoBanner } from "helpers/promoBanner";
import useColors from "hooks/useColors";
import React, { useCallback, useEffect, useState } from "react";
import {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";

const DOT_SIZE = 6;
const DOT_GAP = 6;
const DOTS_MARGIN_TOP = 8;

const styles = StyleSheet.create({
  dots: {
    flexDirection: "row",
    justifyContent: "center",
    gap: pxValue(DOT_GAP),
    marginTop: pxValue(DOTS_MARGIN_TOP),
  },
  dot: {
    width: pxValue(DOT_SIZE),
    height: pxValue(DOT_SIZE),
    borderRadius: pxValue(DOT_SIZE / 2),
  },
});

interface PromoBannerCarouselProps {
  // Already filtered and sorted: highest priority first.
  banners: PromoBanner[];
  onPress: (banner: PromoBanner) => void;
  onDismiss: (banner: PromoBanner) => void;
  // Reports the card in view, for the viewed event.
  onActiveIndexChange?: (index: number) => void;
}

/**
 * Home's banner slot. One banner is a single card. More than one become
 * pages the user swipes between, with a dot per banner under them.
 */
export const PromoBannerCarousel: React.FC<PromoBannerCarouselProps> = ({
  banners,
  onPress,
  onDismiss,
  onActiveIndexChange,
}) => {
  const { themeColors } = useColors();
  const [pageWidth, setPageWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const lastIndex = banners.length - 1;
  // A dismissal can leave the index past the end.
  const shownIndex = Math.min(activeIndex, Math.max(lastIndex, 0));

  const hasPages = banners.length > 1;

  // Without pages the scroll view unmounts, and the next one starts at the
  // first card.
  useEffect(() => {
    if (!hasPages) {
      setActiveIndex(0);
    }
  }, [hasPages]);

  useEffect(() => {
    onActiveIndexChange?.(shownIndex);
  }, [shownIndex, onActiveIndexChange]);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    setPageWidth(event.nativeEvent.layout.width);
  }, []);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (pageWidth <= 0) {
        return;
      }
      // Half a page in, the next card is the one mostly in view.
      setActiveIndex(Math.round(event.nativeEvent.contentOffset.x / pageWidth));
    },
    [pageWidth],
  );

  if (banners.length === 0) {
    return null;
  }

  if (banners.length === 1) {
    return (
      <View testID="promo-banner-carousel">
        <PromoBannerCard
          banner={banners[0]}
          onPress={onPress}
          onDismiss={onDismiss}
        />
      </View>
    );
  }

  return (
    <View testID="promo-banner-carousel" onLayout={handleLayout}>
      <ScrollView
        testID="promo-banner-carousel-scroll"
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
      >
        {banners.map((banner) => (
          <View key={banner.id} style={{ width: pageWidth }}>
            <PromoBannerCard
              banner={banner}
              onPress={onPress}
              onDismiss={onDismiss}
            />
          </View>
        ))}
      </ScrollView>
      <View testID="promo-banner-carousel-dots" style={styles.dots}>
        {banners.map((banner, index) => (
          <View
            key={banner.id}
            testID={`promo-banner-carousel-dot-${index}`}
            style={[
              styles.dot,
              {
                backgroundColor:
                  index === shownIndex
                    ? themeColors.foreground.primary
                    : themeColors.gray[6],
              },
            ]}
          />
        ))}
      </View>
    </View>
  );
};
