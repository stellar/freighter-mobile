import { useIsFocused } from "@react-navigation/native";
import { CustomHeaderButton } from "components/layout/CustomHeaderButton";
import { NavigationHeaderBar } from "components/layout/CustomNavigationHeader";
import { BannerBackground } from "components/promoBanner/BannerBackground";
import { BannerButtonStack } from "components/promoBanner/BannerButtonStack";
import { ShowcaseHero } from "components/promoBanner/ShowcaseHero";
import {
  getBannerThemeLayers,
  getBannerToneColors,
  PAGE_GLOW,
} from "components/promoBanner/bannerTheme";
import {
  BannerScrollInfo,
  useScrollInfoReporter,
} from "components/promoBanner/scrollInfo";
import { DEFAULT_PADDING } from "config/constants";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { BannerActionAvailability } from "helpers/bannerActionAvailability";
import { pxValue } from "helpers/dimensions";
import {
  BannerAction,
  BannerTextTone,
  PromoBanner,
  SpotlightPage,
} from "helpers/promoBanner";
import { useBannerText } from "hooks/useBannerText";
import useColors from "hooks/useColors";
import React, { useCallback, useMemo, useRef } from "react";
import {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StatusBar,
  StyleSheet,
  useColorScheme,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// A button leaves the page or covers it, so a second tap in quick
// succession would open a second sheet, screen or browser.
const ACTION_GUARD_MS = 1000;

const styles = StyleSheet.create({
  page: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  bar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  buttons: {
    paddingHorizontal: pxValue(DEFAULT_PADDING),
    paddingTop: pxValue(16),
  },
});

interface SpotlightPageViewProps {
  banner: PromoBanner;
  page: SpotlightPage;
  onClose: () => void;
  // `ctaId` is the id of the button that was tapped.
  onAction: (action: BannerAction, ctaId: string) => void;
  // How to offer a button. Without it every button is usable.
  getActionAvailability?: (action: BannerAction) => BannerActionAvailability;
  onScrollInfo?: (info: BannerScrollInfo) => void;
  // Time the route takes to fade in, which the entrance waits out.
  entranceDelayMs?: number;
}

/**
 * The spotlight layout of a banner's expanded page: a hero that fills the
 * screen, with the page's buttons pinned to the bottom. The theme covers
 * the whole page and nothing moves over it. On a screen too short for the
 * hero, the hero scrolls and the buttons stay where they are.
 */
export const SpotlightPageView: React.FC<SpotlightPageViewProps> = ({
  banner,
  page,
  onClose,
  onAction,
  getActionAvailability,
  onScrollInfo,
  entranceDelayMs,
}) => {
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const { themeColors } = useColors();
  const deviceScheme = useColorScheme() ?? DEFAULT_COLOR_SCHEME;
  const bannerText = useBannerText(banner.id);
  const lastActionAt = useRef(0);
  const reportScrollInfo = useScrollInfoReporter(onScrollInfo);

  // With no theme the text takes the tone that reads on the app's own page.
  const deviceTone: BannerTextTone = deviceScheme === "dark" ? "light" : "dark";
  const layers = useMemo(
    () => getBannerThemeLayers(page.theme, { tone: deviceTone }),
    [page.theme, deviceTone],
  );
  const { tone } = layers;
  const toneColors = getBannerToneColors(tone);
  const pageColor = layers.backgroundColor ?? themeColors.background.primary;

  const handleAction = useCallback(
    (action: BannerAction, ctaId: string) => {
      const now = Date.now();
      if (now - lastActionAt.current < ACTION_GUARD_MS) {
        return;
      }
      lastActionAt.current = now;
      onAction(action, ctaId);
    },
    [onAction],
  );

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
          layers={layers}
          glowSpec={PAGE_GLOW}
        />
      )}

      <ScrollView
        testID="promo-banner-page-scroll"
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) =>
          reportScrollInfo({ offsetY: event.nativeEvent.contentOffset.y })
        }
        scrollEventThrottle={16}
        onLayout={(event: LayoutChangeEvent) =>
          reportScrollInfo({ viewportHeight: event.nativeEvent.layout.height })
        }
        onContentSizeChange={(_width: number, height: number) =>
          reportScrollInfo({ contentHeight: height })
        }
      >
        <ShowcaseHero
          hero={page.hero}
          tone={tone}
          bannerText={bannerText}
          entranceDelayMs={entranceDelayMs}
          fillsParent
        />
      </ScrollView>

      <View
        testID="promo-banner-page-buttons"
        style={[
          styles.buttons,
          { paddingBottom: pxValue(DEFAULT_PADDING) + insets.bottom },
        ]}
      >
        <BannerButtonStack
          buttons={page.buttons}
          tone={tone}
          bannerText={bannerText}
          onButtonPress={(button) => handleAction(button.action, button.id)}
          getActionAvailability={getActionAvailability}
        />
      </View>

      <View testID="promo-banner-page-bar" style={styles.bar}>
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
