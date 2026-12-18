import {
  Account,
  Keypair,
  MuxedAccount,
  Networks,
  TransactionBuilder,
  Address,
  Transaction,
  Operation,
  SorobanDataBuilder,
  XdrLargeInt,
  xdr,
} from "@stellar/stellar-sdk";
import {
  MUXED_CONTRACT_ID_0,
  MUXED_CONTRACT_ID_1234,
} from "__tests__/support/muxedContractFixtures";
import { BigNumber } from "bignumber.js";
import { BLEND_FIXED_POOL_IDS } from "config/blend";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import { TokenTypeWithCustomToken, type PricedBalance } from "config/types";
import {
  BlendRequestType,
  buildBlendRequestScVal,
  getBlendContractErrorCode,
  getBlendWithdrawRequests,
} from "helpers/blend";
import {
  BlendWithdrawAuthMismatchError,
  assertBlendWithdrawAuth,
} from "helpers/blendWithdrawGuard";
import { analytics } from "services/analytics";
import * as backend from "services/backend";
import { stellarSdkServer } from "services/stellar";
import {
  buildBlendDepositTransaction,
  buildBlendWithdrawTransaction,
  buildPaymentTransaction,
  buildSendCollectibleTransaction,
  BuildSendCollectibleParams,
  getContractIdForNativeToken,
  getTokenForPayment,
  simulateCollectibleTransfer,
  validateSendCollectibleTransactionParams,
  validateSwapTransactionParams,
} from "services/transactionService";

// Hoisted so it can be reconfigured per test (e.g. to simulate an unfunded
// destination) while defaulting to the always-succeed behavior the rest of
// this file's tests rely on.
const mockLoadAccount = jest.fn((publicKey: string) =>
  Promise.resolve({
    accountId: () => publicKey,
    sequenceNumber: () => "1000",
    incrementSequenceNumber: jest.fn(),
  }),
);

jest.mock("services/stellar", () => ({
  ...jest.requireActual("services/stellar"),
  stellarSdkServer: jest.fn(() => ({
    loadAccount: mockLoadAccount,
    fetchTimebounds: jest.fn(() => ({
      minTime: 0,
      maxTime: Math.floor(Date.now() / 1000) + 300,
    })),
  })),
}));

jest.mock("services/analytics", () => ({
  analytics: {
    trackSimulationError: jest.fn(),
  },
}));

jest.mock("i18next", () => ({
  t: jest.fn((key: string) => key),
}));

jest.mock("services/backend", () => ({
  simulateTransaction: jest.fn(),
  checkContractSupportsMuxed: jest.fn().mockResolvedValue(false),
  fetchAccountSequence: jest.fn(),
}));

const CLASSIC_XLM_ISSUER =
  "GBEO62ZYAOEKVL4WMF5Q6VYTOJQUT7H2QYRDVFO5LT4W7VQPFDWVKUHO";

// Fixture pair: identical tokenCode "XLM", differing only in token type and
// issuer.
const nativeXlmBalance = {
  id: "native",
  token: { type: "native", code: "XLM" },
  total: new BigNumber("100"),
  available: new BigNumber("99"),
  minimumBalance: new BigNumber("1"),
  buyingLiabilities: "0",
  sellingLiabilities: "0",
  tokenCode: "XLM",
} as unknown as PricedBalance;

const nonNativeXlmBalance = {
  id: `XLM:${CLASSIC_XLM_ISSUER}`,
  token: {
    type: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
    code: "XLM",
    issuer: { key: CLASSIC_XLM_ISSUER },
  },
  total: new BigNumber("100"),
  available: new BigNumber("100"),
  limit: new BigNumber("1000"),
  buyingLiabilities: "0",
  sellingLiabilities: "0",
  tokenCode: "XLM",
} as unknown as PricedBalance;

describe("getTokenForPayment", () => {
  it("returns the native asset only for a native-typed balance", () => {
    const token = getTokenForPayment(nativeXlmBalance);
    expect(token.isNative()).toBe(true);
  });

  it("returns the classic asset for an XLM-coded non-native balance", () => {
    const token = getTokenForPayment(nonNativeXlmBalance);
    expect(token.isNative()).toBe(false);
    expect(token.getCode()).toBe("XLM");
    expect(token.getIssuer()).toBe(CLASSIC_XLM_ISSUER);
  });
});

describe("getContractIdForNativeToken", () => {
  it("derives the native contract for every network without throwing", () => {
    expect(getContractIdForNativeToken(NETWORKS.PUBLIC)).toBe(
      "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
    );
    expect(getContractIdForNativeToken(NETWORKS.TESTNET)).toBe(
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    );
    // Networks without a hardcoded entry must still derive a real id.
    expect(getContractIdForNativeToken(NETWORKS.FUTURENET)).toMatch(
      /^C[A-Z2-7]{55}$/,
    );
  });
});

