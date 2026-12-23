/**
 * Whether a URL points at an SVG, by its path's extension. A query string or
 * fragment is ignored.
 */
export const isSvgUrl = (url: string): boolean =>
  /\.svg$/i.test(url.split(/[?#]/)[0]);
