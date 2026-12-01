import { iconOffsetFromFirstLine } from "components/screens/TokenDetailsScreen/components/PriceHistory/PriceHistoryNotice";
import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React from "react";
import { TouchableOpacity, useWindowDimensions, View } from "react-native";

export interface PoolFrozenBannerProps {
  /** Opens the "Why can't I deposit?" sheet, which the screen renders. */
  onPress: () => void;
}

/**
 * Says the pool is frozen, so it takes no deposits, at the top of the token
 * picker. Tapping it opens `PoolFrozenBottomSheet`. "Frozen" is Blend's own
 * word for every status that stops deposits.
 *
 * Not the shared `Banner`, which renders one string on one row: this card has
 * a title, a sentence and a link, on the warning palette's lightest fill with
 * a border, as the extension's.
 */
export const PoolFrozenBanner: React.FC<PoolFrozenBannerProps> = ({
  onPress,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const { fontScale } = useWindowDimensions();

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      className="w-full gap-[12px] rounded-[16px] border px-[16px] py-[12px]"
      style={{
        backgroundColor: themeColors.amber[2],
        borderColor: themeColors.amber[6],
      }}
      testID="earn-pool-frozen-banner"
    >
      {/* The icon sits on the title's first line when the title wraps, as in
          the token details' notices. */}
      <View className="flex-row items-start gap-[8px]">
        <View style={{ paddingTop: iconOffsetFromFirstLine(fontScale) }}>
          <Icon.AlertCircle size={16} color={themeColors.amber[11]} />
        </View>
        <Text sm medium color={themeColors.amber[11]} style={{ flex: 1 }}>
          {t("earnPoolFrozen.banner.title")}
        </Text>
      </View>
      <Text sm regular primary>
        {t("earnPoolFrozen.frozen")}
      </Text>
      <Text sm semiBold color={themeColors.amber[11]}>
        {t("earnPoolFrozen.banner.link")}
      </Text>
    </TouchableOpacity>
  );
};

export default PoolFrozenBanner;
