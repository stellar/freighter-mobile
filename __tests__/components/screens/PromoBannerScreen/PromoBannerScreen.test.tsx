import { useIsFocused } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { act, fireEvent, screen } from "@testing-library/react-native";
import BigNumber from "bignumber.js";
import { PromoBannerScreen } from "components/screens/PromoBannerScreen";
import { getScrollPct } from "components/screens/PromoBannerScreen/PromoBannerScreen";
import { NETWORKS } from "config/constants";
import { ROOT_NAVIGATOR_ROUTES, RootStackParamList } from "config/routes";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { usePromoBannerDismissalStore } from "ducks/promoBannerDismissal";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { PromoBanner } from "helpers/promoBanner";
import { validPage, validPayload } from "helpers/promoBanner/fixtures";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import {
  trackPromoBannerCtaTapped,
  trackPromoBannerOpened,
  trackPromoBannerPageClosed,
} from "services/analytics/promoBanner";

jest.mock("@react-native-async-storage/async-storage");

const mockUseIsFocused = useIsFocused as jest.Mock;

jest.mock("services/analytics/promoBanner", () => ({
  trackPromoBannerOpened: jest.fn(),
  trackPromoBannerCtaTapped: jest.fn(),
  trackPromoBannerPageClosed: jest.fn(),
}));

const mockRunBannerAction = jest.fn();
jest.mock("hooks/useBannerActionRunner", () => ({
  useBannerActionRunner: () => mockRunBannerAction,
}));

const mockDismiss = jest.fn(() => Promise.resolve(true));

const mockOpened = trackPromoBannerOpened as jest.Mock;
const mockCtaTapped = trackPromoBannerCtaTapped as jest.Mock;
const mockPageClosed = trackPromoBannerPageClosed as jest.Mock;

type ScreenProps = NativeStackScreenProps<
  RootStackParamList,
  typeof ROOT_NAVIGATOR_ROUTES.PROMO_BANNER_SCREEN
>;

const makeBanner = (overrides: Partial<PromoBanner> = {}): PromoBanner =>
  ({
    ...validPayload,
    id: "ethena",
    priority: 0,
    networks: ["PUBLIC"],
    dismissible: true,
    translations: {},
    ...overrides,
  }) as PromoBanner;

const makeNavigation = () => ({
  goBack: jest.fn(),
  canGoBack: jest.fn(() => true),
  navigate: jest.fn(),
  popTo: jest.fn(),
  dispatch: jest.fn(),
  setOptions: jest.fn(),
  addListener: jest.fn<
    () => void,
    [string, (event: { data: { closing: boolean } }) => void]
  >(() => jest.fn()),
});

const renderScreen = (bannerId: string, navigation = makeNavigation()) => {
  const props = {
    navigation,
    route: {
      key: "promo-banner",
      name: ROOT_NAVIGATOR_ROUTES.PROMO_BANNER_SCREEN,
      params: { bannerId },
    },
  } as unknown as ScreenProps;

  const view = renderWithProviders(<PromoBannerScreen {...props} />);

  return Object.assign(navigation, { unmount: view.unmount });
};

const ACCOUNT = "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA";

