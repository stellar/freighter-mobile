import { Address, xdr } from "@stellar/stellar-sdk";
import { BLEND_FIXED_POOL_IDS } from "config/blend";
import { NETWORKS } from "config/constants";
import {
  BlendRequestType,
  buildBlendRequestScVal,
  buildBlendSubmitOp,
  getBlendContractErrorCode,
  getBlendWithdrawRequests,
} from "helpers/blend";

const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
const USDC_SAC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const PUBLIC_KEY = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";

describe("buildBlendRequestScVal", () => {
  it("encodes Request as a map keyed address, amount, request_type in that order", () => {
    const val = buildBlendRequestScVal({
      assetId: USDC_SAC,
      amount: "5000000000",
      requestType: BlendRequestType.SupplyCollateral,
    });

    const entries = xdr.expectUnionVariant(val, "scvMap").map;
    expect(entries).not.toBeNull();
    expect(
      entries!.map((e) =>
        xdr.expectUnionVariant(e.key, "scvSymbol").sym.toString(),
      ),
    ).toEqual(["address", "amount", "request_type"]);
  });

  it("encodes the amount as an i128 and the request type as a u32", () => {
    const entries = xdr.expectUnionVariant(
      buildBlendRequestScVal({
        assetId: USDC_SAC,
        amount: "5000000000",
        requestType: BlendRequestType.SupplyCollateral,
      }),
      "scvMap",
    ).map!;

    const byKey = (name: string) =>
      entries.find(
        (e) =>
          xdr.expectUnionVariant(e.key, "scvSymbol").sym.toString() === name,
      )!.val;

    expect(byKey("amount").type).toBe("scvI128");
    expect(byKey("request_type").type).toBe("scvU32");
    expect(xdr.expectUnionVariant(byKey("request_type"), "scvU32").u32).toBe(2);
    expect(byKey("address").type).toBe("scvAddress");
  });

  it("uses SupplyCollateral (2), not Supply (0), for deposits", () => {
    expect(BlendRequestType.SupplyCollateral).toBe(2);
    expect(BlendRequestType.Supply).toBe(0);
  });

  it("round-trips through XDR without loss", () => {
    const val = buildBlendRequestScVal({
      assetId: USDC_SAC,
      amount: "5000000000",
      requestType: BlendRequestType.SupplyCollateral,
    });
    const restored = xdr.ScVal.fromXdr(val.toXdr());
    expect(restored.toXdr("base64")).toBe(val.toXdr("base64"));
  });
});

describe("buildBlendSubmitOp", () => {
  it("calls submit with from, spender and to all set to the user", () => {
    const op = buildBlendSubmitOp({
      poolId: POOL_ID,
      publicKey: PUBLIC_KEY,
      requests: [
        buildBlendRequestScVal({
          assetId: USDC_SAC,
          amount: "1",
          requestType: BlendRequestType.SupplyCollateral,
        }),
      ],
    });

    const invocation = xdr.expectUnionVariant(
      xdr.expectUnionVariant(op.body, "invokeHostFunction").invokeHostFunctionOp
        .hostFunction,
      "hostFunctionTypeInvokeContract",
    ).invokeContract;

    expect(invocation.functionName.toString()).toBe("submit");
    // from, spender, to, requests
    expect(invocation.args).toHaveLength(4);

    // Verify that from, spender, and to are all the user's Address
    const expectedUser = new Address(PUBLIC_KEY).toScVal().toXdr("base64");
    const { args } = invocation;
    expect(args[0].toXdr("base64")).toBe(expectedUser);
    expect(args[1].toXdr("base64")).toBe(expectedUser);
    expect(args[2].toXdr("base64")).toBe(expectedUser);
  });
});

describe("getBlendWithdrawRequests", () => {
  const W = BlendRequestType.Withdraw;
  const WC = BlendRequestType.WithdrawCollateral;

  const run = (
    amount: number,
    total: number,
    collateral: number,
    plain: number,
  ) =>
    getBlendWithdrawRequests({
      amountRaw: BigInt(amount),
      totalRaw: BigInt(total),
      collateralRaw: BigInt(collateral),
      plainRaw: BigInt(plain),
    }).map(({ requestType, amount: raw }) => [requestType, raw]);

  it.each([
    [
      "partial, all collateral",
      [2800000000, 5001200000, 5001200000, 0],
      [[WC, BigInt(2800000000)]],
    ],
    [
      "everything over-asks by 0.5%",
      [5001200000, 5001200000, 5001200000, 0],
      [[WC, BigInt(5026206000)]],
    ],
    [
      "everything rounds the over-ask up",
      [1001, 1001, 1001, 0],
      [[WC, BigInt(1007)]],
    ],
    [
      "partial inside the collateral",
      [100, 500, 300, 200],
      [[WC, BigInt(100)]],
    ],
    [
      "exactly the collateral sends no 0 Withdraw",
      [300, 500, 300, 200],
      [[WC, BigInt(300)]],
    ],
    [
      "spills one unit into plain supply",
      [301, 500, 300, 200],
      [
        [WC, BigInt(300)],
        [W, BigInt(1)],
      ],
    ],
    [
      "everything from both buckets",
      [500, 500, 300, 200],
      [
        [WC, BigInt(302)],
        [W, BigInt(201)],
      ],
    ],
    ["partial from plain supply only", [50, 200, 0, 200], [[W, BigInt(50)]]],
    [
      "everything from plain supply only",
      [200, 200, 0, 200],
      [[W, BigInt(201)]],
    ],
    [
      "everything when the buckets' sum is reached",
      [500, 501, 300, 200],
      [
        [WC, BigInt(302)],
        [W, BigInt(201)],
      ],
    ],
    [
      "everything when the total is reached, no dust",
      [499, 499, 300, 200],
      [
        [WC, BigInt(302)],
        [W, BigInt(201)],
      ],
    ],
  ])("%s", (_name, [amount, total, collateral, plain], expected) => {
    expect(run(amount, total, collateral, plain)).toEqual(expected);
  });

  it("throws for a zero amount", () => {
    expect(() => run(0, 500, 300, 200)).toThrow("Nothing to withdraw");
  });

  it("throws when both buckets are empty", () => {
    expect(() => run(10, 0, 0, 0)).toThrow("Nothing to withdraw");
  });
});

describe("getBlendContractErrorCode", () => {
  it("reads the code of a contract error", () => {
    expect(getBlendContractErrorCode("HostError: Error(Contract, #1207)")).toBe(
      1207,
    );
    expect(getBlendContractErrorCode("Error(Contract, #13)")).toBe(13);
  });

  it("returns null for any other message", () => {
    expect(
      getBlendContractErrorCode("HostError: Error(Budget, ExceededLimit)"),
    ).toBeNull();
    expect(getBlendContractErrorCode(undefined)).toBeNull();
    expect(getBlendContractErrorCode(null)).toBeNull();
  });
});
