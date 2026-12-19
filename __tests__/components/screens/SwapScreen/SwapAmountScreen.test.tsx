/* eslint-disable @typescript-eslint/naming-convention */
/* eslint-disable @fnando/consistent-import/consistent-import */
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { fireEvent } from "@testing-library/react-native";
import BigNumber from "bignumber.js";
import BottomSheet from "components/BottomSheet";
import {
  SwapDetailsBottomSheet,
  SwapDetailsBottomSheetProps,
} from "components/screens/SwapScreen/components/SwapDetailsBottomSheet";
import { SwapSetupAnswerError } from "components/screens/SwapScreen/helpers/quoteErrors";
import { useSwapTransaction } from "components/screens/SwapScreen/hooks/useSwapTransaction";
import SwapAmountScreen from "components/screens/SwapScreen/screens/SwapAmountScreen";
import Icon from "components/sds/Icon";
import { AnalyticsEvent } from "config/analyticsConfig";
import { NETWORKS } from "config/constants";
import { logger } from "config/logger";
import {
  ROOT_NAVIGATOR_ROUTES,
  SWAP_ROUTES,
  SwapStackParamList,
} from "config/routes";
import { Token } from "config/types";
import { useSwapStore } from "ducks/swap";
import { useTransactionBuilderStore } from "ducks/transactionBuilder";
import { useVerifiedTokensStore } from "ducks/verifiedTokens";
// mockBalances isn't typed as Balance[], so the token shapes below are cast
// to line up with this predicate's signature.
import { isNativeToken } from "helpers/assetIdentity";
import * as keyboardHelpers from "helpers/keyboard";
import { renderWithProviders } from "helpers/testUtils";
import { useBalancesList } from "hooks/useBalancesList";
import React, { act } from "react";
import { View } from "react-native";
import { analytics } from "services/analytics";

import { mockBalances } from "../../../../__mocks__/balances";
import { mockUseColors } from "../../../../__mocks__/use-colors";

const MockView = View;
const mockSetSourceToken = jest.fn();
const mockSetDestinationToken = jest.fn();
const mockSetEntrySource = jest.fn();
const mockSetSourceAmount = jest.fn();
const mockSetSourceAmountDisplay = jest.fn();
const mockResetSwap = jest.fn();
const mockResetTransaction = jest.fn();
const mockResetToDefaults = jest.fn();
const mockSaveSwapFee = jest.fn();
const mockExecuteSwap = jest.fn().mockResolvedValue(undefined);
const mockSetupSwapTransaction = jest.fn().mockResolvedValue(undefined);

mockUseColors();

// Stub the BottomSheet wrapper so tests can press CTAs that present sheets
// without depending on @gorhom/bottom-sheet's animated implementation. We
// stash imperative refs on the global so per-test assertions can target
// individual sheets by their declaration order.
type SheetRefSpy = {
  present: jest.Mock;
  dismiss: jest.Mock;
  /**
   * Synthetic dismiss: invokes the user-supplied
   * bottomSheetModalProps.onChange with index=-1, mirroring gorhom's
   * behavior when the sheet closes (swipe / backdrop / X / programmatic).
   * Returns true when the sheet had an onChange handler.
   */
  fireDismiss: () => boolean;
  /** The sheet's customContent element, so tests can call its callbacks. */
  customContent?: React.ReactElement;
};
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace, vars-on-top, no-var, no-underscore-dangle
  var __mockSheetRefs: SheetRefSpy[];
}
// eslint-disable-next-line no-underscore-dangle
globalThis.__mockSheetRefs = [];
jest.mock("components/BottomSheet", () => {
  /* eslint-disable global-require, @typescript-eslint/no-var-requires, @typescript-eslint/no-shadow */
  const ReactModule = require("react");
  const RNModule = require("react-native");
  /* eslint-enable global-require, @typescript-eslint/no-var-requires, @typescript-eslint/no-shadow */

  const NoopSheet = (props: {
    modalRef?: React.RefObject<unknown>;
    bottomSheetModalProps?: { onChange?: (index: number) => void };
    customContent?: React.ReactElement;
  }) => {
    const { modalRef, bottomSheetModalProps, customContent } = props;
    ReactModule.useImperativeHandle(modalRef, () => {
      const spy: SheetRefSpy = {
        present: jest.fn(),
        dismiss: jest.fn(),
        fireDismiss: () => {
          if (bottomSheetModalProps?.onChange) {
            bottomSheetModalProps.onChange(-1);
            return true;
          }
          return false;
        },
        customContent,
      };
      // eslint-disable-next-line no-underscore-dangle
      globalThis.__mockSheetRefs.push(spy);
      return spy;
    }, []);
    // Don't render customContent — the sheet should be "closed" by default
    // and would otherwise duplicate icons/elements queried by the test.
    return ReactModule.createElement(RNModule.View);
  };
  return { __esModule: true, default: NoopSheet };
});

type SwapStoreState = {
  sourceTokenId: string;
  destinationToken: null | {
    id: string;
    tokenCode: string;
    issuer?: string;
    decimals: number;
    tokenType: string;
    requiresTrustline: boolean;
  };
  sourceTokenSymbol: string;
  sourceAmount: string;
  sourceAmountDisplay: string;
  destinationAmount: string;
  pathResult: null | { destinationAmount: string; quoteKey: string };
  isLoadingPath: boolean;
  pathError: string | null;
  pathErrorReason?: "unavailable" | "noRoute" | null;
  pathErrorQuoteKey?: string | null;
  setSourceToken: jest.Mock;
  setDestinationToken: jest.Mock;
  setEntrySource: jest.Mock;
  setSourceAmount: jest.Mock;
  setSourceAmountDisplay: jest.Mock;
  resetSwap: jest.Mock;
};

const makeDefaultSwapState = (): SwapStoreState => ({
  sourceTokenId:
    "USDC:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
  destinationToken: {
    id: "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
    tokenCode: "FTT",
    issuer: "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
    decimals: 7,
    tokenType: "credit_alphanum4",
    requiresTrustline: false,
  },
  sourceTokenSymbol: "USDC",
  sourceAmount: "1",
  sourceAmountDisplay: "1",
  destinationAmount: "2",
  pathResult: null,
  isLoadingPath: false,
  pathError: null,
  setSourceToken: mockSetSourceToken,
  setDestinationToken: mockSetDestinationToken,
  setEntrySource: mockSetEntrySource,
  setSourceAmount: mockSetSourceAmount,
  setSourceAmountDisplay: mockSetSourceAmountDisplay,
  resetSwap: mockResetSwap,
});

jest.mock("ducks/swap", () => ({
  useSwapStore: jest.fn(),
  swapQuoteKey: jest.fn(() => "quote-key"),
  swapPairKey: jest.fn(() => "pair-key"),
  // Pass-through adapter — tests can inspect the call by passing in a
  // descriptor that doesn't match any held balance and asserting that the
  // useSwapPathFinding mock receives an object with `tokenCode`/`id` from
  // the descriptor.
  descriptorAsPathBalance: jest.fn(
    (descriptor: {
      id: string;
      tokenCode: string;
      tokenType: string;
      issuer?: string;
    }) => ({
      id: descriptor.id,
      tokenCode: descriptor.tokenCode,
      tokenType: descriptor.tokenType,
      token: {
        code: descriptor.tokenCode,
        issuer: descriptor.issuer ? { key: descriptor.issuer } : undefined,
        type: descriptor.tokenType,
      },
    }),
  ),
}));

const setSwapStoreState = (patch: Partial<SwapStoreState>): void => {
  const state = { ...makeDefaultSwapState(), ...patch };
  const mock = useSwapStore as unknown as jest.Mock & {
    getState: () => SwapStoreState;
  };
  mock.mockImplementation(() => state);
  // The scan-stamping callback reads the destination synchronously via
  // useSwapStore.getState(), so mirror the hook-call state there too.
  mock.getState = () => state;
};

jest.mock("ducks/transactionBuilder", () => ({
  useTransactionBuilderStore: jest.fn(() => ({
    isBuilding: false,
    resetTransaction: mockResetTransaction,
  })),
}));
jest.mock("ducks/swapSettings", () => ({
  useSwapSettingsStore: jest.fn(() => ({
    swapFee: "100",
    swapTimeout: "30",
    swapSlippage: "0.5",
    resetToDefaults: mockResetToDefaults,
    saveSwapFee: mockSaveSwapFee,
    feeManuallyChanged: false,
    markFeeManuallyChanged: jest.fn(),
    feePriority: "medium",
    saveFeePriority: jest.fn(),
  })),
}));
// Deterministic network fee so the fee-freeze behavior is testable and
// independent of the real (or temporarily faked) useNetworkFees module.
jest.mock("hooks/useNetworkFees", () => ({
  useNetworkFees: () => ({
    recommendedFee: "0.001",
    networkCongestion: "Low",
  }),
  clearNetworkFeesCache: jest.fn(),
}));
const defaultSwapTransaction = () => ({
  isProcessing: false,
  executeSwap: mockExecuteSwap,
  setupSwapTransaction: mockSetupSwapTransaction,
  handleProcessingScreenClose: jest.fn(),
  sourceToken: "XLM",
  destinationToken: "USDC",
  transactionScanResult: {},
  scannedTransactionXDR: undefined,
  sourceAmount: "10",
});
jest.mock("components/screens/SwapScreen/hooks/useSwapTransaction", () => ({
  useSwapTransaction: jest.fn(() => defaultSwapTransaction()),
}));
// Records each useSwapFooter call (a plain function, so mock resets keep it).
const mockFooterCalls: { transactionXDR?: string }[] = [];
jest.mock("components/screens/SwapScreen/hooks/useSwapFooter", () => {
  const actual = jest.requireActual(
    "components/screens/SwapScreen/hooks/useSwapFooter",
  );
  return {
    ...actual,
    useSwapFooter: (args: { transactionXDR?: string }) => {
      mockFooterCalls.push(args);
      return actual.useSwapFooter(args);
    },
  };
});
jest.mock("hooks/useBalancesList");

// Single-token scan used to stamp the seeded default destination with a real
// securityLevel. Controllable per-test; defaults to Benign in beforeEach.
const mockScanToken = jest.fn();
jest.mock("services/blockaid/api", () => ({
  ...jest.requireActual("services/blockaid/api"),
  scanToken: (...args: unknown[]) => mockScanToken(...args),
}));

// The default-destination seeding effect reads the raw balances map and its
// fetched stamps straight from the balances store (useBalancesList is mocked
// above and doesn't carry them). Tests drive them through these holders; the
// global beforeEach resets to "hydrated for the test account on PUBLIC".
let mockRawBalances: Record<string, unknown> = {};
let mockFetchedPublicKey: string | null = null;
let mockFetchedNetwork: NETWORKS | null = null;
jest.mock("ducks/balances", () => ({
  useBalancesStore: (selector?: (s: Record<string, unknown>) => unknown) => {
    const state = {
      balances: mockRawBalances,
      fetchedPublicKey: mockFetchedPublicKey,
      fetchedNetwork: mockFetchedNetwork,
      hiddenTokenIds: [],
    };
    return selector ? selector(state) : state;
  },
}));

// Stamp the balances store as hydrated for the test account ("abc", per the
// useGetActiveAccount mock) on PUBLIC, holding the fixture balances plus any
// extra token ids.
const hydrateBalancesStore = (extraIds: string[] = []) => {
  mockRawBalances = Object.fromEntries(
    [...mockBalances.map((b) => b.id), ...extraIds].map((id) => [id, {}]),
  );
  mockFetchedPublicKey = "abc";
  mockFetchedNetwork = NETWORKS.PUBLIC;
};

jest.mock("@react-navigation/elements", () => ({
  useHeaderHeight: () => 0,
}));

// Mock useSwapPathFinding so tests can assert what destinationBalance it was
// invoked with. The hook itself is a debounced effect; we don't care about
// its internals here.
const mockUseSwapPathFinding = jest.fn();
jest.mock("components/screens/SwapScreen/hooks/useSwapPathFinding", () => ({
  useSwapPathFinding: (...args: unknown[]) => mockUseSwapPathFinding(...args),
}));

