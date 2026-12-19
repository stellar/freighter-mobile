import { NavigationContainerRef } from "@react-navigation/native";
import {
  encode as base64Encode,
  decode as base64Decode,
} from "@stablelib/base64";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import {
  Key,
  KeyType,
  ScryptEncrypter,
} from "@stellar/typescript-wallet-sdk-km";
import { AnalyticsEvent } from "config/analyticsConfig";
import {
  ACCOUNTS_TO_VERIFY_ON_EXISTING_MNEMONIC_PHRASE,
  AUTO_LOCK_TIMER_MS,
  BIOMETRIC_STORAGE_KEYS,
  DEFAULT_AUTO_LOCK_TIMER,
  FACE_ID_BIOMETRY_TYPES,
  FINGERPRINT_BIOMETRY_TYPES,
  HASH_KEY_EXPIRATION_MS,
  LoginType,
  NETWORKS,
  SENSITIVE_STORAGE_KEYS,
  STORAGE_KEYS,
} from "config/constants";
import { logger } from "config/logger";
import { ROOT_NAVIGATOR_ROUTES, RootStackParamList } from "config/routes";
import {
  Account,
  AUTH_STATUS,
  AuthStatus,
  HashKey,
  KeyPair,
  TemporaryStore,
} from "config/types";
import { useAccountsFiatTotalsStore } from "ducks/accountsFiatTotals";
import { useBalancesStore } from "ducks/balances";
import { useBrowserTabsStore } from "ducks/browserTabs";
import { useCollectiblesStore } from "ducks/collectibles";
import { useHistoryStore } from "ducks/history";
import { TabType, useHomeTabsStore } from "ducks/homeTabs";
import { usePositionsStore } from "ducks/positions";
import { usePreferencesStore } from "ducks/preferences";
import { usePricesStore } from "ducks/prices";
import { useRecentProtocolsStore } from "ducks/recentProtocols";
import { useWalletKitStore } from "ducks/walletKit";
import { clearAllWebViewData } from "helpers/browser";
import {
  deriveKeyFromPassword,
  generateSalt,
  decryptDataWithDerivedKey,
  encryptDataWithDerivedKey,
} from "helpers/encryptPassword";
import { markEthenaLaunchPromoSeen } from "helpers/ethenaLaunchPromo";
import { createKeyManager } from "helpers/keyManager/keyManager";
import { markRebrandAnnouncementSeen } from "helpers/rebrandAnnouncement";
import { clearScreenshotDek } from "helpers/screenshotCrypto";
import { scrubStrKeys } from "helpers/stellarStrKey";
import { clearWalletKitStorage } from "helpers/walletKitUtil";
import { t } from "i18next";
import { AppState, Keyboard } from "react-native";
import ReactNativeBiometrics from "react-native-biometrics";
import * as Keychain from "react-native-keychain";
import { analytics } from "services/analytics";
import { clearAuthKeypairCache } from "services/auth/authKeypairCache";
import {
  clearBackgroundedAt,
  getAutoLockTimer,
  getBackgroundedAt,
  isHashKeyExpired,
  persistAutoLockTimer,
  refreshHashKeyExpiration,
} from "services/autoLock";
import { getAccount } from "services/stellar";
import {
  clearNonSensitiveData,
  clearTemporaryData,
  getHashKey,
  getHashKeyGeneration,
  setHashKey,
} from "services/storage/helpers";
import {
  biometricDataStorage,
  dataStorage,
  secureDataStorage,
} from "services/storage/storageFactory";
import StellarHDWallet from "stellar-hd-wallet";
import { create } from "zustand";

/**
 * Helper function to determine the biometric login type based on biometry type
 *
 * This function maps the device's supported biometry type to the corresponding
 * LoginType enum value. It handles Face ID, Touch ID, fingerprint, and other
 * biometric authentication methods supported by the device.
 *
 * @param {Keychain.BIOMETRY_TYPE | null} biometryType - The biometry type supported by the device
 * @returns {LoginType} The corresponding login type (FACE, FINGERPRINT, or PASSWORD)
 *
 * @example
 * const loginType = getLoginType(Keychain.BIOMETRY_TYPE.FACE_ID);
 * // Returns LoginType.FACE
 *
 * @example
 * const loginType = getLoginType(Keychain.BIOMETRY_TYPE.FINGERPRINT);
 * // Returns LoginType.FINGERPRINT
 *
 * @example
 * const loginType = getLoginType(null);
 * // Returns LoginType.PASSWORD
 */
export const getLoginType = (
  biometryType: Keychain.BIOMETRY_TYPE | null,
): LoginType => {
  if (!biometryType) {
    return LoginType.PASSWORD;
  }
  if (FACE_ID_BIOMETRY_TYPES.includes(biometryType)) {
    return LoginType.FACE;
  }
  if (FINGERPRINT_BIOMETRY_TYPES.includes(biometryType)) {
    return LoginType.FINGERPRINT;
  }
  return LoginType.PASSWORD;
};

/**
 * Parameters for signUp function
 *
 * @interface SignUpParams
 * @property {string} mnemonicPhrase - The mnemonic phrase for the wallet
 * @property {string} password - User's password for encrypting the wallet
 */
interface SignUpParams {
  mnemonicPhrase: string;
  password: string;
}

/**
 * Parameters for login function
 *
 * @interface SignInParams
 * @property {string} password - User's password for authentication
 */
interface SignInParams {
  password: string;
}

/**
 * Parameters for importWallet function
 *
 * @interface ImportWalletParams
 * @property {string} mnemonicPhrase - The mnemonic phrase to import
 * @property {string} password - User's password for encrypting the imported wallet
 */
interface ImportWalletParams {
  mnemonicPhrase: string;
  password: string;
}

/**
 * Parameters for storeAccount function
 *
 * @interface StoreAccountParams
 * @property {string} mnemonicPhrase - The mnemonic phrase for the wallet
 * @property {string} password - User's password for encrypting the wallet
 * @property {KeyPair} keyPair - The public and private key pair
 * @property {boolean} [importedFromSecretKey] - Whether the account was imported from an external secret key (optional)
 * @property {boolean} [shouldRefreshHashKey] - Whether to refresh the hash key (optional)
 * @property {boolean} [shouldSetActiveAccount] - Whether to set this account as active (optional)
 * @property {number} [accountNumber] - The account number for derivation (optional)
 */
interface StoreAccountParams {
  mnemonicPhrase: string;
  password: string;
  keyPair: KeyPair;
  importedFromSecretKey?: boolean;
  shouldRefreshHashKey?: boolean;
  shouldSetActiveAccount?: boolean;
  accountNumber?: number;
}

/**
 * Active account information
 *
 * Contains the active account's public and private keys, name, ID, and subentry count
 *
 * @interface ActiveAccount
 * @property {string} publicKey - The account's public key
 * @property {string} privateKey - The account's private key
 * @property {string} accountName - The account's display name
 * @property {string} id - The account's unique identifier
 * @property {number} subentryCount - The number of subentries (trustlines, offers, data entries)
 */
export interface ActiveAccount {
  publicKey: string;
  privateKey: string;
  accountName: string;
  id: string;
  subentryCount: number;
}

/**
 * Authentication State Interface
 *
 * Defines the structure of the authentication state store using Zustand.
 * This store manages user authentication status, active account information,
 * and navigation state.
 *
 * @interface AuthState
 * @property {NETWORKS | null} network - The current blockchain network
 * @property {boolean} isLoading - Indicates if auth-related operations are in progress
 * @property {string | null} error - Error message if auth operation failed, null otherwise
 * @property {AuthStatus} authStatus - Current authentication status (NOT_AUTHENTICATED, HASH_KEY_EXPIRED, AUTHENTICATED)
 * @property {ActiveAccount | null} account - Currently active account information
 * @property {boolean} isLoadingAccount - Indicates if account data is being loaded
 * @property {string | null} accountError - Error message if account operations failed, null otherwise
 * @property {NavigationContainerRef<RootStackParamList> | null} navigationRef - Reference to the navigation container
 */
interface AuthState {
  network: NETWORKS;
  isLoading: boolean;
  isCreatingAccount: boolean;
  isRenamingAccount: boolean;
  isLoadingAllAccounts: boolean;
  isSwitchingAccount: boolean;
  error: string | null;
  authStatus: AuthStatus;
  // True when the wallet was soft-locked in-process (auto-lock timer): the
  // navigation tree stays mounted under a lock overlay so the user resumes
  // exactly where they were after unlocking.
  isSoftLocked: boolean;
  // True when the lock happened while the user was actively present in the
  // app — a foreground-idle timeout or a manual lock/logout. The lock screen
  // uses this to suppress the biometric auto-prompt: an unprompted Face ID is
  // jarring when the user just locked it themselves or stepped away. The
  // prompt still fires on cold start and on return from the background.
  suppressBiometricAutoPrompt: boolean;
  // True while logout(true) wipes the wallet. The wipe moves the app to
  // onboarding (NOT_AUTHENTICATED) first and clears the old wallet's account
  // list, temporary store and LOCKED marker afterwards. An auth status read in
  // between would find that wallet locked and send the app back to the lock
  // screen, so getAuthStatus keeps NOT_AUTHENTICATED until the wipe ends.
  // Welcome holds Create and Import meanwhile: a wallet set up before the
  // wipe ends would be erased by the rest of it.
  isWalletWipeInProgress: boolean;
  allAccounts: Account[];

  // Active account state
  account: ActiveAccount | null;
  isLoadingAccount: boolean;
  accountError: string | null;
  navigationRef: NavigationContainerRef<RootStackParamList> | null;

  // Biometric authentication state
  signInMethod: LoginType;
}

/**
 * Parameters for renameAccount function
 *
 * @interface RenameAccountParams
 * @property {string} accountName - The new name for the account
 * @property {string} publicKey - The public key of the account to rename
 */
interface RenameAccountParams {
  accountName: string;
  publicKey: string;
}

/**
 * Parameters for deriveKeypair function
 *
 * @interface DeriveKeypairParams
 * @property {string} mnemonicPhrase - The mnemonic phrase for the wallet
 * @property {number} [index] - The index of the keypair to derive
 */
interface DeriveKeypairParams {
  mnemonicPhrase: string;
  index?: number;
}

/**
 * Parameters for importSecretKey function
 *
 * @interface ImportSecretKeyParams
 * @property {string} secretKey - The secret key to import
 * @property {string} password - User's password for encrypting the imported secret key
 */
interface ImportSecretKeyParams {
  secretKey: string;
  password: string;
}

/**
 * Authentication Actions Interface
 *
 * Defines the actions available in the authentication store.
 * These actions allow users to sign up, sign in, log out, import wallets,
 * and manage their active account.
 *
 * @interface AuthActions
 * @property {Function} logout - Logs out the user and clears stored data (both sensitive and non-sensitive)
 * @property {Function} signUp - Signs up a new user with the provided credentials
 * @property {Function} signIn - Signs in a user with the provided password
 * @property {Function} importWallet - Imports a wallet with the provided seed phrase and password
 * @property {Function} importSecretKey - Imports a secret key and adds it to the accounts list
 * @property {Function} getAuthStatus - Gets the current authentication status
 * @property {Function} fetchActiveAccount - Fetches the currently active account
 * @property {Function} refreshActiveAccount - Refreshes the active account data
 * @property {Function} setNavigationRef - Sets the navigation reference for navigation actions
 * @property {Function} navigateToLockScreen - Navigates to the lock screen
 * @property {Function} createAccount - Creates a new account
 * @property {Function} getKeyFromKeyManager - Gets the key from the key manager
 * @property {Function} devResetAppAuth - Resets the app auth state to the initial state
 */
interface AuthActions {
  logout: (shouldWipeAllData?: boolean) => void;
  softLock: (options?: { suppressBiometricPrompt?: boolean }) => Promise<void>;
  signUp: (params: SignUpParams) => Promise<boolean>;
  signIn: (params: SignInParams) => Promise<void>;
  importWallet: (params: ImportWalletParams) => Promise<boolean>;
  verifyMnemonicPhrase: (mnemonicPhrase: string) => boolean;
  importSecretKey: (params: ImportSecretKeyParams) => Promise<void>;
  getAuthStatus: () => Promise<AuthStatus>;
  renameAccount: (params: RenameAccountParams) => Promise<void>;
  getAllAccounts: () => Promise<void>;
  createAccount: (password: string) => Promise<void>;
  selectAccount: (publicKey: string) => Promise<void>;
  selectNetwork: (network: NETWORKS) => Promise<void>;
  initializeNetwork: () => Promise<void>;

  enableBiometrics: <T>(
    callback: (biometricPassword?: string) => Promise<T>,
  ) => Promise<T>;
  verifyActionWithBiometrics: <T, P extends unknown[]>(
    callback: (password?: string, ...args: P) => Promise<T>,
    ...args: P
  ) => Promise<T>;
  // Active account actions
  fetchActiveAccount: () => Promise<ActiveAccount | null>;
  refreshActiveAccount: () => Promise<ActiveAccount | null>;
  setNavigationRef: (ref: NavigationContainerRef<RootStackParamList>) => void;
  navigateToLockScreen: () => void;
  verifyBiometrics: () => Promise<boolean>;
  storeBiometricPassword: (password: string) => Promise<void>;
  initBiometricPassword: () => Promise<boolean>;
  getKeyFromKeyManager: (
    password: string,
    activeAccountId?: string | null,
  ) => Promise<Key>;

  clearError: () => void;
  clearAccountError: () => void;
  devResetAppAuth: () => void;
  setAuthStatus: (authStatus: AuthStatus) => void;

  // Biometric authentication actions
  setSignInMethod: (method: LoginType) => void;
}

/**
 * Authentication Store Type
 *
 * Combines the authentication state and actions into a single type
 * for the Zustand store.
 *
 * @type {AuthState & AuthActions}
 */
type AuthStore = AuthState & AuthActions;

// Initial state. We omit the network because we don't want to override its state
// whenever the ...initialState is used.
const initialState: Omit<AuthState, "network"> = {
  isLoading: false,
  isCreatingAccount: false,
  isRenamingAccount: false,
  isLoadingAllAccounts: false,
  isSwitchingAccount: false,
  error: null,
  authStatus: AUTH_STATUS.NOT_AUTHENTICATED,
  isSoftLocked: false,
  suppressBiometricAutoPrompt: false,
  isWalletWipeInProgress: false,
  allAccounts: [],
  // Active account initial state
  account: null,
  isLoadingAccount: false,
  accountError: null,
  navigationRef: null,
  // Biometric authentication initial state
  signInMethod: LoginType.PASSWORD,
};

