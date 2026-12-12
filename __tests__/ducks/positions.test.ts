import {
  POOL_ID,
  USDC_SAC,
  catalogPool,
  earnOption,
  poolPosition,
  supplyRow,
} from "__tests__/support/positionFixtures";
import {
  AWAITED_CHANGE_MS,
  buildAwaitedDeposit,
  buildAwaitedWithdrawal,
  hasPositionChangeLanded,
} from "components/screens/PositionsScreen/helpers/awaitedPositionChange";
import {
  BlendAccountPositions,
  BlendCatalogPool,
  BlendPoolPosition,
} from "config/blendTypes";
import { NETWORKS, PUBLIC_NETWORK_DETAILS } from "config/constants";
import { usePositionsStore } from "ducks/positions";
import {
  getBlendEarnOptions,
  getBlendPools,
  getBlendPositions,
} from "services/blend";

jest.mock("services/blend");

const mockGetBlendPositions = jest.mocked(getBlendPositions);
const mockGetBlendPools = jest.mocked(getBlendPools);
const mockGetBlendEarnOptions = jest.mocked(getBlendEarnOptions);
const networkDetails = PUBLIC_NETWORK_DETAILS;

/** Earn's pool, holding `totalTokens` USDC in its smallest unit. */
const pool = (totalTokens = "5000000000"): BlendPoolPosition =>
  poolPosition({ supply: [supplyRow({ totalTokens })] });

const deferred = <T>() => {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe("usePositionsStore", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usePositionsStore.getState().reset();
  });

  it("stores the account's positions once read", async () => {
    mockGetBlendPositions.mockResolvedValue({
      totalValueUsd: 500,
      positions: [pool()],
    });

    await usePositionsStore
      .getState()
      .fetchPositions({ publicKey: "GA", network: NETWORKS.PUBLIC });

    const state = usePositionsStore.getState();
    expect(state.positions).toEqual([pool()]);
    expect(state.hasLoaded).toBe(true);
    expect(state.error).toBeNull();
  });

  it("never lets a slow, older read replace a newer one", async () => {
    const first = deferred<BlendAccountPositions>();
    const second = deferred<BlendAccountPositions>();
    mockGetBlendPositions
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { fetchPositions } = usePositionsStore.getState();
    const older = fetchPositions({ publicKey: "GA", network: NETWORKS.PUBLIC });
    const newer = fetchPositions({ publicKey: "GA", network: NETWORKS.PUBLIC });

    second.resolve({ totalValueUsd: 600, positions: [pool("6000000000")] });
    await newer;
    first.resolve({ totalValueUsd: 500, positions: [pool("5000000000")] });
    await older;

    expect(
      usePositionsStore.getState().positions[0].supply?.[0].totalTokens,
    ).toBe("6000000000");
  });

  it("drops another account's positions as soon as the account changes", async () => {
    mockGetBlendPositions.mockResolvedValueOnce({
      totalValueUsd: 500,
      positions: [pool()],
    });
    await usePositionsStore
      .getState()
      .fetchPositions({ publicKey: "GA", network: NETWORKS.PUBLIC });

    const pending = deferred<BlendAccountPositions>();
    mockGetBlendPositions.mockReturnValueOnce(pending.promise);
    const read = usePositionsStore
      .getState()
      .fetchPositions({ publicKey: "GB", network: NETWORKS.PUBLIC });

    expect(usePositionsStore.getState().positions).toEqual([]);
    expect(usePositionsStore.getState().hasLoaded).toBe(false);

    pending.resolve({ totalValueUsd: null, positions: [] });
    await read;
  });

  it("drops a read still in flight when reset, so a wiped wallet's positions can't come back", async () => {
    const pending = deferred<BlendAccountPositions>();
    mockGetBlendPositions.mockReturnValueOnce(pending.promise);
    const read = usePositionsStore
      .getState()
      .fetchPositions({ publicKey: "GA", network: NETWORKS.PUBLIC });

    usePositionsStore.getState().reset();
    pending.resolve({ totalValueUsd: 500, positions: [pool()] });
    await read;

    expect(usePositionsStore.getState()).toMatchObject({
      fetchedKey: null,
      positions: [],
      hasLoaded: false,
      isLoading: false,
    });
  });

  it("keeps the last good positions when a refresh fails", async () => {
    mockGetBlendPositions.mockResolvedValueOnce({
      totalValueUsd: 500,
      positions: [pool()],
    });
    await usePositionsStore
      .getState()
      .fetchPositions({ publicKey: "GA", network: NETWORKS.PUBLIC });

    mockGetBlendPositions.mockRejectedValueOnce(new Error("down"));
    await usePositionsStore
      .getState()
      .fetchPositions({ publicKey: "GA", network: NETWORKS.PUBLIC });

    const state = usePositionsStore.getState();
    expect(state.positions).toEqual([pool()]);
    expect(state.error).toBeNull();
  });

  it("reports a failed first read, and clears it once a read succeeds", async () => {
    mockGetBlendPositions.mockRejectedValueOnce(new Error("down"));
    await usePositionsStore
      .getState()
      .fetchPositions({ publicKey: "GA", network: NETWORKS.PUBLIC });
    expect(usePositionsStore.getState().error).not.toBeNull();

    mockGetBlendPositions.mockResolvedValueOnce({
      totalValueUsd: null,
      positions: [],
    });
    await usePositionsStore
      .getState()
      .fetchPositions({ publicKey: "GA", network: NETWORKS.PUBLIC });
    expect(usePositionsStore.getState().error).toBeNull();
    expect(usePositionsStore.getState().hasLoaded).toBe(true);
  });
});

