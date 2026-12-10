import Icon from "components/sds/Icon";
import { Text, tightLineHeight } from "components/sds/Typography";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React from "react";
import { TouchableOpacity, View } from "react-native";

const NOTICE_ICON_SIZE = 16;

export interface PositionNoticeLineProps {
  text: string;
  /** The glyph before the text: none by default. */
  icon?: "alert" | "info";
  /** Makes the whole line a button, e.g. one that opens the reason. */
  onPress?: () => void;
  /** On the line; its icon takes `<testID>-alert-icon` or `-info-icon`. */
  testID?: string;
}

/**
 * One amber line about a position, optionally after an alert or info icon:
 * a frozen pool's deposits, or how much of a token can be withdrawn. A
 * button when it opens something, plain text otherwise.
 */
export const PositionNoticeLine: React.FC<PositionNoticeLineProps> = ({
  text,
  icon,
  onPress,
  testID,
}) => {
  const { themeColors } = useColors();
  const iconTestID = testID && icon ? `${testID}-${icon}-icon` : undefined;

  const content = (
    <>
      {icon === "alert" ? (
        <Icon.AlertCircle
          size={NOTICE_ICON_SIZE}
          color={themeColors.status.warning}
          testID={iconTestID}
        />
      ) : null}
      {icon === "info" ? (
        <Icon.InfoCircle
          size={NOTICE_ICON_SIZE}
          color={themeColors.status.warning}
          testID={iconTestID}
        />
      ) : null}
      <Text
        sm
        medium
        color={themeColors.amber[11]}
        style={tightLineHeight("sm")}
      >
        {text}
      </Text>
    </>
  );

  return onPress ? (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      className="flex-row items-center gap-[8px]"
      testID={testID}
    >
      {content}
    </TouchableOpacity>
  ) : (
    <View className="flex-row items-center gap-[8px]" testID={testID}>
      {content}
    </View>
  );
};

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
