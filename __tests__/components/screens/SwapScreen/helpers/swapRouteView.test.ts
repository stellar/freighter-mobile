import { Asset, Networks } from "@stellar/stellar-sdk";
import { logos } from "assets/logos";
import BigNumber from "bignumber.js";
import {
  buildSwapRouteView,
  formatRouteShare,
} from "components/screens/SwapScreen/helpers/swapRouteView";
import { DestinationTokenDescriptor } from "components/screens/SwapScreen/helpers/types";
import {
  DiscoverProtocol,
  SwapHop,
  SwapRoute,
  TokenTypeWithCustomToken,
} from "config/types";
import type { HeldBalanceItem } from "hooks/useBalancesList";

const ICONS = "https://icons.example/protocol-icons";

const USDC = "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const EURC = "EURC:GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2";
const CONTRACT = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const OTHER_CONTRACT =
  "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";

const protocol = (name: string, iconUrl: string): DiscoverProtocol => ({
  name,
  iconUrl,
  description: "",
  websiteUrl: `https://${name.toLowerCase()}.example`,
  tags: [],
  isTrending: false,
});

const PROTOCOLS = [
  protocol("Aquarius", "https://icons.example/aquarius.png"),
  protocol("SushiSwap", "https://icons.example/sushiswap.png"),
  protocol("Soroswap", "https://icons.example/soroswap.png"),
];

const hop = (
  venue: string,
  from: string,
  to: string,
  pool?: string,
): SwapHop => ({ venue, from, to, ...(pool ? { pool } : {}) });

const route = (paths: SwapRoute["paths"], source = "lifi"): SwapRoute => ({
  source,
  fromAmount: "100",
  toAmount: "37",
  paths,
  fees: [],
});

const build = (r: SwapRoute | null, balanceItems: HeldBalanceItem[] = []) =>
  buildSwapRouteView({
    route: r,
    protocols: PROTOCOLS,
    balanceItems,
  });

describe("formatRouteShare", () => {
  it.each([
    ["0.32", "32%"],
    ["1", "100%"],
    ["0.325", "33%"],
    ["0.004", "<1%"],
    // Under 1% never rounds up to "1%", as on the extension.
    ["0.006", "<1%"],
  ])("formats %s as %s", (share, expected) => {
    expect(formatRouteShare(share)).toBe(expected);
  });

  it.each(["0", "", "abc", "-0.1"])("returns null for %p", (share) => {
    expect(formatRouteShare(share)).toBeNull();
  });
});