describe("buildPaymentTransaction asset resolution", () => {
  const sender = Keypair.random().publicKey();
  const fundedRecipient = Keypair.random().publicKey();

  const baseParams = {
    tokenAmount: "5",
    recipientAddress: fundedRecipient,
    transactionFee: "0.00001",
    transactionTimeout: 300,
    network: NETWORKS.TESTNET,
    senderAddress: sender,
  };

  it("builds a payment carrying the classic asset for an XLM-coded non-native balance", async () => {
    const result = await buildPaymentTransaction({
      ...baseParams,
      selectedBalance: nonNativeXlmBalance,
    });
    const tx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.TESTNET,
    ) as Transaction;
    const op = tx.operations[0] as Operation.Payment;
    expect(op.type).toBe("payment");
    expect(op.asset.getCode()).toBe("XLM");
    expect(op.asset.getIssuer()).toBe(CLASSIC_XLM_ISSUER);
    expect(op.asset.isNative()).toBe(false);
  });

  it("still builds a native payment for the native balance", async () => {
    const result = await buildPaymentTransaction({
      ...baseParams,
      selectedBalance: nativeXlmBalance,
    });
    const tx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.TESTNET,
    ) as Transaction;
    const op = tx.operations[0] as Operation.Payment;
    expect(op.asset.isNative()).toBe(true);
  });
});

describe("buildPaymentTransaction unfunded destination", () => {
  // loadAccount: succeeds for the sender, 404s for the destination —
  // configure via the overridable mock from the module factory.
  const sender = Keypair.random().publicKey();
  const unfundedRecipient = Keypair.random().publicKey();

  const baseParams = {
    tokenAmount: "5", // >= MINIMUM_CREATE_ACCOUNT_XLM
    recipientAddress: unfundedRecipient,
    transactionFee: "0.00001",
    transactionTimeout: 300,
    network: NETWORKS.TESTNET,
    senderAddress: sender,
  };

  beforeEach(() => {
    mockLoadAccount.mockImplementation((publicKey: string) => {
      if (publicKey === unfundedRecipient) {
        const notFound = new Error("Not Found") as Error & {
          response: { status: number };
        };
        notFound.response = { status: 404 };
        return Promise.reject(notFound);
      }
      return Promise.resolve({
        accountId: () => publicKey,
        sequenceNumber: () => "1000",
        incrementSequenceNumber: jest.fn(),
      });
    });
  });

  afterEach(() => {
    // Restore the file-wide always-succeed default so later describes are
    // unaffected by this block's per-destination override.
    mockLoadAccount.mockImplementation((publicKey: string) =>
      Promise.resolve({
        accountId: () => publicKey,
        sequenceNumber: () => "1000",
        incrementSequenceNumber: jest.fn(),
      }),
    );
  });

  it("creates the account only for the native balance", async () => {
    const result = await buildPaymentTransaction({
      ...baseParams,
      selectedBalance: nativeXlmBalance,
    });
    const tx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.TESTNET,
    ) as Transaction;
    expect(tx.operations[0].type).toBe("createAccount");
  });

  it("builds a classic-asset payment (not createAccount) for an XLM-coded non-native balance", async () => {
    const result = await buildPaymentTransaction({
      ...baseParams,
      selectedBalance: nonNativeXlmBalance,
    });
    const tx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.TESTNET,
    ) as Transaction;
    const op = tx.operations[0] as Operation.Payment;
    expect(op.type).toBe("payment");
    expect(op.asset.getIssuer()).toBe(CLASSIC_XLM_ISSUER);
  });
});

const customTokenContract =
  "CBOVW5CXOPHYWGLJPWBQMGX2F3REBY2ZTZX3N47RTYWWHZV2BXCIIGTL";

const customTokenBalance = {
  token: { code: "WETH", issuer: { key: customTokenContract } },
  contractId: customTokenContract,
  total: new BigNumber("1000"),
  available: new BigNumber("1000"),
  name: "Wrapped Ether",
  symbol: "WETH",
  decimals: 18,
  tokenCode: "WETH",
} as unknown as PricedBalance;

describe("buildPaymentTransaction muxed contract (W) destination", () => {
  const sender = Keypair.random().publicKey();

  const baseParams = {
    tokenAmount: "1",
    transactionFee: "0.001",
    transactionTimeout: 300,
    network: NETWORKS.TESTNET,
    senderAddress: sender,
  };

  it("loads only the sender for a W destination", async () => {
    mockLoadAccount.mockClear();

    await buildPaymentTransaction({
      ...baseParams,
      selectedBalance: nativeXlmBalance,
      recipientAddress: MUXED_CONTRACT_ID_1234,
    } as never);

    expect(mockLoadAccount.mock.calls).toEqual([[sender]]);
  });

  it.each([
    [
      "a custom token",
      customTokenBalance,
      undefined,
      "transaction.errors.muxedContractNotSupported",
    ],
    [
      "a memo",
      nativeXlmBalance,
      "hello",
      "transactionSettings.memoInfo.memoDisabledForTransaction",
    ],
  ])(
    "refuses a W destination with %s before any network call",
    async (_label, selectedBalance, transactionMemo, errorKey) => {
      mockLoadAccount.mockClear();

      await expect(
        buildPaymentTransaction({
          ...baseParams,
          selectedBalance,
          recipientAddress: MUXED_CONTRACT_ID_0,
          transactionMemo,
        } as never),
      ).rejects.toThrow(errorKey);
      expect(mockLoadAccount).not.toHaveBeenCalled();
    },
  );
});

