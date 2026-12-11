import {
  BlendReserveData,
  fromRawAmount,
  getReserveLiquidity,
  getWithdrawableRaw,
  getWithdrawState,
  isPoolRestricted,
  parseReserveRetval,
  toRawAmount,
} from "helpers/blendLiquidity";

const entry = (key: string, val: unknown) => ({ key: { symbol: key }, val });
const i128 = (value: string) => ({ i128: value });

const dataEntries = (overrides: Record<string, unknown> = {}) => {
  const fields: Record<string, unknown> = {
    b_rate: i128("1100000000000"),
    b_supply: i128("1000000000"),
    backstop_credit: i128("0"),
    d_rate: i128("1050000000000"),
    d_supply: i128("500000000"),
    ir_mod: i128("1000000"),
    last_time: { u64: "1765000000" },
    ...overrides,
  };
  return Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => entry(key, value));
};

const reserveRetval = (overrides: Record<string, unknown> = {}) => ({
  map: [
    entry("asset", { address: "CDLZ" }),
    entry("config", { map: [] }),
    entry("data", { map: dataEntries(overrides) }),
    entry("scalar", i128("10000000")),
  ],
});

const reserve = (overrides: Partial<BlendReserveData> = {}) => ({
  bRate: BigInt("1100000000000"),
  bSupply: BigInt("1000000000"),
  dRate: BigInt("1050000000000"),
  dSupply: BigInt("500000000"),
  ...overrides,
});

describe("parseReserveRetval", () => {
  it("parses the reserve's data fields", () => {
    expect(parseReserveRetval(reserveRetval())).toEqual(reserve());
  });

  it("does not depend on key order", () => {
    const retval = reserveRetval();
    retval.map.reverse();
    (retval.map.find((e) => e.key.symbol === "data")!.val as any).map.reverse();
    expect(parseReserveRetval(retval)).toEqual(reserve());
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "x"],
    ["an empty object", {}],
    ["a map with no data", { map: [] }],
    ["d_rate missing", reserveRetval({ d_rate: undefined })],
    ["b_supply as a number", reserveRetval({ b_supply: { i128: 5 } })],
    ["b_supply as u128", reserveRetval({ b_supply: { u128: "5" } })],
    ["b_supply negative", reserveRetval({ b_supply: i128("-5") })],
    ["b_supply fractional", reserveRetval({ b_supply: i128("5.0") })],
    ["b_supply not numeric", reserveRetval({ b_supply: i128("abc") })],
  ])("gives null for %s", (_name, retval) => {
    expect(parseReserveRetval(retval)).toBeNull();
  });
});

describe("getReserveLiquidity", () => {
  // Today's formula, unchanged: what a withdrawal in this ledger could take.
  describe("what the pool can pay", () => {
    it("subtracts the utilization term and slack from what suppliers own", () => {
      expect(getReserveLiquidity(reserve()).payableRaw).toBe(BigInt(574999945));
    });

    it("leaves no slack when nothing is owed", () => {
      expect(
        getReserveLiquidity(reserve({ dSupply: BigInt(0) })).payableRaw,
      ).toBe(BigInt(1100000000));
    });

    it("floors what suppliers own", () => {
      expect(
        getReserveLiquidity(
          reserve({
            bSupply: BigInt(3),
            bRate: BigInt("1333333333333"),
            dSupply: BigInt(0),
          }),
        ).payableRaw,
      ).toBe(BigInt(3));
    });

    it("rounds what is owed and the utilization term up", () => {
      expect(
        getReserveLiquidity({
          bSupply: BigInt(1000),
          bRate: BigInt("1000000000000"),
          dSupply: BigInt(1),
          dRate: BigInt("1000000000001"),
        }).payableRaw,
      ).toBe(BigInt(995));
    });

    it("never goes negative", () => {
      expect(
        getReserveLiquidity({
          bSupply: BigInt(10),
          bRate: BigInt("1000000000000"),
          dSupply: BigInt(10),
          dRate: BigInt("1000000000000"),
        }).payableRaw,
      ).toBe(BigInt(0));
    });
  });

  // Interest lowers what the pool can pay every ledger, so the app offers a
  // margin of what is owed less.
  describe("what the app offers", () => {
    it("is all of what suppliers own when nothing is owed", () => {
      expect(getReserveLiquidity(reserve({ dSupply: BigInt(0) }))).toEqual({
        availableRaw: BigInt(1100000000),
        payableRaw: BigInt(1100000000),
      });
    });

    it("is what the pool can pay less 10 ppm of what is owed", () => {
      // 525,000,000 owed: 5,250 less.
      expect(getReserveLiquidity(reserve())).toEqual({
        availableRaw: BigInt(574994695),
        payableRaw: BigInt(574999945),
      });
    });

    it("rounds the margin up", () => {
      // 100,001 owed: 2 less.
      expect(
        getReserveLiquidity({
          bSupply: BigInt(1000000),
          bRate: BigInt("1000000000000"),
          dSupply: BigInt(100001),
          dRate: BigInt("1000000000000"),
        }),
      ).toEqual({ availableRaw: BigInt(899994), payableRaw: BigInt(899996) });
    });

    // Fixed v2.1 USDC on 2026-12-08 (spec 3): 112,857 supplied, 91,102
    // borrowed, about 21,755 available.
    it("offers 0.91102 USDC less on Fixed v2.1's USDC", () => {
      expect(
        getReserveLiquidity({
          bSupply: BigInt("1128570000000"),
          bRate: BigInt("1000000000000"),
          dSupply: BigInt("911020000000"),
          dRate: BigInt("1000000000000"),
        }),
      ).toEqual({
        availableRaw: BigInt("217540798695"),
        payableRaw: BigInt("217549908895"),
      });
    });

    it("is 0 when the margin is more than the pool can pay", () => {
      // 46 payable, and 10,000,000 owed: 100 less.
      expect(
        getReserveLiquidity({
          bSupply: BigInt(10000050),
          bRate: BigInt("1000000000000"),
          dSupply: BigInt(10000000),
          dRate: BigInt("1000000000000"),
        }),
      ).toEqual({ availableRaw: BigInt(0), payableRaw: BigInt(46) });
    });
  });
});

