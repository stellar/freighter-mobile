import {
  findHeldBannerToken,
  getBannerActionDestination,
  parseBannerToken,
  toSwapTokenId,
} from "helpers/promoBannerActions";

const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const CONTRACT = "CA6PUJLBYKZKUEKLZJMKBZLEKP2OTHANDEOWSFF44FTSYLKQPIICCJBE";

describe("promoBannerActions", () => {
  it("parses native and CODE:ISSUER tokens", () => {
    expect(parseBannerToken("native")).toEqual({ code: "XLM" });
    expect(parseBannerToken(`USDC:${ISSUER}`)).toEqual({
      code: "USDC",
      issuer: ISSUER,
    });
  });

  it("converts a payload token to the swap screen's id", () => {
    expect(toSwapTokenId("native")).toBe("XLM");
    expect(toSwapTokenId(`USDC:${ISSUER}`)).toBe(`USDC:${ISSUER}`);
  });

  describe("findHeldBannerToken", () => {
    const held = ["XLM", `USDC:${ISSUER}`, `USDe:${CONTRACT}`];

    it("finds native XLM", () => {
      expect(findHeldBannerToken("native", held)).toEqual({
        tokenId: "XLM",
        tokenSymbol: "XLM",
      });
    });

    it("finds a classic token by its exact id", () => {
      expect(findHeldBannerToken(`USDC:${ISSUER}`, held)).toEqual({
        tokenId: `USDC:${ISSUER}`,
        tokenSymbol: "USDC",
      });
    });

    it("finds a contract token by its address when the code differs", () => {
      expect(findHeldBannerToken(`USDE:${CONTRACT}`, held)).toEqual({
        tokenId: `USDe:${CONTRACT}`,
        tokenSymbol: "USDe",
      });
    });

    it("does not match a classic token on its issuer alone", () => {
      expect(findHeldBannerToken(`FAKE:${ISSUER}`, held)).toBeNull();
    });

    it("returns null for a token the account does not hold", () => {
      expect(findHeldBannerToken(`USDC:${ISSUER}`, ["XLM"])).toBeNull();
      expect(findHeldBannerToken("native", [])).toBeNull();
    });
  });

  describe("getBannerActionDestination", () => {
    it("is the host of a link, without its path or port", () => {
      expect(
        getBannerActionDestination({
          type: "url",
          url: "https://WWW.Sushi.com:443/stellar/swap?token0=abc",
        }),
      ).toBe("www.sushi.com");
    });

    it("is the name of a screen", () => {
      expect(
        getBannerActionDestination({ type: "screen", screen: "add_token" }),
      ).toBe("add_token");
    });
  });
});
