import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import { HeaderHeightContext } from "@react-navigation/elements";
import { HomeActionButton } from "components/HomeActionButton";
import { TokensCollectiblesTabs } from "components/TokensCollectiblesTabs";
import {
  WalletConnectE2EHelper,
  WalletConnectE2EHelperTrigger,
  WalletConnectE2EHelperRef,
} from "components/WalletConnectE2EHelper";
import { DebugBottomSheet } from "components/analytics/DebugBottomSheet";
import { DebugTrigger } from "components/debug/DebugTrigger";
import { BaseLayout } from "components/layout/BaseLayout";
import { getNavigationHeaderHeight } from "components/layout/CustomNavigationHeader";
import {
  PoolFrozenSheet,
  usePoolFrozenSheet,
} from "components/screens/EarnScreen/components/PoolFrozenBottomSheet";
import {
  BalanceInfoSheet,
  useBalanceInfoSheet,
} from "components/screens/HomeScreen/BalanceInfoBottomSheet";
import ConnectedApps from "components/screens/HomeScreen/ConnectedApps";
import { HomeOfflineNotice } from "components/screens/HomeScreen/HomeOfflineNotice";
import { HomeTotal } from "components/screens/HomeScreen/HomeTotal";
import ManageAccounts from "components/screens/HomeScreen/ManageAccounts";
import { PositionsTab } from "components/screens/PositionsScreen/components/PositionsTab";
import { useEarnPool } from "components/screens/PositionsScreen/hooks/useCatalogPool";
import {
  useArePositionsAvailable,
  useIsEarnDepositAvailable,
} from "components/screens/PositionsScreen/hooks/useEarnAvailability";
import { useEarnEntry } from "components/screens/PositionsScreen/hooks/useEarnEntry";
import { useHomeRestrictedPool } from "components/screens/PositionsScreen/hooks/useHomeRestrictedPool";
import { usePositionTokenIcons } from "components/screens/PositionsScreen/hooks/usePositionTokenIcons";
import {
  useAwaitedPositionChangeFollow,
  useBlendCatalogs,
  usePositionsRefresh,
} from "components/screens/PositionsScreen/hooks/usePositionsRefresh";
import Icon from "components/sds/Icon";
import { BlendPoolPosition } from "config/blendTypes";
import { NATIVE_TOKEN_CODE } from "config/constants";
import {
  MainTabStackParamList,
  MAIN_TAB_ROUTES,
  MANAGE_TOKENS_ROUTES,
  ROOT_NAVIGATOR_ROUTES,
  RootStackParamList,
  ADD_FUNDS_ROUTES,
  SEND_PAYMENT_ROUTES,
  SWAP_ROUTES,
} from "config/routes";
import { TokenTypeWithCustomToken } from "config/types";
import { useAccountsFiatTotalsStore } from "ducks/accountsFiatTotals";
import { useAuthenticationStore } from "ducks/auth";
import { balancesKeyFor, useBalancesStore } from "ducks/balances";
import {
  collectiblesKeyFor,
  isLoadingFirstCollectibles,
  useCollectiblesStore,
} from "ducks/collectibles";
import { EarnSource } from "ducks/earn";
import { TabType, useHomeTabsStore } from "ducks/homeTabs";
import { usePositionsStore } from "ducks/positions";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { useWalletKitStore } from "ducks/walletKit";
import { isNativeAssetId } from "helpers/assetIdentity";
import { getTokenType } from "helpers/balances";
import { isContractId } from "helpers/soroban";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import { useFilteredCollectibles } from "hooks/useFilteredCollectibles";
import { useFloatingTabBarClearance } from "hooks/useFloatingTabBarClearance";
import useGetActiveAccount from "hooks/useGetActiveAccount";
import { useHomeHeaders } from "hooks/useHomeHeaders";
import {
  useHomeTabErrors,
  useTrackHomeTabErrorShown,
} from "hooks/useHomeTabErrors";
import { useRefreshOnReconnect } from "hooks/useRefreshOnReconnect";
import { useScrollUnderHeader } from "hooks/useScrollUnderHeader";
import { useSyncAccountsFiatTotals } from "hooks/useSyncAccountsFiatTotals";
import { useTotalBalance } from "hooks/useTotalBalance";
import { useWarmUpAccountsFiatTotals } from "hooks/useWarmUpAccountsFiatTotals";
import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { View, ScrollView, RefreshControl } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  trackPositionsEmptyCtaSelected,
  trackPositionsPoolSelected,
} from "services/analytics/positions";

