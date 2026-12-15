/* eslint-disable @fnando/consistent-import/consistent-import, global-require, @typescript-eslint/no-var-requires */
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { fireEvent } from "@testing-library/react-native";
import BigNumber from "bignumber.js";
import { recordTokenId } from "components/screens/SwapScreen/helpers";
import * as useSwapTokenLookupModule from "components/screens/SwapScreen/hooks/useSwapTokenLookup";
import { SwapToScreen } from "components/screens/SwapScreen/screens/SwapToScreen";
import { AnalyticsEvent } from "config/analyticsConfig";
import { SWAP_SELECTION_TYPES } from "config/constants";
import {
  ROOT_NAVIGATOR_ROUTES,
  SWAP_ROUTES,
  SwapStackParamList,
} from "config/routes";
import { HookStatus, TokenTypeWithCustomToken } from "config/types";
import { useSwapStore } from "ducks/swap";
import { classNameOf, renderWithProviders } from "helpers/testUtils";
import { useBalancesList } from "hooks/useBalancesList";
import React from "react";
import { InteractionManager } from "react-native";
import { analytics } from "services/analytics";

jest.mock("components/screens/SwapScreen/hooks/useSwapTokenLookup");

const mockPriceHistoryEnabled = jest.fn(() => false);
jest.mock("hooks/usePriceHistoryEnabled", () => ({
  __esModule: true,
  default: () => mockPriceHistoryEnabled(),
}));

// Surface each menu's actions so View details can be pressed without the
// native menu.
jest.mock("components/ContextMenuButton", () => {
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: ({
      contextMenuProps,
      children,
    }: {
      contextMenuProps: {
        actions: { title: string; onPress: () => void }[];
      };
      children: React.ReactNode;
    }) => (
      <View testID="mock-context-menu">
        {contextMenuProps.actions.map((a) => (
          <View
            key={a.title}
            testID={`menu-action-${a.title}`}
            onTouchEnd={a.onPress}
          />
        ))}
        {children}
      </View>
    ),
  };
});

jest.mock("ducks/swap", () => ({
  useSwapStore: jest.fn(() => ({
    setSourceToken: jest.fn(),
    setDestinationToken: jest.fn(),
    setSourceAmount: jest.fn(),
    setSourceAmountDisplay: jest.fn(),
    sourceTokenId: "XLM",
    destinationToken: null,
    entrySource: "home",
  })),
}));

jest.mock("hooks/useBalancesList", () => ({
  useBalancesList: jest.fn(() => ({
    balanceItems: [],
  })),
}));

jest.mock("hooks/useGetActiveAccount", () => () => ({
  account: {
    publicKey: "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
  },
}));

const mockShowToast = jest.fn();
jest.mock("providers/ToastProvider", () => ({
  ...jest.requireActual("providers/ToastProvider"),
  useToast: () => ({ showToast: mockShowToast }),
}));

const mockGetTokenDetails = jest.fn();
jest.mock("services/backend", () => ({
  getTokenDetails: (...args: unknown[]) => mockGetTokenDetails(...args),
}));

jest.mock("config/logger", () => ({
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}));

jest.mock("ducks/auth", () => ({
  useAuthenticationStore: jest.fn(() => ({ network: "testnet" })),
}));

const mockGoBack = jest.fn();

type SwapToScreenProps = NativeStackScreenProps<
  SwapStackParamList,
  typeof SWAP_ROUTES.SWAP_SCREEN
>;

const mockNavigate = jest.fn();
const makeNavigation = () =>
  ({
    goBack: mockGoBack,
    navigate: mockNavigate,
  }) as unknown as SwapToScreenProps["navigation"];

const makeRoute = (selectionType: SWAP_SELECTION_TYPES) =>
  ({
    key: "swap-to-screen",
    name: SWAP_ROUTES.SWAP_SCREEN,
    params: { selectionType },
  }) as unknown as SwapToScreenProps["route"];

const mockNavProps = {
  navigation: makeNavigation(),
  route: makeRoute(SWAP_SELECTION_TYPES.DESTINATION),
};

const makeProps = (selectionType: SWAP_SELECTION_TYPES) => ({
  navigation: makeNavigation(),
  route: makeRoute(selectionType),
});

const mockHeldBalance = {
  id: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  tokenCode: "USDC",
  token: {
    type: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
    code: "USDC",
    issuer: {
      key: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    },
  },
  decimals: 7,
} as any;

const mockPopularRecord = {
  tokenCode: "AQUA",
  issuer: "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
  isNative: false,
  tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
  hasTrustline: false,
  domain: "aqua.network",
};

