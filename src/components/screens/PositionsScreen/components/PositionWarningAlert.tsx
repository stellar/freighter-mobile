import Icon from "components/sds/Icon";
import { Notification } from "components/sds/Notification";
import { Text } from "components/sds/Typography";
import useColors from "hooks/useColors";
import React from "react";
import { View } from "react-native";

const ALERT_ICON_SIZE = 16;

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
  onPress: () => void;
  /** On the alert; its body takes `<testID>-body` and its link `-link`. */
  testID?: string;
}

/**
 * A position's yellow warning: a title in amber over the body, with an
 * optional link, on the SDS warning `Notification`. The whole alert is one
 * button, so a tap anywhere on it, not only on the link, opens what the link
 * names. A restricted pool's alert opens the sheet that explains it.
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
  const linkTestID = testID ? `${testID}-link` : undefined;

  const link = linkText ? (
    <Text sm semiBold color={themeColors.lilac[9]} testID={linkTestID}>
      {linkText}
    </Text>
  ) : null;

  return (
    <View testID={testID}>
      <Notification
        variant="warning"
        isFilled
        icon={
          <Icon.AlertCircle
            size={ALERT_ICON_SIZE}
            color={themeColors.status.warning}
          />
        }
        accessibilityLabel={[title, body, linkText].filter(Boolean).join(" ")}
        onPress={onPress}
        customContent={
          <View className="gap-[8px]">
            <View className="gap-[4px]">
              <Text sm medium color={themeColors.amber[11]}>
                {title}
              </Text>
              <Text
                sm
                medium
                primary
                testID={testID ? `${testID}-body` : undefined}
              >
                {body}
                {link && isLinkInline ? <> {link}</> : null}
              </Text>
            </View>
            {link && !isLinkInline ? link : null}
          </View>
        }
      />
    </View>
  );
};
