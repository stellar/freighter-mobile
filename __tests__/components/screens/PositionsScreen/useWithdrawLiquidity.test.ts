import { act, renderHook } from "@testing-library/react-native";
import { liquidityRead } from "__tests__/support/positionFixtures";
import { readWithdrawAvailable } from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { useWithdrawLiquidity } from "components/screens/PositionsScreen/hooks/useWithdrawLiquidity";
import { NETWORKS } from "config/constants";
import { WithdrawLiquidityRead } from "helpers/blendLiquidity";

jest.mock(
  "components/screens/PositionsScreen/helpers/withdrawLiquidity",
  () => ({
    readWithdrawAvailable: jest.fn(),
  }),
);

const mockRead = readWithdrawAvailable as jest.Mock;

type Props = {
  poolId: string | undefined;
  publicKey: string | undefined;
  assets: { assetId: string; totalRaw: bigint }[];
  isEnabled: boolean;
};

const initial: Props = {
  poolId: "CPOOL",
  publicKey: "GABC",
  assets: [
    { assetId: "A", totalRaw: BigInt(10) },
    { assetId: "B", totalRaw: BigInt(20) },
  ],
  isEnabled: true,
};

const setup = (props: Props = initial) =>
  renderHook(
    (p: Props) => useWithdrawLiquidity({ network: NETWORKS.PUBLIC, ...p }),
    {
      initialProps: props,
    },
  );

const deferred = () => {
  let resolve!: (value: WithdrawLiquidityRead | null) => void;
  const promise = new Promise<WithdrawLiquidityRead | null>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

describe("useWithdrawLiquidity", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Each read offers less than its pool could pay this ledger.
    mockRead.mockImplementation(({ assetId }) =>
      Promise.resolve(
        assetId === "A"
          ? liquidityRead(BigInt(7), BigInt(17))
          : liquidityRead(BigInt(8), BigInt(18)),
      ),
    );
  });

  it("reads each asset once on mount and stores what each read offers", async () => {
    const { result } = setup();
    expect(result.current.isReading).toBe(true);

    await act(async () => {});

    expect(mockRead).toHaveBeenCalledTimes(2);
    expect(mockRead).toHaveBeenCalledWith(
      expect.objectContaining({
        poolId: "CPOOL",
        assetId: "A",
        publicKey: "GABC",
        totalRaw: BigInt(10),
      }),
    );
    expect(result.current.isReading).toBe(false);
    expect(result.current.availableByAsset).toEqual({
      A: BigInt(7),
      B: BigInt(8),
    });
  });

  it.each([
    ["disabled", { ...initial, isEnabled: false }],
    ["without a pool", { ...initial, poolId: undefined }],
    ["without an account", { ...initial, publicKey: undefined }],
  ])("does not read when %s", async (_name, props) => {
    const { result } = setup(props);
    await act(async () => {});
    expect(mockRead).not.toHaveBeenCalled();
    expect(result.current.availableByAsset).toEqual({});
    expect(result.current.isReading).toBe(false);
  });

  it("does not read again when only the totals change", async () => {
    const { rerender } = setup();
    await act(async () => {});
    rerender({
      ...initial,
      assets: [
        { assetId: "B", totalRaw: BigInt(99) },
        { assetId: "A", totalRaw: BigInt(98) },
      ],
    });
    await act(async () => {});
    expect(mockRead).toHaveBeenCalledTimes(2);
  });

  it("reads again when an asset is added", async () => {
    const { rerender, result } = setup();
    await act(async () => {});
    rerender({
      ...initial,
      assets: [...initial.assets, { assetId: "C", totalRaw: BigInt(5) }],
    });
    await act(async () => {});
    expect(mockRead).toHaveBeenCalledTimes(5);
    expect(result.current.availableByAsset).toHaveProperty("C");
  });

  it("keeps the previous value on a later null, and stores a first null", async () => {
    const { result } = setup();
    await act(async () => {});

    mockRead.mockImplementation(({ assetId }) =>
      Promise.resolve(assetId === "A" ? null : liquidityRead(BigInt(9))),
    );
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.availableByAsset).toEqual({
      A: BigInt(7),
      B: BigInt(9),
    });

    mockRead.mockImplementation(() => Promise.resolve(null));
    const first = setup({ ...initial, poolId: "CNULL" });
    await act(async () => {});
    expect(first.result.current.availableByAsset).toEqual({
      A: null,
      B: null,
    });
  });

  it("drops a result that lands after the account changed", async () => {
    const slow = deferred();
    mockRead.mockImplementation(() => slow.promise);
    const { result, rerender } = setup();

    mockRead.mockImplementation(() =>
      Promise.resolve(liquidityRead(BigInt(1))),
    );
    rerender({ ...initial, publicKey: "GNEW" });
    expect(result.current.availableByAsset).toEqual({});

    await act(async () => {
      slow.resolve(liquidityRead(BigInt(999)));
      await slow.promise;
    });
    expect(result.current.availableByAsset).toEqual({
      A: BigInt(1),
      B: BigInt(1),
    });
  });

  it("does not update state after unmount", async () => {
    const slow = deferred();
    mockRead.mockImplementation(() => slow.promise);
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const { result, unmount } = setup();
    unmount();
    await act(async () => {
      slow.resolve(liquidityRead(BigInt(5)));
      await slow.promise;
    });
    expect(result.current.availableByAsset).toEqual({});
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("refresh re-reads every asset and resolves after they settle", async () => {
    const { result } = setup();
    await act(async () => {});
    mockRead.mockClear();
    mockRead.mockImplementation(({ assetId }) =>
      Promise.resolve(liquidityRead(assetId === "A" ? BigInt(70) : BigInt(80))),
    );

    await act(async () => {
      await result.current.refresh();
    });

    expect(mockRead).toHaveBeenCalledTimes(2);
    expect(result.current.availableByAsset).toEqual({
      A: BigInt(70),
      B: BigInt(80),
    });
    expect(result.current.isReading).toBe(false);
  });

  it("setAvailable stores a value but never overwrites one with null", () => {
    const { result } = setup({ ...initial, isEnabled: false });
    act(() => result.current.setAvailable("A", BigInt(7)));
    expect(result.current.availableByAsset).toEqual({ A: BigInt(7) });
    act(() => result.current.setAvailable("A", null));
    expect(result.current.availableByAsset).toEqual({ A: BigInt(7) });
  });
});
