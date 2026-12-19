/* eslint-disable @fnando/consistent-import/consistent-import */
import { act, renderHook } from "@testing-library/react-hooks";
import { BigNumber } from "bignumber.js";
import { NETWORKS, STORAGE_KEYS } from "config/constants";
import {
  NativeBalance,
  ClassicBalance,
  SorobanBalance,
  TokenPricesMap,
  TokenTypeWithCustomToken,
  BalanceMap,
} from "config/types";
import {
  balancesKeyFor,
  invalidateBalancesFetches,
  useBalancesStore,
} from "ducks/balances";
import { usePricesStore } from "ducks/prices";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { reportActiveAccountBalances } from "services/analytics/accountFunding";
import { fetchBalances } from "services/backend";
import { dataStorage } from "services/storage/storageFactory";

import { benignTokenScan } from "../../__mocks__/blockaid-response";

// Mock the fetchBalances service and usePricesStore
jest.mock("services/backend", () => ({
  fetchBalances: jest.fn(),
}));

jest.mock("services/storage/storageFactory", () => ({
  dataStorage: {
    getItem: jest.fn(),
    setItem: jest.fn(),
  },
}));

jest.mock("ducks/prices", () => ({
  usePricesStore: {
    getState: jest.fn().mockReturnValue({
      fetchPricesForBalances: jest.fn(),
      pricesByNetwork: {},
      error: null,
      isLoading: false,
      lastUpdated: null,
    }),
  },
}));

jest.mock("services/blockaid/api", () => ({
  scanBulkTokens: jest.fn(),
}));

jest.mock("services/analytics/accountFunding", () => ({
  reportActiveAccountBalances: jest.fn(),
}));