type HomeScreenProps = BottomTabScreenProps<
  MainTabStackParamList & RootStackParamList,
  typeof MAIN_TAB_ROUTES.TAB_HOME
>;

/**
 * The Home tab: the account's fiat total, the Add, Send and Swap tiles, and
 * the Tokens and Collectibles tabs, each list ending with its inline add
 * button. Its header floats over it (`useHomeHeaders`), so the content scrolls
 * up under the header's fade and starts below it, and the content ends above
 * the floating tab bar. Pull to refresh reloads balances, collectibles,
 * connected apps and the accounts' totals.
 */
export const HomeScreen: React.FC<HomeScreenProps> = React.memo(
  ({ navigation }) => {
    const { account } = useGetActiveAccount();
    const { network, getAllAccounts, allAccounts, isLoadingAllAccounts } =
      useAuthenticationStore();
    const { themeColors } = useColors();
    // The screen runs under the floating tab bar, so the scroll content ends
    // this far up for the last item to scroll clear of the pill.
    const tabBarClearance = useFloatingTabBarClearance();
    // The header floats over the screen too (useHomeHeaders), so the content
    // and the refresh spinner start below it. Until the navigator measures
    // the header it reports a generic height shorter than the bar, so the
    // bar's own height is the floor; a banner makes the measured one taller.
    const measuredHeaderHeight = useContext(HeaderHeightContext);
    const { top: topInset } = useSafeAreaInsets();
    const headerHeight = Math.max(
      measuredHeaderHeight ?? 0,
      getNavigationHeaderHeight(topInset),
    );
    const { scrollViewProps, fillStyle, progressViewOffset } =
      useScrollUnderHeader(headerHeight);
    const manageAccountsBottomSheetRef = useRef<BottomSheetModal>(null);
    const connectedAppsBottomSheetRef = useRef<BottomSheetModal>(null);
    const debugBottomSheetRef = useRef<BottomSheetModal>(null);
    const walletConnectE2EHelperRef = useRef<WalletConnectE2EHelperRef>(null);

    const [isRefreshing, setIsRefreshing] = useState(false);

    const { t } = useAppTranslation();

    const total = useTotalBalance();
    // Home stays mounted under the tab navigator, so the active account's row
    // in the manage-accounts sheet follows the total on every tab.
    useSyncAccountsFiatTotals({
      publicKey: account?.publicKey ?? "",
      network,
      total,
    });
    const { modalRef: balanceInfoRef, open: openBalanceInfo } =
      useBalanceInfoSheet(total);
    const { balances, isFunded, fetchAccountBalances } = useBalancesStore();
    const fetchCollectibles = useCollectiblesStore((s) => s.fetchCollectibles);
    const isCollectiblesSpinnerShown = useCollectiblesStore((s) =>
      isLoadingFirstCollectibles(
        s,
        collectiblesKeyFor(account?.publicKey ?? "", network),
      ),
    );
    const tabErrors = useHomeTabErrors();
    // Same source the grid renders from, so "empty" here means what the user
    // sees on that tab.
    const { visibleCollectibles } = useFilteredCollectibles();
    const { fetchActiveSessions } = useWalletKitStore();
    const { swap_enabled: swapEnabled } = useRemoteConfigStore();
    const fetchAccountsFiatTotals = useAccountsFiatTotalsStore(
      (state) => state.fetchAccountsFiatTotals,
    );

    // Send/Swap require something to spend. Gate on actual holdings (any
    // non-zero token balance), not fiat value — fiat is unavailable on testnet
    // by design, so a fiat-based gate would wrongly disable a funded account.
    const hasZeroBalance = useMemo(
      () =>
        !Object.values(balances).some((balance) =>
          balance.total?.isGreaterThan(0),
        ),
      [balances],
    );

    // The collectibles grid carries its own Add Collectible button, funded
    // or not, in its empty card. Add collectible
    // ends a grid with content instead, so the two are never on screen
    // together. Holding a collectible needs no funded account, so a
    // grid with content can follow an unfunded tokens tab too.
    // It also goes while the grid shows its spinner, which fills the tab and
    // would push the button to the bottom of the screen: only while nothing
    // has loaded yet for this account and network. A refresh over loaded
    // collections, a pull to refresh included, keeps the grid and the button
    // and updates them in place.
    const isCollectiblesGridEmpty = visibleCollectibles.length === 0;
    const showAddCollectibleButton =
      !isCollectiblesSpinnerShown && !isCollectiblesGridEmpty;

    // Earn needs an allowlisted Blend pool on this network and the
    // `earn_deposit` flag (see `useIsEarnDepositAvailable`).
    const earnEnabled = useIsEarnDepositAvailable();

    // The Positions tab waits on its own flag, on the same networks.
    const arePositionsAvailable = useArePositionsAvailable();
    const isRemoteConfigInitialized = useRemoteConfigStore(
      (state) => state.isInitialized,
    );
    const activeTab = useHomeTabsStore((state) => state.activeTab);
    useTrackHomeTabErrorShown({
      activeTab,
      errors: tabErrors,
      accountKey: balancesKeyFor(account?.publicKey ?? "", network),
    });
    const setActiveTab = useHomeTabsStore((state) => state.setActiveTab);
    const fetchPositions = usePositionsStore((state) => state.fetchPositions);
    const fetchPools = usePositionsStore((state) => state.fetchPools);
    const fetchEarnOptions = usePositionsStore(
      (state) => state.fetchEarnOptions,
    );
    const { openEarn } = useEarnEntry(navigation);

    usePositionsRefresh({
      publicKey: account?.publicKey,
      network,
      isAvailable: arePositionsAvailable,
    });
    // The pool catalog says whether Earn's pool is frozen, and Earn's token
    // picker opens on both catalogs, so Home keeps them wherever Earn takes
    // deposits, not only with Positions on.
    const areBlendCatalogsNeeded = earnEnabled || arePositionsAvailable;
    useBlendCatalogs({ network, isNeeded: areBlendCatalogsNeeded });
    // Positions can hold tokens the account doesn't, whose icons nothing
    // else looks up.
    usePositionTokenIcons(network);

    // While Earn's pool is frozen, Home's ways into Earn say so in a sheet
    // instead of opening a picker with nothing to deposit into. Until its
    // status is known they open Earn as usual.
    const {
      isFrozen: isEarnPoolFrozen,
      modalRef: frozenSheetRef,
      open: openFrozenSheet,
    } = usePoolFrozenSheet(useEarnPool());
    const { restrictedPoolId, refresh: refreshRestrictedPool } =
      useHomeRestrictedPool({ publicKey: account?.publicKey, network });
    useAwaitedPositionChangeFollow({
      publicKey: account?.publicKey,
      network,
      isAvailable: arePositionsAvailable,
    });

    // Switching to a network without Earn, or the flag going off, while
    // Positions is open leaves Home on Tokens, as in the extension.
    useEffect(() => {
      if (
        isRemoteConfigInitialized &&
        !arePositionsAvailable &&
        activeTab === TabType.POSITIONS
      ) {
        setActiveTab(TabType.TOKENS);
      }
    }, [
      isRemoteConfigInitialized,
      arePositionsAvailable,
      activeTab,
      setActiveTab,
    ]);

    const handleManageAccountsPress = useCallback(() => {
      manageAccountsBottomSheetRef.current?.present();
    }, []);

    const handleConnectedAppsPress = useCallback(() => {
      connectedAppsBottomSheetRef.current?.present();
    }, []);

    // Set up navigation headers (hook handles navigation.setOptions
    // internally); the account switcher lives in the header now.
    useHomeHeaders({
      navigation,
      onAccountPress: handleManageAccountsPress,
      onConnectedAppsPress: handleConnectedAppsPress,
    });

    // NOTE: VIEW_HOME analytics event is already tracked by useNavigationAnalytics
    // when the user navigates to this screen. No need for additional tracking here.

    useEffect(() => {
      const fetchAccounts = async () => {
        await getAllAccounts();
      };

      fetchAccounts();
    }, [getAllAccounts]);

    // Prefetch the wallets-list USD totals in the background so the account
    // list opens with final values instead of loading placeholders.
    useWarmUpAccountsFiatTotals();

    const navigateToBuyXLM = useCallback(() => {
      // Navigation analytics already tracked by useNavigationAnalytics
      navigation.navigate(ROOT_NAVIGATOR_ROUTES.BUY_XLM_STACK, {
        screen: ADD_FUNDS_ROUTES.ADD_FUNDS_SCREEN,
        params: { isUnfunded: !isFunded },
      });
    }, [navigation, isFunded]);

    const handleTokenPress = useCallback(
      (tokenId: string) => {
        // Liquidity-pool rows don't have a useful TokenDetailsScreen layout
        // yet, so a tap from the Home list is a no-op. The row is still
        // displayed; we just don't navigate.
        if (
          getTokenType(tokenId) ===
          TokenTypeWithCustomToken.LIQUIDITY_POOL_SHARES
        ) {
          return;
        }

        let tokenSymbol: string;

        if (isNativeAssetId(tokenId)) {
          tokenSymbol = NATIVE_TOKEN_CODE;
        } else if (isContractId(tokenId)) {
          // For Soroban contracts, pass the contract ID as symbol initially
          // The TokenDetailsScreen will handle fetching the actual symbol
          tokenSymbol = tokenId;
        } else {
          // Classic token format: CODE:ISSUER
          [tokenSymbol] = tokenId.split(":");
        }

        navigation.navigate(ROOT_NAVIGATOR_ROUTES.TOKEN_DETAILS_SCREEN, {
          tokenId,
          tokenSymbol,
        });
      },
      [navigation],
    );

    const handleCollectiblePress = useCallback(
      ({
        collectionAddress,
        tokenId,
      }: {
        collectionAddress: string;
        tokenId: string;
      }) => {
        navigation.navigate(ROOT_NAVIGATOR_ROUTES.COLLECTIBLE_DETAILS_SCREEN, {
          collectionAddress,
          tokenId,
        });
      },
      [navigation],
    );

    const handleSendPress = useCallback(() => {
      navigation.navigate(ROOT_NAVIGATOR_ROUTES.SEND_PAYMENT_STACK, {
        screen: SEND_PAYMENT_ROUTES.TRANSACTION_TOKEN_SCREEN,
      });
    }, [navigation]);

    const handleSwapPress = useCallback(() => {
      navigation.navigate(ROOT_NAVIGATOR_ROUTES.SWAP_STACK, {
        screen: SWAP_ROUTES.SWAP_AMOUNT_SCREEN,
        params: { tokenId: NATIVE_TOKEN_CODE, tokenSymbol: NATIVE_TOKEN_CODE },
      });
    }, [navigation]);

    // Home's ways into Earn, each tagged with where it began: the frozen
    // sheet's report and the Earn session carry the same source.
    const openEarnUnlessFrozen = useCallback(
      (source: Exclude<EarnSource, "position_row" | "pool_card">) => {
        if (isEarnPoolFrozen) {
          openFrozenSheet(source);
          return;
        }
        openEarn(source);
      },
      [isEarnPoolFrozen, openFrozenSheet, openEarn],
    );

    const handleEarnPress = useCallback(() => {
      openEarnUnlessFrozen("home");
    }, [openEarnUnlessFrozen]);

    const handlePoolPress = useCallback(
      (position: BlendPoolPosition) => {
        trackPositionsPoolSelected({
          poolId: position.poolId,
          protocol: position.protocol,
        });
        navigation.navigate(ROOT_NAVIGATOR_ROUTES.POOL_POSITION_SCREEN, {
          poolId: position.poolId,
        });
      },
      [navigation],
    );

    const handlePositionsDepositPress = useCallback(() => {
      openEarnUnlessFrozen("positions_pill");
    }, [openEarnUnlessFrozen]);

    const handleStartEarningPress = useCallback(() => {
      trackPositionsEmptyCtaSelected();
      openEarnUnlessFrozen("positions_empty");
    }, [openEarnUnlessFrozen]);

    const positionsContent = useMemo(
      () =>
        arePositionsAvailable ? (
          <PositionsTab
            canDeposit={earnEnabled}
            onPoolPress={handlePoolPress}
            onDepositPress={handlePositionsDepositPress}
            onStartEarningPress={handleStartEarningPress}
            restrictedPoolId={restrictedPoolId}
          />
        ) : undefined,
      [
        arePositionsAvailable,
        earnEnabled,
        handlePoolPress,
        handlePositionsDepositPress,
        handleStartEarningPress,
        restrictedPoolId,
      ],
    );

    const handleAddTokenPress = useCallback(() => {
      navigation.navigate(ROOT_NAVIGATOR_ROUTES.MANAGE_TOKENS_STACK, {
        screen: MANAGE_TOKENS_ROUTES.ADD_TOKEN_SCREEN,
      });
    }, [navigation]);

    const handleAddCollectiblePress = useCallback(() => {
      navigation.navigate(ROOT_NAVIGATOR_ROUTES.ADD_COLLECTIBLE_SCREEN);
    }, [navigation]);

    const handleDebugPress = useCallback(() => {
      debugBottomSheetRef.current?.present();
    }, []);

    const handleDebugDismiss = useCallback(() => {
      debugBottomSheetRef.current?.dismiss();
    }, []);

    const handleWalletConnectE2EHelperPress = useCallback(() => {
      walletConnectE2EHelperRef.current?.present();
    }, []);

    // The reads behind Home's sections, shared by pull to refresh and the
    // reconnect refresh. Collectibles are read only when asked for: a pull to
    // refresh always does, a reconnect only while that tab is in error.
    const refreshSections = useCallback(
      (includeCollectibles: boolean) => {
        if (!account?.publicKey) return Promise.resolve([]);

        return Promise.all([
          fetchAccountBalances({ publicKey: account.publicKey, network }),
          includeCollectibles
            ? fetchCollectibles({ publicKey: account.publicKey, network })
            : Promise.resolve(),
          arePositionsAvailable
            ? fetchPositions({ publicKey: account.publicKey, network })
            : Promise.resolve(),
          // Again on a refresh, for a pool frozen or unfrozen since, and
          // Earn's latest rates.
          areBlendCatalogsNeeded ? fetchPools(network) : Promise.resolve(),
          areBlendCatalogsNeeded
            ? fetchEarnOptions(network)
            : Promise.resolve(),
        ]);
      },
      [
        account?.publicKey,
        network,
        fetchAccountBalances,
        fetchCollectibles,
        arePositionsAvailable,
        fetchPositions,
        areBlendCatalogsNeeded,
        fetchPools,
        fetchEarnOptions,
      ],
    );

    const handleRefresh = useCallback(async () => {
      if (!account?.publicKey) return;

      // throw it out of the loop for instant state update
      setTimeout(() => setIsRefreshing(true));

      try {
        await Promise.all([
          refreshSections(true),
          // The liquidity of a frozen Earn pool, for its Restricted badge.
          refreshRestrictedPool(),
          Promise.resolve(fetchActiveSessions(account.publicKey, network)),
          // Refresh the manage-accounts sheet's per-account USD totals too,
          // so a pull-to-refresh reflects transfers between own accounts.
          // The active account is skipped — the balances fetch above updates
          // it through the sync.
          allAccounts.length > 0
            ? fetchAccountsFiatTotals({
                publicKeys: allAccounts.map(
                  (walletAccount) => walletAccount.publicKey,
                ),
                network,
                forceRefresh: true,
                excludePublicKey: account.publicKey,
              })
            : Promise.resolve(),
        ]);
      } finally {
        setIsRefreshing(false);
      }
    }, [
      account?.publicKey,
      network,
      refreshSections,
      refreshRestrictedPool,
      fetchActiveSessions,
      fetchAccountsFiatTotals,
      allAccounts,
    ]);

    // Home's polls pause while offline, so the sections are read once when the
    // connection returns rather than waiting out the next interval. The same
    // calls as a pull to refresh makes for them; the rest is left to its own
    // schedule.
    const refreshOnReconnect = useCallback(() => {
      refreshSections(tabErrors.collectibles).catch(() => {
        // The stores report their own failures.
      });
    }, [refreshSections, tabErrors.collectibles]);
    useRefreshOnReconnect(refreshOnReconnect);

    return (
      <BaseLayout
        testID="home-screen"
        insets={{ bottom: false, top: false, left: false, right: false }}
      >
        <ManageAccounts
          accounts={allAccounts}
          activeAccount={account}
          bottomSheetRef={manageAccountsBottomSheetRef}
          isLoadingAccounts={isLoadingAllAccounts}
        />
        <ConnectedApps
          navigation={navigation}
          bottomSheetRef={connectedAppsBottomSheetRef}
        />

        <ScrollView
          testID="home-screen-scrollview"
          showsVerticalScrollIndicator={false}
          {...scrollViewProps}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => {
                handleRefresh();
              }}
              tintColor={themeColors.secondary}
              progressViewOffset={progressViewOffset}
            />
          }
          contentContainerStyle={{
            ...fillStyle,
            paddingBottom: tabBarClearance,
          }}
        >
          <HomeOfflineNotice />

          {/* HomeTotal keeps its box at the Display lg line height, so
              swapping looks never shifts the layout below. Only the
              header's height pads it above: the bar's own bottom padding is
              the gap. */}
          <HomeTotal total={total} onInfoPress={openBalanceInfo} />

          {/* 24pt from the total above and from the tabs below (Figma
              662:9780); the tab row pads its own sides. */}
          <View className="flex-row gap-[12px] w-full px-[16px] mt-[24px] mb-[24px]">
            <HomeActionButton
              Icon={Icon.Plus}
              title={t("home.buy")}
              onPress={navigateToBuyXLM}
              testID="icon-button-buy"
            />
            <HomeActionButton
              Icon={Icon.ArrowUp}
              title={t("home.send")}
              disabled={hasZeroBalance}
              onPress={handleSendPress}
              testID="icon-button-send"
            />
            {swapEnabled && (
              <HomeActionButton
                Icon={Icon.RefreshCw02}
                title={t("home.swap")}
                disabled={hasZeroBalance}
                onPress={handleSwapPress}
                testID="icon-button-swap"
              />
            )}
            {earnEnabled && (
              <HomeActionButton
                Icon={Icon.Earn}
                title={t("home.earn")}
                disabled={hasZeroBalance}
                onPress={handleEarnPress}
                testID="icon-button-earn"
              />
            )}
          </View>

          <TokensCollectiblesTabs
            // Should disable inner scrolling here since the whole Home screen is scrollable
            disableInnerScrolling
            activeTab={activeTab}
            onTabChange={setActiveTab}
            positionsContent={positionsContent}
            publicKey={account?.publicKey ?? ""}
            network={network}
            onTokenPress={handleTokenPress}
            onCollectiblePress={handleCollectiblePress}
            balanceRowTestIDPrefix="home-token"
            onAddCollectiblePress={handleAddCollectiblePress}
            // Adding a token creates a trustline, which needs XLM for the
            // reserve + fee — so its button is only useful once the account is
            // funded. The tabs also hide it while the list shows its spinner.
            onAddTokenPress={handleAddTokenPress}
            showAddTokenButton={isFunded}
            // Stands down while the grid's empty card carries its own button,
            // so the two are never both on screen, and while the grid shows
            // its first-load spinner.
            showAddCollectibleButton={showAddCollectibleButton}
            // A tab that never loaded shows its warning panel instead.
            isTokensError={tabErrors.tokens}
            isCollectiblesError={tabErrors.collectibles}
          />
        </ScrollView>

        {__DEV__ && (
          <DebugBottomSheet
            modalRef={debugBottomSheetRef}
            onDismiss={handleDebugDismiss}
          />
        )}
        <DebugTrigger onPress={handleDebugPress} />

        <PoolFrozenSheet
          modalRef={frozenSheetRef}
          title={t("earnPoolFrozen.limited")}
        />
        <BalanceInfoSheet modalRef={balanceInfoRef} reasons={total.reasons} />

        {/* WalletConnect E2E Helper - E2E Test Mode Only */}
        <WalletConnectE2EHelper ref={walletConnectE2EHelperRef} />
        <WalletConnectE2EHelperTrigger
          onPress={handleWalletConnectE2EHelperPress}
        />
      </BaseLayout>
    );
  },
);

HomeScreen.displayName = "HomeScreen";

export default HomeScreen;
