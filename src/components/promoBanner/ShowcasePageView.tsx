import { useIsFocused } from "@react-navigation/native";
import { CustomHeaderButton } from "components/layout/CustomHeaderButton";
import { NavigationHeaderBar } from "components/layout/CustomNavigationHeader";
import { HeaderFade } from "components/layout/HeaderFade";
import { BannerBackground } from "components/promoBanner/BannerBackground";
import { ShowcaseHero } from "components/promoBanner/ShowcaseHero";
import { ShowcaseItemSection } from "components/promoBanner/ShowcaseItemSection";
import {
  getBannerThemeLayers,
  getBannerToneColors,
  PAGE_GLOW,
} from "components/promoBanner/bannerTheme";
import { getScrollCueTargetY } from "components/promoBanner/scrollCue";
import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { BannerActionAvailability } from "helpers/bannerActionAvailability";
import { pxValue } from "helpers/dimensions";
import {
  BannerAction,
  BannerTextTone,
  PromoBanner,
  ShowcasePage,
} from "helpers/promoBanner";
import { useBannerText } from "hooks/useBannerText";
import useColors from "hooks/useColors";
import React, { useCallback, useId, useMemo, useRef, useState } from "react";
import {
  Image,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  useColorScheme,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

// A button leaves the page or covers it, so a second tap in quick
// succession would open a second tab, screen or browser.
const ACTION_GUARD_MS = 1000;
const FOOTER_ICON_SIZE = 18;
// The share of an image theme's image, at its bottom, that fades into the
// background color.
const IMAGE_FADE_SHARE = 0.35;

const styles = StyleSheet.create({
  page: {
    flex: 1,
  },
  bar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  themeImage: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    overflow: "hidden",
  },
  footerLink: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    gap: pxValue(8),
    marginTop: pxValue(8),
  },
  footerLinkDisabled: {
    opacity: 0.5,
  },
});

export interface ShowcaseScrollInfo {
  offsetY: number;
  contentHeight: number;
  viewportHeight: number;
}

interface ShowcasePageViewProps {
  banner: PromoBanner;
  page: ShowcasePage;
  onClose: () => void;
  // `ctaId` is the id of the button or footer link that was tapped.
  onAction: (action: BannerAction, ctaId: string) => void;
  // How to offer a button or the footer link. Without it all are usable.
  getActionAvailability?: (action: BannerAction) => BannerActionAvailability;
  onScrollInfo?: (info: ShowcaseScrollInfo) => void;
  // Time the route takes to fade in, which the entrance waits out.
  entranceDelayMs?: number;
}

/**
 * The showcase layout of a banner's expanded page: a hero one screen tall,
 * the rows with their buttons, and a footer link. It draws from the banner
 * it is given, so the preview panel can show a payload that is not live.
 *
 * A `color` theme stays fixed to the window while the content scrolls over
 * it. An `image` theme's image spans the top of the page, scrolls with the
 * content and fades into the background color. Without a theme the page
 * uses the app's background and follows the user's theme.
 */