describe("the Blend catalogs", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usePositionsStore.getState().reset();
  });

  it("stores each catalog with its network and when it was read", async () => {
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(1_000);
    mockGetBlendPools.mockResolvedValue([catalogPool()]);
    mockGetBlendEarnOptions.mockResolvedValue([earnOption()]);
    const { fetchPools, fetchEarnOptions } = usePositionsStore.getState();

    expect(await fetchPools(NETWORKS.PUBLIC)).toBe(true);
    expect(await fetchEarnOptions(NETWORKS.PUBLIC)).toBe(true);

    expect(usePositionsStore.getState()).toMatchObject({
      pools: [catalogPool()],
      poolsNetwork: NETWORKS.PUBLIC,
      poolsReadAt: 1_000,
      earnOptions: [earnOption()],
      earnOptionsNetwork: NETWORKS.PUBLIC,
      earnOptionsReadAt: 1_000,
    });
    nowSpy.mockRestore();
  });

  it("reports a failed read, keeping the catalog it had", async () => {
    const { fetchEarnOptions } = usePositionsStore.getState();
    mockGetBlendEarnOptions.mockResolvedValueOnce([earnOption()]);
    await fetchEarnOptions(NETWORKS.PUBLIC);

    mockGetBlendEarnOptions.mockRejectedValueOnce(new Error("down"));

    expect(await fetchEarnOptions(NETWORKS.PUBLIC)).toBe(false);
    expect(usePositionsStore.getState().earnOptions).toEqual([earnOption()]);
  });

  // The token picker opening while Home's read is in flight waits for that
  // read, rather than starting another or finding nothing.
  it("lets a second caller share a read in flight, and its result", async () => {
    const pending = deferred<BlendCatalogPool[]>();
    mockGetBlendPools.mockReturnValueOnce(pending.promise);
    const { fetchPools } = usePositionsStore.getState();

    const first = fetchPools(NETWORKS.PUBLIC);
    const second = fetchPools(NETWORKS.PUBLIC);
    pending.resolve([catalogPool()]);

    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(mockGetBlendPools).toHaveBeenCalledTimes(1);
  });
});

describe("hasPositionChangeLanded", () => {
  const awaited = {
    kind: "deposit" as const,
    publicKey: "GA",
    network: NETWORKS.PUBLIC,
    poolId: POOL_ID,
    assetId: USDC_SAC,
    // In display units: the balance the row must reach.
    barTokens: "750",
    expiresAt: Date.now() + 30_000,
  };

  it("holds once the deposited token reaches the awaited amount", () => {
    expect(
      hasPositionChangeLanded([pool("7500000000")], awaited, networkDetails),
    ).toBe(true);
  });

  it("waits while the row is below it, or missing", () => {
    expect(
      hasPositionChangeLanded([pool("5000000000")], awaited, networkDetails),
    ).toBe(false);
    expect(hasPositionChangeLanded([], awaited, networkDetails)).toBe(false);
  });

  // The balance before the deposit failed to load (or hadn't yet): there is
  // nothing to measure against, so Home reads until the wait expires.
  it("never holds a deposit with no bar, however much the row holds", () => {
    expect(
      hasPositionChangeLanded(
        [pool("9999999999999")],
        { ...awaited, barTokens: null },
        networkDetails,
      ),
    ).toBe(false);
  });
});

