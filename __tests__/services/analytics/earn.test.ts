import BigNumber from "bignumber.js";
import { AnalyticsEvent } from "config/analyticsConfig";
import { PriceFreshness, PriceSource } from "helpers/confirmationPriceSnapshot";
import { AssetKind, deriveLegUsd, FailureCategory } from "helpers/usdVolume";
import {
  POOL_FROZEN_INFO_SOURCE,
  trackEarnBalanceInsufficientShown,
  trackEarnDepositDismissed,
  trackEarnFundingActionSelected,
  trackEarnMaxAmountSelected,
  trackEarnPoolDetailsOpened,
  trackEarnPoolFrozenInfoOpened,
  trackEarnSimulationFailed,
  trackEarnTokenSelected,
  trackEarnWithdrawDismissed,
  trackEarnWithdrawLimitedInfoOpened,
  trackEarnWithdrawLiquidityChangedShown,
  trackEarnWithdrawMaxSelected,
  trackEarnWithdrawSimulationFailed,
  trackEarnWithdrawXlmFeeInsufficientShown,
  trackEarnXlmFeeInsufficientShown,
} from "services/analytics/earn";
import {
  trackEarnDepositFail,
  trackEarnDepositSuccess,
  trackEarnWithdrawFail,
  trackEarnWithdrawSuccess,
} from "services/analytics/transactions";

jest.mock("services/analytics/core", () => ({
  track: jest.fn(),
}));

const { track } = jest.requireMock("services/analytics/core");

const POOL_ID = "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO";

const USDC_ISSUER = `G${"A".repeat(55)}`;
const volume = {
  identity: { code: "USDC", issuer: USDC_ISSUER, type: AssetKind.CLASSIC },
  amount: 10,
  sourceLeg: deriveLegUsd("10", new BigNumber("2")),
  priceSource: PriceSource.TOKEN_PRICES_V2,
  priceFreshness: PriceFreshness.CONFIRMATION_FETCH,
};

