import { BottomSheetModal } from "@gorhom/bottom-sheet";
import BigNumber from "bignumber.js";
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
import {
  formatRate,
  projectEarnings,
} from "components/screens/EarnScreen/helpers";
import { getPoolDisplayName } from "components/screens/EarnScreen/helpers/poolDisplayName";
import { SwapReviewTokenRow } from "components/screens/SwapScreen/components/SwapReviewTokenRow";
import { useReviewSecuritySummary } from "components/screens/SwapScreen/hooks/useReviewSecuritySummary";
import { Banner } from "components/sds/Banner";
import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import { AnalyticsEvent } from "config/analyticsConfig";
import { mapNetworkToNetworkDetails } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useEarnStore } from "ducks/earn";
import { useTransactionBuilderStore } from "ducks/transactionBuilder";
import { getBalanceByContractId } from "helpers/balances";
import {
  formatFiatOrUnknown,
  formatTokenForDisplay,
  toWholeUnits,
} from "helpers/formatAmount";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React, { useCallback, useMemo } from "react";
import { View } from "react-native";
import type { SecurityAssessment } from "services/blockaid/types";

export interface EarnReviewBottomSheetProps {
  bottomSheetModalRef: React.RefObject<BottomSheetModal | null>;
  /**
   * The amount the staged XDR in `transactionBuilder` was built with, in
   * display (non-raw) units. `EarnAmountScreen` records it when it opens
   * Review, so a later edit of the amount field can't change what this sheet
   * shows.
   */
  tokenAmount: string;
  /**
   * True while the staged transaction is being rebuilt, after a settings
   * change. Confirm and the settings button wait for it, so Confirm never
   * signs the transaction the rebuild is replacing.
   */
  isRebuilding?: boolean;
  transactionSecurityAssessment: SecurityAssessment;
  onSecurityWarningPress: () => void;
  onConfirm: () => void;
  /**
   * Opens the shared `TransactionSettingsBottomSheet` (fee/timeout) —
   * mirrors `SendReviewBottomSheet`/`SwapReviewBottomSheet`'s footer
   * settings button. Omitted (button hidden)
   * when the security assessment isn't trusted, matching those same
   * sheets' own layout for that state.
   */
  onSettingsPress?: () => void;
}

/**
 * Earn deposit review. Mirrors `SwapReviewBottomSheet`'s structure (pure
 * content; the parent owns the `BottomSheetModal` ref and wraps this in
 * `<BottomSheet>`), but is self-sufficient about most of its own data —
 * reading the pool/asset/fee state directly off the earn and
 * transactionBuilder ducks — since (unlike Swap) there is exactly one call
 * site and no reason to thread every field through props.
 *
 * `tokenAmount` is the one genuine exception: the entered amount lives in
 * the amount screen's local `useTokenFiatConverter` state, not a duck, so it
 * has to come in via a prop. It is read-only here — see the invariant note
 * further down on why this sheet never needs to correct it.
 */
