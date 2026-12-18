import {
  FeeBumpTransaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { addressToString, getContractInvocation } from "helpers/soroban";

const MISMATCH_PREFIX = "Blend withdraw auth mismatch: ";

export class BlendWithdrawAuthMismatchError extends Error {}

/**
 * Whether a stored error message is the guard's. The transaction builder keeps
 * a failure as text, so callers can't use `instanceof`.
 */
export const isBlendWithdrawAuthMismatchMessage = (
  message: string | null | undefined,
): boolean => !!message && message.startsWith(MISMATCH_PREFIX);

// Annotated so TypeScript narrows past a call to it.
const mismatch: (what: string) => never = (what) => {
  throw new BlendWithdrawAuthMismatchError(`${MISMATCH_PREFIX}${what}`);
};

/** The transaction's source and its one `invokeHostFunction`. */
const onlyInvoke = (txXdr: string, networkPassphrase: string) => {
  const tx = TransactionBuilder.fromXDR(txXdr, networkPassphrase);
  // A fee bump wraps the transaction in another account's envelope.
  if (tx instanceof FeeBumpTransaction) {
    mismatch("source");
  }
  const { operations, source } = tx;
  if (operations.length !== 1 || operations[0].type !== "invokeHostFunction") {
    mismatch("operation");
  }
  return { source, op: operations[0] };
};

/**
 * Refuses a prepared Blend withdrawal that is anything but the call the app
 * built: the same source account, not fee-bumped, one `invokeHostFunction`,
 * the same host function byte for byte, and
 * exactly one source-account auth entry whose root is that `submit` call with
 * nothing nested. The prepared transaction comes from the backend's
 * simulation, so this is what stops it from authorizing more than the user
 * was shown.
 */
export const assertBlendWithdrawAuth = ({
  builtXdr,
  preparedXdr,
  networkPassphrase,
  poolId,
  publicKey,
}: {
  builtXdr: string;
  preparedXdr: string;
  networkPassphrase: string;
  poolId: string;
  publicKey: string;
}) => {
  const { source: builtSource, op: built } = onlyInvoke(
    builtXdr,
    networkPassphrase,
  );
  const { source: preparedSource, op: prepared } = onlyInvoke(
    preparedXdr,
    networkPassphrase,
  );

  // 0. The prepared transaction is sent from the account the app built it
  // for.
  if (preparedSource !== builtSource) {
    mismatch("source");
  }

  // 1. What the app built is submit(user, user, user, requests) on the picked
  // pool.
  const invocation = getContractInvocation(built);
  if (
    !invocation ||
    invocation.contractId !== poolId ||
    invocation.fnName !== "submit"
  ) {
    mismatch("call");
  }
  const { args } = invocation;
  if (
    args.length < 3 ||
    args
      .slice(0, 3)
      .some(
        (arg) =>
          arg.type !== "scvAddress" ||
          addressToString(xdr.expectUnionVariant(arg, "scvAddress").address) !==
            publicKey,
      )
  ) {
    mismatch("addresses");
  }

  // 2. The prepared host function is the built one, byte for byte.
  if (prepared.func.toXDR("base64") !== built.func.toXDR("base64")) {
    mismatch("host function");
  }

  // 3. Exactly one source-account auth entry authorizing that call, with
  // nothing nested.
  const auth = prepared.auth ?? [];
  if (auth.length !== 1) {
    mismatch("auth entries");
  }
  if (auth[0].credentials.type !== "sorobanCredentialsSourceAccount") {
    mismatch("credentials");
  }
  const root = auth[0].rootInvocation;
  if (root.function.type !== "sorobanAuthorizedFunctionTypeContractFn") {
    mismatch("root function");
  }
  if (
    root.function.contractFn.toXDR("base64") !==
    xdr
      .expectUnionVariant(built.func, "hostFunctionTypeInvokeContract")
      .invokeContract.toXDR("base64")
  ) {
    mismatch("root call");
  }
  if (root.subInvocations.length !== 0) {
    mismatch("sub-invocations");
  }
};