describe("balances duck", () => {
  const mockFetchBalances = fetchBalances as jest.MockedFunction<
    typeof fetchBalances
  >;
  const mockGetItem = jest.fn();

  // Helper function to create a mock prices store state. The `prices` override
  // is exposed under every network so `pricesByNetwork[params.network]` resolves
  // regardless of which network a test uses.
  const createMockPricesStore = (
    overrides: Partial<{
      fetchPricesForBalances: jest.Mock;
      prices: TokenPricesMap;
      error: string | null;
      isLoading: boolean;
      lastUpdated: number | null;
    }> = {},
  ) => {
    const { prices = {}, ...rest } = overrides;
    return {
      fetchPricesForBalances: jest.fn().mockResolvedValue(undefined),
      pricesByNetwork: {
        [NETWORKS.PUBLIC]: prices,
        [NETWORKS.TESTNET]: prices,
        [NETWORKS.FUTURENET]: prices,
      },
      error: null,
      isLoading: false,
      lastUpdated: null,
      ...rest,
    };
  };

  // Mock data
  const mockNativeBalance: NativeBalance = {
    token: {
      code: "XLM",
      type: "native" as const,
    },
    total: new BigNumber("100.5"),
    available: new BigNumber("100.5"),
    minimumBalance: new BigNumber("1"),
    buyingLiabilities: "0",
    sellingLiabilities: "0",
  };

  const mockTokenBalance: ClassicBalance = {
    token: {
      code: "USDC",
      issuer: {
        key: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
      },
      type: "credit_alphanum4" as TokenTypeWithCustomToken,
    },
    total: new BigNumber("200"),
    available: new BigNumber("200"),
    limit: new BigNumber("1000"),
    buyingLiabilities: "0",
    sellingLiabilities: "0",
    blockaidData: benignTokenScan,
  };

  const mockBalances = {
    XLM: mockNativeBalance,
    "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN":
      mockTokenBalance,
  };

  const mockPrices = {
    XLM: {
      currentPrice: new BigNumber("0.5"),
      percentagePriceChange24h: new BigNumber("0.02"),
    },
    "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN": {
      currentPrice: new BigNumber("1"),
      percentagePriceChange24h: new BigNumber("-0.01"),
    },
  };

  const mockParams = {
    contractIds: [],
    publicKey: "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM",
    network: NETWORKS.TESTNET,
  };
  const mockParamsPubnet = {
    contractIds: [],
    publicKey: "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM",
    network: NETWORKS.PUBLIC,
  };

  beforeEach(() => {
    // Reset the store before each test
    act(() => {
      useBalancesStore.setState({
        balances: {},
        pricedBalances: {},
        scanResults: {},
        isLoading: false,
        error: null,
        loadedKey: null,
        errorKey: null,
      });
      // The duck reads use_balances_v2 from the real remote-config store at
      // call time; pin it off so flag-ON tests must opt in explicitly.
      useRemoteConfigStore.setState({ use_balances_v2: false });
    });

    // Reset all mocks
    jest.clearAllMocks();
    mockFetchBalances.mockReset();
    (usePricesStore.getState as jest.Mock).mockReset();
    mockGetItem.mockReset();

    // Set up default storage mock
    jest.spyOn(dataStorage, "getItem").mockImplementation(mockGetItem);
  });

  describe("hidden tokens", () => {
    const USDC_ID =
      "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

    beforeEach(() => {
      act(() => {
        // hideToken / unhideToken only touch the in-memory list when the
        // store's snapshot is for the account they were called for.
        useBalancesStore.setState({
          hiddenTokenIds: [],
          fetchedPublicKey: mockParams.publicKey,
          fetchedNetwork: mockParams.network,
        });
      });
      (dataStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    });

    it("writes storage but leaves the list alone when the store belongs to another account", async () => {
      // The account switched while the write was in flight: clearAccountData
      // reset the store, so the completion must not append to the new list.
      act(() => {
        useBalancesStore.setState({
          fetchedPublicKey: "GOTHERACCOUNT",
          hiddenTokenIds: [],
        });
      });

      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.hideToken({
          publicKey: mockParams.publicKey,
          network: mockParams.network,
          tokenId: USDC_ID,
        });
      });

      expect(result.current.hiddenTokenIds).toEqual([]);
      expect(dataStorage.setItem).toHaveBeenCalledWith(
        STORAGE_KEYS.HIDDEN_TOKEN_LIST,
        expect.any(String),
      );
    });

    it("unhideToken also leaves the list alone for another account's store", async () => {
      mockGetItem.mockImplementation((key: STORAGE_KEYS) =>
        Promise.resolve(
          key === STORAGE_KEYS.HIDDEN_TOKEN_LIST
            ? JSON.stringify({
                [mockParams.publicKey]: { [mockParams.network]: [USDC_ID] },
              })
            : null,
        ),
      );
      act(() => {
        useBalancesStore.setState({
          fetchedPublicKey: "GOTHERACCOUNT",
          hiddenTokenIds: [USDC_ID],
        });
      });

      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.unhideToken({
          publicKey: mockParams.publicKey,
          network: mockParams.network,
          tokenId: USDC_ID,
        });
      });

      expect(result.current.hiddenTokenIds).toEqual([USDC_ID]);
    });

    it("loads the account's hidden tokens alongside the balances", async () => {
      // First load: no snapshot yet, so the stored list applies
      act(() => {
        useBalancesStore.setState({
          fetchedPublicKey: null,
          fetchedNetwork: null,
        });
      });
      mockGetItem.mockImplementation((key: STORAGE_KEYS) =>
        Promise.resolve(
          key === STORAGE_KEYS.HIDDEN_TOKEN_LIST
            ? JSON.stringify({
                [mockParams.publicKey]: { [mockParams.network]: [USDC_ID] },
              })
            : null,
        ),
      );
      mockFetchBalances.mockResolvedValueOnce({ balances: mockBalances });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore(),
      );

      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      expect(result.current.hiddenTokenIds).toEqual([USDC_ID]);
      // The balances themselves still carry the hidden token.
      expect(result.current.balances[USDC_ID]).toBeDefined();
    });

    it("keeps the in-memory hidden list when a refresh for the same account lands", async () => {
      // Storage still says "nothing hidden" (snapshot taken before the fetch),
      // but the user hid USDC while the fetch was in flight.
      mockGetItem.mockResolvedValue(null);
      mockFetchBalances.mockResolvedValueOnce({ balances: mockBalances });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore(),
      );
      act(() => {
        useBalancesStore.setState({
          fetchedPublicKey: mockParams.publicKey,
          fetchedNetwork: mockParams.network,
          hiddenTokenIds: [USDC_ID],
        });
      });

      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      expect(result.current.hiddenTokenIds).toEqual([USDC_ID]);
    });

    it("applies the stored hidden list when the account or network changes", async () => {
      mockGetItem.mockImplementation((key: STORAGE_KEYS) =>
        Promise.resolve(
          key === STORAGE_KEYS.HIDDEN_TOKEN_LIST
            ? JSON.stringify({
                [mockParams.publicKey]: { [mockParams.network]: [USDC_ID] },
              })
            : null,
        ),
      );
      mockFetchBalances.mockResolvedValueOnce({ balances: mockBalances });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore(),
      );
      act(() => {
        useBalancesStore.setState({
          fetchedPublicKey: "GOTHERACCOUNT",
          fetchedNetwork: mockParams.network,
          hiddenTokenIds: ["STALE:GSTALE"],
        });
      });

      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      expect(result.current.hiddenTokenIds).toEqual([USDC_ID]);
    });

    it("hideToken persists the token and updates the store", async () => {
      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.hideToken({
          publicKey: mockParams.publicKey,
          network: mockParams.network,
          tokenId: USDC_ID,
        });
      });

      expect(result.current.hiddenTokenIds).toEqual([USDC_ID]);
      expect(dataStorage.setItem).toHaveBeenCalledWith(
        STORAGE_KEYS.HIDDEN_TOKEN_LIST,
        JSON.stringify({
          [mockParams.publicKey]: { [mockParams.network]: [USDC_ID] },
        }),
      );
    });

    it("never hides XLM", async () => {
      const { result } = renderHook(() => useBalancesStore());
      (dataStorage.setItem as jest.Mock).mockClear();

      await act(async () => {
        await result.current.hideToken({
          publicKey: mockParams.publicKey,
          network: mockParams.network,
          tokenId: "XLM",
        });
      });

      expect(result.current.hiddenTokenIds).toEqual([]);
      expect(dataStorage.setItem).not.toHaveBeenCalled();
    });

    it("unhideToken removes the token from storage and the store", async () => {
      mockGetItem.mockImplementation((key: STORAGE_KEYS) =>
        Promise.resolve(
          key === STORAGE_KEYS.HIDDEN_TOKEN_LIST
            ? JSON.stringify({
                [mockParams.publicKey]: { [mockParams.network]: [USDC_ID] },
              })
            : null,
        ),
      );
      act(() => {
        useBalancesStore.setState({ hiddenTokenIds: [USDC_ID] });
      });

      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.unhideToken({
          publicKey: mockParams.publicKey,
          network: mockParams.network,
          tokenId: USDC_ID,
        });
      });

      expect(result.current.hiddenTokenIds).toEqual([]);
      expect(dataStorage.setItem).toHaveBeenCalledWith(
        STORAGE_KEYS.HIDDEN_TOKEN_LIST,
        JSON.stringify({}),
      );
    });

    it("hideToken leaves the store untouched and rethrows when storage fails", async () => {
      (dataStorage.setItem as jest.Mock).mockRejectedValueOnce(
        new Error("disk full"),
      );

      const { result } = renderHook(() => useBalancesStore());

      await expect(
        act(async () => {
          await result.current.hideToken({
            publicKey: mockParams.publicKey,
            network: mockParams.network,
            tokenId: USDC_ID,
          });
        }),
      ).rejects.toThrow("disk full");

      expect(result.current.hiddenTokenIds).toEqual([]);
    });
  });

  describe("store state", () => {
    it("should have correct state values", () => {
      act(() => {
        useBalancesStore.setState({
          balances: mockBalances,
          pricedBalances: {},
          isLoading: true,
          error: "Test error",
        });
      });

      const { result } = renderHook(() => useBalancesStore());

      expect(result.current.balances).toEqual(mockBalances);
      expect(result.current.pricedBalances).toEqual({});
      expect(result.current.isLoading).toBe(true);
      expect(result.current.error).toBe("Test error");
    });

    it("should have fetchAccountBalances function", async () => {
      const { result } = renderHook(() => useBalancesStore());

      expect(typeof result.current.fetchAccountBalances).toBe("function");

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      expect(mockFetchBalances).toHaveBeenCalledWith({
        ...mockParams,
        useV2: false,
      });
    });
  });

  describe("fetchAccountBalances", () => {
    it("should update isLoading state when fetching begins", async () => {
      mockFetchBalances.mockResolvedValueOnce({ balances: mockBalances });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore(),
      );

      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      expect(mockFetchBalances).toHaveBeenCalledWith({
        ...mockParams,
        useV2: false,
      });
    });

    it("passes useV2: true when the use_balances_v2 flag is on", async () => {
      mockFetchBalances.mockResolvedValueOnce({ balances: mockBalances });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore(),
      );

      const { result } = renderHook(() => useBalancesStore());

      // Flip the flag after render — the duck must read it at call time, not
      // capture it, so a freshly resolved Amplitude flag isn't missed.
      act(() => {
        useRemoteConfigStore.setState({ use_balances_v2: true });
      });

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      expect(mockFetchBalances).toHaveBeenCalledWith({
        ...mockParams,
        useV2: true,
      });
    });

    it("should update balances and pricedBalances state on successful fetch", async () => {
      mockFetchBalances.mockResolvedValueOnce({ balances: mockBalances });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore({ prices: mockPrices }),
      );

      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      expect(result.current.balances).toEqual(mockBalances);
      expect(result.current.pricedBalances).toBeDefined();
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBeNull();
    });

    it("should record fetchedPublicKey and fetchedNetwork after a successful fetch", async () => {
      mockFetchBalances.mockResolvedValueOnce({
        balances: {},
        isFunded: false,
        subentryCount: 0,
      });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore(),
      );

      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      expect(result.current.fetchedPublicKey).toBe(mockParams.publicKey);
      expect(result.current.fetchedNetwork).toBe(mockParams.network);
    });

    it("should handle fetch with contractIds", async () => {
      // Mock custom token storage
      const mockCustomTokens = {
        [mockParams.publicKey]: {
          [mockParams.network]: [
            { contractId: "customContract1", symbol: "TOKEN1" },
            { contractId: "customContract2", symbol: "TOKEN2" },
          ],
        },
      };

      // Set up storage mock for this test
      mockGetItem.mockImplementation((key) => {
        if (key === STORAGE_KEYS.CUSTOM_TOKEN_LIST) {
          return Promise.resolve(JSON.stringify(mockCustomTokens));
        }
        return Promise.resolve(null);
      });

      mockFetchBalances.mockResolvedValueOnce({ balances: mockBalances });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore(),
      );

      const { result } = renderHook(() => useBalancesStore());

      // Provided contract IDs in params
      const providedContractIds = ["contract1", "contract2"];

      // First ensure the storage is initialized
      await mockGetItem(STORAGE_KEYS.CUSTOM_TOKEN_LIST);

      await act(async () => {
        await result.current.fetchAccountBalances({
          ...mockParams,
          contractIds: providedContractIds,
        });
      });

      // Verify balances were fetched
      expect(result.current.balances).toEqual(mockBalances);

      // Verify storage was queried with correct key
      expect(mockGetItem).toHaveBeenCalledWith(STORAGE_KEYS.CUSTOM_TOKEN_LIST);

      // Get the last call to fetchBalances
      expect(mockFetchBalances).toHaveBeenCalled();
      const lastCall =
        mockFetchBalances.mock.calls[mockFetchBalances.mock.calls.length - 1];
      expect(lastCall).toBeDefined();

      const [lastCallArgs] = lastCall;
      expect(lastCallArgs).toMatchObject({
        publicKey: mockParams.publicKey,
        network: mockParams.network,
      });

      // Verify that both custom tokens are included
      expect(lastCallArgs.contractIds).toBeDefined();
      expect(lastCallArgs.contractIds).toContain("customContract1");
      expect(lastCallArgs.contractIds).toContain("customContract2");

      // Verify that provided contract IDs are included
      expect(lastCallArgs.contractIds).toContain("contract1");
      expect(lastCallArgs.contractIds).toContain("contract2");

      // Verify total length
      expect(lastCallArgs.contractIds).toHaveLength(4);
    });

    it("should handle empty balances response", async () => {
      mockFetchBalances.mockResolvedValueOnce({ balances: {} });
      (usePricesStore.getState as jest.Mock).mockReturnValue({
        fetchPricesForBalances: jest.fn().mockResolvedValue(undefined),
        pricesByNetwork: {},
        error: null,
        isLoading: false,
        lastUpdated: null,
      });

      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      expect(result.current.balances).toEqual({});
      expect(result.current.pricedBalances).toEqual({});
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBeNull();
    });

    it("should update error state when fetch fails with Error instance", async () => {
      const errorMessage = "Network error";
      mockFetchBalances.mockRejectedValueOnce(new Error(errorMessage));

      const { result, unmount } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      expect(result.current.balances).toEqual({});
      expect(result.current.pricedBalances).toEqual({});
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBe(errorMessage);
      unmount();
    });

    it("should update error state when fetch fails with non-Error", async () => {
      mockFetchBalances.mockRejectedValueOnce("Some non-error rejection");

      const { result, unmount } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      expect(result.current.balances).toEqual({});
      expect(result.current.pricedBalances).toEqual({});
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBe("Failed to fetch balances");
      unmount();
    });

    it("should handle price fetch errors gracefully", async () => {
      mockFetchBalances.mockResolvedValueOnce({ balances: mockBalances });

      // Mock the prices store to simulate a failed token prices fetch
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore({
          prices: {},
          error: "Failed to fetch token prices",
          isLoading: false,
          lastUpdated: null,
        }),
      );

      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      // Should still have balances even if price fetch failed
      expect(result.current.balances).toEqual(mockBalances);
      expect(result.current.pricedBalances).toBeDefined();
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBeNull();

      // Additional assertions for price fetch error case
      expect(result.current.pricedBalances.XLM).toBeDefined();
      expect(result.current.pricedBalances.XLM.currentPrice).toBeUndefined();
      expect(
        result.current.pricedBalances.XLM.percentagePriceChange24h,
      ).toBeUndefined();
    });

    it("recomputes carried fiatTotals from the cached price, not verbatim", async () => {
      // Previous account's snapshot: 1000 XLM priced at $0.5 → fiatTotal 500.
      useBalancesStore.setState({
        pricedBalances: {
          XLM: {
            ...mockNativeBalance,
            tokenCode: "XLM",
            displayName: "Stellar Lumens",
            total: new BigNumber("1000"),
            currentPrice: new BigNumber("0.5"),
            fiatTotal: new BigNumber("500"),
          },
        },
      });

      // New fetch (e.g. a just-imported account) holds 100.5 XLM, and the
      // price fetch fails, so the carried map becomes state.
      mockFetchBalances.mockResolvedValueOnce({ balances: mockBalances });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore({
          prices: {},
          error: "Failed to fetch token prices",
        }),
      );

      const { result } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      // fiatTotal must be THIS balance's total × the cached price — never
      // the previous balance's product carried verbatim.
      expect(result.current.pricedBalances.XLM.fiatTotal?.toString()).toBe(
        new BigNumber("100.5").multipliedBy("0.5").toString(),
      );
    });

    describe("SEP-41 balances", () => {
      const solvBtcId =
        "SolvBTC:CBIJBDNZNF4X35BJ4FFZWCDBSCKOP5NB4PLG4SNENRMLAPYG4P5FM6VN";
      // Raw i128 total: 227 at 8 decimals is 0.00000227 SolvBTC.
      const solvBtcBalance: SorobanBalance = {
        token: {
          code: "SolvBTC",
          issuer: {
            key: "CBIJBDNZNF4X35BJ4FFZWCDBSCKOP5NB4PLG4SNENRMLAPYG4P5FM6VN",
          },
        },
        contractId: "CBIJBDNZNF4X35BJ4FFZWCDBSCKOP5NB4PLG4SNENRMLAPYG4P5FM6VN",
        name: "Solv BTC",
        symbol: "SolvBTC",
        decimals: 8,
        total: new BigNumber("227"),
        available: new BigNumber("227"),
      };
      const solvBtcPrice = new BigNumber("81597.03");
      const expectedFiat = new BigNumber("0.00000227").multipliedBy(
        solvBtcPrice,
      );

      it("scales the raw total by decimals when pricing", async () => {
        mockFetchBalances.mockResolvedValueOnce({
          balances: { ...mockBalances, [solvBtcId]: solvBtcBalance },
        });
        (usePricesStore.getState as jest.Mock).mockReturnValue(
          createMockPricesStore({
            prices: {
              ...mockPrices,
              [solvBtcId]: {
                currentPrice: solvBtcPrice,
                percentagePriceChange24h: null,
              },
            },
          }),
        );

        const { result } = renderHook(() => useBalancesStore());
        await act(async () => {
          await result.current.fetchAccountBalances(mockParams);
        });

        expect(
          result.current.pricedBalances[solvBtcId].fiatTotal?.toString(),
        ).toBe(expectedFiat.toString());
        // Classic balances are already in whole units.
        expect(result.current.pricedBalances.XLM.fiatTotal?.toString()).toBe(
          "50.25",
        );
      });

      it("scales the raw total by decimals when recomputing from a carried price", async () => {
        useBalancesStore.setState({
          pricedBalances: {
            [solvBtcId]: {
              ...solvBtcBalance,
              tokenCode: "SolvBTC",
              displayName: "Solv BTC",
              currentPrice: solvBtcPrice,
            },
          },
        });
        mockFetchBalances.mockResolvedValueOnce({
          balances: { [solvBtcId]: solvBtcBalance },
        });
        (usePricesStore.getState as jest.Mock).mockReturnValue(
          createMockPricesStore({
            prices: {},
            error: "Failed to fetch token prices",
          }),
        );

        const { result } = renderHook(() => useBalancesStore());
        await act(async () => {
          await result.current.fetchAccountBalances(mockParams);
        });

        expect(
          result.current.pricedBalances[solvBtcId].fiatTotal?.toString(),
        ).toBe(expectedFiat.toString());
      });
    });

    it("should extract scanResults from backend balance data", async () => {
      mockFetchBalances.mockResolvedValueOnce({ balances: mockBalances });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore({ prices: mockPrices }),
      );

      const { result, unmount } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParamsPubnet);
      });

      // Should extract scan results from blockaidData in balances
      expect(result.current.scanResults).toEqual({
        "USDC-GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN":
          benignTokenScan,
      });
      unmount();
    });

    it("should extract scan results only from mainnet balances", async () => {
      const mockBalancesWithBlockaid = {
        ...mockBalances,
        "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN":
          mockTokenBalance,
      };

      mockFetchBalances.mockResolvedValueOnce({
        balances: mockBalancesWithBlockaid,
      });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore({ prices: mockPrices }),
      );

      const { result, unmount } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParams);
      });

      // On testnet, should not extract scan results
      expect(result.current.scanResults).toEqual({});
      unmount();
    });

    it("should not extract scan results for native tokens or liquidity pools", async () => {
      const mockNativeWithBlockaid = {
        ...mockNativeBalance,
        blockaidData: benignTokenScan,
      };

      const mockBalancesWithoutTokens = {
        XLM: mockNativeWithBlockaid,
      };

      mockFetchBalances.mockResolvedValueOnce({
        balances: mockBalancesWithoutTokens,
      });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore({ prices: mockPrices }),
      );

      const { result, unmount } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParamsPubnet);
      });

      // Should not extract scan results for XLM (native token)
      expect(result.current.scanResults).toEqual({});
      unmount();
    });

    it("should extract scan results from multiple balances", async () => {
      const manyBalances = {} as BalanceMap;
      const expectedScanResults: Record<string, typeof benignTokenScan> = {};

      for (let i = 0; i < 5; i++) {
        const tokenId = `TOKEN${i}:ISSUER${i}`;
        manyBalances[tokenId] = {
          ...mockTokenBalance,
          token: {
            ...mockTokenBalance.token,
            code: `TOKEN${i}`,
            issuer: { key: `ISSUER${i}` },
          },
          blockaidData: benignTokenScan,
        };
        expectedScanResults[`TOKEN${i}-ISSUER${i}`] = benignTokenScan;
      }

      mockFetchBalances.mockResolvedValueOnce({ balances: manyBalances });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore({ prices: {} }),
      );

      const { result, unmount } = renderHook(() => useBalancesStore());

      await act(async () => {
        await result.current.fetchAccountBalances(mockParamsPubnet);
      });

      // Should extract scan results for all tokens with blockaidData
      expect(result.current.scanResults).toEqual(expectedScanResults);
      expect(Object.keys(result.current.scanResults)).toHaveLength(5);
      unmount();
    });
  });

  describe("what the Home total reads", () => {
    const PUBLIC_KEY_B =
      "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    const paramsB = { ...mockParamsPubnet, publicKey: PUBLIC_KEY_B };
    const KEY_A = `${mockParamsPubnet.publicKey}:PUBLIC`;
    const KEY_B = `${PUBLIC_KEY_B}:PUBLIC`;
    const balancesB = { XLM: mockNativeBalance } as BalanceMap;
    const mockReport = reportActiveAccountBalances as jest.Mock;

    type BalancesResponse = Awaited<ReturnType<typeof fetchBalances>>;

    const deferred = <T>() => {
      let resolve: (value: T) => void = () => {};
      let reject: (reason: unknown) => void = () => {};
      const promise = new Promise<T>((onResolve, onReject) => {
        resolve = onResolve;
        reject = onReject;
      });
      return { promise, resolve, reject };
    };

    // Every step of a fetch before the price wait is a microtask, so one
    // macrotask turn runs a fetch as far as it can go.
    const flush = () =>
      new Promise((resolve) => {
        setImmediate(resolve);
      });

    const store = () => useBalancesStore.getState();
    const fetchFor = (params: typeof mockParamsPubnet) =>
      store().fetchAccountBalances(params);

    const pricesAnswer = (
      answer: (params: { publicKey: string }) => Promise<boolean> = () =>
        Promise.resolve(true),
    ) =>
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore({
          prices: mockPrices,
          fetchPricesForBalances: jest.fn(answer),
        }),
      );

    afterEach(() => {
      mockFetchBalances.mockReset();
      jest.useRealTimers();
    });

    it("keys the account and network as the positions store does", () => {
      expect(balancesKeyFor(mockParamsPubnet.publicKey, NETWORKS.PUBLIC)).toBe(
        KEY_A,
      );
    });

    it("marks the account loaded only once its prices have answered", async () => {
      const prices = deferred<boolean>();
      pricesAnswer(() => prices.promise);
      mockFetchBalances.mockResolvedValueOnce({
        balances: mockBalances,
        isFunded: true,
      });

      const fetch = fetchFor(mockParamsPubnet);
      await flush();

      expect(store().balances).toEqual(mockBalances);
      expect(store().loadedKey).toBeNull();

      prices.resolve(true);
      await fetch;

      expect(store()).toMatchObject({
        loadedKey: KEY_A,
        isLoading: false,
        error: null,
        errorKey: null,
      });
    });

    it("stops loading at the 3 s price timeout, but marks the account loaded only when prices answer", async () => {
      jest.useFakeTimers({ doNotFake: ["setImmediate"] });
      const prices = deferred<boolean>();
      pricesAnswer(() => prices.promise);
      mockFetchBalances.mockResolvedValueOnce({
        balances: mockBalances,
        isFunded: true,
      });

      const fetch = fetchFor(mockParamsPubnet);
      await flush();
      expect(store().isLoading).toBe(true);

      jest.advanceTimersByTime(3000);
      await flush();
      expect(store()).toMatchObject({ isLoading: false, loadedKey: null });

      prices.resolve(true);
      await fetch;
      expect(store().loadedKey).toBe(KEY_A);
    });

    it("holds a first load's error through a retry, until a fetch succeeds", async () => {
      pricesAnswer();
      mockFetchBalances.mockRejectedValueOnce(new Error("Network error"));
      await fetchFor(mockParamsPubnet);

      expect(store()).toMatchObject({
        error: "Network error",
        errorKey: KEY_A,
        loadedKey: null,
        isLoading: false,
      });

      const retry = deferred<BalancesResponse>();
      mockFetchBalances.mockReturnValueOnce(retry.promise);
      const fetch = fetchFor(mockParamsPubnet);

      expect(store()).toMatchObject({
        isLoading: true,
        error: "Network error",
        errorKey: KEY_A,
      });

      retry.resolve({ balances: mockBalances, isFunded: true } as never);
      await fetch;

      expect(store()).toMatchObject({
        isLoading: false,
        error: null,
        errorKey: null,
        loadedKey: KEY_A,
      });
    });

    it("keeps the last good balances and raises no error when a refresh fails", async () => {
      pricesAnswer();
      mockFetchBalances.mockResolvedValueOnce({
        balances: mockBalances,
        isFunded: true,
      });
      await fetchFor(mockParamsPubnet);
      const { balances, pricedBalances } = store();

      mockFetchBalances.mockRejectedValueOnce(new Error("Network error"));
      await fetchFor(mockParamsPubnet);

      expect(store().balances).toBe(balances);
      expect(store().pricedBalances).toBe(pricedBalances);
      expect(store()).toMatchObject({
        isLoading: false,
        error: null,
        errorKey: null,
        loadedKey: KEY_A,
      });
    });

    it("drops another network's error when a fetch for this one starts", async () => {
      pricesAnswer();
      act(() => {
        useBalancesStore.setState({
          error: "Network error",
          errorKey: balancesKeyFor(
            mockParamsPubnet.publicKey,
            NETWORKS.TESTNET,
          ),
        });
      });
      const pending = deferred<BalancesResponse>();
      mockFetchBalances.mockReturnValueOnce(pending.promise);

      const fetch = fetchFor(mockParamsPubnet);

      expect(store()).toMatchObject({
        isLoading: true,
        error: null,
        errorKey: null,
      });

      pending.resolve({ balances: mockBalances } as never);
      await fetch;
    });

    describe("a result for an account or network left behind", () => {
      // A's balances request is out when a fetch for B starts.
      const startAThenB = async () => {
        const forA = deferred<BalancesResponse>();
        const forB = deferred<BalancesResponse>();
        mockFetchBalances.mockImplementation(({ publicKey }) =>
          publicKey === PUBLIC_KEY_B ? forB.promise : forA.promise,
        );
        const fetchA = fetchFor(mockParamsPubnet);
        await flush();
        const fetchB = fetchFor(paramsB);
        await flush();
        expect(mockFetchBalances).toHaveBeenCalledTimes(2);
        return { forA, forB, fetchA, fetchB };
      };

      it("writes nothing when it lands before the newer fetch's result", async () => {
        pricesAnswer();
        const { forA, forB, fetchA, fetchB } = await startAThenB();

        forA.resolve({ balances: mockBalances, isFunded: true } as never);
        await fetchA;

        expect(store()).toMatchObject({
          balances: {},
          pricedBalances: {},
          scanResults: {},
          isLoading: true,
          error: null,
          loadedKey: null,
        });
        expect(mockReport).not.toHaveBeenCalled();

        forB.resolve({ balances: balancesB, isFunded: true } as never);
        await fetchB;

        expect(store().balances).toEqual(balancesB);
        expect(Object.keys(store().pricedBalances)).toEqual(["XLM"]);
        expect(store()).toMatchObject({
          isLoading: false,
          loadedKey: KEY_B,
          fetchedPublicKey: PUBLIC_KEY_B,
        });
        expect(mockReport).toHaveBeenCalledTimes(1);
        expect(mockReport).toHaveBeenCalledWith(
          expect.objectContaining({ publicKey: PUBLIC_KEY_B }),
        );
      });

      it("writes nothing when it lands after the newer fetch's result", async () => {
        pricesAnswer();
        const { forA, forB, fetchA, fetchB } = await startAThenB();

        forB.resolve({ balances: balancesB, isFunded: true } as never);
        await fetchB;
        const afterB = store();

        forA.resolve({ balances: mockBalances, isFunded: true } as never);
        await fetchA;

        expect(store().balances).toBe(afterB.balances);
        expect(store().pricedBalances).toBe(afterB.pricedBalances);
        expect(store().scanResults).toBe(afterB.scanResults);
        expect(store()).toMatchObject({
          isLoading: false,
          error: null,
          loadedKey: KEY_B,
          fetchedPublicKey: PUBLIC_KEY_B,
        });
        expect(mockReport).toHaveBeenCalledTimes(1);
        expect(mockReport).toHaveBeenCalledWith(
          expect.objectContaining({ publicKey: PUBLIC_KEY_B }),
        );
      });

      it("raises no error when it fails after the newer fetch started", async () => {
        pricesAnswer();
        const { forA, fetchA } = await startAThenB();

        forA.reject(new Error("Network error"));
        await fetchA;

        expect(store()).toMatchObject({
          isLoading: true,
          error: null,
          errorKey: null,
        });
      });

      it("leaves loading alone when its price wait times out after the newer fetch started", async () => {
        jest.useFakeTimers({ doNotFake: ["setImmediate"] });
        const pricesA = deferred<boolean>();
        pricesAnswer(({ publicKey }) =>
          publicKey === PUBLIC_KEY_B ? Promise.resolve(true) : pricesA.promise,
        );
        const forB = deferred<BalancesResponse>();
        mockFetchBalances.mockImplementation(({ publicKey }) =>
          publicKey === PUBLIC_KEY_B
            ? forB.promise
            : Promise.resolve({ balances: mockBalances, isFunded: true }),
        );

        // A is waiting on its prices when B starts.
        const fetchA = fetchFor(mockParamsPubnet);
        await flush();
        const fetchB = fetchFor(paramsB);
        await flush();

        jest.advanceTimersByTime(3000);
        await flush();

        expect(store()).toMatchObject({ isLoading: true, pricedBalances: {} });

        pricesA.resolve(true);
        await fetchA;
        forB.resolve({ balances: balancesB } as never);
        await fetchB;
      });
    });

    describe("an older fetch for the same account and network", () => {
      const paramsTestnet = {
        ...mockParamsPubnet,
        network: NETWORKS.TESTNET,
      };
      const KEY_TESTNET = balancesKeyFor(
        mockParamsPubnet.publicKey,
        NETWORKS.TESTNET,
      );

      it("writes nothing when it lands after a round trip through another network", async () => {
        const pricesM1 = deferred<boolean>();
        pricesAnswer(() => pricesM1.promise);
        const forM2 = deferred<BalancesResponse>();
        mockFetchBalances
          .mockResolvedValueOnce({ balances: mockBalances, isFunded: true })
          .mockResolvedValueOnce({ balances: {}, isFunded: false })
          .mockReturnValueOnce(forM2.promise);

        // M1 has written its raw balances and waits on its prices.
        const m1 = fetchFor(mockParamsPubnet);
        await flush();
        expect(store().fetchedNetwork).toBe(NETWORKS.PUBLIC);

        // Testnet completes; M1 already holds its own price request.
        pricesAnswer();
        await fetchFor(paramsTestnet);
        expect(store().loadedKey).toBe(KEY_TESTNET);
        const afterTestnet = store();

        // Back on mainnet: M2 starts while M1 is still waiting.
        const m2 = fetchFor(mockParamsPubnet);
        await flush();
        pricesM1.resolve(true);
        await m1;

        expect(store().loadedKey).toBe(KEY_TESTNET);
        expect(store().fetchedNetwork).toBe(NETWORKS.TESTNET);
        expect(store().isFunded).toBe(false);
        expect(store().balances).toBe(afterTestnet.balances);
        expect(store().pricedBalances).toBe(afterTestnet.pricedBalances);

        forM2.resolve({ balances: mockBalances, isFunded: true } as never);
        await m2;

        expect(store()).toMatchObject({
          loadedKey: KEY_A,
          fetchedNetwork: NETWORKS.PUBLIC,
          isFunded: true,
          isLoading: false,
        });
        expect(store().balances).toEqual(mockBalances);
      });

      it("writes, then the newer fetch's result replaces it, when both are for one key", async () => {
        pricesAnswer();
        const older = deferred<BalancesResponse>();
        const newer = deferred<BalancesResponse>();
        mockFetchBalances
          .mockReturnValueOnce(older.promise)
          .mockReturnValueOnce(newer.promise);

        const fetchOlder = fetchFor(mockParamsPubnet);
        await flush();
        const fetchNewer = fetchFor(mockParamsPubnet);
        await flush();

        older.resolve({ balances: mockBalances, isFunded: true } as never);
        await fetchOlder;
        expect(store().balances).toEqual(mockBalances);

        newer.resolve({ balances: balancesB, isFunded: true } as never);
        await fetchNewer;

        expect(store().balances).toEqual(balancesB);
        expect(store()).toMatchObject({ loadedKey: KEY_A, isLoading: false });
      });

      it("resolves an awaited older read only after its data is in the store", async () => {
        pricesAnswer();
        const older = deferred<BalancesResponse>();
        const newer = deferred<BalancesResponse>();
        mockFetchBalances
          .mockReturnValueOnce(older.promise)
          .mockReturnValueOnce(newer.promise);

        const fetchOlder = fetchFor(mockParamsPubnet);
        await flush();
        const fetchNewer = fetchFor(mockParamsPubnet);
        await flush();

        older.resolve({ balances: mockBalances, isFunded: true } as never);
        await fetchOlder;

        expect(store()).toMatchObject({ isFunded: true, loadedKey: KEY_A });

        newer.resolve({ balances: mockBalances, isFunded: true } as never);
        await fetchNewer;
      });

      it("keeps the older read's good data when the newer one fails", async () => {
        pricesAnswer();
        const older = deferred<BalancesResponse>();
        mockFetchBalances
          .mockReturnValueOnce(older.promise)
          .mockRejectedValueOnce(new Error("Network error"));
        const fetchOlder = fetchFor(mockParamsPubnet);
        await flush();
        await fetchFor(mockParamsPubnet);

        older.resolve({ balances: balancesB, isFunded: true } as never);
        await fetchOlder;

        expect(store().balances).toEqual(balancesB);
        expect(store()).toMatchObject({
          isLoading: false,
          error: null,
          loadedKey: KEY_A,
        });
      });

      it("writes nothing when it lands after the balances were cleared", async () => {
        const prices = deferred<boolean>();
        pricesAnswer(() => prices.promise);
        mockFetchBalances.mockResolvedValueOnce({
          balances: mockBalances,
          isFunded: true,
        });
        const read = fetchFor(mockParamsPubnet);
        await flush();
        expect(store().balances).toEqual(mockBalances);

        // What clearAccountData does on an account switch
        invalidateBalancesFetches();
        useBalancesStore.setState({
          balances: {},
          pricedBalances: {},
          isFunded: false,
          isLoading: false,
          loadedKey: null,
          errorKey: null,
        });

        prices.resolve(true);
        await read;

        expect(store()).toMatchObject({
          balances: {},
          pricedBalances: {},
          isFunded: false,
          loadedKey: null,
        });
      });

      it("does not leave another network's raw fields under the loaded key", async () => {
        pricesAnswer();
        mockFetchBalances.mockResolvedValueOnce({
          balances: mockBalances,
          isFunded: true,
        });
        await fetchFor(mockParamsPubnet);
        expect(store().loadedKey).toBe(KEY_A);

        // Testnet's raw write lands (unfunded) while its prices are pending.
        const pricesT = deferred<boolean>();
        pricesAnswer(() => pricesT.promise);
        mockFetchBalances.mockResolvedValueOnce({
          balances: {},
          isFunded: false,
        });
        const fetchT = fetchFor(paramsTestnet);
        await flush();
        expect(store().isFunded).toBe(false);

        // Back on mainnet before testnet's read finished.
        const forM2 = deferred<BalancesResponse>();
        mockFetchBalances.mockReturnValueOnce(forM2.promise);
        const fetchM2 = fetchFor(mockParamsPubnet);
        await flush();

        expect(store().fetchedNetwork).toBe(NETWORKS.TESTNET);
        expect(store().loadedKey).toBeNull();

        pricesT.resolve(true);
        await fetchT;
        expect(store().loadedKey).toBeNull();

        forM2.resolve({ balances: mockBalances, isFunded: true } as never);
        await fetchM2;
        expect(store()).toMatchObject({ loadedKey: KEY_A, isFunded: true });
      });
    });
  });

  describe("account.funded hook point", () => {
    const mockReport = reportActiveAccountBalances as jest.Mock;

    it("reports the priced balances, the raw isFunded and the hidden tokens after a fetch", async () => {
      // A new account snapshot, so the duck applies the stored hidden list.
      act(() => {
        useBalancesStore.setState({
          fetchedPublicKey: null,
          fetchedNetwork: null,
          hiddenTokenIds: [],
        });
      });
      mockFetchBalances.mockResolvedValueOnce({
        balances: mockBalances,
        isFunded: true,
      });
      mockGetItem.mockImplementation((key: STORAGE_KEYS) =>
        Promise.resolve(
          key === STORAGE_KEYS.HIDDEN_TOKEN_LIST
            ? JSON.stringify({
                [mockParamsPubnet.publicKey]: {
                  [NETWORKS.PUBLIC]: ["SPAM:GISSUER"],
                },
              })
            : null,
        ),
      );
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore({
          prices: mockPrices,
          fetchPricesForBalances: jest.fn().mockResolvedValue(true),
        }),
      );

      const { result } = renderHook(() => useBalancesStore());
      await act(async () => {
        await result.current.fetchAccountBalances(mockParamsPubnet);
      });

      expect(result.current.hiddenTokenIds).toEqual(["SPAM:GISSUER"]);
      expect(mockReport).toHaveBeenCalledTimes(1);
      expect(mockReport).toHaveBeenCalledWith({
        publicKey: mockParamsPubnet.publicKey,
        network: NETWORKS.PUBLIC,
        isFunded: true,
        pricedBalances: result.current.pricedBalances,
        hiddenTokenIds: result.current.hiddenTokenIds,
        pricesOk: true,
      });
      expect(
        mockReport.mock.calls[0][0].pricedBalances.XLM.fiatTotal.toString(),
      ).toBe("50.25");
    });

    it("reports the Horizon and Soroban errors of the response", async () => {
      const balancesError = { horizon: null, soroban: { message: "rpc" } };
      mockFetchBalances.mockResolvedValueOnce({
        balances: mockBalances,
        isFunded: true,
        error: balancesError,
      });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore({
          prices: mockPrices,
          fetchPricesForBalances: jest.fn().mockResolvedValue(true),
        }),
      );

      const { result } = renderHook(() => useBalancesStore());
      await act(async () => {
        await result.current.fetchAccountBalances(mockParamsPubnet);
      });

      expect(mockReport).toHaveBeenCalledWith(
        expect.objectContaining({ balancesError }),
      );
    });

    it("reports pricesOk: false when the price fetch failed", async () => {
      mockFetchBalances.mockResolvedValueOnce({
        balances: mockBalances,
        isFunded: true,
      });
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore({
          prices: mockPrices,
          error: "Failed to fetch token prices",
          fetchPricesForBalances: jest.fn().mockResolvedValue(false),
        }),
      );

      const { result } = renderHook(() => useBalancesStore());
      await act(async () => {
        await result.current.fetchAccountBalances(mockParamsPubnet);
      });

      expect(mockReport).toHaveBeenCalledWith(
        expect.objectContaining({ pricesOk: false }),
      );
    });

    it("does not report when the balance fetch failed", async () => {
      mockFetchBalances.mockRejectedValueOnce(new Error("boom"));
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore(),
      );

      const { result } = renderHook(() => useBalancesStore());
      await act(async () => {
        await result.current.fetchAccountBalances(mockParamsPubnet);
      });

      expect(mockReport).not.toHaveBeenCalled();
    });
  });

  describe("extractScanResultsFromBalances (via fetchAccountBalances)", () => {
    const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

    // Stellar classic asset codes are case-sensitive alphanumeric, so a
    // lowercase code is legal and can contain "lp" as a substring (e.g.
    // "help") without being a liquidity pool.
    const helpBalance: ClassicBalance = {
      token: {
        code: "help",
        issuer: { key: ISSUER },
        type: "credit_alphanum4" as TokenTypeWithCustomToken,
      },
      total: new BigNumber("10"),
      available: new BigNumber("10"),
      limit: new BigNumber("1000"),
      buyingLiabilities: "0",
      sellingLiabilities: "0",
      blockaidData: benignTokenScan,
    };

    const lpBalance = {
      total: new BigNumber("1"),
      limit: new BigNumber("1"),
      liquidityPoolId:
        "4ac86c65b9f7b175ae0493da0d36cc5bc88b72677ca69fce8fe374233983d8e7",
      reserves: [],
    } as unknown as BalanceMap[string];

    beforeEach(() => {
      (usePricesStore.getState as jest.Mock).mockReturnValue(
        createMockPricesStore(),
      );
      mockFetchBalances.mockResolvedValue({
        balances: {
          XLM: mockNativeBalance,
          [`help:${ISSUER}`]: helpBalance,
          "4ac86c65b9f7b175ae0493da0d36cc5bc88b72677ca69fce8fe374233983d8e7:lp":
            lpBalance,
        } as BalanceMap,
      });
    });

    it("keeps scan results for a classic asset whose lowercase code contains 'lp'", async () => {
      const { result } = renderHook(() => useBalancesStore());
      await act(async () => {
        await result.current.fetchAccountBalances(mockParamsPubnet);
      });
      expect(result.current.scanResults[`help-${ISSUER}`]).toBeDefined();
    });

    it("skips liquidity-pool balances and the native balance", async () => {
      const { result } = renderHook(() => useBalancesStore());
      await act(async () => {
        await result.current.fetchAccountBalances(mockParamsPubnet);
      });
      const keys = Object.keys(result.current.scanResults);
      expect(keys.some((k) => k.startsWith("4ac86c65"))).toBe(false);
      expect(keys).not.toContain("XLM");
    });
  });
});
