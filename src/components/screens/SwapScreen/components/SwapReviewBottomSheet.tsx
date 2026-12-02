import { BottomSheetModal } from "@gorhom/bottom-sheet";
import BottomSheet from "components/BottomSheet";
import { BottomSheetHeader } from "components/BottomSheetHeader";
import { List } from "components/List";
import SignTransactionDetailsBottomSheet, {
  SignTransactionDetailsHeader,
} from "components/screens/SignTransactionDetails/components/SignTransactionDetailsBottomSheet";
import { useSignTransactionDetails } from "components/screens/SignTransactionDetails/hooks/useSignTransactionDetails";
import { SwapReviewTokenRow } from "components/screens/SwapScreen/components/SwapReviewTokenRow";
import { TrustlineInfoBottomSheet } from "components/screens/SwapScreen/components/TrustlineInfoBottomSheet";
import {
  useReviewSecuritySummary,
  useReviewTokens,
  useStableConversionRate,
} from "components/screens/SwapScreen/hooks";
import Avatar from "components/sds/Avatar";
import { Banner } from "components/sds/Banner";
import { Button } from "components/sds/Button";
import { BUTTON_THEME } from "components/sds/Button/theme";
import Icon from "components/sds/Icon";
import { TextButton } from "components/sds/TextButton";
import { Text } from "components/sds/Typography";
import { AnalyticsEvent } from "config/analyticsConfig";
import { DEFAULT_PADDING, NATIVE_TOKEN_CODE } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { useSwapStore } from "ducks/swap";
import { useTransactionBuilderStore } from "ducks/transactionBuilder";
import { pxValue } from "helpers/dimensions";
import { formatTokenForDisplay } from "helpers/formatAmount";
import { truncateAddress } from "helpers/stellar";
import useAppTranslation from "hooks/useAppTranslation";
import { useBalancesList } from "hooks/useBalancesList";
import useColors from "hooks/useColors";
import { useFeeDetailsBottomSheet } from "hooks/useFeeDetailsBottomSheet";
import useGetActiveAccount from "hooks/useGetActiveAccount";
import React, { useCallback, useRef } from "react";
import { TouchableOpacity, View } from "react-native";
import type { SecurityAssessment } from "services/blockaid/types";

type SwapReviewBottomSheetProps = {
  onSecurityWarningPress?: () => void;
  transactionSecurityAssessment: SecurityAssessment;
  sourceSecurityAssessment: SecurityAssessment;
  destinationSecurityAssessment: SecurityAssessment;
};

