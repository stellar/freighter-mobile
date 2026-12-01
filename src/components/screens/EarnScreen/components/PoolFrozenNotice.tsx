import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import { fsValue } from "helpers/dimensions";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React from "react";
import { TouchableOpacity } from "react-native";

/** Figma's Text/SM is 14/20; `TEXT_SIZES.sm` stays 14/22 for the rest. */
const SM_LINE_HEIGHT = 20;

export interface PoolFrozenNoticeProps {
  /** Opens the "Why can't I deposit?" sheet, which the screen renders. */
  onPress: () => void;
}

/**
 * One line saying deposits are paused, for a position in a frozen pool: what
 * the account holds there can still be withdrawn, so the warning stays
 * quiet. A pool's position screen shows it under its figures, and a token's
 * above its disabled Deposit. Tapping it opens `PoolFrozenSheet`.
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
        style={{ lineHeight: fsValue(SM_LINE_HEIGHT) }}
      >
        {t("earnPoolFrozen.unavailable")}
      </Text>
    </TouchableOpacity>
  );
};

export default PoolFrozenNotice;
