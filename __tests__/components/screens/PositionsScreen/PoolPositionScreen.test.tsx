import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react-native";
import {
  findMockSheet,
  resetMockSheets,
} from "__tests__/support/bottomSheetMock";
import {
  expectFrozenSheetOpened,
  findFrozenSheet,
} from "__tests__/support/poolFrozenSheet";
import {
  NATIVE_SAC,
  OTHER_POOL_ID,
  POOL_ID,
  USDC_SAC,
  catalogPool,
  liquidityRead,
  poolPosition,
  supplyRow,
} from "__tests__/support/positionFixtures";
import {
  expectClosedItself,
  makeStackNavigation,
} from "__tests__/support/positionScreens";
import {
  setLoadedPositions,
  setPoolsCatalog,
} from "__tests__/support/positionsStore";
import { PoolPositionScreen } from "components/screens/PositionsScreen";
import { WithdrawLiquidityBottomSheet } from "components/screens/PositionsScreen/components/WithdrawLiquidityBottomSheet";
import { readWithdrawAvailable } from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { useBlendCatalogs } from "components/screens/PositionsScreen/hooks/usePositionsRefresh";
import { getThemeColors } from "config/colors";
import { DEFAULT_PADDING, NETWORKS } from "config/constants";
import { EARN_ROUTES, ROOT_NAVIGATOR_ROUTES } from "config/routes";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { useAuthenticationStore } from "ducks/auth";
import { useEarnStore } from "ducks/earn";
import { useHistoryStore } from "ducks/history";
import { usePositionsStore } from "ducks/positions";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { WithdrawLiquidityRead } from "helpers/blendLiquidity";
import { pxValue } from "helpers/dimensions";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { trackPositionsRowSelected } from "services/analytics/positions";

jest.mock("hooks/useGetActiveAccount", () => ({
  __esModule: true,
  default: () => ({ account: { publicKey: "GACCOUNT" } }),
}));

// Refreshing runs on focus, which needs a navigator.
jest.mock("components/screens/PositionsScreen/hooks/usePositionsRefresh");
jest.mock("services/analytics/positions");
jest.mock(
  "components/screens/PositionsScreen/helpers/withdrawLiquidity",
  () => ({
    ...jest.requireActual(
      "components/screens/PositionsScreen/helpers/withdrawLiquidity",
    ),
    readWithdrawAvailable: jest.fn(),
  }),
);
jest.mock("components/BottomSheet", () =>
  jest.requireActual("__tests__/support/bottomSheetMock"),
);

const mockRead = readWithdrawAvailable as jest.Mock;

const { track: mockTrack } = jest.requireMock("services/analytics/core");

const navigation = makeStackNavigation();

/** This screen closing itself, wherever it is in the stack. */
const closedItself = () => expectClosedItself(navigation, "pool-route");

const renderScreen = (poolId = POOL_ID) =>
  renderWithProviders(
    <PoolPositionScreen
      navigation={navigation as never}
      route={{ key: "pool-route", params: { poolId } } as never}
    />,
  );

