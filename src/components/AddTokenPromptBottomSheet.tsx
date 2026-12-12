import { BottomSheetHeader } from "components/BottomSheetHeader";
import { Button } from "components/sds/Button";
import { Text } from "components/sds/Typography";
import useColors from "hooks/useColors";
import React from "react";
import { View } from "react-native";

export interface AddTokenPromptBottomSheetProps {
  title: string;
  body: string;
  /** A link run on at the end of the body, e.g. one explaining trustlines. */
  linkText: string;
  onLinkPress: () => void;
  buttonText: string;
  onButtonPress: () => void;
  onClose: () => void;
  /** Spins the button while what it opens is still loading. */
  isButtonLoading?: boolean;
}

/**
 * Asks the user to add a token to their wallet before a flow can go on, e.g.
 * before withdrawing a token whose trustline they removed. Its button opens
 * the add itself (see `AddTrustlineSheets`).
 */
export const AddTokenPromptBottomSheet: React.FC<
  AddTokenPromptBottomSheetProps
> = ({
  title,
  body,
  linkText,
  onLinkPress,
  buttonText,
  onButtonPress,
  onClose,
  isButtonLoading = false,
}) => {
  const { themeColors } = useColors();

  return (
    <View className="gap-[24px]">
      <View className="gap-[8px]">
        <BottomSheetHeader
          title={title}
          onClose={onClose}
          closeTestID="add-token-prompt-close"
        />
        <Text sm secondary>
          {body}{" "}
          <Text
            sm
            color={themeColors.lilac[9]}
            onPress={onLinkPress}
            accessibilityRole="link"
            testID="add-token-prompt-link"
          >
            {linkText}
          </Text>
        </Text>
      </View>
      <Button
        secondary
        xl
        isFullWidth
        onPress={onButtonPress}
        isLoading={isButtonLoading}
        testID="add-token-prompt-button"
      >
        {buttonText}
      </Button>
    </View>
  );
};
