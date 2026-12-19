import { act, renderHook } from "@testing-library/react-native";
import { poolPosition, supplyRow } from "__tests__/support/positionFixtures";
import { setLoadedPositions } from "__tests__/support/positionsStore";
import { BigNumber } from "bignumber.js";
import { AwaitedPositionChange } from "components/screens/PositionsScreen/helpers/awaitedPositionChange";
import { HOME_TOTAL_PARTIAL_WAIT_MS, NETWORKS } from "config/constants";
import { PricedBalanceMap } from "config/types";
import { clearAccountData, useAuthenticationStore } from "ducks/auth";
import { balancesKeyFor, useBalancesStore } from "ducks/balances";
import { positionsKeyFor, usePositionsStore } from "ducks/positions";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { sumVisibleFiatTotals } from "helpers/balances";
import { useTotalBalance } from "hooks/useTotalBalance";

const PK_A = "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM";
const PK_B = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC_ID = `USDC:${PK_B}`;
const SPAM_ID = "SPAM:GBDVX4VELCDSQ54KQJYTNHXAHFLBCA77ZY2USQBM4CSHDAD2NQMLQ5AE";

jest.mock("hooks/useGetActiveAccount", () => ({
  __esModule: true,
  default: () => ({
    account: {
      publicKey: "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM",
    },
  }),
}));

/** $795.10 of tokens. */
const pricedBalances = (): PricedBalanceMap =>
  ({
    XLM: { fiatTotal: new BigNumber("500") },
    [USDC_ID]: { fiatTotal: new BigNumber("295.10") },
  }) as unknown as PricedBalanceMap;

/** $642.22 of positions. */
const POSITIONS = [
  poolPosition({
    poolId: "POOL_A",
    suppliedUsd: 500,
    netUsd: 480,
    supply: [supplyRow({ usdValue: 500 })],
  }),
  poolPosition({
    poolId: "POOL_B",
    suppliedUsd: 142.22,
    netUsd: 142.22,
    supply: [supplyRow({ usdValue: 142.22 })],
  }),
];

const setTokens = ({
  publicKey = PK_A,
  network = NETWORKS.PUBLIC,
  balances = pricedBalances(),
}: {
  publicKey?: string;
  network?: NETWORKS;
  balances?: PricedBalanceMap;
} = {}) =>
  act(() => {
    useBalancesStore.setState({
      pricedBalances: balances,
      loadedKey: balancesKeyFor(publicKey, network),
      isFunded: true,
    });
  });

const setPositions = (network: NETWORKS = NETWORKS.PUBLIC) =>
  act(() => {
    setLoadedPositions(POSITIONS, { publicKey: PK_A, network });
  });

const setFlags = (flags: {
  isInitialized?: boolean;
  positions_enabled?: boolean;
}) =>
  act(() => {
    useRemoteConfigStore.setState(flags);
  });

const awaitedChange = (publicKey: string): AwaitedPositionChange => ({
  kind: "deposit",
  publicKey,
  network: NETWORKS.PUBLIC,
  poolId: "POOL_A",
  assetId: "USDC",
  barTokens: null,
  expiresAt: Date.now() + 30000,
});

const advance = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

const figure = (total: { totalUsd: BigNumber | null }) =>
  total.totalUsd?.toFixed(2) ?? null;