describe("getWithdrawState", () => {
  const total = BigInt(500);

  it.each([
    [null, "normal"],
    [undefined, "normal"],
    [BigInt(500), "normal"],
    [BigInt(600), "normal"],
    [BigInt(499), "limited"],
    [BigInt(1), "limited"],
    [BigInt(0), "unavailable"],
  ])("with %s available is %s", (available, state) => {
    expect(getWithdrawState(total, available)).toBe(state);
  });
});

describe("getWithdrawableRaw", () => {
  it.each([
    [null, 500],
    [280, 280],
    [900, 500],
  ])("with %s available is %s", (available, expected) => {
    expect(
      getWithdrawableRaw(
        BigInt(500),
        available === null ? null : BigInt(available),
      ),
    ).toBe(BigInt(expected));
  });
});

describe("isPoolRestricted", () => {
  it("is false for a limited token in a live pool", () => {
    expect(isPoolRestricted(false, ["limited"])).toBe(false);
  });

  it("is false for a frozen pool whose tokens are all normal", () => {
    expect(isPoolRestricted(true, ["normal"])).toBe(false);
  });

  it("is true for a frozen pool with a limited token", () => {
    expect(isPoolRestricted(true, ["limited"])).toBe(true);
  });

  it("is true for a frozen pool with an unavailable token", () => {
    expect(isPoolRestricted(true, ["normal", "unavailable"])).toBe(true);
  });
});

describe("toRawAmount / fromRawAmount", () => {
  it.each([
    ["280.1234567", 7, "2801234567"],
    ["0.000000000000000001", 18, "1"],
    ["123456789.123456789123456789", 18, "123456789123456789123456789"],
  ])("round-trips %s at %s decimals", (amount, decimals, raw) => {
    expect(toRawAmount(amount, decimals)).toBe(BigInt(raw));
    expect(fromRawAmount(BigInt(raw), decimals)).toBe(amount);
  });

  it("rounds down", () => {
    expect(toRawAmount("1.5", 0)).toBe(BigInt(1));
  });

  // The positions endpoint's `total_tokens` isn't checked, and BigInt throws
  // on anything but a whole number.
  it("gives 0 for an amount that isn't a finite number", () => {
    expect(toRawAmount("NaN", 7)).toBe(BigInt(0));
    expect(toRawAmount("not a number", 7)).toBe(BigInt(0));
    expect(toRawAmount("Infinity", 7)).toBe(BigInt(0));
  });

  it("writes a whole number with no decimals or exponent", () => {
    expect(fromRawAmount(BigInt(5), 0)).toBe("5");
    expect(fromRawAmount(BigInt("100000000000000000000000"), 0)).toBe(
      "100000000000000000000000",
    );
  });
});