export const EarnReviewBottomSheet: React.FC<EarnReviewBottomSheetProps> = ({
  bottomSheetModalRef,
  tokenAmount,
  transactionSecurityAssessment,
  onSecurityWarningPress,
  onConfirm,
  onSettingsPress,
  isRebuilding = false,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const { network } = useAuthenticationStore();
  const { pricedBalances } = useBalancesStore();

  const pool = useEarnStore((state) => state.pool);
  const selectedAssetId = useEarnStore((state) => state.selectedAssetId);
  const selectedAssetApy = useEarnStore((state) => state.selectedAssetApy);
  const selectedAssetCode = useEarnStore((state) => state.selectedAssetCode);
  const selectedAssetDecimals = useEarnStore(
    (state) => state.selectedAssetDecimals,
  );
  const currentPositionTokens = useEarnStore(
    (state) => state.currentPositionTokens,
  );

  // The staged transaction: Confirm signs it, and "Transaction details"
  // decodes it in full (see `EarnTransactionDetailsRow`).
  const { transactionXDR } = useTransactionBuilderStore();

  const networkDetails = useMemo(
    () => mapNetworkToNetworkDetails(network),
    [network],
  );

  const depositBalance = useMemo(
    () =>
      getBalanceByContractId(selectedAssetId, pricedBalances, networkDetails),
    [selectedAssetId, pricedBalances, networkDetails],
  );

  // INVARIANT this sheet relies on: by the time it is mounted and visible,
  // the staged XDR in `transactionBuilder` already corresponds exactly to
  // `tokenAmount` below, for every asset, XLM included. `EarnAmountScreen`'s
  // CTA handler checks the measured resource fee against an XLM deposit's
  // remaining balance (see `getXlmFeeShortfall`) BEFORE this sheet is ever
  // presented, and blocks there rather than adjusting the amount — it never
  // opens Review with a display value the staged XDR doesn't match. This
  // sheet therefore never needs to touch or re-check the amount itself.
  const depositUsd = useMemo(() => {
    if (!depositBalance?.currentPrice || depositBalance.currentPrice.isZero()) {
      return null;
    }
    return new BigNumber(tokenAmount || "0")
      .multipliedBy(depositBalance.currentPrice)
      .toFixed();
  }, [depositBalance, tokenAmount]);

  // `currentPositionTokens` is `total_tokens`, not `supplied_tokens` — see
  // `BlendSupplyPosition.totalTokens`. Deposits use SupplyCollateral, so the
  // plain-supply bucket never reflects a top-up. A balance not read (yet)
  // shows as 0, as on the extension.
  const beforeTokens = useMemo(
    () => toWholeUnits(currentPositionTokens ?? "0", selectedAssetDecimals),
    [currentPositionTokens, selectedAssetDecimals],
  );
  const afterTokens = useMemo(
    () => beforeTokens.plus(new BigNumber(tokenAmount || "0")),
    [beforeTokens, tokenAmount],
  );

  // USD value of the position once this deposit lands. The estimated
  // earnings are for that whole position: with no earlier position it is just
  // the deposit.
  const totalPositionUsd = useMemo(() => {
    if (!depositBalance?.currentPrice || depositBalance.currentPrice.isZero()) {
      return null;
    }
    return afterTokens.multipliedBy(depositBalance.currentPrice).toFixed();
  }, [depositBalance, afterTokens]);

  const { monthly, yearly } = useMemo(
    () =>
      projectEarnings({ depositUsd: totalPositionUsd, apy: selectedAssetApy }),
    [totalPositionUsd, selectedAssetApy],
  );

  // An unknown projection reads "--" rather than "≈ --".
  const formatEstimate = (value: string | null) =>
    value === null
      ? "--"
      : t("earnReview.estimatedValue", { value: formatFiatOrUnknown(value) });

  // Swap's banner copy, from the transaction scan alone: a deposit has no
  // token on either side for Blockaid to scan, only the pool call.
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
  // As Swap's review: a deposit expected to fail isn't trusted either, so it
  // asks for Confirm anyway.
  const isTrusted = !isMalicious && !isSuspicious && !isExpectedToFail;

  const handleCancel = useCallback(() => {
    bottomSheetModalRef.current?.dismiss();
  }, [bottomSheetModalRef]);

  // Nothing to sign while a rebuild is under way, or after one failed.
  const canConfirm = !isRebuilding && !!transactionXDR;

  const handleConfirm = useCallback(() => {
    if (!canConfirm) {
      return;
    }
    bottomSheetModalRef.current?.dismiss();
    onConfirm();
  }, [bottomSheetModalRef, onConfirm, canConfirm]);

  const detailRows: EarnDetailsRow[] = [
    {
      key: "position",
      label: t("earnReview.position"),
      value: (
        <Text md medium secondary testID="earn-review-position">
          {`${formatTokenForDisplay(beforeTokens)} → `}
          <Text md medium primary>
            {formatTokenForDisplay(afterTokens, selectedAssetCode)}
          </Text>
        </Text>
      ),
    },
    {
      key: "depositApy",
      label: t("earnReview.depositApy"),
      value: formatRate(selectedAssetApy),
      valueColor: selectedAssetApy === null ? undefined : themeColors.green[11],
      isEmphasized: true,
      testID: "earn-review-apy",
    },
    {
      key: "monthly",
      label: t("earnReview.estMonthlyEarnings"),
      value: formatEstimate(monthly),
      testID: "earn-review-monthly",
    },
    {
      key: "yearly",
      label: t("earnReview.estYearlyEarnings"),
      value: formatEstimate(yearly),
      testID: "earn-review-yearly",
    },
  ];

  return (
    <View className="flex-1 gap-[24px]" testID="earn-review-sheet">
      <BottomSheetHeader title={t("earnReview.sheetTitle")} layout="centered" />

      <View className="gap-[12px]">
        <View className="gap-[16px] rounded-[16px] bg-background-tertiary p-[16px]">
          <Text md medium primary>
            {t("earnReview.title")}
          </Text>

          {depositBalance && (
            <View className="gap-[16px]">
              <SwapReviewTokenRow
                token={depositBalance}
                amount={tokenAmount || "0"}
                symbol={selectedAssetCode}
                fiatString={formatFiatOrUnknown(depositUsd)}
              />

              <View className="w-[40px] items-center">
                <Icon.ArrowDown
                  size={16}
                  color={themeColors.foreground.primary}
                />
              </View>

              <View className="w-full flex-row items-center gap-[16px]">
                <BlendPoolIcon className="size-[40px] rounded-[4px]" />
                <View className="flex-1">
                  <Text sm medium secondary>
                    {t("earnReview.to")}
                  </Text>
                  <Text lg medium primary testID="earn-review-pool">
                    {pool?.name ? getPoolDisplayName(pool.name, t) : "--"}
                  </Text>
                </View>
              </View>
            </View>
          )}
        </View>

        {(isMalicious ||
          isSuspicious ||
          isExpectedToFail ||
          isUnableToScan) && (
          <Banner
            testID="security-warning-banner"
            variant={isMalicious ? "error" : "warning"}
            text={bannerText}
            onPress={onSecurityWarningPress}
          />
        )}

        <EarnDetailsCard rows={detailRows} testID="earn-review-details" />

        <EarnTransactionDetailsRow
          transactionXdr={transactionXDR || ""}
          analyticsEvent={AnalyticsEvent.VIEW_EARN_TRANSACTION_DETAILS}
        />
      </View>

      <EarnReviewFooter
        onSettingsPress={onSettingsPress}
        onCancel={handleCancel}
        onConfirm={handleConfirm}
        canConfirm={canConfirm}
        isConfirmLoading={isRebuilding}
        isUntrusted={!isTrusted}
        isMalicious={isMalicious}
      />
    </View>
  );
};

export default EarnReviewBottomSheet;