// The payloads are the extension's, property for property, so both
// platforms land in one funnel.
describe("Earn funnel events", () => {
  beforeEach(() => {
    track.mockClear();
  });

  it("names every event as the extension does", () => {
    expect({
      tokenSelected: AnalyticsEvent.EARN_TOKEN_SELECTED,
      balanceInsufficientShown: AnalyticsEvent.EARN_BALANCE_INSUFFICIENT_SHOWN,
      fundingActionSelected: AnalyticsEvent.EARN_FUNDING_ACTION_SELECTED,
      poolDetailsOpened: AnalyticsEvent.EARN_POOL_DETAILS_OPENED,
      maxAmountSelected: AnalyticsEvent.EARN_MAX_AMOUNT_SELECTED,
      xlmFeeInsufficientShown: AnalyticsEvent.EARN_XLM_FEE_INSUFFICIENT_SHOWN,
      simulationFailed: AnalyticsEvent.EARN_SIMULATION_FAILED,
      depositDismissed: AnalyticsEvent.EARN_DEPOSIT_DISMISSED,
    }).toEqual({
      tokenSelected: "earn.token_selected",
      balanceInsufficientShown: "earn.balance_insufficient_shown",
      fundingActionSelected: "earn.funding_action_selected",
      poolDetailsOpened: "earn.pool_details_opened",
      maxAmountSelected: "earn.deposit_max_amount_selected",
      xlmFeeInsufficientShown: "earn.deposit_xlm_fee_insufficient_shown",
      simulationFailed: "earn.deposit_simulation_failed",
      depositDismissed: "earn.deposit_processing_dismissed",
    });
  });

  it("earn.token_selected", () => {
    trackEarnTokenSelected({ assetCode: "USDC", poolId: POOL_ID, apy: 0.0257 });
    expect(track).toHaveBeenCalledWith("earn.token_selected", {
      protocol: "blend",
      asset_code: "USDC",
      pool_id: POOL_ID,
      apy: 0.0257,
    });
  });

  it("earn.balance_insufficient_shown", () => {
    trackEarnBalanceInsufficientShown({
      assetCode: "EURC",
      variant: "swap-or-transfer",
    });
    expect(track).toHaveBeenCalledWith("earn.balance_insufficient_shown", {
      protocol: "blend",
      asset_code: "EURC",
      variant: "swap-or-transfer",
    });
  });

  it("earn.funding_action_selected", () => {
    trackEarnFundingActionSelected({ assetCode: "USDC", action: "transfer" });
    expect(track).toHaveBeenCalledWith("earn.funding_action_selected", {
      protocol: "blend",
      asset_code: "USDC",
      action: "transfer",
    });
  });

  it("earn.pool_details_opened", () => {
    trackEarnPoolDetailsOpened({
      poolId: POOL_ID,
      source: "earn_deposit_amount",
    });
    expect(track).toHaveBeenCalledWith("earn.pool_details_opened", {
      protocol: "blend",
      pool_id: POOL_ID,
      source: "earn_deposit_amount",
    });
  });

  it("earn.pool_frozen_info_opened", () => {
    trackEarnPoolFrozenInfoOpened({
      poolId: POOL_ID,
      poolStatus: "FROZEN",
      source: POOL_FROZEN_INFO_SOURCE.POOL_CARD,
    });
    expect(track).toHaveBeenCalledWith("earn.pool_frozen_info_opened", {
      protocol: "blend",
      pool_id: POOL_ID,
      pool_status: "FROZEN",
      source: "pool_card",
    });
  });

  it("names what opened the frozen-pool sheet as the extension does", () => {
    expect(POOL_FROZEN_INFO_SOURCE).toEqual({
      HOME: "home",
      POSITIONS_PILL: "positions_pill",
      POSITIONS_EMPTY: "positions_empty",
      POOL_CARD: "pool_card",
      POSITION_ROW: "position_row",
    });
  });

  it("earn.deposit_max_amount_selected always reports 100 percent", () => {
    trackEarnMaxAmountSelected({ assetCode: "XLM" });
    expect(track).toHaveBeenCalledWith("earn.deposit_max_amount_selected", {
      protocol: "blend",
      asset_code: "XLM",
      percent: 100,
    });
  });

  it("earn.deposit_xlm_fee_insufficient_shown", () => {
    trackEarnXlmFeeInsufficientShown({
      assetCode: "USDC",
      reason: "fee_not_covered",
    });
    expect(track).toHaveBeenCalledWith(
      "earn.deposit_xlm_fee_insufficient_shown",
      {
        protocol: "blend",
        asset_code: "USDC",
        reason: "fee_not_covered",
      },
    );
  });

  it("earn.deposit_simulation_failed masks any address in the reason", () => {
    trackEarnSimulationFailed({
      assetCode: "USDC",
      message: `pool ${POOL_ID} is frozen`,
    });
    expect(track).toHaveBeenCalledWith("earn.deposit_simulation_failed", {
      protocol: "blend",
      asset_code: "USDC",
      reason_code: "pool C*** is frozen",
    });
  });

  it("earn.deposit_simulation_failed falls back to unknown without a message", () => {
    trackEarnSimulationFailed({ assetCode: "USDC", message: "" });
    expect(track).toHaveBeenCalledWith("earn.deposit_simulation_failed", {
      protocol: "blend",
      asset_code: "USDC",
      reason_code: "unknown",
    });
  });

  it("earn.deposit_processing_dismissed", () => {
    trackEarnDepositDismissed({ assetCode: "USDC", poolId: POOL_ID });
    expect(track).toHaveBeenCalledWith("earn.deposit_processing_dismissed", {
      protocol: "blend",
      asset_code: "USDC",
      pool_id: POOL_ID,
    });
  });

  // The token, the pool and why; no APY, as in the extension.
  it("earn.deposit_failed", () => {
    trackEarnDepositFail({
      assetCode: "USDC",
      poolId: POOL_ID,
      source: "position_row",
      errorCode: "op_underfunded",
    });
    expect(track).toHaveBeenCalledWith("earn.deposit_failed", {
      protocol: "blend",
      asset_code: "USDC",
      pool_id: POOL_ID,
      source: "position_row",
      reason_code: "op_underfunded",
    });
    expect(track.mock.calls[0][1]).not.toHaveProperty("apy");
  });

  it("earn.deposit_completed says whether a swap came first", () => {
    trackEarnDepositSuccess({
      assetCode: "USDC",
      poolId: POOL_ID,
      source: "home",
      apy: 0.0257,
      viaSwap: true,
    });
    expect(track).toHaveBeenCalledWith("earn.deposit_completed", {
      protocol: "blend",
      asset_code: "USDC",
      pool_id: POOL_ID,
      source: "home",
      apy: 0.0257,
      via_swap: true,
    });
  });
});

