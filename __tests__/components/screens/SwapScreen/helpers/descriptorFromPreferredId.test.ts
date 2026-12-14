import { descriptorFromPreferredId } from "components/screens/SwapScreen/helpers/descriptors";
import { BalanceMap, TokenTypeWithCustomToken } from "config/types";

const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const CONTRACT = "CA6PUJLBYKZKUEKLZJMKBZLEKP2OTHANDEOWSFF44FTSYLKQPIICCJBE";

const balances = {
  XLM: {},
  [`USDC:${ISSUER}`]: {},
  [`USDe:${CONTRACT}`]: { decimals: 18 },
} as unknown as BalanceMap;

const build = (
  preferredId: string,
  overrides: Partial<Parameters<typeof descriptorFromPreferredId>[0]> = {},
) =>
  descriptorFromPreferredId({
    preferredId,
    balances,
    hiddenTokenIds: [],
    swapFromTokenId: "XLM",
    ...overrides,
  });

describe("descriptorFromPreferredId", () => {
  it("builds native XLM when the swap starts from another token", () => {
    expect(build("XLM", { swapFromTokenId: `USDC:${ISSUER}` })).toEqual({
      id: "XLM",
      tokenCode: "XLM",
      decimals: 7,
      tokenType: TokenTypeWithCustomToken.NATIVE,
      requiresTrustline: false,
    });
  });

  it("builds a held classic token with no trustline to add", () => {
    expect(build(`USDC:${ISSUER}`)).toEqual({
      id: `USDC:${ISSUER}`,
      tokenCode: "USDC",
      issuer: ISSUER,
      decimals: 7,
      tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
      requiresTrustline: false,
    });
  });

  it("builds a classic token the account does not hold, with a trustline", () => {
    expect(build(`EURCOIN:${ISSUER}`)).toEqual({
      id: `EURCOIN:${ISSUER}`,
      tokenCode: "EURCOIN",
      issuer: ISSUER,
      decimals: 7,
      tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM12,
      requiresTrustline: true,
    });
  });

  it("builds a held contract token from its balance, matched by address", () => {
    expect(build(`USDE:${CONTRACT}`)).toEqual({
      id: `USDe:${CONTRACT}`,
      tokenCode: "USDe",
      issuer: CONTRACT,
      decimals: 18,
      tokenType: TokenTypeWithCustomToken.CUSTOM_TOKEN,
      requiresTrustline: false,
    });
  });

  it("refuses a contract token the account does not hold", () => {
    expect(build(`USDe:${CONTRACT}`, { balances: {} })).toBeNull();
  });

  it("refuses the swap's own source", () => {
    expect(build("XLM")).toBeNull();
    expect(
      build(`USDC:${ISSUER}`, { swapFromTokenId: `USDC:${ISSUER}` }),
    ).toBeNull();
  });

  it("refuses a token the user hid", () => {
    expect(
      build(`USDC:${ISSUER}`, { hiddenTokenIds: [`USDC:${ISSUER}`] }),
    ).toBeNull();
  });

  it("refuses a classic token whose issuer is not a valid account", () => {
    // The right length and alphabet, with a checksum that does not match.
    const mistyped = `${ISSUER.slice(0, -1)}A`;

    expect(build(`EURC:${mistyped}`)).toBeNull();
    expect(build("EURC:GNOTANACCOUNT")).toBeNull();
  });

  it("refuses an id with no code", () => {
    expect(build("nonsense")).toBeNull();
  });
});