/**
 * Module-level cache for the scrypt-derived symmetric encryption key (32 bytes).
 *
 * Not in the Zustand store because:
 *  - Uint8Array is not serializable (breaks devtools / persist middleware).
 *  - Updating it would notify all store subscribers and trigger re-renders.
 *  - It is an encryption implementation detail, not UI state.
 *
 * Kept through LOCKED state so unlock only needs one scrypt (password verify);
 * cleared only when a new hash key is generated (new session / wipe).
 */
let derivedKeyCache: Uint8Array | null = null;

/**
 * Set the symmetric encryption key both in memory and in SecureStorage so it
 * survives process restarts (e.g. cold app-open from LOCKED state).
 */
const setDerivedKeyCache = async (key: Uint8Array): Promise<void> => {
  derivedKeyCache = key;
  try {
    await secureDataStorage.setItem(
      SENSITIVE_STORAGE_KEYS.DERIVED_KEY,
      base64Encode(key),
    );
  } catch (e) {
    // Non-fatal: next cold open will derive the key once via the slow path.
    logger.debug("setDerivedKeyCache", "Failed to persist derived key", e);
  }
};

const clearDerivedKeyCache = (): void => {
  derivedKeyCache = null;
  // Best-effort removal from SecureStorage. Fire-and-forget: the in-memory null
  // is the authoritative security boundary; the persisted key is only an
  // optimisation and is derivable from HashKey anyway.
  secureDataStorage
    .remove(SENSITIVE_STORAGE_KEYS.DERIVED_KEY)
    .catch((e) =>
      logger.debug("clearDerivedKeyCache", "Failed to remove derived key", e),
    );
};

/**
 * Initialize the store by loading the active network from storage
 */
const loadPersistedNetwork = async (
  setState: (state: Partial<AuthState>) => void,
) => {
  try {
    const activeNetwork = await dataStorage.getItem(
      STORAGE_KEYS.ACTIVE_NETWORK,
    );

    if (activeNetwork) {
      setState({ network: activeNetwork as NETWORKS });
    }
  } catch (error) {
    logger.error(
      "loadPersistedNetwork",
      "Failed to load persisted network",
      error,
    );
  }
};

/**
 * Key manager instance for handling cryptographic operations
 * We're using mainnet as the default, but the same key manager can be used for testnet as well
 */
const keyManager = createKeyManager(Networks.PUBLIC);

/**
 * Gets all accounts from the account list
 *
 * @returns {Promise<Account[]>} The list of accounts
 */
const getAllAccounts = async (): Promise<Account[]> => {
  const accountListRaw = await dataStorage.getItem(STORAGE_KEYS.ACCOUNT_LIST);
  if (!accountListRaw) {
    return [];
  }

  return JSON.parse(accountListRaw) as Account[];
};

/**
 * Clears a stale persisted soft-lock marker, best-effort.
 *
 * Only for `getAuthStatus`'s expiry paths, which have already decided the
 * session is over and are just tidying up after themselves. That cleanup must
 * not be able to change the decision: an error escaping to `getAuthStatus`'s
 * outer catch downgrades a known HASH_KEY_EXPIRED session to
 * NOT_AUTHENTICATED, which routes an account-bearing wallet to the onboarding
 * auth stack instead of the lock screen that collects the required password
 * re-auth. The marker is an optimisation; the returned status is the security
 * decision.
 *
 * `secureDataStorage.remove` swallows its own keychain errors today, so this is
 * defense in depth rather than a live fix. Deliberately NOT used for signIn's
 * marker clear: there the removal is part of establishing the new session, not
 * cleanup after a decision, so a failure genuinely means the persisted state
 * disagrees with the session and should surface.
 */
const clearPersistedAuthStatus = async (): Promise<void> => {
  try {
    await secureDataStorage.remove(SENSITIVE_STORAGE_KEYS.AUTH_STATUS);
  } catch (error) {
    logger.error(
      "clearPersistedAuthStatus",
      "Failed to clear stale persisted auth status",
      error,
    );
  }
};

/**
 * Validates the authentication status of the user
 *
 * Checks if accounts exist, if hash key is valid, and if temporary store exists
 * to determine the current authentication status.
 *
 * @returns {Promise<AuthStatus>} The current authentication status
 */
const getAuthStatus = async (): Promise<AuthStatus> => {
  try {
    // Check if any accounts exist at all
    const hasAccount = (await getAllAccounts()).length > 0;

    // Captured before the load so the re-anchor below can tell whether a
    // wipe or credential-verified re-key began at any point after it.
    const hashKeyGenerationAtLoad = getHashKeyGeneration();
    const [hashKey, temporaryStore] = await Promise.all([
      getHashKey(),
      secureDataStorage.getItem(SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE),
    ]);

    // If there are no accounts at all, always return NOT_AUTHENTICATED
    if (!hasAccount) {
      return AUTH_STATUS.NOT_AUTHENTICATED;
    }

    // If we have accounts but no hash key AND no temp store, return HASH_KEY_EXPIRED
    // This happens after logout but with accounts still in the system
    if (hasAccount && !hashKey && !temporaryStore) {
      return AUTH_STATUS.HASH_KEY_EXPIRED;
    }

    // Read from SECURE storage (encrypted) to prevent tampering.
    // Hard expiry outranks a persisted soft lock (#924). Under sign-in
    // anchoring (#905) the key routinely expired while sitting on the lock
    // screen, so LOCKED deliberately won to keep the fast unlock reachable;
    // with the TTL re-anchored on activity, an expired key here means a full
    // backstop window (72h) of no use — exactly the genuine-idle case that
    // must force the full password re-auth instead of the fast path. The
    // marker is deliberately left in place: expiry is judged by the device
    // clock, and the marker is the only clock-independent lock state, so
    // clearing it would let a clock change (forward past expiresAt, or back
    // before generatedAt) followed by a restore resolve AUTHENTICATED with no
    // password. The store's signIn wrapper clears it once the password is
    // verified (the duck-level signIn below does not touch it).
    const persistedAuthStatus = await secureDataStorage.getItem(
      SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
    );
    if (persistedAuthStatus === AUTH_STATUS.LOCKED) {
      if (hashKey && isHashKeyExpired(hashKey)) {
        return AUTH_STATUS.HASH_KEY_EXPIRED;
      }
      if (temporaryStore) {
        return AUTH_STATUS.LOCKED;
      }
      // Temp store missing: LOCKED state is invalid, treat as expired
      await clearPersistedAuthStatus();
      return AUTH_STATUS.HASH_KEY_EXPIRED;
    }

    // Hard expiry wins over the soft timer lock: checked before the timer so a
    // session backgrounded past the hash-key TTL forces a full re-auth instead
    // of a fast-path LOCKED that would just refresh the expired key.
    if (hashKey && isHashKeyExpired(hashKey)) {
      return AUTH_STATUS.HASH_KEY_EXPIRED;
    }

    // Auto-lock timer: useAuthCheck records a timestamp on background; on
    // return (warm or cold start), elapsed >= the selected duration soft-locks
    // via the fast unlock path. Uses wall-clock time, so a clock rollback can
    // dodge it — the hash-key expiry above still bounds the session.
    const backgroundedAt = await getBackgroundedAt();
    // Explicit null check, not truthiness: a clock-rollback returns 0 (epoch)
    // to force a conservative lock, and 0 is falsey — `if (backgroundedAt)`
    // would skip it and leave the session AUTHENTICATED.
    if (backgroundedAt !== null) {
      const autoLockTimer = await getAutoLockTimer();
      const autoLockTimerMs = AUTO_LOCK_TIMER_MS[autoLockTimer];
      const elapsedInBackground = Date.now() - backgroundedAt;

      // Backgrounded past the selected duration: soft-lock via the fast
      // unlock path (all presets are positive durations, so no zero/null case
      // to exclude).
      if (elapsedInBackground >= autoLockTimerMs && temporaryStore) {
        // Persisting the marker is best-effort here: unlike `remove`,
        // `secureDataStorage.setItem` does throw on a keychain failure, and
        // letting that reach the outer catch would answer NOT_AUTHENTICATED
        // for a session we have just decided is LOCKED - sending an
        // account-bearing wallet to the onboarding stack instead of the lock
        // screen. That matters most on a cold start, where no in-memory lock
        // state exists yet to fall back on. On failure the backgrounded-at
        // timestamp is deliberately left intact (the clear is inside the try),
        // so the next check re-derives the same lock from elapsed time and the
        // wallet is never auto-unlockable.
        //
        // The store's softLock() takes the opposite line on the same write -
        // retry once, then rethrow - and both are right: softLock also serves
        // foreground-idle locks that have no backgrounded-at timestamp to
        // re-derive from, so there a lost write really can leave the wallet
        // unlocked on the next cold launch. It also sets the in-memory LOCKED
        // state before writing, so its throw surfaces the fault without
        // unlocking anything.
        try {
          await secureDataStorage.setItem(
            SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
            AUTH_STATUS.LOCKED,
          );
          await clearBackgroundedAt();
        } catch (error) {
          logger.error(
            "getAuthStatus",
            "Failed to persist soft-lock auth status",
            error,
          );
        }
        return AUTH_STATUS.LOCKED;
      }

      if (AppState.currentState === "active") {
        // Returned within the timer: consume the timestamp so the foreground
        // interval can't lock mid-use. (The hash-key TTL re-anchor happens
        // below, on the shared AUTHENTICATED path — not here — so it also
        // covers ticks where no backgrounded-at timestamp exists.)
        await clearBackgroundedAt();
      }
      // Still backgrounded (periodic background check): leave the timestamp
      // intact so the timer keeps counting from the original moment.
    }

    // Re-anchor the hash-key hard-expiry on use (#924): every authenticated
    // foreground auth check pushes the deadline out, so the backstop bounds
    // *inactivity* — HASH_KEY_EXPIRATION_MS with no foreground use — instead
    // of time since the last credential entry, and an actively-used wallet
    // never hard-expires (parity with the extension's session model). Gated
    // to the active app state so the periodic background check can't extend
    // the deadline of a pocketed device, and throttled inside the helper so
    // the 5s foreground tick doesn't hammer the keychain. This runs strictly
    // after the LOCKED / hard-expiry / clock-rollback checks above, so an
    // expired or rolled-back key can never be resurrected here — those still
    // require signIn's credential-verified re-stamp. An orphan key (present
    // with no temporary store, e.g. a partial wipe) is never re-anchored
    // either, so it still hard-expires and gets cleaned up rather than having
    // its deadline pushed out forever by each tick.
    if (hashKey && temporaryStore && AppState.currentState === "active") {
      try {
        await refreshHashKeyExpiration(hashKey, hashKeyGenerationAtLoad);
      } catch (error) {
        // The re-anchor is opportunistic: a failed keychain write must not
        // demote an authenticated session (the outer catch returns
        // NOT_AUTHENTICATED). Worst case the key keeps its old deadline and
        // hard-expires as it would have before the re-anchor existed.
        logger.error(
          "getAuthStatus",
          "Failed to refresh hash key expiration",
          error,
        );
      }
    }

    // All conditions for authentication are met
    return AUTH_STATUS.AUTHENTICATED;
  } catch (error) {
    logger.error("validateAuth", "Failed to validate auth", error);

    return AUTH_STATUS.NOT_AUTHENTICATED;
  }
};

/**
 * Decrypts and returns the temporary store data
 *
 * @param {HashKey} hashKey - The hash key object containing the key and salt
 * @param {string} temporaryStore - The encrypted temporary store data
 * @returns {Promise<TemporaryStore>} The decrypted temporary store
 * @throws {Error} If decryption fails (wrong key or corrupted data)
 */
const decryptTemporaryStore = async (
  hashKey: HashKey,
  temporaryStore: string,
): Promise<TemporaryStore> => {
  const { hashKey: hashKeyString, salt } = hashKey;

  // Fast path 1: reuse the in-memory key (within the same process).
  let derivedKey: Uint8Array;
  if (derivedKeyCache) {
    derivedKey = derivedKeyCache;
  } else {
    // Fast path 2: load from SecureStorage (survives process restarts).
    // DERIVED_KEY = scrypt(hashKey.hashKey, salt) is derivable from HashKey which is
    // already in SecureStorage, so this adds no new attack surface.
    const storedKey = await secureDataStorage.getItem(
      SENSITIVE_STORAGE_KEYS.DERIVED_KEY,
    );
    if (storedKey) {
      derivedKey = base64Decode(storedKey);
      derivedKeyCache = derivedKey; // warm in-memory cache; key is already in SecureStorage
    } else {
      // Slow path: full KDF (first login or after wipe).
      derivedKey = await deriveKeyFromPassword({
        password: hashKeyString,
        saltParam: salt,
      });
      await setDerivedKeyCache(derivedKey);
    }
  }

  // decryptDataWithDerivedKey throws on failure — no falsy return to check.
  return JSON.parse(
    decryptDataWithDerivedKey(temporaryStore, derivedKey),
  ) as TemporaryStore;
};

// Track repeated failures for monitoring
let getTemporaryStoreFailureCount = 0;
let lastFailureTimestamp = 0;
const FAILURE_RESET_WINDOW_MS = 60000; // 1 minute window
const SUSPICIOUS_FAILURE_THRESHOLD = 3; // Log warning after 3 failures

/**
 * Retrieves data from the temporary store
 *
 * Gets the hash key, retrieves the encrypted temporary store,
 * and decrypts it to access the data.
 *
 * @param {AuthStatus} authStatus - Current auth status to validate before decryption
 * @returns {Promise<TemporaryStore | null>} The decrypted temporary store or null if retrieval failed
 */
