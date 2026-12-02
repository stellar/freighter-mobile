import { BottomSheetModal } from "@gorhom/bottom-sheet";
import BottomSheet from "components/BottomSheet";
import { BottomSheetHeader } from "components/BottomSheetHeader";
import { isPoolFrozen } from "components/screens/EarnScreen/helpers/poolStatus";
import { Button } from "components/sds/Button";
import { Text } from "components/sds/Typography";
import { BlendCatalogPool } from "config/blendTypes";
import useAppTranslation from "hooks/useAppTranslation";
import React, { useCallback, useRef } from "react";
import { View } from "react-native";
import {
  PoolFrozenInfoSource,
  trackEarnPoolFrozenInfoOpened,
} from "services/analytics/earn";

export interface PoolFrozenBottomSheetProps {
  /**
   * "Deposits temporarily limited" over Home, where an entry into Earn
   * is turned away; "Why can't I deposit?" from a position's notice.
   */
  title: string;
  onClose: () => void;
}

/**
 * What a frozen pool means, and what still works. Its one button, Got it,
 * only closes it. The design's "Learn more" link is left out until it has
 * somewhere to go, as in the extension.
 *
 * Not `InformationBottomSheet`: its paragraphs are Text/MD, 24pt apart and
 * inset from the right, where this design sets Text/SM 8pt apart across the
 * full width.
 */
export const PoolFrozenBottomSheet: React.FC<PoolFrozenBottomSheetProps> = ({
  title,
  onClose,
}) => {
  const { t } = useAppTranslation();

  return (
    <View className="gap-[24px]" testID="earn-pool-frozen-sheet">
      <BottomSheetHeader
        title={title}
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
        onPress={onClose}
        testID="earn-pool-frozen-sheet-action"
      >
        {t("earnPoolFrozen.sheet.gotIt")}
      </Button>
    </View>
  );
};

/**
 * The frozen-pool sheet, for a screen to render once and open with
 * `usePoolFrozenSheet`'s `open`. Titled "Why can't I deposit?", as a
 * position's notice opens it, unless the screen gives another title.
 */
export const PoolFrozenSheet: React.FC<{
  modalRef: React.RefObject<BottomSheetModal | null>;
  title?: string;
}> = ({ modalRef, title }) => {
  const { t } = useAppTranslation();
  const handleClose = useCallback(() => {
    modalRef.current?.dismiss();
  }, [modalRef]);

  return (
    <BottomSheet
      modalRef={modalRef}
      customContent={
        <PoolFrozenBottomSheet
          title={title ?? t("earnPoolFrozen.sheet.whyTitle")}
          onClose={handleClose}
        />
      }
    />
  );
};

/**
 * Whether `pool` is frozen, and the means to explain it: the `modalRef` for
 * the screen's `PoolFrozenSheet`, and `open`, which presents it and reports
 * what opened it with the pool's backend status. Every screen that explains a
 * frozen pool shares it: Home, where an entry into Earn is turned away, and a
 * position's screens, from their notices.
 */
export const usePoolFrozenSheet = (pool: BlendCatalogPool | null) => {
  const modalRef = useRef<BottomSheetModal>(null);

  const open = useCallback(
    (source: PoolFrozenInfoSource) => {
      modalRef.current?.present();
      if (pool) {
        trackEarnPoolFrozenInfoOpened({
          poolId: pool.id,
          poolStatus: pool.status,
          source,
        });
      }
    },
    [pool],
  );

  return { isFrozen: isPoolFrozen(pool), modalRef, open };
};

export default PoolFrozenBottomSheet;
