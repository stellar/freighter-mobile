import { Address, Contract, XdrLargeInt, xdr } from "@stellar/stellar-sdk";

/**
 * Blend v2 pool `Request.request_type`. The protocol docs name 0/2 `Deposit` and
 * `Deposit Collateral`; blend-sdk-js names them `Supply`/`SupplyCollateral`.
 * Same values either way.
 *
 * Only the deposit/withdraw half is modelled here — borrow (4), repay (5) and the
 * auction fill types (6-9) are not reachable from Freighter.
 */
export enum BlendRequestType {
  Supply = 0,
  Withdraw = 1,
  SupplyCollateral = 2,
  WithdrawCollateral = 3,
}

interface BuildBlendRequestScValParams {
  /** The reserve's asset contract address (the SAC / SEP-41 token), not the pool. */
  assetId: string;
  /** Base-10 string in the asset's smallest unit (i.e. already scaled by decimals). */
  amount: string;
  requestType: BlendRequestType;
}

/**
 * Encodes Blend v2's `Request { address, amount, request_type }` struct.
 *
 * Soroban encodes a UDT struct as an ScMap whose Symbol keys are in ascending
 * BYTE order: address, amount, request_type. This is hand-built rather than going
 * through `nativeToScVal`, which sorts with `String.localeCompare` — locale
 * collation ignores `_`, so it is not byte order in general (it would invert
 * `r_two` vs `reactivity`, for instance). For these three keys the two orders
 * happen to agree, but relying on that is a trap for the next struct.
 */
export const buildBlendRequestScVal = ({
  assetId,
  amount,
  requestType,
}: BuildBlendRequestScValParams): xdr.ScVal =>
  xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("address"),
      val: new Address(assetId).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("amount"),
      val: new XdrLargeInt("i128", amount).toI128(),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("request_type"),
      val: xdr.ScVal.scvU32(requestType),
    }),
  ]);

interface BuildBlendSubmitOpParams {
  poolId: string;
  publicKey: string;
  requests: xdr.ScVal[];
}

/**
 * Builds `pool.submit(from, spender, to, requests)`.
 *
 * All three addresses are the user: they own the position, pay for it, and receive
 * it. Because `from`/`spender` equal the transaction source account, simulation
 * returns the auth entry with source-account credentials, so the envelope
 * signature covers it — no `authorizeEntry` round-trip is needed.
 *
 * We use `submit` rather than `submit_with_allowance`: the pool pulls the asset via
 * `require_auth` on the SAC's `transfer` within this same transaction, so there is
 * no separate approval step.
 */
export const buildBlendSubmitOp = ({
  poolId,
  publicKey,
  requests,
}: BuildBlendSubmitOpParams) => {
  const user = new Address(publicKey).toScVal();

  return new Contract(poolId).call(
    "submit",
    user,
    user,
    user,
    xdr.ScVal.scvVec(requests),
  );
};

/** Blend pool contract error #1207, `InvalidUtilRate`: the withdrawal would push utilization over the pool's cap. */
export const BLEND_INVALID_UTIL_RATE = 1207;

/** Stellar asset contract error #13, `TrustlineMissingError`: the user has no trustline for the token. */
export const SAC_TRUSTLINE_MISSING = 13;

export type BlendWithdrawRequest = {
  requestType: BlendRequestType.WithdrawCollateral | BlendRequestType.Withdraw;
  amount: bigint;
};

// ceil(bucket × 1.005)
const overAsk = (bucket: bigint) =>
  (bucket * BigInt(1005) + BigInt(999)) / BigInt(1000);

/**
 * The requests that withdraw `amountRaw` (raw token units) from a position
 * held as `collateralRaw` + `plainRaw`.
 */
export const getBlendWithdrawRequests = ({
  amountRaw,
  totalRaw,
  collateralRaw,
  plainRaw,
}: {
  amountRaw: bigint;
  totalRaw: bigint;
  collateralRaw: bigint;
  plainRaw: bigint;
}): BlendWithdrawRequest[] => {
  const zero = BigInt(0);
  if (amountRaw <= zero || collateralRaw + plainRaw <= zero) {
    throw new Error("Nothing to withdraw");
  }

  const requests: BlendWithdrawRequest[] = [];

  // "Everything": the pool caps an over-ask at the balance and deletes the
  // position, so no dust stays.
  if (amountRaw >= totalRaw || amountRaw >= collateralRaw + plainRaw) {
    if (collateralRaw > zero) {
      requests.push({
        requestType: BlendRequestType.WithdrawCollateral,
        amount: overAsk(collateralRaw),
      });
    }
    if (plainRaw > zero) {
      requests.push({
        requestType: BlendRequestType.Withdraw,
        amount: overAsk(plainRaw),
      });
    }
    return requests;
  }

  // Partial: collateral first, then plain supply for the remainder.
  const fromCollateral = amountRaw < collateralRaw ? amountRaw : collateralRaw;
  const rest = amountRaw - fromCollateral;
  if (fromCollateral > zero) {
    requests.push({
      requestType: BlendRequestType.WithdrawCollateral,
      amount: fromCollateral,
    });
  }
  if (rest > zero) {
    requests.push({ requestType: BlendRequestType.Withdraw, amount: rest });
  }
  return requests;
};

/** The contract error code in a simulation failure message, e.g. `Error(Contract, #1207)`, or null. */
export const getBlendContractErrorCode = (
  message: string | null | undefined,
): number | null => {
  const match = message?.match(/Error\(Contract, #(\d+)\)/);
  return match ? Number(match[1]) : null;
};
