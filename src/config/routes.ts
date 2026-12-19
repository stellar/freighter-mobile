import { NavigatorScreenParams } from "@react-navigation/native";
import type {
  SwapSelectionSource,
  TokenChartSource,
} from "config/analyticsConfig";
import {
  BiometricsSource,
  NETWORKS,
  QRCodeSource,
  SWAP_SELECTION_TYPES,
} from "config/constants";
import { FormattedSearchTokenRecord } from "config/types";

// Section refs (§N) below are to the token-price-graphs design doc:
// wallet-eng-monorepo/design-docs/token-price-graphs/token-price-graphs-design.md

export enum ScreenTransition {
  Fade = "fade",
  SlideFromBottom = "slide_from_bottom",
  SlideFromRight = "slide_from_right",
  Default = "default",
}

/** Which tab the unified Scan/Receive screen opens on. */
export type ScanReceiveTab = "scan" | "receive";

/**
 * How the Ethena launch promo was opened: on its own at launch, or from the
 * Home banner.
 */
export type EthenaLaunchPromoSource = "launch" | "banner";

/**
 * ROUTE NAMING CONVENTIONS FOR ANALYTICS
 *
 * ⚠️  IMPORTANT: Route names are automatically used for analytics tracking!
 *
 * ## Analytics Impact:
 * - Route names are automatically transformed to analytics events
 * - "WelcomeScreen" → "loaded screen: welcome"
 * - "SettingsScreen" → "loaded screen: settings"
 *
 * ## Naming Guidelines:
 * 1. Check the existing routes to keep naming consistent ✅
 * 2. Use PascalCase: "SendPaymentScreen" ✅
 * 3. End with "Screen": "WelcomeScreen" ✅
 * 4. Be descriptive: "TransactionAmountScreen" ✅
 * 5. Avoid abbreviations: "SendPaymentScreen" not "SendPayScreen" ✅
 *
 *
 * ## Adding New Routes:
 * 1. Add route constant here
 * 2. Add to appropriate stack param list
 * 3. Analytics tracking works automatically ✨
 * 4. Only override in analyticsConfig.ts if auto-generated name is wrong
 */

export const ROOT_NAVIGATOR_ROUTES = {
  AUTH_STACK: "AuthStack",
  MAIN_TAB_STACK: "MainTabStack",
  SETTINGS_STACK: "SettingsStack",
  BUY_XLM_STACK: "BuyXLMStack",
  SEND_PAYMENT_STACK: "SendPaymentStack",
  SWAP_STACK: "SwapStack",
  EARN_STACK: "EarnStack",
  MANAGE_TOKENS_STACK: "ManageAssetsStack",
  MANAGE_WALLETS_STACK: "ManageWalletsStack",
  // This screen can be called on both stacks.
  LOCK_SCREEN: "LockScreen",
  SCAN_QR_CODE_SCREEN: "ScanQRCodeScreen",
  SCAN_RECEIVE_SCREEN: "ScanReceiveScreen",
  TOKEN_DETAILS_SCREEN: "TokenDetailsScreen",
  COLLECTIBLE_DETAILS_SCREEN: "CollectibleDetailsScreen",
  ADD_COLLECTIBLE_SCREEN: "AddCollectibleScreen",
  ETHENA_LAUNCH_SCREEN: "EthenaLaunchScreen",
  // Home's Positions tab: a pool's position, and one supplied token's in it.
  POOL_POSITION_SCREEN: "PoolPositionScreen",
  TOKEN_POSITION_SCREEN: "TokenPositionScreen",
} as const;

export const AUTH_STACK_ROUTES = {
  WELCOME_SCREEN: "WelcomeScreen",
  CHOOSE_PASSWORD_SCREEN: "ChoosePasswordScreen",
  RECOVERY_PHRASE_SCREEN: "RecoveryPhraseScreen",
  IMPORT_WALLET_SCREEN: "ImportWalletScreen",
  BIOMETRICS_ENABLE_SCREEN: "BiometricsOnboardingScreen",

  // This screen can be called on both stacks.
  LOCK_SCREEN: "LockScreen",
} as const;

export const MAIN_TAB_ROUTES = {
  TAB_HISTORY: "History",
  TAB_HOME: "Home",
  TAB_DISCOVERY: "Discovery",
} as const;

export const MANAGE_TOKENS_ROUTES = {
  ADD_TOKEN_SCREEN: "AddAssetScreen",
} as const;

