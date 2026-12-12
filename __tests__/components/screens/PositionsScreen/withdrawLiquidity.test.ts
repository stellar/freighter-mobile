import { liquidityRead } from "__tests__/support/positionFixtures";
import {
  getRowRawAmounts,
  readWithdrawAvailable,
} from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { NETWORKS } from "config/constants";
import { DevWithdrawLiquidityMode } from "config/devWithdrawLiquidity";
import { getReserveLiquidity } from "helpers/blendLiquidity";
import { readBlendReserve } from "services/blend";

jest.mock("services/blend", () => ({ readBlendReserve: jest.fn() }));

const mockMode = jest.fn<DevWithdrawLiquidityMode, []>();
jest.mock("config/devWithdrawLiquidity", () => ({
  getDevWithdrawLiquidityMode: () => mockMode(),
}));

const mockRead = readBlendReserve as jest.Mock;

const params = {
  poolId: "CPOOL",
  assetId: "CASSET",
  publicKey: "GABC",
  network: NETWORKS.PUBLIC,
  totalRaw: BigInt(500),
};

describe("readWithdrawAvailable", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMode.mockReturnValue("off");
  });

  it("returns what the pool can pay out of the reserve and what the app offers", async () => {
    const reserve = {
      bRate: BigInt("1100000000000"),
      bSupply: BigInt("1000000000"),
      dRate: BigInt("1050000000000"),
      dSupply: BigInt("500000000"),
    };
    mockRead.mockResolvedValue(reserve);

    // 525,000,000 owed: the app offers 5,250 less than the pool can pay.
    await expect(readWithdrawAvailable(params)).resolves.toEqual({
      availableRaw: BigInt(574994695),
      payableRaw: BigInt(574999945),
    });
    expect(mockRead).toHaveBeenCalledWith({
      poolId: "CPOOL",
      assetId: "CASSET",
      publicKey: "GABC",
      network: NETWORKS.PUBLIC,
    });
  });

  it("returns null when the reserve can't be read", async () => {
    mockRead.mockResolvedValue(null);
    await expect(readWithdrawAvailable(params)).resolves.toBeNull();
  });
});

describe("readWithdrawAvailable with the development-only switch", () => {
  // A reserve worth 1000 raw units of liquidity, with nothing owed.
  const reserve = {
    bRate: BigInt("1000000000000"),
    bSupply: BigInt(1000),
    dRate: BigInt("1000000000000"),
    dSupply: BigInt(0),
  };
  const REAL = BigInt(1000);

  beforeEach(() => {
    jest.clearAllMocks();
    mockRead.mockResolvedValue(reserve);
  });

  it("has a real read worth 1000", () => {
    expect(getReserveLiquidity(reserve)).toEqual(liquidityRead(REAL));
  });

  // [mode, read without an amount, read with 300, reads of the real reserve].
  // Each value is both what the app offers and what the pool can pay: the
  // switch keeps no margin.
  it.each<[DevWithdrawLiquidityMode, bigint | null, bigint | null, number]>([
    ["off", REAL, REAL, 2],
    ["limited", BigInt(250), BigInt(250), 0],
    ["zero", BigInt(0), BigInt(0), 0],
    ["drops_at_review", REAL, BigInt(150), 1],
    ["refused_at_review", REAL, null, 1],
  ])(
    "%s: reads %s without an amount, %s with 300",
    async (mode, without, withAmount, reserveReads) => {
      const asRead = (value: bigint | null) =>
        value === null ? null : liquidityRead(value);
      mockMode.mockReturnValue(mode);

      await expect(readWithdrawAvailable(params)).resolves.toEqual(
        asRead(without),
      );
      await expect(
        readWithdrawAvailable({ ...params, amountRaw: BigInt(300) }),
      ).resolves.toEqual(asRead(withAmount));
      expect(mockRead).toHaveBeenCalledTimes(reserveReads);
    },
  );
});

describe("getRowRawAmounts", () => {
  it("scales the row's display amounts to raw units", () => {
    expect(
      getRowRawAmounts({
        decimals: 7,
        suppliedTokens: "500.12",
        collateralTokens: "300",
        plainSupplyTokens: "200.12",
      } as never),
    ).toEqual({
      totalRaw: BigInt(5001200000),
      collateralRaw: BigInt(3000000000),
      plainRaw: BigInt(2001200000),
    });
  });
});
