import {
  Account,
  Address,
  Asset,
  Keypair,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  xdr as stellarXdr,
} from "@stellar/stellar-sdk";
import { act } from "@testing-library/react-hooks";
import {
  BASE_CONTRACT,
  MUXED_CONTRACT_ID_0,
  MUXED_CONTRACT_ID_U64_MAX,
} from "__tests__/support/muxedContractFixtures";
import { NETWORKS } from "config/constants";
import { logger } from "config/logger";
import { PricedBalance } from "config/types";
import { useDebugStore } from "ducks/debug";
import {
  SubmitTransactionOutcome,
  useTransactionBuilderStore,
} from "ducks/transactionBuilder";
import * as backend from "services/backend";
import * as stellarServices from "services/stellar";
import * as transactionService from "services/transactionService";

jest.mock("config/constants", () => ({
  ...jest.requireActual("config/constants"),
  mapNetworkToNetworkDetails: jest.fn((network) => ({
    network,
    networkPassphrase: `Passphrase for ${network}`,
    networkUrl: `https://horizon-${network}.stellar.org`,
  })),
}));

jest.mock("config/logger", () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
  },
}));

jest.mock("services/stellar");
jest.mock("services/transactionService");
jest.mock("services/backend", () => ({ buildSwapTx: jest.fn() }));

const store = useTransactionBuilderStore;