const getTemporaryStore = async (
  authStatus: AuthStatus,
): Promise<TemporaryStore | null> => {
  try {
    // Security check: Only allow decryption if user can actually access the data
    // Allow access if:
    // 1. Authenticated (normal case)
    // 2. LOCKED (preserved session that can be unlocked)
    // Deny access if:
    // 1. HASH_KEY_EXPIRED (session expired, needs re-auth)
    // 2. NOT_AUTHENTICATED (no accounts)
    if (
      authStatus === AUTH_STATUS.HASH_KEY_EXPIRED ||
      authStatus === AUTH_STATUS.NOT_AUTHENTICATED
    ) {
      logger.warn(
        "[getTemporaryStore]",
        "Security violation attempt",
        `Attempted to access temporary store in ${authStatus} state`,
      );
      return null;
    }

    const hashKey = await getHashKey();

    if (!hashKey) {
      // The security check above already filters NOT_AUTHENTICATED, so
      // we're in AUTHENTICATED or LOCKED state - both should carry a
      // valid hashKey. Missing here indicates storage corruption /
      // keychain ↔ AsyncStorage drift, which downstream callers will
      // treat as a hard auth failure.
      logger.error(
        "[getTemporaryStore]",
        "Hash key missing in active session",
        new Error("Hash key missing in active session"),
      );

      return null;
    }

    if (isHashKeyExpired(hashKey)) {
      // Hash key TTL expired - the security policy is forcing
      // re-authentication. Expected lifecycle, normally caught by
      // the security check at the top. Warn so the breadcrumb is
      // available for debugging if it ever fires off the expected
      // path; fires at most once per session, no buffer concern.
      logger.warn("[getTemporaryStore]", "Hash key has expired, access denied");

      return null;
    }
    const temporaryStore = await secureDataStorage.getItem(
      SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE,
    );
    if (!temporaryStore) {
      // Can fire transiently during the delete-account → create-new-
      // account flow: the previous account's cleanup may not have
      // fully completed when the new account write begins, leaving
      // a brief window where authStatus + hashKey are present but
      // TEMPORARY_STORE has been removed and not yet rewritten. Rare
      // in practice and self-resolves on the next read, so we keep
      // the log at error (downstream callers swallow the null
      // silently) to monitor in case it starts happening more than
      // expected.
      logger.error(
        "[getTemporaryStore]",
        "Temporary store missing in active session",
        new Error("Temporary store missing in active session"),
      );

      return null;
    }

    let decryptedTemporaryStore: TemporaryStore | null = null;

    try {
      decryptedTemporaryStore = await decryptTemporaryStore(
        hashKey,
        temporaryStore,
      );
    } catch (error) {
      // Error will be handled in the failure tracking below
    }

    if (
      decryptedTemporaryStore &&
      decryptedTemporaryStore.privateKeys &&
      decryptedTemporaryStore.mnemonicPhrase
    ) {
      getTemporaryStoreFailureCount = 0;
      return decryptedTemporaryStore;
    }

    const now = Date.now();
    if (now - lastFailureTimestamp > FAILURE_RESET_WINDOW_MS) {
      getTemporaryStoreFailureCount = 0;
    }
    getTemporaryStoreFailureCount++;
    lastFailureTimestamp = now;

    if (getTemporaryStoreFailureCount >= SUSPICIOUS_FAILURE_THRESHOLD) {
      // Pass a real Error with a stable message so all events group as
      // a single Sentry issue. The variable failure count and window
      // go into extra args (Sentry's "extra" payload) for diagnostics
      // - inlining them into the message would interpolate the count
      // into the title and split the group on every distinct count.
      logger.error(
        "[getTemporaryStore]",
        "Repeated decryption failures detected within failure window",
        new Error("Repeated decryption failures detected"),
        {
          failureCount: getTemporaryStoreFailureCount,
          failureResetWindowMs: FAILURE_RESET_WINDOW_MS,
        },
      );
    }
    clearDerivedKeyCache();
    await clearTemporaryData();

    return null;
  } catch (error) {
    logger.error("[getTemporaryStore]", "Failed to get temporary store", error);
    return null;
  }
};

/**
 * Gets the public key of the active account
 *
 * Reads only non-secure storage, so it works without authentication.
 *
 * @returns {Promise<string | null>} The active account's public key or null if not found
 */
export const getActiveAccountPublicKey = async (): Promise<string | null> => {
  const activeAccountId = await dataStorage.getItem(
    STORAGE_KEYS.ACTIVE_ACCOUNT_ID,
  );

  if (!activeAccountId) {
    return null;
  }

  const accountListRaw = await dataStorage.getItem(STORAGE_KEYS.ACCOUNT_LIST);
  if (!accountListRaw) {
    throw new Error(t("authStore.error.accountListNotFound"));
  }

  const accountList = JSON.parse(accountListRaw) as Account[];
  const account = accountList.find((a) => a.id === activeAccountId);

  if (!account) {
    throw new Error(t("authStore.error.accountNotFound"));
  }

  return account.publicKey;
};

/**
 * Adds a new account to the account list
 *
 * @param {Account} account - The account to add to the list
 * @returns {Promise<void>}
 */
const appendAccount = async (account: Account) => {
  const accountListRaw = await dataStorage.getItem(STORAGE_KEYS.ACCOUNT_LIST);
  const accountList = accountListRaw
    ? (JSON.parse(accountListRaw) as Account[])
    : [];

  if (accountList.find((a) => a.id === account.id)) {
    return;
  }

  await dataStorage.setItem(
    STORAGE_KEYS.ACCOUNT_LIST,
    JSON.stringify([...accountList, account]),
  );
};

/**
 * Adds multiple accounts to the account list
 *
 * @param {Account[]} accounts - The accounts to add to the list
 * @returns {Promise<void>}
 */
export const appendAccounts = async (accounts: Account[]) => {
  if (accounts.length === 0) {
    return;
  }

  const accountListRaw = await dataStorage.getItem(STORAGE_KEYS.ACCOUNT_LIST);
  const accountList = accountListRaw
    ? (JSON.parse(accountListRaw) as Account[])
    : [];

  const knownAccountIds = new Set(accountList.map((item) => item.id));
  const accountsToAdd: Account[] = [];

  accounts.forEach((account) => {
    if (knownAccountIds.has(account.id)) {
      return;
    }

    knownAccountIds.add(account.id);
    accountsToAdd.push(account);
  });

  if (accountsToAdd.length === 0) {
    return;
  }

  await dataStorage.setItem(
    STORAGE_KEYS.ACCOUNT_LIST,
    JSON.stringify([...accountList, ...accountsToAdd]),
  );
};

/**
 * Generate and store a unique hash key derived from the password
 *
 * Creates a hash key from the password using a random salt, sets an expiration
 * timestamp, and stores it securely. This key is used to encrypt/decrypt
 * the temporary store.
 *
 * @param {string} password - The user's password to derive the hash key from
 * @returns {Promise<HashKey>} The generated hash key object with salt and expiration
 */
const generateHashKey = async (password: string): Promise<HashKey> => {
  try {
    // Generate a random salt for the hash key
    const salt = generateSalt();

    // Derive a key from the password using the salt
    const hashKeyBytes = await deriveKeyFromPassword({
      password,
      saltParam: salt,
    });

    // Convert to base64 for storage
    const hashKey = base64Encode(hashKeyBytes);

    // Calculate the hard-expiry timestamp (the coarse security backstop that
    // forces a full re-auth; the soft auto-lock timer is enforced separately).
    const now = Date.now();
    const expirationTime = now + HASH_KEY_EXPIRATION_MS;

    // Return the hash key object (caller will store it). generatedAt anchors
    // the clock-rollback backstop in isHashKeyExpired.
    return {
      hashKey,
      salt,
      expiresAt: expirationTime,
      generatedAt: now,
    };
  } catch (error) {
    throw new Error(`Failed to generate hash key: ${String(error)}`);
  }
};

/**
 * Creates and encrypts the temporary store using the hash key
 *
 * Generates a new hash key, creates a temporary store with sensitive data,
 * encrypts it, and stores it securely.
 *
 * @param {Object} input - The input parameters
 * @param {string} input.password - The user's password for encryption
 * @param {string} input.mnemonicPhrase - The mnemonic phrase to store
 * @param {Object} input.activeKeyPair - The active key pair with account info
 * @param {boolean} input.shouldRefreshHashKey - Whether to refresh the hash key
 * @returns {Promise<void>}
 */
const createTemporaryStore = async (input: {
  password: string;
  mnemonicPhrase: string;
  activeKeyPair: KeyPair & { accountName: string; id: string };
  shouldRefreshHashKey?: boolean;
}): Promise<void> => {
  const {
    password,
    mnemonicPhrase,
    activeKeyPair,
    shouldRefreshHashKey = true,
  } = input;

  // When refreshing the hash key, salvage any private keys already cached in the
  // existing temp store BEFORE the old derived key is cleared. This prevents
  // per-account re-derivation (StellarHDWallet.fromMnemonic) on first account
  // switch each session — the keys were already derived during wallet import.
  let preservedPrivateKeys: Record<string, string> = {};
  if (shouldRefreshHashKey) {
    try {
      const oldHashKey = await getHashKey();
      const oldTempStoreRaw = await secureDataStorage.getItem(
        SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE,
      );
      if (oldHashKey && oldTempStoreRaw) {
        const decrypted = await decryptTemporaryStore(
          oldHashKey,
          oldTempStoreRaw,
        );
        if (decrypted?.privateKeys) {
          preservedPrivateKeys = decrypted.privateKeys;
        }
      }
    } catch (e) {
      // Old store unreadable (first login, corrupted data, etc.) — proceed empty.
      logger.warn(
        "createTemporaryStore",
        "Could not salvage private keys from previous session; keys will be re-derived on first access",
        e,
      );
    }
    // Clear AFTER reading so decryptTemporaryStore can still use the old key.
    clearDerivedKeyCache();
  }

  try {
    let hashKeyObj: HashKey;
    let temporaryStore: TemporaryStore | null = null;

    if (shouldRefreshHashKey) {
      hashKeyObj = await generateHashKey(password);
      // Persist the new hash key for future decryptions
      await setHashKey(hashKeyObj);
    } else {
      const retrievedHashKey = await getHashKey();

      if (!retrievedHashKey) {
        throw new Error("Failed to retrieve hash key");
      }

      temporaryStore = await getTemporaryStore(AUTH_STATUS.LOCKED);
      hashKeyObj = retrievedHashKey;
    }

    // Create the temporary store object
    const temporaryStoreObj = {
      ...temporaryStore,
      privateKeys: {
        ...temporaryStore?.privateKeys,
        ...preservedPrivateKeys,
        [activeKeyPair.id]: activeKeyPair.privateKey,
      },
      mnemonicPhrase,
    } as TemporaryStore;

    // Derive and cache the key — avoids the double-scrypt on
    // the next getTemporaryStore call (decryptTemporaryStore fast path).
    const derivedKey = await deriveKeyFromPassword({
      password: hashKeyObj.hashKey,
      saltParam: hashKeyObj.salt,
    });
    await setDerivedKeyCache(derivedKey);

    // Encrypt with the derived key directly (no scrypt inside)
    const encryptedData = encryptDataWithDerivedKey(
      JSON.stringify(temporaryStoreObj),
      derivedKey,
    );

    // Store the encrypted data
    await secureDataStorage.setItem(
      SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE,
      encryptedData,
    );
  } catch (error) {
    throw new Error(`Failed to create temporary store: ${String(error)}`);
  }
};

/**
 * Stores a new account in key manager and creates a temporary store
 *
 * @param {StoreAccountParams} params - The account parameters to store
 * @returns {Promise<void>}
 */
const storeAccount = async ({
  mnemonicPhrase,
  password,
  keyPair,
  accountNumber,
  shouldRefreshHashKey = true,
  shouldSetActiveAccount = true,
  importedFromSecretKey = false,
}: StoreAccountParams): Promise<void> => {
  const { publicKey, privateKey } = keyPair;

  // Store the key using the key manager
  const keyMetadata = {
    key: {
      extra: { mnemonicPhrase },
      type: KeyType.plaintextKey,
      publicKey,
      privateKey,
    },
    password,
    encrypterName: ScryptEncrypter.name,
  };

  const [keyStore, accountListRaw] = await Promise.all([
    keyManager.storeKey(keyMetadata),
    dataStorage.getItem(STORAGE_KEYS.ACCOUNT_LIST),
  ]);

  const accountList = accountListRaw
    ? (JSON.parse(accountListRaw) as Account[])
    : [];
  const accountName = t("authStore.account", {
    number: accountNumber ?? accountList.length + 1,
  });

  await Promise.all([
    createTemporaryStore({
      password,
      mnemonicPhrase,
      activeKeyPair: {
        publicKey,
        privateKey,
        accountName,
        id: keyStore.id,
      },
      shouldRefreshHashKey,
    }),
    biometricDataStorage.setItem(
      BIOMETRIC_STORAGE_KEYS.BIOMETRIC_PASSWORD,
      password,
    ),
  ]);

  // List the account only once the hash key and temporary store are stored.
  // A listed account is what tells getAuthStatus a wallet exists, and
  // useAuthCheck calls it every few seconds, during onboarding too. Listed
  // sooner, a new wallet would read as expired before its hash key landed,
  // opening the lock screen, or as signed in before its temporary store did,
  // so Home would open and fail to load the account. The active account is
  // set first, so a read that finds the wallet also finds which account to
  // load.
  if (shouldSetActiveAccount) {
    await dataStorage.setItem(STORAGE_KEYS.ACTIVE_ACCOUNT_ID, keyStore.id);
  }
  await appendAccount({
    id: keyStore.id,
    name: accountName,
    publicKey,
    importedFromSecretKey,
  });
};

/**
 * Derives a key pair from a mnemonic phrase
 *
 * @param {string} mnemonicPhrase - The mnemonic phrase to derive the key pair from
 * @returns {Promise<KeyPair>} The derived key pair
 */
const deriveKeyPair = (params: DeriveKeypairParams) => {
  const { mnemonicPhrase, index = 0 } = params;
  const wallet = StellarHDWallet.fromMnemonic(mnemonicPhrase);

  return {
    publicKey: wallet.getPublicKey(index),
    privateKey: wallet.getSecret(index),
  };
};

/**
 * Clears all data from the key manager, temporary store (sensitive),
 * and non-sensitive data
 *
 * @returns {Promise<void>}
 */
const clearAllData = async (): Promise<void> => {
  clearDerivedKeyCache();
  clearAuthKeypairCache();

  const allKeys = await keyManager.loadAllKeyIds();

  await Promise.all([
    ...allKeys.map((key) => keyManager.removeKey(key)),
    clearTemporaryData(),
    clearNonSensitiveData(),
    dataStorage.remove(STORAGE_KEYS.COLLECTIBLES_LIST),
  ]);
};

/**
 * Resets the auto-lock setting to the default for a freshly established wallet
 * (first install, sign up, import, or wipe). Writes the default to both the
 * zustand store and the secure mirror and clears any stale background
 * timestamp, so a new wallet never inherits the previous one's policy — e.g. a
 * prior "None" would otherwise bake a never-expiring hash key. The secure
 * write is awaited so generateHashKey reads the default expiry, and so first
 * install lands on 24h even though the mirror was never written manually.
 *
 * It also clears the persisted LOCKED marker. Signing out and auto-lock write
 * it, and Forgot password wipes the wallet from that locked state; left
 * behind, it would soft-lock the next wallet as soon as it is set up.
 */
