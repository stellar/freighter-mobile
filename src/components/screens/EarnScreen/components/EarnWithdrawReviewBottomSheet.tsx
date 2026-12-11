import Blockaid from "@blockaid/client";
import { BottomSheetHeader } from "components/BottomSheetHeader";
import { BlendPoolIcon } from "components/screens/EarnScreen/components/BlendPoolIcon";
import {
  EarnDetailsCard,
  EarnDetailsRow,
} from "components/screens/EarnScreen/components/EarnDetailsCard";
import {
  EarnReviewFooter,
  EarnTransactionDetailsRow,
  NO_TOKEN_SCAN,
} from "components/screens/EarnScreen/components/EarnReviewParts";
import { PositionWarningAlert } from "components/screens/PositionsScreen/components/PositionWarningAlert";
import { getPositionPoolName } from "components/screens/PositionsScreen/helpers/positionFigures";
import { SwapReviewTokenRow } from "components/screens/SwapScreen/components/SwapReviewTokenRow";
import { useReviewSecuritySummary } from "components/screens/SwapScreen/hooks/useReviewSecuritySummary";
import { Banner } from "components/sds/Banner";
import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import { Balance, Token } from "config/types";
import { useDebugStore } from "ducks/debug";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React, { useCallback, useMemo } from "react";
import { View } from "react-native";
import { assessTransactionSecurity } from "services/blockaid/helper";

export type EarnWithdrawReviewProps = {
  /**
   * "normal" confirms the built withdrawal. "warning": the Review tap's read
   * found less available than the amount, so nothing was built; the sheet
   * says how much is left and its way on is back to the amount.
   */
  mode: "normal" | "warning";
  token: Token | Balance;
  tokenCode: string;
  /** The position's pool, by its raw on-chain name; null is "Blend pool". */
  poolName: string | null;
  /** The amount in display units, unformatted ("500.12"); the row formats it. */
  amountText: string;
  /** The amount's fiat value, formatted; null (no price) hides the line. */
  fiatText: string | null;
  /** The position before and after the withdrawal, formatted, no code. */
  positionBeforeText: string;
  positionAfterText: string;
  /** Warning mode: how much the read found available, formatted, no code. */
  availableText: string | null;
  /** Warning mode: none is available, so the link asks why not. */
  isAvailableZero: boolean;
  /** The built withdrawal; null when none was built or a rebuild failed. */
  transactionXdr: string | null;
  /** Its Blockaid scan; null when the scan failed or was unavailable. */
  scanResult: Blockaid.StellarTransactionScanResponse | null;
  /** While the withdrawal rebuilds after a settings change. */
  isRebuilding: boolean;
  /** Warning mode: opens the sheet that explains the limit. */
  onAlertPress: () => void;
  /** Warning mode: back to the amount. */
  onBackToEdit: () => void;
  onCancel: () => void;
  onConfirm: () => void;
  onSettingsPress: () => void;
  /** Opens the security details of a flagged withdrawal. */
  onSecurityWarningPress: () => void;
};

/**
 * Review for a withdrawal from a Blend position: the pool it comes from, the
 * amount, and the position after it, over the deposit Review's footer and
 * "Transaction details" row. Pure content, like `EarnReviewBottomSheet`: the
 * parent wraps it in `<BottomSheet>` and dismisses the sheet from these
 * handlers.
 *
 * The security banner is the deposit's: from the transaction scan alone, as
 * there's no token on either side for Blockaid to scan.
 */
export const EarnWithdrawReviewBottomSheet: React.FC<
  EarnWithdrawReviewProps
