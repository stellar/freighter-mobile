import BigNumber from "bignumber.js";
import {
  NotEnoughVariant,
  UNKNOWN_RESOURCE_FEE_FLOOR_XLM,
  formatAccountUsd,
  formatCompactUsd,
  formatRate,
  getBuiltXlmFeeShortfall,
  getEarnCtaState,
  getNotEnoughVariant,
  getDepositDecimals,
  getPercentageAmount,
  getCatalogTokenCode,
  getSpendableXlm,
  getXlmFeeShortfall,
  hasDepositableBalance,
  hasSwappableBalance,
  isInsufficientBalanceFailure,
  isOnrampableAsset,
  needsXlmForFee,
  projectEarnings,
  getPoolDisplayName,
  setFieldTokenAmount,
} from "components/screens/EarnScreen/helpers";
import { NETWORKS } from "config/constants";
import { logger } from "config/logger";
import { formatFiatOrUnknown } from "helpers/formatAmount";
import * as ReactNativeLocalize from "react-native-localize";

describe("getEarnCtaState", () => {
  it("reports insufficient before anything else when there is nothing to spend", () => {
    expect(
      getEarnCtaState({
        availableBalanceIsZero: true,
        amountIsZero: true,
        isAmountTooHigh: false,
      }),
    ).toEqual({ disabled: true, labelKey: "insufficient" });
  });

  it("asks for an amount once a balance exists", () => {
    expect(
      getEarnCtaState({
        availableBalanceIsZero: false,
        amountIsZero: true,
        isAmountTooHigh: false,
      }),
    ).toEqual({ disabled: true, labelKey: "enter" });
  });

  it("reports insufficient for an over-large amount", () => {
    expect(
      getEarnCtaState({
        availableBalanceIsZero: false,
        amountIsZero: false,
        isAmountTooHigh: true,
      }),
    ).toEqual({ disabled: true, labelKey: "insufficient" });
  });

  it("enables review for a valid amount", () => {
    expect(
      getEarnCtaState({
        availableBalanceIsZero: false,
        amountIsZero: false,
        isAmountTooHigh: false,
      }),
    ).toEqual({ disabled: false, labelKey: "review" });
  });

  it("prefers the enter-amount prompt when a zero amount is also flagged too high", () => {
    // The only case that can distinguish guard order: amountIsZero and
    // isAmountTooHigh are the one pair that yield different labels, so this
    // is the sole test that proves which guard actually wins.
    expect(
      getEarnCtaState({
        availableBalanceIsZero: false,
        amountIsZero: true,
        isAmountTooHigh: true,
      }),
    ).toEqual({ disabled: true, labelKey: "enter" });
  });
});

describe("needsXlmForFee", () => {
  it("is true when spendable XLM is below the fee", () => {
    expect(needsXlmForFee({ spendableXlm: "0.01", fee: "0.06" })).toBe(true);
  });

  it("is false when spendable XLM covers the fee exactly", () => {
    expect(needsXlmForFee({ spendableXlm: "0.06", fee: "0.06" })).toBe(false);
  });
});

describe("getXlmFeeShortfall", () => {
  it("is zero when the deposit leaves more than the resource fee", () => {
    expect(
      getXlmFeeShortfall({
        spendableXlm: "100",
        amount: "50",
        resourceFee: "0.0546395",
      }),
    ).toBe("0");
  });

  it("reports the shortfall when the whole spendable balance is deposited", () => {
    // The full balance is depositable — nothing is held back — so the entire
    // resource fee is missing.
    expect(
      getXlmFeeShortfall({
        spendableXlm: "100",
        amount: "100",
        resourceFee: "0.0546395",
      }),
    ).toBe("0.0546395");
  });

  it("reports only the part of the fee that is not covered", () => {
    expect(
      getXlmFeeShortfall({
        spendableXlm: "100",
        amount: "99.99",
        resourceFee: "0.0546395",
      }),
    ).toBe("0.0446395");
  });

  it("is zero when the remainder exactly covers the fee", () => {
    expect(
      getXlmFeeShortfall({
        spendableXlm: "100",
        amount: "99.9453605",
        resourceFee: "0.0546395",
      }),
    ).toBe("0");
  });

  it("does not lose precision on a large balance", () => {
    expect(
      getXlmFeeShortfall({
        spendableXlm: "1691.6912345",
        amount: "1691.6912345",
        resourceFee: "0.0546395",
      }),
    ).toBe("0.0546395");
  });
});

