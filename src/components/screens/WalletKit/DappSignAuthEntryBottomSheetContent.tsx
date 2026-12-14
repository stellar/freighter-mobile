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
import { UnreadableTransactionNoticeVariant } from "components/screens/SignTransactionDetails/components/UnreadableTransactionNotice";
import {
  DappAuthEntryDetailsButton,
  DappAuthEntryDetailsSheet,
} from "components/screens/WalletKit/DappAuthEntryDetails";
import { DappRequestBanners } from "components/screens/WalletKit/DappRequestBanners";
import { DappRequestButtons } from "components/screens/WalletKit/DappRequestButtons";
import { DappRequestUnreadableContent } from "components/screens/WalletKit/DappRequestUnreadableContent";
import { useDappHeader } from "components/screens/WalletKit/useDappHeader";
import { App } from "components/sds/App";
import Avatar from "components/sds/Avatar";
import { Button } from "components/sds/Button";
import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import { NetworkDetails } from "config/constants";
import { ActiveAccount } from "ducks/auth";
import { WalletKitSessionRequest } from "ducks/walletKit";
import useAppTranslation from "hooks/useAppTranslation";
import { useClipboard } from "hooks/useClipboard";
import useColors from "hooks/useColors";
import { useStateChangeGroups } from "hooks/useStateChangeGroups";
import React, { useMemo, useRef } from "react";
import { Dimensions, ScrollView, View } from "react-native";
import { StateChangesViewState } from "services/simulateStateChanges/types";

interface DappSignAuthEntryBottomSheetContentProps {
  requestEvent: WalletKitSessionRequest | null;
  account: ActiveAccount | null;
  networkDetails: NetworkDetails;
  entryXdr: string;
  onCancelRequest: () => void;
  onConfirm: () => void;
  isSigning: boolean;
  isMalicious?: boolean;
  isSuspicious?: boolean;
  isUnableToScan?: boolean;
  securityWarningAction?: () => void;
  /** The request's details can't be displayed, so it can only be rejected. */
  isUndisplayable?: boolean;
  /** Called when the auth entry's details throw while rendering. */
  onDetailsRenderError?: () => void;
  /** Set when the sheet scrolls, to pin the header and the buttons. */
  pinnedSlots?: PinnedSlots;
}

/**
 * The request sheet's content for an auth-entry request
 * (`stellar_signAuthEntry`): the dApp, any banners, the raw entry, the wallet
 * and network, the entry's details and the request buttons.
 *
 * A request whose details can't be displayed (`isUndisplayable`) fails closed
 * instead: it gets {@link DappRequestUnreadableContent}, with the same header,
 * the notice in its auth-entry wording and only Cancel, which is disabled while
 * an approval is in flight (`isSigning`). A render error in the details is
 * reported through `onDetailsRenderError`, which is how the provider makes the
 * request fail closed.
 *
 * The details sheet sits in the same keyed slot in both layouts, so the switch
 * doesn't unmount it: a details sheet that is open when its render error fails
 * the request closed stays open, showing its own notice, until the user closes
 * it on the Cancel-only request.
 */
export const DappSignAuthEntryBottomSheetContent: React.FC<
  DappSignAuthEntryBottomSheetContentProps
