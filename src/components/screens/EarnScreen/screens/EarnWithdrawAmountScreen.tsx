import Blockaid from "@blockaid/client";
import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import BigNumber from "bignumber.js";
import { AmountCard } from "components/AmountCard";
import BottomSheet from "components/BottomSheet";
import { PercentageButtons } from "components/PercentageButtons";
import TransactionSettingsBottomSheet from "components/TransactionSettingsBottomSheet";
import { SecurityDetailBottomSheet } from "components/blockaid";
import { BaseLayout } from "components/layout/BaseLayout";
import { EarnWithdrawReviewBottomSheet } from "components/screens/EarnScreen/components/EarnWithdrawReviewBottomSheet";
import { NotEnoughTokenBottomSheet } from "components/screens/EarnScreen/components/NotEnoughTokenBottomSheet";
import { PoolCard } from "components/screens/EarnScreen/components/PoolCard";
import { PositionNoticeLine } from "components/screens/EarnScreen/components/PositionNoticeLine";
import { ReceiveFundsBottomSheet } from "components/screens/EarnScreen/components/ReceiveFundsBottomSheet";
import {
  EARN_PERCENTAGES,
  EARN_TOAST_IDS,
  getBuiltXlmFeeShortfall,
  getPercentageAmount,
  getSpendableXlm,
  needsXlmForFee,
  setFieldTokenAmount,
} from "components/screens/EarnScreen/helpers";
import {
  WithdrawRefusal,
  WithdrawReviewDecision,
  decideWithdrawReview,
  getWithdrawRefusal,
} from "components/screens/EarnScreen/helpers/withdrawReview";
import { useDismissToastsOnAmountEdit } from "components/screens/EarnScreen/hooks/useDismissToastsOnAmountEdit";
import { useNetworkFeeSheets } from "components/screens/EarnScreen/hooks/useNetworkFeeSheets";
import { useSimulateEarnWithdraw } from "components/screens/EarnScreen/hooks/useSimulateEarnWithdraw";
import { useWithdrawTransaction } from "components/screens/EarnScreen/hooks/useWithdrawTransaction";
import EarnProcessingScreen from "components/screens/EarnScreen/screens/EarnProcessingScreen";
import {
  WithdrawInfoSource,
  WithdrawLiquiditySheet,
  useWithdrawLiquiditySheet,
} from "components/screens/PositionsScreen/components/WithdrawLiquidityBottomSheet";
import {
  PositionTokenRow,
  getPositionRowToken,
} from "components/screens/PositionsScreen/helpers/positionRows";
import {
  getRowRawAmounts,
  readWithdrawAvailable,
} from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { getInfoSheetForState } from "components/screens/PositionsScreen/helpers/withdrawView";
import { usePoolPosition } from "components/screens/PositionsScreen/hooks/usePoolPosition";
import { useWithdrawLiquidity } from "components/screens/PositionsScreen/hooks/useWithdrawLiquidity";
import { Button } from "components/sds/Button";
import { AnalyticsEvent } from "config/analyticsConfig";
import {
  NATIVE_TOKEN_CODE,
  NETWORKS,
  NetworkDetails,
  TransactionContext,
} from "config/constants";
import {
  EARN_ROUTES,
  EarnStackParamList,
  MAIN_TAB_ROUTES,
  ROOT_NAVIGATOR_ROUTES,
} from "config/routes";
import { ActiveAccount } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useDebugStore } from "ducks/debug";
import { TabType, useHomeTabsStore } from "ducks/homeTabs";
import { useTransactionBuilderStore } from "ducks/transactionBuilder";
import { useTransactionSettingsStore } from "ducks/transactionSettings";
import { getBalanceByContractId } from "helpers/balances";
import {
  fromRawAmount,
  getWithdrawState,
  getWithdrawableRaw,
  toRawAmount,
} from "helpers/blendLiquidity";
import {
  NO_FIAT_VALUE,
  formatBigNumberForDisplay,
  formatFiatAmount,
  formatFiatInputDisplay,
  formatTokenForDisplay,
  toWholeUnits,
} from "helpers/formatAmount";
import { presentOverDismissedKeyboard } from "helpers/keyboard";
import useAppTranslation from "hooks/useAppTranslation";
import useBackHandler from "hooks/useBackHandler";
import { useInitialRecommendedFee } from "hooks/useInitialRecommendedFee";
import { useNetworkFees } from "hooks/useNetworkFees";
import { useTokenFiatConverter } from "hooks/useTokenFiatConverter";
import { useToast } from "providers/ToastProvider";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Keyboard, TextInput, View } from "react-native";
import { analytics } from "services/analytics";
import {
  EarnXlmFeeReason,
  trackEarnWithdrawDismissed,
  trackEarnWithdrawLiquidityChangedShown,
  trackEarnWithdrawMaxSelected,
  trackEarnWithdrawSimulationFailed,
  trackEarnWithdrawXlmFeeInsufficientShown,
} from "services/analytics/earn";
import { getTransactionSecurity } from "services/blockaid/transactionSecurity";

const ZERO = BigInt(0);

/**
 * The toasts about the amount just tried, taken down once it's edited or a
 * new Review tap goes ahead.
 */
const WITHDRAW_AMOUNT_ERROR_TOASTS = [
  EARN_TOAST_IDS.SIMULATE_FAILED,
  EARN_TOAST_IDS.WITHDRAW_FAILED,
];