export const SETTINGS_ROUTES = {
  SETTINGS_SCREEN: "SettingsScreen",
  PREFERENCES_SCREEN: "PreferencesScreen",
  CHANGE_NETWORK_SCREEN: "ChangeNetworkScreen",
  NETWORK_SETTINGS_SCREEN: "NetworkSettingsScreen",
  SHARE_FEEDBACK_SCREEN: "ShareFeedbackScreen",
  ABOUT_SCREEN: "AboutScreen",
  SECURITY_SCREEN: "SecurityScreen",
  SHOW_RECOVERY_PHRASE_SCREEN: "ShowRecoveryPhraseScreen",
  YOUR_RECOVERY_PHRASE_SCREEN: "YourRecoveryPhraseScreen",
  BIOMETRICS_SETTINGS_SCREEN: "BiometricsSettingsScreen",
  AUTO_LOCK_TIMER_SCREEN: "AutoLockTimerScreen",
  ACCOUNTS_RECOVERY_SCREEN: "AccountsRecoveryScreen",
  EDIT_ACCOUNT_SCREEN: "EditAccountScreen",
  REVEAL_SECRET_SCREEN: "RevealSecretScreen",
} as const;

export const MANAGE_WALLETS_ROUTES = {
  ADD_ANOTHER_WALLET_SCREEN: "AddAnotherWalletScreen",
  CREATE_WALLET_SCREEN: "CreateWalletScreen",
  BACKUP_RECOVERY_PHRASE_SCREEN: "BackupRecoveryPhraseScreen",
  VERIFY_PASSWORD_SCREEN: "VerifyPasswordScreen",
  IMPORT_SECRET_KEY_SCREEN: "ImportSecretKeyScreen",
  IMPORT_RECOVERY_PHRASE_SCREEN: "ImportRecoveryPhraseScreen",
} as const;

export const ADD_FUNDS_ROUTES = {
  ADD_FUNDS_SCREEN: "BuyXLMScreen", // mismatching name, unchanged on purpose due to analytics
} as const;

export const SEND_PAYMENT_ROUTES = {
  SEND_COLLECTIBLE_REVIEW: "SendCollectibleReview",
  SEND_SEARCH_CONTACTS_SCREEN: "SendSearchContactsScreen",
  TRANSACTION_TOKEN_SCREEN: "TransactionTokenScreen",
  TRANSACTION_AMOUNT_SCREEN: "TransactionAmountScreen",
} as const;

export const SWAP_ROUTES = {
  SWAP_SCREEN: "SwapScreen",
  SWAP_AMOUNT_SCREEN: "SwapAmountScreen",
} as const;

export const EARN_ROUTES = {
  EARN_TOKEN_PICKER_SCREEN: "EarnTokenPickerScreen",
  EARN_AMOUNT_SCREEN: "EarnAmountScreen",
  EARN_WITHDRAW_AMOUNT_SCREEN: "EarnWithdrawAmountScreen",
} as const;

/**
 * ALL_ROUTE_OBJECTS - Centralized export for analytics
 *
 * This array contains all route objects and is used by analyticsConfig.ts
 * to automatically generate route-to-analytics mappings.
 * 🔧 MAINTENANCE:
 * - Add new route objects here when creating new stacks
 * - Analytics will automatically pick up new routes
 * - No need to manually update analyticsConfig.ts unless you want to override the auto-generated name
 */
export const ALL_ROUTES_OBJECT = [
  ROOT_NAVIGATOR_ROUTES,
  AUTH_STACK_ROUTES,
  MAIN_TAB_ROUTES,
  MANAGE_TOKENS_ROUTES,
  SETTINGS_ROUTES,
  MANAGE_WALLETS_ROUTES,
  ADD_FUNDS_ROUTES,
  SEND_PAYMENT_ROUTES,
  SWAP_ROUTES,
  EARN_ROUTES,
] as const;

