import { PromoBannerCard } from "components/promoBanner/PromoBannerCard";
import { pxValue } from "helpers/dimensions";
import { PromoBanner } from "helpers/promoBanner";
import useColors from "hooks/useColors";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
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
  // Reports the card in view.
  onActiveIndexChange?: (index: number) => void;
  // Reports a card at least half of which is on screen, with its place in
  // the carousel. Called again on every check, so the caller dedupes.
  onCardViewed?: (banner: PromoBanner, position: number) => void;
  // False while Home is not the screen in front, when nothing is viewed.
  isActive?: boolean;
  // Changes when the card may have come into view by other means, such as
  // Home scrolling, so the card is checked again.
  viewCheckKey?: number;
}

/**
 * Whether at least half of a box is inside the window, top to bottom. The
 * carousel shows one card at a time, so side to side the active card always
 * is.
 */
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
 * Home's banner slot. One banner is a single card. More than one become
 * pages the user swipes between, with a dot per banner under them.
 */
export const PromoBannerCarousel: React.FC<PromoBannerCarouselProps> = ({
  banners,
  onPress,
  onDismiss,
  onActiveIndexChange,
  onCardViewed,
  isActive = true,
  viewCheckKey = 0,
}) => {
  const { themeColors } = useColors();
  const { height: windowHeight } = useWindowDimensions();
  // The cards alone, without the dots under them: the dots would count
  // toward the half that has to be on screen.
  const cardsRef = useRef<View>(null);
  const [layoutVersion, setLayoutVersion] = useState(0);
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

  // A shorter list moves the scroll view to its new last card. The stored
  // index follows, or it would point past that card when the list grows.
  useEffect(() => {
    setActiveIndex((index) => Math.min(index, Math.max(lastIndex, 0)));
  }, [lastIndex]);

  useEffect(() => {
    onActiveIndexChange?.(shownIndex);
  }, [shownIndex, onActiveIndexChange]);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    setPageWidth(event.nativeEvent.layout.width);
    setLayoutVersion((version) => version + 1);
  }, []);

  // Checks the card in view each time it changes, the carousel is laid out,
  // Home comes back to the front, or the caller asks for another look.
  const shownBanner = banners[shownIndex];
  useEffect(() => {
    if (!isActive || !shownBanner || !onCardViewed || layoutVersion === 0) {
      return;
    }
    cardsRef.current?.measureInWindow((_x, y, _width, height) => {
      if (isHalfVisible(y, height, windowHeight)) {
        onCardViewed(shownBanner, shownIndex);
      }
    });
  }, [
    isActive,
    shownBanner,
    shownIndex,
    onCardViewed,
    layoutVersion,
    windowHeight,
    viewCheckKey,
  ]);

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
      <View
        ref={cardsRef}
        testID="promo-banner-carousel"
        onLayout={handleLayout}
      >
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
      <View ref={cardsRef} testID="promo-banner-carousel-cards">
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
      </View>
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