// checkContractSupportsMuxed answers false here: the token doesn't support
// muxed addresses.
describe("buildPaymentTransaction custom token to an M, or with a memo", () => {
  const recipient = Keypair.random().publicKey();

  const baseParams = {
    tokenAmount: "1",
    selectedBalance: customTokenBalance,
    transactionFee: "0.001",
    transactionTimeout: 300,
    network: NETWORKS.TESTNET,
    senderAddress: Keypair.random().publicKey(),
  };

  it("refuses an M the token doesn't support, instead of sending to its base G", async () => {
    await expect(
      buildPaymentTransaction({
        ...baseParams,
        recipientAddress: new MuxedAccount(
          new Account(recipient, "0"),
          "7",
        ).accountId(),
      } as never),
    ).rejects.toThrow("transaction.errors.muxedAddressNotSupported");
  });

  it("refuses a memo the token can't carry, instead of building without it", async () => {
    await expect(
      buildPaymentTransaction({
        ...baseParams,
        recipientAddress: recipient,
        transactionMemo: "1234",
      } as never),
    ).rejects.toThrow(
      "transactionSettings.memoInfo.memoNotSupportedForOperation",
    );
  });
});

describe("buildSendCollectibleTransaction", () => {
  const mockSenderKeypair = Keypair.random();
  const mockRecipientKeypair = Keypair.random();
  const mockCollectionAddress =
    "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

  const baseParams: BuildSendCollectibleParams = {
    collectionAddress: mockCollectionAddress,
    recipientAddress: mockRecipientKeypair.publicKey(),
    transactionMemo: undefined,
    transactionFee: "0.001",
    transactionTimeout: 300,
    tokenId: 12345,
    network: NETWORKS.TESTNET,
    senderAddress: mockSenderKeypair.publicKey(),
  };

  it("should build a valid collectible transfer transaction", async () => {
    const result = await buildSendCollectibleTransaction(baseParams);

    expect(result).toHaveProperty("tx");
    expect(result).toHaveProperty("xdr");
    expect(typeof result.xdr).toBe("string");
  });

  it("refuses a W recipient before any network call: a collectible never goes to a W", async () => {
    mockLoadAccount.mockClear();
    (backend.checkContractSupportsMuxed as jest.Mock).mockClear();

    await expect(
      buildSendCollectibleTransaction({
        ...baseParams,
        recipientAddress: MUXED_CONTRACT_ID_0,
      }),
    ).rejects.toThrow("transaction.errors.muxedContractNotSupported");
    expect(mockLoadAccount).not.toHaveBeenCalled();
    expect(backend.checkContractSupportsMuxed).not.toHaveBeenCalled();
  });

  describe("memo and M recipients", () => {
    const recipientWithId1234 = new MuxedAccount(
      new Account(mockRecipientKeypair.publicKey(), "0"),
      "1234",
    ).accountId();

    const transferRecipient = (transactionXdr: string) => {
      const parsedTx = TransactionBuilder.fromXdr(
        transactionXdr,
        Networks.TESTNET,
      ) as Transaction;
      const operation = parsedTx.operations[0] as Operation.InvokeHostFunction;
      const { args } = xdr.expectUnionVariant(
        operation.func,
        "hostFunctionTypeInvokeContract",
      ).invokeContract;

      return Address.fromScVal(args[1]).toString();
    };

    it("sends a decimal memo as the id of an M when the collection supports muxed addresses", async () => {
      (backend.checkContractSupportsMuxed as jest.Mock).mockResolvedValueOnce(
        true,
      );

      const result = await buildSendCollectibleTransaction({
        ...baseParams,
        transactionMemo: "1234",
      });

      expect(result.finalDestination).toBe(recipientWithId1234);
      expect(transferRecipient(result.xdr)).toBe(recipientWithId1234);
    });

    it.each([
      [
        "the collection doesn't support muxed addresses",
        false,
        "1234",
        "transactionSettings.memoInfo.memoNotSupportedForOperation",
      ],
      [
        "it isn't a decimal id",
        true,
        "AB12CD",
        "transaction.errors.nonNumericMemoNotSupported",
      ],
    ])(
      "refuses a memo when %s, instead of sending without it",
      async (_label, supportsMuxed, transactionMemo, errorKey) => {
        (backend.checkContractSupportsMuxed as jest.Mock).mockResolvedValueOnce(
          supportsMuxed,
        );

        await expect(
          buildSendCollectibleTransaction({ ...baseParams, transactionMemo }),
        ).rejects.toThrow(errorKey);
      },
    );

    it("refuses an M the collection doesn't support, instead of sending to its base G", async () => {
      await expect(
        buildSendCollectibleTransaction({
          ...baseParams,
          recipientAddress: recipientWithId1234,
        }),
      ).rejects.toThrow("transaction.errors.muxedAddressNotSupported");
    });
  });

  it("should create transaction with correct sender address from parsed XDR", async () => {
    const result = await buildSendCollectibleTransaction(baseParams);

    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.TESTNET,
    ) as Transaction;

    expect(parsedTx.source).toBe(mockSenderKeypair.publicKey());
  });

  it("should include invoke host function operation with transfer call", async () => {
    const result = await buildSendCollectibleTransaction(baseParams);

    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.TESTNET,
    ) as Transaction;

    expect(parsedTx.operations).toHaveLength(1);
    expect(parsedTx.operations[0].type).toBe("invokeHostFunction");
  });

  it("should encode correct contract address in operation", async () => {
    const result = await buildSendCollectibleTransaction(baseParams);

    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.TESTNET,
    ) as Transaction;

    const operation = parsedTx.operations[0] as Operation.InvokeHostFunction;
    const hostFunction = operation.func;

    expect(hostFunction.type).toBe("hostFunctionTypeInvokeContract");

    const invokeContractArgs = xdr.expectUnionVariant(
      hostFunction,
      "hostFunctionTypeInvokeContract",
    ).invokeContract;
    const { contractAddress } = invokeContractArgs;
    const addressFromXdr = Address.fromScAddress(contractAddress);

    expect(addressFromXdr.toString()).toBe(mockCollectionAddress);
  });

  it("should call transfer function in the contract", async () => {
    const result = await buildSendCollectibleTransaction(baseParams);

    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.TESTNET,
    ) as Transaction;

    const operation = parsedTx.operations[0] as Operation.InvokeHostFunction;
    const hostFunction = operation.func;
    const invokeContractArgs = xdr.expectUnionVariant(
      hostFunction,
      "hostFunctionTypeInvokeContract",
    ).invokeContract;
    const functionName = invokeContractArgs.functionName.toString();

    expect(functionName).toBe("transfer");
  });

  it("should encode correct transfer parameters: from, to, token_id", async () => {
    const result = await buildSendCollectibleTransaction(baseParams);

    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.TESTNET,
    ) as Transaction;

    const operation = parsedTx.operations[0] as Operation.InvokeHostFunction;
    const hostFunction = operation.func;
    const invokeContractArgs = xdr.expectUnionVariant(
      hostFunction,
      "hostFunctionTypeInvokeContract",
    ).invokeContract;
    const { args } = invokeContractArgs;

    // Should have 3 arguments: from, to, token_id
    expect(args).toHaveLength(3);

    // First argument should be sender address
    const fromAddress = Address.fromScVal(args[0]);
    expect(fromAddress.toString()).toBe(mockSenderKeypair.publicKey());

    // Second argument should be recipient address
    const toAddress = Address.fromScVal(args[1]);
    expect(toAddress.toString()).toBe(mockRecipientKeypair.publicKey());

    // Third argument should be token_id as u32
    const tokenIdScVal = args[2];
    expect(tokenIdScVal.type).toBe("scvU32");
    const tokenIdValue = xdr.expectUnionVariant(tokenIdScVal, "scvU32").u32;
    expect(tokenIdValue.toString()).toBe("12345");
  });

  it("should use correct fee from parameters", async () => {
    const customFee = "0.002";
    const params = { ...baseParams, transactionFee: customFee };

    const result = await buildSendCollectibleTransaction(params);

    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.TESTNET,
    ) as Transaction;

    // 0.002 XLM = 20,000 stroops
    expect(parsedTx.fee).toBe("20000");
  });

  it("should handle different network configurations", async () => {
    const mainnetParams = {
      ...baseParams,
      network: NETWORKS.PUBLIC,
    };

    const result = await buildSendCollectibleTransaction(mainnetParams);

    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.PUBLIC,
    ) as Transaction;

    expect(parsedTx.networkPassphrase).toBe(Networks.PUBLIC);
  });

  it("should throw error for invalid fee", async () => {
    const invalidFeeParams = {
      ...baseParams,
      transactionFee: "0",
    };

    await expect(
      buildSendCollectibleTransaction(invalidFeeParams),
    ).rejects.toThrow();
  });

  it("should throw error for invalid timeout", async () => {
    const invalidTimeoutParams = {
      ...baseParams,
      transactionTimeout: 0,
    };

    await expect(
      buildSendCollectibleTransaction(invalidTimeoutParams),
    ).rejects.toThrow();
  });

  it("should throw error for negative timeout", async () => {
    const negativeTimeoutParams = {
      ...baseParams,
      transactionTimeout: -100,
    };

    await expect(
      buildSendCollectibleTransaction(negativeTimeoutParams),
    ).rejects.toThrow();
  });

  it("should throw error for negative fee", async () => {
    const negativeFeeParams = {
      ...baseParams,
      transactionFee: "-0.001",
    };

    await expect(
      buildSendCollectibleTransaction(negativeFeeParams),
    ).rejects.toThrow();
  });

  it("should create transaction with correct sequence number", async () => {
    const result = await buildSendCollectibleTransaction(baseParams);

    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.TESTNET,
    ) as Transaction;

    // Sequence number should be incremented from the loaded account
    // Our mock returns "1000", so the transaction should have "1001"
    expect(parsedTx.sequence).toBe("1001");
  });

  it("should create XDR that can be successfully parsed and rebuilt", async () => {
    const result = await buildSendCollectibleTransaction(baseParams);

    const parsedTx = TransactionBuilder.fromXdr(result.xdr, Networks.TESTNET);

    const reExportedXdr = parsedTx.toXdr();
    expect(reExportedXdr).toBe(result.xdr);
  });

  it("should set correct timebounds", async () => {
    const result = await buildSendCollectibleTransaction(baseParams);

    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.TESTNET,
    ) as Transaction;

    expect(parsedTx.timeBounds).toBeDefined();
    expect(parsedTx.timeBounds!.minTime).toBe("0");
    expect(Number(parsedTx.timeBounds!.maxTime)).toBeGreaterThan(0);
  });
});

