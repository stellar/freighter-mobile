import { isSvgUrl } from "components/promoBanner/BannerRemoteImage";
import { PromoBanner } from "helpers/promoBanner";
import { useEffect } from "react";
import { Image } from "react-native";

// URLs already asked for in this session.
const requested = new Set<string>();

/**
 * The art on a page's first screen: the theme image, the hero backdrop and
 * the hero image. Item icons sit under the fold and load with the page.
 */
export const getBannerPageArtUrls = (banner: PromoBanner): string[] => {
  const { page } = banner;
  if (page?.type !== "showcase") {
    return [];
  }

  return [
    page.theme?.type === "image" ? page.theme.image_url : undefined,
    page.hero.backdrop_url,
    page.hero.image_url,
  ].filter((url): url is string => url !== undefined);
};

/**
 * Fetches the first-screen art of the banners Home shows, once per URL, so
 * a page opened from a card can draw it during its entrance. The art would
 * otherwise start loading when the page opens and appear after the entrance
 * has played. Only bitmaps are fetched: an SVG is drawn by react-native-svg,
 * which does not read the image cache.
 */
export const usePrefetchBannerPageArt = (banners: PromoBanner[]): void => {
  useEffect(() => {
    banners
      .flatMap(getBannerPageArtUrls)
      .filter((url) => !isSvgUrl(url) && !requested.has(url))
      .forEach((url) => {
        requested.add(url);
        // A failed fetch is not reported: the page loads the art itself.
        Image.prefetch(url).catch(() => {
          requested.delete(url);
        });
      });
  }, [banners]);
};

/** Forgets what was fetched. For tests. */
export const resetPrefetchedBannerPageArt = (): void => requested.clear();
