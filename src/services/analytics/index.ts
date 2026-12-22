import {
  setAnalyticsEnabled,
  setAttRequested,
  setAnalyticsUserId,
  track,
  trackAppOpened,
} from "services/analytics/core";
import {
  trackDiscoverProtocolOpened,
  trackDiscoverProtocolDetailsViewed,
  trackDiscoverProtocolOpenedFromDetails,
  trackDiscoverTabCreated,
  trackDiscoverTabClosed,
  trackDiscoverAllTabsClosed,
  trackDiscoverWelcomeModalViewed,
} from "services/analytics/discover";
import { trackThemeChanged } from "services/analytics/theme";
import {
  trackTokenChartLoaded,
  trackTokenChartViewed,
  trackTokenChartRangeChanged,
  trackTokenChartBrushed,
} from "services/analytics/tokenChart";
import {
  trackSignedTransaction,
  trackInternalSignedTransaction,
  trackInternalSignedTransactionRejected,
  trackInternalSignedTransactionError,
  trackSignedTransactionError,
  trackSignedMessage,
  trackSignedAuthEntry,
  trackSignedMessageError,
  trackSignedAuthEntryError,
  trackSignedMessageRejected,
  trackSignedAuthEntryRejected,
  trackSignedTransactionRejected,
  trackSubmittedTransaction,
  trackSimulationError,
  trackReAuthSuccess,
  trackReAuthFail,
  trackCopyPublicKey,
  trackSendPaymentSuccess,
  trackSwapSuccess,
  trackTransactionError,
  trackCopyBackupPhrase,
  trackQRScanSuccess,
  trackQRScanError,
  trackAddTokenConfirmed,
  trackAddTokenRejected,
  trackRemoveTokenConfirmed,
  trackRemoveTokenRejected,
  trackAccountScreenImportAccountFail,
  trackViewPublicKeyAccountRenamed,
  trackGrantAccessSuccess,
  trackGrantAccessFail,
  trackGrantAccessBlocked,
  trackHistoryOpenItem,
  trackSendCollectibleSuccess,
  trackEarnDepositSuccess,
  trackEarnDepositFail,
  trackEarnWithdrawSuccess,
  trackEarnWithdrawFail,
} from "services/analytics/transactions";
import {
  adoptWalletUserId,
  clearWalletUserId,
  getIdentityGeneration,
  identifyUser,
} from "services/analytics/user";

export interface AnalyticsInstance {
  // Core functions
  readonly track: typeof track;
  readonly trackAppOpened: typeof trackAppOpened;
  readonly setAnalyticsEnabled: typeof setAnalyticsEnabled;
  readonly setAttRequested: typeof setAttRequested;
  readonly setAnalyticsUserId: typeof setAnalyticsUserId;
  readonly identifyUser: typeof identifyUser;
  readonly adoptWalletUserId: typeof adoptWalletUserId;
  readonly clearWalletUserId: typeof clearWalletUserId;
  readonly getIdentityGeneration: typeof getIdentityGeneration;

  // Authentication analytics
  readonly trackReAuthSuccess: typeof trackReAuthSuccess;
  readonly trackReAuthFail: typeof trackReAuthFail;

  // Transaction analytics
  readonly trackSignedTransaction: typeof trackSignedTransaction;
  readonly trackInternalSignedTransaction: typeof trackInternalSignedTransaction;
  readonly trackInternalSignedTransactionRejected: typeof trackInternalSignedTransactionRejected;
  readonly trackInternalSignedTransactionError: typeof trackInternalSignedTransactionError;
  readonly trackSignedTransactionError: typeof trackSignedTransactionError;
  readonly trackSignedMessage: typeof trackSignedMessage;
  readonly trackSignedAuthEntry: typeof trackSignedAuthEntry;
  readonly trackSignedMessageError: typeof trackSignedMessageError;
  readonly trackSignedAuthEntryError: typeof trackSignedAuthEntryError;
  readonly trackSignedMessageRejected: typeof trackSignedMessageRejected;
  readonly trackSignedAuthEntryRejected: typeof trackSignedAuthEntryRejected;
  readonly trackSignedTransactionRejected: typeof trackSignedTransactionRejected;
  readonly trackSubmittedTransaction: typeof trackSubmittedTransaction;
  readonly trackSimulationError: typeof trackSimulationError;
  readonly trackCopyPublicKey: typeof trackCopyPublicKey;
  readonly trackSendPaymentSuccess: typeof trackSendPaymentSuccess;
  readonly trackSendCollectibleSuccess: typeof trackSendCollectibleSuccess;
  readonly trackSwapSuccess: typeof trackSwapSuccess;
  readonly trackTransactionError: typeof trackTransactionError;
  readonly trackCopyBackupPhrase: typeof trackCopyBackupPhrase;
  readonly trackQRScanSuccess: typeof trackQRScanSuccess;
  readonly trackQRScanError: typeof trackQRScanError;

  // Token management analytics
  readonly trackAddTokenConfirmed: typeof trackAddTokenConfirmed;
  readonly trackAddTokenRejected: typeof trackAddTokenRejected;
  readonly trackRemoveTokenConfirmed: typeof trackRemoveTokenConfirmed;
  readonly trackRemoveTokenRejected: typeof trackRemoveTokenRejected;

