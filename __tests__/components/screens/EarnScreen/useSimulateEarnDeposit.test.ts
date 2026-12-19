/* eslint-disable @fnando/consistent-import/consistent-import */
import { renderHook, act } from "@testing-library/react-native";
import { useSimulateEarnDeposit } from "components/screens/EarnScreen/hooks/useSimulateEarnDeposit";
import { NETWORKS } from "config/constants";
import { logger } from "config/logger";

const mockBuildBlendDepositTransaction = jest.fn();
const mockScanTransaction = jest.fn();
const mockGetBuilderState = jest.fn();

jest.mock("ducks/transactionBuilder", () => ({
  // The state object is built fresh on every call (not once at module-require
  // time), so it always reflects the current mock fns — matching how the
  // real zustand hook re-reads live state on every render.
  useTransactionBuilderStore: Object.assign(
    (selector?: (state: Record<string, unknown>) => unknown) => {
      const state = {
        buildBlendDepositTransaction: mockBuildBlendDepositTransaction,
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

jest.mock("hooks/useAppTranslation", () => ({
  __esModule: true,
  default: () => ({
    t: (key: string) => key,
  }),
}));

const baseParams: Parameters<
  ReturnType<typeof useSimulateEarnDeposit>["simulate"]
>[0] = {
  poolId: "CPOOL",
  assetId: "CASSET",
  amount: "10",
  decimals: 7,
  transactionFee: "0.00001",
  transactionTimeout: 30,
  network: NETWORKS.PUBLIC,
  senderAddress: "GSENDER",
};

describe("useSimulateEarnDeposit", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetBuilderState.mockReturnValue({ error: null });
  });

  it("returns the prepared XDR and scan result on a clean success", async () => {
    mockBuildBlendDepositTransaction.mockResolvedValue("prepared-xdr");
    mockScanTransaction.mockResolvedValue({ scanned: true });

    const { result } = renderHook(() => useSimulateEarnDeposit());

    let outcome;
    await act(async () => {
      outcome = await result.current.simulate(baseParams);
    });

    expect(outcome).toEqual({
      preparedXdr: "prepared-xdr",
      scanResult: { scanned: true },
    });
    expect(result.current.error).toBeNull();
    expect(result.current.isSimulating).toBe(false);
    expect(mockScanTransaction).toHaveBeenCalledWith(
      "prepared-xdr",
      "internal",
    );
  });

  // A failed scan must degrade to "unable to scan" (`scanResult:
  // undefined`) and must NOT fail the simulation itself: only the security
  // scan was unavailable, not the deposit.
  it("does not fail the simulation when the Blockaid scan throws", async () => {
    mockBuildBlendDepositTransaction.mockResolvedValue("prepared-xdr");
    const scanError = new Error("Request failed with status code 502");
    mockScanTransaction.mockRejectedValue(scanError);

    const { result } = renderHook(() => useSimulateEarnDeposit());

    let outcome;
    await act(async () => {
      outcome = await result.current.simulate(baseParams);
    });

    expect(outcome).toEqual({
      preparedXdr: "prepared-xdr",
      scanResult: undefined,
    });
    expect(result.current.error).toBeNull();
    expect(result.current.scanResult).toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      "useSimulateEarnDeposit",
      "Transaction scan failed",
      scanError,
    );
  });

  // Blockaid scans mainnet only: elsewhere there is nothing to ask and
  // nothing to report, and Review reads no verdict as "unable to scan".
  it.each([NETWORKS.TESTNET, NETWORKS.FUTURENET])(
    "doesn't scan or report anything on %s",
    async (network) => {
      mockBuildBlendDepositTransaction.mockResolvedValue("prepared-xdr");

      const { result } = renderHook(() => useSimulateEarnDeposit());

      let outcome;
      await act(async () => {
        outcome = await result.current.simulate({ ...baseParams, network });
      });

      expect(outcome).toEqual({
        preparedXdr: "prepared-xdr",
        scanResult: undefined,
      });
      expect(result.current.error).toBeNull();
      expect(mockScanTransaction).not.toHaveBeenCalled();
      expect(logger.error).not.toHaveBeenCalled();
    },
  );

  it("surfaces the builder store's own error message when the build fails", async () => {
    mockBuildBlendDepositTransaction.mockResolvedValue(null);
    mockGetBuilderState.mockReturnValue({
      error: "Supply cap exceeded for this reserve",
    });

    const { result } = renderHook(() => useSimulateEarnDeposit());

    let outcome;
    await act(async () => {
      outcome = await result.current.simulate(baseParams);
    });

    expect(outcome).toBeNull();
    expect(result.current.error).toBe("Supply cap exceeded for this reserve");
    expect(mockScanTransaction).not.toHaveBeenCalled();
  });

  // The builder store logs the build failure itself; a second log here would
  // send each failure to Sentry twice.
  it("leaves logging a failed build to the builder store", async () => {
    mockBuildBlendDepositTransaction.mockResolvedValue(null);
    mockGetBuilderState.mockReturnValue({ error: "Supply cap exceeded" });
    const errorSpy = jest.spyOn(logger, "error").mockImplementation(() => {});

    const { result } = renderHook(() => useSimulateEarnDeposit());
    await act(async () => {
      await result.current.simulate(baseParams);
    });

    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("falls back to a generic message when the build fails with no stored error", async () => {
    mockBuildBlendDepositTransaction.mockResolvedValue(null);
    mockGetBuilderState.mockReturnValue({ error: null });

    const { result } = renderHook(() => useSimulateEarnDeposit());

    let outcome;
    await act(async () => {
      outcome = await result.current.simulate(baseParams);
    });

    expect(outcome).toBeNull();
    expect(result.current.error).toBe("earnAmount.errors.simulationFailed");
  });

  // A settings change rebuilds the deposit while Review is open. Its banner
  // reads this verdict, and no verdict reads as "unable to scan", so clearing
  // it while the rebuild runs flashed "Proceed with caution".
  it("keeps the previous verdict while a rebuild runs, then replaces it", async () => {
    mockBuildBlendDepositTransaction.mockResolvedValue("prepared-xdr");
    mockScanTransaction.mockResolvedValueOnce({ scanned: "first" });
    const { result } = renderHook(() => useSimulateEarnDeposit());
    await act(async () => {
      await result.current.simulate(baseParams);
    });

    let resolveRebuild: (xdr: string) => void = () => {};
    mockBuildBlendDepositTransaction.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          resolveRebuild = resolve;
        }),
    );
    mockScanTransaction.mockResolvedValueOnce({ scanned: "second" });
    let rebuild: Promise<unknown> = Promise.resolve();
    act(() => {
      rebuild = result.current.simulate(baseParams);
    });

    expect(result.current.isSimulating).toBe(true);
    expect(result.current.scanResult).toEqual({ scanned: "first" });

    await act(async () => {
      resolveRebuild("rebuilt-xdr");
      await rebuild;
    });

    expect(result.current.scanResult).toEqual({ scanned: "second" });
  });

  it("drops the previous verdict when the rebuild fails", async () => {
    mockBuildBlendDepositTransaction.mockResolvedValueOnce("prepared-xdr");
    mockScanTransaction.mockResolvedValueOnce({ scanned: "first" });
    const { result } = renderHook(() => useSimulateEarnDeposit());
    await act(async () => {
      await result.current.simulate(baseParams);
    });

    mockBuildBlendDepositTransaction.mockResolvedValueOnce(null);
    await act(async () => {
      await result.current.simulate(baseParams);
    });

    expect(result.current.scanResult).toBeUndefined();
  });

  it("resets isSimulating to false after settling", async () => {
    mockBuildBlendDepositTransaction.mockResolvedValue("prepared-xdr");
    mockScanTransaction.mockResolvedValue(undefined);

    const { result } = renderHook(() => useSimulateEarnDeposit());

    await act(async () => {
      await result.current.simulate(baseParams);
    });

    expect(result.current.isSimulating).toBe(false);
  });
});
