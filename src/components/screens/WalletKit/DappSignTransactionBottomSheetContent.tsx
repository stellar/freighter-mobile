import Blockaid from "@blockaid/client";
import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { PinnedSlot, PinnedSlots } from "components/BottomSheetPinnedSlots";
import { List } from "components/List";
import {
  CallsNotPreviewedBanner,
  CallsNotPreviewedSheet,
} from "components/StateChanges/CallsNotPreviewed";
import {
  StateChangesRequestType,
  StateChangesSection,
} from "components/StateChanges/StateChangesSection";
import {
  SignTransactionDetailsButton,
  SignTransactionDetailsSheet,
} from "components/screens/SignTransactionDetails";
import { SignTransactionDetailsInterface } from "components/screens/SignTransactionDetails/types";
import { DappRequestBanners } from "components/screens/WalletKit/DappRequestBanners";
import { DappRequestButtons } from "components/screens/WalletKit/DappRequestButtons";
import { DappRequestUnreadableContent } from "components/screens/WalletKit/DappRequestUnreadableContent";
import { useDappHeader } from "components/screens/WalletKit/useDappHeader";
import { App } from "components/sds/App";
import Avatar from "components/sds/Avatar";
import { Badge, IconPosition } from "components/sds/Badge";
import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import { AnalyticsEvent } from "config/analyticsConfig";
import { NATIVE_TOKEN_CODE, NetworkDetails } from "config/constants";
import { ActiveAccount } from "ducks/auth";
import { StellarSignXDRParams, WalletKitSessionRequest } from "ducks/walletKit";
import { formatTokenForDisplay } from "helpers/formatAmount";
import { useTransactionBalanceListItems } from "hooks/blockaid/useTransactionBalanceListItems";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import { useStateChangeGroups } from "hooks/useStateChangeGroups";
import React, { useLayoutEffect, useMemo, useRef } from "react";
import { View } from "react-native";
import { StateChangesViewState } from "services/simulateStateChanges/types";

interface DappSignTransactionBottomSheetContentProps {
  requestEvent: WalletKitSessionRequest | null;
  account: ActiveAccount | null;
  networkDetails: NetworkDetails;
  onCancelRequest: () => void;
  onConfirm: () => void;
  isSigning: boolean;
  isMalicious?: boolean;
  isSuspicious?: boolean;
  /** The transaction's simulation reverted: it will fail, but isn't flagged. */
  isExpectedToFail?: boolean;
  isUnableToScan?: boolean;
  transactionScanResult?: Blockaid.StellarTransactionScanResponse;
  securityWarningAction?: () => void;
  signTransactionDetails?: SignTransactionDetailsInterface | null;
  isMemoMissing?: boolean;
  isValidatingMemo?: boolean;
  onBannerPress?: () => void;
  /** The request's details can't be displayed, so it can only be rejected. */
  isUndisplayable?: boolean;
  /** Called when the transaction details throw while rendering. */
  onDetailsRenderError?: () => void;
  /** Set when the sheet scrolls, to pin the header and the buttons. */
  pinnedSlots?: PinnedSlots;
  /** Reports whether the request's state changes are still loading. */
  onStateChangesLoadingChange?: (isLoading: boolean) => void;
}

const formatFeeAmount = (feeXlm?: string | number) => {
  if (!feeXlm) return "--";
  return formatTokenForDisplay(String(feeXlm), NATIVE_TOKEN_CODE);
};

/**
 * The request sheet's content for a transaction request (`stellar_signXDR` or
 * `stellar_signAndSubmitXDR`): the dApp, any banners, the balance changes, the
 * wallet, network, memo and fee, the transaction details and the request
 * buttons.
 *
 * A request whose details can't be displayed (`isUndisplayable`) fails closed
 * instead: it gets {@link DappRequestUnreadableContent}, with the same header
 * and only Cancel, which is disabled while an approval is in flight
 * (`isSigning`). A render error in the details is reported through
 * `onDetailsRenderError`, which is how the provider makes the request fail
 * closed.
 *
 * The details sheet sits in the same keyed slot in both layouts, so the switch
 * doesn't unmount it: a details sheet that is open when its render error fails
 * the request closed stays open, showing its own notice, until the user closes
 * it on the Cancel-only request.
 */
export const DappSignTransactionBottomSheetContent: React.FC<
  DappSignTransactionBottomSheetContentProps