// A deposit that reached the network carries its USD volume under
// payment.completed's names, so one SUM(amount_usd) covers deposits too.
describe("Earn deposit volume", () => {
  beforeEach(() => {
    track.mockClear();
  });

  it("earn.deposit_completed carries the token's issuer and type, the amount and its USD value", () => {
    trackEarnDepositSuccess({
      assetCode: "USDC",
      poolId: POOL_ID,
      source: "home",
      apy: 0.0257,
      viaSwap: false,
      volume,
    });

    expect(track).toHaveBeenCalledWith("earn.deposit_completed", {
      protocol: "blend",
      asset_code: "USDC",
      asset_issuer: USDC_ISSUER,
      asset_type: "classic",
      pool_id: POOL_ID,
      source: "home",
      apy: 0.0257,
      via_swap: false,
      amount: 10,
      amount_usd: 20,
      amount_usd_status: "ok",
      amount_usd_rate: 2,
      amount_usd_source: "token_prices_v2",
      amount_usd_price_freshness: "confirmation_fetch",
    });
  });

  it("earn.deposit_failed adds the failure category", () => {
    trackEarnDepositFail({
      assetCode: "USDC",
      poolId: POOL_ID,
      source: "home",
      errorCode: "op_underfunded",
      volume: {
        ...volume,
        reasonCode: "op_underfunded",
        failureCategory: FailureCategory.BALANCE,
      },
    });

    expect(track).toHaveBeenCalledWith("earn.deposit_failed", {
      protocol: "blend",
      asset_code: "USDC",
      asset_issuer: USDC_ISSUER,
      asset_type: "classic",
      pool_id: POOL_ID,
      source: "home",
      reason_code: "op_underfunded",
      failure_category: "balance",
      amount: 10,
      amount_usd: 20,
      amount_usd_status: "ok",
      amount_usd_rate: 2,
      amount_usd_source: "token_prices_v2",
      amount_usd_price_freshness: "confirmation_fetch",
    });
  });

  it("reports an unpriced deposit's status, never a USD figure of 0", () => {
    trackEarnDepositSuccess({
      assetCode: "USDC",
      poolId: POOL_ID,
      source: "home",
      apy: 0.0257,
      viaSwap: false,
      volume: { ...volume, sourceLeg: deriveLegUsd("10", null) },
    });

    const props = track.mock.calls[0][1];
    expect(props.amount_usd_status).toBe("no_price");
    expect(props.amount).toBe(10);
    expect(props).not.toHaveProperty("amount_usd");
    expect(props).not.toHaveProperty("amount_usd_rate");
  });

  it("leaves the issuer off an XLM deposit", () => {
    trackEarnDepositSuccess({
      assetCode: "XLM",
      poolId: POOL_ID,
      source: "home",
      apy: 0.0257,
      viaSwap: false,
      volume: { ...volume, identity: { code: "XLM", type: AssetKind.NATIVE } },
    });

    const props = track.mock.calls[0][1];
    expect(props.asset_code).toBe("XLM");
    expect(props.asset_type).toBe("native");
    expect(props).not.toHaveProperty("asset_issuer");
  });
});