describe("simulateCollectibleTransfer", () => {
  const mockTransactionXdr = "mock_transaction_xdr";
  const mockPreparedXdr = "mock_prepared_xdr";
  const mockNetworkDetails = mapNetworkToNetworkDetails(NETWORKS.TESTNET);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should successfully simulate collectible transfer", async () => {
    (backend.simulateTransaction as jest.Mock).mockResolvedValue({
      preparedTransaction: mockPreparedXdr,
      simulationResponse: {},
    });

    const result = await simulateCollectibleTransfer({
      transactionXdr: mockTransactionXdr,
      networkDetails: mockNetworkDetails,
    });

    expect(result).toEqual({
      preparedTransaction: mockPreparedXdr,
      minResourceFee: undefined,
    });
    expect(backend.simulateTransaction).toHaveBeenCalledWith({
      xdr: mockTransactionXdr,
      network_url: mockNetworkDetails.sorobanRpcUrl,
      network_passphrase: mockNetworkDetails.networkPassphrase,
    });
  });

  it("should correctly plumb minResourceFee when present in simulationResponse", async () => {
    const mockResourceFee = "500";
    (backend.simulateTransaction as jest.Mock).mockResolvedValue({
      preparedTransaction: mockPreparedXdr,
      simulationResponse: { minResourceFee: mockResourceFee },
    });

    const result = await simulateCollectibleTransfer({
      transactionXdr: mockTransactionXdr,
      networkDetails: mockNetworkDetails,
    });

    expect(result).toEqual({
      preparedTransaction: mockPreparedXdr,
      minResourceFee: mockResourceFee,
    });
  });

  it("should throw error if Soroban RPC URL is not defined", async () => {
    const invalidNetworkDetails = {
      ...mockNetworkDetails,
      sorobanRpcUrl: undefined,
    };

    await expect(
      simulateCollectibleTransfer({
        transactionXdr: mockTransactionXdr,
        networkDetails: invalidNetworkDetails,
      }),
    ).rejects.toThrow("Soroban RPC URL is not defined for this network");
  });

  it("should track simulation error when simulation fails", async () => {
    const mockError = new Error("Simulation failed");
    (backend.simulateTransaction as jest.Mock).mockRejectedValue(mockError);

    await expect(
      simulateCollectibleTransfer({
        transactionXdr: mockTransactionXdr,
        networkDetails: mockNetworkDetails,
      }),
    ).rejects.toThrow("Simulation failed");

    expect(analytics.trackSimulationError).toHaveBeenCalledWith(
      "Simulation failed",
      "collectible_transfer",
    );
  });

  it("should handle backend error responses", async () => {
    const backendError = new Error("Backend service unavailable");
    (backend.simulateTransaction as jest.Mock).mockRejectedValue(backendError);

    await expect(
      simulateCollectibleTransfer({
        transactionXdr: mockTransactionXdr,
        networkDetails: mockNetworkDetails,
      }),
    ).rejects.toThrow("Backend service unavailable");
  });
});

