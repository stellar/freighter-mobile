import { poolPosition, supplyRow } from "__tests__/support/positionFixtures";
import BigNumber from "bignumber.js";
import { BlendPoolPosition } from "config/blendTypes";
import { NETWORKS } from "config/constants";
import {
  HOME_TOTAL_REASONS,
  HomeTotal,
  HomeTotalInput,
  HomeTotalPositionsPart,
  HomeTotalReason,
  HomeTotalTokensPart,
  getAccountTotalLabel,
  getHomeTotal,
  hasFailedReason,
  isLoadingReason,
  isPositionsOffered,
} from "helpers/homeTotal";

const TOKENS: HomeTotalTokensPart = {
  state: "loaded",
  isFunded: true,
  totalUsd: new BigNumber("795.10"),
  hasPrices: true,
};
const LOADING_TOKENS: HomeTotalTokensPart = { ...TOKENS, state: "loading" };
const FAILED_TOKENS: HomeTotalTokensPart = { ...TOKENS, state: "failed" };
const UNPRICED_TOKENS: HomeTotalTokensPart = {
  ...TOKENS,
  hasPrices: false,
  totalUsd: new BigNumber(0),
};

const POOL_A = poolPosition({
  poolId: "POOL_A",
  suppliedUsd: 500,
  netUsd: 480,
  supply: [supplyRow({ usdValue: 500 })],
});
const POOL_B = poolPosition({
  poolId: "POOL_B",
  suppliedUsd: 142.22,
  netUsd: 142.22,
  supply: [supplyRow({ usdValue: 142.22 })],
});
const unpriced = (pool: BlendPoolPosition): BlendPoolPosition => ({
  ...pool,
  suppliedUsd: null,
  netUsd: null,
});

const loadedPositions = (
  positions: BlendPoolPosition[],
): HomeTotalPositionsPart => ({
  state: "loaded",
  positions,
  isUpdating: false,
});
const POSITIONS = loadedPositions([POOL_A, POOL_B]);
const LOADING_POSITIONS: HomeTotalPositionsPart = {
  ...POSITIONS,
  state: "loading",
};
const FAILED_POSITIONS: HomeTotalPositionsPart = {
  ...POSITIONS,
  state: "failed",
};
const NOT_OFFERED: HomeTotalPositionsPart = {
  ...POSITIONS,
  state: "not_offered",
};

const base: HomeTotalInput = {
  hasPriceFeed: true,
  tokens: TOKENS,
  positions: POSITIONS,
  isPastWait: false,
};

const results: HomeTotal[] = [];
const run = (overrides: Partial<HomeTotalInput> = {}) => {
  const total = getHomeTotal({ ...base, ...overrides });
  results.push(total);
  return {
    look: total.look,
    totalUsd: total.totalUsd?.toFixed(2) ?? null,
    reasons: total.reasons,
  };
};

const expected = (
  look: HomeTotal["look"],
  totalUsd: string | null,
  reasons: HomeTotalReason[],
) => ({ look, totalUsd, reasons });

