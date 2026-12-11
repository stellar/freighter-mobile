import { renderHook, act } from "@testing-library/react-native";
import {
  WithdrawSubmission,
  useWithdrawTransaction,
} from "components/screens/EarnScreen/hooks/useWithdrawTransaction";
import { readWithdrawAvailable } from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { NETWORKS } from "config/constants";
import { logger } from "config/logger";
import { ActiveAccount } from "ducks/auth";
import { usePositionsStore } from "ducks/positions";
import { SubmitTransactionOutcome } from "ducks/transactionBuilder";
import { BlendWithdrawAuthMismatchError } from "helpers/blendWithdrawGuard";
import { buildBlendWithdrawTransaction } from "services/transactionService";

const mockSignTransaction = jest.fn();
const mockSubmitTransaction = jest.fn();
const mockGetBuilderState = jest.fn();
const mockIsWalletUnlocked = jest.fn();

jest.mock("ducks/transactionBuilder", () => ({
  useTransactionBuilderStore: Object.assign(
    () => ({
      signTransaction: mockSignTransaction,
      submitTransaction: mockSubmitTransaction,
    }),
    {
      getState: () => mockGetBuilderState(),
    },
  ),
}));

jest.mock("hooks/useGetActiveAccount", () => ({
  isWalletUnlocked: () => mockIsWalletUnlocked(),
}));

const mockFetchAccountHistory = jest.fn(() => Promise.resolve());
jest.mock("ducks/history", () => ({
  useHistoryStore: {
    getState: () => ({ fetchAccountHistory: mockFetchAccountHistory }),
  },
}));

// The account and network active when the withdrawal lands.
const mockGetAuthState = jest.fn();
jest.mock("ducks/auth", () => ({
  useAuthenticationStore: { getState: () => mockGetAuthState() },
}));

jest.mock("services/analytics", () => ({
  analytics: {
    trackInternalSignedTransaction: jest.fn(),
    trackInternalSignedTransactionError: jest.fn(),
  },
}));

jest.mock(
  "components/screens/PositionsScreen/helpers/withdrawLiquidity",
  () => ({ readWithdrawAvailable: jest.fn() }),
);

jest.mock("services/transactionService", () => ({
  buildBlendWithdrawTransaction: jest.fn(),
}));

const mockRead = readWithdrawAvailable as jest.Mock;
const mockResimulate = buildBlendWithdrawTransaction as jest.Mock;

/** A USDC amount in raw units (7 decimals). */
const usdc = (amount: number) => BigInt(amount) * BigInt(10_000_000);

const account: ActiveAccount = {
  publicKey: "GA...",
  privateKey: "SA...",
  accountName: "Account 1",
  id: "1",
  subentryCount: 0,
};

/** 500 USDC out of an 800 USDC position (300 collateral, 500 plain). */
const withdrawal: WithdrawSubmission = {
  preparedXdr: "prepared-xdr",
  poolId: "CPOOL",
  assetId: "CUSDC",
  tokenCode: "USDC",
  amountText: "500",
  amountRaw: usdc(500),
  totalRaw: usdc(800),
  collateralRaw: usdc(300),
  plainRaw: usdc(500),
  beforeTokens: "800",
  transactionFee: "0.00001",
  transactionTimeout: 180,
};

/** The submit-stage liquidity read for `withdrawal`: it carries the amount. */
const withdrawalRead = {
  poolId: "CPOOL",
  assetId: "CUSDC",
  publicKey: account.publicKey,
  network: NETWORKS.PUBLIC,
  totalRaw: usdc(800),
  amountRaw: usdc(500),
};

/** `withdrawal` asked of the pool again, with the same fee and timeout. */
const withdrawalResimulation = {
  senderAddress: account.publicKey,
  poolId: "CPOOL",
  assetId: "CUSDC",
  amountRaw: usdc(500),
  totalRaw: usdc(800),
  collateralRaw: usdc(300),
  plainRaw: usdc(500),
  network: NETWORKS.PUBLIC,
  transactionFee: "0.00001",
  transactionTimeout: 180,
};

