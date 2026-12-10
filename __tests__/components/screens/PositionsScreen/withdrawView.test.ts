import {
  TokenWithdrawView,
  getInfoSheetForState,
  getPoolRowWithdrawLabel,
  getTokenWithdrawView,
} from "components/screens/PositionsScreen/helpers/withdrawView";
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
