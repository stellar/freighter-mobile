import { NETWORKS } from "config/constants";
import {
  collectiblesKeyFor,
  isLoadingFirstCollectibles,
  useCollectiblesStore,
} from "ducks/collectibles";
import {
  retrieveCollectiblesContracts,
  removeCollectibleFromStorage,
  retrieveHiddenCollectibles,
  transformBackendCollections,
} from "helpers/collectibles";
import { fetchCollectibles as apiFetchCollectibles } from "services/backend";

jest.mock("config/logger", () => ({
  logger: {
    error: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock("helpers/collectibles", () => ({
  retrieveCollectiblesContracts: jest.fn(),
  retrieveHiddenCollectibles: jest.fn(),
  transformBackendCollections: jest.fn(),
  addCollectibleToStorage: jest.fn(),
  removeCollectibleFromStorage: jest.fn(),
  addHiddenCollectibleToStorage: jest.fn(),
  removeHiddenCollectibleFromStorage: jest.fn(),
}));

jest.mock("services/backend", () => ({
  fetchCollectibles: jest.fn(),
}));

const PK_A = "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM";
const PK_B = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const NETWORK = NETWORKS.PUBLIC;

const collection = (address: string) => ({
  collectionAddress: address,
  collectionName: address,
  collectionSymbol: "SYM",
  items: [],
  count: 0,
});

const mockStorage = retrieveCollectiblesContracts as jest.Mock;
const mockHidden = retrieveHiddenCollectibles as jest.Mock;
const mockTransform = transformBackendCollections as jest.Mock;
const mockApi = apiFetchCollectibles as jest.Mock;

const fetchFor = (publicKey: string) =>
  useCollectiblesStore
    .getState()
    .fetchCollectibles({ publicKey, network: NETWORK });

const flushPromises = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

const resetStore = () =>
  useCollectiblesStore.setState({
    collections: [],
    isLoading: false,
    error: null,
    fetchedKey: null,
    hasLoaded: false,
  });

describe("collectibles duck: first-load state", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    resetStore();
    mockStorage.mockResolvedValue([]);
    mockHidden.mockResolvedValue([]);
    mockApi.mockResolvedValue([]);
    mockTransform.mockResolvedValue([collection("CA")]);
  });

  it("builds the key from the account and network", () => {
    expect(collectiblesKeyFor(PK_A, NETWORK)).toBe(`${PK_A}:${NETWORK}`);
  });

  it("marks the first success as loaded for its key", async () => {
    await fetchFor(PK_A);

    expect(useCollectiblesStore.getState()).toMatchObject({
      fetchedKey: collectiblesKeyFor(PK_A, NETWORK),
      hasLoaded: true,
      error: null,
      isLoading: false,
      collections: [collection("CA")],
    });
  });

  it("keeps the error and not-loaded after a first failure, and holds it through a retry", async () => {
    mockApi.mockRejectedValueOnce(new Error("boom"));
    await fetchFor(PK_A);

    expect(useCollectiblesStore.getState()).toMatchObject({
      error: "boom",
      hasLoaded: false,
      isLoading: false,
    });

    let release: (value: unknown[]) => void = () => undefined;
    mockApi.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const retry = fetchFor(PK_A);

    expect(useCollectiblesStore.getState()).toMatchObject({
      error: "boom",
      isLoading: true,
    });

    release([]);
    await retry;

    expect(useCollectiblesStore.getState()).toMatchObject({
      error: null,
      hasLoaded: true,
    });
  });

  it("keeps the collections and no error when a refresh fails after a good load", async () => {
    await fetchFor(PK_A);
    mockApi.mockRejectedValueOnce(new Error("boom"));

    await fetchFor(PK_A);

    expect(useCollectiblesStore.getState()).toMatchObject({
      collections: [collection("CA")],
      error: null,
      hasLoaded: true,
      isLoading: false,
    });
  });

  it("starts a fetch for a new key from a clean slate", async () => {
    await fetchFor(PK_A);
    let release: (value: unknown[]) => void = () => undefined;
    mockApi.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );

    const pending = fetchFor(PK_B);

    expect(useCollectiblesStore.getState()).toMatchObject({
      fetchedKey: collectiblesKeyFor(PK_B, NETWORK),
      collections: [],
      hasLoaded: false,
      error: null,
      isLoading: true,
    });

    release([]);
    await pending;
  });

  it("drops a result for an earlier key that lands after a newer fetch started", async () => {
    let releaseA: (value: unknown[]) => void = () => undefined;
    mockApi.mockReturnValueOnce(
      new Promise((resolve) => {
        releaseA = resolve;
      }),
    );
    const fetchA = fetchFor(PK_A);

    // B starts (and stays pending) before A's response lands.
    let releaseB: (value: unknown[]) => void = () => undefined;
    mockApi.mockReturnValueOnce(
      new Promise((resolve) => {
        releaseB = resolve;
      }),
    );
    const fetchB = fetchFor(PK_B);

    releaseA([]);
    await fetchA;

    expect(useCollectiblesStore.getState()).toMatchObject({
      fetchedKey: collectiblesKeyFor(PK_B, NETWORK),
      collections: [],
      hasLoaded: false,
    });

    mockTransform.mockResolvedValueOnce([collection("CB")]);
    releaseB([]);
    await fetchB;

    expect(useCollectiblesStore.getState()).toMatchObject({
      collections: [collection("CB")],
      hasLoaded: true,
    });
  });

  it("drops a failure for an earlier key too", async () => {
    let rejectA: (reason: Error) => void = () => undefined;
    mockApi.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectA = reject;
      }),
    );
    const fetchA = fetchFor(PK_A);
    // Let A reach its request before B starts and before A fails.
    await flushPromises();
    mockApi.mockReturnValueOnce(new Promise<never>(() => {}));
    fetchFor(PK_B);

    rejectA(new Error("stale boom"));
    await fetchA;

    expect(useCollectiblesStore.getState().error).toBeNull();
  });
});

