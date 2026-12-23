import { act, renderHook, waitFor } from "@testing-library/react-native";
import { NETWORKS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { usePromoBannerDismissalStore } from "ducks/promoBannerDismissal";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import {
  isPrivacyShieldVisible,
  onPrivacyShieldHidden,
} from "helpers/privacyShield";
import { PromoBanner } from "helpers/promoBanner";
import { validPayload } from "helpers/promoBanner/fixtures";
import {
  dismissPromoBanner,
  getDismissedPromoBannerIds,
} from "helpers/promoBannerDismissal";
import {
  PROMO_BANNER_REOPEN_MS,
  useHomePromoBanners,
} from "hooks/useHomePromoBanners";
import { AppState, AppStateStatus } from "react-native";
import {
  resetPromoBannerViews,
  trackPromoBannerDismissed,
  trackPromoBannerViewed,
} from "services/analytics/promoBanner";

jest.mock("helpers/promoBannerDismissal", () => ({
  getDismissedPromoBannerIds: jest.fn(),
  dismissPromoBanner: jest.fn(),
}));

jest.mock("services/analytics/promoBanner", () => ({
  resetPromoBannerViews: jest.fn(),
  trackPromoBannerDismissed: jest.fn(),
  trackPromoBannerViewed: jest.fn(),
}));

jest.mock("helpers/privacyShield", () => ({
  isPrivacyShieldVisible: jest.fn(),
  onPrivacyShieldHidden: jest.fn(),
}));

const mockIsShieldVisible = isPrivacyShieldVisible as jest.Mock;
const mockOnShieldHidden = onPrivacyShieldHidden as jest.Mock;
const mockTrackDismissed = trackPromoBannerDismissed as jest.Mock;
const mockTrackViewed = trackPromoBannerViewed as jest.Mock;
const mockGetDismissed = getDismissedPromoBannerIds as jest.Mock;
const mockDismiss = dismissPromoBanner as jest.Mock;

const makeBanner = (overrides: Partial<PromoBanner>): PromoBanner =>
  ({
    ...validPayload,
    id: "a",
    priority: 0,
    networks: ["PUBLIC"],
    dismissible: true,
    translations: {},
    ...overrides,
  }) as PromoBanner;

describe("useHomePromoBanners", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetDismissed.mockResolvedValue([]);
    mockDismiss.mockResolvedValue(true);
    mockIsShieldVisible.mockReturnValue(false);
    mockOnShieldHidden.mockImplementation(() => jest.fn());
    usePromoBannerDismissalStore.setState({ dismissedIds: null });
    useAuthenticationStore.setState({ network: NETWORKS.PUBLIC });
    useRemoteConfigStore.setState({
      promoBanners: [
        makeBanner({ id: "low", priority: 1 }),
        makeBanner({ id: "high", priority: 9 }),
        makeBanner({ id: "testnet", networks: ["TESTNET"] }),
      ],
    });
  });

  it("shows nothing until the dismissals have been read", async () => {
    let resolveRead: (ids: string[]) => void = () => {};
    mockGetDismissed.mockReturnValue(
      new Promise<string[]>((resolve) => {
        resolveRead = resolve;
      }),
    );

    const { result } = renderHook(() => useHomePromoBanners());
    expect(result.current.banners).toEqual([]);

    await act(async () => {
      resolveRead([]);
      await Promise.resolve();
    });

    expect(result.current.banners.map((banner) => banner.id)).toEqual([
      "high",
      "low",
    ]);
  });

  it("shows nothing when the dismissals cannot be read", async () => {
    mockGetDismissed.mockResolvedValue(null);

    const { result } = renderHook(() => useHomePromoBanners());
    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.banners).toEqual([]);
  });

  it("leaves out a banner dismissed earlier", async () => {
    mockGetDismissed.mockResolvedValue(["high"]);

    const { result } = renderHook(() => useHomePromoBanners());

    await waitFor(() =>
      expect(result.current.banners.map((banner) => banner.id)).toEqual([
        "low",
      ]),
    );
  });

  it("follows the active network", async () => {
    useAuthenticationStore.setState({ network: NETWORKS.TESTNET });

    const { result } = renderHook(() => useHomePromoBanners());

    await waitFor(() =>
      expect(result.current.banners.map((banner) => banner.id)).toEqual([
        "testnet",
      ]),
    );
  });

  it("dismisses one banner and leaves the other", async () => {
    const { result } = renderHook(() => useHomePromoBanners());
    await waitFor(() => expect(result.current.banners).toHaveLength(2));

    act(() => {
      result.current.dismiss(result.current.banners[0]);
    });

    expect(result.current.banners.map((banner) => banner.id)).toEqual(["low"]);
    expect(mockDismiss).toHaveBeenCalledWith("high");
  });

  it("reports a dismissal once it has been saved", async () => {
    const { result } = renderHook(() => useHomePromoBanners());
    await waitFor(() => expect(result.current.banners).toHaveLength(2));

    await act(async () => {
      result.current.dismiss(result.current.banners[0]);
      await Promise.resolve();
    });

    expect(mockTrackDismissed).toHaveBeenCalledWith("high");
  });

  it("reports nothing for a dismissal that could not be saved", async () => {
    mockDismiss.mockResolvedValue(false);
    const { result } = renderHook(() => useHomePromoBanners());
    await waitFor(() => expect(result.current.banners).toHaveLength(2));

    await act(async () => {
      result.current.dismiss(result.current.banners[0]);
      await Promise.resolve();
    });

    expect(mockTrackDismissed).not.toHaveBeenCalled();
    // The card still goes away for this session.
    expect(result.current.banners.map((banner) => banner.id)).toEqual(["low"]);
  });

  it("reports the viewed card as the first of one, whatever the list holds", async () => {
    const { result } = renderHook(() => useHomePromoBanners());
    await waitFor(() => expect(result.current.banners).toHaveLength(2));

    // Home draws the first banner of the list.
    result.current.reportViewed(result.current.banners[0]);

    expect(mockTrackViewed).toHaveBeenCalledWith({
      bannerId: result.current.banners[0].id,
      position: 0,
      bannerCount: 1,
    });
  });

  it("reports nothing while the privacy shield covers the app", async () => {
    mockIsShieldVisible.mockReturnValue(true);
    const { result } = renderHook(() => useHomePromoBanners());
    await waitFor(() => expect(result.current.banners).toHaveLength(2));

    result.current.reportViewed(result.current.banners[0]);

    expect(mockTrackViewed).not.toHaveBeenCalled();
  });

  describe("opening the app again", () => {
    let onAppState: (state: AppStateStatus) => void = () => {};
    let onShieldHidden: () => void = () => {};
    let now = 0;

    beforeEach(() => {
      now = 1_000_000;
      jest.spyOn(Date, "now").mockImplementation(() => now);
      jest
        .spyOn(AppState, "addEventListener")
        .mockImplementation((_type, listener) => {
          onAppState = listener as (state: AppStateStatus) => void;
          return { remove: jest.fn() } as ReturnType<
            typeof AppState.addEventListener
          >;
        });
      mockOnShieldHidden.mockImplementation((listener: () => void) => {
        onShieldHidden = listener;
        return jest.fn();
      });
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("counts the cards as viewed again after a stay in the background", async () => {
      const { result } = renderHook(() => useHomePromoBanners());
      await waitFor(() => expect(result.current.banners).toHaveLength(2));
      const keyBefore = result.current.viewCheckKey;

      act(() => {
        onAppState("background");
        now += PROMO_BANNER_REOPEN_MS;
        onAppState("active");
      });

      // Not before the lock decision, which the shield waits for.
      expect(resetPromoBannerViews).not.toHaveBeenCalled();
      expect(result.current.viewCheckKey).toBe(keyBefore);

      act(() => onShieldHidden());

      expect(resetPromoBannerViews).toHaveBeenCalledTimes(1);
      expect(result.current.viewCheckKey).toBe(keyBefore + 1);
    });

    it("does not for a short trip to the background", async () => {
      const { result } = renderHook(() => useHomePromoBanners());
      await waitFor(() => expect(result.current.banners).toHaveLength(2));
      const keyBefore = result.current.viewCheckKey;

      // On Android, the in-app browser or a system dialog.
      act(() => {
        onAppState("background");
        now += 5000;
        onAppState("active");
        onShieldHidden();
      });

      expect(resetPromoBannerViews).not.toHaveBeenCalled();
      // The cards are still checked, and the seen set drops the repeat.
      expect(result.current.viewCheckKey).toBe(keyBefore + 1);
    });

    it("measures the stay from the first time the app left", async () => {
      const { result } = renderHook(() => useHomePromoBanners());
      await waitFor(() => expect(result.current.banners).toHaveLength(2));

      // Back in the background before the shield lifted.
      act(() => {
        onAppState("background");
        now += PROMO_BANNER_REOPEN_MS - 1000;
        onAppState("active");
        onAppState("background");
        now += 1000;
        onAppState("active");
        onShieldHidden();
      });

      expect(resetPromoBannerViews).toHaveBeenCalledTimes(1);
    });

    it("does not for a pause that never left the app", async () => {
      const { result } = renderHook(() => useHomePromoBanners());
      await waitFor(() => expect(result.current.banners).toHaveLength(2));

      // The control center, or a system prompt on iOS.
      act(() => {
        onAppState("inactive");
        now += PROMO_BANNER_REOPEN_MS;
        onAppState("active");
        onShieldHidden();
      });

      expect(resetPromoBannerViews).not.toHaveBeenCalled();
    });
  });

  it("asks for another look at the cards on request", async () => {
    const { result } = renderHook(() => useHomePromoBanners());
    await waitFor(() => expect(result.current.banners).toHaveLength(2));
    const keyBefore = result.current.viewCheckKey;

    act(() => result.current.recheckViewed());

    expect(result.current.viewCheckKey).toBe(keyBefore + 1);
  });
});
