import type { DevWithdrawLiquidityMode } from "config/devWithdrawLiquidity";

const load = (isDev: boolean) => {
  let mod!: typeof import("config/devWithdrawLiquidity");
  jest.isolateModules(() => {
    jest.doMock("helpers/isEnv", () => ({ isDev }));
    // eslint-disable-next-line global-require
    mod = require("config/devWithdrawLiquidity");
  });
  return mod;
};

describe("devWithdrawLiquidity", () => {
  it("lists the modes in the order the switch shows them", () => {
    expect(load(true).DEV_WITHDRAW_LIQUIDITY_MODES).toEqual([
      "off",
      "limited",
      "zero",
      "drops_at_review",
      "refused_at_review",
    ]);
  });

  it("starts off", () => {
    expect(load(true).getDevWithdrawLiquidityMode()).toBe("off");
  });

  it.each<DevWithdrawLiquidityMode>([
    "off",
    "limited",
    "zero",
    "drops_at_review",
    "refused_at_review",
  ])("round-trips %s in a dev build", (mode) => {
    const { getDevWithdrawLiquidityMode, setDevWithdrawLiquidityMode } =
      load(true);
    setDevWithdrawLiquidityMode(mode);
    expect(getDevWithdrawLiquidityMode()).toBe(mode);
  });

  it("ignores the setter outside a dev build", () => {
    const { getDevWithdrawLiquidityMode, setDevWithdrawLiquidityMode } =
      load(false);
    setDevWithdrawLiquidityMode("zero");
    expect(getDevWithdrawLiquidityMode()).toBe("off");
  });
});
