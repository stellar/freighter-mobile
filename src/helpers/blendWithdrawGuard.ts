import {
  Operation,
  Transaction,
  TransactionBuilder,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { addressToString, getContractInvocation } from "helpers/soroban";

export class BlendWithdrawAuthMismatchError extends Error {}

const mismatch = (what: string): never => {
  throw new BlendWithdrawAuthMismatchError(
    `Blend withdraw auth mismatch: ${what}`,
  );
};

// Contract, function and args as one comparable string. Bigints are strings,
// since JSON can't carry them.
const describeCall = (
  contractAddress: string,
  functionName: string,
  args: xdr.ScVal[],
): string =>
  JSON.stringify([
    contractAddress,
    functionName,
    args.map((arg) =>
      JSON.stringify(scValToNative(arg), (_key, value: unknown) =>
        typeof value === "bigint" ? value.toString() : value,
      ),
    ),
  ]);

const onlyInvoke = (txXdr: string, networkPassphrase: string) => {
  const tx = TransactionBuilder.fromXDR(
    txXdr,
    networkPassphrase,
  ) as Transaction;
  if (
    tx.operations.length !== 1 ||
    tx.operations[0].type !== "invokeHostFunction"
  ) {
    mismatch("operation");
  }
  return tx.operations[0] as Operation.InvokeHostFunction;
};

const describeHostFunction = (op: Operation.InvokeHostFunction): string => {
  const invocation = getContractInvocation(op);
  if (!invocation) {
    return mismatch("host function");
  }
  return describeCall(
    invocation.contractId,
    invocation.fnName,
    invocation.args,
  );
};

/**
 * Refuses a prepared Blend withdrawal that is anything but the call the app
 * built: one `invokeHostFunction`, the same host function, and exactly one
 * source-account auth entry whose root is that `submit` call with nothing
 * nested. The prepared transaction comes from the backend's simulation, so
 * this is what stops it from authorizing more than the user was shown.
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
  const built = onlyInvoke(builtXdr, networkPassphrase);
  const prepared = onlyInvoke(preparedXdr, networkPassphrase);

  // 1. The prepared call is the one built: submit(user, user, user, requests)
  // on the picked pool.
  const builtCall = describeHostFunction(built);
  if (describeHostFunction(prepared) !== builtCall) {
    mismatch("host function");
  }
  const invocation = getContractInvocation(prepared);
  if (
    !invocation ||
    invocation.contractId !== poolId ||
    invocation.fnName !== "submit"
  ) {
    mismatch("call");
  }
  const { args } = invocation!;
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

  // 2. Exactly one source-account auth entry authorizing that call, with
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
  const rootFn = xdr.expectUnionVariant(
    root.function,
    "sorobanAuthorizedFunctionTypeContractFn",
  ).contractFn;
  if (
    describeCall(
      addressToString(rootFn.contractAddress),
      rootFn.functionName.toString(),
      rootFn.args,
    ) !== builtCall
  ) {
    mismatch("root call");
  }
  if (root.subInvocations.length !== 0) {
    mismatch("sub-invocations");
  }
};
