import { act, renderHook } from "@testing-library/react-native";
import {
  catalogPool,
  earnOffer,
  earnOption,
} from "__tests__/support/positionFixtures";
import {
  setEarnOptions,
  setPoolsCatalog,
} from "__tests__/support/positionsStore";
import BigNumber from "bignumber.js";
import {
  buildEarnTokenRows,
  useEarnTokens,
} from "components/screens/EarnScreen/hooks/useEarnTokens";
import { BLEND_FIXED_POOL_IDS } from "config/blend";
import {
  NETWORKS,
  PUBLIC_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
} from "config/constants";
import { useEarnStore } from "ducks/earn";
import { usePositionsStore } from "ducks/positions";
import { getBlendEarnOptions, getBlendPools } from "services/blend";

// The picker counts as focused for as long as it is mounted.
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useFocusEffect: (effect: () => void | (() => void)) =>
    // eslint-disable-next-line global-require, @typescript-eslint/no-var-requires
    require("react").useEffect(effect, [effect]),
}));

jest.mock("services/blend");

let mockNetwork: string = NETWORKS.PUBLIC;
jest.mock("ducks/auth", () => ({
  useAuthenticationStore: (
    selector?: (state: { network: string }) => unknown,
  ) => {
    const state = { network: mockNetwork };
    return selector ? selector(state) : state;
  },
}));

// One object each, as the real stores keep them: a new one per render would
// re-run every effect that depends on it.
const mockPricedBalances = {};
jest.mock("ducks/balances", () => ({
  useBalancesStore: () => ({ pricedBalances: mockPricedBalances }),
}));

const mockActiveAccount = {
  account: { publicKey: "GTESTPUBLICKEY", subentryCount: 0 },
};
jest.mock("hooks/useGetActiveAccount", () => ({
  __esModule: true,
  default: () => mockActiveAccount,
}));

const mockGetBlendPools = jest.mocked(getBlendPools);
const mockGetBlendEarnOptions = jest.mocked(getBlendEarnOptions);

const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
const USDC_SAC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";

