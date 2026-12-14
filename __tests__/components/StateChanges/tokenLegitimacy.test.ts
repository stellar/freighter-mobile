import { Asset, Networks, StrKey } from "@stellar/stellar-sdk";
import {
  getTokenLegitimacy,
  getTokenScanId,
  isTokenVerified,
} from "components/StateChanges/helpers/tokenLegitimacy";
import { TokenLegitimacy } from "components/StateChanges/types";
import { NETWORKS } from "config/constants";
import { getNativeContractDetails } from "helpers/soroban";
import { buildVerifiedTokenIds } from "helpers/verifiedTokenIds";

const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC_CONTRACT = new Asset("USDC", ISSUER).contractId(Networks.PUBLIC);
const OTHER_CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 7));

const usdc = {
  token_id: USDC_CONTRACT,
  code: "USDC",
  issuer: ISSUER,
  decimals: 7,
};
// A contract that names the real code and issuer but is not their contract.
const impostor = { ...usdc, token_id: OTHER_CONTRACT };
const contractToken = { token_id: OTHER_CONTRACT, symbol: "USDC", decimals: 7 };

describe("getTokenLegitimacy", () => {
  it.each([
    ["Malicious", true, TokenLegitimacy.MALICIOUS],
    ["Malicious", false, TokenLegitimacy.MALICIOUS],
    ["Warning", true, TokenLegitimacy.SUSPICIOUS],
    ["Spam", true, TokenLegitimacy.SUSPICIOUS],
    ["Benign", true, TokenLegitimacy.VERIFIED],
    ["Benign", false, undefined],
    [undefined, true, undefined],
    ["SomethingNew", true, undefined],
  ])("scan %s, verified %s", (scanResultType, isVerified, expected) => {
    expect(getTokenLegitimacy({ scanResultType, isVerified })).toBe(expected);
  });
});

describe("getTokenScanId", () => {
  it("has none for the native token", () => {
    const xlm = {
      token_id: getNativeContractDetails(NETWORKS.PUBLIC).contract,
      code: "XLM",
      decimals: 7,
    };

    expect(getTokenScanId(xlm, NETWORKS.PUBLIC)).toBeNull();
  });

  it("uses the code and issuer of a classic asset", () => {
    expect(getTokenScanId(usdc, NETWORKS.PUBLIC)).toBe(`USDC-${ISSUER}`);
  });

  it("uses the contract when the code and issuer are not its own", () => {
    expect(getTokenScanId(impostor, NETWORKS.PUBLIC)).toBeNull();
    expect(getTokenScanId(contractToken, NETWORKS.PUBLIC)).toBe(
      `USDC-${OTHER_CONTRACT}`,
    );
  });
});

describe("isTokenVerified", () => {
  const byClassicPair = buildVerifiedTokenIds([
    { code: "USDC", issuer: ISSUER },
  ]);
  const byContract = buildVerifiedTokenIds([{ contract: USDC_CONTRACT }]);

  it("accepts a listed classic asset, by pair or by contract", () => {
    expect(isTokenVerified(byClassicPair, usdc, NETWORKS.PUBLIC)).toBe(true);
    expect(isTokenVerified(byContract, usdc, NETWORKS.PUBLIC)).toBe(true);
  });

  it("rejects a token that only shares the name", () => {
    expect(isTokenVerified(byClassicPair, contractToken, NETWORKS.PUBLIC)).toBe(
      false,
    );
    expect(isTokenVerified(byContract, contractToken, NETWORKS.PUBLIC)).toBe(
      false,
    );
  });

  it("rejects a contract that claims a listed code and issuer", () => {
    expect(isTokenVerified(byClassicPair, impostor, NETWORKS.PUBLIC)).toBe(
      false,
    );
  });
});
