import { renderHook } from "@testing-library/react-native";
import { NETWORKS } from "config/constants";
import { logger } from "config/logger";
import { useBalancesStore } from "ducks/balances";
import { collectiblesKeyFor, useCollectiblesStore } from "ducks/collectibles";
import { useNetworkStore } from "ducks/networkInfo";
import { usePricedBalancesPolling } from "hooks/usePricedBalancesPolling";

const PK = "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM";
const OTHER_PK = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

let mockOnPoll: (() => void) | undefined;

jest.mock("hooks/useFocusedPolling", () => ({
  useFocusedPolling: ({ onPoll }: { onPoll: () => void }) => {
    mockOnPoll = onPoll;
  },
}));

const mockFetchAccountBalances = jest.fn();
jest.mock("config/logger", () => ({ logger: { error: jest.fn() } }));

const mockFetchCollectibles = jest.fn();

const poll = () => {
  renderHook(() =>
    usePricedBalancesPolling({ publicKey: PK, network: NETWORKS.PUBLIC }),
  );
  mockOnPoll?.();
};

describe("usePricedBalancesPolling", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFetchCollectibles.mockResolvedValue(undefined);
    mockOnPoll = undefined;
    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: true,
      isOffline: false,
    });
    useBalancesStore.setState({
      fetchAccountBalances: mockFetchAccountBalances,
    });
    useCollectiblesStore.setState({
      fetchCollectibles: mockFetchCollectibles,
      error: null,
      fetchedKey: null,
      hasLoaded: false,
      isLoading: false,
    });
  });

  it("reads the balances once per poll", () => {
    poll();

    expect(mockFetchAccountBalances).toHaveBeenCalledTimes(1);
    expect(mockFetchAccountBalances).toHaveBeenCalledWith({
      publicKey: PK,
      network: NETWORKS.PUBLIC,
    });
  });

  it("also retries the collectibles when their first read failed for this account", () => {
    useCollectiblesStore.setState({
      error: "boom",
      fetchedKey: collectiblesKeyFor(PK, NETWORKS.PUBLIC),
    });

    poll();

    expect(mockFetchCollectibles).toHaveBeenCalledTimes(1);
    expect(mockFetchCollectibles).toHaveBeenCalledWith({
      publicKey: PK,
      network: NETWORKS.PUBLIC,
    });
  });

  it("logs a rejected collectibles retry instead of leaving it floating", async () => {
    const error = new Error("boom");
    mockFetchCollectibles.mockRejectedValue(error);
    useCollectiblesStore.setState({
      error: "boom",
      fetchedKey: collectiblesKeyFor(PK, NETWORKS.PUBLIC),
    });

    poll();
    await Promise.resolve();

    expect(logger.error).toHaveBeenCalledWith(
      "usePricedBalancesPolling",
      "Failed to retry collectibles",
      error,
    );
  });

  it("leaves the collectibles alone when they loaded", () => {
    useCollectiblesStore.setState({
      fetchedKey: collectiblesKeyFor(PK, NETWORKS.PUBLIC),
      hasLoaded: true,
    });

    poll();

    expect(mockFetchCollectibles).not.toHaveBeenCalled();
  });

  it("leaves the collectibles alone when the error belongs to another key", () => {
    useCollectiblesStore.setState({
      error: "boom",
      fetchedKey: collectiblesKeyFor(OTHER_PK, NETWORKS.PUBLIC),
    });

    poll();

    expect(mockFetchCollectibles).not.toHaveBeenCalled();
  });

  it("leaves the collectibles alone while a read is in flight", () => {
    useCollectiblesStore.setState({
      error: "boom",
      fetchedKey: collectiblesKeyFor(PK, NETWORKS.PUBLIC),
      isLoading: true,
    });

    poll();

    expect(mockFetchCollectibles).not.toHaveBeenCalled();
  });

  it("reads neither the balances nor the collectibles while offline", () => {
    useNetworkStore.setState({ isConnected: false, isOffline: true });
    useCollectiblesStore.setState({
      error: "boom",
      fetchedKey: collectiblesKeyFor(PK, NETWORKS.PUBLIC),
    });

    poll();

    expect(mockFetchAccountBalances).not.toHaveBeenCalled();
    expect(mockFetchCollectibles).not.toHaveBeenCalled();
  });

  it("reads again on the first poll after the connection returns", () => {
    useNetworkStore.setState({ isConnected: false, isOffline: true });
    poll();
    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: true,
      isOffline: false,
    });

    mockOnPoll?.();

    expect(mockFetchAccountBalances).toHaveBeenCalledTimes(1);
  });

  it("keeps polling when the connection is up but the reachability probe fails", () => {
    useNetworkStore.setState({
      isConnected: true,
      isInternetReachable: false,
      isOffline: true,
    });

    poll();

    expect(mockFetchAccountBalances).toHaveBeenCalledTimes(1);
  });
});