describe("validateSendCollectibleTransactionParams", () => {
  it("should return null for valid params", () => {
    const params = {
      fee: "0.001",
      timeout: 300,
    };

    const result = validateSendCollectibleTransactionParams(params);

    expect(result).toBeNull();
  });

  it("should return error for invalid fee (zero)", () => {
    const params = {
      fee: "0",
      timeout: 300,
    };

    const result = validateSendCollectibleTransactionParams(params);

    expect(result).toBe("transaction.errors.feeRequired");
  });

  it("should return error for invalid fee (negative)", () => {
    const params = {
      fee: "-0.001",
      timeout: 300,
    };

    const result = validateSendCollectibleTransactionParams(params);

    expect(result).toBe("transaction.errors.feeRequired");
  });

  it("should return error for invalid timeout (zero)", () => {
    const params = {
      fee: "0.001",
      timeout: 0,
    };

    const result = validateSendCollectibleTransactionParams(params);

    expect(result).toBe("transaction.errors.timeoutRequired");
  });

  it("should return error for invalid timeout (negative)", () => {
    const params = {
      fee: "0.001",
      timeout: -100,
    };

    const result = validateSendCollectibleTransactionParams(params);

    expect(result).toBe("transaction.errors.timeoutRequired");
  });

  it("should accept valid positive fee", () => {
    const params = {
      fee: "0.01",
      timeout: 300,
    };

    const result = validateSendCollectibleTransactionParams(params);

    expect(result).toBeNull();
  });

  it("should accept valid timeout", () => {
    const params = {
      fee: "0.001",
      timeout: 600,
    };

    const result = validateSendCollectibleTransactionParams(params);

    expect(result).toBeNull();
  });
});