describe("PromoBannerScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // An account that can use every screen a button opens.
    useAuthenticationStore.setState({
      network: NETWORKS.PUBLIC,
      account: { publicKey: ACCOUNT } as never,
    });
    useBalancesStore.setState({
      balances: { XLM: { total: new BigNumber(10) } } as never,
      isFunded: true,
      fetchedPublicKey: ACCOUNT,
      fetchedNetwork: NETWORKS.PUBLIC,
    });
    useRemoteConfigStore.setState({
      promoBanners: [makeBanner()],
      swap_enabled: true,
      discover_enabled: true,
    });
    mockUseIsFocused.mockReturnValue(true);
    mockRunBannerAction.mockReturnValue(true);
    usePromoBannerDismissalStore.setState({ dismiss: mockDismiss });
  });

  it("draws the page of the banner the route names", () => {
    renderScreen("ethena");

    expect(screen.getByTestId("promo-banner-page")).toBeTruthy();
    expect(screen.getAllByText("Meet Ethena on Stellar").length).toBe(1);
  });

  it("closes from the ✕", () => {
    const navigation = renderScreen("ethena");

    fireEvent.press(screen.getByTestId("promo-banner-page-close"));

    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it("draws nothing and goes back for an unknown banner", () => {
    const navigation = renderScreen("missing");

    expect(screen.queryByTestId("promo-banner-page")).toBeNull();
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it("goes back for a banner that has no page", () => {
    useRemoteConfigStore.setState({
      promoBanners: [
        makeBanner({
          page: undefined,
          action: { type: "screen", screen: "receive" },
        }),
      ],
    });

    const navigation = renderScreen("ethena");

    expect(screen.queryByTestId("promo-banner-page")).toBeNull();
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it("closes when the banner goes away while the page is open", () => {
    const navigation = renderScreen("ethena");
    expect(navigation.goBack).not.toHaveBeenCalled();

    act(() => {
      useRemoteConfigStore.setState({ promoBanners: [] });
    });

    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    // Still drawn while the route fades out.
    expect(screen.getByTestId("promo-banner-page")).toBeTruthy();
  });

  it("waits to close while another screen is in front", () => {
    // goBack would close that screen and not this page.
    mockUseIsFocused.mockReturnValue(false);
    const navigation = renderScreen("ethena");

    act(() => {
      useRemoteConfigStore.setState({ promoBanners: [] });
    });
    expect(navigation.goBack).not.toHaveBeenCalled();

    mockUseIsFocused.mockReturnValue(true);
    act(() => {
      // Any store change draws the screen again, as coming back to it does.
      useAuthenticationStore.setState({ network: NETWORKS.TESTNET });
    });
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it("fades out faster than it fades in", () => {
    const navigation = renderScreen("ethena");
    const [name, onTransitionEnd] = navigation.addListener.mock.calls[0];
    expect(name).toBe("transitionEnd");
    expect(navigation.setOptions).not.toHaveBeenCalled();

    // The page has finished fading in.
    act(() => onTransitionEnd({ data: { closing: false } }));

    expect(navigation.setOptions).toHaveBeenCalledWith({
      animationDuration: 200,
    });
  });

  it("keeps the fade as it is when the page is already closing", () => {
    const navigation = renderScreen("ethena");
    const [, onTransitionEnd] = navigation.addListener.mock.calls[0];

    act(() => onTransitionEnd({ data: { closing: true } }));

    expect(navigation.setOptions).not.toHaveBeenCalled();
  });

  it("does not open a banner from another network", () => {
    useAuthenticationStore.setState({ network: NETWORKS.TESTNET });

    const navigation = renderScreen("ethena");

    expect(screen.queryByTestId("promo-banner-page")).toBeNull();
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  describe("engagement events", () => {
    const scrollTo = (y: number) =>
      fireEvent.scroll(screen.getByTestId("promo-banner-page-scroll"), {
        nativeEvent: {
          contentOffset: { x: 0, y },
          contentSize: { width: 390, height: 2000 },
          layoutMeasurement: { width: 390, height: 800 },
        },
      });

    it("works out how far down the page the window has reached", () => {
      expect(
        getScrollPct({ offsetY: 0, contentHeight: 2000, viewportHeight: 800 }),
      ).toBe(40);
      expect(
        getScrollPct({
          offsetY: 1200,
          contentHeight: 2000,
          viewportHeight: 800,
        }),
      ).toBe(100);
      expect(
        getScrollPct({ offsetY: 0, contentHeight: 600, viewportHeight: 800 }),
      ).toBe(100);
      expect(
        getScrollPct({ offsetY: 0, contentHeight: 0, viewportHeight: 800 }),
      ).toBe(0);
    });

    it("reports the page opening once", () => {
      renderScreen("ethena");

      expect(mockOpened).toHaveBeenCalledTimes(1);
      expect(mockOpened).toHaveBeenCalledWith("ethena");
      expect(mockPageClosed).not.toHaveBeenCalled();
    });

    it("reports nothing for a banner that cannot be opened", () => {
      renderScreen("missing");

      expect(mockOpened).not.toHaveBeenCalled();
    });

    it("reports a button tap, then runs its action", () => {
      renderScreen("ethena");
      const button = validPage.items[0].buttons[0];

      fireEvent.press(screen.getByTestId(`promo-banner-button-${button?.id}`));

      expect(mockCtaTapped).toHaveBeenCalledWith({
        bannerId: "ethena",
        ctaId: button?.id,
        action: button?.action,
      });
      expect(mockRunBannerAction).toHaveBeenCalledWith(button?.action, {
        bannerId: "ethena",
        ctaId: button?.id,
      });
    });

    it("ends the visit when a wallet screen opens over the page, and starts another on the way back", () => {
      const now = jest.spyOn(Date, "now").mockReturnValue(1_000);
      const navigation = makeNavigation();
      const props = {
        navigation,
        route: {
          key: "promo-banner",
          name: ROOT_NAVIGATOR_ROUTES.PROMO_BANNER_SCREEN,
          params: { bannerId: "ethena" },
        },
      } as unknown as ScreenProps;
      const view = renderWithProviders(<PromoBannerScreen {...props} />);
      scrollTo(600);

      // Swap opens over the page.
      now.mockReturnValue(3_000);
      mockUseIsFocused.mockReturnValue(false);
      view.rerender(<PromoBannerScreen {...props} />);

      expect(mockPageClosed).toHaveBeenCalledTimes(1);
      expect(mockPageClosed).toHaveBeenCalledWith({
        bannerId: "ethena",
        maxScrollPct: 70,
        durationMs: 2_000,
      });

      // A minute later the user is back. That minute is not time on the page.
      now.mockReturnValue(63_000);
      mockUseIsFocused.mockReturnValue(true);
      view.rerender(<PromoBannerScreen {...props} />);
      expect(mockOpened).toHaveBeenCalledTimes(2);

      now.mockReturnValue(64_000);
      view.unmount();

      expect(mockPageClosed).toHaveBeenCalledTimes(2);
      // The page is where it was left, so this visit starts from there.
      expect(mockPageClosed).toHaveBeenLastCalledWith({
        bannerId: "ethena",
        maxScrollPct: 70,
        durationMs: 1_000,
      });
      now.mockRestore();
    });

    it("reports no tap for an action the runner did not run", () => {
      mockRunBannerAction.mockReturnValue(false);
      renderScreen("ethena");

      fireEvent.press(screen.getByTestId("promo-banner-button-swap_usde"));

      expect(mockRunBannerAction).toHaveBeenCalledTimes(1);
      expect(mockCtaTapped).not.toHaveBeenCalled();
    });

    it("starts no visit for a page whose banner went away under another screen", () => {
      const navigation = makeNavigation();
      const props = {
        navigation,
        route: {
          key: "promo-banner",
          name: ROOT_NAVIGATOR_ROUTES.PROMO_BANNER_SCREEN,
          params: { bannerId: "ethena" },
        },
      } as unknown as ScreenProps;
      const view = renderWithProviders(<PromoBannerScreen {...props} />);

      // Swap opens over the page, and the flag is switched off meanwhile.
      mockUseIsFocused.mockReturnValue(false);
      view.rerender(<PromoBannerScreen {...props} />);
      act(() => {
        useRemoteConfigStore.setState({ promoBanners: [] });
      });
      expect(mockPageClosed).toHaveBeenCalledTimes(1);

      // Back on the page, which is still drawn while it closes itself.
      mockUseIsFocused.mockReturnValue(true);
      view.rerender(<PromoBannerScreen {...props} />);

      expect(navigation.goBack).toHaveBeenCalledTimes(1);
      expect(mockOpened).toHaveBeenCalledTimes(1);
      expect(mockPageClosed).toHaveBeenCalledTimes(1);
    });

    it("draws a spotlight page, and its close button closes the page", () => {
      useRemoteConfigStore.setState({
        promoBanners: [
          makeBanner({
            page: {
              type: "spotlight",
              hero: { title: "Receive USDC across networks" },
              buttons: [
                {
                  id: "later",
                  style: "secondary",
                  label: "Maybe later",
                  action: { type: "close" },
                },
              ],
            },
          }),
        ],
      });
      const navigation = renderScreen("ethena");

      expect(screen.getByTestId("promo-banner-page-buttons")).toBeTruthy();
      fireEvent.press(screen.getByTestId("promo-banner-button-later"));

      expect(mockCtaTapped).toHaveBeenCalledWith({
        bannerId: "ethena",
        ctaId: "later",
        action: { type: "close" },
      });
      expect(navigation.goBack).toHaveBeenCalledTimes(1);
      expect(mockRunBannerAction).not.toHaveBeenCalled();
      // Closing the page is not the banner's action: the card stays.
      expect(mockDismiss).not.toHaveBeenCalled();
      expect(navigation.dispatch).not.toHaveBeenCalled();
    });

    describe("a spotlight page's action", () => {
      const spotlightBanner = () =>
        makeBanner({
          page: {
            type: "spotlight",
            hero: { title: "Receive USDC across networks" },
            buttons: [
              {
                id: "start",
                style: "primary",
                label: "Get started",
                action: { type: "screen", screen: "receive" },
              },
            ],
          },
        });

      beforeEach(() => {
        useRemoteConfigStore.setState({ promoBanners: [spotlightBanner()] });
      });

      it("retires the card and takes the page out of the stack", () => {
        const navigation = renderScreen("ethena");

        fireEvent.press(screen.getByTestId("promo-banner-button-start"));

        expect(mockRunBannerAction).toHaveBeenCalledTimes(1);
        expect(mockDismiss).toHaveBeenCalledWith("ethena");
        // The screen the action opened is on top, and the page under it
        // goes, so closing that screen shows Home.
        const update = navigation.dispatch.mock.calls[0][0];
        expect(
          update({
            index: 2,
            routes: [
              { key: "home" },
              { key: "promo-banner" },
              { key: "receive" },
            ],
          }),
        ).toEqual(
          expect.objectContaining({
            type: "RESET",
            payload: expect.objectContaining({
              index: 1,
              routes: [{ key: "home" }, { key: "receive" }],
            }),
          }),
        );
      });

      it("closes the page when the action opened no screen over it", () => {
        const navigation = renderScreen("ethena");

        fireEvent.press(screen.getByTestId("promo-banner-button-start"));

        const update = navigation.dispatch.mock.calls[0][0];
        expect(
          update({
            index: 1,
            routes: [{ key: "home" }, { key: "promo-banner" }],
          }).payload,
        ).toEqual(
          expect.objectContaining({ index: 0, routes: [{ key: "home" }] }),
        );
      });

      it("keeps the card and the page when the action did not run", () => {
        mockRunBannerAction.mockReturnValue(false);
        const navigation = renderScreen("ethena");

        fireEvent.press(screen.getByTestId("promo-banner-button-start"));

        expect(mockDismiss).not.toHaveBeenCalled();
        expect(navigation.dispatch).not.toHaveBeenCalled();
      });
    });

    it("keeps a showcase page and its card after one of its actions", () => {
      const navigation = renderScreen("ethena");
      const { id } = validPage.items[0].buttons[0];

      fireEvent.press(screen.getByTestId(`promo-banner-button-${id}`));

      expect(mockRunBannerAction).toHaveBeenCalledTimes(1);
      expect(mockDismiss).not.toHaveBeenCalled();
      expect(navigation.dispatch).not.toHaveBeenCalled();
    });

    it("reports the deepest scroll and the time open when the page closes", () => {
      const now = jest.spyOn(Date, "now").mockReturnValue(1_000);
      const { unmount } = renderScreen("ethena");

      scrollTo(600);
      scrollTo(200);
      now.mockReturnValue(4_500);
      unmount();

      expect(mockPageClosed).toHaveBeenCalledTimes(1);
      expect(mockPageClosed).toHaveBeenCalledWith({
        bannerId: "ethena",
        maxScrollPct: 70,
        durationMs: 3_500,
      });
      now.mockRestore();
    });
  });
});
