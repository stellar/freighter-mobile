import { renderHook, act } from "@testing-library/react-native";
import {
  SimulateWithdrawResult,
  useSimulateEarnWithdraw,
} from "components/screens/EarnScreen/hooks/useSimulateEarnWithdraw";
import { NETWORKS } from "config/constants";
import { logger } from "config/logger";
import { BuildBlendWithdrawParams } from "services/transactionService";

const mockDevMode = jest.fn();
jest.mock("config/devWithdrawLiquidity", () => ({
  getDevWithdrawLiquidityMode: () => mockDevMode(),
}));

const mockBuildBlendWithdrawTransaction = jest.fn();
const mockScanTransaction = jest.fn();
const mockGetBuilderState = jest.fn();

jest.mock("ducks/transactionBuilder", () => ({
  // Built fresh on every call, so it always reflects the current mock fns,
  // as the real zustand hook re-reads live state on every render.
  useTransactionBuilderStore: Object.assign(
    (selector?: (state: Record<string, unknown>) => unknown) => {
      const state = {
        buildBlendWithdrawTransaction: mockBuildBlendWithdrawTransaction,
      };
      return selector ? selector(state) : state;
    },
    {
      getState: () => mockGetBuilderState(),
    },
  ),
}));

jest.mock("hooks/blockaid/useBlockaidTransaction", () => ({
  useBlockaidTransaction: () => ({ scanTransaction: mockScanTransaction }),
}));

const params: BuildBlendWithdrawParams = {
  senderAddress: "GSENDER",
  poolId: "CPOOL",
  assetId: "CASSET",
  amountRaw: BigInt(500),
  totalRaw: BigInt(800),
  collateralRaw: BigInt(300),
  plainRaw: BigInt(500),
  network: NETWORKS.PUBLIC,
  transactionFee: "0.00001",
  transactionTimeout: 180,
};

const simulate = async (overrides: Partial<BuildBlendWithdrawParams> = {}) => {
  const { result } = renderHook(() => useSimulateEarnWithdraw());
  let outcome: SimulateWithdrawResult | undefined;
  await act(async () => {
    outcome = await result.current.simulate({ ...params, ...overrides });
  });
  return outcome;
};

describe("useSimulateEarnWithdraw", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDevMode.mockReturnValue("off");
    mockGetBuilderState.mockReturnValue({ error: null });
  });

  it("fails with the pool's liquidity refusal, without building, in refused_at_review", async () => {
    mockDevMode.mockReturnValue("refused_at_review");

    expect(await simulate()).toEqual({
      ok: false,
      contractErrorCode: 1207,
      message: "HostError: Error(Contract, #1207)",
    });
    expect(mockBuildBlendWithdrawTransaction).not.toHaveBeenCalled();
    expect(mockScanTransaction).not.toHaveBeenCalled();
  });

  it("returns the prepared XDR with its scan of that XDR", async () => {
    mockBuildBlendWithdrawTransaction.mockResolvedValue("prepared-xdr");
    mockScanTransaction.mockResolvedValue({ scanned: true });

    expect(await simulate()).toEqual({
      ok: true,
      preparedXdr: "prepared-xdr",
      scanResult: { scanned: true },
    });
    expect(mockBuildBlendWithdrawTransaction).toHaveBeenCalledWith(params);
    expect(mockScanTransaction).toHaveBeenCalledWith(
      "prepared-xdr",
      "internal",
    );
  });

  // "Unable to scan", never a failed simulation.
  it("still returns the transaction, unscanned, when the scan fails", async () => {
    mockBuildBlendWithdrawTransaction.mockResolvedValue("prepared-xdr");
    const scanError = new Error("Request failed with status code 502");
    mockScanTransaction.mockRejectedValue(scanError);

    expect(await simulate()).toEqual({
      ok: true,
      preparedXdr: "prepared-xdr",
      scanResult: null,
    });
    expect(logger.error).toHaveBeenCalledWith(
      "useSimulateEarnWithdraw",
      "Transaction scan failed",
      scanError,
    );
  });

  // Blockaid scans mainnet only: elsewhere there is nothing to ask and
  // nothing to report, and Review reads no verdict as "unable to scan".
  it.each([NETWORKS.TESTNET, NETWORKS.FUTURENET])(
    "doesn't scan or report anything on %s",
    async (network) => {
      mockBuildBlendWithdrawTransaction.mockResolvedValue("prepared-xdr");

      expect(await simulate({ network })).toEqual({
        ok: true,
        preparedXdr: "prepared-xdr",
        scanResult: null,
      });
      expect(mockScanTransaction).not.toHaveBeenCalled();
      expect(logger.error).not.toHaveBeenCalled();
    },
  );

  it("returns no verdict, as null, when the scan resolves without one", async () => {
    mockBuildBlendWithdrawTransaction.mockResolvedValue("prepared-xdr");
    mockScanTransaction.mockResolvedValue(undefined);

    expect(await simulate()).toStrictEqual({
      ok: true,
      preparedXdr: "prepared-xdr",
      scanResult: null,
    });
  });

  it.each([
    ["HostError: Error(Contract, #1207)", 1207],
    ["HostError: Error(Contract, #13)", 13],
    ["Request failed with status code 502", null],
    [null, null],
  ])(
    "returns the stored failure %p with its contract code, unscanned",
    async (storedError, contractErrorCode) => {
      mockBuildBlendWithdrawTransaction.mockResolvedValue(null);
      mockGetBuilderState.mockReturnValue({ error: storedError });

      expect(await simulate()).toEqual({
        ok: false,
        contractErrorCode,
        message: storedError,
      });
      expect(mockScanTransaction).not.toHaveBeenCalled();
    },
  );

  // The guard's own text names what it compared; analytics and the decision
  // only need to know the transaction wasn't the one the app built.
  it("reports a refusal by the signing guard as an unexpected transaction", async () => {
    mockBuildBlendWithdrawTransaction.mockResolvedValue(null);
    mockGetBuilderState.mockReturnValue({
      error: "Blend withdraw auth mismatch: auth entries",
    });

    expect(await simulate()).toEqual({
      ok: false,
      contractErrorCode: null,
      message: "unexpected_transaction",
    });
    expect(mockScanTransaction).not.toHaveBeenCalled();
  });

  // The builder store logs the failed build itself; a second log here would
  // send each failure to Sentry twice.
  it("leaves logging a failed build to the builder store", async () => {
    mockBuildBlendWithdrawTransaction.mockResolvedValue(null);
    mockGetBuilderState.mockReturnValue({
      error: "HostError: Error(Contract, #1207)",
    });

    await simulate();

    expect(logger.error).not.toHaveBeenCalled();
  });

  it("is simulating only while the build runs", async () => {
    let finishBuild: (xdr: string) => void = () => {};
    mockBuildBlendWithdrawTransaction.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          finishBuild = resolve;
        }),
    );
    mockScanTransaction.mockResolvedValue({ scanned: true });
    const { result } = renderHook(() => useSimulateEarnWithdraw());
    expect(result.current.isSimulating).toBe(false);

    let pending: Promise<SimulateWithdrawResult> = Promise.resolve({
      ok: false,
      contractErrorCode: null,
      message: null,
    });
    act(() => {
      pending = result.current.simulate(params);
    });
    expect(result.current.isSimulating).toBe(true);

    await act(async () => {
      finishBuild("prepared-xdr");
      await pending;
    });
    expect(result.current.isSimulating).toBe(false);
  });
});
