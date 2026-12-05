import { SwapRoute } from "config/types";
import { swapQuoteProps } from "services/analytics/swapQuote";

const route = (source: string, paths: string[][]): SwapRoute => ({
  source,
  fromAmount: "10",
  toAmount: "9.5",
  fees: [],
  paths: paths.map((venues) => ({
    share: "1",
    hops: venues.map((venue) => ({ venue, from: "XLM", to: "USDC" })),
  })),
});

describe("swapQuoteProps", () => {
  it("returns no properties when no route is in hand", () => {
    expect(swapQuoteProps(undefined)).toStrictEqual({});
    expect(swapQuoteProps(null)).toStrictEqual({});
  });

  it("reports a classic route as stellar-dex", () => {
    expect(swapQuoteProps(route("classic", [["stellar-dex"]]))).toStrictEqual({
      quote_source: "classic",
      venues: ["stellar-dex"],
    });
  });

  it("dedupes venues across paths in first-seen order, keeping backend casing", () => {
    expect(
      swapQuoteProps(
        route("lifi", [
          ["Soroswap", "Aquarius"],
          ["Aquarius", "XOXNO"],
        ]),
      ),
    ).toStrictEqual({
      quote_source: "lifi",
      venues: ["Soroswap", "Aquarius", "XOXNO"],
    });
  });

  // Backend-v2 serialises a nil slice as null, not [].
  it("treats null paths and null hops as no hops", () => {
    const nullPaths = {
      ...route("lifi", []),
      paths: null,
    } as unknown as SwapRoute;
    expect(swapQuoteProps(nullPaths)).toStrictEqual({
      quote_source: "lifi",
      venues: [],
    });

    const nullHops = {
      ...route("lifi", []),
      paths: [{ share: "1", hops: null }],
    } as unknown as SwapRoute;
    expect(swapQuoteProps(nullHops)).toStrictEqual({
      quote_source: "lifi",
      venues: [],
    });
  });

  it("reports an empty venue list for a route with no hops", () => {
    expect(swapQuoteProps(route("lifi", []))).toStrictEqual({
      quote_source: "lifi",
      venues: [],
    });
    expect(swapQuoteProps(route("lifi", [[]]))).toStrictEqual({
      quote_source: "lifi",
      venues: [],
    });
  });
});
