import { renderHook, act } from "@testing-library/react-native";
import { liquidityRead } from "__tests__/support/positionFixtures";
import BigNumber from "bignumber.js";
import { useEarnTransaction } from "components/screens/EarnScreen/hooks/useEarnTransaction";
import {
  WithdrawSubmission,
  useWithdrawTransaction,
} from "components/screens/EarnScreen/hooks/useWithdrawTransaction";
import { getPositionRowToken } from "components/screens/PositionsScreen/helpers/positionRows";
import { readWithdrawAvailable } from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { NETWORKS } from "config/constants";
import { logger } from "config/logger";
import { PricedBalance } from "config/types";
import { ActiveAccount } from "ducks/auth";
import { useEarnStore } from "ducks/earn";
import { usePositionsStore } from "ducks/positions";
import { SubmitTransactionOutcome } from "ducks/transactionBuilder";
import { WithdrawLiquidityRead } from "helpers/blendLiquidity";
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

// The Earn outcome events run for real, through the mocked `track`, so a
// withdrawal's payload is read whole and set beside a deposit's.
jest.mock("services/analytics", () => {
  const outcomes = jest.requireActual("services/analytics/transactions");
  return {
    analytics: {
      trackInternalSignedTransaction: jest.fn(),
      trackInternalSignedTransactionError: jest.fn(),
      trackEarnDepositSuccess: outcomes.trackEarnDepositSuccess,
      trackEarnWithdrawSuccess: outcomes.trackEarnWithdrawSuccess,
      trackEarnWithdrawFail: outcomes.trackEarnWithdrawFail,
    },
  };
});

