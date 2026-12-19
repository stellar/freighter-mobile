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
  USDC_ISSUER,
  USDC_SAC,
  catalogPool,
  catalogReserve,
  liquidityRead,
  poolPosition,
  pricedUsdcBalance,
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
import BigNumber from "bignumber.js";
import { AddTokenPromptBottomSheet } from "components/AddTokenPromptBottomSheet";
import { TokenPositionScreen } from "components/screens/PositionsScreen";
import {
  AWAITED_CHANGE_MS,
  AwaitedPositionChange,
} from "components/screens/PositionsScreen/helpers/awaitedPositionChange";
import { readWithdrawAvailable } from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { useBlendCatalogs } from "components/screens/PositionsScreen/hooks/usePositionsRefresh";
import { getThemeColors } from "config/colors";
import { NETWORKS } from "config/constants";
import { EARN_ROUTES, ROOT_NAVIGATOR_ROUTES } from "config/routes";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useEarnStore } from "ducks/earn";
import { useHistoryStore } from "ducks/history";
import { usePositionsStore } from "ducks/positions";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { trackEarnPoolDetailsTabSelected } from "services/analytics/positions";

jest.mock("hooks/useGetActiveAccount", () => ({
  __esModule: true,
  default: () => ({ account: { publicKey: "GACCOUNT", subentryCount: 1 } }),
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

const navigation = makeStackNavigation();

/** This screen closing itself, wherever it is in the stack. */
const closedItself = () => expectClosedItself(navigation, "token-route");

const renderScreen = (poolId = POOL_ID, assetId = USDC_SAC) =>
  renderWithProviders(
    <TokenPositionScreen
      navigation={navigation as never}
      route={
        {
          key: "token-route",
          params: { poolId, assetId, tokenCode: "USDC" },
        } as never
      }
    />,
  );

describe("TokenPositionScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetMockSheets();
    usePositionsStore.getState().reset();
    useEarnStore.getState().resetEarn();
    useAuthenticationStore.setState({ network: NETWORKS.PUBLIC });
    useRemoteConfigStore.setState({
      isInitialized: true,
      positions_enabled: true,
      earn_deposit: true,
      earn_withdraw: false,
    });
    useBalancesStore.setState({
      pricedBalances: pricedUsdcBalance(25) as never,
      // The account trusts USDC, in balances read for it on this network.
      balances: pricedUsdcBalance(25) as never,
      fetchedPublicKey: "GACCOUNT",
      fetchedNetwork: NETWORKS.PUBLIC,
    });
    setPoolsCatalog([catalogPool()]);
    setLoadedPositions();
  });

  describe("Your position", () => {
    it("shows the balance and its gain, then deposits as principal and earnings as interest", () => {
      const { getByTestId } = renderScreen();

      expect(getByTestId("token-position-total")).toHaveTextContent("$500.12");
      expect(getByTestId("token-position-gain")).toHaveTextContent(
        "+$0.12 (0.02%)",
      );
      // 500.1223 held, 0.1234 of it interest.
      expect(getByTestId("token-position-deposits-value")).toHaveTextContent(
        "$500.00",
      );
      expect(getByTestId("token-position-deposits-amount")).toHaveTextContent(
        "499.9989 USDC",
      );
      expect(
        getByTestId("token-position-earnings-line-value"),
      ).toHaveTextContent("+$0.12");
      expect(
        getByTestId("token-position-earnings-line-amount"),
      ).toHaveTextContent("0.1234 USDC");
      expect(
        getByTestId("token-position-earnings-line-subtitle"),
      ).toHaveTextContent("16.94% Deposit APY");
    });

    it("estimates earnings on the whole balance", () => {
      const { getByTestId } = renderScreen();

      // $500.12 at 16.94%: $84.72 a year, a twelfth of it a month.
      expect(getByTestId("token-position-est-yearly")).toHaveTextContent(
        "$84.72",
      );
      expect(getByTestId("token-position-est-monthly")).toHaveTextContent(
        "$7.06",
      );
    });

    it("reads unknown figures as --, never as zero", () => {
      setLoadedPositions([
        poolPosition({
          supply: [
            supplyRow({ usdValue: null, interestEarnedUsd: null, apy: null }),
          ],
        }),
      ]);

      const { getByTestId } = renderScreen();

      expect(getByTestId("token-position-total")).toHaveTextContent("--");
      expect(getByTestId("token-position-gain")).toHaveTextContent("--");
      expect(getByTestId("token-position-est-yearly")).toHaveTextContent("--");
    });
  });

  describe("tabs", () => {
    it("shows the pool's Overview, reporting the change", () => {
      const { getByTestId, getByText } = renderScreen();

      fireEvent.press(getByTestId("position-tabs-overview"));

      expect(getByTestId("token-position-overview")).toBeTruthy();
      expect(
        getByText(/Deposit supported tokens into Blend's Fixed v2.1 Pool/),
      ).toBeTruthy();
      expect(trackEarnPoolDetailsTabSelected).toHaveBeenCalledWith({
        poolId: POOL_ID,
        tab: "overview",
      });
    });

    it("reports nothing for a tap on the tab already open", () => {
      const { getByTestId } = renderScreen();

      fireEvent.press(getByTestId("position-tabs-your_position"));

      expect(trackEarnPoolDetailsTabSelected).not.toHaveBeenCalled();
    });

    // The Overview describes Earn's pool, so another pool's token shows only
    // its position.
    it("shows only the position in a pool Earn doesn't offer", () => {
      setLoadedPositions([poolPosition({ poolId: OTHER_POOL_ID })]);

      const { getByTestId, queryByTestId } = renderScreen(OTHER_POOL_ID);

      expect(queryByTestId("position-tabs")).toBeNull();
      expect(queryByTestId("token-position-overview")).toBeNull();
      expect(getByTestId("token-position-deposits-value")).toHaveTextContent(
        "$500.00",
      );
      expect(getByTestId("token-position-earnings-line-value")).toBeTruthy();
    });
  });

  describe("Deposit", () => {
    it("prefills Earn with the token and its pool, opening on the amount screen", () => {
      const { getByTestId } = renderScreen();

      fireEvent.press(getByTestId("token-position-deposit"));

      const earn = useEarnStore.getState();
      expect(earn.pool?.id).toBe(POOL_ID);
      expect(earn.selectedAssetId).toBe(USDC_SAC);
      expect(earn.selectedAssetCode).toBe("USDC");
      expect(earn.selectedAssetApy).toBe(0.1694);
      expect(earn.selectedAssetDecimals).toBe(7);
      expect(earn.source).toBe("position_row");
      // The picker mounted under the amount screen skips the intro.
      expect(earn.isPrefilledEntry).toBe(true);
      expect(navigation.navigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.EARN_STACK,
        {
          screen: EARN_ROUTES.EARN_AMOUNT_SCREEN,
          params: { assetId: USDC_SAC, tokenCode: "USDC" },
          initial: false,
        },
      );
    });

    it("opens the token picker when the wallet holds none of the token", () => {
      useBalancesStore.setState({
        pricedBalances: pricedUsdcBalance(0) as never,
      });

      const { getByTestId } = renderScreen();

      fireEvent.press(getByTestId("token-position-deposit"));

      expect(useEarnStore.getState().source).toBe("position_row");
      // Opening on the picker is a visit like any other.
      expect(useEarnStore.getState().isPrefilledEntry).toBe(false);
      expect(navigation.navigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.EARN_STACK,
        { screen: EARN_ROUTES.EARN_TOKEN_PICKER_SCREEN },
      );
    });

    // The picker lists a token by its whole balance, so Deposit counts it the
    // same way: one rule, as in the extension.
    it("prefills Earn for a token held only in open offers, as the picker lists it held", () => {
      useBalancesStore.setState({
        pricedBalances: {
          [`USDC:${USDC_ISSUER}`]: {
            ...pricedUsdcBalance(25)[`USDC:${USDC_ISSUER}`],
            available: new BigNumber(0),
          },
        } as never,
      });

      const { getByTestId } = renderScreen();
      fireEvent.press(getByTestId("token-position-deposit"));

      expect(navigation.navigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.EARN_STACK,
        expect.objectContaining({ screen: EARN_ROUTES.EARN_AMOUNT_SCREEN }),
      );
    });

    it("isn't offered while deposits are off", () => {
      useRemoteConfigStore.setState({ earn_deposit: false });

      const { queryByTestId } = renderScreen();

      expect(queryByTestId("token-position-deposit")).toBeNull();
    });

    it("isn't offered for a pool Earn doesn't offer", () => {
      setLoadedPositions([poolPosition({ poolId: OTHER_POOL_ID })]);
      setPoolsCatalog([catalogPool({ id: OTHER_POOL_ID })]);

      const { queryByTestId } = renderScreen(OTHER_POOL_ID);

      expect(queryByTestId("token-position-deposit")).toBeNull();
    });

    it("isn't offered for a reserve the pool has turned off", () => {
      setPoolsCatalog([
        catalogPool({ reserves: [catalogReserve({ enabled: false })] }),
      ]);

      const { queryByTestId } = renderScreen();

      expect(queryByTestId("token-position-deposit")).toBeNull();
    });

    it("waits for this network's pool catalog", () => {
      usePositionsStore.setState({ poolsNetwork: NETWORKS.TESTNET });

      const { queryByTestId } = renderScreen();

      expect(queryByTestId("token-position-deposit")).toBeNull();
    });

    // A frozen pool takes no deposits: Deposit stays in view, disabled, under
    // a line that says why, both pinned to the bottom.
    describe("in a frozen pool", () => {
      beforeEach(() => {
        setPoolsCatalog([catalogPool({ status: "ADMIN_FROZEN" })]);
      });

      it("disables Deposit under a notice that says why", () => {
        const { getByTestId } = renderScreen();

        expect(getByTestId("earn-pool-frozen-notice")).toHaveTextContent(
          "Deposits temporarily limited",
        );
        expect(getByTestId("token-position-deposit")).toBeDisabled();

        fireEvent.press(getByTestId("token-position-deposit"));
        expect(navigation.navigate).not.toHaveBeenCalled();
      });

      it("pins the notice with Deposit, out of the scrolling content", () => {
        const { getByTestId } = renderScreen();

        expect(
          within(getByTestId("token-position-cta")).getByTestId(
            "earn-pool-frozen-notice",
          ),
        ).toBeTruthy();
        expect(
          within(getByTestId("token-position-screen")).queryByTestId(
            "earn-pool-frozen-notice",
          ),
        ).toBeNull();
      });

      it("explains why in a sheet, and reports it", () => {
        const { getByTestId, getByText } = renderScreen();

        fireEvent.press(getByTestId("earn-pool-frozen-notice"));

        expectFrozenSheetOpened({
          poolId: POOL_ID,
          poolStatus: "ADMIN_FROZEN",
          source: "position_row",
        });
        expect(getByText("Why can't I deposit?")).toBeTruthy();
      });

      it("closes the sheet with Got it", () => {
        const { getByTestId } = renderScreen();

        fireEvent.press(getByTestId("earn-pool-frozen-sheet-action"));

        expect(findFrozenSheet()?.ref.dismiss).toHaveBeenCalledTimes(1);
      });

      it("says nothing where Deposit isn't offered", () => {
        useRemoteConfigStore.setState({ earn_deposit: false });

        const { queryByTestId } = renderScreen();

        expect(queryByTestId("earn-pool-frozen-notice")).toBeNull();
      });
    });

    it("shows no frozen notice while the pool takes deposits", () => {
      const { getByTestId, queryByTestId } = renderScreen();

      expect(queryByTestId("earn-pool-frozen-notice")).toBeNull();
      expect(getByTestId("token-position-deposit")).not.toBeDisabled();
    });

    // The page color fades in over the content above Deposit's area, and
    // that faded strip must still let the content under it scroll.
    it("leaves the content under its fade to scroll", () => {
      const { getByTestId } = renderScreen();

      expect(getByTestId("token-position-cta").props.pointerEvents).toBe(
        "box-none",
      );
    });
  });

  describe("Withdraw", () => {
    beforeEach(() => {
      useRemoteConfigStore.setState({ earn_withdraw: true });
    });

    it("sits beside Deposit in Earn's pool", () => {
      const { getByTestId } = renderScreen();

      const footer = getByTestId("token-position-cta");
      expect(within(footer).getByTestId("token-position-deposit")).toBeTruthy();
      expect(
        within(footer).getByTestId("token-position-withdraw-button"),
      ).toHaveTextContent("Withdraw");
      expect(getByTestId("token-position-withdraw-button")).not.toBeDisabled();
    });

    it("stands alone in a pool Earn doesn't offer", () => {
      setLoadedPositions([poolPosition({ poolId: OTHER_POOL_ID })]);

      const { getByTestId, queryByTestId } = renderScreen(OTHER_POOL_ID);

      expect(getByTestId("token-position-withdraw-button")).not.toBeDisabled();
      expect(queryByTestId("token-position-deposit")).toBeNull();
    });

    it("stands alone while deposits are off", () => {
      useRemoteConfigStore.setState({ earn_deposit: false });

      const { getByTestId, queryByTestId } = renderScreen();

      expect(getByTestId("token-position-withdraw-button")).toBeTruthy();
      expect(queryByTestId("token-position-deposit")).toBeNull();
    });

    it("opens the withdraw amount screen for the token and its pool", () => {
      const { getByTestId } = renderScreen();

      fireEvent.press(getByTestId("token-position-withdraw-button"));

      expect(navigation.navigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.EARN_STACK,
        {
          screen: EARN_ROUTES.EARN_WITHDRAW_AMOUNT_SCREEN,
          params: { poolId: POOL_ID, assetId: USDC_SAC, tokenCode: "USDC" },
        },
      );
      // Withdrawing leaves the deposit flow's state alone.
      expect(useEarnStore.getState().pool).toBeNull();
      expect(useEarnStore.getState().selectedAssetId).toBe("");
    });

    // Without the token's scale there's no amount to withdraw from.
    it("is disabled while the token's decimals are unknown", () => {
      setLoadedPositions([
        poolPosition({ supply: [supplyRow({ name: null, decimals: null })] }),
      ]);

      const { getByTestId } = renderScreen();

      expect(getByTestId("token-position-withdraw-button")).toBeDisabled();
      fireEvent.press(getByTestId("token-position-withdraw-button"));
      expect(navigation.navigate).not.toHaveBeenCalled();
    });

    it("stays enabled in a frozen pool, under the notice over Deposit", () => {
      setPoolsCatalog([catalogPool({ status: "ADMIN_FROZEN" })]);

      const { getByTestId } = renderScreen();

      expect(getByTestId("earn-pool-frozen-notice")).toBeTruthy();
      expect(getByTestId("token-position-deposit")).toBeDisabled();
      expect(getByTestId("token-position-withdraw-button")).not.toBeDisabled();
    });

    // A deposit or withdrawal that just landed, which the positions indexer
    // may not show yet: until Home sees it, the row holds the amounts from
    // before it.
    describe("while Home waits for a change to a token", () => {
      const awaitChange = (overrides: Partial<AwaitedPositionChange> = {}) =>
        usePositionsStore.getState().setAwaitedChange({
          kind: "withdraw",
          publicKey: "GACCOUNT",
          network: NETWORKS.PUBLIC,
          poolId: POOL_ID,
          assetId: USDC_SAC,
          barTokens: "300",
          expiresAt: Date.now() + AWAITED_CHANGE_MS,
          ...overrides,
        });
      // The screen, once its liquidity read has settled.
      const renderSettled = async () => {
        const screen = renderScreen();
        await act(async () => {});
        return screen;
      };

      it.each(["withdraw", "deposit"] as const)(
        "waits, loading, for a %s on this token, leaving Deposit as it is",
        async (kind) => {
          awaitChange({ kind });

          const { getByTestId } = await renderSettled();

          const withdrawButton = getByTestId("token-position-withdraw-button");
          expect(withdrawButton).toBeDisabled();
          expect(
            within(withdrawButton).getByTestId("button-loading-indicator"),
          ).toBeTruthy();
          expect(getByTestId("token-position-deposit")).not.toBeDisabled();
          fireEvent.press(withdrawButton);
          expect(navigation.navigate).not.toHaveBeenCalled();
        },
      );

      it.each([
        ["another token", { assetId: NATIVE_SAC }],
        ["another pool", { poolId: OTHER_POOL_ID }],
        ["another account", { publicKey: "GOTHERACCOUNT" }],
        ["another network", { network: NETWORKS.TESTNET }],
      ])("leaves Withdraw on for a change to %s", async (_, overrides) => {
        awaitChange(overrides);

        const { getByTestId } = await renderSettled();

        const withdrawButton = getByTestId("token-position-withdraw-button");
        expect(withdrawButton).not.toBeDisabled();
        expect(
          within(withdrawButton).queryByTestId("button-loading-indicator"),
        ).toBeNull();
      });

      it("turns Withdraw back on once Home stops waiting", async () => {
        awaitChange();
        const { getByTestId } = await renderSettled();
        expect(getByTestId("token-position-withdraw-button")).toBeDisabled();

        act(() => {
          usePositionsStore.getState().setAwaitedChange(null);
        });

        const withdrawButton = getByTestId("token-position-withdraw-button");
        expect(withdrawButton).not.toBeDisabled();
        expect(
          within(withdrawButton).queryByTestId("button-loading-indicator"),
        ).toBeNull();
        fireEvent.press(withdrawButton);
        expect(navigation.navigate).toHaveBeenCalledTimes(1);
      });
    });

    it("isn't offered while the flag is off, leaving today's footer", () => {
      useRemoteConfigStore.setState({ earn_withdraw: false });

      const { getByTestId, queryByTestId } = renderScreen();

      expect(getByTestId("token-position-deposit")).not.toBeDisabled();
      expect(queryByTestId("token-position-withdraw-button")).toBeNull();
    });

    it("leaves no footer in another pool while the flag is off", () => {
      useRemoteConfigStore.setState({ earn_withdraw: false });
      setLoadedPositions([poolPosition({ poolId: OTHER_POOL_ID })]);

      const { queryByTestId } = renderScreen(OTHER_POOL_ID);

      expect(queryByTestId("token-position-cta")).toBeNull();
    });
  });

  describe("pull to refresh", () => {
    const { fetchPositions, fetchPools } = usePositionsStore.getState();
    const { fetchAccountHistory } = useHistoryStore.getState();
    let mockFetchPositions: jest.Mock;
    let mockFetchPools: jest.Mock;
    let mockFetchHistory: jest.Mock;

    beforeEach(() => {
      mockFetchPositions = jest.fn().mockResolvedValue(null);
      mockFetchPools = jest.fn().mockResolvedValue(undefined);
      mockFetchHistory = jest.fn().mockResolvedValue(undefined);
      usePositionsStore.setState({
        fetchPositions: mockFetchPositions,
        fetchPools: mockFetchPools,
      });
      // History already loaded, so Activity doesn't read it on mount.
      useHistoryStore.setState({
        fetchAccountHistory: mockFetchHistory,
        rawHistoryData: { rawOperations: [] } as never,
      });
    });

    afterEach(() => {
      // Unmount first: this runs before the library's own cleanup, and a
      // mounted screen would re-render on the restored stores and read the
      // real History.
      cleanup();
      usePositionsStore.setState({ fetchPositions, fetchPools });
      useHistoryStore.setState({ fetchAccountHistory, rawHistoryData: null });
    });

    const refreshControl = (screen: ReturnType<typeof renderScreen>) =>
      screen.getByTestId("token-position-screen").props.refreshControl.props;

    it("tints its spinner as Home's pull does", () => {
      const screen = renderScreen();

      expect(refreshControl(screen).tintColor).toBe(
        getThemeColors(DEFAULT_COLOR_SCHEME).secondary,
      );
    });

    it("re-reads the positions, History, and the pool's catalog", async () => {
      const screen = renderScreen();

      await act(async () => {
        await refreshControl(screen).onRefresh();
      });

      expect(mockFetchPositions).toHaveBeenCalledWith({
        publicKey: "GACCOUNT",
        network: NETWORKS.PUBLIC,
      });
      // Activity's source, read in the background as History's poll does.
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
      expect(mockFetchHistory).toHaveBeenCalled();
      expect(mockFetchPools).not.toHaveBeenCalled();
    });

    // As History's pull: the spinner outlasts the reads by a moment, so a
    // quick read doesn't flicker it.
    it("spins until the reads end, and a moment after", async () => {
      let finishRead: (value: null) => void = () => {};
      mockFetchPositions.mockReturnValue(
        new Promise((resolve) => {
          finishRead = resolve;
        }),
      );
      const screen = renderScreen();
      expect(refreshControl(screen).refreshing).toBe(false);

      act(() => {
        refreshControl(screen).onRefresh();
      });
      expect(refreshControl(screen).refreshing).toBe(true);

      // The reads end, and everything waiting on them runs.
      await act(async () => {
        finishRead(null);
        await new Promise((resolve) => {
          setImmediate(resolve);
        });
      });
      expect(refreshControl(screen).refreshing).toBe(true);

      await waitFor(
        () => expect(refreshControl(screen).refreshing).toBe(false),
        {
          timeout: 2500,
        },
      );
    });

    it("stops spinning when a read fails", async () => {
      mockFetchPositions.mockRejectedValue(new Error("offline"));
      const screen = renderScreen();

      await act(async () => {
        await refreshControl(screen).onRefresh();
      });

      expect(mockFetchHistory).toHaveBeenCalled();
      await waitFor(
        () => expect(refreshControl(screen).refreshing).toBe(false),
        {
          timeout: 2500,
        },
      );
    });
  });

  describe("closing", () => {
    it("closes when a refresh drains the token", () => {
      setLoadedPositions([poolPosition({ supply: [] })]);

      renderScreen();

      closedItself();
    });

    // The pool screen under it closes itself too.
    it("closes when a refresh drops its pool", () => {
      setLoadedPositions([]);

      renderScreen();

      closedItself();
    });

    it("closes when Positions go away", () => {
      useRemoteConfigStore.setState({ positions_enabled: false });

      renderScreen();

      closedItself();
    });

    it("stays open while the token is there", () => {
      renderScreen();

      expect(navigation.dispatch).not.toHaveBeenCalled();
    });
  });

  // Deposit and the frozen-pool notice come from the pool catalog.
  it("keeps the Blend catalogs fresh while Positions are on", () => {
    renderScreen();

    expect(useBlendCatalogs).toHaveBeenLastCalledWith({
      network: NETWORKS.PUBLIC,
      isNeeded: true,
    });
  });

  // What the pool can pay out of the token is read once on open and on the
  // pull, and shown above the buttons.
  describe("withdraw liquidity", () => {
    // 500.12 USDC held.
    const heldUsdc = () =>
      setLoadedPositions([
        poolPosition({ supply: [supplyRow({ totalTokens: "5001200000" })] }),
      ]);
    const LIMITED = liquidityRead(BigInt("2800000000"));
    const flush = () => act(async () => {});
    const renderAfterRead = async () => {
      const screen = renderScreen();
      await flush();
      return screen;
    };
    const freezePool = () =>
      setPoolsCatalog([catalogPool({ status: "FROZEN" })]);

    beforeEach(() => {
      useRemoteConfigStore.setState({ earn_withdraw: true });
      heldUsdc();
      mockRead.mockResolvedValue(LIMITED);
    });

    it("reads the token once on open", async () => {
      await renderAfterRead();

      expect(mockRead).toHaveBeenCalledTimes(1);
      expect(mockRead).toHaveBeenCalledWith(
        expect.objectContaining({
          poolId: POOL_ID,
          assetId: USDC_SAC,
          publicKey: "GACCOUNT",
        }),
      );
    });

    it("says withdrawals are limited, explaining it with the position and what's available", async () => {
      const screen = await renderAfterRead();

      const line = screen.getByTestId("token-position-withdraw-line");
      expect(line).toHaveTextContent("Withdrawals temporarily limited");
      expect(
        within(screen.getByTestId("token-position-cta")).getByTestId(
          "token-position-withdraw-line",
        ),
      ).toBeTruthy();
      expect(
        screen.getByTestId("token-position-withdraw-line-info-icon"),
      ).toBeTruthy();
      expect(
        screen.getByTestId("token-position-withdraw-button"),
      ).not.toBeDisabled();

      fireEvent.press(line);

      expect(screen.getByText("Why is my withdrawal limited?")).toBeTruthy();
      expect(
        screen.getByTestId("withdraw-liquidity-sheet-total"),
      ).toHaveTextContent("500.12 USDC");
      expect(
        screen.getByTestId("withdraw-liquidity-sheet-available"),
      ).toHaveTextContent("280 USDC");
    });

    it("disables Withdraw with nothing to withdraw, the line explaining why", async () => {
      mockRead.mockResolvedValue(liquidityRead(BigInt(0)));

      const screen = await renderAfterRead();

      expect(
        screen.getByTestId("token-position-withdraw-line"),
      ).toHaveTextContent("Withdrawals temporarily unavailable");
      expect(
        screen.getByTestId("token-position-withdraw-button"),
      ).toBeDisabled();

      fireEvent.press(screen.getByTestId("token-position-withdraw-line"));

      expect(screen.getByText("Why can't I withdraw?")).toBeTruthy();
    });

    describe("in Earn's frozen pool", () => {
      beforeEach(freezePool);

      it("alerts under the balance that withdrawals are partial, and explains it on a press", async () => {
        const screen = await renderAfterRead();

        const alert = screen.getByTestId("token-position-restricted-alert");
        expect(
          within(alert).getByText("Deposits and withdrawals restrictions"),
        ).toBeTruthy();
        expect(
          screen.getByTestId("token-position-restricted-alert-body"),
        ).toHaveTextContent(
          "Deposits are temporarily unavailable. Only partial withdrawals are available. View details",
        );
        expect(
          screen.getByTestId("token-position-restricted-alert-link"),
        ).toHaveTextContent("View details");
        // Under the balance and above the tabs, and no line over the buttons.
        const order = screen.UNSAFE_root.findAll(
          (node) => typeof node.props.testID === "string",
        ).map((node) => node.props.testID as string);
        expect(order.indexOf("token-position-total")).toBeLessThan(
          order.indexOf("token-position-restricted-alert"),
        );
        expect(order.indexOf("token-position-restricted-alert")).toBeLessThan(
          order.indexOf("position-tabs"),
        );
        expect(screen.queryByTestId("token-position-withdraw-line")).toBeNull();
        expect(screen.queryByTestId("earn-pool-frozen-notice")).toBeNull();
        expect(screen.getByTestId("token-position-deposit")).toBeDisabled();
        expect(
          screen.getByTestId("token-position-withdraw-button"),
        ).not.toBeDisabled();

        fireEvent.press(alert);

        expect(
          screen.getByText("Why are deposits and withdrawals restricted?"),
        ).toBeTruthy();
      });

      it("alerts that both are unavailable with nothing to withdraw", async () => {
        mockRead.mockResolvedValue(liquidityRead(BigInt(0)));

        const screen = await renderAfterRead();

        expect(
          screen.getByText("Deposits and withdrawals unavailable"),
        ).toBeTruthy();
        expect(
          screen.getByTestId("token-position-restricted-alert-body"),
        ).toHaveTextContent(
          "This pool is frozen and has insufficient liquidity for withdrawals. View details",
        );
        expect(screen.getByTestId("token-position-deposit")).toBeDisabled();
        expect(
          screen.getByTestId("token-position-withdraw-button"),
        ).toBeDisabled();

        fireEvent.press(screen.getByTestId("token-position-restricted-alert"));

        expect(
          screen.getByText("Why can't I deposit or withdraw?"),
        ).toBeTruthy();
      });

      it("keeps today's notice over Deposit when the token withdraws in full", async () => {
        mockRead.mockResolvedValue(liquidityRead(BigInt("5001200000")));

        const screen = await renderAfterRead();

        expect(screen.getByTestId("earn-pool-frozen-notice")).toBeTruthy();
        expect(
          screen.queryByTestId("token-position-restricted-alert"),
        ).toBeNull();
        expect(screen.getByTestId("token-position-deposit")).toBeDisabled();
        expect(
          screen.getByTestId("token-position-withdraw-button"),
        ).not.toBeDisabled();
      });

      it("shows no alert while deposits are off", async () => {
        useRemoteConfigStore.setState({ earn_deposit: false });

        const screen = await renderAfterRead();

        expect(
          screen.queryByTestId("token-position-restricted-alert"),
        ).toBeNull();
        expect(
          screen.getByTestId("token-position-withdraw-line"),
        ).toHaveTextContent("Withdrawals temporarily limited");
      });
    });

    it("shows no line when the read fails, leaving Withdraw enabled", async () => {
      mockRead.mockResolvedValue(null);

      const screen = await renderAfterRead();

      expect(screen.queryByTestId("token-position-withdraw-line")).toBeNull();
      expect(
        screen.getByTestId("token-position-withdraw-button"),
      ).not.toBeDisabled();
    });

    it("reads nothing while earn_withdraw is off", async () => {
      useRemoteConfigStore.setState({ earn_withdraw: false });

      const screen = await renderAfterRead();

      expect(mockRead).not.toHaveBeenCalled();
      expect(screen.queryByTestId("token-position-withdraw-line")).toBeNull();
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
          rawHistoryData: { rawOperations: [] } as never,
        });
      });

      afterEach(() => {
        cleanup();
        usePositionsStore.setState({ fetchPositions, fetchPools });
        useHistoryStore.setState({ fetchAccountHistory, rawHistoryData: null });
      });

      it("reads the liquidity again, and shows what it finds", async () => {
        const screen = await renderAfterRead();
        expect(mockRead).toHaveBeenCalledTimes(1);

        mockRead.mockResolvedValue(liquidityRead(BigInt(0)));
        await act(async () => {
          await screen
            .getByTestId("token-position-screen")
            .props.refreshControl.props.onRefresh();
        });

        expect(mockRead).toHaveBeenCalledTimes(2);
        expect(
          screen.getByTestId("token-position-withdraw-line"),
        ).toHaveTextContent("Withdrawals temporarily unavailable");
      });
    });
  });

  describe("missing trustline", () => {
    const LIMITED = liquidityRead(BigInt("2800000000"));
    const flush = () => act(async () => {});
    const renderAfterRead = async (assetId = USDC_SAC) => {
      const screen = renderScreen(POOL_ID, assetId);
      await flush();
      return screen;
    };

    beforeEach(() => {
      useRemoteConfigStore.setState({ earn_withdraw: true });
      // The account removed USDC: its balances no longer list it.
      useBalancesStore.setState({ balances: {} as never });
      mockRead.mockResolvedValue(LIMITED);
    });

    it("asks to add the token in place of the liquidity line, disabling Withdraw", async () => {
      const screen = await renderAfterRead();

      expect(
        screen.getByTestId("token-position-withdraw-line"),
      ).toHaveTextContent("Add USDC to your wallet to withdraw it.");
      expect(
        within(screen.getByTestId("token-position-cta")).getByTestId(
          "token-position-withdraw-line-info-icon",
        ),
      ).toBeTruthy();
      expect(screen.queryByText("Withdrawals temporarily limited")).toBeNull();
      expect(
        screen.getByTestId("token-position-withdraw-button"),
      ).toBeDisabled();
    });

    it("opens the prompt to add it from the line", async () => {
      const screen = await renderAfterRead();

      fireEvent.press(screen.getByTestId("token-position-withdraw-line"));

      expect(
        findMockSheet(AddTokenPromptBottomSheet)?.ref.present,
      ).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Add USDC to withdraw it")).toBeTruthy();
      expect(
        screen.getByText(
          /You need to add USDC to your wallet before you can withdraw it. This requires a 0.5 XLM reserve./,
        ),
      ).toBeTruthy();
      expect(screen.getByText("Add USDC")).toBeTruthy();
    });

    it("turns Withdraw on once balances show the trustline", async () => {
      const screen = await renderAfterRead();
      expect(
        screen.getByTestId("token-position-withdraw-button"),
      ).toBeDisabled();

      act(() => {
        useBalancesStore.setState({ balances: pricedUsdcBalance(0) as never });
      });

      expect(
        screen.getByTestId("token-position-withdraw-line"),
      ).toHaveTextContent("Withdrawals temporarily limited");
      expect(
        screen.getByTestId("token-position-withdraw-button"),
      ).not.toBeDisabled();
      expect(screen.queryByText("Add USDC to withdraw it")).toBeNull();
    });

    // Until they load, or while they're another account's, every token
    // would read as missing its trustline.
    it("waits for this account's balances before asking", async () => {
      useBalancesStore.setState({ fetchedPublicKey: "GOTHERACCOUNT" });

      const screen = await renderAfterRead();

      expect(
        screen.getByTestId("token-position-withdraw-line"),
      ).toHaveTextContent("Withdrawals temporarily limited");
      expect(
        screen.getByTestId("token-position-withdraw-button"),
      ).not.toBeDisabled();
    });

    it("never asks for XLM, which needs no trustline", async () => {
      setLoadedPositions([
        poolPosition({
          supply: [
            supplyRow({
              assetId: NATIVE_SAC,
              symbol: null,
              name: null,
              decimals: null,
            }),
          ],
        }),
      ]);

      const screen = await renderAfterRead(NATIVE_SAC);

      expect(
        screen.getByTestId("token-position-withdraw-line"),
      ).toHaveTextContent("Withdrawals temporarily limited");
      expect(screen.queryByText(/to your wallet to withdraw it/)).toBeNull();
      expect(
        screen.getByTestId("token-position-withdraw-button"),
      ).not.toBeDisabled();
    });

    it("asks nothing while earn_withdraw is off", async () => {
      useRemoteConfigStore.setState({ earn_withdraw: false });

      const screen = await renderAfterRead();

      expect(screen.queryByTestId("token-position-withdraw-line")).toBeNull();
      expect(screen.queryByText("Add USDC to withdraw it")).toBeNull();
    });
  });
});