describe("buildSwapRouteView", () => {
  it("returns null with no route or no paths", () => {
    expect(build(null)).toBeNull();
    expect(build(route([]))).toBeNull();
    expect(build(route([{ share: "1", hops: [] }]))).toBeNull();
    // Backend-v2 serialises a nil slice as null, not [].
    expect(
      build({ ...route([]), paths: [{ share: "1", hops: null }] } as never),
    ).toBeNull();
    expect(build({ ...route([]), paths: null } as never)).toBeNull();
  });

  it("formats each split path's share and counts its hops as pools", () => {
    const view = build(
      route([
        {
          share: "0.7",
          hops: [
            hop("Aquarius", "XLM", EURC, "p1"),
            hop("SushiSwap", EURC, USDC, "p2"),
          ],
        },
        { share: "0.3", hops: [hop("Soroswap", "XLM", USDC, "p3")] },
      ]),
    );

    expect(view?.paths.map((p) => p.share)).toEqual(["70%", "30%"]);
    expect(view?.paths.map((p) => p.poolCount)).toEqual([2, 1]);
    expect(view?.paths[0].tokens.map((t) => t.code)).toEqual([
      "XLM",
      "EURC",
      "USDC",
    ]);
    expect(view?.from.code).toBe("XLM");
    expect(view?.to.code).toBe("USDC");
  });

  it("gives each hop its estimated output in the token it buys", () => {
    const view = build(
      route([
        {
          share: "1",
          hops: [
            { ...hop("Soroswap", "XLM", EURC, "p1"), toAmount: "1032.5" },
            { ...hop("Aquarius", EURC, USDC, "p2"), toAmount: "24.4500000" },
          ],
        },
      ]),
    );

    expect(view?.paths[0].amounts).toEqual(["1,032.50 EURC", "24.45 USDC"]);
  });

  it("shows no hop amounts on a path where any hop lacks one", () => {
    const view = build(
      route([
        {
          share: "1",
          hops: [
            { ...hop("Soroswap", "XLM", EURC, "p1"), toAmount: "10" },
            hop("Aquarius", EURC, USDC, "p2"),
          ],
        },
      ]),
    );

    expect(view?.paths[0].amounts).toBeNull();
  });

  it("lists each venue once across paths, in first-seen order", () => {
    const view = build(
      route([
        {
          share: "0.5",
          hops: [
            hop("Aquarius", "XLM", EURC, "p1"),
            hop("Aquarius", EURC, USDC, "p2"),
          ],
        },
        {
          share: "0.5",
          hops: [
            hop("Soroswap", "XLM", EURC, "p3"),
            hop("aquarius", EURC, USDC, "p4"),
          ],
        },
      ]),
    );

    expect(view?.providers.map((p) => p.name)).toEqual([
      "Aquarius",
      "Soroswap",
    ]);
    // A path row shows one icon per hop, repeats included.
    expect(view?.paths[0].hopVenues.map((v) => v.name)).toEqual([
      "Aquarius",
      "Aquarius",
    ]);
  });

  it("gives a venue /protocols lists that entry's name and icon, matching case-insensitively", () => {
    const view = build(
      route([{ share: "1", hops: [hop(" sushiswap ", "XLM", USDC, "p1")] }]),
    );

    expect(view?.providers).toEqual([
      { name: "SushiSwap", iconUrl: "https://icons.example/sushiswap.png" },
    ]);
  });

  it("gives an unlisted venue no icon when the hop carries none", () => {
    const view = build(
      route([{ share: "1", hops: [hop("Unknown DEX", "XLM", USDC)] }]),
    );

    expect(view?.providers).toEqual([{ name: "Unknown DEX" }]);
    expect(view?.providers[0].iconUrl).toBeUndefined();
  });

  it("prefers a listed venue's catalog icon over the hop's", () => {
    const view = buildSwapRouteView({
      route: route([
        {
          share: "1",
          hops: [
            {
              ...hop("stellarbroker", "XLM", USDC, "p1"),
              icon: `${ICONS}/stellarbroker.png`,
            },
          ],
        },
      ]),
      protocols: [protocol("StellarBroker", `${ICONS}/stellar-broker.png`)],
      balanceItems: [],
    });

    expect(view?.providers).toEqual([
      {
        name: "StellarBroker",
        iconUrl: `${ICONS}/stellar-broker.png`,
      },
    ]);
  });

  it("uses the hop's icon for an unlisted venue instead of deriving one", () => {
    const view = build(
      route([
        {
          share: "1",
          hops: [
            {
              ...hop("Curve", "XLM", USDC),
              icon: "https://icons.example/hop/curve.png",
            },
          ],
        },
      ]),
    );

    const curve = {
      name: "Curve",
      iconUrl: "https://icons.example/hop/curve.png",
    };
    expect(view?.paths[0].hopVenues).toEqual([curve]);
    expect(view?.providers).toEqual([curve]);
  });

  it("falls through a listed venue's empty catalog icon to the hop's icon", () => {
    const view = buildSwapRouteView({
      route: route([
        {
          share: "1",
          hops: [
            {
              ...hop("curve", "XLM", USDC, "p1"),
              icon: "https://icons.example/hop/curve.png",
            },
          ],
        },
      ]),
      protocols: [protocol("Curve", "")],
      balanceItems: [],
    });

    expect(view?.providers).toEqual([
      { name: "Curve", iconUrl: "https://icons.example/hop/curve.png" },
    ]);
  });

  it("keeps the Stellar logo for stellar-dex even if a hop carries an icon", () => {
    const view = build(
      route([
        {
          share: "1",
          hops: [
            {
              ...hop("stellar-dex", "XLM", USDC),
              icon: "https://icons.example/hop/stellar-dex.png",
            },
          ],
        },
      ]),
    );

    expect(view?.providers).toEqual([
      { name: "Stellar DEX", iconSource: logos.stellar },
    ]);
  });

  it("names the classic stellar-dex venue and gives it the Stellar logo", () => {
    const view = build(
      route([{ share: "1", hops: [hop("stellar-dex", "XLM", USDC)] }]),
    );

    expect(view?.providers).toEqual([
      { name: "Stellar DEX", iconSource: logos.stellar },
    ]);
    expect(view?.paths[0].hopVenues).toEqual(view?.providers);
  });

  it("classic stand-in: one path at 100% with no pool count", () => {
    const view = build(
      route(
        [{ share: "1", hops: [hop("stellar-dex", "XLM", USDC)] }],
        "classic",
      ),
    );

    expect(view?.paths).toHaveLength(1);
    expect(view?.paths[0].share).toBe("100%");
    expect(view?.paths[0].poolCount).toBeNull();
  });

  it("counts only the hops that go through a pool", () => {
    const view = build(
      route([
        {
          share: "1",
          hops: [
            hop("Aquarius", "XLM", "AQUA", "p1"),
            hop("stellar-dex", "AQUA", USDC),
          ],
        },
      ]),
    );

    expect(view?.paths[0].poolCount).toBe(1);
  });

  it("shows an unheld contract token shortened, and a held one by its code", () => {
    const held = {
      id: `HELD:${CONTRACT}`,
      tokenCode: "HELD",
      contractId: CONTRACT,
      tokenType: TokenTypeWithCustomToken.CUSTOM_TOKEN,
      total: new BigNumber(1),
    } as unknown as HeldBalanceItem;
    const view = build(
      route([
        {
          share: "1",
          hops: [
            hop("Soroswap", CONTRACT, OTHER_CONTRACT, "p1"),
            hop("Aquarius", OTHER_CONTRACT, USDC, "p2"),
          ],
        },
      ]),
      [held],
    );

    const [first, middle] = view!.paths[0].tokens;
    expect(first.code).toBe("HELD");
    expect(middle.code).toBe("CCW6...MI75");
    expect(middle.token).toEqual({
      type: TokenTypeWithCustomToken.CUSTOM_TOKEN,
      code: "CCW6...MI75",
      issuer: { key: OTHER_CONTRACT },
    });
  });

  it("names and pictures an unheld middle token from the token lists", () => {
    const view = buildSwapRouteView({
      route: route([
        {
          share: "1",
          hops: [
            hop("Soroswap", "XLM", OTHER_CONTRACT, "p1"),
            hop("Aquarius", OTHER_CONTRACT, USDC, "p2"),
          ],
        },
      ]),
      protocols: PROTOCOLS,
      balanceItems: [],
      tokenLists: [
        {
          code: "LIST",
          issuer: "",
          contract: OTHER_CONTRACT,
          domain: "list.example",
          icon: "https://icons.example/list.png",
          decimals: 7,
        },
      ],
      networkPassphrase: Networks.PUBLIC,
    });

    const middle = view!.paths[0].tokens[1];
    expect(middle.code).toBe("LIST");
    expect(middle.iconUrl).toBe("https://icons.example/list.png");
  });

  it("falls back past an empty list code to the shortened contract ID", () => {
    const view = buildSwapRouteView({
      route: route([
        {
          share: "1",
          hops: [
            hop("Soroswap", "XLM", OTHER_CONTRACT, "p1"),
            hop("Aquarius", OTHER_CONTRACT, USDC, "p2"),
          ],
        },
      ]),
      protocols: PROTOCOLS,
      balanceItems: [],
      tokenLists: [
        {
          code: "",
          issuer: "",
          contract: OTHER_CONTRACT,
          domain: "",
          icon: "",
          decimals: 7,
        },
      ],
    });

    expect(view!.paths[0].tokens[1].code).toMatch(/\.\.\./);
  });

  it("gives a classic middle hop its token-list icon", () => {
    const EURC_ISSUER =
      "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2";
    const view = buildSwapRouteView({
      route: route([
        {
          share: "1",
          hops: [
            hop("stellar-dex", "XLM", `EURC:${EURC_ISSUER}`),
            hop("stellar-dex", `EURC:${EURC_ISSUER}`, USDC),
          ],
        },
      ]),
      protocols: PROTOCOLS,
      balanceItems: [],
      tokenLists: [
        {
          code: "EURC",
          issuer: EURC_ISSUER,
          contract: "",
          domain: "",
          icon: "https://icons.example/eurc.png",
          decimals: 7,
        },
      ],
    });

    expect(view!.paths[0].tokens[1].iconUrl).toBe(
      "https://icons.example/eurc.png",
    );
  });

  it("names a venue after the first /protocols entry that matches it", () => {
    const view = buildSwapRouteView({
      route: route([
        { share: "1", hops: [hop("soroswap", "XLM", USDC, "p1")] },
      ]),
      protocols: [
        protocol("Soroswap", "https://icons.example/first.png"),
        protocol("soroswap ", "https://icons.example/second.png"),
      ],
      balanceItems: [],
    });

    expect(view!.paths[0].hopVenues[0]).toMatchObject({
      name: "Soroswap",
      iconUrl: "https://icons.example/first.png",
    });
  });

  it("names XLM's own contract as XLM", () => {
    const xlmContract = Asset.native().contractId(Networks.PUBLIC);
    const view = buildSwapRouteView({
      route: route([
        {
          share: "1",
          hops: [
            hop("Soroswap", OTHER_CONTRACT, xlmContract, "p1"),
            hop("Aquarius", xlmContract, USDC, "p2"),
          ],
        },
      ]),
      protocols: PROTOCOLS,
      balanceItems: [],
      networkPassphrase: Networks.PUBLIC,
    });

    const middle = view!.paths[0].tokens[1];
    expect(middle.code).toBe("XLM");
    expect(middle.token).toEqual({ type: "native", code: "XLM" });
  });

  it("names and pictures the destination token from its descriptor", () => {
    const destination = {
      id: `DEST:${OTHER_CONTRACT}`,
      tokenCode: "DEST",
      issuer: OTHER_CONTRACT,
      iconUrl: "https://icons.example/dest.png",
    } as DestinationTokenDescriptor;
    const view = buildSwapRouteView({
      route: route([
        { share: "1", hops: [hop("Soroswap", "XLM", OTHER_CONTRACT, "p1")] },
      ]),
      protocols: PROTOCOLS,
      balanceItems: [],
      destination,
    });

    expect(view?.to.code).toBe("DEST");
    expect(view?.to.iconUrl).toBe("https://icons.example/dest.png");
  });
});
