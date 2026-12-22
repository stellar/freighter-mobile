import NetInfo, {
  NetInfoState,
  NetInfoStateType,
} from "@react-native-community/netinfo";
import { act, render } from "@testing-library/react-native";
import { useNetworkStore } from "ducks/networkInfo";
import { NetworkProvider } from "providers/NetworkProvider";
import React from "react";
import { Text } from "react-native";

jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => jest.fn()), fetch: jest.fn() },
  NetInfoStateType: { cellular: "cellular", none: "none" },
}));

describe("NetworkProvider", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    useNetworkStore.setState({ isOffline: false });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("renders its children and no offline bar while offline", () => {
    useNetworkStore.setState({ isOffline: true });

    const { getByText, queryByText } = render(
      <NetworkProvider>
        <Text>child</Text>
      </NetworkProvider>,
    );

    expect(getByText("child")).toBeTruthy();
    expect(queryByText(/No internet connection/i)).toBeNull();
    expect(queryByText("noInternetConnection")).toBeNull();
  });

  it("still feeds the network store from NetInfo", () => {
    let listener: ((state: NetInfoState) => void) | undefined;
    jest.mocked(NetInfo.addEventListener).mockImplementation((cb) => {
      listener = cb as (state: NetInfoState) => void;
      return jest.fn();
    });

    render(
      <NetworkProvider>
        <Text>child</Text>
      </NetworkProvider>,
    );
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    act(() => {
      listener?.({
        isConnected: false,
        isInternetReachable: false,
        type: NetInfoStateType.none,
        details: null,
      } as NetInfoState);
    });

    expect(useNetworkStore.getState().isOffline).toBe(true);
  });
});
