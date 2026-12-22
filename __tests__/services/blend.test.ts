import { Address, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { OTHER_POOL_ID, USDC_SAC } from "__tests__/support/positionFixtures";
import { BLEND_FIXED_POOL_IDS } from "config/blend";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import { logger } from "config/logger";
import { freighterBackendV2, simulateTransaction } from "services/backend";
import {
  getBlendEarnOptions,
  getBlendPools,
  getBlendPositions,
  getBlendPositionsForAccounts,
  getBlendSuppliedTokens,
  readBlendReserve,
} from "services/blend";

jest.mock("config/logger", () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock("services/backend", () => ({
  freighterBackendV2: { get: jest.fn(), post: jest.fn() },
  simulateTransaction: jest.fn(),
}));

const mockGet = freighterBackendV2.get as jest.Mock;
const mockPost = freighterBackendV2.post as jest.Mock;
const mockSimulate = simulateTransaction as jest.Mock;
const networkDetails = { network: NETWORKS.PUBLIC } as never;
const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
const OTHER_SAC = "CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV";

beforeEach(() => jest.clearAllMocks());

describe("getBlendEarnOptions", () => {
  it("maps snake_case to camelCase and preserves nulls as nulls", async () => {
    mockGet.mockResolvedValue({
      data: {
        data: {
          options: [
            {
              asset_id: USDC_SAC,
              symbol: "USDC",
              name: null,
              decimals: 7,
              pools: [
                {
                  id: POOL_ID,
                  name: "Fixed",
                  supply_apy: 0.0523,
                  emissions_supply_apr: null,
                  supplied_usd: 0,
                },
              ],
            },
          ],
        },
      },
    });

    const [option] = await getBlendEarnOptions({ networkDetails });

    expect(option.assetId).toBe(USDC_SAC);
    expect(option.decimals).toBe(7);
    // null means unavailable; 0 is a real zero. Neither may become the other.
    expect(option.pools[0].emissionsSupplyApr).toBeNull();
    expect(option.pools[0].suppliedUsd).toBe(0);
  });

  it("sends the network as a query param", async () => {
    mockGet.mockResolvedValue({ data: { data: { options: [] } } });
    await getBlendEarnOptions({ networkDetails });
    expect(mockGet).toHaveBeenCalledWith("/protocols/blend/earn-options", {
      params: { network: NETWORKS.PUBLIC },
    });
  });

  it("throws when the payload has no data envelope", async () => {
    mockGet.mockResolvedValue({ data: {} });
    await expect(getBlendEarnOptions({ networkDetails })).rejects.toThrow();
  });

  it("tolerates a missing options array", async () => {
    mockGet.mockResolvedValue({ data: { data: {} } });
    await expect(getBlendEarnOptions({ networkDetails })).resolves.toEqual([]);
  });

  it("keeps only the supported pool's offers, and drops a token only other pools take", async () => {
    const offer = (id: string, supplyApy: number) => ({
      id,
      name: id,
      supply_apy: supplyApy,
      emissions_supply_apr: null,
      supplied_usd: 0,
    });
    mockGet.mockResolvedValue({
      data: {
        data: {
          options: [
            {
              asset_id: USDC_SAC,
              symbol: "USDC",
              name: null,
              decimals: 7,
              pools: [offer(OTHER_POOL_ID, 0.1325), offer(POOL_ID, 0.0476)],
            },
            {
              asset_id: OTHER_SAC,
              symbol: "EURC",
              name: null,
              decimals: 7,
              pools: [offer(OTHER_POOL_ID, 0.09)],
            },
          ],
        },
      },
    });

    const options = await getBlendEarnOptions({ networkDetails });

    expect(options).toHaveLength(1);
    expect(options[0].assetId).toBe(USDC_SAC);
    expect(options[0].pools.map((pool) => pool.id)).toEqual([POOL_ID]);
    expect(options[0].pools[0].supplyApy).toBe(0.0476);
  });
});

describe("getBlendPools", () => {
  it("normalises an absent backstop_usd to null", async () => {
    mockGet.mockResolvedValue({
      data: {
        data: {
          pools: [
            {
              id: POOL_ID,
              name: "Fixed",
              status: "ACTIVE",
              supplied_usd: 50050000,
              borrowed_usd: null,
              interest_apy: 0.05,
              net_apy: 0.07,
              reserves: [],
            },
          ],
        },
      },
    });

    const [pool] = await getBlendPools({ networkDetails });
    expect(pool.backstopUsd).toBeNull();
    expect(pool.suppliedUsd).toBe(50050000);
    expect(pool.borrowedUsd).toBeNull();
  });

  it("keeps only the supported pool", async () => {
    const pool = (id: string) => ({
      id,
      name: id,
      status: "ACTIVE",
      supplied_usd: 0,
      borrowed_usd: 0,
      interest_apy: 0.05,
      net_apy: 0.07,
      reserves: [],
    });
    mockGet.mockResolvedValue({
      data: { data: { pools: [pool(OTHER_POOL_ID), pool(POOL_ID)] } },
    });

    const pools = await getBlendPools({ networkDetails });

    expect(pools.map(({ id }) => id)).toEqual([POOL_ID]);
  });
});

describe("getBlendSuppliedTokens", () => {
  const positionsResponse = (supply: unknown[]) => ({
    data: {
      data: [
        {
          address: "G...",
          total_value_usd: 1,
          net_apy: 0.05,
          positions: [{ protocol: "blend", id: POOL_ID, blend: { supply } }],
        },
      ],
    },
  });

  it("reads total_tokens, not supplied_tokens", async () => {
    // Deposits use SupplyCollateral, so the position lands in collateral_tokens
    // and supplied_tokens is always "0". Reading it would report no position.
    mockPost.mockResolvedValue(
      positionsResponse([
        {
          asset_id: USDC_SAC,
          supplied_tokens: "0",
          collateral_tokens: "5000000000",
          total_tokens: "5000000000",
        },
      ]),
    );

    await expect(
      getBlendSuppliedTokens({
        publicKey: "G...",
        poolId: POOL_ID,
        assetId: USDC_SAC,
        networkDetails,
      }),
    ).resolves.toBe("5000000000");
  });

  it("returns '0' when the account has no row for that asset", async () => {
    mockPost.mockResolvedValue(positionsResponse([]));
    await expect(
      getBlendSuppliedTokens({
        publicKey: "G...",
        poolId: POOL_ID,
        assetId: USDC_SAC,
        networkDetails,
      }),
    ).resolves.toBe("0");
  });

  it("posts the address as a single-element batch", async () => {
    mockPost.mockResolvedValue(positionsResponse([]));
    await getBlendSuppliedTokens({
      publicKey: "GABC",
      poolId: POOL_ID,
      assetId: USDC_SAC,
      networkDetails,
    });
    expect(mockPost).toHaveBeenCalledWith(
      "/accounts/positions",
      { addresses: ["GABC"] },
      { params: { network: NETWORKS.PUBLIC } },
    );
  });
});

describe("getBlendPositionsForAccounts", () => {
  const pool = (id: string, overrides: Record<string, unknown> = {}) => ({
    protocol: "blend",
    id,
    name: "Fixed v2.1",
    net_usd: 10,
    supplied_usd: 10,
    net_apy: null,
    blend: {
      supply: [{ asset_id: USDC_SAC, total_tokens: "100" }],
      borrow: [],
    },
    ...overrides,
  });

  it("posts once with every address and the network", async () => {
    mockPost.mockResolvedValue({ data: { data: [] } });
    await getBlendPositionsForAccounts({
      publicKeys: ["GA", "GB"],
      networkDetails,
    });
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith(
      "/accounts/positions",
      { addresses: ["GA", "GB"] },
      { params: { network: NETWORKS.PUBLIC } },
    );
  });

  it("maps each entry by its address, with the same filters, and an omitted address to []", async () => {
    mockPost.mockResolvedValue({
      data: {
        data: [
          {
            address: "GB",
            positions: [
              pool(POOL_ID),
              pool(OTHER_POOL_ID, { protocol: "other" }),
              pool("CEMPTY", { blend: { supply: [], borrow: [] } }),
            ],
          },
          { address: "GA", positions: [] },
        ],
      },
    });

    const result = await getBlendPositionsForAccounts({
      publicKeys: ["GA", "GB", "GC"],
      networkDetails,
    });

    expect(Object.keys(result).sort()).toEqual(["GA", "GB", "GC"]);
    expect(result.GA).toEqual([]);
    expect(result.GC).toEqual([]);
    expect(result.GB.map((position) => position.poolId)).toEqual([POOL_ID]);
  });

  it("rejects when the payload has no data envelope", async () => {
    mockPost.mockResolvedValue({ data: {} });
    await expect(
      getBlendPositionsForAccounts({ publicKeys: ["GA"], networkDetails }),
    ).rejects.toThrow("Failed to fetch Blend positions");
  });
});

describe("getBlendPositions", () => {
  const supplyRow = {
    asset_id: USDC_SAC,
    symbol: "USDC",
    name: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    decimals: 7,
    supplied_tokens: "0",
    collateral_tokens: "5001223000",
    total_tokens: "5001223000",
    usd_value: 500.12,
    apy: 0.1694,
    emissions_apr: null,
    interest_earned: "1234000",
    interest_earned_usd: 0.12,
    claimable_blnd: "0",
    claimable_usd: null,
    price_usd: 1,
  };

  it("maps each pool and its supplied tokens, keeping nulls as nulls", async () => {
    mockPost.mockResolvedValue({
      data: {
        data: [
          {
            address: "GABC",
            total_value_usd: 500.12,
            net_apy: 0.1694,
            positions: [
              {
                protocol: "blend",
                id: POOL_ID,
                name: "Fixed v2.1",
                net_usd: 500.12,
                supplied_usd: 500.12,
                borrowed_usd: 0,
                net_apy: null,
                blend: { supply: [supplyRow], borrow: [] },
              },
            ],
          },
        ],
      },
    });

    const result = await getBlendPositions({
      publicKey: "GABC",
      networkDetails,
    });

    expect(result.totalValueUsd).toBe(500.12);
    expect(result.positions).toHaveLength(1);
    const [pool] = result.positions;
    expect(pool.poolId).toBe(POOL_ID);
    expect(pool.name).toBe("Fixed v2.1");
    expect(pool.suppliedUsd).toBe(500.12);
    // null means unavailable; 0 is a real zero. Neither may become the other.
    expect(pool.netApy).toBeNull();
    expect(pool.supply).toEqual([
      {
        assetId: USDC_SAC,
        symbol: "USDC",
        name: supplyRow.name,
        decimals: 7,
        totalTokens: "5001223000",
        collateralTokens: "5001223000",
        plainSupplyTokens: "0",
        usdValue: 500.12,
        apy: 0.1694,
        emissionsApr: null,
        interestEarned: "1234000",
        interestEarnedUsd: 0.12,
        priceUsd: 1,
      },
    ]);
  });

  it("posts the address as a single-element batch", async () => {
    mockPost.mockResolvedValue({ data: { data: [] } });
    await getBlendPositions({ publicKey: "GABC", networkDetails });
    expect(mockPost).toHaveBeenCalledWith(
      "/accounts/positions",
      { addresses: ["GABC"] },
      { params: { network: NETWORKS.PUBLIC } },
    );
  });

  it("returns no positions for an account the indexer doesn't know", async () => {
    mockPost.mockResolvedValue({ data: { data: [] } });
    await expect(
      getBlendPositions({ publicKey: "GABC", networkDetails }),
    ).resolves.toEqual({ totalValueUsd: null, positions: [] });
  });

  const accountWith = (positions: unknown[]) => ({
    data: {
      data: [
        { address: "GABC", total_value_usd: null, net_apy: null, positions },
      ],
    },
  });

  // Unknown, which is not the same as none: a pool with no detail keeps its
  // card, and its interest reads as unknown rather than zero.
  it("keeps a pool without Blend detail, with its tokens unknown", async () => {
    mockPost.mockResolvedValue(
      accountWith([{ protocol: "blend", id: POOL_ID, name: null }]),
    );
    const { positions } = await getBlendPositions({
      publicKey: "GABC",
      networkDetails,
    });
    expect(positions).toHaveLength(1);
    expect(positions[0].supply).toBeNull();
    expect(positions[0].protocol).toBe("blend");
  });

  it("drops a pool the account has fully left", async () => {
    mockPost.mockResolvedValue(
      accountWith([
        {
          protocol: "blend",
          id: POOL_ID,
          name: "Fixed v2.1",
          blend: { supply: [], borrow: [] },
        },
      ]),
    );
    const { positions } = await getBlendPositions({
      publicKey: "GABC",
      networkDetails,
    });
    expect(positions).toEqual([]);
  });

  // Positions shows supplied tokens only, so a pool with nothing supplied
  // would open to an empty list.
  it("drops a pool that holds only a borrow", async () => {
    mockPost.mockResolvedValue(
      accountWith([
        {
          protocol: "blend",
          id: POOL_ID,
          name: "Fixed v2.1",
          blend: { supply: [], borrow: [{ asset_id: USDC_SAC }] },
        },
      ]),
    );
    const { positions } = await getBlendPositions({
      publicKey: "GABC",
      networkDetails,
    });
    expect(positions).toEqual([]);
  });

  it("keeps a pool that holds a borrow beside a deposit", async () => {
    mockPost.mockResolvedValue(
      accountWith([
        {
          protocol: "blend",
          id: POOL_ID,
          name: "Fixed v2.1",
          blend: { supply: [supplyRow], borrow: [{ asset_id: USDC_SAC }] },
        },
      ]),
    );
    const { positions } = await getBlendPositions({
      publicKey: "GABC",
      networkDetails,
    });
    expect(positions.map((position) => position.poolId)).toEqual([POOL_ID]);
  });

  it("keeps the positions in every Blend pool, in the backend's order", async () => {
    mockPost.mockResolvedValue(
      accountWith([
        {
          protocol: "blend",
          id: OTHER_POOL_ID,
          name: "YieldBlox",
          blend: { supply: [supplyRow], borrow: [] },
        },
        {
          protocol: "blend",
          id: POOL_ID,
          name: "Fixed v2.1",
          blend: { supply: [supplyRow], borrow: [] },
        },
      ]),
    );
    const { positions } = await getBlendPositions({
      publicKey: "GABC",
      networkDetails,
    });
    expect(positions.map((position) => position.poolId)).toEqual([
      OTHER_POOL_ID,
      POOL_ID,
    ]);
  });

  // The screens show every position as Blend's.
  it("drops a position in another protocol", async () => {
    mockPost.mockResolvedValue(
      accountWith([
        {
          protocol: "other",
          id: OTHER_POOL_ID,
          name: "Elsewhere",
          blend: { supply: [supplyRow], borrow: [] },
        },
        {
          protocol: "blend",
          id: POOL_ID,
          name: "Fixed v2.1",
          blend: { supply: [supplyRow], borrow: [] },
        },
      ]),
    );
    const { positions } = await getBlendPositions({
      publicKey: "GABC",
      networkDetails,
    });
    expect(positions.map((position) => position.poolId)).toEqual([POOL_ID]);
  });

  it("throws when the payload has no data envelope", async () => {
    mockPost.mockResolvedValue({ data: {} });
    await expect(
      getBlendPositions({ publicKey: "GABC", networkDetails }),
    ).rejects.toThrow("Failed to fetch Blend positions");
  });
});

describe("supply buckets", () => {
  const positionWith = (bucket: Record<string, unknown>) => {
    mockPost.mockResolvedValue({
      data: {
        data: [
          {
            address: "GABC",
            total_value_usd: 1,
            net_apy: null,
            positions: [
              {
                protocol: "blend",
                id: POOL_ID,
                blend: {
                  supply: [
                    { asset_id: USDC_SAC, total_tokens: "500", ...bucket },
                  ],
                },
              },
            ],
          },
        ],
      },
    });
    return getBlendPositions({ publicKey: "GABC", networkDetails }).then(
      (result) => result.positions[0].supply![0],
    );
  };

  it("maps collateral_tokens and supplied_tokens to the two buckets", async () => {
    const row = await positionWith({
      collateral_tokens: "300",
      supplied_tokens: "200",
    });
    expect(row.collateralTokens).toBe("300");
    expect(row.plainSupplyTokens).toBe("200");
  });

  it("counts the whole total as collateral when both are missing or invalid", async () => {
    const missing = await positionWith({});
    expect(missing.collateralTokens).toBe("500");
    expect(missing.plainSupplyTokens).toBe("0");

    const invalid = await positionWith({
      collateral_tokens: "abc",
      supplied_tokens: "-1",
    });
    expect(invalid.collateralTokens).toBe("500");
    expect(invalid.plainSupplyTokens).toBe("0");
  });

  it("reads the bucket that is missing as zero", async () => {
    const onlyCollateral = await positionWith({ collateral_tokens: "500" });
    expect(onlyCollateral.collateralTokens).toBe("500");
    expect(onlyCollateral.plainSupplyTokens).toBe("0");

    const onlyPlain = await positionWith({ supplied_tokens: "500" });
    expect(onlyPlain.collateralTokens).toBe("0");
    expect(onlyPlain.plainSupplyTokens).toBe("500");
  });
});

describe("readBlendReserve", () => {
  const PUBLIC_KEY = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
  const symbolEntry = (key: string, val: unknown) => ({
    key: { symbol: key },
    val,
  });
  const retval = {
    map: [
      symbolEntry("data", {
        map: [
          symbolEntry("b_rate", { i128: "1100000000000" }),
          symbolEntry("b_supply", { i128: "1000000000" }),
          symbolEntry("d_rate", { i128: "1050000000000" }),
          symbolEntry("d_supply", { i128: "500000000" }),
        ],
      }),
    ],
  };
  const args = {
    poolId: POOL_ID,
    assetId: USDC_SAC,
    publicKey: PUBLIC_KEY,
    network: NETWORKS.PUBLIC,
  };

  it("simulates one get_reserve call from an unloaded account", async () => {
    mockSimulate.mockResolvedValue({
      simulationResponse: { result: { retval } },
    });

    await readBlendReserve(args);

    const sent = mockSimulate.mock.calls[0][0];
    expect(sent.network_passphrase).toBe(
      mapNetworkToNetworkDetails(NETWORKS.PUBLIC).networkPassphrase,
    );
    expect(sent.network_url).toBe(
      mapNetworkToNetworkDetails(NETWORKS.PUBLIC).sorobanRpcUrl,
    );
    const tx = TransactionBuilder.fromXDR(
      sent.xdr,
      sent.network_passphrase,
    ) as Transaction;
    expect(tx.source).toBe(PUBLIC_KEY);
    expect(tx.sequence).toBe("1");
    expect(tx.operations).toHaveLength(1);
    const [op] = tx.operations as unknown as { type: string; func: any }[];
    expect(op.type).toBe("invokeHostFunction");
    const invoke = op.func.invokeContract;
    expect(Address.fromScAddress(invoke.contractAddress).toString()).toBe(
      POOL_ID,
    );
    expect(invoke.functionName.toString()).toBe("get_reserve");
    expect(invoke.args).toHaveLength(1);
    expect(invoke.args[0].toXDR("base64")).toBe(
      new Address(USDC_SAC).toScVal().toXDR("base64"),
    );
  });

  it("returns the parsed reserve", async () => {
    mockSimulate.mockResolvedValue({
      simulationResponse: { result: { retval } },
    });
    await expect(readBlendReserve(args)).resolves.toEqual({
      bRate: BigInt("1100000000000"),
      bSupply: BigInt("1000000000"),
      dRate: BigInt("1050000000000"),
      dSupply: BigInt("500000000"),
    });
  });

  it("returns null when the simulation rejects", async () => {
    mockSimulate.mockRejectedValue(new Error("boom"));
    await expect(readBlendReserve(args)).resolves.toBeNull();
  });

  it("returns null, without logging, when the simulation has no result", async () => {
    mockSimulate.mockResolvedValue({ simulationResponse: {} });
    await expect(readBlendReserve(args)).resolves.toBeNull();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("logs nothing for a failed request", async () => {
    mockSimulate.mockRejectedValue(new Error("boom"));
    await readBlendReserve(args);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("logs once when the answer isn't the expected shape", async () => {
    mockSimulate.mockResolvedValue({
      simulationResponse: { result: { retval: { vec: [] } } },
    });
    await expect(readBlendReserve(args)).resolves.toBeNull();
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      "readBlendReserve",
      expect.any(String),
      expect.any(Error),
    );
  });
});