const defaultLookupResult = {
  yourTokens: [],
  popularTokens: [],
  trendingTokens: [],
  heldSearchMatches: [],
  verifiedSearchMatches: [],
  unverifiedSearchMatches: [],
  stellarExpertDown: false,
  status: HookStatus.SUCCESS,
  isTrendingLoading: false,
  searchTerm: "",
  handleSearch: jest.fn(),
  resetSearch: jest.fn(),
};

// Row selection defers its store writes via InteractionManager.runAfterInteractions
// (so the Android dismiss slide isn't interrupted). Run them synchronously here.
beforeAll(() => {
  jest
    .spyOn(InteractionManager, "runAfterInteractions")
    .mockImplementation((cb: any) => {
      if (typeof cb === "function") cb();
      return { cancel: jest.fn(), then: jest.fn(), done: jest.fn() } as any;
    });
});

afterAll(() => {
  jest.restoreAllMocks();
});

describe("SwapToScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPriceHistoryEnabled.mockReturnValue(false);
  });

  it("renders 'Your tokens' + 'Popular tokens' headers in idle mode", () => {
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      yourTokens: [mockHeldBalance],
      popularTokens: [mockPopularRecord],
    });

    const { getByText } = renderWithProviders(
      <SwapToScreen {...mockNavProps} />,
    );

    expect(getByText("Your token")).toBeTruthy();
    expect(getByText("Popular tokens")).toBeTruthy();
  });

  it("uses the plural 'Your tokens' title when the held bucket has 2+ entries", () => {
    const extraHeldBalance = {
      ...mockHeldBalance,
      id: "XLM",
      tokenCode: "XLM",
    };
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      yourTokens: [mockHeldBalance, extraHeldBalance],
      popularTokens: [],
    });

    const { getByText, queryByText } = renderWithProviders(
      <SwapToScreen {...mockNavProps} />,
    );

    expect(getByText("Your tokens")).toBeTruthy();
    expect(queryByText("Your token")).toBeNull();
  });

  it("renders (i) info buttons on the Verified and Unverified section headers only", () => {
    const mockHeldRecord = {
      tokenCode: "USDC",
      issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
      isNative: false,
      tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
      hasTrustline: true,
      domain: "circle.com",
    };
    const mockUnverifiedRecord = {
      tokenCode: "FOO",
      issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4FOOO",
      isNative: false,
      tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
      hasTrustline: false,
      domain: "foo.com",
    };
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      heldSearchMatches: [mockHeldRecord],
      verifiedSearchMatches: [mockPopularRecord],
      unverifiedSearchMatches: [mockUnverifiedRecord],
      searchTerm: "u",
    });

    const { getByTestId, queryByTestId } = renderWithProviders(
      <SwapToScreen {...mockNavProps} />,
    );

    expect(getByTestId("swap-to-verified-info-button")).toBeTruthy();
    expect(getByTestId("swap-to-unverified-info-button")).toBeTruthy();
    // No (i) button next to "Your token" / "Popular tokens".
    expect(queryByTestId("swap-to-held-info-button")).toBeNull();
    expect(queryByTestId("swap-to-popular-info-button")).toBeNull();
  });

  it("renders Your tokens / Verified / Unverified section headers in active search mode", () => {
    const mockHeldRecord = {
      tokenCode: "USDC",
      issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
      isNative: false,
      tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
      hasTrustline: true,
      domain: "circle.com",
    };
    const mockUnverifiedRecord = {
      tokenCode: "FOO",
      issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4FOOO",
      isNative: false,
      tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
      hasTrustline: false,
      domain: "foo.com",
    };
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      heldSearchMatches: [mockHeldRecord],
      verifiedSearchMatches: [mockPopularRecord],
      unverifiedSearchMatches: [mockUnverifiedRecord],
      searchTerm: "u",
    });

    const { getByText, queryByText } = renderWithProviders(
      <SwapToScreen {...mockNavProps} />,
    );

    expect(getByText("Your token")).toBeTruthy();
    expect(getByText("Verified")).toBeTruthy();
    expect(getByText("Unverified")).toBeTruthy();
    // The single flat "Results" header is gone now.
    expect(queryByText("Results")).toBeNull();
    // Idle-only "Popular tokens" header must not appear in active search.
    expect(queryByText("Popular tokens")).toBeNull();
  });

  it("omits empty section headers in active search mode", () => {
    const mockHeldRecord = {
      tokenCode: "USDC",
      issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
      isNative: false,
      tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
      hasTrustline: true,
      domain: "circle.com",
    };
    // Only held bucket populated; verified + unverified empty.
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      heldSearchMatches: [mockHeldRecord],
      verifiedSearchMatches: [],
      unverifiedSearchMatches: [],
      searchTerm: "usdc",
    });

    const { getByText, queryByText } = renderWithProviders(
      <SwapToScreen {...mockNavProps} />,
    );

    expect(getByText("Your token")).toBeTruthy();
    // Empty buckets must not render their section headers.
    expect(queryByText("Verified")).toBeNull();
    expect(queryByText("Unverified")).toBeNull();
  });

  it("gives the token lookup the active account", () => {
    renderWithProviders(
      <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
    );

    expect(useSwapTokenLookupModule.useSwapTokenLookup).toHaveBeenCalledWith(
      expect.objectContaining({
        publicKey: "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
      }),
    );
  });

  it("refuses a Soroban token whose decimals can't be read, with an error", async () => {
    mockGetTokenDetails.mockResolvedValue(null);
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      verifiedSearchMatches: [
        {
          tokenCode: "TKN",
          issuer: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
          domain: "",
          hasTrustline: false,
          isNative: false,
          tokenType: TokenTypeWithCustomToken.CUSTOM_TOKEN,
        },
      ],
      searchTerm: "tkn",
    });

    const { getByText } = renderWithProviders(
      <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
    );
    fireEvent.press(getByText("TKN"));
    await new Promise((r) => {
      setImmediate(r);
    });

    expect(mockGetTokenDetails).toHaveBeenCalledWith(
      expect.objectContaining({
        contractId: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
        publicKey: "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
      }),
    );
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "error" }),
    );
    expect(analytics.track).not.toHaveBeenCalledWith(
      AnalyticsEvent.SWAP_DESTINATION_SELECTED,
      expect.anything(),
    );
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  describe("a Soroban pick waiting on /token-details", () => {
    const sorobanRecord = {
      tokenCode: "TKN",
      issuer: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
      domain: "",
      hasTrustline: false,
      isNative: false,
      tokenType: TokenTypeWithCustomToken.CUSTOM_TOKEN,
    };
    const flush = () =>
      new Promise((r) => {
        setImmediate(r);
      });
    let resolveDetails: (v: unknown) => void = () => {};
    let setDestinationTokenSpy: jest.Mock;

    beforeEach(() => {
      mockGetTokenDetails.mockReturnValue(
        new Promise((r) => {
          resolveDetails = r;
        }),
      );
      setDestinationTokenSpy = jest.fn();
      (useSwapStore as unknown as jest.Mock).mockReturnValue({
        setSourceToken: jest.fn(),
        setDestinationToken: setDestinationTokenSpy,
        sourceTokenId: "XLM",
        destinationToken: null,
      });
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [mockHeldBalance],
        verifiedSearchMatches: [sorobanRecord, mockPopularRecord],
        searchTerm: "t",
      });
    });

    it("ignores a second tap while the first is in flight", async () => {
      const { getByText } = renderWithProviders(
        <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
      );
      fireEvent.press(getByText("TKN"));
      fireEvent.press(getByText("TKN"));
      resolveDetails({ name: "Token", symbol: "TKN", decimals: 7 });
      await flush();

      expect(mockGetTokenDetails).toHaveBeenCalledTimes(1);
      expect(mockGoBack).toHaveBeenCalledTimes(1);
    });

    it("drops the result when another row was picked meanwhile", async () => {
      const { getByText } = renderWithProviders(
        <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
      );
      fireEvent.press(getByText("TKN"));
      fireEvent.press(getByText("AQUA"));
      resolveDetails({ name: "Token", symbol: "TKN", decimals: 7 });
      await flush();

      expect(mockGoBack).toHaveBeenCalledTimes(1);
      expect(setDestinationTokenSpy).toHaveBeenCalledTimes(1);
      expect(setDestinationTokenSpy).toHaveBeenCalledWith(
        expect.objectContaining({ tokenCode: "AQUA" }),
      );
    });

    it("drops the result when the picker closed meanwhile", async () => {
      const { getByText, unmount } = renderWithProviders(
        <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
      );
      fireEvent.press(getByText("TKN"));
      unmount();
      resolveDetails({ name: "Token", symbol: "TKN", decimals: 7 });
      await flush();

      expect(mockGoBack).not.toHaveBeenCalled();
      expect(setDestinationTokenSpy).not.toHaveBeenCalled();
    });

    it("drops the result when View details was opened meanwhile", async () => {
      mockPriceHistoryEnabled.mockReturnValue(true);
      const { getByText, getByTestId } = renderWithProviders(
        <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
      );
      fireEvent.press(getByText("TKN"));
      fireEvent.press(getByTestId("token-option-TKN-view-details"));
      resolveDetails({ name: "Token", symbol: "TKN", decimals: 7 });
      await flush();

      expect(mockNavigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.TOKEN_DETAILS_SCREEN,
        expect.objectContaining({ tokenSymbol: "TKN" }),
      );
      expect(mockGoBack).not.toHaveBeenCalled();
      expect(setDestinationTokenSpy).not.toHaveBeenCalled();

      // Back from the details screen, the same row must be pickable again.
      fireEvent.press(getByText("TKN"));
      expect(mockGetTokenDetails).toHaveBeenCalledTimes(2);
    });
  });

  it("treats a held Soroban token listed under another code as held, so it can't be swapped into itself", async () => {
    const contractId =
      "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
    const heldSoroban = {
      id: `SYM:${contractId}`,
      tokenCode: "SYM",
      tokenType: TokenTypeWithCustomToken.CUSTOM_TOKEN,
      contractId,
      decimals: 7,
      total: new BigNumber("10000000"),
      token: {
        code: "SYM",
        issuer: { key: contractId },
        type: TokenTypeWithCustomToken.CUSTOM_TOKEN,
      },
    };
    (useBalancesList as jest.Mock).mockReturnValue({
      balanceItems: [heldSoroban],
    });
    const setSourceTokenSpy = jest.fn();
    const setDestinationTokenSpy = jest.fn();
    (useSwapStore as unknown as jest.Mock).mockReturnValue({
      setSourceToken: setSourceTokenSpy,
      setDestinationToken: setDestinationTokenSpy,
      sourceTokenId: heldSoroban.id,
      destinationToken: null,
    });
    mockGetTokenDetails.mockResolvedValue({
      name: "Token",
      symbol: "SYM",
      decimals: 7,
    });
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      verifiedSearchMatches: [
        {
          tokenCode: "ABC",
          issuer: contractId,
          domain: "",
          hasTrustline: true,
          isNative: false,
          tokenType: TokenTypeWithCustomToken.CUSTOM_TOKEN,
        },
      ],
      searchTerm: "abc",
    });

    const { getByTestId } = renderWithProviders(
      <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
    );
    fireEvent.press(getByTestId(/token-option-/));
    await new Promise((r) => {
      setImmediate(r);
    });

    expect(setSourceTokenSpy).toHaveBeenCalledWith("", "");
    expect(setDestinationTokenSpy).toHaveBeenCalledWith(
      expect.objectContaining({ id: heldSoroban.id }),
    );
  });

  it("shows no match, not a Soroban notice, for a contract ID nothing resolves", () => {
    const contractId =
      "CC64WBDGS6QQP22QTTIACYIXT3WF7BBQEYOQPLTP7GTKYY7PZ74QYGSL";
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      searchTerm: contractId,
    });

    const { getByText, queryByText } = renderWithProviders(
      <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
    );

    expect(getByText(new RegExp(`No tokens match ${contractId}`))).toBeTruthy();
    expect(queryByText(/Soroban contract tokens aren't supported/)).toBeNull();
  });

  it("shows only the unavailable notice, not 'No tokens match', when search is down", () => {
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      stellarExpertDown: true,
      searchTerm: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
    });

    const { getByText, queryByText } = renderWithProviders(
      <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
    );

    expect(
      getByText(/Token discovery is temporarily unavailable/),
    ).toBeTruthy();
    expect(queryByText(/No tokens match/)).toBeNull();
  });

  it("renders the stellar.expert-down notice when stellarExpertDown=true", () => {
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      yourTokens: [mockHeldBalance],
      popularTokens: [],
      stellarExpertDown: true,
      status: HookStatus.ERROR,
    });

    const { getByText } = renderWithProviders(
      <SwapToScreen {...mockNavProps} />,
    );

    expect(
      getByText(/Token discovery is temporarily unavailable/),
    ).toBeTruthy();
  });

  it("renders only 'Your tokens' section when popularTokens is empty (e.g. SE down)", () => {
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      yourTokens: [mockHeldBalance],
      popularTokens: [],
      stellarExpertDown: true,
      status: HookStatus.ERROR,
    });

    const { getByText, queryByText } = renderWithProviders(
      <SwapToScreen {...mockNavProps} />,
    );

    expect(getByText("Your token")).toBeTruthy();
    expect(queryByText("Popular tokens")).toBeNull();
  });

  it("hides the 'Popular tokens' section header in source mode", () => {
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      yourTokens: [mockHeldBalance],
      popularTokens: [mockPopularRecord],
    });

    const { queryByText, getByText } = renderWithProviders(
      <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.SOURCE)} />,
    );

    expect(getByText("Your token")).toBeTruthy();
    expect(queryByText("Popular tokens")).toBeNull();
  });

  it("renders the 'No tokens match' message for a search with no results", () => {
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      yourTokens: [],
      popularTokens: [],
      searchTerm: "zloto",
    });

    const { getByText } = renderWithProviders(
      <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
    );

    expect(getByText(/No tokens match zloto/i)).toBeTruthy();
  });

  it("shows a loading spinner while the active search is fetching (takes precedence over empty-state copy)", () => {
    (useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock).mockReturnValue({
      ...defaultLookupResult,
      yourTokens: [],
      popularTokens: [],
      status: HookStatus.LOADING,
      searchTerm: "usd",
    });

    const { getByTestId, queryByText } = renderWithProviders(
      <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
    );

    // Spinner must be visible
    expect(getByTestId("search-loading-spinner")).toBeTruthy();
    expect(queryByText(/No tokens match/i)).toBeNull();
    // The Results section header must not appear while still loading
    expect(queryByText("Results")).toBeNull();
  });

  describe("Selection-swap rule (spec §12.4)", () => {
    // Behaviour: opposite-side tokens are NO LONGER hidden — the user can
    // pick the same token on either side, and when they do, the opposite
    // side's picker resets to "Select" so they can pick something else
    // there.
    const defaultStoreState = {
      setSourceToken: jest.fn(),
      setDestinationToken: jest.fn(),
      setSourceAmount: jest.fn(),
      setSourceAmountDisplay: jest.fn(),
      sourceTokenId: "XLM",
      destinationToken: null,
      entrySource: "home",
    };

    afterEach(() => {
      (useSwapStore as unknown as jest.Mock).mockReturnValue(defaultStoreState);
    });

    const usdcBalance = {
      id: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
      tokenCode: "USDC",
      token: {
        type: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
        code: "USDC",
        issuer: {
          key: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        },
      },
      total: new BigNumber("250"),
      decimals: 7,
    } as any;

    const xlmBalance = {
      id: "XLM",
      tokenCode: "XLM",
      token: { type: "native" as const, code: "XLM" as const },
      total: new BigNumber("1000"),
      decimals: 7,
    } as any;

    it("opposite-side token is NOT hidden from the picker (both sides visible)", () => {
      // sourceTokenId is USDC; we open the destination picker — USDC should
      // STILL appear in the list (the user might want to swap their USDC
      // selection to the destination side).
      (useSwapStore as unknown as jest.Mock).mockReturnValue({
        setSourceToken: jest.fn(),
        setDestinationToken: jest.fn(),
        setSourceAmount: jest.fn(),
        setSourceAmountDisplay: jest.fn(),
        sourceTokenId:
          "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        destinationToken: null,
      });

      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [usdcBalance, xlmBalance],
        popularTokens: [],
      });

      const { getByText, getByTestId } = renderWithProviders(
        <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
      );

      // Both XLM and USDC must be visible
      expect(getByText("XLM")).toBeTruthy();
      expect(getByText("USDC")).toBeTruthy();
      // Each row carries a stable per-token testID (token-option-<code>) so
      // e2e flows can tap a specific token deterministically.
      expect(getByTestId("token-option-XLM")).toBeTruthy();
      expect(getByTestId("token-option-USDC")).toBeTruthy();
    });

    it("picking a destination that equals the current source clears the source", () => {
      const setSourceTokenSpy = jest.fn();
      const setDestinationTokenSpy = jest.fn();
      (useSwapStore as unknown as jest.Mock).mockReturnValue({
        setSourceToken: setSourceTokenSpy,
        setDestinationToken: setDestinationTokenSpy,
        setSourceAmount: jest.fn(),
        setSourceAmountDisplay: jest.fn(),
        // Source is USDC; user opens destination picker and taps USDC.
        sourceTokenId:
          "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        destinationToken: null,
      });

      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [usdcBalance, xlmBalance],
        popularTokens: [],
      });

      const { getByText } = renderWithProviders(
        <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
      );

      fireEvent.press(getByText("USDC"));

      // Source is cleared (set to empty strings) before destination is set.
      expect(setSourceTokenSpy).toHaveBeenCalledWith("", "");
      // Destination is set to USDC.
      expect(setDestinationTokenSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          tokenCode: "USDC",
          id: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        }),
      );
    });

    it("dismisses (goBack) BEFORE applying the token write so the slide isn't interrupted", () => {
      const setDestinationTokenSpy = jest.fn();
      (useSwapStore as unknown as jest.Mock).mockReturnValue({
        setSourceToken: jest.fn(),
        setDestinationToken: setDestinationTokenSpy,
        setSourceAmount: jest.fn(),
        setSourceAmountDisplay: jest.fn(),
        sourceTokenId: null,
        destinationToken: null,
      });
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [usdcBalance, xlmBalance],
        popularTokens: [],
      });

      const { getByText } = renderWithProviders(
        <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
      );

      fireEvent.press(getByText("USDC"));

      expect(mockGoBack).toHaveBeenCalled();
      expect(setDestinationTokenSpy).toHaveBeenCalled();
      // goBack must run before the store write (the write is deferred past
      // the dismiss); otherwise the synchronous re-render cancels the
      // Android slide animation.
      expect(mockGoBack.mock.invocationCallOrder[0]).toBeLessThan(
        setDestinationTokenSpy.mock.invocationCallOrder[0],
      );
    });

    it("picking a source that equals the current destination clears the destination", () => {
      const setSourceTokenSpy = jest.fn();
      const setDestinationTokenSpy = jest.fn();
      (useSwapStore as unknown as jest.Mock).mockReturnValue({
        setSourceToken: setSourceTokenSpy,
        setDestinationToken: setDestinationTokenSpy,
        setSourceAmount: jest.fn(),
        setSourceAmountDisplay: jest.fn(),
        // Destination is XLM; user opens source picker and taps XLM.
        sourceTokenId: null,
        destinationToken: {
          id: "XLM",
          tokenCode: "XLM",
          issuer: undefined,
          decimals: 7,
          tokenType: "native",
          requiresTrustline: false,
        },
      });

      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [usdcBalance, xlmBalance],
        popularTokens: [],
      });

      const { getByText } = renderWithProviders(
        <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.SOURCE)} />,
      );

      fireEvent.press(getByText("XLM"));

      // Destination is cleared (null) before source is set.
      expect(setDestinationTokenSpy).toHaveBeenCalledWith(null);
      // Source is set to XLM.
      expect(setSourceTokenSpy).toHaveBeenCalledWith("XLM", "XLM");
    });

    it("picking a Popular-section token equal to the source clears the source", () => {
      const setSourceTokenSpy = jest.fn();
      const setDestinationTokenSpy = jest.fn();
      const usdcRecord = {
        tokenCode: "USDC",
        issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        isNative: false,
        tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
        hasTrustline: true,
        domain: "centre.io",
      };

      (useSwapStore as unknown as jest.Mock).mockReturnValue({
        setSourceToken: setSourceTokenSpy,
        setDestinationToken: setDestinationTokenSpy,
        setSourceAmount: jest.fn(),
        setSourceAmountDisplay: jest.fn(),
        sourceTokenId:
          "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        destinationToken: null,
      });

      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [],
        popularTokens: [usdcRecord],
      });

      const { getByText } = renderWithProviders(
        <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.DESTINATION)} />,
      );

      fireEvent.press(getByText("USDC"));

      expect(setSourceTokenSpy).toHaveBeenCalledWith("", "");
      expect(setDestinationTokenSpy).toHaveBeenCalledWith(
        expect.objectContaining({ tokenCode: "USDC" }),
      );
    });
  });

  describe("Your tokens row style", () => {
    // NativeWind doesn't apply classes in tests, so the shared style is told
    // from the default one by the default's 24pt bottom margin (`mb-6`).
    const issuer = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

    // USDC is held, so any record for it renders as a held row.
    const heldUsdc = {
      ...mockHeldBalance,
      total: new BigNumber("250"),
      fiatTotal: new BigNumber("250"),
      percentagePriceChange24h: new BigNumber("1.5"),
    };
    const heldXlm = {
      id: "XLM",
      tokenCode: "XLM",
      token: { type: "native" as const, code: "XLM" as const },
      total: new BigNumber("1000"),
      decimals: 7,
    } as any;
    const usdcRecord = {
      tokenCode: "USDC",
      issuer,
      isNative: false,
      tokenType: TokenTypeWithCustomToken.CREDIT_ALPHANUM4,
      hasTrustline: true,
      domain: "centre.io",
    };
    const xlmRecord = {
      tokenCode: "XLM",
      isNative: true,
      tokenType: TokenTypeWithCustomToken.NATIVE,
      hasTrustline: true,
    };

    beforeEach(() => {
      (useBalancesList as jest.Mock).mockReturnValue({
        balanceItems: [heldUsdc, heldXlm],
      });
    });

    afterEach(() => {
      (useBalancesList as jest.Mock).mockReturnValue({ balanceItems: [] });
    });

    it("divides only the Your tokens rows", () => {
      // USDC shows up twice: in Your tokens, and as a held match inside the
      // Popular tokens section.
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [heldUsdc, heldXlm],
        popularTokens: [usdcRecord, mockPopularRecord],
      });

      const { getAllByTestId, getByText } = renderWithProviders(
        <SwapToScreen {...mockNavProps} />,
      );

      expect(getByText("Your tokens")).toBeTruthy();
      expect(getByText("Popular tokens")).toBeTruthy();

      // One divider between the Your tokens rows (USDC and XLM): none under
      // the section's last row, and none under the Popular tokens rows.
      expect(getAllByTestId("token-row-divider")).toHaveLength(1);

      // Same token, two rows: the one in Your tokens takes the shared style
      // (no bottom margin), the one in Popular tokens keeps its own.
      const [yourTokensRow, popularRow] = getAllByTestId("token-option-USDC");
      expect(classNameOf(yourTokensRow)).not.toContain("mb-6");
      expect(classNameOf(popularRow)).toContain("mb-6");
      expect(classNameOf(getAllByTestId("token-option-AQUA")[0])).toContain(
        "mb-6",
      );
    });

    it("divides the Your tokens rows of an active search, not the held match inside Verified", () => {
      // In a search the Your tokens section lists records for the held
      // tokens that match, and each renders as a held row.
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        heldSearchMatches: [usdcRecord, xlmRecord],
        verifiedSearchMatches: [usdcRecord, mockPopularRecord],
        searchTerm: "u",
      });

      const { getAllByTestId, getByText } = renderWithProviders(
        <SwapToScreen {...mockNavProps} />,
      );

      expect(getByText(/^Your tokens?$/)).toBeTruthy();
      expect(getByText("Verified")).toBeTruthy();

      // Between the two held matches, none under the last.
      expect(getAllByTestId("token-row-divider")).toHaveLength(1);

      const [yourTokensRow, verifiedRow] = getAllByTestId("token-option-USDC");
      expect(classNameOf(yourTokensRow)).not.toContain("mb-6");
      expect(classNameOf(verifiedRow)).toContain("mb-6");
    });

    it("leaves a picker with no Your tokens section undivided", () => {
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [],
        popularTokens: [usdcRecord, mockPopularRecord],
      });

      const { queryAllByTestId, getAllByTestId } = renderWithProviders(
        <SwapToScreen {...mockNavProps} />,
      );

      expect(queryAllByTestId("token-row-divider")).toHaveLength(0);
      expect(classNameOf(getAllByTestId("token-option-USDC")[0])).toContain(
        "mb-6",
      );
    });
  });

  describe("View details", () => {
    beforeEach(() => {
      mockNavigate.mockClear();
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        popularTokens: [mockPopularRecord],
      });
    });

    it("View details on a Popular row pushes TokenDetailsScreen with source swap_picker when price history is enabled", () => {
      mockPriceHistoryEnabled.mockReturnValue(true);
      const { getByTestId } = renderWithProviders(
        <SwapToScreen {...mockNavProps} />,
      );

      fireEvent.press(getByTestId("token-option-AQUA-view-details"));

      expect(mockNavigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.TOKEN_DETAILS_SCREEN,
        {
          tokenId: recordTokenId(mockPopularRecord as any),
          tokenSymbol: "AQUA",
          record: mockPopularRecord,
          source: "swap_picker",
          swapSelectionSource: "popular",
          swapSelectionType: "destination",
        },
      );
    });

    it("View details on a code-less Soroban row opens it by its contract id", () => {
      const contractId =
        "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        popularTokens: [
          { ...mockPopularRecord, tokenCode: contractId, issuer: contractId },
        ],
      });
      mockPriceHistoryEnabled.mockReturnValue(true);
      const { getByTestId } = renderWithProviders(
        <SwapToScreen {...mockNavProps} />,
      );

      fireEvent.press(getByTestId(`token-option-${contractId}-view-details`));

      expect(mockNavigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.TOKEN_DETAILS_SCREEN,
        expect.objectContaining({ tokenId: contractId }),
      );
    });

    it("View details on a Your tokens row pushes TokenDetailsScreen by balance id, with no record", () => {
      mockPriceHistoryEnabled.mockReturnValue(true);
      (useBalancesList as jest.Mock).mockReturnValue({
        balanceItems: [mockHeldBalance],
      });
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [mockHeldBalance],
      });
      const { getByTestId } = renderWithProviders(
        <SwapToScreen {...mockNavProps} />,
      );

      fireEvent.press(getByTestId("token-option-USDC-view-details"));

      expect(mockNavigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.TOKEN_DETAILS_SCREEN,
        {
          tokenId: mockHeldBalance.id,
          tokenSymbol: "USDC",
          source: "swap_picker",
          swapSelectionSource: "balances",
          swapSelectionType: "destination",
        },
      );
      (useBalancesList as jest.Mock).mockReturnValue({ balanceItems: [] });
    });

    it("View details on a held row of the SOURCE picker pushes TokenDetailsScreen tagged source", () => {
      mockPriceHistoryEnabled.mockReturnValue(true);
      (useBalancesList as jest.Mock).mockReturnValue({
        balanceItems: [mockHeldBalance],
      });
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [mockHeldBalance],
      });
      const { getByTestId } = renderWithProviders(
        <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.SOURCE)} />,
      );

      fireEvent.press(getByTestId("token-option-USDC-view-details"));

      expect(mockNavigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.TOKEN_DETAILS_SCREEN,
        {
          tokenId: mockHeldBalance.id,
          tokenSymbol: "USDC",
          source: "swap_picker",
          swapSelectionSource: "balances",
          swapSelectionType: "source",
        },
      );
      (useBalancesList as jest.Mock).mockReturnValue({ balanceItems: [] });
    });

    it("offers no View details when price history is disabled, and the row keeps its menu", () => {
      mockPriceHistoryEnabled.mockReturnValue(false);
      const { queryByTestId, getByTestId } = renderWithProviders(
        <SwapToScreen {...mockNavProps} />,
      );

      expect(queryByTestId("token-option-AQUA-view-details")).toBeNull();
      expect(getByTestId("mock-context-menu")).toBeTruthy();
    });
  });

  describe("Analytics events", () => {
    beforeEach(() => {
      jest.spyOn(analytics, "track").mockClear();
    });

    it("fires SWAP_DESTINATION_SELECTED with source:balances when a held token in 'Your tokens' is tapped", () => {
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [mockHeldBalance],
        popularTokens: [],
      });

      const { getByText } = renderWithProviders(
        <SwapToScreen {...mockNavProps} />,
      );

      fireEvent.press(getByText("USDC"));

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_DESTINATION_SELECTED,
        expect.objectContaining({ list: "balances", source: "home" }),
      );
    });

    it("fires SWAP_DESTINATION_SELECTED with source:popular when a non-held popular token is tapped", () => {
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [],
        popularTokens: [mockPopularRecord],
      });

      const { getByText } = renderWithProviders(
        <SwapToScreen {...mockNavProps} />,
      );

      fireEvent.press(getByText("AQUA"));

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_DESTINATION_SELECTED,
        expect.objectContaining({
          list: "popular",
          source: "home",
          asset_code: "AQUA",
        }),
      );
    });

    it("fires SWAP_DESTINATION_SELECTED with source:search when a result is tapped during active search", () => {
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [],
        popularTokens: [],
        verifiedSearchMatches: [mockPopularRecord],
        searchTerm: "aqua",
      });

      const { getByText } = renderWithProviders(
        <SwapToScreen {...mockNavProps} />,
      );

      fireEvent.press(getByText("AQUA"));

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_DESTINATION_SELECTED,
        expect.objectContaining({
          list: "search",
          source: "home",
          asset_code: "AQUA",
        }),
      );
    });

    it("fires SWAP_SOURCE_SELECTED (not SWAP_DESTINATION_SELECTED) with source:balances when a held token is tapped in SOURCE mode", () => {
      (
        useSwapTokenLookupModule.useSwapTokenLookup as jest.Mock
      ).mockReturnValue({
        ...defaultLookupResult,
        yourTokens: [mockHeldBalance],
        popularTokens: [],
      });

      const { getByText } = renderWithProviders(
        <SwapToScreen {...makeProps(SWAP_SELECTION_TYPES.SOURCE)} />,
      );

      fireEvent.press(getByText("USDC"));

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_SOURCE_SELECTED,
        expect.objectContaining({
          list: "balances",
          source: "home",
          asset_code: "USDC",
          asset_issuer:
            "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        }),
      );
      // Negative: SOURCE-mode press must NOT fire the destination event.
      expect(analytics.track).not.toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_DESTINATION_SELECTED,
        expect.anything(),
      );
    });
  });
});
