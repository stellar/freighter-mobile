import { act, renderHook, waitFor } from "@testing-library/react-native";
import { NETWORKS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { usePromoBannerDismissalStore } from "ducks/promoBannerDismissal";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { PromoBanner } from "helpers/promoBanner";
import { validPayload } from "helpers/promoBanner/fixtures";
import {
  dismissPromoBanner,
  getDismissedPromoBannerIds,
} from "helpers/promoBannerDismissal";
import { useHomePromoBanners } from "hooks/useHomePromoBanners";

jest.mock("helpers/promoBannerDismissal", () => ({
  getDismissedPromoBannerIds: jest.fn(),
  dismissPromoBanner: jest.fn(),
}));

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
});
