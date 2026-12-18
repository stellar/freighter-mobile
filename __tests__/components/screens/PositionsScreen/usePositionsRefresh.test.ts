import { act, renderHook } from "@testing-library/react-native";
import {
  POOL_ID,
  USDC_SAC,
  poolPosition,
  supplyRow,
} from "__tests__/support/positionFixtures";
import {
  CATALOGS_REFRESH_MS,
  POSITIONS_REFRESH_MS,
  useAwaitedPositionChangeFollow,
  useBlendCatalogs,
  usePositionsRefresh,
} from "components/screens/PositionsScreen/hooks/usePositionsRefresh";
import { BlendPoolPosition } from "config/blendTypes";
import { NETWORKS } from "config/constants";
import { useBalancesStore } from "ducks/balances";
import { useNetworkStore } from "ducks/networkInfo";
import { positionsKeyFor, usePositionsStore } from "ducks/positions";
import {
  AppState,
  AppStateStatus,
  NativeEventSubscription,
} from "react-native";
import {
  getBlendEarnOptions,
  getBlendPools,
  getBlendPositions,
} from "services/blend";

// Focus is the caller screen's; here it's always focused.
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useFocusEffect: (effect: () => void | (() => void)) =>
    // eslint-disable-next-line global-require, @typescript-eslint/no-var-requires
    require("react").useEffect(effect, [effect]),
}));

jest.mock("services/blend");

const mockGetBlendPositions = jest.mocked(getBlendPositions);
const mockGetBlendPools = jest.mocked(getBlendPools);
const mockGetBlendEarnOptions = jest.mocked(getBlendEarnOptions);

const PUBLIC_KEY = "GACCOUNT";
const params = {
  publicKey: PUBLIC_KEY,
  network: NETWORKS.PUBLIC,
  isAvailable: true,
};

/** Positions with `tokens` USDC supplied, in whole units. */
const positionsWith = (tokens: number): BlendPoolPosition[] => [
  poolPosition({
    supply: [supplyRow({ totalTokens: String(tokens * 1e7) })],
  }),
];

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

/** Advances fake time, then lets the reads it started settle. */
const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
  });
};

