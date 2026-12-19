import { poolPosition } from "__tests__/support/positionFixtures";
import { BigNumber } from "bignumber.js";
import { NETWORKS } from "config/constants";
import {
  ClassicBalance,
  NativeBalance,
  SorobanBalance,
  TokenPricesMap,
  TokenTypeWithCustomToken,
} from "config/types";
import {
  ACCOUNTS_FIAT_TOTALS_BATCH_SIZE,
  ACCOUNTS_FIAT_TOTALS_TTL_MS,
  useAccountsFiatTotalsStore,
} from "ducks/accountsFiatTotals";
import { usePricesStore } from "ducks/prices";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { HomeTotal } from "helpers/homeTotal";
import { fetchBalances } from "services/backend";
import { getBlendPositionsForAccounts } from "services/blend";

jest.mock("services/backend", () => ({
  fetchBalances: jest.fn(),
}));

jest.mock("ducks/prices", () => ({
  usePricesStore: {
    getState: jest.fn(),
  },
}));

jest.mock("services/blend", () => ({
  getBlendPositionsForAccounts: jest.fn(),
}));

jest.mock("ducks/remoteConfig", () => ({
  useRemoteConfigStore: {
    getState: jest.fn(),
  },
}));

describe("accountsFiatTotals duck", () => {
  const mockFetchBalances = fetchBalances as jest.MockedFunction<
    typeof fetchBalances
  >;
  const mockGetPricesState = usePricesStore.getState as jest.MockedFunction<
    typeof usePricesStore.getState
  >;

  const PK_1 = "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM";
  const PK_2 = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
  const USDC_ISSUER =
    "GBDEVU63Y6NTHJQQZIKVTC23NWLQVP3WJ2RI2OTSJTNYOIGICST5TVOM";

  const nativeBalance: NativeBalance = {
    token: { code: "XLM", type: "native" as const },
    total: new BigNumber("100"),
    available: new BigNumber("100"),
    minimumBalance: new BigNumber("1"),
    buyingLiabilities: "0",
    sellingLiabilities: "0",
  };

  const usdcBalance: ClassicBalance = {
    token: {
      code: "USDC",
      issuer: { key: USDC_ISSUER },
      type: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
    },
    total: new BigNumber("200"),
    available: new BigNumber("200"),
    limit: new BigNumber("1000"),
    buyingLiabilities: "0",
    sellingLiabilities: "0",
  };

  const mockBalanceMap = {
    XLM: nativeBalance,
    [`USDC:${USDC_ISSUER}`]: usdcBalance,
  };

  const mockPrices: TokenPricesMap = {
    XLM: {
      currentPrice: new BigNumber("0.5"),
      percentagePriceChange24h: new BigNumber("0.02"),
    },
    [`USDC:${USDC_ISSUER}`]: {
      currentPrice: new BigNumber("1"),
      percentagePriceChange24h: new BigNumber("-0.01"),
    },
  };

  const mockGetRemoteConfig = useRemoteConfigStore.getState as jest.Mock;
  const mockGetPositions = getBlendPositionsForAccounts as jest.Mock;
  // $642.22 of positions, as the endpoint's mapped shape.
  const positionsWorth642 = [
    poolPosition({ netUsd: 642.22, suppliedUsd: 642.22 }),
  ];

  const mockFetchPricesForTokenIds = jest.fn();

  const mockPricesState = (prices: TokenPricesMap = mockPrices) => {
    mockGetPricesState.mockReturnValue({
      fetchPricesForTokenIds: mockFetchPricesForTokenIds,
      pricesByNetwork: { [NETWORKS.PUBLIC]: prices },
    } as unknown as ReturnType<typeof usePricesStore.getState>);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    useAccountsFiatTotalsStore.setState({
      fiatTotals: {},
      isLoading: false,
      lastUpdatedAt: null,
      lastNetwork: null,
    });
    mockGetRemoteConfig.mockReturnValue({
      isInitialized: true,
      positions_enabled: true,
    });
    mockGetPositions.mockImplementation(
      ({ publicKeys }: { publicKeys: string[] }) =>
        Promise.resolve(Object.fromEntries(publicKeys.map((key) => [key, []]))),
    );
    mockFetchPricesForTokenIds.mockResolvedValue(true);
    mockPricesState();
    mockFetchBalances.mockResolvedValue({
      balances: mockBalanceMap,
      isFunded: true,
      subentryCount: 1,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("computes fiat totals for each account on mainnet", async () => {
    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1, PK_2],
      network: NETWORKS.PUBLIC,
    });

    const { fiatTotals, isLoading, lastUpdatedAt, lastNetwork } =
      useAccountsFiatTotalsStore.getState();

    // 100 XLM * $0.5 + 200 USDC * $1 = $250
    expect(fiatTotals[PK_1]?.label).toBe("$250.00");
    expect(fiatTotals[PK_2]?.label).toBe("$250.00");
    expect(isLoading).toBe(false);
    expect(lastUpdatedAt).not.toBeNull();
    expect(lastNetwork).toBe(NETWORKS.PUBLIC);
    expect(mockFetchBalances).toHaveBeenCalledWith({
      publicKey: PK_1,
      network: NETWORKS.PUBLIC,
      shouldSkipScan: true,
    });
  });

  it("scales SEP-41 raw totals by decimals", async () => {
    const solvBtcContract =
      "CBIJBDNZNF4X35BJ4FFZWCDBSCKOP5NB4PLG4SNENRMLAPYG4P5FM6VN";
    // Raw i128 total: 227 at 8 decimals is 0.00000227 SolvBTC (~$0.19).
    const solvBtcBalance: SorobanBalance = {
      token: { code: "SolvBTC", issuer: { key: solvBtcContract } },
      contractId: solvBtcContract,
      name: "Solv BTC",
      symbol: "SolvBTC",
      decimals: 8,
      total: new BigNumber("227"),
      available: new BigNumber("227"),
    };
    mockFetchBalances.mockResolvedValue({
      balances: {
        ...mockBalanceMap,
        [`SolvBTC:${solvBtcContract}`]: solvBtcBalance,
      },
      isFunded: true,
      subentryCount: 1,
    });
    mockPricesState({
      ...mockPrices,
      [`SolvBTC:${solvBtcContract}`]: {
        currentPrice: new BigNumber("81597.03"),
        percentagePriceChange24h: null,
      },
    });

    await useAccountsFiatTotalsStore.getState().fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });

    // $250 classic + ~$0.19 SolvBTC
    expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]?.label).toBe(
      "$250.19",
    );
  });

  it("counts unpriced tokens as zero", async () => {
    mockPricesState({
      XLM: {
        currentPrice: new BigNumber("0.5"),
        percentagePriceChange24h: null,
      },
    });

    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });

    // Only XLM priced: 100 * $0.5
    expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]?.label).toBe(
      "$50.00",
    );
  });

  it("returns zero for unfunded accounts (empty balances)", async () => {
    mockFetchBalances.mockResolvedValue({
      balances: undefined,
      isFunded: false,
      subentryCount: 0,
    });

    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });

    expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]?.label).toBe(
      "$0.00",
    );
  });

  it("isolates per-account fetch failures behind the placeholder", async () => {
    mockFetchBalances.mockImplementation(({ publicKey }) =>
      publicKey === PK_2
        ? Promise.reject(new Error("network error"))
        : Promise.resolve({
            balances: mockBalanceMap,
            isFunded: true,
            subentryCount: 1,
          }),
    );

    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1, PK_2],
      network: NETWORKS.PUBLIC,
    });

    const { fiatTotals, isLoading } = useAccountsFiatTotalsStore.getState();
    expect(fiatTotals[PK_1]?.label).toBe("$250.00");
    // A zero here would claim the account is empty when its balances are
    // simply unknown; hasError keeps it eligible for the next retry.
    expect(fiatTotals[PK_2]).toEqual({ label: "--", hasError: true });
    expect(isLoading).toBe(false);
  });

  it("does not fetch on non-mainnet networks and clears totals", async () => {
    useAccountsFiatTotalsStore.setState({
      fiatTotals: { [PK_1]: { label: "$250.00", hasError: false } },
      lastUpdatedAt: Date.now(),
      lastNetwork: NETWORKS.PUBLIC,
    });

    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.TESTNET,
    });

    expect(mockFetchBalances).not.toHaveBeenCalled();
    // No feed here, so every account's total is a known zero rather than a
    // missing entry the row would have to interpret — and never "--", which
    // would imply a reading was attempted and failed.
    expect(useAccountsFiatTotalsStore.getState().fiatTotals).toEqual({
      [PK_1]: { label: "$0.00", hasError: false },
    });
  });

  it("skips refetch within the TTL when all accounts are cached", async () => {
    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });
    expect(mockFetchBalances).toHaveBeenCalledTimes(1);

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });
    expect(mockFetchBalances).toHaveBeenCalledTimes(1);
  });

  it("refetches after the TTL expires", async () => {
    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });
    expect(mockFetchBalances).toHaveBeenCalledTimes(1);

    useAccountsFiatTotalsStore.setState({
      lastUpdatedAt: Date.now() - ACCOUNTS_FIAT_TOTALS_TTL_MS - 1,
    });

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });
    expect(mockFetchBalances).toHaveBeenCalledTimes(2);
  });

  it("refetches within the TTL when new accounts are missing from the cache", async () => {
    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });
    expect(mockFetchBalances).toHaveBeenCalledTimes(1);

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1, PK_2],
      network: NETWORKS.PUBLIC,
    });
    expect(mockFetchBalances).toHaveBeenCalledTimes(3);
  });

  it("bypasses the TTL with forceRefresh", async () => {
    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });
    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
      forceRefresh: true,
    });

    expect(mockFetchBalances).toHaveBeenCalledTimes(2);
  });

  it("fetches accounts in sequential batches, refreshing each quote once per cycle", async () => {
    const publicKeys = Array.from(
      { length: ACCOUNTS_FIAT_TOTALS_BATCH_SIZE + 1 },
      (_, i) => `${PK_1.slice(0, -2)}${String(i).padStart(2, "0")}`,
    );

    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys,
      network: NETWORKS.PUBLIC,
    });

    expect(mockFetchBalances).toHaveBeenCalledTimes(publicKeys.length);
    // A stale (never-fetched) cycle force-refreshes quotes, and tokens shared
    // across batches are only refreshed once — the second batch holds the
    // same two tokens, so no second price request goes out.
    expect(mockFetchPricesForTokenIds).toHaveBeenCalledTimes(1);
    expect(mockFetchPricesForTokenIds).toHaveBeenCalledWith({
      tokens: ["XLM", `USDC:${USDC_ISSUER}`],
      network: NETWORKS.PUBLIC,
      forceRefresh: true,
    });

    const { fiatTotals } = useAccountsFiatTotalsStore.getState();
    publicKeys.forEach((publicKey) => {
      expect(fiatTotals[publicKey]?.label).toBe("$250.00");
    });
  });

  it("reuses cached quotes on within-TTL cycles for newly added accounts", async () => {
    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });

    // Fresh cache, new account — the cycle runs but doesn't force quotes.
    await fetchAccountsFiatTotals({
      publicKeys: [PK_1, PK_2],
      network: NETWORKS.PUBLIC,
    });

    expect(mockFetchPricesForTokenIds).toHaveBeenLastCalledWith(
      expect.objectContaining({ forceRefresh: false }),
    );
  });

  it("force-refreshes cached quotes on forced and TTL-expired cycles", async () => {
    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
      forceRefresh: true,
    });

    expect(mockFetchPricesForTokenIds).toHaveBeenCalledTimes(2);
    expect(mockFetchPricesForTokenIds).toHaveBeenLastCalledWith(
      expect.objectContaining({ forceRefresh: true }),
    );
  });

  it("ignores concurrent unforced calls while a fetch is in flight", async () => {
    let resolveBalances!: (value: {
      balances: typeof mockBalanceMap;
      isFunded: boolean;
      subentryCount: number;
    }) => void;
    mockFetchBalances.mockReturnValue(
      new Promise((resolve) => {
        resolveBalances = resolve;
      }),
    );

    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    const firstCall = fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });
    const secondCall = fetchAccountsFiatTotals({
      publicKeys: [PK_1, PK_2],
      network: NETWORKS.PUBLIC,
    });

    resolveBalances({
      balances: mockBalanceMap,
      isFunded: true,
      subentryCount: 1,
    });
    await Promise.all([firstCall, secondCall]);

    expect(mockFetchBalances).toHaveBeenCalledTimes(1);
  });

  it("lets a forced call supersede an in-flight cycle", async () => {
    let resolveBalances!: (value: {
      balances: typeof mockBalanceMap;
      isFunded: boolean;
      subentryCount: number;
    }) => void;
    mockFetchBalances.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveBalances = resolve;
      }),
    );
    mockFetchBalances.mockResolvedValue({
      balances: mockBalanceMap,
      isFunded: true,
      subentryCount: 1,
    });

    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    const slowCycle = fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });
    const forcedCycle = fetchAccountsFiatTotals({
      publicKeys: [PK_1, PK_2],
      network: NETWORKS.PUBLIC,
      forceRefresh: true,
    });

    resolveBalances({
      balances: mockBalanceMap,
      isFunded: true,
      subentryCount: 1,
    });
    await Promise.all([slowCycle, forcedCycle]);

    // The forced cycle fetched both accounts; the superseded cycle's PK_1
    // result was discarded at its checkpoint, not written over forced data.
    expect(mockFetchBalances).toHaveBeenCalledTimes(3);
    const { fiatTotals, isLoading, lastUpdatedAt } =
      useAccountsFiatTotalsStore.getState();
    expect(fiatTotals[PK_1]?.label).toBe("$250.00");
    expect(fiatTotals[PK_2]?.label).toBe("$250.00");
    expect(isLoading).toBe(false);
    expect(lastUpdatedAt).not.toBeNull();
  });

  it("aborts an in-flight mainnet fetch when the network switches", async () => {
    const publicKeys = Array.from(
      { length: ACCOUNTS_FIAT_TOTALS_BATCH_SIZE + 1 },
      (_, i) => `${PK_1.slice(0, -2)}${String(i).padStart(2, "0")}`,
    );

    const pendingResolvers: Array<
      (value: {
        balances: typeof mockBalanceMap;
        isFunded: boolean;
        subentryCount: number;
      }) => void
    > = [];
    mockFetchBalances.mockImplementation(
      () =>
        new Promise((resolve) => {
          pendingResolvers.push(resolve);
        }),
    );

    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    const mainnetFetch = fetchAccountsFiatTotals({
      publicKeys,
      network: NETWORKS.PUBLIC,
    });

    // Switch to testnet while the first mainnet batch is still in flight
    await fetchAccountsFiatTotals({
      publicKeys,
      network: NETWORKS.TESTNET,
    });

    pendingResolvers.forEach((resolve) =>
      resolve({ balances: mockBalanceMap, isFunded: true, subentryCount: 1 }),
    );
    await mainnetFetch;

    const { fiatTotals, lastNetwork } = useAccountsFiatTotalsStore.getState();
    // Every entry is the testnet zero the switch wrote — none of the aborted
    // cycle's mainnet totals leaked through.
    expect(Object.values(fiatTotals)).toEqual(
      publicKeys.map(() => ({ label: "$0.00", hasError: false })),
    );
    expect(lastNetwork).toBe(NETWORKS.TESTNET);
    // Second mainnet batch never starts after the abort
    expect(mockFetchBalances).toHaveBeenCalledTimes(
      ACCOUNTS_FIAT_TOTALS_BATCH_SIZE,
    );
  });

  it("retries failed totals on the next fetch within the TTL", async () => {
    mockFetchBalances.mockRejectedValueOnce(new Error("offline"));

    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });
    expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]).toEqual({
      label: "--",
      hasError: true,
    });

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });

    expect(mockFetchBalances).toHaveBeenCalledTimes(2);
    expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]?.label).toBe(
      "$250.00",
    );
  });

  describe("syncAccountFiatTotal", () => {
    const totalOf = (
      look: HomeTotal["look"],
      amount: string | null,
      reasons: HomeTotal["reasons"] = [],
    ): HomeTotal => ({
      look,
      totalUsd: amount === null ? null : new BigNumber(amount),
      reasons,
    });

    const sync = (total: HomeTotal, network = NETWORKS.PUBLIC) =>
      useAccountsFiatTotalsStore
        .getState()
        .syncAccountFiatTotal({ publicKey: PK_1, network, total });

    it("seeds an unfetched account's total without touching the TTL", () => {
      sync(totalOf("complete", "1437.32"));

      const { fiatTotals, lastUpdatedAt } =
        useAccountsFiatTotalsStore.getState();
      expect(fiatTotals[PK_1]).toEqual({
        label: "$1,437.32",
        hasError: false,
      });
      expect(lastUpdatedAt).toBeNull();
    });

    it("updates the total without invalidating the cache", () => {
      const now = Date.now();
      useAccountsFiatTotalsStore.setState({
        fiatTotals: {
          [PK_1]: { label: "$100.00", hasError: false },
          [PK_2]: { label: "$7.00", hasError: false },
        },
        lastUpdatedAt: now,
        lastNetwork: NETWORKS.PUBLIC,
      });

      sync(totalOf("complete", "250"));

      const { fiatTotals, lastUpdatedAt } =
        useAccountsFiatTotalsStore.getState();
      expect(fiatTotals[PK_1]?.label).toBe("$250.00");
      expect(fiatTotals[PK_2]?.label).toBe("$7.00");
      // Value changes are mostly price drift, so invalidating here would
      // refetch every account per balances poll.
      expect(lastUpdatedAt).toBe(now);
    });

    it("writes nothing while the total is loading", () => {
      sync(totalOf("loading", null));

      expect(
        useAccountsFiatTotalsStore.getState().fiatTotals[PK_1],
      ).toBeUndefined();
    });

    it("writes nothing while a partialLoading total has no figure", () => {
      sync(totalOf("partialLoading", null, ["tokens_loading"]));

      expect(
        useAccountsFiatTotalsStore.getState().fiatTotals[PK_1],
      ).toBeUndefined();
    });

    it("writes a partialLoading figure when the row has none", () => {
      sync(totalOf("partialLoading", "795.10", ["positions_loading"]));

      expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]).toEqual({
        label: "$795.10",
        hasError: false,
      });
    });

    it("keeps the row's total while an account switch clears the balances", () => {
      // Settled total: tokens $7.61 + positions $7.05.
      sync(totalOf("complete", "14.66"));

      // The switch clears the balances while the account is still active, so
      // the total is the positions alone, with the tokens loading.
      sync(totalOf("partialLoading", "7.05", ["tokens_loading"]));

      expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]).toEqual({
        label: "$14.66",
        hasError: false,
      });
    });

    it("keeps the row's total while positions update after a deposit", () => {
      sync(totalOf("complete", "14.66"));

      sync(totalOf("partialLoading", "24.66", ["positions_updating"]));

      expect(
        useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]?.label,
      ).toBe("$14.66");

      sync(totalOf("complete", "24.66"));

      expect(
        useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]?.label,
      ).toBe("$24.66");
    });

    it("writes an unknown total as the placeholder, flagged for a retry", () => {
      sync(totalOf("unknown", null, ["tokens_failed"]));

      expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]).toEqual({
        label: "--",
        hasError: true,
      });
    });

    it("flags a partial total whose read failed", () => {
      sync(totalOf("partial", "795.10", ["positions_failed"]));

      expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]).toEqual({
        label: "$795.10",
        hasError: true,
      });
    });

    it("does not set again when the entry is unchanged", () => {
      useAccountsFiatTotalsStore.setState({
        fiatTotals: { [PK_1]: { label: "$250.00", hasError: false } },
      });
      const before = useAccountsFiatTotalsStore.getState().fiatTotals;

      sync(totalOf("complete", "250"));

      expect(useAccountsFiatTotalsStore.getState().fiatTotals).toBe(before);
    });

    it("ignores non-mainnet networks", () => {
      sync(totalOf("complete", "250"), NETWORKS.TESTNET);

      expect(
        useAccountsFiatTotalsStore.getState().fiatTotals[PK_1],
      ).toBeUndefined();
    });
  });

  describe("positions in the batch", () => {
    const keysOf = (count: number) =>
      Array.from(
        { length: count },
        (_, i) => `${PK_1.slice(0, -2)}${String(i).padStart(2, "0")}`,
      );

    it("makes one positions request per batch of accounts", async () => {
      const publicKeys = keysOf(ACCOUNTS_FIAT_TOTALS_BATCH_SIZE + 1);

      await useAccountsFiatTotalsStore
        .getState()
        .fetchAccountsFiatTotals({ publicKeys, network: NETWORKS.PUBLIC });

      expect(mockGetPositions).toHaveBeenCalledTimes(2);
      expect(mockGetPositions.mock.calls[0][0].publicKeys).toEqual(
        publicKeys.slice(0, ACCOUNTS_FIAT_TOTALS_BATCH_SIZE),
      );
      expect(mockGetPositions.mock.calls[1][0].publicKeys).toEqual(
        publicKeys.slice(ACCOUNTS_FIAT_TOTALS_BATCH_SIZE),
      );
    });

    it("adds an account's positions to its tokens", async () => {
      mockGetPositions.mockResolvedValue({ [PK_1]: positionsWorth642 });
      mockFetchBalances.mockResolvedValue({
        balances: { XLM: nativeBalance, [`USDC:${USDC_ISSUER}`]: usdcBalance },
        isFunded: true,
        subentryCount: 1,
      });
      // $250.00 of tokens + $642.22 of positions.
      await useAccountsFiatTotalsStore.getState().fetchAccountsFiatTotals({
        publicKeys: [PK_1],
        network: NETWORKS.PUBLIC,
      });

      expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]).toEqual({
        label: "$892.22",
        hasError: false,
      });
    });

    it("limits a failed positions request to its own batch", async () => {
      const publicKeys = keysOf(ACCOUNTS_FIAT_TOTALS_BATCH_SIZE + 1);
      mockGetPositions
        .mockResolvedValueOnce(
          Object.fromEntries(
            publicKeys
              .slice(0, ACCOUNTS_FIAT_TOTALS_BATCH_SIZE)
              .map((key) => [key, positionsWorth642]),
          ),
        )
        .mockRejectedValueOnce(new Error("offline"));

      await useAccountsFiatTotalsStore
        .getState()
        .fetchAccountsFiatTotals({ publicKeys, network: NETWORKS.PUBLIC });

      const { fiatTotals } = useAccountsFiatTotalsStore.getState();
      expect(fiatTotals[publicKeys[0]]).toEqual({
        label: "$892.22",
        hasError: false,
      });
      // The tokens figure, plain, flagged so the next trigger retries it.
      expect(fiatTotals[publicKeys[ACCOUNTS_FIAT_TOTALS_BATCH_SIZE]]).toEqual({
        label: "$250.00",
        hasError: true,
      });
    });

    it("shows the placeholder when the balances failed and there are no positions", async () => {
      mockFetchBalances.mockRejectedValue(new Error("offline"));

      await useAccountsFiatTotalsStore.getState().fetchAccountsFiatTotals({
        publicKeys: [PK_1],
        network: NETWORKS.PUBLIC,
      });

      expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]).toEqual({
        label: "--",
        hasError: true,
      });
    });

    it("shows the positions alone when the balances failed", async () => {
      mockFetchBalances.mockRejectedValue(new Error("offline"));
      mockGetPositions.mockResolvedValue({ [PK_1]: positionsWorth642 });

      await useAccountsFiatTotalsStore.getState().fetchAccountsFiatTotals({
        publicKeys: [PK_1],
        network: NETWORKS.PUBLIC,
      });

      expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]).toEqual({
        label: "$642.22",
        hasError: true,
      });
    });

    it("makes no positions request when positions are off", async () => {
      mockGetRemoteConfig.mockReturnValue({
        isInitialized: true,
        positions_enabled: false,
      });

      await useAccountsFiatTotalsStore.getState().fetchAccountsFiatTotals({
        publicKeys: [PK_1],
        network: NETWORKS.PUBLIC,
      });

      expect(mockGetPositions).not.toHaveBeenCalled();
      expect(useAccountsFiatTotalsStore.getState().fiatTotals[PK_1]).toEqual({
        label: "$250.00",
        hasError: false,
      });
    });

    it("makes the request while the flags are still loading", async () => {
      mockGetRemoteConfig.mockReturnValue({
        isInitialized: false,
        positions_enabled: false,
      });

      await useAccountsFiatTotalsStore.getState().fetchAccountsFiatTotals({
        publicKeys: [PK_1],
        network: NETWORKS.PUBLIC,
      });

      expect(mockGetPositions).toHaveBeenCalledTimes(1);
    });

    it("never sends the excluded account's key", async () => {
      await useAccountsFiatTotalsStore.getState().fetchAccountsFiatTotals({
        publicKeys: [PK_1, PK_2],
        network: NETWORKS.PUBLIC,
        excludePublicKey: PK_1,
      });

      expect(mockGetPositions).toHaveBeenCalledTimes(1);
      expect(mockGetPositions.mock.calls[0][0].publicKeys).toEqual([PK_2]);
    });

    it("makes no request of any kind on testnet", async () => {
      await useAccountsFiatTotalsStore.getState().fetchAccountsFiatTotals({
        publicKeys: [PK_1],
        network: NETWORKS.TESTNET,
      });

      expect(mockGetPositions).not.toHaveBeenCalled();
      expect(mockFetchBalances).not.toHaveBeenCalled();
    });
  });

  it("skips the excluded account's fetch but still prices the rest", async () => {
    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1, PK_2],
      network: NETWORKS.PUBLIC,
      excludePublicKey: PK_1,
    });

    expect(mockFetchBalances).toHaveBeenCalledTimes(1);
    expect(mockFetchBalances).toHaveBeenCalledWith(
      expect.objectContaining({ publicKey: PK_2 }),
    );

    const { fiatTotals, lastUpdatedAt } = useAccountsFiatTotalsStore.getState();
    expect(fiatTotals[PK_2]?.label).toBe("$250.00");
    // The excluded (active) account is the sync's responsibility.
    expect(fiatTotals[PK_1]).toBeUndefined();
    expect(lastUpdatedAt).not.toBeNull();
  });

  it("treats the cache as complete without the excluded account", async () => {
    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1, PK_2],
      network: NETWORKS.PUBLIC,
      excludePublicKey: PK_1,
    });
    expect(mockFetchBalances).toHaveBeenCalledTimes(1);

    // Within the TTL and every non-excluded account cached — no refetch,
    // even though the excluded account has no entry.
    await fetchAccountsFiatTotals({
      publicKeys: [PK_1, PK_2],
      network: NETWORKS.PUBLIC,
      excludePublicKey: PK_1,
    });
    expect(mockFetchBalances).toHaveBeenCalledTimes(1);
  });

  it("skips the freshness stamp when a price fetch fails mid-cycle", async () => {
    mockFetchPricesForTokenIds.mockResolvedValue(false);

    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });

    // Totals may be computed from missing quotes — the TTL must not protect
    // them, so the next trigger refetches.
    const { lastUpdatedAt, isLoading } = useAccountsFiatTotalsStore.getState();
    expect(lastUpdatedAt).toBeNull();
    expect(isLoading).toBe(false);

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });
    expect(mockFetchBalances).toHaveBeenCalledTimes(2);
  });

  it("resets totals and aborts the in-flight cycle on resetAccountsFiatTotals", async () => {
    let resolveBalances!: (value: {
      balances: typeof mockBalanceMap;
      isFunded: boolean;
      subentryCount: number;
    }) => void;
    mockFetchBalances.mockReturnValue(
      new Promise((resolve) => {
        resolveBalances = resolve;
      }),
    );

    const { fetchAccountsFiatTotals, resetAccountsFiatTotals } =
      useAccountsFiatTotalsStore.getState();

    const inFlight = fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });

    // Wipe while the cycle is still fetching (e.g. logout mid-flight).
    resetAccountsFiatTotals();

    resolveBalances({
      balances: mockBalanceMap,
      isFunded: true,
      subentryCount: 1,
    });
    await inFlight;

    // The aborted cycle must not write pre-wipe totals back or re-stamp
    // the cache fresh after the reset.
    const { fiatTotals, lastUpdatedAt, isLoading, lastNetwork } =
      useAccountsFiatTotalsStore.getState();
    expect(fiatTotals).toEqual({});
    expect(lastUpdatedAt).toBeNull();
    expect(isLoading).toBe(false);
    expect(lastNetwork).toBeNull();
  });

  it("clears totals from another network before fetching", async () => {
    useAccountsFiatTotalsStore.setState({
      fiatTotals: { STALE_KEY: { label: "$999.00", hasError: false } },
      lastUpdatedAt: Date.now(),
      lastNetwork: NETWORKS.TESTNET,
    });

    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1],
      network: NETWORKS.PUBLIC,
    });

    const { fiatTotals } = useAccountsFiatTotalsStore.getState();
    expect(fiatTotals.STALE_KEY).toBeUndefined();
    expect(fiatTotals[PK_1]?.label).toBe("$250.00");
  });

  it("preserves the excluded account's synced total through the network clear", async () => {
    // First launch: the sync has already written the active account's total
    // (current network) but the store has never fetched (lastNetwork null),
    // so the cycle takes the different-network clear path. The active entry
    // must survive — this cycle won't refetch it.
    useAccountsFiatTotalsStore.setState({
      fiatTotals: { [PK_1]: { label: "$44.00", hasError: false } },
      lastNetwork: null,
    });

    const { fetchAccountsFiatTotals } = useAccountsFiatTotalsStore.getState();

    await fetchAccountsFiatTotals({
      publicKeys: [PK_1, PK_2],
      network: NETWORKS.PUBLIC,
      excludePublicKey: PK_1,
    });

    const { fiatTotals } = useAccountsFiatTotalsStore.getState();
    expect(fiatTotals[PK_1]?.label).toBe("$44.00");
    expect(fiatTotals[PK_2]?.label).toBe("$250.00");
    expect(mockFetchBalances).toHaveBeenCalledTimes(1);
  });
});
