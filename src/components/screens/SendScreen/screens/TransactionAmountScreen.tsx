import Blockaid from "@blockaid/client";
import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { BigNumber } from "bignumber.js";
import { AmountCard } from "components/AmountCard";
import BottomSheet from "components/BottomSheet";
import InformationBottomSheet from "components/InformationBottomSheet";
import MuxedAddressWarningBottomSheet, {
  MuxedAddressWarningVariant,
} from "components/MuxedAddressWarningBottomSheet";
import { PercentageButtons } from "components/PercentageButtons";
import TransactionSettingsBottomSheet from "components/TransactionSettingsBottomSheet";
import { SecurityDetailBottomSheet } from "components/blockaid";
import { BaseLayout } from "components/layout/BaseLayout";
import { CustomHeaderButton } from "components/layout/CustomHeaderButton";
import {
  ContactRow,
  SendReviewBottomSheet,
  SendReviewFooter,
} from "components/screens/SendScreen/components";
import { SendType } from "components/screens/SendScreen/components/SendReviewBottomSheet";
import {
  useSendBannerContent,
  getTransactionSecurity,
  buildUnfundedContext,
  getPrefilledSendAmount,
} from "components/screens/SendScreen/helpers";
import { TransactionProcessingScreen } from "components/screens/SendScreen/screens";
import { useSignTransactionDetails } from "components/screens/SignTransactionDetails/hooks/useSignTransactionDetails";
import { Banner } from "components/sds/Banner";
import { Button } from "components/sds/Button";
import Icon from "components/sds/Icon";
import { AnalyticsEvent } from "config/analyticsConfig";
import {
  DEFAULT_DECIMALS,
  NATIVE_TOKEN_CODE,
  TransactionContext,
  mapNetworkToNetworkDetails,
} from "config/constants";
import { logger } from "config/logger";
import {
  ScreenTransition,
  SEND_PAYMENT_ROUTES,
  SendPaymentStackParamList,
  ROOT_NAVIGATOR_ROUTES,
  MAIN_TAB_ROUTES,
} from "config/routes";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useDebugStore } from "ducks/debug";
import { useHistoryStore } from "ducks/history";
import { useSendRecipientStore } from "ducks/sendRecipient";
import { useTransactionBuilderStore } from "ducks/transactionBuilder";
import { useTransactionSettingsStore } from "ducks/transactionSettings";
import {
  calculateSpendableAmount,
  formatTokenIdentifier,
  getTokenIdentifier,
  hasXLMForFees,
} from "helpers/balances";
import {
  ConfirmationSnapshotHandle,
  startConfirmationPriceSnapshot,
} from "helpers/confirmationPriceSnapshot";
import {
  formatTokenForDisplay,
  formatFiatInputDisplay,
} from "helpers/formatAmount";
import { waitForKeyboardDismiss } from "helpers/keyboard";
import {
  checkContractMuxedSupport,
  getSorobanMemoRefusal,
} from "helpers/muxedAddress";
import { isMuxedContract } from "helpers/muxedContract";
import { isContractId, isSorobanTransaction } from "helpers/soroban";
import {
  isFederationAddress,
  isMuxedAccount,
  truncateFedAddress,
} from "helpers/stellar";
import {
  canonicalIdFromIdentity,
  classifyAssetIdentity,
  deriveLegUsd,
  getFailureCategory,
  pickReasonCode,
} from "helpers/usdVolume";
import { useBlockaidTransaction } from "hooks/blockaid/useBlockaidTransaction";
import useAppTranslation from "hooks/useAppTranslation";
import { useBalancesList } from "hooks/useBalancesList";
import useColors from "hooks/useColors";
import useGetActiveAccount, {
  isWalletUnlocked,
} from "hooks/useGetActiveAccount";
import { useInitialRecommendedFee } from "hooks/useInitialRecommendedFee";
import { useNetworkFees } from "hooks/useNetworkFees";
import { useRightHeaderButton } from "hooks/useRightHeader";
import { useTokenFiatConverter } from "hooks/useTokenFiatConverter";
import { useValidateTransactionMemo } from "hooks/useValidateTransactionMemo";
import { useToast } from "providers/ToastProvider";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Keyboard, TextInput, View } from "react-native";
import { analytics } from "services/analytics";
import { TransactionOperationType } from "services/analytics/types";
import { SecurityContext } from "services/blockaid/constants";
import { type UnfundedDestinationContext } from "services/blockaid/helper";

type TransactionAmountScreenProps = NativeStackScreenProps<
  SendPaymentStackParamList,
  typeof SEND_PAYMENT_ROUTES.TRANSACTION_AMOUNT_SCREEN
>;

// The banner shown while the send is blocked, by the warning it opens.
const BLOCKED_SEND_BANNER_TEST_IDS: Record<MuxedAddressWarningVariant, string> =
  {
    account: "muxed-address-not-supported-banner",
    contract: "muxed-contract-not-supported-banner",
    memo: "memo-not-supported-banner",
    collectibleMemo: "memo-not-supported-banner",
    numericMemo: "memo-not-supported-banner",
    collectibleNumericMemo: "memo-not-supported-banner",
  };

/**
 * TransactionAmountScreen Component
 *
 * The send flow's amount screen: takes the amount of the selected token to send
 * to the recipient, then builds, scans and reviews the transaction.
 *
 * A custom token sent to a muxed contract (W) address is blocked here: a banner
 * explains why, Continue is disabled, the percentage buttons are hidden and
 * nothing is built. Native XLM and classic assets can still go to a W, through
 * their Stellar Asset Contract. An M the token doesn't support, and a memo the
 * transfer can't carry, are blocked the same way.
 *
 * @param {TransactionAmountScreenProps} props - Component props
 * @returns {JSX.Element} The rendered component
 */