export const ShowcasePageView: React.FC<ShowcasePageViewProps> = ({
  banner,
  page,
  onClose,
  onAction,
  getActionAvailability,
  onScrollInfo,
  entranceDelayMs,
}) => {
  const fadeId = useId();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const { themeColors } = useColors();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const deviceScheme = useColorScheme() ?? DEFAULT_COLOR_SCHEME;
  const bannerText = useBannerText(banner.id);
  const lastActionAt = useRef(0);
  const scrollRef = useRef<ScrollView>(null);
  const cueY = useRef(0);
  const barBottom = useRef(0);
  const [isScrolled, setIsScrolled] = useState(false);
  const [failedImageUrl, setFailedImageUrl] = useState<string>();

  // With no theme the text takes the tone that reads on the app's own page.
  const deviceTone: BannerTextTone = deviceScheme === "dark" ? "light" : "dark";
  const layers = useMemo(
    () => getBannerThemeLayers(page.theme, { tone: deviceTone }),
    [page.theme, deviceTone],
  );
  const { tone } = layers;
  const toneColors = getBannerToneColors(tone);
  const pageColor = layers.backgroundColor ?? themeColors.background.primary;
  // The image is part of the scroll content, so the fixed layers leave it out.
  const fixedLayers = useMemo(
    () => ({ ...layers, imageUrl: undefined }),
    [layers],
  );
  const showsThemeImage =
    !!layers.imageUrl && failedImageUrl !== layers.imageUrl;

  // The scroll view's sizes, so how much of the page is in view can be
  // reported before the first scroll event.
  const scrollInfo = useRef<ShowcaseScrollInfo>({
    offsetY: 0,
    contentHeight: 0,
    viewportHeight: 0,
  });
  const reportScrollInfo = useCallback(
    (change: Partial<ShowcaseScrollInfo>) => {
      scrollInfo.current = { ...scrollInfo.current, ...change };
      const { contentHeight, viewportHeight } = scrollInfo.current;
      if (contentHeight > 0 && viewportHeight > 0) {
        onScrollInfo?.(scrollInfo.current);
      }
    },
    [onScrollInfo],
  );

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } =
        event.nativeEvent;
      setIsScrolled(contentOffset.y > 0);
      reportScrollInfo({
        offsetY: contentOffset.y,
        contentHeight: contentSize.height,
        viewportHeight: layoutMeasurement.height,
      });
    },
    [reportScrollInfo],
  );

  const handleCuePress = useCallback(() => {
    scrollRef.current?.scrollTo({
      y: getScrollCueTargetY(cueY.current, barBottom.current),
      animated: true,
    });
  }, []);

  const runOnce = useCallback((action: () => void) => {
    const now = Date.now();
    if (now - lastActionAt.current < ACTION_GUARD_MS) {
      return;
    }
    lastActionAt.current = now;
    action();
  }, []);

  const handleAction = useCallback(
    (action: BannerAction, ctaId: string) =>
      runOnce(() => onAction(action, ctaId)),
    [runOnce, onAction],
  );

  const { footer_link: footerLink } = page;
  const footerAvailability =
    (footerLink && getActionAvailability?.(footerLink.action)) ?? "available";
  const imageFadeHeight = windowHeight * IMAGE_FADE_SHARE;

  return (
    <View
      testID="promo-banner-page"
      style={[styles.page, { backgroundColor: pageColor }]}
    >
      {/* Only while the page is on top, so a screen pushed over it gets the
          theme's status bar back. */}
      {isFocused && (
        <StatusBar
          barStyle={tone === "light" ? "light-content" : "dark-content"}
        />
      )}

      {page.theme !== undefined && (
        <BannerBackground
          testID="promo-banner-page-background"
          layers={fixedLayers}
          glowSpec={PAGE_GLOW}
        />
      )}

      <ScrollView
        ref={scrollRef}
        testID="promo-banner-page-scroll"
        onScroll={handleScroll}
        scrollEventThrottle={16}
        onLayout={(event: LayoutChangeEvent) =>
          reportScrollInfo({ viewportHeight: event.nativeEvent.layout.height })
        }
        onContentSizeChange={(_width: number, height: number) =>
          reportScrollInfo({ contentHeight: height })
        }
      >
        {showsThemeImage && (
          <View
            testID="promo-banner-page-image"
            pointerEvents="none"
            style={[styles.themeImage, { height: windowHeight }]}
          >
            <Image
              source={{ uri: layers.imageUrl }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
              onError={() => setFailedImageUrl(layers.imageUrl)}
            />
            {/* The image's last stretch fades into the fill, so the rows
                sit on a solid color. */}
            <Svg
              width={windowWidth}
              height={imageFadeHeight}
              style={{ position: "absolute", bottom: 0, left: 0 }}
            >
              <Defs>
                <LinearGradient id={fadeId} x1={0} y1={0} x2={0} y2={1}>
                  <Stop offset={0} stopColor={pageColor} stopOpacity={0} />
                  <Stop offset={1} stopColor={pageColor} stopOpacity={1} />
                </LinearGradient>
              </Defs>
              <Rect
                width={windowWidth}
                height={imageFadeHeight}
                fill={`url(#${fadeId})`}
              />
            </Svg>
          </View>
        )}

        <ShowcaseHero
          hero={page.hero}
          tone={tone}
          bannerText={bannerText}
          entranceDelayMs={entranceDelayMs}
          onCuePress={handleCuePress}
          onCueLayout={(y) => {
            cueY.current = y;
          }}
        />

        <View style={{ paddingBottom: pxValue(32) + insets.bottom }}>
          {page.items.map((item, index) => (
            <ShowcaseItemSection
              // Rows have no id, and their order never changes on a page.
              // eslint-disable-next-line react/no-array-index-key
              key={index}
              item={item}
              tone={tone}
              bannerText={bannerText}
              onButtonPress={(button) => handleAction(button.action, button.id)}
              getActionAvailability={getActionAvailability}
            />
          ))}

          {footerLink !== undefined && footerAvailability !== "hidden" && (
            <TouchableOpacity
              testID="promo-banner-footer-link"
              style={[
                styles.footerLink,
                footerAvailability === "disabled" && styles.footerLinkDisabled,
              ]}
              disabled={footerAvailability === "disabled"}
              onPress={() => handleAction(footerLink.action, footerLink.id)}
              accessibilityRole={
                footerLink.action.type === "url" ? "link" : "button"
              }
            >
              <Text md medium color={toneColors.textSecondary}>
                {bannerText(footerLink.label)}
              </Text>
              {footerLink.action.type === "url" && (
                <Icon.ArrowUpRight
                  size={pxValue(FOOTER_ICON_SIZE)}
                  color={toneColors.icon}
                />
              )}
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>

      <View
        testID="promo-banner-page-bar"
        style={styles.bar}
        onLayout={(event: LayoutChangeEvent) => {
          barBottom.current = event.nativeEvent.layout.height;
        }}
      >
        {/* Once content scrolls up under the bar, a themed page fills the
            bar with its background color. An unthemed one gets Home's
            header fade. */}
        {isScrolled && layers.backgroundColor !== undefined && (
          <View
            testID="promo-banner-page-bar-fill"
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: layers.backgroundColor },
            ]}
          />
        )}
        {isScrolled && layers.backgroundColor === undefined && <HeaderFade />}
        <NavigationHeaderBar
          isTransparent
          right={
            <CustomHeaderButton
              position="right"
              variant="close"
              iconColor={toneColors.textPrimary}
              onPress={onClose}
              testID="promo-banner-page-close"
            />
          }
        />
      </View>
    </View>
  );
};
