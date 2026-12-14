import { BannerAction } from "helpers/promoBanner";

/**
 * Whether a banner button can be used right now. A `disabled` button is
 * drawn greyed out, and a `hidden` one is left off the page.
 */
export type BannerActionAvailability = "available" | "disabled" | "hidden";

/** What the account and the app's flags allow at the moment. */
export interface BannerActionAvailabilityState {
  swapEnabled: boolean;
  discoverEnabled: boolean;
  // The account exists on the network.
  isFunded: boolean;
  // Some token has a balance above zero.
  hasFunds: boolean;
}

/**
 * Decides how a banner button is offered, by the rules Home follows for
 * its own entries. Home hides Swap and Discover while their flags are off
 * and hides Add token until the account is funded, and it greys out Send
 * and Swap while there is nothing to spend. A link and Receive are always
 * offered.
 */
export const getBannerActionAvailability = (
  action: BannerAction,
  state: BannerActionAvailabilityState,
): BannerActionAvailability => {
  if (action.type !== "screen") {
    return "available";
  }

  switch (action.screen) {
    case "swap":
      if (!state.swapEnabled) {
        return "hidden";
      }
      return state.hasFunds ? "available" : "disabled";

    case "send":
      return state.hasFunds ? "available" : "disabled";

    case "add_token":
      return state.isFunded ? "available" : "hidden";

    case "discover":
      return state.discoverEnabled ? "available" : "hidden";

    default:
      return "available";
  }
};