  // Account management analytics
  readonly trackAccountScreenImportAccountFail: typeof trackAccountScreenImportAccountFail;
  readonly trackViewPublicKeyAccountRenamed: typeof trackViewPublicKeyAccountRenamed;

  // WalletConnect/dApp analytics
  readonly trackGrantAccessSuccess: typeof trackGrantAccessSuccess;
  readonly trackGrantAccessFail: typeof trackGrantAccessFail;
  readonly trackGrantAccessBlocked: typeof trackGrantAccessBlocked;

  // History analytics
  readonly trackHistoryOpenItem: typeof trackHistoryOpenItem;

  // Token price chart analytics
  readonly trackTokenChartLoaded: typeof trackTokenChartLoaded;
  readonly trackTokenChartViewed: typeof trackTokenChartViewed;
  readonly trackTokenChartRangeChanged: typeof trackTokenChartRangeChanged;
  readonly trackTokenChartBrushed: typeof trackTokenChartBrushed;

  // Earn (Blend deposit and withdrawal) analytics
  readonly trackEarnDepositSuccess: typeof trackEarnDepositSuccess;
  readonly trackEarnDepositFail: typeof trackEarnDepositFail;
  readonly trackEarnWithdrawSuccess: typeof trackEarnWithdrawSuccess;
  readonly trackEarnWithdrawFail: typeof trackEarnWithdrawFail;

  // Discover analytics
  readonly trackDiscoverProtocolOpened: typeof trackDiscoverProtocolOpened;
  readonly trackDiscoverProtocolDetailsViewed: typeof trackDiscoverProtocolDetailsViewed;
  readonly trackDiscoverProtocolOpenedFromDetails: typeof trackDiscoverProtocolOpenedFromDetails;
  readonly trackDiscoverTabCreated: typeof trackDiscoverTabCreated;
  readonly trackDiscoverTabClosed: typeof trackDiscoverTabClosed;
  readonly trackDiscoverAllTabsClosed: typeof trackDiscoverAllTabsClosed;
  readonly trackDiscoverWelcomeModalViewed: typeof trackDiscoverWelcomeModalViewed;

  // Theme analytics
  readonly trackThemeChanged: typeof trackThemeChanged;
}

/**
 * Global analytics instance
 *
 * Provides a single, consistent API for all analytics tracking across the app.
 *
 * @example
 * ```typescript
 * import { analytics } from "services/analytics";
 *
 * // Generic event tracking
 * analytics.track("custom_event", { property: "value" });
 *
 * // Specific methods for common events
 * analytics.trackCopyPublicKey();
 * analytics.trackSwapSuccess({ amount: 100 });
 * ```
 */
export const analytics: AnalyticsInstance = {
  track,
  trackAppOpened,
  setAnalyticsEnabled,
  setAttRequested,
  setAnalyticsUserId,
  identifyUser,
  adoptWalletUserId,
  clearWalletUserId,
  getIdentityGeneration,
  trackReAuthSuccess,
  trackReAuthFail,
  trackSignedTransaction,
  trackInternalSignedTransaction,
  trackInternalSignedTransactionRejected,
  trackInternalSignedTransactionError,
  trackSignedTransactionError,
  trackSignedMessage,
  trackSignedAuthEntry,
  trackSignedMessageError,
  trackSignedAuthEntryError,
  trackSignedMessageRejected,
  trackSignedAuthEntryRejected,
  trackSignedTransactionRejected,
  trackSubmittedTransaction,
  trackSimulationError,
  trackCopyPublicKey,
  trackSendPaymentSuccess,
  trackSendCollectibleSuccess,
  trackSwapSuccess,
  trackTransactionError,
  trackCopyBackupPhrase,
  trackQRScanSuccess,
  trackQRScanError,
  trackAddTokenConfirmed,
  trackAddTokenRejected,
  trackRemoveTokenConfirmed,
  trackRemoveTokenRejected,
  trackAccountScreenImportAccountFail,
  trackViewPublicKeyAccountRenamed,
  trackGrantAccessSuccess,
  trackGrantAccessFail,
  trackGrantAccessBlocked,
  trackHistoryOpenItem,
  trackTokenChartLoaded,
  trackTokenChartViewed,
  trackTokenChartRangeChanged,
  trackTokenChartBrushed,
  trackEarnDepositSuccess,
  trackEarnDepositFail,
  trackEarnWithdrawSuccess,
  trackEarnWithdrawFail,
  trackDiscoverProtocolOpened,
  trackDiscoverProtocolDetailsViewed,
  trackDiscoverProtocolOpenedFromDetails,
  trackDiscoverTabCreated,
  trackDiscoverTabClosed,
  trackDiscoverAllTabsClosed,
  trackDiscoverWelcomeModalViewed,
  trackThemeChanged,
} as const;

export { TransactionType } from "services/analytics/types";
export type {
  SignedTransactionEvent,
  SubmittedTransactionEvent,
} from "services/analytics/types";
