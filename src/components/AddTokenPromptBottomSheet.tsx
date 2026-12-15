import { BottomSheetHeader } from "components/BottomSheetHeader";
import { Button } from "components/sds/Button";
import Icon from "components/sds/Icon";
import { Text, tightLineHeight } from "components/sds/Typography";
import { ADD_TOKEN_HELP_URL } from "config/constants";
import { logger } from "config/logger";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import { useInAppBrowser } from "hooks/useInAppBrowser";
import React, { useCallback } from "react";
import { TouchableOpacity, View } from "react-native";

export interface AddTokenPromptBottomSheetProps {
  title: string;
  body: string;
  buttonText: string;
  onButtonPress: () => void;
  onClose: () => void;
  /** Spins the button while what it opens is still loading. */
  isButtonLoading?: boolean;
}

/**
 * Asks the user to add a token to their wallet before a flow can go on, e.g.
 * before withdrawing a token whose trustline they removed. A "Learn more"
 * link under the body opens the help center's article on adding a token. Its
 * button opens the add itself (see `AddTrustlineSheets`).
 */
export const AddTokenPromptBottomSheet: React.FC<
  AddTokenPromptBottomSheetProps
> = ({
  title,
  body,
  buttonText,
  onButtonPress,
  onClose,
  isButtonLoading = false,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const { open: openInAppBrowser } = useInAppBrowser();

  const handleLearnMore = useCallback(() => {
    openInAppBrowser(ADD_TOKEN_HELP_URL).catch((err) =>
      logger.error(
        "AddTokenPromptBottomSheet",
        "Failed to open the add-token help article",
        err,
      ),
    );
  }, [openInAppBrowser]);

  return (
    <View className="gap-[24px]">
      <View className="gap-[8px]">
        <BottomSheetHeader
          title={title}
          onClose={onClose}
          closeTestID="add-token-prompt-close"
        />
        <Text sm secondary>
          {body}
        </Text>
        <TouchableOpacity
          onPress={handleLearnMore}
          activeOpacity={0.7}
          accessibilityRole="link"
          className="flex-row items-center gap-[4px] self-start"
          testID="add-token-prompt-learn-more"
        >
          <Text
            sm
            semiBold
            color={themeColors.lilac[9]}
            style={tightLineHeight("sm")}
          >
            {t("common.learnMore")}
          </Text>
          <Icon.LinkExternal01 size={16} color={themeColors.lilac[9]} />
        </TouchableOpacity>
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
