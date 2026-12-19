import {
  Account,
  Address,
  Keypair,
  Networks,
  Operation,
  Transaction,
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
  isBlendWithdrawAuthMismatchMessage,
} from "helpers/blendWithdrawGuard";

const POOL = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
const OTHER_POOL = "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD";
const TOKEN = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const USER = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const OTHER_USER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();
const PASSPHRASE = Networks.PUBLIC;

const request = (
  amount = "5000000",
  requestType = BlendRequestType.WithdrawCollateral,
) => buildBlendRequestScVal({ assetId: TOKEN, amount, requestType });

const requests = () => [request()];

const invokeArgs = (
  pool = POOL,
  to = USER,
  fnName = "submit",
  requestVals = requests(),
) =>
  new xdr.InvokeContractArgs({
    contractAddress: new Address(pool).toScAddress(),
    functionName: fnName,
    args: [
      new Address(USER).toScVal(),
      new Address(USER).toScVal(),
      new Address(to).toScVal(),
      xdr.ScVal.scvVec(requestVals),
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

const txXdr = (ops: xdr.Operation[], source = USER) => {
  const builder = new TransactionBuilder(new Account(source, "1"), {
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

const changedRequest = () => [request("5000001")];

const subInvocation = () =>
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
  );

const createContractRoot = () =>
  invocation(
    xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractHostFn(
      new xdr.CreateContractArgs({
        contractIdPreimage:
          xdr.ContractIdPreimage.contractIdPreimageFromAddress(
            new xdr.ContractIdPreimageFromAddress({
              address: new Address(USER).toScAddress(),
              salt: Buffer.alloc(32),
            }),
          ),
        executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
      }),
    ),
  );

const expectMismatch = (run: () => void, reason: string) => {
  expect(run).toThrow(BlendWithdrawAuthMismatchError);
  expect(run).toThrow(`Blend withdraw auth mismatch: ${reason}`);
};

describe("assertBlendWithdrawAuth", () => {
  it("accepts the call the app built with its one source-account auth entry", () => {
    expect(() => check(prepared([sourceAuth(goodRoot())]))).not.toThrow();
  });

  // Each row trips exactly one check; the rest of the prepared transaction
  // is the good one.
  const rejects: [string, string, () => string][] = [
    [
      "a prepared transaction with two operations",
      "operation",
      () =>
        txXdr([
          hostFunctionOp(invokeArgs(), [sourceAuth(goodRoot())]),
          hostFunctionOp(invokeArgs()),
        ]),
    ],
    [
      "a single operation that is not invokeHostFunction",
      "operation",
      () => txXdr([Operation.bumpSequence({ bumpTo: "100" })]),
    ],
    [
      "a prepared host function with a changed request",
      "host function",
      () =>
        prepared(
          [sourceAuth(goodRoot())],
          invokeArgs(POOL, USER, "submit", changedRequest()),
        ),
    ],
    [
      "a prepared host function on another pool",
      "host function",
      () => prepared([sourceAuth(goodRoot())], invokeArgs(OTHER_POOL)),
    ],
    [
      "a prepared host function with a different to",
      "host function",
      () => prepared([sourceAuth(goodRoot())], invokeArgs(POOL, OTHER_USER)),
    ],
    ["no auth entries", "auth entries", () => prepared([])],
    [
      "two auth entries",
      "auth entries",
      () => prepared([sourceAuth(goodRoot()), sourceAuth(goodRoot())]),
    ],
    [
      "address credentials",
      "credentials",
      () => prepared([addressAuth(goodRoot())]),
    ],
    [
      "a create-contract root",
      "root function",
      () => prepared([sourceAuth(createContractRoot())]),
    ],
    [
      "a root with a changed request",
      "root call",
      () =>
        prepared([
          sourceAuth(
            invocation(
              contractFn(invokeArgs(POOL, USER, "submit", changedRequest())),
            ),
          ),
        ]),
    ],
    [
      "a root on another contract",
      "root call",
      () =>
        prepared([sourceAuth(invocation(contractFn(invokeArgs(OTHER_POOL))))]),
    ],
    [
      "a root function that is not submit",
      "root call",
      () =>
        prepared([
          sourceAuth(
            invocation(contractFn(invokeArgs(POOL, USER, "transfer"))),
          ),
        ]),
    ],
    [
      "root args with a different to",
      "root call",
      () =>
        prepared([
          sourceAuth(invocation(contractFn(invokeArgs(POOL, OTHER_USER)))),
        ]),
    ],
    [
      "a sub-invocation",
      "sub-invocations",
      () =>
        prepared([
          sourceAuth(invocation(contractFn(invokeArgs()), [subInvocation()])),
        ]),
    ],
  ];

  it("throws when the prepared transaction is sent from another account", () => {
    expectMismatch(
      () =>
        check(
          txXdr(
            [hostFunctionOp(invokeArgs(), [sourceAuth(goodRoot())])],
            OTHER_USER,
          ),
        ),
      "source",
    );
  });

  it("throws for a fee-bumped prepared transaction", () => {
    const inner = TransactionBuilder.fromXDR(
      prepared([sourceAuth(goodRoot())]),
      PASSPHRASE,
    ) as Transaction;
    const feeBump = TransactionBuilder.buildFeeBumpTransaction(
      Keypair.fromPublicKey(OTHER_USER),
      "200",
      inner,
      PASSPHRASE,
    );
    expectMismatch(() => check(feeBump.toXDR()), "source");
  });

  it.each(rejects)("throws for %s", (_name, reason, makePrepared) => {
    const preparedXdr = makePrepared();
    expectMismatch(() => check(preparedXdr), reason);
  });

  it("throws when the built call is not on the picked pool", () => {
    expectMismatch(
      () =>
        assertBlendWithdrawAuth({
          builtXdr: built(),
          preparedXdr: prepared([sourceAuth(goodRoot())]),
          networkPassphrase: PASSPHRASE,
          poolId: OTHER_POOL,
          publicKey: USER,
        }),
      "call",
    );
  });

  it("throws when the addresses are not the user's", () => {
    expectMismatch(
      () =>
        assertBlendWithdrawAuth({
          builtXdr: built(),
          preparedXdr: prepared([sourceAuth(goodRoot())]),
          networkPassphrase: PASSPHRASE,
          poolId: POOL,
          publicKey: OTHER_USER,
        }),
      "addresses",
    );
  });
});

describe("isBlendWithdrawAuthMismatchMessage", () => {
  it("recognizes the guard's own message", () => {
    const { message } = new BlendWithdrawAuthMismatchError(
      "Blend withdraw auth mismatch: auth entries",
    );
    expect(isBlendWithdrawAuthMismatchMessage(message)).toBe(true);
  });

  it("recognizes a message thrown by the guard itself", () => {
    let message = "";
    try {
      check(prepared([]));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(isBlendWithdrawAuthMismatchMessage(message)).toBe(true);
  });

  it("rejects any other message", () => {
    expect(
      isBlendWithdrawAuthMismatchMessage("HostError: Error(Contract, #1207)"),
    ).toBe(false);
    expect(isBlendWithdrawAuthMismatchMessage(null)).toBe(false);
    expect(isBlendWithdrawAuthMismatchMessage(undefined)).toBe(false);
  });
});