describe("validateSwapTransactionParams", () => {
  // A Soroban balance's total is in the token's smallest unit.
  const sorobanSource = {
    id: "TKN:CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
    decimals: 18,
    total: new BigNumber("5000000000000000000"),
  } as unknown as PricedBalance;
  const params = (sourceAmount: string) => ({
    sourceBalance: sorobanSource,
    destinationBalance: { id: "XLM" } as unknown as PricedBalance,
    sourceAmount,
    destinationAmount: "1",
    fee: "0.00001",
    timeout: 180,
  });

  it("checks a Soroban source's balance in whole tokens", () => {
    expect(validateSwapTransactionParams(params("6"))).toBe(
      "transaction.errors.insufficientBalanceForSwap",
    );
    expect(validateSwapTransactionParams(params("5"))).toBeNull();
  });
});

const rootFor = (builtXdr: string) => {
  const tx = TransactionBuilder.fromXDR(
    builtXdr,
    Networks.PUBLIC,
  ) as Transaction;
  const op = tx.operations[0] as Operation.InvokeHostFunction;
  const invokeArgs = xdr.expectUnionVariant(
    op.func,
    "hostFunctionTypeInvokeContract",
  ).invokeContract;
  return { tx, invokeArgs };
};

// What simulation returns for a built Blend submit: the built call plus
// `authCount` source-account auth entries, each authorizing that call, and
// the resources a mainnet withdrawal declared when it ran out of
// instructions, their resource fee added to the fee.
const prepareFrom = (builtXdr: string, authCount: number) => {
  const { tx, invokeArgs } = rootFor(builtXdr);
  const auth = Array.from(
    { length: authCount },
    () =>
      new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
        rootInvocation: new xdr.SorobanAuthorizedInvocation({
          function:
            xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
              invokeArgs,
            ),
          subInvocations: [],
        }),
      }),
  );
  return new TransactionBuilder(new Account(tx.source, "1000"), {
    fee: tx.fee,
    networkPassphrase: Networks.PUBLIC,
    timebounds: { minTime: 0, maxTime: 0 },
    sorobanData: new SorobanDataBuilder()
      .setResources(1855858, 144, 1080)
      .setResourceFee(17974)
      .build(),
  })
    .addOperation(
      Operation.invokeHostFunction({
        func: xdr.HostFunction.hostFunctionTypeInvokeContract(invokeArgs),
        auth,
      }),
    )
    .build()
    .toXDR();
};

const simulateWithAuthCount = (authCount: number) =>
  (backend.simulateTransaction as jest.Mock).mockImplementation(
    ({ xdr: builtXdr }: { xdr: string }) =>
      Promise.resolve({
        preparedTransaction: prepareFrom(builtXdr, authCount),
        simulationResponse: { minResourceFee: "17974" },
      }),
  );

// The XDR to sign declares the simulated 1,855,858 instructions and 17,974
// stroops of resource fee plus 15%, rounded up, and the fee shown and checked
// is that resource fee.
const expectMarginedResources = ({
  preparedXdr,
  minResourceFee,
}: Awaited<ReturnType<typeof buildBlendDepositTransaction>>) => {
  const prepared = TransactionBuilder.fromXdr(
    preparedXdr,
    Networks.PUBLIC,
  ) as Transaction;
  const { sorobanData } = xdr.expectUnionVariant(
    prepared.tx.ext,
    "sorobanData",
  );
  expect(sorobanData.resources.instructions).toBe(2134237);
  expect(sorobanData.resourceFee).toBe(BigInt(20671));
  // The 100-stroop inclusion fee plus the new resource fee.
  expect(prepared.fee).toBe("20771");
  expect(minResourceFee).toBe("20671");
};

