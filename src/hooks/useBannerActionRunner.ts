import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { NATIVE_TOKEN_CODE } from "config/constants";
import {
  MAIN_TAB_ROUTES,
  MANAGE_TOKENS_ROUTES,
  ROOT_NAVIGATOR_ROUTES,
  RootStackParamList,
  SEND_PAYMENT_ROUTES,
  SWAP_ROUTES,
} from "config/routes";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { useTransactionSettingsStore } from "ducks/transactionSettings";
import { BannerAction } from "helpers/promoBanner";
import {
  findHeldBannerToken,
  PROMO_BANNER_SOURCE,
  PromoBannerAttribution,
  toSwapTokenId,
} from "helpers/promoBannerActions";
import { useInAppBrowser } from "hooks/useInAppBrowser";
import { useCallback, useRef } from "react";

type ScreenAction = Extract<BannerAction, { type: "screen" }>;

// A second press this soon after the first is the same tap landing twice.
const ACTION_GUARD_MS = 1000;

/**
 * The balances the store holds for the account and network in use. A
 * snapshot left over from another account or network counts as none.
 */
const readCurrentBalances = () => {
  const { account, network } = useAuthenticationStore.getState();
  const { balances, isFunded, fetchedPublicKey, fetchedNetwork } =
    useBalancesStore.getState();
  const isCurrent =
    !!account &&
    fetchedPublicKey === account.publicKey &&
    fetchedNetwork === network;

  return {
    heldIds: isCurrent ? Object.keys(balances) : [],
    isFunded: isCurrent && isFunded,
    // As Home's Send and Swap tiles: there has to be something to spend.
    hasFunds:
      isCurrent &&
      Object.values(balances).some((balance) =>
        balance.total?.isGreaterThan(0),
      ),
  };
};

/**
 * Runs a banner's validated action, from the Home card or from a button on
 * the expanded page. An action only navigates: it opens a web link, or one
 * of five wallet screens with a token preselected.
 *
 * A token the destination screen cannot use (one the account does not hold,
 * for Swap's source and for Send) is dropped, and the screen opens in its
 * default state.
 *
 * A screen opens only where Home would offer it. Swap needs its flag on,
 * Swap and Send need a balance to spend, and Add token needs a funded
 * account. Otherwise the button does nothing, as it does for Discover
 * while Discover is switched off.
 */
export const useBannerActionRunner = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { open: openInAppBrowser } = useInAppBrowser();

  const runScreenAction = useCallback(
    (action: ScreenAction, attribution: PromoBannerAttribution) => {
      const { heldIds, isFunded, hasFunds } = readCurrentBalances();

      switch (action.screen) {
        case "receive":
          navigation.navigate(ROOT_NAVIGATOR_ROUTES.SCAN_RECEIVE_SCREEN, {
            initialTab: "receive",
          });
          break;

        case "discover":
          // With Discover switched off there is no tab to open, so the
          // button does nothing.
          if (useRemoteConfigStore.getState().discover_enabled) {
            const target = { screen: MAIN_TAB_ROUTES.TAB_DISCOVERY };
            // From the expanded page the tabs are lower in the stack, so
            // the page is popped. Home's own navigation is the tab bar's,
            // which has no popTo and switches tabs with navigate.
            if (typeof navigation.popTo === "function") {
              navigation.popTo(ROOT_NAVIGATOR_ROUTES.MAIN_TAB_STACK, target);
            } else {
              navigation.navigate(ROOT_NAVIGATOR_ROUTES.MAIN_TAB_STACK, target);
            }
          }
          break;

        case "swap": {
          if (!useRemoteConfigStore.getState().swap_enabled || !hasFunds) {
            break;
          }
          const from = action.params?.from
            ? findHeldBannerToken(action.params.from, heldIds)
            : null;
          navigation.navigate(ROOT_NAVIGATOR_ROUTES.SWAP_STACK, {
            screen: SWAP_ROUTES.SWAP_AMOUNT_SCREEN,
            params: {
              tokenId: from?.tokenId ?? NATIVE_TOKEN_CODE,
              tokenSymbol: from?.tokenSymbol ?? NATIVE_TOKEN_CODE,
              destinationTokenId: action.params?.to
                ? toSwapTokenId(action.params.to)
                : undefined,
              source: PROMO_BANNER_SOURCE,
              bannerId: attribution.bannerId,
              ctaId: attribution.ctaId,
            },
          });
          break;
        }

        case "send": {
          if (!hasFunds) {
            break;
          }
          const token = action.params?.asset
            ? findHeldBannerToken(action.params.asset, heldIds)
            : null;
          if (token) {
            // As TokenDetailsScreen does: the token is chosen, so the flow
            // starts at the recipient.
            const { saveSelectedTokenId, saveSelectedCollectibleDetails } =
              useTransactionSettingsStore.getState();
            saveSelectedTokenId(token.tokenId);
            saveSelectedCollectibleDetails({
              collectionAddress: "",
              tokenId: "",
            });
            navigation.navigate(ROOT_NAVIGATOR_ROUTES.SEND_PAYMENT_STACK, {
              screen: SEND_PAYMENT_ROUTES.SEND_SEARCH_CONTACTS_SCREEN,
              params: { dismissToPreviousScreen: true },
            });
          } else {
            // As Home's Send tile does: the flow starts at the token picker.
            navigation.navigate(ROOT_NAVIGATOR_ROUTES.SEND_PAYMENT_STACK, {
              screen: SEND_PAYMENT_ROUTES.TRANSACTION_TOKEN_SCREEN,
            });
          }
          break;
        }

        case "add_token":
          if (!isFunded) {
            break;
          }
          navigation.navigate(ROOT_NAVIGATOR_ROUTES.MANAGE_TOKENS_STACK, {
            screen: MANAGE_TOKENS_ROUTES.ADD_TOKEN_SCREEN,
            params: { initialSearchTerm: action.params?.query },
          });
          break;

        default:
          break;
      }
    },
    [navigation],
  );

  const lastRunAt = useRef(0);

  return useCallback(
    (action: BannerAction, attribution: PromoBannerAttribution) => {
      // Two presses in a row would open the browser or the screen twice.
      const now = Date.now();
      if (now - lastRunAt.current < ACTION_GUARD_MS) {
        return;
      }
      lastRunAt.current = now;

      if (action.type === "url") {
        // The hook has already fallen back to the system browser by the
        // time it rejects, so there is nothing left to do here.
        openInAppBrowser(action.url).catch(() => {});
        return;
      }
      runScreenAction(action, attribution);
    },
    [openInAppBrowser, runScreenAction],
  );
};
