import { act, renderHook } from "@testing-library/react-native";
import { useNetworkStore } from "ducks/networkInfo";
import { useRefreshOnReconnect } from "hooks/useRefreshOnReconnect";

const setOffline = (isOffline: boolean) =>
  act(() => {
    useNetworkStore.setState({ isOffline });
  });

describe("useRefreshOnReconnect", () => {
  const onReconnect = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    useNetworkStore.setState({ isOffline: false });
  });

  it("does not call on mount while online", () => {
    renderHook(() => useRefreshOnReconnect(onReconnect));

    expect(onReconnect).not.toHaveBeenCalled();
  });

  it("does not call on mount while offline", () => {
    useNetworkStore.setState({ isOffline: true });

    renderHook(() => useRefreshOnReconnect(onReconnect));

    expect(onReconnect).not.toHaveBeenCalled();
  });

  it("does not call when the connection drops", () => {
    renderHook(() => useRefreshOnReconnect(onReconnect));

    setOffline(true);

    expect(onReconnect).not.toHaveBeenCalled();
  });

  it("calls once when the connection comes back", () => {
    renderHook(() => useRefreshOnReconnect(onReconnect));

    setOffline(true);
    setOffline(false);

    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it("does not call again on other network updates while online", () => {
    renderHook(() => useRefreshOnReconnect(onReconnect));
    setOffline(true);
    setOffline(false);

    act(() => {
      useNetworkStore.setState({ connectionType: "wifi" as never });
    });
    setOffline(false);

    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it("calls once per reconnection", () => {
    renderHook(() => useRefreshOnReconnect(onReconnect));

    setOffline(true);
    setOffline(false);
    setOffline(true);
    setOffline(false);

    expect(onReconnect).toHaveBeenCalledTimes(2);
  });

  it("does not call when only the callback changes", () => {
    const { rerender } = renderHook(
      ({ callback }: { callback: () => void }) =>
        useRefreshOnReconnect(callback),
      { initialProps: { callback: onReconnect } },
    );

    rerender({ callback: jest.fn() });

    expect(onReconnect).not.toHaveBeenCalled();
  });

  it("calls the latest callback on reconnect", () => {
    const latest = jest.fn();
    const { rerender } = renderHook(
      ({ callback }: { callback: () => void }) =>
        useRefreshOnReconnect(callback),
      { initialProps: { callback: onReconnect } },
    );
    setOffline(true);

    rerender({ callback: latest });
    setOffline(false);

    expect(onReconnect).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });
});