describe("buildEarnTokenRows", () => {
  const networkDetails = PUBLIC_NETWORK_DETAILS;

  const option = (overrides = {}) => ({
    assetId: USDC_SAC,
    symbol: "USDC",
    name: null,
    decimals: 7,
    pools: [
      {
        id: POOL_ID,
        name: "Fixed",
        supplyApy: 0.05,
        emissionsSupplyApr: null,
        suppliedUsd: 0,
      },
    ],
    ...overrides,
  });

  const offer = (overrides = {}) => ({
    id: POOL_ID,
    name: "Fixed",
    supplyApy: 0.05,
    emissionsSupplyApr: null,
    suppliedUsd: 0,
    ...overrides,
  });

  const rateOf = (pool: object) =>
    buildEarnTokenRows({
      options: [option({ pools: [pool] })],
      poolId: POOL_ID,
      balances: {} as never,
      networkDetails,
      findBalance: () => undefined,
    }).supported[0].apy;

  it("rates a token on supply interest alone, leaving emissions out", () => {
    expect(rateOf(offer({ emissionsSupplyApr: 0.02 }))).toBe(0.05);
  });

  it("keeps the rate unknown when the supply rate is unavailable", () => {
    // No fresh oracle price means the rate is unknown, not zero.
    expect(
      rateOf(offer({ supplyApy: null, emissionsSupplyApr: 0.02 })),
    ).toBeNull();
  });

  it("puts a held asset in held and a zero-balance asset in supported", () => {
    const balances = {
      "USDC:GISSUER": {
        total: new BigNumber("50"),
        token: { code: "USDC", issuer: { key: "GISSUER" } },
      },
    } as never;

    const { held, supported } = buildEarnTokenRows({
      options: [option()],
      poolId: POOL_ID,
      balances,
      networkDetails,
      findBalance: () => balances["USDC:GISSUER"],
    });

    expect(held).toHaveLength(1);
    expect(held[0].total).toBe("50");
    // The held row must carry the real balance through — `EarnTokenRow`
    // relies on it to render the exact icon rather than reconstructing one
    // from catalog data alone.
    expect(held[0].balance).toBe(balances["USDC:GISSUER"]);
    expect(supported).toHaveLength(0);
  });

  it("shows a SEP-41 balance in whole tokens, not its raw integer", () => {
    // A SEP-41 balance carries `decimals` and keeps its total in the token's
    // smallest unit; 100000000 with 7 decimals is 10 tokens.
    const balance = {
      total: new BigNumber("100000000"),
      decimals: 7,
      contractId: USDC_SAC,
      token: { code: "USDC", issuer: { key: USDC_SAC } },
    } as never;

    const { held } = buildEarnTokenRows({
      options: [option()],
      poolId: POOL_ID,
      balances: {} as never,
      networkDetails,
      findBalance: () => balance,
    });

    expect(held[0].total).toBe("10");
  });

  it("lists the held tokens by USD value, then the unpriced ones by amount", () => {
    const heldBalance = (
      code: string,
      total: string,
      fiatTotal: number | null,
    ) => ({
      total: new BigNumber(total),
      fiatTotal: fiatTotal === null ? undefined : new BigNumber(fiatTotal),
      token: { code, issuer: { key: "GISSUER" } },
    });
    const balancesById: Record<string, unknown> = {
      CFOO: heldBalance("FOO", "10", null),
      [USDC_SAC]: heldBalance("USDC", "50", 50),
      CBAR: heldBalance("BAR", "300", null),
      CEURC: heldBalance("EURC", "180", 200),
    };

    const { held } = buildEarnTokenRows({
      options: [
        option({ assetId: "CFOO", symbol: "FOO" }),
        option(),
        option({ assetId: "CBAR", symbol: "BAR" }),
        option({ assetId: "CEURC", symbol: "EURC" }),
      ],
      poolId: POOL_ID,
      balances: {} as never,
      networkDetails,
      findBalance: (contractId) => balancesById[contractId] as never,
    });

    // 300 BAR outnumber the priced tokens, but a price always ranks first.
    expect(held.map((row) => row.code)).toEqual(["EURC", "USDC", "BAR", "FOO"]);
  });

  it("leaves `balance` undefined for a zero-balance (supported) row", () => {
    const { supported } = buildEarnTokenRows({
      options: [option()],
      poolId: POOL_ID,
      balances: {} as never,
      networkDetails,
      findBalance: () => undefined,
    });

    expect(supported[0].balance).toBeUndefined();
  });

  it("skips assets the allowlisted pool does not offer", () => {
    const { held, supported } = buildEarnTokenRows({
      options: [option({ pools: [] })],
      poolId: POOL_ID,
      balances: {} as never,
      networkDetails,
      findBalance: () => undefined,
    });

    expect(held).toHaveLength(0);
    expect(supported).toHaveLength(0);
  });

  it("falls back through symbol, then balance code, then a truncated id", () => {
    // The live catalog returns symbol AND name null for native XLM, so symbol
    // cannot be the only source of the display code. A reserve that isn't
    // native and has neither ends at a truncated id.
    const { supported } = buildEarnTokenRows({
      options: [option({ symbol: null, name: null })],
      poolId: POOL_ID,
      balances: {} as never,
      networkDetails,
      findBalance: () => undefined,
    });

    expect(supported[0].code).toBe(`${USDC_SAC.slice(0, 4)}…`);
  });

  it("reads the code from the catalog's CODE:ISSUER name before truncating the id", () => {
    const { supported } = buildEarnTokenRows({
      options: [
        option({
          symbol: null,
          name: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        }),
      ],
      poolId: POOL_ID,
      balances: {} as never,
      networkDetails,
      findBalance: () => undefined,
    });

    expect(supported[0].code).toBe("USDC");
  });

  it("falls back to the held balance's own code when the catalog symbol is missing", () => {
    // The middle rung of the fallback chain: `option.symbol` absent but a
    // held balance exists, so its `token.code` should be used in preference
    // to the truncated-id last resort. Only the truncated-id branch (no
    // symbol AND no balance) was previously covered.
    const balance = {
      total: new BigNumber("50"),
      token: { code: "USDC", issuer: { key: "GISSUER" } },
    } as never;

    const { held } = buildEarnTokenRows({
      options: [option({ symbol: null, name: null })],
      poolId: POOL_ID,
      balances: {} as never,
      networkDetails,
      findBalance: () => balance,
    });

    expect(held[0].code).toBe("USDC");
  });

  it("defaults decimals when the catalog omits them", () => {
    const { supported } = buildEarnTokenRows({
      options: [option({ decimals: null })],
      poolId: POOL_ID,
      balances: {} as never,
      networkDetails,
      findBalance: () => undefined,
    });

    expect(supported[0].decimals).toBe(7);
  });

  it("flags the reserve whose contract address is the network's native SAC", () => {
    // getBalanceByContractId's native trap applies here too: native must be
    // recognised by contract-address comparison, never by `code === "XLM"`.
    // Live TESTNET catalog data confirms native XLM's assetId equals the
    // derived native SAC (verified separately against getNativeContractDetails).
    const nativeAssetId =
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

    const { supported } = buildEarnTokenRows({
      options: [
        option({
          assetId: nativeAssetId,
          symbol: null,
          name: null,
        }),
      ],
      poolId: POOL_ID,
      balances: {} as never,
      networkDetails: TESTNET_NETWORK_DETAILS,
      findBalance: () => undefined,
    });

    expect(supported[0].isNative).toBe(true);
  });

  // The catalog reports native XLM with no symbol and no name, and an
  // unfunded account holds no XLM to read the code from, so the native
  // contract itself has to name it, as the extension does. A truncated id
  // ("CDLZ…") would also reach the "Not enough" sheet, its Buy check and the
  // analytics.
  it("names native XLM by its contract when the account holds none", () => {
    const { supported } = buildEarnTokenRows({
      options: [
        option({
          assetId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
          symbol: null,
          name: null,
        }),
      ],
      poolId: POOL_ID,
      balances: {} as never,
      networkDetails: TESTNET_NETWORK_DETAILS,
      findBalance: () => undefined,
    });

    expect(supported[0].code).toBe("XLM");
  });

  // XLM's total includes the minimum balance, which can't be deposited.
  describe("an XLM balance", () => {
    const TESTNET_NATIVE_SAC =
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
    const rowsFor = (total: string) => {
      const balance = {
        token: { type: "native", code: "XLM" },
        total: new BigNumber(total),
        available: new BigNumber(total).minus("1.5"),
        minimumBalance: new BigNumber("1.5"),
      } as never;
      return buildEarnTokenRows({
        options: [
          option({ assetId: TESTNET_NATIVE_SAC, symbol: null, name: null }),
        ],
        poolId: POOL_ID,
        balances: {} as never,
        networkDetails: TESTNET_NETWORK_DETAILS,
        subentryCount: 1,
        transactionFee: "0.00001",
        findBalance: () => balance,
      });
    };

    it("lists XLM held only as its minimum balance as not held", () => {
      const { held, supported } = rowsFor("1.5");

      expect(held).toHaveLength(0);
      expect(supported).toHaveLength(1);
      // Still carried, so the row's icon and amount come from it.
      expect(supported[0].balance).toBeDefined();
    });

    it("lists XLM above its minimum balance as held", () => {
      const { held, supported } = rowsFor("10");

      expect(held).toHaveLength(1);
      expect(supported).toHaveLength(0);
    });
  });

  it("does not flag a non-native reserve as native", () => {
    const { supported } = buildEarnTokenRows({
      options: [option()],
      poolId: POOL_ID,
      balances: {} as never,
      networkDetails,
      findBalance: () => undefined,
    });

    expect(supported[0].isNative).toBe(false);
  });
});