export type RootStackParamList = {
  [ROOT_NAVIGATOR_ROUTES.AUTH_STACK]: undefined;
  [ROOT_NAVIGATOR_ROUTES.MAIN_TAB_STACK]:
    | NavigatorScreenParams<MainTabStackParamList>
    | undefined;
  [ROOT_NAVIGATOR_ROUTES.MANAGE_TOKENS_STACK]: NavigatorScreenParams<ManageTokensStackParamList>;
  [ROOT_NAVIGATOR_ROUTES.MANAGE_WALLETS_STACK]: undefined;
  [ROOT_NAVIGATOR_ROUTES.LOCK_SCREEN]:
    | {
        autoFocus?: boolean;
      }
    | undefined;
  [ROOT_NAVIGATOR_ROUTES.SETTINGS_STACK]: undefined;
  [ROOT_NAVIGATOR_ROUTES.SCAN_QR_CODE_SCREEN]: {
    source?: QRCodeSource;
    transition?: ScreenTransition;
  };
  [ROOT_NAVIGATOR_ROUTES.SCAN_RECEIVE_SCREEN]: {
    initialTab?: ScanReceiveTab;
  };
  [ROOT_NAVIGATOR_ROUTES.BUY_XLM_STACK]: NavigatorScreenParams<AddFundsStackParamList>;
  [ROOT_NAVIGATOR_ROUTES.SEND_PAYMENT_STACK]: NavigatorScreenParams<SendPaymentStackParamList>;
  [ROOT_NAVIGATOR_ROUTES.SWAP_STACK]: NavigatorScreenParams<SwapStackParamList>;
  [ROOT_NAVIGATOR_ROUTES.EARN_STACK]: NavigatorScreenParams<EarnStackParamList>;
  [ROOT_NAVIGATOR_ROUTES.TOKEN_DETAILS_SCREEN]: {
    tokenId: string;
    tokenSymbol: string;
    record?: FormattedSearchTokenRecord;
    source?: TokenChartSource;
    /** Which picker section the row came from; tags the Swap To pick. */
    swapSelectionSource?: SwapSelectionSource;
    /** Which swap side the picker fills; "source" shows Swap from instead of Swap To. */
    swapSelectionType?: SWAP_SELECTION_TYPES;
  };
  [ROOT_NAVIGATOR_ROUTES.COLLECTIBLE_DETAILS_SCREEN]: {
    collectionAddress: string;
    tokenId: string;
  };
  [ROOT_NAVIGATOR_ROUTES.ADD_COLLECTIBLE_SCREEN]: undefined;
  [ROOT_NAVIGATOR_ROUTES.ETHENA_LAUNCH_SCREEN]: {
    source: EthenaLaunchPromoSource;
  };
  [ROOT_NAVIGATOR_ROUTES.POOL_POSITION_SCREEN]: {
    /** The pool's contract. */
    poolId: string;
  };
  [ROOT_NAVIGATOR_ROUTES.TOKEN_POSITION_SCREEN]: {
    poolId: string;
    /** The supplied token's contract. */
    assetId: string;
    /** For the title, before the positions resolve the row. */
    tokenCode: string;
  };
};

export type AuthStackParamList = {
  [AUTH_STACK_ROUTES.WELCOME_SCREEN]: undefined;
  [AUTH_STACK_ROUTES.CHOOSE_PASSWORD_SCREEN]: {
    isImporting?: boolean;
  };
  [AUTH_STACK_ROUTES.RECOVERY_PHRASE_SCREEN]: undefined;
  [AUTH_STACK_ROUTES.IMPORT_WALLET_SCREEN]: undefined;
  [AUTH_STACK_ROUTES.BIOMETRICS_ENABLE_SCREEN]: {
    source: BiometricsSource;
  };
  [AUTH_STACK_ROUTES.LOCK_SCREEN]: undefined;
};

export type MainTabStackParamList = {
  [MAIN_TAB_ROUTES.TAB_HISTORY]: undefined;
  [MAIN_TAB_ROUTES.TAB_HOME]: undefined;
  [MAIN_TAB_ROUTES.TAB_DISCOVERY]: undefined;
};

export type ManageTokensStackParamList = {
  [MANAGE_TOKENS_ROUTES.ADD_TOKEN_SCREEN]: undefined;
};

/**
 * What the reveal screen shows: one account's secret key (`accountId` is
 * `Account.id`), or a recovery phrase (`sourceId` names the phrase source;
 * without one, the wallet's default phrase).
 */
export type RevealSecretParams =
  | { kind: "secretKey"; accountId: string }
  | { kind: "recoveryPhrase"; sourceId?: string };

export type SettingsStackParamList = {
  [SETTINGS_ROUTES.SETTINGS_SCREEN]: undefined;
  [SETTINGS_ROUTES.PREFERENCES_SCREEN]: undefined;
  [SETTINGS_ROUTES.CHANGE_NETWORK_SCREEN]: undefined;
  [SETTINGS_ROUTES.NETWORK_SETTINGS_SCREEN]: {
    selectedNetwork: NETWORKS;
  };
  [SETTINGS_ROUTES.SHARE_FEEDBACK_SCREEN]: undefined;
  [SETTINGS_ROUTES.ABOUT_SCREEN]: undefined;
  [SETTINGS_ROUTES.SECURITY_SCREEN]: undefined;
  [SETTINGS_ROUTES.SHOW_RECOVERY_PHRASE_SCREEN]: undefined;
  [SETTINGS_ROUTES.YOUR_RECOVERY_PHRASE_SCREEN]: undefined;
  [SETTINGS_ROUTES.BIOMETRICS_SETTINGS_SCREEN]: undefined;
  [SETTINGS_ROUTES.AUTO_LOCK_TIMER_SCREEN]: undefined;
  [SETTINGS_ROUTES.ACCOUNTS_RECOVERY_SCREEN]: undefined;
  [SETTINGS_ROUTES.EDIT_ACCOUNT_SCREEN]: {
    /** `Account.id`, the keystore id: accounts are keyed by id (see helpers/findAccount). */
    accountId: string;
  };
  [SETTINGS_ROUTES.REVEAL_SECRET_SCREEN]: RevealSecretParams;
};

