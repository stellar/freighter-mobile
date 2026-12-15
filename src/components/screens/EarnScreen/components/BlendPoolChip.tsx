import { BlendPoolIcon } from "components/screens/EarnScreen/components/BlendPoolIcon";
import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import useColors from "hooks/useColors";
import React from "react";
import { TouchableOpacity, View } from "react-native";

const ICON_RADIUS = 4;
const LINK_ICON_SIZE = 14;

interface BlendPoolChipProps {
  label: string;
  /** 16 in the token picker, 20 on a pool's position screen. */
  iconSize: number;
  /** Makes the chip a link, with an external-link icon after its label. */
  onPress?: () => void;
  testID?: string;
}

/**
 * Blend's icon and a label on a grey chip: the token picker's pool, which
 * opens Blend's app, and a pool's position screen's provider.
 */
export const BlendPoolChip: React.FC<BlendPoolChipProps> = ({
  label,
  iconSize,
  onPress,
  testID,
}) => {
  const { themeColors } = useColors();

  const content = (
    <View className="flex-row items-center gap-[4px]">
      <BlendPoolIcon
        style={{ width: iconSize, height: iconSize, borderRadius: ICON_RADIUS }}
      />
      <Text md medium primary>
        {label}
      </Text>
    </View>
  );

  if (!onPress) {
    return (
      <View
        className="self-start rounded-[8px] px-[10px] py-[4px]"
        style={{ backgroundColor: themeColors.gray[3] }}
        testID={testID}
      >
        {content}
      </View>
    );
  }

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="link"
      accessibilityLabel={label}
      className="h-[32px] flex-row items-center gap-[8px] self-start rounded-[8px] px-[10px] py-[4px]"
      style={{ backgroundColor: themeColors.gray[3] }}
      testID={testID}
    >
      {content}
      <Icon.LinkExternal01
        size={LINK_ICON_SIZE}
        color={themeColors.foreground.primary}
      />
    </TouchableOpacity>
  );
};

export default BlendPoolChip;
