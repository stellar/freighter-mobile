import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import BottomSheet from "components/BottomSheet";
import {
  RequirementNextMove,
  RequirementResolverHandle,
  RequirementResolverProps,
  RequirementViews,
} from "components/promoBanner/requirements/types";
import AddTokenBottomSheetContent from "components/screens/AddTokenScreen/AddTokenBottomSheetContent";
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
import { useBlockaidTokenScansStore } from "ducks/blockaidTokenScans";
import { RequirementOfType } from "helpers/bannerRequirements";
import { isMainnet } from "helpers/networks";
import { parseBannerToken } from "helpers/promoBannerActions";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import useGetActiveAccount from "hooks/useGetActiveAccount";
import { useManageToken } from "hooks/useManageToken";
import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";
import { analytics } from "services/analytics";
import { BLOCKAID_RESULT_TYPES } from "services/blockaid/constants";

type TrustlineRequirement = RequirementOfType<"trustline">;

const MAX_ALPHANUM4_CODE_LENGTH = 4;

/**
 * The reserve a trustline holds and a link to what a trustline is. They
 * are the same for every banner.
 */
const TrustlinePromptNote: React.FC = () => {
  const { themeColors } = useColors();
  const { t } = useAppTranslation();

  return (
    <>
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
    </>
  );
};

/**
 * Adds the trustline with the app's own Add token sheet, which signs it.
 *
 * The payload only names the asset. On Mainnet the asset is scanned first.
 * Only a benign verdict lets it through. Any other answer, or none, sends
 * the user to the Add token screen, which shows its warnings, with the
 * action dropped.
 *
 * The sheet cannot be swiped away while its transaction is on its way, so
 * the user sees how it ends and the action follows it.
 */
const TrustlineResolver = forwardRef<
  RequirementResolverHandle,
  RequirementResolverProps<TrustlineRequirement>
>(({ requirement, onApproved, onResolved, onCancelled }, ref) => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { account } = useGetActiveAccount();
  const { network } = useAuthenticationStore();
  const addTokenRef = useRef<BottomSheetModal>(null);
  // True once the user confirms the trustline. Cleared as the sheet opens.
  const hasApproved = useRef(false);

  const token = useMemo<FormattedSearchTokenRecord | null>(() => {
    if (!requirement) {
      return null;
    }
    const { code, issuer } = parseBannerToken(requirement.asset);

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
  }, [requirement]);

  const { addToken, isAddingToken } = useManageToken({
    account,
    network,
    token: token
      ? { code: token.tokenCode, issuer: token.issuer, type: token.tokenType }
      : null,
    onSuccess: onResolved,
    bottomSheetRefAdd: addTokenRef,
  });

  const prepare = useCallback(async (): Promise<RequirementNextMove> => {
    const openSheet = {
      leavesFlow: false,
      go: () => addTokenRef.current?.present(),
    };
    // Off Mainnet there is no scan, as on the Add token screen.
    if (!token || !isMainnet(network)) {
      return openSheet;
    }
    let isClear = false;
    try {
      const key = `${token.tokenCode}-${token.issuer}`;
      const { results } = await useBlockaidTokenScansStore
        .getState()
        .scanBulkWithCache({ addressList: [key], network });
      // Only an explicit benign verdict clears the asset. The helper the
      // screens use reads a result with no verdict as safe, which is too
      // lenient for a step that goes on to sign.
      isClear = results[key]?.result_type === BLOCKAID_RESULT_TYPES.BENIGN;
    } catch {
      // Treated as a scan that could not clear the asset.
    }
    if (isClear) {
      return openSheet;
    }

    return {
      leavesFlow: true,
      go: () =>
        navigation.navigate(ROOT_NAVIGATOR_ROUTES.MANAGE_TOKENS_STACK, {
          screen: MANAGE_TOKENS_ROUTES.ADD_TOKEN_SCREEN,
          params: { initialSearchTerm: token.tokenCode },
        }),
    };
  }, [token, network, navigation]);

  useImperativeHandle(ref, () => ({ prepare }), [prepare]);

  const handleCancelAdd = useCallback(() => {
    if (token) {
      analytics.trackAddTokenRejected(token.tokenCode);
    }
    addTokenRef.current?.dismiss();
  }, [token]);

  return (
    <BottomSheet
      modalRef={addTokenRef}
      // Once the transaction is on its way the sheet stays until it is
      // done.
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
            onCancelled();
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
            onApproved();
            addToken();
          }}
          isAddingToken={isAddingToken}
        />
      }
    />
  );
});
TrustlineResolver.displayName = "TrustlineResolver";

export const trustlineViews: RequirementViews<TrustlineRequirement> = {
  PromptNote: TrustlinePromptNote,
  Resolver: TrustlineResolver,
};
