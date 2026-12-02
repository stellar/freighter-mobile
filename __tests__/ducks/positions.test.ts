import {
  POOL_ID,
  USDC_SAC,
  poolPosition,
  supplyRow,
} from "__tests__/support/positionFixtures";
import {
  AWAITED_DEPOSIT_MS,
  buildAwaitedDeposit,
  hasDepositLanded,
} from "components/screens/PositionsScreen/helpers/awaitedDeposit";
import { BlendAccountPositions, BlendPoolPosition } from "config/blendTypes";
import { NETWORKS, PUBLIC_NETWORK_DETAILS } from "config/constants";
import { usePositionsStore } from "ducks/positions";
import { getBlendPositions } from "services/blend";

jest.mock("services/blend");

const mockGetBlendPositions = jest.mocked(getBlendPositions);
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

describe("hasDepositLanded", () => {
  const awaited = {
    publicKey: "GA",
    network: NETWORKS.PUBLIC,
    poolId: POOL_ID,
    assetId: USDC_SAC,
    // In display units: what the deposit should bring the row to.
    minTokens: "750",
    expiresAt: Date.now() + 30_000,
  };

  it("holds once the deposited token reaches the awaited amount", () => {
    expect(
      hasDepositLanded([pool("7500000000")], awaited, networkDetails),
    ).toBe(true);
  });

  it("waits while the row is below it, or missing", () => {
    expect(
      hasDepositLanded([pool("5000000000")], awaited, networkDetails),
    ).toBe(false);
    expect(hasDepositLanded([], awaited, networkDetails)).toBe(false);
  });

  // The balance before the deposit failed to load (or hadn't yet): there is
  // nothing to measure against, so Home reads until the wait expires.
  it("never holds a deposit with no bar, however much the row holds", () => {
    expect(
      hasDepositLanded(
        [pool("9999999999999")],
        { ...awaited, minTokens: null },
        networkDetails,
      ),
    ).toBe(false);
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
      minTokens: "550.1223",
      expiresAt: 1_000 + AWAITED_DEPOSIT_MS,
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
      }).minTokens,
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
      }).minTokens,
    ).toBeNull();
  });
});