describe("getHomeTotal", () => {
  it("Nothing in yet", () => {
    expect(
      run({ tokens: LOADING_TOKENS, positions: LOADING_POSITIONS }),
    ).toEqual(expected("loading", null, []));
  });

  it("One in, other loading, within the wait", () => {
    expect(run({ positions: LOADING_POSITIONS })).toEqual(
      expected("loading", null, []),
    );
  });

  it("One in, other loading, past the wait", () => {
    expect(run({ positions: LOADING_POSITIONS, isPastWait: true })).toEqual(
      expected("partialLoading", "795.10", ["positions_loading"]),
    );
  });

  it("… mirror: positions in, tokens loading, past the wait", () => {
    expect(run({ tokens: LOADING_TOKENS, isPastWait: true })).toEqual(
      expected("partialLoading", "642.22", ["tokens_loading"]),
    );
  });

  it("Everything in and priced", () => {
    expect(run()).toEqual(expected("complete", "1437.32", []));
  });

  it("Refreshing (poll, pull to refresh, return to Home)", () => {
    // Parts stay loaded while a refresh runs.
    expect(run()).toEqual(expected("complete", "1437.32", []));
  });

  it("Positions failed, nothing ever loaded", () => {
    expect(run({ positions: FAILED_POSITIONS })).toEqual(
      expected("partial", "795.10", ["positions_failed"]),
    );
  });

  it("… tokens not countable", () => {
    expect(run({ positions: FAILED_POSITIONS, tokens: FAILED_TOKENS })).toEqual(
      expected("unknown", null, ["positions_failed", "tokens_failed"]),
    );
  });

  it("Positions refresh failed after a good load", () => {
    // The store keeps the positions loaded.
    expect(run()).toEqual(expected("complete", "1437.32", []));
  });

  it("Some or all positions unpriced", () => {
    expect(
      run({ positions: loadedPositions([POOL_A, unpriced(POOL_B)]) }),
    ).toEqual(expected("partial", "1295.10", ["positions_unpriced"]));
  });

  it("… a supply row unpriced, pool priced", () => {
    const poolWithUnpricedRow = {
      ...POOL_A,
      supply: [supplyRow({ usdValue: null })],
    };
    expect(
      run({ positions: loadedPositions([poolWithUnpricedRow, POOL_B]) }),
    ).toEqual(expected("partial", "1437.32", ["positions_unpriced"]));
  });

  it("… all pools unpriced", () => {
    expect(
      run({
        positions: loadedPositions([unpriced(POOL_A), unpriced(POOL_B)]),
      }),
    ).toEqual(expected("partial", "795.10", ["positions_unpriced"]));
  });

  it("Token prices failed entirely", () => {
    expect(run({ tokens: UNPRICED_TOKENS })).toEqual(
      expected("partial", "642.22", ["prices_failed"]),
    );
  });

  it("… no priced positions", () => {
    expect(
      run({
        tokens: UNPRICED_TOKENS,
        positions: loadedPositions([unpriced(POOL_A), unpriced(POOL_B)]),
      }),
    ).toEqual(
      expected("unknown", null, ["positions_unpriced", "prices_failed"]),
    );
  });

  it("Tokens failed, nothing ever loaded", () => {
    expect(run({ tokens: FAILED_TOKENS })).toEqual(
      expected("partial", "642.22", ["tokens_failed"]),
    );
  });

  it("… no positions", () => {
    expect(
      run({ tokens: FAILED_TOKENS, positions: loadedPositions([]) }),
    ).toEqual(expected("unknown", null, ["tokens_failed"]));
  });

  it("Token or price refresh failed after a good load", () => {
    // The last good tokens are kept.
    expect(run()).toEqual(expected("complete", "1437.32", []));
  });

  it("Tokens and positions both failed", () => {
    expect(run({ tokens: FAILED_TOKENS, positions: FAILED_POSITIONS })).toEqual(
      expected("unknown", null, ["positions_failed", "tokens_failed"]),
    );
  });

  it("… prices instead of tokens", () => {
    expect(
      run({ tokens: UNPRICED_TOKENS, positions: FAILED_POSITIONS }),
    ).toEqual(expected("unknown", null, ["positions_failed", "prices_failed"]));
  });

  it("Positions updating after deposit/withdraw", () => {
    expect(run({ positions: { ...POSITIONS, isUpdating: true } })).toEqual(
      expected("partialLoading", "1437.32", ["positions_updating"]),
    );
  });

  it("A token with no price at all", () => {
    // The caller leaves it out of the tokens' totalUsd.
    expect(run()).toEqual(expected("complete", "1437.32", []));
  });

  it("Horizon or Soroban outage", () => {
    // What came back is counted.
    expect(run()).toEqual(expected("complete", "1437.32", []));
  });

  it("Offline", () => {
    // No reason: the notice explains it.
    expect(run()).toEqual(expected("complete", "1437.32", []));
  });

  it("Positions turned on mid-session", () => {
    // The hook passes isPastWait once a figure showed.
    expect(run({ positions: LOADING_POSITIONS, isPastWait: true })).toEqual(
      expected("partialLoading", "795.10", ["positions_loading"]),
    );
  });

  it("Positions turned off mid-session", () => {
    expect(run({ positions: NOT_OFFERED })).toEqual(
      expected("complete", "795.10", []),
    );
  });

  it("Testnet / Futurenet / custom, no price feed", () => {
    ["loaded", "loading", "failed"].forEach((state) => {
      expect(
        run({
          hasPriceFeed: false,
          positions: {
            ...POSITIONS,
            state: state as HomeTotalPositionsPart["state"],
          },
        }),
      ).toEqual(expected("complete", "0.00", []));
    });
  });

  it("… tokens failed there", () => {
    expect(run({ hasPriceFeed: false, tokens: FAILED_TOKENS })).toEqual(
      expected("unknown", null, ["tokens_failed"]),
    );
  });

  it("… tokens loading there", () => {
    expect(run({ hasPriceFeed: false, tokens: LOADING_TOKENS })).toEqual(
      expected("loading", null, []),
    );
  });

  it("Positions not offered", () => {
    expect(run({ positions: NOT_OFFERED, isPastWait: false })).toEqual(
      expected("complete", "795.10", []),
    );
  });

  it("Account not funded", () => {
    expect(
      run({
        tokens: {
          ...TOKENS,
          isFunded: false,
          hasPrices: false,
          totalUsd: new BigNumber(0),
        },
        positions: LOADING_POSITIONS,
      }),
    ).toEqual(expected("complete", "0.00", []));
  });

  it("An account with no positions", () => {
    expect(run({ positions: loadedPositions([]) })).toEqual(
      expected("complete", "795.10", []),
    );
  });

  it("Tokens failed, positions loading, past the wait", () => {
    expect(
      run({
        tokens: FAILED_TOKENS,
        positions: LOADING_POSITIONS,
        isPastWait: true,
      }),
    ).toEqual(
      expected("partialLoading", null, ["positions_loading", "tokens_failed"]),
    );
  });

  it("Unknown total, then positions updating", () => {
    expect(
      run({
        tokens: FAILED_TOKENS,
        positions: { ...loadedPositions([]), isUpdating: true },
      }),
    ).toEqual(
      expected("partialLoading", null, ["positions_updating", "tokens_failed"]),
    );
  });

  it("Orders updating, unpriced and prices failed", () => {
    expect(
      run({
        tokens: UNPRICED_TOKENS,
        positions: {
          ...loadedPositions([unpriced(POOL_A), POOL_B]),
          isUpdating: true,
        },
      }),
    ).toEqual(
      expected("partialLoading", "142.22", [
        "positions_updating",
        "positions_unpriced",
        "prices_failed",
      ]),
    );
  });

  it("Orders updating, tokens loading and unpriced, past the wait", () => {
    expect(
      run({
        tokens: LOADING_TOKENS,
        positions: {
          ...loadedPositions([unpriced(POOL_A), POOL_B]),
          isUpdating: true,
        },
        isPastWait: true,
      }),
    ).toEqual(
      expected("partialLoading", "142.22", [
        "positions_updating",
        "tokens_loading",
        "positions_unpriced",
      ]),
    );
  });

  it("Orders positions loading and tokens failed, past the wait", () => {
    expect(
      run({
        tokens: FAILED_TOKENS,
        positions: LOADING_POSITIONS,
        isPastWait: true,
      }).reasons,
    ).toEqual(["positions_loading", "tokens_failed"]);
  });
});