const resetAutoLockForNewWallet = async (): Promise<void> => {
  usePreferencesStore.setState({ autoLockTimer: DEFAULT_AUTO_LOCK_TIMER });
  await Promise.all([
    persistAutoLockTimer(DEFAULT_AUTO_LOCK_TIMER),
    clearBackgroundedAt(),
    secureDataStorage.remove(SENSITIVE_STORAGE_KEYS.AUTH_STATUS),
  ]);
};

const getKeyFromKeyManager = async (
  password: string,
  activeAccountId?: string | null,
): Promise<Key> => {
  let accountId = activeAccountId;
  const allKeyIds = await keyManager.loadAllKeyIds();

  if (!accountId) {
    [accountId] = allKeyIds;
  }

  if (!accountId) {
    throw new Error(t("authStore.error.noKeyPairFound"));
  }

  // Pre-check: distinguish "key doesn't exist" from "wrong password".
  // Without this, keyManager.loadKey throws for both cases and we'd always
  // surface "invalid password" — misleading when key data is simply missing.
  if (!allKeyIds.includes(accountId)) {
    throw new Error(t("authStore.error.noKeyPairFound"));
  }

  const result = await keyManager.loadKey(accountId, password).catch(() => {
    throw new Error(t("authStore.error.invalidPassword"));
  });

  return result;
};

/**
 * Derive keypairs from the mnemonic phrase and verify if they exist on the network.
 * If they do, create accounts for them.
 *
 * @param {string} mnemonicPhrase - The mnemonic phrase to verify
 * @param {string} password - The password for encryption
 * @returns {Promise<void>}
 */
const verifyAndCreateExistingAccountsOnNetwork = async (
  mnemonicPhrase: string,
  password: string,
  authStatus: AuthStatus,
): Promise<void> => {
  // Check what accounts we already have locally before hitting the network
  const temporaryStore = await getTemporaryStore(authStatus);
  const existingAccounts = await getAllAccounts();

  // Get public keys from temporary store
  const existingAccountsOnDataStorageSecretKeys = Object.values(
    temporaryStore?.privateKeys ?? {},
  );

  const existingAccountsOnTempStorePublicKeys =
    existingAccountsOnDataStorageSecretKeys.map((secretKey) =>
      Keypair.fromSecret(secretKey).publicKey(),
    );

  // Get public keys from account list
  const existingAccountsOnAccountListPublicKeys = existingAccounts.map(
    (account) => account.publicKey,
  );

  const uniqueExistingPublicKeys = new Set([
    ...existingAccountsOnTempStorePublicKeys,
    ...existingAccountsOnAccountListPublicKeys,
  ]);

  // Derive keypairs from mnemonic
  const wallet = StellarHDWallet.fromMnemonic(mnemonicPhrase);
  const keyPairs = Array.from(
    { length: ACCOUNTS_TO_VERIFY_ON_EXISTING_MNEMONIC_PHRASE },
    (_, i) => ({
      publicKey: wallet.getPublicKey(i),
      privateKey: wallet.getSecret(i),
    }),
  );

  // Only verify accounts we don't already have stored locally
  const accountsToVerify = keyPairs.filter(
    (keyPair) => !uniqueExistingPublicKeys.has(keyPair.publicKey),
  );

  // Early exit if all accounts are already loaded
  if (accountsToVerify.length === 0) {
    return;
  }

  // Only make network calls for accounts we don't have locally
  const promises = accountsToVerify.map((keyPair) =>
    getAccount(keyPair.publicKey, NETWORKS.PUBLIC),
  );

  const result = await Promise.all(promises);

  const existingAccountsOnNetwork = result.filter(
    (account) => account !== null,
  );

  const existingAccountsOnNetworkPublicKeys = existingAccountsOnNetwork.map(
    (account) => account.accountId(),
  );

  // Only create keypairs that exist on network but not locally
  const newKeyPairs = accountsToVerify.filter((keyPair) =>
    existingAccountsOnNetworkPublicKeys.includes(keyPair.publicKey),
  );

  if (newKeyPairs.length === 0) {
    // No new accounts to add
    return;
  }

  // Store each key sequentially. The key manager maintains a shared allKeyIds
  // index via read-modify-write. Parallel storeKey calls race on that index and
  // cause some IDs to be silently dropped, producing the key-manager desync bug.
  const newAccounts = await newKeyPairs.reduce(
    async (
      accPromise: Promise<
        Array<{ account: Account; privateKey: string; id: string }>
      >,
      keyPair,
      index,
    ) => {
      const acc = await accPromise;
      const accountNumber = existingAccounts.length + index + 1;

      const keyStore = await keyManager.storeKey({
        key: {
          extra: { mnemonicPhrase },
          type: KeyType.plaintextKey,
          publicKey: keyPair.publicKey,
          privateKey: keyPair.privateKey,
        },
        password,
        encrypterName: ScryptEncrypter.name,
      });

      acc.push({
        account: {
          id: keyStore.id,
          name: t("authStore.account", { number: accountNumber }),
          publicKey: keyPair.publicKey,
          importedFromSecretKey: false,
        },
        privateKey: keyPair.privateKey,
        id: keyStore.id,
      });

      return acc;
    },
    Promise.resolve(
      [] as Array<{ account: Account; privateKey: string; id: string }>,
    ),
  );

  // Add all accounts to the account list
  await appendAccounts(newAccounts.map(({ account }) => account));

  // Now update the temporary store with all new private keys at once
  const hashKey = await getHashKey();

  if (!hashKey) {
    throw new Error("Failed to retrieve hash key");
  }

  // Get the latest temporary store
  const latestTemporaryStore = await getTemporaryStore(
    AUTH_STATUS.AUTHENTICATED,
  );

  if (!latestTemporaryStore) {
    throw new Error("Failed to retrieve temporary store");
  }

  // Update the temporary store with all new private keys
  const updatedPrivateKeys = { ...latestTemporaryStore.privateKeys };

  // Add all new private keys to the temporary store
  newAccounts.forEach(({ id, privateKey }) => {
    updatedPrivateKeys[id] = privateKey;
  });

  // Create the updated temporary store object
  const updatedTemporaryStore = {
    ...latestTemporaryStore,
    privateKeys: updatedPrivateKeys,
    mnemonicPhrase,
  };

  // Convert to JSON and encrypt
  const temporaryStoreJson = JSON.stringify(updatedTemporaryStore);
  let encryptedData: string;
  if (derivedKeyCache) {
    encryptedData = encryptDataWithDerivedKey(
      temporaryStoreJson,
      derivedKeyCache,
    );
  } else {
    const derivedKey = await deriveKeyFromPassword({
      password: hashKey.hashKey,
      saltParam: hashKey.salt,
    });
    await setDerivedKeyCache(derivedKey);
    encryptedData = encryptDataWithDerivedKey(temporaryStoreJson, derivedKey);
  }

  await secureDataStorage.setItem(
    SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE,
    encryptedData,
  );
};

/**
 * Clears account-specific data when switching between accounts.
 *
 * This prevents showing stale data (balances, history, prices) from the previous
 * account while the new account data is being loaded.
 *
 * This function intentionally uses direct `setState` calls on the relevant stores
 * instead of going through individual store actions. The goal is to perform a
 * synchronous, centralized reset of all account-bound state so that:
 *
 * - No stale balances, history, or prices are rendered for the previously active
 *   account after an account switch is initiated.
 * - Loading and error flags are reset in a single place before triggering any
 *   new network requests for the newly selected account.
 *
 * Ordering and side effects:
 *
 * - This function should be called immediately after changing the active account
 *   (e.g., via {@link selectAccount}) and before starting any new data loads
 *   (balances, history, prices) for that account.
 * - Because it directly clears multiple stores at once, it avoids intermediate
 *   states where some stores have been reset and others have not, which could
 *   otherwise lead to inconsistent UI.
 * - It resets `isLoading`/`isFetching` flags to `false` and clears any previous
 *   `error` values, so callers must ensure that subsequent fetch logic correctly
 *   updates these flags for the newly active account.
 */
export function clearAccountData(
  options: { keepAccountsFiatTotals?: boolean } = {},
): void {
  // Clear balances data
  useBalancesStore.setState({
    balances: {},
    pricedBalances: {},
    scanResults: {},
    isLoading: false,
    isFunded: false,
    fetchedPublicKey: null,
    fetchedNetwork: null,
    subentryCount: 0,
    // Account-scoped, so the next account must not inherit it
    hiddenTokenIds: [],
    error: null,
  });

  // Clear history data
  useHistoryStore.setState({
    rawHistoryData: null,
    isLoading: false,
    error: null,
    hasRecentTransaction: false,
    isFetching: false,
  });

  // Clear prices data, and drop the responses of in-flight price requests so
  // they cannot write this account's prices back into the cleared store.
  usePricesStore.getState().reset();

  // Clear collectibles data
  useCollectiblesStore.setState({
    collections: [],
    isLoading: false,
    error: null,
  });

  // Clear the wallets-list fiat totals by default, so one wallet lifetime's
  // totals can't bleed into the next (wipe → restore of the same seed).
  // Uses the store action (not setState) so any in-flight fetch cycle is
  // aborted too — otherwise it would write its pre-reset totals back a
  // moment after this wipe. Same-wallet transitions (account switch,
  // add/import account) opt out: the other accounts' totals are still
  // valid, and dropping them makes the open wallets sheet flash $0.00 on
  // every row mid-switch.
  if (!options.keepAccountsFiatTotals) {
    useAccountsFiatTotalsStore.getState().resetAccountsFiatTotals();

    // Positions and Home's open tab, for the same reason. The reset action
    // also drops a positions read in flight, so it can't write the old
    // wallet's positions back. Same-wallet transitions keep both: positions
    // are kept per account and network, and Home stays open through an
    // account switch, so dropping the pool catalog there would leave a
    // pool's frozen status unknown until Home's next visit.
    usePositionsStore.getState().reset();
    useHomeTabsStore.setState({ activeTab: TabType.TOKENS });
  }
}

/**
 * Logs in the user with the provided password
 *
 * Validates the password against the stored key, loads the account data,
 * and creates a new temporary store with the sensitive information.
 *
 * @param {SignInParams} params - The signin parameters
 * @returns {Promise<void>}
 */
const signIn = async ({
  password,
  shouldCreateTempStore = true,
}: SignInParams & { shouldCreateTempStore?: boolean }): Promise<void> => {
  const activeAccountId = await dataStorage.getItem(
    STORAGE_KEYS.ACTIVE_ACCOUNT_ID,
  );

  const loadedKey = await getKeyFromKeyManager(password, activeAccountId);

  const keyExtraData = loadedKey.extra as
    | {
        mnemonicPhrase: string | null;
      }
    | undefined;

  if (!keyExtraData || !keyExtraData?.mnemonicPhrase) {
    // Clear the all the data and throw an error
    await clearAllData();
    throw new Error(t("authStore.error.noKeyPairFound"));
  }

  const accountListRaw = await dataStorage.getItem(STORAGE_KEYS.ACCOUNT_LIST);
  const accountList = JSON.parse(accountListRaw ?? "[]") as Account[];
  let account = accountList.find((a) => a.id === activeAccountId);

  if (!account) {
    // Keychain has a key for activeAccountId but the AsyncStorage
    // ACCOUNT_LIST doesn't have a matching entry - keychain/AsyncStorage
    // drift. The next lines recover by recreating the account from the
    // loaded key. Worth a breadcrumb (warn) so we have visibility if the
    // recovery itself ever fails downstream, but not an error since
    // the user-visible flow keeps working.
    logger.warn(
      "signIn",
      "Active account ID missing from account list, recreating from keychain key",
    );

    account = {
      id: loadedKey.id,
      name: t("authStore.account", { number: accountList.length + 1 }),
      publicKey: loadedKey.publicKey,
    };

    await appendAccount(account);
  }

  // Handle temporary store based on whether it's a fresh login or unlock
  if (shouldCreateTempStore) {
    await createTemporaryStore({
      password,
      mnemonicPhrase: keyExtraData.mnemonicPhrase,
      activeKeyPair: {
        publicKey: loadedKey.publicKey,
        privateKey: loadedKey.privateKey,
        accountName: account.name,
        id: loadedKey.id,
      },
      shouldRefreshHashKey: true,
    });
  } else {
    // LOCKED path only: session data is intact on disk. Only refresh the hash
    // key TTL so the existing temp store (and derived key cache) remain valid.
    // This avoids generateHashKey (scrypt) + reEncryptTemporaryStore (2× scrypt).
    // Note: HASH_KEY_EXPIRED sets shouldCreateTempStore=true, so it never reaches
    // this branch — it always goes through the full createTemporaryStore above.
    //
    // Edge case: if DERIVED_KEY in SecureStorage is stale (e.g. from a different
    // password epoch due to a mid-flight setDerivedKeyCache failure),
    // decryptTemporaryStore will throw and getTemporaryStore will clear +
    // force re-auth. This is the correct safe fallback.
    const existingHashKey = await getHashKey();
    const existingTempStore = await secureDataStorage.getItem(
      SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE,
    );
    if (
      existingHashKey &&
      existingTempStore &&
      !isHashKeyExpired(existingHashKey)
    ) {
      // Fast path: temp store is intact — just refresh the hard-expiry TTL.
      // Re-anchor generatedAt too (this is a credential-verified moment) so the
      // clock-rollback backstop stays aligned with the new expiry. An expired
      // or rolled-back key never takes this path (getAuthStatus reports it as
      // HASH_KEY_EXPIRED, but expiry can also cross between that check and
      // this call): it falls through to the full rebuild below, which mints a
      // fresh key instead of re-stamping stale material.
      const refreshNow = Date.now();
      await setHashKey({
        ...existingHashKey,
        expiresAt: refreshNow + HASH_KEY_EXPIRATION_MS,
        generatedAt: refreshNow,
      });
    } else {
      // Hash key or temp store missing — rebuild session.
      await createTemporaryStore({
        password,
        mnemonicPhrase: keyExtraData.mnemonicPhrase,
        activeKeyPair: {
          publicKey: loadedKey.publicKey,
          privateKey: loadedKey.privateKey,
          accountName: account.name,
          id: loadedKey.id,
        },
        shouldRefreshHashKey: true,
      });
    }
  }

  const existingBiometricPassword = await biometricDataStorage.checkIfExists(
    BIOMETRIC_STORAGE_KEYS.BIOMETRIC_PASSWORD,
  );

  if (!existingBiometricPassword) {
    await biometricDataStorage.setItem(
      BIOMETRIC_STORAGE_KEYS.BIOMETRIC_PASSWORD,
      password,
    );
  }
};