// The picker opens on the catalogs Home keeps (see `useBlendCatalogs`), and
// reads them again behind the list, so its rates are the latest.
describe("useEarnTokens", () => {
  /** A read that never lands, to see what the picker shows meanwhile. */
  const neverLands = () => new Promise<never>(() => {});

  /** Lets the reads in flight land. */
  const settle = async () => {
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
  };

  const storeCatalogs = (network = NETWORKS.PUBLIC) => {
    setPoolsCatalog([catalogPool()], network);
    setEarnOptions([earnOption()], network);
  };

  const codes = (rows: { code: string }[]) => rows.map((row) => row.code);

  beforeEach(() => {
    jest.clearAllMocks();
    mockNetwork = NETWORKS.PUBLIC;
    usePositionsStore.getState().reset();
    useEarnStore.getState().resetEarn();
    mockGetBlendPools.mockResolvedValue([catalogPool()]);
    mockGetBlendEarnOptions.mockResolvedValue([earnOption()]);
  });

  it("opens on the stored catalogs at once", () => {
    storeCatalogs();
    mockGetBlendPools.mockImplementation(neverLands);
    mockGetBlendEarnOptions.mockImplementation(neverLands);

    const { result } = renderHook(() => useEarnTokens());

    expect(codes(result.current.supported)).toEqual(["USDC"]);
    expect(result.current.pool?.id).toBe(POOL_ID);
  });

  it("reads both catalogs again on opening, and shows the new rates in place", async () => {
    storeCatalogs();
    mockGetBlendEarnOptions.mockResolvedValue([
      earnOption({ pools: [earnOffer({ supplyApy: 0.2 })] }),
    ]);

    const { result } = renderHook(() => useEarnTokens());
    expect(result.current.supported[0].apy).toBe(0.1694);

    await settle();

    expect(mockGetBlendPools).toHaveBeenCalledTimes(1);
    expect(mockGetBlendEarnOptions).toHaveBeenCalledTimes(1);
    expect(result.current.supported[0].apy).toBe(0.2);
    // Kept for the next screen that needs it.
    expect(
      usePositionsStore.getState().earnOptions?.[0].pools[0].supplyApy,
    ).toBe(0.2);
  });

  it("keeps the stored tokens when that read fails", async () => {
    storeCatalogs();
    mockGetBlendEarnOptions.mockRejectedValue(new Error("down"));

    const { result } = renderHook(() => useEarnTokens());
    await settle();

    expect(codes(result.current.supported)).toEqual(["USDC"]);
  });

  it("loads while nothing is stored, then lists the tokens", async () => {
    const { result } = renderHook(() => useEarnTokens());
    expect(result.current.isLoading).toBe(true);
    expect(result.current.supported).toEqual([]);

    await settle();

    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(codes(result.current.supported)).toEqual(["USDC"]);
  });

  it("never shows another network's catalogs", () => {
    storeCatalogs(NETWORKS.TESTNET);
    mockGetBlendPools.mockImplementation(neverLands);
    mockGetBlendEarnOptions.mockImplementation(neverLands);

    const { result } = renderHook(() => useEarnTokens());

    expect(result.current.isLoading).toBe(true);
    expect(result.current.supported).toEqual([]);
    expect(result.current.pool).toBeNull();
  });

  it("reports a failed read while nothing is stored, and clears it on Try again", async () => {
    mockGetBlendPools.mockRejectedValueOnce(new Error("down"));

    const { result } = renderHook(() => useEarnTokens());
    await settle();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).not.toBeNull();

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.error).toBeNull();
    expect(codes(result.current.supported)).toEqual(["USDC"]);
  });

  it("hands the stored pool to the rest of Earn at once", () => {
    storeCatalogs();
    mockGetBlendPools.mockImplementation(neverLands);
    mockGetBlendEarnOptions.mockImplementation(neverLands);

    renderHook(() => useEarnTokens());

    expect(useEarnStore.getState().pool).toEqual(catalogPool());
  });

  // A token's Deposit sets the pool before opening Earn, with the picker
  // under the amount screen.
  it("leaves Earn's pool alone while no pool catalog is stored", () => {
    useEarnStore.getState().setPool(catalogPool({ name: "From Deposit" }));
    mockGetBlendPools.mockImplementation(neverLands);
    mockGetBlendEarnOptions.mockImplementation(neverLands);

    renderHook(() => useEarnTokens());

    expect(useEarnStore.getState().pool?.name).toBe("From Deposit");
  });
});
