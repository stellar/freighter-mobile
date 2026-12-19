import * as amplitude from "@amplitude/analytics-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { STORAGE_KEYS } from "services/analytics/constants";

// jest.setup.js stubs this module for every suite. This suite tests the real
// implementation.
jest.unmock("services/analytics/user");

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

// The SDK's current user id. setUserId writes it and getUserId reads it, the
// same as the real SDK (which also persists it).
let mockSdkUserId: string | undefined;
jest.mock("@amplitude/analytics-react-native", () => ({
  setUserId: jest.fn((id: string | undefined) => {
    mockSdkUserId = id;
  }),
  getUserId: jest.fn(() => mockSdkUserId),
}));

jest.mock("services/analytics/core", () => ({
  isInitialized: jest.fn(() => true),
}));

const mockStoreState = {
  isEnabled: true,
  userId: null as string | null,
  setUserId: jest.fn((userId: string | null) => {
    mockStoreState.userId = userId;
  }),
};
jest.mock("ducks/analytics", () => ({
  useAnalyticsStore: { getState: () => mockStoreState },
}));

const WALLET_ID = "ab".repeat(32);
const NUMERIC_ID = "5731829350482309";

const mockGetItem = AsyncStorage.getItem as jest.Mock;
const mockSetItem = AsyncStorage.setItem as jest.Mock;
const mockRemoveItem = AsyncStorage.removeItem as jest.Mock;

// Load after the mocks, and fresh per test, so module-level caches reset.
const loadUser = (): typeof import("services/analytics/user") => {
  let mod: typeof import("services/analytics/user");
  jest.isolateModules(() => {
    mod = jest.requireActual("services/analytics/user");
  });
  return mod!;
};