/**
 * Signs up a new user with the provided credentials
 *
 * Creates a new wallet from the mnemonic phrase, generates a key pair,
 * and stores the account in the key manager and temporary store.
 *
 * @param {SignUpParams} params - The signup parameters
 * @returns {Promise<void>}
 */
const signUp = async ({
  mnemonicPhrase,
  password,
}: SignUpParams): Promise<void> => {
  try {
    const keyPair = deriveKeyPair({ mnemonicPhrase });

    clearAccountData();
    await clearAllData();

    // Store the account in the key manager and create the temporary store
    await storeAccount({
      mnemonicPhrase,
      password,
      keyPair,
    });
  } catch (error) {
    // Clean up any partial data on error
    clearAccountData();
    await clearAllData();

    throw error;
  }
};

/**
 * Imports a wallet with the provided credentials
 *
 * Generates a key pair from the mnemonic, removes any existing accounts,
 * and stores the new account.
 *
 * @param {ImportWalletParams} params - The wallet import parameters
 * @returns {Promise<void>}
 */
const importWallet = async ({
  mnemonicPhrase,
  password,
}: ImportWalletParams): Promise<void> => {
  try {
    const keyPair = deriveKeyPair({ mnemonicPhrase });

    clearAccountData();
    await clearAllData();

    // Store the account in the key manager and create the temporary store
    await storeAccount({
      mnemonicPhrase,
      password,
      keyPair,
    });

    await verifyAndCreateExistingAccountsOnNetwork(
      mnemonicPhrase,
      password,
      AUTH_STATUS.AUTHENTICATED,
    );

    // Restoring a wallet from a recovery phrase is account_recovery.*, NOT
    // account.import* (that is the secret-key path). This corrects a
    // cross-platform mislabel — the extension already classifies it this way.
    analytics.track(AnalyticsEvent.RECOVER_ACCOUNT_SUCCESS, {
      recovery_method: "recovery_phrase",
    });
  } catch (error) {
    // Scrub Stellar StrKeys before sending to analytics — this is a
    // third-party sink (Amplitude) not covered by Sentry's beforeSend, and the
    // forwarded message can include uncontrolled native error text.
    const importFailureMessage =
      error instanceof Error ? error.message : String(error);
    analytics.track(AnalyticsEvent.RECOVER_ACCOUNT_FAIL, {
      reason_code: scrubStrKeys(importFailureMessage) ?? importFailureMessage,
    });
    // Clean up any partial data on error
    clearAccountData();
    await clearAllData();

    throw error;
  }
};

/**
 * Updates the temporary store with a private key for a specific account
 *
 * @param {TemporaryStore} temporaryStore - The current temporary store
 * @param {string} accountId - The account ID to update
 * @param {string} privateKey - The private key to store
 * @param {HashKey} hashKey - The hash key for encryption
 * @returns {Promise<TemporaryStore>} The updated temporary store
 */
const updateTemporaryStoreWithPrivateKey = async (
  temporaryStore: TemporaryStore,
  accountId: string,
  privateKey: string,
  hashKey: HashKey,
): Promise<TemporaryStore> => {
  const updatedPrivateKeys = {
    ...temporaryStore.privateKeys,
    [accountId]: privateKey,
  };

  const updatedTempStore = {
    ...temporaryStore,
    privateKeys: updatedPrivateKeys,
  };

  const tempStoreJson = JSON.stringify(updatedTempStore);

  // Prefer cached derived key (no scrypt); fall back to full derivation only if
  // cache is cold (e.g. after an app restart that puts us back in LOCKED state).
  let encryptedData: string;
  if (derivedKeyCache) {
    encryptedData = encryptDataWithDerivedKey(tempStoreJson, derivedKeyCache);
    await setDerivedKeyCache(derivedKeyCache); // keep SecureStorage in sync in case a previous write failed silently
  } else {
    const derivedKey = await deriveKeyFromPassword({
      password: hashKey.hashKey,
      saltParam: hashKey.salt,
    });
    await setDerivedKeyCache(derivedKey);
    encryptedData = encryptDataWithDerivedKey(tempStoreJson, derivedKey);
  }

  await secureDataStorage.setItem(
    SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE,
    encryptedData,
  );

  return updatedTempStore;
};

/**
 * Attempts to derive a private key from a mnemonic phrase for a given account
 *
 * @param {string} mnemonicPhrase - The mnemonic phrase
 * @param {string} publicKey - The public key to match
 * @returns {string | null} The derived private key or null if not found
 */
const derivePrivateKeyFromMnemonic = (
  mnemonicPhrase: string,
  publicKey: string,
): string | null => {
  const wallet = StellarHDWallet.fromMnemonic(mnemonicPhrase);
  const indicesToTry = Array.from({ length: 50 }, (_, i) => i);
  const matchingIndex = indicesToTry.find(
    (index) => wallet.getPublicKey(index) === publicKey,
  );

  if (matchingIndex !== undefined) {
    return wallet.getSecret(matchingIndex);
  }

  return null;
};

/**
 * Attempts to load a private key from the key manager using biometric authentication
 *
 * @param {string} accountId - The account ID
 * @returns {Promise<string | null>} The private key or null if not found/authenticated
 */
const loadPrivateKeyFromKeyManager = async (
  accountId: string,
): Promise<string | null> => {
  const biometricCredentials = await biometricDataStorage.getItem(
    BIOMETRIC_STORAGE_KEYS.BIOMETRIC_PASSWORD,
    {
      title: t("authStore.faceId.signInTitle"),
      cancel: t("common.cancel"),
    },
  );

  if (!biometricCredentials || !biometricCredentials.password) {
    return null;
  }

  const { password } = biometricCredentials;

  try {
    const key = await keyManager.loadKey(accountId, password);
    return key.privateKey || null;
  } catch (e) {
    logger.warn("getActiveAccount", "Failed to load key from key manager", e);
    return null;
  }
};

/**
 * Gets the active account data by combining temporary store sensitive data with account list information
 *
 * Retrieves the active account ID, loads account information from storage,
 * and decrypts the private key on-demand.
 *
 * @returns {Promise<ActiveAccount | null>} The active account data or null if not found
 * @throws {Error} If the active account cannot be retrieved
 */
const getActiveAccount = async (
  authStatus: AuthStatus,
): Promise<ActiveAccount | null> => {
  const activeAccountId = await dataStorage.getItem(
    STORAGE_KEYS.ACTIVE_ACCOUNT_ID,
  );

  if (!activeAccountId) {
    throw new Error(t("authStore.error.noActiveAccount"));
  }

  // Get account info from storage (non-sensitive data)
  const accountListRaw = await dataStorage.getItem(STORAGE_KEYS.ACCOUNT_LIST);

  if (!accountListRaw) {
    throw new Error(t("authStore.error.accountListNotFound"));
  }

  const accountList = JSON.parse(accountListRaw) as Account[];
  const account = accountList.find((a) => a.id === activeAccountId);

  if (!account) {
    throw new Error(t("authStore.error.accountNotFound"));
  }

  const hashKey = await getHashKey();

  if (!hashKey) {
    throw new Error(t("authStore.error.hashKeyNotFound"));
  }

  const hashKeyExpired = isHashKeyExpired(hashKey);

  // Security: Explicitly block access in LOCKED state
  // LOCKED state requires password re-entry before accessing sensitive data
  // This provides defense-in-depth even if public methods are bypassed
  if (authStatus === AUTH_STATUS.LOCKED) {
    logger.warn(
      "[getActiveAccount]",
      "Security violation attempt",
      "Attempted to access active account in LOCKED state",
    );
    throw new Error(t("authStore.error.authenticationExpired"));
  }

  // Get sensitive data from temporary store if the hash key is valid
  if (!hashKeyExpired) {
    const temporaryStore = await getTemporaryStore(authStatus);

    if (!temporaryStore) {
      throw new Error(t("authStore.error.temporaryStoreNotFound"));
    }

    // Get private key for the active account
    let privateKey = temporaryStore.privateKeys?.[activeAccountId];

    // Load private key on-demand if it's not already in the temp store
    if (!privateKey) {
      try {
        // Try to derive from mnemonic phrase (which is in temp store)
        if (temporaryStore.mnemonicPhrase) {
          const derivedKey = derivePrivateKeyFromMnemonic(
            temporaryStore.mnemonicPhrase,
            account.publicKey,
          );

          if (derivedKey) {
            privateKey = derivedKey;
            await updateTemporaryStoreWithPrivateKey(
              temporaryStore,
              activeAccountId,
              privateKey,
              hashKey,
            );
          }
        }

        // If still not found and account was imported from secret key, try loading from key manager
        // (Accounts derived from mnemonic should have been found above)
        if (!privateKey && account.importedFromSecretKey) {
          const loadedKey = await loadPrivateKeyFromKeyManager(activeAccountId);

          if (loadedKey) {
            privateKey = loadedKey;
            await updateTemporaryStoreWithPrivateKey(
              temporaryStore,
              activeAccountId,
              privateKey,
              hashKey,
            );
          }
        }
      } catch (e) {
        logger.error(
          "getActiveAccount",
          "Error during lazy loading of private key",
          e,
        );
      }

      // If still no private key after lazy loading attempts, throw error
      if (!privateKey) {
        throw new Error(t("authStore.error.privateKeyNotFound"));
      }
    }

    // Get subentry count from balances store (should be available after initial fetch)
    const { subentryCount } = useBalancesStore.getState();

    return {
      publicKey: account.publicKey,
      privateKey,
      accountName: account.name,
      id: activeAccountId,
      subentryCount,
    };
  }

  throw new Error(t("authStore.error.authenticationExpired"));
};

/**
 * Renames an account
 *
 * @param {RenameAccountParams} params - The rename account parameters
 * @returns {Promise<void>}
 */
const renameAccount = async (params: RenameAccountParams): Promise<void> => {
  const { accountName, publicKey } = params;

  const accountList = await getAllAccounts();
  const account = accountList.find((a) => a.publicKey === publicKey);

  if (!account) {
    return;
  }

  account.name = accountName;

  await dataStorage.setItem(
    STORAGE_KEYS.ACCOUNT_LIST,
    JSON.stringify(accountList),
  );
};

/**
 * Small helper function to check if an account already exists in the account list
 *
 * @param {Account[]} accountList - The list of accounts
 * @param {KeyPair} keyPairValue - The key pair to check
 * @returns {boolean} True if the account exists, false otherwise
 */
const hasAccountInAccountList = (
  accountList: Account[],
  keyPairValue: KeyPair,
) =>
  accountList.some((account) => account.publicKey === keyPairValue.publicKey);

/**
 * Creates a new account by deriving a key pair from the mnemonic phrase,
 * storing the account in the key manager, and creating the temporary store.
 *
 * @param {CreateAccountParams} params - The create account parameters
 * @returns {Promise<void>}
 */
const createAccount = async (password: string): Promise<void> => {
  const loadedKey = await getKeyFromKeyManager(password);
  const { mnemonicPhrase } = loadedKey.extra as { mnemonicPhrase: string };

  const allAccounts = await getAllAccounts();

  const derivedAccountsOnly = allAccounts.filter(
    (account) => !account.importedFromSecretKey,
  );

  // To calculate the index of the next account to derive, we need to look at
  // length considering ONLY the DERIVED accounts otherwise it could skip an
  // index by mistake if there are accounts imported from secret key in the way
  let index = derivedAccountsOnly.length;
  let round: number = 0;
  let keyPair: KeyPair;
  let hasAccount: boolean;

  // The do {} block always executes at least once
  do {
    keyPair = deriveKeyPair({
      mnemonicPhrase,
      index,
    });

    hasAccount = hasAccountInAccountList(allAccounts, keyPair);

    index++;
    round++;
  } while (hasAccount && round < 50);

  await storeAccount({
    mnemonicPhrase,
    password,
    keyPair,
    shouldRefreshHashKey: false,
  });
};

/**
 * Imports a secret key and creates a new account
 *
 * @param {ImportSecretKeyParams} params - The import secret key parameters
 * @returns {Promise<void>}
 */
const importSecretKeyLocal = async (
  params: ImportSecretKeyParams,
  authStatus: AuthStatus,
): Promise<void> => {
  const { secretKey, password } = params;

  try {
    const keypair = Keypair.fromSecret(secretKey);
    const publicKey = keypair.publicKey();
    const privateKey = keypair.secret();

    // The imported key is stored under this password, which also becomes the
    // biometric password, and the imported account becomes the active one,
    // whose key unlocking checks. So check it the same way unlocking does,
    // against the active account's key, before storing anything: a different
    // password would otherwise become the one that unlocks the wallet.
    const activeAccountId = await dataStorage.getItem(
      STORAGE_KEYS.ACTIVE_ACCOUNT_ID,
    );
    await getKeyFromKeyManager(password, activeAccountId);

    const existingAccounts = await getAllAccounts();
    const accountExists = hasAccountInAccountList(existingAccounts, {
      publicKey,
      privateKey,
    });

    if (accountExists) {
      throw new Error(t("authStore.error.accountAlreadyExists"));
    }

    const temporaryStore = await getTemporaryStore(authStatus);
    if (!temporaryStore) {
      throw new Error(t("authStore.error.temporaryStoreNotFound"));
    }

    await storeAccount({
      mnemonicPhrase: temporaryStore.mnemonicPhrase,
      password,
      keyPair: {
        publicKey,
        privateKey,
      },
      accountNumber: existingAccounts.length + 1,
      shouldRefreshHashKey: false,
      shouldSetActiveAccount: true,
      importedFromSecretKey: true,
    });

    // account.imported carries import_method (secret-key path).
    analytics.track(AnalyticsEvent.ACCOUNT_SCREEN_IMPORT_ACCOUNT, {
      import_method: "secret_key",
    });
  } catch (error) {
    // Scrub Stellar StrKeys before sending to analytics — third-party sink
    // (Amplitude) not covered by Sentry's beforeSend.
    const importFailureMessage =
      error instanceof Error ? error.message : String(error);
    analytics.trackAccountScreenImportAccountFail(
      scrubStrKeys(importFailureMessage) ?? importFailureMessage,
    );
    throw error;
  }
};

/**
 * Selects an account by setting the active account ID in storage
 *
 * @param {string} publicKey - The public key of the account to select
 * @returns {Promise<void>}
 */
