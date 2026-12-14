import { PromoBannerCard } from "components/promoBanner/PromoBannerCard";
import { PromoBanner } from "helpers/promoBanner";
import React from "react";
import { View } from "react-native";

interface PromoBannerSlotProps {
  banner: PromoBanner;
  onPress: (banner: PromoBanner) => void;
  onDismiss: (banner: PromoBanner) => void;
}

/**
 * Home's banner slot. It draws one card. The list of live banners, their
 * order and their dismissals are kept by the code that feeds this, so a
 * layout for several banners can take this component's place.
 */
export const PromoBannerSlot: React.FC<PromoBannerSlotProps> = ({
  banner,
  onPress,
  onDismiss,
}) => (
  <View testID="promo-banner-slot">
    <PromoBannerCard banner={banner} onPress={onPress} onDismiss={onDismiss} />
  </View>
);
