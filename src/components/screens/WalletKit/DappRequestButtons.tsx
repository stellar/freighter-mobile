import { Button } from "components/sds/Button";
import { TextButton } from "components/sds/TextButton";
import useAppTranslation from "hooks/useAppTranslation";
import React from "react";
import { View } from "react-native";

interface DappRequestButtonsProps {
  isMalicious?: boolean;
  isSuspicious?: boolean;
  isExpectedToFail?: boolean;
  isUnableToScan?: boolean;
  isSigning: boolean;
  isValidatingMemo?: boolean;
  isMemoMissing?: boolean;
  /** Keeps Confirm off while the request's state changes are loading. */
  isConfirmDisabled?: boolean;
  /** Draws Confirm as a warning when the request needs a closer look. */
  isConfirmDestructive?: boolean;
  onCancelRequest: () => void;
  onConfirm: () => void;
}

export const DappRequestButtons: React.FC<DappRequestButtonsProps> = ({
  isMalicious,
  isSuspicious,
  isExpectedToFail,
  isUnableToScan,
  isSigning,
  isValidatingMemo,
  isMemoMissing,
  isConfirmDisabled,
  isConfirmDestructive,
  onCancelRequest,
  onConfirm,
}) => {
  const { t } = useAppTranslation();

  if (!isMalicious && !isSuspicious && !isExpectedToFail && !isUnableToScan) {
    return (
      <View className="flex-row justify-between gap-3">
        <View className="flex-1">
          <Button
            tertiary
            xl
            isFullWidth
            onPress={onCancelRequest}
            disabled={isSigning || !!isValidatingMemo}
            testID="dapp-request-cancel-button"
          >
            {t("common.cancel")}
          </Button>
        </View>
        <View className="flex-1">
          <Button
            biometric
            secondary={!isConfirmDestructive}
            destructive={!!isConfirmDestructive}
            xl
            isFullWidth
            onPress={() => onConfirm()}
            isLoading={isSigning || !!isValidatingMemo}
            disabled={
              !!isMemoMissing ||
              isSigning ||
              !!isValidatingMemo ||
              !!isConfirmDisabled
            }
            testID="dapp-request-confirm-button"
          >
            {t("dappRequestBottomSheetContent.confirm")}
          </Button>
        </View>
      </View>
    );
  }

  if (isUnableToScan) {
    return (
      <View className="flex-row justify-between gap-3">
        <View className="flex-1">
          <Button
            tertiary
            xl
            isFullWidth
            onPress={onCancelRequest}
            disabled={isSigning || !!isValidatingMemo}
          >
            {t("common.cancel")}
          </Button>
        </View>
        <View className="flex-1">
          <Button
            biometric
            secondary={!isConfirmDestructive}
            destructive={!!isConfirmDestructive}
            xl
            isFullWidth
            onPress={() => onConfirm()}
            isLoading={isSigning || !!isValidatingMemo}
            disabled={
              !!isMemoMissing ||
              isSigning ||
              !!isValidatingMemo ||
              !!isConfirmDisabled
            }
          >
            {t("common.continue")}
          </Button>
        </View>
      </View>
    );
  }

  const isDisabled =
    isSigning || !!isValidatingMemo || isMemoMissing || !!isConfirmDisabled;

  return (
    <View className="flex-col gap-3">
      <View className="w-full">
        <Button
          secondary={isSuspicious || isExpectedToFail}
          destructive={isMalicious}
          xl
          isFullWidth
          onPress={onCancelRequest}
          disabled={isSigning}
        >
          {t("common.cancel")}
        </Button>
      </View>
      <View className="w-full">
        <TextButton
          text={t("dappRequestBottomSheetContent.confirmAnyway")}
          biometric
          onPress={() => onConfirm()}
          isLoading={isSigning}
          disabled={isDisabled}
          className={isDisabled ? "opacity-70" : "opacity-100"}
          variant={isMalicious && !isDisabled ? "error" : "secondary"}
        />
      </View>
    </View>
  );
};
