import {
  Account,
  Address,
  Keypair,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import {
  FOO_CONTRACT,
  NATIVE_SAC,
  POOL_ID,
  USDC_ISSUER,
  USDC_SAC,
  earnOffer,
  earnOption,
} from "__tests__/support/positionFixtures";
import BigNumber from "bignumber.js";
import { projectAnnualEarnings } from "components/screens/PositionsScreen/helpers/earnProjection";
import { formatActivityDate } from "components/screens/PositionsScreen/helpers/formatActivityDate";
import {
  PositionActivityType,
  getBlendActivityFromHistory,
} from "components/screens/PositionsScreen/helpers/positionActivity";
import { BlendEarnAssetOption } from "config/blendTypes";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import {
  BlendRequestType,
  buildBlendRequestScVal,
  buildBlendSubmitOp,
} from "helpers/blend";

const networkDetails = mapNetworkToNetworkDetails(NETWORKS.PUBLIC);

describe("projectAnnualEarnings", () => {
  const option = (
    assetId: string,
    supplyApy: number | null,
    overrides: Partial<BlendEarnAssetOption> = {},
  ): BlendEarnAssetOption =>
    earnOption({
      assetId,
      symbol: null,
      pools: [
        earnOffer({ supplyApy, emissionsSupplyApr: 0.5, suppliedUsd: 1 }),
      ],
      ...overrides,
    });

  const balances = {
    XLM: {
      token: { type: "native", code: "XLM" },
      total: new BigNumber("101.5"),
      // The minimum balance can't be deposited.
      available: new BigNumber("100"),
      currentPrice: new BigNumber("0.5"),
    },
    [`USDC:${USDC_ISSUER}`]: {
      token: { code: "USDC", issuer: { key: USDC_ISSUER } },
      total: new BigNumber("200"),
      available: new BigNumber("200"),
      currentPrice: new BigNumber("1"),
    },
  } as never;

  it("values each held token at its own best rate", () => {
    const result = projectAnnualEarnings({
      options: [
        option(NATIVE_SAC, 0.02),
        option(USDC_SAC, 0.1, { name: `USDC:${USDC_ISSUER}` }),
      ],
      balances,
      networkDetails,
    });
    // 100 XLM × $0.50 × 2% + 200 USDC × $1 × 10%.
    expect(result).toEqual({ usd: "21.00", bestApy: 0.1 });
  });

  it("leaves emissions and unpriced pools out of the rate", () => {
    const result = projectAnnualEarnings({
      options: [option(NATIVE_SAC, null)],
      balances,
      networkDetails,
    });
    expect(result).toEqual({ usd: null, bestApy: null });
  });

  it("skips tokens the account doesn't hold, and has no dollar figure then", () => {
    const result = projectAnnualEarnings({
      options: [option(USDC_SAC, 0.1, { name: `USDC:${USDC_ISSUER}` })],
      balances: {} as never,
      networkDetails,
    });
    expect(result).toEqual({ usd: null, bestApy: 0.1 });
  });

  it("skips a held token with no price", () => {
    const result = projectAnnualEarnings({
      options: [option(NATIVE_SAC, 0.02)],
      balances: {
        XLM: {
          token: { type: "native", code: "XLM" },
          total: new BigNumber("10"),
          available: new BigNumber("8"),
        },
      } as never,
      networkDetails,
    });
    expect(result.usd).toBeNull();
  });

  it("has nothing to project without a catalog", () => {
    expect(
      projectAnnualEarnings({ options: null, balances, networkDetails }),
    ).toEqual({ usd: null, bestApy: null });
  });

  // Start Earning leads into Earn, which deposits into one pool, so "Earn up
  // to" never promises another pool's better rate.
  it("rates each token at the pool Earn deposits into, not another pool's better rate", () => {
    const result = projectAnnualEarnings({
      options: [
        option(USDC_SAC, 0.1, {
          name: `USDC:${USDC_ISSUER}`,
          pools: [
            {
              id: "COTHERPOOL",
              name: "Other",
              supplyApy: 0.3,
              emissionsSupplyApr: null,
              suppliedUsd: 1,
            },
            {
              id: POOL_ID,
              name: "Fixed v2.1",
              supplyApy: 0.1,
              emissionsSupplyApr: null,
              suppliedUsd: 1,
            },
          ],
        }),
      ],
      balances,
      networkDetails,
    });

    // 200 USDC × $1 × 10%.
    expect(result).toEqual({ usd: "20.00", bestApy: 0.1 });
  });

  // A Soroban-only token's balance, `available` included, is in its smallest
  // unit.
  it("values a contract token's balance in whole tokens", () => {
    const result = projectAnnualEarnings({
      options: [option(FOO_CONTRACT, 0.05)],
      balances: {
        [`FOO:${FOO_CONTRACT}`]: {
          token: { code: "FOO", issuer: { key: FOO_CONTRACT } },
          contractId: FOO_CONTRACT,
          total: new BigNumber("1000000000"),
          available: new BigNumber("1000000000"),
          decimals: 7,
          currentPrice: new BigNumber("1"),
        },
      } as never,
      networkDetails,
    });

    // 100 FOO × $1 × 5%.
    expect(result.usd).toBe("5.00");
  });

  it("leaves out a token Earn's pool doesn't take", () => {
    const result = projectAnnualEarnings({
      options: [
        option(USDC_SAC, 0.1, {
          name: `USDC:${USDC_ISSUER}`,
          pools: [
            {
              id: "COTHERPOOL",
              name: "Other",
              supplyApy: 0.3,
              emissionsSupplyApr: null,
              suppliedUsd: 1,
            },
          ],
        }),
      ],
      balances,
      networkDetails,
    });

    expect(result).toEqual({ usd: null, bestApy: null });
  });
});

describe("getBlendActivityFromHistory", () => {
  const user = Keypair.random().publicKey();

  const envelopeFor = ({
    requests,
    publicKey = user,
    poolId = POOL_ID,
  }: {
    requests: { assetId: string; amount: string; type: BlendRequestType }[];
    publicKey?: string;
    poolId?: string;
  }) =>
    new TransactionBuilder(new Account(publicKey, "1"), {
      fee: "100",
      networkPassphrase: networkDetails.networkPassphrase,
    })
      .addOperation(
        buildBlendSubmitOp({
          poolId,
          publicKey,
          requests: requests.map((request) =>
            buildBlendRequestScVal({
              assetId: request.assetId,
              amount: request.amount,
              requestType: request.type,
            }),
          ),
        }),
      )
      .setTimeout(30)
      .build()
      .toEnvelope()
      .toXDR("base64");

  const operation = (overrides: Record<string, unknown> = {}) => ({
    id: "100",
    type: "invoke_host_function",
    transaction_successful: true,
    created_at: "2026-08-28T14:33:00Z",
    transaction_hash: "hash-1",
    transaction_attr: {
      envelope_xdr: envelopeFor({
        requests: [
          {
            assetId: USDC_SAC,
            amount: "5000000000",
            type: BlendRequestType.SupplyCollateral,
          },
        ],
      }),
      fee_charged: "1234567",
    },
    ...overrides,
  });

  const activityFrom = (operations: unknown[]) =>
    getBlendActivityFromHistory({
      operations: operations as never,
      poolId: POOL_ID,
      publicKey: user,
      networkDetails,
    });

  // Any contract can be listed as a pool, and its calls can reach the
  // account's History, so a "submit" call's request list can hold anything.
  describe("a request list that isn't Blend's", () => {
    const envelopeWithRequests = (requestsArg: xdr.ScVal) => {
      const self = new Address(user).toScVal();
      return new TransactionBuilder(new Account(user, "1"), {
        fee: "100",
        networkPassphrase: networkDetails.networkPassphrase,
      })
        .addOperation(
          Operation.invokeContractFunction({
            contract: POOL_ID,
            function: "submit",
            args: [self, self, self, requestsArg],
          }),
        )
        .setTimeout(30)
        .build()
        .toEnvelope()
        .toXDR("base64");
    };

    it.each([
      ["nothing", xdr.ScVal.scvVoid()],
      ["a string", nativeToScVal("requests")],
      ["a map", nativeToScVal({ request_type: 0 })],
      ["an empty entry", xdr.ScVal.scvVec([xdr.ScVal.scvVoid()])],
      [
        "a request without an amount",
        xdr.ScVal.scvVec([
          nativeToScVal({ address: USDC_SAC, request_type: 0 }),
        ]),
      ],
    ])("skips a call whose requests are %s", (_label, requestsArg) => {
      expect(
        activityFrom([
          operation({
            transaction_attr: {
              envelope_xdr: envelopeWithRequests(requestsArg),
            },
          }),
        ]),
      ).toEqual([]);
    });

    it("still reads a request whose type is a 64-bit number", () => {
      const request = xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("address"),
          val: new Address(USDC_SAC).toScVal(),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("amount"),
          val: nativeToScVal(5000000000n, { type: "i128" }),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("request_type"),
          val: nativeToScVal(BlendRequestType.SupplyCollateral, {
            type: "u64",
          }),
        }),
      ]);

      expect(
        activityFrom([
          operation({
            transaction_attr: {
              envelope_xdr: envelopeWithRequests(xdr.ScVal.scvVec([request])),
            },
          }),
        ]),
      ).toMatchObject([
        { type: PositionActivityType.DEPOSIT, amount: "5000000000" },
      ]);
    });

    it("keeps the Blend requests of a list that also holds other values", () => {
      const deposit = buildBlendRequestScVal({
        assetId: USDC_SAC,
        amount: "5000000000",
        requestType: BlendRequestType.SupplyCollateral,
      });

      expect(
        activityFrom([
          operation({
            transaction_attr: {
              envelope_xdr: envelopeWithRequests(
                xdr.ScVal.scvVec([xdr.ScVal.scvVoid(), deposit]),
              ),
            },
          }),
        ]),
      ).toMatchObject([
        { type: PositionActivityType.DEPOSIT, amount: "5000000000" },
      ]);
    });
  });

  it("reads a deposit's amount off its request", () => {
    expect(activityFrom([operation()])).toEqual([
      {
        id: "100:0",
        protocol: "blend",
        positionId: POOL_ID,
        assetId: USDC_SAC,
        type: PositionActivityType.DEPOSIT,
        amount: "5000000000",
        occurredAt: "2026-08-28T14:33:00Z",
        txHash: "hash-1",
        // For the details sheet's "Transaction details".
        envelopeXdr: expect.any(String),
        // For the details sheet's fee, so it reads nothing from the network.
        feeCharged: "1234567",
      },
    ]);
  });

  it("carries the fee only when History's record has a whole number of stroops", () => {
    const envelopeXdr = operation().transaction_attr.envelope_xdr;
    const feeOf = (fee: unknown) =>
      activityFrom([
        operation({
          transaction_attr: { envelope_xdr: envelopeXdr, fee_charged: fee },
        }),
      ])[0].feeCharged;

    // Horizon's typing allows a number too.
    expect(feeOf(100)).toBe("100");
    expect(feeOf(undefined)).toBeNull();
    expect(feeOf("")).toBeNull();
    expect(feeOf("abc")).toBeNull();
    expect(feeOf("-100")).toBeNull();
    expect(feeOf("1.5")).toBeNull();
  });

  it("reads a withdrawal's amount off what the pool paid out", () => {
    const [item] = activityFrom([
      operation({
        transaction_attr: {
          envelope_xdr: envelopeFor({
            // "Withdraw max" asks for more than the position holds.
            requests: [
              {
                assetId: USDC_SAC,
                amount: "99999999999",
                type: BlendRequestType.WithdrawCollateral,
              },
            ],
          }),
        },
        asset_balance_changes: [
          {
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer: USDC_ISSUER,
            type: "transfer",
            from: POOL_ID,
            to: user,
            amount: "120.0000000",
          },
        ],
      }),
    ]);
    expect(item.type).toBe(PositionActivityType.WITHDRAW);
    expect(item.amount).toBe("1200000000");
  });

  it("leaves a withdrawal's amount unknown without the pool's payout", () => {
    const [item] = activityFrom([
      operation({
        transaction_attr: {
          envelope_xdr: envelopeFor({
            requests: [
              {
                assetId: USDC_SAC,
                amount: "1",
                type: BlendRequestType.Withdraw,
              },
            ],
          }),
        },
      }),
    ]);
    expect(item.amount).toBeNull();
  });

  it("gives each request in one call its own row", () => {
    const items = activityFrom([
      operation({
        transaction_attr: {
          envelope_xdr: envelopeFor({
            requests: [
              {
                assetId: USDC_SAC,
                amount: "1",
                type: BlendRequestType.Supply,
              },
              {
                assetId: NATIVE_SAC,
                amount: "2",
                type: BlendRequestType.SupplyCollateral,
              },
            ],
          }),
        },
      }),
    ]);
    expect(items.map((item) => item.id)).toEqual(["100:0", "100:1"]);
    expect(items[1].assetId).toBe(NATIVE_SAC);
  });

  describe("one call's requests for the same token and type", () => {
    const withRequests = (
      requests: { assetId: string; amount: string; type: BlendRequestType }[],
      overrides: Record<string, unknown> = {},
    ) =>
      operation({
        transaction_attr: { envelope_xdr: envelopeFor({ requests }) },
        ...overrides,
      });

    it("counts a withdrawal that drains collateral and plain supply once, at what the pool paid", () => {
      const items = activityFrom([
        withRequests(
          [
            {
              assetId: USDC_SAC,
              amount: "3000000000",
              type: BlendRequestType.WithdrawCollateral,
            },
            {
              assetId: USDC_SAC,
              amount: "2000000000",
              type: BlendRequestType.Withdraw,
            },
          ],
          {
            asset_balance_changes: [
              {
                asset_type: "credit_alphanum4",
                asset_code: "USDC",
                asset_issuer: USDC_ISSUER,
                type: "transfer",
                from: POOL_ID,
                to: user,
                amount: "500.0000000",
              },
            ],
          },
        ),
      ]);

      expect(items).toHaveLength(1);
      expect(items[0]).toEqual(
        expect.objectContaining({
          id: "100:0",
          type: PositionActivityType.WITHDRAW,
          assetId: USDC_SAC,
          amount: "5000000000",
        }),
      );
    });

    it("adds up a deposit split into collateral and plain supply", () => {
      const items = activityFrom([
        withRequests([
          {
            assetId: USDC_SAC,
            amount: "1000000000",
            type: BlendRequestType.SupplyCollateral,
          },
          {
            assetId: USDC_SAC,
            amount: "500000000",
            type: BlendRequestType.Supply,
          },
        ]),
      ]);

      expect(items).toHaveLength(1);
      expect(items[0]).toEqual(
        expect.objectContaining({
          id: "100:0",
          type: PositionActivityType.DEPOSIT,
          amount: "1500000000",
        }),
      );
    });

    it("keeps a row per token", () => {
      const items = activityFrom([
        withRequests([
          {
            assetId: USDC_SAC,
            amount: "1",
            type: BlendRequestType.SupplyCollateral,
          },
          {
            assetId: NATIVE_SAC,
            amount: "2",
            type: BlendRequestType.SupplyCollateral,
          },
        ]),
      ]);

      expect(items.map((item) => item.assetId)).toEqual([USDC_SAC, NATIVE_SAC]);
    });

    it("never merges two operations", () => {
      const requests = [
        {
          assetId: USDC_SAC,
          amount: "1000000000",
          type: BlendRequestType.SupplyCollateral,
        },
      ];
      const items = activityFrom([
        withRequests(requests, { id: "101" }),
        withRequests(requests, { id: "100" }),
      ]);

      expect(items.map((item) => item.id)).toEqual(["101:0", "100:0"]);
    });
  });

  it("skips failed transactions, other pools and other accounts' calls", () => {
    const other = Keypair.random().publicKey();
    expect(
      activityFrom([
        operation({ transaction_successful: false }),
        operation({
          transaction_attr: {
            envelope_xdr: envelopeFor({
              poolId: USDC_SAC,
              requests: [
                {
                  assetId: USDC_SAC,
                  amount: "1",
                  type: BlendRequestType.Supply,
                },
              ],
            }),
          },
        }),
        operation({
          transaction_attr: {
            envelope_xdr: envelopeFor({
              publicKey: other,
              requests: [
                {
                  assetId: USDC_SAC,
                  amount: "1",
                  type: BlendRequestType.Supply,
                },
              ],
            }),
          },
        }),
        operation({ type: "payment" }),
        operation({ transaction_attr: { envelope_xdr: "not-xdr" } }),
      ]),
    ).toEqual([]);
  });

  it("skips requests that don't change what the account supplies", () => {
    // Request type 4 is a borrow.
    const borrow = buildBlendRequestScVal({
      assetId: USDC_SAC,
      amount: "1",
      requestType: 4 as BlendRequestType,
    });
    expect(borrow).toBeInstanceOf(xdr.ScVal);
    expect(
      activityFrom([
        operation({
          transaction_attr: {
            envelope_xdr: envelopeFor({
              requests: [
                { assetId: USDC_SAC, amount: "1", type: 4 as BlendRequestType },
              ],
            }),
          },
        }),
      ]),
    ).toEqual([]);
  });
});

describe("formatActivityDate", () => {
  const now = new Date("2026-11-28T12:00:00Z");

  it("writes a date in the current year without the year", () => {
    expect(formatActivityDate("2026-08-28T14:33:00Z", now)).toBe("Aug 28");
  });

  it("adds the year to a date from another year", () => {
    expect(formatActivityDate("2025-08-28T14:33:00Z", now)).toBe(
      "Aug 28, 2025",
    );
  });

  it("writes nothing for an unreadable date", () => {
    expect(formatActivityDate("not a date", now)).toBe("");
  });
});
