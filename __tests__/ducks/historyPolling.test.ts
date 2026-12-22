import { HISTORY_FETCH_POLLING_INTERVAL, NETWORKS } from "config/constants";
import { useHistoryStore } from "ducks/history";
import { useNetworkStore } from "ducks/networkInfo";

const PK = "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM";

describe("history polling", () => {
  const mockFetchAccountHistory = jest.fn();

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    mockFetchAccountHistory.mockReset().mockResolvedValue(undefined);
    useHistoryStore.setState({ fetchAccountHistory: mockFetchAccountHistory });
    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: true,
      isOffline: false,
    });
  });

  afterEach(() => {
    useHistoryStore.getState().stopPolling();
    jest.useRealTimers();
  });

  const startPolling = () =>
    useHistoryStore
      .getState()
      .startPolling({ publicKey: PK, network: NETWORKS.PUBLIC });

  it("reads the history in the background each round", () => {
    startPolling();

    jest.advanceTimersByTime(HISTORY_FETCH_POLLING_INTERVAL);

    expect(mockFetchAccountHistory).toHaveBeenCalledWith({
      publicKey: PK,
      network: NETWORKS.PUBLIC,
      isBackgroundRefresh: true,
    });
  });

  it("skips its rounds while offline", () => {
    useNetworkStore.setState({ isConnected: false, isOffline: true });
    startPolling();

    jest.advanceTimersByTime(HISTORY_FETCH_POLLING_INTERVAL * 2);

    expect(mockFetchAccountHistory).not.toHaveBeenCalled();
  });

  it("reads again on the first round after the connection returns", () => {
    useNetworkStore.setState({ isConnected: false, isOffline: true });
    startPolling();
    jest.advanceTimersByTime(HISTORY_FETCH_POLLING_INTERVAL);

    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: true,
      isOffline: false,
    });
    jest.advanceTimersByTime(HISTORY_FETCH_POLLING_INTERVAL);

    expect(mockFetchAccountHistory).toHaveBeenCalledTimes(1);
  });

  it("keeps polling when only the reachability probe fails", () => {
    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: false,
      isOffline: true,
    });
    startPolling();

    jest.advanceTimersByTime(HISTORY_FETCH_POLLING_INTERVAL);

    expect(mockFetchAccountHistory).toHaveBeenCalledTimes(1);
  });
});
