import {
  Account,
  Address,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { BLEND_FIXED_POOL_IDS } from "config/blend";
import { NETWORKS } from "config/constants";
import {
  BlendRequestType,
  buildBlendRequestScVal,
  buildBlendSubmitOp,
} from "helpers/blend";
import {
  BlendWithdrawAuthMismatchError,
  assertBlendWithdrawAuth,
} from "helpers/blendWithdrawGuard";

const POOL = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
const OTHER_POOL = "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD";
const TOKEN = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const USER = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const OTHER_USER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();
const PASSPHRASE = Networks.PUBLIC;

const requests = () => [
  buildBlendRequestScVal({
    assetId: TOKEN,
    amount: "5000000",
    requestType: BlendRequestType.WithdrawCollateral,
  }),
];

const invokeArgs = (pool = POOL, to = USER, fnName = "submit") =>
  new xdr.InvokeContractArgs({
    contractAddress: new Address(pool).toScAddress(),
    functionName: fnName,
    args: [
      new Address(USER).toScVal(),
      new Address(USER).toScVal(),
      new Address(to).toScVal(),
      xdr.ScVal.scvVec(requests()),
    ],
  });

const invocation = (
  fn: xdr.SorobanAuthorizedFunction,
  subInvocations: xdr.SorobanAuthorizedInvocation[] = [],
) => new xdr.SorobanAuthorizedInvocation({ function: fn, subInvocations });

const contractFn = (args: xdr.InvokeContractArgs) =>
  xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(args);

const sourceAuth = (root: xdr.SorobanAuthorizedInvocation) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: root,
  });

const addressAuth = (root: xdr.SorobanAuthorizedInvocation) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(USER).toScAddress(),
        nonce: BigInt(1),
        signatureExpirationLedger: 100,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: root,
  });

const goodRoot = () => invocation(contractFn(invokeArgs()));

const hostFunctionOp = (
  args: xdr.InvokeContractArgs,
  auth: xdr.SorobanAuthorizationEntry[] = [],
) =>
  Operation.invokeHostFunction({
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(args),
    auth,
  });

const txXdr = (ops: xdr.Operation[]) => {
  const builder = new TransactionBuilder(new Account(USER, "1"), {
    fee: "100",
    networkPassphrase: PASSPHRASE,
    timebounds: { minTime: 0, maxTime: 0 },
  });
  ops.forEach((op) => builder.addOperation(op));
  return builder.build().toXDR();
};

// What the app built: the real builder's operation.
const built = () =>
  txXdr([
    buildBlendSubmitOp({ poolId: POOL, publicKey: USER, requests: requests() }),
  ]);

// What simulation hands back: the same call plus its auth entries.
const prepared = (
  auth: xdr.SorobanAuthorizationEntry[],
  args: xdr.InvokeContractArgs = invokeArgs(),
) => txXdr([hostFunctionOp(args, auth)]);

const check = (preparedXdr: string) =>
  assertBlendWithdrawAuth({
    builtXdr: built(),
    preparedXdr,
    networkPassphrase: PASSPHRASE,
    poolId: POOL,
    publicKey: USER,
  });

describe("assertBlendWithdrawAuth", () => {
  it("accepts the call the app built with its one source-account auth entry", () => {
    expect(() => check(prepared([sourceAuth(goodRoot())]))).not.toThrow();
  });

  const rejects: [string, () => string][] = [
    ["no auth entries", () => prepared([])],
    [
      "two auth entries",
      () => prepared([sourceAuth(goodRoot()), sourceAuth(goodRoot())]),
    ],
    ["address credentials", () => prepared([addressAuth(goodRoot())])],
    [
      "a root on another contract",
      () =>
        prepared([sourceAuth(invocation(contractFn(invokeArgs(OTHER_POOL))))]),
    ],
    [
      "a root function that is not submit",
      () =>
        prepared([
          sourceAuth(
            invocation(contractFn(invokeArgs(POOL, USER, "transfer"))),
          ),
        ]),
    ],
    [
      "root args with a different to",
      () =>
        prepared([
          sourceAuth(invocation(contractFn(invokeArgs(POOL, OTHER_USER)))),
        ]),
    ],
    [
      "a sub-invocation",
      () =>
        prepared([
          sourceAuth(
            invocation(contractFn(invokeArgs()), [
              invocation(
                contractFn(
                  new xdr.InvokeContractArgs({
                    contractAddress: new Address(TOKEN).toScAddress(),
                    functionName: "transfer",
                    args: [
                      new Address(USER).toScVal(),
                      new Address(POOL).toScVal(),
                      xdr.ScVal.scvVoid(),
                    ],
                  }),
                ),
              ),
            ]),
          ),
        ]),
    ],
    [
      "a prepared host function on another pool",
      () =>
        prepared(
          [sourceAuth(invocation(contractFn(invokeArgs(OTHER_POOL))))],
          invokeArgs(OTHER_POOL),
        ),
    ],
    [
      "a prepared host function with a different to",
      () =>
        prepared(
          [sourceAuth(invocation(contractFn(invokeArgs(POOL, OTHER_USER))))],
          invokeArgs(POOL, OTHER_USER),
        ),
    ],
    [
      "a prepared transaction with two operations",
      () =>
        txXdr([
          hostFunctionOp(invokeArgs(), [sourceAuth(goodRoot())]),
          hostFunctionOp(invokeArgs()),
        ]),
    ],
  ];

  it.each(rejects)("throws for %s", (_name, makePrepared) => {
    const preparedXdr = makePrepared();
    expect(() => check(preparedXdr)).toThrow(BlendWithdrawAuthMismatchError);
  });

  it("throws when the built call is not on the picked pool", () => {
    expect(() =>
      assertBlendWithdrawAuth({
        builtXdr: built(),
        preparedXdr: prepared([sourceAuth(goodRoot())]),
        networkPassphrase: PASSPHRASE,
        poolId: OTHER_POOL,
        publicKey: USER,
      }),
    ).toThrow(BlendWithdrawAuthMismatchError);
  });

  it("throws when the addresses are not the user's", () => {
    expect(() =>
      assertBlendWithdrawAuth({
        builtXdr: built(),
        preparedXdr: prepared([sourceAuth(goodRoot())]),
        networkPassphrase: PASSPHRASE,
        poolId: POOL,
        publicKey: OTHER_USER,
      }),
    ).toThrow(BlendWithdrawAuthMismatchError);
  });
});
