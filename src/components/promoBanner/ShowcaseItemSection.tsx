import { BannerButtonStack } from "components/promoBanner/BannerButtonStack";
import { BannerRemoteImage } from "components/promoBanner/BannerRemoteImage";
import { getBannerToneColors } from "components/promoBanner/bannerTheme";
import { Text } from "components/sds/Typography";
import { DEFAULT_PADDING } from "config/constants";
import { BannerActionAvailability } from "helpers/bannerActionAvailability";
import { pxValue } from "helpers/dimensions";
import {
  BannerAction,
  BannerButton,
  BannerTextTone,
  ShowcaseItem,
} from "helpers/promoBanner";
import { BannerTextResolver } from "hooks/useBannerText";
import React from "react";
import { StyleSheet, View } from "react-native";

const ICON_SIZE = 40;

const styles = StyleSheet.create({
  section: {
    padding: pxValue(DEFAULT_PADDING),
    gap: pxValue(24),
  },
  info: {
    gap: pxValue(8),
  },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: pxValue(16),
  },
  headingText: {
    flex: 1,
  },
});

interface ShowcaseItemSectionProps {
  item: ShowcaseItem;
  tone: BannerTextTone;
  bannerText: BannerTextResolver;
  onButtonPress: (button: BannerButton) => void;
  // How to offer a button. Without it every button is usable.
  getActionAvailability?: (action: BannerAction) => BannerActionAvailability;
}

/**
 * One row of the showcase page: an optional icon beside the title and
 * subtitle, an optional description, then the row's buttons stacked.
 */
export const ShowcaseItemSection: React.FC<ShowcaseItemSectionProps> = ({
  item,
  tone,
  bannerText,
  onButtonPress,
  getActionAvailability,
}) => {
  const toneColors = getBannerToneColors(tone);

  return (
    <View style={styles.section}>
      <View style={styles.info}>
        <View style={styles.heading}>
          {item.icon_url !== undefined && (
            // Decorative: the title beside it names the row.
            <BannerRemoteImage
              url={item.icon_url}
              width={pxValue(ICON_SIZE)}
              height={pxValue(ICON_SIZE)}
            />
          )}
          <View style={styles.headingText}>
            <Text xl semiBold color={toneColors.textPrimary}>
              {bannerText(item.title)}
            </Text>
            {item.subtitle !== undefined && (
              <Text sm medium color={toneColors.textSecondary}>
                {bannerText(item.subtitle)}
              </Text>
            )}
          </View>
        </View>
        {item.description !== undefined && (
          <Text sm medium color={toneColors.textSecondary}>
            {bannerText(item.description)}
          </Text>
        )}
      </View>

      <BannerButtonStack
        buttons={item.buttons}
        tone={tone}
        bannerText={bannerText}
        onButtonPress={onButtonPress}
        getActionAvailability={getActionAvailability}
      />
    </View>
  );
};
