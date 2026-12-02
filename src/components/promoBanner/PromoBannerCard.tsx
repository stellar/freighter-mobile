import { BannerBackground } from "components/promoBanner/BannerBackground";
import {
  CARD_GLOW,
  getBannerToneColors,
  getCardThemeLayers,
} from "components/promoBanner/bannerTheme";
import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { pxValue } from "helpers/dimensions";
import { PromoBanner } from "helpers/promoBanner";
import useAppTranslation from "hooks/useAppTranslation";
import { useBannerText } from "hooks/useBannerText";
import React, { useMemo } from "react";
import {
  StyleSheet,
  TouchableOpacity,
  useColorScheme,
  View,
} from "react-native";

const CARD_PADDING = 16;
const CARD_RADIUS = 16;
const DISMISS_SIZE = 24;
const DISMISS_INSET = 13;
// The text stops this far short of the ✕.
const TEXT_GAP = 8;
const DISMISS_HIT_SLOP = { top: 12, right: 12, bottom: 12, left: 12 };

const styles = StyleSheet.create({
  card: {
    borderRadius: pxValue(CARD_RADIUS),
    overflow: "hidden",
    // Cards in a carousel stretch to the tallest one.
    flexGrow: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    padding: pxValue(CARD_PADDING),
  },
  textWithDismiss: {
    marginRight: pxValue(
      DISMISS_INSET + DISMISS_SIZE + TEXT_GAP - CARD_PADDING,
    ),
  },
  dismiss: {
    position: "absolute",
    top: pxValue(DISMISS_INSET),
    right: pxValue(DISMISS_INSET),
  },
  // An overlay rather than a border on the card, so nothing inside moves
  // between themes.
  outline: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: pxValue(CARD_RADIUS),
    borderWidth: 1,
  },
});

interface PromoBannerCardProps {
  banner: PromoBanner;
  onPress: (banner: PromoBanner) => void;
  onDismiss: (banner: PromoBanner) => void;
}

/**
 * A remote banner's card on Home. One component draws every theme: the
 * theme only changes the background layers and which text colors are used.
 * In dark mode a thin outline keeps a dark card apart from the black page.
 */
export const PromoBannerCard: React.FC<PromoBannerCardProps> = ({
  banner,
  onPress,
  onDismiss,
}) => {
  const { t } = useAppTranslation();
  const bannerText = useBannerText(banner.id);
  const isDarkMode = (useColorScheme() ?? DEFAULT_COLOR_SCHEME) === "dark";
  const layers = useMemo(
    () => getCardThemeLayers(banner.card.theme),
    [banner.card.theme],
  );
  const toneColors = getBannerToneColors(layers.tone);
  const testID = `promo-banner-card-${banner.id}`;

  return (
    <View testID={testID} style={styles.card}>
      <BannerBackground
        testID={`${testID}-background`}
        layers={layers}
        glowSpec={CARD_GLOW}
      />
      {/* Two sibling buttons, not one nested in the other, so a screen
          reader reaches both. */}
      <TouchableOpacity
        testID={`${testID}-open`}
        style={styles.content}
        onPress={() => onPress(banner)}
        accessibilityRole="button"
      >
        <View style={banner.dismissible && styles.textWithDismiss}>
          <Text lg semiBold color={toneColors.cardTitle}>
            {bannerText(banner.card.title)}
          </Text>
          {banner.card.subtitle !== undefined && (
            <Text sm color={toneColors.cardSubtitle}>
              {bannerText(banner.card.subtitle)}
            </Text>
          )}
        </View>
      </TouchableOpacity>
      {banner.dismissible && (
        <TouchableOpacity
          testID={`${testID}-dismiss`}
          style={styles.dismiss}
          onPress={() => onDismiss(banner)}
          hitSlop={DISMISS_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel={t("promoBanner.dismissAccessibilityLabel")}
        >
          <Icon.X size={pxValue(DISMISS_SIZE)} color={toneColors.cardDismiss} />
        </TouchableOpacity>
      )}
      {isDarkMode && (
        <View
          testID={`${testID}-outline`}
          pointerEvents="none"
          style={[styles.outline, { borderColor: toneColors.outline }]}
        />
      )}
    </View>
  );
};