describe("transactionBuilder Duck", () => {
  const mockPublicKey =
    "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM";
  const mockSecretKey =
    "SA5ZNKYRB4F4ABC65G464G75G6ROLL55GBXXGDE3BV4IT634KMH42M7U";
  const mockRecipientAddress =
    "GAEXPERIMENTALEXAMPLEACCOUNTXXXXXXXXXXXXXXXXXPXV4BSJHU";
  const mockContractAddress = BASE_CONTRACT;
  const mockTokenValue = "100";
  const mockBuiltXDR = "mockBuiltXDR";
  const mockPreparedXDR = "mockPreparedXDR";
  const mockSignedXDR = "mockSignedXDR";
  const mockTxHash = "mockTxHash";
  const mockResultXdr = "mockResultXdr";
  const mockNetwork = NETWORKS.TESTNET;

  beforeEach(() => {
    jest.clearAllMocks();
    act(() => {
      store.setState({
        transactionXDR: null,
        signedTransactionXDR: null,
        isBuilding: false,
        isSubmitting: false,
        transactionHash: null,
        error: null,
        requestId: null,
        isSoroban: false,
        sorobanResourceFeeXlm: null,
        sorobanInclusionFeeXlm: null,
        swapReview: null,
      });
    });

    (transactionService.buildPaymentTransaction as jest.Mock).mockResolvedValue(
      { xdr: mockBuiltXDR, tx: { sequence: "1" } },
    );
    (
      transactionService.simulateContractTransfer as jest.Mock
    ).mockResolvedValue({
      preparedTransaction: mockPreparedXDR,
      minResourceFee: "100",
    });
    (stellarServices.signTransaction as jest.Mock).mockReturnValue(
      mockSignedXDR,
    );
    (stellarServices.submitTx as jest.Mock).mockResolvedValue({
      hash: mockTxHash,
      result_xdr: mockResultXdr,
    });
  });

  it("should have correct initial state", () => {
    const state = store.getState();
    expect(state.transactionXDR).toBeNull();
    expect(state.signedTransactionXDR).toBeNull();
    expect(state.isBuilding).toBe(false);
    expect(state.isSubmitting).toBe(false);
    expect(state.transactionHash).toBeNull();
    expect(state.error).toBeNull();
  });

  it("should build a standard transaction successfully", async () => {
    await act(async () => {
      await store.getState().buildTransaction({
        tokenAmount: mockTokenValue,
        recipientAddress: mockRecipientAddress,
        senderAddress: mockPublicKey,
        network: mockNetwork,
      });
    });

    const state = store.getState();
    expect(state.isBuilding).toBe(false);
    expect(state.transactionXDR).toBe(mockBuiltXDR);
    expect(state.signedTransactionXDR).toBeNull();
    expect(state.transactionHash).toBeNull();
    expect(state.error).toBeNull();
    expect(state.isSoroban).toBe(false);
    expect(transactionService.buildPaymentTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        tokenAmount: mockTokenValue,
        recipientAddress: mockRecipientAddress,
      }),
    );
    expect(transactionService.simulateContractTransfer).not.toHaveBeenCalled();
  });

  it("should build and prepare a Soroban transaction successfully", async () => {
    (
      transactionService.buildPaymentTransaction as jest.Mock
    ).mockResolvedValueOnce({
      xdr: mockBuiltXDR,
      tx: { sequence: "1" },
      contractId: mockContractAddress,
      amountInBaseUnits: 1000000,
    });

    await act(async () => {
      await store.getState().buildTransaction({
        tokenAmount: mockTokenValue,
        recipientAddress: mockContractAddress,
        senderAddress: mockPublicKey,
        network: mockNetwork,
      });
    });

    const state = store.getState();
    expect(state.isBuilding).toBe(false);
    expect(state.transactionXDR).toBe(mockPreparedXDR);
    expect(state.signedTransactionXDR).toBeNull();
    expect(state.transactionHash).toBeNull();
    expect(state.error).toBeNull();
    expect(transactionService.buildPaymentTransaction).toHaveBeenCalled();
    expect(transactionService.simulateContractTransfer).toHaveBeenCalled();
    // Soroban fee fields: resource derived from mocked minResourceFee "100" stroops,
    // inclusion falls back to MIN_TRANSACTION_FEE when no transactionFee is passed.
    expect(state.sorobanResourceFeeXlm).toBe("0.0000100");
    expect(state.sorobanInclusionFeeXlm).toBe("0.00001");
  });

  it("should error when Soroban build result is missing amountInBaseUnits", async () => {
    (
      transactionService.buildPaymentTransaction as jest.Mock
    ).mockResolvedValueOnce({
      xdr: mockBuiltXDR,
      tx: { sequence: "1" },
      contractId: mockContractAddress,
      // amountInBaseUnits intentionally omitted
    });

    await act(async () => {
      await store.getState().buildTransaction({
        tokenAmount: mockTokenValue,
        recipientAddress: mockContractAddress,
        senderAddress: mockPublicKey,
        network: mockNetwork,
      });
    });

    const state = store.getState();
    expect(state.isBuilding).toBe(false);
    expect(state.transactionXDR).toBeNull();
    expect(state.error).toContain("amountInBaseUnits");
  });

  it("simulates a W recipient through /simulate-token-transfer with an empty memo", async () => {
    (
      transactionService.buildPaymentTransaction as jest.Mock
    ).mockResolvedValueOnce({
      xdr: mockBuiltXDR,
      tx: { sequence: "1" },
      contractId: mockContractAddress,
      finalDestination: MUXED_CONTRACT_ID_U64_MAX,
      amountInBaseUnits: "1000000000",
    });

    await act(async () => {
      await store.getState().buildTransaction({
        tokenAmount: mockTokenValue,
        recipientAddress: MUXED_CONTRACT_ID_U64_MAX,
        transactionMemo: "leftover",
        senderAddress: mockPublicKey,
        network: mockNetwork,
      });
    });

    expect(store.getState().isSoroban).toBe(true);
    expect(transactionService.simulateContractTransfer).toHaveBeenCalledWith(
      expect.objectContaining({
        memo: "",
        params: expect.objectContaining({
          destination: MUXED_CONTRACT_ID_U64_MAX,
        }),
      }),
    );
  });

  it("keeps the memo when simulating a custom token sent to a G recipient", async () => {
    // A custom token is a balance with a contractId, which makes the send
    // Soroban even to a G. Only an M or a W final destination drops the memo.
    const customTokenBalance = {
      id: `CUSTOM:${mockContractAddress}`,
      contractId: mockContractAddress,
      decimals: 7,
    } as unknown as PricedBalance;
    (
      transactionService.buildPaymentTransaction as jest.Mock
    ).mockResolvedValueOnce({
      xdr: mockBuiltXDR,
      tx: { sequence: "1" },
      contractId: mockContractAddress,
      finalDestination: mockRecipientAddress,
      amountInBaseUnits: "1000000000",
    });

    await act(async () => {
      await store.getState().buildTransaction({
        tokenAmount: mockTokenValue,
        selectedBalance: customTokenBalance,
        recipientAddress: mockRecipientAddress,
        transactionMemo: "kept-memo",
        senderAddress: mockPublicKey,
        network: mockNetwork,
      });
    });

    expect(store.getState().isSoroban).toBe(true);
    expect(transactionService.simulateContractTransfer).toHaveBeenCalledWith(
      expect.objectContaining({
        memo: "kept-memo",
        params: expect.objectContaining({
          destination: mockRecipientAddress,
        }),
      }),
    );
  });

  it("estimates W fees through /simulate-tx with the device-built XDR", async () => {
    (
      transactionService.buildPaymentTransaction as jest.Mock
    ).mockResolvedValueOnce({
      xdr: mockBuiltXDR,
      tx: { sequence: "1" },
      contractId: mockContractAddress,
      finalDestination: MUXED_CONTRACT_ID_0,
      amountInBaseUnits: "0",
    });
    (
      transactionService.simulateCollectibleTransfer as jest.Mock
    ).mockResolvedValueOnce({ preparedTransaction: mockPreparedXDR });

    await act(async () => {
      await store.getState().buildTransaction({
        tokenAmount: "0",
        recipientAddress: MUXED_CONTRACT_ID_0,
        senderAddress: mockPublicKey,
        network: mockNetwork,
      });
    });

    expect(transactionService.simulateCollectibleTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ transactionXdr: mockBuiltXDR }),
    );
    expect(transactionService.simulateContractTransfer).not.toHaveBeenCalled();
  });

  describe("DEV muxed contract simulation stub", () => {
    afterEach(() =>
      useDebugStore.setState({ stubMuxedContractSimulation: false }),
    );

    it("skips backend simulation for a W and keeps the device-built XDR", async () => {
      useDebugStore.setState({ stubMuxedContractSimulation: true });
      (
        transactionService.buildPaymentTransaction as jest.Mock
      ).mockResolvedValueOnce({
        xdr: mockBuiltXDR,
        tx: { sequence: "1" },
        contractId: mockContractAddress,
        finalDestination: MUXED_CONTRACT_ID_0,
        amountInBaseUnits: "1000000000",
      });

      await act(async () => {
        await store.getState().buildTransaction({
          tokenAmount: mockTokenValue,
          recipientAddress: MUXED_CONTRACT_ID_0,
          senderAddress: mockPublicKey,
          network: mockNetwork,
        });
      });

      expect(
        transactionService.simulateContractTransfer,
      ).not.toHaveBeenCalled();
      expect(
        transactionService.simulateCollectibleTransfer,
      ).not.toHaveBeenCalled();
      expect(store.getState()).toMatchObject({
        transactionXDR: mockBuiltXDR,
        isSoroban: true,
        sorobanResourceFeeXlm: null,
      });
    });

    it("skips the fee-estimation simulation for a W too", async () => {
      useDebugStore.setState({ stubMuxedContractSimulation: true });
      (
        transactionService.buildPaymentTransaction as jest.Mock
      ).mockResolvedValueOnce({
        xdr: mockBuiltXDR,
        tx: { sequence: "1" },
        contractId: mockContractAddress,
        finalDestination: MUXED_CONTRACT_ID_0,
        amountInBaseUnits: "0",
      });

      await act(async () => {
        await store.getState().buildTransaction({
          tokenAmount: "0",
          recipientAddress: MUXED_CONTRACT_ID_0,
          senderAddress: mockPublicKey,
          network: mockNetwork,
        });
      });

      expect(
        transactionService.simulateCollectibleTransfer,
      ).not.toHaveBeenCalled();
      expect(store.getState()).toMatchObject({
        transactionXDR: mockBuiltXDR,
        error: null,
      });
    });

    it("still simulates a C destination with the stub on", async () => {
      useDebugStore.setState({ stubMuxedContractSimulation: true });
      (
        transactionService.buildPaymentTransaction as jest.Mock
      ).mockResolvedValueOnce({
        xdr: mockBuiltXDR,
        tx: { sequence: "1" },
        contractId: mockContractAddress,
        finalDestination: mockContractAddress,
        amountInBaseUnits: "1000000000",
      });

      await act(async () => {
        await store.getState().buildTransaction({
          tokenAmount: mockTokenValue,
          recipientAddress: mockContractAddress,
          senderAddress: mockPublicKey,
          network: mockNetwork,
        });
      });

      expect(transactionService.simulateContractTransfer).toHaveBeenCalled();
    });

    it("simulates a W as normal outside a debug build, even with the stub on", async () => {
      // A dev-bundle release build, such as a PR preview, has `__DEV__` false
      // but the persisted debug store, so it can inherit the stub from an
      // earlier debug build on the same install. `__DEV__` is a React Native
      // global, which jest defines as true.
      // eslint-disable-next-line no-underscore-dangle
      const devGlobal = global as unknown as { __DEV__: boolean };
      // eslint-disable-next-line no-underscore-dangle
      const previousDev = devGlobal.__DEV__;
      useDebugStore.setState({ stubMuxedContractSimulation: true });
      (
        transactionService.buildPaymentTransaction as jest.Mock
      ).mockResolvedValueOnce({
        xdr: mockBuiltXDR,
        tx: { sequence: "1" },
        contractId: mockContractAddress,
        finalDestination: MUXED_CONTRACT_ID_0,
        amountInBaseUnits: "1000000000",
      });

      try {
        // eslint-disable-next-line no-underscore-dangle
        devGlobal.__DEV__ = false;

        await act(async () => {
          await store.getState().buildTransaction({
            tokenAmount: mockTokenValue,
            recipientAddress: MUXED_CONTRACT_ID_0,
            senderAddress: mockPublicKey,
            network: mockNetwork,
          });
        });
      } finally {
        // eslint-disable-next-line no-underscore-dangle
        devGlobal.__DEV__ = previousDev;
      }

      expect(transactionService.simulateContractTransfer).toHaveBeenCalledWith(
        expect.objectContaining({
          params: expect.objectContaining({
            destination: MUXED_CONTRACT_ID_0,
          }),
        }),
      );
      expect(store.getState()).toMatchObject({
        transactionXDR: mockPreparedXDR,
        sorobanResourceFeeXlm: "0.0000100",
        error: null,
      });
    });
  });

  it("should handle errors during buildTransaction", async () => {
    const buildError = new Error("Build failed");
    (transactionService.buildPaymentTransaction as jest.Mock).mockRejectedValue(
      buildError,
    );

    await act(async () => {
      await store.getState().buildTransaction({
        tokenAmount: mockTokenValue,
        recipientAddress: mockRecipientAddress,
        senderAddress: mockPublicKey,
        network: mockNetwork,
      });
    });

    const state = store.getState();
    expect(state.isBuilding).toBe(false);
    expect(state.transactionXDR).toBeNull();
    expect(state.error).toBe(buildError.message);
  });

  it("should sign a transaction successfully", () => {
    act(() => {
      store.setState({ transactionXDR: mockBuiltXDR });
    });

    let signedXDR: string | null = null;
    act(() => {
      signedXDR = store.getState().signTransaction({
        secretKey: mockSecretKey,
        network: mockNetwork,
      });
    });

    const state = store.getState();
    expect(signedXDR).toBe(mockSignedXDR);
    expect(state.signedTransactionXDR).toBe(mockSignedXDR);
    expect(state.error).toBeNull();
    expect(stellarServices.signTransaction).toHaveBeenCalledWith({
      tx: mockBuiltXDR,
      secretKey: mockSecretKey,
      network: mockNetwork,
    });
  });

  it("should handle errors during signTransaction (no XDR)", () => {
    let signedXDR: string | null = null;
    act(() => {
      store.setState({ transactionXDR: null });
      signedXDR = store.getState().signTransaction({
        secretKey: mockSecretKey,
        network: mockNetwork,
      });
    });

    const state = store.getState();
    expect(signedXDR).toBeNull();
    expect(state.signedTransactionXDR).toBeNull();
    expect(state.error).toBe("No transaction to sign");
    expect(stellarServices.signTransaction).not.toHaveBeenCalled();
  });

  it("should handle errors thrown by stellarServices.signTransaction", () => {
    const signError = new Error("Sign failed");
    (stellarServices.signTransaction as jest.Mock).mockImplementation(() => {
      throw signError;
    });

    act(() => {
      store.setState({ transactionXDR: mockBuiltXDR });
    });

    let signedXDR: string | null = null;
    act(() => {
      signedXDR = store.getState().signTransaction({
        secretKey: mockSecretKey,
        network: mockNetwork,
      });
    });

    const state = store.getState();
    expect(signedXDR).toBeNull();
    expect(state.signedTransactionXDR).toBeNull();
    expect(state.error).toBe(signError.message);
  });

  it("should submit a transaction successfully", async () => {
    act(() => {
      store.setState({ signedTransactionXDR: mockSignedXDR });
    });

    let outcome: SubmitTransactionOutcome | null = null;
    await act(async () => {
      outcome = await store
        .getState()
        .submitTransaction({ network: mockNetwork });
    });

    const state = store.getState();
    expect(outcome!.hash).toBe(mockTxHash);
    // The attempt's own result, so a mid-submit store reset can't strip it.
    expect(outcome!.resultXdr).toBe(mockResultXdr);
    expect(state.isSubmitting).toBe(false);
    expect(state.transactionHash).toBe(mockTxHash);
    expect(state.error).toBeNull();
    expect(stellarServices.submitTx).toHaveBeenCalledWith({
      tx: mockSignedXDR,
      network: mockNetwork,
    });
  });

  it("should handle errors during submitTransaction (no signed XDR)", async () => {
    let outcome: SubmitTransactionOutcome | null = null;
    await act(async () => {
      store.setState({ signedTransactionXDR: null });
      outcome = await store
        .getState()
        .submitTransaction({ network: mockNetwork });
    });

    const state = store.getState();
    expect(outcome!.hash).toBeNull();
    expect(state.isSubmitting).toBe(false);
    expect(state.transactionHash).toBeNull();
    expect(state.error).toBe("No signed transaction to submit");
    expect(stellarServices.submitTx).not.toHaveBeenCalled();
  });

  it("should handle errors thrown by stellarServices.submitTx", async () => {
    const submitError = new Error("Submit failed");
    (stellarServices.submitTx as jest.Mock).mockRejectedValue(submitError);

    act(() => {
      store.setState({ signedTransactionXDR: mockSignedXDR });
    });

    let outcome: SubmitTransactionOutcome | null = null;
    await act(async () => {
      outcome = await store
        .getState()
        .submitTransaction({ network: mockNetwork });
    });

    const state = store.getState();
    expect(outcome!.hash).toBeNull();
    expect(state.isSubmitting).toBe(false);
    expect(state.transactionHash).toBeNull();
    expect(state.error).toBe(submitError.message);
  });

  describe("submitTransaction logger severity (Horizon error split)", () => {
    beforeEach(() => {
      act(() => {
        store.setState({ signedTransactionXDR: mockSignedXDR });
      });
      // Treat the test errors as HorizonError shapes so the duck's branch
      // can read .response.status off them.
      (
        stellarServices.isHorizonError as unknown as jest.Mock
      ).mockImplementation(
        (val: unknown) =>
          typeof val === "object" &&
          val !== null &&
          "response" in val &&
          typeof (val as { response: unknown }).response === "object",
      );
    });

    it("demotes Horizon 4xx protocol rejections to warn (e.g. tx_bad_seq)", async () => {
      const horizon4xxError = {
        response: {
          status: 400,
          data: { extras: { result_codes: { transaction: "tx_bad_seq" } } },
        },
      };
      (stellarServices.submitTx as jest.Mock).mockRejectedValue(
        horizon4xxError,
      );

      let outcome: SubmitTransactionOutcome | null = null;
      await act(async () => {
        outcome = await store
          .getState()
          .submitTransaction({ network: mockNetwork });
      });

      expect(logger.warn).toHaveBeenCalledWith(
        "TransactionBuilderStore",
        expect.stringContaining("Network rejected transaction (HTTP 400)"),
        { transaction: "tx_bad_seq" },
      );
      expect(logger.error).not.toHaveBeenCalled();
      // Volume telemetry's failure_category derivation (getFailureCategory)
      // needs these, off the attempt's own outcome: a 4xx with a problem+json
      // `extras` body is a genuine Horizon verdict, not a transport failure.
      expect(outcome!.httpStatus).toBe(400);
      expect(outcome!.isProtocolAnswer).toBe(true);
    });

    it("keeps Horizon 4xx WITHOUT result_codes as logger.error (operational failures, not user-correctable)", async () => {
      // 4xx responses from Horizon / proxies that don't carry the
      // protocol-rejection `result_codes` (rate limits, auth failures,
      // generic gateway errors) are operational, not user-correctable
      // - they need Sentry visibility, not the warn breadcrumb path.
      const horizon4xxNoResultCodes = {
        response: {
          status: 429,
          data: { detail: "Too many requests" },
        },
      };
      (stellarServices.submitTx as jest.Mock).mockRejectedValue(
        horizon4xxNoResultCodes,
      );

      let outcome: SubmitTransactionOutcome | null = null;
      await act(async () => {
        outcome = await store
          .getState()
          .submitTransaction({ network: mockNetwork });
      });

      expect(logger.error).toHaveBeenCalledWith(
        "TransactionBuilderStore",
        expect.stringContaining("Failed to submit transaction"),
        horizon4xxNoResultCodes,
      );
      expect(logger.warn).not.toHaveBeenCalled();
      // No `extras`/`status`/`title` on the body — not a genuine protocol
      // verdict, so volume telemetry reads this as transport, not "unknown".
      expect(outcome!.httpStatus).toBe(429);
      expect(outcome!.isProtocolAnswer).toBe(false);
    });

    it("keeps Horizon 5xx server errors as logger.error (e.g. submitted-then-overloaded)", async () => {
      const horizon5xxError = {
        response: { status: 504 },
      };
      (stellarServices.submitTx as jest.Mock).mockRejectedValue(
        horizon5xxError,
      );

      let outcome: SubmitTransactionOutcome | null = null;
      await act(async () => {
        outcome = await store
          .getState()
          .submitTransaction({ network: mockNetwork });
      });

      expect(logger.error).toHaveBeenCalledWith(
        "TransactionBuilderStore",
        expect.stringContaining("Failed to submit transaction"),
        horizon5xxError,
      );
      expect(logger.warn).not.toHaveBeenCalled();
      expect(outcome!.httpStatus).toBe(504);
      expect(outcome!.isProtocolAnswer).toBe(false);
    });

    it("keeps non-Horizon errors as logger.error (bad XDR, network unreachable, SDK exception)", async () => {
      const sdkError = new Error("Bad XDR encoding");
      (stellarServices.submitTx as jest.Mock).mockRejectedValue(sdkError);

      let outcome: SubmitTransactionOutcome | null = null;
      await act(async () => {
        outcome = await store
          .getState()
          .submitTransaction({ network: mockNetwork });
      });

      expect(logger.error).toHaveBeenCalledWith(
        "TransactionBuilderStore",
        expect.stringContaining("Failed to submit transaction"),
        sdkError,
      );
      expect(logger.warn).not.toHaveBeenCalled();
      // Not a Horizon-shaped error at all (no `.response`) — volume
      // telemetry's failure_category reads this as transport (no verdict).
      expect(outcome!.httpStatus).toBeNull();
      expect(outcome!.isProtocolAnswer).toBe(false);
    });
  });

  it("should reset the transaction state", () => {
    act(() => {
      store.setState({
        transactionXDR: mockBuiltXDR,
        signedTransactionXDR: mockSignedXDR,
        isBuilding: false,
        isSubmitting: false,
        transactionHash: mockTxHash,
        error: "Some previous error",
        requestId: "some-request-id",
        isSoroban: true,
        sorobanResourceFeeXlm: "0.0001000",
        sorobanInclusionFeeXlm: "0.0001000",
      });
    });

    act(() => {
      store.getState().resetTransaction();
    });

    const state = store.getState();
    expect(state.transactionXDR).toBeNull();
    expect(state.signedTransactionXDR).toBeNull();
    expect(state.isBuilding).toBe(false);
    expect(state.isSubmitting).toBe(false);
    expect(state.transactionHash).toBeNull();
    expect(state.error).toBeNull();
    expect(state.requestId).toBeNull();
    expect(state.isSoroban).toBe(false);
    expect(state.sorobanResourceFeeXlm).toBeNull();
    expect(state.sorobanInclusionFeeXlm).toBeNull();
  });

  describe("buildSendCollectibleTransaction", () => {
    const mockCollectionAddress =
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
    const mockTokenId = 12345;

    beforeEach(() => {
      (
        transactionService.buildSendCollectibleTransaction as jest.Mock
      ).mockResolvedValue({
        xdr: mockBuiltXDR,
        tx: { toXdr: () => mockBuiltXDR, sequence: "1" },
      });
      (
        transactionService.simulateCollectibleTransfer as jest.Mock
      ).mockResolvedValue({
        preparedTransaction: mockPreparedXDR,
        minResourceFee: "100",
      });
    });

    it("should build and simulate a collectible transaction successfully", async () => {
      await act(async () => {
        await store.getState().buildSendCollectibleTransaction({
          collectionAddress: mockCollectionAddress,
          destinationAccount: mockRecipientAddress,
          tokenId: mockTokenId,
          transactionFee: "0.001",
          transactionTimeout: 300,
          network: mockNetwork,
          senderAddress: mockPublicKey,
        });
      });

      const state = store.getState();
      expect(state.isBuilding).toBe(false);
      expect(state.transactionXDR).toBe(mockPreparedXDR);
      expect(state.signedTransactionXDR).toBeNull();
      expect(state.transactionHash).toBeNull();
      expect(state.error).toBeNull();
      expect(
        transactionService.buildSendCollectibleTransaction,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          collectionAddress: mockCollectionAddress,
          recipientAddress: mockRecipientAddress,
          tokenId: mockTokenId,
          transactionFee: "0.001",
          transactionTimeout: 300,
          network: mockNetwork,
          senderAddress: mockPublicKey,
        }),
      );
      expect(transactionService.simulateCollectibleTransfer).toHaveBeenCalled();
    });

    it("should build collectible transaction with memo", async () => {
      const memo = "Sending collectible";

      await act(async () => {
        await store.getState().buildSendCollectibleTransaction({
          collectionAddress: mockCollectionAddress,
          destinationAccount: mockRecipientAddress,
          tokenId: mockTokenId,
          transactionFee: "0.001",
          transactionTimeout: 300,
          transactionMemo: memo,
          network: mockNetwork,
          senderAddress: mockPublicKey,
        });
      });

      expect(
        transactionService.buildSendCollectibleTransaction,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          transactionMemo: memo,
        }),
      );
    });

    it("should handle errors during buildSendCollectibleTransaction", async () => {
      const buildError = new Error("Failed to build collectible transaction");
      (
        transactionService.buildSendCollectibleTransaction as jest.Mock
      ).mockRejectedValue(buildError);

      await act(async () => {
        await store.getState().buildSendCollectibleTransaction({
          collectionAddress: mockCollectionAddress,
          destinationAccount: mockRecipientAddress,
          tokenId: mockTokenId,
          transactionFee: "0.001",
          transactionTimeout: 300,
          network: mockNetwork,
          senderAddress: mockPublicKey,
        });
      });

      const state = store.getState();
      expect(state.isBuilding).toBe(false);
      expect(state.transactionXDR).toBeNull();
      expect(state.error).toBe(buildError.message);
    });

    it("should handle errors during simulateCollectibleTransfer", async () => {
      const simulateError = new Error(
        "Failed to simulate collectible transfer",
      );
      (
        transactionService.simulateCollectibleTransfer as jest.Mock
      ).mockRejectedValue(simulateError);

      await act(async () => {
        await store.getState().buildSendCollectibleTransaction({
          collectionAddress: mockCollectionAddress,
          destinationAccount: mockRecipientAddress,
          tokenId: mockTokenId,
          transactionFee: "0.001",
          transactionTimeout: 300,
          network: mockNetwork,
          senderAddress: mockPublicKey,
        });
      });

      const state = store.getState();
      expect(state.isBuilding).toBe(false);
      expect(state.transactionXDR).toBeNull();
      expect(state.error).toBe(simulateError.message);
    });

    it("should return the prepared XDR from simulation", async () => {
      let result: string | null = null;
      await act(async () => {
        result = await store.getState().buildSendCollectibleTransaction({
          collectionAddress: mockCollectionAddress,
          destinationAccount: mockRecipientAddress,
          tokenId: mockTokenId,
          transactionFee: "0.001",
          transactionTimeout: 300,
          network: mockNetwork,
          senderAddress: mockPublicKey,
        });
      });

      expect(result).toBe(mockPreparedXDR);
      expect(
        transactionService.buildSendCollectibleTransaction,
      ).toHaveBeenCalled();
      expect(transactionService.simulateCollectibleTransfer).toHaveBeenCalled();
    });
  });

  describe("buildSwapTransaction", () => {
    const USDC_ISSUER =
      "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    const SWAP_ACCOUNT =
      "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF";
    const request = {
      network: mockNetwork,
      account: SWAP_ACCOUNT,
      source: "classic",
      fromAsset: "XLM",
      toAsset: `USDC:${USDC_ISSUER}`,
      amount: "100",
      minOut: "17.1941798",
      slippage: "2",
      timeout: 180,
      fee: "0.00002",
    };
    const swapParams = {
      request,
      sourceBalance: {} as never,
      destinationBalance: {} as never,
      destinationAmount: "17.5450814",
    };
    const backendXdr = (destination = SWAP_ACCOUNT) =>
      new TransactionBuilder(new Account(SWAP_ACCOUNT, "1"), {
        fee: "100",
        networkPassphrase: `Passphrase for ${mockNetwork}`,
      })
        .addOperation(
          Operation.changeTrust({ asset: new Asset("USDC", USDC_ISSUER) }),
        )
        .addOperation(
          Operation.pathPaymentStrictSend({
            sendAsset: Asset.native(),
            sendAmount: "100",
            destination,
            destAsset: new Asset("USDC", USDC_ISSUER),
            destMin: "17.1941798",
            path: [],
          }),
        )
        .setTimeout(180)
        .build()
        .toXDR();

    it("stores the backend's transaction and its decoded review values", async () => {
      const xdr = backendXdr();
      (backend.buildSwapTx as jest.Mock).mockResolvedValue({
        xdr,
        addsTrustline: true,
      });

      await act(async () => {
        await store.getState().buildSwapTransaction(swapParams);
      });

      expect(backend.buildSwapTx).toHaveBeenCalledWith(request);
      const state = store.getState();
      expect(state.transactionXDR).toBe(xdr);
      expect(state.swapReview).toEqual({
        sendAmount: "100",
        minReceived: "17.1941798",
        fee: "0.00002",
        addsTrustline: true,
      });
      expect(state.isBuilding).toBe(false);
    });

    it("reads a contract token's amount sold at the token's decimals", async () => {
      const token = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
      const swapContract =
        "CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE";
      const call = (
        contract: string,
        fn: string,
        args: stellarXdr.ScVal[],
        subInvocations: stellarXdr.SorobanAuthorizedInvocation[] = [],
      ) =>
        new stellarXdr.SorobanAuthorizedInvocation({
          function:
            stellarXdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
              new stellarXdr.InvokeContractArgs({
                contractAddress: new Address(contract).toScAddress(),
                functionName: fn,
                args,
              }),
            ),
          subInvocations,
        });
      const xdr = new TransactionBuilder(new Account(SWAP_ACCOUNT, "1"), {
        fee: "100",
        networkPassphrase: `Passphrase for ${mockNetwork}`,
      })
        .addOperation(
          Operation.invokeContractFunction({
            contract: swapContract,
            function: "swap",
            args: [],
            auth: [
              new stellarXdr.SorobanAuthorizationEntry({
                credentials:
                  stellarXdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
                rootInvocation: call(
                  swapContract,
                  "swap",
                  [],
                  [
                    call(token, "transfer", [
                      new Address(SWAP_ACCOUNT).toScVal(),
                      new Address(swapContract).toScVal(),
                      nativeToScVal(BigInt("1500000000000000000"), {
                        type: "i128",
                      }),
                    ]),
                  ],
                ),
              }),
            ],
          }),
        )
        .setTimeout(180)
        .build()
        .toXDR();
      (backend.buildSwapTx as jest.Mock).mockResolvedValue({
        xdr,
        addsTrustline: false,
      });

      await act(async () => {
        await store.getState().buildSwapTransaction({
          ...swapParams,
          request: {
            ...request,
            source: "lifi",
            fromAsset: token,
            amount: "1.5",
          },
          sourceBalance: { decimals: 18 } as never,
        });
      });

      expect(store.getState().swapReview?.sendAmount).toBe("1.5");
    });

    it("decodes a 6-decimal token sold for an 18-decimal token at each token's decimals", async () => {
      const token = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
      const bought = "CC64WBDGS6QQP22QTTIACYIXT3WF7BBQEYOQPLTP7GTKYY7PZ74QYGSL";
      const swapContract =
        "CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE";
      const call = (
        contract: string,
        fn: string,
        args: stellarXdr.ScVal[],
        subInvocations: stellarXdr.SorobanAuthorizedInvocation[] = [],
      ) =>
        new stellarXdr.SorobanAuthorizedInvocation({
          function:
            stellarXdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
              new stellarXdr.InvokeContractArgs({
                contractAddress: new Address(contract).toScAddress(),
                functionName: fn,
                args,
              }),
            ),
          subInvocations,
        });
      const xdr = new TransactionBuilder(new Account(SWAP_ACCOUNT, "1"), {
        fee: "100",
        networkPassphrase: `Passphrase for ${mockNetwork}`,
      })
        .addOperation(
          Operation.invokeContractFunction({
            contract: swapContract,
            function: "swap",
            args: [],
            auth: [
              new stellarXdr.SorobanAuthorizationEntry({
                credentials:
                  stellarXdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
                rootInvocation: call(
                  swapContract,
                  "swap",
                  [],
                  [
                    call(token, "transfer", [
                      new Address(SWAP_ACCOUNT).toScVal(),
                      new Address(swapContract).toScVal(),
                      nativeToScVal(BigInt("1123456"), {
                        type: "i128",
                      }),
                    ]),
                  ],
                ),
              }),
            ],
          }),
        )
        .setTimeout(180)
        .build()
        .toXDR();
      (backend.buildSwapTx as jest.Mock).mockResolvedValue({
        xdr,
        addsTrustline: false,
      });

      await act(async () => {
        await store.getState().buildSwapTransaction({
          ...swapParams,
          request: {
            ...request,
            source: "lifi",
            fromAsset: token,
            toAsset: bought,
            amount: "1.123456",
            minOut: "2.102222221122222221",
          },
          sourceBalance: { decimals: 6 } as never,
          destinationBalance: { decimals: 18 } as never,
        });
      });

      expect(backend.buildSwapTx).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: "1.123456",
          minOut: "2.102222221122222221",
        }),
      );
      expect(store.getState().swapReview?.sendAmount).toBe("1.123456");
    });

    it("keeps the review in step with the transaction during a rebuild", async () => {
      const xdr = backendXdr();
      (backend.buildSwapTx as jest.Mock).mockResolvedValue({
        xdr,
        addsTrustline: true,
      });
      await act(async () => {
        await store.getState().buildSwapTransaction(swapParams);
      });
      const firstReview = store.getState().swapReview;

      let fail: (e: unknown) => void = () => {};
      (backend.buildSwapTx as jest.Mock).mockReturnValue(
        new Promise((_, reject) => {
          fail = reject;
        }),
      );
      let rebuild: Promise<unknown> = Promise.resolve();
      act(() => {
        rebuild = store.getState().buildSwapTransaction(swapParams);
      });

      expect(store.getState().isBuilding).toBe(true);
      expect(store.getState().transactionXDR).toBe(xdr);
      expect(store.getState().swapReview).toBe(firstReview);

      await act(async () => {
        fail(new Error("boom"));
        await rebuild.catch(() => {});
      });

      expect(store.getState().transactionXDR).toBeNull();
      expect(store.getState().swapReview).toBeNull();
    });

    it("refuses a transaction that pays someone else", async () => {
      (backend.buildSwapTx as jest.Mock).mockResolvedValueOnce({
        xdr: backendXdr(),
        addsTrustline: true,
      });
      await act(async () => {
        await store.getState().buildSwapTransaction(swapParams);
      });
      expect(store.getState().transactionXDR).not.toBeNull();
      (backend.buildSwapTx as jest.Mock).mockResolvedValueOnce({
        xdr: backendXdr(Keypair.random().publicKey()),
        addsTrustline: true,
      });

      await act(async () => {
        await expect(
          store.getState().buildSwapTransaction(swapParams),
        ).rejects.toThrow(/does not match/);
      });

      expect(store.getState().transactionXDR).toBeNull();
      expect(store.getState().swapReview).toBeNull();
      expect(store.getState().error).toMatch(/does not match/);
      expect(logger.error).toHaveBeenCalled();
    });

    it("reports a rejected request (400): the body came from our own state", async () => {
      const badRequest = {
        message: "invalid swap request",
        status: 400,
        isNetworkError: false,
      };
      (backend.buildSwapTx as jest.Mock).mockRejectedValue(badRequest);

      await act(async () => {
        await expect(
          store.getState().buildSwapTransaction(swapParams),
        ).rejects.toBe(badRequest);
      });

      expect(logger.error).toHaveBeenCalledWith(
        "TransactionBuilderStore",
        "Failed to build swap transaction",
        badRequest,
      );
    });

    it("passes a moved quote (409) through without reporting it", async () => {
      const quoteMoved = {
        message: "quote_moved",
        status: 409,
        isNetworkError: false,
      };
      (backend.buildSwapTx as jest.Mock).mockRejectedValue(quoteMoved);

      await act(async () => {
        await expect(
          store.getState().buildSwapTransaction(swapParams),
        ).rejects.toBe(quoteMoved);
      });

      expect(store.getState().transactionXDR).toBeNull();
      expect(logger.error).not.toHaveBeenCalled();
    });
  });

  describe("buildBlendWithdrawTransaction", () => {
    const params = {
      senderAddress: mockPublicKey,
      poolId: "CPOOL",
      assetId: "CASSET",
      amountRaw: BigInt(100),
      totalRaw: BigInt(500),
      collateralRaw: BigInt(300),
      plainRaw: BigInt(200),
      network: mockNetwork,
      transactionFee: "0.00001",
      transactionTimeout: 180,
    };
    const built = (preparedXdr: string) => ({
      xdr: "builtXdr",
      preparedXdr,
      minResourceFee: "100000",
    });
    const buildWithdraw =
      transactionService.buildBlendWithdrawTransaction as jest.Mock;

    it("sets isBuilding, then stores the prepared XDR and the Soroban fees", async () => {
      let release!: (value: unknown) => void;
      buildWithdraw.mockReturnValue(
        new Promise((resolve) => {
          release = resolve;
        }),
      );

      let pending!: Promise<string | null>;
      act(() => {
        pending = store.getState().buildBlendWithdrawTransaction(params);
      });
      expect(store.getState().isBuilding).toBe(true);
      expect(store.getState().isSoroban).toBe(true);

      await act(async () => {
        release(built(mockPreparedXDR));
        await pending;
      });

      const state = store.getState();
      expect(await pending).toBe(mockPreparedXDR);
      expect(buildWithdraw).toHaveBeenCalledWith(params);
      expect(state.isBuilding).toBe(false);
      expect(state.transactionXDR).toBe(mockPreparedXDR);
      expect(state.isSoroban).toBe(true);
      expect(state.sorobanInclusionFeeXlm).toBe("0.00001");
      expect(state.sorobanResourceFeeXlm).toBe("0.0100000");
      expect(state.error).toBeNull();
    });

    it("stores the error when the build fails", async () => {
      const failure = new Error("HostError: Error(Contract, #1207)");
      buildWithdraw.mockRejectedValue(failure);

      let result: string | null = "unset";
      await act(async () => {
        result = await store.getState().buildBlendWithdrawTransaction(params);
      });

      const state = store.getState();
      expect(result).toBeNull();
      expect(state.error).toBe(failure.message);
      expect(state.isBuilding).toBe(false);
      expect(state.transactionXDR).toBeNull();
    });

    // The flows show the pool's refusal to the user, so it isn't an error.
    it("logs the pool's refusal in simulation as a warning", async () => {
      buildWithdraw.mockRejectedValue(
        new Error("HostError: Error(Contract, #1207)"),
      );

      await act(async () => {
        await store.getState().buildBlendWithdrawTransaction(params);
      });

      expect(logger.warn).toHaveBeenCalledWith(
        "TransactionBuilderStore",
        "Failed to build Blend withdraw transaction",
        "HostError: Error(Contract, #1207)",
      );
      expect(logger.error).not.toHaveBeenCalled();
    });

    it.each([
      ["a network failure", new Error("Network Error")],
      [
        "the signing guard's refusal",
        new Error("Blend withdraw auth mismatch: contract"),
      ],
      [
        "an incomplete simulation",
        new Error("Failed to simulate the Blend withdrawal"),
      ],
    ])("logs %s as an error", async (_name, failure) => {
      buildWithdraw.mockRejectedValue(failure);

      await act(async () => {
        await store.getState().buildBlendWithdrawTransaction(params);
      });

      expect(logger.error).toHaveBeenCalledWith(
        "TransactionBuilderStore",
        "Failed to build Blend withdraw transaction",
        failure,
      );
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it("does not let a stale build overwrite a newer one", async () => {
      let releaseFirst!: (value: unknown) => void;
      buildWithdraw
        .mockReturnValueOnce(
          new Promise((resolve) => {
            releaseFirst = resolve;
          }),
        )
        .mockResolvedValueOnce(built("newerXdr"));

      let first!: Promise<string | null>;
      act(() => {
        first = store.getState().buildBlendWithdrawTransaction(params);
      });
      await act(async () => {
        await store.getState().buildBlendWithdrawTransaction(params);
      });
      expect(store.getState().transactionXDR).toBe("newerXdr");

      await act(async () => {
        releaseFirst(built("olderXdr"));
        await first;
      });

      expect(store.getState().transactionXDR).toBe("newerXdr");
    });
  });

  describe("buildBlendDepositTransaction", () => {
    const params = {
      senderAddress: mockPublicKey,
      poolId: "CPOOL",
      assetId: "CASSET",
      amount: "10",
      decimals: 7,
      network: mockNetwork,
      transactionFee: "0.00001",
      transactionTimeout: 180,
    };
    const buildDeposit =
      transactionService.buildBlendDepositTransaction as jest.Mock;

    // The deposit screen shows the pool's refusal to the user, so it isn't
    // an error.
    it("logs the pool's refusal in simulation as a warning", async () => {
      buildDeposit.mockRejectedValue(
        new Error("HostError: Error(Contract, #1206)"),
      );

      await act(async () => {
        await store.getState().buildBlendDepositTransaction(params);
      });

      expect(store.getState().error).toBe("HostError: Error(Contract, #1206)");
      expect(logger.warn).toHaveBeenCalledWith(
        "TransactionBuilderStore",
        "Failed to build Blend deposit transaction",
        "HostError: Error(Contract, #1206)",
      );
      expect(logger.error).not.toHaveBeenCalled();
    });

    it("logs any other failure as an error", async () => {
      const failure = new Error("Network Error");
      buildDeposit.mockRejectedValue(failure);

      await act(async () => {
        await store.getState().buildBlendDepositTransaction(params);
      });

      expect(logger.error).toHaveBeenCalledWith(
        "TransactionBuilderStore",
        "Failed to build Blend deposit transaction",
        failure,
      );
      expect(logger.warn).not.toHaveBeenCalled();
    });
  });
});
