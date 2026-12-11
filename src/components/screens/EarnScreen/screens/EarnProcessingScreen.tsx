import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useNavigation } from "@react-navigation/native";
import BottomSheet from "components/BottomSheet";
import Spinner from "components/Spinner";
import { TokenIcon } from "components/TokenIcon";
import { BaseLayout } from "components/layout/BaseLayout";
import { BlendPoolIcon } from "components/screens/EarnScreen/components/BlendPoolIcon";
import { EarnDepositDetailsBottomSheet } from "components/screens/EarnScreen/components/EarnDepositDetailsBottomSheet";
import { getPoolDisplayName } from "components/screens/EarnScreen/helpers/poolDisplayName";
import { EarnTransactionStatus } from "components/screens/EarnScreen/hooks/useEarnTransaction";
import { getPositionPoolName } from "components/screens/PositionsScreen/helpers/positionFigures";
import { Button } from "components/sds/Button";
import Icon from "components/sds/Icon";
import { Display, Text } from "components/sds/Typography";
import { AnalyticsEvent, buildScreenViewedProps } from "config/analyticsConfig";
import { mapNetworkToNetworkDetails } from "config/constants";
import { Balance, Token } from "config/types";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useEarnStore } from "ducks/earn";
import { useTransactionBuilderStore } from "ducks/transactionBuilder";
import { getBalanceByContractId } from "helpers/balances";
import { pxValue } from "helpers/dimensions";
import { formatTokenForDisplay } from "helpers/formatAmount";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { View } from "react-native";
import { track } from "services/analytics/core";

/**
 * How far above the middle of the free space the status block sits: the
 * design centers it 128 above the middle of the whole frame, which is about
 * 67 above the middle of the space above the actions; padding the bottom by
 * twice that lifts it there.
 */
const STATUS_BLOCK_LIFT = 134;

/**
 * Stand-ins for a withdrawal caption's amount and pool, so the translated
 * sentence can be split around them and the two drawn in the primary color.
 * Private-use characters, which no translation contains.
 */
const AMOUNT_SLOT = "\uE000";
const POOL_SLOT = "\uE001";
const CAPTION_SLOTS = new RegExp(`(${AMOUNT_SLOT}|${POOL_SLOT})`);

export interface EarnProcessingScreenProps {
  /**
   * Only "submitting" and "success" — there is no dedicated failure screen:
   * on failure the amount screen (`EarnAmountScreen`, or
   * `EarnWithdrawAmountScreen` for a withdrawal) returns automatically to its
   * normal state with an error toast. Excluding "idle" and "error" here
   * makes that illegal state unrepresentable rather than relying on the
   * caller to simply not pass them.
   */
  status: Exclude<EarnTransactionStatus, "idle" | "error">;
  /** The amount entered on the amount screen, in display (non-raw) units. */
  tokenAmount: string;
  /**
   * Set once `submit()` resolves successfully; null while still submitting.
   * Threaded through as a prop for the same reason `tokenAmount` is (see
   * below): it lives in the transaction hook's local state
   * (`useEarnTransaction`'s or `useWithdrawTransaction`'s), not a duck.
   * Powers the "View transaction" explorer link on the success state.
   */
  transactionHash: string | null;
  /**
   * Close while a submit is still in flight. Per the flow's design this
   * returns the user Home WITHOUT waiting for the result — there is no
   * background-submission infrastructure to keep tracking the deposit or
   * withdrawal once this screen (and the amount screen mounted underneath
   * it) unmount. This is intentional: the caller (`EarnAmountScreen` or
   * `EarnWithdrawAmountScreen`) marks the in-flight submit abandoned via its
   * transaction hook's `abandon()` before navigating away, so when it
   * eventually settles it skips every write, and nothing surfaces after the
   * user has left.
   */
  onCloseWhileSubmitting: () => void;
  /**
   * Success's "Done" action: returns Home, resetting the earn duck after a
   * deposit.
   */
  onDone: () => void;
  /**
   * A withdrawal from a Blend position, which the earn duck doesn't hold:
   * the titles and caption say so, the card runs from the pool to the token,
   * and the receipt is the withdrawal's. Its screen views are the
   * withdrawal's own, never the deposit's. Additive -- the deposit passes
   * none.
   */
  withdrawal?: {
    /** The pool's raw on-chain name; null names it "Blend pool". */
    poolName: string | null;
    tokenCode: string;
    token: Token | Balance;
  };
}

/**
 * Earn's deposit and withdrawal terminal screen. Mirrors
 * `SwapProcessingScreen`'s structure (icon + status text + a card
 * summarizing what happened) but, like `EarnReviewBottomSheet`, reads a
 * deposit's pool/asset directly off `useEarnStore` and `useBalancesStore`
 * rather than threading them through props — `tokenAmount` and
 * `transactionHash` are the exceptions, since they live in the amount
 * screen's local hook state (`useTokenFiatConverter` and the transaction
 * hook), not a duck.
 *
 * Rendered INLINE from the amount screen, `EarnAmountScreen` or
 * `EarnWithdrawAmountScreen` (not a registered route), whenever status is
 * "submitting" or "success" — see `useEarnTransaction` and
 * `useWithdrawTransaction`. Either screen also turns off going back while it
 * submits. There used to be a third, "error" state rendered here (a
 * full-screen "Deposit failed" step) — the design has no such screen, so it
 * was removed; the amount screen now returns automatically to its normal
 * state on failure instead.
 *
 * A withdrawal renders the same screen with `withdrawal`, which carries the
 * pool and token the earn duck holds for a deposit.
 */