describe("analytics user identity", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSdkUserId = undefined;
    mockStoreState.isEnabled = true;
    mockStoreState.userId = null;
    mockGetItem.mockResolvedValue(null);
    mockSetItem.mockResolvedValue(undefined);
    mockRemoveItem.mockResolvedValue(undefined);
  });

  describe("identifyUser", () => {
    it("leaves a fresh install anonymous in Amplitude, but keeps an id for Sentry", async () => {
      const { identifyUser } = loadUser();

      await identifyUser();

      // A clear, never the random id. The clear is sent every time because
      // the SDK getter is undefined until the async init ends.
      expect(amplitude.setUserId).toHaveBeenCalledTimes(1);
      expect(amplitude.setUserId).toHaveBeenCalledWith(undefined);
      // The random id is still created and stored for Sentry.
      expect(mockSetItem).toHaveBeenCalledWith(
        STORAGE_KEYS.METRICS_USER_ID,
        expect.stringMatching(/^\d+$/),
      );
      expect(mockStoreState.setUserId).toHaveBeenCalledWith(
        expect.stringMatching(/^\d+$/),
      );
    });

    it("never sends a numeric placeholder id, and clears one the SDK kept", async () => {
      mockGetItem.mockResolvedValue(NUMERIC_ID);
      mockSdkUserId = NUMERIC_ID;
      const { identifyUser } = loadUser();

      await identifyUser();

      expect(amplitude.setUserId).toHaveBeenCalledTimes(1);
      expect(amplitude.setUserId).toHaveBeenCalledWith(undefined);
      expect(mockStoreState.setUserId).toHaveBeenCalledWith(NUMERIC_ID);
    });

    it("clears a saved numeric id even when the SDK getter is not ready yet", async () => {
      mockGetItem.mockResolvedValue(NUMERIC_ID);
      // Before the async init ends, the SDK getter returns undefined.
      mockSdkUserId = undefined;
      const { identifyUser } = loadUser();

      await identifyUser();

      expect(amplitude.setUserId).toHaveBeenCalledWith(undefined);
    });

    it("sends the stored wallet id", async () => {
      mockGetItem.mockResolvedValue(WALLET_ID);
      const { identifyUser } = loadUser();

      await identifyUser();

      expect(amplitude.setUserId).toHaveBeenCalledWith(WALLET_ID);
    });

    it("clears the Amplitude user id while analytics is disabled", async () => {
      mockStoreState.isEnabled = false;
      mockGetItem.mockResolvedValue(WALLET_ID);
      mockSdkUserId = WALLET_ID; // the SDK restored a persisted id
      const { identifyUser } = loadUser();

      await identifyUser();

      expect(amplitude.setUserId).not.toHaveBeenCalledWith(WALLET_ID);
      expect(mockSdkUserId).toBeUndefined();
    });

    it("a pending identify does not set the id after analytics turns off", async () => {
      let resolveRead: (value: string | null) => void = () => {};
      mockGetItem.mockReturnValueOnce(
        new Promise<string | null>((resolve) => {
          resolveRead = resolve;
        }),
      );
      const { identifyUser } = loadUser();

      const pendingIdentify = identifyUser(); // reads storage, waits
      mockStoreState.isEnabled = false;
      await identifyUser(); // the opt-out clears the id
      resolveRead(WALLET_ID);
      await pendingIdentify;

      expect(amplitude.setUserId).not.toHaveBeenCalledWith(WALLET_ID);
      expect(mockSdkUserId).toBeUndefined();
    });

    it("sends the wallet id again when analytics turns back on", async () => {
      mockGetItem.mockResolvedValue(WALLET_ID);
      const { identifyUser } = loadUser();
      await identifyUser();
      expect(mockSdkUserId).toBe(WALLET_ID);

      mockStoreState.isEnabled = false;
      await identifyUser();
      expect(mockSdkUserId).toBeUndefined();

      mockStoreState.isEnabled = true;
      await identifyUser();
      expect(mockSdkUserId).toBe(WALLET_ID);
    });
  });

  describe("adoptWalletUserId", () => {
    it("persists the wallet id and sends it to Amplitude", async () => {
      mockGetItem.mockResolvedValueOnce(NUMERIC_ID);
      const { identifyUser, adoptWalletUserId } = loadUser();
      await identifyUser();
      mockGetItem.mockResolvedValue(WALLET_ID);

      await adoptWalletUserId(WALLET_ID);

      expect(mockSetItem).toHaveBeenCalledWith(
        STORAGE_KEYS.METRICS_USER_ID,
        WALLET_ID,
      );
      expect(mockSdkUserId).toBe(WALLET_ID);
      expect(mockStoreState.userId).toBe(WALLET_ID);
    });

    it("still sends the id for this session when the write fails", async () => {
      mockSetItem.mockRejectedValue(new Error("disk full"));
      mockGetItem.mockRejectedValue(new Error("storage down"));
      const { adoptWalletUserId } = loadUser();

      await expect(adoptWalletUserId(WALLET_ID)).resolves.toBeUndefined();

      expect(mockSdkUserId).toBe(WALLET_ID);
    });
    it("keeps the adopted id when the write fails and storage holds a stale id", async () => {
      const STALE_ID = "cd".repeat(32);
      mockSetItem.mockRejectedValue(new Error("disk full"));
      mockGetItem.mockResolvedValue(STALE_ID);
      const { adoptWalletUserId, getUserId } = loadUser();

      await adoptWalletUserId(WALLET_ID);

      expect(mockSdkUserId).toBe(WALLET_ID);
      expect(mockStoreState.userId).toBe(WALLET_ID);
      await expect(getUserId()).resolves.toBe(WALLET_ID);
    });

    it("keeps the adopted id when the write fails and storage is empty", async () => {
      mockSetItem.mockRejectedValue(new Error("disk full"));
      mockGetItem.mockResolvedValue(null);
      const { adoptWalletUserId, getUserId } = loadUser();

      await adoptWalletUserId(WALLET_ID);

      expect(mockSdkUserId).toBe(WALLET_ID);
      expect(mockStoreState.userId).toBe(WALLET_ID);
      await expect(getUserId()).resolves.toBe(WALLET_ID);
      // No random id overwrites the stored value.
      expect(mockSetItem).toHaveBeenCalledTimes(1);
    });
  });

  describe("clearWalletUserId", () => {
    it("replaces the stored id with a fresh id and clears only the Amplitude user id", async () => {
      mockGetItem.mockResolvedValue(WALLET_ID);
      const { identifyUser, clearWalletUserId, getUserId } = loadUser();
      await identifyUser();
      expect(mockSdkUserId).toBe(WALLET_ID);

      await clearWalletUserId();

      expect(mockSetItem).toHaveBeenCalledWith(
        STORAGE_KEYS.METRICS_USER_ID,
        expect.stringMatching(/^\d+$/),
      );
      expect(mockRemoveItem).not.toHaveBeenCalled();
      expect(mockSdkUserId).toBeUndefined();
      expect(mockStoreState.userId).toBeNull();
      const freshId = mockSetItem.mock.calls[0][1] as string;
      await expect(getUserId()).resolves.toBe(freshId);
    });

    it("drops the adopted id, so the next wallet does not inherit it", async () => {
      const { adoptWalletUserId, clearWalletUserId, getUserId } = loadUser();
      await adoptWalletUserId(WALLET_ID);

      await clearWalletUserId();
      mockGetItem.mockResolvedValue(null);

      await expect(getUserId()).resolves.toMatch(/^\d+$/);
    });

    it("never throws", async () => {
      mockSetItem.mockRejectedValue(new Error("storage down"));
      (amplitude.setUserId as jest.Mock).mockImplementationOnce(() => {
        throw new Error("sdk down");
      });
      mockSdkUserId = WALLET_ID;
      const { clearWalletUserId } = loadUser();

      await expect(clearWalletUserId()).resolves.toBeUndefined();
    });
  });

  describe("isWalletUserId", () => {
    it("accepts only a 64-char lowercase hex id", () => {
      const { isWalletUserId } = loadUser();
      expect(isWalletUserId(WALLET_ID)).toBe(true);
      expect(isWalletUserId(NUMERIC_ID)).toBe(false);
      expect(isWalletUserId(WALLET_ID.toUpperCase())).toBe(false);
      expect(isWalletUserId(null)).toBe(false);
    });
  });

  describe("concurrent identity updates", () => {
    // A promise that the test resolves by hand.
    const deferred = <T>() => {
      let resolve: (value: T) => void = () => {};
      const promise = new Promise<T>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    };

    it("a stale identifyUser does not apply the erased id after a clear", async () => {
      const read = deferred<string | null>();
      mockGetItem.mockReturnValueOnce(read.promise);
      const { identifyUser, clearWalletUserId } = loadUser();

      const pendingIdentify = identifyUser(); // reads storage, waits
      await clearWalletUserId(); // wipe while the read waits
      read.resolve(WALLET_ID); // the read returns the erased id
      await pendingIdentify;

      expect(amplitude.setUserId).not.toHaveBeenCalledWith(WALLET_ID);
      expect(mockSdkUserId).toBeUndefined();
      expect(mockStoreState.userId).toBeNull();
    });

    it("a pending read does not write a random id over an adopted id", async () => {
      const read = deferred<string | null>();
      mockGetItem.mockReturnValueOnce(read.promise);
      const { getUserId, adoptWalletUserId } = loadUser();

      const pendingRead = getUserId();
      await adoptWalletUserId(WALLET_ID);
      read.resolve(null); // empty storage: the old code wrote a random id here
      await expect(pendingRead).resolves.toBe(WALLET_ID);

      expect(mockSetItem).toHaveBeenCalledTimes(1);
      expect(mockSetItem).toHaveBeenCalledWith(
        STORAGE_KEYS.METRICS_USER_ID,
        WALLET_ID,
      );
      expect(mockSdkUserId).toBe(WALLET_ID);
    });

    it("drops a reconcile result when a clear ran after the reconcile started", async () => {
      const { adoptWalletUserId, clearWalletUserId, getIdentityGeneration } =
        loadUser();

      const generationAtStart = getIdentityGeneration();
      await clearWalletUserId(); // wipe during the auth id lookup
      await adoptWalletUserId(WALLET_ID, {
        expectedGeneration: generationAtStart,
      });

      expect(mockSetItem).not.toHaveBeenCalledWith(
        STORAGE_KEYS.METRICS_USER_ID,
        WALLET_ID,
      );
      expect(mockSdkUserId).toBeUndefined();
    });

    it("runs adopt and clear in call order, so a clear always wins over an earlier adopt", async () => {
      const write = deferred<void>();
      mockSetItem.mockReturnValueOnce(write.promise);
      const { adoptWalletUserId, clearWalletUserId } = loadUser();

      const pendingAdopt = adoptWalletUserId(WALLET_ID);
      const pendingClear = clearWalletUserId();
      // The clear must wait for the adopt's write.
      await Promise.resolve();
      expect(mockSetItem).toHaveBeenCalledTimes(1);

      write.resolve();
      await Promise.all([pendingAdopt, pendingClear]);

      expect(mockSetItem).toHaveBeenCalledTimes(2);
      expect(mockSetItem).toHaveBeenLastCalledWith(
        STORAGE_KEYS.METRICS_USER_ID,
        expect.stringMatching(/^\d+$/),
      );
      expect(mockSdkUserId).toBeUndefined();
    });

    it("a failed storage update does not let later reads restore the erased id", async () => {
      mockGetItem.mockResolvedValue(WALLET_ID); // update failed: id still stored
      const { adoptWalletUserId, clearWalletUserId, getUserId, identifyUser } =
        loadUser();
      await adoptWalletUserId(WALLET_ID);
      mockSetItem.mockRejectedValue(new Error("storage down"));

      await clearWalletUserId();
      const idAfterClear = await getUserId();
      await identifyUser();

      expect(idAfterClear).not.toBe(WALLET_ID);
      expect(idAfterClear).toMatch(/^\d+$/);
      expect(mockSdkUserId).toBeUndefined();
    });

    it("a read during the clear's storage update does not return the erased id", async () => {
      mockGetItem.mockResolvedValue(WALLET_ID); // storage still has the old id
      const write = deferred<void>();
      const { adoptWalletUserId, clearWalletUserId, getUserId } = loadUser();
      await adoptWalletUserId(WALLET_ID);
      mockSetItem.mockReturnValueOnce(write.promise);

      const pendingClear = clearWalletUserId(); // storage update waits
      await Promise.resolve();
      const idDuringClear = await getUserId();
      write.resolve();
      await pendingClear;

      expect(idDuringClear).not.toBe(WALLET_ID);
      expect(idDuringClear).toMatch(/^\d+$/);
      await expect(getUserId()).resolves.toBe(idDuringClear);
    });

    it("a read that started before the clear does not return or cache the erased id", async () => {
      const read = deferred<string | null>();
      mockGetItem.mockReturnValueOnce(read.promise);
      const { clearWalletUserId, getUserId } = loadUser();

      const pendingRead = getUserId(); // reads storage, waits
      await clearWalletUserId();
      read.resolve(WALLET_ID); // the read returns the erased id
      const staleReadResult = await pendingRead;

      expect(staleReadResult).not.toBe(WALLET_ID);
      mockGetItem.mockRejectedValue(new Error("storage down"));
      await expect(getUserId()).resolves.not.toBe(WALLET_ID);
    });
  });
});
