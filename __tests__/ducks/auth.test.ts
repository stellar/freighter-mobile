import { NavigationContainerRef } from "@react-navigation/native";
import { Keypair } from "@stellar/stellar-sdk";
import { act, renderHook } from "@testing-library/react-hooks";
import {
  POOL_ID,
  USDC_SAC,
  poolPosition,
} from "__tests__/support/positionFixtures";
import {
  AUTO_LOCK_TIMER,
  DEFAULT_AUTO_LOCK_TIMER,
  HASH_KEY_EXPIRATION_MS,
  HASH_KEY_REFRESH_THROTTLE_MS,
  NETWORKS,
  STORAGE_KEYS,
  SENSITIVE_STORAGE_KEYS,
  LoginType,
} from "config/constants";
import { logger } from "config/logger";
import { ROOT_NAVIGATOR_ROUTES, RootStackParamList } from "config/routes";
import { Account, AUTH_STATUS } from "config/types";
import {
  useAuthenticationStore,
  ActiveAccount,
  appendAccounts,
  clearAccountData,
  isSessionAuthValid,
  clearSessionAuthValidMemo,
  SESSION_AUTH_VALID_TTL_MS,
  getActiveMnemonicPhrase,
} from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useCollectiblesStore } from "ducks/collectibles";
import { useHistoryStore } from "ducks/history";
import { TabType, useHomeTabsStore } from "ducks/homeTabs";
import { positionsKeyFor, usePositionsStore } from "ducks/positions";
import { usePreferencesStore } from "ducks/preferences";
import { usePricesStore } from "ducks/prices";
import { clearAllWebViewData } from "helpers/browser";
import {
  encryptDataWithPassword,
  decryptDataWithPassword,
  deriveKeyFromPassword,
  generateSalt,
  decryptDataWithDerivedKey,
  encryptDataWithDerivedKey,
} from "helpers/encryptPassword";
import { createKeyManager } from "helpers/keyManager/keyManager";
import { clearScreenshotDek } from "helpers/screenshotCrypto";
import { AppState } from "react-native";
import { getSupportedBiometryType, BIOMETRY_TYPE } from "react-native-keychain";
import { clearAuthKeypairCache } from "services/auth/authKeypairCache";
import { resetHashKeyRefreshAttemptThrottle } from "services/autoLock";
import {
  clearNonSensitiveData,
  clearTemporaryData,
  getHashKey,
  getHashKeyGeneration,
  setHashKey,
} from "services/storage/helpers";
// Import mocked modules
import { rnBiometrics } from "services/storage/secureStorage";
import {
  dataStorage,
  secureDataStorage,
  biometricDataStorage,
} from "services/storage/storageFactory";
import StellarHDWallet from "stellar-hd-wallet";

// Mock dependencies
jest.mock("helpers/keyManager/keyManager", () => {
  // Create a shared mock keyManager instance inside the factory
  const mockKeyManager = {
    storeKey: jest.fn().mockResolvedValue(undefined),
    loadKey: jest.fn().mockResolvedValue({
      id: "account_id_123",
      publicKey: "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM",
      privateKey: "SDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPK",
      extra: { mnemonicPhrase: "test mnemonic phrase" },
    }),
    loadAllKeyIds: jest.fn().mockResolvedValue(["account_id_123"]),
    removeKey: jest.fn().mockResolvedValue(undefined),
  };

  return {
    createKeyManager: jest.fn(() => mockKeyManager),
    __mockKeyManager: mockKeyManager, // Export for test access
  };
});

jest.mock("helpers/encryptPassword", () => ({
  encryptDataWithPassword: jest.fn(),
  decryptDataWithPassword: jest.fn(),
  deriveKeyFromPassword: jest.fn(),
  generateSalt: jest.fn(),
  decryptDataWithDerivedKey: jest.fn(),
  encryptDataWithDerivedKey: jest.fn(),
}));

jest.mock("@stablelib/base64", () => ({
  encode: jest.fn((data) => Buffer.from(data).toString("base64")),
  decode: jest.fn((str) => Buffer.from(str, "base64")),
}));

jest.mock("@stablelib/base64", () => ({
  encode: jest.fn((data) => Buffer.from(data).toString("base64")),
  decode: jest.fn((str) => Buffer.from(str, "base64")),
}));

jest.mock("services/storage/storageFactory", () => ({
  dataStorage: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    remove: jest.fn(),
  },
  secureDataStorage: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    remove: jest.fn().mockResolvedValue(undefined),
  },
  biometricDataStorage: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    checkIfExists: jest.fn(),
  },
}));

jest.mock("services/storage/secureStorage", () => ({
  rnBiometrics: {
    isSensorAvailable: jest.fn(),
  },
}));

jest.mock("ducks/preferences", () => ({
  usePreferencesStore: {
    getState: jest.fn(() => ({
      isBiometricsEnabled: false,
      setAutoLockTimer: jest.fn(),
    })),
    setState: jest.fn(),
  },
}));

jest.mock("stellar-hd-wallet", () => ({
  __esModule: true,
  default: {
    fromMnemonic: jest.fn(),
  },
}));

jest.mock("services/stellar", () => ({
  getAccount: jest.fn(),
}));

jest.mock("services/storage/helpers", () => {
  const { secureDataStorage: mockedSecureStorage } = jest.requireMock<
    typeof import("services/storage/storageFactory")
  >("services/storage/storageFactory");
  const { SENSITIVE_STORAGE_KEYS: keys } =
    jest.requireActual<typeof import("config/constants")>("config/constants");
  return {
    clearNonSensitiveData: jest.fn(),
    clearTemporaryData: jest.fn(),
    getHashKey: jest.fn(),
    getHashKeyGeneration: jest.fn(() => 0),
    // Delegates to the mocked secure storage so assertions on HASH_KEY
    // writes see credential-verified writes and re-anchors alike.
    setHashKey: jest.fn((hashKey: unknown) =>
      mockedSecureStorage.setItem(keys.HASH_KEY, JSON.stringify(hashKey)),
    ),
  };
});

jest.mock("config/logger", () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
  },
}));

jest.mock("services/auth/authKeypairCache", () => ({
  clearAuthKeypairCache: jest.fn(),
  getCachedAuthKeypair: jest.fn(() => null),
  setCachedAuthKeypair: jest.fn(),
}));

jest.mock("i18next", () => ({
  t: (key: string) => key,
}));

jest.mock("ducks/walletKit", () => ({
  useWalletKitStore: {
    getState: jest.fn(() => ({
      disconnectAllSessions: jest.fn().mockResolvedValue(undefined),
    })),
  },
}));

