import { PositionNoticeLine } from "components/screens/EarnScreen/components/PositionNoticeLine";
import useAppTranslation from "hooks/useAppTranslation";
import React from "react";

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

  return (
    <PositionNoticeLine
      text={t("earnPoolFrozen.limited")}
      icon="alert"
      onPress={onPress}
      testID="earn-pool-frozen-notice"
    />
  );
};

export default PoolFrozenNotice;