describe("UNKNOWN_RESOURCE_FEE_FLOOR_XLM", () => {
  it("sits comfortably above the measured Blend submit resource fee", () => {
    // Measured at ~546,395 stroops (0.0546 XLM) against the live mainnet
    // pool. The floor must exceed that to actually catch an unreported fee.
    expect(Number(UNKNOWN_RESOURCE_FEE_FLOOR_XLM)).toBeGreaterThan(0.0546);
  });
});

describe("getSpendableXlm", () => {
  const xlm = (total: string) =>
    ({
      token: { type: "native", code: "XLM" },
      total: new BigNumber(total),
      available: new BigNumber(total),
    }) as never;

  it("leaves out the reserve and the inclusion fee", () => {
    // 10 XLM, 1 subentry: 1.5 XLM reserved, 0.00001 for the fee.
    expect(
      getSpendableXlm({
        xlmBalance: xlm("10"),
        subentryCount: 1,
        fee: "0.00001",
      }).toFixed(),
    ).toBe("8.49999");
  });

  it("is 0 without an XLM balance", () => {
    expect(
      getSpendableXlm({
        xlmBalance: undefined,
        subentryCount: 1,
        fee: "0.00001",
      }).toFixed(),
    ).toBe("0");
  });
});

describe("getBuiltXlmFeeShortfall", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("checks the spendable XLM against the measured resource fee", () => {
    expect(
      getBuiltXlmFeeShortfall({
        spendableXlm: "0.05",
        amount: "0",
        resourceFeeXlm: "0.0546",
        logSource: "Test",
      }),
    ).toBe("0.0046");
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("falls back to the floor for an unreported fee, and logs it", () => {
    expect(
      getBuiltXlmFeeShortfall({
        spendableXlm: "0.08",
        amount: "0",
        resourceFeeXlm: null,
        logSource: "Test",
      }),
    ).toBe("0.02");
    expect(logger.warn).toHaveBeenCalledWith(
      "Test",
      expect.stringContaining("sorobanResourceFeeXlm is null"),
    );
  });
});

describe("isInsufficientBalanceFailure", () => {
  it("matches the asset contract's BalanceError", () => {
    expect(
      isInsufficientBalanceFailure(
        "host invocation failed: HostError: Error(Contract, #10)",
      ),
    ).toBe(true);
  });

  it("matches a classic insufficient-balance result code", () => {
    expect(isInsufficientBalanceFailure("tx_insufficient_balance")).toBe(true);
    expect(isInsufficientBalanceFailure("txINSUFFICIENT_BALANCE")).toBe(true);
  });

  it("leaves the pool's own rejections alone", () => {
    // Supply cap, frozen pool, stale oracle — these must keep surfacing their
    // own message rather than being retold as a fee problem.
    expect(
      isInsufficientBalanceFailure("HostError: Error(Contract, #1206)"),
    ).toBe(false);
    expect(isInsufficientBalanceFailure("pool is frozen")).toBe(false);
  });
});

describe("getDepositDecimals", () => {
  it("uses 7 for native XLM and classic assets, whatever the catalog says", () => {
    expect(
      getDepositDecimals({
        token: { type: "native", code: "XLM" },
        total: new BigNumber(1),
      } as never),
    ).toBe(7);
    expect(
      getDepositDecimals({
        token: {
          type: "credit_alphanum4",
          code: "USDC",
          issuer: { key: "GISSUER" },
        },
        total: new BigNumber(1),
      } as never),
    ).toBe(7);
  });

  it("uses a Soroban token's own decimals", () => {
    expect(
      getDepositDecimals({
        contractId: "CTOKEN",
        decimals: 6,
        total: new BigNumber(1),
      } as never),
    ).toBe(6);
  });

  it("refuses to guess without a balance or with unusable decimals", () => {
    expect(getDepositDecimals(undefined)).toBeNull();
    expect(
      getDepositDecimals({
        contractId: "CTOKEN",
        decimals: Number.NaN,
        total: new BigNumber(1),
      } as never),
    ).toBeNull();
    expect(
      getDepositDecimals({
        contractId: "CTOKEN",
        decimals: -1,
        total: new BigNumber(1),
      } as never),
    ).toBeNull();
    expect(
      getDepositDecimals({
        contractId: "CTOKEN",
        decimals: 6.5,
        total: new BigNumber(1),
      } as never),
    ).toBeNull();
  });
});

describe("getPercentageAmount", () => {
  // Classic assets carry 7 decimals and Stellar rejects any more, so a
  // quarter of a 7-decimal balance has to be cut back to 7.
  it("never returns more decimals than asked for", () => {
    expect(
      getPercentageAmount({
        maxAmount: "9.4999801",
        pct: 25,
        decimals: 7,
      }),
    ).toBe("2.374995");
    expect(
      getPercentageAmount({
        maxAmount: "9.4999801",
        pct: 50,
        decimals: 7,
      }),
    ).toBe("4.74999");
  });

  it("treats the input as whole percents, not a multiplier", () => {
    expect(
      getPercentageAmount({
        maxAmount: "100",
        pct: 25,
        decimals: 7,
      }),
    ).toBe("25");
  });

  it("rounds down so Max never exceeds the spendable amount", () => {
    expect(
      getPercentageAmount({
        maxAmount: "10.9999999999",
        pct: 100,
        decimals: 2,
      }),
    ).toBe("10.99");
  });
});

describe("setFieldTokenAmount", () => {
  const field = (showFiatAmount: boolean) => ({
    showFiatAmount,
    updateFiatDisplay: jest.fn(),
    setTokenAmount: jest.fn(),
  });

  it("puts the amount in the field", () => {
    const converter = field(false);

    setFieldTokenAmount({
      converter,
      amount: "280",
      tokenPrice: new BigNumber("0.5"),
    });

    expect(converter.setTokenAmount).toHaveBeenCalledWith("280");
    expect(converter.updateFiatDisplay).not.toHaveBeenCalled();
  });

  it("keeps the fiat line in step in fiat mode", () => {
    const converter = field(true);

    setFieldTokenAmount({
      converter,
      amount: "280",
      tokenPrice: new BigNumber("0.5"),
    });

    expect(converter.updateFiatDisplay).toHaveBeenCalledWith("140.00");
    expect(converter.setTokenAmount).toHaveBeenCalledWith("280");
  });

  it("leaves the fiat line alone without a price", () => {
    const converter = field(true);

    setFieldTokenAmount({ converter, amount: "280", tokenPrice: undefined });

    expect(converter.updateFiatDisplay).not.toHaveBeenCalled();
    expect(converter.setTokenAmount).toHaveBeenCalledWith("280");
  });
});

describe("projectEarnings", () => {
  it("uses simple interest and derives monthly as a twelfth of yearly", () => {
    expect(projectEarnings({ depositUsd: "1200", apy: 0.1 })).toEqual({
      yearly: "120.00",
      monthly: "10.00",
    });
  });

  it("returns nulls when the rate is unavailable", () => {
    expect(projectEarnings({ depositUsd: "1200", apy: null })).toEqual({
      yearly: null,
      monthly: null,
    });
  });

  it("returns nulls when the asset is unpriced", () => {
    expect(projectEarnings({ depositUsd: null, apy: 0.1 })).toEqual({
      yearly: null,
      monthly: null,
    });
  });

  it("renders an unknown projection as --", () => {
    expect(formatFiatOrUnknown(null)).toBe("--");
    expect(formatFiatOrUnknown("120.00")).toBe("$120.00");
  });
});

// Positions' balances, deposits and gains: truncated to the cent, as the
// extension's `formatAccountUsd`, so both apps show the same figure.
describe("formatAccountUsd", () => {
  it("truncates to the cent rather than rounding", () => {
    expect(formatAccountUsd(1.239)).toBe("$1.23");
    expect(formatAccountUsd(0.019)).toBe("$0.01");
    expect(formatAccountUsd("2.999")).toBe("$2.99");
    expect(formatAccountUsd(new BigNumber("1.485"))).toBe("$1.48");
  });

  it("keeps exact cents, which float math would floor", () => {
    expect(formatAccountUsd(1.15)).toBe("$1.15");
    expect(formatAccountUsd(0.29)).toBe("$0.29");
  });

  it("never goes compact for an account's money", () => {
    expect(formatAccountUsd(1500)).toBe("$1,500.00");
  });

  it("distinguishes unavailable from zero", () => {
    expect(formatAccountUsd(null)).toBe("--");
    expect(formatAccountUsd(0)).toBe("$0.00");
  });
});

describe("formatCompactUsd", () => {
  it("compacts pool-scale figures", () => {
    expect(formatCompactUsd(50050000)).toBe("$50.05M");
    expect(formatCompactUsd(2500)).toBe("$2.50K");
    expect(formatCompactUsd(1.5e9)).toBe("$1.50B");
  });

  it("distinguishes unavailable from zero", () => {
    expect(formatCompactUsd(null)).toBe("--");
    expect(formatCompactUsd(0)).toBe("$0.00");
  });
});

describe("formatRate", () => {
  it("renders a decimal fraction as a percentage", () => {
    expect(formatRate(0.1694)).toBe("16.94%");
  });

  it("distinguishes unavailable from zero", () => {
    expect(formatRate(null)).toBe("--");
    expect(formatRate(0)).toBe("0.00%");
  });
});

// Review and the pool sheet sit next to amounts the app formats for the
// device's locale, so these follow it too.
describe("Earn figures on a Portuguese (pt-BR) device", () => {
  beforeEach(() => {
    jest.spyOn(ReactNativeLocalize, "getNumberFormatSettings").mockReturnValue({
      decimalSeparator: ",",
      groupingSeparator: ".",
    } as ReactNativeLocalize.NumberFormatSettings);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("uses the device's separators", () => {
    expect(formatRate(0.1694)).toBe("16,94%");
    expect(formatCompactUsd(50050000)).toBe("$50,05M");
    expect(formatCompactUsd(0)).toBe("$0,00");
    expect(formatFiatOrUnknown("1234.5")).toBe("$1.234,50");
  });

  it("still renders unknown values as --", () => {
    expect(formatRate(null)).toBe("--");
    expect(formatCompactUsd(null)).toBe("--");
    expect(formatFiatOrUnknown(null)).toBe("--");
  });
});

describe("isOnrampableAsset", () => {
  const mainnet = { network: NETWORKS.PUBLIC } as never;
  const testnet = { network: NETWORKS.TESTNET } as never;

  it("allows only Coinbase-listed assets", () => {
    expect(isOnrampableAsset("XLM", mainnet, true)).toBe(true);
    expect(isOnrampableAsset("USDC", mainnet, true)).toBe(true);
    // EURC is not Coinbase-listed; offering Buy would open a dead-end page.
    expect(isOnrampableAsset("EURC", mainnet, true)).toBe(false);
  });

  it("is mainnet-only, since testnet assets are worthless", () => {
    expect(isOnrampableAsset("XLM", testnet, true)).toBe(false);
  });

  it("is never offered while the onramp flag is off", () => {
    // Add Funds hides Coinbase then, so Buy would lead nowhere.
    expect(isOnrampableAsset("XLM", mainnet, false)).toBe(false);
    expect(isOnrampableAsset("USDC", mainnet, false)).toBe(false);
  });
});

describe("getCatalogTokenCode", () => {
  const code = (
    overrides: Partial<Parameters<typeof getCatalogTokenCode>[0]>,
  ) =>
    getCatalogTokenCode({
      assetId: "CABCDEF",
      symbol: null,
      canonicalCode: undefined,
      isNative: false,
      ...overrides,
    });

  it("falls back through the symbol, the held code, the canonical's code, XLM, then the contract", () => {
    expect(
      code({ symbol: "USDC", heldCode: "USDX", canonicalCode: "USDY" }),
    ).toBe("USDC");
    expect(code({ heldCode: "USDX", canonicalCode: "USDY" })).toBe("USDX");
    expect(code({ canonicalCode: "USDY" })).toBe("USDY");
    expect(code({ isNative: true })).toBe("XLM");
    expect(code({})).toBe("CABC…");
  });
});

// One rule for "the wallet has some of this token to deposit": the picker's
// held section and a position's Deposit both use it, as in the extension.
describe("hasDepositableBalance", () => {
  const native = (total: string, minimumBalance: string) =>
    ({
      total: new BigNumber(total),
      minimumBalance: new BigNumber(minimumBalance),
      token: { type: "native", code: "XLM" },
    }) as never;
  const classic = (total: string, available: string) =>
    ({
      total: new BigNumber(total),
      available: new BigNumber(available),
      token: { code: "USDC", issuer: { key: "GISSUER" } },
    }) as never;
  const check = (balance?: never) =>
    hasDepositableBalance({
      balance,
      subentryCount: 0,
      transactionFee: "0.00001",
    });

  it("counts XLM only above its minimum balance and the fee", () => {
    expect(check(native("1.00001", "1"))).toBe(false);
    expect(check(native("1.5", "1"))).toBe(true);
  });

  it("counts any other token by its whole balance, as the extension's picker does", () => {
    // All of it locked in open sell offers still counts.
    expect(check(classic("25", "0"))).toBe(true);
    expect(check(classic("0", "0"))).toBe(false);
  });

  it("counts nothing without a balance", () => {
    expect(check(undefined)).toBe(false);
  });
});

describe("hasSwappableBalance", () => {
  const classic = (
    code: string,
    issuer: string,
    total: string,
    available?: string,
  ) =>
    ({
      total: new BigNumber(total),
      ...(available === undefined
        ? {}
        : { available: new BigNumber(available) }),
      token: { code, issuer: { key: issuer } },
    }) as never;

  // Real NativeToken always carries `type: "native"` (config/types.ts) — the
  // native() mock includes it so this fixture matches production shape, per
  // the type-based discriminant used by hasSwappableBalance (see helper file
  // for why a code-based check is unsafe). `minimumBalance` is the
  // server-derived reserve; without it the reserve falls back to
  // (2 + subentryCount) × 0.5 = 1 XLM here.
  const native = (total: string, minimumBalance?: string) =>
    ({
      total: new BigNumber(total),
      ...(minimumBalance === undefined
        ? {}
        : { minimumBalance: new BigNumber(minimumBalance) }),
      token: { type: "native", code: "XLM" },
    }) as never;

  // Pays the swap's 0.00001 XLM fee and leaves nothing above the reserve.
  const feeOnlyXlm = native("1.00001", "1");

  const check = (
    balances: Record<string, never>,
    {
      targetIdentifier = "USDC:GISSUER",
      requiresTrustline = false,
    }: { targetIdentifier?: string; requiresTrustline?: boolean } = {},
  ) =>
    hasSwappableBalance({
      balances,
      targetIdentifier,
      subentryCount: 0,
      transactionFee: "0.00001",
      requiresTrustline,
    });

  it("counts native XLM, the most common swap source", () => {
    expect(check({ XLM: native("10") })).toBe(true);
    expect(check({ XLM: native("10") }, { requiresTrustline: true })).toBe(
      true,
    );
  });

  // Every other `true` case in this file goes through the native() fixture,
  // so a held classic asset never actually exercised the `true` branch of
  // the "is this a classic token" check — a regression that inverted the
  // `issuer in balance.token` guard would have passed the whole suite.
  it("counts a held classic asset other than the target as swappable", () => {
    expect(
      check({
        XLM: feeOnlyXlm,
        "AQUA:GISSUER2": classic("AQUA", "GISSUER2", "100"),
      }),
    ).toBe(true);
  });

  // Whatever is swapped, the swap's fee is paid in XLM.
  it("can't swap another token without the XLM to pay the fee", () => {
    const aqua = classic("AQUA", "GISSUER2", "100");
    expect(check({ "AQUA:GISSUER2": aqua })).toBe(false);
    expect(check({ XLM: native("1", "1"), "AQUA:GISSUER2": aqua })).toBe(false);
  });

  // XLM held only as its reserve can't pay for a swap into more XLM.
  it("can't swap into XLM when the account's XLM is all reserve", () => {
    expect(
      check(
        {
          XLM: native("1", "1"),
          "USDC:GISSUER": classic("USDC", "GISSUER", "50"),
        },
        { targetIdentifier: "XLM" },
      ),
    ).toBe(false);
  });

  it("excludes the target asset itself so dust does not look swappable", () => {
    expect(
      check({
        XLM: feeOnlyXlm,
        "USDC:GISSUER": classic("USDC", "GISSUER", "0.001"),
      }),
    ).toBe(false);
  });

  it("excludes zero balances", () => {
    expect(check({ XLM: native("0") })).toBe(false);
  });

  it("leaves out the XLM the account must keep as its minimum balance", () => {
    expect(check({ XLM: native("1", "1") })).toBe(false);
    expect(check({ XLM: native("1.2", "1") })).toBe(true);
  });

  it("needs XLM headroom for the trustline a new token opens", () => {
    // 0.39999 XLM spendable: enough to swap, not to open a trustline too.
    expect(check({ XLM: native("1.4", "1") })).toBe(true);
    expect(
      check({ XLM: native("1.4", "1") }, { requiresTrustline: true }),
    ).toBe(false);
    expect(
      check({ XLM: native("1.6", "1") }, { requiresTrustline: true }),
    ).toBe(true);
  });

  it("can't swap another token into one that needs a trustline without that XLM", () => {
    const balances = {
      XLM: native("1.2", "1"),
      "AQUA:GISSUER2": classic("AQUA", "GISSUER2", "100"),
    };
    expect(check(balances)).toBe(true);
    expect(check(balances, { requiresTrustline: true })).toBe(false);
  });

  it("counts a classic asset's available amount, not its total", () => {
    expect(
      check({
        XLM: feeOnlyXlm,
        "AQUA:GISSUER2": classic("AQUA", "GISSUER2", "100", "0"),
      }),
    ).toBe(false);
  });

  it("excludes Soroban-only tokens, which Swap cannot path-payment", () => {
    const soroban = {
      total: new BigNumber("5"),
      contractId: "CABC",
      token: { code: "ABC", issuer: { key: "CABC" } },
    } as never;
    expect(check({ XLM: feeOnlyXlm, "ABC:CABC": soroban })).toBe(false);
  });
});

describe("getNotEnoughVariant", () => {
  it("offers buy and swap when both are possible", () => {
    expect(getNotEnoughVariant({ isOnrampable: true, isSwappable: true })).toBe(
      NotEnoughVariant.BUY_SWAP_OR_TRANSFER,
    );
  });

  it("offers buy alone", () => {
    expect(
      getNotEnoughVariant({ isOnrampable: true, isSwappable: false }),
    ).toBe(NotEnoughVariant.BUY_OR_TRANSFER);
  });

  it("offers swap alone", () => {
    expect(
      getNotEnoughVariant({ isOnrampable: false, isSwappable: true }),
    ).toBe(NotEnoughVariant.SWAP_OR_TRANSFER);
  });

  it("falls back to transfer, which always works", () => {
    // Reachable once nothing is spendable, e.g. XLM at its minimum balance,
    // on an asset the onramp can't sell. A sheet with no actions would be
    // worse.
    expect(
      getNotEnoughVariant({ isOnrampable: false, isSwappable: false }),
    ).toBe(NotEnoughVariant.TRANSFER_ONLY);
  });
});

describe("getPoolDisplayName", () => {
  const t = ((key: string, options?: { name?: string }) =>
    key === "earnPoolDetails.poolName"
      ? `${options?.name} Pool`
      : key) as never;

  it("adds Pool to the on-chain name", () => {
    expect(getPoolDisplayName("Fixed v2.1", t)).toBe("Fixed v2.1 Pool");
    expect(getPoolDisplayName(" Testnet v2.1 ", t)).toBe("Testnet v2.1 Pool");
  });

  it("leaves a name that already ends in the word pool as it is", () => {
    expect(getPoolDisplayName("YieldBlox Pool", t)).toBe("YieldBlox Pool");
    expect(getPoolDisplayName("Fixed pool", t)).toBe("Fixed pool");
    expect(getPoolDisplayName("Liverpool", t)).toBe("Liverpool Pool");
  });
});