// Stubs the network boundary only: the price snapshot runs for real.
const mockFetchTokenPrices = jest.fn();
jest.mock("services/backend", () => ({
  fetchTokenPrices: (...args: unknown[]) => mockFetchTokenPrices(...args),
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
const { track: mockTrack } = jest.requireMock("services/analytics/core");

/** The props of every `event` tracked, in order. */
const tracked = (event: string) =>
  (mockTrack as jest.Mock).mock.calls
    .filter(([name]) => name === event)
    .map(([, props]) => props);

/** A USDC amount in raw units (7 decimals). */
const usdc = (amount: number) => BigInt(amount) * BigInt(10_000_000);

const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC_ID = `USDC:${USDC_ISSUER}`;

/** The user's USDC, at the price the amount screen showed. */
const usdcBalance = {
  token: {
    type: "credit_alphanum4",
    code: "USDC",
    issuer: { key: USDC_ISSUER },
  },
  total: new BigNumber("25"),
  available: new BigNumber("25"),
  currentPrice: new BigNumber("1"),
} as unknown as PricedBalance;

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
  token: usdcBalance,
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
    mockFetchTokenPrices.mockResolvedValue({
      [USDC_ID]: { currentPrice: new BigNumber("0.9998") },
    });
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
    mockRead.mockResolvedValue(liquidityRead(usdc(600)));

    await submit();

    expect(usePositionsStore.getState().awaitedChange).toBeNull();
  });

  describe("a failed contract call after Confirm", () => {
    beforeEach(() => {
      mockSubmitTransaction.mockResolvedValue(TRAPPED);
    });

    it("is a liquidity failure, with what the fresh read offers, when the amount is above what the pool can pay", async () => {
      mockRead.mockResolvedValue(liquidityRead(usdc(90), usdc(100)));

      const result = await submit();

      expect(result.current.status).toBe("error");
      expect(result.current.failure).toEqual({
        kind: "liquidity",
        availableRaw: usdc(90),
      });
      expect(mockRead).toHaveBeenCalledWith(withdrawalRead);
      expect(mockResimulate).not.toHaveBeenCalled();
    });

    // What the app offers sits a margin below what the pool can pay, and an
    // amount in between still fits.
    it("is another failure when the pool can still pay the amount, though the fresh read offers less", async () => {
      mockRead.mockResolvedValue(liquidityRead(usdc(499), usdc(500)));

      const result = await submit();

      expect(result.current.failure).toEqual({
        kind: "other",
        availableRaw: usdc(499),
      });
      expect(mockResimulate).not.toHaveBeenCalled();
    });

    it("is another failure when the fresh read still covers the amount", async () => {
      mockRead.mockResolvedValue(liquidityRead(usdc(600)));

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
      mockRead.mockResolvedValue(liquidityRead(usdc(501)));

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
      // And it's still reported, once.
      expect(tracked("earn.withdraw_completed")).toHaveLength(1);
      expect(tracked("earn.withdraw_failed")).toEqual([]);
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
      mockRead.mockResolvedValue(liquidityRead(usdc(100)));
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
      // And reported once, as classified.
      expect(tracked("earn.withdraw_failed")).toEqual([
        expect.objectContaining({
          reason_code: "function_trapped",
          liquidity_failure: true,
        }),
      ]);
      expect(tracked("earn.withdraw_completed")).toEqual([]);
    });

    it("still asks the pool again after an unknown read, writing nothing, when abandoned during the read", async () => {
      mockSubmitTransaction.mockResolvedValue(TRAPPED);
      let answerRead: (value: WithdrawLiquidityRead | null) => void = () => {};
      mockRead.mockImplementation(
        () =>
          new Promise<WithdrawLiquidityRead | null>((resolve) => {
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
      expect(tracked("earn.withdraw_failed")).toEqual([
        expect.objectContaining({ liquidity_failure: true }),
      ]);
    });
  });

  // Reported as a deposit is: the amount shown and its USD value, priced by
  // a fetch started once signing succeeds, with the pool it left.
  describe("analytics", () => {
    /** What every outcome event says about this withdrawal and its price. */
    const VOLUME = {
      asset_code: "USDC",
      asset_issuer: USDC_ISSUER,
      asset_type: "classic",
      amount: 500,
      amount_usd: 499.9,
      amount_usd_status: "ok",
      amount_usd_rate: 0.9998,
      amount_usd_source: "token_prices_v2",
      amount_usd_price_freshness: "confirmation_fetch",
    };

    it("reports a landed withdrawal once, with the amount shown and its USD value at the submit-time price", async () => {
      mockSubmitTransaction.mockResolvedValue(
        submitOutcome({ hash: "tx-hash" }),
      );

      await submit();

      expect(mockFetchTokenPrices).toHaveBeenCalledTimes(1);
      expect(mockFetchTokenPrices).toHaveBeenCalledWith(
        expect.objectContaining({
          tokens: [USDC_ID],
          network: NETWORKS.PUBLIC,
        }),
      );
      expect(tracked("earn.withdraw_completed")).toEqual([
        { protocol: "blend", pool_id: "CPOOL", ...VOLUME },
      ]);
      expect(tracked("earn.withdraw_failed")).toEqual([]);
    });

    it("carries what a deposit of the same token and amount carries, with the pool and without the deposit's apy, via_swap and source", async () => {
      mockSubmitTransaction.mockResolvedValue(
        submitOutcome({ hash: "tx-hash" }),
      );
      useEarnStore.getState().resetEarn();
      useEarnStore.getState().setPool({ id: "CPOOL" } as never);
      useEarnStore.getState().selectAsset({
        assetId: "CUSDC",
        apy: 0.05,
        code: "USDC",
        decimals: 7,
      });
      const deposit = renderHook(() =>
        useEarnTransaction({ account, network: NETWORKS.PUBLIC }),
      ).result;
      await act(async () => {
        await deposit.current.submit({ amount: "500", balance: usdcBalance });
      });

      await submit();

      const [depositCompleted] = tracked("earn.deposit_completed");
      const { apy, via_swap: viaSwap, source, ...shared } = depositCompleted;
      expect({ apy, viaSwap, source }).toEqual({
        apy: 0.05,
        viaSwap: false,
        source: "home",
      });
      expect(tracked("earn.withdraw_completed")).toEqual([shared]);
      useEarnStore.getState().resetEarn();
    });

    // Withdrawing everything asks the pool for 1.005× each bucket, but the
    // user withdrew the 500.12 shown.
    it("reports the amount shown for a full exit, never its 1.005× request", async () => {
      mockSubmitTransaction.mockResolvedValue(
        submitOutcome({ hash: "tx-hash" }),
      );
      const position = BigInt(5_001_200_000);

      await submit({
        ...withdrawal,
        amountText: "500.12",
        amountRaw: position,
        totalRaw: position,
        collateralRaw: position,
        plainRaw: BigInt(0),
        beforeTokens: "500.12",
      });

      expect(tracked("earn.withdraw_completed")).toEqual([
        expect.objectContaining({ amount: 500.12, amount_usd: 500.02 }),
      ]);
    });

    it("reports an unpriced token's status, as for a deposit, never a USD figure of 0", async () => {
      mockSubmitTransaction.mockResolvedValue(
        submitOutcome({ hash: "tx-hash" }),
      );
      mockFetchTokenPrices.mockResolvedValue({});

      // No balance of the token: the position's own token, with no price.
      await submit({
        ...withdrawal,
        token: getPositionRowToken({
          assetId: "CUSDC",
          code: "USDC",
          issuer: USDC_ISSUER,
          isNative: false,
        }),
      });

      expect(tracked("earn.withdraw_completed")).toEqual([
        {
          protocol: "blend",
          asset_code: "USDC",
          asset_issuer: USDC_ISSUER,
          asset_type: "classic",
          pool_id: "CPOOL",
          amount: 500,
          amount_usd_status: "no_price",
        },
      ]);
    });

    it("falls back to the price the amount screen showed when the price fetch fails", async () => {
      mockSubmitTransaction.mockResolvedValue(
        submitOutcome({ hash: "tx-hash" }),
      );
      mockFetchTokenPrices.mockRejectedValue(new Error("prices unavailable"));

      await submit();

      expect(tracked("earn.withdraw_completed")).toEqual([
        expect.objectContaining({
          amount_usd: 500,
          amount_usd_rate: 1,
          amount_usd_price_freshness: "cached_display",
        }),
      ]);
    });

    describe("a failure the network answered", () => {
      it.each([
        ["the pool can no longer pay it out", liquidityRead(usdc(100)), true],
        ["the pool could still pay it out", liquidityRead(usdc(600)), false],
      ])(
        "reports a failed contract call once when %s",
        async (_, available, liquidityFailure) => {
          mockSubmitTransaction.mockResolvedValue(TRAPPED);
          mockRead.mockResolvedValue(available);

          await submit();

          expect(tracked("earn.withdraw_failed")).toEqual([
            {
              protocol: "blend",
              pool_id: "CPOOL",
              reason_code: "function_trapped",
              failure_category: "protocol_other",
              liquidity_failure: liquidityFailure,
              ...VOLUME,
            },
          ]);
          expect(tracked("earn.withdraw_completed")).toEqual([]);
        },
      );

      it("reports the pool's #1207 on asking again as a liquidity failure", async () => {
        mockSubmitTransaction.mockResolvedValue(TRAPPED);
        mockRead.mockResolvedValue(null);
        mockResimulate.mockRejectedValue(
          new Error("HostError: Error(Contract, #1207)"),
        );

        await submit();

        expect(tracked("earn.withdraw_failed")).toEqual([
          expect.objectContaining({
            reason_code: "function_trapped",
            liquidity_failure: true,
          }),
        ]);
      });

      it("reports another refusal by its result code and category, as a deposit's", async () => {
        mockSubmitTransaction.mockResolvedValue(
          submitOutcome({
            error: "Request failed with status code 400",
            resultCodes: { transaction: "tx_bad_seq" },
            httpStatus: 400,
            isProtocolAnswer: true,
          }),
        );

        await submit();

        expect(tracked("earn.withdraw_failed")).toEqual([
          {
            protocol: "blend",
            pool_id: "CPOOL",
            reason_code: "tx_bad_seq",
            failure_category: "sequence",
            liquidity_failure: false,
            ...VOLUME,
          },
        ]);
      });

      it("counts a submit that got no verdict as a transport failure", async () => {
        mockSubmitTransaction.mockResolvedValue(
          submitOutcome({ error: "Network Error" }),
        );

        await submit();

        expect(tracked("earn.withdraw_failed")).toEqual([
          expect.objectContaining({
            reason_code: "unknown",
            failure_category: "transport",
            liquidity_failure: false,
          }),
        ]);
      });
    });

    it("reports a failed signature once, without volume, and fetches no price", async () => {
      mockSignTransaction.mockReturnValue(null);

      await submit();

      expect(mockFetchTokenPrices).not.toHaveBeenCalled();
      expect(tracked("earn.withdraw_failed")).toEqual([
        {
          protocol: "blend",
          asset_code: "USDC",
          pool_id: "CPOOL",
          reason_code: "unknown",
          liquidity_failure: false,
        },
      ]);
    });

    // The debug forced-failure override throws before anything reaches the
    // network, so there is no volume to report.
    it("drops the price fetch and reports no volume when the submit throws", async () => {
      mockSubmitTransaction.mockRejectedValue(
        new Error("DEBUG submit failure"),
      );

      await submit();

      expect(mockFetchTokenPrices.mock.calls[0][0].signal.aborted).toBe(true);
      expect(tracked("earn.withdraw_failed")).toEqual([
        {
          protocol: "blend",
          asset_code: "USDC",
          pool_id: "CPOOL",
          reason_code: "unknown",
          liquidity_failure: false,
        },
      ]);
    });

    it("starts no price fetch and reports nothing when the wallet locked before Confirm", async () => {
      mockIsWalletUnlocked.mockReturnValue(false);

      const result = await submit();

      expect(result.current.status).toBe("idle");
      expect(mockFetchTokenPrices).not.toHaveBeenCalled();
      expect(tracked("earn.withdraw_completed")).toEqual([]);
      expect(tracked("earn.withdraw_failed")).toEqual([]);
    });
  });
});