describe("hasPositionChangeLanded, a withdrawal", () => {
  // 500.12 held, 280 withdrawn: done at 500.12 - 140 = 360.12.
  const awaited = {
    kind: "withdraw" as const,
    publicKey: "GA",
    network: NETWORKS.PUBLIC,
    poolId: POOL_ID,
    assetId: USDC_SAC,
    barTokens: "360.12",
    expiresAt: Date.now() + 30_000,
  };

  it("waits while the row is still above the bar", () => {
    expect(
      hasPositionChangeLanded([pool("3610000000")], awaited, networkDetails),
    ).toBe(false);
  });

  it("holds once the row reaches the bar", () => {
    expect(
      hasPositionChangeLanded([pool("3601200000")], awaited, networkDetails),
    ).toBe(true);
    expect(
      hasPositionChangeLanded([pool("1000000000")], awaited, networkDetails),
    ).toBe(true);
  });

  it("holds when the token's row is gone from the pool", () => {
    expect(
      hasPositionChangeLanded(
        [poolPosition({ supply: [] })],
        awaited,
        networkDetails,
      ),
    ).toBe(true);
  });

  it("holds when the pool is gone from a loaded list", () => {
    expect(hasPositionChangeLanded([], awaited, networkDetails)).toBe(true);
  });

  // A pool whose Blend detail failed to load is listed without its supply:
  // its row may still be there, so the wait goes on.
  it.each([null, undefined])(
    "waits while its pool is listed without detail (supply %s)",
    (supply) => {
      expect(
        hasPositionChangeLanded(
          [poolPosition({ supply })],
          awaited,
          networkDetails,
        ),
      ).toBe(false);
    },
  );

  // Expiry is the follow loop's to handle, as for a deposit.
  it("answers from the positions alone after the wait expired", () => {
    const expired = { ...awaited, expiresAt: Date.now() - 1 };
    expect(
      hasPositionChangeLanded([pool("3610000000")], expired, networkDetails),
    ).toBe(false);
    expect(hasPositionChangeLanded([], expired, networkDetails)).toBe(true);
  });
});

describe("buildAwaitedWithdrawal", () => {
  it("waits for the balance before the withdrawal less half of it, for 30 seconds", () => {
    expect(
      buildAwaitedWithdrawal({
        publicKey: "GA",
        network: NETWORKS.PUBLIC,
        poolId: POOL_ID,
        assetId: USDC_SAC,
        beforeTokens: "500.12",
        amount: "280",
        now: 1_000,
      }),
    ).toEqual({
      kind: "withdraw",
      publicKey: "GA",
      network: NETWORKS.PUBLIC,
      poolId: POOL_ID,
      assetId: USDC_SAC,
      barTokens: "360.12",
      expiresAt: 1_000 + AWAITED_CHANGE_MS,
    });
  });
});

describe("buildAwaitedDeposit", () => {
  it("waits for the balance before the deposit plus half of it, in whole tokens", () => {
    expect(
      buildAwaitedDeposit({
        publicKey: "GA",
        network: NETWORKS.PUBLIC,
        poolId: POOL_ID,
        assetId: USDC_SAC,
        beforeTokens: "5001223000",
        decimals: 7,
        amount: "100",
        now: 1_000,
      }),
    ).toEqual({
      publicKey: "GA",
      network: NETWORKS.PUBLIC,
      poolId: POOL_ID,
      assetId: USDC_SAC,
      kind: "deposit",
      barTokens: "550.1223",
      expiresAt: 1_000 + AWAITED_CHANGE_MS,
    });
  });

  it("counts a first deposit from zero", () => {
    expect(
      buildAwaitedDeposit({
        publicKey: "GA",
        network: NETWORKS.PUBLIC,
        poolId: POOL_ID,
        assetId: USDC_SAC,
        beforeTokens: "0",
        decimals: 7,
        amount: "10",
        now: 0,
      }).barTokens,
    ).toBe("5");
  });

  it("sets no bar when the balance before the deposit is unknown", () => {
    expect(
      buildAwaitedDeposit({
        publicKey: "GA",
        network: NETWORKS.PUBLIC,
        poolId: POOL_ID,
        assetId: USDC_SAC,
        beforeTokens: null,
        decimals: 7,
        amount: "10",
        now: 0,
      }).barTokens,
    ).toBeNull();
  });
});