describe("buildBlendDepositTransaction", () => {
  const USDC_SAC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
  const SENDER = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
  const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;

  const baseParams = {
    senderAddress: SENDER,
    poolId: POOL_ID,
    assetId: USDC_SAC,
    amount: "500",
    decimals: 7,
    network: NETWORKS.PUBLIC,
    transactionFee: "0.00001",
    transactionTimeout: 180,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    simulateWithAuthCount(1);
    (backend.fetchAccountSequence as jest.Mock).mockResolvedValue("1000");
  });

  it("rejects a deposit with no pool chosen", async () => {
    await expect(
      buildBlendDepositTransaction({ ...baseParams, poolId: "" }),
    ).rejects.toThrow(/not supported/i);
  });

  it("builds for the pool the flow chose, not a fixed one", async () => {
    // Review names the chosen pool; the transaction must fund that same pool.
    const OTHER_POOL =
      "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD";
    const result = await buildBlendDepositTransaction({
      ...baseParams,
      poolId: OTHER_POOL,
    });

    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.PUBLIC,
    ) as Transaction;
    const operation = parsedTx.operations[0] as Operation.InvokeHostFunction;
    const invocation = xdr.expectUnionVariant(
      operation.func,
      "hostFunctionTypeInvokeContract",
    ).invokeContract;
    expect(Address.fromScAddress(invocation.contractAddress).toString()).toBe(
      OTHER_POOL,
    );
  });

  it("scales the human amount by decimals into an integer string", () => {
    // 500 USDC at 7 decimals is 5_000_000_000 stroops-equivalent. An i128
    // cannot carry a fraction and exponential notation would not parse, so the
    // scaled value must be a plain integer string.
    const scaled = new BigNumber("500")
      .multipliedBy(new BigNumber(10).pow(7))
      .toFixed(0);
    expect(scaled).toBe("5000000000");
    expect(scaled).not.toMatch(/[.e+]/);
  });

  it("submits a SupplyCollateral request against the allowlisted pool with the scaled amount", async () => {
    const result = await buildBlendDepositTransaction(baseParams);

    expectMarginedResources(result);

    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.PUBLIC,
    ) as Transaction;

    expect(parsedTx.operations).toHaveLength(1);

    const operation = parsedTx.operations[0] as Operation.InvokeHostFunction;
    const hostFunction = operation.func;
    expect(hostFunction.type).toBe("hostFunctionTypeInvokeContract");

    const invocation = xdr.expectUnionVariant(
      hostFunction,
      "hostFunctionTypeInvokeContract",
    ).invokeContract;
    expect(invocation.functionName.toString()).toBe("submit");
    expect(Address.fromScAddress(invocation.contractAddress).toString()).toBe(
      POOL_ID,
    );

    // submit(from, spender, to, requests) — requests is a vec of one Request map.
    const requestScVal = xdr.expectUnionVariant(invocation.args[3], "scvVec")
      .vec![0];
    const requestEntries = xdr.expectUnionVariant(requestScVal, "scvMap").map!;
    const byKey = (name: string) =>
      requestEntries.find(
        (e) =>
          xdr.expectUnionVariant(e.key, "scvSymbol").sym.toString() === name,
      )!.val;

    expect(xdr.expectUnionVariant(byKey("request_type"), "scvU32").u32).toBe(
      BlendRequestType.SupplyCollateral,
    );
    expect(byKey("amount").toXdr("base64")).toBe(
      new XdrLargeInt("i128", "5000000000").toI128().toXdr("base64"),
    );

    // transactionFee is the INCLUSION fee only: 0.00001 XLM = 100 stroops.
    expect(parsedTx.fee).toBe("100");
  });

  describe("when the backend rejects the simulation", () => {
    // v1 /simulate-tx replies 400 with plain text: the thrown error's name
    // and message, then its stack.
    const rejectWithBody = (body: unknown) =>
      (backend.simulateTransaction as jest.Mock).mockRejectedValue({
        message: "Request failed with status code 400",
        status: 400,
        data: body,
        isNetworkError: false,
      });

    it("surfaces the pool's own error, not the HTTP status", async () => {
      const simulation = {
        id: "1",
        latestLedger: 65517476,
        events: [],
        _parsed: true,
        error: `HostError: Error(Contract, #1206)\n\nEvent log (newest first):\n   0: [Diagnostic Event] contract:${POOL_ID}, topics:[error, Error(Contract, #1206)]`,
      };
      rejectWithBody(
        `Error: Error - simulation incorrect: ${JSON.stringify(simulation)}\n    at assembleTransaction (/app/node_modules/@stellar/stellar-sdk/lib/rpc/transaction.js:41:11)`,
      );

      await expect(buildBlendDepositTransaction(baseParams)).rejects.toThrow(
        new Error("HostError: Error(Contract, #1206)"),
      );
    });

    it("keeps any other backend error in its own words, without the stack", async () => {
      rejectWithBody(
        "Error: Error - Unknown network passphrase: Test\n    at route (/app/src/route/index.ts:1344:21)",
      );

      await expect(buildBlendDepositTransaction(baseParams)).rejects.toThrow(
        new Error("Unknown network passphrase: Test"),
      );
    });

    it("rethrows the original error when there is no body to read", async () => {
      rejectWithBody(undefined);

      await expect(
        buildBlendDepositTransaction(baseParams),
      ).rejects.toMatchObject({
        message: "Request failed with status code 400",
      });
    });
  });

  // Backend-v2 serves no server time yet, so the expiry comes from the
  // device's clock, as the extension's Blend build does.
  it("expires the transaction timeout after the device's time", async () => {
    const nowMs = 1700000000000;
    const dateNow = jest.spyOn(Date, "now").mockReturnValue(nowMs);

    const result = await buildBlendDepositTransaction(baseParams);
    dateNow.mockRestore();

    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.PUBLIC,
    ) as Transaction;
    expect(parsedTx.timeBounds?.maxTime).toBe(String(nowMs / 1000 + 180));
  });

  // The sequence comes from backend-v2's ledger-key read, and Horizon isn't
  // called.
  it("builds on the sequence backend-v2 reads for the sender", async () => {
    // Past 2^53: a JS number would round it.
    (backend.fetchAccountSequence as jest.Mock).mockResolvedValue(
      "263882790666240123",
    );

    const result = await buildBlendDepositTransaction(baseParams);

    expect(backend.fetchAccountSequence).toHaveBeenCalledWith({
      publicKey: SENDER,
      network: NETWORKS.PUBLIC,
    });
    expect(stellarSdkServer).not.toHaveBeenCalled();
    expect(mockLoadAccount).not.toHaveBeenCalled();
    const parsedTx = TransactionBuilder.fromXdr(
      result.xdr,
      Networks.PUBLIC,
    ) as Transaction;
    expect(parsedTx.sequence).toBe("263882790666240124");
  });

  it("fails when backend-v2 can't read the account, without simulating", async () => {
    (backend.fetchAccountSequence as jest.Mock).mockRejectedValue(
      new Error("ledger-key response is missing the account's sequence"),
    );

    await expect(buildBlendDepositTransaction(baseParams)).rejects.toThrow(
      "ledger-key response is missing the account's sequence",
    );
    expect(backend.simulateTransaction).not.toHaveBeenCalled();
  });

  it("takes the resource fee from the prepared transaction, not the simulation response", async () => {
    // A figure other than the envelope's 17,974, so reading or scaling it
    // can't pass for the envelope's own.
    (backend.simulateTransaction as jest.Mock).mockImplementation(
      ({ xdr: builtXdr }: { xdr: string }) =>
        Promise.resolve({
          preparedTransaction: prepareFrom(builtXdr, 1),
          simulationResponse: { minResourceFee: "546395" },
        }),
    );

    const result = await buildBlendDepositTransaction(baseParams);

    // What the signed transaction declares, margin included.
    expect(result.minResourceFee).toBe("20671");
  });

  it("throws a plain error when simulation succeeds with no prepared transaction", async () => {
    (backend.simulateTransaction as jest.Mock).mockResolvedValue({
      preparedTransaction: undefined,
      simulationResponse: {},
    });

    await expect(buildBlendDepositTransaction(baseParams)).rejects.toThrow(
      "Failed to simulate the Blend deposit",
    );
  });
});