> = ({
  requestEvent,
  account,
  networkDetails,
  onCancelRequest,
  onConfirm,
  isSigning,
  isMalicious,
  isSuspicious,
  isExpectedToFail,
  isUnableToScan,
  transactionScanResult,
  securityWarningAction,
  signTransactionDetails,
  isMemoMissing,
  isValidatingMemo,
  onBannerPress,
  isUndisplayable,
  onDetailsRenderError,
  pinnedSlots,
  onStateChangesLoadingChange,
}) => {
  const { themeColors } = useColors();
  const { t } = useAppTranslation();
  const detailsSheetModalRef = useRef<BottomSheetModal>(null);
  const callsNotPreviewedModalRef = useRef<BottomSheetModal>(null);

  const memoValue = signTransactionDetails?.summary.memo?.value;

  const transactionXdr = (
    requestEvent?.params?.request?.params as StellarSignXDRParams | undefined
  )?.xdr;
  const stateChanges = useStateChangeGroups({
    transactionXdr: isUndisplayable ? undefined : transactionXdr,
    accountAddress: account?.publicKey,
    network: networkDetails.network,
  });
  const hasStateChanges = stateChanges.isEnabled;
  const hasCallsNotPreviewed =
    hasStateChanges && stateChanges.callsNotPreviewed.length > 0;
  const isStateChangesLoading = hasStateChanges && stateChanges.isLoading;

  // Confirm waits for the state changes, on every path that can approve.
  useLayoutEffect(() => {
    onStateChangesLoadingChange?.(isStateChangesLoading);

    return () => onStateChangesLoadingChange?.(false);
  }, [isStateChangesLoading, onStateChangesLoadingChange]);

  const transactionBalanceListItems = useTransactionBalanceListItems(
    hasStateChanges ? undefined : transactionScanResult,
    signTransactionDetails,
    account?.publicKey,
  );

  const accountList = useMemo(
    () => [
      {
        icon: hasStateChanges ? undefined : (
          <Icon.Wallet01 size={16} color={themeColors.foreground.primary} />
        ),
        title: hasStateChanges ? t("stateChanges.account") : t("wallet"),
        trailingContent: (
          <View className="flex-row items-center gap-2">
            <Avatar
              size="sm"
              publicAddress={account?.publicKey ?? ""}
              hasDarkBackground
            />
            <Text md primary>
              {account?.accountName}
            </Text>
          </View>
        ),
        titleColor: themeColors.text.secondary,
      },
      {
        icon: hasStateChanges ? undefined : (
          <Icon.Globe02 size={16} color={themeColors.foreground.primary} />
        ),
        title: t("network"),
        trailingContent: (
          <Text md primary>
            {networkDetails.networkName}
          </Text>
        ),
        titleColor: themeColors.text.secondary,
      },
      ...(isMemoMissing || memoValue
        ? [
            {
              icon: hasStateChanges ? undefined : (
                <Icon.Annotation
                  size={16}
                  color={themeColors.foreground.primary}
                />
              ),
              titleComponent: (
                <View className="flex-row items-center gap-[8px]">
                  <Text md secondary>
                    {t("transactionAmountScreen.details.memo")}
                  </Text>
                  {isMemoMissing && (
                    <Badge
                      variant="error"
                      icon={<Icon.AlertTriangle size={14} themeColor="red" />}
                      iconPosition={IconPosition.LEFT}
                    >
                      {t("common.required")}
                    </Badge>
                  )}
                </View>
              ),
              trailingContent: memoValue ? (
                <Text md primary>
                  {String(memoValue)}
                </Text>
              ) : (
                <Text md secondary>
                  {t("transactionAmountScreen.details.none")}
                </Text>
              ),
            },
          ]
        : []),
      {
        icon: hasStateChanges ? undefined : (
          <Icon.Route size={16} color={themeColors.foreground.primary} />
        ),
        title: t("transactionAmountScreen.details.fee"),
        trailingContent: (
          <View className="flex-row items-center gap-2">
            <Text md primary>
              {formatFeeAmount(signTransactionDetails?.summary.feeXlm)}
            </Text>
          </View>
        ),
        titleColor: themeColors.text.secondary,
      },
    ],
    [
      account,
      themeColors,
      t,
      networkDetails.networkName,
      signTransactionDetails?.summary.feeXlm,
      isMemoMissing,
      memoValue,
      hasStateChanges,
    ],
  );

  const header = useDappHeader(requestEvent, account);
  if (!header) return null;
  const { dAppName, dAppFavicon, dAppDomain } = header;

  const headerRow = (
    <View className="flex-row items-center gap-[12px] w-full">
      <App size="lg" appName={dAppName} favicon={dAppFavicon} />
      <View className="ml-2">
        <Text
          md
          xl={hasStateChanges}
          semiBold={hasStateChanges}
          primary
          testID="sign-transaction-title"
        >
          {hasCallsNotPreviewed
            ? t("stateChanges.unexpectedAuthorization")
            : t("dappRequestBottomSheetContent.confirmTransaction")}
        </Text>
        {dAppDomain && (
          <Text sm medium={hasStateChanges} secondary>
            {dAppDomain}
          </Text>
        )}
      </View>
    </View>
  );

  const detailsSheet = signTransactionDetails ? (
    <SignTransactionDetailsSheet
      key="details-sheet"
      modalRef={detailsSheetModalRef}
      data={signTransactionDetails}
      analyticsEvent={AnalyticsEvent.VIEW_SIGN_DAPP_TRANSACTION_DETAILS}
      onRenderError={onDetailsRenderError}
    />
  ) : null;

  if (isUndisplayable) {
    return (
      <>
        <DappRequestUnreadableContent
          key="request"
          header={headerRow}
          onCancelRequest={onCancelRequest}
          isSigning={isSigning}
          pinnedSlots={pinnedSlots}
        />
        {detailsSheet}
      </>
    );
  }

  const banners = (
    <DappRequestBanners
      isMemoMissing={isMemoMissing}
      onBannerPress={onBannerPress}
      isMalicious={isMalicious}
      isSuspicious={isSuspicious}
      isExpectedToFail={isExpectedToFail}
      isUnableToScan={isUnableToScan}
      securityWarningAction={securityWarningAction}
    />
  );

  // The warnings sit above the state changes. When the changes cannot be
  // shown, the section's own warning takes their place and the others join it.
  const hasWarningsInSection =
    hasStateChanges &&
    (stateChanges.state === StateChangesViewState.MAY_FAIL ||
      stateChanges.state === StateChangesViewState.UNAVAILABLE);

  const callsNotPreviewedSheet = hasCallsNotPreviewed ? (
    <CallsNotPreviewedSheet
      key="calls-not-previewed-sheet"
      modalRef={callsNotPreviewedModalRef}
      calls={stateChanges.callsNotPreviewed}
    />
  ) : null;

  return (
    <>
      <View
        key="request"
        className={`flex-1 justify-center gap-[16px] ${
          pinnedSlots ? "" : "mt-2"
        }`}
        testID="dapp-request-bottom-sheet"
      >
        <PinnedSlot slots={pinnedSlots} name="header">
          {headerRow}

          {!hasWarningsInSection && banners}
          {hasCallsNotPreviewed && (
            <CallsNotPreviewedBanner
              count={stateChanges.callsNotPreviewed.length}
              onPress={() => callsNotPreviewedModalRef.current?.present()}
            />
          )}
        </PinnedSlot>

        <View className="gap-[12px]">
          {hasStateChanges ? (
            <StateChangesSection
              state={stateChanges.state}
              groups={stateChanges.groups}
              requestType={StateChangesRequestType.TRANSACTION}
              network={networkDetails.network}
              banners={hasWarningsInSection ? banners : undefined}
            />
          ) : (
            <List variant="secondary" items={transactionBalanceListItems} />
          )}
          <List variant="secondary" items={accountList} />
          {signTransactionDetails && (
            <SignTransactionDetailsButton
              onPress={() => detailsSheetModalRef.current?.present()}
            />
          )}
        </View>

        <PinnedSlot slots={pinnedSlots} name="footer">
          {!isMalicious &&
            !isSuspicious &&
            !isExpectedToFail &&
            !isUnableToScan && (
              <Text sm secondary textAlign="center">
                {t("blockaid.security.site.confirmTrust")}
              </Text>
            )}

          <View className="w-full">
            <DappRequestButtons
              isMalicious={isMalicious}
              isSuspicious={isSuspicious}
              isExpectedToFail={isExpectedToFail}
              isUnableToScan={isUnableToScan}
              isSigning={isSigning}
              isValidatingMemo={isValidatingMemo}
              isMemoMissing={isMemoMissing}
              isConfirmDisabled={isStateChangesLoading}
              isConfirmDestructive={hasCallsNotPreviewed}
              onCancelRequest={onCancelRequest}
              onConfirm={onConfirm}
            />
          </View>
        </PinnedSlot>
      </View>
      {detailsSheet}
      {callsNotPreviewedSheet}
    </>
  );
};