// The OS reduced-motion query resolves after these synchronous tests end, an
// update outside act. Motion plays no part here, so the hook stays on its
// starting value (motion reduced), the one these tests always rendered with.
jest.mock("hooks/useIsReduceMotionEnabled", () => ({
  __esModule: true,
  default: () => true,
}));

// Default mocks for the Trending list infrastructure. Tests can override the
// useSwapTokenLookup return via the helper below.
type TrendingFixture = {
  tokenCode: string;
  domain: string;
  hasTrustline: boolean;
  iconUrl?: string;
  issuer: string;
  isNative: boolean;
};
type SwapTokenLookupReturn = {
  yourTokens: TrendingFixture[];
  popularTokens: TrendingFixture[];
  trendingTokens: TrendingFixture[];
  searchResults: TrendingFixture[];
  stellarExpertDown: boolean;
  status: string;
  isTrendingLoading: boolean;
  searchTerm: string;
  handleSearch: jest.Mock;
  resetSearch: jest.Mock;
  refreshTrending?: jest.Mock;
};
const mockUseSwapTokenLookup = jest.fn<SwapTokenLookupReturn, []>(() => ({
  yourTokens: [],
  popularTokens: [],
  trendingTokens: [],
  searchResults: [],
  stellarExpertDown: false,
  status: "idle",
  isTrendingLoading: false,
  searchTerm: "",
  handleSearch: jest.fn(),
  resetSearch: jest.fn(),
  refreshTrending: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("components/screens/SwapScreen/hooks/useSwapTokenLookup", () => ({
  useSwapTokenLookup: (
    ...args: unknown[]
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ) => (mockUseSwapTokenLookup as any)(...args),
}));

const mockFetchPricesForTokenIds = jest.fn();
const mockPrices: Record<
  string,
  { currentPrice?: unknown; percentagePriceChange24h?: unknown }
> = {};
jest.mock("ducks/prices", () => ({
  usePricesStore: (selector?: (s: unknown) => unknown): unknown => {
    const state = {
      pricesByNetwork: {},
      fetchPricesForTokenIds: mockFetchPricesForTokenIds,
    };
    return selector ? selector(state) : state;
  },
  usePricesForNetwork: () => mockPrices,
}));
// Cache the return value so account / spendableAmount memos stay stable across
// re-renders — otherwise the amountError useEffect can re-fire forever when
// sourceAmount exceeds spendable.
jest.mock("hooks/useGetActiveAccount", () => {
  const stable = { account: { publicKey: "abc", subentryCount: 0 } };
  return () => stable;
});
jest.mock("hooks/useRightHeader", () => ({
  useRightHeaderMenu: jest.fn(),
  useRightHeaderButton: jest.fn(),
}));
const mockShowToast = jest.fn();
jest.mock("providers/ToastProvider", () => ({
  ToastProvider: ({ children }: { children: React.ReactNode }) => (
    <MockView>{children}</MockView>
  ),
  useToast: () => ({
    showToast: mockShowToast,
  }),
}));

type Props = NativeStackScreenProps<
  SwapStackParamList,
  typeof SWAP_ROUTES.SWAP_AMOUNT_SCREEN
>;

const makeNavigation = () =>
  ({ navigate: jest.fn() }) as unknown as Props["navigation"];

const makeRoute = () =>
  ({
    key: "swap-amount",
    name: SWAP_ROUTES.SWAP_AMOUNT_SCREEN,
    params: { tokenId: "SRC", tokenSymbol: "XLM" },
  }) as unknown as Props["route"];

const mockBalancesListReturn = (
  scanResults: Record<string, { result_type: string }> = {},
) => {
  (useBalancesList as jest.Mock).mockImplementation(() => ({
    balanceItems: mockBalances,
    scanResults,
    isLoading: false,
    error: null,
    noBalances: false,
    isRefreshing: false,
    isFunded: true,
    handleRefresh: jest.fn(),
  }));
};

describe("SwapAmountScreen", () => {
  beforeEach(() => {
    // Only clear call history; clearAllMocks would also drop the mock impls
    // set in the top-level jest.mock factories.
    mockSetSourceToken.mockClear();
    mockSetDestinationToken.mockClear();
    mockSetSourceAmount.mockClear();
    mockSetSourceAmountDisplay.mockClear();
    mockResetSwap.mockClear();
    mockResetTransaction.mockClear();
    mockResetToDefaults.mockClear();
    mockExecuteSwap.mockClear();
    mockSetupSwapTransaction.mockClear();
    mockShowToast.mockClear();
    mockSaveSwapFee.mockClear();
    setSwapStoreState({});
    mockBalancesListReturn();
    hydrateBalancesStore();
    // The Route row reads the verified-token cache in an effect that would
    // settle after these synchronous tests end, an update outside act. A
    // cache that never answers leaves the Route row on no token lists, as
    // an empty cache does.
    useVerifiedTokensStore.setState({ readCache: () => new Promise(() => {}) });
    mockScanToken.mockReset();
    mockScanToken.mockResolvedValue({ result_type: "Benign" });
  });

  it("initializes source token from route params", () => {
    mockBalancesListReturn({
      "USDC-GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH": {
        result_type: "Malicious",
      },
    });
    renderWithProviders(
      <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
    );
    expect(mockSetSourceToken).toHaveBeenCalledWith("SRC", "XLM");
    expect(mockSetDestinationToken).toHaveBeenCalledWith(null);
  });

  it("sets Max for a Soroban source at the token's own decimals", () => {
    const contractId =
      "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
    const sorobanSource = {
      id: `TKN:${contractId}`,
      tokenCode: "TKN",
      tokenType: "custom_token",
      contractId,
      symbol: "TKN",
      name: "Token",
      decimals: 18,
      token: { code: "TKN", issuer: { key: contractId }, type: "custom_token" },
      // Soroban balances hold the token's smallest unit.
      total: new BigNumber("1234567891234567891"),
      available: new BigNumber("1234567891234567891"),
    };
    (useBalancesList as jest.Mock).mockImplementation(() => ({
      balanceItems: [...mockBalances, sorobanSource],
      scanResults: {},
      isLoading: false,
      error: null,
      noBalances: false,
      isRefreshing: false,
      isFunded: true,
      handleRefresh: jest.fn(),
    }));
    setSwapStoreState({ sourceTokenId: sorobanSource.id });

    const { getByTestId } = renderWithProviders(
      <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
    );
    act(() => {
      fireEvent.press(getByTestId("percentage-100"));
    });

    expect(mockSetSourceAmount).toHaveBeenLastCalledWith(
      "1.234567891234567891",
    );
  });

  describe("default destination (USDC) seeding", () => {
    // The auth store defaults to PUBLIC in tests, so the seeded default is
    // mainnet USDC (Circle issuer).
    const MAINNET_USDC_ID =
      "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

    it("seeds USDC as the destination when none is set", () => {
      setSwapStoreState({ destinationToken: null });

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockSetDestinationToken).toHaveBeenCalledWith(
        expect.objectContaining({
          id: MAINNET_USDC_ID,
          tokenCode: "USDC",
          // The fixture balances hold a different USDC issuer, so the
          // default is unheld and needs a trustline.
          requiresTrustline: true,
        }),
      );
    });

    it("seeds native XLM instead when the swap starts from the default USDC", () => {
      setSwapStoreState({ destinationToken: null });
      const route = {
        key: "swap-amount",
        name: SWAP_ROUTES.SWAP_AMOUNT_SCREEN,
        params: { tokenId: MAINNET_USDC_ID, tokenSymbol: "USDC" },
      } as unknown as Props["route"];

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={route} />,
      );

      expect(mockSetDestinationToken).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "XLM",
          tokenCode: "XLM",
          requiresTrustline: false,
        }),
      );
    });

    it("derives requiresTrustline=false when the account already holds the default", () => {
      setSwapStoreState({ destinationToken: null });
      hydrateBalancesStore([MAINNET_USDC_ID]);

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockSetDestinationToken).toHaveBeenCalledWith(
        expect.objectContaining({
          id: MAINNET_USDC_ID,
          requiresTrustline: false,
        }),
      );
    });

    it("does not seed before a snapshot for this account/network lands, then seeds once it does", () => {
      setSwapStoreState({ destinationToken: null });
      mockRawBalances = {};
      mockFetchedPublicKey = null;
      mockFetchedNetwork = null;

      const { rerender } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockSetDestinationToken).not.toHaveBeenCalledWith(
        expect.objectContaining({ tokenCode: "USDC" }),
      );

      hydrateBalancesStore();
      rerender(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockSetDestinationToken).toHaveBeenCalledWith(
        expect.objectContaining({
          id: MAINNET_USDC_ID,
          tokenCode: "USDC",
          requiresTrustline: true,
        }),
      );
    });

    it("does not seed from a stale snapshot left over from another network", () => {
      setSwapStoreState({ destinationToken: null });
      mockFetchedNetwork = NETWORKS.TESTNET;

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockSetDestinationToken).not.toHaveBeenCalledWith(
        expect.objectContaining({ tokenCode: "USDC" }),
      );
    });

    it("seeds even when the hydrated snapshot is empty (unfunded account)", () => {
      setSwapStoreState({ destinationToken: null });
      mockRawBalances = {};

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockSetDestinationToken).toHaveBeenCalledWith(
        expect.objectContaining({
          id: MAINNET_USDC_ID,
          requiresTrustline: true,
        }),
      );
    });

    it("kicks off a token scan for a non-held seeded default and stamps the result", async () => {
      setSwapStoreState({ destinationToken: null });
      let resolveScan!: (value: unknown) => void;
      mockScanToken.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveScan = resolve;
          }),
      );

      const { rerender } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockScanToken).toHaveBeenCalledWith({
        tokenCode: "USDC",
        tokenIssuer: MAINNET_USDC_ID.split(":")[1],
        network: NETWORKS.PUBLIC,
      });

      // Simulate the store applying the seeded descriptor, so the scan
      // callback sees the still-untouched default as the current selection.
      const seededDescriptor = mockSetDestinationToken.mock.calls.at(
        -1,
      )?.[0] as Record<string, unknown>;
      setSwapStoreState({
        destinationToken:
          seededDescriptor as SwapStoreState["destinationToken"],
      });
      rerender(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      await act(async () => {
        resolveScan({ result_type: "Benign" });
        await Promise.resolve();
      });

      expect(mockSetDestinationToken).toHaveBeenCalledWith(
        expect.objectContaining({
          id: MAINNET_USDC_ID,
          securityLevel: "SAFE",
          securityWarnings: [],
        }),
      );
    });

    it("does not stamp the scan result when the user picked another token meanwhile", async () => {
      setSwapStoreState({ destinationToken: null });
      let resolveScan!: (value: unknown) => void;
      mockScanToken.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveScan = resolve;
          }),
      );

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      // The user picks FTT (the default swap-store fixture) before the scan
      // resolves. The picker writes to the store synchronously; deliberately
      // no rerender here, so the hook's render state still lags the store —
      // the callback must read the store, not render state, to see the pick.
      setSwapStoreState({});

      await act(async () => {
        resolveScan({ result_type: "Benign" });
        await Promise.resolve();
      });

      expect(mockSetDestinationToken).not.toHaveBeenCalledWith(
        expect.objectContaining({ securityLevel: expect.anything() }),
      );
    });

    it("does not write the scan result into the store after unmount", async () => {
      setSwapStoreState({ destinationToken: null });
      let resolveScan!: (value: unknown) => void;
      mockScanToken.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveScan = resolve;
          }),
      );

      const { rerender, unmount } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      // The store applies the seeded descriptor, then the user leaves the
      // screen before the scan resolves. Unmount runs resetSwap, which
      // nulls the store destination (simulated below, since the mocked
      // store doesn't mutate) — a late write would repopulate the reset
      // store and break the next visit's seeding.
      const seededDescriptor = mockSetDestinationToken.mock.calls.at(
        -1,
      )?.[0] as Record<string, unknown>;
      setSwapStoreState({
        destinationToken:
          seededDescriptor as SwapStoreState["destinationToken"],
      });
      rerender(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      act(() => {
        unmount();
      });
      expect(mockResetSwap).toHaveBeenCalled();
      setSwapStoreState({ destinationToken: null });

      await act(async () => {
        resolveScan({ result_type: "Benign" });
        await Promise.resolve();
      });

      expect(mockSetDestinationToken).not.toHaveBeenCalledWith(
        expect.objectContaining({ securityLevel: expect.anything() }),
      );
    });

    it("does not scan when the account already holds the default", () => {
      setSwapStoreState({ destinationToken: null });
      hydrateBalancesStore([MAINNET_USDC_ID]);

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockSetDestinationToken).toHaveBeenCalledWith(
        expect.objectContaining({ id: MAINNET_USDC_ID }),
      );
      expect(mockScanToken).not.toHaveBeenCalled();
    });

    it("does not override an existing destination", () => {
      // Default store state carries a picked FTT destination.
      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockSetDestinationToken).not.toHaveBeenCalledWith(
        expect.objectContaining({ tokenCode: "USDC" }),
      );
    });
  });

  it("renders security warnings for malicious states", () => {
    mockBalancesListReturn({
      "USDC-GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH": {
        result_type: "Malicious",
      },
    });
    const { UNSAFE_getByType } = renderWithProviders(
      <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
    );
    const icon = UNSAFE_getByType(Icon.AlertCircle);
    expect(icon).toBeTruthy();
    expect(icon.props.themeColor).toBe("red");
  });

  it("renders security warnings for suspicious states", () => {
    mockBalancesListReturn({
      "USDC-GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH": {
        result_type: "Warning",
      },
    });
    const { UNSAFE_getByType } = renderWithProviders(
      <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
    );
    const icon = UNSAFE_getByType(Icon.AlertCircle);
    expect(icon).toBeTruthy();
    expect(icon.props.themeColor).toBe("amber");
  });

  it("resets state on unmount", () => {
    const { unmount } = renderWithProviders(
      <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
    );
    act(() => {
      unmount();
    });
    expect(mockResetSwap).toHaveBeenCalled();
    expect(mockResetTransaction).toHaveBeenCalled();
    expect(mockResetToDefaults).toHaveBeenCalled();
  });

  describe("network fee freeze", () => {
    it("keeps applying the recommended fee while no source amount is entered", () => {
      setSwapStoreState({ sourceAmount: "0" });

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockSaveSwapFee).toHaveBeenCalledWith("0.001");
    });

    it("freezes the fee (stops applying recommended values) once an amount is entered", () => {
      setSwapStoreState({ sourceAmount: "1" });

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockSaveSwapFee).not.toHaveBeenCalled();
    });
  });

  describe("CTA state machine", () => {
    it("shows 'Select a token' when no destination is set", async () => {
      setSwapStoreState({ destinationToken: null, sourceAmount: "0" });

      const navigation = makeNavigation();
      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={navigation} route={makeRoute()} />,
      );

      const cta = getByTestId("swap-continue-button");
      expect(cta).toHaveTextContent("Select a token");

      // handleMainButtonPress is now async (awaits waitForKeyboardDismiss)
      // before navigating, so flush microtasks before asserting.
      await act(async () => {
        fireEvent.press(cta);
        await Promise.resolve();
      });
      expect(navigation.navigate).toHaveBeenCalledWith(
        SWAP_ROUTES.SWAP_SCREEN,
        { selectionType: "destination" },
      );
    });

    it("shows 'Select a token' AND opens the source picker when source is empty", async () => {
      // sourceTokenId="" mimics the selection-swap rule clearing the source.
      // sourceBalance lookup misses → CTA goes to "select" / missingSide=source.
      setSwapStoreState({
        sourceTokenId: "",
        sourceTokenSymbol: "",
        sourceAmount: "0",
      });

      const navigation = makeNavigation();
      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={navigation} route={makeRoute()} />,
      );

      const cta = getByTestId("swap-continue-button");
      expect(cta).toHaveTextContent("Select a token");

      await act(async () => {
        fireEvent.press(cta);
        await Promise.resolve();
      });
      expect(navigation.navigate).toHaveBeenCalledWith(
        SWAP_ROUTES.SWAP_SCREEN,
        { selectionType: "source" },
      );
    });

    it("shows 'Enter an amount' when destination is set but amount is zero", () => {
      setSwapStoreState({ sourceAmount: "0" });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      const cta = getByTestId("swap-continue-button");
      expect(cta).toHaveTextContent("Enter an amount");
    });

    it("shows 'Insufficient balance' (disabled) when amount > spendable", () => {
      // USDC available is 10 (per mockBalances). Source amount 9999 forces insufficient.
      setSwapStoreState({ sourceAmount: "9999" });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      const cta = getByTestId("swap-continue-button");
      expect(cta).toHaveTextContent("Insufficient balance");
      expect(cta.props.accessibilityState?.disabled).toBe(true);
    });

    it("blocks Review when XLM covers the inclusion fee but not a LI.FI quote's resource fee", () => {
      // USDC source; swapFee "100". 100.1 XLM covers the 100 inclusion fee
      // but not the 100.2 total once the 0.2 resource fee is in.
      const xlmBalances = mockBalances.map((b) => {
        if (!isNativeToken(b.token as Token)) return b;
        return {
          ...b,
          total: new BigNumber("100.1"),
          available: new BigNumber("0.1"),
        };
      });
      (useBalancesList as jest.Mock).mockImplementation(() => ({
        balanceItems: xlmBalances,
        scanResults: {},
        isLoading: false,
        error: null,
        noBalances: false,
        isRefreshing: false,
        isFunded: true,
        handleRefresh: jest.fn(),
      }));
      const lifiRoute = {
        source: "lifi",
        fromAmount: "1",
        toAmount: "2",
        paths: [{ share: "1", hops: [] }],
        fees: [],
        resourceFee: "0.2",
      };
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: {
          destinationAmount: "2",
          quoteKey: "quote-key",
          route: lifiRoute,
        },
        swapQuotes: { routes: [lifiRoute], unavailable: [] },
      } as Partial<SwapStoreState>);

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      const cta = getByTestId("swap-continue-button");
      expect(cta.props.accessibilityState?.disabled).toBe(true);
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "error",
          title: expect.stringMatching(/at least 100\.2 XLM/),
        }),
      );
      // Quoting keeps running, so a new resource fee can lift the block.
      expect(mockUseSwapPathFinding).toHaveBeenLastCalledWith(
        expect.objectContaining({ amountError: null }),
      );
    });

    it("counts the minimum balance before deciding XLM covers a Soroban route's fees", () => {
      // 101.1 XLM is above the 100.2 total fee, but the 1 XLM minimum
      // balance (no subentries) leaves 100.1, short of it.
      const xlmBalances = mockBalances.map((b) => {
        if (!isNativeToken(b.token as Token)) return b;
        return {
          ...b,
          total: new BigNumber("101.1"),
          available: new BigNumber("1.1"),
        };
      });
      (useBalancesList as jest.Mock).mockImplementation(() => ({
        balanceItems: xlmBalances,
        scanResults: {},
        isLoading: false,
        error: null,
        noBalances: false,
        isRefreshing: false,
        isFunded: true,
        handleRefresh: jest.fn(),
      }));
      const lifiRoute = {
        source: "lifi",
        fromAmount: "1",
        toAmount: "2",
        paths: [{ share: "1", hops: [] }],
        fees: [],
        resourceFee: "0.2",
      };
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: {
          destinationAmount: "2",
          quoteKey: "quote-key",
          route: lifiRoute,
        },
        swapQuotes: { routes: [lifiRoute], unavailable: [] },
      } as Partial<SwapStoreState>);

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(
        getByTestId("swap-continue-button").props.accessibilityState?.disabled,
      ).toBe(true);
    });

    it("shows 'Review swap' with a spinner while path-finding is loading", () => {
      setSwapStoreState({ sourceAmount: "1", isLoadingPath: true });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      // Loading state still renders the Review label per the design doc; the
      // spinner is rendered by the SDS Button when isLoading=true.
      const cta = getByTestId("swap-continue-button");
      expect(cta).toHaveTextContent("Review swap");
    });

    it("shows 'Review swap' (enabled) when path-finding succeeds", async () => {
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      const cta = getByTestId("swap-continue-button");
      expect(cta).toHaveTextContent("Review swap");
      expect(cta.props.accessibilityState?.disabled).toBeFalsy();

      await act(async () => {
        fireEvent.press(cta);
        await Promise.resolve();
      });

      expect(mockSetupSwapTransaction).toHaveBeenCalled();
    });

    // Review shows the swap as it is when it opens.
    it("locks the form while Review is being built", async () => {
      let finishSetup: () => void = () => {};
      mockSetupSwapTransaction.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishSetup = resolve;
          }),
      );
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
      });
      const { useRightHeaderButton } = jest.requireMock("hooks/useRightHeader");

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      await act(async () => {
        fireEvent.press(getByTestId("swap-continue-button"));
        await Promise.resolve();
      });

      expect(getByTestId("swap-amount-input").props.editable).toBe(false);
      expect(
        getByTestId("swap-direction-toggle").props.accessibilityState?.disabled,
      ).toBe(true);
      expect(
        getByTestId("percentage-50").props.accessibilityState?.disabled,
      ).toBe(true);
      // The header gear: a right header button without onPress is disabled.
      expect(useRightHeaderButton).toHaveBeenLastCalledWith(
        expect.objectContaining({ onPress: undefined }),
      );

      await act(async () => {
        finishSetup();
        await Promise.resolve();
      });
    });

    it("locks the form from the tap, before the keyboard has gone", async () => {
      const RN = jest.requireActual("react-native");
      const dismissSpy = jest.spyOn(RN.Keyboard, "dismiss");
      const isVisibleSpy = jest
        .spyOn(RN.Keyboard, "isVisible")
        .mockReturnValue(true);
      let hideCallback: (() => void) | null = null;
      const addListenerSpy = jest
        .spyOn(RN.Keyboard, "addListener")
        .mockImplementation((...args: unknown[]) => {
          if (args[0] === "keyboardDidHide") {
            hideCallback = args[1] as () => void;
          }
          return { remove: jest.fn() } as any;
        });
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      await act(async () => {
        fireEvent.press(getByTestId("swap-continue-button"));
        await Promise.resolve();
      });

      // The keyboard is still hiding, and nothing has been built yet.
      expect(mockSetupSwapTransaction).not.toHaveBeenCalled();
      expect(getByTestId("swap-amount-input").props.editable).toBe(false);

      await act(async () => {
        hideCallback?.();
        await Promise.resolve();
      });
      dismissSpy.mockRestore();
      isVisibleSpy.mockRestore();
      addListenerSpy.mockRestore();
    });

    it("unlocks the form when Review can't be built", async () => {
      const errorSpy = jest.spyOn(logger, "error").mockImplementation();
      mockSetupSwapTransaction.mockRejectedValueOnce(new Error("build failed"));
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      // Let the failed build settle here, not in the next test.
      await act(async () => {
        fireEvent.press(getByTestId("swap-continue-button"));
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
      });

      expect(mockSetupSwapTransaction).toHaveBeenCalled();
      expect(getByTestId("swap-amount-input").props.editable).not.toBe(false);
      errorSpy.mockRestore();
    });

    it("dismisses the keyboard AND waits for keyboardDidHide before opening the Review sheet", async () => {
      // Regression: the system keyboard previously stayed up when the user
      // tapped "Review swap", squishing the bottom sheet content. Now we
      // also wait for keyboardDidHide so the sheet animates in at its
      // final position rather than jumping after the keyboard slides away.
      const RN = jest.requireActual("react-native");
      const dismissSpy = jest.spyOn(RN.Keyboard, "dismiss");
      const isVisibleSpy = jest
        .spyOn(RN.Keyboard, "isVisible")
        .mockReturnValue(true);
      // Stub addListener so the test can synchronously fire the
      // keyboardDidHide callback after press, resolving the wait promise.
      let hideCallback: (() => void) | null = null;
      const addListenerSpy = jest
        .spyOn(RN.Keyboard, "addListener")
        .mockImplementation((...args: unknown[]) => {
          const event = args[0] as string;
          const cb = args[1] as () => void;
          if (event === "keyboardDidHide") hideCallback = cb;
          return { remove: jest.fn() } as any;
        });

      setSwapStoreState({
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      await act(async () => {
        fireEvent.press(getByTestId("swap-continue-button"));
        await Promise.resolve();
      });

      // Keyboard.dismiss must have fired, and the listener must have been
      // registered to wait for keyboardDidHide.
      expect(dismissSpy).toHaveBeenCalled();
      expect(addListenerSpy).toHaveBeenCalledWith(
        "keyboardDidHide",
        expect.any(Function),
      );

      // Fire the keyboardDidHide callback to resolve the wait, then the
      // sheet presentation (mockSetupSwapTransaction) is reachable.
      await act(async () => {
        hideCallback?.();
        await Promise.resolve();
      });
      expect(mockSetupSwapTransaction).toHaveBeenCalled();

      dismissSpy.mockRestore();
      isVisibleSpy.mockRestore();
      addListenerSpy.mockRestore();
    });

    it("does NOT dismiss the keyboard on the 'Enter an amount' CTA (it focuses the input)", () => {
      const RN = jest.requireActual("react-native");
      const dismissSpy = jest.spyOn(RN.Keyboard, "dismiss");
      dismissSpy.mockClear();

      // amount=0 → CTA is "Enter an amount", which focuses the TextInput.
      setSwapStoreState({ sourceAmount: "0" });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      fireEvent.press(getByTestId("swap-continue-button"));

      expect(dismissSpy).not.toHaveBeenCalled();
      dismissSpy.mockRestore();
    });
  });

  // Every swap event says where the swap was opened from. Home's Swap tile
  // names no source, so it is Home's.
  describe("the swap's entry source", () => {
    it("is Home when the route names no source", () => {
      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockSetEntrySource).toHaveBeenLastCalledWith("home");
    });

    it("is the token's details when it opened the swap", () => {
      const route = {
        ...makeRoute(),
        params: { tokenId: "SRC", tokenSymbol: "XLM", source: "token_details" },
      } as unknown as Props["route"];

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={route} />,
      );

      expect(mockSetEntrySource).toHaveBeenLastCalledWith("token_details");
    });
  });

  describe("Pre-flight XLM reserve check", () => {
    beforeEach(() => {
      // Reset sheet refs so each test starts with a clean array.
      // eslint-disable-next-line no-underscore-dangle
      globalThis.__mockSheetRefs = [];
      // Create (or recreate) the analytics spy and clear any prior calls.
      jest.spyOn(analytics, "track").mockClear();
    });

    it("opens the XLM reserve sheet when destinationToken.requiresTrustline && XLM spendable < 0.5", async () => {
      // The new check uses calculateSpendableAmount(xlmBalance, subentryCount, swapFee).
      // swapFee mock is "100", subentryCount is 0.
      // spendable = total - (2+0)*0.5 - 100 = total - 101.
      //
      // We also need total >= 100 to satisfy hasXLMForFees (which checks total >= fee)
      // so that amountError is not set (which would disable the CTA button).
      //
      // total = "100.1":
      //   hasXLMForFees: 100.1 >= 100 → true (no error)
      //   spendable = max(0, 100.1 - 1 - 100) = max(0, -0.9) = 0 < 0.5 → gate trips
      const lowXlmBalances = mockBalances.map((b) => {
        if (!isNativeToken(b.token as Token)) return b;
        return {
          ...b,
          total: new BigNumber("100.1"),
          available: new BigNumber("0.1"),
        };
      });
      (useBalancesList as jest.Mock).mockImplementation(() => ({
        balanceItems: lowXlmBalances,
        scanResults: {},
        isLoading: false,
        error: null,
        noBalances: false,
        isRefreshing: false,
        isFunded: true,
        handleRefresh: jest.fn(),
      }));

      setSwapStoreState({
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
        destinationToken: {
          id: "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          tokenCode: "FTT",
          issuer: "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: true,
        },
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      await act(async () => {
        fireEvent.press(getByTestId("swap-continue-button"));
        // handleMainButtonPress is async (prepareSwapTransaction). Yield to
        // microtasks so its effects flush before assertions run.
        await Promise.resolve();
      });

      // Gate must have fired: swap transaction must NOT have been initiated.
      expect(mockSetupSwapTransaction).not.toHaveBeenCalled();
      // The analytics event must fire when the gate trips, tagged as opened
      // from Home: the route names no other source.
      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_XLM_RESERVE_INSUFFICIENT_SHOWN,
        { source: "home" },
      );
      // The XLM reserve sheet's present() must have been called.
      // eslint-disable-next-line no-underscore-dangle
      const presentedSheets = globalThis.__mockSheetRefs.filter(
        (spy) => spy.present.mock.calls.length > 0,
      );
      expect(presentedSheets.length).toBeGreaterThan(0);
      // Nothing is being built, so the form isn't locked.
      expect(getByTestId("swap-amount-input").props.editable).not.toBe(false);
    });

    // Every swap event says where the swap was opened from.
    it("tags the reserve event with the swap's entry source", async () => {
      const lowXlmBalances = mockBalances.map((b) => {
        if (!isNativeToken(b.token as Token)) return b;
        return {
          ...b,
          total: new BigNumber("100.1"),
          available: new BigNumber("0.1"),
        };
      });
      (useBalancesList as jest.Mock).mockImplementation(() => ({
        balanceItems: lowXlmBalances,
        scanResults: {},
        isLoading: false,
        error: null,
        noBalances: false,
        isRefreshing: false,
        isFunded: true,
        handleRefresh: jest.fn(),
      }));
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
        destinationToken: {
          id: "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          tokenCode: "FTT",
          issuer: "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: true,
        },
      });
      const route = {
        ...makeRoute(),
        params: { tokenId: "SRC", tokenSymbol: "XLM", source: "token_details" },
      } as unknown as Props["route"];

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={route} />,
      );
      await act(async () => {
        fireEvent.press(getByTestId("swap-continue-button"));
        await Promise.resolve();
      });

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_XLM_RESERVE_INSUFFICIENT_SHOWN,
        { source: "token_details" },
      );
    });

    it("opens Review sheet when destinationToken.requiresTrustline but XLM spendable >= 0.5", async () => {
      // XLM total is the default 1000.5.
      // spendable = 1000.5 - (2+0)*0.5 - 100 = 899.5 — well above 0.5.
      // The pre-flight gate should NOT fire, so setupSwapTransaction is called.
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
        destinationToken: {
          id: "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          tokenCode: "FTT",
          issuer: "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: true,
        },
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      await act(async () => {
        fireEvent.press(getByTestId("swap-continue-button"));
        // handleMainButtonPress is async (prepareSwapTransaction). Yield to
        // microtasks so its effects flush before assertions run.
        await Promise.resolve();
      });

      // Gate should NOT have fired — setupSwapTransaction must have been called.
      expect(mockSetupSwapTransaction).toHaveBeenCalled();
      // Analytics reserve event must NOT fire on the happy path.
      expect(analytics.track).not.toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_XLM_RESERVE_INSUFFICIENT_SHOWN,
        expect.anything(),
      );
    });

    it("does not confirm from the security sheet before a transaction is built", () => {
      // Scanned tokens, so the sheet's proceed action confirms rather than
      // opening review.
      setSwapStoreState({
        sourceTokenId: "XLM",
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
        destinationToken: {
          id: "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          tokenCode: "FTT",
          issuer: "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: true,
          securityLevel: "SAFE",
        } as never,
      });
      mockBalancesListReturn({
        "FTT-GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH": {
          result_type: "Benign",
        },
      });

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      // The transaction security sheet is the first with a proceed action.
      // eslint-disable-next-line no-underscore-dangle
      const securitySheet = globalThis.__mockSheetRefs.find(
        (sheet) =>
          (sheet.customContent?.props as { onProceedAnyway?: () => void })
            ?.onProceedAnyway,
      );
      const { onProceedAnyway } = securitySheet?.customContent?.props as {
        onProceedAnyway: () => void;
      };
      act(() => {
        onProceedAnyway();
      });

      expect(securitySheet).toBeDefined();
      expect(mockExecuteSwap).not.toHaveBeenCalled();
    });

    it.each([
      ["does not report", new SwapSetupAnswerError("quote expired"), false],
      ["reports", new Error("boom"), true],
    ])("%s a setup failure to Sentry: %s", async (_, failure, reported) => {
      const errorSpy = jest.spyOn(logger, "error").mockImplementation();
      mockSetupSwapTransaction.mockRejectedValueOnce(failure);
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      await act(async () => {
        fireEvent.press(getByTestId("swap-continue-button"));
        await Promise.resolve();
      });

      const calls = errorSpy.mock.calls.filter(
        ([tag]) => tag === "SwapAmountScreen",
      );
      errorSpy.mockRestore();
      expect(calls.length > 0).toBe(reported);
    });

    it.each([
      ["keeps Confirm disabled", "old-xdr", undefined],
      ["enables Confirm", "new-xdr", "new-xdr"],
    ])(
      "%s until the scan for the stored transaction is in (scanned %s)",
      (_, scannedXdr, footerXdr) => {
        (useTransactionBuilderStore as unknown as jest.Mock).mockReturnValue({
          isBuilding: false,
          transactionXDR: "new-xdr",
          resetTransaction: mockResetTransaction,
        });
        (useSwapTransaction as jest.Mock).mockReturnValue({
          ...defaultSwapTransaction(),
          scannedTransactionXDR: scannedXdr,
        });

        try {
          renderWithProviders(
            <SwapAmountScreen
              navigation={makeNavigation()}
              route={makeRoute()}
            />,
          );

          expect(mockFooterCalls.at(-1)?.transactionXDR).toBe(footerXdr);
        } finally {
          (useTransactionBuilderStore as unknown as jest.Mock).mockReturnValue({
            isBuilding: false,
            resetTransaction: mockResetTransaction,
          });
          (useSwapTransaction as jest.Mock).mockReturnValue(
            defaultSwapTransaction(),
          );
        }
      },
    );

    it("opens no sheet when the build was superseded while it ran", async () => {
      mockSetupSwapTransaction.mockResolvedValueOnce({ superseded: true });
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      await act(async () => {
        fireEvent.press(getByTestId("swap-continue-button"));
        await Promise.resolve();
      });

      expect(mockSetupSwapTransaction).toHaveBeenCalled();
      // eslint-disable-next-line no-underscore-dangle
      globalThis.__mockSheetRefs.forEach((sheet) =>
        expect(sheet.present).not.toHaveBeenCalled(),
      );
    });

    it("counts a LI.FI quote's resource fee before deciding the reserve is covered", async () => {
      // swapFee "100", subentries 0: spendable = total - 1 - fee.
      // total 101.6 → 0.6 after the inclusion fee alone (covers 0.5), but
      // 0.4 after the 0.2 resource fee too, which can't.
      const xlmBalances = mockBalances.map((b) => {
        if (!isNativeToken(b.token as Token)) return b;
        return {
          ...b,
          total: new BigNumber("101.6"),
          available: new BigNumber("1.6"),
        };
      });
      (useBalancesList as jest.Mock).mockImplementation(() => ({
        balanceItems: xlmBalances,
        scanResults: {},
        isLoading: false,
        error: null,
        noBalances: false,
        isRefreshing: false,
        isFunded: true,
        handleRefresh: jest.fn(),
      }));
      const lifiRoute = {
        source: "lifi",
        fromAmount: "1",
        toAmount: "2",
        paths: [{ share: "1", hops: [] }],
        fees: [],
        resourceFee: "0.2",
      };
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: {
          destinationAmount: "2",
          quoteKey: "quote-key",
          route: lifiRoute,
        },
        swapQuotes: { routes: [lifiRoute], unavailable: [] },
        destinationToken: {
          id: "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          tokenCode: "FTT",
          issuer: "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: true,
        },
      } as Partial<SwapStoreState>);

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      await act(async () => {
        fireEvent.press(getByTestId("swap-continue-button"));
        await Promise.resolve();
      });

      expect(mockSetupSwapTransaction).not.toHaveBeenCalled();
      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_XLM_RESERVE_INSUFFICIENT_SHOWN,
        { source: "home" },
      );
    });

    it("opens XlmReserveBottomSheet when XLM is the source and initial spendable < BASE_RESERVE", async () => {
      // swapFee mock is "100", subentryCount = 0, minimumBalance = 1 XLM.
      // xlmSpendable = max(0, total - 1 - 100) = total - 101.
      //
      // For XLM source the 0.5 reserve is normally deducted from spendable
      // up-front, so the sheet is only the fallback when there isn't even
      // 0.5 spendable to begin with. Pick total so spendable < 0.5 (no
      // deduction applied) and an amount within spendable so the CTA is in
      // "review" state.
      //
      // total = 101.4:
      //   xlmSpendable = 101.4 - 101 = 0.4  (< 0.5 → no deduction, gate fires)
      //   sourceAmount = 0.39  (≤ 0.4 ✓, CTA reaches review)
      const xlmAsSourceBalances = mockBalances.map((b) => {
        if (!isNativeToken(b.token as Token)) return b;
        return {
          ...b,
          total: new BigNumber("101.4"),
          available: new BigNumber("0.4"),
        };
      });
      (useBalancesList as jest.Mock).mockImplementation(() => ({
        balanceItems: xlmAsSourceBalances,
        scanResults: {},
        isLoading: false,
        error: null,
        noBalances: false,
        isRefreshing: false,
        isFunded: true,
        handleRefresh: jest.fn(),
      }));

      setSwapStoreState({
        // sourceTokenId = "XLM" (NATIVE_TOKEN_CODE) — XLM is the source
        sourceTokenId: "XLM",
        sourceAmount: "0.39",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
        destinationToken: {
          id: "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          tokenCode: "FTT",
          issuer: "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: true,
        },
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      await act(async () => {
        fireEvent.press(getByTestId("swap-continue-button"));
        await Promise.resolve();
      });

      // Gate must have fired: swap transaction must NOT have been initiated.
      expect(mockSetupSwapTransaction).not.toHaveBeenCalled();
      // Analytics must fire for the XLM-as-source gate trip.
      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_XLM_RESERVE_INSUFFICIENT_SHOWN,
        { source: "home" },
      );
      // The XLM reserve sheet's present() must have been called.
      // eslint-disable-next-line no-underscore-dangle
      const presentedSheets = globalThis.__mockSheetRefs.filter(
        (spy) => spy.present.mock.calls.length > 0,
      );
      expect(presentedSheets.length).toBeGreaterThan(0);
    });

    it("reserves BASE_RESERVE from spendable when swapping XLM → a new token", () => {
      // total = 101.9 → xlmSpendable = 0.9. Swapping XLM → a new token
      // reserves 0.5, so the usable spendable is 0.4. An amount of 0.89
      // (which would be spendable WITHOUT the reserve) now exceeds it, so
      // the CTA must read "Insufficient balance" rather than reaching the
      // review / reserve-sheet path.
      const xlmAsSourceBalances = mockBalances.map((b) => {
        if (!isNativeToken(b.token as Token)) return b;
        return {
          ...b,
          total: new BigNumber("101.9"),
          available: new BigNumber("0.9"),
        };
      });
      (useBalancesList as jest.Mock).mockImplementation(() => ({
        balanceItems: xlmAsSourceBalances,
        scanResults: {},
        isLoading: false,
        error: null,
        noBalances: false,
        isRefreshing: false,
        isFunded: true,
        handleRefresh: jest.fn(),
      }));

      setSwapStoreState({
        sourceTokenId: "XLM",
        sourceAmount: "0.89",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
        destinationToken: {
          id: "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          tokenCode: "FTT",
          issuer: "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: true,
        },
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      const cta = getByTestId("swap-continue-button");
      expect(cta).toHaveTextContent("Insufficient balance");
      expect(cta.props.accessibilityState?.disabled).toBe(true);
    });
  });

  describe("Trending list", () => {
    const trendingFixture = [
      {
        tokenCode: "AQUA",
        domain: "aqua.network",
        hasTrustline: false,
        iconUrl: undefined,
        issuer: "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
        isNative: false,
      },
      {
        tokenCode: "yXLM",
        domain: "ultrastellar.com",
        hasTrustline: true,
        iconUrl: undefined,
        issuer: "GARDNV3Q7YGT4AKSDF25LT32YSCCW4EV22Y2TV3I2PU2MMXJTEDL5T55",
        isNative: false,
      },
    ];

    beforeEach(() => {
      mockUseSwapTokenLookup.mockReturnValue({
        yourTokens: [],
        popularTokens: [],
        trendingTokens: trendingFixture,
        searchResults: [],
        stellarExpertDown: false,
        status: "idle",
        isTrendingLoading: false,
        searchTerm: "",
        handleSearch: jest.fn(),
        resetSearch: jest.fn(),
      });
      mockFetchPricesForTokenIds.mockClear();
    });

    it("renders trending rows when network is PUBLIC and stellarExpertDown is false", () => {
      const { queryAllByText, getByText } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      expect(getByText("Popular tokens")).toBeTruthy();
      // Both fixture rows render — confirm by token code.
      expect(queryAllByText("AQUA").length).toBeGreaterThan(0);
      expect(queryAllByText("yXLM").length).toBeGreaterThan(0);
    });

    it("calls fetchPricesForTokenIds for the trending list + the active destination", () => {
      // The destination (FTT) is non-held in this fixture, so its price
      // is appended to the trending-list fetch. Without this the
      // receive card sits on '--' for any non-trending token the user
      // picks until they add a trustline.
      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      expect(mockFetchPricesForTokenIds).toHaveBeenCalledWith({
        tokens: [
          "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          "yXLM:GARDNV3Q7YGT4AKSDF25LT32YSCCW4EV22Y2TV3I2PU2MMXJTEDL5T55",
          "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
        ],
        network: NETWORKS.PUBLIC,
      });
    });

    it("pushes TokenDetailsScreen with the record and source swap_amount when a Popular row is tapped", () => {
      const navigation = makeNavigation();
      const { getByText } = renderWithProviders(
        <SwapAmountScreen navigation={navigation} route={makeRoute()} />,
      );

      act(() => {
        fireEvent.press(getByText("AQUA"));
      });

      expect(navigation.navigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.TOKEN_DETAILS_SCREEN,
        {
          tokenId:
            "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          tokenSymbol: "AQUA",
          record: expect.objectContaining({ tokenCode: "AQUA" }),
          source: "swap_amount",
        },
      );
    });

    it("opens a held Soroban token by its balance id when the record's code differs", () => {
      const contractId =
        "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
      (useBalancesList as jest.Mock).mockImplementation(() => ({
        balanceItems: [
          ...mockBalances,
          { id: `TKN:${contractId}`, contractId, tokenCode: "TKN" },
        ],
        scanResults: {},
        isLoading: false,
        error: null,
        noBalances: false,
        isRefreshing: false,
        isFunded: true,
        handleRefresh: jest.fn(),
      }));
      mockUseSwapTokenLookup.mockReturnValue({
        yourTokens: [],
        popularTokens: [],
        trendingTokens: [
          {
            tokenCode: "SEXPCODE",
            domain: "",
            hasTrustline: true,
            issuer: contractId,
            isNative: false,
          },
        ],
        searchResults: [],
        stellarExpertDown: false,
        status: "idle",
        isTrendingLoading: false,
        searchTerm: "",
        handleSearch: jest.fn(),
        resetSearch: jest.fn(),
      });
      const navigation = makeNavigation();
      const { getAllByText } = renderWithProviders(
        <SwapAmountScreen navigation={navigation} route={makeRoute()} />,
      );

      act(() => {
        fireEvent.press(getAllByText("SEXPCODE")[0]);
      });

      expect(navigation.navigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.TOKEN_DETAILS_SCREEN,
        expect.objectContaining({
          tokenId: `TKN:${contractId}`,
          tokenSymbol: "TKN",
        }),
      );
    });

    it("opens a code-less Soroban token by its contract id", () => {
      const contractId =
        "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
      mockUseSwapTokenLookup.mockReturnValue({
        yourTokens: [],
        popularTokens: [],
        trendingTokens: [
          {
            tokenCode: contractId,
            domain: "",
            hasTrustline: false,
            issuer: contractId,
            isNative: false,
          },
        ],
        searchResults: [],
        stellarExpertDown: false,
        status: "idle",
        isTrendingLoading: false,
        searchTerm: "",
        handleSearch: jest.fn(),
        resetSearch: jest.fn(),
      });
      const navigation = makeNavigation();
      const { getAllByText } = renderWithProviders(
        <SwapAmountScreen navigation={navigation} route={makeRoute()} />,
      );

      act(() => {
        fireEvent.press(getAllByText(contractId)[0]);
      });

      expect(navigation.navigate).toHaveBeenCalledWith(
        ROOT_NAVIGATOR_ROUTES.TOKEN_DETAILS_SCREEN,
        expect.objectContaining({ tokenId: contractId }),
      );
    });

    it("hides the trending list when stellarExpertDown is true", () => {
      mockUseSwapTokenLookup.mockReturnValue({
        yourTokens: [],
        popularTokens: [],
        trendingTokens: trendingFixture,
        searchResults: [],
        stellarExpertDown: true,
        status: "error",
        isTrendingLoading: false,
        searchTerm: "",
        handleSearch: jest.fn(),
        resetSearch: jest.fn(),
      });
      const { queryByText } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      expect(queryByText("Popular tokens")).toBeNull();
    });

    it("hides the trending list when trendingTokens is empty", () => {
      mockUseSwapTokenLookup.mockReturnValue({
        yourTokens: [],
        popularTokens: [],
        trendingTokens: [],
        searchResults: [],
        stellarExpertDown: false,
        status: "idle",
        isTrendingLoading: false,
        searchTerm: "",
        handleSearch: jest.fn(),
        resetSearch: jest.fn(),
      });
      const { queryByText } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      expect(queryByText("Popular tokens")).toBeNull();
    });

    it("pull-to-refresh calls refreshTrending and surfaces a toast on failure", async () => {
      const refreshTrending = jest
        .fn()
        .mockRejectedValue(new Error("network down"));
      mockUseSwapTokenLookup.mockReturnValue({
        yourTokens: [],
        popularTokens: [],
        trendingTokens: trendingFixture,
        searchResults: [],
        stellarExpertDown: false,
        status: "idle",
        isTrendingLoading: false,
        searchTerm: "",
        handleSearch: jest.fn(),
        resetSearch: jest.fn(),
        refreshTrending,
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      const list = getByTestId("swap-amount-trending-list");
      await act(async () => {
        list.props.refreshControl.props.onRefresh();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(refreshTrending).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error" }),
      );
    });

    it("shows a loading spinner while trendingTokens is empty and isTrendingLoading is true", () => {
      mockUseSwapTokenLookup.mockReturnValue({
        yourTokens: [],
        popularTokens: [],
        trendingTokens: [],
        searchResults: [],
        stellarExpertDown: false,
        status: "idle",
        isTrendingLoading: true,
        searchTerm: "",
        handleSearch: jest.fn(),
        resetSearch: jest.fn(),
      });
      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      expect(getByTestId("trending-loading-spinner")).toBeTruthy();
    });
  });

  describe("Non-held destination path finding", () => {
    beforeEach(() => {
      mockUseSwapPathFinding.mockClear();
    });

    it("invokes useSwapPathFinding with the adapter-built balance-like for a non-held destination", () => {
      // Destination id "AQUA:..." is NOT in mockBalances — so the screen's
      // destinationBalance memo returns undefined and the adapter projection
      // is fed to useSwapPathFinding instead of the matching held balance.
      setSwapStoreState({
        sourceAmount: "1",
        destinationToken: {
          id: "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          tokenCode: "AQUA",
          issuer: "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: true,
        },
      });

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockUseSwapPathFinding).toHaveBeenCalled();
      const lastCall = mockUseSwapPathFinding.mock.calls.at(-1) as
        | [{ destinationTokenForPath?: Record<string, unknown> }]
        | undefined;
      expect(lastCall?.[0]?.destinationTokenForPath).toEqual(
        expect.objectContaining({
          id: "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          tokenCode: "AQUA",
          token: expect.objectContaining({
            code: "AQUA",
            type: "credit_alphanum4",
          }),
        }),
      );
    });

    it("uses the held PricedBalance directly when the destination is held", () => {
      // mockBalances contains FTT — destinationBalance memo will resolve to
      // it directly and useSwapPathFinding receives the full PricedBalance,
      // not the adapter projection.
      setSwapStoreState({
        sourceAmount: "1",
        destinationToken: {
          id: "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          tokenCode: "FTT",
          issuer: "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: false,
        },
      });

      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(mockUseSwapPathFinding).toHaveBeenCalled();
      const lastCall = mockUseSwapPathFinding.mock.calls.at(-1) as
        | [{ destinationTokenForPath?: Record<string, unknown> }]
        | undefined;
      // Held balance carries `total` and `available` BigNumbers (from
      // mockBalances); the adapter projection does not.
      expect(lastCall?.[0]?.destinationTokenForPath).toEqual(
        expect.objectContaining({
          id: "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          total: expect.anything(),
          available: expect.anything(),
        }),
      );
    });
  });

  describe("Non-held destination Receive slot", () => {
    it("shows the descriptor tokenCode (AQUA) in the Receive pill when destination is non-held", () => {
      // AQUA is not in mockBalances, so destinationBalance will be undefined.
      // The Receive pill should render the descriptor's tokenCode instead of
      // falling through to the 'Select a token' placeholder pill.
      setSwapStoreState({
        sourceAmount: "1",
        destinationToken: {
          id: "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          tokenCode: "AQUA",
          issuer: "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: true,
        },
      });

      const { getByTestId, queryByTestId, queryAllByText } =
        renderWithProviders(
          <SwapAmountScreen
            navigation={makeNavigation()}
            route={makeRoute()}
          />,
        );

      // The Receive pill should be rendered with the descriptor's tokenCode
      expect(getByTestId("swap-receive-pill")).toBeTruthy();
      // The 'Select a token' placeholder pill must NOT appear
      expect(queryByTestId("swap-receive-choose-pill")).toBeNull();
      // The descriptor's tokenCode must be visible to the user
      expect(queryAllByText("AQUA").length).toBeGreaterThan(0);
    });

    it("shows the 'Select a token' placeholder pill when no destination is selected", () => {
      setSwapStoreState({ destinationToken: null, sourceAmount: "0" });

      const { getByTestId, queryByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(getByTestId("swap-receive-choose-pill")).toBeTruthy();
      expect(queryByTestId("swap-receive-pill")).toBeNull();
    });

    it("fires SWAP_PICKER_OPENED side:to with source:dropdown when the Receive pill is tapped", () => {
      jest.spyOn(analytics, "track").mockClear();

      setSwapStoreState({
        sourceAmount: "1",
        destinationToken: {
          id: "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          tokenCode: "AQUA",
          issuer: "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: true,
        },
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      fireEvent.press(getByTestId("swap-receive-pill"));

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_PICKER_OPENED,
        { side: "to", trigger: "dropdown", source: "home" },
      );
    });
  });

  describe("Swap-direction toggle (Figma 11310-94387)", () => {
    // mockBalances uses id: "XLM" for native and a specific issuer for USDC;
    // re-use those exact values so balanceItems.find resolves correctly.
    const HELD_USDC = mockBalances.find((b) => b.id?.startsWith("USDC:"))!;

    it("renders the toggle and Sell pill alongside Receive pill in the card layout", () => {
      setSwapStoreState({
        sourceTokenId: "XLM",
        sourceTokenSymbol: "XLM",
        sourceAmount: "1",
        destinationToken: {
          id: HELD_USDC.id,
          tokenCode: "USDC",
          issuer: HELD_USDC.id.split(":")[1],
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: false,
        },
      });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(getByTestId("swap-sell-card")).toBeTruthy();
      expect(getByTestId("swap-receive-card")).toBeTruthy();
      expect(getByTestId("swap-sell-pill")).toBeTruthy();
      expect(getByTestId("swap-receive-pill")).toBeTruthy();
      expect(getByTestId("swap-direction-toggle")).toBeTruthy();
    });

    it("tapping the Sell pill navigates to the source picker", () => {
      setSwapStoreState({
        sourceTokenId: "XLM",
        sourceTokenSymbol: "XLM",
      });
      const navigation = makeNavigation();
      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={navigation} route={makeRoute()} />,
      );
      fireEvent.press(getByTestId("swap-sell-pill"));
      expect(navigation.navigate).toHaveBeenCalled();
    });

    it("swap-direction toggle ENABLED when destination is XLM (regression: descriptor.id 'native' vs balance.id 'XLM')", () => {
      // Pre-fix, descriptorFromBalance/descriptorFromSearchRecord emitted
      // id: "native" for XLM. Production balance.id for XLM is "XLM"
      // (services/backend.ts:298 converts native→XLM). The lookup
      // balanceItems.find(b => b.id === descriptor.id) returned undefined
      // → destinationBalance undefined → canSwapDirection false → toggle
      // stayed disabled and the Receive balance line was hidden.
      const setSourceTokenSpy = jest.fn();
      const setDestinationTokenSpy = jest.fn();
      setSwapStoreState({
        // Source: held classic token (USDC). Destination: XLM (held native).
        sourceTokenId:
          "USDC:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
        sourceTokenSymbol: "USDC",
        destinationToken: {
          id: "XLM",
          tokenCode: "XLM",
          issuer: undefined,
          decimals: 7,
          tokenType: "native",
          requiresTrustline: false,
        },
        setSourceToken: setSourceTokenSpy,
        setDestinationToken: setDestinationTokenSpy,
      } as Partial<SwapStoreState>);

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      setSourceTokenSpy.mockClear();
      setDestinationTokenSpy.mockClear();

      fireEvent.press(getByTestId("swap-direction-toggle"));

      // Toggle should fire both setters since XLM is held.
      expect(setSourceTokenSpy).toHaveBeenCalledWith("XLM", "XLM");
      expect(setDestinationTokenSpy).toHaveBeenCalledTimes(1);
    });

    it("swap-direction toggle resets sell to 'Select' when destination is non-held", () => {
      // AQUA is not in mockBalances → destinationBalance is undefined. The
      // new contract: the held source still moves DOWN to the receive slot,
      // and the sell slot resets to the empty "Select" state (no balance to
      // sell from the non-held token).
      const setSourceTokenSpy = jest.fn();
      const setDestinationTokenSpy = jest.fn();
      setSwapStoreState({
        sourceTokenId: "XLM",
        sourceTokenSymbol: "XLM",
        destinationToken: {
          id: "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          tokenCode: "AQUA",
          issuer: "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: true,
        },
        setSourceToken: setSourceTokenSpy,
        setDestinationToken: setDestinationTokenSpy,
      } as Partial<SwapStoreState>);

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      setSourceTokenSpy.mockClear();
      setDestinationTokenSpy.mockClear();

      fireEvent.press(getByTestId("swap-direction-toggle"));

      // Sell slot cleared (Select state).
      expect(setSourceTokenSpy).toHaveBeenCalledWith("", "");
      // Receive slot gets the descriptor of the held source (XLM).
      expect(setDestinationTokenSpy).toHaveBeenCalledTimes(1);
      const [descriptor] = setDestinationTokenSpy.mock.calls[0];
      expect(descriptor).toEqual(
        expect.objectContaining({ tokenCode: "XLM", requiresTrustline: false }),
      );
    });
  });

  describe("Analytics events", () => {
    beforeEach(() => {
      jest.spyOn(analytics, "track").mockClear();
    });

    it("fires SWAP_PICKER_OPENED side:to with source:cta when the 'Select a token' CTA is pressed", async () => {
      setSwapStoreState({ destinationToken: null, sourceAmount: "0" });

      const navigation = makeNavigation();
      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={navigation} route={makeRoute()} />,
      );

      // handleMainButtonPress is async (awaits waitForKeyboardDismiss)
      // — flush microtasks before asserting on the analytics fire.
      await act(async () => {
        fireEvent.press(getByTestId("swap-continue-button"));
        await Promise.resolve();
      });

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_PICKER_OPENED,
        { side: "to", trigger: "cta", source: "home" },
      );
    });

    it("fires SWAP_PICKER_OPENED side:to with source:dropdown when the Receive dropdown is tapped", () => {
      // destinationToken is null so the "Select a token" placeholder pill is rendered
      setSwapStoreState({ destinationToken: null, sourceAmount: "0" });

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      fireEvent.press(getByTestId("swap-receive-choose-pill"));

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_PICKER_OPENED,
        { side: "to", trigger: "dropdown", source: "home" },
      );
    });

    it("fires SWAP_PICKER_OPENED side:from with source:dropdown when the Sell pill is tapped", () => {
      // Held source (XLM) → "swap-sell-pill" is rendered; press routes
      // through navigateToSelectSourceTokenScreen which is the only call
      // site for the source-side picker event.
      setSwapStoreState({
        sourceTokenId: "XLM",
        sourceTokenSymbol: "XLM",
      } as Partial<SwapStoreState>);

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      fireEvent.press(getByTestId("swap-sell-pill"));

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_PICKER_OPENED,
        { side: "from", trigger: "dropdown", source: "home" },
      );
      // Negative assertion: the source picker MUST tag side:from, never side:to.
      expect(analytics.track).not.toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_PICKER_OPENED,
        { side: "to", trigger: "dropdown", source: "home" },
      );
    });

    it("fires SWAP_DIRECTION_TOGGLED with previous source/destination codes + issuers when the toggle is pressed", () => {
      setSwapStoreState({
        sourceTokenId: "XLM",
        sourceTokenSymbol: "XLM",
        destinationToken: {
          id: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
          tokenCode: "USDC",
          issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: false,
        },
      } as Partial<SwapStoreState>);

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      fireEvent.press(getByTestId("swap-direction-toggle"));

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_DIRECTION_TOGGLED,
        expect.objectContaining({
          previousSourceTokenCode: "XLM",
          previousSourceTokenIssuer: "",
          previousDestinationTokenCode: "USDC",
          previousDestinationTokenIssuer:
            "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        }),
      );
    });

    it("tags SWAP_DIRECTION_TOGGLED with the swap's entry source", () => {
      setSwapStoreState({
        entrySource: "token_details",
        sourceTokenId: "XLM",
        sourceTokenSymbol: "XLM",
        destinationToken: {
          id: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
          tokenCode: "USDC",
          issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: false,
        },
      } as Partial<SwapStoreState>);
      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      fireEvent.press(getByTestId("swap-direction-toggle"));

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_DIRECTION_TOGGLED,
        expect.objectContaining({ source: "token_details" }),
      );
    });

    it("fires SWAP_DIRECTION_TOGGLED with a real source issuer when the source is a held classic asset (exercises descriptorFromBalance lookup)", () => {
      // Held USDC source — exercises the descriptorFromBalance(sourceBalance)
      // ?? "" branch with a non-empty issuer string. The two sibling tests
      // both pin previousSourceTokenIssuer: "" (XLM / cleared), so without
      // this case a regression that flattens the issuer to "" goes unnoticed.
      const HELD_USDC_ID =
        "USDC:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH";
      setSwapStoreState({
        sourceTokenId: HELD_USDC_ID,
        sourceTokenSymbol: "USDC",
        destinationToken: {
          id: "XLM",
          tokenCode: "XLM",
          decimals: 7,
          tokenType: "native",
          requiresTrustline: false,
        },
      } as Partial<SwapStoreState>);

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      fireEvent.press(getByTestId("swap-direction-toggle"));

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_DIRECTION_TOGGLED,
        expect.objectContaining({
          previousSourceTokenCode: "USDC",
          previousSourceTokenIssuer:
            "GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
          previousDestinationTokenCode: "XLM",
          previousDestinationTokenIssuer: "",
        }),
      );
    });

    it("fires SWAP_DIRECTION_TOGGLED capturing non-held destination from the store descriptor (regression: AQUA is absent from balanceItems)", () => {
      // Non-held destination (AQUA absent from mockBalances) + cleared
      // source. The destination payload must come from the store descriptor
      // — destinationBalance is undefined for non-held tokens.
      setSwapStoreState({
        sourceTokenId: "",
        sourceTokenSymbol: "",
        destinationToken: {
          id: "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          tokenCode: "AQUA",
          issuer: "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          decimals: 7,
          tokenType: "credit_alphanum4",
          requiresTrustline: true,
        },
      } as Partial<SwapStoreState>);

      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      fireEvent.press(getByTestId("swap-direction-toggle"));

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_DIRECTION_TOGGLED,
        expect.objectContaining({
          previousSourceTokenCode: "",
          previousSourceTokenIssuer: "",
          previousDestinationTokenCode: "AQUA",
          previousDestinationTokenIssuer:
            "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
        }),
      );
    });

    it("fires SWAP_TRENDING_TOKEN_TAPPED with tokenCode and position when a trending row is tapped", () => {
      const trendingFixture = [
        {
          tokenCode: "AQUA",
          domain: "aqua.network",
          hasTrustline: false,
          iconUrl: undefined,
          issuer: "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
          isNative: false,
        },
        {
          tokenCode: "yXLM",
          domain: "ultrastellar.com",
          hasTrustline: true,
          iconUrl: undefined,
          issuer: "GARDNV3Q7YGT4AKSDF25LT32YSCCW4EV22Y2TV3I2PU2MMXJTEDL5T55",
          isNative: false,
        },
      ];
      mockUseSwapTokenLookup.mockReturnValue({
        yourTokens: [],
        popularTokens: [],
        trendingTokens: trendingFixture,
        searchResults: [],
        stellarExpertDown: false,
        status: "idle",
        isTrendingLoading: false,
        searchTerm: "",
        handleSearch: jest.fn(),
        resetSearch: jest.fn(),
      });

      const { getByText } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      act(() => {
        fireEvent.press(getByText("AQUA"));
      });

      expect(analytics.track).toHaveBeenCalledWith(
        AnalyticsEvent.SWAP_TRENDING_TOKEN_TAPPED,
        expect.objectContaining({
          tokenCode: "AQUA",
          position: 0,
          tokenIssuer: expect.any(String),
        }),
      );
    });
  });

  describe("settings change rebuild", () => {
    const fireSettingsChange = (
      getAllByType: (type: unknown) => { props: Record<string, unknown> }[],
    ) => {
      const settingsSheet = getAllByType(BottomSheet).find(
        (sheet) =>
          (sheet.props.customContent as { props?: Record<string, unknown> })
            ?.props?.onSettingsChange,
      );
      const { onSettingsChange } = (
        settingsSheet?.props.customContent as {
          props: { onSettingsChange: () => void };
        }
      ).props;
      return act(async () => {
        onSettingsChange();
        await Promise.resolve();
      });
    };

    it("rebuilds when the quote matches the current inputs", async () => {
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
      });
      const { UNSAFE_getAllByType } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      await fireSettingsChange(UNSAFE_getAllByType as never);

      expect(mockSetupSwapTransaction).toHaveBeenCalled();
    });

    it("skips the rebuild while the matching quote is still pending", async () => {
      setSwapStoreState({
        sourceAmount: "1",
        pathResult: { destinationAmount: "2", quoteKey: "older-key" },
      });
      const { UNSAFE_getAllByType } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      await fireSettingsChange(UNSAFE_getAllByType as never);

      expect(mockSetupSwapTransaction).not.toHaveBeenCalled();
    });
  });

  describe("See details", () => {
    const findDetailsSheet = () =>
      // eslint-disable-next-line no-underscore-dangle
      globalThis.__mockSheetRefs.find(
        (sheet) => sheet.customContent?.type === SwapDetailsBottomSheet,
      );

    const USDC_ID =
      "USDC:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH";
    const FTT_ID =
      "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH";
    const feeRoute = (resourceFee?: string) => ({
      source: resourceFee ? "lifi" : "classic",
      fromAmount: "1",
      toAmount: "2",
      paths: [
        {
          share: "1",
          hops: [{ venue: "stellar-dex", from: USDC_ID, to: FTT_ID }],
        },
      ],
      fees: [],
      ...(resourceFee ? { resourceFee } : {}),
    });
    const renderWithRoute = (
      route: ReturnType<typeof feeRoute>,
      quoteKey = "quote-key",
    ) => {
      setSwapStoreState({
        pathResult: { destinationAmount: "2", quoteKey, route },
        swapQuotes: { routes: [route], unavailable: [] },
      } as Partial<SwapStoreState>);
      const rendered = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );
      const detailsSheet = rendered
        .UNSAFE_getAllByType(BottomSheet)
        .find(
          (sheet) => sheet.props.customContent?.type === SwapDetailsBottomSheet,
        );
      return {
        ...rendered,
        detailsProps: detailsSheet?.props.customContent
          .props as SwapDetailsBottomSheetProps,
      };
    };

    // swapFee is mocked as "100" and XLM at $0.50.
    it("shows the inclusion fee plus a LI.FI route's resource fee", () => {
      const { getByTestId, detailsProps } = renderWithRoute(
        feeRoute("0.0858459"),
      );

      expect(detailsProps.networkFee).toBe("100.0858459 XLM");
      expect(detailsProps.showSorobanFeeNote).toBe(true);
      expect(getByTestId("swap-see-details")).toHaveTextContent(
        /^\$50\.04 network fee/,
      );
    });

    it("shows the inclusion fee alone on a classic route", () => {
      const { getByTestId, detailsProps } = renderWithRoute(feeRoute());

      expect(detailsProps.networkFee).toBe("100.00 XLM");
      expect(detailsProps.showSorobanFeeNote).toBe(false);
      expect(getByTestId("swap-see-details")).toHaveTextContent(
        /^\$50\.00 network fee/,
      );
    });

    it("ignores a stale quote's resource fee", () => {
      const { queryByTestId, detailsProps } = renderWithRoute(
        feeRoute("0.0858459"),
        "older-key",
      );

      expect(queryByTestId("swap-see-details")).toBeNull();
      expect(detailsProps.networkFee).toBe("100.00 XLM");
      expect(detailsProps.showSorobanFeeNote).toBe(false);
    });

    describe("Max on an XLM source", () => {
      // XLM: 1000.5 total, 1 minimum balance; swapFee 100.
      const pressMax = (
        route: ReturnType<typeof feeRoute>,
        quoteKey = "quote-key",
      ) => {
        setSwapStoreState({
          sourceTokenId: "XLM",
          sourceTokenSymbol: "XLM",
          pathResult: { destinationAmount: "2", quoteKey, route },
          swapQuotes: { routes: [route], unavailable: [] },
        } as Partial<SwapStoreState>);
        const { getByTestId } = renderWithProviders(
          <SwapAmountScreen
            navigation={makeNavigation()}
            route={makeRoute()}
          />,
        );
        act(() => {
          fireEvent.press(getByTestId("percentage-100"));
        });
      };

      it("holds back the inclusion fee plus a current LI.FI quote's resource fee", () => {
        pressMax(feeRoute("0.0858459"));

        expect(mockSetSourceAmount).toHaveBeenLastCalledWith("899.4141541");
      });

      it("holds back the inclusion fee alone on a classic route", () => {
        pressMax(feeRoute());

        expect(mockSetSourceAmount).toHaveBeenLastCalledWith("899.5000000");
      });

      it("ignores a stale quote's resource fee", () => {
        pressMax(feeRoute("0.0858459"), "older-key");

        expect(mockSetSourceAmount).toHaveBeenLastCalledWith("899.5000000");
      });

      // Max changes the amount, so the quote it lands on is a new one: size
      // it with the pair's last resource fee so the first tap sticks.
      const pressMaxWithoutQuote = (pairKey: string) => {
        setSwapStoreState({
          sourceTokenId: "XLM",
          sourceTokenSymbol: "XLM",
          pathResult: null,
          swapQuotes: null,
          lastResourceFee: { pairKey, fee: "0.0858459" },
        } as Partial<SwapStoreState>);
        const { getByTestId } = renderWithProviders(
          <SwapAmountScreen
            navigation={makeNavigation()}
            route={makeRoute()}
          />,
        );
        act(() => {
          fireEvent.press(getByTestId("percentage-100"));
        });
      };

      it("holds back the pair's last quoted resource fee when no quote is current", () => {
        pressMaxWithoutQuote("pair-key");

        expect(mockSetSourceAmount).toHaveBeenLastCalledWith("899.4141541");
      });

      it("ignores another pair's last resource fee", () => {
        pressMaxWithoutQuote("other-pair");

        expect(mockSetSourceAmount).toHaveBeenLastCalledWith("899.5000000");
      });

      describe("when the pair's first quote lands after Max", () => {
        const renderWithoutQuote = (sourceAmount = "1") => {
          setSwapStoreState({
            sourceTokenId: "XLM",
            sourceTokenSymbol: "XLM",
            sourceAmount,
            pathResult: null,
            swapQuotes: null,
            lastResourceFee: null,
          } as Partial<SwapStoreState>);
          return renderWithProviders(
            <SwapAmountScreen
              navigation={makeNavigation()}
              route={makeRoute()}
            />,
          );
        };
        const quoteLands = (
          rerender: (ui: React.ReactElement) => void,
          sourceAmount: string,
          resourceFee: string,
        ) => {
          const route = feeRoute(resourceFee);
          setSwapStoreState({
            sourceTokenId: "XLM",
            sourceTokenSymbol: "XLM",
            sourceAmount,
            pathResult: {
              destinationAmount: "2",
              quoteKey: "quote-key",
              route,
            },
            swapQuotes: { routes: [route], unavailable: [] },
          } as Partial<SwapStoreState>);
          act(() => {
            rerender(
              <SwapAmountScreen
                navigation={makeNavigation()}
                route={makeRoute()}
              />,
            );
          });
        };

        it("re-applies Max to leave the quote's resource fee", () => {
          jest.spyOn(analytics, "track").mockClear();
          const { getByTestId, rerender } = renderWithoutQuote();
          act(() => {
            fireEvent.press(getByTestId("percentage-100"));
          });
          expect(mockSetSourceAmount).toHaveBeenLastCalledWith("899.5000000");

          quoteLands(rerender, "899.5000000", "0.0858459");

          expect(mockSetSourceAmount).toHaveBeenLastCalledWith("899.4141541");
          // The re-apply isn't a tap.
          expect(
            (analytics.track as jest.Mock).mock.calls.filter(
              ([event]) => event === AnalyticsEvent.SEND_PAYMENT_SET_MAX,
            ),
          ).toHaveLength(1);
        });

        it("leaves an amount typed after Max", () => {
          const { getByTestId, rerender } = renderWithoutQuote();
          act(() => {
            fireEvent.press(getByTestId("percentage-100"));
          });
          quoteLands(rerender, "50", "0.0858459");

          expect(mockSetSourceAmount).not.toHaveBeenCalledWith("899.4141541");
        });

        it("re-applies once per tap", () => {
          const { getByTestId, rerender } = renderWithoutQuote();
          act(() => {
            fireEvent.press(getByTestId("percentage-100"));
          });
          quoteLands(rerender, "899.5000000", "0.0858459");
          quoteLands(rerender, "899.4141541", "0.1");

          expect(mockSetSourceAmount).toHaveBeenLastCalledWith("899.4141541");
        });

        it("leaves an amount the user typed", () => {
          const { rerender } = renderWithoutQuote("899.5000000");
          mockSetSourceAmount.mockClear();

          quoteLands(rerender, "899.5000000", "0.0858459");

          expect(mockSetSourceAmount).not.toHaveBeenCalledWith("899.4141541");
        });
      });
    });

    it("hides the fee line until there is a quote", () => {
      setSwapStoreState({ pathResult: null });
      const { queryByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(queryByTestId("swap-see-details")).toBeNull();
    });

    it("shows nothing from a quote for earlier inputs", () => {
      // eslint-disable-next-line no-underscore-dangle
      globalThis.__mockSheetRefs = [];
      setSwapStoreState({
        pathResult: {
          destinationAmount: "2",
          quoteKey: "older-key",
          conversionRate: "2",
        },
        swapQuotes: {
          routes: [
            {
              source: "classic",
              fromAmount: "1",
              toAmount: "2",
              paths: [
                {
                  share: "1",
                  hops: [
                    {
                      venue: "stellar-dex",
                      from: "USDC:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
                      to: "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
                    },
                  ],
                },
              ],
              fees: [],
            },
          ],
          unavailable: [],
        },
      } as Partial<SwapStoreState>);
      const { queryByTestId, UNSAFE_getAllByType } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(queryByTestId("swap-see-details")).toBeNull();
      // The latest render's props, after the rate hook's effect has run.
      const detailsSheet = UNSAFE_getAllByType(BottomSheet).find(
        (sheet) => sheet.props.customContent?.type === SwapDetailsBottomSheet,
      );
      const { routeView, rate } = detailsSheet?.props.customContent
        .props as SwapDetailsBottomSheetProps;
      expect(routeView).toBeNull();
      expect(rate).toBe("");
    });

    it("opens Details with the quote's route", async () => {
      // eslint-disable-next-line no-underscore-dangle
      globalThis.__mockSheetRefs = [];
      setSwapStoreState({
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
        swapQuotes: {
          routes: [
            {
              source: "lifi",
              fromAmount: "1",
              toAmount: "2",
              paths: [
                {
                  share: "1",
                  hops: [
                    {
                      venue: "Aquarius",
                      from: "USDC:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
                      to: "FTT:GBDQOFC6SKCNBHPLZ7NXQ6MCKFIYUUFVOWYGNWQCXC2F4AYZ27EUWYWH",
                      pool: "p1",
                    },
                  ],
                },
              ],
              fees: [],
            },
          ],
          unavailable: [],
        },
      } as Partial<SwapStoreState>);
      const { getByTestId } = renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(getByTestId("swap-see-details")).toHaveTextContent(
        /network fee.*See details/,
      );
      await act(async () => {
        fireEvent.press(getByTestId("swap-see-details"));
        await Promise.resolve();
      });

      const sheet = findDetailsSheet();
      expect(sheet?.present).toHaveBeenCalled();
      const { routeView } = sheet?.customContent
        ?.props as SwapDetailsBottomSheetProps;
      expect(routeView?.providers.map((p) => p.name)).toEqual(["Aquarius"]);
    });
  });

  describe("quote unavailable line", () => {
    const NO_ROUTE = "No quote available";
    const UNAVAILABLE = "Swaps are temporarily unavailable";
    // A failed quote for the current inputs (swapQuoteKey is mocked).
    const failed = (pathError: string) => ({
      pathError,
      pathErrorReason: (pathError === UNAVAILABLE
        ? "unavailable"
        : "noRoute") as "unavailable" | "noRoute",
      pathErrorQuoteKey: "quote-key",
    });
    const renderScreen = () =>
      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

    it("shows when no route was found", () => {
      setSwapStoreState({ ...failed(NO_ROUTE) });
      const { getByTestId } = renderScreen();

      expect(getByTestId("swap-quote-unavailable")).toHaveTextContent(
        "Quote unavailable",
      );
    });

    it("shows when the source is unavailable", () => {
      setSwapStoreState({ ...failed(UNAVAILABLE) });
      const { getByTestId } = renderScreen();

      expect(getByTestId("swap-quote-unavailable")).toBeTruthy();
    });

    it("shows by the stored reason, not the error text", () => {
      // The text was translated in another language before a switch.
      setSwapStoreState({
        ...failed(NO_ROUTE),
        pathError: "No se encontró una ruta",
      });
      const { getByTestId } = renderScreen();

      expect(getByTestId("swap-quote-unavailable")).toBeTruthy();
    });

    it("is hidden while quoting", () => {
      setSwapStoreState({ ...failed(NO_ROUTE), isLoadingPath: true });
      const { queryByTestId } = renderScreen();

      expect(queryByTestId("swap-quote-unavailable")).toBeNull();
    });

    it("is hidden when there is a quote", () => {
      setSwapStoreState({
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
      });
      const { queryByTestId } = renderScreen();

      expect(queryByTestId("swap-quote-unavailable")).toBeNull();
    });

    it("is hidden when no amount is entered", () => {
      setSwapStoreState({
        ...failed(NO_ROUTE),
        sourceAmount: "0",
        sourceAmountDisplay: "0",
      });
      const { queryByTestId } = renderScreen();

      expect(queryByTestId("swap-quote-unavailable")).toBeNull();
    });

    it("is hidden when no destination is chosen", () => {
      setSwapStoreState({ ...failed(NO_ROUTE), destinationToken: null });
      const { queryByTestId } = renderScreen();

      expect(queryByTestId("swap-quote-unavailable")).toBeNull();
    });

    it("is hidden for an unrelated quote failure", () => {
      setSwapStoreState({
        pathError: "Couldn't fetch swap path. Please try again.",
      });
      const { queryByTestId } = renderScreen();

      expect(queryByTestId("swap-quote-unavailable")).toBeNull();
    });

    it("opens the explanation sheet when tapped", async () => {
      // eslint-disable-next-line no-underscore-dangle
      globalThis.__mockSheetRefs = [];
      setSwapStoreState({ ...failed(NO_ROUTE) });
      const { getByTestId } = renderScreen();

      await act(async () => {
        fireEvent.press(getByTestId("swap-quote-unavailable"));
        await Promise.resolve();
      });

      // eslint-disable-next-line no-underscore-dangle
      const sheet = globalThis.__mockSheetRefs.find(
        (spy) =>
          (spy.customContent?.props as { title?: string } | undefined)
            ?.title === "Quote unavailable",
      );
      expect(sheet?.present).toHaveBeenCalledTimes(1);
      const { texts } = sheet?.customContent?.props as {
        texts: { value: string }[];
      };
      expect(texts[0].value).toBe(
        "We couldn't get a quote for this swap right now. Try a different amount or token pair, or try again later.",
      );
    });
    it("opens the explanation sheet only after the keyboard hides", async () => {
      // eslint-disable-next-line no-underscore-dangle
      globalThis.__mockSheetRefs = [];
      let hideKeyboard: () => void = () => {};
      const waitSpy = jest
        .spyOn(keyboardHelpers, "waitForKeyboardDismiss")
        .mockImplementation(
          () =>
            new Promise<void>((resolve) => {
              hideKeyboard = resolve;
            }),
        );
      setSwapStoreState({ ...failed(NO_ROUTE) });
      const { getByTestId } = renderScreen();

      await act(async () => {
        fireEvent.press(getByTestId("swap-quote-unavailable"));
        await Promise.resolve();
      });
      // eslint-disable-next-line no-underscore-dangle
      const sheet = globalThis.__mockSheetRefs.find(
        (spy) =>
          (spy.customContent?.props as { title?: string } | undefined)
            ?.title === "Quote unavailable",
      );
      expect(sheet?.present).not.toHaveBeenCalled();
      // Capped, so the sheet still opens if the hide event never comes.
      expect(waitSpy).toHaveBeenCalledWith(500);

      await act(async () => {
        hideKeyboard();
        await Promise.resolve();
      });
      expect(sheet?.present).toHaveBeenCalledTimes(1);
      waitSpy.mockRestore();
    });

    it("is hidden while the error is for earlier inputs", () => {
      setSwapStoreState({
        pathError: NO_ROUTE,
        pathErrorQuoteKey: "older-key",
      });
      const { queryByTestId } = renderScreen();

      expect(queryByTestId("swap-quote-unavailable")).toBeNull();
    });

    it("is hidden when the amount exceeds the balance", () => {
      setSwapStoreState({
        ...failed(NO_ROUTE),
        sourceAmount: "999999999",
        sourceAmountDisplay: "999999999",
      });
      const { queryByTestId } = renderScreen();

      expect(queryByTestId("swap-quote-unavailable")).toBeNull();
    });

    it("dismisses the sheet when a quote arrives", async () => {
      // eslint-disable-next-line no-underscore-dangle
      globalThis.__mockSheetRefs = [];
      setSwapStoreState(failed(NO_ROUTE));
      const { getByTestId, rerender } = renderScreen();
      await act(async () => {
        fireEvent.press(getByTestId("swap-quote-unavailable"));
        await Promise.resolve();
      });
      // eslint-disable-next-line no-underscore-dangle
      const sheet = globalThis.__mockSheetRefs.find(
        (spy) =>
          (spy.customContent?.props as { title?: string } | undefined)
            ?.title === "Quote unavailable",
      );

      setSwapStoreState({
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
      });
      rerender(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(sheet?.dismiss).toHaveBeenCalled();
    });
  });

  describe("quote pending", () => {
    // Shimmer hides itself from accessibility.
    const HIDDEN = { includeHiddenElements: true };
    const renderScreen = () =>
      renderWithProviders(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

    it("shimmers the receive amount and spins the CTA before the first quote request fires, then shows the quote", () => {
      // The debounce gap: an amount is entered, nothing requested or stored yet.
      setSwapStoreState({ sourceAmount: "1", destinationAmount: "0" });
      const { getByTestId, queryByTestId, rerender } = renderScreen();

      expect(getByTestId("amount-card-amount-loading", HIDDEN)).toBeTruthy();
      expect(getByTestId("swap-continue-button")).toHaveTextContent(
        "Review swap",
      );
      expect(getByTestId("button-loading-indicator")).toBeTruthy();

      setSwapStoreState({
        sourceAmount: "1",
        destinationAmount: "2",
        pathResult: { destinationAmount: "2", quoteKey: "quote-key" },
      });
      rerender(
        <SwapAmountScreen navigation={makeNavigation()} route={makeRoute()} />,
      );

      expect(queryByTestId("amount-card-amount-loading", HIDDEN)).toBeNull();
      expect(queryByTestId("button-loading-indicator")).toBeNull();
    });

    it("shimmers while the stored quote is for older inputs", () => {
      setSwapStoreState({
        pathResult: { destinationAmount: "2", quoteKey: "older-key" },
      });
      const { getByTestId } = renderScreen();

      expect(getByTestId("amount-card-amount-loading", HIDDEN)).toBeTruthy();
    });

    it("does not shimmer once the quote for these inputs failed", () => {
      setSwapStoreState({
        destinationAmount: "0",
        pathError: "No path found between these tokens",
        pathErrorQuoteKey: "quote-key",
      });
      const { queryByTestId } = renderScreen();

      expect(queryByTestId("amount-card-amount-loading", HIDDEN)).toBeNull();
      expect(queryByTestId("button-loading-indicator")).toBeNull();
    });

    it("does not shimmer when the amount exceeds the balance", () => {
      setSwapStoreState({
        sourceAmount: "999999999",
        sourceAmountDisplay: "999999999",
        destinationAmount: "0",
      });
      const { getByTestId, queryByTestId } = renderScreen();

      expect(getByTestId("swap-continue-button")).toHaveTextContent(
        "Insufficient balance",
      );
      expect(queryByTestId("amount-card-amount-loading", HIDDEN)).toBeNull();
    });

    it("does not shimmer with no amount entered", () => {
      setSwapStoreState({ sourceAmount: "0", destinationAmount: "0" });
      const { queryByTestId } = renderScreen();

      expect(queryByTestId("amount-card-amount-loading", HIDDEN)).toBeNull();
    });
  });
});