describe("usePositionsRefresh", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: true,
      isOffline: false,
    });
    usePositionsStore.getState().reset();
    mockGetBlendPositions.mockResolvedValue({
      totalValueUsd: 0,
      positions: positionsWith(500),
    });
    mockGetBlendPools.mockResolvedValue([]);
    mockGetBlendEarnOptions.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("reads at once for an account it hasn't read, then every 30 seconds", async () => {
    renderHook(() => usePositionsRefresh(params));
    await advance(0);
    expect(mockGetBlendPositions).toHaveBeenCalledTimes(1);

    await advance(POSITIONS_REFRESH_MS);
    expect(mockGetBlendPositions).toHaveBeenCalledTimes(2);
  });

  it("waits out the interval after a recent read, as on coming back to a screen", async () => {
    usePositionsStore.setState({
      fetchedKey: positionsKeyFor(PUBLIC_KEY, NETWORKS.PUBLIC),
      lastReadStartedAt: Date.now() - 10_000,
    });

    renderHook(() => usePositionsRefresh(params));
    await advance(19_000);
    expect(mockGetBlendPositions).not.toHaveBeenCalled();

    await advance(1_000);
    expect(mockGetBlendPositions).toHaveBeenCalledTimes(1);
  });

  it("never waits longer than the interval, even when the clock went back", async () => {
    usePositionsStore.setState({
      fetchedKey: positionsKeyFor(PUBLIC_KEY, NETWORKS.PUBLIC),
      // A read stamped an hour ahead of the device's clock.
      lastReadStartedAt: Date.now() + 60 * 60 * 1000,
    });

    renderHook(() => usePositionsRefresh(params));
    await advance(POSITIONS_REFRESH_MS);

    expect(mockGetBlendPositions).toHaveBeenCalledTimes(1);
  });

  it("skips the round while offline, and reads again at the next interval once back online", async () => {
    // A key already read, so these are repeat rounds.
    usePositionsStore.setState({
      fetchedKey: positionsKeyFor(PUBLIC_KEY, NETWORKS.PUBLIC),
      lastReadStartedAt: Date.now() - POSITIONS_REFRESH_MS * 2,
    });
    useNetworkStore.setState({ isConnected: false, isOffline: true });
    renderHook(() => usePositionsRefresh(params));
    await advance(0);
    await advance(POSITIONS_REFRESH_MS);
    expect(mockGetBlendPositions).not.toHaveBeenCalled();

    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: true,
      isOffline: false,
    });
    await advance(POSITIONS_REFRESH_MS);
    expect(mockGetBlendPositions).toHaveBeenCalledTimes(1);
  });

  it("keeps reading positions when the connection is up but the reachability probe fails", async () => {
    usePositionsStore.setState({
      fetchedKey: positionsKeyFor(PUBLIC_KEY, NETWORKS.PUBLIC),
      lastReadStartedAt: Date.now() - POSITIONS_REFRESH_MS * 2,
    });
    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: false,
      isOffline: true,
    });
    renderHook(() => usePositionsRefresh(params));
    await advance(0);

    expect(mockGetBlendPositions).toHaveBeenCalledTimes(1);
  });

  it("reads a new account's positions while offline, then skips the next interval round", async () => {
    mockGetBlendPositions.mockRejectedValue(new Error("offline"));
    useNetworkStore.setState({ isConnected: false, isOffline: true });
    renderHook(() => usePositionsRefresh(params));
    await advance(0);
    expect(mockGetBlendPositions).toHaveBeenCalledTimes(1);
    expect(usePositionsStore.getState().error).not.toBeNull();

    await advance(POSITIONS_REFRESH_MS);
    expect(mockGetBlendPositions).toHaveBeenCalledTimes(1);
  });

  it("reads nothing while Positions are unavailable", async () => {
    renderHook(() => usePositionsRefresh({ ...params, isAvailable: false }));
    await advance(POSITIONS_REFRESH_MS * 2);

    expect(mockGetBlendPositions).not.toHaveBeenCalled();
  });

  // Home keeps the catalogs itself, so a second timer here would fall out of
  // step with Home's once either restarted alone, and both would read.
  it("leaves the Blend catalogs to the screen's own useBlendCatalogs", async () => {
    renderHook(() => usePositionsRefresh(params));
    await advance(0);
    await advance(POSITIONS_REFRESH_MS);

    expect(mockGetBlendPositions).toHaveBeenCalledTimes(2);
    expect(mockGetBlendPools).not.toHaveBeenCalled();
    expect(mockGetBlendEarnOptions).not.toHaveBeenCalled();
  });
});

