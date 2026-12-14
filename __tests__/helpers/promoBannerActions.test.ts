import {
  findHeldBannerToken,
  getBannerActionDestination,
  getUnmetRequirement,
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

  it("names a closing button's destination", () => {
    expect(getBannerActionDestination({ type: "close" })).toBe("close");
  });

  describe("getUnmetRequirement", () => {
    const requires = {
      type: "trustline" as const,
      asset: `USDC:${ISSUER}`,
      prompt: { title: "Add USDC", body: "You need USDC.", button: "Add" },
    };
    const receive = { type: "screen", screen: "receive", requires } as const;

    it("reports a trustline the account lacks", () => {
      expect(getUnmetRequirement(receive, ["XLM"])).toBe(requires);
    });

    it("reports nothing once the account holds the asset", () => {
      expect(
        getUnmetRequirement(receive, ["XLM", `USDC:${ISSUER}`]),
      ).toBeNull();
    });

    it("does not take another issuer's asset of the same code", () => {
      expect(
        getUnmetRequirement(receive, [`USDC:${CONTRACT.replace("C", "G")}`]),
      ).toBe(requires);
    });

    it("reports nothing for an action with no requirement", () => {
      expect(
        getUnmetRequirement({ type: "screen", screen: "receive" }, []),
      ).toBeNull();
      expect(
        getUnmetRequirement({ type: "url", url: "https://a.org/" }, []),
      ).toBeNull();
      expect(getUnmetRequirement({ type: "close" }, [])).toBeNull();
    });
  });
});