const selectAccount = async (publicKey: string): Promise<void> => {
  const accountList = await getAllAccounts();

  const account = accountList.find((a) => a.publicKey === publicKey);

  if (!account) {
    throw new Error(t("authStore.error.accountNotFound"));
  }

  await dataStorage.setItem(STORAGE_KEYS.ACTIVE_ACCOUNT_ID, account.id);
};

const clearBiometricsData = async (): Promise<void> => {
  usePreferencesStore.getState().setIsBiometricsEnabled(false);
  await Promise.all([
    dataStorage.remove(STORAGE_KEYS.HAS_SEEN_BIOMETRICS_ENABLE_SCREEN),
    biometricDataStorage.clear(),
  ]);
};

/**
 * Returns a user-safe error message. Known translated auth errors (thrown as
 * `new Error(t("authStore.error.*"))`) are passed through; anything else is
 * replaced with the generic `fallbackKey`. The caller logs the raw error to
 * Sentry.
 */
export const getUserFacingError = (
  error: unknown,
  fallbackKey: string,
): string => {
  // Plain, user-understandable messages pass through. Cryptographic/internal
  // jargon (noKeyPairFound, hashKeyNotFound, temporaryStoreNotFound,
  // privateKeyNotFound) is intentionally excluded so it falls back to the
  // friendly generic copy instead of surfacing technical terms to the user.
  const safeMessages = new Set<string>([
    t("authStore.error.invalidPassword"),
    t("authStore.error.invalidMnemonicPhrase"),
    t("authStore.error.accountAlreadyExists"),
    t("authStore.error.accountNotFound"),
    t("authStore.error.accountListNotFound"),
    t("authStore.error.noActiveAccount"),
    t("authStore.error.authenticationExpired"),
    t("authStore.error.failedToReEncryptData"),
    t("authStore.error.failedToDecryptData"),
  ]);

  return error instanceof Error && safeMessages.has(error.message)
    ? error.message
    : t(fallbackKey);
};

/**
 * Authentication Store
 *
 * A Zustand store that manages user authentication state and operations.
 * This store provides actions for user signup, signin, logout, wallet importing,
 * and active account management.
 *
 * It maintains the authentication status and securely handles sensitive data
 * like private keys and mnemonic phrases through a temporary encrypted store.
 */