// Home keeps both catalogs wherever Earn takes deposits too: the pool
// catalog says whether Earn's pool is frozen before Home opens Earn, and the
// token picker opens on both.
describe("useBlendCatalogs", () => {
  let addListenerSpy: jest.SpyInstance;
  let appStateListeners: ((state: AppStateStatus) => void)[];

  /** A screen gaining focus: here, mounting the hook. */
  const focus = () =>
    renderHook(() =>
      useBlendCatalogs({ network: NETWORKS.PUBLIC, isNeeded: true }),
    );

  /** Both catalogs, read for mainnet `ago` ms ago. */
  const readAgo = (ago: number) =>
    usePositionsStore.setState({
      poolsNetwork: NETWORKS.PUBLIC,
      poolsReadAt: Date.now() - ago,
      earnOptionsNetwork: NETWORKS.PUBLIC,
      earnOptionsReadAt: Date.now() - ago,
    });

  /** How many times each catalog was read: pools, then earn options. */
  const reads = () => [
    mockGetBlendPools.mock.calls.length,
    mockGetBlendEarnOptions.mock.calls.length,
  ];

  const appBecomes = async (state: AppStateStatus) => {
    await act(async () => {
      appStateListeners.forEach((listener) => listener(state));
      await Promise.resolve();
    });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: true,
      isOffline: false,
    });
    usePositionsStore.getState().reset();
    mockGetBlendPools.mockResolvedValue([]);
    mockGetBlendEarnOptions.mockResolvedValue([]);
    appStateListeners = [];
    addListenerSpy = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_type, listener) => {
        appStateListeners.push(listener);
        return { remove: jest.fn() } as unknown as NativeEventSubscription;
      });
  });

  afterEach(() => {
    addListenerSpy.mockRestore();
    jest.useRealTimers();
  });

  it("reads both catalogs at once when it has none, then every 30 seconds while focused", async () => {
    focus();
    await advance(0);
    expect(reads()).toEqual([1, 1]);

    await advance(CATALOGS_REFRESH_MS);
    expect(reads()).toEqual([2, 2]);
  });

  it("skips the round while offline, and reads both catalogs at the next interval once back online", async () => {
    readAgo(CATALOGS_REFRESH_MS * 2);
    useNetworkStore.setState({ isConnected: false, isOffline: true });
    focus();
    await advance(0);
    await advance(CATALOGS_REFRESH_MS);
    expect(reads()).toEqual([0, 0]);

    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: true,
      isOffline: false,
    });
    await advance(CATALOGS_REFRESH_MS);
    expect(reads()).toEqual([1, 1]);
  });

  it("keeps reading the catalogs when the connection is up but the reachability probe fails", async () => {
    readAgo(CATALOGS_REFRESH_MS * 2);
    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: false,
      isOffline: true,
    });
    focus();
    await advance(0);

    expect(reads()).toEqual([1, 1]);
  });

  it("reads catalogs never read for the network while offline, then skips the next interval round", async () => {
    useNetworkStore.setState({ isConnected: false, isOffline: true });
    focus();
    await advance(0);
    expect(reads()).toEqual([1, 1]);

    await advance(CATALOGS_REFRESH_MS);
    expect(reads()).toEqual([1, 1]);
  });

  it("waits out the interval after a recent read, as on coming back to Home", async () => {
    readAgo(10_000);

    focus();
    await advance(19_999);
    expect(reads()).toEqual([0, 0]);

    await advance(1);
    expect(reads()).toEqual([1, 1]);
  });

  it("reads at once when either catalog is stale", async () => {
    readAgo(10_000);
    usePositionsStore.setState({
      earnOptionsReadAt: Date.now() - CATALOGS_REFRESH_MS,
    });

    focus();
    await advance(0);

    expect(reads()).toEqual([1, 1]);
  });

  it("counts a read stamped after the device's clock as stale", async () => {
    readAgo(-60 * 60 * 1000);

    focus();
    await advance(0);

    expect(reads()).toEqual([1, 1]);
  });

  it("reads another network's catalogs at once", async () => {
    const { rerender } = renderHook(
      ({ network }: { network: NETWORKS }) =>
        useBlendCatalogs({ network, isNeeded: true }),
      { initialProps: { network: NETWORKS.PUBLIC } },
    );
    await advance(0);
    await flush();

    rerender({ network: NETWORKS.TESTNET });
    await advance(0);
    await flush();

    expect(reads()).toEqual([2, 2]);
    expect(usePositionsStore.getState()).toMatchObject({
      poolsNetwork: NETWORKS.TESTNET,
      earnOptionsNetwork: NETWORKS.TESTNET,
    });
  });

  it("reads both catalogs once, not on every render", async () => {
    const { rerender } = focus();
    await advance(0);
    rerender({});
    await advance(0);

    expect(reads()).toEqual([1, 1]);
  });

  it("reads each catalog once when two screens start reading together", async () => {
    // Home, and a pool screen over it.
    focus();
    focus();
    await advance(0);
    await flush();

    expect(reads()).toEqual([1, 1]);
  });

  it("reads nothing while it isn't needed", async () => {
    renderHook(() =>
      useBlendCatalogs({ network: NETWORKS.PUBLIC, isNeeded: false }),
    );
    await advance(CATALOGS_REFRESH_MS * 2);

    expect(reads()).toEqual([0, 0]);
  });

  it("stops reading once the screen loses focus", async () => {
    const { unmount } = focus();
    await advance(0);
    unmount();

    await advance(CATALOGS_REFRESH_MS * 2);

    expect(reads()).toEqual([1, 1]);
  });

  // Timers don't run while the app is in the background.
  it("reads stale catalogs again when the app comes back to the foreground", async () => {
    focus();
    await advance(0);
    await flush();

    await appBecomes("active");
    expect(reads()).toEqual([1, 1]);

    readAgo(CATALOGS_REFRESH_MS);
    await appBecomes("background");
    expect(reads()).toEqual([1, 1]);
    await appBecomes("active");
    expect(reads()).toEqual([2, 2]);
  });

  it("tries a failed read again at the next interval", async () => {
    mockGetBlendPools.mockRejectedValueOnce(new Error("backend down"));
    focus();
    await advance(0);
    await flush();
    expect(usePositionsStore.getState().poolsNetwork).toBeNull();

    await advance(CATALOGS_REFRESH_MS);
    await flush();

    expect(mockGetBlendPools).toHaveBeenCalledTimes(2);
    expect(usePositionsStore.getState().poolsNetwork).toBe(NETWORKS.PUBLIC);
  });
});

