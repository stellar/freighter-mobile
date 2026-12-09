/* eslint-disable @fnando/consistent-import/consistent-import */
import { Asset, Keypair, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { renderHook, act } from "@testing-library/react-hooks";
import BigNumber from "bignumber.js";
import { SwapTxMismatchError } from "components/screens/SwapScreen/helpers/decodeSwapTx";
import { SwapSetupAnswerError } from "components/screens/SwapScreen/helpers/quoteErrors";
import { useSwapTransaction } from "components/screens/SwapScreen/hooks/useSwapTransaction";
import { AnalyticsEvent } from "config/analyticsConfig";
import { NETWORKS } from "config/constants";
import { TokenTypeWithCustomToken } from "config/types";
import type { ActiveAccount } from "ducks/auth";
import { useSwapStore } from "ducks/swap";

const mockSignTransaction = jest.fn();
const mockSubmitTransaction = jest.fn();
const mockBuildSwapTransaction = jest.fn();
const mockShowToast = jest.fn();
const mockTrackTransactionError = jest.fn();
const mockTrackSwapSuccess = jest.fn();
const mockTrack = jest.fn();
const mockScanTransaction = jest.fn().mockResolvedValue({});
const mockGetBuilderState = jest.fn();

jest.mock("ducks/transactionBuilder", () => ({
  useTransactionBuilderStore: Object.assign(
    () => ({
      buildSwapTransaction: mockBuildSwapTransaction,
      signTransaction: mockSignTransaction,
      submitTransaction: mockSubmitTransaction,
    }),
    {
      getState: () => mockGetBuilderState(),
    },
  ),
}));

// Volume telemetry's identity classification / price snapshot runs
// unconditionally at the top of executeSwap, on every path (success,
// failure, quote-expired, signing failure) — these dependencies need a
// mock even for tests that only care about the pre-existing toast/analytics
// contract.
jest.mock("ducks/balances", () => ({
  useBalancesStore: { getState: () => ({ balances: {} }) },
}));
jest.mock("ducks/remoteConfig", () => ({
  useRemoteConfigStore: { getState: () => ({}) },
}));
// The prices store backs the receive card's fiat line for a NON-held
// destination, which carries no `currentPrice` of its own. Mutated per-test.
let mockPricesByNetwork: Record<string, unknown> = {};
jest.mock("ducks/prices", () => ({
  usePricesStore: {
    getState: () => ({ pricesByNetwork: mockPricesByNetwork }),
  },
}));
// Stubs the network boundary only — startConfirmationPriceSnapshot itself
// runs for real, so its cancel()/resolve() contract is still exercised.
const mockFetchTokenPrices = jest.fn().mockResolvedValue({});
jest.mock("services/backend", () => ({
  fetchTokenPrices: (...args: unknown[]) => mockFetchTokenPrices(...args),
}));
// `signTransaction` is mocked to return the literal string "signed-xdr" in
// most of this file's tests, which isn't parseable XDR — stub
// TransactionBuilder.fromXdr (used only on the settled-swap success path,
// to find the pathPaymentStrictSend operation index) rather than construct
// real transaction XDR in every fixture.
jest.mock("@stellar/stellar-sdk", () => {
  const actual = jest.requireActual("@stellar/stellar-sdk");
  return {
    ...actual,
    TransactionBuilder: {
      ...actual.TransactionBuilder,
      fromXdr: jest.fn(() => ({ operations: [] })),
    },
  };
});

const DEFAULT_SWAP_SETTINGS = {
  swapFee: "100",
  swapTimeout: "30",
  swapSlippage: "0.5",
};
let mockSwapSettings = DEFAULT_SWAP_SETTINGS;
jest.mock("ducks/swapSettings", () => ({
  useSwapSettingsStore: Object.assign(() => ({}), {
    getState: () => mockSwapSettings,
  }),
}));

jest.mock("ducks/history", () => ({
  useHistoryStore: () => ({ fetchAccountHistory: jest.fn() }),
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

jest.mock("providers/ToastProvider", () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

jest.mock("services/analytics", () => ({
  analytics: {
    track: jest.fn((...args) => mockTrack(...args)),
    trackTransactionError: jest.fn((...args) =>
      mockTrackTransactionError(...args),
    ),
    trackSwapSuccess: jest.fn((...args) => mockTrackSwapSuccess(...args)),
    trackInternalSignedTransaction: jest.fn(),
    trackInternalSignedTransactionRejected: jest.fn(),
    trackInternalSignedTransactionError: jest.fn(),
  },
}));

const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC = `USDC:${USDC_ISSUER}`;
const QUOTED_ROUTE = {
  source: "lifi",
  fromAmount: "1",
  toAmount: "2.5",
  paths: [{ share: "1", hops: [{ venue: "Aquarius", from: "XLM", to: USDC }] }],
  fees: [],
};

const mockNavigation = {
  reset: jest.fn(),
} as unknown as Parameters<typeof useSwapTransaction>[0]["navigation"];

const baseParams: Parameters<typeof useSwapTransaction>[0] = {
  // Source and destination amounts use distinct values so payload
  // assertions can detect a silent source/dest swap regression — using
  // "1" for both would let `sourceAmount` and `destAmount` be transposed
  // without any test failing.
  sourceAmount: "1",
  sourceBalance: { tokenCode: "XLM", token: { type: "native" } } as never,
  destinationTokenInput: {
    tokenCode: "USDC",
    token: {
      code: "USDC",
      type: "credit_alphanum4",
      issuer: { key: USDC_ISSUER },
    },
  } as never,
  pathResult: {
    route: QUOTED_ROUTE,
    destinationAmount: "2.5",
    destinationAmountMin: "2.4",
    quoteKey: "quote-key",
  } as never,
  currentQuoteKey: "quote-key",
  account: {
    publicKey: "GACCOUNT",
    privateKey: "SA...",
  } as ActiveAccount,
  network: NETWORKS.PUBLIC,
  navigation: mockNavigation,
  recommendedFee: "",
};

/** submitTransaction now resolves with the attempt's own outcome. */
const submitOk = (resultXdr: string | null = null) => ({
  hash: "tx-hash",
  resultXdr,
  error: null,
  resultCodes: null,
  httpStatus: null,
  isProtocolAnswer: false,
});

const submitFailed = (
  overrides: Partial<{
    error: string | null;
    resultCodes: { transaction?: string; operations?: string[] } | null;
    httpStatus: number | null;
    isProtocolAnswer: boolean;
  }> = {},
) => ({
  hash: null,
  resultXdr: null,
  error: "Submit error from store",
  resultCodes: null,
  httpStatus: null,
  isProtocolAnswer: false,
  ...overrides,
});

describe("useSwapTransaction", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetBuilderState.mockReturnValue({
      error: "Submit error from store",
      transactionXDR: "xdr",
    });
    mockSwapSettings = DEFAULT_SWAP_SETTINGS;
    mockBuildSwapTransaction.mockResolvedValue({ xdr: "xdr", review: {} });
    mockPricesByNetwork = {};
    act(() => {
      useSwapStore.getState().resetSwap();
    });
  });

  describe("executeSwap rejection contract", () => {
    it("does NOT reject when submitTransaction returns null (failure)", async () => {
      // submitTransaction resolves with a hash-less outcome on failure - the
      // hook reads the error off that outcome and throws inside the try,
      // where the catch handles toast / analytics. The catch must NOT
      // rethrow, otherwise SwapAmountScreen's fire-and-forget call site would
      // surface an unhandled promise rejection at the global handler.
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(submitFailed());

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      // Should resolve, not reject.
      let didReject = false;
      await act(async () => {
        await result.current.executeSwap().catch(() => {
          didReject = true;
        });
      });

      expect(didReject).toBe(false);
      // Side effects should still run despite no rethrow.
      expect(mockTrackTransactionError).toHaveBeenCalledWith(
        expect.objectContaining({
          isSwap: true,
          sourceToken: "XLM",
          destToken: "USDC",
          sourceAmount: "1",
          destAmount: "2.5",
        }),
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error" }),
      );
    });

    it("does NOT reject when submitTransaction throws synchronously", async () => {
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockRejectedValue(new Error("Submit failed"));

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      let didReject = false;
      await act(async () => {
        await result.current.executeSwap().catch(() => {
          didReject = true;
        });
      });

      expect(didReject).toBe(false);
      // Failure-path analytics still carry the swap context on a synchronous
      // throw — a regression that strips the payload on this branch alone
      // would have gone unnoticed without an explicit assertion.
      expect(mockTrackTransactionError).toHaveBeenCalledWith(
        expect.objectContaining({
          isSwap: true,
          sourceToken: "XLM",
          destToken: "USDC",
          sourceAmount: "1",
          destAmount: "2.5",
        }),
      );
      // A throw out of submitTransaction itself (the debug forced-failure
      // override) never reached the network, so the event carries no
      // attempted volume — and in particular is not bucketed as `transport`,
      // which means "submitted, but no verdict came back".
      const [payload] = mockTrackTransactionError.mock.calls[0] as [
        { volume?: unknown },
      ];
      expect(payload.volume).toBeUndefined();
      expect(mockShowToast).toHaveBeenCalled();
    });

    it("does NOT reject when signTransaction returns null, and emits swap.failed without volume data", async () => {
      mockSignTransaction.mockReturnValue(null);

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      let didReject = false;
      await act(async () => {
        await result.current.executeSwap().catch(() => {
          didReject = true;
        });
      });

      expect(didReject).toBe(false);
      // A signing failure is still the flow's outcome, so swap.failed fires —
      // but it never reached the network, so there is no attempted volume to
      // report and `volume` is absent. The user still sees a toast.
      expect(mockTrackTransactionError).toHaveBeenCalledTimes(1);
      const [failurePayload] = mockTrackTransactionError.mock.calls[0] as [
        { volume?: unknown; isSwap?: boolean },
      ];
      expect(failurePayload.isSwap).toBe(true);
      expect(failurePayload.volume).toBeUndefined();
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error" }),
      );
    });

    it("issues no confirmation price fetch at all when signing fails pre-submit", async () => {
      mockSignTransaction.mockReturnValue(null);

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      await act(async () => {
        await result.current.executeSwap();
      });

      // The snapshot starts only once signing has succeeded, so a signing
      // failure never issues a price request it would just have to abort.
      expect(mockFetchTokenPrices).not.toHaveBeenCalled();
    });

    it("starts the confirmation price fetch only after signing succeeds", async () => {
      const callOrder: string[] = [];
      mockSignTransaction.mockImplementation(() => {
        callOrder.push("sign");
        return "signed-xdr";
      });
      mockFetchTokenPrices.mockImplementation(() => {
        callOrder.push("fetchPrices");
        return Promise.resolve({});
      });
      mockSubmitTransaction.mockImplementation(() => {
        callOrder.push("submit");
        return Promise.resolve(submitOk());
      });

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      await act(async () => {
        await result.current.executeSwap();
      });

      // Prices are snapshotted as close to execution as possible: after
      // signing, immediately before submission.
      expect(callOrder).toEqual(["sign", "fetchPrices", "submit"]);
    });

    it("resolves successfully on a successful swap (sanity check)", async () => {
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(submitOk());

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      await act(async () => {
        await result.current.executeSwap();
      });

      expect(mockTrackSwapSuccess).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceToken: "XLM",
          destToken: "USDC",
          sourceAmount: "1",
          destAmount: "2.5",
          isSwap: true,
        }),
      );
      expect(mockTrackTransactionError).not.toHaveBeenCalled();
    });
  });

  describe("setupSwapTransaction — /swap/tx request", () => {
    it("sends the quoted route with the user's slippage, timeout and fee", async () => {
      const { result } = renderHook(() => useSwapTransaction(baseParams));

      await act(async () => {
        await result.current.setupSwapTransaction();
      });

      expect(mockBuildSwapTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          request: {
            network: NETWORKS.PUBLIC,
            account: "GACCOUNT",
            source: "lifi",
            fromAsset: "XLM",
            toAsset: USDC,
            amount: "1",
            // toAmount 2.5 at the settings mock's 0.5% slippage.
            minOut: "2.4875000",
            slippage: "0.5",
            timeout: "30",
            fee: "100",
            paths: QUOTED_ROUTE.paths,
          },
        }),
      );
      expect(mockScanTransaction).toHaveBeenCalledWith("xdr", "internal");
      // The scan result is tied to the transaction it scanned.
      expect(result.current.scannedTransactionXDR).toBe("xdr");
    });
  });

  describe("setupSwapTransaction — fee by route", () => {
    const requestFee = () =>
      (
        mockBuildSwapTransaction.mock.calls[0][0] as {
          request: { fee: string };
        }
      ).request.fee;

    it("sends the per-op recommended fee for a LI.FI route, not the op-count total", async () => {
      // The store holds recommended × 2 (a new-trustline classic swap is two
      // ops); LI.FI builds one op and charges the whole fee as inclusion.
      mockSwapSettings = { ...DEFAULT_SWAP_SETTINGS, swapFee: "0.00002" };
      const { result } = renderHook(() =>
        useSwapTransaction({ ...baseParams, recommendedFee: "0.00001" }),
      );

      await act(async () => {
        await result.current.setupSwapTransaction();
      });

      expect(requestFee()).toBe("0.00001");
    });

    it("never sends more than the frozen total the balance check reserved", async () => {
      // The store's fee is frozen once an amount is entered (Max is sized
      // from it); a recommendation that rose since must not exceed it.
      mockSwapSettings = { ...DEFAULT_SWAP_SETTINGS, swapFee: "0.00002" };
      const { result } = renderHook(() =>
        useSwapTransaction({ ...baseParams, recommendedFee: "0.00005" }),
      );

      await act(async () => {
        await result.current.setupSwapTransaction();
      });

      expect(requestFee()).toBe("0.00002");
    });

    it("sends the op-count total for a classic route", async () => {
      mockSwapSettings = { ...DEFAULT_SWAP_SETTINGS, swapFee: "0.00002" };
      const { result } = renderHook(() =>
        useSwapTransaction({
          ...baseParams,
          pathResult: {
            ...baseParams.pathResult,
            route: { ...QUOTED_ROUTE, source: "classic" },
          } as never,
          recommendedFee: "0.00001",
        }),
      );

      await act(async () => {
        await result.current.setupSwapTransaction();
      });

      expect(requestFee()).toBe("0.00002");
    });

    it("sends a user-set fee as typed whatever the route", async () => {
      mockSwapSettings = {
        ...DEFAULT_SWAP_SETTINGS,
        swapFee: "0.0005",
        feeManuallyChanged: true,
      } as never;
      const { result } = renderHook(() =>
        useSwapTransaction({ ...baseParams, recommendedFee: "0.00001" }),
      );

      await act(async () => {
        await result.current.setupSwapTransaction();
      });

      expect(requestFee()).toBe("0.0005");
    });
  });

  describe("setupSwapTransaction — quote freshness", () => {
    it("refuses to build from a quote for other inputs", async () => {
      const { result } = renderHook(() =>
        useSwapTransaction({ ...baseParams, currentQuoteKey: "newer-key" }),
      );

      await act(async () => {
        await expect(result.current.setupSwapTransaction()).rejects.toThrow(
          "swapScreen.errors.quoteExpired",
        );
      });

      expect(mockBuildSwapTransaction).not.toHaveBeenCalled();
    });
  });

  describe("setupSwapTransaction — minOut", () => {
    it("rounds the minOut down, so it never exceeds LI.FI's truncated minimum", async () => {
      mockSwapSettings = {
        ...DEFAULT_SWAP_SETTINGS,
        swapSlippage: 1 as unknown as string,
      };
      const params = {
        ...baseParams,
        pathResult: {
          ...(baseParams.pathResult as object),
          route: { ...QUOTED_ROUTE, toAmount: "1.0000001" },
        } as never,
      };
      const { result } = renderHook(() => useSwapTransaction(params));

      await act(async () => {
        await result.current.setupSwapTransaction();
      });

      expect(mockBuildSwapTransaction.mock.calls[0][0].request.minOut).toBe(
        "0.9900000",
      );
    });

    it("rounds the minOut to a contract token's own decimals and sends its contract ID", async () => {
      const token = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
      mockSwapSettings = {
        ...DEFAULT_SWAP_SETTINGS,
        swapSlippage: 1 as unknown as string,
      };
      const params = {
        ...baseParams,
        destinationTokenInput: {
          tokenCode: "TKN",
          contractId: token,
          decimals: 18,
          token: { code: "TKN", type: "custom_token", issuer: { key: token } },
        } as never,
        pathResult: {
          ...(baseParams.pathResult as object),
          route: { ...QUOTED_ROUTE, toAmount: "1.000000000000000001" },
        } as never,
      };
      const { result } = renderHook(() => useSwapTransaction(params));

      await act(async () => {
        await result.current.setupSwapTransaction();
      });

      expect(mockBuildSwapTransaction.mock.calls[0][0].request).toMatchObject({
        toAsset: token,
        minOut: "0.990000000000000000",
      });
    });

    it("sends a 6-decimal amount sold and an 18-decimal minOut for a 6 → 18 decimal swap", async () => {
      const sold = "CC64WBDGS6QQP22QTTIACYIXT3WF7BBQEYOQPLTP7GTKYY7PZ74QYGSL";
      const bought = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
      mockSwapSettings = {
        ...DEFAULT_SWAP_SETTINGS,
        swapSlippage: 1 as unknown as string,
      };
      const params = {
        ...baseParams,
        sourceAmount: "1.123456",
        sourceBalance: {
          tokenCode: "SIX",
          contractId: sold,
          decimals: 6,
          token: { code: "SIX", type: "custom_token", issuer: { key: sold } },
        } as never,
        destinationTokenInput: {
          tokenCode: "EIGHTEEN",
          contractId: bought,
          decimals: 18,
          token: {
            code: "EIGHTEEN",
            type: "custom_token",
            issuer: { key: bought },
          },
        } as never,
        pathResult: {
          ...(baseParams.pathResult as object),
          route: { ...QUOTED_ROUTE, toAmount: "2.123456789012345678" },
        } as never,
      };
      const { result } = renderHook(() => useSwapTransaction(params));

      await act(async () => {
        await result.current.setupSwapTransaction();
      });

      expect(mockBuildSwapTransaction.mock.calls[0][0].request).toMatchObject({
        fromAsset: sold,
        toAsset: bought,
        amount: "1.123456",
        minOut: "2.102222221122222221",
      });
    });
  });

  describe("setupSwapTransaction — superseded while running", () => {
    const deferred = <T>() => {
      let resolve: (value: T) => void = () => {};
      const promise = new Promise<T>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    };

    it("discards a build whose amount was edited while it ran", async () => {
      const build = deferred<{ xdr: string; review: object }>();
      mockBuildSwapTransaction.mockReturnValue(build.promise);
      const { result, rerender } = renderHook(
        (props: typeof baseParams) => useSwapTransaction(props),
        { initialProps: baseParams },
      );

      let setup: Promise<unknown> = Promise.resolve();
      act(() => {
        setup = result.current.setupSwapTransaction();
      });
      rerender({ ...baseParams, sourceAmount: "2", currentQuoteKey: "2-key" });

      await act(async () => {
        build.resolve({ xdr: "xdr", review: {} });
        await expect(setup).resolves.toEqual({ superseded: true });
      });

      expect(mockScanTransaction).not.toHaveBeenCalled();
    });

    it("discards a build whose slippage setting changed while it ran", async () => {
      const build = deferred<{ xdr: string; review: object }>();
      mockBuildSwapTransaction.mockReturnValue(build.promise);
      const { result } = renderHook(() => useSwapTransaction(baseParams));

      let setup: Promise<unknown> = Promise.resolve();
      act(() => {
        setup = result.current.setupSwapTransaction();
      });
      mockSwapSettings = { ...DEFAULT_SWAP_SETTINGS, swapSlippage: "3" };

      await act(async () => {
        build.resolve({ xdr: "xdr", review: {} });
        await expect(setup).resolves.toEqual({ superseded: true });
      });

      expect(mockScanTransaction).not.toHaveBeenCalled();
    });

    it("does not apply a scan for a transaction a newer build replaced", async () => {
      const scan = deferred<object>();
      mockScanTransaction.mockReturnValueOnce(scan.promise);
      const { result } = renderHook(() => useSwapTransaction(baseParams));

      let setup: Promise<unknown> = Promise.resolve();
      act(() => {
        setup = result.current.setupSwapTransaction();
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockScanTransaction).toHaveBeenCalledWith("xdr", "internal");
      mockGetBuilderState.mockReturnValue({ transactionXDR: "newer-xdr" });

      await act(async () => {
        scan.resolve({ validation: { result_type: "Malicious" } });
        await expect(setup).resolves.toEqual({ superseded: true });
      });

      expect(result.current.transactionScanResult).toBeUndefined();
    });
  });

  describe("setupSwapTransaction — build failures", () => {
    const apiError = (status: number) => ({
      message: `status ${status}`,
      status,
      isNetworkError: false,
    });

    it("treats a 409 as an expired quote: tracks it and re-quotes", async () => {
      mockBuildSwapTransaction.mockRejectedValue(apiError(409));
      const { findSwapPath: realFindSwapPath } = useSwapStore.getState();
      const findSwapPath = jest.fn();
      act(() => {
        useSwapStore.setState({ findSwapPath });
      });

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      try {
        await act(async () => {
          await expect(
            result.current.setupSwapTransaction(),
          ).rejects.toBeInstanceOf(SwapSetupAnswerError);
        });
      } finally {
        act(() => {
          useSwapStore.setState({ findSwapPath: realFindSwapPath });
        });
      }

      expect(mockTrack).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_QUOTE_EXPIRED,
        {
          from_asset_code: "XLM",
          to_asset_code: "USDC",
          result_code: "quote_moved",
        },
      );
      expect(findSwapPath).toHaveBeenCalledWith(
        expect.objectContaining({ sourceAmount: "1", publicKey: "GACCOUNT" }),
      );
      expect(mockScanTransaction).not.toHaveBeenCalled();
    });

    it("names a code-less contract destination by its full contract id when the quote expires", async () => {
      mockBuildSwapTransaction.mockRejectedValue(apiError(409));
      const codeless =
        "CBI7UCH5KGSVQRO5H4SUCZUTZABCITZLRHQQZTWL2TK4RZ72TAR6IHRV";
      const { findSwapPath: realFindSwapPath } = useSwapStore.getState();
      act(() => {
        useSwapStore.setState({ findSwapPath: jest.fn() });
      });
      const params = {
        ...baseParams,
        destinationTokenInput: {
          tokenCode: "CBI7...IHRV",
          contractId: codeless,
          decimals: 7,
          token: {
            code: "CBI7...IHRV",
            type: "custom_token",
            issuer: { key: codeless },
          },
        } as never,
      };

      const { result } = renderHook(() => useSwapTransaction(params));
      try {
        await act(async () => {
          await expect(
            result.current.setupSwapTransaction(),
          ).rejects.toBeInstanceOf(SwapSetupAnswerError);
        });
      } finally {
        act(() => {
          useSwapStore.setState({ findSwapPath: realFindSwapPath });
        });
      }

      expect(mockTrack).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_QUOTE_EXPIRED,
        expect.objectContaining({ to_asset_code: codeless }),
      );
    });

    it("shows a rejected request (400) with a translated message", async () => {
      mockBuildSwapTransaction.mockRejectedValue(apiError(400));

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      let failure: unknown;
      await act(async () => {
        failure = await result.current.setupSwapTransaction().catch((e) => e);
      });
      // An answer, not a fault: the screen doesn't report it.
      expect(failure).toBeInstanceOf(SwapSetupAnswerError);
      expect((failure as Error).message).toBe(
        "swapScreen.errors.failedToSetupTransaction",
      );
    });

    it("shows a transaction that does not match the request with a translated message", async () => {
      mockBuildSwapTransaction.mockRejectedValue(
        new SwapTxMismatchError("path payment"),
      );

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      await act(async () => {
        await expect(result.current.setupSwapTransaction()).rejects.toThrow(
          "swapScreen.errors.swapTransactionMismatch",
        );
      });
    });

    it("shows a backend outage as swaps unavailable", async () => {
      mockBuildSwapTransaction.mockRejectedValue(apiError(503));

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      await act(async () => {
        await expect(result.current.setupSwapTransaction()).rejects.toThrow(
          "swapScreen.errors.swapsUnavailable",
        );
      });

      expect(mockTrack).not.toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_QUOTE_EXPIRED,
        expect.anything(),
      );
    });
  });

  describe("SWAP_TRUSTLINE_ADDED analytics", () => {
    beforeEach(() => {
      mockTrack.mockClear();
    });

    it("fires SWAP_TRUSTLINE_ADDED when the built transaction adds the trustline", async () => {
      act(() => {
        useSwapStore.setState({
          destinationToken: {
            id: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
            tokenCode: "USDC",
            issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
            decimals: 7,
            tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
            // The transaction, not the picker's guess, decides.
            requiresTrustline: false,
          },
        } as never);
      });
      mockGetBuilderState.mockReturnValue({
        swapReview: { addsTrustline: true },
      });

      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(submitOk());

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      await act(async () => {
        await result.current.executeSwap();
      });

      expect(mockTrack).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_TRUSTLINE_ADDED,
        expect.objectContaining({
          asset_code: "USDC",
          asset_issuer: expect.any(String),
        }),
      );
    });

    it("does NOT fire SWAP_TRUSTLINE_ADDED when the built transaction adds no trustline", async () => {
      act(() => {
        useSwapStore.setState({
          destinationToken: {
            id: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
            tokenCode: "USDC",
            issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
            decimals: 7,
            tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
            requiresTrustline: true,
          },
        } as never);
      });
      mockGetBuilderState.mockReturnValue({
        swapReview: { addsTrustline: false },
      });

      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(submitOk());

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      await act(async () => {
        await result.current.executeSwap();
      });

      expect(mockTrack).not.toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_TRUSTLINE_ADDED,
        expect.anything(),
      );
    });
  });

  describe("confirmation snapshot cached_display fallback", () => {
    /** A TransactionResult XDR whose single op settled a pathPaymentStrictSend. */
    const settledResultXdr = (stroops: string): string => {
      const simple = new xdr.SimplePaymentResult({
        destination: xdr.PublicKey.publicKeyTypeEd25519(
          Keypair.random().rawPublicKey(),
        ),
        asset: Asset.native().toXdrObject(),
        amount: BigInt(stroops),
      });
      const opResult = xdr.OperationResult.opInner(
        xdr.OperationResultTr.pathPaymentStrictSend(
          xdr.PathPaymentStrictSendResult.pathPaymentStrictSendSuccess(
            new xdr.PathPaymentStrictSendResultSuccess({
              offers: [],
              last: simple,
            }),
          ),
        ),
      );
      return new xdr.TransactionResult({
        feeCharged: BigInt("100"),
        result: xdr.TransactionResultResult.txSuccess([opResult]),
        ext: xdr.TransactionResultExt.v0(),
      }).toXdr("base64");
    };

    it("prices a non-held destination from the display prices store, not the priceless shim", async () => {
      // A non-held destination is the descriptorAsPathBalance shim: it has a
      // token identity but deliberately no `currentPrice`. The receive card
      // still shows a fiat value, sourced from the prices store — so when the
      // confirmation fetch fails and the snapshot falls back to
      // cached_display, the destination leg must price from that same store
      // rather than reporting no_price.
      mockPricesByNetwork = {
        [NETWORKS.PUBLIC]: {
          XLM: { currentPrice: new BigNumber("0.5") },
          [`USDC:${USDC_ISSUER}`]: { currentPrice: new BigNumber("1.5") },
        },
      };
      mockFetchTokenPrices.mockRejectedValue(new Error("prices unavailable"));

      const resultXdr = settledResultXdr("50000000"); // 5 units
      (TransactionBuilder.fromXdr as unknown as jest.Mock).mockReturnValueOnce({
        operations: [{ type: "pathPaymentStrictSend" }],
      });

      mockSignTransaction.mockReturnValue("signed-xdr");
      // The settled result rides on the attempt's own outcome, not the store.
      mockSubmitTransaction.mockResolvedValue(submitOk(resultXdr));

      const { result } = renderHook(() =>
        useSwapTransaction({
          ...baseParams,
          sourceBalance: {
            tokenCode: "XLM",
            token: { type: "native", code: "XLM" },
            currentPrice: new BigNumber("0.5"),
          } as never,
          destinationTokenInput: {
            tokenCode: "USDC",
            token: {
              code: "USDC",
              issuer: { key: USDC_ISSUER },
              type: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
            },
          } as never,
        }),
      );

      await act(async () => {
        await result.current.executeSwap();
      });

      expect(mockTrackSwapSuccess).toHaveBeenCalledTimes(1);
      const [payload] = mockTrackSwapSuccess.mock.calls[0] as [
        { volume: Record<string, unknown> },
      ];
      expect(payload.volume).toMatchObject({
        priceFreshness: "cached_display",
        toAmountUsdStatus: "ok",
        toAmount: 5,
        toAmountUsd: 7.5,
        toAmountUsdRate: 1.5,
      });
    });
  });

  describe("Close during submit (store reset mid-flight)", () => {
    // Closing the processing screen unmounts the swap screen, whose cleanup
    // resets the transaction store and the swap settings. The store's
    // requestId guard then refuses to write this attempt's result, so
    // anything the terminal event reads from the store afterwards is gone.
    // The emit path reads the attempt's own returned outcome instead.
    const emptyBuilderState = {
      error: null,
      submitErrorResultCodes: null,
    };

    it("still reports the settled destination amount for a successful swap", () => {
      const resultXdr = (() => {
        const simple = new xdr.SimplePaymentResult({
          destination: xdr.PublicKey.publicKeyTypeEd25519(
            Keypair.random().rawPublicKey(),
          ),
          asset: Asset.native().toXdrObject(),
          amount: BigInt("50000000"),
        });
        return new xdr.TransactionResult({
          feeCharged: BigInt("100"),
          result: xdr.TransactionResultResult.txSuccess([
            xdr.OperationResult.opInner(
              xdr.OperationResultTr.pathPaymentStrictSend(
                xdr.PathPaymentStrictSendResult.pathPaymentStrictSendSuccess(
                  new xdr.PathPaymentStrictSendResultSuccess({
                    offers: [],
                    last: simple,
                  }),
                ),
              ),
            ),
          ]),
          ext: xdr.TransactionResultExt.v0(),
        }).toXdr("base64");
      })();

      // The store has been reset: it holds none of this attempt's result.
      mockGetBuilderState.mockReturnValue(emptyBuilderState);
      (TransactionBuilder.fromXdr as unknown as jest.Mock).mockReturnValueOnce({
        operations: [{ type: "pathPaymentStrictSend" }],
      });
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(submitOk(resultXdr));

      return (async () => {
        const { result } = renderHook(() => useSwapTransaction(baseParams));
        await act(async () => {
          await result.current.executeSwap();
        });

        const [payload] = mockTrackSwapSuccess.mock.calls[0] as [
          { volume: Record<string, unknown>; allowedSlippage?: string },
        ];
        expect(payload.volume).toMatchObject({ toAmount: 5 });
        expect(payload.volume.toAmountUsdStatus).not.toBe("error");
        // Read before the await, so the screen's reset-to-defaults on unmount
        // can't replace it with the default tolerance.
        expect(payload.allowedSlippage).toBe("0.5");
      })();
    });

    it("still classifies a rejected swap instead of falling back to transport", async () => {
      mockGetBuilderState.mockReturnValue(emptyBuilderState);
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(
        submitFailed({
          error: "tx_failed",
          resultCodes: {
            transaction: "tx_failed",
            operations: ["op_underfunded"],
          },
          httpStatus: 400,
          isProtocolAnswer: true,
        }),
      );

      const { result } = renderHook(() => useSwapTransaction(baseParams));
      await act(async () => {
        await result.current.executeSwap().catch(() => {});
      });

      expect(mockTrackTransactionError).toHaveBeenCalledWith(
        expect.objectContaining({
          errorCode: "op_underfunded",
          volume: expect.objectContaining({
            reasonCode: "op_underfunded",
            failureCategory: "balance",
          }),
        }),
      );
    });
  });

  describe("swap.completed entry source", () => {
    it("keeps the entry source when the store is reset mid-submission", async () => {
      // SwapAmountScreen's unmount cleanup calls resetSwap(), so navigating
      // away while the transaction is in flight used to drop `source` from
      // swap.completed. The tag must be captured at submit time, like every
      // other payload field.
      act(() => {
        useSwapStore.getState().setEntrySource("token_details");
      });

      mockSignTransaction.mockReturnValue("signed-xdr");
      let resolveSubmit!: (outcome: ReturnType<typeof submitOk>) => void;
      mockSubmitTransaction.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveSubmit = resolve;
          }),
      );

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      let swapPromise!: Promise<void>;
      act(() => {
        swapPromise = result.current.executeSwap();
      });

      // The user navigates away: the screen unmounts and resets the store
      // while the submission is still in flight.
      act(() => {
        useSwapStore.getState().resetSwap();
      });

      await act(async () => {
        resolveSubmit(submitOk());
        await swapPromise;
      });

      expect(mockTrackSwapSuccess).toHaveBeenCalledWith(
        expect.objectContaining({ source: "token_details" }),
      );
    });

    it("omits source when the swap was not entered from the detail view", async () => {
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(submitOk());

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      await act(async () => {
        await result.current.executeSwap();
      });

      expect(mockTrackSwapSuccess).toHaveBeenCalledWith(
        expect.objectContaining({ source: undefined }),
      );
    });
  });

  // Every swap event says where the swap was opened from, as the
  // extension's do: the swap inside Earn reports "earn".
  describe("the entry source on the swap's other events", () => {
    beforeEach(() => {
      act(() => {
        useSwapStore.getState().setEntrySource("earn");
      });
    });

    it("tags swap.trustline_added", async () => {
      act(() => {
        useSwapStore.setState({
          destinationToken: {
            id: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
            tokenCode: "USDC",
            issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
            decimals: 7,
            tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
            requiresTrustline: true,
          },
        } as never);
      });
      // The built transaction decides whether it adds a trustline.
      mockGetBuilderState.mockReturnValue({
        swapReview: { addsTrustline: true },
      });
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(submitOk());

      const { result } = renderHook(() => useSwapTransaction(baseParams));
      await act(async () => {
        await result.current.executeSwap();
      });

      expect(mockTrack).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_TRUSTLINE_ADDED,
        expect.objectContaining({ source: "earn" }),
      );
    });

    it("tags swap.quote_expired and the swap.failed that goes with it", async () => {
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(
        submitFailed({
          error: "tx_failed",
          resultCodes: {
            transaction: "tx_failed",
            operations: ["op_under_dest_min"],
          },
          httpStatus: 400,
          isProtocolAnswer: true,
        }),
      );

      const { result } = renderHook(() => useSwapTransaction(baseParams));
      await act(async () => {
        await result.current.executeSwap();
      });

      expect(mockTrack).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_QUOTE_EXPIRED,
        expect.objectContaining({ source: "earn" }),
      );
      expect(mockTrackTransactionError).toHaveBeenCalledWith(
        expect.objectContaining({ source: "earn" }),
      );
    });

    it("tags swap.failed for a rejected swap", async () => {
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(
        submitFailed({
          error: "tx_failed",
          resultCodes: {
            transaction: "tx_failed",
            operations: ["op_underfunded"],
          },
          httpStatus: 400,
          isProtocolAnswer: true,
        }),
      );

      const { result } = renderHook(() => useSwapTransaction(baseParams));
      await act(async () => {
        await result.current.executeSwap();
      });

      expect(mockTrackTransactionError).toHaveBeenCalledWith(
        expect.objectContaining({ source: "earn" }),
      );
    });

    it("tags swap.failed when signing fails", async () => {
      mockSignTransaction.mockReturnValue(null);

      const { result } = renderHook(() => useSwapTransaction(baseParams));
      await act(async () => {
        await result.current.executeSwap();
      });

      expect(mockTrackTransactionError).toHaveBeenCalledWith(
        expect.objectContaining({ source: "earn" }),
      );
    });

    it("tags the swap.quote_expired sent when the quote moves during the Review build", async () => {
      // The build answers 409: the quote moved before Review opened.
      mockBuildSwapTransaction.mockRejectedValue({
        message: "status 409",
        status: 409,
        isNetworkError: false,
      });
      const { findSwapPath: realFindSwapPath } = useSwapStore.getState();
      act(() => {
        useSwapStore.setState({ findSwapPath: jest.fn() });
      });

      const { result } = renderHook(() => useSwapTransaction(baseParams));
      try {
        await act(async () => {
          await expect(
            result.current.setupSwapTransaction(),
          ).rejects.toBeInstanceOf(SwapSetupAnswerError);
        });
      } finally {
        act(() => {
          useSwapStore.setState({ findSwapPath: realFindSwapPath });
        });
      }

      expect(mockTrack).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_QUOTE_EXPIRED,
        expect.objectContaining({ result_code: "quote_moved", source: "earn" }),
      );
    });
  });

  describe("SWAP_QUOTE_EXPIRED analytics", () => {
    it("fires SWAP_QUOTE_EXPIRED with the result code, AND also swap.failed with failure_category slippage, when the submit is rejected with op_under_dest_min", async () => {
      // The store no longer carries the failure classification — the hook
      // reads it off the attempt's own outcome below.
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(
        submitFailed({
          error: "tx_failed",
          resultCodes: {
            transaction: "tx_failed",
            operations: ["op_under_dest_min"],
          },
          httpStatus: 400,
          isProtocolAnswer: true,
        }),
      );

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      await act(async () => {
        await result.current.executeSwap().catch(() => {});
      });

      expect(mockTrack).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_QUOTE_EXPIRED,
        expect.objectContaining({
          from_asset_code: "XLM",
          to_asset_code: "USDC",
          result_code: "op_under_dest_min",
        }),
      );
      // Amounts are intentionally no longer emitted (parity with completed/failed).
      const quoteExpiredCall = mockTrack.mock.calls.find(
        (call: unknown[]) =>
          (call[0] as AnalyticsEvent) === AnalyticsEvent.SWAP_QUOTE_EXPIRED,
      );
      expect(quoteExpiredCall?.[1]).not.toHaveProperty("sourceAmount");
      expect(quoteExpiredCall?.[1]).not.toHaveProperty("destAmount");
      expect(quoteExpiredCall?.[1]).not.toHaveProperty("allowedSlippage");
      // A submit-time quote expiry also emits swap.failed with
      // failure_category: slippage, so the failure it represents reaches a
      // volume-bearing event. swap.quote_expired is unchanged and carries no
      // volume, so the pair can't double-count.
      expect(mockTrackTransactionError).toHaveBeenCalledWith(
        expect.objectContaining({
          isSwap: true,
          errorCode: "op_under_dest_min",
          volume: expect.objectContaining({
            failureCategory: "slippage",
            reasonCode: "op_under_dest_min",
          }),
        }),
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "error",
          title: "swapScreen.errors.quoteExpired",
          toastId: "swap-quote-expired",
        }),
      );
    });

    it("fires the generic SWAP_FAIL (not SWAP_QUOTE_EXPIRED) for a non-quote-expiry rejection", async () => {
      mockGetBuilderState.mockReturnValue({
        error: "tx_insufficient_balance",
        submitErrorResultCodes: {
          transaction: "tx_failed",
          operations: ["op_underfunded"],
        },
      });
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(
        submitFailed({
          error: "tx_insufficient_balance",
          resultCodes: {
            transaction: "tx_failed",
            operations: ["op_underfunded"],
          },
        }),
      );

      const { result } = renderHook(() => useSwapTransaction(baseParams));

      await act(async () => {
        await result.current.executeSwap().catch(() => {});
      });

      expect(mockTrack).not.toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_QUOTE_EXPIRED,
        expect.anything(),
      );
      expect(mockTrackTransactionError).toHaveBeenCalledWith(
        expect.objectContaining({ isSwap: true }),
      );
    });
  });

  describe("onQuoteExpired", () => {
    const quoteExpiredOutcome = () =>
      submitFailed({
        error: "tx_failed",
        resultCodes: {
          transaction: "tx_failed",
          operations: ["op_under_dest_min"],
        },
        httpStatus: 400,
        isProtocolAnswer: true,
      });

    it("is called when the quote expired at submit, so the caller can go back to the amount step", async () => {
      const onQuoteExpired = jest.fn();
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(quoteExpiredOutcome());

      const { result } = renderHook(() =>
        useSwapTransaction({ ...baseParams, onQuoteExpired }),
      );

      await act(async () => {
        await result.current.executeSwap().catch(() => {});
      });

      expect(onQuoteExpired).toHaveBeenCalledTimes(1);
      expect(result.current.isProcessing).toBe(false);
    });

    it("is not called for any other failure", async () => {
      const onQuoteExpired = jest.fn();
      mockSignTransaction.mockReturnValue("signed-xdr");
      mockSubmitTransaction.mockResolvedValue(
        submitFailed({
          error: "tx_insufficient_balance",
          resultCodes: {
            transaction: "tx_failed",
            operations: ["op_underfunded"],
          },
        }),
      );

      const { result } = renderHook(() =>
        useSwapTransaction({ ...baseParams, onQuoteExpired }),
      );

      await act(async () => {
        await result.current.executeSwap().catch(() => {});
      });

      expect(onQuoteExpired).not.toHaveBeenCalled();
    });
  });
});