export const useAuthenticationStore = create<AuthStore>()((set, get) => ({
  ...initialState,
  isOnboardingFinished: false,
  // Default to PUBLIC network
  network: NETWORKS.PUBLIC,

  /**
   * Verifies if a mnemonic phrase is valid
   *
   * @param {string} mnemonicPhrase - The mnemonic phrase to verify
   * @returns {boolean} True if the mnemonic phrase is valid, false otherwise
   */
  verifyMnemonicPhrase: (mnemonicPhrase: string) => {
    set({ isLoading: true, error: null });
    try {
      StellarHDWallet.fromMnemonic(mnemonicPhrase);
      return true;
    } catch (error) {
      // User-typed mnemonic validation. Invalid input here is the
      // expected failure mode (this is the verify step), not a bug -
      // the caller displays the error via the store's `error` field.
      // Emit only a breadcrumb so the diagnostic is preserved if a
      // downstream auth event captures it.
      logger.warn("verifyMnemonicPhrase", "Invalid mnemonic phrase", error);
      set({
        error: t("authStore.error.invalidMnemonicPhrase"),
      });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },

  storeBiometricPassword: async (password: string) => {
    await biometricDataStorage.setItem(
      BIOMETRIC_STORAGE_KEYS.BIOMETRIC_PASSWORD,
      password,
    );
  },

  initBiometricPassword: async () => {
    try {
      const temporaryStore = await getTemporaryStore(get().authStatus);
      if (!temporaryStore) {
        return false;
      }
      const { password } = temporaryStore;
      if (!password) {
        return false;
      }
      await biometricDataStorage.setItem(
        BIOMETRIC_STORAGE_KEYS.BIOMETRIC_PASSWORD,
        password,
      );
      return true;
    } catch (error) {
      logger.error(
        "initBiometricPassword",
        "Failed to initialize biometric password from temporary store",
        error,
      );
      return false;
    }
  },

  /**
   * Logs out the user by clearing sensitive data.
   *
   * When there are existing accounts and `shouldWipeAllData` is false, it preserves
   * account data and relevant sensitive info, sets the auth status to
   * `AUTH_STATUS.LOCKED`, and navigates to the lock screen.
   * When `shouldWipeAllData` is true or there are no existing accounts, it performs
   * a full logout and clears all user data.
   *
   * @param {boolean} [shouldWipeAllData=false] - If true, performs a full logout and
   * clears all user data; if false, keeps existing account data and locks the app.
   */
  logout: (shouldWipeAllData = false) => {
    set((state) => ({ ...state, isLoading: true, error: null }));

    // We'll use setTimeout to handle the async operations
    // This avoids the issue with void return expectations from zustand
    setTimeout(() => {
      (async () => {
        try {
          const accountList = await getAllAccounts();
          const hasAccountList = accountList.length > 0;

          // For logout, preserve private keys and hash key for LOCKED state
          if (hasAccountList && !shouldWipeAllData) {
            // Don't expire hash key - preserve temporary store accessibility
            // Security comes from app being locked, not key expiration
            clearAuthKeypairCache();

            set({
              account: null,
              isLoadingAccount: false,
              accountError: null,
              authStatus: AUTH_STATUS.LOCKED,
              // The user locked the app themselves — don't auto-prompt
              // biometrics on the lock screen; that only fires on cold start
              // or return from the background.
              suppressBiometricAutoPrompt: true,
              isLoading: false,
            });

            // This prevents tampering via ADB or rooted devices
            await secureDataStorage.setItem(
              SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
              AUTH_STATUS.LOCKED,
            );

            // Navigate to lock screen
            const { navigationRef } = get();
            if (navigationRef && navigationRef.isReady()) {
              navigationRef.resetRoot({
                index: 0,
                routes: [
                  {
                    name: ROOT_NAVIGATOR_ROUTES.LOCK_SCREEN,
                    params: { autoFocus: true },
                  },
                ],
              });
            }
          } else {
            // Wipe path: clear derived key cache and use resetRoot so the auth screen is
            // visible before the long async cleanup begins.
            clearDerivedKeyCache();
            clearAuthKeypairCache();

            // A reset leads into onboarding, which must not show the rebrand
            // announcement or the Ethena launch promo. Written first so a
            // failed or interrupted wipe cannot leave either pending.
            await markRebrandAnnouncementSeen();
            await markEthenaLaunchPromoSeen();

            // Capture navigationRef before ...initialState clears it to null
            const { navigationRef: navRef } = get();
            clearAccountData();
            set({
              ...initialState,
              authStatus: AUTH_STATUS.NOT_AUTHENTICATED,
              isLoading: true,
              isWalletWipeInProgress: true,
            });

            if (navRef && navRef.isReady()) {
              navRef.resetRoot({
                index: 0,
                routes: [{ name: ROOT_NAVIGATOR_ROUTES.AUTH_STACK }],
              });
            }

            // Make sure to disconnect all WalletConnect sessions first
            await useWalletKitStore.getState().disconnectAllSessions();

            // Clear all Wallet Connect storage
            await clearWalletKitStorage();

            // Clear all WebView data (cookies and screenshots) and the
            // screenshot DEK. The DEK lives outside clearTemporaryData so
            // that non-wipe paths (signUp/importWallet, decryption-failure
            // recovery) don't orphan still-referenced screenshot files.
            await clearAllWebViewData();
            await clearScreenshotDek();
            useBrowserTabsStore.getState().closeAllTabs();

            // Clear all recent protocols data
            useRecentProtocolsStore.getState().clearRecentProtocols();

            // The next wallet on this device sees the Earn intro again, as
            // in the extension, where resetting the wallet erases it.
            usePreferencesStore.setState({ hasSeenEarnIntro: false });

            await clearTemporaryData();
            await clearNonSensitiveData();
            await dataStorage.remove(STORAGE_KEYS.COLLECTIBLES_LIST);

            // Reset auto-lock so the next wallet on this device doesn't
            // inherit the previous user's timer. The awaited secure-mirror
            // write (source of truth for getAuthStatus / generateHashKey)
            // means an interrupted wipe can't leave a weaker policy — e.g.
            // NONE's never-expire — behind for the next wallet.
            await resetAutoLockForNewWallet();

            await clearBiometricsData();

            set({ isLoading: false });
          }
        } catch (error) {
          logger.error("logout", "Failed to logout", error);

          set({
            error: getUserFacingError(error, "authStore.error.failedToLogout"),
            isLoading: false,
          });
        } finally {
          set({ isWalletWipeInProgress: false });
        }
      })();
    }, 0);
  },

  /**
   * Soft-locks the wallet in-process (auto-lock timer).
   *
   * Unlike logout(), keeps the navigation tree mounted under the lock overlay
   * so the user resumes where they were after unlocking. Sensitive reads stay
   * gated while LOCKED (getActiveAccount, WalletKit). The active account is
   * left in the store so the mounted screens don't re-run validations and flash
   * errors; signing is independently blocked while LOCKED. Persisting LOCKED
   * covers cold starts (which fall back to the LockScreen route).
   */
  softLock: async (options?: { suppressBiometricPrompt?: boolean }) => {
    Keyboard.dismiss();

    // Atomic update: RootNavigator must never see LOCKED && !isSoftLocked
    // (it would unmount the preserved tree). Clear account so the decrypted
    // private key isn't held while locked — it re-populates on unlock.
    set({
      authStatus: AUTH_STATUS.LOCKED,
      isSoftLocked: true,
      account: null,
      // A foreground-idle lock suppresses the lock screen's biometric
      // auto-prompt; background / cold-start locks still prompt.
      suppressBiometricAutoPrompt: options?.suppressBiometricPrompt ?? false,
      isLoading: false,
    });
    clearAuthKeypairCache();

    // Persist LOCKED (covers tampering + cold starts). Retry once and rethrow
    // on failure: a swallowed write would leave the wallet auto-unlockable on
    // the next cold launch.
    try {
      await secureDataStorage.setItem(
        SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
        AUTH_STATUS.LOCKED,
      );
    } catch (firstError) {
      logger.error(
        "softLock",
        "Failed to persist LOCKED status, retrying",
        firstError,
      );
      await secureDataStorage.setItem(
        SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
        AUTH_STATUS.LOCKED,
      );
    }
  },

  /**
   * Signs up a new user with the provided credentials
   *
   * @param {SignUpParams} params - The signup parameters
   * @returns {Promise<boolean>} `true` on success, `false` on failure
   */
  signUp: async (params): Promise<boolean> => {
    set((state) => ({ ...state, isLoading: true, error: null }));
    try {
      // Fresh wallet: reset auto-lock to the default before the hash key is
      // generated so it doesn't inherit a previous wallet's timer.
      await resetAutoLockForNewWallet();
      await signUp(params);
      // Mirror the extension's onboarding.password_created (createAccount.fulfilled)
      // so the create-password funnel has a success side on mobile (was fail-only).
      analytics.track(AnalyticsEvent.CREATE_PASSWORD_SUCCESS);
      // onboarding.completed at the single create-account terminal point (mirrors
      // the extension's confirmMnemonicPhrase.fulfilled). Consolidated here from
      // four UI-site emits (recovery-phrase / biometrics screens) that risked
      // double-counting. The import/recover flow emits account_recovery.completed
      // instead (see module importWallet), matching the extension's split.
      analytics.track(AnalyticsEvent.ACCOUNT_CREATOR_FINISHED);
      set({
        ...initialState,
        navigationRef: get().navigationRef,
        isLoading: false,
        authStatus: AUTH_STATUS.AUTHENTICATED,
      });
      // Fetch active account after successful signup
      await get().fetchActiveAccount();
      return true;
    } catch (error) {
      logger.error("useAuthenticationStore.signUp", "Sign up failed", error);
      // Mirror the extension's onboarding.password_create_failed emit so the
      // create-password failure funnel has cross-platform coverage.
      // Scrub Stellar StrKeys first — analytics is a third-party sink
      // (Amplitude) and the error text can include uncontrolled native content.
      const signUpFailureMessage =
        error instanceof Error ? error.message : String(error);
      analytics.track(AnalyticsEvent.CREATE_PASSWORD_FAIL, {
        reason_code: scrubStrKeys(signUpFailureMessage) ?? signUpFailureMessage,
      });
      set({
        error: getUserFacingError(error, "authStore.error.failedToSignUp"),
        isLoading: false,
      });
      return false;
    }
  },

  /**
   * Signs in a user with the provided password
   *
   * @param {SignInParams} params - The signin parameters
   * @returns {Promise<void>}
   */
  signIn: async (params) => {
    set({ isLoading: true, error: null });

    try {
      const currentAuthStatus = get().authStatus;
      const shouldCreateTempStore = currentAuthStatus !== AUTH_STATUS.LOCKED;

      await signIn({ ...params, shouldCreateTempStore });

      // Clear the persisted LOCKED marker and stale backgrounded-at timestamp
      // before flipping to AUTHENTICATED — awaited so the auto-lock funnel
      // can't observe the old values and re-lock the fresh session.
      await Promise.all([
        secureDataStorage.remove(SENSITIVE_STORAGE_KEYS.AUTH_STATUS),
        clearBackgroundedAt(),
      ]);

      // Password verified — unblock navigation immediately.
      // getActiveAccount is slow (derivePrivateKeyFromMnemonic) so we run it
      // in the background and let the home screen render with isLoadingAccount=true.
      analytics.trackReAuthSuccess();
      set({
        ...initialState,
        // Preserve navigationRef: nothing remounts to re-set it after a soft
        // unlock, so later lock navigations would otherwise no-op
        navigationRef: get().navigationRef,
        // Preserve signInMethod: resetting it to PASSWORD would make the
        // still-mounted biometric buttons drop biometric enforcement after a
        // soft unlock, letting transactions confirm without verification
        signInMethod: get().signInMethod,
        authStatus: AUTH_STATUS.AUTHENTICATED,
        isLoading: false,
        isLoadingAccount: true,
      });

      // Drop any stale isSessionAuthValid memo captured while locked — otherwise
      // the post-unlock request burst (balances + prices + history) could read a
      // cached `false` for up to the TTL and go out anonymous, defeating the auth
      // this feature exists to attach. (Defined below; resolved at call time.)
      // eslint-disable-next-line @typescript-eslint/no-use-before-define
      clearSessionAuthValidMemo();

      getActiveAccount(AUTH_STATUS.AUTHENTICATED)
        .then((activeAccount) => {
          if (!activeAccount) {
            // No active account after sign-in: lock and surface an error.
            // isSoftLocked must accompany LOCKED (RootNavigator unmounts the
            // tree on LOCKED && !isSoftLocked).
            set({
              isLoadingAccount: false,
              authStatus: AUTH_STATUS.LOCKED,
              isSoftLocked: true,
              account: null,
              error: t("authStore.error.failedToLoadAccount"),
            });
            get().navigateToLockScreen();
            return;
          }
          // A soft-lock may have engaged during the slow key derivation above
          // (softLock clears account to null). Drop this stale load rather than
          // repopulating the private key into a locked store — the next unlock
          // reloads it.
          if (get().isSoftLocked) {
            set({ isLoadingAccount: false });
            return;
          }
          set({ account: activeAccount, isLoadingAccount: false });
        })
        .catch((accountError) => {
          logger.error(
            "useAuthenticationStore.signIn",
            "Failed to load account in background",
            accountError,
          );
          set({
            isLoadingAccount: false,
            authStatus: AUTH_STATUS.LOCKED,
            isSoftLocked: true,
            account: null,
            error: t("authStore.error.failedToLoadAccount"),
          });
          get().navigateToLockScreen();
        });
    } catch (error) {
      const reAuthFailureMessage =
        error instanceof Error ? error.message : String(error);
      analytics.trackReAuthFail(
        scrubStrKeys(reAuthFailureMessage) ?? reAuthFailureMessage,
      );
      logger.error("useAuthenticationStore.signIn", "Sign in failed", error);
      set({
        error: getUserFacingError(error, "authStore.error.failedToSignIn"),
        isLoading: false,
      });
      throw error;
    }
  },
  /**
   * Verifies biometric authentication by prompting the user for biometric input
   *
   * This function prompts the user to authenticate using their device's biometric
   * capabilities (Face ID, Touch ID, fingerprint, etc.) and verifies that the
   * stored biometric password can be retrieved. It's used to confirm the user's
   * identity before performing sensitive operations.
   *
   * @returns {Promise<boolean>} Promise resolving to true if biometric authentication succeeds
   * @throws {Error} If no biometry type is found or biometric password retrieval fails
   *
   * @example
   * try {
   *   const isAuthenticated = await verifyBiometrics();
   *   if (isAuthenticated) {
   *     // Proceed with sensitive operation
   *     showRecoveryPhrase();
   *   }
   * } catch (error) {
   *   // Handle authentication failure
   *   console.error('Biometric verification failed:', error);
   * }
   */
  verifyBiometrics: async () => {
    const biometryType = await Keychain.getSupportedBiometryType();

    if (!biometryType) {
      throw new Error("No biometry type found");
    }

    const title: Record<Keychain.BIOMETRY_TYPE, string> = {
      [Keychain.BIOMETRY_TYPE.FACE_ID]: t("authStore.faceId.signInTitle"),
      [Keychain.BIOMETRY_TYPE.FINGERPRINT]: t(
        "authStore.fingerprint.signInTitle",
      ),
      [Keychain.BIOMETRY_TYPE.TOUCH_ID]: t("authStore.touchId.signInTitle"),
      [Keychain.BIOMETRY_TYPE.OPTIC_ID]: t("authStore.opticId.signInTitle"),
      [Keychain.BIOMETRY_TYPE.IRIS]: t("authStore.iris.signInTitle"),
      [Keychain.BIOMETRY_TYPE.FACE]: t("authStore.faceBiometrics.signInTitle"),
    };

    const item = await biometricDataStorage.getItem(
      BIOMETRIC_STORAGE_KEYS.BIOMETRIC_PASSWORD,
      {
        cancel: t("common.cancel"),
        title: title[biometryType],
      },
    );
    if (!item) {
      throw new Error("Biometric password not found");
    }

    return true;
  },

  /**
     * Generic function to verify biometrics and execute an action with the stored password
     *
     * This function intelligently handles biometric authentication based on user preferences
     * and device capabilities. If biometrics are enabled and available, it prompts the user
     * for biometric authentication, retrieves the stored password, and executes the callback
     * with that password. If biometrics are disabled or unavailable, it gracefully falls back
     * to calling the callback with an undefined password, allowing the action to proceed
     * without biometric verification.
     *
     * The function automatically detects:
     * - Whether biometrics are enabled in user preferences
     * - The user's preferred sign-in method (biometric vs password)
     * - Device sensor availability
     * - Supported biometry types
     *
     * This is useful for actions that require the user's password but can be authenticated
     * via biometrics, or actions that work with or without biometrics.
     *
     * @template T - The return type of the callback function
     * @template P - The type of additional parameters (defaults to empty array)
     * @param {(password?: string, ...args: P) => Promise<T>} callback - Function that takes the password and additional args, returns Promise<T>
     * @param {...P} args - Additional arguments to pass to the callback function
     * @returns {Promise<T>} The result of executing the callback function
     * @throws {Error} If biometric authentication fails or no stored password is found
     *
     * @example
     * // Example 1: Show recovery phrase with biometric authentication
     * await verifyActionWithBiometrics(async (password: string) => {
     *   if (password) {
     *     const key = await getKeyFromKeyManager(password);
     *     const keyExtra = key.extra as { mnemonicPhrase: string };
     *     if (keyExtra?.mnemonicPhrase) {
     *       navigation.navigate('RecoveryPhrase', { phrase: keyExtra.mnemonicPhrase });
     *     }
     *   } else {
     *     // Handle case where no password is available (user disabled biometrics)
     *     navigation.navigate('PasswordInput');
     *   }
     * });
     *
     * @example
     * // Example 2: Simple action with biometric authentication
     * await verifyActionWithBiometrics(async (password: string) => {
     *   if (password) {
     *     // Use biometric password
     *     await performSecureAction(password);
     *   } else {
     *     // Fallback to password input
     *     await promptForPassword();
     *   }
     * });
     *
     * @example
     * // Example 3: Action with password parameter but no return value
     * await verifyActionWithBiometrics(async (password: string) => {
     *   if (password) {
     *     handleContinue(password);
     *   } else {
     *     // Handle password input manually
     *     const manualPassword = await promptForPassword();
     *     handleContinue(manualPassword);
     *   }
     *   return Promise.resolve();
     * });
     *
     * @example
     * // Example 4: Action that returns a value
     * const result = await verifyActionWithBiometrics(async (password: string) => {
     *   const key = await getKeyFromKeyManager(password);
     *   return key.privateKey;
     * });
     *
     * @example
     * // Example 5: Action with additional parameters
     * await verifyActionWithBiometrics(
     *   async (password: string, transaction: Transaction, network: string) => {
     *     const key = await getKeyFromKeyManager(password);
     *     return await signTransaction(transaction, key.privateKey, network);
     *   },
     *   transaction,
     *   network
     * );
    },

    /**
     * Enables biometrics for the current session
     *
     * This function is specifically for enabling biometrics on screens without password.
     * It forces biometric authentication and executes the callback upon success.
     * Unlike verifyActionWithBiometrics, this function always requires biometric
     * authentication and does not fall back to password-based authentication nor access biometric password from storage or route params to verify it.
     *
     * @template T - The return type of the callback function
     * @param {(biometricPassword?: string) => Promise<T>} callback - The function to execute after successful biometric authentication
     * @returns {Promise<T>} The result of the callback function
     *
     * @example
     * // Enable biometrics during onboarding
     * await enableBiometrics(async (biometricPassword: string) => {
     *   setIsBiometricsEnabled(true);
     *   navigation.navigate('MainScreen');
     *   return Promise.resolve();
     * });
     */
  enableBiometrics: async <T>(
    callback: (biometricPassword?: string) => Promise<T>,
  ): Promise<T> => {
    try {
      const biometryType = await Keychain.getSupportedBiometryType();

      if (!biometryType) {
        throw new Error("No biometry type found");
      }

      const title: Record<Keychain.BIOMETRY_TYPE, string> = {
        [Keychain.BIOMETRY_TYPE.FACE_ID]: t("authStore.faceId.signInTitle"),
        [Keychain.BIOMETRY_TYPE.FINGERPRINT]: t(
          "authStore.fingerprint.signInTitle",
        ),
        [Keychain.BIOMETRY_TYPE.FACE]: t(
          "authStore.faceBiometrics.signInTitle",
        ),
        [Keychain.BIOMETRY_TYPE.TOUCH_ID]: t("authStore.touchId.signInTitle"),
        [Keychain.BIOMETRY_TYPE.OPTIC_ID]: t("authStore.opticId.signInTitle"),
        [Keychain.BIOMETRY_TYPE.IRIS]: t("authStore.iris.signInTitle"),
      };

      // Get the stored password from biometric storage
      const storedData = await biometricDataStorage.getItem(
        BIOMETRIC_STORAGE_KEYS.BIOMETRIC_PASSWORD,
        {
          title: title[biometryType],
          cancel: t("common.cancel"),
        },
      );
      if (!storedData || !storedData.password) {
        set({ isLoading: false });
        throw new Error(
          "No stored password found for biometric authentication",
        );
      }

      // Execute the callback function
      return await callback(storedData.password);
    } catch (error) {
      logger.error(
        "enableBiometrics",
        "Biometric authentication failed",
        error,
      );
      set({ isLoading: false });
      throw error;
    }
  },

  /**
   * Verifies an action with biometric authentication
   *
   * This function handles biometric authentication for sensitive actions.
   * It retrieves the stored password from biometric storage and passes it to the callback.
   * If biometrics are disabled or unavailable, it falls back to calling the callback
   * with an undefined password, allowing the action to proceed without biometric verification and letting the caller handle password management.
   *
   * @template T - The return type of the callback function
   * @template P - The parameter types for the callback function
   * @param {(password?: string, ...args: P) => Promise<T>} callback - The function to execute after successful biometric authentication
   * @param {...P} args - Additional arguments to pass to the callback function
   * @returns {Promise<T>} The result of the callback function
   *
   * @example
   * // Example 1: Simple action verification
   * await verifyActionWithBiometrics(async (password: string) => {
   *   const key = await getKeyFromKeyManager(password);
   *   return await performAction(key);
   * });
   *
   * // Example 2: Action with additional parameters
   * await verifyActionWithBiometrics(
   *   async (password: string, transaction: Transaction) => {
   *     const key = await getKeyFromKeyManager(password);
   *     return await signTransaction(transaction, key.privateKey);
   *   },
   *   transaction
   * );
   *
   * // Example 3: Action with multiple additional parameters
   * await verifyActionWithBiometrics(
   *   async (password: string, transaction: Transaction, network: string) => {
   *     const key = await getKeyFromKeyManager(password);
   *     return await signTransaction(transaction, key.privateKey, network);
   *   },
   *   transaction,
   *   network
   * );
   */
  verifyActionWithBiometrics: async <T, P extends unknown[]>(
    callback: (password?: string, ...args: P) => Promise<T>,
    ...args: P
  ): Promise<T> => {
    try {
      const rnBiometrics = new ReactNativeBiometrics({
        allowDeviceCredentials: true,
      });
      // Check if biometrics is enabled first
      const { isBiometricsEnabled } = usePreferencesStore.getState();
      const { signInMethod } = get();

      // If biometrics is not enabled or user opts to use password, call the callback directly with an empty password
      if (!isBiometricsEnabled || signInMethod === LoginType.PASSWORD) {
        return await callback(undefined, ...args);
      }

      // Only check sensor availability and biometry type if biometrics are enabled
      const isSensorAvailable = await rnBiometrics.isSensorAvailable();
      if (!isSensorAvailable) {
        return await callback(undefined, ...args);
      }

      const biometryType = await Keychain.getSupportedBiometryType();
      if (!biometryType) {
        return await callback(undefined, ...args);
      }

      const title: Record<Keychain.BIOMETRY_TYPE, string> = {
        [Keychain.BIOMETRY_TYPE.FACE_ID]: t("authStore.faceId.signInTitle"),
        [Keychain.BIOMETRY_TYPE.FINGERPRINT]: t(
          "authStore.fingerprint.signInTitle",
        ),
        [Keychain.BIOMETRY_TYPE.FACE]: t(
          "authStore.faceBiometrics.signInTitle",
        ),
        [Keychain.BIOMETRY_TYPE.TOUCH_ID]: t("authStore.touchId.signInTitle"),
        [Keychain.BIOMETRY_TYPE.OPTIC_ID]: t("authStore.opticId.signInTitle"),
        [Keychain.BIOMETRY_TYPE.IRIS]: t("authStore.iris.signInTitle"),
      };

      // Get the stored password from biometric storage
      const storedData = await biometricDataStorage.getItem(
        BIOMETRIC_STORAGE_KEYS.BIOMETRIC_PASSWORD,
        {
          title: title[biometryType],
          cancel: t("common.cancel"),
        },
      );

      if (!storedData || !storedData.password) {
        set({ isLoading: false });
        throw new Error(
          "No stored password found for biometric authentication",
        );
      }

      // Execute the callback function with the retrieved password
      return await callback(storedData.password, ...args);
    } catch (error) {
      logger.error(
        "verifyActionWithBiometrics",
        "Biometric authentication failed",
        error,
      );
      set({ isLoading: false });
      throw error;
    }
  },

  /**
   * Imports a wallet with the provided credentials
   *
   * @param {ImportWalletParams} params - The wallet import parameters
   */
  importWallet: async (params): Promise<boolean> => {
    set({ isLoading: true, error: null });

    try {
      // Re-import replaces the wallet: reset auto-lock to the default before
      // the hash key is generated so it doesn't inherit the previous timer.
      await resetAutoLockForNewWallet();
      await importWallet(params);
      set({
        ...initialState,
        navigationRef: get().navigationRef,
        authStatus: AUTH_STATUS.AUTHENTICATED,
        isLoading: false,
      });

      // Fetch active account after successful wallet import
      get().fetchActiveAccount();
      return true;
    } catch (error) {
      logger.error(
        "useAuthenticationStore.importWallet",
        "Import wallet failed",
        error,
      );
      set({
        error: getUserFacingError(
          error,
          "authStore.error.failedToImportWallet",
        ),
        isLoading: false,
      });
      return false;
    }
  },

  /**
   * Gets the current authentication status.
   *
   * Single funnel for lock transitions: an AUTHENTICATED→LOCKED transition
   * (auto-lock timer) goes through softLock for every caller (periodic checks,
   * fetchActiveAccount, selectAccount), keeping the navigation tree mounted
   * instead of racing it with navigation resets.
   */
  getAuthStatus: async () => {
    // Re-validate from storage; cached status may be stale after app updates
    const previousAuthStatus = get().authStatus;
    const authStatus = await getAuthStatus();

    // Mid-wipe, the disk still holds the wallet being wiped. Only while the
    // app is still in the wipe's NOT_AUTHENTICATED state: a wipe that never
    // settles mustn't stop the next wallet from locking.
    if (
      get().isWalletWipeInProgress &&
      get().authStatus === AUTH_STATUS.NOT_AUTHENTICATED
    ) {
      return AUTH_STATUS.NOT_AUTHENTICATED;
    }

    if (
      authStatus === AUTH_STATUS.LOCKED &&
      previousAuthStatus === AUTH_STATUS.AUTHENTICATED
    ) {
      // Auto-lock timer fired: soft lock atomically so the tree never unmounts
      await get().softLock();
      return authStatus;
    }

    // Don't let a stale read (resolved just before the LOCKED persist landed)
    // downgrade an active soft lock to AUTHENTICATED. Only signIn clears
    // isSoftLocked; disk already holds LOCKED, so the next check self-heals.
    if (get().isSoftLocked && authStatus === AUTH_STATUS.AUTHENTICATED) {
      return get().authStatus;
    }

    // A soft lock is only valid over an authenticated session. If the session
    // is gone (wipe) or hard-expired, clear isSoftLocked too — otherwise the
    // overlay stays stranded over an accountless/expired app until kill.
    if (
      get().isSoftLocked &&
      (authStatus === AUTH_STATUS.NOT_AUTHENTICATED ||
        authStatus === AUTH_STATUS.HASH_KEY_EXPIRED)
    ) {
      set({ authStatus, isSoftLocked: false });
      // Session is no longer authenticated — evict the derived auth keypair so
      // private-key material never outlives the session (as softLock does).
      clearAuthKeypairCache();
      if (authStatus === AUTH_STATUS.HASH_KEY_EXPIRED) {
        get().navigateToLockScreen();
      }
      return authStatus;
    }

    set({ authStatus });

    // If the hash key is expired, evict the cached auth keypair (retention, not
    // just use, must end at hard-expiry) and navigate to lock screen.
    if (authStatus === AUTH_STATUS.HASH_KEY_EXPIRED) {
      clearAuthKeypairCache();
      get().navigateToLockScreen();
    }

    return authStatus;
  },

  /**
   * Sets the authentication status
   *
   * @param {AuthStatus} authStatus - The authentication status
   */
  setAuthStatus: (authStatus: AuthStatus) => {
    set({ authStatus });
  },

  /**
   * Navigates to the lock screen
   *
   * Used when authentication expires or user needs to re-authenticate
   */
  navigateToLockScreen: () => {
    // Soft-locked: the lock overlay is already covering the app and the
    // navigation tree must stay intact so the user resumes where they were.
    if (get().isSoftLocked) {
      return;
    }

    const { navigationRef } = get();
    if (navigationRef && navigationRef.isReady()) {
      // Check if we're already on the lock screen to prevent navigation loops
      const currentRoute = navigationRef.getCurrentRoute();
      if (currentRoute?.name === ROOT_NAVIGATOR_ROUTES.LOCK_SCREEN) {
        // Already on lock screen, don't navigate again
        return;
      }

      // Use resetRoot instead of navigate to avoid warnings with conditional navigators
      navigationRef.resetRoot({
        index: 0,
        routes: [
          {
            name: ROOT_NAVIGATOR_ROUTES.LOCK_SCREEN,
            params: { autoFocus: true },
          },
        ],
      });
    }
  },

  /**
   * Fetches the active account data
   *
   * Checks auth status first and redirects to lock screen if hash key is expired
   *
   * @returns {Promise<ActiveAccount | null>} The active account or null if not found
   */
  fetchActiveAccount: async () => {
    set({ isLoadingAccount: true, accountError: null });

    try {
      // Via the store funnel so an auto-lock here soft-locks atomically
      // rather than racing a navigation reset
      const authStatus = await get().getAuthStatus();

      // Block sensitive data while expired/locked (funnel already navigated)
      if (
        authStatus === AUTH_STATUS.HASH_KEY_EXPIRED ||
        authStatus === AUTH_STATUS.LOCKED
      ) {
        set({ isLoadingAccount: false });
        return null;
      }

      // Use the freshly fetched authStatus for consistency
      const activeAccount = await getActiveAccount(authStatus);
      set({ account: activeAccount, isLoadingAccount: false });
      return activeAccount;
    } catch (error) {
      logger.error(
        "useAuthenticationStore.fetchActiveAccount",
        "Failed to fetch active account",
        error,
      );
      set({
        accountError: getUserFacingError(
          error,
          "authStore.error.failedToLoadAccount",
        ),
        isLoadingAccount: false,
      });
      return null;
    }
  },

  /**
   * Refreshes the active account data
   *
   * @returns {Promise<ActiveAccount | null>} The active account or null if not found
   */
  refreshActiveAccount: () => get().fetchActiveAccount(),

  /**
   * Sets the navigation reference for navigation actions
   *
   * @param {NavigationContainerRef<RootStackParamList>} ref - The navigation reference
   */
  setNavigationRef: (ref) => {
    set({ navigationRef: ref });
  },

  /**
   * Renames an account
   *
   * @param {RenameAccountParams} params - The rename account parameters
   */
  renameAccount: async (params) => {
    set({ isRenamingAccount: true });

    try {
      await renameAccount(params);
      await Promise.all([get().fetchActiveAccount(), get().getAllAccounts()]);
      set({ isRenamingAccount: false });
    } catch (error) {
      logger.error("renameAccount", "Failed to rename account", error);

      set({
        error: getUserFacingError(
          error,
          "authStore.error.failedToRenameAccount",
        ),
        isRenamingAccount: false,
      });
    }
  },

  /**
   * Gets all accounts and updates the store
   *
   * @returns {Promise<void>}
   */
  getAllAccounts: async () => {
    set({ isLoadingAllAccounts: true });

    try {
      const allAccounts = await getAllAccounts();
      set({ allAccounts });
    } catch (error) {
      logger.error(
        "useAuthenticationStore.getAllAccounts",
        "Failed to get all accounts",
        error,
      );
      set({
        error: getUserFacingError(
          error,
          "authStore.error.failedToGetAllAccounts",
        ),
        isLoadingAllAccounts: false,
      });
    } finally {
      set({ isLoadingAllAccounts: false });
    }
  },

  createAccount: async (password: string) => {
    set({ isCreatingAccount: true, error: null });

    try {
      await createAccount(password);

      // The new account becomes active: drop the previous account's data so
      // nothing (e.g. priced balances) carries over into its first render.
      // Same wallet, so the other accounts' list totals stay valid.
      clearAccountData({ keepAccountsFiatTotals: true });

      await Promise.all([get().getAllAccounts(), get().fetchActiveAccount()]);

      // account.created on the creation-success path with the real post-creation
      // count (matches the extension's addAccount.fulfilled -> allAccounts.length).
      // Replaces the former tap-time emit in ManageAccounts, which over-counted
      // abandoned add flows.
      analytics.track(AnalyticsEvent.ACCOUNT_SCREEN_ADD_ACCOUNT, {
        number_of_accounts: get().allAccounts.length,
      });

      set({ isCreatingAccount: false, error: null });
    } catch (error) {
      logger.error(
        "useAuthenticationStore.createAccount",
        "Failed to create account",
        error,
      );
      set({
        error: getUserFacingError(
          error,
          "authStore.error.failedToCreateAccount",
        ),
        isCreatingAccount: false,
      });
      throw error;
    }
  },

  selectAccount: async (publicKey: string) => {
    set({ isSwitchingAccount: true, error: null });
    try {
      // Via the store funnel so an auto-lock here soft-locks atomically
      const authStatus = await get().getAuthStatus();
      if (
        authStatus === AUTH_STATUS.HASH_KEY_EXPIRED ||
        authStatus === AUTH_STATUS.LOCKED
      ) {
        set({ isSwitchingAccount: false });
        return;
      }

      // Only clear stale data once the switch is confirmed to proceed —
      // if anything above throws, the previous account's data stays intact.
      // The wallets-list totals survive: same wallet, still valid, and
      // dropping them would flash $0.00 rows in the sheet mid-switch (the
      // switch itself force-refreshes them in the background).
      clearAccountData({ keepAccountsFiatTotals: true });
      await selectAccount(publicKey);
      const activeAccount = await getActiveAccount(authStatus);
      set({ account: activeAccount, isSwitchingAccount: false });
    } catch (error) {
      logger.error(
        "useAuthenticationStore.selectAccount",
        "Failed to select account",
        error,
      );

      set({
        error: getUserFacingError(
          error,
          "authStore.error.failedToSelectAccount",
        ),
        isSwitchingAccount: false,
      });
    }
  },

  getTemporaryStore: async () => getTemporaryStore(get().authStatus),
  clearError: () => {
    set({ error: null });
  },
  clearAccountError: () => {
    set({ accountError: null });
  },

  selectNetwork: async (network: NETWORKS) => {
    await dataStorage.setItem(STORAGE_KEYS.ACTIVE_NETWORK, network);

    set({ network });
  },

  initializeNetwork: (): Promise<void> => loadPersistedNetwork(set),

  getKeyFromKeyManager: async (
    password: string,
    activeAccountId?: string | null,
  ) => getKeyFromKeyManager(password, activeAccountId),

  importSecretKey: async (params: ImportSecretKeyParams) => {
    set({ isLoading: true, error: null });

    try {
      await importSecretKeyLocal(params, get().authStatus);

      // The imported account becomes active: drop the previous account's
      // data so nothing (e.g. priced balances) carries over into its first
      // render. Same wallet, so the other accounts' list totals stay valid.
      clearAccountData({ keepAccountsFiatTotals: true });

      await Promise.all([get().getAllAccounts(), get().fetchActiveAccount()]);

      set({ isLoading: false, error: null });
    } catch (error) {
      logger.error(
        "useAuthenticationStore.importSecretKey",
        "Failed to import secret key",
        error,
      );
      set({
        error: getUserFacingError(
          error,
          "authStore.error.failedToImportSecretKey",
        ),
        isLoading: false,
      });

      throw error;
    }
  },

  devResetAppAuth: () => {
    if (!__DEV__) {
      return;
    }

    set({ ...initialState });
    dataStorage.clear();
    get().logout();
  },

  setSignInMethod: (method: LoginType) => {
    set({ signInMethod: method });
  },
}));

/**
 * Returns the mnemonic phrase from the unlocked temporary store,
 * or null when the wallet is not fully authenticated (AUTHENTICATED),
 * locked, or the store is unavailable.
 */
export const getActiveMnemonicPhrase = async (): Promise<string | null> => {
  if (
    useAuthenticationStore.getState().authStatus !== AUTH_STATUS.AUTHENTICATED
  ) {
    return null;
  }
  try {
    const store = await getTemporaryStore(
      useAuthenticationStore.getState().authStatus,
    );
    // Re-check after the async decrypt: a lock (soft-lock / auto-lock) may have
    // landed while awaiting SecureStorage. If so, do NOT return the pre-lock
    // mnemonic — otherwise getAuthKeypair could derive and re-cache a signing
    // key after softLock() already cleared the cache (TOCTOU race).
    if (
      useAuthenticationStore.getState().authStatus !== AUTH_STATUS.AUTHENTICATED
    ) {
      return null;
    }
    return store?.mnemonicPhrase ?? null;
  } catch (error) {
    // Unreachable today (getTemporaryStore is itself total), but keep the guard
    // so a future throwing edit surfaces in Sentry instead of masquerading as a
    // normal locked session with an empty breadcrumb trail.
    logger.error(
      "getActiveMnemonicPhrase",
      "Failed to read active mnemonic",
      error,
    );
    return null;
  }
};

// Short-TTL memo + in-flight dedup for the session-validity funnel result.
// getAuthKeypair runs isSessionAuthValid on every call — per backend request
// once the JWT interceptor is wired — and each funnel run is ~5 keychain reads.
// The in-flight promise collapses a near-simultaneous burst (balances + prices
// + history on unlock) to one run; the value memo collapses sequential calls
// within the window.
//
// Tradeoff: a transition detected ONLY by the funnel (auto-lock timer elapse,
// hash hard-expiry) is reflected at this gate up to SESSION_AUTH_VALID_TTL_MS
// late. That is bounded and immaterial in practice (auto-lock windows are
// minutes to hours) and does not leak key material: explicit lock/logout/wipe
// paths clear the keypair cache AND flip in-memory authStatus, so during a
// stale-true memo getAuthKeypair's warm-cache path finds an empty cache and its
// derive path is blocked by getActiveMnemonicPhrase's AUTHENTICATED gate.
export const SESSION_AUTH_VALID_TTL_MS = 1000;
let sessionAuthValidMemo: { value: boolean; expiresAt: number } | null = null;
let sessionAuthValidInFlight: Promise<boolean> | null = null;

/** Drops the isSessionAuthValid memo (tests + any caller needing a fresh read). */
export const clearSessionAuthValidMemo = (): void => {
  sessionAuthValidMemo = null;
};

/**
 * Session-validity gate for backend auth-key use. Delegates to the authoritative
 * `getAuthStatus()` funnel — the single source of truth for lock transitions —
 * so it evaluates account existence, persisted LOCKED, hash-key hard-expiry AND
 * the auto-lock timer (`backgroundedAt` + `autoLockTimer`), rather than
 * re-implementing a subset. Result is memoized for SESSION_AUTH_VALID_TTL_MS
 * (see above). Does not decrypt the temporary store (no scrypt); secure-storage
 * reads plus at most one throttled hash-key re-anchor write per hour on the
 * active path.
 */
export const isSessionAuthValid = async (): Promise<boolean> => {
  const memo = sessionAuthValidMemo;
  if (memo && Date.now() < memo.expiresAt) return memo.value;

  if (!sessionAuthValidInFlight) {
    sessionAuthValidInFlight = (async () => {
      try {
        const value = (await getAuthStatus()) === AUTH_STATUS.AUTHENTICATED;
        sessionAuthValidMemo = {
          value,
          expiresAt: Date.now() + SESSION_AUTH_VALID_TTL_MS,
        };
        return value;
      } finally {
        sessionAuthValidInFlight = null;
      }
    })();
  }
  return sessionAuthValidInFlight;
};