/**
 * A row the screen can withdraw from: its decimals, and so its amounts, are
 * known.
 */
type WithdrawableRow = PositionTokenRow & {
  decimals: number;
  suppliedTokens: string;
};

const isWithdrawableRow = (row: PositionTokenRow): row is WithdrawableRow =>
  row.decimals !== null && row.suppliedTokens !== null;

/**
 * What Review shows, as the tap that opened it left it: the amount, typed and
 * in raw units, and either the built withdrawal's scan or, for the warning,
 * the liquidity the tap's read found.
 */
type WithdrawReview =
  | {
      mode: "normal";
      amountText: string;
      amountRaw: bigint;
      scanResult: Blockaid.StellarTransactionScanResponse | null;
    }
  | {
      mode: "warning";
      amountText: string;
      amountRaw: bigint;
      availableRaw: bigint;
    };

type EarnWithdrawAmountScreenProps = NativeStackScreenProps<
  EarnStackParamList,
  typeof EARN_ROUTES.EARN_WITHDRAW_AMOUNT_SCREEN
>;

interface WithdrawAmountFormProps {
  row: WithdrawableRow;
  tokenCode: string;
  account: ActiveAccount | null;
  network: NETWORKS;
  networkDetails: NetworkDetails;
  navigation: EarnWithdrawAmountScreenProps["navigation"];
}

/**
 * The withdrawal's form, for a row whose amounts are known. See
 * `EarnWithdrawAmountScreen`.
 */
