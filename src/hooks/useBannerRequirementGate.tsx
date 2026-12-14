import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import BottomSheet from "components/BottomSheet";
import { BottomSheetHeader } from "components/BottomSheetHeader";
import AddTokenBottomSheetContent from "components/screens/AddTokenScreen/AddTokenBottomSheetContent";
import { Button } from "components/sds/Button";
import { Text } from "components/sds/Typography";
import { AnalyticsEvent } from "config/analyticsConfig";
import { BASE_RESERVE, TRUSTLINES_HELP_URL } from "config/constants";
import {
  MANAGE_TOKENS_ROUTES,
  ROOT_NAVIGATOR_ROUTES,
  RootStackParamList,
} from "config/routes";
import {
  FormattedSearchTokenRecord,
  TokenTypeWithCustomToken,
} from "config/types";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useBlockaidTokenScansStore } from "ducks/blockaidTokenScans";
import { getBannerActionAvailability } from "helpers/bannerActionAvailability";
import { isMainnet } from "helpers/networks";
import { BannerAction, BannerRequirement } from "helpers/promoBanner";
import {
  getUnmetRequirement,
  parseBannerToken,
} from "helpers/promoBannerActions";
import useAppTranslation from "hooks/useAppTranslation";
import { readBannerActionState } from "hooks/useBannerActionAvailability";
import { useBannerText } from "hooks/useBannerText";
import useColors from "hooks/useColors";
import useGetActiveAccount from "hooks/useGetActiveAccount";
import { useManageToken } from "hooks/useManageToken";
import React, { useCallback, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { analytics } from "services/analytics";
import { SecurityLevel } from "services/blockaid/constants";
import { assessTokenSecurity } from "services/blockaid/helper";

const MAX_ALPHANUM4_CODE_LENGTH = 4;

const addedKey = (publicKey: string, network: string, trustline: string) =>
  `${publicKey}:${network}:${trustline}`;

interface RequirementRequest {
  bannerId: string;
  requirement: BannerRequirement;
  // Runs the action once the requirement is met.
  run: () => void;
}

/**
 * Holds back a banner action until the account has what the action
 * requires. So far that is a trustline.
 *
 * `runWhenMet` runs an action at once when nothing is missing. Otherwise it
 * opens a sheet with the payload's prompt. The prompt ends with a line the
 * app writes itself: the reserve a trustline holds and a link to what a
 * trustline is. Those are the same for every banner, so a payload neither
 * states them nor supplies the link. From there the user goes on to
 * the wallet's own Add token sheet, which signs the trustline. Once the
 * trustline is confirmed the balances are loaded again, and then the action
 * runs. Leaving either sheet cancels the request, and nothing runs. The Add
 * token sheet cannot be swiped away while its transaction is on its way.
 *
 * The balances are read as the buttons read them: a snapshot from another
 * account or network counts as none. An account that is not funded, or
 * whose balances have not arrived, cannot add a trustline, so its press is
 * dropped. A page draws such a button disabled.
 *
 * The payload only names the asset. On Mainnet the asset is scanned first,
 * and one the scan does not clear is sent to the Add token screen, which
 * shows its warnings, with the action dropped.
 *
 * `sheets` must be rendered by the screen that calls `runWhenMet`.
 */
export const useBannerRequirementGate = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { themeColors } = useColors();
  const { account } = useGetActiveAccount();
  const { network } = useAuthenticationStore();
  const [request, setRequest] = useState<RequirementRequest | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const promptRef = useRef<BottomSheetModal>(null);
  const addTokenRef = useRef<BottomSheetModal>(null);
  // True once the user confirms the trustline. Cleared as the sheet opens.
  const hasApproved = useRef(false);
  // The request in progress. Null once it ran or was cancelled.
  const requestRef = useRef<RequirementRequest | null>(null);
  // The request whose trustline the user confirmed.
  const approvedRef = useRef<RequirementRequest | null>(null);
  // True while the prompt closes to make way for the next step, which is
  // not the user leaving.
  const isAdvancing = useRef(false);
  // Trustlines added here, by account, network and asset. The balances can
  // trail the network for a moment, and a press in that time must not ask
  // for the trustline again.
  const added = useRef(new Set<string>());
  const publicKey = account?.publicKey;
  const bannerText = useBannerText(request?.bannerId ?? "");
  const { t } = useAppTranslation();

  const token = useMemo<FormattedSearchTokenRecord | null>(() => {
    if (!request) {
      return null;
    }
    const { code, issuer } = parseBannerToken(request.requirement.trustline);

    return {
      tokenCode: code,
      issuer: issuer ?? "",
      domain: "",
      hasTrustline: false,
      isNative: false,
      tokenType:
        code.length <= MAX_ALPHANUM4_CODE_LENGTH
          ? TokenTypeWithCustomToken.CREDIT_ALPHANUM4
          : TokenTypeWithCustomToken.CREDIT_ALPHANUM12,
    };
  }, [request]);

  const handleAdded = useCallback(() => {
    const met = approvedRef.current;
    approvedRef.current = null;
    // Only the request the user confirmed runs, and only while it is still
    // the one in progress.
    if (!met || requestRef.current !== met) {
      return;
    }
    requestRef.current = null;
    if (!publicKey) {
      met.run();
      return;
    }
    added.current.add(addedKey(publicKey, network, met.requirement.trustline));
    // The action reads the balances to pick its token, so they have to
    // show the new trustline first. It still runs when they cannot be
    // loaded, on the balances there are.
    useBalancesStore
      .getState()
      .fetchAccountBalances({ publicKey, network })
      .catch(() => {})
      .finally(() => met.run());
  }, [publicKey, network]);

  const { addToken, isAddingToken } = useManageToken({
    account,
    network,
    token: token
      ? { code: token.tokenCode, issuer: token.issuer, type: token.tokenType }
      : null,
    onSuccess: handleAdded,
    bottomSheetRefAdd: addTokenRef,
  });

  const runWhenMet = useCallback(
    (action: BannerAction, bannerId: string, run: () => void) => {
      const state = readBannerActionState();
      const requirement = getUnmetRequirement(action, state.heldIds);
      if (
        !requirement ||
        (publicKey !== undefined &&
          added.current.has(
            addedKey(publicKey, network, requirement.trustline),
          ))
      ) {
        run();
        return;
      }
      if (getBannerActionAvailability(action, state) !== "available") {
        return;
      }
      const next = { bannerId, requirement, run };
      requestRef.current = next;
      setRequest(next);
      promptRef.current?.present();
    },
    [publicKey, network],
  );

  const openAddTokenScreen = useCallback(
    (code: string) => {
      requestRef.current = null;
      navigation.navigate(ROOT_NAVIGATOR_ROUTES.MANAGE_TOKENS_STACK, {
        screen: MANAGE_TOKENS_ROUTES.ADD_TOKEN_SCREEN,
        params: { initialSearchTerm: code },
      });
    },
    [navigation],
  );

  const handlePromptConfirm = useCallback(async () => {
    if (!token || !request || isScanning) {
      return;
    }
    // The prompt on screen is the request being confirmed.
    requestRef.current = request;
    // Off Mainnet there is no scan, as on the Add token screen.
    if (isMainnet(network)) {
      setIsScanning(true);
      let isClear = false;
      try {
        const key = `${token.tokenCode}-${token.issuer}`;
        const { results } = await useBlockaidTokenScansStore
          .getState()
          .scanBulkWithCache({ addressList: [key], network });
        isClear =
          assessTokenSecurity(results[key]).level === SecurityLevel.SAFE;
      } catch {
        // Treated as a scan that could not clear the asset.
      }
      setIsScanning(false);
      // The user left the prompt while the scan ran.
      if (requestRef.current !== request) {
        return;
      }
      if (!isClear) {
        isAdvancing.current = true;
        promptRef.current?.dismiss();
        openAddTokenScreen(token.tokenCode);
        return;
      }
    }
    isAdvancing.current = true;
    promptRef.current?.dismiss();
    addTokenRef.current?.present();
  }, [token, request, isScanning, network, openAddTokenScreen]);

  const handleCancelAdd = useCallback(() => {
    if (token) {
      analytics.trackAddTokenRejected(token.tokenCode);
    }
    addTokenRef.current?.dismiss();
  }, [token]);

  const sheets = (
    <>
      <BottomSheet
        modalRef={promptRef}
        bottomSheetModalProps={{
          accessible: false,
          onDismiss: () => {
            // Closed by the user, and not to make way for the next step.
            if (!isAdvancing.current) {
              requestRef.current = null;
            }
            isAdvancing.current = false;
          },
        }}
        customContent={
          request ? (
            // Spaced as in the design: the body 2px under the title and
            // clear of the X, and the button 16px under the body.
            <View testID="promo-banner-requirement-prompt" className="gap-4">
              <View className="gap-[2px]">
                <BottomSheetHeader
                  title={bannerText(request.requirement.prompt.title)}
                  onClose={() => promptRef.current?.dismiss()}
                />
                <View className="pr-8">
                  <Text md color={themeColors.text.secondary}>
                    {bannerText(request.requirement.prompt.body)}{" "}
                    <Text
                      md
                      color={themeColors.text.secondary}
                      testID="promo-banner-requirement-reserve"
                    >
                      {t("promoBanner.requirement.trustlineReserve", {
                        amount: BASE_RESERVE.toString(),
                      })}
                    </Text>{" "}
                    <Text
                      md
                      color={themeColors.lilac[11]}
                      url={TRUSTLINES_HELP_URL}
                      accessibilityRole="link"
                      testID="promo-banner-requirement-help"
                    >
                      {t("promoBanner.requirement.trustlineHelp")}
                    </Text>
                  </Text>
                </View>
              </View>
              <Button
                secondary
                xl
                isFullWidth
                isLoading={isScanning}
                onPress={() => {
                  handlePromptConfirm();
                }}
                testID="promo-banner-requirement-confirm"
              >
                {bannerText(request.requirement.prompt.button)}
              </Button>
            </View>
          ) : null
        }
      />
      <BottomSheet
        modalRef={addTokenRef}
        // Once the transaction is on its way the sheet stays until it is
        // done, so the user sees how it ends and the action follows it.
        enablePanDownToClose={!isAddingToken}
        shouldCloseOnPressBackdrop={!isAddingToken}
        bottomSheetModalProps={{
          // gorhom makes the sheet one accessibility element by default,
          // which hides its buttons from VoiceOver and from Maestro on iOS.
          accessible: false,
          onChange: (index: number) => {
            if (index >= 0) {
              hasApproved.current = false;
            }
          },
          onDismiss: () => {
            if (!hasApproved.current) {
              analytics.trackInternalSignedTransactionRejected();
              requestRef.current = null;
            }
          },
        }}
        analyticsEvent={AnalyticsEvent.VIEW_ADD_TOKEN_MANUALLY}
        customContent={
          <AddTokenBottomSheetContent
            token={token}
            account={account}
            onCancel={handleCancelAdd}
            onAddToken={() => {
              hasApproved.current = true;
              approvedRef.current = requestRef.current;
              addToken();
            }}
            isAddingToken={isAddingToken}
          />
        }
      />
    </>
  );

  return { runWhenMet, sheets };
};
