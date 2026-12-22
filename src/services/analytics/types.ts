import { AnalyticsEvent } from "config/analyticsConfig";
import { QRCodeSource } from "config/constants";
import type { SwapRoute } from "config/types";
import type { EarnSource } from "ducks/earn";
import { PriceFreshness, PriceSource } from "helpers/confirmationPriceSnapshot";
import {
  AssetIdentity,
  FailureCategory,
  LegUsdResult,
  LegUsdStatus,
} from "helpers/usdVolume";

export enum TransactionType {
  Classic = "classic",
  Soroban = "soroban",
}

/**
 * USD volume telemetry for a settled terminal event's source leg — the raw
 * materials `services/analytics/transactions.ts` flattens into the final
 * Amplitude properties (`amount_usd*`), shared across `payment.completed`,
 * `payment.failed`, `swap.completed`, `swap.failed`,
 * `earn.deposit_completed`, and `earn.deposit_failed`. Optional on the
 * carrying event interfaces: a pre-submit failure never reaches a call site
 * that has this data, so its terminal event emits without volume properties.
 */
export interface PaymentVolume {
  identity: AssetIdentity;
  /** Source token amount, whole units. */
  amount: number;
  sourceLeg: LegUsdResult;
  priceSource: PriceSource;
  priceFreshness: PriceFreshness;
}

/** USD volume telemetry for `swap.completed` — source leg, settled destination leg, and both slippage figures. */
export interface SwapVolume extends PaymentVolume {
  toIdentity: AssetIdentity;
  toAmount?: number;
  /** Destination amount the quote promised, frozen at confirmation. */
  toAmountQuoted?: number;
  /**
   * The catalog also allows `not_observed` for a destination leg, but mobile
   * cannot produce it: the settled amount is read from the submit response,
   * which is already in hand at the emit site.
   */
  toAmountUsdStatus: LegUsdStatus;
  toAmountUsd?: number;
  toAmountUsdRate?: number;
  usdSlippagePct?: number;
  executionSlippagePct?: number;
}

/** USD volume + failure classification for `payment.failed` / `swap.failed`. `toIdentity` present iff the failure is a swap. */
export interface FailureVolume {
  identity: AssetIdentity;
  toIdentity?: AssetIdentity;
  amount: number;
  sourceLeg: LegUsdResult;
  priceSource: PriceSource;
  priceFreshness: PriceFreshness;
  reasonCode: string;
  failureCategory: FailureCategory;
}

export type AnalyticsEventName = AnalyticsEvent;
export type AnalyticsProps = Record<string, unknown> | undefined;

export interface SignedTransactionEvent {
  dappDomain?: string;
  /** Defaults to "dapp_api"; internal flows use the dedicated helpers. */
  source?: "dapp_api" | "internal";
}

export interface SubmittedTransactionEvent {
  dappDomain?: string;
}

export enum TransactionOperationType {
  Payment = "payment",
  PathPayment = "pathPayment",
  Swap = "swap",
  SorobanToken = "sorobanToken",
  SendCollectible = "sendCollectible",
}

export enum SimulationTransactionType {
  ContractTransfer = "contract_transfer",
  CollectibleTransfer = "collectible_transfer",
}

export interface TransactionSuccessEvent {
  collectionAddress?: string;
  tokenId?: string;
  sourceToken?: string;
  destToken?: string;
  allowedSlippage?: string;
  operationType?: TransactionOperationType;
  /** Direct-payment volume. Absent for collectible sends (unpriced, out of scope) and the unreachable path-payment branch. */
  volume?: PaymentVolume;
}

export interface SwapSuccessEvent {
  sourceToken: string;
  destToken: string;
  sourceAmount?: string;
  destAmount?: string;
  allowedSlippage?: string;
  isSwap: true;
  /** Entry-point tag ("token_details" or "earn"); omitted from the payload when absent */
  source?: string;
  /** The quoted route; absent when no route was in hand. */
  route?: SwapRoute;
  volume?: SwapVolume;
}

export interface TransactionErrorEvent {
  error: string;
  errorCode?: string;
  operationType?: TransactionOperationType;
  isSwap?: boolean;
  sourceToken?: string;
  destToken?: string;
  sourceAmount?: string;
  destAmount?: string;
  /** A swap's entry-point tag, as on `SwapSuccessEvent`. */
  source?: string;
  /** A swap's quoted route, as on `SwapSuccessEvent`; ignored for payments. */
  route?: SwapRoute;
  /** Absent for collectible-send failures (unpriced, out of scope) and any pre-submit failure. */
  volume?: FailureVolume;
}

export interface QRScanEvent {
  context: QRCodeSource;
  timeToScan?: number;
  error?: string;
}

// Earn deposit (Blend). A deposit that reached the network carries its USD
// volume, as a payment does on payment.completed / payment.failed.
export interface EarnDepositSuccessEvent {
  assetCode: string;
  poolId?: string;
  apy?: number | null;
  /** Whether a swap finished earlier in this Earn session. */
  viaSwap: boolean;
  /** Where the Earn session was opened from. */
  source: EarnSource;
  /** Absent when the deposited balance couldn't be found. */
  volume?: PaymentVolume;
}

export interface EarnDepositErrorEvent {
  assetCode: string;
  poolId?: string;
  /** Where the Earn session was opened from. */
  source: EarnSource;
  errorCode?: string;
  /** Absent for a failure before submission, and when the deposited balance couldn't be found. */
  volume?: FailureVolume;
}

// Earn withdraw (Blend): a deposit's outcome without what only a deposit has
// (an entry point, an APY, a swap before it). The volume is the amount shown,
// never a full exit's 1.005x request.
export interface EarnWithdrawSuccessEvent {
  assetCode: string;
  poolId: string;
  volume?: PaymentVolume;
}

export interface EarnWithdrawErrorEvent {
  assetCode: string;
  poolId: string;
  errorCode?: string;
  /** Whether the pool could no longer pay out the amount. */
  liquidityFailure: boolean;
  /** Absent for a failure before submission. */
  volume?: FailureVolume;
}
