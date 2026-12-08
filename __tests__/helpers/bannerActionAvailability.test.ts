import {
  BannerActionAvailabilityState,
  getBannerActionAvailability,
} from "helpers/bannerActionAvailability";
import { BannerAction } from "helpers/promoBanner";

const ready: BannerActionAvailabilityState = {
  swapEnabled: true,
  discoverEnabled: true,
  isFunded: true,
  hasFunds: true,
};

const screenAction = (screen: string): BannerAction =>
  ({ type: "screen", screen }) as BannerAction;

describe("getBannerActionAvailability", () => {
  it("offers every screen to an account that can use it", () => {
    ["receive", "swap", "send", "add_token", "discover"].forEach((screen) => {
      expect(getBannerActionAvailability(screenAction(screen), ready)).toBe(
        "available",
      );
    });
  });

  it("disables Swap and Send while there is nothing to spend", () => {
    const state = { ...ready, hasFunds: false };

    expect(getBannerActionAvailability(screenAction("swap"), state)).toBe(
      "disabled",
    );
    expect(getBannerActionAvailability(screenAction("send"), state)).toBe(
      "disabled",
    );
  });

  it("hides Swap while it is switched off, with or without funds", () => {
    expect(
      getBannerActionAvailability(screenAction("swap"), {
        ...ready,
        swapEnabled: false,
      }),
    ).toBe("hidden");
    expect(
      getBannerActionAvailability(screenAction("swap"), {
        ...ready,
        swapEnabled: false,
        hasFunds: false,
      }),
    ).toBe("hidden");
  });

  it("hides Add token until the account is funded", () => {
    expect(
      getBannerActionAvailability(screenAction("add_token"), {
        ...ready,
        isFunded: false,
      }),
    ).toBe("hidden");
  });

  it("hides Discover while it is switched off", () => {
    expect(
      getBannerActionAvailability(screenAction("discover"), {
        ...ready,
        discoverEnabled: false,
      }),
    ).toBe("hidden");
  });

  it("always offers a link and Receive", () => {
    const nothing: BannerActionAvailabilityState = {
      swapEnabled: false,
      discoverEnabled: false,
      isFunded: false,
      hasFunds: false,
    };

    expect(
      getBannerActionAvailability(
        { type: "url", url: "https://docs.ethena.fi/" },
        nothing,
      ),
    ).toBe("available");
    expect(getBannerActionAvailability(screenAction("receive"), nothing)).toBe(
      "available",
    );
  });
});
