import Icon from "components/sds/Icon";
import { Text, tightLineHeight } from "components/sds/Typography";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React from "react";
import { TouchableOpacity } from "react-native";

export interface PoolFrozenNoticeProps {
  /** Opens the "Why can't I deposit?" sheet, which the screen renders. */
  onPress: () => void;
}

/**
 * One line saying deposits are limited, for a position in a frozen pool: what
 * the account holds there can still be withdrawn, so the warning stays
 * quiet. A position screen that offers Deposit shows it above the disabled
 * button; a pool's screen without Deposit shows it under its figures.
 * Tapping it opens `PoolFrozenSheet`.
 */
export const PoolFrozenNotice: React.FC<PoolFrozenNoticeProps> = ({
  onPress,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      className="flex-row items-center gap-[8px]"
      testID="earn-pool-frozen-notice"
    >
      <Icon.AlertCircle size={16} color={themeColors.status.warning} />
      <Text
        sm
        medium
        color={themeColors.amber[11]}
        style={tightLineHeight("sm")}
      >
        {t("earnPoolFrozen.limited")}
      </Text>
    </TouchableOpacity>
  );
};

export default PoolFrozenNotice;
