import { CustomHeaderButton } from "components/layout/CustomHeaderButton";
import { NavigationHeaderBar } from "components/layout/CustomNavigationHeader";
import { HeaderFade } from "components/layout/HeaderFade";
import React from "react";
import { LayoutChangeEvent, StyleSheet, View } from "react-native";

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
});

interface BannerPageBarProps {
  /** The page has scrolled, so content is passing under the bar. */
  isScrolled: boolean;
  /** The theme's background color. Undefined on a page with no theme. */
  backgroundColor?: string;
  /** The close button's color, from the page's text tone. */
  iconColor: string;
  onClose: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
}

/**
 * The bar over a banner page, with its close button. It is clear while the
 * page is at the top, where the hero art runs up behind the button. Once
 * content scrolls up under it, a themed page fills the bar with its
 * background color, and an unthemed one gets Home's header fade.
 */
export const BannerPageBar: React.FC<BannerPageBarProps> = ({
  isScrolled,
  backgroundColor,
  iconColor,
  onClose,
  onLayout,
}) => (
  <View testID="promo-banner-page-bar" style={styles.bar} onLayout={onLayout}>
    {isScrolled && backgroundColor !== undefined && (
      <View
        testID="promo-banner-page-bar-fill"
        style={[StyleSheet.absoluteFill, { backgroundColor }]}
      />
    )}
    {isScrolled && backgroundColor === undefined && <HeaderFade />}
    <NavigationHeaderBar
      isTransparent
      right={
        <CustomHeaderButton
          position="right"
          variant="close"
          iconColor={iconColor}
          onPress={onClose}
          testID="promo-banner-page-close"
        />
      }
    />
  </View>
);