/**
 * What the password step creates once it's confirmed: an account under an
 * existing phrase, the first account of the phrase the backup step showed,
 * or the accounts of a phrase the user typed. A phrase itself never travels
 * in params; the auth store holds it.
 */
export type CreateWalletTarget =
  | { kind: "existingPhrase"; sourceId: string; accountName: string }
  | { kind: "newPhrase"; pendingPhraseId: string; accountName: string }
  | { kind: "importPhrase"; pendingPhraseId: string };

export type ManageWalletsStackParamList = {
  [MANAGE_WALLETS_ROUTES.ADD_ANOTHER_WALLET_SCREEN]: undefined;
  [MANAGE_WALLETS_ROUTES.CREATE_WALLET_SCREEN]: undefined;
  [MANAGE_WALLETS_ROUTES.BACKUP_RECOVERY_PHRASE_SCREEN]: {
    /** Names the held phrase's generation; the phrase itself stays out of params. */
    pendingPhraseId: string;
    accountName: string;
  };
  [MANAGE_WALLETS_ROUTES.VERIFY_PASSWORD_SCREEN]: CreateWalletTarget;
  [MANAGE_WALLETS_ROUTES.IMPORT_SECRET_KEY_SCREEN]: undefined;
  [MANAGE_WALLETS_ROUTES.IMPORT_RECOVERY_PHRASE_SCREEN]: undefined;
};

export type AddFundsStackParamList = {
  [ADD_FUNDS_ROUTES.ADD_FUNDS_SCREEN]: {
    isUnfunded: boolean;
    /** The token Coinbase opens on, when the caller knows what's needed. */
    token?: string;
  };
  [ROOT_NAVIGATOR_ROUTES.SCAN_RECEIVE_SCREEN]: {
    initialTab?: ScanReceiveTab;
  };
};

export type SendPaymentStackParamList = {
  [SEND_PAYMENT_ROUTES.SEND_SEARCH_CONTACTS_SCREEN]:
    | {
        dismissToPreviousScreen?: boolean;
        transition?: ScreenTransition;
      }
    | undefined;
  [SEND_PAYMENT_ROUTES.SEND_COLLECTIBLE_REVIEW]: {
    tokenId: string;
    collectionAddress: string;
    dismissToPreviousScreen?: boolean;
    transition?: ScreenTransition;
  };
  [SEND_PAYMENT_ROUTES.TRANSACTION_TOKEN_SCREEN]:
    | {
        dismissToPreviousScreen?: boolean;
        transition?: ScreenTransition;
      }
    | undefined;
  [SEND_PAYMENT_ROUTES.TRANSACTION_AMOUNT_SCREEN]: {
    tokenId: string;
    recipientAddress?: string;
    recipientName?: string;
    transition?: ScreenTransition;
  };
};

export type SwapStackParamList = {
  [SWAP_ROUTES.SWAP_SCREEN]: {
    selectionType: SWAP_SELECTION_TYPES;
  };
  [SWAP_ROUTES.SWAP_AMOUNT_SCREEN]: {
    tokenId: string;
    tokenSymbol: string;
    /**
     * Analytics entry tag: set to "token_details" when the swap flow is
     * entered from TokenDetailsScreen so swap.completed carries
     * `source: "token_details"` (design §7.5). Absent for other entries.
     */
    source?: "token_details";
  };
};

export type EarnStackParamList = {
  [EARN_ROUTES.EARN_TOKEN_PICKER_SCREEN]: undefined;
  [EARN_ROUTES.EARN_AMOUNT_SCREEN]: {
    /** The reserve's asset contract address. */
    assetId: string;
    tokenCode: string;
  };
  [EARN_ROUTES.EARN_WITHDRAW_AMOUNT_SCREEN]: {
    /** The pool the position is in. */
    poolId: string;
    /** The supplied token's contract address. */
    assetId: string;
    tokenCode: string;
  };
};