const EarnProcessingScreen: React.FC<EarnProcessingScreenProps> = ({
  status,
  tokenAmount,
  transactionHash,
  onCloseWhileSubmitting,
  onDone,
  withdrawal,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const navigation = useNavigation();
  const { network } = useAuthenticationStore();
  const { pricedBalances } = useBalancesStore();

  const selectedAssetId = useEarnStore((state) => state.selectedAssetId);
  const selectedAssetCode = useEarnStore((state) => state.selectedAssetCode);
  const pool = useEarnStore((state) => state.pool);
  const transactionXDR = useTransactionBuilderStore(
    (state) => state.transactionXDR,
  );
  const hasEmittedSuccessView = useRef(false);
  const isWithdrawal = !!withdrawal;

  const networkDetails = useMemo(
    () => mapNetworkToNetworkDetails(network),
    [network],
  );

  const depositBalance = useMemo(
    () =>
      getBalanceByContractId(selectedAssetId, pricedBalances, networkDetails),
    [selectedAssetId, pricedBalances, networkDetails],
  );

  // A withdrawal's stages are its own funnel's, never the deposit's.
  const processingView = isWithdrawal
    ? AnalyticsEvent.VIEW_EARN_WITHDRAW_PROCESSING
    : AnalyticsEvent.VIEW_EARN_PROCESSING;
  const successView = isWithdrawal
    ? AnalyticsEvent.VIEW_EARN_WITHDRAW_SUCCESS
    : AnalyticsEvent.VIEW_EARN_SUCCESS;

  // Neither this screen nor the review sheet it follows is a registered
  // route (see the component doc above), so screen.viewed for the
  // processing funnel stage doesn't come free from route-based analytics --
  // emit it manually. The component only ever mounts once `status` has left
  // "idle" (see the inline gate in `EarnAmountScreen` and
  // `EarnWithdrawAmountScreen`), so a bare mount effect fires this exactly
  // once per submission, mirroring `TransactionProcessingScreen`'s
  // VIEW_SEND_PROCESSING emission.
  useEffect(() => {
    track(AnalyticsEvent.SCREEN_VIEWED, buildScreenViewedProps(processingView));
  }, [processingView]);

  // This same screen also renders the terminal success state (see
  // `getStatusText`/`getStatusIcon` below), so emit the stage that ends the
  // deposit's funnel or the withdrawal's when `status` settles into
  // "success". Guarded to fire at most once per mount, mirroring
  // `TransactionProcessingScreen`'s VIEW_SEND_SUCCESS emission.
  useEffect(() => {
    if (status === "success" && !hasEmittedSuccessView.current) {
      hasEmittedSuccessView.current = true;
      track(AnalyticsEvent.SCREEN_VIEWED, buildScreenViewedProps(successView));
    }
  }, [status, successView]);

  // This screen replaces the amount screen's body inline (EarnAmountScreen's
  // or EarnWithdrawAmountScreen's), but that screen still has a registered
  // header (via EarnNavigator) — hide it while this is showing and restore
  // it on unmount, same as SwapProcessingScreen.
  useLayoutEffect(() => {
    navigation.setOptions({
      headerShown: false,
    });
  }, [navigation]);

  useEffect(
    () => () =>
      navigation.setOptions({
        headerShown: true,
      }),
    [navigation],
  );

  const isSuccess = status === "success";

  let title: string;
  if (withdrawal) {
    title = isSuccess
      ? t("earnWithdraw.processing.complete")
      : t("earnWithdraw.processing.inProgress");
  } else {
    title = isSuccess
      ? t("earnProcessing.deposited")
      : t("earnProcessing.depositing");
  }

  // "Withdrawing <amount> from <pool>": the sentence in the secondary color,
  // the amount and the pool in the primary, in whatever order the language
  // puts them.
  const renderWithdrawalCaption = (w: NonNullable<typeof withdrawal>) => {
    const slots = { amount: AMOUNT_SLOT, pool: POOL_SLOT };
    const sentence = isSuccess
      ? t("earnWithdraw.processing.withdrew", slots)
      : t("earnWithdraw.processing.withdrawing", slots);

    return sentence
      .split(CAPTION_SLOTS)
      .filter(Boolean)
      .map((part) => {
        if (part === AMOUNT_SLOT) {
          return (
            <Text key="amount" xl medium primary>
              {formatTokenForDisplay(tokenAmount, w.tokenCode)}
            </Text>
          );
        }
        if (part === POOL_SLOT) {
          return (
            <Text key="pool" xl medium primary>
              {getPositionPoolName(w.poolName, t)}
            </Text>
          );
        }
        return part;
      });
  };

  // "View transaction" opens the deposit's (or the withdrawal's) receipt; its
  // own CTA links out to stellar.expert.
  const depositDetailsSheetRef = useRef<BottomSheetModal>(null);
  const handleViewTransaction = useCallback(() => {
    depositDetailsSheetRef.current?.present();
  }, []);
  const handleCloseDepositDetails = useCallback(() => {
    depositDetailsSheetRef.current?.dismiss();
  }, []);

  return (
    <BaseLayout insets={{ top: true }}>
      <View className="flex-1" testID="earn-processing-screen">
        {/* The status block sits a little above the middle of the screen,
            as the design centers it on the frame rather than on the space
            left above the actions. */}
        <View
          className="flex-1 items-center justify-center"
          style={{ paddingBottom: pxValue(STATUS_BLOCK_LIFT) }}
        >
          <View className="w-full items-center gap-[32px]">
            <View className="items-center gap-[8px]">
              {isSuccess ? (
                <Icon.CheckCircle
                  size={36}
                  color={themeColors.status.success}
                />
              ) : (
                <Spinner size="large" color={themeColors.foreground.primary} />
              )}
              <Display
                xs
                medium
                style={{ letterSpacing: -0.96, textAlign: "center" }}
              >
                {title}
              </Display>
            </View>

            {/* The deposit asset, an arrow, then the pool's Blend mark, over
                "<amount> to <pool>"; a withdrawal runs the other way, from
                the pool to the token. The same for both states. */}
            <View className="w-full items-center gap-[24px] rounded-[16px] bg-background-tertiary p-[24px]">
              {withdrawal ? (
                <View className="flex-row items-center justify-center gap-[16px]">
                  <BlendPoolIcon className="size-[40px] rounded-[10px]" />
                  <Icon.ArrowRight
                    size={16}
                    color={themeColors.foreground.primary}
                  />
                  <TokenIcon token={withdrawal.token} size="lg" />
                </View>
              ) : (
                <View className="flex-row items-center justify-center gap-[16px]">
                  {depositBalance && (
                    <TokenIcon token={depositBalance} size="lg" />
                  )}
                  <Icon.ArrowRight
                    size={16}
                    color={themeColors.foreground.primary}
                  />
                  <BlendPoolIcon className="size-[40px] rounded-[10px]" />
                </View>
              )}

              {withdrawal ? (
                <Text
                  xl
                  medium
                  secondary
                  textAlign="center"
                  testID="earn-processing-caption"
                >
                  {renderWithdrawalCaption(withdrawal)}
                </Text>
              ) : (
                <Text
                  xl
                  medium
                  primary
                  textAlign="center"
                  testID="earn-processing-caption"
                >
                  {formatTokenForDisplay(tokenAmount, selectedAssetCode)}
                  <Text xl medium secondary>
                    {` ${t("earnProcessing.to")} `}
                  </Text>
                  {pool?.name && getPoolDisplayName(pool.name, t)}
                </Text>
              )}
            </View>
          </View>
        </View>

        {isSuccess ? (
          <View className="gap-[12px]">
            {transactionHash && (
              <Button
                tertiary
                xl
                onPress={handleViewTransaction}
                testID="earn-processing-view-transaction-button"
              >
                {t("earnProcessing.viewTransaction")}
              </Button>
            )}
            <Button
              secondary
              xl
              onPress={onDone}
              testID="earn-processing-done-button"
            >
              {t("common.done")}
            </Button>
          </View>
        ) : (
          <View className="gap-[24px]">
            <Text sm medium secondary textAlign="center">
              {t("earnProcessing.closeMessage")}
            </Text>
            <Button
              tertiary
              xl
              onPress={onCloseWhileSubmitting}
              testID="earn-processing-close-button"
            >
              {t("common.close")}
            </Button>
          </View>
        )}
      </View>

      <BottomSheet
        modalRef={depositDetailsSheetRef}
        customContent={
          withdrawal ? (
            <EarnDepositDetailsBottomSheet
              type="withdraw"
              tokenAmount={tokenAmount || "0"}
              tokenCode={withdrawal.tokenCode}
              token={withdrawal.token}
              poolName={withdrawal.poolName}
              transactionHash={transactionHash}
              // The withdrawal's envelope, as built before signing.
              transactionXdr={transactionXDR}
              onClose={handleCloseDepositDetails}
            />
          ) : (
            <EarnDepositDetailsBottomSheet
              tokenAmount={tokenAmount || "0"}
              tokenCode={selectedAssetCode}
              token={depositBalance}
              poolName={pool?.name ?? null}
              transactionHash={transactionHash}
              // The deposit's envelope, as built before signing.
              transactionXdr={transactionXDR}
              onClose={handleCloseDepositDetails}
            />
          )
        }
      />
    </BaseLayout>
  );
};

export default EarnProcessingScreen;
