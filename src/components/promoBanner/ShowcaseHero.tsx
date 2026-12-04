import { BannerRemoteImage } from "components/promoBanner/BannerRemoteImage";
import { getBannerToneColors } from "components/promoBanner/bannerTheme";
import { useHeroEntrance } from "components/promoBanner/useHeroEntrance";
import Icon from "components/sds/Icon";
import { Display, Text } from "components/sds/Typography";
import { DEFAULT_PADDING } from "config/constants";
import { pxValue } from "helpers/dimensions";
import { BannerTextTone, ShowcasePage } from "helpers/promoBanner";
import { BannerTextResolver } from "hooks/useBannerText";
import React from "react";
import {
  LayoutChangeEvent,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import Animated from "react-native-reanimated";

// The backdrop's box is wider than a phone, so wide art runs past both side
// edges. The image's box sits over it, centered above the title. Both boxes
// are the app's: art of any size is fitted inside them.
const BACKDROP_BOX = { width: 630, height: 355, top: 155 };
const IMAGE_TOP = 180;
const IMAGE_BOX = { width: 306, height: 299 };
const CUE_ICON_SIZE = 18;

const styles = StyleSheet.create({
  backdropBox: {
    position: "absolute",
    top: pxValue(BACKDROP_BOX.top),
    left: "50%",
    marginLeft: pxValue(-BACKDROP_BOX.width / 2),
    width: pxValue(BACKDROP_BOX.width),
    height: pxValue(BACKDROP_BOX.height),
  },
  imageRow: {
    paddingTop: pxValue(IMAGE_TOP),
    alignItems: "center",
  },
  // Holds the image's place when a hero has a backdrop and no image, so the
  // title stays below the art.
  imageBox: {
    width: pxValue(IMAGE_BOX.width),
    height: pxValue(IMAGE_BOX.height),
  },
  intro: {
    marginTop: pxValue(48),
    paddingHorizontal: pxValue(DEFAULT_PADDING),
    gap: pxValue(8),
  },
  title: {
    letterSpacing: -1.28,
    textAlign: "center",
  },
  // Pushes the cue to the bottom of the first screen when there's room, and
  // lets it follow the intro instead of overlapping it when there isn't,
  // still a default gap away on the shortest screens.
  spacer: {
    flex: 1,
    minHeight: pxValue(DEFAULT_PADDING),
  },
  fill: {
    flexGrow: 1,
  },
  cue: {
    alignItems: "center",
    marginBottom: pxValue(64),
  },
  cueButton: {
    alignItems: "center",
    gap: pxValue(8),
  },
});

interface ShowcaseHeroProps {
  hero: ShowcasePage["hero"];
  tone: BannerTextTone;
  bannerText: BannerTextResolver;
  // Time the route takes to fade in, which the entrance waits out.
  entranceDelayMs?: number;
  // Fills the room it is given instead of standing one screen tall, for a
  // layout that pins something under it.
  fillsParent?: boolean;
  onCuePress?: () => void;
  /** The cue's y within the hero, which starts the scroll content. */
  onCueLayout?: (y: number) => void;
}

/**
 * A page's first screen: the backdrop and the image, the title
 * and subtitle, and the scroll cue at the bottom. At least one screen tall.
 * A part the payload leaves out is not drawn, and the rest keep their place
 * in the entrance.
 */
export const ShowcaseHero: React.FC<ShowcaseHeroProps> = ({
  hero,
  tone,
  bannerText,
  entranceDelayMs,
  fillsParent = false,
  onCuePress,
  onCueLayout,
}) => {
  const { height: windowHeight } = useWindowDimensions();
  const { backdropStyle, imageStyle, introStyle, cueStyle } = useHeroEntrance(
    hero.entrance,
    { startDelayMs: entranceDelayMs },
  );
  const toneColors = getBannerToneColors(tone);
  const hasArt = !!hero.backdrop_url || !!hero.image_url;

  return (
    <View
      testID="promo-banner-hero"
      style={fillsParent ? styles.fill : { minHeight: windowHeight }}
    >
      {hero.backdrop_url !== undefined && (
        <Animated.View
          style={[styles.backdropBox, backdropStyle]}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <BannerRemoteImage
            testID="promo-banner-hero-backdrop"
            url={hero.backdrop_url}
            width={pxValue(BACKDROP_BOX.width)}
            height={pxValue(BACKDROP_BOX.height)}
          />
        </Animated.View>
      )}

      <Animated.View
        style={[styles.imageRow, imageStyle]}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {hero.image_url !== undefined && (
          <BannerRemoteImage
            testID="promo-banner-hero-image"
            url={hero.image_url}
            width={pxValue(IMAGE_BOX.width)}
            height={pxValue(IMAGE_BOX.height)}
          />
        )}
        {hero.image_url === undefined && hasArt && (
          <View style={styles.imageBox} />
        )}
      </Animated.View>

      <Animated.View
        testID="promo-banner-hero-intro"
        style={[styles.intro, introStyle]}
      >
        <Display
          sm
          medium
          family="funnelSans"
          color={toneColors.textPrimary}
          style={styles.title}
        >
          {bannerText(hero.title)}
        </Display>
        {hero.subtitle !== undefined && (
          <Text md color={toneColors.textSecondary} textAlign="center">
            {bannerText(hero.subtitle)}
          </Text>
        )}
      </Animated.View>

      <View testID="promo-banner-hero-spacer" style={styles.spacer} />

      {/* The fade sits on a wrapper: TouchableOpacity animates its own
          opacity on press and would override it. Without a cue the wrapper
          still marks where the first screen ends. */}
      <Animated.View
        style={[hero.scroll_cue !== undefined && styles.cue, cueStyle]}
        onLayout={(event: LayoutChangeEvent) =>
          onCueLayout?.(event.nativeEvent.layout.y)
        }
      >
        {hero.scroll_cue !== undefined && (
          <TouchableOpacity
            testID="promo-banner-hero-cue"
            style={styles.cueButton}
            onPress={onCuePress}
            accessibilityRole="button"
          >
            <Text md medium color={toneColors.textSecondary}>
              {bannerText(hero.scroll_cue)}
            </Text>
            <Icon.ChevronDown
              size={pxValue(CUE_ICON_SIZE)}
              color={toneColors.icon}
            />
          </TouchableOpacity>
        )}
      </Animated.View>
    </View>
  );
};
