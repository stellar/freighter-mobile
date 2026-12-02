import BigNumber from "bignumber.js";
import { getPrefilledSendAmount } from "components/screens/SendScreen/helpers";

const fill = (
  initialAmount: string | undefined,
  decimals = 7,
  spendable = 100,
) =>
  getPrefilledSendAmount({
    initialAmount,
    decimals,
    spendable: new BigNumber(spendable),
  });

describe("getPrefilledSendAmount", () => {
  it("fills a positive amount the balance covers", () => {
    expect(fill("12.5")).toBe("12.5");
    expect(fill("100")).toBe("100");
    expect(fill("0.0000001")).toBe("0.0000001");
  });

  it("writes the amount plainly, without padding", () => {
    expect(fill("010.50")).toBe("10.5");
  });

  it("ignores an amount above what the account can send", () => {
    expect(fill("100.0000001")).toBeNull();
    expect(fill("5", 7, 0)).toBeNull();
  });

  it("ignores more decimal places than the token has", () => {
    expect(fill("1.12345678")).toBeNull();
    expect(fill("1.123", 2)).toBeNull();
    expect(fill("1.12", 2)).toBe("1.12");
  });

  it("ignores zero and anything that is not a plain decimal", () => {
    ["0", "0.0", "-1", "+1", "1e3", "1,5", ".5", "5.", " 5", "abc", ""].forEach(
      (value) => {
        expect(fill(value)).toBeNull();
      },
    );
    expect(fill(undefined)).toBeNull();
  });
});