> = ({
  requestEvent,
  account,
  networkDetails,
  entryXdr,
  onCancelRequest,
  onConfirm,
  isSigning,
  isMalicious,
  isSuspicious,
  isUnableToScan,
  securityWarningAction,
  isUndisplayable,
  onDetailsRenderError,
  pinnedSlots,
}) => {
  const { themeColors } = useColors();
  const { t } = useAppTranslation();
  const detailsSheetModalRef = useRef<BottomSheetModal>(null);
  const callsNotPreviewedModalRef = useRef<BottomSheetModal>(null);
  const { copyToClipboard } = useClipboard();

  const stateChanges = useStateChangeGroups({
    authEntryXdr: isUndisplayable ? undefined : entryXdr,
    accountAddress: account?.publicKey,
    network: networkDetails.network,
  });
  const hasStateChanges = stateChanges.isEnabled;
  const hasCallsNotPreviewed =
    hasStateChanges && stateChanges.callsNotPreviewed.length > 0;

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
    ],
    [account, themeColors, t, networkDetails.networkName, hasStateChanges],
  );

  const header = useDappHeader(requestEvent, account);
  if (!header) {
    return (
      <View className="flex-1 justify-center items-center gap-[16px] mt-2">
        <Text sm secondary>
          {t("walletKit.unableToLoadAuthEntry")}
        </Text>
        <Button tertiary onPress={onCancelRequest}>
          {t("common.cancel")}
        </Button>
      </View>
    );
  }
  const { dAppName, dAppFavicon, dAppDomain } = header;

  const defaultTitle = hasStateChanges
    ? t("stateChanges.confirmAuthorization")
    : t("dappRequestBottomSheetContent.signAuthEntry");
  const authEntryTitle = hasCallsNotPreviewed
    ? t("stateChanges.unexpectedAuthorization")
    : defaultTitle;

  const headerRow = (
    <View className="flex-row items-center gap-[12px] w-full">
      <App size="lg" appName={dAppName} favicon={dAppFavicon} />
      <View className="ml-2">
        <Text
          md
          xl={hasStateChanges}
          semiBold={hasStateChanges}
          primary
          testID="sign-auth-entry-title"
        >
          {authEntryTitle}
        </Text>
        {dAppDomain && (
          <Text sm medium={hasStateChanges} secondary>
            {dAppDomain}
          </Text>
        )}
      </View>
    </View>
  );

  const detailsSheet = (
    <DappAuthEntryDetailsSheet
      key="details-sheet"
      modalRef={detailsSheetModalRef}
      entryXdr={entryXdr}
      onRenderError={onDetailsRenderError}
    />
  );

  if (isUndisplayable) {
    return (
      <>
        <DappRequestUnreadableContent
          key="request"
          header={headerRow}
          onCancelRequest={onCancelRequest}
          isSigning={isSigning}
          variant={UnreadableTransactionNoticeVariant.AuthEntry}
          pinnedSlots={pinnedSlots}
        />
        {detailsSheet}
      </>
    );
  }

  const banners = (
    <DappRequestBanners
      isMalicious={isMalicious}
      isSuspicious={isSuspicious}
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
          {hasStateChanges && (
            <StateChangesSection
              state={stateChanges.state}
              groups={stateChanges.groups}
              requestType={StateChangesRequestType.AUTH_ENTRY}
              network={networkDetails.network}
              banners={hasWarningsInSection ? banners : undefined}
            />
          )}
          {!hasStateChanges && (
            <View
              className="rounded-[16px] p-[16px] gap-[12px]"
              style={{ backgroundColor: themeColors.background.secondary }}
            >
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center gap-[8px]">
                  <Icon.Key01 size={16} color={themeColors.text.secondary} />
                  <Text sm secondary>
                    {t("signTransactionDetails.authorizations.title")}
                  </Text>
                </View>
                <Icon.Copy01
                  size={14}
                  themeColor="gray"
                  onPress={() => copyToClipboard(entryXdr)}
                />
              </View>
              <ScrollView
                style={{
                  maxHeight: Dimensions.get("window").height * 0.2,
                }}
                showsVerticalScrollIndicator={false}
              >
                <Text
                  sm
                  primary
                  style={{ fontFamily: "monospace" }}
                  testID="auth-entry-xdr"
                >
                  {entryXdr}
                </Text>
              </ScrollView>
            </View>
          )}
          <List variant="secondary" items={accountList} />
          <DappAuthEntryDetailsButton
            onPress={() => detailsSheetModalRef.current?.present()}
            label={
              hasStateChanges
                ? t("stateChanges.authorizationDetails")
                : undefined
            }
          />
        </View>

        <PinnedSlot slots={pinnedSlots} name="footer">
          {!isMalicious && !isSuspicious && !isUnableToScan && (
            <Text sm secondary textAlign="center">
              {t("blockaid.security.site.confirmTrust")}
            </Text>
          )}

          <View className="w-full">
            <DappRequestButtons
              isMalicious={isMalicious}
              isSuspicious={isSuspicious}
              isUnableToScan={isUnableToScan}
              isSigning={isSigning}
              isConfirmDisabled={hasStateChanges && stateChanges.isLoading}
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
