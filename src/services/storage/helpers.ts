import { SENSITIVE_STORAGE_KEYS, STORAGE_KEYS } from "config/constants";
import { HashKey } from "config/types";
import {
  dataStorage,
  secureDataStorage,
} from "services/storage/storageFactory";

/**
 * Clears the hash key, temporary store, and derived key cache from secure storage.
 *
 * Deliberately does NOT touch the screenshot DEK: this also runs on non-wipe
 * paths (signUp/importWallet via clearAllData, and the repeated-decryption-failure
 * guard in getTemporaryStore) where browser tabs, cookies, and screenshot files
 * all survive. The DEK is independent of wallet key material and is cleared on
 * the logout-wipe path alongside clearAllWebViewData.
 */
const clearTemporaryData = async (): Promise<void> => {
  await Promise.all([
    secureDataStorage.remove(SENSITIVE_STORAGE_KEYS.HASH_KEY),
    secureDataStorage.remove(SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE),
    secureDataStorage.remove(SENSITIVE_STORAGE_KEYS.DERIVED_KEY),
  ]);
};

/**
 * Clears all non-sensitive data except network preference, custom token list, and collectibles list
 */
const clearNonSensitiveData = async (): Promise<void> => {
  const keysToClear = Object.values(STORAGE_KEYS).filter(
    (key) =>
      ![
        STORAGE_KEYS.ACTIVE_NETWORK,
        STORAGE_KEYS.CUSTOM_TOKEN_LIST,
        STORAGE_KEYS.COLLECTIBLES_LIST,
        STORAGE_KEYS.HAS_SEEN_BIOMETRICS_ENABLE_SCREEN,
        // Decided once at first launch; clearing them would re-evaluate a
        // fresh install as an existing user.
        STORAGE_KEYS.REBRAND_ANNOUNCEMENT_STATUS,
        STORAGE_KEYS.ETHENA_LAUNCH_PROMO_STATUS,
        // Dismissal is per install, as in the extension, so a banner the
        // user closed stays closed after a wallet wipe.
        STORAGE_KEYS.DISMISSED_PROMO_BANNER_IDS,
      ].includes(key),
  );

  await Promise.all(keysToClear.map((key) => dataStorage.remove(key)));
};

/**
 * Get the hash key from secure storage
 */
const getHashKey = async (): Promise<HashKey | null> => {
  const hashKey = await secureDataStorage.getItem(
    SENSITIVE_STORAGE_KEYS.HASH_KEY,
  );

  return hashKey ? (JSON.parse(hashKey) as HashKey) : null;
};

export { clearTemporaryData, clearNonSensitiveData, getHashKey };
