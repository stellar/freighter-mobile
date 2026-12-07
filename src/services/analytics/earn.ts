import { AnalyticsEvent } from "config/analyticsConfig";
import { scrubStrKeys } from "helpers/stellarStrKey";
import { track } from "services/analytics/core";

/**
 * Earn (Blend deposit) funnel events. Names and properties match the
 * extension's (`popup/metrics/earn.ts`), so both platforms land in the same
 * Amplitude funnel. None of these steps carries an amount or a fiat value;
 * the deposit's outcome events in `transactions.ts` carry its USD volume, as
 * a payment's do.
 */

/**
 * The protocol every `earn.*` event is about, so a dashboard can split Earn by
 * provider. Blend is the only one today; once a second provider exists this
 * comes from the pool the flow chose. Same value as the extension's.
 */
export const EARN_PROTOCOL = "blend";

/** Tracks an `earn.*` event, tagged with its protocol. */
export const trackEarn = (
  event: Parameters<typeof track>[0],
  props: Record<string, unknown>,
): void => track(event, { ...props, protocol: EARN_PROTOCOL });

/** How the user chose to get a token they don't hold enough of. */
export type EarnFundingAction = "buy" | "swap" | "transfer";

/**
 * Why the deposit stopped for the XLM fee: no spendable XLM at all, before
 * simulating, or less than the fee simulation measured.
 */
export type EarnXlmFeeReason = "no_xlm" | "fee_not_covered";

/** A held token was picked to deposit. */
export const trackEarnTokenSelected = ({
  assetCode,
  poolId,
  apy,
}: {
  assetCode: string;
  poolId: string;
  apy: number | null;
}): void => {
  trackEarn(AnalyticsEvent.EARN_TOKEN_SELECTED, {
    asset_code: assetCode,
    pool_id: poolId,
    apy,
  });
};

/**
 * The "Not enough" sheet opened for a token the user doesn't hold.
 * `variant` names the buttons it shows ("buy-swap-or-transfer" and so on).
 */
export const trackEarnBalanceInsufficientShown = ({
  assetCode,
  variant,
}: {
  assetCode: string;
  variant: string;
}): void => {
  trackEarn(AnalyticsEvent.EARN_BALANCE_INSUFFICIENT_SHOWN, {
    asset_code: assetCode,
    variant,
  });
};

/** A button on the "Not enough" sheet was tapped. Receive is "transfer". */
export const trackEarnFundingActionSelected = ({
  assetCode,
  action,
}: {
  assetCode: string;
  action: EarnFundingAction;
}): void => {
  trackEarn(AnalyticsEvent.EARN_FUNDING_ACTION_SELECTED, {
    asset_code: assetCode,
    action,
  });
};

/**
 * A pool's details opened: from the amount screen's pool card, or a token
 * on a Positions pool screen, which opens that token's position.
 */
export const trackEarnPoolDetailsOpened = ({
  poolId,
  source,
}: {
  poolId: string;
  source: "earn_amount" | "position_row";
}): void => {
  trackEarn(AnalyticsEvent.EARN_POOL_DETAILS_OPENED, {
    pool_id: poolId,
    source,
  });
};

/**
 * What opened a frozen pool's sheet. An entry into Earn the pool turns away,
 * named as in `EarnSource`: Home's Earn button, the Positions tab's Deposit
 * button, or its empty card's Start Earning. Or a position's notice: a pool's
 * screen (opened by its pool card) or a supplied token's (opened by its row).
 * Same values as the extension's.
 */
export const POOL_FROZEN_INFO_SOURCE = {
  HOME: "home",
  POSITIONS_PILL: "positions_pill",
  POSITIONS_EMPTY: "positions_empty",
  POOL_CARD: "pool_card",
  POSITION_ROW: "position_row",
} as const;

export type PoolFrozenInfoSource =
  (typeof POOL_FROZEN_INFO_SOURCE)[keyof typeof POOL_FROZEN_INFO_SOURCE];

/**
 * A frozen pool's sheet opened, explaining why it takes no deposits.
 * `poolStatus` is the backend's (ADMIN_FROZEN, FROZEN or SETUP).
 */
export const trackEarnPoolFrozenInfoOpened = ({
  poolId,
  poolStatus,
  source,
}: {
  poolId: string;
  poolStatus: string | null;
  source: PoolFrozenInfoSource;
}): void => {
  trackEarn(AnalyticsEvent.EARN_POOL_FROZEN_INFO_OPENED, {
    pool_id: poolId,
    pool_status: poolStatus,
    source,
  });
};

/** Max was tapped on the amount screen; 25% and 50% aren't reported. */
export const trackEarnMaxAmountSelected = ({
  assetCode,
}: {
  assetCode: string;
}): void => {
  trackEarn(AnalyticsEvent.EARN_MAX_AMOUNT_SELECTED, {
    asset_code: assetCode,
    percent: 100,
  });
};

export const trackEarnXlmFeeInsufficientShown = ({
  assetCode,
  reason,
}: {
  assetCode: string;
  reason: EarnXlmFeeReason;
}): void => {
  trackEarn(AnalyticsEvent.EARN_XLM_FEE_INSUFFICIENT_SHOWN, {
    asset_code: assetCode,
    reason,
  });
};

/**
 * Simulating the deposit failed. As in the extension, `reason_code` is the
 * failure's own message with any Stellar address masked, since a simulation
 * has no result codes to report.
 */
export const trackEarnSimulationFailed = ({
  assetCode,
  message,
}: {
  assetCode: string;
  message: string;
}): void => {
  trackEarn(AnalyticsEvent.EARN_SIMULATION_FAILED, {
    asset_code: assetCode,
    reason_code: scrubStrKeys(message) || "unknown",
  });
};

/** The processing screen was closed before the deposit settled. */
export const trackEarnDepositDismissed = ({
  assetCode,
  poolId,
}: {
  assetCode: string;
  poolId: string;
}): void => {
  trackEarn(AnalyticsEvent.EARN_DEPOSIT_DISMISSED, {
    asset_code: assetCode,
    pool_id: poolId,
  });
};