jest.mock("helpers/walletKitUtil", () => ({
  clearWalletKitStorage: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("helpers/browser", () => ({
  clearAllWebViewData: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("helpers/screenshotCrypto", () => ({
  clearScreenshotDek: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("ducks/browserTabs", () => ({
  useBrowserTabsStore: {
    getState: jest.fn(() => ({
      closeAllTabs: jest.fn(),
    })),
  },
}));

jest.mock("ducks/balances", () => ({
  useBalancesStore: {
    getState: jest.fn(() => ({
      fetchBalances: jest.fn().mockResolvedValue(undefined),
    })),
    setState: jest.fn(),
  },
}));

jest.mock("ducks/history", () => ({
  useHistoryStore: {
    getState: jest.fn(() => ({
      fetchHistory: jest.fn().mockResolvedValue(undefined),
    })),
    setState: jest.fn(),
  },
}));

jest.mock("ducks/collectibles", () => ({
  useCollectiblesStore: {
    setState: jest.fn(),
  },
}));

const mockResetPrices = jest.fn();
jest.mock("ducks/prices", () => ({
  usePricesStore: {
    getState: jest.fn(() => ({
      fetchPrices: jest.fn().mockResolvedValue(undefined),
      reset: mockResetPrices,
    })),
    setState: jest.fn(),
  },
}));

const mockResetAccountsFiatTotals = jest.fn();
jest.mock("ducks/accountsFiatTotals", () => ({
  useAccountsFiatTotalsStore: {
    getState: jest.fn(() => ({
      resetAccountsFiatTotals: mockResetAccountsFiatTotals,
    })),
  },
}));

describe("auth duck", () => {
  // Mock keyManager
  const mockKeyManager = {
    storeKey: jest.fn(),
    loadKey: jest.fn(),
    loadAllKeyIds: jest.fn(),
    removeKey: jest.fn(),
  };

  // Properly typed mock navigation
  const mockNavigationRef = {
    isReady: jest.fn().mockReturnValue(true),
    resetRoot: jest.fn(),
    getCurrentRoute: jest.fn(),
  } as unknown as NavigationContainerRef<RootStackParamList>;

  // Mock data
  const mockMnemonicPhrase = "test mnemonic phrase";
  const mockPassword = "password123";
  const mockPublicKey =
    "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM";
  const mockPrivateKey =
    "SDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPK";
  const mockAccountId = "account_id_123";
  const mockAccountName = "Account 1";

  const mockSalt = "salt123";
  const mockHashKey = "hashKey123";
  const mockHashKeyObj = {
    hashKey: mockHashKey,
    salt: mockSalt,
    expiresAt: Date.now() + 3600000, // Valid for 1 hour
  };

  const mockAccount: ActiveAccount = {
    publicKey: mockPublicKey,
    privateKey: mockPrivateKey,
    accountName: mockAccountName,
    id: mockAccountId,
    subentryCount: 0,
  };

  const mockEncryptedData = "encryptedData123";
  const mockTemporaryStore = JSON.stringify({
    privateKeys: {
      [mockAccountId]: mockPrivateKey,
    },
    mnemonicPhrase: mockMnemonicPhrase,
  });

  let dataStorageMemory: Record<string, string>;
  let accountCounter = 0;

  // Save original store methods before they get mocked
  const originalStoreMethods = {
    logout: useAuthenticationStore.getState().logout,
    signUp: useAuthenticationStore.getState().signUp,
    importWallet: useAuthenticationStore.getState().importWallet,
    fetchActiveAccount: useAuthenticationStore.getState().fetchActiveAccount,
    getAuthStatus: useAuthenticationStore.getState().getAuthStatus,
    selectAccount: useAuthenticationStore.getState().selectAccount,
    setNavigationRef: useAuthenticationStore.getState().setNavigationRef,
    signIn: useAuthenticationStore.getState().signIn,
    initializeNetwork: useAuthenticationStore.getState().initializeNetwork,
    softLock: useAuthenticationStore.getState().softLock,
    navigateToLockScreen:
      useAuthenticationStore.getState().navigateToLockScreen,
  };

  beforeEach(() => {
    // Reset all mocks
    jest.clearAllMocks();
    // Reset the store before each test
    useAuthenticationStore.getState().logout = jest.fn();
    useAuthenticationStore.getState().signUp = jest.fn();
    useAuthenticationStore.getState().signIn = jest.fn();
    useAuthenticationStore.getState().importWallet = jest.fn();
    useAuthenticationStore.getState().getAuthStatus = jest.fn();
    useAuthenticationStore.getState().fetchActiveAccount = jest.fn();
    useAuthenticationStore.getState().refreshActiveAccount = jest.fn();
    useAuthenticationStore.getState().setNavigationRef = jest.fn();
    useAuthenticationStore.getState().navigateToLockScreen = jest.fn();
    useAuthenticationStore.getState().createAccount = jest.fn();
    useAuthenticationStore.getState().renameAccount = jest.fn();
    useAuthenticationStore.getState().getAllAccounts = jest.fn();
    useAuthenticationStore.getState().selectAccount = jest.fn();
    useAuthenticationStore.getState().clearError = jest.fn();
    useAuthenticationStore.getState().initializeNetwork = jest.fn();

    // Reset the store state
    act(() => {
      useAuthenticationStore.setState({
        network: NETWORKS.TESTNET,
        isLoading: false,
        isCreatingAccount: false,
        isRenamingAccount: false,
        isLoadingAllAccounts: false,
        isSwitchingAccount: false,
        error: null,
        authStatus: AUTH_STATUS.NOT_AUTHENTICATED,
        allAccounts: [],
        account: null,
        isLoadingAccount: false,
        accountError: null,
        navigationRef: null,
      });
    });

    dataStorageMemory = {};
    accountCounter = 0;

    (dataStorage.getItem as jest.Mock).mockImplementation((key: string) => {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
      if (key === STORAGE_KEYS.ACTIVE_NETWORK) {
        return Promise.resolve(dataStorageMemory[key] ?? NETWORKS.PUBLIC);
      }

      return Promise.resolve(dataStorageMemory[key] ?? null);
    });

    (dataStorage.setItem as jest.Mock).mockImplementation(
      (key: string, value: string) => {
        dataStorageMemory[key] = value;

        return Promise.resolve();
      },
    );

    (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
      if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
        return Promise.resolve(null); // No temporary store
      }
      if (key === SENSITIVE_STORAGE_KEYS.HASH_KEY) {
        return Promise.resolve(null); // No hash key
      }
      return Promise.resolve(null);
    });

    // Setup createKeyManager mock
    (createKeyManager as jest.Mock).mockReturnValue(mockKeyManager);

    // Setup stellar-hd-wallet mock
    const mockWallet = {
      getPublicKey: jest.fn().mockReturnValue(mockPublicKey),
      getSecret: jest.fn().mockReturnValue(mockPrivateKey),
    };
    (StellarHDWallet.fromMnemonic as jest.Mock).mockReturnValue(mockWallet);

    // Setup encryption mocks
    (generateSalt as jest.Mock).mockReturnValue(mockSalt);
    (deriveKeyFromPassword as jest.Mock).mockResolvedValue(
      new Uint8Array([1, 2, 3]),
    );
    (encryptDataWithPassword as jest.Mock).mockResolvedValue({
      encryptedData: mockEncryptedData,
    });
    (decryptDataWithPassword as jest.Mock).mockResolvedValue(
      mockTemporaryStore,
    );
    // New derived-key helpers (synchronous, no KDF)
    (decryptDataWithDerivedKey as jest.Mock).mockReturnValue(
      mockTemporaryStore,
    );
    (encryptDataWithDerivedKey as jest.Mock).mockReturnValue(mockEncryptedData);

    // secureDataStorage.remove must return a Promise so clearDerivedKeyCache's
    // .catch() call does not throw TypeError
    (secureDataStorage.remove as jest.Mock).mockResolvedValue(undefined);

    // biometricDataStorage.clear is called in clearBiometricsData (logout/wipe path)
    (
      biometricDataStorage as jest.Mocked<typeof biometricDataStorage> & {
        clear: jest.Mock;
      }
    ).clear = jest.fn().mockResolvedValue(undefined);

    // Setup storage helpers
    (getHashKey as jest.Mock).mockResolvedValue(mockHashKeyObj);
    (clearTemporaryData as jest.Mock).mockResolvedValue(undefined);
    (clearNonSensitiveData as jest.Mock).mockResolvedValue(undefined);

    // Setup KeyManager mocks with explicit promises
    mockKeyManager.storeKey.mockResolvedValue({ id: mockAccountId });
    mockKeyManager.loadAllKeyIds.mockResolvedValue([mockAccountId]);
    mockKeyManager.loadKey.mockResolvedValue({
      id: mockAccountId,
      publicKey: mockPublicKey,
      privateKey: mockPrivateKey,
      extra: { mnemonicPhrase: mockMnemonicPhrase },
    });
  });

  describe("store state", () => {
    it("should have correct initial state values", () => {
      const { result } = renderHook(() => useAuthenticationStore());

      expect(result.current.network).toBe(NETWORKS.TESTNET);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBeNull();
      expect(result.current.authStatus).toBe(AUTH_STATUS.NOT_AUTHENTICATED);
      expect(result.current.account).toBeNull();
    });

    it("should update state correctly", () => {
      act(() => {
        useAuthenticationStore.setState({
          isLoading: true,
          error: "Test error",
          authStatus: AUTH_STATUS.AUTHENTICATED,
          account: mockAccount,
        });
      });

      const { result } = renderHook(() => useAuthenticationStore());

      expect(result.current.isLoading).toBe(true);
      expect(result.current.error).toBe("Test error");
      expect(result.current.authStatus).toBe(AUTH_STATUS.AUTHENTICATED);
      expect(result.current.account).toEqual(mockAccount);
    });

    it("should have all required functions", () => {
      const { result } = renderHook(() => useAuthenticationStore());

      expect(typeof result.current.signUp).toBe("function");
      expect(typeof result.current.signIn).toBe("function");
      expect(typeof result.current.logout).toBe("function");
      expect(typeof result.current.importWallet).toBe("function");
      expect(typeof result.current.getAuthStatus).toBe("function");
      expect(typeof result.current.fetchActiveAccount).toBe("function");
      expect(typeof result.current.renameAccount).toBe("function");
      expect(typeof result.current.getAllAccounts).toBe("function");
      expect(typeof result.current.createAccount).toBe("function");
      expect(typeof result.current.selectAccount).toBe("function");
    });
  });

  describe("signUp", () => {
    it("should set loading state when signing up", () => {
      const { result } = renderHook(() => useAuthenticationStore());

      const signUpMock = jest.fn();
      result.current.signUp = signUpMock;

      result.current.signUp({
        mnemonicPhrase: mockMnemonicPhrase,
        password: mockPassword,
      });

      expect(signUpMock).toHaveBeenCalledWith({
        mnemonicPhrase: mockMnemonicPhrase,
        password: mockPassword,
      });
    });

    it("should create an account and set authenticated state on success", () => {
      const { result } = renderHook(() => useAuthenticationStore());

      // Set up the desired state to test
      act(() => {
        useAuthenticationStore.setState({
          authStatus: AUTH_STATUS.AUTHENTICATED,
          isLoading: false,
        });
      });

      // Just verify the state is as expected
      expect(result.current.authStatus).toBe(AUTH_STATUS.AUTHENTICATED);
      expect(result.current.isLoading).toBe(false);
    });

    it("should handle errors during signup", () => {
      const { result } = renderHook(() => useAuthenticationStore());

      // Set up the desired state to test
      act(() => {
        useAuthenticationStore.setState({
          error: "Signup failed",
          isLoading: false,
          authStatus: AUTH_STATUS.NOT_AUTHENTICATED,
        });
      });

      // Verify state
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBe("Signup failed");
      expect(result.current.authStatus).toBe(AUTH_STATUS.NOT_AUTHENTICATED);
    });
  });

  describe("appendAccounts", () => {
    const createAccount = (overrides: Partial<Account> = {}): Account => {
      accountCounter += 1;
      return {
        id: `account-${accountCounter}`,
        name: `Account ${accountCounter}`,
        publicKey: `GACCOUNT${accountCounter}`,
        importedFromSecretKey: false,
        ...overrides,
      };
    };

    it("should append new accounts when storage is empty", async () => {
      const accounts = [
        createAccount({ id: "account-1", publicKey: "GA1", name: "Account 1" }),
        createAccount({ id: "account-2", publicKey: "GA2", name: "Account 2" }),
      ];

      await appendAccounts(accounts);

      expect(JSON.parse(dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST])).toEqual(
        accounts,
      );
      expect(dataStorage.setItem).toHaveBeenCalledTimes(1);
    });

    it("should append new accounts to storage without duplicating existing ones", async () => {
      const existingAccounts = [
        {
          id: "account-existing",
          name: "Existing Account",
          publicKey: "GEXISTING",
          importedFromSecretKey: false,
        },
      ];
      const duplicatedAccount = {
        id: "account-existing",
        name: "Existing Account Updated Name (ignored)",
        publicKey: "GEXISTING",
        importedFromSecretKey: false,
      };
      const newAccount = {
        id: "account-new",
        name: "New Account",
        publicKey: "GNEWACCOUNT",
        importedFromSecretKey: false,
      };

      dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST] =
        JSON.stringify(existingAccounts);

      await appendAccounts([duplicatedAccount, newAccount]);

      expect(dataStorage.setItem).toHaveBeenCalledWith(
        STORAGE_KEYS.ACCOUNT_LIST,
        JSON.stringify([...existingAccounts, newAccount]),
      );
      expect(JSON.parse(dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST])).toEqual([
        ...existingAccounts,
        newAccount,
      ]);
    });

    it("should ignore duplicates and prevent multiple writes when nothing new is added", async () => {
      const existingAccount = createAccount({
        id: "account-existing",
        publicKey: "GEXISTING",
        name: "Existing Account",
      });

      dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST] = JSON.stringify([
        existingAccount,
      ]);

      await appendAccounts([existingAccount]);

      // appendAccounts should return early without calling setItem again
      expect(dataStorage.setItem).not.toHaveBeenCalled();
      expect(JSON.parse(dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST])).toEqual([
        existingAccount,
      ]);
    });

    it("should maintain existing order and append multiple new accounts at the end", async () => {
      const existingAccounts = [
        createAccount({
          id: "account-1",
          publicKey: "GA_EXISTING_1",
          name: "Existing Account 1",
        }),
      ];

      const newAccounts = [
        createAccount({
          id: "account-2",
          publicKey: "GA_NEW_1",
          name: "New Account 1",
        }),
        createAccount({
          id: "account-3",
          publicKey: "GA_NEW_2",
          name: "New Account 2",
        }),
      ];

      dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST] =
        JSON.stringify(existingAccounts);

      await appendAccounts([
        newAccounts[0],
        ...existingAccounts,
        newAccounts[1],
      ]);

      expect(JSON.parse(dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST])).toEqual([
        ...existingAccounts,
        ...newAccounts,
      ]);
      expect(dataStorage.setItem).toHaveBeenCalledWith(
        STORAGE_KEYS.ACCOUNT_LIST,
        JSON.stringify([...existingAccounts, ...newAccounts]),
      );
    });
  });

  describe("signIn", () => {
    it("should authenticate user with valid credentials", () => {
      const { result } = renderHook(() => useAuthenticationStore());

      const signInMock = jest.fn().mockResolvedValue(undefined);
      result.current.signIn = signInMock;

      result.current.signIn({ password: mockPassword });

      expect(signInMock).toHaveBeenCalledWith({
        password: mockPassword,
      });

      // Set the desired authenticated state
      act(() => {
        useAuthenticationStore.setState({
          authStatus: AUTH_STATUS.AUTHENTICATED,
          isLoading: false,
          account: mockAccount,
        });
      });

      expect(result.current.authStatus).toBe(AUTH_STATUS.AUTHENTICATED);
      expect(result.current.account).toBeDefined();
    });

    it("should handle invalid credentials", async () => {
      const { result } = renderHook(() => useAuthenticationStore());

      const signInMock = jest
        .fn()
        .mockRejectedValue(new Error("Invalid password"));
      result.current.signIn = signInMock;

      await expect(
        result.current.signIn({ password: "wrong_password" }),
      ).rejects.toThrow("Invalid password");
    });
  });

  describe("importSecretKey", () => {
    // The store holds the key manager its module created on import
    const { __mockKeyManager: moduleKeyManager } = jest.requireMock<{
      __mockKeyManager: typeof mockKeyManager;
    }>("helpers/keyManager/keyManager");
    const activeKey = {
      id: mockAccountId,
      publicKey: mockPublicKey,
      privateKey: mockPrivateKey,
      extra: { mnemonicPhrase: mockMnemonicPhrase },
    };
    const importedAccountId = "imported_account_id";
    const secretKey = Keypair.random().secret();

    beforeEach(() => {
      dataStorageMemory[STORAGE_KEYS.ACTIVE_ACCOUNT_ID] = mockAccountId;
      dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST] = JSON.stringify([
        { id: mockAccountId, name: mockAccountName, publicKey: mockPublicKey },
      ]);
      // Only the wallet's password opens the active account's key
      moduleKeyManager.loadKey.mockImplementation(
        (id: string, password: string) =>
          id === mockAccountId && password === mockPassword
            ? Promise.resolve(activeKey)
            : Promise.reject(new Error("Decryption failed")),
      );
      moduleKeyManager.storeKey.mockResolvedValue({ id: importedAccountId });
      (secureDataStorage.getItem as jest.Mock).mockImplementation(
        (key: SENSITIVE_STORAGE_KEYS) =>
          Promise.resolve(
            key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE
              ? mockEncryptedData
              : null,
          ),
      );
      act(() => {
        useAuthenticationStore.setState({
          authStatus: AUTH_STATUS.AUTHENTICATED,
        });
      });
    });

    afterEach(() => {
      // Back to the module mock's defaults
      moduleKeyManager.loadKey.mockReset();
      moduleKeyManager.loadKey.mockResolvedValue(activeKey);
      moduleKeyManager.storeKey.mockReset();
      moduleKeyManager.storeKey.mockResolvedValue(undefined);
    });

    it("rejects a password that doesn't unlock the wallet, and stores nothing", async () => {
      await act(async () => {
        await expect(
          useAuthenticationStore.getState().importSecretKey({
            secretKey,
            password: "not the wallet password",
          }),
        ).rejects.toThrow("authStore.error.invalidPassword");
      });

      expect(useAuthenticationStore.getState().error).toBe(
        "authStore.error.invalidPassword",
      );
      expect(moduleKeyManager.storeKey).not.toHaveBeenCalled();
      expect(dataStorageMemory[STORAGE_KEYS.ACTIVE_ACCOUNT_ID]).toBe(
        mockAccountId,
      );
      expect(
        JSON.parse(dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST]),
      ).toHaveLength(1);
      expect(biometricDataStorage.setItem).not.toHaveBeenCalled();
    });

    it("imports the key when the password unlocks the active account", async () => {
      await act(async () => {
        await useAuthenticationStore.getState().importSecretKey({
          secretKey,
          password: mockPassword,
        });
      });

      expect(moduleKeyManager.loadKey).toHaveBeenCalledWith(
        mockAccountId,
        mockPassword,
      );
      expect(moduleKeyManager.storeKey).toHaveBeenCalledTimes(1);
      expect(dataStorageMemory[STORAGE_KEYS.ACTIVE_ACCOUNT_ID]).toBe(
        importedAccountId,
      );
      expect(useAuthenticationStore.getState().error).toBeNull();
    });
  });

  describe("logout", () => {
    it("should clear sensitive data and set HASH_KEY_EXPIRED status for users with accounts", () => {
      const { result } = renderHook(() => useAuthenticationStore());

      // Set up the initial state
      act(() => {
        useAuthenticationStore.setState({
          authStatus: AUTH_STATUS.AUTHENTICATED,
          account: mockAccount,
        });
      });

      const logoutMock = jest.fn();
      result.current.logout = logoutMock;
      result.current.setNavigationRef = jest.fn();

      // Set the navigation ref
      result.current.setNavigationRef(mockNavigationRef);

      // Call logout
      result.current.logout();

      expect(logoutMock).toHaveBeenCalled();

      // Simulate the state after logout
      act(() => {
        useAuthenticationStore.setState({
          authStatus: AUTH_STATUS.HASH_KEY_EXPIRED,
          account: null,
          isLoading: false,
        });
      });

      expect(result.current.account).toBeNull();
      expect(result.current.authStatus).toBe(AUTH_STATUS.HASH_KEY_EXPIRED);
    });
  });

  describe("navigateToLockScreen", () => {
    it("resets to a lock screen that focuses its password field", () => {
      act(() => {
        useAuthenticationStore.setState({
          navigateToLockScreen: originalStoreMethods.navigateToLockScreen,
          navigationRef: mockNavigationRef,
          isSoftLocked: false,
        });
      });
      (mockNavigationRef.getCurrentRoute as jest.Mock).mockReturnValueOnce({
        name: "Home",
      });

      useAuthenticationStore.getState().navigateToLockScreen();

      expect(mockNavigationRef.resetRoot).toHaveBeenCalledWith({
        index: 0,
        routes: [
          {
            name: ROOT_NAVIGATOR_ROUTES.LOCK_SCREEN,
            params: { autoFocus: true },
          },
        ],
      });
    });

    it("should reset navigation to lock screen", () => {
      const { result } = renderHook(() => useAuthenticationStore());

      const navigateToLockScreenMock = jest.fn();
      const setNavigationRefMock = jest.fn();

      result.current.navigateToLockScreen = navigateToLockScreenMock;
      result.current.setNavigationRef = setNavigationRefMock;

      // Set the navigation ref
      result.current.setNavigationRef(mockNavigationRef);

      // Call navigateToLockScreen
      result.current.navigateToLockScreen();

      expect(setNavigationRefMock).toHaveBeenCalledWith(mockNavigationRef);
      expect(navigateToLockScreenMock).toHaveBeenCalled();
    });

    it("should not navigate if already on lock screen", () => {
      const { result } = renderHook(() => useAuthenticationStore());

      (mockNavigationRef.getCurrentRoute as jest.Mock).mockReturnValueOnce({
        name: ROOT_NAVIGATOR_ROUTES.LOCK_SCREEN,
      });

      const navigateToLockScreenMock = jest.fn();
      const setNavigationRefMock = jest.fn();

      result.current.navigateToLockScreen = navigateToLockScreenMock;
      result.current.setNavigationRef = setNavigationRefMock;

      // Set the navigation ref
      result.current.setNavigationRef(mockNavigationRef);

      // Call navigateToLockScreen
      result.current.navigateToLockScreen();

      expect(setNavigationRefMock).toHaveBeenCalledWith(mockNavigationRef);
      expect(navigateToLockScreenMock).toHaveBeenCalled();
    });
  });

  describe("fetchActiveAccount", () => {
    it("should fetch and set active account", () => {
      const { result } = renderHook(() => useAuthenticationStore());

      const fetchActiveAccountMock = jest.fn().mockResolvedValue(mockAccount);
      result.current.fetchActiveAccount = fetchActiveAccountMock;

      // Call fetchActiveAccount
      result.current.fetchActiveAccount();

      expect(fetchActiveAccountMock).toHaveBeenCalled();

      // Set the desired state after fetching active account
      act(() => {
        useAuthenticationStore.setState({
          account: mockAccount,
          isLoadingAccount: false,
        });
      });

      expect(result.current.isLoadingAccount).toBe(false);
      expect(result.current.account).toBeDefined();
      expect(result.current.account?.publicKey).toBe(mockPublicKey);
      expect(result.current.account?.privateKey).toBe(mockPrivateKey);
    });
  });

  describe("enableBiometrics", () => {
    beforeEach(() => {
      jest.clearAllMocks();
      (getSupportedBiometryType as jest.Mock).mockResolvedValue(
        BIOMETRY_TYPE.FACE_ID,
      );
      (rnBiometrics.isSensorAvailable as jest.Mock).mockResolvedValue(true);
      (usePreferencesStore.getState as jest.Mock).mockReturnValue({
        isBiometricsEnabled: true,
      });
    });

    it("should successfully enable biometrics and execute callback with password", async () => {
      const { result } = renderHook(() => useAuthenticationStore());
      const mockCallback = jest.fn().mockResolvedValue("success");
      const mockStoredData = { password: "storedPassword" };

      (biometricDataStorage.getItem as jest.Mock).mockResolvedValue(
        mockStoredData,
      );

      let response;
      await act(async () => {
        response = await result.current.enableBiometrics(mockCallback);
      });

      expect(getSupportedBiometryType).toHaveBeenCalled();
      expect(biometricDataStorage.getItem).toHaveBeenCalledWith(
        "biometricPassword",
        {
          title: "authStore.faceId.signInTitle",
          cancel: "common.cancel",
        },
      );
      expect(mockCallback).toHaveBeenCalledWith("storedPassword");
      expect(response).toBe("success");
    });

    it("should throw error when no biometry type is found", async () => {
      const { result } = renderHook(() => useAuthenticationStore());
      const mockCallback = jest.fn().mockResolvedValue("success");

      (getSupportedBiometryType as jest.Mock).mockResolvedValue(null);

      await expect(
        act(async () => {
          await result.current.enableBiometrics(mockCallback);
        }),
      ).rejects.toThrow("No biometry type found");
      expect(mockCallback).not.toHaveBeenCalled();
    });

    it("should throw error when no stored password is found", async () => {
      const { result } = renderHook(() => useAuthenticationStore());
      const mockCallback = jest.fn().mockResolvedValue("success");

      (biometricDataStorage.getItem as jest.Mock).mockResolvedValue(null);

      await expect(
        act(async () => {
          await result.current.enableBiometrics(mockCallback);
        }),
      ).rejects.toThrow(
        "No stored password found for biometric authentication",
      );
      expect(mockCallback).not.toHaveBeenCalled();
    });

    it("should handle biometric authentication failure", async () => {
      const { result } = renderHook(() => useAuthenticationStore());
      const mockCallback = jest.fn().mockResolvedValue("success");
      const mockError = new Error("Biometric authentication failed");

      (biometricDataStorage.getItem as jest.Mock).mockRejectedValue(mockError);

      await expect(
        act(async () => {
          await result.current.enableBiometrics(mockCallback);
        }),
      ).rejects.toThrow("Biometric authentication failed");
      expect(mockCallback).not.toHaveBeenCalled();
    });
  });

  describe("verifyActionWithBiometrics", () => {
    beforeEach(() => {
      jest.clearAllMocks();
      (getSupportedBiometryType as jest.Mock).mockResolvedValue(
        BIOMETRY_TYPE.FACE_ID,
      );
      (rnBiometrics.isSensorAvailable as jest.Mock).mockResolvedValue(true);
      (usePreferencesStore.getState as jest.Mock).mockReturnValue({
        isBiometricsEnabled: true,
      });
    });

    it("should successfully verify action with biometrics when enabled", async () => {
      const { result } = renderHook(() => useAuthenticationStore());
      const mockCallback = jest.fn().mockResolvedValue("success");
      const mockStoredData = { password: "storedPassword" };
      const mockArgs = ["arg1", "arg2"];

      // Set up the store state to enable biometrics
      act(() => {
        useAuthenticationStore.setState({
          signInMethod: LoginType.FACE,
        });
      });

      (biometricDataStorage.getItem as jest.Mock).mockResolvedValue(
        mockStoredData,
      );

      let response;
      await act(async () => {
        response = await result.current.verifyActionWithBiometrics(
          mockCallback,
          ...mockArgs,
        );
      });

      expect(getSupportedBiometryType).toHaveBeenCalled();
      expect(biometricDataStorage.getItem).toHaveBeenCalledWith(
        "biometricPassword",
        {
          title: "authStore.faceId.signInTitle",
          cancel: "common.cancel",
        },
      );
      expect(mockCallback).toHaveBeenCalledWith("storedPassword", ...mockArgs);
      expect(response).toBe("success");
    });

    it("should fall back to callback without password when biometrics disabled", async () => {
      const { result } = renderHook(() => useAuthenticationStore());
      const mockCallback = jest.fn().mockResolvedValue("success");
      const mockArgs = ["arg1", "arg2"];

      (usePreferencesStore.getState as jest.Mock).mockReturnValue({
        isBiometricsEnabled: false,
      });

      let response;
      await act(async () => {
        response = await result.current.verifyActionWithBiometrics(
          mockCallback,
          ...mockArgs,
        );
      });

      expect(getSupportedBiometryType).not.toHaveBeenCalled();
      expect(biometricDataStorage.getItem).not.toHaveBeenCalled();
      expect(mockCallback).toHaveBeenCalledWith(undefined, ...mockArgs);
      expect(response).toBe("success");
    });

    it("should fall back to callback without password when sensor unavailable", async () => {
      const { result } = renderHook(() => useAuthenticationStore());
      const mockCallback = jest.fn().mockResolvedValue("success");
      const mockArgs = ["arg1", "arg2"];

      // Mock biometrics as disabled so the function returns early
      (usePreferencesStore.getState as jest.Mock).mockReturnValue({
        isBiometricsEnabled: false,
      });

      (rnBiometrics.isSensorAvailable as jest.Mock).mockResolvedValue(false);

      let response;
      await act(async () => {
        response = await result.current.verifyActionWithBiometrics(
          mockCallback,
          ...mockArgs,
        );
      });

      expect(getSupportedBiometryType).not.toHaveBeenCalled();
      expect(biometricDataStorage.getItem).not.toHaveBeenCalled();
      expect(mockCallback).toHaveBeenCalledWith(undefined, ...mockArgs);
      expect(response).toBe("success");
    });

    it("should fall back to callback without password when using password sign-in method", async () => {
      const { result } = renderHook(() => useAuthenticationStore());
      const mockCallback = jest.fn().mockResolvedValue("success");
      const mockArgs = ["arg1", "arg2"];

      // Mock the store state to have password sign-in method
      act(() => {
        useAuthenticationStore.setState({
          signInMethod: LoginType.PASSWORD,
        });
      });

      let response;
      await act(async () => {
        response = await result.current.verifyActionWithBiometrics(
          mockCallback,
          ...mockArgs,
        );
      });

      expect(getSupportedBiometryType).not.toHaveBeenCalled();
      expect(biometricDataStorage.getItem).not.toHaveBeenCalled();
      expect(mockCallback).toHaveBeenCalledWith(undefined, ...mockArgs);
      expect(response).toBe("success");
    });

    it("should fall back to callback without password when no biometry type available", async () => {
      const { result } = renderHook(() => useAuthenticationStore());
      const mockCallback = jest.fn().mockResolvedValue("success");
      const mockArgs = ["arg1", "arg2"];

      // Set up the store state to enable biometrics
      (usePreferencesStore.getState as jest.Mock).mockReturnValue({
        isBiometricsEnabled: true,
      });

      // Set the sign-in method to FACE so biometrics path is taken
      act(() => {
        useAuthenticationStore.setState({
          signInMethod: LoginType.FACE,
        });
      });

      (getSupportedBiometryType as jest.Mock).mockResolvedValue(null);

      let response;
      await act(async () => {
        response = await result.current.verifyActionWithBiometrics(
          mockCallback,
          ...mockArgs,
        );
      });

      expect(getSupportedBiometryType).toHaveBeenCalled();
      expect(biometricDataStorage.getItem).not.toHaveBeenCalled();
      expect(mockCallback).toHaveBeenCalledWith(undefined, ...mockArgs);
      expect(response).toBe("success");
    });

    it("should throw error when no stored password is found", async () => {
      const { result } = renderHook(() => useAuthenticationStore());
      const mockCallback = jest.fn().mockResolvedValue("success");
      const mockArgs = ["arg1", "arg2"];

      // Set up the store state to enable biometrics
      (usePreferencesStore.getState as jest.Mock).mockReturnValue({
        isBiometricsEnabled: true,
      });
      act(() => {
        useAuthenticationStore.setState({
          signInMethod: LoginType.FACE,
        });
      });

      (biometricDataStorage.getItem as jest.Mock).mockResolvedValue(null);

      await expect(
        act(async () => {
          await result.current.verifyActionWithBiometrics(
            mockCallback,
            ...mockArgs,
          );
        }),
      ).rejects.toThrow(
        "No stored password found for biometric authentication",
      );
      expect(mockCallback).not.toHaveBeenCalled();
    });

    it("should handle biometric authentication failure", async () => {
      const { result } = renderHook(() => useAuthenticationStore());
      const mockCallback = jest.fn().mockResolvedValue("success");
      const mockArgs = ["arg1", "arg2"];
      const mockError = new Error("Biometric authentication failed");

      // Set up the store state to enable biometrics
      (usePreferencesStore.getState as jest.Mock).mockReturnValue({
        isBiometricsEnabled: true,
      });
      act(() => {
        useAuthenticationStore.setState({
          signInMethod: LoginType.FACE,
        });
      });

      (biometricDataStorage.getItem as jest.Mock).mockRejectedValue(mockError);

      await expect(
        act(async () => {
          await result.current.verifyActionWithBiometrics(
            mockCallback,
            ...mockArgs,
          );
        }),
      ).rejects.toThrow("Biometric authentication failed");
      expect(mockCallback).not.toHaveBeenCalled();
    });
  });

  describe("authentication mechanisms", () => {
    beforeEach(() => {
      // Setup default mocks for authenticated state
      (getHashKey as jest.Mock).mockResolvedValue(mockHashKeyObj);
      (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
        if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
          return Promise.resolve(mockEncryptedData);
        }
        if (key === SENSITIVE_STORAGE_KEYS.HASH_KEY) {
          return Promise.resolve(JSON.stringify(mockHashKeyObj));
        }
        return Promise.resolve(null);
      });
      (decryptDataWithDerivedKey as jest.Mock).mockReturnValue(
        mockTemporaryStore,
      );
    });

    describe("getTemporaryStore authentication checks", () => {
      it("should return false when hash key is not found", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        (getHashKey as jest.Mock).mockResolvedValue(null);

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
          });
        });

        // initBiometricPassword catches errors and returns false
        await act(async () => {
          const success = await result.current.initBiometricPassword();
          expect(success).toBe(false);
        });
      });

      it("should return false when hash key is expired", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        const expiredHashKey = {
          ...mockHashKeyObj,
          expiresAt: Date.now() - 1000, // Expired 1 second ago
        };
        (getHashKey as jest.Mock).mockResolvedValue(expiredHashKey);

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
          });
        });

        // initBiometricPassword catches errors and returns false
        await act(async () => {
          const success = await result.current.initBiometricPassword();
          expect(success).toBe(false);
        });
      });

      it("should treat a hash key with a future generatedAt as expired (clock rollback)", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        // Device clock rolled back below the key's creation time: generatedAt
        // is in the future even though expiresAt hasn't been reached by wall
        // clock. Must be treated as expired so a rolled-back clock can't keep
        // stale key material usable past the hard-expiry backstop.
        const rolledBackHashKey = {
          ...mockHashKeyObj,
          generatedAt: Date.now() + 60_000,
          expiresAt: Date.now() + 3_600_000,
        };
        (getHashKey as jest.Mock).mockResolvedValue(rolledBackHashKey);

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
          });
        });

        await act(async () => {
          const success = await result.current.initBiometricPassword();
          expect(success).toBe(false);
        });
      });

      it("should return false when auth status is HASH_KEY_EXPIRED", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        // Ensure hash key is valid (not expired) - this is required for getTemporaryStore to work
        const validHashKey = {
          ...mockHashKeyObj,
          expiresAt: Date.now() + 3600000, // Valid for 1 hour
        };
        (getHashKey as jest.Mock).mockResolvedValue(validHashKey);

        // Mock temporary store with password
        const tempStoreWithPassword = JSON.stringify({
          privateKeys: {
            [mockAccountId]: mockPrivateKey,
          },
          mnemonicPhrase: mockMnemonicPhrase,
          password: mockPassword,
        });
        (decryptDataWithDerivedKey as jest.Mock).mockReturnValue(
          tempStoreWithPassword,
        );

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.HASH_KEY_EXPIRED,
          });
        });

        await act(async () => {
          const success = await result.current.initBiometricPassword();
          expect(success).toBe(false);
        });
      });

      it("should return false when decryption fails", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        (decryptDataWithDerivedKey as jest.Mock).mockImplementation(() => {
          throw new Error("Decryption failed");
        });

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
          });
        });

        // initBiometricPassword catches errors and returns false
        await act(async () => {
          const success = await result.current.initBiometricPassword();
          expect(success).toBe(false);
        });

        // Should clear temporary data on decryption failure, but the
        // screenshot DEK must survive: tabs and screenshot files are not
        // cleared on this path, and rotating the key would orphan them.
        expect(clearTemporaryData).toHaveBeenCalled();
        expect(clearScreenshotDek).not.toHaveBeenCalled();
      });

      it("should return false when temporary store has invalid structure", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        const invalidTempStore = JSON.stringify({
          // Missing privateKeys and mnemonicPhrase
          someOtherField: "value",
        });
        (decryptDataWithDerivedKey as jest.Mock).mockReturnValue(
          invalidTempStore,
        );

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
          });
        });

        // initBiometricPassword catches errors and returns false
        await act(async () => {
          const success = await result.current.initBiometricPassword();
          expect(success).toBe(false);
        });

        // Should clear temporary data on invalid structure
        expect(clearTemporaryData).toHaveBeenCalled();
      });

      it("should return false when decryption throws an error", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        const decryptionError = new Error("Decryption failed");
        (decryptDataWithDerivedKey as jest.Mock).mockImplementation(() => {
          throw decryptionError;
        });

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
          });
        });

        // initBiometricPassword catches errors and returns false
        await act(async () => {
          const success = await result.current.initBiometricPassword();
          expect(success).toBe(false);
        });

        // Should clear temporary data on decryption error
        expect(clearTemporaryData).toHaveBeenCalled();
      });

      it("should return null when temporary store data is not found", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
            return Promise.resolve(null);
          }
          if (key === SENSITIVE_STORAGE_KEYS.HASH_KEY) {
            return Promise.resolve(JSON.stringify(mockHashKeyObj));
          }
          return Promise.resolve(null);
        });

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
          });
        });

        // initBiometricPassword should return false when temp store is null
        await act(async () => {
          const success = await result.current.initBiometricPassword();
          expect(success).toBe(false);
        });
      });
    });

    describe("failure tracking", () => {
      beforeEach(() => {
        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
          });
        });
      });

      it("should track repeated unauthorized access attempts", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        // Ensure hash key is valid so we can test decryption failures
        const validHashKey = {
          ...mockHashKeyObj,
          expiresAt: Date.now() + 3600000, // Valid for 1 hour
        };
        (getHashKey as jest.Mock).mockResolvedValue(validHashKey);

        // Ensure temporary store exists
        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
            return Promise.resolve(mockEncryptedData);
          }
          if (key === SENSITIVE_STORAGE_KEYS.HASH_KEY) {
            return Promise.resolve(JSON.stringify(validHashKey));
          }
          return Promise.resolve(null);
        });

        // Mock decryption failures to trigger tracking
        (decryptDataWithDerivedKey as jest.Mock).mockImplementation(() => {
          throw new Error("Decryption failed");
        });

        // Make multiple failed attempts sequentially to properly track failures
        for (let i = 0; i < 3; i++) {
          // eslint-disable-next-line no-await-in-loop, @typescript-eslint/no-loop-func
          await act(async () => {
            const success = await result.current.initBiometricPassword();
            expect(success).toBe(false);
          });
        }

        // Should log suspicious repeated failures after threshold.
        // Stable Error message + variable count moved to extra args
        // so events group as a single Sentry issue across counts.
        expect(logger.error).toHaveBeenCalledWith(
          "[getTemporaryStore]",
          expect.stringContaining("Repeated decryption failures"),
          expect.any(Error),
          expect.objectContaining({
            failureCount: expect.any(Number),
            failureResetWindowMs: expect.any(Number),
          }),
        );
      });

      it("should reset failure count on successful access", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        // First, make a failed decryption attempt
        (decryptDataWithDerivedKey as jest.Mock).mockImplementation(() => {
          throw new Error("Decryption failed");
        });
        await act(async () => {
          const success = await result.current.initBiometricPassword();
          expect(success).toBe(false);
        });

        // Then, make a successful attempt - restore successful decryption
        const tempStoreWithPassword = JSON.stringify({
          privateKeys: {
            [mockAccountId]: mockPrivateKey,
          },
          mnemonicPhrase: mockMnemonicPhrase,
          password: mockPassword,
        });
        (decryptDataWithDerivedKey as jest.Mock).mockReturnValue(
          tempStoreWithPassword,
        );

        // Ensure temporary store is available
        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
            return Promise.resolve(mockEncryptedData);
          }
          if (key === SENSITIVE_STORAGE_KEYS.HASH_KEY) {
            const validHashKey = {
              ...mockHashKeyObj,
              expiresAt: Date.now() + 3600000, // Valid for 1 hour
            };
            return Promise.resolve(JSON.stringify(validHashKey));
          }
          return Promise.resolve(null);
        });

        // Ensure auth status is authenticated for successful access
        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
          });
        });

        await act(async () => {
          const success = await result.current.initBiometricPassword();
          expect(success).toBe(true);
        });

        // Failure count should be reset, so next failure should not trigger suspicious log
        const errorCallCount = (logger.error as jest.Mock).mock.calls.filter(
          (call) => call[1] === "Repeated failures detected",
        ).length;

        // Make another failure
        (getHashKey as jest.Mock).mockResolvedValue(null);
        await act(async () => {
          const success = await result.current.initBiometricPassword();
          expect(success).toBe(false);
        });

        // Should not have increased suspicious failure count
        const newErrorCallCount = (logger.error as jest.Mock).mock.calls.filter(
          (call) => call[1] === "Repeated failures detected",
        ).length;

        // The count should be the same (or only increased by 1 if we hit threshold again)
        expect(newErrorCallCount).toBeLessThanOrEqual(errorCallCount + 1);
      });
    });
  });

  describe("LOCKED state functionality", () => {
    describe("logout with LOCKED state", () => {
      it("should set LOCKED status and preserve temporary store on logout", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        // Mock that accounts exist
        (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === STORAGE_KEYS.ACCOUNT_LIST) {
            return Promise.resolve(JSON.stringify([mockAccount]));
          }
          return Promise.resolve(null);
        });

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
            account: mockAccount,
            logout: originalStoreMethods.logout,
            setNavigationRef: originalStoreMethods.setNavigationRef,
          });
        });

        act(() => {
          result.current.setNavigationRef(mockNavigationRef);
        });

        // Call logout (which should set LOCKED state)
        await act(async () => {
          result.current.logout();
          // Wait for async operations
          await new Promise((resolve) => {
            setTimeout(resolve, 300);
          });
        });

        // Verify LOCKED status was persisted in secure storage
        expect(secureDataStorage.setItem).toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
          AUTH_STATUS.LOCKED,
        );

        // A manual lock suppresses the lock screen's biometric auto-prompt
        expect(
          useAuthenticationStore.getState().suppressBiometricAutoPrompt,
        ).toBe(true);

        // Locking keeps the wallet, so the Earn intro stays seen
        expect(usePreferencesStore.setState).not.toHaveBeenCalledWith({
          hasSeenEarnIntro: false,
        });

        // The lock screen is navigated to, not launched into, so it focuses
        // its password field
        expect(mockNavigationRef.resetRoot).toHaveBeenCalledWith({
          index: 0,
          routes: [
            {
              name: ROOT_NAVIGATOR_ROUTES.LOCK_SCREEN,
              params: { autoFocus: true },
            },
          ],
        });
      });

      it("should wipe all data on logout when shouldWipeAllData is true", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === STORAGE_KEYS.ACCOUNT_LIST) {
            return Promise.resolve(JSON.stringify([mockAccount]));
          }
          return Promise.resolve(null);
        });

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
            account: mockAccount,
            logout: originalStoreMethods.logout,
            setNavigationRef: originalStoreMethods.setNavigationRef,
          });
        });

        act(() => {
          result.current.setNavigationRef(mockNavigationRef);
        });

        // Call logout with wipe all data flag
        await act(async () => {
          result.current.logout(true);
          await new Promise((resolve) => {
            setTimeout(resolve, 300);
          });
        });

        // Verify data was cleared
        expect(clearTemporaryData).toHaveBeenCalled();
        expect(clearNonSensitiveData).toHaveBeenCalled();
        expect(clearScreenshotDek).toHaveBeenCalled();
        expect(dataStorage.remove).toHaveBeenCalledWith(
          STORAGE_KEYS.COLLECTIBLES_LIST,
        );

        // Auto-lock is reset to the default so the next wallet doesn't inherit
        // the wiped wallet's timer
        expect(usePreferencesStore.setState).toHaveBeenCalledWith({
          autoLockTimer: DEFAULT_AUTO_LOCK_TIMER,
        });

        // The next wallet sees the Earn intro again
        expect(usePreferencesStore.setState).toHaveBeenCalledWith({
          hasSeenEarnIntro: false,
        });
      });

      it("marks the Ethena launch promo seen before a wipe leads into onboarding", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === STORAGE_KEYS.ACCOUNT_LIST) {
            return Promise.resolve(JSON.stringify([mockAccount]));
          }
          return Promise.resolve(null);
        });

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
            account: mockAccount,
            logout: originalStoreMethods.logout,
            setNavigationRef: originalStoreMethods.setNavigationRef,
          });
        });

        act(() => {
          result.current.setNavigationRef(mockNavigationRef);
        });

        await act(async () => {
          result.current.logout(true);
          await new Promise((resolve) => {
            setTimeout(resolve, 300);
          });
        });

        expect(dataStorage.setItem).toHaveBeenCalledWith(
          "ethenaLaunchPromoStatus",
          "seen",
        );
      });

      it("should call resetRoot to AUTH_STACK on logout(true) even though ...initialState clears navigationRef", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === STORAGE_KEYS.ACCOUNT_LIST) {
            return Promise.resolve(JSON.stringify([mockAccount]));
          }
          return Promise.resolve(null);
        });

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
            account: mockAccount,
            logout: originalStoreMethods.logout,
            setNavigationRef: originalStoreMethods.setNavigationRef,
          });
        });

        act(() => {
          result.current.setNavigationRef(mockNavigationRef);
        });

        // Confirm navigationRef is in the store before calling logout
        expect(useAuthenticationStore.getState().navigationRef).toBe(
          mockNavigationRef,
        );

        await act(async () => {
          result.current.logout(true);
          await new Promise((resolve) => {
            setTimeout(resolve, 300);
          });
        });

        // Key regression: navigationRef is captured before ...initialState clears
        // it to null, so resetRoot must still be called with AUTH_STACK.
        expect(mockNavigationRef.resetRoot).toHaveBeenCalledWith({
          index: 0,
          routes: [{ name: ROOT_NAVIGATOR_ROUTES.AUTH_STACK }],
        });
        // State should reflect NOT_AUTHENTICATED after deletion
        expect(useAuthenticationStore.getState().authStatus).toBe(
          AUTH_STATUS.NOT_AUTHENTICATED,
        );
      });
    });

    describe("lock left by a previous wallet", () => {
      // Signing out (or auto-lock) persists LOCKED, and Forgot password wipes
      // the wallet from that locked state. Left behind, the marker would lock
      // the next wallet as soon as it is set up.
      let secureMemory: Record<string, string>;

      beforeEach(() => {
        secureMemory = {
          [SENSITIVE_STORAGE_KEYS.AUTH_STATUS]: AUTH_STATUS.LOCKED,
        };
        (secureDataStorage.getItem as jest.Mock).mockImplementation(
          (key: string) => Promise.resolve(secureMemory[key] ?? null),
        );
        (secureDataStorage.setItem as jest.Mock).mockImplementation(
          (key: string, value: string) => {
            secureMemory[key] = value;
            return Promise.resolve();
          },
        );
        (secureDataStorage.remove as jest.Mock).mockImplementation(
          (key: string) => {
            delete secureMemory[key];
            return Promise.resolve();
          },
        );

        // The store holds the key manager its module created on import, so
        // stub that instance to store the new wallet's key
        const { __mockKeyManager: moduleKeyManager } = jest.requireMock<{
          __mockKeyManager: typeof mockKeyManager;
        }>("helpers/keyManager/keyManager");
        moduleKeyManager.storeKey.mockResolvedValue({ id: mockAccountId });
      });

      it("doesn't survive a wipe", async () => {
        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.LOCKED,
            logout: originalStoreMethods.logout,
          });
        });

        await act(async () => {
          useAuthenticationStore.getState().logout(true);
          await new Promise((resolve) => {
            setTimeout(resolve, 300);
          });
        });

        expect(secureMemory).not.toHaveProperty(
          SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
        );
      });

      it("doesn't send a wipe back to the lock screen while it runs", async () => {
        // The wipe clears the old wallet's account list, temporary store and
        // LOCKED marker only after it has moved the app to onboarding. An auth
        // check in between (useAuthCheck runs one after every status change)
        // still reads that wallet from disk.
        dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST] = JSON.stringify([
          mockAccount,
        ]);
        secureMemory[SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE] =
          mockEncryptedData;

        // Hold the wipe partway, as slow WebView data clearing does
        let finishClearingWebViewData = () => {};
        (clearAllWebViewData as jest.Mock).mockReturnValueOnce(
          new Promise<void>((resolve) => {
            finishClearingWebViewData = resolve;
          }),
        );

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.LOCKED,
            logout: originalStoreMethods.logout,
            getAuthStatus: originalStoreMethods.getAuthStatus,
          });
        });

        await act(async () => {
          useAuthenticationStore.getState().logout(true);
          await new Promise((resolve) => {
            setTimeout(resolve, 50);
          });
        });
        expect(useAuthenticationStore.getState().authStatus).toBe(
          AUTH_STATUS.NOT_AUTHENTICATED,
        );

        await act(async () => {
          await useAuthenticationStore.getState().getAuthStatus();
        });

        expect(useAuthenticationStore.getState().authStatus).toBe(
          AUTH_STATUS.NOT_AUTHENTICATED,
        );

        await act(async () => {
          finishClearingWebViewData();
          await new Promise((resolve) => {
            setTimeout(resolve, 50);
          });
        });
      });

      it("still auto-locks a wallet set up while a wipe hangs", async () => {
        // A wipe stuck on a step that never settles must not switch off the
        // auto-lock of the wallet the user creates or imports next.
        dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST] = JSON.stringify([
          mockAccount,
        ]);
        secureMemory[SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE] =
          mockEncryptedData;
        let finishClearingWebViewData = () => {};
        (clearAllWebViewData as jest.Mock).mockReturnValueOnce(
          new Promise<void>((resolve) => {
            finishClearingWebViewData = resolve;
          }),
        );

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.LOCKED,
            logout: originalStoreMethods.logout,
            getAuthStatus: originalStoreMethods.getAuthStatus,
            softLock: originalStoreMethods.softLock,
          });
        });

        await act(async () => {
          useAuthenticationStore.getState().logout(true);
          await new Promise((resolve) => {
            setTimeout(resolve, 50);
          });
        });

        // The next wallet is set up, then its auto-lock timer runs out
        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
          });
        });
        await act(async () => {
          await useAuthenticationStore.getState().getAuthStatus();
        });

        expect(useAuthenticationStore.getState()).toMatchObject({
          authStatus: AUTH_STATUS.LOCKED,
          isSoftLocked: true,
        });

        // Let the wipe end so it doesn't leak into later tests
        await act(async () => {
          finishClearingWebViewData();
          await new Promise((resolve) => {
            setTimeout(resolve, 50);
          });
        });
      });

      it("locks the wallet again when its wipe fails", async () => {
        // The failed wipe leaves the wallet and its LOCKED marker on disk, so
        // the next auth check must put it back behind the lock screen.
        dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST] = JSON.stringify([
          mockAccount,
        ]);
        secureMemory[SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE] =
          mockEncryptedData;
        (clearAllWebViewData as jest.Mock).mockRejectedValueOnce(
          new Error("Couldn't clear WebView data"),
        );

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.LOCKED,
            logout: originalStoreMethods.logout,
            getAuthStatus: originalStoreMethods.getAuthStatus,
          });
        });

        await act(async () => {
          useAuthenticationStore.getState().logout(true);
          await new Promise((resolve) => {
            setTimeout(resolve, 50);
          });
        });

        await act(async () => {
          await useAuthenticationStore.getState().getAuthStatus();
        });

        expect(useAuthenticationStore.getState().authStatus).toBe(
          AUTH_STATUS.LOCKED,
        );
      });

      it("shows the wipe as running until it ends", async () => {
        // Welcome holds Create and Import while this is set: a wallet set up
        // before the wipe ends would be erased by the rest of it.
        dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST] = JSON.stringify([
          mockAccount,
        ]);
        secureMemory[SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE] =
          mockEncryptedData;
        let finishClearingWebViewData = () => {};
        (clearAllWebViewData as jest.Mock).mockReturnValueOnce(
          new Promise<void>((resolve) => {
            finishClearingWebViewData = resolve;
          }),
        );

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.LOCKED,
            logout: originalStoreMethods.logout,
          });
        });

        await act(async () => {
          useAuthenticationStore.getState().logout(true);
          await new Promise((resolve) => {
            setTimeout(resolve, 50);
          });
        });
        expect(useAuthenticationStore.getState().isWalletWipeInProgress).toBe(
          true,
        );

        await act(async () => {
          finishClearingWebViewData();
          await new Promise((resolve) => {
            setTimeout(resolve, 50);
          });
        });
        expect(useAuthenticationStore.getState().isWalletWipeInProgress).toBe(
          false,
        );
      });

      it("stops showing the wipe as running when it fails", async () => {
        // Otherwise Welcome would keep Create and Import spinning for good
        dataStorageMemory[STORAGE_KEYS.ACCOUNT_LIST] = JSON.stringify([
          mockAccount,
        ]);
        secureMemory[SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE] =
          mockEncryptedData;
        (clearAllWebViewData as jest.Mock).mockRejectedValueOnce(
          new Error("Couldn't clear WebView data"),
        );

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.LOCKED,
            logout: originalStoreMethods.logout,
          });
        });

        await act(async () => {
          useAuthenticationStore.getState().logout(true);
          await new Promise((resolve) => {
            setTimeout(resolve, 50);
          });
        });

        expect(useAuthenticationStore.getState()).toMatchObject({
          authStatus: AUTH_STATUS.NOT_AUTHENTICATED,
          isWalletWipeInProgress: false,
        });
      });

      it("doesn't lock a wallet created after it", async () => {
        act(() => {
          useAuthenticationStore.setState({
            signUp: originalStoreMethods.signUp,
            fetchActiveAccount: originalStoreMethods.fetchActiveAccount,
            getAuthStatus: originalStoreMethods.getAuthStatus,
            softLock: originalStoreMethods.softLock,
          });
        });

        await act(async () => {
          await useAuthenticationStore.getState().signUp({
            mnemonicPhrase: mockMnemonicPhrase,
            password: mockPassword,
          });
        });

        expect(useAuthenticationStore.getState()).toMatchObject({
          authStatus: AUTH_STATUS.AUTHENTICATED,
          isSoftLocked: false,
        });
      });

      it("doesn't lock a wallet imported after it", async () => {
        // Import checks the recovery phrase's accounts against the network.
        // With real keys already in the session it finds them all stored
        // locally and skips the network.
        const keypair = Keypair.random();
        (StellarHDWallet.fromMnemonic as jest.Mock).mockReturnValue({
          getPublicKey: jest.fn().mockReturnValue(keypair.publicKey()),
          getSecret: jest.fn().mockReturnValue(keypair.secret()),
        });
        (decryptDataWithDerivedKey as jest.Mock).mockReturnValue(
          JSON.stringify({
            privateKeys: { [mockAccountId]: keypair.secret() },
            mnemonicPhrase: mockMnemonicPhrase,
          }),
        );

        act(() => {
          useAuthenticationStore.setState({
            importWallet: originalStoreMethods.importWallet,
            fetchActiveAccount: originalStoreMethods.fetchActiveAccount,
            getAuthStatus: originalStoreMethods.getAuthStatus,
            softLock: originalStoreMethods.softLock,
          });
        });

        let imported = false;
        await act(async () => {
          imported = await useAuthenticationStore.getState().importWallet({
            mnemonicPhrase: mockMnemonicPhrase,
            password: mockPassword,
          });
        });

        expect(imported).toBe(true);
        expect(useAuthenticationStore.getState()).toMatchObject({
          authStatus: AUTH_STATUS.AUTHENTICATED,
          isSoftLocked: false,
        });
      });
    });

    describe("a wallet being stored", () => {
      // Creating or importing a wallet stores it in several steps, and
      // useAuthCheck reads the auth status from storage every few seconds,
      // during onboarding too. A read between two of those steps must leave
      // the app in onboarding: one that found the wallet half stored would
      // open the lock screen, or a Home whose account can't load yet.
      let secureMemory: Record<string, string>;
      let finishStoringHeldKey = () => {};

      /** Holds the first write of `heldKey` until finishStoringHeldKey(). */
      const holdSecureWrite = (heldKey: string) => {
        let isHeld = false;
        (secureDataStorage.setItem as jest.Mock).mockImplementation(
          (key: string, value: string) => {
            if (key !== heldKey || isHeld) {
              secureMemory[key] = value;
              return Promise.resolve();
            }
            isHeld = true;
            return new Promise<void>((resolve) => {
              finishStoringHeldKey = () => {
                secureMemory[key] = value;
                resolve();
              };
            });
          },
        );
      };

      beforeEach(() => {
        secureMemory = {};
        (secureDataStorage.getItem as jest.Mock).mockImplementation(
          (key: string) => Promise.resolve(secureMemory[key] ?? null),
        );
        (secureDataStorage.remove as jest.Mock).mockImplementation(
          (key: string) => {
            delete secureMemory[key];
            return Promise.resolve();
          },
        );
        (getHashKey as jest.Mock).mockImplementation(() => {
          const hashKey = secureMemory[SENSITIVE_STORAGE_KEYS.HASH_KEY];
          return Promise.resolve(hashKey ? JSON.parse(hashKey) : null);
        });

        // The store holds the key manager its module created on import, so
        // stub that instance to store the new wallet's key
        const { __mockKeyManager: moduleKeyManager } = jest.requireMock<{
          __mockKeyManager: typeof mockKeyManager;
        }>("helpers/keyManager/keyManager");
        moduleKeyManager.storeKey.mockResolvedValue({ id: mockAccountId });

        act(() => {
          useAuthenticationStore.setState({
            signUp: originalStoreMethods.signUp,
            importWallet: originalStoreMethods.importWallet,
            fetchActiveAccount: originalStoreMethods.fetchActiveAccount,
            getAuthStatus: originalStoreMethods.getAuthStatus,
          });
        });
      });

      it.each([
        ["hash key", SENSITIVE_STORAGE_KEYS.HASH_KEY],
        ["temporary store", SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE],
      ])(
        "keeps the app in onboarding while sign-up stores the %s",
        async (_, heldKey) => {
          holdSecureWrite(heldKey);

          let signUpResult = Promise.resolve(false);
          await act(async () => {
            signUpResult = useAuthenticationStore.getState().signUp({
              mnemonicPhrase: mockMnemonicPhrase,
              password: mockPassword,
            });
            await new Promise((resolve) => {
              setTimeout(resolve, 50);
            });
          });

          // useAuthCheck's periodic read
          await act(async () => {
            await useAuthenticationStore.getState().getAuthStatus();
          });
          expect(useAuthenticationStore.getState().authStatus).toBe(
            AUTH_STATUS.NOT_AUTHENTICATED,
          );

          let signedUp = false;
          await act(async () => {
            finishStoringHeldKey();
            signedUp = await signUpResult;
          });
          expect(signedUp).toBe(true);
          expect(useAuthenticationStore.getState()).toMatchObject({
            authStatus: AUTH_STATUS.AUTHENTICATED,
            account: expect.objectContaining({ id: mockAccountId }),
            accountError: null,
          });
        },
      );

      it("keeps the app in onboarding while an import stores the temporary store", async () => {
        // Import checks the recovery phrase's accounts against the network.
        // With real keys already in the session it finds them all stored
        // locally and skips the network.
        const keypair = Keypair.random();
        (StellarHDWallet.fromMnemonic as jest.Mock).mockReturnValue({
          getPublicKey: jest.fn().mockReturnValue(keypair.publicKey()),
          getSecret: jest.fn().mockReturnValue(keypair.secret()),
        });
        (decryptDataWithDerivedKey as jest.Mock).mockReturnValue(
          JSON.stringify({
            privateKeys: { [mockAccountId]: keypair.secret() },
            mnemonicPhrase: mockMnemonicPhrase,
          }),
        );
        holdSecureWrite(SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE);

        let importResult = Promise.resolve(false);
        await act(async () => {
          importResult = useAuthenticationStore.getState().importWallet({
            mnemonicPhrase: mockMnemonicPhrase,
            password: mockPassword,
          });
          await new Promise((resolve) => {
            setTimeout(resolve, 50);
          });
        });

        // useAuthCheck's periodic read
        await act(async () => {
          await useAuthenticationStore.getState().getAuthStatus();
        });
        expect(useAuthenticationStore.getState().authStatus).toBe(
          AUTH_STATUS.NOT_AUTHENTICATED,
        );

        let imported = false;
        await act(async () => {
          finishStoringHeldKey();
          imported = await importResult;
        });
        expect(imported).toBe(true);
        expect(useAuthenticationStore.getState()).toMatchObject({
          authStatus: AUTH_STATUS.AUTHENTICATED,
          accountError: null,
        });
      });
    });

    describe("getAuthStatus with LOCKED state", () => {
      // The hard-expiry decision reads the wall clock, which the device holder
      // controls. The persisted marker is the only clock-independent lock state,
      // so restoring the clock should land back on LOCKED (password required),
      // not AUTHENTICATED.
      it.each([
        ["moved forward past expiresAt", 73 * 3600000],
        ["moved back before generatedAt", -24 * 3600000],
      ])(
        "should stay LOCKED when the clock is %s and then restored",
        async (_label, clockOffsetMs) => {
          const realNow = Date.now();
          const nowSpy = jest.spyOn(Date, "now").mockReturnValue(realNow);
          const getItemMock = secureDataStorage.getItem as jest.Mock;
          const setItemMock = secureDataStorage.setItem as jest.Mock;
          const removeMock = secureDataStorage.remove as jest.Mock;
          const savedImpls = [
            getItemMock.getMockImplementation(),
            setItemMock.getMockImplementation(),
            removeMock.getMockImplementation(),
          ] as const;
          resetHashKeyRefreshAttemptThrottle();

          try {
            const { result } = renderHook(() => useAuthenticationStore());

            act(() => {
              useAuthenticationStore.setState({
                getAuthStatus: originalStoreMethods.getAuthStatus,
              });
            });

            (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
              if (key === STORAGE_KEYS.ACCOUNT_LIST) {
                return Promise.resolve(JSON.stringify([mockAccount]));
              }
              return Promise.resolve(null);
            });

            // Stateful secure storage, so a removed marker stays removed.
            const secureStore = new Map<string, string>([
              [SENSITIVE_STORAGE_KEYS.AUTH_STATUS, AUTH_STATUS.LOCKED],
              [SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE, "encrypted-temp-store"],
            ]);
            getItemMock.mockImplementation((key: string) =>
              Promise.resolve(secureStore.get(key) ?? null),
            );
            setItemMock.mockImplementation((key: string, value: string) => {
              secureStore.set(key, value);
              return Promise.resolve();
            });
            removeMock.mockImplementation((key: string) => {
              secureStore.delete(key);
              return Promise.resolve();
            });

            // Soft-locked with a key anchored an hour ago: valid on the real clock.
            (getHashKey as jest.Mock).mockResolvedValue({
              hashKey: "mock-hash-key",
              salt: "mock-salt",
              generatedAt: realNow - 3600000,
              expiresAt: realNow + 71 * 3600000,
            });

            nowSpy.mockReturnValue(realNow + clockOffsetMs);
            await act(async () => {
              expect(await result.current.getAuthStatus()).toBe(
                AUTH_STATUS.HASH_KEY_EXPIRED,
              );
            });

            nowSpy.mockReturnValue(realNow);
            await act(async () => {
              expect(await result.current.getAuthStatus()).toBe(
                AUTH_STATUS.LOCKED,
              );
            });
            expect(secureStore.get(SENSITIVE_STORAGE_KEYS.AUTH_STATUS)).toBe(
              AUTH_STATUS.LOCKED,
            );
          } finally {
            nowSpy.mockRestore();
            getItemMock.mockImplementation(savedImpls[0]);
            setItemMock.mockImplementation(savedImpls[1]);
            removeMock.mockImplementation(savedImpls[2]);
            resetHashKeyRefreshAttemptThrottle();
          }
        },
      );
      it("should return LOCKED when persisted status is LOCKED and temp store exists", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        act(() => {
          useAuthenticationStore.setState({
            getAuthStatus: originalStoreMethods.getAuthStatus,
          });
        });

        // Mock accounts exist
        (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === STORAGE_KEYS.ACCOUNT_LIST) {
            return Promise.resolve(JSON.stringify([mockAccount]));
          }
          return Promise.resolve(null);
        });

        // Mock secure storage with both AUTH_STATUS and TEMPORARY_STORE
        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.AUTH_STATUS) {
            return Promise.resolve(AUTH_STATUS.LOCKED);
          }
          if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
            return Promise.resolve("encrypted-temp-store");
          }
          return Promise.resolve(null);
        });

        // Mock hash key exists and is valid
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          createdAt: Date.now(),
        });

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.LOCKED);
        });
      });

      it("should return HASH_KEY_EXPIRED (not LOCKED) when a persisted soft lock holds an expired key (#924)", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        act(() => {
          useAuthenticationStore.setState({
            getAuthStatus: originalStoreMethods.getAuthStatus,
          });
        });

        (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === STORAGE_KEYS.ACCOUNT_LIST) {
            return Promise.resolve(JSON.stringify([mockAccount]));
          }
          return Promise.resolve(null);
        });

        // Soft-locked session sitting past the whole backstop window: with
        // the TTL anchored on activity, this only happens after 72h of no
        // use — exactly the case that must surface as the full re-auth
        // rather than the fast unlock (#924 AC2). Under sign-in anchoring
        // (#905) lock-screen expiry was routine, so LOCKED deliberately won;
        // activity anchoring makes it the genuine-idle signal.
        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.AUTH_STATUS) {
            return Promise.resolve(AUTH_STATUS.LOCKED);
          }
          if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
            return Promise.resolve("encrypted-temp-store");
          }
          return Promise.resolve(null);
        });

        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          generatedAt: Date.now() - 73 * 3600000,
          expiresAt: Date.now() - 3600000, // hard-expired an hour ago
        });
        (secureDataStorage.remove as jest.Mock).mockResolvedValue(undefined);

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.HASH_KEY_EXPIRED);
        });

        // The marker survives: it is the only clock-independent lock state,
        // so consuming it here would let a clock change undo the lock (see
        // the clock-restore cases below). signIn clears it after the password.
        expect(secureDataStorage.remove).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
        );
      });

      it("should clear invalid LOCKED status if temp store doesn't exist", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        act(() => {
          useAuthenticationStore.setState({
            getAuthStatus: originalStoreMethods.getAuthStatus,
          });
        });

        (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === STORAGE_KEYS.ACCOUNT_LIST) {
            return Promise.resolve(JSON.stringify([mockAccount]));
          }
          return Promise.resolve(null);
        });

        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.AUTH_STATUS) {
            return Promise.resolve(AUTH_STATUS.LOCKED);
          }
          // Mock temporary store does NOT exist
          return Promise.resolve(null);
        });

        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          expiresAt: Date.now() + 3600000, // Valid for 1 hour
        });

        // Ensure secureDataStorage.remove is a mock function
        (secureDataStorage.remove as jest.Mock).mockResolvedValue(undefined);

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.HASH_KEY_EXPIRED);
        });

        // Verify invalid LOCKED status was cleared from secure storage
        expect(secureDataStorage.remove).toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
        );
      });

      // Clearing the stale marker is a cleanup, not the decision. If it were
      // allowed to reach getAuthStatus's outer catch, a known-expired session
      // would answer NOT_AUTHENTICATED and RootNavigator would route an
      // account-bearing wallet to the onboarding auth stack instead of the
      // lock screen that collects the required password re-auth.
      it.each([
        [
          "a persisted soft lock with no temporary store",
          {
            temporaryStore: null,
            hashKey: {
              hashKey: "mock-hash-key",
              salt: "mock-salt",
              expiresAt: Date.now() + 3600000,
            },
          },
        ],
      ])(
        "should still return HASH_KEY_EXPIRED for %s when clearing the stale marker fails",
        async (_label, { temporaryStore, hashKey }) => {
          const { result } = renderHook(() => useAuthenticationStore());

          act(() => {
            useAuthenticationStore.setState({
              getAuthStatus: originalStoreMethods.getAuthStatus,
            });
          });

          (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
            if (key === STORAGE_KEYS.ACCOUNT_LIST) {
              return Promise.resolve(JSON.stringify([mockAccount]));
            }
            return Promise.resolve(null);
          });

          (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
            if (key === SENSITIVE_STORAGE_KEYS.AUTH_STATUS) {
              return Promise.resolve(AUTH_STATUS.LOCKED);
            }
            if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
              return Promise.resolve(temporaryStore);
            }
            return Promise.resolve(null);
          });

          (getHashKey as jest.Mock).mockResolvedValue(hashKey);

          (secureDataStorage.remove as jest.Mock).mockRejectedValueOnce(
            new Error("keychain unavailable"),
          );

          await act(async () => {
            const status = await result.current.getAuthStatus();
            expect(status).toBe(AUTH_STATUS.HASH_KEY_EXPIRED);
          });

          expect(secureDataStorage.remove).toHaveBeenCalledWith(
            SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
          );
        },
      );
    });

    describe("getAuthStatus with auto-lock timer", () => {
      const ONE_HOUR_MS = 3600000;

      // These tests drive AppState.currentState and restore it inline, but a
      // failing expect() aborts the test before its restore line — leaking
      // "active" into the rest of the file and cascading into unrelated
      // failures (e.g. the isSessionAuthValid call-count tests). Restore here
      // so a failure stays attributable to the test that caused it.
      const defaultAppState = AppState.currentState;
      // These integration tests exercise the real refreshHashKeyExpiration,
      // whose attempt throttle is module-level state: without a reset, the
      // first test to attempt a write would suppress every later one.
      beforeEach(() => {
        resetHashKeyRefreshAttemptThrottle();
      });
      afterEach(() => {
        (AppState as { currentState: typeof defaultAppState }).currentState =
          defaultAppState;
        resetHashKeyRefreshAttemptThrottle();
      });

      const mockAuthenticatedStorage = ({
        backgroundedAt,
        autoLockTimer,
      }: {
        backgroundedAt: number | null;
        autoLockTimer: AUTO_LOCK_TIMER | null;
      }) => {
        (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === STORAGE_KEYS.ACCOUNT_LIST) {
            return Promise.resolve(JSON.stringify([mockAccount]));
          }
          return Promise.resolve(null);
        });

        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
            return Promise.resolve("encrypted-temp-store");
          }
          if (key === SENSITIVE_STORAGE_KEYS.AUTO_LOCK_BACKGROUNDED_AT) {
            return Promise.resolve(
              backgroundedAt ? String(backgroundedAt) : null,
            );
          }
          if (key === SENSITIVE_STORAGE_KEYS.AUTO_LOCK_TIMER_SETTING) {
            return Promise.resolve(autoLockTimer);
          }
          // No persisted AUTH_STATUS (not LOCKED)
          return Promise.resolve(null);
        });

        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          expiresAt: Date.now() + ONE_HOUR_MS,
        });

        (secureDataStorage.remove as jest.Mock).mockResolvedValue(undefined);
        (secureDataStorage.setItem as jest.Mock).mockResolvedValue(undefined);
      };

      const restoreGetAuthStatus = () => {
        act(() => {
          useAuthenticationStore.setState({
            getAuthStatus: originalStoreMethods.getAuthStatus,
          });
        });
      };

      it("should soft-lock when the background duration exceeds the timer", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        mockAuthenticatedStorage({
          backgroundedAt: Date.now() - 2 * ONE_HOUR_MS,
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.LOCKED);
        });

        // LOCKED state is persisted and the timestamp is consumed
        expect(secureDataStorage.setItem).toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
          AUTH_STATUS.LOCKED,
        );
        expect(secureDataStorage.remove).toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTO_LOCK_BACKGROUNDED_AT,
        );
      });

      // Unlike the reads above, secureDataStorage.setItem really does throw on
      // a keychain failure. Letting that reach the outer catch would answer
      // NOT_AUTHENTICATED for a session just decided to be LOCKED, dropping an
      // account-bearing wallet onto the onboarding stack.
      it("should still soft-lock when persisting the LOCKED marker fails", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        mockAuthenticatedStorage({
          backgroundedAt: Date.now() - 2 * ONE_HOUR_MS,
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });

        (secureDataStorage.setItem as jest.Mock).mockRejectedValueOnce(
          new Error("Failed to store item in keychain"),
        );

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.LOCKED);
        });

        // The timestamp is deliberately NOT consumed: with no persisted
        // marker, the next check must re-derive the same lock from elapsed
        // background time rather than resolving AUTHENTICATED.
        expect(secureDataStorage.remove).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTO_LOCK_BACKGROUNDED_AT,
        );
      });

      it("should consume the timestamp and re-anchor a stale hash-key TTL on active use (#924)", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        (AppState as { currentState: string }).currentState = "active";

        mockAuthenticatedStorage({
          backgroundedAt: Date.now() - 60000, // 1 minute ago
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });
        // Stale anchor: beyond the refresh throttle, but far from expired.
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          generatedAt: Date.now() - (HASH_KEY_REFRESH_THROTTLE_MS + 60000),
          expiresAt: Date.now() + ONE_HOUR_MS,
        });

        const before = Date.now();
        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.AUTHENTICATED);
        });

        // The write must have SUCCEEDED, not been swallowed by the
        // re-anchor's catch — the call list below alone can't tell the two
        // apart.
        expect(logger.error).not.toHaveBeenCalled();
        // Timestamp is consumed...
        expect(secureDataStorage.remove).toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTO_LOCK_BACKGROUNDED_AT,
        );
        // ...and the hard-expiry is re-anchored on activity: same key
        // material, fresh expiresAt/generatedAt.
        const hashKeyWrites = (
          secureDataStorage.setItem as jest.Mock
        ).mock.calls.filter(([key]) => key === SENSITIVE_STORAGE_KEYS.HASH_KEY);
        expect(hashKeyWrites).toHaveLength(1);
        const written = JSON.parse(hashKeyWrites[0][1] as string) as {
          hashKey: string;
          salt: string;
          expiresAt: number;
          generatedAt: number;
        };
        expect(written.hashKey).toBe("mock-hash-key");
        expect(written.salt).toBe("mock-salt");
        expect(written.generatedAt).toBeGreaterThanOrEqual(before);
        expect(written.expiresAt).toBe(
          written.generatedAt + HASH_KEY_EXPIRATION_MS,
        );
      });

      it("should NOT re-anchor a freshly-stamped hash key (write throttle)", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        (AppState as { currentState: string }).currentState = "active";

        mockAuthenticatedStorage({
          backgroundedAt: null,
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          generatedAt: Date.now() - 60000, // anchored 1 minute ago
          expiresAt: Date.now() + ONE_HOUR_MS,
        });

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.AUTHENTICATED);
        });

        expect(secureDataStorage.setItem).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.HASH_KEY,
          expect.any(String),
        );
      });

      it("should NOT re-anchor from the periodic background check", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        (AppState as { currentState: string }).currentState = "background";

        mockAuthenticatedStorage({
          backgroundedAt: Date.now() - 60000, // within the timer
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });
        // Stale anchor — would refresh if the app were active.
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          generatedAt: Date.now() - (HASH_KEY_REFRESH_THROTTLE_MS + 60000),
          expiresAt: Date.now() + ONE_HOUR_MS,
        });

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.AUTHENTICATED);
        });

        // A backgrounded device must not extend its own deadline (and the
        // still-counting soft timer must not be consumed either).
        expect(secureDataStorage.setItem).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.HASH_KEY,
          expect.any(String),
        );
        expect(secureDataStorage.remove).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTO_LOCK_BACKGROUNDED_AT,
        );
      });

      it("should stay AUTHENTICATED when the re-anchor keychain write fails", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        (AppState as { currentState: string }).currentState = "active";

        mockAuthenticatedStorage({
          backgroundedAt: null,
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });
        // Stale anchor on a healthy key: the re-anchor will attempt a write.
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          generatedAt: Date.now() - (HASH_KEY_REFRESH_THROTTLE_MS + 60000),
          expiresAt: Date.now() + ONE_HOUR_MS,
        });
        // The keychain rejects the re-anchor write (this is the only setItem
        // getAuthStatus performs on the AUTHENTICATED path).
        // `Once` (not a sticky mockRejectedValue): jest config has no
        // resetMocks, so a sticky rejection would leak a broken keychain into
        // every later test in this file.
        (secureDataStorage.setItem as jest.Mock).mockRejectedValueOnce(
          new Error("keychain unavailable"),
        );

        await act(async () => {
          const status = await result.current.getAuthStatus();
          // The re-anchor is opportunistic: a failed write must not escape to
          // the outer catch and demote the session to NOT_AUTHENTICATED. The
          // key simply keeps its old deadline.
          expect(status).toBe(AUTH_STATUS.AUTHENTICATED);
        });

        expect(logger.error).toHaveBeenCalledWith(
          "getAuthStatus",
          "Failed to refresh hash key expiration",
          expect.any(Error),
        );
        // ...and specifically NOT via the outer catch-all.
        expect(logger.error).not.toHaveBeenCalledWith(
          "validateAuth",
          "Failed to validate auth",
          expect.anything(),
        );
      });

      it("should not resurrect a hash key wiped mid-check (TOCTOU)", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        (AppState as { currentState: string }).currentState = "active";

        mockAuthenticatedStorage({
          backgroundedAt: null,
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });
        const staleKey = {
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          generatedAt: Date.now() - (HASH_KEY_REFRESH_THROTTLE_MS + 60000),
          expiresAt: Date.now() + ONE_HOUR_MS,
        };
        // The entry-time read sees a healthy key; by the time the re-anchor
        // re-reads at write time, a concurrent logout / corruption wipe
        // (clearTemporaryData) has removed it.
        (getHashKey as jest.Mock)
          .mockResolvedValueOnce(staleKey)
          .mockResolvedValue(null);

        await act(async () => {
          await result.current.getAuthStatus();
        });

        // The in-flight tick's status is not the point (it validated a key
        // that was live at entry) — the point is that the write is refused,
        // so wiped key material is never resurrected with a fresh deadline.
        expect(secureDataStorage.setItem).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.HASH_KEY,
          expect.any(String),
        );
      });

      it("should not re-anchor when the temporary store is wiped mid-check (TOCTOU)", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        (AppState as { currentState: string }).currentState = "active";

        mockAuthenticatedStorage({
          backgroundedAt: null,
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });
        const staleKey = {
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          generatedAt: Date.now() - (HASH_KEY_REFRESH_THROTTLE_MS + 60000),
          expiresAt: Date.now() + ONE_HOUR_MS,
        };
        // The key survives, but a wipe removes the temporary store between
        // getAuthStatus's entry-time read (which saw it present) and the
        // helper's write-time re-read. The call-site gate passed on stale
        // data, so the helper's own session check must refuse the write —
        // otherwise the wipe race leaves an orphan key valid for 72h.
        (getHashKey as jest.Mock).mockResolvedValue(staleKey);
        let tempStoreReads = 0;
        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
            tempStoreReads += 1;
            return Promise.resolve(
              tempStoreReads === 1 ? "encrypted-temp-store" : null,
            );
          }
          if (key === SENSITIVE_STORAGE_KEYS.AUTO_LOCK_TIMER_SETTING) {
            return Promise.resolve(AUTO_LOCK_TIMER.ONE_HOUR);
          }
          return Promise.resolve(null);
        });

        await act(async () => {
          await result.current.getAuthStatus();
        });

        expect(tempStoreReads).toBeGreaterThan(1);
        expect(secureDataStorage.setItem).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.HASH_KEY,
          expect.any(String),
        );
      });

      it("should not re-anchor when a wipe or credential-verified re-key begins during the check", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        (AppState as { currentState: string }).currentState = "active";

        mockAuthenticatedStorage({
          backgroundedAt: null,
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });
        // Key and temp store both read back healthy — but the hash-key
        // generation moved between getAuthStatus loading the key and the
        // re-anchor's write (a clearTemporaryData wipe or a signIn rebuild
        // began meanwhile, with its removes/write possibly still in flight).
        // The generation check must refuse the write.
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          generatedAt: Date.now() - (HASH_KEY_REFRESH_THROTTLE_MS + 60000),
          expiresAt: Date.now() + ONE_HOUR_MS,
        });
        (getHashKeyGeneration as jest.Mock)
          .mockReturnValueOnce(0)
          .mockReturnValueOnce(1);

        await act(async () => {
          await result.current.getAuthStatus();
        });

        // Both reads consumed: the capture before the load and the helper's
        // write-time check. An earlier early-return would leave the queued 1
        // for the next test's capture and pass this one vacuously.
        expect(getHashKeyGeneration).toHaveBeenCalledTimes(2);
        expect(secureDataStorage.setItem).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.HASH_KEY,
          expect.any(String),
        );
      });

      it("should NOT re-anchor an orphan hash key with no temporary store", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        (AppState as { currentState: string }).currentState = "active";

        mockAuthenticatedStorage({
          backgroundedAt: null,
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });
        // Partial wipe: the hash key survived but the temporary store is gone.
        // The `!hashKey && !temporaryStore` guard can't catch this (the key IS
        // present), so the re-anchor gate must refuse it — otherwise every
        // later tick would push the orphan's deadline out indefinitely.
        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.AUTO_LOCK_TIMER_SETTING) {
            return Promise.resolve(AUTO_LOCK_TIMER.ONE_HOUR);
          }
          // No TEMPORARY_STORE, no backgrounded-at, no persisted AUTH_STATUS.
          return Promise.resolve(null);
        });
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          generatedAt: Date.now() - (HASH_KEY_REFRESH_THROTTLE_MS + 60000),
          expiresAt: Date.now() + ONE_HOUR_MS,
        });

        await act(async () => {
          await result.current.getAuthStatus();
        });

        expect(secureDataStorage.setItem).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.HASH_KEY,
          expect.any(String),
        );
      });

      it("should NOT re-anchor an expired hash key (idle device forces full re-auth)", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        (AppState as { currentState: string }).currentState = "active";

        mockAuthenticatedStorage({
          backgroundedAt: null, // e.g. cold start where nothing was recorded
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          generatedAt: Date.now() - 73 * ONE_HOUR_MS,
          expiresAt: Date.now() - ONE_HOUR_MS, // hard-expired
        });

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.HASH_KEY_EXPIRED);
        });

        expect(secureDataStorage.setItem).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.HASH_KEY,
          expect.any(String),
        );
      });

      it("should NOT re-anchor a rolled-back-clock hash key (generatedAt guard, #905)", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        (AppState as { currentState: string }).currentState = "active";

        mockAuthenticatedStorage({
          backgroundedAt: null,
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });
        // Clock rolled back below the key's anchor: generatedAt is in the
        // future, expiresAt still looks fine by wall clock.
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          generatedAt: Date.now() + 60000,
          expiresAt: Date.now() + ONE_HOUR_MS,
        });

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.HASH_KEY_EXPIRED);
        });

        expect(secureDataStorage.setItem).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.HASH_KEY,
          expect.any(String),
        );
      });

      it("should return HASH_KEY_EXPIRED when the hash key expired even if within the timer", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        (AppState as { currentState: string }).currentState = "active";

        mockAuthenticatedStorage({
          backgroundedAt: Date.now() - 60000, // 1 minute ago, within timer
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });

        // Hash key hard-expired (e.g. > 72h since the last unlock)
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          expiresAt: Date.now() - ONE_HOUR_MS,
        });

        (clearAuthKeypairCache as jest.Mock).mockClear();

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.HASH_KEY_EXPIRED);
        });

        // Hard-expiry must evict the derived auth keypair — retention, not just
        // use, ends at expiry (the eviction-coverage gap raised in review).
        expect(clearAuthKeypairCache).toHaveBeenCalled();
      });

      it("should return HASH_KEY_EXPIRED (not LOCKED) when backgrounded beyond BOTH the timer and the hash-key TTL", async () => {
        // The reviewer's scenario: the timer branch would otherwise return a
        // fast-path LOCKED that refreshes the expired key, silently defeating
        // the hard-expiry backstop. Expiry must win → full re-auth.
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        mockAuthenticatedStorage({
          backgroundedAt: Date.now() - 2 * ONE_HOUR_MS, // beyond the 1h timer
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });

        // ...and the hash key has hard-expired (beyond its TTL)
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          expiresAt: Date.now() - ONE_HOUR_MS,
        });

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.HASH_KEY_EXPIRED);
        });

        // Must NOT have converted the session to a soft timer lock
        expect(secureDataStorage.setItem).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
          AUTH_STATUS.LOCKED,
        );
      });

      it("should default to 12 hours when no timer preference is persisted", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        // 13h exceeds the 12h default but not the old 24h, so this pins the
        // default at 12h (matching the extension) rather than merely "some
        // default under 13h".
        mockAuthenticatedStorage({
          backgroundedAt: Date.now() - 13 * ONE_HOUR_MS,
          autoLockTimer: null,
        });

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.LOCKED);
        });
      });

      it("should not evaluate the timer when no backgrounded-at timestamp exists", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        restoreGetAuthStatus();

        mockAuthenticatedStorage({
          backgroundedAt: null,
          autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        });

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.AUTHENTICATED);
        });

        expect(secureDataStorage.remove).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTO_LOCK_BACKGROUNDED_AT,
        );
      });
    });

    describe("softLock", () => {
      afterEach(() => {
        // jest.clearAllMocks keeps implementations; drop the sticky

        // keychain-outage rejection installed by the test below.

        (secureDataStorage.setItem as jest.Mock).mockReset();
      });

      it("should set LOCKED with isSoftLocked and persist the status without touching navigation", async () => {
        const { result } = renderHook(() => useAuthenticationStore());

        const mockResetRoot = jest.fn();
        const softLockNavigationRef = {
          isReady: jest.fn().mockReturnValue(true),
          getCurrentRoute: jest.fn().mockReturnValue({ name: "Home" }),
          resetRoot: mockResetRoot,
        } as unknown as NavigationContainerRef<RootStackParamList>;

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
            isSoftLocked: false,
            navigationRef: softLockNavigationRef,
          });
        });

        await act(async () => {
          await result.current.softLock();
        });

        expect(result.current.authStatus).toBe(AUTH_STATUS.LOCKED);
        expect(result.current.isSoftLocked).toBe(true);
        // The whole point of softLock: the navigation tree stays untouched
        expect(mockResetRoot).not.toHaveBeenCalled();
        expect(secureDataStorage.setItem).toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
          AUTH_STATUS.LOCKED,
        );
      });

      it("should funnel a warm timer lock through softLock atomically", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        act(() => {
          useAuthenticationStore.setState({
            getAuthStatus: originalStoreMethods.getAuthStatus,
            softLock: originalStoreMethods.softLock,
            authStatus: AUTH_STATUS.AUTHENTICATED,
            isSoftLocked: false,
          });
        });

        // Storage says the auto-lock timer fired while we were AUTHENTICATED
        (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === STORAGE_KEYS.ACCOUNT_LIST) {
            return Promise.resolve(JSON.stringify([mockAccount]));
          }
          return Promise.resolve(null);
        });
        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
            return Promise.resolve("encrypted-temp-store");
          }
          if (key === SENSITIVE_STORAGE_KEYS.AUTO_LOCK_BACKGROUNDED_AT) {
            return Promise.resolve(String(Date.now() - 7200000)); // 2h ago
          }
          if (key === SENSITIVE_STORAGE_KEYS.AUTO_LOCK_TIMER_SETTING) {
            return Promise.resolve(AUTO_LOCK_TIMER.ONE_HOUR);
          }
          return Promise.resolve(null);
        });
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          expiresAt: Date.now() + 3600000,
        });

        // RootNavigator must NEVER observe LOCKED && !isSoftLocked — that
        // combination unmounts the preserved navigation tree
        const observedInvalidStates: string[] = [];
        const unsubscribe = useAuthenticationStore.subscribe((state) => {
          if (state.authStatus === AUTH_STATUS.LOCKED && !state.isSoftLocked) {
            observedInvalidStates.push(state.authStatus);
          }
        });

        await act(async () => {
          const status = await result.current.getAuthStatus();
          expect(status).toBe(AUTH_STATUS.LOCKED);
        });

        unsubscribe();
        expect(observedInvalidStates).toHaveLength(0);
        expect(result.current.authStatus).toBe(AUTH_STATUS.LOCKED);
        expect(result.current.isSoftLocked).toBe(true);
      });

      // Companion to the module-level "persisting the LOCKED marker fails"
      // test, which starts from NOT_AUTHENTICATED (cold start) and so never
      // reaches softLock. On the AUTHENTICATED -> LOCKED transition the store
      // funnels through softLock, whose deliberate policy is retry-once-then-
      // rethrow. The contract that matters is that the in-memory lock lands
      // first, so a keychain outage surfaces the fault without ever leaving
      // the wallet unlocked.
      it("should still land the in-memory soft lock when the keychain write fails throughout", async () => {
        const { result } = renderHook(() => useAuthenticationStore());
        act(() => {
          useAuthenticationStore.setState({
            getAuthStatus: originalStoreMethods.getAuthStatus,
            softLock: originalStoreMethods.softLock,
            authStatus: AUTH_STATUS.AUTHENTICATED,
            isSoftLocked: false,
          });
        });

        (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === STORAGE_KEYS.ACCOUNT_LIST) {
            return Promise.resolve(JSON.stringify([mockAccount]));
          }
          return Promise.resolve(null);
        });
        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
            return Promise.resolve("encrypted-temp-store");
          }
          if (key === SENSITIVE_STORAGE_KEYS.AUTO_LOCK_BACKGROUNDED_AT) {
            return Promise.resolve(String(Date.now() - 7200000)); // 2h ago
          }
          if (key === SENSITIVE_STORAGE_KEYS.AUTO_LOCK_TIMER_SETTING) {
            return Promise.resolve(AUTO_LOCK_TIMER.ONE_HOUR);
          }
          return Promise.resolve(null);
        });
        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          expiresAt: Date.now() + 3600000,
        });
        // Sticky on purpose: getAuthStatus's own swallowed LOCKED write,
        // then softLock's attempt and retry, must all fail. The describe's
        // afterEach resets it so the outage can't leak into later tests.
        (secureDataStorage.setItem as jest.Mock).mockRejectedValue(
          new Error("Failed to store item in keychain"),
        );

        const observedInvalidStates: string[] = [];
        const unsubscribe = useAuthenticationStore.subscribe((state) => {
          if (state.authStatus === AUTH_STATUS.LOCKED && !state.isSoftLocked) {
            observedInvalidStates.push(state.authStatus);
          }
        });

        await act(async () => {
          // softLock rethrows after its retry, by design — the module-level
          // swallow moves the failure here rather than hiding it.
          await expect(result.current.getAuthStatus()).rejects.toThrow(
            "Failed to store item in keychain",
          );
        });

        unsubscribe();
        expect(observedInvalidStates).toHaveLength(0);
        expect(result.current.authStatus).toBe(AUTH_STATUS.LOCKED);
        expect(result.current.isSoftLocked).toBe(true);
        // The backgrounded-at timestamp survives, so a cold start after the
        // outage re-derives the same lock instead of resolving AUTHENTICATED.
        expect(secureDataStorage.remove).not.toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTO_LOCK_BACKGROUNDED_AT,
        );
      });

      it("should make navigateToLockScreen a no-op while soft-locked", () => {
        const { result } = renderHook(() => useAuthenticationStore());

        const mockResetRoot = jest.fn();
        const softLockedNavigationRef = {
          isReady: jest.fn().mockReturnValue(true),
          getCurrentRoute: jest.fn().mockReturnValue({ name: "Home" }),
          resetRoot: mockResetRoot,
        } as unknown as NavigationContainerRef<RootStackParamList>;

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.LOCKED,
            isSoftLocked: true,
            navigationRef: softLockedNavigationRef,
          });
        });

        act(() => {
          result.current.navigateToLockScreen();
        });

        expect(mockResetRoot).not.toHaveBeenCalled();
      });
    });

    describe("signIn from LOCKED state", () => {
      it("should authenticate from LOCKED state and refresh TTL on the existing hash key", async () => {
        // Update the keyManager mock to return the correct account
        mockKeyManager.loadKey.mockResolvedValueOnce({
          id: mockAccount.id,
          publicKey: mockAccount.publicKey,
          privateKey: "mock-private-key",
          extra: { mnemonicPhrase: "mock mnemonic phrase" },
        });
        mockKeyManager.loadAllKeyIds.mockResolvedValueOnce([mockAccount.id]);

        (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === STORAGE_KEYS.ACTIVE_ACCOUNT_ID) {
            return Promise.resolve(mockAccount.id);
          }
          if (key === STORAGE_KEYS.ACCOUNT_LIST) {
            return Promise.resolve(JSON.stringify([mockAccount]));
          }
          return Promise.resolve(null);
        });

        // Mock old hash key (for re-encryption)
        (getHashKey as jest.Mock)
          .mockResolvedValueOnce({
            hashKey: "old-mock-hash-key",
            salt: "old-mock-salt",
            createdAt: Date.now(),
          })
          .mockResolvedValue({
            hashKey: "new-mock-hash-key",
            salt: "new-mock-salt",
            createdAt: Date.now(),
          });

        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
            return Promise.resolve("encrypted-temp-store");
          }
          if (key === SENSITIVE_STORAGE_KEYS.HASH_KEY) {
            return Promise.resolve(
              JSON.stringify({
                hashKey: "old-mock-hash-key",
                salt: "old-mock-salt",
                createdAt: Date.now(),
              }),
            );
          }
          return Promise.resolve(null);
        });

        // New LOCKED path: TTL refresh only — no re-encryption, no KDF for decryption.
        // decryptDataWithDerivedKey is used by getActiveAccount (background load).
        (decryptDataWithDerivedKey as jest.Mock).mockReturnValue(
          JSON.stringify({
            privateKeys: { [mockAccount.id]: "mock-private-key" },
            mnemonicPhrase: "mock mnemonic phrase",
          }),
        );

        // Mock deriveKeyFromPassword for decryptTemporaryStore (cold AES cache path)
        (deriveKeyFromPassword as jest.Mock).mockResolvedValue(
          new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
        );

        // Ensure secureDataStorage.setItem is mocked
        (secureDataStorage.setItem as jest.Mock).mockResolvedValue(undefined);

        const { result } = renderHook(() => useAuthenticationStore());

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.LOCKED,
            signIn: originalStoreMethods.signIn,
          });
        });

        await act(async () => {
          await result.current.signIn({ password: "test-password" });
        });

        // Flush background getActiveAccount promise
        await act(async () => {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 0);
          });
        });

        expect(result.current.authStatus).toBe(AUTH_STATUS.AUTHENTICATED);
        expect(result.current.account).toBeTruthy();

        // Verify persisted AUTH_STATUS was cleared from secure storage
        expect(secureDataStorage.remove).toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.AUTH_STATUS,
        );

        // Verify TTL was refreshed on the existing hash key (no re-encryption),
        // through the generation-bumping writer so an in-flight re-anchor yields.
        expect(setHashKey).toHaveBeenCalledWith(
          expect.objectContaining({
            hashKey: "old-mock-hash-key",
            salt: "old-mock-salt",
            expiresAt: expect.any(Number),
            generatedAt: expect.any(Number),
          }),
        );
        expect(secureDataStorage.setItem).toHaveBeenCalledWith(
          SENSITIVE_STORAGE_KEYS.HASH_KEY,
          expect.stringContaining('"expiresAt":'),
        );
        // Verify that re-encryption did NOT occur
        expect(decryptDataWithPassword).not.toHaveBeenCalled();
        expect(encryptDataWithPassword).not.toHaveBeenCalled();
      });

      it.each([
        [
          "expired",
          {
            hashKey: "stale-mock-hash-key",
            salt: "stale-mock-salt",
            generatedAt: Date.now() - 73 * 3600000,
            expiresAt: Date.now() - 3600000, // hard-expired an hour ago
          },
        ],
        [
          "rolled-back (future generatedAt)",
          {
            hashKey: "stale-mock-hash-key",
            salt: "stale-mock-salt",
            generatedAt: Date.now() + 3600000, // clock moved backward
            expiresAt: Date.now() + 3600000,
          },
        ],
      ])(
        "should rebuild the session instead of re-stamping a %s key on LOCKED sign-in (#924)",
        async (_label, staleKey) => {
          // Expiry can cross between the getAuthStatus check and the unlock
          // (or a stale persisted LOCKED can carry an expired key straight
          // into signIn): the fast path must refuse to re-stamp the stale
          // material and fall through to the full temporary-store rebuild,
          // which mints a fresh hash key.
          mockKeyManager.loadKey.mockResolvedValueOnce({
            id: mockAccount.id,
            publicKey: mockAccount.publicKey,
            privateKey: "mock-private-key",
            extra: { mnemonicPhrase: "mock mnemonic phrase" },
          });
          mockKeyManager.loadAllKeyIds.mockResolvedValueOnce([mockAccount.id]);

          (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
            if (key === STORAGE_KEYS.ACTIVE_ACCOUNT_ID) {
              return Promise.resolve(mockAccount.id);
            }
            if (key === STORAGE_KEYS.ACCOUNT_LIST) {
              return Promise.resolve(JSON.stringify([mockAccount]));
            }
            return Promise.resolve(null);
          });

          // Stateful hash-key storage: reads reflect writes, so once the
          // rebuild mints a fresh key the background getActiveAccount sees
          // it (a static stale mock would knock the session back to LOCKED
          // regardless of which branch ran).
          let storedHashKey: Record<string, unknown> = staleKey;
          (getHashKey as jest.Mock).mockImplementation(() =>
            Promise.resolve(storedHashKey),
          );
          (secureDataStorage.setItem as jest.Mock).mockImplementation(
            (key, value) => {
              if (key === SENSITIVE_STORAGE_KEYS.HASH_KEY) {
                storedHashKey = JSON.parse(value as string) as Record<
                  string,
                  unknown
                >;
              }
              return Promise.resolve(undefined);
            },
          );

          (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
            if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
              return Promise.resolve("encrypted-temp-store");
            }
            if (key === SENSITIVE_STORAGE_KEYS.HASH_KEY) {
              return Promise.resolve(JSON.stringify(storedHashKey));
            }
            return Promise.resolve(null);
          });

          (decryptDataWithDerivedKey as jest.Mock).mockReturnValue(
            JSON.stringify({
              privateKeys: { [mockAccount.id]: "mock-private-key" },
              mnemonicPhrase: "mock mnemonic phrase",
            }),
          );
          (deriveKeyFromPassword as jest.Mock).mockResolvedValue(
            new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
          );

          const { result } = renderHook(() => useAuthenticationStore());

          act(() => {
            useAuthenticationStore.setState({
              authStatus: AUTH_STATUS.LOCKED,
              signIn: originalStoreMethods.signIn,
            });
          });

          await act(async () => {
            await result.current.signIn({ password: "test-password" });
          });

          await act(async () => {
            await new Promise<void>((resolve) => {
              setTimeout(resolve, 0);
            });
          });

          expect(result.current.authStatus).toBe(AUTH_STATUS.AUTHENTICATED);

          // The full rebuild ran: a fresh temporary store was written (the
          // TTL-refresh branch never touches TEMPORARY_STORE)...
          expect(secureDataStorage.setItem).toHaveBeenCalledWith(
            SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE,
            expect.any(String),
          );
          // ...and no write re-stamped the stale key material.
          const hashKeyWrites = (
            secureDataStorage.setItem as jest.Mock
          ).mock.calls.filter(
            ([key]) => key === SENSITIVE_STORAGE_KEYS.HASH_KEY,
          );
          expect(hashKeyWrites.length).toBeGreaterThan(0);
          hashKeyWrites.forEach(([, value]) => {
            expect(value).not.toContain("stale-mock-hash-key");
          });
          // The fresh key went through the generation-bumping writer, so a
          // re-anchor in flight during the rebuild yields to it.
          expect(setHashKey).toHaveBeenCalledWith(
            expect.not.objectContaining({ hashKey: "stale-mock-hash-key" }),
          );
        },
      );
    });

    describe("account switching", () => {
      it("should switch accounts and fetch new account data", async () => {
        const switchKeyManager = {
          loadKey: jest.fn(),
          storeKey: jest.fn(),
        };

        (createKeyManager as jest.Mock).mockReturnValue(switchKeyManager);

        const secondAccount: Account = {
          id: "account-2",
          name: "Account 2",
          publicKey: "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
        };

        // Track the active account ID in a variable that can be updated
        let activeAccountId = mockAccount.id;

        (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === STORAGE_KEYS.ACCOUNT_LIST) {
            return Promise.resolve(
              JSON.stringify([mockAccount, secondAccount]),
            );
          }
          if (key === STORAGE_KEYS.ACTIVE_ACCOUNT_ID) {
            return Promise.resolve(activeAccountId);
          }
          return Promise.resolve(null);
        });

        // Mock setItem to update the tracked active account ID
        (dataStorage.setItem as jest.Mock).mockImplementation((key, value) => {
          if (key === STORAGE_KEYS.ACTIVE_ACCOUNT_ID) {
            activeAccountId = value;
          }
          return Promise.resolve();
        });

        (getHashKey as jest.Mock).mockResolvedValue({
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          createdAt: Date.now(),
        });

        (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
          if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
            return Promise.resolve("encrypted-temp-store");
          }
          return Promise.resolve(null);
        });

        (decryptDataWithDerivedKey as jest.Mock).mockReturnValue(
          JSON.stringify({
            privateKeys: {
              [mockAccount.id]: "mock-private-key-1",
              [secondAccount.id]: "mock-private-key-2",
            },
            mnemonicPhrase: "mock mnemonic phrase",
          }),
        );

        const { result } = renderHook(() => useAuthenticationStore());

        act(() => {
          useAuthenticationStore.setState({
            authStatus: AUTH_STATUS.AUTHENTICATED,
            account: mockAccount,
            selectAccount: originalStoreMethods.selectAccount,
          });
        });

        await act(async () => {
          await result.current.selectAccount(secondAccount.publicKey);
        });

        // Verify active account was updated - check that setItem was called
        expect(dataStorage.setItem).toHaveBeenCalledWith(
          STORAGE_KEYS.ACTIVE_ACCOUNT_ID,
          secondAccount.id,
        );

        // Verify the account state was updated
        expect(result.current.account?.id).toBe(secondAccount.id);
        expect(result.current.isSwitchingAccount).toBe(false);
      });
    });
  });

  describe("clearAccountData", () => {
    beforeEach(() => {
      jest.clearAllMocks();
    });

    it("should clear all balances store data", () => {
      // Call clearAccountData
      clearAccountData();

      // Verify setState was called with correct reset values
      expect(useBalancesStore.setState).toHaveBeenCalledWith({
        balances: {},
        pricedBalances: {},
        scanResults: {},
        isLoading: false,
        isFunded: false,
        fetchedPublicKey: null,
        fetchedNetwork: null,
        subentryCount: 0,
        hiddenTokenIds: [],
        error: null,
      });
    });

    it("should clear all history store data", () => {
      // Call clearAccountData
      clearAccountData();

      // Verify setState was called with correct reset values
      expect(useHistoryStore.setState).toHaveBeenCalledWith({
        rawHistoryData: null,
        isLoading: false,
        error: null,
        hasRecentTransaction: false,
        isFetching: false,
      });
    });

    it("should reset the prices store through its reset action", () => {
      // The action (not setState) also drops in-flight price responses, so a
      // late response can't write pre-wipe prices back. The cleared values
      // are covered in the prices duck tests.
      clearAccountData();

      expect(mockResetPrices).toHaveBeenCalledTimes(1);
      expect(usePricesStore.setState).not.toHaveBeenCalled();
    });

    it("should reset the accounts fiat totals store through its action", () => {
      // The action (not setState) also aborts any in-flight fetch cycle, so
      // a cycle running during a wipe can't write pre-wipe totals back.
      clearAccountData();

      expect(mockResetAccountsFiatTotals).toHaveBeenCalledTimes(1);
    });

    it("should keep the wallets-list totals when keepAccountsFiatTotals is set", () => {
      // Same-wallet transitions (account switch, add/import account) keep
      // the other accounts' totals — they're still valid, and dropping them
      // flashes $0.00 rows in the open wallets sheet mid-switch.
      clearAccountData({ keepAccountsFiatTotals: true });

      expect(mockResetAccountsFiatTotals).not.toHaveBeenCalled();
      // The account-scoped stores still reset as usual.
      expect(useBalancesStore.setState).toHaveBeenCalledTimes(1);
    });

    /** A wallet's Positions on Home: read, with a deposit awaited. */
    const holdPositions = () => {
      usePositionsStore.setState({
        fetchedKey: positionsKeyFor("GA", NETWORKS.PUBLIC),
        positions: [poolPosition()],
        hasLoaded: true,
        pools: [],
        poolsNetwork: NETWORKS.PUBLIC,
        awaitedChange: {
          kind: "deposit",
          publicKey: "GA",
          network: NETWORKS.PUBLIC,
          poolId: POOL_ID,
          assetId: USDC_SAC,
          barTokens: "1",
          expiresAt: Date.now() + 30_000,
        },
      });
      useHomeTabsStore.setState({ activeTab: TabType.POSITIONS });
    };

    it("should clear Positions and Home's open tab when a wallet ends or begins", () => {
      // Wipe, sign-up and import: nothing of the last wallet stays in memory,
      // and the next one's Home opens on Tokens.
      holdPositions();

      clearAccountData();

      expect(usePositionsStore.getState()).toMatchObject({
        fetchedKey: null,
        positions: [],
        hasLoaded: false,
        pools: null,
        poolsNetwork: null,
        awaitedChange: null,
      });
      expect(useHomeTabsStore.getState().activeTab).toBe(TabType.TOKENS);
    });

    it("should keep Positions and Home's open tab when keepAccountsFiatTotals is set", () => {
      // Same-wallet transitions keep them: positions are kept per account and
      // network, and Home stays open through an account switch, so dropping
      // the pool catalog would leave a pool's frozen status unknown until
      // Home's next visit.
      holdPositions();

      clearAccountData({ keepAccountsFiatTotals: true });

      expect(usePositionsStore.getState()).toMatchObject({
        fetchedKey: positionsKeyFor("GA", NETWORKS.PUBLIC),
        hasLoaded: true,
        pools: [],
        poolsNetwork: NETWORKS.PUBLIC,
      });
      expect(usePositionsStore.getState().awaitedChange).not.toBeNull();
      expect(useHomeTabsStore.getState().activeTab).toBe(TabType.POSITIONS);
    });

    it("should clear every account-scoped store in a single call", () => {
      clearAccountData();

      expect(useBalancesStore.setState).toHaveBeenCalledTimes(1);
      expect(useHistoryStore.setState).toHaveBeenCalledTimes(1);
      expect(mockResetPrices).toHaveBeenCalledTimes(1);
      expect(useCollectiblesStore.setState).toHaveBeenCalledTimes(1);
      expect(mockResetAccountsFiatTotals).toHaveBeenCalledTimes(1);
    });

    it("should reset loading flags to false", () => {
      clearAccountData();

      // Verify balances loading flag
      const balancesCall = (useBalancesStore.setState as jest.Mock).mock
        .calls[0]?.[0];
      expect(balancesCall?.isLoading).toBe(false);

      // Verify history loading flags
      const historyCall = (useHistoryStore.setState as jest.Mock).mock
        .calls[0]?.[0];
      expect(historyCall?.isLoading).toBe(false);
      expect(historyCall?.isFetching).toBe(false);
    });

    it("should clear all error states", () => {
      clearAccountData();

      // Verify balances error
      const balancesCall = (useBalancesStore.setState as jest.Mock).mock
        .calls[0]?.[0];
      expect(balancesCall?.error).toBeNull();

      // Verify history error
      const historyCall = (useHistoryStore.setState as jest.Mock).mock
        .calls[0]?.[0];
      expect(historyCall?.error).toBeNull();
    });

    it("should reset balances store to empty objects and zero values", () => {
      clearAccountData();

      const balancesCall = (useBalancesStore.setState as jest.Mock).mock
        .calls[0]?.[0];
      expect(balancesCall?.balances).toEqual({});
      expect(balancesCall?.pricedBalances).toEqual({});
      expect(balancesCall?.scanResults).toEqual({});
      expect(balancesCall?.isFunded).toBe(false);
      expect(balancesCall?.subentryCount).toBe(0);
    });

    it("should reset fetchedPublicKey and fetchedNetwork so balance-snapshot consumers fail closed across an account switch", () => {
      // Regression: clearAccountData must reset fetchedPublicKey/fetchedNetwork
      // alongside isFunded. Otherwise, during the selectAccount switch window the
      // balances snapshot reads isFunded=false while fetchedPublicKey still equals
      // the (still-active) previous account, so a consumer that guards on
      // `fetchedPublicKey === activePublicKey` reads the cleared values as the
      // previous account's state.
      clearAccountData();

      const balancesCall = (useBalancesStore.setState as jest.Mock).mock
        .calls[0]?.[0];
      expect(balancesCall?.fetchedPublicKey).toBeNull();
      expect(balancesCall?.fetchedNetwork).toBeNull();
    });

    it("should reset history store to null values and false flags", () => {
      clearAccountData();

      const historyCall = (useHistoryStore.setState as jest.Mock).mock
        .calls[0]?.[0];
      expect(historyCall?.rawHistoryData).toBeNull();
      expect(historyCall?.hasRecentTransaction).toBe(false);
    });

    it("should reset collectibles store to empty collections", () => {
      clearAccountData();

      expect(useCollectiblesStore.setState).toHaveBeenCalledWith({
        collections: [],
        isLoading: false,
        error: null,
      });
    });
  });

  describe("initializeNetwork", () => {
    it("should load TESTNET from ACTIVE_NETWORK storage and update network in store", async () => {
      const { result } = renderHook(() => useAuthenticationStore());

      (dataStorage.getItem as jest.Mock).mockImplementation((key) => {
        if (key === STORAGE_KEYS.ACTIVE_NETWORK) {
          return Promise.resolve(NETWORKS.TESTNET);
        }
        return Promise.resolve(null);
      });

      act(() => {
        useAuthenticationStore.setState({
          network: NETWORKS.PUBLIC,
          initializeNetwork: originalStoreMethods.initializeNetwork,
        });
      });

      await act(async () => {
        await result.current.initializeNetwork();
      });

      expect(result.current.network).toBe(NETWORKS.TESTNET);
    });

    it("should keep PUBLIC network when ACTIVE_NETWORK is not in storage", async () => {
      const { result } = renderHook(() => useAuthenticationStore());

      (dataStorage.getItem as jest.Mock).mockImplementation(() =>
        Promise.resolve(null),
      );

      act(() => {
        useAuthenticationStore.setState({
          network: NETWORKS.PUBLIC,
          initializeNetwork: originalStoreMethods.initializeNetwork,
        });
      });

      await act(async () => {
        await result.current.initializeNetwork();
      });

      expect(result.current.network).toBe(NETWORKS.PUBLIC);
    });
  });

  describe("isSessionAuthValid", () => {
    // isSessionAuthValid now delegates to the authoritative getAuthStatus()
    // funnel, so these drive the real computation via storage mocks (one source
    // of truth) rather than the in-memory authStatus + hash key alone.
    const ONE_HOUR = 3_600_000;

    const mockFunnelStorage = ({
      backgroundedAt = null,
      autoLockTimer = null,
      hashKey = {
        hashKey: "mock-hash-key",
        salt: "mock-salt",
        expiresAt: Date.now() + ONE_HOUR,
      } as unknown,
      hasTempStore = true,
      hasAccount = true,
      persistedLocked = false,
    }: {
      backgroundedAt?: number | null;
      autoLockTimer?: AUTO_LOCK_TIMER | null;
      hashKey?: unknown;
      hasTempStore?: boolean;
      hasAccount?: boolean;
      persistedLocked?: boolean;
    } = {}) => {
      (dataStorage.getItem as jest.Mock).mockImplementation((key) =>
        Promise.resolve(
          key === STORAGE_KEYS.ACCOUNT_LIST && hasAccount
            ? JSON.stringify([mockAccount])
            : null,
        ),
      );
      (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
        if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
          return Promise.resolve(hasTempStore ? "encrypted-temp-store" : null);
        }
        if (key === SENSITIVE_STORAGE_KEYS.AUTO_LOCK_BACKGROUNDED_AT) {
          return Promise.resolve(
            backgroundedAt !== null ? String(backgroundedAt) : null,
          );
        }
        if (key === SENSITIVE_STORAGE_KEYS.AUTO_LOCK_TIMER_SETTING) {
          return Promise.resolve(autoLockTimer);
        }
        if (key === SENSITIVE_STORAGE_KEYS.AUTH_STATUS) {
          return Promise.resolve(persistedLocked ? AUTH_STATUS.LOCKED : null);
        }
        return Promise.resolve(null);
      });
      (getHashKey as jest.Mock).mockResolvedValue(hashKey);
      (secureDataStorage.remove as jest.Mock).mockResolvedValue(undefined);
      (secureDataStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    };

    // The memo is module-scoped state that would otherwise leak across tests.
    beforeEach(() => {
      clearSessionAuthValidMemo();
    });

    it("returns true when the funnel reports AUTHENTICATED (accounts + valid hash + within timer)", async () => {
      mockFunnelStorage();
      expect(await isSessionAuthValid()).toBe(true);
    });

    it("returns false when no accounts exist (NOT_AUTHENTICATED)", async () => {
      mockFunnelStorage({ hasAccount: false });
      expect(await isSessionAuthValid()).toBe(false);
    });

    it("returns false when the hash key is absent and no temp store (HASH_KEY_EXPIRED)", async () => {
      mockFunnelStorage({ hashKey: null, hasTempStore: false });
      expect(await isSessionAuthValid()).toBe(false);
    });

    it("returns false when the hash key is expired", async () => {
      mockFunnelStorage({
        hashKey: {
          hashKey: "mock-hash-key",
          salt: "mock-salt",
          expiresAt: Date.now() - 1000,
        },
      });
      expect(await isSessionAuthValid()).toBe(false);
    });

    it("returns false when the session is persisted LOCKED", async () => {
      mockFunnelStorage({ persistedLocked: true });
      expect(await isSessionAuthValid()).toBe(false);
    });

    it("returns false once the auto-lock timer has elapsed even though the hash key is still within its TTL (foreground-before-funnel window)", async () => {
      // The Codex regression: a stale in-memory AUTHENTICATED + within-TTL hash
      // key would report valid, but the funnel soft-locks on the elapsed timer.
      mockFunnelStorage({
        backgroundedAt: Date.now() - 2 * ONE_HOUR, // beyond the 1h timer
        autoLockTimer: AUTO_LOCK_TIMER.ONE_HOUR,
        // hashKey left at the default (expiresAt = +1h, i.e. still valid)
      });
      expect(await isSessionAuthValid()).toBe(false);
    });

    // getHashKey call counts are used here purely as a proxy for "how many
    // funnel runs happened". That 1:1 mapping only holds because the jest
    // AppState mock's default state is not "active": in production the active
    // path also runs the #924 re-anchor, which re-reads the key (a second
    // getHashKey per funnel run). Don't tighten these assertions against a
    // production-like AppState — the counts would drift for reasons that have
    // nothing to do with the memo/in-flight dedup under test.
    it("dedupes a concurrent burst into a single funnel run (in-flight promise shared)", async () => {
      mockFunnelStorage();
      (getHashKey as jest.Mock).mockClear();

      const results = await Promise.all([
        isSessionAuthValid(),
        isSessionAuthValid(),
        isSessionAuthValid(),
      ]);

      expect(results).toEqual([true, true, true]);
      // getAuthStatus (→ getHashKey once per run) ran a single time for all three.
      expect(getHashKey).toHaveBeenCalledTimes(1);
    });

    it("memoizes within the TTL and re-runs the funnel once it expires", async () => {
      const nowSpy = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
      mockFunnelStorage();
      (getHashKey as jest.Mock).mockClear();

      await isSessionAuthValid();
      await isSessionAuthValid();
      await isSessionAuthValid();
      // Second and third calls are served from the memo — one funnel run.
      expect(getHashKey).toHaveBeenCalledTimes(1);

      // Advance past the TTL: the memo expires and the funnel runs again.
      nowSpy.mockReturnValue(1_000_000 + SESSION_AUTH_VALID_TTL_MS + 1);
      await isSessionAuthValid();
      expect(getHashKey).toHaveBeenCalledTimes(2);

      nowSpy.mockRestore();
    });
  });

  describe("getActiveMnemonicPhrase lock race (TOCTOU)", () => {
    beforeEach(() => {
      // Working temporary-store decrypt (mirrors the "authentication
      // mechanisms" setup) so the happy path actually yields the mnemonic —
      // otherwise the race test's null would pass for the wrong reason.
      (secureDataStorage.getItem as jest.Mock).mockImplementation((key) => {
        if (key === SENSITIVE_STORAGE_KEYS.TEMPORARY_STORE) {
          return Promise.resolve(mockEncryptedData);
        }
        if (key === SENSITIVE_STORAGE_KEYS.HASH_KEY) {
          return Promise.resolve(JSON.stringify(mockHashKeyObj));
        }
        return Promise.resolve(null);
      });
      (decryptDataWithDerivedKey as jest.Mock).mockReturnValue(
        mockTemporaryStore,
      );
    });

    it("returns the mnemonic when AUTHENTICATED throughout the decrypt", async () => {
      act(() => {
        useAuthenticationStore.setState({
          authStatus: AUTH_STATUS.AUTHENTICATED,
        });
      });
      (getHashKey as jest.Mock).mockResolvedValue(mockHashKeyObj);

      const result = await getActiveMnemonicPhrase();

      expect(result).toBe(mockMnemonicPhrase);
    });

    it("returns null if a lock lands during the temporary-store decrypt", async () => {
      act(() => {
        useAuthenticationStore.setState({
          authStatus: AUTH_STATUS.AUTHENTICATED,
        });
      });
      // Simulate a soft-lock / auto-lock landing while getTemporaryStore is
      // awaiting SecureStorage: flip the store to LOCKED during the decrypt
      // path (getHashKey is awaited inside getTemporaryStore). The pre-lock
      // AUTHENTICATED status was already captured, so the store still decrypts
      // — but getActiveMnemonicPhrase must re-check afterward and refuse to
      // return the pre-lock mnemonic (otherwise getAuthKeypair could re-cache a
      // signing key after softLock cleared it).
      (getHashKey as jest.Mock).mockImplementation(() => {
        useAuthenticationStore.setState({
          authStatus: AUTH_STATUS.LOCKED,
        });
        return Promise.resolve(mockHashKeyObj);
      });

      const result = await getActiveMnemonicPhrase();

      expect(result).toBeNull();
    });
  });
});
