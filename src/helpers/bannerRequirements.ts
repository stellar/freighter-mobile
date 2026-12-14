import { BannerRequirement } from "helpers/promoBanner";

export type RequirementOfType<T extends BannerRequirement["type"]> = Extract<
  BannerRequirement,
  { type: T }
>;

/**
 * The rules of one kind of requirement. They are plain functions, so the
 * helpers that decide how a button is offered can use them without drawing
 * anything. What a kind draws is in components/promoBanner/requirements.
 */
export interface RequirementRules<R extends BannerRequirement> {
  /** Whether the account already has what is required. */
  isMet: (requirement: R, account: { heldIds: string[] }) => boolean;
  /**
   * Whether the app's step can put it right for this account. When it
   * cannot, the button is disabled and a press is dropped.
   */
  canResolve: (requirement: R, account: { isFunded: boolean }) => boolean;
  /**
   * Names what is required, apart from its prompt. Two requirements with
   * the same identity are met by the same step.
   */
  identity: (requirement: R) => string;
}

/**
 * A trustline to a classic asset. It is met once the account holds the
 * asset, with any balance. The account has to be funded to add one, since
 * a trustline needs XLM for its reserve and its fee.
 */
const trustlineRules: RequirementRules<RequirementOfType<"trustline">> = {
  isMet: (requirement, { heldIds }) => heldIds.includes(requirement.asset),
  canResolve: (_requirement, { isFunded }) => isFunded,
  identity: (requirement) => `trustline:${requirement.asset}`,
};

// Every kind of requirement, by its `type`. A kind added to the schema has
// to be listed here before this compiles.
const REQUIREMENT_RULES: {
  [T in BannerRequirement["type"]]: RequirementRules<RequirementOfType<T>>;
} = {
  trustline: trustlineRules,
};

const rulesFor = (requirement: BannerRequirement) =>
  // With one kind the cast changes nothing. With two it is what lets the
  // kind be picked by a requirement's `type`.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
  REQUIREMENT_RULES[requirement.type] as RequirementRules<BannerRequirement>;

export const isRequirementMet = (
  requirement: BannerRequirement,
  account: { heldIds: string[] },
): boolean => rulesFor(requirement).isMet(requirement, account);

export const canResolveRequirement = (
  requirement: BannerRequirement,
  account: { isFunded: boolean },
): boolean => rulesFor(requirement).canResolve(requirement, account);

export const getRequirementIdentity = (
  requirement: BannerRequirement,
): string => rulesFor(requirement).identity(requirement);