// A withdrawal is reported as a deposit is, by the same contract, with the
// pool it left and without what only a deposit has: an entry point, an APY,
// a swap before it.
describe("Earn withdraw funnel events", () => {
  beforeEach(() => {
    track.mockClear();
  });

  it("names every event as the extension does", () => {
    expect({
      completed: AnalyticsEvent.EARN_WITHDRAW_COMPLETED,
      failed: AnalyticsEvent.EARN_WITHDRAW_FAILED,
      processingDismissed: AnalyticsEvent.EARN_WITHDRAW_PROCESSING_DISMISSED,
      maxSelected: AnalyticsEvent.EARN_WITHDRAW_MAX_SELECTED,
      limitedInfoOpened: AnalyticsEvent.EARN_WITHDRAW_LIMITED_INFO_OPENED,
      liquidityChangedShown:
        AnalyticsEvent.EARN_WITHDRAW_LIQUIDITY_CHANGED_SHOWN,
      simulationFailed: AnalyticsEvent.EARN_WITHDRAW_SIMULATION_FAILED,
      xlmFeeInsufficientShown:
        AnalyticsEvent.EARN_WITHDRAW_XLM_FEE_INSUFFICIENT_SHOWN,
    }).toEqual({
      completed: "earn.withdraw_completed",
      failed: "earn.withdraw_failed",
      processingDismissed: "earn.withdraw_processing_dismissed",
      maxSelected: "earn.withdraw_max_amount_selected",
      limitedInfoOpened: "earn.withdraw_limited_info_opened",
      liquidityChangedShown: "earn.withdraw_liquidity_changed_shown",
      simulationFailed: "earn.withdraw_simulation_failed",
      xlmFeeInsufficientShown: "earn.withdraw_xlm_fee_insufficient_shown",
    });
  });

  it.each([true, false])(
    "earn.withdraw_max_amount_selected says whether the limit sized it (%s)",
    (limited) => {
      trackEarnWithdrawMaxSelected({
        assetCode: "USDC",
        poolId: POOL_ID,
        limited,
      });
      expect(track).toHaveBeenCalledWith("earn.withdraw_max_amount_selected", {
        protocol: "blend",
        asset_code: "USDC",
        pool_id: POOL_ID,
        limited,
      });
    },
  );

  it("earn.withdraw_limited_info_opened names the sheet and what opened it", () => {
    trackEarnWithdrawLimitedInfoOpened({
      assetCode: "USDC",
      poolId: POOL_ID,
      sheet: "limited",
      source: "amount_screen",
    });
    expect(track).toHaveBeenCalledWith("earn.withdraw_limited_info_opened", {
      protocol: "blend",
      asset_code: "USDC",
      pool_id: POOL_ID,
      sheet: "limited",
      source: "amount_screen",
    });
  });

  it("earn.withdraw_limited_info_opened has no token for the pool's own sheet", () => {
    trackEarnWithdrawLimitedInfoOpened({
      assetCode: null,
      poolId: POOL_ID,
      sheet: "restricted",
      source: "pool_screen",
    });
    expect(track).toHaveBeenCalledWith("earn.withdraw_limited_info_opened", {
      protocol: "blend",
      asset_code: null,
      pool_id: POOL_ID,
      sheet: "restricted",
      source: "pool_screen",
    });
  });

  it("earn.withdraw_liquidity_changed_shown", () => {
    trackEarnWithdrawLiquidityChangedShown({
      assetCode: "USDC",
      poolId: POOL_ID,
    });
    expect(track).toHaveBeenCalledWith(
      "earn.withdraw_liquidity_changed_shown",
      { protocol: "blend", asset_code: "USDC", pool_id: POOL_ID },
    );
  });

  it("earn.withdraw_simulation_failed masks any address in the reason", () => {
    trackEarnWithdrawSimulationFailed({
      assetCode: "USDC",
      poolId: POOL_ID,
      message: `account ${USDC_ISSUER} has no trustline`,
    });
    expect(track).toHaveBeenCalledWith("earn.withdraw_simulation_failed", {
      protocol: "blend",
      asset_code: "USDC",
      pool_id: POOL_ID,
      reason_code: "account G*** has no trustline",
    });
  });

  it("earn.withdraw_simulation_failed reports a refusal by the signing guard as such", () => {
    trackEarnWithdrawSimulationFailed({
      assetCode: "USDC",
      poolId: POOL_ID,
      message: "unexpected_transaction",
    });
    expect(track.mock.calls[0][1].reason_code).toBe("unexpected_transaction");
  });

  it.each([null, ""])(
    "earn.withdraw_simulation_failed falls back to unknown without a message (%p)",
    (message) => {
      trackEarnWithdrawSimulationFailed({
        assetCode: "USDC",
        poolId: POOL_ID,
        message,
      });
      expect(track.mock.calls[0][1].reason_code).toBe("unknown");
    },
  );

  it.each(["no_xlm", "fee_not_covered"] as const)(
    "earn.withdraw_xlm_fee_insufficient_shown (%s)",
    (reason) => {
      trackEarnWithdrawXlmFeeInsufficientShown({
        assetCode: "USDC",
        poolId: POOL_ID,
        reason,
      });
      expect(track).toHaveBeenCalledWith(
        "earn.withdraw_xlm_fee_insufficient_shown",
        { protocol: "blend", asset_code: "USDC", pool_id: POOL_ID, reason },
      );
    },
  );

  it("earn.withdraw_processing_dismissed", () => {
    trackEarnWithdrawDismissed({ assetCode: "USDC", poolId: POOL_ID });
    expect(track).toHaveBeenCalledWith("earn.withdraw_processing_dismissed", {
      protocol: "blend",
      asset_code: "USDC",
      pool_id: POOL_ID,
    });
  });

  it("carries what the deposit's simulation, fee and dismissal events do, plus the pool", () => {
    trackEarnSimulationFailed({ assetCode: "USDC", message: "x" });
    trackEarnXlmFeeInsufficientShown({ assetCode: "USDC", reason: "no_xlm" });
    trackEarnDepositDismissed({ assetCode: "USDC", poolId: POOL_ID });
    trackEarnWithdrawSimulationFailed({
      assetCode: "USDC",
      poolId: POOL_ID,
      message: "x",
    });
    trackEarnWithdrawXlmFeeInsufficientShown({
      assetCode: "USDC",
      poolId: POOL_ID,
      reason: "no_xlm",
    });
    trackEarnWithdrawDismissed({ assetCode: "USDC", poolId: POOL_ID });

    const props = track.mock.calls.map(
      ([, eventProps]: [string, Record<string, unknown>]) => eventProps,
    );
    const [simulationFailed, feeShown, dismissed] = props;
    expect(props.slice(3)).toEqual([
      { ...simulationFailed, pool_id: POOL_ID },
      { ...feeShown, pool_id: POOL_ID },
      dismissed,
    ]);
  });
});

