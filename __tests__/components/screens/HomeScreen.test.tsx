import { HeaderHeightContext } from "@react-navigation/elements";
import { fireEvent, act, within } from "@testing-library/react-native";
import {
  findMockSheet,
  resetMockSheets,
} from "__tests__/support/bottomSheetMock";
import {
  expectFrozenSheetOpened,
  findFrozenSheet,
} from "__tests__/support/poolFrozenSheet";
import {
  POOL_ID,
  catalogPool,
  poolPosition,
} from "__tests__/support/positionFixtures";
import {
  setLoadedPositions,
  setPoolsCatalog,
} from "__tests__/support/positionsStore";
import BigNumber from "bignumber.js";
import { getFloatingTabBarClearance } from "components/FloatingTabBar/geometry";
import { getNavigationHeaderHeight } from "components/layout/CustomNavigationHeader";
import HomeScreen from "components/screens/HomeScreen";
import { BalanceInfoBottomSheet } from "components/screens/HomeScreen/BalanceInfoBottomSheet";
import { useBlendCatalogs } from "components/screens/PositionsScreen/hooks/usePositionsRefresh";
import { BLEND_FIXED_POOL_IDS } from "config/blend";
import { getThemeColors } from "config/colors";
import { NETWORKS } from "config/constants";
import {
  EARN_ROUTES,
  MANAGE_TOKENS_ROUTES,
  ROOT_NAVIGATOR_ROUTES,
} from "config/routes";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { useEarnStore } from "ducks/earn";
import { TabType, useHomeTabsStore } from "ducks/homeTabs";
import { useNetworkStore } from "ducks/networkInfo";
import { usePositionsStore } from "ducks/positions";
import { HomeTotal } from "helpers/homeTotal";
import { hostParentOf, renderWithProviders } from "helpers/testUtils";
import React from "react";
import * as RN from "react-native";
import { StyleSheet } from "react-native";
import { ReactTestInstance, ReactTestRendererJSON } from "react-test-renderer";
import {
  trackPositionsEmptyCtaSelected,
  trackPositionsPoolSelected,
} from "services/analytics/positions";

const themeColors = getThemeColors(DEFAULT_COLOR_SCHEME);

/** The pool Earn offers on TESTNET, Home's network in these tests. */
const TESTNET_POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.TESTNET]!;

// Mutable so a test can give the screen a home indicator's inset.
let mockBottomInset = 0;

jest.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({
    top: 0,
    bottom: mockBottomInset,
    left: 0,
    right: 0,
  }),
}));

jest.mock("@gorhom/bottom-sheet", () => ({
  BottomSheetModalProvider: ({ children }: { children: React.ReactNode }) =>
    children,
  BottomSheetModal: "View",
  BottomSheetTextInput: "input",
  BottomSheetView: "View",
  BottomSheetScrollView: "ScrollView",
  BottomSheetFlatList: "FlatList",
  BottomSheetSectionList: "SectionList",
  BottomSheetDraggableView: "View",
  BottomSheetBackdrop: "View",
}));

jest.mock("components/sds/Icon", () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => "View" }),
}));

jest.mock("components/screens/HomeScreen/ManageAccountBottomSheet", () => ({
  __esModule: true,
  default: function MockManageAccountBottomSheet() {
    return null;
  },
  ManageAccountSheetHeader: function MockManageAccountSheetHeader() {
    return null;
  },
}));

jest.mock("components/screens/HomeScreen/ConnectedApps", () => ({
  __esModule: true,
  default: function MockConnectedApps() {
    return null;
  },
}));

jest.mock("components/analytics/DebugBottomSheet", () => ({
  DebugBottomSheet: function MockDebugBottomSheet() {
    return null;
  },
}));

jest.mock("components/primitives/Menu", () => {
  const MenuRoot = ({ children }: { children: React.ReactNode }) => (
    <div data-testid="menu-root">{children}</div>
  );
  const MenuTrigger = ({ children }: { children: React.ReactNode }) => (
    <div data-testid="menu-trigger">{children}</div>
  );
  const MenuContent = ({ children }: { children: React.ReactNode }) => (
    <div data-testid="menu-content">{children}</div>
  );
  const MenuItemComponent = ({
    children,
    onSelect,
  }: {
    children: React.ReactNode;
    onSelect: () => void;
  }) => (
    <button
      type="button"
      data-testid="menu-item"
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          onSelect();
        }
      }}
      role="menuitem"
      tabIndex={0}
    >
      {children}
    </button>
  );
  const MenuItemTitle = ({ children }: { children: React.ReactNode }) => (
    <div data-testid="menu-item-title">{children}</div>
  );
  const MenuItemIcon = ({
    ios,
    androidIconName,
  }: {
    ios?: { name: string };
    androidIconName?: string;
  }) => <div data-testid="menu-item-icon">{ios?.name || androidIconName}</div>;

  return {
    MenuRoot,
    MenuTrigger,
    MenuContent,
    MenuItem: MenuItemComponent,
    MenuItemTitle,
    MenuItemIcon,
  };
});

// Mock the stores
const mockFetchAccountBalances = jest.fn().mockResolvedValue(undefined);
const mockFetchCollectibles = jest.fn().mockResolvedValue(undefined);
const mockFetchActiveSessions = jest.fn().mockResolvedValue(undefined);

// Mutable so tests can simulate the initial balances fetch settling
// (read lazily at render time, after jest hoisting). Declared ahead of the
// store mocks below, which close over them.
let mockNetwork = "TESTNET";
let mockIsLoadingBalances = false;
// Drives the tokens tab's empty state, which decides both tabs' button style.
let mockIsFunded = true;
// What the balances duck holds for the tokens tab's error panel.
let mockBalancesError: string | null = null;
let mockBalancesErrorKey: string | null = null;
let mockBalancesLoadedKey: string | null = null;

// Empty by default; a test that needs Send, Swap or Earn enabled holds some.
let mockBalances: Record<string, unknown> = {};

jest.mock("ducks/balances", () => ({
  balancesKeyFor: (publicKey: string, network: string) =>
    `${publicKey}:${network}`,
  // The real rule, so the list's spinner and the Add token button agree.
  isLoadingFirstBalances:
    jest.requireActual("ducks/balances").isLoadingFirstBalances,
  useBalancesStore: jest.fn((selector) => {
    const mockState = {
      balances: mockBalances,
      pricedBalances: {},
      isLoading: mockIsLoadingBalances,
      isFunded: mockIsFunded,
      error: mockBalancesError,
      errorKey: mockBalancesErrorKey,
      loadedKey: mockBalancesLoadedKey,
      fetchAccountBalances: mockFetchAccountBalances,
    };
    return selector ? selector(mockState) : mockState;
  }),
}));

