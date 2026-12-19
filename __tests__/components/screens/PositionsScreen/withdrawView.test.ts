import {
  FOO_CONTRACT,
  USDC_ISSUER,
  pricedUsdcBalance,
} from "__tests__/support/positionFixtures";
import {
  TokenWithdrawView,
  getInfoSheetForState,
  getPoolRowWithdrawLabel,
  getTokenWithdrawView,
  isWithdrawTrustlineMissing,
} from "components/screens/PositionsScreen/helpers/withdrawView";
import { BalanceMap } from "config/types";
import { WithdrawState } from "helpers/blendLiquidity";

interface ViewCase {
  name: string;
  state: WithdrawState;
  isFrozen: boolean;
  isDepositOffered: boolean;
  isTrustlineMissing: boolean;
  view: TokenWithdrawView;
}

describe("getTokenWithdrawView", () => {
  it.each<ViewCase>([
    {
      name: "a normal token: no line, Withdraw beside an enabled Deposit",
      state: "normal",
      isFrozen: false,
      isDepositOffered: true,
      isTrustlineMissing: false,
      view: {
        alert: null,
        line: null,
        isWithdrawDisabled: false,
        isWithdrawPrimary: false,
      },
    },
    {
      name: "a limited token: the limited line",
      state: "limited",
      isFrozen: false,
      isDepositOffered: true,
      isTrustlineMissing: false,
      view: {
        alert: null,
        line: "limited",
        isWithdrawDisabled: false,
        isWithdrawPrimary: false,
      },
    },
    {
      name: "an unavailable token: the unavailable line, Withdraw disabled",
      state: "unavailable",
      isFrozen: false,
      isDepositOffered: true,
      isTrustlineMissing: false,
      view: {
        alert: null,
        line: "unavailable",
        isWithdrawDisabled: true,
        isWithdrawPrimary: false,
      },
    },
    {
      name: "a frozen pool: the frozen notice, Withdraw primary beside the disabled Deposit",
      state: "normal",
      isFrozen: true,
      isDepositOffered: true,
      isTrustlineMissing: false,
      view: {
        alert: null,
        line: "frozen",
        isWithdrawDisabled: false,
        isWithdrawPrimary: true,
      },
    },
    {
      name: "a restricted pool: the restricted alert in place of any line",
      state: "limited",
      isFrozen: true,
      isDepositOffered: true,
      isTrustlineMissing: false,
      view: {
        alert: "restricted",
        line: null,
        isWithdrawDisabled: false,
        isWithdrawPrimary: true,
      },
    },
    {
      name: "a restricted pool with nothing to withdraw: its own alert, Withdraw disabled",
      state: "unavailable",
      isFrozen: true,
      isDepositOffered: true,
      isTrustlineMissing: false,
      view: {
        alert: "restricted_unavailable",
        line: null,
        isWithdrawDisabled: true,
        isWithdrawPrimary: true,
      },
    },
    {
      name: "no Deposit offered: Withdraw alone, primary",
      state: "normal",
      isFrozen: false,
      isDepositOffered: false,
      isTrustlineMissing: false,
      view: {
        alert: null,
        line: null,
        isWithdrawDisabled: false,
        isWithdrawPrimary: true,
      },
    },
    {
      name: "no Deposit offered, limited: the limited line over a primary Withdraw",
      state: "limited",
      isFrozen: false,
      isDepositOffered: false,
      isTrustlineMissing: false,
      view: {
        alert: null,
        line: "limited",
        isWithdrawDisabled: false,
        isWithdrawPrimary: true,
      },
    },
    {
      name: "a missing trustline: its line over the liquidity line, Withdraw disabled",
      state: "limited",
      isFrozen: false,
      isDepositOffered: true,
      isTrustlineMissing: true,
      view: {
        alert: null,
        line: "trustline",
        isWithdrawDisabled: true,
        isWithdrawPrimary: false,
      },
    },
    {
      name: "a missing trustline in a restricted pool: the alert stays, with the trustline line",
      state: "unavailable",
      isFrozen: true,
      isDepositOffered: true,
      isTrustlineMissing: true,
      view: {
        alert: "restricted_unavailable",
        line: "trustline",
        isWithdrawDisabled: true,
        isWithdrawPrimary: true,
      },
    },
  ])(
    "$name",
    ({ state, isFrozen, isDepositOffered, isTrustlineMissing, view }) => {
      expect(
        getTokenWithdrawView({
          state,
          isFrozen,
          isDepositOffered,
          isTrustlineMissing,
        }),
      ).toEqual(view);
    },
  );
});

describe("getPoolRowWithdrawLabel", () => {
  it.each<[WithdrawState, "limited" | "unavailable" | null]>([
    ["normal", null],
    ["limited", "limited"],
    ["unavailable", "unavailable"],
  ])("labels a %s row %p", (state, label) => {
    expect(getPoolRowWithdrawLabel(state)).toBe(label);
  });
});

describe("getInfoSheetForState", () => {
  it.each<[WithdrawState, "limited" | "unavailable"]>([
    ["limited", "limited"],
    ["unavailable", "unavailable"],
  ])("explains a %s token with the %s sheet", (state, sheet) => {
    expect(getInfoSheetForState(state)).toBe(sheet);
  });
});

describe("isWithdrawTrustlineMissing", () => {
  const usdc = { code: "USDC", issuer: USDC_ISSUER, isNative: false };
  /** The account trusts USDC and holds none of it. */
  const trustsUsdc = pricedUsdcBalance(0) as unknown as BalanceMap;

  it("is missing for a classic token the balances don't list", () => {
    expect(isWithdrawTrustlineMissing({ identity: usdc, balances: {} })).toBe(
      true,
    );
  });

  it("isn't for a classic token the account trusts, even holding none", () => {
    expect(
      isWithdrawTrustlineMissing({ identity: usdc, balances: trustsUsdc }),
    ).toBe(false);
  });

  it("needs the trustline to the token's own issuer", () => {
    const otherUsdc = {
      code: "USDC",
      issuer: "GAZAJVMMEWVIQRP6RXQYTVAITE7SC2CBHALQTVW2N4DYBYPWZUH5VJGG",
      isNative: false,
    };

    expect(
      isWithdrawTrustlineMissing({ identity: otherUsdc, balances: trustsUsdc }),
    ).toBe(true);
  });

  it.each<[string, { code: string; issuer?: string; isNative: boolean }]>([
    ["native XLM", { code: "XLM", isNative: true }],
    ["a token with no issuer", { code: "FOO", isNative: false }],
    [
      "a contract-only token",
      { code: "FOO", issuer: FOO_CONTRACT, isNative: false },
    ],
  ])("never asks for %s", (_name, identity) => {
    expect(isWithdrawTrustlineMissing({ identity, balances: {} })).toBe(false);
  });

  it("asks nothing without the token's identity", () => {
    expect(isWithdrawTrustlineMissing({ identity: null, balances: {} })).toBe(
      false,
    );
  });
});
