import { isSvgUrl } from "helpers/isSvgUrl";

describe("isSvgUrl", () => {
  it.each([
    "https://example.com/icon.svg",
    "https://example.com/icon.SVG",
    "https://example.com/icon.svg?v=2",
    "https://example.com/icon.svg#icon",
    "https://example.com/icon.svg?v=2#icon",
  ])("is true for %s", (url) => {
    expect(isSvgUrl(url)).toBe(true);
  });

  it.each([
    "https://example.com/icon.png",
    "https://example.com/svg.png",
    "https://example.com/svg/icon.png",
    "https://example.com/icon.png?file=a.svg",
    "https://example.com/icon.png#a.svg",
  ])("is false for %s", (url) => {
    expect(isSvgUrl(url)).toBe(false);
  });
});
