import Icon from "components/sds/Icon";
import {
  Text,
  TIGHT_LINE_HEIGHTS,
  tightLineHeight,
} from "components/sds/Typography";
import { fsValue, pxValue } from "helpers/dimensions";
import useColors from "hooks/useColors";
import React from "react";
import { useWindowDimensions, View } from "react-native";

export const ALERT_ICON_SIZE = 16;

/**
 * How far down an alert's icon sits to center on the first line of `sm`
 * text. The line grows with the OS text size and the icon doesn't, so a
 * fixed offset would float the icon above the line at larger text sizes.
 */
export const getAlertIconOffset = (
  fontScale: number,
  iconSize: number = ALERT_ICON_SIZE,
) =>
  Math.max(
    0,
    (fsValue(TIGHT_LINE_HEIGHTS.sm) * fontScale - pxValue(iconSize)) / 2,
  );

export interface AlertCardProps {
  message: string;
  /** Leads the message with the info icon, centred on its first line. */
  hasIcon?: boolean;
  /** On the card; its icon takes `<testID>-icon`, its text `-message`. */
  testID?: string;
}

/**
 * A neutral notice: one message on a light grey card with a grey border,
 * optionally after an info icon. The amber, warning look of the same card is
 * `PositionWarningAlert`.
 */
export const AlertCard: React.FC<AlertCardProps> = ({
  message,
  hasIcon = false,
  testID,
}) => {
  const { themeColors } = useColors();
  const { fontScale } = useWindowDimensions();

  return (
    <View
      accessible
      accessibilityLabel={message}
      className="w-full flex-row items-start gap-[8px] rounded-[16px] px-[16px] py-[12px]"
      style={{
        backgroundColor: themeColors.gray[2],
        borderWidth: 1,
        borderColor: themeColors.gray[6],
      }}
      testID={testID}
    >
      {hasIcon ? (
        <View style={{ paddingTop: getAlertIconOffset(fontScale) }}>
          <Icon.InfoCircle
            size={ALERT_ICON_SIZE}
            color={themeColors.gray[9]}
            testID={testID ? `${testID}-icon` : undefined}
          />
        </View>
      ) : null}
      <Text
        sm
        medium
        primary
        style={{ ...tightLineHeight("sm"), flex: 1 }}
        testID={testID ? `${testID}-message` : undefined}
      >
        {message}
      </Text>
    </View>
  );
};
