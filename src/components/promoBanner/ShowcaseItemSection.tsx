import { BannerRemoteImage } from "components/promoBanner/BannerRemoteImage";
import {
  getBannerToneColors,
  getToneColorScheme,
} from "components/promoBanner/bannerTheme";
import { Button } from "components/sds/Button";
import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import { DEFAULT_PADDING } from "config/constants";
import { pxValue } from "helpers/dimensions";
import {
  BannerButton,
  BannerTextTone,
  ShowcaseItem,
} from "helpers/promoBanner";
import { BannerTextResolver } from "hooks/useBannerText";
import React from "react";
import { StyleSheet, View } from "react-native";

const ICON_SIZE = 40;
const LINK_ICON_SIZE = 16;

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
  actions: {
    gap: pxValue(8),
  },
});

interface ShowcaseItemSectionProps {
  item: ShowcaseItem;
  tone: BannerTextTone;
  bannerText: BannerTextResolver;
  onButtonPress: (button: BannerButton) => void;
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
}) => {
  const toneColors = getBannerToneColors(tone);
  const colorScheme = getToneColorScheme(tone);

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

      <View style={styles.actions}>
        {item.buttons.map((button) => (
          <Button
            key={button.id}
            // The payload's `text` style is the design system's minimal one.
            variant={button.style === "text" ? "minimal" : button.style}
            xl
            isFullWidth
            colorScheme={colorScheme}
            // A web link leaves the app, and the arrow says so.
            icon={
              button.action.type === "url" ? (
                <Icon.ArrowUpRight size={pxValue(LINK_ICON_SIZE)} />
              ) : undefined
            }
            onPress={() => onButtonPress(button)}
            testID={`promo-banner-button-${button.id}`}
          >
            {bannerText(button.label)}
          </Button>
        ))}
      </View>
    </View>
  );
};