const WithdrawAmountForm: React.FC<WithdrawAmountFormProps> = ({
  row,
  tokenCode,
  account,
  network,
  networkDetails,
  navigation,
}) => {
  const { poolId, assetId, decimals } = row;
  const { t } = useAppTranslation();
  const { showToast, dismissToast } = useToast();
  const pricedBalances = useBalancesStore((state) => state.pricedBalances);
  const overriddenBlockaidResponse = useDebugStore(
    (state) => state.overriddenBlockaidResponse,
  );
  const resetTransaction = useTransactionBuilderStore(
    (state) => state.resetTransaction,
  );
  const isBuilding = useTransactionBuilderStore((state) => state.isBuilding);
  const transactionXDR = useTransactionBuilderStore(
    (state) => state.transactionXDR,
  );
  const { recommendedFee, networkCongestion, feePresets } = useNetworkFees();

  // One Soroban invoke, like a deposit, so the deposit's fee context: Send's.
  useInitialRecommendedFee(
    recommendedFee,
    TransactionContext.Send,
    1,
    networkCongestion,
    feePresets,
  );

  const { totalRaw, collateralRaw, plainRaw } = useMemo(
    () => getRowRawAmounts(row),
    [row],
  );
  const token = useMemo(() => getPositionRowToken(row), [row]);

  // What the app offers of the token, a margin below what the pool can pay
  // out: read on open, and again by the Review tap, which keeps it, unless
  // it's below the amount while the pool can still pay that: the screen's
  // limit then stays.
  const liquidityAssets = useMemo(
    () => [{ assetId, totalRaw }],
    [assetId, totalRaw],
  );
  const { availableByAsset, isReading, setAvailable } = useWithdrawLiquidity({
    poolId,
    publicKey: account?.publicKey,
    network,
    assets: liquidityAssets,
    isEnabled: true,
  });
  // Absent until the first read lands, and null when it failed: the whole
  // position is then the limit, and the pool says no at simulation if it
  // can't pay.
  const availableRaw = availableByAsset[assetId];
  const isFirstReadPending = availableRaw === undefined && isReading;
  const withdrawableRaw = getWithdrawableRaw(totalRaw, availableRaw);
  const withdrawState = getWithdrawState(totalRaw, availableRaw);

  // In whole tokens, with every decimal the token has: a limit shown rounded
  // could read as more than can be withdrawn.
  const formatAmount = useCallback(
    (raw: bigint) =>
      formatBigNumberForDisplay(toWholeUnits(raw, decimals), {
        decimalPlaces: decimals,
        useGrouping: true,
      }),
    [decimals],
  );

  const {
    networkFeeSheetRef,
    receiveFundsSheetRef,
    networkFeeSheetProps,
    receiveFundsSheetProps,
  } = useNetworkFeeSheets(networkDetails);
  const {
    modalRef: liquiditySheetRef,
    params: liquiditySheetParams,
    open: openLiquiditySheet,
  } = useWithdrawLiquiditySheet();

  const amountInputRef = useRef<TextInput>(null);
  const reviewSheetRef = useRef<BottomSheetModal>(null);
  const transactionSettingsSheetRef = useRef<BottomSheetModal>(null);
  const securitySheetRef = useRef<BottomSheetModal>(null);

  // The fiat amount comes from the user's own balance of the token, as on
  // Deposit. Without one, or without its price, there's no fiat line.
  const balance = useMemo(
    () => getBalanceByContractId(assetId, pricedBalances, networkDetails),
    [assetId, pricedBalances, networkDetails],
  );
  const tokenPrice = balance?.currentPrice;
  const hasUsdPrice = !!tokenPrice && !tokenPrice.isZero();
  const converter = useTokenFiatConverter({
    selectedBalance: balance,
    tokenDecimals: decimals,
  });
  const {
    tokenAmount,
    fiatAmountDisplay,
    showFiatAmount,
    setTokenAmount,
    updateFiatDisplay,
  } = converter;

  // The amount in raw units, rounded down as it would be signed; 0 for none.
  const amountRaw = useMemo(() => {
    const amount = new BigNumber(tokenAmount || "0");
    return amount.isFinite() && amount.gt(0)
      ? toRawAmount(amount.toFixed(), decimals)
      : ZERO;
  }, [tokenAmount, decimals]);
  const hasAmount = amountRaw > ZERO;
  const isAboveTotal = amountRaw > totalRaw;
  // What can be withdrawn is never more than the position, so this also
  // covers an amount above the position.
  const isAboveLimit = amountRaw > withdrawableRaw;

  const latestTokenAmountRef = useRef(tokenAmount);
  useEffect(() => {
    latestTokenAmountRef.current = tokenAmount;
  }, [tokenAmount]);

  const { simulate, isSimulating } = useSimulateEarnWithdraw();

  // "submitting" and "success" draw the processing screen in place of this
  // one; "error" comes back to the amount, with a toast (the effect below).
  const { status, transactionHash, failure, submit, reset, abandon } =
    useWithdrawTransaction({ account, network });

  // Set when the Review tap opens Review, and kept after it closes.
  const [review, setReview] = useState<WithdrawReview | null>(null);
  // From the Review tap until it has decided what opens. The ref also stops
  // a second tap that lands before the screen re-renders.
  const [isReviewTapRunning, setIsReviewTapRunning] = useState(false);
  const isReviewTapRunningRef = useRef(false);
  // Counts the Review taps, the rebuilds after a settings change and the
  // screen's exit, so only the latest one's result is shown.
  const requestIdRef = useRef(0);

  // True once the user confirms: Review closing for the submit isn't
  // reported as a rejection, and another Confirm in the same Review does
  // nothing. Reset each time Review opens.
  const hasApprovedRef = useRef(false);
  // Set when a fee saved in Review leaves the account short of XLM for the
  // fees: Review closes, and the fee sheet opens once it has. Reset each time
  // Review opens.
  const hasPendingFeeShortfallRef = useRef(false);

  // A built withdrawal Blockaid couldn't scan is "unable to scan", never a
  // clean result. The warning built nothing, so it has no scan.
  const {
    transactionSecurityAssessment,
    transactionSecurityWarnings,
    transactionSecuritySeverity,
  } = useMemo(
    () =>
      getTransactionSecurity(
        review?.mode === "normal"
          ? (review.scanResult ?? undefined)
          : undefined,
        overriddenBlockaidResponse,
      ),
    [review, overriddenBlockaidResponse],
  );

  useDismissToastsOnAmountEdit({
    tokenAmount,
    toastIds: WITHDRAW_AMOUNT_ERROR_TOASTS,
    dismissToast,
  });

  // An amount a fresh read put above the limit while a message already says
  // it doesn't fit: the toast of a withdrawal that failed on liquidity, or
  // the warning Review the tap's read opened. The limit's toast waits until
  // the amount changes.
  const suppressedAboveLimitAmountRef = useRef<string | null>(null);

  // An amount above the limit reads as Deposit's does: a toast with the
  // maximum, re-shown as the user keeps typing, and taken down once the
  // amount fits. Above the position, Deposit's own words; above what the
  // app offers, a margin below what the pool can pay out, that number. Not
  // while a withdrawal is under way.
  const isAboveLimitToastShownRef = useRef(false);
  useEffect(() => {
    if (
      suppressedAboveLimitAmountRef.current !== null &&
      suppressedAboveLimitAmountRef.current !== tokenAmount
    ) {
      suppressedAboveLimitAmountRef.current = null;
    }
    if (
      !isAboveLimit ||
      status !== "idle" ||
      suppressedAboveLimitAmountRef.current !== null
    ) {
      if (isAboveLimitToastShownRef.current) {
        isAboveLimitToastShownRef.current = false;
        dismissToast(EARN_TOAST_IDS.INSUFFICIENT_BALANCE);
      }
      return;
    }
    isAboveLimitToastShownRef.current = true;
    showToast({
      variant: "error",
      title: isAboveTotal
        ? t("swapScreen.errors.insufficientBalance", {
            amount: formatAmount(totalRaw),
            symbol: tokenCode,
          })
        : t("earnWithdraw.errors.aboveLiquidity", {
            available: formatAmount(withdrawableRaw),
            code: tokenCode,
          }),
      toastId: EARN_TOAST_IDS.INSUFFICIENT_BALANCE,
      duration: 3000,
    });
  }, [
    isAboveLimit,
    isAboveTotal,
    status,
    tokenAmount,
    totalRaw,
    withdrawableRaw,
    formatAmount,
    tokenCode,
    showToast,
    dismissToast,
    t,
  ]);

  // A failed withdrawal comes back to the amount, kept, with a toast rather
  // than a failure step, as a deposit's does. A liquidity failure also keeps
  // what the app offers now, a margin below what the pool can pay out, so
  // the card and the chips show it.
  useEffect(() => {
    if (status !== "error") {
      return;
    }
    if (failure?.kind === "liquidity") {
      setAvailable(assetId, failure.availableRaw);
      suppressedAboveLimitAmountRef.current = latestTokenAmountRef.current;
    }
    showToast({
      variant: "error",
      title:
        failure?.kind === "liquidity"
          ? t("earnWithdraw.errors.liquidityChanged")
          : t("earnWithdraw.errors.withdrawFailed"),
      toastId: EARN_TOAST_IDS.WITHDRAW_FAILED,
      duration: 0,
    });
    reset();
  }, [status, failure, assetId, setAvailable, showToast, t, reset]);

  const applyTokenAmount = useCallback(
    (amount: string) =>
      setFieldTokenAmount({
        converter: { showFiatAmount, updateFiatDisplay, setTokenAmount },
        amount,
        tokenPrice,
      }),
    [showFiatAmount, updateFiatDisplay, setTokenAmount, tokenPrice],
  );

  // Sized by what can be withdrawn now: the whole position while that's
  // unknown. Max is reported, saying whether liquidity limited it, only when
  // it changes the amount, as the extension does: their events are charted
  // together.
  const handlePercentagePress = useCallback(
    (percentage: number) => {
      const amount = getPercentageAmount({
        maxAmount: fromRawAmount(withdrawableRaw, decimals),
        pct: percentage,
        decimals,
      });

      if (percentage === 100 && toRawAmount(amount, decimals) !== amountRaw) {
        trackEarnWithdrawMaxSelected({
          assetCode: tokenCode,
          poolId,
          limited: withdrawState !== "normal",
        });
      }

      applyTokenAmount(amount);
    },
    [
      applyTokenAmount,
      withdrawableRaw,
      decimals,
      amountRaw,
      tokenCode,
      poolId,
      withdrawState,
    ],
  );

  // Explains a limit of `limitRaw`, what the app offers, a margin below what
  // the pool can pay out: why only that can be withdrawn, and the position
  // beside it.
  const explainLimit = useCallback(
    (source: WithdrawInfoSource, limitRaw: bigint) => {
      openLiquiditySheet({
        sheet: getInfoSheetForState(getWithdrawState(totalRaw, limitRaw)),
        source,
        poolId,
        assetCode: tokenCode,
        totalText: `${formatAmount(totalRaw)} ${tokenCode}`,
        availableText: `${formatAmount(limitRaw)} ${tokenCode}`,
      });
    },
    [openLiquiditySheet, totalRaw, poolId, tokenCode, formatAmount],
  );

  // The card's available text, while the app offers less than the whole
  // position. Every sheet on this screen opens over a dismissed keyboard, as
  // on Deposit.
  const handleAvailablePress = useCallback(() => {
    presentOverDismissedKeyboard(amountInputRef.current, () =>
      explainLimit("amount_screen", withdrawableRaw),
    );
  }, [explainLimit, withdrawableRaw]);

  // Review's warning: opened over Review, as its security sheet is, with the
  // keyboard already down.
  const handleAlertPress = useCallback(() => {
    if (review?.mode === "warning") {
      explainLimit("review", review.availableRaw);
    }
  }, [review, explainLimit]);

  // The XLM left to pay fees with at the inclusion fee `fee`.
  const xlmBalance = pricedBalances[NATIVE_TOKEN_CODE];
  const getSpendableXlmAt = useCallback(
    (fee: string) =>
      getSpendableXlm({
        xlmBalance,
        subentryCount: account?.subentryCount ?? 0,
        fee,
      }),
    [xlmBalance, account?.subentryCount],
  );

  // How much XLM the withdrawal just built is short of its fees at `fee`, or
  // "0". A withdrawal takes no XLM from the balance, even out of an XLM
  // position, so its amount counts as 0.
  const getBuiltWithdrawalFeeShortfall = useCallback(
    (fee: string) =>
      getBuiltXlmFeeShortfall({
        spendableXlm: getSpendableXlmAt(fee).toFixed(),
        amount: "0",
        resourceFeeXlm:
          useTransactionBuilderStore.getState().sorobanResourceFeeXlm,
        logSource: "EarnWithdrawAmountScreen",
      }),
    [getSpendableXlmAt],
  );

  // A smaller withdrawal frees no XLM, so fees the account can't cover always
  // ask for XLM, never for a smaller amount. `reason` is Deposit's: no XLM to
  // speak of, or not enough for the fee the build measured.
  const presentNetworkFeeSheet = useCallback(
    (reason: EarnXlmFeeReason) => {
      trackEarnWithdrawXlmFeeInsufficientShown({
        assetCode: tokenCode,
        poolId,
        reason,
      });
      presentOverDismissedKeyboard(amountInputRef.current, () =>
        networkFeeSheetRef.current?.present(),
      );
    },
    [networkFeeSheetRef, tokenCode, poolId],
  );

  // The pool's refusal of a simulated withdrawal, in Deposit's error toast.
  const showRefusal = useCallback(
    (refusal: WithdrawRefusal) => {
      showToast({
        variant: "error",
        title:
          refusal === "addTrustline"
            ? t("earnWithdraw.line.addTrustline", { code: tokenCode })
            : t(`earnWithdraw.errors.${refusal}`),
        toastId: EARN_TOAST_IDS.SIMULATE_FAILED,
        duration: 0,
      });
    },
    [showToast, t, tokenCode],
  );

  const openReview = useCallback((next: WithdrawReview) => {
    hasApprovedRef.current = false;
    hasPendingFeeShortfallRef.current = false;
    setReview(next);
    presentOverDismissedKeyboard(amountInputRef.current, () =>
      reviewSheetRef.current?.present(),
    );
  }, []);

  const handleReviewPress = useCallback(async () => {
    if (
      isReviewTapRunningRef.current ||
      !account ||
      !hasAmount ||
      isAboveLimit ||
      isFirstReadPending
    ) {
      return;
    }
    const { publicKey } = account;
    const { transactionFee, transactionTimeout } =
      useTransactionSettingsStore.getState();

    // Deposit's pre-check: no XLM to speak of, not even for the inclusion
    // fee. A Blend withdrawal's resource fee is only known once it's built,
    // and is checked then (below).
    if (
      needsXlmForFee({
        spendableXlm: getSpendableXlmAt(transactionFee).toFixed(),
        fee: transactionFee,
      })
    ) {
      presentNetworkFeeSheet("no_xlm");
      return;
    }

    // The tap goes ahead, so the last attempt's error toasts no longer apply.
    WITHDRAW_AMOUNT_ERROR_TOASTS.forEach((toastId) => dismissToast(toastId));

    isReviewTapRunningRef.current = true;
    setIsReviewTapRunning(true);
    requestIdRef.current += 1;
    const requestId = requestIdRef.current;
    const isCurrent = () => requestIdRef.current === requestId;
    // Review shows the withdrawal as it is when it opens, so the field stays
    // as it is while the tap decides.
    amountInputRef.current?.blur();
    Keyboard.dismiss();

    const amountText = tokenAmount;
    const reviewAmountRaw = amountRaw;
    let decision: WithdrawReviewDecision;
    try {
      decision = await decideWithdrawReview({
        amountRaw: reviewAmountRaw,
        readAvailable: async () => {
          const liquidity = await readWithdrawAvailable({
            poolId,
            assetId,
            publicKey,
            network,
            totalRaw,
            amountRaw: reviewAmountRaw,
          });
          // The card and the chips follow what the app offers now, but a
          // read the amount still fits never lowers the limit below the
          // amount. A shortfall opens Review's warning, which already says
          // so: the limit's toast waits until the amount changes, as after a
          // failed Confirm.
          const stillFitsAboveOffer =
            liquidity !== null &&
            liquidity.availableRaw < reviewAmountRaw &&
            liquidity.payableRaw >= reviewAmountRaw;
          if (isCurrent() && !stillFitsAboveOffer) {
            if (liquidity !== null && liquidity.payableRaw < reviewAmountRaw) {
              suppressedAboveLimitAmountRef.current = amountText;
            }
            setAvailable(assetId, liquidity?.availableRaw ?? null);
          }
          return liquidity;
        },
        simulate: async () => {
          const result = await simulate({
            senderAddress: publicKey,
            poolId,
            assetId,
            amountRaw: reviewAmountRaw,
            totalRaw,
            collateralRaw,
            plainRaw,
            network,
            transactionFee,
            transactionTimeout,
          });
          // Reported for every simulation the tap ran that failed, even one
          // whose decision is then dropped below.
          if (!result.ok) {
            trackEarnWithdrawSimulationFailed({
              assetCode: tokenCode,
              poolId,
              message: result.message,
            });
          }
          return result;
        },
      });
    } finally {
      if (isCurrent()) {
        isReviewTapRunningRef.current = false;
        setIsReviewTapRunning(false);
      }
    }

    // The user left while the tap decided: nothing opens over whatever
    // screen they went to. Nor does Review for an amount no longer in the
    // field.
    if (!isCurrent() || latestTokenAmountRef.current !== amountText) {
      return;
    }

    if (decision.kind === "error") {
      showRefusal(decision.error);
      return;
    }

    if (decision.kind === "warning") {
      trackEarnWithdrawLiquidityChangedShown({ assetCode: tokenCode, poolId });
      openReview({
        mode: "warning",
        amountText,
        amountRaw: reviewAmountRaw,
        availableRaw: decision.availableRaw,
      });
      return;
    }

    // Deposit's check on the fee simulation measured. Review never opens for
    // a withdrawal that would fail at submission for its fees.
    if (new BigNumber(getBuiltWithdrawalFeeShortfall(transactionFee)).gt(0)) {
      presentNetworkFeeSheet("fee_not_covered");
      return;
    }

    openReview({
      mode: "normal",
      amountText,
      amountRaw: reviewAmountRaw,
      scanResult: decision.scanResult,
    });
  }, [
    account,
    hasAmount,
    isAboveLimit,
    isFirstReadPending,
    getSpendableXlmAt,
    presentNetworkFeeSheet,
    dismissToast,
    tokenAmount,
    amountRaw,
    poolId,
    assetId,
    tokenCode,
    network,
    totalRaw,
    collateralRaw,
    plainRaw,
    setAvailable,
    simulate,
    showRefusal,
    openReview,
    getBuiltWithdrawalFeeShortfall,
  ]);

  // Every confirm path ends here, once per Review: a second press on the
  // biometric Confirm can land before the system's prompt covers the screen,
  // and would sign and submit the same withdrawal again. A build still
  // running, or one that failed, leaves nothing that matches Review to sign,
  // and one short of its fees would fail at submission. `closeSheets` closes
  // what's open, once the withdrawal is approved: submitting swaps this
  // screen for the processing one.
  const confirmWithdrawal = useCallback(
    (closeSheets: () => void) => {
      if (hasApprovedRef.current) {
        return;
      }
      const { isBuilding: isBuildingNow, transactionXDR: preparedXdr } =
        useTransactionBuilderStore.getState();
      if (
        review?.mode !== "normal" ||
        isSimulating ||
        isBuildingNow ||
        !preparedXdr ||
        hasPendingFeeShortfallRef.current
      ) {
        return;
      }
      hasApprovedRef.current = true;
      closeSheets();
      const { transactionFee, transactionTimeout } =
        useTransactionSettingsStore.getState();
      submit({
        poolId,
        assetId,
        tokenCode,
        amountText: review.amountText,
        amountRaw: review.amountRaw,
        totalRaw,
        collateralRaw,
        plainRaw,
        beforeTokens: row.suppliedTokens,
        transactionFee,
        transactionTimeout,
        // Priced as this screen showed it, when the user holds the token.
        token: balance ?? token,
      });
    },
    [
      review,
      isSimulating,
      submit,
      poolId,
      assetId,
      tokenCode,
      totalRaw,
      collateralRaw,
      plainRaw,
      row.suppliedTokens,
      balance,
      token,
    ],
  );

  const handleReviewConfirm = useCallback(() => {
    confirmWithdrawal(() => reviewSheetRef.current?.dismiss());
  }, [confirmWithdrawal]);

  // Cancel, and the warning's Back to edit.
  const closeReview = useCallback(() => {
    reviewSheetRef.current?.dismiss();
  }, []);

  // Leaving Review without confirming is reported as a rejection, as on
  // Deposit, Send and Swap: Cancel, a swipe down and a tap on the backdrop
  // all close the sheet. The warning had nothing to sign, so leaving it
  // rejects nothing. Review closed over a fee shortfall was closed by the
  // app, which opens the fee sheet instead.
  const handleReviewDismiss = useCallback(() => {
    if (hasPendingFeeShortfallRef.current) {
      hasPendingFeeShortfallRef.current = false;
      presentNetworkFeeSheet("fee_not_covered");
      return;
    }
    if (hasApprovedRef.current || review?.mode !== "normal") {
      return;
    }
    analytics.trackInternalSignedTransactionRejected();
  }, [review, presentNetworkFeeSheet]);

  // Review's gear: the deposit's settings sheet, in the same context.
  const openTransactionSettings = useCallback(() => {
    transactionSettingsSheetRef.current?.present();
  }, []);

  const closeTransactionSettings = useCallback(() => {
    transactionSettingsSheetRef.current?.dismiss();
  }, []);

  // Rebuilds the withdrawal Review shows with the fee and timeout just saved,
  // read from the store: the values closed over here are still the ones
  // before the save. A higher fee leaves less XLM, so the rebuilt withdrawal
  // gets the Review tap's fee check, and a shortfall closes Review for the
  // fee sheet. A refusal is reported as the tap's is and shows the tap's
  // toast, and Review stays open with nothing to confirm. The warning built
  // nothing, so it rebuilds nothing.
  const handleSettingsChange = useCallback(() => {
    if (review?.mode !== "normal" || isSimulating || !account) {
      return;
    }
    const reviewed = review;
    const { transactionFee, transactionTimeout } =
      useTransactionSettingsStore.getState();
    requestIdRef.current += 1;
    const requestId = requestIdRef.current;

    simulate({
      senderAddress: account.publicKey,
      poolId,
      assetId,
      amountRaw: reviewed.amountRaw,
      totalRaw,
      collateralRaw,
      plainRaw,
      network,
      transactionFee,
      transactionTimeout,
    }).then((result) => {
      // Reported for every rebuild that failed, even one dropped below, as
      // the Review tap's failed simulations are: Deposit counts its rebuilds'
      // failures too.
      if (!result.ok) {
        trackEarnWithdrawSimulationFailed({
          assetCode: tokenCode,
          poolId,
          message: result.message,
        });
      }
      if (requestIdRef.current !== requestId) {
        return;
      }
      if (!result.ok) {
        showRefusal(getWithdrawRefusal(result.contractErrorCode));
        return;
      }
      setReview({ ...reviewed, scanResult: result.scanResult });
      if (new BigNumber(getBuiltWithdrawalFeeShortfall(transactionFee)).gt(0)) {
        hasPendingFeeShortfallRef.current = true;
        reviewSheetRef.current?.dismiss();
      }
    });
  }, [
    review,
    isSimulating,
    account,
    simulate,
    poolId,
    assetId,
    totalRaw,
    collateralRaw,
    plainRaw,
    network,
    tokenCode,
    showRefusal,
    getBuiltWithdrawalFeeShortfall,
  ]);

  const openSecuritySheet = useCallback(() => {
    securitySheetRef.current?.present();
  }, []);

  const closeSecuritySheet = useCallback(() => {
    securitySheetRef.current?.dismiss();
  }, []);

  // Reached only from Review's security banner, as on Deposit. On unable to
  // scan, "Continue" only closes this sheet: Review's Confirm, with its
  // biometric prompt, stays the only way to sign. On a Malicious or
  // Suspicious verdict it confirms, as Review's "Confirm anyway" does:
  // Review first, then this sheet over it, since closing this one first
  // brings Review back and gorhom ignores Review's own dismiss meanwhile.
  const handleConfirmAnywayFromSecuritySheet = useCallback(() => {
    if (
      transactionSecurityAssessment.isUnableToScan &&
      !transactionSecurityAssessment.isMalicious &&
      !transactionSecurityAssessment.isSuspicious
    ) {
      securitySheetRef.current?.dismiss();
      return;
    }
    confirmWithdrawal(() => {
      reviewSheetRef.current?.dismiss();
      securitySheetRef.current?.dismiss();
    });
  }, [transactionSecurityAssessment, confirmWithdrawal]);

  // Done, and closing while the withdrawal submits, both land on Home's
  // Positions tab, where the position is.
  const returnToPositions = useCallback(() => {
    useHomeTabsStore.getState().setActiveTab(TabType.POSITIONS);
    navigation.reset({
      index: 0,
      routes: [
        {
          // @ts-expect-error: Cross-stack navigation to MainTabStack with Home tab
          name: ROOT_NAVIGATOR_ROUTES.MAIN_TAB_STACK,
          state: {
            routes: [{ name: MAIN_TAB_ROUTES.TAB_HOME }],
            index: 0,
          },
        },
      ],
    });
  }, [navigation]);

  // Closing doesn't wait for the result: the abandoned submit writes nothing
  // when it settles, as on Deposit, but its outcome is still reported.
  const handleCloseWhileSubmitting = useCallback(() => {
    trackEarnWithdrawDismissed({ assetCode: tokenCode, poolId });
    abandon();
    returnToPositions();
  }, [abandon, returnToPositions, tokenCode, poolId]);

  // The processing screen is drawn in place of this route, so going back
  // would pop the route and drop the submit without a word. While it
  // submits, iOS's swipe back is off and Android's back button does nothing;
  // the processing screen's Close is the way out. The swipe is the parent's
  // too: nothing sits under this screen in Earn's stack, so a swipe would
  // close the whole stack.
  const isSubmitting = status === "submitting";
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !isSubmitting });
    navigation.getParent()?.setOptions({ gestureEnabled: !isSubmitting });
  }, [navigation, isSubmitting]);
  useBackHandler(() => true, isSubmitting);

  // Leaving drops whatever the Review tap or a rebuild is still waiting on,
  // and the built withdrawal with it.
  useEffect(
    () => () => {
      requestIdRef.current += 1;
      resetTransaction();
    },
    [resetTransaction],
  );

  if (status === "submitting" || status === "success") {
    return (
      <EarnProcessingScreen
        status={status}
        tokenAmount={review?.amountText ?? tokenAmount}
        transactionHash={transactionHash}
        withdrawal={{ poolName: row.poolName, tokenCode, token }}
        onCloseWhileSubmitting={handleCloseWhileSubmitting}
        onDone={returnToPositions}
      />
    );
  }

  const availableBalanceText = t("earnWithdraw.amount.available", {
    amount:
      availableRaw === undefined
        ? NO_FIAT_VALUE
        : formatAmount(withdrawableRaw),
    code: tokenCode,
  });

  const secondaryAmountText = showFiatAmount
    ? formatTokenForDisplay(tokenAmount || "0", tokenCode)
    : formatFiatInputDisplay(fiatAmountDisplay || "0");

  const isLimited = withdrawState !== "normal";

  const reviewFiatText =
    review && tokenPrice && !tokenPrice.isZero()
      ? formatFiatAmount(
          new BigNumber(review.amountText).multipliedBy(tokenPrice),
        )
      : null;

  return (
    <BaseLayout useKeyboardAvoidingView insets={{ top: false }}>
      <View className="flex-1 gap-[12px]" testID="earn-withdraw-amount-screen">
        <AmountCard
          mode="editable"
          testID="earn-withdraw-amount-card"
          label={t("earnWithdraw.amount.label")}
          selectedToken={token}
          pickerLabel={tokenCode}
          isLocked
          onPickerPress={() => {}}
          disabled={isReviewTapRunning}
          pickerTestID="earn-withdraw-amount-token-pill"
          inputTestID="earn-withdraw-amount-input"
          focusTriggerTestID="earn-withdraw-amount-focus-trigger"
          fiatToggleTestID="earn-withdraw-amount-fiat-toggle"
          inputRef={amountInputRef}
          autoFocus
          accessibilityLabel={t("earnAmount.enterAmount")}
          accessibilityHint={t("earnWithdraw.withdraw")}
          availableBalanceText={availableBalanceText}
          onAvailableBalancePress={isLimited ? handleAvailablePress : undefined}
          belowFiatContent={
            isLimited ? (
              <PositionNoticeLine
                text={t(`earnWithdraw.line.${withdrawState}`)}
                testID="earn-withdraw-amount-limit-line"
              />
            ) : null
          }
          converter={converter}
          hasUsdPrice={hasUsdPrice}
          secondaryAmountText={secondaryAmountText}
        />

        <PoolCard
          pool={null}
          name={row.poolName}
          caption={t("earnWithdraw.from")}
          apy={null}
          testID="earn-withdraw-amount-pool-card"
        />
      </View>

      <View className="w-full pt-[16px]">
        {hasAmount ? (
          <Button
            secondary
            xl
            onPress={handleReviewPress}
            disabled={isAboveLimit}
            isLoading={isFirstReadPending || isReviewTapRunning || isSimulating}
            testID="earn-withdraw-amount-cta"
          >
            {t("earnWithdraw.reviewWithdraw")}
          </Button>
        ) : (
          <PercentageButtons
            onPress={handlePercentagePress}
            percentages={EARN_PERCENTAGES}
            disabled={isFirstReadPending}
            testID="earn-withdraw-amount-percentage-buttons"
          />
        )}
      </View>

      <BottomSheet
        modalRef={networkFeeSheetRef}
        customContent={
          <NotEnoughTokenBottomSheet
            {...networkFeeSheetProps}
            title={t("earnAmount.networkFeeSheet.title")}
            body={t("earnWithdraw.networkFeeSheetBody")}
          />
        }
      />

      <BottomSheet
        modalRef={reviewSheetRef}
        bottomSheetModalProps={{
          accessible: false,
          onDismiss: handleReviewDismiss,
        }}
        analyticsEvent={AnalyticsEvent.VIEW_EARN_WITHDRAW_REVIEW}
        customContent={
          review ? (
            <EarnWithdrawReviewBottomSheet
              mode={review.mode}
              token={token}
              tokenCode={tokenCode}
              poolName={row.poolName}
              amountText={review.amountText}
              fiatText={reviewFiatText}
              positionBeforeText={formatAmount(totalRaw)}
              positionAfterText={formatAmount(
                review.amountRaw < totalRaw
                  ? totalRaw - review.amountRaw
                  : ZERO,
              )}
              availableText={
                review.mode === "warning"
                  ? formatAmount(review.availableRaw)
                  : null
              }
              isAvailableZero={
                review.mode === "warning" && review.availableRaw === ZERO
              }
              transactionXdr={review.mode === "normal" ? transactionXDR : null}
              transactionSecurityAssessment={transactionSecurityAssessment}
              isRebuilding={isSimulating || isBuilding}
              onAlertPress={handleAlertPress}
              onBackToEdit={closeReview}
              onCancel={closeReview}
              onConfirm={handleReviewConfirm}
              onSettingsPress={openTransactionSettings}
              onSecurityWarningPress={openSecuritySheet}
            />
          ) : null
        }
      />
      <BottomSheet
        modalRef={transactionSettingsSheetRef}
        customContent={
          <TransactionSettingsBottomSheet
            context={TransactionContext.Send}
            showMemo={false}
            isSoroban
            onCancel={closeTransactionSettings}
            onConfirm={closeTransactionSettings}
            onSettingsChange={handleSettingsChange}
          />
        }
      />
      <BottomSheet
        modalRef={securitySheetRef}
        customContent={
          <SecurityDetailBottomSheet
            warnings={transactionSecurityWarnings}
            onCancel={closeSecuritySheet}
            onProceedAnyway={handleConfirmAnywayFromSecuritySheet}
            onClose={closeSecuritySheet}
            severity={transactionSecuritySeverity}
            proceedAnywayText={
              transactionSecurityAssessment.isUnableToScan
                ? t("common.continue")
                : t("transactionAmountScreen.confirmAnyway")
            }
          />
        }
      />
      <WithdrawLiquiditySheet
        modalRef={liquiditySheetRef}
        params={liquiditySheetParams}
      />
      <BottomSheet
        modalRef={receiveFundsSheetRef}
        customContent={<ReceiveFundsBottomSheet {...receiveFundsSheetProps} />}
      />
    </BaseLayout>
  );
};

