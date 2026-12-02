import { BottomSheetHeader } from "components/BottomSheetHeader";
import { Button } from "components/sds/Button";
import { Text } from "components/sds/Typography";
import useAppTranslation from "hooks/useAppTranslation";
import React from "react";
import { View } from "react-native";

export interface PoolFrozenBottomSheetProps {
  onClose: () => void;
  /** Leaves Earn for Home, the sheet's one action. */
  onBackToHome: () => void;
}

/**
 * "Why can't I deposit?": what a frozen pool means, and what still works.
 * Opened from `PoolFrozenBanner`. The design's "Learn more" link is left out
 * until it has somewhere to go, as in the extension.
 *
 * Not `InformationBottomSheet`, whose paragraphs are larger and further
 * apart than this sheet's, and which has no inline emphasis.
 */
export const PoolFrozenBottomSheet: React.FC<PoolFrozenBottomSheetProps> = ({
  onClose,
  onBackToHome,
}) => {
  const { t } = useAppTranslation();

  return (
    <View className="gap-[24px]" testID="earn-pool-frozen-sheet">
      <BottomSheetHeader
        title={t("earnPoolFrozen.sheet.title")}
        onClose={onClose}
        closeTestID="earn-pool-frozen-sheet-close"
      />

      <View className="gap-[8px]">
        <Text sm regular secondary>
          {t("earnPoolFrozen.frozen")}
        </Text>
        <Text sm regular secondary>
          <Text sm medium primary>
            {t("earnPoolFrozen.sheet.withdraw")}
          </Text>{" "}
          {t("earnPoolFrozen.sheet.unfrozen")}
        </Text>
      </View>

      <Button
        secondary
        xl
        isFullWidth
        onPress={onBackToHome}
        testID="earn-pool-frozen-sheet-action"
      >
        {t("earnPoolFrozen.sheet.backToHome")}
      </Button>
    </View>
  );
};

export default PoolFrozenBottomSheet;