jest.mock("ducks/prices", () => ({
  usePricesStore: jest.fn((selector) => {
    const mockState = {
      pricesByNetwork: {},
      isLoading: false,
      error: null,
      lastUpdated: null,
      fetchPricesForBalances: jest.fn(),
    };
    return selector ? selector(mockState) : mockState;
  }),
  usePricesForNetwork: jest.fn(() => ({})),
}));

// Mutable so tests can land a collectible without funding the account.
let mockCollections: unknown[] = [];
// The error and loading branches both pre-empt the grid's empty view, which is
// where the CTA mounts — so both need exercising.
let mockCollectiblesError: string | null = null;
let mockIsCollectiblesLoading = false;
let mockCollectiblesFetchedKey: string | null = null;
let mockCollectiblesHasLoaded = false;

jest.mock("ducks/collectibles", () => ({
  collectiblesKeyFor: (publicKey: string, network: string) =>
    `${publicKey}:${network}`,
  // The real rule, so the grid's spinner and Add collectible agree.
  isLoadingFirstCollectibles:
    jest.requireActual("ducks/collectibles").isLoadingFirstCollectibles,
  useCollectiblesStore: jest.fn((selector) => {
    const mockState = {
      collections: mockCollections,
      isLoading: mockIsCollectiblesLoading,
      error: mockCollectiblesError,
      fetchedKey: mockCollectiblesFetchedKey,
      hasLoaded: mockCollectiblesHasLoaded,
      fetchCollectibles: mockFetchCollectibles,
    };
    return selector ? selector(mockState) : mockState;
  }),
}));

jest.mock("ducks/walletKit", () => ({
  useWalletKitStore: jest.fn(() => ({
    activeSessions: [],
    isLoading: false,
    error: null,
    fetchActiveSessions: mockFetchActiveSessions,
  })),
  StellarRpcMethods: {
    SIGN_XDR: "stellar_signXDR",
    SIGN_AND_SUBMIT_XDR: "stellar_signAndSubmitXDR",
    SIGN_MESSAGE: "stellar_signMessage",
    SIGN_AUTH_ENTRY: "stellar_signAuthEntry",
  },
  StellarRpcEvents: {
    ACCOUNTS_CHANGED: "accountsChanged",
  },
  StellarRpcChains: {},
  WALLET_KIT_METADATA: {},
  WALLET_KIT_PROJECT_ID: "test-project-id",
}));

let mockRemoteConfig: Record<string, unknown> = {};
const defaultMockRemoteConfig = () => ({
  swapEnabled: true,
  isLoading: false,
  error: null,
  isInitialized: true,
  earn_deposit: true,
});

jest.mock("ducks/remoteConfig", () => ({
  useRemoteConfigStore: jest.fn(
    (selector?: (state: Record<string, unknown>) => unknown) =>
      selector ? selector(mockRemoteConfig) : mockRemoteConfig,
  ),
}));

const mockCopyToClipboard = jest.fn();

jest.mock("hooks/useClipboard", () => ({
  useClipboard: () => ({
    copyToClipboard: mockCopyToClipboard,
  }),
}));

jest.mock("hooks/useGetActiveAccount", () => ({
  __esModule: true,
  default: () => ({
    account: {
      publicKey: "test-public-key",
      accountName: "Test Account",
    },
  }),
}));

jest.mock("hooks/useAppTranslation", () => () => ({
  t: (key: string) => {
    const translations: Record<string, string> = {
      "home.title": "Tokens",
      "home.buy": "Add",
      "home.send": "Send",
      "home.swap": "Swap",
      accountAddressCopied: "Address copied",
      "home.actions.settings": "Settings",
      "home.actions.manageTokens": "Manage Tokens",
      "home.actions.myQRCode": "My QR Code",
    };
    return translations[key] || key;
  },
}));

const mockFetchAccountsFiatTotals = jest.fn().mockResolvedValue(undefined);
jest.mock("ducks/accountsFiatTotals", () => ({
  // State is built per call so the jest-hoisted factory doesn't capture
  // mockFetchAccountsFiatTotals before its const initializes.
  useAccountsFiatTotalsStore: (
    selector?: (storeState: Record<string, unknown>) => unknown,
  ) => {
    const state = {
      fiatTotals: {},
      isLoading: false,
      fetchAccountsFiatTotals: mockFetchAccountsFiatTotals,
      syncAccountFiatTotal: jest.fn(),
    };

    return selector ? selector(state) : state;
  },
}));

jest.mock("ducks/auth", () => ({
  useAuthenticationStore: (
    selector?: (storeState: Record<string, unknown>) => unknown,
  ) => {
    const state = {
      network: mockNetwork,
      getAllAccounts: jest.fn().mockResolvedValue([]),
      renameAccount: jest.fn().mockResolvedValue(Promise.resolve()),
      selectAccount: jest.fn().mockResolvedValue(Promise.resolve()),
      isRenamingAccount: false,
      allAccounts: [
        { publicKey: "GTESTPUBLICKEY", accountName: "Test Account" },
      ],
      setSignInMethod: jest.fn(),
    };

    return selector ? selector(state) : state;
  },
  getLoginType: jest.fn((biometryType) => {
    if (!biometryType) return "password";
    if (biometryType === "FaceID" || biometryType === "Face") return "face";
    if (biometryType === "TouchID" || biometryType === "Fingerprint")
      return "fingerprint";
    return "password";
  }),
}));

// Mock the hooks
jest.mock("hooks/useBalancesList", () => ({
  useBalancesList: jest.fn(() => ({
    balanceItems: [],
    isLoading: false,
    error: null,
    // An unfunded account has no balances, hence the empty state.
    noBalances: !mockIsFunded,
    // The duck's rule over its mock, which lists no priced balances: a read
    // shows the spinner until something loaded for the account.
    isLoadingFirstBalances: jest
      .requireMock("ducks/balances")
      .isLoadingFirstBalances(
        {
          isLoading: mockIsLoadingBalances,
          pricedBalances: {},
          loadedKey: mockBalancesLoadedKey,
        },
        `test-public-key:${mockNetwork}`,
      ),
    isRefreshing: false,
    isFunded: mockIsFunded,
    handleRefresh: jest.fn(),
  })),
}));

jest.mock("hooks/useTotalBalance", () => {
  const { BigNumber: MockBigNumber } = jest.requireActual("bignumber.js");
  return {
    useTotalBalance: jest.fn(() => ({
      look: "complete",
      totalUsd: new MockBigNumber("350.75"),
      reasons: [],
    })),
  };
});

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn().mockResolvedValue("true"),
  setItem: jest.fn().mockResolvedValue(undefined),
}));

// Positions and the pool catalog refresh on focus, which needs a navigator;
// usePositionsRefresh.test covers both.
jest.mock("components/screens/PositionsScreen/hooks/usePositionsRefresh");