describe("buildBlendWithdrawTransaction", () => {
  const USDC_SAC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
  const SENDER = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
  const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;

  const baseParams = {
    senderAddress: SENDER,
    poolId: POOL_ID,
    assetId: USDC_SAC,
    amountRaw: BigInt(301),
    totalRaw: BigInt(500),
    collateralRaw: BigInt(300),
    plainRaw: BigInt(200),
    network: NETWORKS.PUBLIC,
    transactionFee: "0.00001",
    transactionTimeout: 180,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    simulateWithAuthCount(1);
    (backend.fetchAccountSequence as jest.Mock).mockResolvedValue("1000");
  });

  it("simulates one submit on the pool with the requests derived from the buckets", async () => {
    const result = await buildBlendWithdrawTransaction(baseParams);

    expectMarginedResources(result);
    // The build ran the guard on the margined XDR; it holds there.
    expect(() =>
      assertBlendWithdrawAuth({
        builtXdr: result.xdr,
        preparedXdr: result.preparedXdr,
        networkPassphrase: Networks.PUBLIC,
        poolId: POOL_ID,
        publicKey: SENDER,
      }),
    ).not.toThrow();

    const sent = (backend.simulateTransaction as jest.Mock).mock.calls[0][0]
      .xdr as string;
    const { tx, invokeArgs } = rootFor(sent);
    expect(tx.operations).toHaveLength(1);
    expect(invokeArgs.functionName.toString()).toBe("submit");
    expect(Address.fromScAddress(invokeArgs.contractAddress).toString()).toBe(
      POOL_ID,
    );

    const user = new Address(SENDER).toScVal().toXdr("base64");
    expect(invokeArgs.args.slice(0, 3).map((a) => a.toXdr("base64"))).toEqual([
      user,
      user,
      user,
    ]);

    const requestVals = xdr.expectUnionVariant(
      invokeArgs.args[3],
      "scvVec",
    ).vec!;
    expect(requestVals).toHaveLength(2);
    expect(requestVals.map((v) => v.toXdr("base64"))).toEqual(
      getBlendWithdrawRequests(baseParams).map((request) =>
        buildBlendRequestScVal({
          assetId: USDC_SAC,
          amount: request.amount.toString(),
          requestType: request.requestType,
        }).toXdr("base64"),
      ),
    );
  });

  it("rejects with a message getBlendContractErrorCode reads when the pool refuses", async () => {
    (backend.simulateTransaction as jest.Mock).mockRejectedValue({
      message: "Request failed with status code 400",
      status: 400,
      isNetworkError: false,
      data: `Error: Error - simulation incorrect: ${JSON.stringify({
        error: "HostError: Error(Contract, #1207)\n\nEvent log",
      })}\n    at assembleTransaction (/app/x.js:1:1)`,
    });

    const error = await buildBlendWithdrawTransaction(baseParams).catch(
      (e: Error) => e,
    );
    expect(error).toBeInstanceOf(Error);
    expect(getBlendContractErrorCode((error as Error).message)).toBe(1207);
  });

  it("rejects a prepared response with two auth entries", async () => {
    simulateWithAuthCount(2);

    await expect(buildBlendWithdrawTransaction(baseParams)).rejects.toThrow(
      BlendWithdrawAuthMismatchError,
    );
  });

  it("rejects a prepared response with no auth entries", async () => {
    simulateWithAuthCount(0);

    await expect(buildBlendWithdrawTransaction(baseParams)).rejects.toThrow(
      BlendWithdrawAuthMismatchError,
    );
  });
});
