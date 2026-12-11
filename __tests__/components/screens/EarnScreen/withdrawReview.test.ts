import Blockaid from "@blockaid/client";
import {
  decideWithdrawReview,
  getWithdrawRefusal,
} from "components/screens/EarnScreen/helpers/withdrawReview";
import { SimulateWithdrawResult } from "components/screens/EarnScreen/hooks/useSimulateEarnWithdraw";

/** The amount the user asks to withdraw, in raw units. */
const AMOUNT = BigInt(500);

const SCAN = {
  validation: { result_type: "Benign" },
} as unknown as Blockaid.StellarTransactionScanResponse;

const SIMULATED: SimulateWithdrawResult = {
  ok: true,
  preparedXdr: "prepared-xdr",
  scanResult: SCAN,
};

const POOL_LIQUIDITY = "HostError: Error(Contract, #1207)";
const NO_TRUSTLINE = "HostError: Error(Contract, #13)";

const refused = (
  contractErrorCode: number | null,
  message: string,
): SimulateWithdrawResult => ({ ok: false, contractErrorCode, message });

/** Runs the decision with the reads answering in order. */
const decide = async (
  reads: (bigint | null)[],
  simulation: SimulateWithdrawResult,
) => {
  const readAvailable = jest.fn<Promise<bigint | null>, []>();
  reads.forEach((value) => readAvailable.mockResolvedValueOnce(value));
  const simulate = jest
    .fn<Promise<SimulateWithdrawResult>, []>()
    .mockResolvedValue(simulation);

  const decision = await decideWithdrawReview({
    amountRaw: AMOUNT,
    readAvailable,
    simulate,
  });

  return { decision, readAvailable, simulate };
};

describe("decideWithdrawReview", () => {
  it("opens the warning with the fresh read, building nothing, when the amount no longer fits", async () => {
    const { decision, simulate } = await decide([BigInt(280)], SIMULATED);

    expect(decision).toEqual({
      kind: "warning",
      availableRaw: BigInt(280),
      simulationFailure: null,
    });
    expect(simulate).not.toHaveBeenCalled();
  });

  it.each([
    ["covers the amount", BigInt(500)],
    // A failed read never blocks the user: the simulation judges.
    ["is unknown", null],
  ])(
    "opens Review with the simulated transaction when the read %s",
    async (_, read) => {
      const { decision, readAvailable, simulate } = await decide(
        [read],
        SIMULATED,
      );

      expect(decision).toEqual({
        kind: "review",
        preparedXdr: "prepared-xdr",
        scanResult: SCAN,
        simulationFailure: null,
      });
      expect(readAvailable).toHaveBeenCalledTimes(1);
      expect(simulate).toHaveBeenCalledTimes(1);
    },
  );

  describe("when the pool refuses for liquidity (#1207)", () => {
    it("reads again and opens the warning with that read when it's short", async () => {
      const { decision, readAvailable } = await decide(
        [BigInt(500), BigInt(100)],
        refused(1207, POOL_LIQUIDITY),
      );

      expect(decision).toEqual({
        kind: "warning",
        availableRaw: BigInt(100),
        simulationFailure: POOL_LIQUIDITY,
      });
      expect(readAvailable).toHaveBeenCalledTimes(2);
    });

    it.each([
      ["is unknown", null],
      // An alert would then read "Only 600 … is available" to someone asking
      // for 500.
      ["covers the amount", BigInt(600)],
    ])(
      "asks for a smaller amount when the second read %s",
      async (_, secondRead) => {
        const { decision, readAvailable } = await decide(
          [BigInt(500), secondRead],
          refused(1207, POOL_LIQUIDITY),
        );

        expect(decision).toEqual({
          kind: "error",
          error: "poolRefusedSmaller",
          simulationFailure: POOL_LIQUIDITY,
        });
        expect(readAvailable).toHaveBeenCalledTimes(2);
      },
    );
  });

  it("asks to add the token, with no second read, when its trustline is missing (#13)", async () => {
    const { decision, readAvailable } = await decide(
      [BigInt(500)],
      refused(13, NO_TRUSTLINE),
    );

    expect(decision).toEqual({
      kind: "error",
      error: "addTrustline",
      simulationFailure: NO_TRUSTLINE,
    });
    expect(readAvailable).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "the signing guard refuses the transaction",
      null,
      "unexpected_transaction",
    ],
    ["the request fails with no contract code", null, "Network Error"],
    [
      "the pool refuses for another reason",
      1205,
      "HostError: Error(Contract, #1205)",
    ],
  ])(
    "says the pool can't process it, with no second read, when %s",
    async (_, code, message) => {
      const { decision, readAvailable } = await decide(
        [BigInt(500)],
        refused(code, message),
      );

      expect(decision).toEqual({
        kind: "error",
        error: "poolRefused",
        simulationFailure: message,
      });
      expect(readAvailable).toHaveBeenCalledTimes(1);
    },
  );
});

describe("getWithdrawRefusal", () => {
  it.each([
    [1207, "poolRefusedSmaller"],
    [13, "addTrustline"],
    [1205, "poolRefused"],
    [null, "poolRefused"],
  ])("words contract error %s as %s", (code, refusal) => {
    expect(getWithdrawRefusal(code)).toBe(refusal);
  });
});
