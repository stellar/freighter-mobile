import { BottomSheetModal } from "@gorhom/bottom-sheet";
import BottomSheet from "components/BottomSheet";
import SignTransactionDetailsBottomSheet, {
  SignTransactionDetailsHeader,
} from "components/screens/SignTransactionDetails/components/SignTransactionDetailsBottomSheet";
import { useSignTransactionDetails } from "components/screens/SignTransactionDetails/hooks/useSignTransactionDetails";
import { Button } from "components/sds/Button";
import { BUTTON_THEME } from "components/sds/Button/theme";
import Icon from "components/sds/Icon";
import { TextButton } from "components/sds/TextButton";
import { Text } from "components/sds/Typography";
import { AnalyticsEvent } from "config/analyticsConfig";
import { pxValue } from "helpers/dimensions";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React, { useCallback, useRef } from "react";
import { TouchableOpacity, View } from "react-native";
import { SecurityLevel } from "services/blockaid/constants";
import type { SecurityAssessment } from "services/blockaid/types";

/**
 * Stands in for the token scans a swap has and an Earn deposit or withdrawal
 * doesn't: there's no token on either side for Blockaid to scan, only the
 * pool call.
 */
export const NO_TOKEN_SCAN: SecurityAssessment = {
  level: SecurityLevel.SAFE,
  isMalicious: false,
  isSuspicious: false,
  isUnableToScan: false,
};

export interface EarnReviewFooterProps {
  /**
   * Opens the shared `TransactionSettingsBottomSheet` (fee/timeout), from a
   * gear beside the buttons. Omitted (gear hidden) on a Review that offers
   * no settings; the untrusted layout never shows it.
   */
  onSettingsPress?: () => void;
  onCancel: () => void;
  onConfirm: () => void;
  /** False: Confirm (or Confirm anyway) is disabled. */
  canConfirm: boolean;
  /**
   * While the transaction rebuilds after a settings change: Confirm spins
   * and the gear is disabled.
   */
  isConfirmLoading: boolean;
  /**
   * The scan isn't trusted (malicious, suspicious or expected to fail):
   * Cancel stacks over a "Confirm anyway" text button, with no gear.
   */
  isUntrusted: boolean;
  /** With `isUntrusted`: Cancel turns destructive and "Confirm anyway" red. */
  isMalicious?: boolean;
  /** Cancel's text; "Cancel" by default. */
  cancelLabel?: string;
  /**
   * Draws the trusted row's Cancel as the filled call to action, for a
   * Review whose way forward is back.
   */
  isCancelPrimary?: boolean;
}

/**
 * The footer of Earn's Reviews: a gear, Cancel and Confirm in one row when
 * the scan is trusted, else Cancel over "Confirm anyway", as Swap's Review.
 */
export const EarnReviewFooter: React.FC<EarnReviewFooterProps> = ({
  onSettingsPress,
  onCancel,
  onConfirm,
  canConfirm,
  isConfirmLoading,
  isUntrusted,
  isMalicious = false,
  cancelLabel,
  isCancelPrimary = false,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const cancelText = cancelLabel ?? t("common.cancel");

  if (isUntrusted) {
    return (
      <View className="gap-[12px]">
        <Button
          xl
          isFullWidth
          destructive={isMalicious}
          tertiary={!isMalicious}
          onPress={onCancel}
          testID="earn-review-cancel-button"
        >
          {cancelText}
        </Button>
        <TextButton
          text={t("transactionAmountScreen.confirmAnyway")}
          onPress={onConfirm}
          disabled={!canConfirm}
          variant={isMalicious ? "error" : "secondary"}
          testID="earn-review-confirm-anyway-button"
        />
      </View>
    );
  }

  return (
    <View className="flex-row items-center gap-[8px]">
      {onSettingsPress && (
        <TouchableOpacity
          onPress={onSettingsPress}
          disabled={isConfirmLoading}
          className="items-center justify-center border border-gray-6 bg-background-primary"
          // Sized to sit flush beside the xl Buttons next to it.
          style={{
            height: pxValue(BUTTON_THEME.height.xl),
            borderRadius: pxValue(BUTTON_THEME.height.xl / 2),
            width: pxValue(BUTTON_THEME.height.xl),
            opacity: isConfirmLoading ? 0.5 : 1,
          }}
          accessibilityRole="button"
          accessibilityLabel={t("earnReview.settings")}
          testID="earn-review-settings-button"
        >
          <Icon.Settings04 size={18} color={themeColors.foreground.primary} />
        </TouchableOpacity>
      )}
      <View className="flex-1">
        <Button
          secondary={isCancelPrimary}
          tertiary={!isCancelPrimary}
          xl
          isFullWidth
          onPress={onCancel}
          testID="earn-review-cancel-button"
        >
          {cancelText}
        </Button>
      </View>
      <View className="flex-1">
        <Button
          biometric
          secondary
          xl
          isFullWidth
          onPress={onConfirm}
          disabled={!canConfirm}
          isLoading={isConfirmLoading}
          testID="earn-review-confirm-button"
        >
          {t("common.confirm")}
        </Button>
      </View>
    </View>
  );
};

export interface EarnTransactionDetailsRowProps {
  /** The staged transaction; empty when there is none, so nothing opens. */
  transactionXdr: string;
  /**
   * Tracked when the details sheet opens. Omitted, no view is tracked: a
   * withdrawal passes none rather than the deposit's.
   */
  analyticsEvent?: AnalyticsEvent;
}

/**
 * The "Transaction details" row of Earn's Reviews. It opens the FULL decoded
 * transaction -- summary (fee, sequence, memo, raw XDR), auth entries and
 * operations -- exactly as the dapp signing review and the Send/Swap reviews
 * do, via the shared `useSignTransactionDetails` +
 * `SignTransactionDetailsBottomSheet` pair. The fee is the summary's own
 * `feeXlm` row.
 */
export const EarnTransactionDetailsRow: React.FC<
  EarnTransactionDetailsRowProps
> = ({ transactionXdr, analyticsEvent }) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();

  const transactionDetails = useSignTransactionDetails({
    xdr: transactionXdr,
  });
  const transactionDetailsSheetRef = useRef<BottomSheetModal>(null);

  const handleDismissTransactionDetails = useCallback(() => {
    transactionDetailsSheetRef.current?.dismiss();
  }, []);

  const renderTransactionDetailsHeader = useCallback(
    () => (
      <SignTransactionDetailsHeader
        onDismiss={handleDismissTransactionDetails}
      />
    ),
    [handleDismissTransactionDetails],
  );

  return (
    <>
      <TouchableOpacity
        onPress={() => transactionDetailsSheetRef.current?.present()}
        className="flex-row items-center gap-[4px] rounded-[16px] border border-gray-5 bg-background-primary px-[16px] py-[12px]"
        testID="earn-review-transaction-details"
      >
        <Icon.List size={16} color={themeColors.foreground.primary} />
        <Text md semiBold primary>
          {t("earnReview.transactionDetails")}
        </Text>
      </TouchableOpacity>

      {transactionDetails && (
        <BottomSheet
          modalRef={transactionDetailsSheetRef}
          scrollable
          enablePanDownToClose={false}
          analyticsEvent={analyticsEvent}
          scrollViewHeaderComponent={renderTransactionDetailsHeader}
          customContent={
            <SignTransactionDetailsBottomSheet data={transactionDetails} />
          }
        />
      )}
    </>
  );
};
