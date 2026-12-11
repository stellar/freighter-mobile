/* eslint-disable @fnando/consistent-import/consistent-import */
import { act, renderHook } from "@testing-library/react-hooks";
import { logger } from "config/logger";
import { useNetworkStore } from "ducks/networkInfo";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { getExperimentClient } from "services/analytics/core";

import { createMockExperimentClient } from "../../__mocks__/experimentClient";

jest.mock("services/analytics/core", () => ({
  getExperimentClient: jest.fn(),
  isInitialized: jest.fn(() => false),
  setAnalyticsEnabled: jest.fn(),
  getAnalyticsEnabled: jest.fn(() => false),
}));

jest.mock("config/logger", () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock("ducks/networkInfo", () => ({
  useNetworkStore: { getState: jest.fn(() => ({ isOffline: false })) },
}));

jest.mock("helpers/device", () => ({
  isAndroid: false,
  isIOS: true,
}));

jest.mock("helpers/version", () => ({
  getAppVersion: jest.fn(() => "1.0.0"),
  getBuildNumber: jest.fn(() => "1"),
}));

jest.mock("react-native-device-info", () => ({
  getBundleId: jest.fn(() => "org.bundleid.test"),
  getVersion: jest.fn(() => "1.0.0"),
}));

const mockGetExperimentClient = getExperimentClient as jest.MockedFunction<
  typeof getExperimentClient
>;

describe("dev defaults", () => {
  it("turns Earn and Positions ON in dev while the Positions improvements are in review", () => {
    // jest runs with `__DEV__` true, so the module-level store holds the dev
    // defaults. Both go back OFF before they merge.
    expect(useRemoteConfigStore.getState().earn_deposit).toBe(true);
    expect(useRemoteConfigStore.getState().positions_enabled).toBe(true);
  });

  it("turns Withdraw ON in dev while the Positions withdraw is in review", () => {
    // Withdraw goes back OFF before it merges, so main keeps it fail-closed.
    expect(useRemoteConfigStore.getState().earn_withdraw).toBe(true);
  });
});

describe("production defaults", () => {
  it("ships the price-history kill switch ON, like the extension", () => {
    // One default on both platforms: the chart is on unless Amplitude turns
    // it off. Clients do not ship before the backend routes are live, so ON
    // never reaches users while the endpoints 404.
    // `__DEV__` is a React Native global; jest defines it as true, and the
    // production branch is what needs asserting.
    // eslint-disable-next-line no-underscore-dangle
    const devGlobal = global as unknown as { __DEV__: boolean };
    // eslint-disable-next-line no-underscore-dangle
    const previousDev = devGlobal.__DEV__;
    // eslint-disable-next-line no-underscore-dangle
    devGlobal.__DEV__ = false;

    try {
      jest.isolateModules(() => {
        jest.doMock("helpers/isEnv", () => ({ isDev: false }));
        // eslint-disable-next-line @typescript-eslint/no-require-imports, global-require, @typescript-eslint/no-var-requires
        const { useRemoteConfigStore: store } =
          jest.requireActual<typeof import("ducks/remoteConfig")>(
            "ducks/remoteConfig",
          );

        expect(store.getState().use_token_price_history).toBe(true);
        // Earn ships OFF until Amplitude turns it on.
        expect(store.getState().earn_deposit).toBe(false);
        // So does Home's Positions tab.
        expect(store.getState().positions_enabled).toBe(false);
        // And a position's Withdraw.
        expect(store.getState().earn_withdraw).toBe(false);
        // Proves the production branch was read: swap is ON in dev and
        // follows isAndroid (mocked false) in production.
        expect(store.getState().swap_enabled).toBe(false);
      });
    } finally {
      // eslint-disable-next-line no-underscore-dangle
      devGlobal.__DEV__ = previousDev;
    }
  });
});

describe("remoteConfig duck", () => {
  beforeEach(() => {
    act(() => {
      useRemoteConfigStore.setState({
        swap_enabled: false,
        discover_enabled: false,
        onramp_enabled: false,
        required_app_version: "0.0.0",
        latest_app_version: "1.0.0",
        app_update_banner_text: {
          enabled: false,
          payload: undefined,
        },
      });
    });

    jest.clearAllMocks();
  });

  describe("initial state", () => {
    it("should have correct initial state", () => {
      const { result } = renderHook(() => useRemoteConfigStore());

      expect(result.current.swap_enabled).toBe(false);
      expect(result.current.discover_enabled).toBe(false);
      expect(result.current.onramp_enabled).toBe(false);
      expect(result.current.required_app_version).toBe("0.0.0");
      expect(result.current.latest_app_version).toBe("1.0.0");
      expect(result.current.app_update_banner_text).toEqual({
        enabled: false,
        payload: undefined,
      });
      expect(typeof result.current.fetchFeatureFlags).toBe("function");
      expect(typeof result.current.initFetchFeatureFlagsPoll).toBe("function");
    });

    it("defaults use_balances_v2 to false", () => {
      const { result } = renderHook(() => useRemoteConfigStore());

      expect(result.current.use_balances_v2).toBe(false);
    });
  });

  describe("fetchFeatureFlags", () => {
    it("should skip fetch when experiment client is not initialized", async () => {
      mockGetExperimentClient.mockReturnValue(null);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      // State should remain unchanged
      expect(result.current.swap_enabled).toBe(false);
      expect(result.current.discover_enabled).toBe(false);
      expect(result.current.onramp_enabled).toBe(false);
    });

    it("should fetch with correct user properties", async () => {
      const mockClient = createMockExperimentClient();
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(mockGetExperimentClient).toHaveBeenCalled();
      expect(mockClient.fetch).toHaveBeenCalledWith({
        user_properties: {
          "Bundle Id": "org.bundleid.test",
        },
      });
    });

    it("should update state when variant values are 'on'", async () => {
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        swap_enabled: { value: "on" },
        discover_enabled: { value: "on" },
        onramp_enabled: { value: "on" },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.swap_enabled).toBe(true);
      expect(result.current.discover_enabled).toBe(true);
      expect(result.current.onramp_enabled).toBe(true);
    });

    it("should update state when variant values are 'off'", async () => {
      // First set all flags to true
      act(() => {
        useRemoteConfigStore.setState({
          swap_enabled: true,
          discover_enabled: true,
          onramp_enabled: true,
        });
      });

      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        swap_enabled: { value: "off" },
        discover_enabled: { value: "off" },
        onramp_enabled: { value: "off" },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.swap_enabled).toBe(false);
      expect(result.current.discover_enabled).toBe(false);
      expect(result.current.onramp_enabled).toBe(false);
    });

    it("turns use_balances_v2 on when the variant is on", async () => {
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        use_balances_v2: { value: "on" },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.use_balances_v2).toBe(true);
    });

    it("keeps use_balances_v2 off when the variant is off", async () => {
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        use_balances_v2: { value: "off" },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.use_balances_v2).toBe(false);
    });

    it("turns earn_deposit on when the variant is on", async () => {
      act(() => {
        useRemoteConfigStore.setState({ earn_deposit: false });
      });
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        earn_deposit: { value: "on" },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.earn_deposit).toBe(true);
    });

    it("turns earn_deposit off when the variant is off", async () => {
      act(() => {
        useRemoteConfigStore.setState({ earn_deposit: true });
      });
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        earn_deposit: { value: "off" },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.earn_deposit).toBe(false);
    });

    it("turns positions_enabled on when the variant is on", async () => {
      act(() => {
        useRemoteConfigStore.setState({ positions_enabled: false });
      });
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        positions_enabled: { value: "on" },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.positions_enabled).toBe(true);
    });

    it("turns earn_withdraw on when the variant is on", async () => {
      act(() => {
        useRemoteConfigStore.setState({ earn_withdraw: false });
      });
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        earn_withdraw: { value: "on" },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.earn_withdraw).toBe(true);
    });

    it("should update only specific flags when variants are returned", async () => {
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        swap_enabled: { value: "on" },
        discover_enabled: { value: undefined },
        onramp_enabled: { value: undefined },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.swap_enabled).toBe(true);
      expect(result.current.discover_enabled).toBe(false);
      expect(result.current.onramp_enabled).toBe(false);
    });

    it("should not update state when variants return undefined", async () => {
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        swap_enabled: { value: undefined },
        discover_enabled: { value: undefined },
        onramp_enabled: { value: undefined },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      // State should remain unchanged
      expect(result.current.swap_enabled).toBe(false);
      expect(result.current.discover_enabled).toBe(false);
      expect(result.current.onramp_enabled).toBe(false);
    });

    it("should handle fetch errors gracefully", async () => {
      const mockClient = createMockExperimentClient();
      mockClient.fetch.mockRejectedValue(new Error("Network error"));
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      // Should not throw
      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      // State should remain unchanged
      expect(result.current.swap_enabled).toBe(false);
      expect(result.current.discover_enabled).toBe(false);
      expect(result.current.onramp_enabled).toBe(false);
    });

    it("logs as logger.warn when the device is offline (avoid hourly polling noise)", async () => {
      (useNetworkStore.getState as jest.Mock).mockReturnValue({
        isOffline: true,
      });
      const mockClient = createMockExperimentClient();
      mockClient.fetch.mockRejectedValue(new Error("Network down"));
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(logger.warn).toHaveBeenCalledWith(
        "remoteConfig.fetchFeatureFlags",
        expect.stringContaining("offline"),
        expect.any(Error),
      );
      expect(logger.error).not.toHaveBeenCalled();
    });

    it("logs as logger.error when the device is online (real SDK / config / outage)", async () => {
      (useNetworkStore.getState as jest.Mock).mockReturnValue({
        isOffline: false,
      });
      const mockClient = createMockExperimentClient();
      const realError = new Error("Amplitude SDK error");
      mockClient.fetch.mockRejectedValue(realError);
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(logger.error).toHaveBeenCalledWith(
        "remoteConfig.fetchFeatureFlags",
        "Failed to fetch feature flags",
        realError,
      );
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it("should handle variant errors gracefully", async () => {
      const mockClient = createMockExperimentClient();
      mockClient.all.mockImplementation(() => {
        throw new Error("Variant error");
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      // Should not throw
      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      // State should remain unchanged
      expect(result.current.swap_enabled).toBe(false);
      expect(result.current.discover_enabled).toBe(false);
      expect(result.current.onramp_enabled).toBe(false);
    });

    it("should handle mixed variant responses", async () => {
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        swap_enabled: { value: "on" },
        discover_enabled: { value: undefined },
        onramp_enabled: { value: "off" },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.swap_enabled).toBe(true);
      expect(result.current.discover_enabled).toBe(false);
      expect(result.current.onramp_enabled).toBe(false);
    });

    it("should preserve existing state when no updates are returned", async () => {
      // Set initial state
      act(() => {
        useRemoteConfigStore.setState({
          swap_enabled: true,
          discover_enabled: false,
          onramp_enabled: true,
        });
      });

      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        swap_enabled: { value: undefined },
        discover_enabled: { value: undefined },
        onramp_enabled: { value: undefined },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      // State should remain as it was
      expect(result.current.swap_enabled).toBe(true);
      expect(result.current.discover_enabled).toBe(false);
      expect(result.current.onramp_enabled).toBe(true);
    });

    it("should handle string flags correctly", async () => {
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        required_app_version: { value: "1_2_3" },
        latest_app_version: { value: "2_0_0" },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.required_app_version).toBe("1.2.3");
      expect(result.current.latest_app_version).toBe("2.0.0");
    });

    it("should handle complex flags correctly", async () => {
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        app_update_banner_text: {
          value: "on",
          payload: { en: "Update available", pt: "Atualização disponível" },
        },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.app_update_banner_text).toEqual({
        enabled: true,
        payload: { en: "Update available", pt: "Atualização disponível" },
      });
    });

    it("should handle complex flags when disabled", async () => {
      const mockClient = createMockExperimentClient();
      mockClient.all.mockReturnValue({
        app_update_banner_text: {
          value: "off",
          payload: { en: "Update available", pt: "Atualização disponível" },
        },
      });
      mockGetExperimentClient.mockReturnValue(mockClient);

      const { result } = renderHook(() => useRemoteConfigStore());

      await act(async () => {
        await result.current.fetchFeatureFlags();
      });

      expect(result.current.app_update_banner_text).toEqual({
        enabled: false,
        payload: undefined,
      });
    });
  });
});