> = ({
  mode,
  token,
  tokenCode,
  poolName,
  amountText,
  fiatText,
  positionBeforeText,
  positionAfterText,
  availableText,
  isAvailableZero,
  transactionXdr,
  scanResult,
  isRebuilding,
  onAlertPress,
  onBackToEdit,
  onCancel,
  onConfirm,
  onSettingsPress,
  onSecurityWarningPress,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const overriddenBlockaidResponse = useDebugStore(
    (state) => state.overriddenBlockaidResponse,
  );

  const isNormal = mode === "normal";

  // A null scan is "unable to scan", never a clean bill of health.
  const transactionSecurityAssessment = useMemo(
    () =>
      assessTransactionSecurity(
        scanResult ?? undefined,
        overriddenBlockaidResponse,
      ),
    [scanResult, overriddenBlockaidResponse],
  );

  const {
    isMalicious,
    isSuspicious,
    isExpectedToFail,
    isUnableToScan,
    bannerText,
  } = useReviewSecuritySummary({
    transactionSecurityAssessment,
    sourceSecurityAssessment: NO_TOKEN_SCAN,
    destinationSecurityAssessment: NO_TOKEN_SCAN,
    sourceTokenId: undefined,
    destinationTokenDescriptor: null,
  });
  // Warning mode built nothing, so there's no scan to warn about.
  const hasSecurityWarning =
    isNormal &&
    (isMalicious || isSuspicious || isExpectedToFail || isUnableToScan);
  const isUntrusted =
    isNormal && (isMalicious || isSuspicious || isExpectedToFail);

  // Nothing to sign in warning mode, while a rebuild is under way, or after
  // one failed.
  const canConfirm = isNormal && !isRebuilding && !!transactionXdr;

  const handleConfirm = useCallback(() => {
    if (!canConfirm) {
      return;
    }
    onConfirm();
  }, [canConfirm, onConfirm]);

  const detailRows: EarnDetailsRow[] = [
    {
      key: "position",
      label: t("earnReview.position"),
      value: (
        <Text md medium secondary testID="earn-withdraw-review-position">
          {`${positionBeforeText} → `}
          <Text md medium primary>
            {`${positionAfterText} ${tokenCode}`}
          </Text>
        </Text>
      ),
    },
  ];

  return (
    <View className="flex-1 gap-[24px]" testID="earn-withdraw-review-sheet">
      <BottomSheetHeader
        title={t("earnWithdraw.reviewWithdraw")}
        layout="centered"
      />

      <View className="gap-[12px]">
        <View className="gap-[16px] rounded-[16px] bg-background-tertiary p-[16px]">
          <Text md medium primary>
            {t("earnWithdraw.review.youAreWithdrawing")}
          </Text>

          <View className="gap-[16px]">
            <View className="w-full flex-row items-center gap-[16px]">
              <BlendPoolIcon className="size-[40px] rounded-[4px]" />
              <View className="flex-1">
                <Text sm medium secondary>
                  {t("earnWithdraw.from")}
                </Text>
                <Text lg medium primary testID="earn-withdraw-review-pool">
                  {getPositionPoolName(poolName, t)}
                </Text>
              </View>
            </View>

            <View className="w-[40px] items-center">
              <Icon.ArrowDown
                size={16}
                color={themeColors.foreground.primary}
              />
            </View>

            <SwapReviewTokenRow
              token={token}
              amount={amountText}
              symbol={tokenCode}
              fiatString={fiatText ?? undefined}
            />
          </View>
        </View>

        {hasSecurityWarning && (
          <Banner
            testID="security-warning-banner"
            variant={isMalicious ? "error" : "warning"}
            text={bannerText}
            onPress={onSecurityWarningPress}
          />
        )}

        <EarnDetailsCard
          rows={detailRows}
          testID="earn-withdraw-review-details"
        />

        {/* No analytics event: the deposit's details view isn't this
            flow's. Warning mode built nothing, so it has no details. */}
        {isNormal && (
          <EarnTransactionDetailsRow transactionXdr={transactionXdr ?? ""} />
        )}

        {!isNormal && (
          <PositionWarningAlert
            title={t("earnWithdraw.review.liquidityChangedTitle")}
            body={t("earnWithdraw.errors.aboveLiquidity", {
              available: availableText ?? "--",
              code: tokenCode,
            })}
            linkText={t(
              isAvailableZero
                ? "earnWithdraw.sheet.unavailable.title"
                : "earnWithdraw.sheet.limited.title",
            )}
            isLinkInline={false}
            onPress={onAlertPress}
            testID="earn-withdraw-review-alert"
          />
        )}
      </View>

      <EarnReviewFooter
        onSettingsPress={onSettingsPress}
        onCancel={isNormal ? onCancel : onBackToEdit}
        onConfirm={handleConfirm}
        canConfirm={canConfirm}
        isConfirmLoading={isNormal && isRebuilding}
        isUntrusted={isUntrusted}
        isMalicious={isMalicious}
        cancelLabel={isNormal ? undefined : t("earnWithdraw.review.backToEdit")}
        isCancelPrimary={!isNormal}
      />
    </View>
  );
};

export default EarnWithdrawReviewBottomSheet;