// The grid's spinner, and Home's Add collectible standing down with it.
describe("collectibles duck: isLoadingFirstCollectibles", () => {
  const KEY_A = collectiblesKeyFor(PK_A, NETWORK);
  const KEY_B = collectiblesKeyFor(PK_B, NETWORK);

  // Starts a fetch whose API call waits until `release` is called.
  const startHeldFetch = (publicKey: string) => {
    let release: () => void = () => undefined;
    mockApi.mockReturnValueOnce(
      new Promise((resolve) => {
        release = () => resolve([]);
      }),
    );
    const done = fetchFor(publicKey);
    return async () => {
      release();
      await done;
    };
  };

  const firstLoad = (key: string) =>
    isLoadingFirstCollectibles(useCollectiblesStore.getState(), key);

  beforeEach(() => {
    jest.resetAllMocks();
    resetStore();
    mockStorage.mockResolvedValue([]);
    mockHidden.mockResolvedValue([]);
    mockApi.mockResolvedValue([]);
    mockTransform.mockResolvedValue([collection("CA")]);
  });

  it("holds while the account's first read runs", async () => {
    const finish = startHeldFetch(PK_A);

    expect(firstLoad(KEY_A)).toBe(true);

    await finish();

    expect(firstLoad(KEY_A)).toBe(false);
  });

  it("stays off while a refresh runs over loaded collections", async () => {
    await fetchFor(PK_A);
    const finish = startHeldFetch(PK_A);

    expect(useCollectiblesStore.getState().isLoading).toBe(true);
    expect(firstLoad(KEY_A)).toBe(false);

    await finish();
  });

  it("holds again for another account's first read", async () => {
    await fetchFor(PK_A);
    const finish = startHeldFetch(PK_B);

    expect(firstLoad(KEY_B)).toBe(true);

    await finish();

    expect(firstLoad(KEY_B)).toBe(false);
  });

  it("holds while a read runs and what loaded belongs to another key", async () => {
    await fetchFor(PK_A);
    useCollectiblesStore.setState({ isLoading: true });

    expect(firstLoad(KEY_A)).toBe(false);
    expect(firstLoad(KEY_B)).toBe(true);
  });
});

describe("collectibles duck: add and remove leave the load error alone", () => {
  const PARAMS = {
    publicKey: PK_A,
    network: NETWORK,
    contractId: "CCONTRACT",
    tokenId: "1",
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    resetStore();
    mockStorage.mockResolvedValue([]);
    mockHidden.mockResolvedValue([]);
    mockApi.mockResolvedValue([]);
    mockTransform.mockResolvedValue([collection("CA")]);
    await fetchFor(PK_A);
  });

  it("keeps a loaded list without an error when an add fails", async () => {
    // The collection isn't in the response, so the add is refused.
    mockApi.mockResolvedValueOnce([]);

    await expect(
      useCollectiblesStore.getState().addCollectible(PARAMS),
    ).rejects.toThrow();

    expect(useCollectiblesStore.getState()).toMatchObject({
      error: null,
      hasLoaded: true,
      isLoading: false,
      collections: [collection("CA")],
    });
  });

  it("keeps a loaded list without an error when a remove fails", async () => {
    (removeCollectibleFromStorage as jest.Mock).mockRejectedValueOnce(
      new Error("storage"),
    );

    await useCollectiblesStore.getState().removeCollectible(PARAMS);

    expect(useCollectiblesStore.getState()).toMatchObject({
      error: null,
      hasLoaded: true,
      isLoading: false,
    });
  });
});