describe("HOME_TOTAL_REASONS", () => {
  it("lists the seven reasons in contract order", () => {
    expect(HOME_TOTAL_REASONS).toEqual([
      "positions_loading",
      "positions_updating",
      "tokens_loading",
      "positions_failed",
      "positions_unpriced",
      "prices_failed",
      "tokens_failed",
    ]);
  });
});

describe("getHomeTotal across every case", () => {
  it("keeps each reasons list in HOME_TOTAL_REASONS order", () => {
    expect(results.length).toBeGreaterThan(0);
    results.forEach(({ reasons }) => {
      const indexes = reasons.map((reason) =>
        HOME_TOTAL_REASONS.indexOf(reason),
      );
      expect(indexes.every((index) => index >= 0)).toBe(true);
      expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
    });
  });

  it("never mutes a figure without a cue", () => {
    results.forEach(({ look, reasons }) => {
      if (look === "partial" || look === "unknown") {
        expect(reasons.some((reason) => !isLoadingReason(reason))).toBe(true);
      }
      if (look === "partialLoading") {
        expect(reasons.some(isLoadingReason)).toBe(true);
      }
      if (look === "loading") {
        expect(reasons).toEqual([]);
      }
    });
  });
});

describe("getAccountTotalLabel", () => {
  it("shows a complete total plainly", () => {
    expect(
      getAccountTotalLabel({
        look: "complete",
        totalUsd: new BigNumber("1437.32"),
        reasons: [],
      }),
    ).toBe("$1,437.32");
  });

  it("shows a partial total plainly", () => {
    expect(
      getAccountTotalLabel({
        look: "partial",
        totalUsd: new BigNumber("795.10"),
        reasons: ["positions_failed"],
      }),
    ).toBe("$795.10");
  });

  it("shows -- for an unknown total", () => {
    expect(
      getAccountTotalLabel({
        look: "unknown",
        totalUsd: null,
        reasons: ["tokens_failed"],
      }),
    ).toBe("--");
  });

  it("shows a known zero", () => {
    expect(
      getAccountTotalLabel({
        look: "complete",
        totalUsd: new BigNumber(0),
        reasons: [],
      }),
    ).toBe("$0.00");
  });
});

