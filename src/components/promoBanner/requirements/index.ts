import { trustlineViews } from "components/promoBanner/requirements/TrustlineRequirement";
import { RequirementViews } from "components/promoBanner/requirements/types";
import { RequirementOfType } from "helpers/bannerRequirements";
import { BannerRequirement } from "helpers/promoBanner";

/**
 * What each kind of requirement draws, by its `type`. A kind added to the
 * schema has to be listed here before this compiles.
 */
export const REQUIREMENT_VIEWS: {
  [T in BannerRequirement["type"]]: RequirementViews<RequirementOfType<T>>;
} = {
  trustline: trustlineViews,
};

export const getRequirementViewsOfType = (
  type: BannerRequirement["type"],
): RequirementViews<BannerRequirement> =>
  // With one kind the cast changes nothing. With two it is what lets the
  // kind be picked by a requirement's `type`.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
  REQUIREMENT_VIEWS[type] as RequirementViews<BannerRequirement>;

export const getRequirementViews = (
  requirement: BannerRequirement,
): RequirementViews<BannerRequirement> =>
  getRequirementViewsOfType(requirement.type);

export type {
  RequirementResolverHandle,
  RequirementNextMove,
} from "components/promoBanner/requirements/types";
