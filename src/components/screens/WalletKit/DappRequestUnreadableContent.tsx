import { PinnedSlot, PinnedSlots } from "components/BottomSheetPinnedSlots";
import {
  UnreadableTransactionNotice,
  UnreadableTransactionNoticeVariant,
} from "components/screens/SignTransactionDetails/components/UnreadableTransactionNotice";
import { Button } from "components/sds/Button";
import useAppTranslation from "hooks/useAppTranslation";
import React from "react";
import { View } from "react-native";

interface DappRequestUnreadableContentProps {
  /** The request sheet's header row: the dApp and what it is asking for. */
  header: React.ReactNode;
  /** Rejects the request. */
  onCancelRequest: () => void;
  /**
   * An approval is already in flight, which is possible when the details only
   * fail to render after the user confirmed. Cancel is disabled while it is,
   * like the request buttons' Cancel, so that a rejection doesn't go out for a
   * request that may still be signed.
   */
  isSigning?: boolean;
  /**
   * What the request asks to sign, which picks the notice's wording. An
   * auth-entry request passes `AuthEntry`; left out, the notice uses the
   * transaction wording.
   */
  variant?: UnreadableTransactionNoticeVariant;
  /** Set when the sheet scrolls, to pin the header and the button. */
  pinnedSlots?: PinnedSlots;
}

/**
 * The request sheet's content for a dApp request whose details can't be
 * displayed. It fails closed: the header, the unreadable notice and a single
 * Cancel, which rejects the request, except while an approval is already in
 * flight (`isSigning`), when Cancel is disabled. The notice is worded for what
 * the request asks to sign (`variant`).
 *
 * There is no Confirm, because confirming would be signing blind, and there
 * are no banners: the Blockaid one opens a sheet that offers to confirm
 * anyway.
 */
export const DappRequestUnreadableContent: React.FC<
  DappRequestUnreadableContentProps
> = ({ header, onCancelRequest, isSigning, variant, pinnedSlots }) => {
  const { t } = useAppTranslation();

  return (
    <View
      className={`flex-1 justify-center gap-[16px] ${
        pinnedSlots ? "" : "mt-2"
      }`}
      testID="dapp-request-bottom-sheet"
    >
      <PinnedSlot slots={pinnedSlots} name="header">
        {header}
      </PinnedSlot>

      <UnreadableTransactionNotice variant={variant} />

      <PinnedSlot slots={pinnedSlots} name="footer">
        <View className="w-full">
          <Button
            tertiary
            xl
            isFullWidth
            onPress={onCancelRequest}
            disabled={isSigning}
            testID="dapp-request-cancel-button"
          >
            {t("common.cancel")}
          </Button>
        </View>
      </PinnedSlot>
    </View>
  );
};