describe("isPositionsOffered", () => {
  it("offers positions on mainnet with the flag on", () => {
    expect(
      isPositionsOffered({
        network: NETWORKS.PUBLIC,
        isInitialized: true,
        positionsEnabled: true,
      }),
    ).toBe(true);
  });

  it("offers positions on mainnet while the flags are still loading", () => {
    expect(
      isPositionsOffered({
        network: NETWORKS.PUBLIC,
        isInitialized: false,
        positionsEnabled: false,
      }),
    ).toBe(true);
  });

  it("does not offer positions once the flags turn them off", () => {
    expect(
      isPositionsOffered({
        network: NETWORKS.PUBLIC,
        isInitialized: true,
        positionsEnabled: false,
      }),
    ).toBe(false);
  });

  it("does not offer positions without a price feed, even where Earn runs", () => {
    expect(
      isPositionsOffered({
        network: NETWORKS.TESTNET,
        isInitialized: true,
        positionsEnabled: true,
      }),
    ).toBe(false);
  });
});

describe("hasFailedReason", () => {
  const withReasons = (reasons: HomeTotalReason[]): HomeTotal => ({
    look: "partial",
    totalUsd: new BigNumber(1),
    reasons,
  });

  it.each<HomeTotalReason>([
    "tokens_failed",
    "positions_failed",
    "prices_failed",
  ])("is true for %s", (reason) => {
    expect(hasFailedReason(withReasons([reason]))).toBe(true);
  });

  it.each<HomeTotalReason>([
    "positions_loading",
    "positions_updating",
    "tokens_loading",
    "positions_unpriced",
  ])("is false for %s alone", (reason) => {
    expect(hasFailedReason(withReasons([reason]))).toBe(false);
  });
});
