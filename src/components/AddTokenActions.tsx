import { Banner } from "components/sds/Banner";
import { Button } from "components/sds/Button";
import { TextButton } from "components/sds/TextButton";
import useAppTranslation from "hooks/useAppTranslation";
import React from "react";
import { View } from "react-native";

export interface AddTokenActionsProps {
  onCancel: () => void;
  /** May return the add's promise, which the biometric button awaits. */
  onConfirm: () => void | Promise<void>;
  proceedAnywayAction?: () => void | Promise<void>;
  isLoading: boolean;
  isMalicious: boolean;
  isSuspicious: boolean;
  isUnableToScan: boolean;
  /** The confirm button's label for a token with no warning. */
  confirmLabel: string;
}

/**
 * An add-token sheet's buttons, set by the token's Blockaid verdict:
 * - no warning: Cancel beside `confirmLabel`, which asks for biometrics;
 * - unable to scan: Cancel beside Continue, which proceeds anyway;
 * - malicious or suspicious: Cancel over an "Approve anyway" text button.
 */
export const AddTokenActions: React.FC<AddTokenActionsProps> = ({
  onCancel,
  onConfirm,
  proceedAnywayAction,
  isLoading,
  isMalicious,
  isSuspicious,
  isUnableToScan,
  confirmLabel,
}) => {
  const { t } = useAppTranslation();

  // Normal state - side by side with biometrics
  if (!isMalicious && !isSuspicious && !isUnableToScan) {
    return (
      <View className="flex-row justify-between gap-3">
        <View className="flex-1">
          <Button
            tertiary
            xl
            isFullWidth
            onPress={onCancel}
            disabled={isLoading}
          >
            {t("common.cancel")}
          </Button>
        </View>
        <View className="flex-1">
          <Button
            biometric
            secondary
            xl
            isFullWidth
            onPress={() => onConfirm()}
            isLoading={isLoading}
          >
            {confirmLabel}
          </Button>
        </View>
      </View>
    );
  }

  // Unable to scan state - side by side with biometrics
  if (isUnableToScan) {
    return (
      <View className="flex-row justify-between gap-3">
        <View className="flex-1">
          <Button
            tertiary
            xl
            isFullWidth
            onPress={onCancel}
            disabled={isLoading}
          >
            {t("common.cancel")}
          </Button>
        </View>
        <View className="flex-1">
          <Button
            biometric
            secondary
            xl
            isFullWidth
            onPress={() => {
              proceedAnywayAction?.();
            }}
            isLoading={isLoading}
            disabled={isLoading}
          >
            {t("common.continue")}
          </Button>
        </View>
      </View>
    );
  }

  // Malicious/Suspicious state - stacked layout with TextButton
  return (
    <View className="flex-col gap-3">
      <View className="w-full">
        <Button
          secondary={isSuspicious}
          destructive={isMalicious}
          xl
          isFullWidth
          onPress={onCancel}
          disabled={isLoading}
        >
          {t("common.cancel")}
        </Button>
      </View>
      <View className="w-full">
        <TextButton
          text={t("addTokenScreen.approveAnyway")}
          biometric
          onPress={() => {
            proceedAnywayAction?.();
          }}
          isLoading={isLoading}
          disabled={isLoading}
          variant={isMalicious ? "error" : "secondary"}
        />
      </View>
    </View>
  );
};

export interface AddTokenSecurityBannerProps {
  isMalicious: boolean;
  isSuspicious: boolean;
  isUnableToScan: boolean;
  /** Opens the reasons, in `SecurityDetailBottomSheet`. */
  onPress?: () => void;
  className?: string;
}

/**
 * An add-token sheet's Blockaid warning: red for a malicious token, amber for
 * a suspicious one or one Blockaid couldn't scan. Shows nothing otherwise.
 */
export const AddTokenSecurityBanner: React.FC<AddTokenSecurityBannerProps> = ({
  isMalicious,
  isSuspicious,
  isUnableToScan,
  onPress,
  className,
}) => {
  const { t } = useAppTranslation();

  if (!isMalicious && !isSuspicious && !isUnableToScan) {
    return null;
  }

  return (
    <Banner
      variant={isMalicious ? "error" : "warning"}
      text={(() => {
        if (isMalicious) return t("addTokenScreen.maliciousToken");
        if (isSuspicious) return t("addTokenScreen.suspiciousToken");
        return t("securityWarning.proceedWithCaution");
      })()}
      onPress={onPress}
      className={className}
    />
  );
};