describe("useAwaitedPositionChangeFollow", () => {
  // Home's balances re-read, which a change that shows waits for.
  const { fetchAccountBalances } = useBalancesStore.getState();
  const mockFetchAccountBalances = jest.fn();

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: true,
      isOffline: false,
    });
    usePositionsStore.getState().reset();
    mockFetchAccountBalances.mockReset();
    mockFetchAccountBalances.mockResolvedValue(undefined);
    useBalancesStore.setState({
      fetchAccountBalances: mockFetchAccountBalances,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    useBalancesStore.setState({ fetchAccountBalances });
  });

  const awaitChange = (overrides = {}) =>
    usePositionsStore.getState().setAwaitedChange({
      kind: "deposit",
      publicKey: PUBLIC_KEY,
      network: NETWORKS.PUBLIC,
      poolId: POOL_ID,
      assetId: USDC_SAC,
      // 500 held, 10 deposited: done at 505.
      barTokens: "505",
      expiresAt: Date.now() + 30_000,
      ...overrides,
    });

  it("re-reads every 3 seconds until the deposit shows, then stops waiting", async () => {
    mockGetBlendPositions
      .mockResolvedValueOnce({
        totalValueUsd: 0,
        positions: positionsWith(500),
      })
      .mockResolvedValueOnce({
        totalValueUsd: 0,
        positions: positionsWith(510),
      });
    awaitChange();

    renderHook(() => useAwaitedPositionChangeFollow(params));
    await flush();
    expect(mockGetBlendPositions).toHaveBeenCalledTimes(1);
    expect(usePositionsStore.getState().awaitedChange).not.toBeNull();

    await advance(3_000);
    await flush();

    expect(mockGetBlendPositions).toHaveBeenCalledTimes(2);
    expect(usePositionsStore.getState().awaitedChange).toBeNull();
    expect(usePositionsStore.getState().positions).toEqual(positionsWith(510));

    await advance(30_000);
    expect(mockGetBlendPositions).toHaveBeenCalledTimes(2);
  });

  // The deposit took the tokens out of the account too, and when it was
  // closed while processing nothing else reads the balances again before
  // the next poll: until they are, the total would add the new position to
  // the old balances.
  it("keeps waiting until the balances are read again once the deposit shows", async () => {
    let finishBalancesRead!: () => void;
    mockFetchAccountBalances.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishBalancesRead = resolve;
      }),
    );
    mockGetBlendPositions.mockResolvedValueOnce({
      totalValueUsd: 0,
      positions: positionsWith(510),
    });
    awaitChange();

    renderHook(() => useAwaitedPositionChangeFollow(params));
    await flush();

    expect(usePositionsStore.getState().positions).toEqual(positionsWith(510));
    expect(mockFetchAccountBalances).toHaveBeenCalledTimes(1);
    expect(mockFetchAccountBalances).toHaveBeenCalledWith({
      publicKey: PUBLIC_KEY,
      network: NETWORKS.PUBLIC,
    });
    expect(usePositionsStore.getState().awaitedChange).not.toBeNull();

    await act(async () => {
      finishBalancesRead();
      await Promise.resolve();
    });
    await flush();

    expect(usePositionsStore.getState().awaitedChange).toBeNull();
    expect(mockFetchAccountBalances).toHaveBeenCalledTimes(1);
  });

  it("leaves the balances alone while the deposit doesn't show, and when the wait expires", async () => {
    mockGetBlendPositions.mockResolvedValue({
      totalValueUsd: 0,
      positions: positionsWith(500),
    });
    awaitChange({ expiresAt: Date.now() + 5_000 });

    renderHook(() => useAwaitedPositionChangeFollow(params));
    await flush();
    await advance(3_000);
    await flush();
    await advance(3_000);
    await flush();

    expect(usePositionsStore.getState().awaitedChange).toBeNull();
    expect(mockFetchAccountBalances).not.toHaveBeenCalled();
  });

  // Another account's total isn't updating, and the wait stays for the
  // account it belongs to, which follows it again when it is back.
  it("keeps the wait when the account changes while the balances read runs", async () => {
    let finishBalancesRead!: () => void;
    mockFetchAccountBalances.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishBalancesRead = resolve;
      }),
    );
    mockGetBlendPositions.mockResolvedValueOnce({
      totalValueUsd: 0,
      positions: positionsWith(510),
    });
    awaitChange();

    const { rerender } = renderHook(
      (props: typeof params) => useAwaitedPositionChangeFollow(props),
      { initialProps: params },
    );
    await flush();
    expect(mockFetchAccountBalances).toHaveBeenCalledTimes(1);

    rerender({ ...params, publicKey: "GOTHER" });
    await act(async () => {
      finishBalancesRead();
      await Promise.resolve();
    });
    await flush();

    expect(usePositionsStore.getState().awaitedChange).not.toBeNull();
  });

  it("reads once more after the wait expired, then gives up", async () => {
    mockGetBlendPositions.mockResolvedValue({
      totalValueUsd: 0,
      positions: positionsWith(500),
    });
    awaitChange({ expiresAt: Date.now() - 1 });

    renderHook(() => useAwaitedPositionChangeFollow(params));
    await flush();

    expect(mockGetBlendPositions).toHaveBeenCalledTimes(1);
    expect(usePositionsStore.getState().awaitedChange).toBeNull();
  });

  it("leaves another account's deposit alone", async () => {
    awaitChange({ publicKey: "GOTHER" });

    renderHook(() => useAwaitedPositionChangeFollow(params));
    await flush();

    expect(mockGetBlendPositions).not.toHaveBeenCalled();
    expect(usePositionsStore.getState().awaitedChange).not.toBeNull();
  });

  describe("a withdrawal", () => {
    // 500 held, 280 withdrawn: done at 360.
    const awaitWithdrawal = (overrides = {}) =>
      awaitChange({ kind: "withdraw", barTokens: "360", ...overrides });

    it("re-reads every 3 seconds until the total drops to the bar, then stops waiting", async () => {
      mockGetBlendPositions
        .mockResolvedValueOnce({
          totalValueUsd: 0,
          positions: positionsWith(500),
        })
        .mockResolvedValueOnce({
          totalValueUsd: 0,
          positions: positionsWith(360),
        });
      awaitWithdrawal();

      renderHook(() => useAwaitedPositionChangeFollow(params));
      await flush();
      expect(mockGetBlendPositions).toHaveBeenCalledTimes(1);
      expect(usePositionsStore.getState().awaitedChange).not.toBeNull();

      await advance(3_000);
      await flush();

      expect(mockGetBlendPositions).toHaveBeenCalledTimes(2);
      expect(usePositionsStore.getState().awaitedChange).toBeNull();
      // The withdrawn tokens are back in the account.
      expect(mockFetchAccountBalances).toHaveBeenCalledTimes(1);

      await advance(30_000);
      expect(mockGetBlendPositions).toHaveBeenCalledTimes(2);
    });

    // A failed read says nothing about the row, where an empty list would
    // read as the pool gone: the wait goes on to the next read.
    it("keeps waiting through a failed read, reading again on the next tick", async () => {
      mockGetBlendPositions
        .mockRejectedValueOnce(new Error("Network Error"))
        .mockResolvedValueOnce({
          totalValueUsd: 0,
          positions: positionsWith(360),
        });
      awaitWithdrawal();

      renderHook(() => useAwaitedPositionChangeFollow(params));
      await flush();

      expect(mockGetBlendPositions).toHaveBeenCalledTimes(1);
      expect(usePositionsStore.getState().awaitedChange).not.toBeNull();

      await advance(3_000);
      await flush();

      expect(mockGetBlendPositions).toHaveBeenCalledTimes(2);
      expect(usePositionsStore.getState().awaitedChange).toBeNull();
    });

    it("stops waiting when the row disappears", async () => {
      mockGetBlendPositions
        .mockResolvedValueOnce({
          totalValueUsd: 0,
          positions: positionsWith(500),
        })
        .mockResolvedValueOnce({ totalValueUsd: 0, positions: [] });
      awaitWithdrawal();

      renderHook(() => useAwaitedPositionChangeFollow(params));
      await flush();
      await advance(3_000);
      await flush();

      expect(mockGetBlendPositions).toHaveBeenCalledTimes(2);
      expect(usePositionsStore.getState().awaitedChange).toBeNull();
    });
  });
});
