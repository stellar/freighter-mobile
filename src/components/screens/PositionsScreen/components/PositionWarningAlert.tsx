import Icon from "components/sds/Icon";
import {
  Text,
  TIGHT_LINE_HEIGHTS,
  tightLineHeight,
} from "components/sds/Typography";
import { fsValue, pxValue } from "helpers/dimensions";
import useColors from "hooks/useColors";
import React from "react";
import { TouchableOpacity, useWindowDimensions, View } from "react-native";

const ALERT_ICON_SIZE = 16;

/**
 * How far down the icon sits to center on the title's first line. The line
 * grows with the OS text size and the icon doesn't, so a fixed offset would
 * float the icon above the line at larger text sizes.
 */
const getIconOffset = (fontScale: number) =>
  Math.max(
    0,
    (fsValue(TIGHT_LINE_HEIGHTS.sm) * fontScale - pxValue(ALERT_ICON_SIZE)) / 2,
  );

export interface PositionWarningAlertProps {
  title: string;
  body: string;
  /** What a tap opens, e.g. "View details"; the whole alert takes the tap. */
  linkText?: string;
  /**
   * Runs the link on from the body's last sentence (default), or sets it on
   * a line of its own under the body.
   */
  isLinkInline?: boolean;
  /**
   * What a tap on the alert does. Without it the alert is a plain notice: no
   * button role and nothing to press.
   */
  onPress?: () => void;
  /**
   * On the alert; its icon takes `<testID>-icon`, its body `-body` and its
   * link `-link`.
   */
  testID?: string;
}

/**
 * A position's warning: an amber card with the warning icon and an amber
 * title on one row, the body under them across the card's width, and an
 * optional link, run on from the body in blue or on a line of its own in
 * amber. The whole alert is one button, so a tap anywhere on it, not only on
 * the link, opens what the link names, e.g. the sheet that explains a
 * restricted pool. Given no `onPress` it is a plain notice instead, still one accessible
 * element announcing its title and body.
 */
export const PositionWarningAlert: React.FC<PositionWarningAlertProps> = ({
  title,
  body,
  linkText,
  isLinkInline = true,
  onPress,
  testID,
}) => {
  const { themeColors } = useColors();
  const { fontScale } = useWindowDimensions();
  const linkTestID = testID ? `${testID}-link` : undefined;

  const rootStyle = {
    backgroundColor: themeColors.amber[2],
    borderWidth: 1,
    borderColor: themeColors.amber[6],
  };
  const rootClassName = "w-full gap-[8px] rounded-[16px] px-[16px] py-[12px]";

  const content = (
    <>
      <View className="gap-[4px]">
        {/* `items-start` with the icon pushed down to the first line, so a
            title that wraps keeps the icon beside its first line. */}
        <View className="flex-row items-start gap-[8px]">
          <View style={{ paddingTop: getIconOffset(fontScale) }}>
            <Icon.AlertCircle
              size={ALERT_ICON_SIZE}
              color={themeColors.amber[9]}
              testID={testID ? `${testID}-icon` : undefined}
            />
          </View>
          <Text
            sm
            medium
            color={themeColors.amber[11]}
            style={{ ...tightLineHeight("sm"), flex: 1 }}
          >
            {title}
          </Text>
        </View>
        <Text
          sm
          medium
          primary
          style={tightLineHeight("sm")}
          testID={testID ? `${testID}-body` : undefined}
        >
          {body}
          {linkText && isLinkInline ? (
            <>
              {" "}
              <Text
                sm
                semiBold
                color={themeColors.lilac[9]}
                style={tightLineHeight("sm")}
                testID={linkTestID}
              >
                {linkText}
              </Text>
            </>
          ) : null}
        </Text>
      </View>
      {linkText && !isLinkInline ? (
        <Text
          sm
          semiBold
          color={themeColors.amber[11]}
          style={tightLineHeight("sm")}
          testID={linkTestID}
        >
          {linkText}
        </Text>
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View
        accessible
        accessibilityLabel={[title, body, linkText].filter(Boolean).join(" ")}
        className={rootClassName}
        style={rootStyle}
        testID={testID}
      >
        {content}
      </View>
    );
  }

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={[title, body, linkText].filter(Boolean).join(" ")}
      className={rootClassName}
      style={rootStyle}
      testID={testID}
    >
      {content}
    </TouchableOpacity>
  );
};
