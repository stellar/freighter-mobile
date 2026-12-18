import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { AlertCard, getAlertIconOffset } from "components/AlertCard";
import BottomSheet from "components/BottomSheet";
import { BottomSheetHeader } from "components/BottomSheetHeader";
import { Button } from "components/sds/Button";
import Icon from "components/sds/Icon";
import { Text, tightLineHeight } from "components/sds/Typography";
import { HomeTotal, HomeTotalReason, isLoadingReason } from "helpers/homeTotal";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { useWindowDimensions, View } from "react-native";
import { trackHomeTotalInfoOpened } from "services/analytics/home";

const REASON_ICON_SIZE = 14;

const REASON_KEYS = {
  positions_loading: "home.totalInfo.reasons.positionsLoading",
  positions_updating: "home.totalInfo.reasons.positionsUpdating",
  tokens_loading: "home.totalInfo.reasons.tokensLoading",
  positions_failed: "home.totalInfo.reasons.positionsFailed",
  positions_unpriced: "home.totalInfo.reasons.positionsUnpriced",
  prices_failed: "home.totalInfo.reasons.pricesFailed",
  tokens_failed: "home.totalInfo.reasons.tokensFailed",
} as const satisfies Record<HomeTotalReason, string>;

export interface BalanceInfoBottomSheetProps {
  /** In the order the sheet lists them. */
  reasons: HomeTotalReason[];
  onClose: () => void;
}

/**
 * Why the Home total may fall short of the whole: one line per reason, then
 * a note that funds are unaffected. Its one button only closes it.
 */
export const BalanceInfoBottomSheet: React.FC<BalanceInfoBottomSheetProps> = ({
  reasons,
  onClose,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const { fontScale } = useWindowDimensions();

  return (
    <View className="gap-[24px]" testID="balance-info-sheet">
      <BottomSheetHeader
        title={t("home.totalInfo.title")}
        onClose={onClose}
        closeTestID="balance-info-sheet-close"
      />

      <View className="gap-[16px]">
        <Text sm regular secondary>
          {t("home.totalInfo.intro")}
        </Text>

        <View className="gap-[8px] py-[8px]">
          {reasons.map((reason) => {
            const ReasonIcon = isLoadingReason(reason)
              ? Icon.Loading02
              : Icon.InfoCircle;
            return (
              <View
                key={reason}
                className="flex-row items-start gap-[8px]"
                testID={`balance-info-reason-${reason}`}
              >
                <View
                  style={{
                    paddingTop: getAlertIconOffset(fontScale, REASON_ICON_SIZE),
                  }}
                >
                  <ReasonIcon
                    testID={`balance-info-reason-${reason}-icon`}
                    size={REASON_ICON_SIZE}
                    color={themeColors.gray[9]}
                  />
                </View>
                <Text
                  sm
                  semiBold
                  primary
                  style={{ ...tightLineHeight("sm"), flex: 1 }}
                >
                  {t(REASON_KEYS[reason])}
                </Text>
              </View>
            );
          })}
        </View>

        <AlertCard
          message={t("home.totalInfo.callout")}
          testID="balance-info-callout"
        />
      </View>

      <Button
        secondary
        xl
        isFullWidth
        onPress={onClose}
        testID="balance-info-sheet-action"
      >
        {t("earnPoolFrozen.sheet.gotIt")}
      </Button>
    </View>
  );
};

interface BalanceInfoSheetProps {
  modalRef: React.RefObject<BottomSheetModal | null>;
  reasons: HomeTotalReason[];
}

/**
 * The Balance information sheet, for Home to render once and open with
 * `useBalanceInfoSheet`'s `open`. It follows `reasons` while open.
 */
export const BalanceInfoSheet: React.FC<BalanceInfoSheetProps> = ({
  modalRef,
  reasons,
}) => {
  const handleClose = useCallback(() => {
    modalRef.current?.dismiss();
  }, [modalRef]);

  return (
    <BottomSheet
      modalRef={modalRef}
      customContent={
        <BalanceInfoBottomSheet reasons={reasons} onClose={handleClose} />
      }
    />
  );
};

/**
 * The `modalRef` for Home's `BalanceInfoSheet`, and `open`, which presents
 * it. The sheet closes itself once the total has no reason left; dismissing
 * a sheet that is already closed does nothing.
 */
export const useBalanceInfoSheet = (total: HomeTotal) => {
  const modalRef = useRef<BottomSheetModal>(null);
  const hasReasons = total.reasons.length > 0;

  const { look, reasons } = total;
  const open = useCallback(() => {
    // The tappable looks only; the sheet is not reachable from the others.
    if (look === "partial" || look === "partialLoading" || look === "unknown") {
      trackHomeTotalInfoOpened({ look, reasons });
    }
    modalRef.current?.present();
  }, [look, reasons]);

  useEffect(() => {
    if (!hasReasons) {
      modalRef.current?.dismiss();
    }
  }, [hasReasons]);

  return useMemo(() => ({ modalRef, open }), [open]);
};
