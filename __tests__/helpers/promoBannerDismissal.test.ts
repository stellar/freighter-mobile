import { STORAGE_KEYS } from "config/constants";
import {
  isPromoBannerDismissed,
  usePromoBannerDismissalStore,
} from "ducks/promoBannerDismissal";
import {
  dismissPromoBanner,
  getDismissedPromoBannerIds,
} from "helpers/promoBannerDismissal";
import { clearNonSensitiveData } from "services/storage/helpers";
import { dataStorage } from "services/storage/storageFactory";

jest.mock("services/storage/storageFactory", () => ({
  dataStorage: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    remove: jest.fn(),
  },
  secureDataStorage: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    remove: jest.fn(),
  },
}));

jest.mock("config/logger", () => ({
  logger: { error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

const mockStorage = dataStorage as jest.Mocked<typeof dataStorage>;

describe("promoBannerDismissal", () => {
  let stored: string | null;

  beforeEach(() => {
    jest.clearAllMocks();
    stored = null;
    mockStorage.getItem.mockImplementation(() => Promise.resolve(stored));
    mockStorage.setItem.mockImplementation((_key, value) => {
      stored = value;
      return Promise.resolve();
    });
    usePromoBannerDismissalStore.setState({ dismissedIds: null });
  });

  it("reads an empty set when nothing was dismissed", async () => {
    expect(await getDismissedPromoBannerIds()).toEqual([]);
    expect(mockStorage.getItem).toHaveBeenCalledWith(
      STORAGE_KEYS.DISMISSED_PROMO_BANNER_IDS,
    );
  });

  it("adds ids one at a time and keeps the earlier ones", async () => {
    expect(await dismissPromoBanner("ethena")).toBe(true);
    expect(await dismissPromoBanner("earn")).toBe(true);
    expect(await dismissPromoBanner("ethena")).toBe(true);

    expect(await getDismissedPromoBannerIds()).toEqual(["ethena", "earn"]);
    expect(mockStorage.setItem).toHaveBeenCalledTimes(2);
  });

  it("keeps both banners when two are dismissed together", async () => {
    await Promise.all([
      dismissPromoBanner("ethena"),
      dismissPromoBanner("earn"),
    ]);

    expect(await getDismissedPromoBannerIds()).toEqual(["ethena", "earn"]);
  });

  it("returns null when storage cannot be read", async () => {
    mockStorage.getItem.mockRejectedValueOnce(new Error("boom"));
    expect(await getDismissedPromoBannerIds()).toBeNull();
  });

  it("reads a damaged value as an empty set and replaces it", async () => {
    stored = "{not json";
    expect(await getDismissedPromoBannerIds()).toEqual([]);

    stored = JSON.stringify({ ethena: true });
    expect(await getDismissedPromoBannerIds()).toEqual([]);

    expect(await dismissPromoBanner("earn")).toBe(true);
    expect(stored).toBe(JSON.stringify(["earn"]));
  });

  it("reports a dismissal that could not be saved", async () => {
    mockStorage.setItem.mockRejectedValueOnce(new Error("full"));

    expect(await dismissPromoBanner("ethena")).toBe(false);
  });

  it("survives a wallet wipe", async () => {
    await clearNonSensitiveData();

    expect(mockStorage.remove).not.toHaveBeenCalledWith(
      STORAGE_KEYS.DISMISSED_PROMO_BANNER_IDS,
    );
    expect(mockStorage.remove).toHaveBeenCalledWith(STORAGE_KEYS.ACCOUNT_LIST);
  });

  describe("store", () => {
    it("treats every banner as dismissed until the set is read", () => {
      expect(isPromoBannerDismissed(null, "ethena")).toBe(true);
      expect(isPromoBannerDismissed([], "ethena")).toBe(false);
      expect(isPromoBannerDismissed(["ethena"], "ethena")).toBe(true);
      expect(isPromoBannerDismissed(["ethena"], "earn")).toBe(false);
    });

    it("loads the stored set", async () => {
      stored = JSON.stringify(["ethena"]);

      await usePromoBannerDismissalStore.getState().loadDismissedIds();

      expect(usePromoBannerDismissalStore.getState().dismissedIds).toEqual([
        "ethena",
      ]);
    });

    it("stays unknown when the read fails", async () => {
      mockStorage.getItem.mockRejectedValueOnce(new Error("boom"));

      await usePromoBannerDismissalStore.getState().loadDismissedIds();

      expect(usePromoBannerDismissalStore.getState().dismissedIds).toBeNull();
    });

    it("dismisses one banner and leaves the others", async () => {
      await usePromoBannerDismissalStore.getState().loadDismissedIds();

      const saved = await usePromoBannerDismissalStore
        .getState()
        .dismiss("ethena");

      const { dismissedIds } = usePromoBannerDismissalStore.getState();
      expect(saved).toBe(true);
      expect(isPromoBannerDismissed(dismissedIds, "ethena")).toBe(true);
      expect(isPromoBannerDismissed(dismissedIds, "earn")).toBe(false);
      expect(stored).toBe(JSON.stringify(["ethena"]));
    });
  });
});
