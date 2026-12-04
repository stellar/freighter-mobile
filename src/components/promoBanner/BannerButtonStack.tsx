import { getToneColorScheme } from "components/promoBanner/bannerTheme";
import { Button } from "components/sds/Button";
import Icon from "components/sds/Icon";
import { BannerActionAvailability } from "helpers/bannerActionAvailability";
import { pxValue } from "helpers/dimensions";
import {
  BannerAction,
  BannerButton,
  BannerTextTone,
} from "helpers/promoBanner";
import { BannerTextResolver } from "hooks/useBannerText";
import React from "react";
import { StyleSheet, View } from "react-native";

const LINK_ICON_SIZE = 16;

const styles = StyleSheet.create({
  stack: {
    gap: pxValue(8),
  },
});

interface BannerButtonStackProps {
  buttons: BannerButton[];
  tone: BannerTextTone;
  bannerText: BannerTextResolver;
  onButtonPress: (button: BannerButton) => void;
  // How to offer a button. Without it every button is usable.
  getActionAvailability?: (action: BannerAction) => BannerActionAvailability;
}

/** A page's buttons, full width and stacked in the payload's order. */
export const BannerButtonStack: React.FC<BannerButtonStackProps> = ({
  buttons,
  tone,
  bannerText,
  onButtonPress,
  getActionAvailability,
}) => {
  const colorScheme = getToneColorScheme(tone);
  const offered = buttons
    .map((button) => ({
      button,
      availability: getActionAvailability?.(button.action) ?? "available",
    }))
    .filter(({ availability }) => availability !== "hidden");

  return (
    <View style={styles.stack}>
      {offered.map(({ button, availability }) => (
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
          // The account cannot use this screen yet, as on Home's tiles.
          disabled={availability === "disabled"}
          onPress={() => onButtonPress(button)}
          testID={`promo-banner-button-${button.id}`}
        >
          {bannerText(button.label)}
        </Button>
      ))}
    </View>
  );
};