describe("useTotalBalance", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useAuthenticationStore.setState({ network: NETWORKS.PUBLIC });
    useRemoteConfigStore.setState({
      isInitialized: true,
      positions_enabled: true,
    });
    useBalancesStore.setState({
      pricedBalances: {},
      hiddenTokenIds: [],
      isFunded: true,
      isLoading: false,
      error: null,
      errorKey: null,
      loadedKey: null,
    });
    usePositionsStore.setState({
      fetchedKey: null,
      positions: [],
      hasLoaded: false,
      isLoading: false,
      error: null,
      awaitedChange: null,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const renderTotal = () => renderHook(() => useTotalBalance());

  it("shimmers while nothing is in", () => {
    const { result } = renderTotal();

    expect(result.current).toEqual({
      look: "loading",
      totalUsd: null,
      reasons: [],
    });
  });

  it("waits 2 s for positions once tokens are in, then shows the tokens figure loading", () => {
    setTokens();
    const { result } = renderTotal();

    expect(result.current.look).toBe("loading");

    advance(HOME_TOTAL_PARTIAL_WAIT_MS - 1);
    expect(result.current.look).toBe("loading");

    advance(1);
    expect(result.current.look).toBe("partialLoading");
    expect(figure(result.current)).toBe("795.10");
    expect(result.current.reasons).toEqual(["positions_loading"]);
  });

  it("adds positions once they land, and keeps the same total through a poll", () => {
    setTokens();
    const { result } = renderTotal();
    advance(HOME_TOTAL_PARTIAL_WAIT_MS);

    setPositions();

    expect(result.current.look).toBe("complete");
    expect(figure(result.current)).toBe("1437.32");
    expect(result.current.reasons).toEqual([]);

    const shown = result.current;
    act(() => {
      usePositionsStore.setState({ isLoading: true });
      useBalancesStore.setState({ isLoading: true });
    });

    expect(result.current).toBe(shown);
  });

  it("shimmers again when an account switch clears the balances, never showing the positions alone", () => {
    setTokens();
    setPositions();
    const { result } = renderTotal();
    expect(result.current.look).toBe("complete");
    advance(HOME_TOTAL_PARTIAL_WAIT_MS);

    // The switch clears the data while this account is still on screen.
    act(() => {
      clearAccountData({ keepAccountsFiatTotals: true });
    });

    expect(result.current).toEqual({
      look: "loading",
      totalUsd: null,
      reasons: [],
    });

    // Like a fresh load: the positions alone show only past a new wait.
    advance(HOME_TOTAL_PARTIAL_WAIT_MS - 1);
    expect(result.current.look).toBe("loading");
    advance(1);
    expect(result.current.look).toBe("partialLoading");
    expect(figure(result.current)).toBe("642.22");
  });

  it("shimmers again when an account switch clears a failed tokens part", () => {
    setPositions();
    act(() => {
      useBalancesStore.setState({
        error: "Network error",
        errorKey: balancesKeyFor(PK_A, NETWORKS.PUBLIC),
      });
    });
    const { result } = renderTotal();
    expect(result.current.look).toBe("partial");

    act(() => {
      clearAccountData({ keepAccountsFiatTotals: true });
    });

    expect(result.current.look).toBe("loading");
  });

  it("counts flags still loading as positions not in, never as a tokens-only total", () => {
    setFlags({ isInitialized: false, positions_enabled: false });
    setTokens();
    const { result } = renderTotal();

    expect(result.current.look).toBe("loading");

    advance(HOME_TOTAL_PARTIAL_WAIT_MS);
    expect(result.current.look).toBe("partialLoading");
    expect(result.current.reasons).toEqual(["positions_loading"]);

    setFlags({ isInitialized: true, positions_enabled: false });

    expect(result.current.look).toBe("complete");
    expect(figure(result.current)).toBe("795.10");
  });

  it("shows positions turned on mid-session as loading in place, without a shimmer or a wait", () => {
    setFlags({ positions_enabled: false });
    setTokens();
    const { result } = renderTotal();

    expect(result.current.look).toBe("complete");
    expect(jest.getTimerCount()).toBe(0);

    setFlags({ positions_enabled: true });

    expect(result.current.look).toBe("partialLoading");
    expect(figure(result.current)).toBe("795.10");
    expect(result.current.reasons).toEqual(["positions_loading"]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("never shows another account's or network's balances", () => {
    setTokens({ publicKey: PK_B });
    const { result } = renderTotal();

    expect(result.current).toEqual({
      look: "loading",
      totalUsd: null,
      reasons: [],
    });

    setTokens({ network: NETWORKS.TESTNET });

    expect(result.current).toEqual({
      look: "loading",
      totalUsd: null,
      reasons: [],
    });
  });

  it("shows positions updating only for an awaited change of this account and network", () => {
    setTokens();
    setPositions();
    act(() => {
      usePositionsStore.setState({ awaitedChange: awaitedChange(PK_A) });
    });
    const { result } = renderTotal();

    expect(result.current.look).toBe("partialLoading");
    expect(figure(result.current)).toBe("1437.32");
    expect(result.current.reasons).toEqual(["positions_updating"]);

    act(() => {
      usePositionsStore.setState({ awaitedChange: awaitedChange(PK_B) });
    });

    expect(result.current.look).toBe("complete");
    expect(result.current.reasons).toEqual([]);
  });

  it("returns the same total when a poll brings an equal balances map", () => {
    setTokens();
    setPositions();
    const { result } = renderTotal();
    const shown = result.current;

    act(() => {
      useBalancesStore.setState({ pricedBalances: pricedBalances() });
    });

    expect(result.current).toBe(shown);
  });

  it("drops the wait's timer on unmount", () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation();
    setTokens();
    const { unmount } = renderTotal();
    expect(jest.getTimerCount()).toBe(1);

    unmount();
    expect(jest.getTimerCount()).toBe(0);

    jest.advanceTimersByTime(HOME_TOTAL_PARTIAL_WAIT_MS);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("shows $0.00 on testnet, without adding positions", () => {
    act(() => {
      useAuthenticationStore.setState({ network: NETWORKS.TESTNET });
    });
    setTokens({
      network: NETWORKS.TESTNET,
      balances: {
        XLM: { fiatTotal: undefined },
      } as unknown as PricedBalanceMap,
    });
    setPositions(NETWORKS.TESTNET);
    const { result } = renderTotal();

    expect(result.current.look).toBe("complete");
    expect(figure(result.current)).toBe("0.00");
  });

  it("reads failed parts only for this account and network", () => {
    setPositions();
    act(() => {
      useBalancesStore.setState({
        error: "Network error",
        errorKey: balancesKeyFor(PK_A, NETWORKS.PUBLIC),
      });
    });
    const { result } = renderTotal();

    expect(result.current.look).toBe("partial");
    expect(figure(result.current)).toBe("642.22");
    expect(result.current.reasons).toEqual(["tokens_failed"]);

    act(() => {
      useBalancesStore.setState({
        errorKey: balancesKeyFor(PK_A, NETWORKS.TESTNET),
      });
    });
    // The tokens part left for loading, as when the data is cleared: it
    // waits again before showing the positions alone.
    expect(result.current.look).toBe("loading");
    advance(HOME_TOTAL_PARTIAL_WAIT_MS);
    expect(result.current.reasons).toEqual(["tokens_loading"]);

    setTokens();
    act(() => {
      usePositionsStore.setState({
        fetchedKey: positionsKeyFor(PK_A, NETWORKS.PUBLIC),
        positions: [],
        hasLoaded: false,
        error: "Failed to fetch positions",
      });
    });
    expect(result.current.look).toBe("partial");
    expect(figure(result.current)).toBe("795.10");
    expect(result.current.reasons).toEqual(["positions_failed"]);
  });

  it("makes its tokens part the same sum as the account.funded detection", () => {
    setFlags({ positions_enabled: false });
    const balances = {
      ...pricedBalances(),
      [SPAM_ID]: { fiatTotal: new BigNumber("1000000") },
      UNPRICED: { fiatTotal: undefined },
    } as unknown as PricedBalanceMap;
    setTokens({ balances });
    act(() => {
      useBalancesStore.setState({ hiddenTokenIds: [SPAM_ID] });
    });
    const { result } = renderTotal();

    const detection = sumVisibleFiatTotals(balances, [SPAM_ID]);
    expect(result.current.look).toBe("complete");
    expect(result.current.totalUsd?.isEqualTo(detection.total)).toBe(true);
    expect(figure(result.current)).toBe("795.10");
  });
});