/**
 * How much of a supplied token to withdraw from a Blend position, up to what
 * the app offers now, a margin below what the pool can pay out: the amount
 * screen of the withdrawal, opened from a position's Withdraw. It reads the
 * pool's liquidity on open and limits the amount, its chips and its toasts by
 * it; the "Review withdraw" tap reads it again and builds the withdrawal
 * (`decideWithdrawReview`), and Confirm submits it, with the processing screen
 * in place of this one.
 *
 * The row is the position as the screen opened on it: the positions keep
 * re-polling while it's open, and withdrawing the whole position drops the
 * row, but the flow keeps the amounts it started from. The screen closes
 * when it opens on a row it can't use: one the positions no longer have, or
 * one whose decimals, and so its amounts, are unknown. The withdrawal never
 * touches the earn duck, which is the deposit's.
 */
const EarnWithdrawAmountScreen: React.FC<EarnWithdrawAmountScreenProps> = ({
  route,
  navigation,
}) => {
  const { poolId, assetId, tokenCode } = route.params;
  const { account, network, networkDetails, rows } = usePoolPosition(poolId);

  const [row] = useState(() => {
    const opened = rows.find((candidate) => candidate.assetId === assetId);
    return opened && isWithdrawableRow(opened) ? opened : null;
  });

  useEffect(() => {
    if (!row) {
      navigation.goBack();
    }
  }, [row, navigation]);

  if (!row) {
    return null;
  }

  return (
    <WithdrawAmountForm
      row={row}
      tokenCode={tokenCode}
      account={account}
      network={network}
      networkDetails={networkDetails}
      navigation={navigation}
    />
  );
};

export default EarnWithdrawAmountScreen;
