import { renderHook } from "@testing-library/react-native";
import { PromoBanner } from "helpers/promoBanner";
import { validPayload } from "helpers/promoBanner/fixtures";
import {
  getBannerPageArtUrls,
  resetPrefetchedBannerPageArt,
  usePrefetchBannerPageArt,
} from "hooks/usePrefetchBannerPageArt";
import { Image } from "react-native";

type ShowcasePage = NonNullable<PromoBanner["page"]>;

const samplePage = validPayload.page as ShowcasePage;

const makeBanner = (id: string, page?: ShowcasePage): PromoBanner =>
  ({
    ...validPayload,
    id,
    page,
    priority: 0,
    networks: ["PUBLIC"],
    dismissible: true,
    translations: {},
  }) as PromoBanner;

const WAVE = "https://banners.example.org/ethena/wave.png";
const COINS = "https://banners.example.org/ethena/coins.png";

describe("usePrefetchBannerPageArt", () => {
  let prefetch: jest.SpyInstance;

  beforeEach(() => {
    resetPrefetchedBannerPageArt();
    prefetch = jest.spyOn(Image, "prefetch").mockResolvedValue(true);
  });

  afterEach(() => {
    prefetch.mockRestore();
  });

  it("lists the theme image, the backdrop and the hero image", () => {
    const page: ShowcasePage = {
      ...samplePage,
      theme: {
        type: "image",
        image_url: "https://banners.example.org/ethena/page.png",
        background_color: "#000000",
        text: "light",
      },
    };

    expect(getBannerPageArtUrls(makeBanner("ethena", page))).toEqual([
      "https://banners.example.org/ethena/page.png",
      WAVE,
      COINS,
    ]);
  });

  it("lists nothing for a banner with no page", () => {
    expect(getBannerPageArtUrls(makeBanner("link"))).toEqual([]);
  });

  it("fetches each shown banner's art once", () => {
    const banners = [makeBanner("ethena", samplePage)];
    const { rerender } = renderHook(
      ({ shown }: { shown: PromoBanner[] }) => usePrefetchBannerPageArt(shown),
      { initialProps: { shown: banners } },
    );

    expect(prefetch.mock.calls.map(([url]) => url)).toEqual([WAVE, COINS]);

    // The flag poll hands Home new banner objects with the same art.
    rerender({ shown: [makeBanner("ethena", samplePage)] });
    expect(prefetch).toHaveBeenCalledTimes(2);
  });

  it("leaves an svg to the page", () => {
    const page: ShowcasePage = {
      ...samplePage,
      hero: {
        ...samplePage.hero,
        backdrop_url: undefined,
        image_url: "https://banners.example.org/blend/logo.svg",
      },
    };

    renderHook(() => usePrefetchBannerPageArt([makeBanner("blend", page)]));

    expect(prefetch).not.toHaveBeenCalled();
  });

  it("tries again after a fetch that failed", async () => {
    prefetch.mockRejectedValueOnce(new Error("offline"));
    const { rerender } = renderHook(
      ({ shown }: { shown: PromoBanner[] }) => usePrefetchBannerPageArt(shown),
      { initialProps: { shown: [makeBanner("ethena", samplePage)] } },
    );
    await Promise.resolve();
    await Promise.resolve();

    rerender({ shown: [makeBanner("ethena", samplePage)] });

    // The backdrop failed the first time, so it is asked for again.
    expect(prefetch.mock.calls.map(([url]) => url)).toEqual([
      WAVE,
      COINS,
      WAVE,
    ]);
  });
});
