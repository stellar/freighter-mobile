import {
  getRowRawAmounts,
  readWithdrawAvailable,
} from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { NETWORKS } from "config/constants";
import { readBlendReserve } from "services/blend";

jest.mock("services/blend", () => ({ readBlendReserve: jest.fn() }));

const mockRead = readBlendReserve as jest.Mock;

const params = {
  poolId: "CPOOL",
  assetId: "CASSET",
  publicKey: "GABC",
  network: NETWORKS.PUBLIC,
};

describe("readWithdrawAvailable", () => {
  beforeEach(() => jest.clearAllMocks());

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