const submitOutcome = (
  overrides: Partial<SubmitTransactionOutcome>,
): SubmitTransactionOutcome => ({
  hash: null,
  resultXdr: null,
  error: null,
  resultCodes: null,
  httpStatus: null,
  isProtocolAnswer: false,
  ...overrides,
});

/** A failed contract call: Horizon names the trap, never its reason. */
const TRAPPED = submitOutcome({
  error: "Request failed with status code 400",
  resultCodes: { transaction: "tx_failed", operations: ["function_trapped"] },
  httpStatus: 400,
  isProtocolAnswer: true,
});

const renderWithdrawTransaction = () =>
  renderHook(() =>
    useWithdrawTransaction({ account, network: NETWORKS.PUBLIC }),
  ).result;

const submit = async (submission: WithdrawSubmission = withdrawal) => {
  const result = renderWithdrawTransaction();
  await act(async () => {
    await result.current.submit(submission);
  });
  return result;
};

describe("useWithdrawTransaction", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsWalletUnlocked.mockReturnValue(true);
    mockGetAuthState.mockReturnValue({ account, network: NETWORKS.PUBLIC });
    mockGetBuilderState.mockReturnValue({ error: null });
    mockSignTransaction.mockReturnValue("signed-xdr");
    usePositionsStore.getState().reset();
  });

  it("signs and submits the staged withdrawal, then refreshes History and balances", async () => {
    mockSubmitTransaction.mockResolvedValue(submitOutcome({ hash: "tx-hash" }));

    const result = await submit();

    expect(mockSignTransaction).toHaveBeenCalledWith({
      secretKey: account.privateKey,
      network: NETWORKS.PUBLIC,
    });
    expect(result.current.status).toBe("success");
    expect(result.current.transactionHash).toBe("tx-hash");
    expect(result.current.failure).toBeNull();
    // As after a deposit: History reads the balances first, so this one call
    // refreshes both.
    expect(mockFetchAccountHistory).toHaveBeenCalledTimes(1);
    expect(mockFetchAccountHistory).toHaveBeenCalledWith({
      publicKey: account.publicKey,
      network: NETWORKS.PUBLIC,
      isBackgroundRefresh: true,
      hasRecentTransaction: true,
    });
    expect(mockRead).not.toHaveBeenCalled();
    expect(mockResimulate).not.toHaveBeenCalled();
  });

  it("has Home's Positions wait for the withdrawal to show", async () => {
    mockSubmitTransaction.mockResolvedValue(submitOutcome({ hash: "tx-hash" }));
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(1_000_000);

    await submit();

    // 800 held before, 500 withdrawn: the row must drop to 550.
    expect(usePositionsStore.getState().awaitedChange).toEqual({
      kind: "withdraw",
      publicKey: account.publicKey,
      network: NETWORKS.PUBLIC,
      poolId: "CPOOL",
      assetId: "CUSDC",
      barTokens: "550",
      expiresAt: 1_000_000 + 30_000,
    });
    nowSpy.mockRestore();
  });

  it("waits for nothing, and refreshes no History, when another account or network is active by then", async () => {
    mockSubmitTransaction.mockResolvedValue(submitOutcome({ hash: "tx-hash" }));
    mockGetAuthState.mockReturnValue({
      account: { ...account, publicKey: "GB..." },
      network: NETWORKS.PUBLIC,
    });

    await submit();

    expect(usePositionsStore.getState().awaitedChange).toBeNull();
    expect(mockFetchAccountHistory).not.toHaveBeenCalled();

    mockGetAuthState.mockReturnValue({ account, network: NETWORKS.TESTNET });

    await submit();

    expect(usePositionsStore.getState().awaitedChange).toBeNull();
    expect(mockFetchAccountHistory).not.toHaveBeenCalled();
  });

  it("waits for no withdrawal when the submit fails", async () => {
    mockSubmitTransaction.mockResolvedValue(TRAPPED);
    mockRead.mockResolvedValue(usdc(600));

    await submit();

    expect(usePositionsStore.getState().awaitedChange).toBeNull();
  });

  describe("a failed contract call after Confirm", () => {
    beforeEach(() => {
      mockSubmitTransaction.mockResolvedValue(TRAPPED);
    });

    it("is a liquidity failure, with the fresh read, when the amount no longer fits", async () => {
      mockRead.mockResolvedValue(usdc(100));

      const result = await submit();

      expect(result.current.status).toBe("error");
      expect(result.current.failure).toEqual({
        kind: "liquidity",
        availableRaw: usdc(100),
      });
      expect(mockRead).toHaveBeenCalledWith(withdrawalRead);
      expect(mockResimulate).not.toHaveBeenCalled();
    });

    it("is another failure when the fresh read still covers the amount", async () => {
      mockRead.mockResolvedValue(usdc(600));

      const result = await submit();

      expect(result.current.status).toBe("error");
      expect(result.current.failure).toEqual({
        kind: "other",
        availableRaw: usdc(600),
      });
      expect(mockResimulate).not.toHaveBeenCalled();
    });

    // Withdrawing everything asks the pool for 1.005× each bucket (502.5
    // here), but the user confirmed 500, and 501 covers that.
    it("compares the fresh read with the amount shown, never a full exit's 1.005× request", async () => {
      mockRead.mockResolvedValue(usdc(501));

      const result = await submit({
        ...withdrawal,
        amountRaw: usdc(500),
        totalRaw: usdc(500),
        collateralRaw: usdc(500),
        plainRaw: BigInt(0),
        beforeTokens: "500",
      });

      expect(result.current.failure).toEqual({
        kind: "other",
        availableRaw: usdc(501),
      });
    });

    describe("when the fresh read is unknown", () => {
      beforeEach(() => {
        mockRead.mockResolvedValue(null);
      });

      it("asks the pool again with the same withdrawal, and its #1207 is a liquidity failure", async () => {
        mockResimulate.mockRejectedValue(
          new Error("HostError: Error(Contract, #1207)"),
        );

        const result = await submit();

        expect(mockResimulate).toHaveBeenCalledWith(withdrawalResimulation);
        expect(result.current.failure).toEqual({
          kind: "liquidity",
          availableRaw: null,
        });
      });

      it.each([
        [
          "the pool now accepts it",
          () =>
            mockResimulate.mockResolvedValue({
              xdr: "built-xdr",
              preparedXdr: "prepared-xdr",
              minResourceFee: "100000",
            }),
        ],
        [
          "the signing guard refuses it",
          () =>
            mockResimulate.mockRejectedValue(
              new BlendWithdrawAuthMismatchError(
                "Blend withdraw auth mismatch: auth entries",
              ),
            ),
        ],
        [
          "the pool refuses it for another reason",
          () =>
            mockResimulate.mockRejectedValue(
              new Error("HostError: Error(Contract, #1205)"),
            ),
        ],
      ])("is another failure when %s", async (_, answer) => {
        answer();

        const result = await submit();

        expect(mockResimulate).toHaveBeenCalledTimes(1);
        expect(result.current.failure).toEqual({
          kind: "other",
          availableRaw: null,
        });
      });

      // As the builder store logs it when the Review tap's build meets it.
      it("logs the signing guard's refusal", async () => {
        const refusal = new BlendWithdrawAuthMismatchError(
          "Blend withdraw auth mismatch: auth entries",
        );
        mockResimulate.mockRejectedValue(refusal);

        await submit();

        expect(logger.error).toHaveBeenCalledTimes(1);
        expect(logger.error).toHaveBeenCalledWith(
          "useWithdrawTransaction",
          expect.stringContaining("auth guard"),
          refusal,
        );
      });

      it.each([
        ["for liquidity (#1207)", "HostError: Error(Contract, #1207)"],
        ["for another reason (#1205)", "HostError: Error(Contract, #1205)"],
      ])("logs nothing when the pool refuses it %s", async (_, message) => {
        mockResimulate.mockRejectedValue(new Error(message));

        await submit();

        expect(mockResimulate).toHaveBeenCalledTimes(1);
        expect(logger.error).not.toHaveBeenCalled();
      });
    });
  });

  it("is another failure, with no read, when the network refuses it for another reason", async () => {
    mockSubmitTransaction.mockResolvedValue(
      submitOutcome({
        error: "Request failed with status code 400",
        resultCodes: { transaction: "tx_bad_seq" },
        httpStatus: 400,
        isProtocolAnswer: true,
      }),
    );

    const result = await submit();

    expect(result.current.status).toBe("error");
    expect(result.current.failure).toEqual({
      kind: "other",
      availableRaw: null,
    });
    expect(mockRead).not.toHaveBeenCalled();
    expect(mockResimulate).not.toHaveBeenCalled();
  });

  it("is another failure, with nothing submitted or read, when signing fails", async () => {
    mockSignTransaction.mockReturnValue(null);

    const result = await submit();

    expect(mockSubmitTransaction).not.toHaveBeenCalled();
    expect(result.current.status).toBe("error");
    expect(result.current.failure).toEqual({
      kind: "other",
      availableRaw: null,
    });
    expect(mockRead).not.toHaveBeenCalled();
  });

  // `abandon()` is what closing the processing screen mid-submit calls.
  describe("after abandon()", () => {
    it("writes nothing when the withdrawal lands late", async () => {
      let land: (outcome: SubmitTransactionOutcome) => void = () => {};
      mockSubmitTransaction.mockImplementation(
        () =>
          new Promise<SubmitTransactionOutcome>((resolve) => {
            land = resolve;
          }),
      );
      const result = renderWithdrawTransaction();
      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = result.current.submit(withdrawal);
      });
      act(() => {
        result.current.abandon();
      });

      await act(async () => {
        land(submitOutcome({ hash: "tx-hash" }));
        await pending;
      });

      expect(result.current.status).toBe("submitting");
      expect(result.current.transactionHash).toBeNull();
      // As for a deposit the user closed away from, History still shows it.
      expect(mockFetchAccountHistory).toHaveBeenCalledTimes(1);
    });

    // Its failure is still classified, so it can still be reported.
    it("still reads the pool's liquidity, writing nothing, when the withdrawal fails late", async () => {
      let land: (outcome: SubmitTransactionOutcome) => void = () => {};
      mockSubmitTransaction.mockImplementation(
        () =>
          new Promise<SubmitTransactionOutcome>((resolve) => {
            land = resolve;
          }),
      );
      mockRead.mockResolvedValue(usdc(100));
      const result = renderWithdrawTransaction();
      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = result.current.submit(withdrawal);
      });
      act(() => {
        result.current.abandon();
      });

      await act(async () => {
        land(TRAPPED);
        await pending;
      });

      expect(mockRead).toHaveBeenCalledWith(withdrawalRead);
      expect(result.current.status).toBe("submitting");
      expect(result.current.failure).toBeNull();
    });

    it("still asks the pool again after an unknown read, writing nothing, when abandoned during the read", async () => {
      mockSubmitTransaction.mockResolvedValue(TRAPPED);
      let answerRead: (value: bigint | null) => void = () => {};
      mockRead.mockImplementation(
        () =>
          new Promise<bigint | null>((resolve) => {
            answerRead = resolve;
          }),
      );
      mockResimulate.mockRejectedValue(
        new Error("HostError: Error(Contract, #1207)"),
      );
      const result = renderWithdrawTransaction();
      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = result.current.submit(withdrawal);
      });
      await act(async () => {});
      expect(mockRead).toHaveBeenCalledWith(withdrawalRead);

      act(() => {
        result.current.abandon();
      });
      await act(async () => {
        answerRead(null);
        await pending;
      });

      expect(mockResimulate).toHaveBeenCalledWith(withdrawalResimulation);
      expect(result.current.status).toBe("submitting");
      expect(result.current.failure).toBeNull();
    });
  });
});
