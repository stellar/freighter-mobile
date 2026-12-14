import {
  canResolveRequirement,
  getRequirementIdentity,
  isRequirementMet,
} from "helpers/bannerRequirements";
import { BannerRequirement } from "helpers/promoBanner";

const USDC = "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const trustline: BannerRequirement = {
  type: "trustline",
  asset: USDC,
  prompt: { title: "Add USDC", body: "You need USDC.", button: "Add" },
};

describe("a trustline requirement", () => {
  it("is met once the account holds the asset", () => {
    expect(isRequirementMet(trustline, { heldIds: ["XLM", USDC] })).toBe(true);
    expect(isRequirementMet(trustline, { heldIds: ["XLM"] })).toBe(false);
    expect(isRequirementMet(trustline, { heldIds: [] })).toBe(false);
  });

  it("can only be resolved on a funded account", () => {
    expect(canResolveRequirement(trustline, { isFunded: true })).toBe(true);
    expect(canResolveRequirement(trustline, { isFunded: false })).toBe(false);
  });

  it("is identified by its asset, whatever its prompt says", () => {
    expect(getRequirementIdentity(trustline)).toBe(`trustline:${USDC}`);
    expect(
      getRequirementIdentity({
        ...trustline,
        prompt: { title: "Other", body: "Words.", button: "Go" },
      }),
    ).toBe(getRequirementIdentity(trustline));
  });
});
