import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { NavigationProp, useNavigation } from "@react-navigation/native";
import { NotEnoughTokenBottomSheetProps } from "components/screens/EarnScreen/components/NotEnoughTokenBottomSheet";
import { ReceiveFundsBottomSheetProps } from "components/screens/EarnScreen/components/ReceiveFundsBottomSheet";
import {
  NotEnoughVariant,
  isOnrampableAsset,
} from "components/screens/EarnScreen/helpers";
import { NATIVE_TOKEN_CODE, NetworkDetails } from "config/constants";
import {
  ADD_FUNDS_ROUTES,
  ROOT_NAVIGATOR_ROUTES,
  RootStackParamList,
} from "config/routes";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { useCallback, useRef } from "react";

/** The network fee is paid in XLM, so the fee sheet shows XLM's icon. */
const NATIVE_TOKEN = {
  type: "native" as const,
  code: NATIVE_TOKEN_CODE as "XLM",
};

/**
 * The sheets an Earn amount screen opens when the account lacks the XLM to
 * pay a transaction's fee: the fee sheet, which offers to buy XLM or receive
 * it, and the "Receive funds" QR sheet it opens on top of itself. The user
 * never leaves Earn to receive.
 *
 * Returns each sheet's ref, for the screen to render its `<BottomSheet>`
 * where it likes, and the props of its content. The screen adds the fee
 * sheet's title and body, which say what the XLM is for.
 */
export const useNetworkFeeSheets = (networkDetails: NetworkDetails) => {
  // Buy XLM lives outside EarnStack, so it needs the root's param list.
  const rootNavigation = useNavigation<NavigationProp<RootStackParamList>>();
  const isOnrampEnabled = useRemoteConfigStore((state) => state.onramp_enabled);
  const networkFeeSheetRef = useRef<BottomSheetModal>(null);
  const receiveFundsSheetRef = useRef<BottomSheetModal>(null);

  // Sends the user to buy XLM rather than just telling them they need it:
  // Coinbase opens on XLM.
  const handleBuy = useCallback(() => {
    networkFeeSheetRef.current?.dismiss();
    rootNavigation.navigate(ROOT_NAVIGATOR_ROUTES.BUY_XLM_STACK, {
      screen: ADD_FUNDS_ROUTES.ADD_FUNDS_SCREEN,
      params: { isUnfunded: false, token: NATIVE_TOKEN_CODE },
    });
  }, [rootNavigation]);

  const handleClose = useCallback(() => {
    networkFeeSheetRef.current?.dismiss();
  }, []);

  // Presented on top of the fee sheet rather than in its place, as the
  // review sheet's security-detail sheet is.
  const handleReceive = useCallback(() => {
    receiveFundsSheetRef.current?.present();
  }, []);

  // Back returns to the fee sheet underneath; X closes both.
  const handleReceiveBack = useCallback(() => {
    receiveFundsSheetRef.current?.dismiss();
  }, []);

  // The fee sheet underneath goes first: gorhom restores it as soon as the
  // top sheet starts closing and ignores a dismiss that arrives in between.
  const handleReceiveClose = useCallback(() => {
    networkFeeSheetRef.current?.dismiss();
    receiveFundsSheetRef.current?.dismiss();
  }, []);

  const networkFeeSheetProps: Omit<
    NotEnoughTokenBottomSheetProps,
    "title" | "body"
  > = {
    variant: isOnrampableAsset(
      NATIVE_TOKEN_CODE,
      networkDetails,
      isOnrampEnabled,
    )
      ? NotEnoughVariant.BUY_OR_TRANSFER
      : NotEnoughVariant.TRANSFER_ONLY,
    tokenCode: NATIVE_TOKEN_CODE,
    token: NATIVE_TOKEN,
    onBuy: handleBuy,
    onReceive: handleReceive,
    onClose: handleClose,
  };

  const receiveFundsSheetProps: ReceiveFundsBottomSheetProps = {
    onBack: handleReceiveBack,
    onClose: handleReceiveClose,
  };

  return {
    networkFeeSheetRef,
    receiveFundsSheetRef,
    networkFeeSheetProps,
    receiveFundsSheetProps,
  };
};