describe("PoolPositionScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetMockSheets();
    usePositionsStore.getState().reset();
    useAuthenticationStore.setState({ network: NETWORKS.PUBLIC });
    useEarnStore.getState().resetEarn();
    // Deposits off, unless a test turns them on.
    useRemoteConfigStore.setState({
      isInitialized: true,
      positions_enabled: true,
      earn_deposit: false,
    });
  });

  it("shows the pool's total, its gain on principal and each supplied token", () => {
    setLoadedPositions();

    const { getByTestId, getByText } = renderScreen();

    expect(getByText("Blend")).toBeTruthy();
    expect(getByTestId("pool-position-name")).toHaveTextContent(
      "Fixed v2.1 Pool",
    );
    expect(getByTestId("pool-position-total")).toHaveTextContent("$800.12");
    expect(getByTestId("pool-position-gain")).toHaveTextContent(
      "+$0.12 (0.02%)",
    );
    expect(getByTestId("position-row-USDC-subtitle")).toHaveTextContent(
      "16.94% APY",
    );
    expect(getByTestId("position-row-USDC-value")).toHaveTextContent("$500.12");
    expect(getByTestId("position-row-USDC-amount")).toHaveTextContent(
      "500.1223 USDC",
    );
  });

  it("names native XLM as the wallet does", () => {
    setLoadedPositions([
      poolPosition({
        supply: [
          supplyRow({
            assetId: NATIVE_SAC,
            symbol: null,
            name: null,
            decimals: null,
            totalTokens: "15001223000",
          }),
        ],
      }),
    ]);

    const { getByText, getByTestId } = renderScreen();

    expect(getByText("Stellar Lumens")).toBeTruthy();
    expect(getByTestId("position-row-XLM-amount")).toHaveTextContent(
      "1,500.1223 XLM",
    );
  });

  it("opens a token's position, reporting the row and the pool details it shows", () => {
    setLoadedPositions();

    const { getByTestId } = renderScreen();
    fireEvent.press(getByTestId("position-row-USDC"));

    expect(trackPositionsRowSelected).toHaveBeenCalledWith({
      poolId: POOL_ID,
      protocol: "blend",
      assetCode: "USDC",
    });
    expect(mockTrack).toHaveBeenCalledWith("earn.pool_details_opened", {
      protocol: "blend",
      pool_id: POOL_ID,
      source: "position_row",
    });
    expect(navigation.navigate).toHaveBeenCalledWith(
      ROOT_NAVIGATOR_ROUTES.TOKEN_POSITION_SCREEN,
      {
        poolId: POOL_ID,
        assetId: poolPosition().supply![0].assetId,
        tokenCode: "USDC",
      },
    );
  });

  // The token's screen shows a pool's Overview only for Earn's pool.
  it("reports no pool details for a token in a pool Earn doesn't offer", () => {
    setLoadedPositions([
      poolPosition({ poolId: OTHER_POOL_ID, name: "YieldBlox" }),
    ]);

    const { getByTestId } = renderScreen(OTHER_POOL_ID);
    fireEvent.press(getByTestId("position-row-USDC"));

    expect(trackPositionsRowSelected).toHaveBeenCalledWith({
      poolId: OTHER_POOL_ID,
      protocol: "blend",
      assetCode: "USDC",
    });
    expect(mockTrack).not.toHaveBeenCalledWith(
      "earn.pool_details_opened",
      expect.anything(),
    );
    expect(navigation.navigate).toHaveBeenCalledWith(
      ROOT_NAVIGATOR_ROUTES.TOKEN_POSITION_SCREEN,
      expect.objectContaining({ poolId: OTHER_POOL_ID }),
    );
  });

  // A frozen pool takes no deposits, but what the account holds there can
  // still be withdrawn, so the warning is one quiet line, explaining the
  // card's Frozen badge.
  describe("a frozen pool", () => {
    beforeEach(() => {
      setLoadedPositions();
      setPoolsCatalog([catalogPool({ status: "FROZEN" })]);
    });

    it("says deposits are limited, under its figures and above its tokens", () => {
      const { getByTestId, getAllByText } = renderScreen();

      expect(getByTestId("earn-pool-frozen-notice")).toHaveTextContent(
        "Deposits temporarily limited",
      );
      expect(
        getAllByText(/^(Deposits temporarily limited|Supplied tokens)$/).map(
          (node) => node.props.children,
        ),
      ).toEqual(["Deposits temporarily limited", "Supplied tokens"]);
    });

    it("explains why in a sheet, and reports it", () => {
      const { getByTestId, getByText } = renderScreen();

      fireEvent.press(getByTestId("earn-pool-frozen-notice"));

      expectFrozenSheetOpened({
        poolId: POOL_ID,
        poolStatus: "FROZEN",
        source: "pool_card",
      });
      expect(getByText("Why can't I deposit?")).toBeTruthy();
    });

    it("closes the sheet with Got it", () => {
      const { getByTestId } = renderScreen();

      fireEvent.press(getByTestId("earn-pool-frozen-sheet-action"));

      expect(findFrozenSheet()?.ref.dismiss).toHaveBeenCalledTimes(1);
    });
  });

  describe("Deposit", () => {
    beforeEach(() => {
      useRemoteConfigStore.setState({ earn_deposit: true });
      setLoadedPositions();
    });

    it("opens Earn's token picker, as opened from the pool", () => {
      const { getByTestId } = renderScreen();

      fireEvent.press(getByTestId("pool-position-deposit"));

      expect(useEarnStore.getState().source).toBe("pool_card");
      expect(useEarnStore.getState().isPrefilledEntry).toBe(false);
      expect(navigation.navigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.EARN_STACK,
        { screen: EARN_ROUTES.EARN_TOKEN_PICKER_SCREEN },
      );
    });

    // The supplied tokens scroll under it, and the faded strip above it must
    // still let them scroll.
    it("is pinned to the bottom, out of the scrolling content", () => {
      const { getByTestId } = renderScreen();

      const footer = getByTestId("pool-position-cta");
      expect(within(footer).getByTestId("pool-position-deposit")).toBeTruthy();
      expect(footer.props.pointerEvents).toBe("box-none");
      expect(
        within(getByTestId("pool-position-screen")).queryByTestId(
          "pool-position-deposit",
        ),
      ).toBeNull();
    });

    // As Home's ways into Earn: the picker needs no catalog to open.
    it("is offered before the pool's status is known", () => {
      const { getByTestId } = renderScreen();

      expect(getByTestId("pool-position-deposit")).not.toBeDisabled();
    });

    it("isn't offered while deposits are off", () => {
      useRemoteConfigStore.setState({ earn_deposit: false });

      const { queryByTestId } = renderScreen();

      expect(queryByTestId("pool-position-cta")).toBeNull();
    });

    it("isn't offered for a pool Earn doesn't offer", () => {
      setLoadedPositions([poolPosition({ poolId: OTHER_POOL_ID })]);

      const { queryByTestId } = renderScreen(OTHER_POOL_ID);

      expect(queryByTestId("pool-position-cta")).toBeNull();
    });

    // As on a token's screen: Deposit stays in view, disabled, under the
    // line that says why, both pinned to the bottom.
    describe("in a frozen pool", () => {
      beforeEach(() => {
        setPoolsCatalog([catalogPool({ status: "FROZEN" })]);
      });

      it("disables Deposit under the notice, which leaves the content", () => {
        const { getByTestId } = renderScreen();

        expect(
          within(getByTestId("pool-position-cta")).getByTestId(
            "earn-pool-frozen-notice",
          ),
        ).toBeTruthy();
        expect(
          within(getByTestId("pool-position-screen")).queryByTestId(
            "earn-pool-frozen-notice",
          ),
        ).toBeNull();
        expect(getByTestId("pool-position-deposit")).toBeDisabled();

        fireEvent.press(getByTestId("pool-position-deposit"));
        expect(navigation.navigate).not.toHaveBeenCalled();
      });

      it("explains why in a sheet, as opened from the pool", () => {
        const { getByTestId } = renderScreen();

        fireEvent.press(getByTestId("earn-pool-frozen-notice"));

        expectFrozenSheetOpened({
          poolId: POOL_ID,
          poolStatus: "FROZEN",
          source: "pool_card",
        });
      });
    });
  });

  // The screen leaves the bottom inset to its content, so the last token ends
  // above the pinned Deposit, or above the home indicator without it.
  describe("bottom padding", () => {
    const noInsets = { top: 0, right: 0, bottom: 0, left: 0 };

    beforeEach(() => {
      jest.mocked(useSafeAreaInsets).mockReturnValue({
        ...noInsets,
        bottom: 34,
      });
      setLoadedPositions();
    });

    afterEach(() => {
      jest.mocked(useSafeAreaInsets).mockReturnValue(noInsets);
    });

    const paddingBottom = (screen: ReturnType<typeof renderScreen>) =>
      screen.getByTestId("pool-position-screen").props.contentContainerStyle
        .paddingBottom;

    // The footer pads itself past the home indicator, and grows with the
    // frozen line or larger text.
    it("makes room for Deposit's footer, as tall as it measures", () => {
      useRemoteConfigStore.setState({ earn_deposit: true });
      const screen = renderScreen();

      fireEvent(screen.getByTestId("pool-position-cta"), "layout", {
        nativeEvent: { layout: { height: 150 } },
      });

      expect(paddingBottom(screen)).toBe(150);
    });

    it("clears the home indicator without Deposit", () => {
      const screen = renderScreen();

      expect(paddingBottom(screen)).toBe(34 + pxValue(DEFAULT_PADDING));
    });
  });

  it("shows no frozen notice while the pool takes deposits, or before its status is known", () => {
    setLoadedPositions();

    const { queryByTestId, rerender } = renderScreen();
    expect(queryByTestId("earn-pool-frozen-notice")).toBeNull();

    setPoolsCatalog([catalogPool({ status: "ACTIVE" })]);
    rerender(
      <PoolPositionScreen
        navigation={navigation as never}
        route={{ key: "pool-route", params: { poolId: POOL_ID } } as never}
      />,
    );
    expect(queryByTestId("earn-pool-frozen-notice")).toBeNull();
  });

  it("closes when a refresh drops the pool", () => {
    setLoadedPositions([]);

    renderScreen();

    closedItself();
  });

  it("closes when Positions go away", () => {
    setLoadedPositions();
    useRemoteConfigStore.setState({ positions_enabled: false });

    renderScreen();

    closedItself();
  });

  describe("pull to refresh", () => {
    const { fetchPositions, fetchPools } = usePositionsStore.getState();
    const { fetchAccountHistory } = useHistoryStore.getState();
    let mockFetchPositions: jest.Mock;
    let mockFetchPools: jest.Mock;
    let mockFetchHistory: jest.Mock;

    beforeEach(() => {
      mockFetchPositions = jest.fn().mockResolvedValue(null);
      mockFetchPools = jest.fn().mockResolvedValue(true);
      mockFetchHistory = jest.fn().mockResolvedValue(undefined);
      usePositionsStore.setState({
        fetchPositions: mockFetchPositions,
        fetchPools: mockFetchPools,
      });
      useHistoryStore.setState({ fetchAccountHistory: mockFetchHistory });
    });

    afterEach(() => {
      // Unmount first, so nothing reads through the restored stores.
      cleanup();
      usePositionsStore.setState({ fetchPositions, fetchPools });
      useHistoryStore.setState({ fetchAccountHistory });
    });

    const refreshControl = (screen: ReturnType<typeof renderScreen>) =>
      screen.getByTestId("pool-position-screen").props.refreshControl.props;

    it("re-reads the positions, History, and the pool's catalog", async () => {
      setLoadedPositions();
      const screen = renderScreen();

      await act(async () => {
        await refreshControl(screen).onRefresh();
      });

      expect(mockFetchPositions).toHaveBeenCalledWith({
        publicKey: "GACCOUNT",
        network: NETWORKS.PUBLIC,
      });
      // Its tokens' Activity, read in the background as History's poll does.
      expect(mockFetchHistory).toHaveBeenCalledWith({
        publicKey: "GACCOUNT",
        network: NETWORKS.PUBLIC,
        isBackgroundRefresh: true,
      });
      expect(mockFetchPools).toHaveBeenCalledWith(NETWORKS.PUBLIC);
    });

    it("reads no catalog for a pool Earn doesn't offer", async () => {
      setLoadedPositions([poolPosition({ poolId: OTHER_POOL_ID })]);
      const screen = renderScreen(OTHER_POOL_ID);

      await act(async () => {
        await refreshControl(screen).onRefresh();
      });

      expect(mockFetchPositions).toHaveBeenCalled();
      expect(mockFetchPools).not.toHaveBeenCalled();
    });

    it("tints its spinner as Home's pull does", () => {
      setLoadedPositions();
      const screen = renderScreen();

      expect(refreshControl(screen).tintColor).toBe(
        getThemeColors(DEFAULT_COLOR_SCHEME).secondary,
      );
    });
  });

  it("stays open while this account's positions haven't loaded", () => {
    setLoadedPositions([], { hasLoaded: false });

    renderScreen();

    expect(navigation.dispatch).not.toHaveBeenCalled();
  });

  // The pool's status comes from the pool catalog.
  it("keeps the Blend catalogs fresh while Positions are on", () => {
    setLoadedPositions();

    renderScreen();

    expect(useBlendCatalogs).toHaveBeenLastCalledWith({
      network: NETWORKS.PUBLIC,
      isNeeded: true,
    });
  });

  it("leaves the Blend catalogs alone while Positions are off", () => {
    setLoadedPositions();
    useRemoteConfigStore.setState({ positions_enabled: false });

    renderScreen();

    expect(useBlendCatalogs).toHaveBeenLastCalledWith({
      network: NETWORKS.PUBLIC,
      isNeeded: false,
    });
  });

  // What the pool can pay out is read once on open and on the pull, and shown
  // on the rows. A frozen pool where a token is limited is restricted.
  describe("withdraw liquidity", () => {
    const LIMITED = liquidityRead(BigInt("2800000000"));
    const flush = () => act(async () => {});
    const subtitle = (screen: ReturnType<typeof renderScreen>) =>
      screen.getByTestId("position-row-USDC-subtitle");

    beforeEach(() => {
      useRemoteConfigStore.setState({ earn_withdraw: true });
      mockRead.mockResolvedValue(LIMITED);
      setLoadedPositions();
    });

    it("reads once per row on open, and again for neither a re-render nor the same tokens", async () => {
      const screen = renderScreen();
      await flush();

      expect(mockRead).toHaveBeenCalledTimes(1);
      expect(mockRead).toHaveBeenCalledWith(
        expect.objectContaining({
          poolId: POOL_ID,
          assetId: USDC_SAC,
          publicKey: "GACCOUNT",
        }),
      );

      screen.rerender(
        <PoolPositionScreen
          navigation={navigation as never}
          route={{ key: "pool-route", params: { poolId: POOL_ID } } as never}
        />,
      );
      // The same token, with a new amount.
      act(() => {
        setLoadedPositions([
          poolPosition({ supply: [supplyRow({ totalTokens: "5101223000" })] }),
        ]);
      });
      await flush();

      expect(mockRead).toHaveBeenCalledTimes(1);
    });

    it("labels a limited row in amber, and opens no sheet", async () => {
      const screen = renderScreen();
      await flush();

      expect(subtitle(screen)).toHaveTextContent("Limited withdrawals");
      expect(StyleSheet.flatten(subtitle(screen).props.style).color).toBe(
        getThemeColors(DEFAULT_COLOR_SCHEME).amber[11],
      );
      expect(screen.queryByTestId("withdraw-liquidity-sheet")).toBeNull();
    });

    it("labels a row with nothing to withdraw", async () => {
      mockRead.mockResolvedValue(liquidityRead(BigInt(0)));

      const screen = renderScreen();
      await flush();

      expect(subtitle(screen)).toHaveTextContent("Withdrawals unavailable");
    });

    it("keeps a normal row's APY", async () => {
      mockRead.mockResolvedValue(liquidityRead(BigInt("5001223000")));

      const screen = renderScreen();
      await flush();

      expect(subtitle(screen)).toHaveTextContent("16.94% APY");
    });

    it("reads nothing and labels nothing while earn_withdraw is off", async () => {
      useRemoteConfigStore.setState({ earn_withdraw: false });

      const screen = renderScreen();
      await flush();

      expect(mockRead).not.toHaveBeenCalled();
      expect(subtitle(screen)).toHaveTextContent("16.94% APY");
    });

    describe("in Earn's frozen pool, with a limited token", () => {
      beforeEach(() => {
        useRemoteConfigStore.setState({ earn_deposit: true });
        setPoolsCatalog([catalogPool({ status: "FROZEN" })]);
      });

      it("shows the restricted alert above the tokens, in place of the frozen notice", async () => {
        const screen = renderScreen();
        await flush();

        expect(
          screen.getByText("Deposits and withdrawals restrictions"),
        ).toBeTruthy();
        expect(
          screen.getByText(
            "Deposits are temporarily unavailable. Withdrawals may be limited or unavailable for some tokens.",
          ),
        ).toBeTruthy();
        expect(screen.queryByText("View details")).toBeNull();
        expect(
          screen
            .getAllByText(
              /^(Deposits and withdrawals restrictions|Supplied tokens)$/,
            )
            .map((node) => node.props.children),
        ).toEqual(["Deposits and withdrawals restrictions", "Supplied tokens"]);
        expect(screen.queryByTestId("earn-pool-frozen-notice")).toBeNull();
        expect(screen.getByTestId("pool-position-deposit")).toBeDisabled();
      });

      it("explains it in a sheet when pressed", async () => {
        const screen = renderScreen();
        await flush();

        fireEvent.press(screen.getByTestId("pool-position-restricted-alert"));

        expect(
          findMockSheet(WithdrawLiquidityBottomSheet)?.ref.present,
        ).toHaveBeenCalledTimes(1);
        expect(
          screen.getByText("Why are deposits and withdrawals restricted?"),
        ).toBeTruthy();
      });

      it("shows today's notice when every token withdraws in full", async () => {
        mockRead.mockResolvedValue(liquidityRead(BigInt("5001223000")));

        const screen = renderScreen();
        await flush();

        expect(screen.getByTestId("earn-pool-frozen-notice")).toBeTruthy();
        expect(
          screen.queryByTestId("pool-position-restricted-alert"),
        ).toBeNull();
      });

      it("shows today's notice while deposits are off, whatever the liquidity", async () => {
        useRemoteConfigStore.setState({ earn_deposit: false });

        const screen = renderScreen();
        await flush();

        expect(screen.getByTestId("earn-pool-frozen-notice")).toBeTruthy();
        expect(
          screen.queryByTestId("pool-position-restricted-alert"),
        ).toBeNull();
      });
    });

    it("labels a limited row of another pool, with no alert", async () => {
      setLoadedPositions([poolPosition({ poolId: OTHER_POOL_ID })]);

      const screen = renderScreen(OTHER_POOL_ID);
      await flush();

      expect(subtitle(screen)).toHaveTextContent("Limited withdrawals");
      expect(screen.queryByTestId("pool-position-restricted-alert")).toBeNull();
    });

    describe("pull to refresh", () => {
      const { fetchPositions, fetchPools } = usePositionsStore.getState();
      const { fetchAccountHistory } = useHistoryStore.getState();

      beforeEach(() => {
        usePositionsStore.setState({
          fetchPositions: jest.fn().mockResolvedValue(null),
          fetchPools: jest.fn().mockResolvedValue(true),
        });
        useHistoryStore.setState({
          fetchAccountHistory: jest.fn().mockResolvedValue(undefined),
        });
      });

      afterEach(() => {
        cleanup();
        usePositionsStore.setState({ fetchPositions, fetchPools });
        useHistoryStore.setState({ fetchAccountHistory });
      });

      const refreshControl = (screen: ReturnType<typeof renderScreen>) =>
        screen.getByTestId("pool-position-screen").props.refreshControl.props;

      it("reads the liquidity again with today's refresh, spinning until both settle", async () => {
        const screen = renderScreen();
        await flush();
        expect(mockRead).toHaveBeenCalledTimes(1);

        let finishRead: (value: WithdrawLiquidityRead) => void = () => {};
        mockRead.mockReturnValue(
          new Promise<WithdrawLiquidityRead>((resolve) => {
            finishRead = resolve;
          }),
        );
        act(() => {
          refreshControl(screen).onRefresh();
        });
        await flush();

        expect(usePositionsStore.getState().fetchPositions).toHaveBeenCalled();
        expect(mockRead).toHaveBeenCalledTimes(2);
        // Today's reads have ended and the spinner's delay has run out, but
        // the liquidity read is still going.
        await act(async () => {
          await new Promise((resolve) => {
            setTimeout(resolve, 1200);
          });
        });
        expect(refreshControl(screen).refreshing).toBe(true);

        await act(async () => {
          finishRead(LIMITED);
          await Promise.resolve();
        });
        await waitFor(
          () => expect(refreshControl(screen).refreshing).toBe(false),
          { timeout: 2500 },
        );
      });
    });
  });
});