jest.mock("components/BottomSheet", () =>
  jest.requireActual("__tests__/support/bottomSheetMock"),
);

jest.mock("services/analytics/positions");

// The hero's shimmer reads the setting asynchronously; a settled answer keeps
// that read out of the render.
jest.mock("hooks/useIsReduceMotionEnabled", () => ({
  __esModule: true,
  default: () => false,
}));

// NativeWind doesn't turn classes into styles in tests, so a view's classes
// are read off its `className`. They are arbitrary values on purpose: with its
// rem at 14, `px-6` comes out at 21pt, not Figma's 24.
const classesOf = (node: ReactTestInstance | null | undefined) =>
  ((node?.props.className as string | undefined) ?? "").split(" ");

// The box holds the spinner as well as the total, so it stays at the total's
// line height for the two to swap without moving what is below. The header
// bar's own bottom padding is the gap above it, so the box adds none.
const expectTotalBox = (box: ReactTestInstance | null | undefined) => {
  expect(StyleSheet.flatten(box?.props.style)).toMatchObject({ height: 56 });
  expect(classesOf(box)).toEqual(
    expect.arrayContaining(["w-full", "px-[16px]"]),
  );
  expect(classesOf(box).filter((name) => /^pt-/.test(name))).toEqual([]);
};

describe("HomeScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockIsLoadingBalances = false;
    jest.requireMock("hooks/useTotalBalance").useTotalBalance.mockReturnValue({
      look: "complete",
      totalUsd: new BigNumber("350.75"),
      reasons: [],
    } satisfies HomeTotal);
    mockNetwork = "TESTNET";
    mockIsFunded = true;
    mockCollections = [];
    mockCollectiblesError = null;
    mockIsCollectiblesLoading = false;
    mockCollectiblesFetchedKey = null;
    mockCollectiblesHasLoaded = false;
    mockBalancesError = null;
    mockBalancesErrorKey = null;
    mockBalancesLoadedKey = null;
    mockBottomInset = 0;
    mockRemoteConfig = defaultMockRemoteConfig();
    mockBalances = {};
    useNetworkStore.setState({ isOffline: false });
    // Home's open tab outlives Home, so a test must not inherit the last's.
    useHomeTabsStore.setState({ activeTab: TabType.TOKENS });
  });

  const buildProps = () => ({
    navigation: {
      replace: jest.fn(),
      navigate: jest.fn(),
      setOptions: jest.fn(),
    } as never,
    route: {} as never,
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const renderHomeScreen = () =>
    renderWithProviders(
      <HomeScreen
        navigation={
          {
            replace: jest.fn(),
            navigate: jest.fn(),
            setOptions: jest.fn(),
          } as never
        }
        route={{} as never}
      />,
    );

  it("renders the total fiat balance", () => {
    const { getByText } = renderHomeScreen();
    expect(getByText("$350.75")).toBeTruthy();
  });

  it("shows the total in Display/LG/600", () => {
    const { getByText } = renderHomeScreen();

    const style = StyleSheet.flatten(getByText("$350.75").props.style);

    expect(style).toMatchObject({
      fontSize: 48,
      lineHeight: 56,
      fontWeight: "600",
    });
    // Figma sets the total's letter spacing to -4%, which React Native takes
    // in points: -0.04 * 48. fsValue is the identity in Jest.
    expect(style.letterSpacing).toBeCloseTo(-1.92, 5);
  });

  it("shrinks a long total to fit one line, so it never wraps out of its box", () => {
    const { getByText } = renderHomeScreen();

    // The box is fixed to one 56pt line: a second line would spill onto the
    // action tiles. React Native shrinks the text to fit, to 60% at most.
    expect(getByText("$350.75").props).toMatchObject({
      numberOfLines: 1,
      adjustsFontSizeToFit: true,
      minimumFontScale: 0.6,
    });
  });

  it("keeps the total in a box as tall as its 56pt line, with 16pt sides and no padding above", () => {
    const { getByText } = renderHomeScreen();

    expectTotalBox(hostParentOf(getByText("$350.75")));
  });

  it("keeps the shimmer in that same box, so swapping them shifts nothing", () => {
    const { useTotalBalance } = jest.requireMock("hooks/useTotalBalance");
    useTotalBalance.mockReturnValue({
      look: "loading",
      totalUsd: null,
      reasons: [],
    });

    const { getByTestId, queryByText } = renderHomeScreen();

    const shimmer = getByTestId("home-total-shimmer", {
      includeHiddenElements: true,
    });
    let box = hostParentOf(shimmer);
    while (box && StyleSheet.flatten(box.props.style)?.height === undefined) {
      box = hostParentOf(box);
    }
    expectTotalBox(box);
    expect(queryByText("$0.00")).toBeNull();
  });

  it("lays the action row out with 16pt sides and 24pt above and below", () => {
    const { getByTestId } = renderHomeScreen();

    const row = hostParentOf(getByTestId("icon-button-buy"));

    expect(hostParentOf(getByTestId("icon-button-send"))).toBe(row);
    expect(classesOf(row)).toEqual(
      expect.arrayContaining([
        "flex-row",
        "gap-[12px]",
        "w-full",
        "px-[16px]",
        "mt-[24px]",
        "mb-[24px]",
      ]),
    );
    // Nothing else pads the row: the old `px-6 py-6` must not linger beside
    // the new classes.
    expect(classesOf(row).filter((name) => /^p[xy]?-/.test(name))).toEqual([
      "px-[16px]",
    ]);
  });

  it("ends the scroll content with the pill's clearance", () => {
    // The iPhone 17 Pro's home indicator, so a clearance that ignored the
    // inset would show.
    mockBottomInset = 34;

    const { getByTestId } = renderHomeScreen();

    // The screen runs under the floating tab bar, so the content ends this
    // far up for the inline add button to scroll clear of the pill. It still
    // grows to the viewport, so the empty states keep centring in it.
    expect(
      StyleSheet.flatten(
        getByTestId("home-screen-scrollview").props.contentContainerStyle,
      ),
    ).toMatchObject({
      paddingBottom: getFloatingTabBarClearance(mockBottomInset),
    });
  });

  // The header floats over the screen (useHomeHeaders), so the content and
  // the pull-to-refresh spinner start under it.
  describe("under the floating header", () => {
    const renderUnderHeader = (headerHeight?: number) =>
      renderWithProviders(
        <HeaderHeightContext.Provider value={headerHeight}>
          <HomeScreen {...buildProps()} />
        </HeaderHeightContext.Provider>,
      );

    const scrollView = (view: ReturnType<typeof renderUnderHeader>) =>
      view.getByTestId("home-screen-scrollview");

    // Where the content and the spinner start, as useScrollUnderHeader puts
    // them: an inset on iOS (the spinner follows it), padding and an offset
    // spinner on Android.
    const contentTop = (view: ReturnType<typeof renderUnderHeader>) => {
      const { props } = scrollView(view);
      return RN.Platform.OS === "ios"
        ? {
            inset: props.contentInset?.top,
            offset: props.contentOffset?.y,
            padding: StyleSheet.flatten(props.contentContainerStyle).paddingTop,
            spinner: props.refreshControl.props.progressViewOffset,
          }
        : {
            padding: StyleSheet.flatten(props.contentContainerStyle).paddingTop,
            spinner: props.refreshControl.props.progressViewOffset,
          };
    };

    afterEach(() => jest.restoreAllMocks());

    it("starts the content below the header the navigator measured, on iOS by an inset", () => {
      // An update banner makes the header taller than the bar alone.
      const view = renderUnderHeader(180);

      expect(contentTop(view)).toEqual({
        inset: 180,
        offset: -180,
        padding: undefined,
        spinner: undefined,
      });
    });

    it("pads the content and offsets the spinner by the header on Android", () => {
      jest.replaceProperty(RN.Platform, "OS", "android");

      const view = renderUnderHeader(180);

      expect(contentTop(view)).toEqual({ padding: 180, spinner: 180 });
    });

    it("never starts above the bar's own height", () => {
      // Before it measures the header, the navigator reports a generic
      // height that's shorter than the bar, and without a navigator there's
      // none. The test's top inset is 0, so the row starts at 45.
      const barHeight = getNavigationHeaderHeight(0);

      [undefined, 60].forEach((reported) => {
        const view = renderUnderHeader(reported);

        expect(contentTop(view)).toMatchObject({
          inset: barHeight,
          offset: -barHeight,
        });
        view.unmount();
      });
    });
  });

  it("shows a zero fiat total when no balance is priced", () => {
    const { useTotalBalance } = jest.requireMock("hooks/useTotalBalance");
    useTotalBalance.mockReturnValue({
      look: "complete",
      totalUsd: new BigNumber(0),
      reasons: [],
    });

    const { getByText } = renderHomeScreen();

    expect(getByText("$0.00")).toBeTruthy();
  });

  it("shows $-- when a funded account's prices fail and nothing else counts", () => {
    // A confident $0.00 would misreport a funded wallet as empty.
    const { useTotalBalance } = jest.requireMock("hooks/useTotalBalance");
    useTotalBalance.mockReturnValue({
      look: "unknown",
      totalUsd: null,
      reasons: ["prices_failed"],
    });

    const { getByText, queryByText, queryByTestId } = renderHomeScreen();

    expect(getByText("$--")).toBeTruthy();
    expect(queryByText("$0.00")).toBeNull();
    expect(
      queryByTestId("home-total-shimmer", { includeHiddenElements: true }),
    ).toBeNull();
  });

  it("mutes a partial total and opens Balance information when it is pressed", () => {
    const { useTotalBalance } = jest.requireMock("hooks/useTotalBalance");
    useTotalBalance.mockReturnValue({
      look: "partial",
      totalUsd: new BigNumber("795.10"),
      reasons: ["positions_failed"],
    });

    const { getByTestId, getByText } = renderHomeScreen();

    expect(getByText("$795.10")).toHaveStyle({
      color: themeColors.text.secondary,
    });

    fireEvent.press(getByTestId("home-total-button"));

    expect(
      findMockSheet(BalanceInfoBottomSheet)?.ref.present,
    ).toHaveBeenCalled();
  });

  it("renders action buttons correctly, without the removed copy button", () => {
    const { getByText, queryByTestId } = renderHomeScreen();

    expect(getByText("Add")).toBeTruthy();
    expect(getByText("Send")).toBeTruthy();
    // Copy moved into the manage-accounts sheet
    expect(queryByTestId("icon-button-copy")).toBeNull();
  });

  describe("Earn button", () => {
    it("shows once the flags have loaded with earn_deposit on", () => {
      const { getByTestId } = renderHomeScreen();

      expect(getByTestId("icon-button-earn")).toBeTruthy();
    });

    it("stays hidden until the flags have loaded", () => {
      mockRemoteConfig = { ...defaultMockRemoteConfig(), isInitialized: false };

      const { queryByTestId } = renderHomeScreen();

      expect(queryByTestId("icon-button-earn")).toBeNull();
    });

    it("hides when earn_deposit is off", () => {
      mockRemoteConfig = { ...defaultMockRemoteConfig(), earn_deposit: false };

      const { queryByTestId } = renderHomeScreen();

      expect(queryByTestId("icon-button-earn")).toBeNull();
    });
  });

  it("calls all fetch functions when refresh is triggered", async () => {
    const { getByTestId } = renderHomeScreen();

    const scrollView = getByTestId("home-screen-scrollview");

    const { refreshControl } = scrollView.props;

    await act(async () => {
      await refreshControl.props.onRefresh();
    });

    act(() => {
      jest.runAllTimers();
    });

    expect(mockFetchAccountBalances).toHaveBeenCalledWith({
      publicKey: "test-public-key",
      network: "TESTNET",
    });
    expect(mockFetchAccountsFiatTotals).toHaveBeenCalledWith({
      publicKeys: ["GTESTPUBLICKEY"],
      network: "TESTNET",
      forceRefresh: true,
      excludePublicKey: "test-public-key",
    });
    expect(mockFetchCollectibles).toHaveBeenCalledWith({
      publicKey: "test-public-key",
      network: "TESTNET",
    });
    expect(mockFetchActiveSessions).toHaveBeenCalledWith(
      "test-public-key",
      "TESTNET",
    );
  });

  describe("offline", () => {
    const goOffline = () =>
      act(() => {
        useNetworkStore.setState({ isOffline: true });
      });
    const comeBack = () =>
      act(() => {
        useNetworkStore.setState({ isOffline: false });
      });

    it("shows the notice above the total while offline", () => {
      useNetworkStore.setState({ isOffline: true });

      const { getByTestId, getByText, toJSON } = renderHomeScreen();

      expect(getByTestId("home-offline-notice")).toBeTruthy();
      expect(getByText("home.offline")).toBeTruthy();
      // In the neutral alert card, after its info icon.
      expect(getByTestId("home-offline-notice-card-message")).toHaveTextContent(
        "home.offline",
      );
      expect(getByTestId("home-offline-notice-card-icon")).toBeTruthy();
      // The notice is the scroll content's first child, so the total sits
      // below it.
      const testIds: string[] = [];
      const collect = (node: unknown) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) {
          node.forEach(collect);
          return;
        }
        const { props, children } = node as ReactTestRendererJSON;
        if (props?.testID) testIds.push(props.testID as string);
        children?.forEach(collect);
      };
      collect(toJSON());
      expect(testIds.indexOf("home-offline-notice")).toBeGreaterThan(-1);
      expect(testIds.indexOf("home-offline-notice")).toBeLessThan(
        testIds.indexOf("home-total-amount"),
      );
    });

    it("shows no notice while online", () => {
      const { queryByTestId } = renderHomeScreen();

      expect(queryByTestId("home-offline-notice")).toBeNull();
    });

    describe("on reconnecting", () => {
      let fetchPositions: jest.Mock;
      let fetchPools: jest.Mock;
      let fetchEarnOptions: jest.Mock;

      beforeEach(() => {
        mockRemoteConfig = {
          ...defaultMockRemoteConfig(),
          positions_enabled: true,
        };
        fetchPositions = jest.fn().mockResolvedValue(null);
        fetchPools = jest.fn().mockResolvedValue(true);
        fetchEarnOptions = jest.fn().mockResolvedValue(true);
        usePositionsStore.setState({
          fetchPositions,
          fetchPools,
          fetchEarnOptions,
        });
      });

      it("refreshes balances, positions and the catalogs once, and nothing else", () => {
        useNetworkStore.setState({ isOffline: true });
        renderHomeScreen();
        mockFetchAccountBalances.mockClear();

        comeBack();

        expect(mockFetchAccountBalances).toHaveBeenCalledTimes(1);
        expect(mockFetchAccountBalances).toHaveBeenCalledWith({
          publicKey: "test-public-key",
          network: "TESTNET",
        });
        expect(fetchPositions).toHaveBeenCalledTimes(1);
        expect(fetchPools).toHaveBeenCalledTimes(1);
        expect(fetchEarnOptions).toHaveBeenCalledTimes(1);
        expect(mockFetchCollectibles).not.toHaveBeenCalled();
        expect(mockFetchActiveSessions).not.toHaveBeenCalled();
        expect(mockFetchAccountsFiatTotals).not.toHaveBeenCalledWith(
          expect.objectContaining({ forceRefresh: true }),
        );
      });

      it("reads the collectibles too when that tab is in error", () => {
        mockCollectiblesError = "boom";
        mockCollectiblesFetchedKey = "test-public-key:TESTNET";
        renderHomeScreen();
        goOffline();

        comeBack();

        expect(mockFetchCollectibles).toHaveBeenCalledTimes(1);
      });

      it("leaves Positions and the catalogs alone when they are off", () => {
        mockRemoteConfig = {
          ...defaultMockRemoteConfig(),
          earn_deposit: false,
          positions_enabled: false,
        };
        renderHomeScreen();
        goOffline();

        comeBack();

        expect(fetchPositions).not.toHaveBeenCalled();
        expect(fetchPools).not.toHaveBeenCalled();
        expect(fetchEarnOptions).not.toHaveBeenCalled();
      });

      it("reads nothing on mount while online", () => {
        renderHomeScreen();

        expect(fetchPositions).not.toHaveBeenCalled();
        expect(fetchPools).not.toHaveBeenCalled();
      });
    });
  });

  it("warms up the wallets-list fiat totals once the balances fetch settles", () => {
    mockIsLoadingBalances = true;
    const { rerender } = renderWithProviders(<HomeScreen {...buildProps()} />);

    // Balances are still loading — the warm-up must wait its turn.
    expect(mockFetchAccountsFiatTotals).not.toHaveBeenCalled();

    mockIsLoadingBalances = false;
    // Fresh props so React.memo doesn't bail out of the re-render.
    rerender(<HomeScreen {...buildProps()} />);

    expect(mockFetchAccountsFiatTotals).toHaveBeenCalledWith({
      publicKeys: ["GTESTPUBLICKEY"],
      network: "TESTNET",
      excludePublicKey: "test-public-key",
    });

    // One-shot per network: later balances polls must not re-trigger it.
    mockIsLoadingBalances = true;
    rerender(<HomeScreen {...buildProps()} />);
    mockIsLoadingBalances = false;
    rerender(<HomeScreen {...buildProps()} />);

    expect(mockFetchAccountsFiatTotals).toHaveBeenCalledTimes(1);
  });

  it("re-warms the wallets-list fiat totals after a network switch", () => {
    mockIsLoadingBalances = true;
    const { rerender } = renderWithProviders(<HomeScreen {...buildProps()} />);
    mockIsLoadingBalances = false;
    rerender(<HomeScreen {...buildProps()} />);
    expect(mockFetchAccountsFiatTotals).toHaveBeenCalledTimes(1);

    // Switching networks refetches balances for the new network; once they
    // settle, the totals warm up again so the sheet opens with the right
    // values instead of the previous network's.
    mockNetwork = "PUBLIC";
    mockIsLoadingBalances = true;
    rerender(<HomeScreen {...buildProps()} />);
    mockIsLoadingBalances = false;
    rerender(<HomeScreen {...buildProps()} />);

    expect(mockFetchAccountsFiatTotals).toHaveBeenCalledTimes(2);
    expect(mockFetchAccountsFiatTotals).toHaveBeenLastCalledWith(
      expect.objectContaining({ network: "PUBLIC" }),
    );
  });

  describe("tokens error panel", () => {
    it("shows while the first balances read failed for the active account", () => {
      mockBalancesError = "Failed to fetch balances";
      mockBalancesErrorKey = "test-public-key:TESTNET";

      const { getByTestId, queryByTestId } = renderHomeScreen();

      expect(getByTestId("home-tab-error-tokens")).toBeTruthy();
      expect(getByTestId("home-tab-error-tokens-entry")).toBeDisabled();
      expect(queryByTestId("home-add-token-button")).toBeNull();
    });

    it("clears once a fetch succeeds", () => {
      mockBalancesError = "Failed to fetch balances";
      mockBalancesErrorKey = "test-public-key:TESTNET";
      const { queryByTestId, rerender } = renderHomeScreen();
      expect(queryByTestId("home-tab-error-tokens")).toBeTruthy();

      mockBalancesError = null;
      mockBalancesErrorKey = null;
      mockBalancesLoadedKey = "test-public-key:TESTNET";
      rerender(
        <HomeScreen
          navigation={
            {
              replace: jest.fn(),
              navigate: jest.fn(),
              setOptions: jest.fn(),
            } as never
          }
          route={{} as never}
        />,
      );

      expect(queryByTestId("home-tab-error-tokens")).toBeNull();
    });

    it("stays away when the error belongs to another account", () => {
      mockBalancesError = "Failed to fetch balances";
      mockBalancesErrorKey = "other-public-key:TESTNET";

      const { queryByTestId } = renderHomeScreen();

      expect(queryByTestId("home-tab-error-tokens")).toBeNull();
    });
  });

  describe("HomeScreen add button style", () => {
    // A collection the grid shows, for the tests that need the grid to have
    // content (Add collectible only follows a grid with content).
    const visibleCollection = {
      collectionAddress: "CCOLLECTION",
      collectionName: "Test Collection",
      count: 1,
      items: [{ tokenId: "1", isHidden: false }],
    };

    it("shows Add token on the tokens tab and Add collectible after switching", () => {
      mockCollections = [visibleCollection];

      const { getByTestId, queryByTestId } = renderHomeScreen();

      // Tokens tab is the default
      expect(getByTestId("home-add-token-button")).toBeTruthy();
      expect(queryByTestId("home-add-collectible-button")).toBeNull();

      // Switch to the collectibles tab
      fireEvent.press(getByTestId("tab-collectibles"));

      expect(getByTestId("home-add-collectible-button")).toBeTruthy();
      expect(queryByTestId("home-add-token-button")).toBeNull();
    });

    // Figma puts Add Collectible inside the empty card (?node-id=372-11772),
    // whatever the tokens tab shows, so the card always carries the action
    // and Add collectible stands down.
    it.each([
      ["unfunded", false],
      ["funded", true],
    ])(
      "puts the button in the empty collectibles card while %s, without Add collectible",
      (_name, isFunded) => {
        mockIsFunded = isFunded;

        const { getByTestId, queryByTestId } = renderHomeScreen();

        fireEvent.press(getByTestId("tab-collectibles"));

        expect(
          within(getByTestId("collectibles-empty-state")).getByTestId(
            "add-collectible-empty-state-button",
          ),
        ).toBeTruthy();
        expect(queryByTestId("home-add-collectible-button")).toBeNull();
      },
    );

    // A funded account's first load (after unlock, or an account switch)
    // fills the tab with the list's spinner until its balances are priced.
    it("hides Add token while the token list shows its spinner, and shows it once the balances land", () => {
      mockIsLoadingBalances = true;

      const { getByTestId, queryByTestId, rerender } = renderWithProviders(
        <HomeScreen {...buildProps()} />,
      );

      expect(getByTestId("balances-list-spinner")).toBeTruthy();
      expect(queryByTestId("home-add-token-button")).toBeNull();

      mockIsLoadingBalances = false;
      // Fresh props so React.memo doesn't bail out of the re-render.
      rerender(<HomeScreen {...buildProps()} />);

      expect(queryByTestId("balances-list-spinner")).toBeNull();
      expect(getByTestId("home-add-token-button")).toBeTruthy();
    });

    // An unfunded account lists nothing even once loaded, so only the
    // loaded mark tells its refresh (pull to refresh, the poll) from its
    // first load.
    describe("unfunded account", () => {
      beforeEach(() => {
        mockIsFunded = false;
      });

      it("shows the spinner during its first load", () => {
        mockIsLoadingBalances = true;

        const { getByTestId, queryByTestId } = renderHomeScreen();

        expect(getByTestId("balances-list-spinner")).toBeTruthy();
        expect(queryByTestId("unfunded-account-empty-state")).toBeNull();
      });

      it("keeps its card, with no spinner, while a refresh runs", () => {
        mockBalancesLoadedKey = "test-public-key:TESTNET";
        mockIsLoadingBalances = true;

        const { getByTestId, queryByTestId } = renderHomeScreen();

        expect(getByTestId("unfunded-account-empty-state")).toBeTruthy();
        expect(queryByTestId("balances-list-spinner")).toBeNull();
      });
    });

    it("shows no Add token button while the account is unfunded", () => {
      mockIsFunded = false;

      const { queryByTestId } = renderHomeScreen();

      expect(queryByTestId("home-add-token-button")).toBeNull();
    });

    // The card only shows on an empty grid, so a grid with content ends with
    // Add collectible instead. Holding a collectible needs no funded account,
    // so that's reachable unfunded too.
    it.each([
      ["unfunded", false],
      ["funded", true],
    ])(
      "ends a grid with content with Add collectible while %s",
      (_name, isFunded) => {
        mockIsFunded = isFunded;
        mockCollections = [visibleCollection];

        const { getByTestId, queryByTestId } = renderHomeScreen();

        fireEvent.press(getByTestId("tab-collectibles"));

        expect(getByTestId("home-add-collectible-button")).toBeTruthy();
        expect(queryByTestId("add-collectible-empty-state-button")).toBeNull();
      },
    );

    // A collectibles read that never succeeded for this account and network
    // shows the panel in place of the grid, with its Add collectible disabled,
    // so no enabled Add collectible button is on screen.
    it("shows the collectibles panel and no enabled Add collectible while the first read fails", () => {
      mockCollectiblesError = "Error loading collectibles";
      mockCollectiblesFetchedKey = "test-public-key:TESTNET";

      const { getByTestId, queryByTestId } = renderHomeScreen();

      fireEvent.press(getByTestId("tab-collectibles"));

      expect(getByTestId("home-tab-error-collectibles")).toBeTruthy();
      expect(getByTestId("home-tab-error-collectibles-entry")).toBeDisabled();
      expect(queryByTestId("add-collectible-empty-state-button")).toBeNull();
      expect(queryByTestId("home-add-collectible-button")).toBeNull();
    });

    // The grid's spinner fills the tab, and shows only while nothing has
    // loaded yet for the account and network. A refresh over loaded
    // collections (Home's pull to refresh, for one) keeps the grid and Add
    // collectible, and updates them in place.
    describe("while the collectibles load", () => {
      const ACTIVE_KEY = "test-public-key:TESTNET";

      it("shows the spinner and no Add collectible during the first read", () => {
        mockIsCollectiblesLoading = true;
        mockCollectiblesFetchedKey = ACTIVE_KEY;

        const { getByTestId, queryByTestId } = renderHomeScreen();

        fireEvent.press(getByTestId("tab-collectibles"));

        expect(getByTestId("collectibles-grid-spinner")).toBeTruthy();
        expect(queryByTestId("home-add-collectible-button")).toBeNull();
      });

      it("keeps the grid and Add collectible while a refresh runs over loaded collections", () => {
        mockCollections = [visibleCollection];
        mockIsCollectiblesLoading = true;
        mockCollectiblesFetchedKey = ACTIVE_KEY;
        mockCollectiblesHasLoaded = true;

        const { getByTestId, queryByTestId } = renderHomeScreen();

        fireEvent.press(getByTestId("tab-collectibles"));

        expect(queryByTestId("collectibles-grid-spinner")).toBeNull();
        expect(getByTestId("collection-section-CCOLLECTION")).toBeTruthy();
        expect(getByTestId("home-add-collectible-button")).toBeTruthy();
      });

      // A new key (an account or a network switch) starts the store over:
      // nothing has loaded for it yet. The mocks keep one account, so the
      // network moves here.
      it("shows the spinner again for a new key's first read", () => {
        mockCollections = [visibleCollection];
        mockCollectiblesFetchedKey = ACTIVE_KEY;
        mockCollectiblesHasLoaded = true;

        const { getByTestId, queryByTestId, rerender } = renderWithProviders(
          <HomeScreen {...buildProps()} />,
        );

        fireEvent.press(getByTestId("tab-collectibles"));

        expect(getByTestId("home-add-collectible-button")).toBeTruthy();

        mockNetwork = "PUBLIC";
        mockCollections = [];
        mockIsCollectiblesLoading = true;
        mockCollectiblesFetchedKey = "test-public-key:PUBLIC";
        mockCollectiblesHasLoaded = false;
        // Fresh props so React.memo doesn't bail out of the re-render.
        rerender(<HomeScreen {...buildProps()} />);

        expect(getByTestId("collectibles-grid-spinner")).toBeTruthy();
        expect(queryByTestId("home-add-collectible-button")).toBeNull();
      });
    });

    // Hidden items aren't on the visible grid, so it still renders its empty
    // card, which carries the button.
    it("treats a grid of only hidden collectibles as empty", () => {
      mockCollections = [
        {
          ...visibleCollection,
          items: [{ tokenId: "1", isHidden: true }],
        },
      ];

      const { getByTestId, queryByTestId } = renderHomeScreen();

      fireEvent.press(getByTestId("tab-collectibles"));

      expect(getByTestId("add-collectible-empty-state-button")).toBeTruthy();
      expect(queryByTestId("home-add-collectible-button")).toBeNull();
    });

    // The buttons used to float over the scroll view, anchored above the tab
    // bar. They end each list now, so they have to live inside the scroll view.
    it("scrolls the Add token button with the list", () => {
      const { getByTestId } = renderHomeScreen();

      expect(
        within(getByTestId("home-screen-scrollview")).getByTestId(
          "home-add-token-button",
        ),
      ).toBeTruthy();
    });

    it("scrolls the Add collectible button with the list", () => {
      mockCollections = [visibleCollection];

      const { getByTestId } = renderHomeScreen();

      fireEvent.press(getByTestId("tab-collectibles"));

      expect(
        within(getByTestId("home-screen-scrollview")).getByTestId(
          "home-add-collectible-button",
        ),
      ).toBeTruthy();
    });

    it("opens the Add token screen from the Add token button", () => {
      const navigate = jest.fn();
      const { getByTestId } = renderWithProviders(
        <HomeScreen
          navigation={
            { replace: jest.fn(), navigate, setOptions: jest.fn() } as never
          }
          route={{} as never}
        />,
      );

      fireEvent.press(getByTestId("home-add-token-button"));

      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.MANAGE_TOKENS_STACK,
        { screen: MANAGE_TOKENS_ROUTES.ADD_TOKEN_SCREEN },
      );
    });

    it.each([
      ["the Add collectible button", "home-add-collectible-button", true],
      ["the empty card's button", "add-collectible-empty-state-button", false],
    ])(
      "opens the Add collectible screen from %s",
      (_name, testID, hasCollectibles) => {
        mockCollections = hasCollectibles ? [visibleCollection] : [];
        const navigate = jest.fn();
        const { getByTestId } = renderWithProviders(
          <HomeScreen
            navigation={
              { replace: jest.fn(), navigate, setOptions: jest.fn() } as never
            }
            route={{} as never}
          />,
        );

        fireEvent.press(getByTestId("tab-collectibles"));
        fireEvent.press(getByTestId(testID));

        expect(navigate).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledWith(
          ROOT_NAVIGATOR_ROUTES.ADD_COLLECTIBLE_SCREEN,
        );
      },
    );

    // While collectibles load, a pull to refresh included, the grid shows a
    // spinner that fills the tab, so a button below it would sit at the
    // bottom of the screen. It goes then, even over a grid with content.
    it("hides Add collectible while collectibles load", () => {
      mockIsCollectiblesLoading = true;
      mockCollections = [visibleCollection];

      const { getByTestId, queryByTestId } = renderHomeScreen();

      fireEvent.press(getByTestId("tab-collectibles"));

      expect(getByTestId("collectibles-grid-spinner")).toBeTruthy();
      expect(queryByTestId("home-add-collectible-button")).toBeNull();
    });

    it("keeps Add collectible enabled once collectibles have loaded", () => {
      mockIsCollectiblesLoading = false;
      mockCollections = [visibleCollection];

      const { getByTestId } = renderHomeScreen();

      fireEvent.press(getByTestId("tab-collectibles"));

      expect(
        getByTestId("home-add-collectible-button").props.accessibilityState,
      ).toEqual(expect.objectContaining({ disabled: false }));
    });
  });
  describe("Positions", () => {
    const positionsConfig = () => ({
      ...defaultMockRemoteConfig(),
      positions_enabled: true,
    });

    const loadPositions = (positions = [poolPosition()]) =>
      setLoadedPositions(positions, {
        publicKey: "test-public-key",
        network: mockNetwork as never,
      });

    beforeEach(() => {
      usePositionsStore.getState().reset();
      useEarnStore.getState().resetEarn();
    });

    it("shows the tab once its flag is on", () => {
      const { queryByTestId, rerender } = renderHomeScreen();
      expect(queryByTestId("tab-positions")).toBeNull();

      mockRemoteConfig = positionsConfig();
      rerender(<HomeScreen {...buildProps()} />);

      expect(queryByTestId("tab-positions")).toBeTruthy();
    });

    it("opens a pool's position from its card, reporting it", () => {
      mockRemoteConfig = positionsConfig();
      loadPositions();
      useHomeTabsStore.setState({ activeTab: TabType.POSITIONS });
      const props = buildProps();

      const { getByTestId } = renderWithProviders(<HomeScreen {...props} />);
      fireEvent.press(getByTestId(`pool-card-${POOL_ID}`));

      expect(trackPositionsPoolSelected).toHaveBeenCalledWith({
        poolId: POOL_ID,
        protocol: "blend",
      });
      expect(
        (props.navigation as unknown as { navigate: jest.Mock }).navigate,
      ).toHaveBeenCalledWith(ROOT_NAVIGATOR_ROUTES.POOL_POSITION_SCREEN, {
        poolId: POOL_ID,
      });
    });

    it("starts Earn from the empty tab, tagged as such and reported", () => {
      mockRemoteConfig = positionsConfig();
      loadPositions([]);
      useHomeTabsStore.setState({ activeTab: TabType.POSITIONS });
      const props = buildProps();

      const { getByTestId } = renderWithProviders(<HomeScreen {...props} />);
      fireEvent.press(getByTestId("positions-start-earning-button"));

      expect(trackPositionsEmptyCtaSelected).toHaveBeenCalled();
      expect(useEarnStore.getState().source).toBe("positions_empty");
      expect(
        (props.navigation as unknown as { navigate: jest.Mock }).navigate,
      ).toHaveBeenCalledWith(ROOT_NAVIGATOR_ROUTES.EARN_STACK, {
        screen: EARN_ROUTES.EARN_TOKEN_PICKER_SCREEN,
      });
    });

    it("tags the tab's Deposit button's Earn session", () => {
      mockRemoteConfig = positionsConfig();
      loadPositions();
      useHomeTabsStore.setState({ activeTab: TabType.POSITIONS });

      const { getByTestId } = renderHomeScreen();
      fireEvent.press(getByTestId("positions-deposit-button"));

      expect(useEarnStore.getState().source).toBe("positions_pill");
    });

    it("tags the Earn button's session as Home's", () => {
      mockBalances = { XLM: { total: new BigNumber(10) } };
      useEarnStore.getState().setSource("positions_pill");

      const { getByTestId } = renderHomeScreen();
      fireEvent.press(getByTestId("icon-button-earn"));

      expect(useEarnStore.getState().source).toBe("home");
    });

    it("goes back to Tokens when Positions go away", () => {
      useHomeTabsStore.setState({ activeTab: TabType.POSITIONS });

      renderHomeScreen();

      expect(useHomeTabsStore.getState().activeTab).toBe(TabType.TOKENS);
    });

    it("keeps the Blend catalogs wherever Earn takes deposits, Positions on or off", () => {
      renderHomeScreen();

      expect(useBlendCatalogs).toHaveBeenLastCalledWith({
        network: "TESTNET",
        isNeeded: true,
      });

      mockRemoteConfig = {
        ...defaultMockRemoteConfig(),
        earn_deposit: false,
        positions_enabled: false,
      };
      renderHomeScreen();

      expect(useBlendCatalogs).toHaveBeenLastCalledWith({
        network: "TESTNET",
        isNeeded: false,
      });

      mockRemoteConfig = { ...positionsConfig(), earn_deposit: false };
      renderHomeScreen();

      expect(useBlendCatalogs).toHaveBeenLastCalledWith({
        network: "TESTNET",
        isNeeded: true,
      });
    });

    // A frozen pool takes no deposits, so Home's ways into Earn say so in a
    // sheet over Home instead of opening a picker with nothing to offer.
    describe("while Earn's pool is frozen", () => {
      const expectTurnedAway = (
        navigate: jest.Mock,
        source: "home" | "positions_pill" | "positions_empty",
      ) => {
        expect(navigate).not.toHaveBeenCalledWith(
          ROOT_NAVIGATOR_ROUTES.EARN_STACK,
          expect.anything(),
        );
        expectFrozenSheetOpened({
          poolId: TESTNET_POOL_ID,
          poolStatus: "FROZEN",
          source,
        });
      };

      beforeEach(() => {
        resetMockSheets();
        mockRemoteConfig = positionsConfig();
        mockBalances = { XLM: { total: new BigNumber(10) } };
        setPoolsCatalog(
          [catalogPool({ id: TESTNET_POOL_ID, status: "FROZEN" })],
          NETWORKS.TESTNET,
        );
      });

      it("answers the Earn button with a sheet that says deposits are limited", () => {
        // No Earn session starts, so its tag stays as it was.
        useEarnStore.getState().setSource("positions_pill");
        const props = buildProps();
        const { getByTestId, getByText } = renderWithProviders(
          <HomeScreen {...props} />,
        );

        fireEvent.press(getByTestId("icon-button-earn"));

        expectTurnedAway(
          (props.navigation as unknown as { navigate: jest.Mock }).navigate,
          "home",
        );
        expect(getByText("earnPoolFrozen.limited")).toBeTruthy();
        expect(useEarnStore.getState().source).toBe("positions_pill");
      });

      it("answers the Positions tab's Deposit the same way", () => {
        loadPositions();
        useHomeTabsStore.setState({ activeTab: TabType.POSITIONS });
        const props = buildProps();
        const { getByTestId } = renderWithProviders(<HomeScreen {...props} />);

        fireEvent.press(getByTestId("positions-deposit-button"));

        expectTurnedAway(
          (props.navigation as unknown as { navigate: jest.Mock }).navigate,
          "positions_pill",
        );
      });

      it("answers the empty tab's Start Earning the same way, still reporting the tap", () => {
        loadPositions([]);
        useHomeTabsStore.setState({ activeTab: TabType.POSITIONS });
        const props = buildProps();
        const { getByTestId } = renderWithProviders(<HomeScreen {...props} />);

        fireEvent.press(getByTestId("positions-start-earning-button"));

        expect(trackPositionsEmptyCtaSelected).toHaveBeenCalled();
        expectTurnedAway(
          (props.navigation as unknown as { navigate: jest.Mock }).navigate,
          "positions_empty",
        );
      });

      it("opens Earn as usual until the pool's status is known", () => {
        usePositionsStore.setState({ pools: null, poolsNetwork: null });
        const props = buildProps();
        const { getByTestId } = renderWithProviders(<HomeScreen {...props} />);

        fireEvent.press(getByTestId("icon-button-earn"));

        expect(
          (props.navigation as unknown as { navigate: jest.Mock }).navigate,
        ).toHaveBeenCalledWith(ROOT_NAVIGATOR_ROUTES.EARN_STACK, {
          screen: EARN_ROUTES.EARN_TOKEN_PICKER_SCREEN,
        });
        expect(findFrozenSheet()?.ref.present).not.toHaveBeenCalled();
      });
    });

    it("re-reads both Blend catalogs on a pull to refresh, for the pool's status and Earn's rates", async () => {
      const fetchPools = jest.fn().mockResolvedValue(true);
      const fetchEarnOptions = jest.fn().mockResolvedValue(true);
      usePositionsStore.setState({ fetchPools, fetchEarnOptions });

      const { getByTestId } = renderHomeScreen();
      await act(async () => {
        await getByTestId(
          "home-screen-scrollview",
        ).props.refreshControl.props.onRefresh();
      });

      expect(fetchPools).toHaveBeenCalledWith("TESTNET");
      expect(fetchEarnOptions).toHaveBeenCalledWith("TESTNET");
    });

    it("refreshes positions on a pull to refresh", async () => {
      mockRemoteConfig = positionsConfig();
      const fetchPositions = jest.fn().mockResolvedValue(null);
      usePositionsStore.setState({ fetchPositions });

      const { getByTestId } = renderHomeScreen();
      await act(async () => {
        await getByTestId(
          "home-screen-scrollview",
        ).props.refreshControl.props.onRefresh();
      });

      expect(fetchPositions).toHaveBeenCalledWith({
        publicKey: "test-public-key",
        network: "TESTNET",
      });
    });
  });
});