const TransactionAmountScreen: React.FC<TransactionAmountScreenProps> = ({
  navigation,
  route,
}) => {
  const {
    tokenId,
    recipientAddress: routeRecipientAddress,
    recipientName: routeRecipientName,
    initialAmount: routeInitialAmount,
  } = route.params;
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const { account } = useGetActiveAccount();
  const { network } = useAuthenticationStore();
  const { overriddenBlockaidResponse } = useDebugStore();
  const {
    transactionFee,
    recipientAddress,
    federationAddress,
    recipientName,
    selectedTokenId,
    transactionMemo,
    saveSelectedTokenId,
    saveRecipientAddress,
    saveFederationAddress,
    saveRecipientName,
    saveSelectedCollectibleDetails,
    saveMemo,
    resetSettings,
  } = useTransactionSettingsStore();

  const { resetSendRecipient, isDestinationFunded } = useSendRecipientStore();
  const { fetchAccountHistory } = useHistoryStore();

  // Ensure defaults when entering the screen
  useEffect(() => {
    // Clear collectible details when entering token flow to prevent cross-flow contamination
    saveSelectedCollectibleDetails({ collectionAddress: "", tokenId: "" });
    saveSelectedTokenId(tokenId || "");

    // Explicitly set or clear recipient fields based on route params to avoid stale state
    // from previous screens. If route params are missing, clear the store fields.
    saveRecipientAddress(
      typeof routeRecipientAddress === "string" ? routeRecipientAddress : "",
    );
    // routeRecipientName carries a display label. Route it to federationAddress
    // when it looks like a federation address (user*domain), otherwise treat it
    // as a wallet/contact nickname.
    if (routeRecipientName && isFederationAddress(routeRecipientName)) {
      saveFederationAddress(routeRecipientName);
      saveRecipientName("");
    } else {
      saveFederationAddress("");
      saveRecipientName(routeRecipientName ?? "");
    }
  }, [
    tokenId,
    routeRecipientAddress,
    routeRecipientName,
    saveSelectedTokenId,
    saveSelectedCollectibleDetails,
    saveRecipientAddress,
    saveFederationAddress,
    saveRecipientName,
  ]);

  const {
    buildTransaction,
    signTransaction,
    submitTransaction,
    resetTransaction,
    isBuilding,
    transactionXDR,
    transactionHash,
    error: transactionBuilderError,
  } = useTransactionBuilderStore();

  const { isValidatingMemo, isMemoMissing } =
    useValidateTransactionMemo(transactionXDR);

  const { scanTransaction } = useBlockaidTransaction();
  const { recommendedFee, networkCongestion } = useNetworkFees();

  const publicKey = account?.publicKey;
  const amountInputRef = useRef<TextInput>(null);
  const focusRetryTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const reviewBottomSheetModalRef = useRef<BottomSheetModal>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [amountError, setAmountError] = useState<string | null>(null);
  // From the Review tap until Review or the security sheet opens, or the
  // build fails. Review shows the send as it is when it opens, so nothing
  // may change while the transaction is built.
  const [isPreparingReview, setIsPreparingReview] = useState(false);
  const { showToast } = useToast();

  const handleCloseSendFlow = useCallback(() => {
    // Clean up state before exiting the send flow to prevent stale data.
    useSendRecipientStore.getState().resetSendRecipient();
    useTransactionSettingsStore.getState().resetSettings();
    useTransactionBuilderStore.getState().resetTransaction();
    navigation.getParent()?.goBack();
  }, [navigation]);

  const renderCloseHeaderButton = useCallback(
    () => <CustomHeaderButton variant="close" onPress={handleCloseSendFlow} />,
    [handleCloseSendFlow],
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      headerLeft: renderCloseHeaderButton,
    });
  }, [navigation, renderCloseHeaderButton]);

  // Show toast when transaction builder error occurs
  const previousErrorRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      transactionBuilderError &&
      transactionBuilderError !== previousErrorRef.current
    ) {
      previousErrorRef.current = transactionBuilderError;
      showToast({
        variant: "error",
        title: transactionBuilderError,
        toastId: "transaction-builder-error",
        duration: 5000,
      });
    }
  }, [transactionBuilderError, showToast]);
  const addMemoExplanationBottomSheetModalRef = useRef<BottomSheetModal>(null);
  const transactionSettingsBottomSheetModalRef = useRef<BottomSheetModal>(null);
  const muxedAddressInfoBottomSheetModalRef = useRef<BottomSheetModal>(null);
  const [transactionScanResult, setTransactionScanResult] = useState<
    Blockaid.StellarTransactionScanResponse | undefined
  >(undefined);
  const transactionSecurityWarningBottomSheetModalRef =
    useRef<BottomSheetModal>(null);
  const [contractSupportsMuxed, setContractSupportsMuxed] = useState<
    boolean | null
  >(null);
  const signTransactionDetails = useSignTransactionDetails({
    xdr: transactionXDR ?? "",
  });

  useRightHeaderButton({
    icon: Icon.Settings04,
    testID: "send-settings-button",
    // A right header button without onPress is disabled.
    onPress: isPreparingReview
      ? undefined
      : () => {
          amountInputRef.current?.blur();
          // Wait for the keyboard's hide animation before presenting the
          // sheet so it opens at its final height instead of jumping down.
          waitForKeyboardDismiss().then(() => {
            transactionSettingsBottomSheetModalRef.current?.present();
          });
        },
  });

  const focusAmountInput = useCallback(() => {
    amountInputRef.current?.focus();

    if (focusRetryTimeoutRef.current) {
      clearTimeout(focusRetryTimeoutRef.current);
    }

    // iOS can occasionally ignore focus on fully hidden inputs; retry on next tick.
    focusRetryTimeoutRef.current = setTimeout(() => {
      if (!amountInputRef.current?.isFocused()) {
        amountInputRef.current?.focus();
      }
    }, 0);
  }, []);

  useEffect(
    () => () => {
      if (focusRetryTimeoutRef.current) {
        clearTimeout(focusRetryTimeoutRef.current);
      }
    },
    [],
  );

  const onConfirmAddMemo = useCallback(() => {
    amountInputRef.current?.blur();
    addMemoExplanationBottomSheetModalRef.current?.dismiss();
    // Wait for the keyboard's hide animation before presenting the sheet so
    // it opens at its final height instead of jumping down.
    waitForKeyboardDismiss().then(() => {
      transactionSettingsBottomSheetModalRef.current?.present();
    });
  }, []);

  const onCancelAddMemo = () => {
    addMemoExplanationBottomSheetModalRef.current?.dismiss();
  };

  const handleConfirmTransactionSettings = () => {
    transactionSettingsBottomSheetModalRef.current?.dismiss();
  };

  const handleOpenSettingsFromReview = () => {
    amountInputRef.current?.blur();
    // Wait for the keyboard's hide animation before presenting the sheet so
    // it opens at its final height instead of jumping down.
    waitForKeyboardDismiss().then(() => {
      transactionSettingsBottomSheetModalRef.current?.present();
    });
  };

  const handleCancelTransactionSettings = () => {
    addMemoExplanationBottomSheetModalRef.current?.dismiss();
    transactionSettingsBottomSheetModalRef.current?.dismiss();
    focusAmountInput();
  };

  const navigateToSelectTokenScreen = () => {
    navigation.navigate(SEND_PAYMENT_ROUTES.TRANSACTION_TOKEN_SCREEN, {
      dismissToPreviousScreen: true,
      transition: ScreenTransition.SlideFromBottom,
    });
  };

  const navigateToSelectContactScreen = () => {
    navigation.navigate(SEND_PAYMENT_ROUTES.SEND_SEARCH_CONTACTS_SCREEN, {
      dismissToPreviousScreen: true,
      transition: ScreenTransition.SlideFromBottom,
    });
  };

  const { balanceItems, isLoading: isLoadingBalances } = useBalancesList({
    publicKey: publicKey ?? "",
    network,
  });

  const selectedBalance = balanceItems.find(
    (item) => item.id === (selectedTokenId || NATIVE_TOKEN_CODE),
  );

  // Check if selected balance is a custom token (SorobanBalance with contractId)
  const isCustomToken = Boolean(
    selectedBalance &&
      "contractId" in selectedBalance &&
      Boolean(selectedBalance.contractId),
  );

  // Check if recipient is M address
  const isRecipientMuxed = Boolean(
    recipientAddress && isMuxedAccount(recipientAddress),
  );

  // Check if recipient is a muxed contract (W) address
  const isRecipientMuxedContract = Boolean(
    recipientAddress && isMuxedContract(recipientAddress),
  );

  // Clear memo for all M and W addresses (the mux id is encoded in the address)
  useEffect(() => {
    if ((isRecipientMuxed || isRecipientMuxedContract) && transactionMemo) {
      saveMemo("");
    }
  }, [isRecipientMuxed, isRecipientMuxedContract, transactionMemo, saveMemo]);

  const contractId = useMemo(() => {
    if (
      selectedBalance &&
      "contractId" in selectedBalance &&
      selectedBalance.contractId
    ) {
      return selectedBalance.contractId;
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBalance?.id, selectedBalance]);

  // A Soroban transfer (a custom token, or any token to a C or W) carries a
  // memo only as the id of an M built from a G (see getSorobanMemoRefusal). An
  // M or a W carries its own id, and its memo is cleared above.
  const isSorobanMemo = Boolean(
    transactionMemo &&
      recipientAddress &&
      !isRecipientMuxed &&
      !isRecipientMuxedContract &&
      isSorobanTransaction(selectedBalance, recipientAddress),
  );

  // A memo for a G (so a custom token: XLM and classic assets pay a G
  // directly) travels as an M's id only if the token contract supports muxed
  // addresses, so it takes the same lookup as an M. A memo for a C is refused
  // without one.
  const isMemoForAccount = Boolean(
    isSorobanMemo && recipientAddress && !isContractId(recipientAddress),
  );

  useEffect(() => {
    // Only the latest check may answer: a slower one for a token or recipient
    // the user has since changed must not show or hide the M banner.
    let isLatestCheck = true;

    const checkContract = async () => {
      // Unknown until this check answers, so an earlier token's answer can't
      // apply to this one meanwhile.
      setContractSupportsMuxed(null);

      // Only an M, or a memo for a G, reads the answer. A G or C without a
      // memo needs no muxed support, and a W is blocked for a custom token
      // without any lookup.
      if (
        !(isRecipientMuxed || isMemoForAccount) ||
        !isCustomToken ||
        !recipientAddress ||
        !network ||
        !contractId
      ) {
        return;
      }

      try {
        const networkDetails = mapNetworkToNetworkDetails(network);
        const supportsMuxed = await checkContractMuxedSupport({
          contractId,
          networkDetails,
        });
        if (isLatestCheck) {
          setContractSupportsMuxed(supportsMuxed);
        }
      } catch (error) {
        // On error, assume no support for safety
        if (isLatestCheck) {
          setContractSupportsMuxed(false);
        }
      }
    };

    checkContract();

    return () => {
      isLatestCheck = false;
    };
  }, [
    isRecipientMuxed,
    isMemoForAccount,
    isCustomToken,
    recipientAddress,
    network,
    contractId,
  ]);

  // Determine if M address + contract doesn't support muxed
  const isMuxedAddressWithoutMemoSupport = Boolean(
    isRecipientMuxed && isCustomToken && contractSupportsMuxed === false,
  );

  // A W is only sent through an asset's Stellar Asset Contract (native XLM and
  // classic assets), never to a custom token's own contract, the same rule as
  // the extension. Unlike the M check above it needs no contract lookup.
  const isMuxedContractWithoutSupport =
    isRecipientMuxedContract && isCustomToken;

  // The selected token can't go to this muxed recipient, an M or a W. As in
  // the extension, this screen blocks the send: a banner, Continue disabled,
  // and nothing built or simulated.
  const isRecipientUnsupported =
    isMuxedAddressWithoutMemoSupport || isMuxedContractWithoutSupport;

  // Until the contract check for an M, or for a memo to a G, answers, it's
  // unknown whether the token can go to it, so nothing is built yet either.
  // The check can't hang: the backend client times out, and a failed check
  // counts as no support.
  const isMuxedSupportPending =
    (isRecipientMuxed || isMemoForAccount) &&
    isCustomToken &&
    contractSupportsMuxed === null;

  // Why the transfer can't carry the memo, if it can't. A memo for a G waits
  // for the contract check (see isMuxedSupportPending).
  const memoRefusal =
    isSorobanMemo &&
    recipientAddress &&
    !(isMemoForAccount && contractSupportsMuxed === null)
      ? getSorobanMemoRefusal({
          recipientAddress,
          transactionMemo,
          contractSupportsMuxed: contractSupportsMuxed === true,
        })
      : null;

  // A memo the transfer can't carry blocks the send the way an unsupported
  // recipient does, instead of failing every build: the build refuses it
  // rather than send without it.
  const isMemoUnsupported = memoRefusal !== null;
  const isSendBlocked = isRecipientUnsupported || isMemoUnsupported;

  const canBuildForRecipient = !isSendBlocked && !isMuxedSupportPending;

  // What the banner says, and which explanation it opens, while the send is
  // blocked.
  const blockedSendWarning = useMemo((): MuxedAddressWarningVariant => {
    if (memoRefusal === "nonNumeric") {
      return "numericMemo";
    }

    if (memoRefusal === "unsupported") {
      return "memo";
    }

    return isRecipientMuxedContract ? "contract" : "account";
  }, [memoRefusal, isRecipientMuxedContract]);

  const isRequiredMemoMissing = isMemoMissing && !isValidatingMemo;

  const spendableBalance = useMemo(() => {
    if (!selectedBalance || !account) {
      return BigNumber(0);
    }

    const result = calculateSpendableAmount({
      balance: selectedBalance,
      subentryCount: account.subentryCount,
      transactionFee,
    });

    return result;
  }, [selectedBalance, account, transactionFee]);

  const converter = useTokenFiatConverter({ selectedBalance });
  const {
    tokenAmount,
    fiatAmountDisplay,
    showFiatAmount,
    setShowFiatAmount,
    setTokenAmount,
    updateFiatDisplay,
  } = converter;

  // Fills the amount the screen was opened with, once, when the balances
  // are in. This is the same as the user typing it: nothing is built,
  // signed or sent until they review and confirm. An amount the token or
  // the balance cannot take is dropped and the field stays empty.
  const hasAppliedInitialAmount = useRef(false);
  useEffect(() => {
    if (hasAppliedInitialAmount.current || !routeInitialAmount) {
      return;
    }
    // The store takes the route's token in an effect, so on the first
    // render it still holds the token of an earlier send, or none. Wait
    // for it, or the amount is checked against another token's balance and
    // decimals and never tried again.
    if (
      (selectedTokenId || NATIVE_TOKEN_CODE) !== (tokenId || NATIVE_TOKEN_CODE)
    ) {
      return;
    }
    if (
      isLoadingBalances ||
      balanceItems.length === 0 ||
      !account ||
      !selectedBalance
    ) {
      return;
    }
    hasAppliedInitialAmount.current = true;

    // For custom tokens, spendableBalance is in base units.
    const decimals =
      isCustomToken && "decimals" in selectedBalance
        ? selectedBalance.decimals
        : DEFAULT_DECIMALS;
    const prefilledAmount = getPrefilledSendAmount({
      initialAmount: routeInitialAmount,
      decimals,
      spendable: isCustomToken
        ? spendableBalance.shiftedBy(-decimals)
        : spendableBalance,
    });
    if (prefilledAmount !== null) {
      setTokenAmount(prefilledAmount);
    }
  }, [
    routeInitialAmount,
    tokenId,
    selectedTokenId,
    isLoadingBalances,
    balanceItems.length,
    account,
    selectedBalance,
    isCustomToken,
    spendableBalance,
    setTokenAmount,
  ]);

  // Freeze the network fee once an amount is entered. The fee auto-refreshes
  // every 30s and is paid in XLM, so a bump would shrink an XLM source's
  // spendable under a committed amount and flash "Insufficient balance".
  // useInitialRecommendedFee only persists a truthy fee, so withholding it
  // freezes the value; it resumes when the amount is cleared. Mirrors swap.
  const hasEnteredAmount = new BigNumber(tokenAmount || "0").isGreaterThan(0);
  useInitialRecommendedFee(
    hasEnteredAmount ? "" : recommendedFee,
    TransactionContext.Send,
    1,
    networkCongestion,
  );

  const unfundedContext: UnfundedDestinationContext | undefined = useMemo(
    () =>
      buildUnfundedContext({
        selectedBalance,
        isDestinationFunded,
        tokenAmount,
        recipientAddress,
      }),
    [selectedBalance, isDestinationFunded, tokenAmount, recipientAddress],
  );

  const {
    transactionSecurityAssessment,
    transactionSecurityWarnings,
    transactionSecuritySeverity,
  } = getTransactionSecurity(
    transactionScanResult,
    overriddenBlockaidResponse,
    unfundedContext,
  );

  const handlePercentagePress = (percentage: number) => {
    if (!selectedBalance) return;

    // For custom tokens, spendableBalance is in base units, convert to decimal-aware
    // For native tokens, spendableBalance is already in decimal-aware format
    const decimals =
      isCustomToken && "decimals" in selectedBalance
        ? selectedBalance.decimals
        : DEFAULT_DECIMALS;

    const decimalAwareSpendable = isCustomToken
      ? spendableBalance.shiftedBy(-decimals)
      : spendableBalance;

    if (percentage === 100) {
      analytics.track(AnalyticsEvent.SEND_PAYMENT_SET_MAX);
    }

    // Matches the extension: the token amount is committed, and in fiat mode
    // the fiat field mirrors it rounded to cents (when priced), for display only.
    const pctAmount = decimalAwareSpendable
      .multipliedBy(percentage / 100)
      .decimalPlaces(decimals, BigNumber.ROUND_HALF_UP);

    const tokenPrice = selectedBalance.currentPrice || BigNumber(0);
    if (showFiatAmount && !tokenPrice.isZero()) {
      updateFiatDisplay(
        tokenPrice.multipliedBy(pctAmount).toFixed(2, BigNumber.ROUND_HALF_UP),
      );
    }
    setTokenAmount(pctAmount.toFixed(decimals));
  };

  useEffect(() => {
    // Skip until balances AND the active account are loaded. After the app
    // returns from background, balances refetch and the account reloads
    // (briefly null during signIn); spendableBalance is 0 without them, which
    // would flash a false "amount too high" / "insufficient XLM" error + toast.
    if (
      isLoadingBalances ||
      balanceItems.length === 0 ||
      !account ||
      !selectedBalance
    ) {
      return;
    }

    const currentTokenAmount = BigNumber(tokenAmount);

    if (!hasXLMForFees(balanceItems, transactionFee)) {
      const errorMessage = t(
        "transactionAmountScreen.errors.insufficientXlmForFees",
        {
          fee: transactionFee,
        },
      );
      setAmountError(errorMessage);
      showToast({
        variant: "error",
        title: t("transactionAmountScreen.errors.insufficientXlmForFees", {
          fee: transactionFee,
        }),
        toastId: "insufficient-xlm-for-fees",
        duration: 3000,
      });
      return;
    }

    // For custom tokens, spendableBalance is in base units, convert to decimal-aware for comparison
    // For native tokens, spendableBalance is already in decimal-aware format
    const decimals =
      isCustomToken && selectedBalance && "decimals" in selectedBalance
        ? selectedBalance.decimals
        : DEFAULT_DECIMALS;

    const decimalAwareSpendable = isCustomToken
      ? spendableBalance.shiftedBy(-decimals)
      : spendableBalance;

    if (
      decimalAwareSpendable &&
      currentTokenAmount.isGreaterThan(decimalAwareSpendable) &&
      !transactionHash
    ) {
      const errorMessage = t("transactionAmountScreen.errors.amountTooHigh");
      setAmountError(errorMessage);
      showToast({
        variant: "error",
        title: t("transactionAmountScreen.errors.amountTooHigh"),
        toastId: "amount-too-high",
        duration: 3000,
      });
    } else {
      setAmountError(null);
    }
  }, [
    tokenAmount,
    spendableBalance,
    balanceItems,
    isLoadingBalances,
    account,
    transactionFee,
    transactionHash,
    isCustomToken,
    selectedBalance,
    t,
    showToast,
  ]);

  const handleTransactionScanSuccess = useCallback(
    (
      scanResult: Blockaid.StellarTransactionScanResponse | undefined,
      shouldOpenReview: boolean,
    ) => {
      logger.info("TransactionAmountScreen", "scanResult", scanResult);
      setTransactionScanResult(scanResult);

      if (shouldOpenReview) {
        amountInputRef.current?.blur();
        Keyboard.dismiss();
        const security = getTransactionSecurity(
          scanResult,
          overriddenBlockaidResponse,
          unfundedContext,
        );
        if (security.transactionSecurityAssessment.isUnableToScan) {
          transactionSecurityWarningBottomSheetModalRef.current?.present();
        } else {
          reviewBottomSheetModalRef.current?.present();
        }
      }
    },
    [overriddenBlockaidResponse, unfundedContext],
  );

  const handleTransactionScanError = useCallback(
    (shouldOpenReview: boolean) => {
      setTransactionScanResult(undefined);
      if (shouldOpenReview) {
        amountInputRef.current?.blur();
        Keyboard.dismiss();
        // When scan fails, treat as unable to scan and open security detail sheet
        const security = getTransactionSecurity(
          undefined,
          overriddenBlockaidResponse,
          unfundedContext,
        );
        if (security.transactionSecurityAssessment.isUnableToScan) {
          transactionSecurityWarningBottomSheetModalRef.current?.present();
        } else {
          reviewBottomSheetModalRef.current?.present();
        }
      }
    },
    [overriddenBlockaidResponse, unfundedContext],
  );

  /**
   * Throws away the transaction built for earlier settings, and closes the
   * review sheet, when the current settings can't be built. The review sheet's
   * gear opens Settings, so the memo can change while the review is open:
   * without this the review would come back showing the new memo over a
   * transaction built without it, and Confirm would sign that one. The
   * screen's banner then says why the send is blocked.
   */
  const discardBuiltTransaction = useCallback(() => {
    resetTransaction();
    reviewBottomSheetModalRef.current?.dismiss();
  }, [resetTransaction]);

  /**
   * Builds the transaction for the current token, recipient and settings, then
   * scans it, and opens the review sheet when `shouldOpenReview` is set. With a
   * `feeEstimationAmount` it only builds, to estimate fees: no scan and no
   * review.
   *
   * Returns first thing, building nothing and throwing away what was built
   * before (see `discardBuiltTransaction`), unless `canBuildForRecipient`: not
   * when the recipient can't take the token or the transfer can't carry the
   * memo, nor while a contract check runs. The auto-simulation, a settings
   * change and Continue all come through here, so none of them can build one.
   * A settings change calls this right after Settings saves, before the
   * screen re-renders with the new memo, so the fresh memo is checked here
   * too.
   *
   * @param shouldOpenReview - Open the review sheet once the scan returns
   * @param feeEstimationAmount - Build for this amount instead of the entered one
   */
  const prepareTransaction = useCallback(
    async (shouldOpenReview = false, feeEstimationAmount?: string) => {
      if (!canBuildForRecipient) {
        discardBuiltTransaction();
        return;
      }

      const effectiveAmount = feeEstimationAmount ?? tokenAmount;
      const numberEffectiveAmount = new BigNumber(effectiveAmount);

      const hasRequiredParams =
        recipientAddress &&
        selectedBalance &&
        (feeEstimationAmount !== undefined ||
          numberEffectiveAmount.isGreaterThan(0));
      if (!hasRequiredParams) {
        return;
      }

      try {
        // Get fresh settings values each time the function is called
        const {
          transactionMemo: freshTransactionMemo,
          transactionMemoType: freshTransactionMemoType,
          transactionFee: freshTransactionFee,
          transactionTimeout: freshTransactionTimeout,
          recipientAddress: storeRecipientAddress,
        } = useTransactionSettingsStore.getState();

        // A memo just saved in Settings that the transfer can't carry builds
        // nothing: the screen blocks the send once it re-renders with it. An
        // unanswered contract check counts as support here, so only the
        // refusals that don't depend on it apply until it answers.
        if (
          isSorobanTransaction(selectedBalance, storeRecipientAddress) &&
          !isMuxedAccount(storeRecipientAddress) &&
          !isMuxedContract(storeRecipientAddress) &&
          getSorobanMemoRefusal({
            recipientAddress: storeRecipientAddress,
            transactionMemo: freshTransactionMemo,
            contractSupportsMuxed: contractSupportsMuxed !== false,
          })
        ) {
          discardBuiltTransaction();
          return;
        }

        const finalXDR = await buildTransaction({
          tokenAmount: effectiveAmount,
          selectedBalance,
          recipientAddress: storeRecipientAddress,
          transactionMemo: freshTransactionMemo,
          transactionMemoType: freshTransactionMemoType,
          transactionFee: freshTransactionFee,
          transactionTimeout: freshTransactionTimeout,
          network,
          senderAddress: publicKey,
        });

        // Skip scan when building only for fee estimation (dummy amount).
        // A scan result from a non-real amount would be meaningless.
        if (feeEstimationAmount) return;

        if (!finalXDR) return;

        // Always scan the transaction to keep the hook updated. Awaited so
        // a caller knows when Review has opened.
        await scanTransaction(finalXDR, "internal")
          .then((scanResult) =>
            handleTransactionScanSuccess(scanResult, shouldOpenReview),
          )
          .catch(() => handleTransactionScanError(shouldOpenReview));
      } catch (error) {
        logger.error(
          "TransactionAmountScreen",
          "Failed to build transaction:",
          error,
        );
      }
    },
    [
      tokenAmount,
      selectedBalance,
      network,
      publicKey,
      buildTransaction,
      scanTransaction,
      recipientAddress,
      canBuildForRecipient,
      contractSupportsMuxed,
      discardBuiltTransaction,
      handleTransactionScanSuccess,
      handleTransactionScanError,
    ],
  );

  // Tracks the (balanceId, recipient) pair for which auto-simulation has
  // already been requested. Prevents re-triggering after isBuilding drops back
  // to false at the end of the estimation build itself.
  const lastAutoSimulatedKey = useRef<string | null>(null);

  // Auto-simulate Soroban fee breakdown as soon as token + recipient are set.
  // Uses /simulate-tx with amount 0 for early fee estimation so the user can
  // see the resource fee breakdown before entering an amount. Only once a
  // transaction can be built for the recipient: until then the pair stays
  // unmarked, so it still estimates when an M's contract check answers yes.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const currentKey = `${selectedBalance?.id}|${recipientAddress}`;

    if (
      !isBuilding &&
      canBuildForRecipient &&
      lastAutoSimulatedKey.current !== currentKey &&
      isSorobanTransaction(selectedBalance, recipientAddress) &&
      recipientAddress &&
      selectedBalance
    ) {
      timer = setTimeout(() => {
        lastAutoSimulatedKey.current = currentKey;
        prepareTransaction(false, "0");
      }, 300);
    }

    return () => {
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [
    selectedBalance,
    recipientAddress,
    isBuilding,
    canBuildForRecipient,
    prepareTransaction,
  ]);

  const handleSettingsChange = () => {
    if (isBuilding) return;

    const needsEstimation =
      isSorobanTransaction(selectedBalance, recipientAddress) &&
      !new BigNumber(tokenAmount).isGreaterThan(0);
    prepareTransaction(false, needsEstimation ? "0" : undefined);
  };

  // True while a confirmed transaction dismisses the review sheet. See
  // handleReviewDismiss.
  const hasApprovedRef = useRef(false);

  const handleTransactionConfirmation = useCallback(() => {
    // Mark the dismissal below as an approval, so the sheet's dismiss handler
    // does not report it as a rejection.
    hasApprovedRef.current = true;
    setIsProcessing(true);
    reviewBottomSheetModalRef.current?.dismiss();

    const processTransaction = async () => {
      // Declared outside the try so the catch can cancel a snapshot whose
      // transaction never reached submission, and so the catch can tell a
      // pre-terminal throw apart from one raised after the terminal event
      // already fired (which must not emit a second one).
      let snapshotHandle: ConfirmationSnapshotHandle | null = null;
      let emittedTerminalEvent = false;
      try {
        if (!account?.privateKey || !selectedBalance || !recipientAddress) {
          throw new Error("Missing account or balance information");
        }

        // Abort cleanly if an auto-lock engaged between opening the review
        // sheet and confirming: drop out of the processing UI so the user
        // returns to the review screen after unlocking instead of a stranded
        // "sending" spinner. Being locked isn't a transaction error, so skip
        // the failure toast/analytics path.
        if (!isWalletUnlocked()) {
          setIsProcessing(false);
          return;
        }

        const { privateKey } = account;

        const signedXDR = signTransaction({
          secretKey: privateKey,
          network,
        });

        if (!signedXDR) {
          // Pre-submit signing failure. The failure event still fires — it is
          // the flow's outcome and the funnel counts on it — but it carries
          // no volume data: nothing reached the network, so there is no
          // attempted volume to report. No snapshot has been started yet, so
          // there is nothing to cancel either.
          const { error: signingError } = useTransactionBuilderStore.getState();
          // The signing action failed. The user already approved at the
          // review sheet, so this is a fault, not a decision. Reported with
          // the same event a dApp request uses; `source` separates the two.
          analytics.trackInternalSignedTransactionError(signingError);
          analytics.trackTransactionError({
            error: signingError || "Failed to sign transaction",
            operationType: TransactionOperationType.Payment,
            sourceToken: selectedBalance?.tokenCode,
          });
          setIsProcessing(false);
          return;
        }

        // A signature exists, so the signing action succeeded.
        analytics.trackInternalSignedTransaction();

        // Everything the volume telemetry needs is snapshotted here — after
        // signing succeeded and immediately before submission, so the prices
        // are as close as possible to the transaction's actual execution
        // time. Amount and price are frozen together and carried to whichever
        // terminal event fires. Starting it only once signing has succeeded
        // also means a signing failure never issues a price request it would
        // just have to abort.
        const networkDetails = mapNetworkToNetworkDetails(network);
        const { tokenCode: sourceCode, issuer: sourceIssuerRaw } =
          formatTokenIdentifier(getTokenIdentifier(selectedBalance));
        const sourceIdentity = classifyAssetIdentity(
          sourceCode,
          sourceIssuerRaw || undefined,
          networkDetails,
          Object.values(useBalancesStore.getState().balances),
        );
        const sourceCanonicalId = canonicalIdFromIdentity(sourceIdentity);
        snapshotHandle = startConfirmationPriceSnapshot({
          canonicalIds: [sourceCanonicalId],
          network,
          cachedDisplayPrices: {
            [sourceCanonicalId]: {
              currentPrice: selectedBalance.currentPrice ?? null,
            },
          },
        });

        // The attempt's own outcome, not the store: closing the processing
        // screen mid-submit resets the store, and the requestId guard then
        // (correctly) refuses to write this attempt's result — which would
        // otherwise classify a real Horizon rejection as `unknown` /
        // `transport`.
        const submitOutcome = await submitTransaction({
          network,
        });

        const snapshot = snapshotHandle.resolve();
        const sourceLeg = deriveLegUsd(
          tokenAmount,
          snapshot.pricesById?.[sourceCanonicalId]?.currentPrice,
        );

        emittedTerminalEvent = true;
        if (submitOutcome.hash) {
          analytics.trackSendPaymentSuccess({
            sourceToken: selectedBalance?.tokenCode || "unknown",
            volume: {
              identity: sourceIdentity,
              amount: new BigNumber(tokenAmount || 0).toNumber(),
              sourceLeg,
              priceSource: snapshot.source,
              priceFreshness: snapshot.freshness,
            },
          });
        } else {
          // Only a failure at or after submission reaches here — the
          // pre-submit signing guard above already returned. Reason code
          // picks the first code that isn't a no-op success/skip marker,
          // matching the extension (a changeTrust-prepended payment isn't
          // reachable here, but the picker is shared with the swap flow).
          const reasonCode = pickReasonCode(submitOutcome.resultCodes);
          const failureCategory = getFailureCategory(
            submitOutcome.isProtocolAnswer,
            submitOutcome.httpStatus,
            reasonCode,
          );
          analytics.trackTransactionError({
            error: submitOutcome.error || "Transaction failed",
            errorCode: reasonCode,
            operationType: TransactionOperationType.Payment,
            volume: {
              identity: sourceIdentity,
              amount: new BigNumber(tokenAmount || 0).toNumber(),
              sourceLeg,
              priceSource: snapshot.source,
              priceFreshness: snapshot.freshness,
              reasonCode,
              failureCategory,
            },
          });
        }
      } catch (error) {
        // Pre-submission failure (missing account/balance/recipient, or the
        // debug forced-submit-failure override): cancel the price fetch
        // rather than let it outlive the flow. Idempotent and safe after
        // resolve().
        snapshotHandle?.cancel();
        logger.error(
          "TransactionAmountScreen",
          "Transaction submission failed:",
          error,
        );

        // The failure event still fires for a pre-submission failure, without
        // volume data — only a submitted transaction has attempted volume to
        // report. Guarded so a throw raised after the terminal event already
        // emitted (e.g. from the post-emit work above) cannot double-count.
        if (!emittedTerminalEvent) {
          analytics.trackTransactionError({
            error: error instanceof Error ? error.message : String(error),
            operationType: TransactionOperationType.Payment,
            sourceToken: selectedBalance?.tokenCode,
          });
        }
      }
    };

    processTransaction();
  }, [
    account,
    selectedBalance,
    signTransaction,
    network,
    submitTransaction,
    recipientAddress,
    tokenAmount,
  ]);

  const handleProcessingScreenClose = () => {
    setIsProcessing(false);
    resetTransaction();
    // Clean up stores when exiting the send flow
    saveSelectedTokenId("");
    resetSendRecipient();
    resetSettings();

    if (account?.publicKey) {
      fetchAccountHistory({
        publicKey: account.publicKey,
        network,
        isBackgroundRefresh: true,
        hasRecentTransaction: true,
      });
    }

    navigation.reset({
      index: 0,
      routes: [
        {
          // @ts-expect-error: Cross-stack navigation to MainTabStack with History tab
          name: ROOT_NAVIGATOR_ROUTES.MAIN_TAB_STACK,
          state: {
            routes: [{ name: MAIN_TAB_ROUTES.TAB_HISTORY }],
            index: 0,
          },
        },
      ],
    });
  };

  const handleCancelSecurityWarning = () => {
    transactionSecurityWarningBottomSheetModalRef.current?.dismiss();
  };

  const handleCancelReview = useCallback(() => {
    reviewBottomSheetModalRef.current?.dismiss();
    focusAmountInput();
  }, [focusAmountInput]);

  /**
   * Reports a rejection when the user leaves the review sheet without
   * approving.
   *
   * Keyed on the dismissal rather than the Cancel button, because the user can
   * also leave by swiping down or tapping the backdrop, and those never reach
   * a button handler. The confirm path sets an approval latch first, so an
   * approval is not reported as a rejection.
   */
  const handleReviewDismiss = useCallback(() => {
    if (hasApprovedRef.current) {
      return;
    }
    analytics.trackInternalSignedTransactionRejected();
  }, []);

  const footerProps = useMemo(
    () => ({
      onCancel: handleCancelReview,
      onConfirm: isRequiredMemoMissing
        ? onConfirmAddMemo
        : handleTransactionConfirmation,
      isRequiredMemoMissing,
      isMalicious: transactionSecurityAssessment.isMalicious,
      isSuspicious: transactionSecurityAssessment.isSuspicious,
      isUnableToScan: transactionSecurityAssessment.isUnableToScan,
      isExpectedToFail: transactionSecurityAssessment.isExpectedToFail,
      isValidatingMemo,
      onSettingsPress: handleOpenSettingsFromReview,
      amountError,
    }),
    [
      handleCancelReview,
      isRequiredMemoMissing,
      transactionSecurityAssessment.isMalicious,
      transactionSecurityAssessment.isSuspicious,
      transactionSecurityAssessment.isUnableToScan,
      transactionSecurityAssessment.isExpectedToFail,
      amountError,
      onConfirmAddMemo,
      handleTransactionConfirmation,
      isValidatingMemo,
    ],
  );

  const renderFooterComponent = useCallback(
    () => <SendReviewFooter {...footerProps} />,
    [footerProps],
  );

  // Continue is also off while nothing can be built for the recipient (see
  // canBuildForRecipient)
  const isContinueButtonDisabled = useMemo(() => {
    if (!recipientAddress) {
      return false;
    }

    return (
      !!amountError ||
      BigNumber(tokenAmount).isLessThanOrEqualTo(0) ||
      isBuilding ||
      !canBuildForRecipient
    );
  }, [
    amountError,
    tokenAmount,
    isBuilding,
    recipientAddress,
    canBuildForRecipient,
  ]);

  const handleConfirmAnyway = useCallback(() => {
    const isUnableToScan =
      !transactionScanResult || transactionSecurityAssessment.isUnableToScan;

    if (isUnableToScan) {
      transactionSecurityWarningBottomSheetModalRef.current?.dismiss();
      amountInputRef.current?.blur();
      Keyboard.dismiss();
      reviewBottomSheetModalRef.current?.present();
    } else {
      // Review first (the confirm closes it), then this sheet over it.
      // Closing this sheet first would bring Review back, and gorhom ignores
      // Review's own dismiss while that happens, leaving Review open over
      // the processing step.
      handleTransactionConfirmation();
      transactionSecurityWarningBottomSheetModalRef.current?.dismiss();
    }
  }, [
    handleTransactionConfirmation,
    transactionScanResult,
    transactionSecurityAssessment.isUnableToScan,
  ]);

  const openSecurityWarningBottomSheet = useCallback(() => {
    transactionSecurityWarningBottomSheetModalRef.current?.present();
  }, []);

  const openAddMemoExplanationBottomSheet = useCallback(() => {
    addMemoExplanationBottomSheetModalRef.current?.present();
  }, []);

  /**
   * Opens the explanation for a recipient that can't take the token, an M or a
   * W, or for a memo the transfer can't carry, from this screen's banner. The
   * sheet's variant says which. The amount input still holds the keyboard
   * here, so the sheet waits for the keyboard to hide before it presents, the
   * way `onConfirmAddMemo` does, but for 500 ms at most: if the hide event
   * never comes, the sheet still opens.
   */
  const openUnsupportedRecipientWarningBottomSheet = useCallback(() => {
    amountInputRef.current?.blur();
    // Wait for the keyboard's hide animation before presenting the sheet so
    // it opens at its final height instead of jumping down.
    waitForKeyboardDismiss(500)
      .then(() => {
        muxedAddressInfoBottomSheetModalRef.current?.present();
      })
      .catch((error) => {
        logger.warn(
          "TransactionAmountScreen",
          "Failed to open the muxed address warning",
          error,
        );
      });
  }, []);

  const handleCancelMuxedAddressWarning = useCallback(() => {
    muxedAddressInfoBottomSheetModalRef.current?.dismiss();
  }, []);

  const bannerContent = useSendBannerContent({
    isMalicious: transactionSecurityAssessment.isMalicious,
    isSuspicious: transactionSecurityAssessment.isSuspicious,
    isExpectedToFail: transactionSecurityAssessment.isExpectedToFail,
    isUnableToScan: transactionSecurityAssessment.isUnableToScan,
    isRequiredMemoMissing,
    unfundedContext,
    onSecurityWarningPress: openSecurityWarningBottomSheet,
    onMemoMissingPress: openAddMemoExplanationBottomSheet,
  });

  if (isProcessing) {
    return (
      <TransactionProcessingScreen
        type={SendType.Token}
        key={selectedTokenId}
        onClose={handleProcessingScreenClose}
        transactionAmount={tokenAmount}
        selectedBalance={selectedBalance}
      />
    );
  }

  const handleContinueButtonPress = async () => {
    if (!recipientAddress) {
      navigateToSelectContactScreen();
      return;
    }

    amountInputRef.current?.blur();
    Keyboard.dismiss();
    setIsPreparingReview(true);
    try {
      await prepareTransaction(true);
    } finally {
      setIsPreparingReview(false);
    }
  };

  const getContinueButtonText = () => {
    if (!recipientAddress) {
      return t("transactionAmountScreen.chooseRecipient");
    }

    if (BigNumber(tokenAmount).isLessThanOrEqualTo(0)) {
      return t("transactionAmountScreen.setAmount");
    }

    return t("transactionAmountScreen.reviewButton");
  };

  const hasUsdPrice =
    !!selectedBalance?.currentPrice && !selectedBalance.currentPrice.isZero();

  if (!hasUsdPrice && showFiatAmount) {
    setShowFiatAmount(false);
  }

  const secondaryConversionAmount = showFiatAmount
    ? formatTokenForDisplay(tokenAmount, selectedBalance?.tokenCode)
    : formatFiatInputDisplay(fiatAmountDisplay);

  const availableAmountText = spendableBalance
    ? formatTokenForDisplay(
        (isCustomToken && selectedBalance && "decimals" in selectedBalance
          ? spendableBalance.shiftedBy(-selectedBalance.decimals)
          : spendableBalance
        ).toString(),
        selectedBalance?.tokenCode,
      )
    : null;

  const availableBalanceText = availableAmountText
    ? `${availableAmountText} ${t("common.available")}`
    : null;

  // recipientName takes priority — it carries wallet nicknames and future
  // user-editable custom labels. Falls back to the federation address when
  // no custom name is set, then to undefined (the row will show the truncated
  // public key on its own).
  const recipientDisplayName =
    recipientName ||
    (federationAddress ? truncateFedAddress(federationAddress) : undefined);

  return (
    <BaseLayout useKeyboardAvoidingView insets={{ top: false }}>
      <View className="flex-1" testID="send-amount-screen">
        <View className="items-center gap-[12px] max-xs:gap-[6px]">
          <View className="rounded-[12px] py-[12px] px-[16px] bg-background-tertiary max-xs:mt-[4px] w-full">
            <ContactRow
              isSingleRow
              hasDarkBackground
              onPress={
                isPreparingReview ? undefined : navigateToSelectContactScreen
              }
              address={recipientAddress}
              name={recipientDisplayName}
              testID="send-recipient-row"
              rightElement={
                <View className="w-[36px] h-[36px] items-center justify-center rounded-full bg-background-primary">
                  <Icon.ChevronRight
                    size={14}
                    color={themeColors.text.secondary}
                  />
                </View>
              }
            />
          </View>

          <AmountCard
            mode="editable"
            label={t("transactionAmountScreen.sendingLabel")}
            selectedToken={selectedBalance}
            onPickerPress={navigateToSelectTokenScreen}
            disabled={isPreparingReview}
            pickerTestID="send-token-row"
            inputTestID="amount-text-input"
            focusTriggerTestID="send-amount-focus-trigger"
            inputRef={amountInputRef}
            autoFocus
            accessibilityLabel={t("transactionAmountScreen.setAmount")}
            accessibilityHint={t("transactionAmountScreen.title")}
            availableBalanceText={availableBalanceText}
            converter={converter}
            hasUsdPrice={hasUsdPrice}
            secondaryAmountText={secondaryConversionAmount}
          />
        </View>

        {/* Hidden while the recipient or the memo blocks the send: nothing
            can be sent, and with the keyboard up on a small screen the banner
            would cover them. */}
        {!isSendBlocked && (
          <View className="flex-1 items-center mt-[24px] gap-[24px]">
            <PercentageButtons
              onPress={handlePercentagePress}
              disabled={isPreparingReview}
            />
          </View>
        )}
      </View>

      <View className="w-full mt-auto mb-[8px] gap-[12px]">
        {isSendBlocked && (
          <Banner
            variant="error"
            text={
              isMemoUnsupported
                ? t("transactionAmountScreen.errors.memoNotSupported")
                : t("transactionAmountScreen.errors.muxedAddressNotSupported")
            }
            onPress={openUnsupportedRecipientWarningBottomSheet}
            testID={BLOCKED_SEND_BANNER_TEST_IDS[blockedSendWarning]}
          />
        )}
        <Button
          secondary
          xl
          onPress={handleContinueButtonPress}
          disabled={isContinueButtonDisabled}
          isLoading={isPreparingReview}
          testID="send-continue-button"
        >
          {getContinueButtonText()}
        </Button>
      </View>
      <BottomSheet
        modalRef={reviewBottomSheetModalRef}
        analyticsEvent={AnalyticsEvent.VIEW_SEND_CONFIRM}
        scrollable
        bottomSheetModalProps={{
          accessible: false,
          // Clear the latch as the sheet opens — see the swap flow for why
          // clearing it on dismissal is not reliable.
          onChange: (index: number) => {
            if (index >= 0) {
              hasApprovedRef.current = false;
            }
          },
          onDismiss: handleReviewDismiss,
        }}
        customContent={
          <SendReviewBottomSheet
            type={SendType.Token}
            selectedBalance={selectedBalance}
            tokenAmount={tokenAmount}
            onBannerPress={bannerContent?.onPress}
            // is passed here so the entire layout is ready when modal mounts, otherwise leaves a gap at the bottom related to the warning size
            isRequiredMemoMissing={isRequiredMemoMissing}
            bannerText={bannerContent?.text}
            bannerVariant={bannerContent?.variant}
            signTransactionDetails={signTransactionDetails}
            amountError={amountError}
          />
        }
        scrollViewFooterComponent={renderFooterComponent}
      />
      <BottomSheet
        modalRef={addMemoExplanationBottomSheetModalRef}
        customContent={
          <InformationBottomSheet
            title={t("addMemoExplanationBottomSheet.title")}
            onClose={onCancelAddMemo}
            onConfirm={onConfirmAddMemo}
            texts={[
              {
                key: "description",
                value: t("addMemoExplanationBottomSheet.description"),
              },
              {
                key: "disabledWarning",
                value: t("addMemoExplanationBottomSheet.disabledWarning"),
              },
              {
                key: "checkMemoRequirements",
                value: t("addMemoExplanationBottomSheet.checkMemoRequirements"),
              },
            ]}
          />
        }
      />
      <BottomSheet
        modalRef={transactionSettingsBottomSheetModalRef}
        // As on the review sheet: gorhom makes the sheet one accessibility
        // element by default, which hides its fields and notes (such as the
        // disabled-memo note) from VoiceOver and from Maestro on iOS.
        bottomSheetModalProps={{ accessible: false }}
        customContent={
          <TransactionSettingsBottomSheet
            context={TransactionContext.Send}
            onCancel={handleCancelTransactionSettings}
            onConfirm={handleConfirmTransactionSettings}
            onSettingsChange={handleSettingsChange}
          />
        }
      />
      <BottomSheet
        modalRef={muxedAddressInfoBottomSheetModalRef}
        // Exposes the explanation to VoiceOver and Maestro (see above).
        bottomSheetModalProps={{ accessible: false }}
        customContent={
          <MuxedAddressWarningBottomSheet
            variant={blockedSendWarning}
            onCancel={handleCancelMuxedAddressWarning}
            onClose={handleCancelMuxedAddressWarning}
          />
        }
      />
      <BottomSheet
        modalRef={transactionSecurityWarningBottomSheetModalRef}
        customContent={
          <SecurityDetailBottomSheet
            warnings={transactionSecurityWarnings}
            onCancel={handleCancelSecurityWarning}
            onProceedAnyway={handleConfirmAnyway}
            onClose={handleCancelSecurityWarning}
            severity={transactionSecuritySeverity}
            securityContext={SecurityContext.TRANSACTION}
            proceedAnywayText={
              transactionSecurityAssessment.isUnableToScan
                ? t("common.continue")
                : t("transactionAmountScreen.confirmAnyway")
            }
          />
        }
      />
    </BaseLayout>
  );
};

export default TransactionAmountScreen;