// The outcome carries the deposit's volume under the same names, so one
// SUM(amount_usd) per direction covers both platforms.
describe("Earn withdraw outcome", () => {
  beforeEach(() => {
    track.mockClear();
  });

  it("earn.withdraw_completed carries the token, the pool, the amount and its USD value", () => {
    trackEarnWithdrawSuccess({ assetCode: "USDC", poolId: POOL_ID, volume });

    expect(track).toHaveBeenCalledWith("earn.withdraw_completed", {
      protocol: "blend",
      asset_code: "USDC",
      asset_issuer: USDC_ISSUER,
      asset_type: "classic",
      pool_id: POOL_ID,
      amount: 10,
      amount_usd: 20,
      amount_usd_status: "ok",
      amount_usd_rate: 2,
      amount_usd_source: "token_prices_v2",
      amount_usd_price_freshness: "confirmation_fetch",
    });
  });

  it("earn.withdraw_completed is earn.deposit_completed without apy, via_swap and source", () => {
    trackEarnDepositSuccess({
      assetCode: "USDC",
      poolId: POOL_ID,
      source: "home",
      apy: 0.0257,
      viaSwap: true,
      volume,
    });
    trackEarnWithdrawSuccess({ assetCode: "USDC", poolId: POOL_ID, volume });

    const [[, deposit], [, withdrawal]] = track.mock.calls;
    const { apy, via_swap: viaSwap, source, ...shared } = deposit;
    expect([apy, viaSwap, source]).toEqual([0.0257, true, "home"]);
    expect(withdrawal).toEqual(shared);
  });

  it("earn.withdraw_failed says whether liquidity failed it, with the failure category", () => {
    trackEarnWithdrawFail({
      assetCode: "USDC",
      poolId: POOL_ID,
      errorCode: "function_trapped",
      liquidityFailure: true,
      volume: {
        ...volume,
        reasonCode: "function_trapped",
        failureCategory: FailureCategory.PROTOCOL_OTHER,
      },
    });

    expect(track).toHaveBeenCalledWith("earn.withdraw_failed", {
      protocol: "blend",
      asset_code: "USDC",
      asset_issuer: USDC_ISSUER,
      asset_type: "classic",
      pool_id: POOL_ID,
      reason_code: "function_trapped",
      failure_category: "protocol_other",
      liquidity_failure: true,
      amount: 10,
      amount_usd: 20,
      amount_usd_status: "ok",
      amount_usd_rate: 2,
      amount_usd_source: "token_prices_v2",
      amount_usd_price_freshness: "confirmation_fetch",
    });
  });

  it("earn.withdraw_failed is earn.deposit_failed without source, plus liquidity_failure", () => {
    const failureVolume = {
      ...volume,
      reasonCode: "tx_bad_seq",
      failureCategory: FailureCategory.SEQUENCE,
    };
    trackEarnDepositFail({
      assetCode: "USDC",
      poolId: POOL_ID,
      source: "home",
      errorCode: "tx_bad_seq",
      volume: failureVolume,
    });
    trackEarnWithdrawFail({
      assetCode: "USDC",
      poolId: POOL_ID,
      errorCode: "tx_bad_seq",
      liquidityFailure: false,
      volume: failureVolume,
    });

    const [[, deposit], [, withdrawal]] = track.mock.calls;
    const { source, ...shared } = deposit;
    expect(source).toBe("home");
    expect(withdrawal).toEqual({ ...shared, liquidity_failure: false });
  });

  it("earn.withdraw_failed before the network reports unknown, with no volume", () => {
    trackEarnWithdrawFail({
      assetCode: "USDC",
      poolId: POOL_ID,
      liquidityFailure: false,
    });

    expect(track).toHaveBeenCalledWith("earn.withdraw_failed", {
      protocol: "blend",
      asset_code: "USDC",
      pool_id: POOL_ID,
      reason_code: "unknown",
      liquidity_failure: false,
    });
  });

  it("reports an unpriced withdrawal's status, never a USD figure of 0", () => {
    trackEarnWithdrawSuccess({
      assetCode: "USDC",
      poolId: POOL_ID,
      volume: { ...volume, sourceLeg: deriveLegUsd("10", null) },
    });

    const props = track.mock.calls[0][1];
    expect(props.amount_usd_status).toBe("no_price");
    expect(props.amount).toBe(10);
    expect(props).not.toHaveProperty("amount_usd");
    expect(props).not.toHaveProperty("amount_usd_rate");
  });
});
