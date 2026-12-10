import {
  getRowRawAmounts,
  readWithdrawAvailable,
} from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { NETWORKS } from "config/constants";
import { getReserveAvailableRaw } from "helpers/blendLiquidity";
import { readBlendReserve } from "services/blend";

jest.mock("services/blend", () => ({ readBlendReserve: jest.fn() }));

const mockRead = readBlendReserve as jest.Mock;

const params = {
  poolId: "CPOOL",
  assetId: "CASSET",
  publicKey: "GABC",
  network: NETWORKS.PUBLIC,
  totalRaw: BigInt(500),
};

describe("readWithdrawAvailable", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns the reserve's available liquidity", async () => {
    const reserve = {
      bRate: BigInt("1100000000000"),
      bSupply: BigInt("1000000000"),
      dRate: BigInt("1050000000000"),
      dSupply: BigInt("500000000"),
    };
    mockRead.mockResolvedValue(reserve);

    await expect(readWithdrawAvailable(params)).resolves.toBe(
      getReserveAvailableRaw(reserve),
    );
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
