import { act, cleanup, renderHook } from "@testing-library/react-native";
import { usePositionPullRefresh } from "components/screens/PositionsScreen/hooks/usePositionPullRefresh";
import { DEFAULT_REFRESH_DELAY, NETWORKS } from "config/constants";
import { useHistoryStore } from "ducks/history";
import { usePositionsStore } from "ducks/positions";

describe("usePositionPullRefresh", () => {
  const { fetchPositions, fetchPools } = usePositionsStore.getState();
  const { fetchAccountHistory } = useHistoryStore.getState();

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick"] });
    usePositionsStore.setState({
      fetchPositions: jest.fn().mockResolvedValue(null),
      fetchPools: jest.fn().mockResolvedValue(true),
    });
    useHistoryStore.setState({
      fetchAccountHistory: jest.fn().mockResolvedValue(undefined),
    });
  });

  afterEach(() => {
    // Unmount first, so nothing re-renders on the restored stores.
    cleanup();
    jest.useRealTimers();
    usePositionsStore.setState({ fetchPositions, fetchPools });
    useHistoryStore.setState({ fetchAccountHistory });
  });

  const setup = (alsoRefresh?: () => Promise<unknown>) =>
    renderHook(() =>
      usePositionPullRefresh({
        publicKey: "GACCOUNT",
        network: NETWORKS.PUBLIC,
        readsCatalog: false,
        alsoRefresh,
      }),
    );

  it("awaits alsoRefresh before the spinner can stop", async () => {
    let finish: () => void = () => {};
    const alsoRefresh = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { result } = setup(alsoRefresh);

    let pull: Promise<void> = Promise.resolve();
    act(() => {
      pull = result.current.refresh();
    });
    expect(alsoRefresh).toHaveBeenCalledTimes(1);
    expect(result.current.isRefreshing).toBe(true);

    // Everything else has settled, and the delay has run out: only the
    // liquidity read is left.
    act(() => {
      jest.advanceTimersByTime(DEFAULT_REFRESH_DELAY * 2);
    });
    expect(result.current.isRefreshing).toBe(true);

    await act(async () => {
      finish();
      await pull;
    });
    act(() => {
      jest.advanceTimersByTime(DEFAULT_REFRESH_DELAY);
    });
    expect(result.current.isRefreshing).toBe(false);
  });

  it("stops spinning when alsoRefresh rejects, and doesn't throw", async () => {
    const { result } = setup(jest.fn().mockRejectedValue(new Error("boom")));

    await act(async () => {
      await expect(result.current.refresh()).resolves.toBeUndefined();
    });
    act(() => {
      jest.advanceTimersByTime(DEFAULT_REFRESH_DELAY);
    });

    expect(result.current.isRefreshing).toBe(false);
  });

  it("refreshes without it, as before", async () => {
    const { result } = setup();

    await act(async () => {
      await result.current.refresh();
    });

    expect(usePositionsStore.getState().fetchPositions).toHaveBeenCalled();
  });
});