const SwapReviewBottomSheet: React.FC<SwapReviewBottomSheetProps> = ({
  onSecurityWarningPress,
  transactionSecurityAssessment,
  sourceSecurityAssessment,
  destinationSecurityAssessment,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const { account } = useGetActiveAccount();
  const { network } = useAuthenticationStore();

  const {
    sourceAmount,
    destinationAmount,
    pathResult,
    sourceTokenSymbol,
    sourceTokenId,
    destinationToken: destinationTokenDescriptor,
  } = useSwapStore();
  // Amount sold, fee and trustline come from the transaction the user signs,
  // not the quote.
  const { transactionXDR, swapReview } = useTransactionBuilderStore();
  const transactionDetails = useSignTransactionDetails({
    xdr: transactionXDR || "",
  });
  const swapTransactionDetailsBottomSheetModalRef =
    useRef<BottomSheetModal>(null);
  const trustlineInfoRef = useRef<BottomSheetModal>(null);

  const { openFeeDetails, feeDetailsSheets } = useFeeDetailsBottomSheet({
    isSorobanContext: false,
  });

  const handleOpenTransactionDetails = () => {
    swapTransactionDetailsBottomSheetModalRef.current?.present();
  };

  const handleDismiss = useCallback(() => {
    swapTransactionDetailsBottomSheetModalRef.current?.dismiss();
  }, []);

  const renderDetailsHeader = useCallback(
    () => <SignTransactionDetailsHeader onDismiss={handleDismiss} />,
    [handleDismiss],
  );

  const { stableConversionRate } = useStableConversionRate({
    pathResult,
    sourceTokenSymbol,
    destinationTokenSymbol: destinationTokenDescriptor?.tokenCode ?? "",
  });

  const { balanceItems } = useBalancesList({
    publicKey: account?.publicKey ?? "",
    network,
  });

  const {
    sourceToken,
    destinationToken,
    sourceTokenFiatAmount,
    destinationTokenFiatAmount,
  } = useReviewTokens({
    balanceItems,
    sourceTokenId,
    sourceAmount,
    destinationAmount,
    destinationTokenDescriptor,
    pathResult,
  });

  const publicKey = account?.publicKey;

  const {
    isMalicious,
    isSuspicious,
    isExpectedToFail,
    isUnableToScan,
    isSourceMalicious,
    isSourceSuspicious,
    isDestMalicious,
    isDestSuspicious,
    bannerText,
  } = useReviewSecuritySummary({
    transactionSecurityAssessment,
    sourceSecurityAssessment,
    destinationSecurityAssessment,
    sourceTokenId,
    destinationTokenDescriptor,
  });

  return (
    <View className="flex-1" testID="swap-review-sheet">
      <View className="mb-[24px]">
        <BottomSheetHeader
          title={t("swapScreen.review.sheetTitle")}
          layout="centered"
        />
      </View>
      <View className="rounded-[16px] p-[16px] gap-[16px] bg-background-tertiary">
        <Text md medium primary>
          {t("swapScreen.review.title")}
        </Text>

        <View className="gap-[16px]">
          <SwapReviewTokenRow
            token={sourceToken}
            amount={swapReview?.sendAmount ?? sourceAmount}
            symbol={sourceTokenSymbol}
            fiatString={sourceTokenFiatAmount}
            isMalicious={isSourceMalicious}
            isSuspicious={isSourceSuspicious}
          />

          <View className="w-[40px] flex items-center">
            <Icon.ArrowDown size={16} color={themeColors.foreground.primary} />
          </View>

          <SwapReviewTokenRow
            token={destinationToken}
            amount={destinationAmount}
            symbol={destinationTokenDescriptor?.tokenCode ?? ""}
            fiatString={destinationTokenFiatAmount}
            // Carry the descriptor's iconUrl so non-held destinations render
            // their logo instead of a 2-letter fallback.
            iconUrl={destinationTokenDescriptor?.iconUrl}
            isMalicious={isDestMalicious}
            isSuspicious={isDestSuspicious}
          />
        </View>
      </View>

      {swapReview?.addsTrustline && destinationTokenDescriptor && (
        <Banner
          className="mt-[16px]"
          variant="highlight"
          text={t("swapScreen.trustlineBanner", {
            tokenCode: destinationTokenDescriptor.tokenCode,
          })}
          onPress={() => trustlineInfoRef.current?.present()}
        />
      )}

      {(isMalicious || isSuspicious || isExpectedToFail || isUnableToScan) && (
        <Banner
          testID="security-warning-banner"
          className="mt-[16px]"
          variant={isMalicious ? "error" : "warning"}
          text={bannerText}
          onPress={onSecurityWarningPress}
        />
      )}

      <List
        variant="secondary"
        className="mt-[16px]"
        items={[
          {
            icon: <Icon.Wallet01 size={16} themeColor="gray" />,
            titleComponent: (
              <Text md secondary>
                {t("swapScreen.review.wallet")}
              </Text>
            ),
            trailingContent: (
              <View className="flex-row items-center gap-[8px]">
                <Avatar
                  size="sm"
                  publicAddress={publicKey ?? ""}
                  hasDarkBackground
                />
                <Text md medium>
                  {account?.accountName ||
                    truncateAddress(publicKey ?? "", 4, 4)}
                </Text>
              </View>
            ),
          },
          {
            icon: (
              <Icon.SwitchHorizontal01
                size={16}
                color={themeColors.foreground.primary}
              />
            ),
            titleComponent: (
              <Text md secondary>
                {t("swapScreen.review.rate")}
              </Text>
            ),
            trailingContent: (
              <Text md medium>
                {stableConversionRate || "--"}
              </Text>
            ),
          },
          {
            icon: (
              <Icon.Route size={16} color={themeColors.foreground.primary} />
            ),
            titleComponent: (
              <Text md secondary>
                {t("transactionAmountScreen.details.fee")}
              </Text>
            ),
            trailingContent: (
              <View className="flex-row items-center gap-[8px]">
                <TouchableOpacity
                  onPress={openFeeDetails}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  className="mt-[2px]"
                >
                  <Icon.InfoCircle themeColor="gray" size={16} />
                </TouchableOpacity>
                <Text md medium testID="swap-review-fee">
                  {swapReview
                    ? formatTokenForDisplay(swapReview.fee, NATIVE_TOKEN_CODE)
                    : "--"}
                </Text>
              </View>
            ),
          },
        ]}
      />

      <TouchableOpacity
        className="flex-row items-center gap-[4px] rounded-[16px] border border-gray-5 bg-background-primary px-[16px] py-[12px] mt-[16px]"
        onPress={handleOpenTransactionDetails}
      >
        <Icon.List size={16} color={themeColors.foreground.primary} />
        <Text md semiBold primary>
          {t("dappRequestBottomSheetContent.transactionDetails")}
        </Text>
      </TouchableOpacity>
      {transactionDetails && (
        <BottomSheet
          modalRef={swapTransactionDetailsBottomSheetModalRef}
          scrollable
          enablePanDownToClose={false}
          analyticsEvent={AnalyticsEvent.VIEW_SWAP_TRANSACTION_DETAILS}
          scrollViewHeaderComponent={renderDetailsHeader}
          customContent={
            <SignTransactionDetailsBottomSheet data={transactionDetails} />
          }
        />
      )}
      <BottomSheet
        modalRef={trustlineInfoRef}
        customContent={
          <TrustlineInfoBottomSheet
            bottomSheetModalRef={trustlineInfoRef}
            tokenCode={destinationTokenDescriptor?.tokenCode}
          />
        }
      />
      {feeDetailsSheets}
    </View>
  );
};

type SwapReviewFooterProps = {
  isMalicious: boolean;
  isSuspicious: boolean;
  isExpectedToFail?: boolean;
  onCancel?: () => void;
  onConfirm?: () => void;
  isBuilding?: boolean;
  onSettingsPress?: () => void;
  transactionXDR?: string;
};

export const SwapReviewFooter: React.FC<SwapReviewFooterProps> = React.memo(
  (props) => {
    const { t } = useAppTranslation();
    const { themeColors } = useColors();

    const {
      isMalicious,
      isSuspicious,
      isExpectedToFail = false,
      onCancel,
      onConfirm,
      isBuilding = false,
      transactionXDR,
      onSettingsPress,
    } = props;

    const isTrusted = !isMalicious && !isSuspicious && !isExpectedToFail;
    const isDisabled = !transactionXDR || isBuilding;

    const renderButtons = () => {
      const confirmButton = (
        <View className="flex-1">
          <Button
            biometric={!isDisabled}
            onPress={onConfirm}
            secondary
            xl
            disabled={isDisabled}
            testID="swap-review-confirm-button"
          >
            {t("common.confirm")}
          </Button>
        </View>
      );
      const settingsButton = (
        <TouchableOpacity
          onPress={onSettingsPress}
          className="border border-gray-6 items-center justify-center"
          // Sized to sit flush beside the xl Button next to it
          style={{
            height: pxValue(BUTTON_THEME.height.xl),
            borderRadius: pxValue(BUTTON_THEME.height.xl / 2),
            width: pxValue(BUTTON_THEME.height.xl),
          }}
        >
          <Icon.Settings04 size={18} color={themeColors.foreground.primary} />
        </TouchableOpacity>
      );

      const cancelButton = (
        <View className={`${isTrusted ? "flex-1" : "w-full"}`}>
          <Button
            secondary={isSuspicious || isExpectedToFail}
            tertiary={isTrusted}
            destructive={isMalicious}
            xl
            isFullWidth
            onPress={onCancel}
            testID="swap-review-cancel-button"
          >
            {t("common.cancel")}
          </Button>
        </View>
      );

      const confirmAnywayButton = (
        <TextButton
          text={t("transactionAmountScreen.confirmAnyway")}
          onPress={onConfirm}
          disabled={isDisabled}
          variant={isMalicious ? "error" : "secondary"}
          testID="swap-review-confirm-anyway-button"
        />
      );

      if (!isTrusted) {
        return (
          <View className="gap-3">
            {cancelButton}
            {confirmAnywayButton}
          </View>
        );
      }

      return (
        <>
          {onSettingsPress && settingsButton}
          {cancelButton}
          {confirmButton}
        </>
      );
    };

    return (
      <View
        className={`${isTrusted ? "flex-row" : "flex-col"} bg-background-primary w-full pt-[24px]`}
        style={{
          paddingHorizontal: pxValue(DEFAULT_PADDING),
          paddingBottom: pxValue(DEFAULT_PADDING),
          gap: pxValue(isTrusted ? 8 : 12),
        }}
      >
        {renderButtons()}
      </View>
    );
  },
);

export default SwapReviewBottomSheet;
