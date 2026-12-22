import { act } from "@testing-library/react-native";
import { DappSignAuthEntryBottomSheetContent } from "components/screens/WalletKit/DappSignAuthEntryBottomSheetContent";
import { DappSignTransactionBottomSheetContent } from "components/screens/WalletKit/DappSignTransactionBottomSheetContent";
import { TESTNET_NETWORK_DETAILS, NETWORKS } from "config/constants";
import { ActiveAccount } from "ducks/auth";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import {
  StellarRpcChains,
  StellarRpcMethods,
  WalletKitSessionRequest,
} from "ducks/walletKit";
import { renderWithProviders } from "helpers/testUtils";
import { useTransactionBalanceListItems } from "hooks/blockaid/useTransactionBalanceListItems";
import { useStateChangeGroups } from "hooks/useStateChangeGroups";
import React from "react";
import { SIMULATE_STATE_CHANGES_TIMEOUT_MS } from "services/simulateStateChanges/api";
import { StateChangesViewState } from "services/simulateStateChanges/types";

jest.mock("components/screens/WalletKit/useDappHeader", () => ({
  useDappHeader: () => ({
    dAppName: "Mock dApp",
    dAppFavicon: "",
    dAppDomain: "localhost",
  }),
}));
jest.mock("hooks/useStateChangeGroups", () => ({
  useStateChangeGroups: jest.fn(),
}));
jest.mock("hooks/blockaid/useTransactionBalanceListItems", () => ({
  useTransactionBalanceListItems: jest.fn(() => [
    { key: "blockaid", title: "Blockaid balance row" },
  ]),
}));

let mockButtonsProps: Record<string, unknown> | undefined;
jest.mock("components/screens/WalletKit/DappRequestButtons", () => ({
  DappRequestButtons: (props: Record<string, unknown>) => {
    mockButtonsProps = props;
    return null;
  },
}));

let mockSectionProps: Record<string, unknown> | undefined;
jest.mock("components/StateChanges/StateChangesSection", () => {
  const { View: MockView } = jest.requireActual("react-native");
  return {
    StateChangesRequestType: {
      TRANSACTION: "transaction",
      AUTH_ENTRY: "authEntry",
    },
    StateChangesSection: ({
      banners,
      ...rest
    }: {
      banners?: React.ReactNode;
      [key: string]: unknown;
    }) => {
      mockSectionProps = { ...rest, banners };
      return <MockView testID="state-changes-section">{banners}</MockView>;
    },
  };
});

let mockCallsSheetProps: Record<string, unknown> | undefined;
jest.mock("components/StateChanges/CallsNotPreviewed", () => {
  const { Text: MockText } = jest.requireActual("react-native");
  return {
    CallsNotPreviewedBanner: ({ count }: { count: number }) => (
      <MockText testID="calls-not-previewed-banner">{count}</MockText>
    ),
    CallsNotPreviewedSheet: (props: Record<string, unknown>) => {
      mockCallsSheetProps = props;
      return null;
    },
  };
});

jest.mock("components/screens/WalletKit/DappRequestBanners", () => {
  const { View: MockView } = jest.requireActual("react-native");
  return {
    DappRequestBanners: () => <MockView testID="request-banners" />,
  };
});
jest.mock("components/screens/SignTransactionDetails", () => ({
  __esModule: true,
  SignTransactionDetailsButton: () => null,
  SignTransactionDetailsSheet: () => null,
}));
jest.mock("components/screens/WalletKit/DappAuthEntryDetails", () => ({
  DappAuthEntryDetailsButton: ({ label }: { label?: string }) => {
    const { Text: MockText } = jest.requireActual("react-native");

    return (
      <MockText testID="auth-entry-details-button">
        {label ?? "default label"}
      </MockText>
    );
  },
  DappAuthEntryDetailsSheet: () => null,
}));
jest.mock("components/sds/Avatar", () => () => null);
jest.mock("hooks/useAppTranslation", () => ({
  __esModule: true,
  default: () => ({ t: (key: string) => key }),
}));

const mockUseStateChangeGroups = useStateChangeGroups as jest.Mock;
const mockUseBalanceListItems = useTransactionBalanceListItems as jest.Mock;

const ACCOUNT = {
  publicKey: "GDVEU3DD4KOFECV66VIHWEZOYX4ZKR3WV27L464SIIPOU2IUI3JCZA57",
  privateKey: "",
  accountName: "Account 1",
  id: "account-1",
  subentryCount: 0,
} as ActiveAccount;

const request = (method: StellarRpcMethods, params: Record<string, string>) =>
  ({
    id: 1,
    topic: "topic",
    params: { chainId: StellarRpcChains.TESTNET, request: { method, params } },
  }) as unknown as WalletKitSessionRequest;

const SCAN_RESULT = { simulation: {} } as never;
const GROUPS = [{ key: "group-0", rows: [] }];
const CALLS = [
  { key: "a", title: "transfer", rows: [] },
  { key: "b", title: "set_admin", rows: [] },
];

const enabled = (overrides: Record<string, unknown> = {}) => ({
  isEnabled: true,
  state: StateChangesViewState.CHANGES,
  isLoading: false,
  groups: GROUPS,
  callsNotPreviewed: [],
  ...overrides,
});
const disabled = {
  isEnabled: false,
  state: StateChangesViewState.UNAVAILABLE,
  isLoading: false,
  groups: [],
  callsNotPreviewed: [],
};

const renderTransaction = (
  overrides: Partial<
    React.ComponentProps<typeof DappSignTransactionBottomSheetContent>
  > = {},
) =>
  renderWithProviders(
    <DappSignTransactionBottomSheetContent
      requestEvent={request(StellarRpcMethods.SIGN_XDR, { xdr: "AAAA" })}
      account={ACCOUNT}
      networkDetails={TESTNET_NETWORK_DETAILS}
      onCancelRequest={jest.fn()}
      onConfirm={jest.fn()}
      isSigning={false}
      transactionScanResult={SCAN_RESULT}
      {...overrides}
    />,
  );

const renderAuthEntry = (
  overrides: Partial<
    React.ComponentProps<typeof DappSignAuthEntryBottomSheetContent>
  > = {},
) =>
  renderWithProviders(
    <DappSignAuthEntryBottomSheetContent
      requestEvent={request(StellarRpcMethods.SIGN_AUTH_ENTRY, {
        entryXdr: "BBBB",
      })}
      account={ACCOUNT}
      networkDetails={TESTNET_NETWORK_DETAILS}
      entryXdr="BBBB"
      onCancelRequest={jest.fn()}
      onConfirm={jest.fn()}
      isSigning={false}
      {...overrides}
    />,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockButtonsProps = undefined;
  mockSectionProps = undefined;
  mockCallsSheetProps = undefined;
  useRemoteConfigStore.setState({ isInitialized: true });
});

describe("the transaction sheet", () => {
  it("keeps the Blockaid balance list while the feature is off", () => {
    mockUseStateChangeGroups.mockReturnValue(disabled);

    const { getByText, queryByTestId, getByTestId } = renderTransaction();

    expect(getByText("Blockaid balance row")).toBeTruthy();
    expect(queryByTestId("state-changes-section")).toBeNull();
    expect(getByTestId("request-banners")).toBeTruthy();
    expect(getByText("wallet")).toBeTruthy();
    expect(mockUseBalanceListItems.mock.calls[0][0]).toBe(SCAN_RESULT);
    expect(mockButtonsProps?.isConfirmDisabled).toBe(false);
  });

  it("shows the state changes in place of the Blockaid list", () => {
    mockUseStateChangeGroups.mockReturnValue(enabled());

    const { queryByText, getByTestId, getByText, getAllByTestId } =
      renderTransaction();

    expect(mockUseStateChangeGroups).toHaveBeenCalledWith({
      transactionXdr: "AAAA",
      accountAddress: ACCOUNT.publicKey,
      network: NETWORKS.TESTNET,
    });
    expect(queryByText("Blockaid balance row")).toBeNull();
    // Blockaid's balance changes are no longer read.
    expect(mockUseBalanceListItems.mock.calls[0][0]).toBeUndefined();
    expect(mockSectionProps).toMatchObject({
      state: StateChangesViewState.CHANGES,
      groups: GROUPS,
      requestType: "transaction",
      network: NETWORKS.TESTNET,
    });
    // The warnings are shown once, above the section.
    expect(getAllByTestId("request-banners")).toHaveLength(1);
    expect(getByTestId("state-changes-section")).not.toContainElement(
      getByTestId("request-banners"),
    );
    expect(mockSectionProps?.banners).toBeUndefined();
    expect(getByText("stateChanges.account")).toBeTruthy();
    expect(queryByText("wallet")).toBeNull();
  });

  it.each([StateChangesViewState.MAY_FAIL, StateChangesViewState.UNAVAILABLE])(
    "moves the warnings into the section when the state is %s",
    (state) => {
      mockUseStateChangeGroups.mockReturnValue(enabled({ state, groups: [] }));

      const { getByTestId, getAllByTestId } = renderTransaction();

      expect(getAllByTestId("request-banners")).toHaveLength(1);
      expect(getByTestId("state-changes-section")).toContainElement(
        getByTestId("request-banners"),
      );
    },
  );

  it.each([StateChangesViewState.LOADING, StateChangesViewState.NO_ROWS])(
    "keeps the warnings above the section when the state is %s",
    (state) => {
      mockUseStateChangeGroups.mockReturnValue(enabled({ state, groups: [] }));

      const { getByTestId, getAllByTestId } = renderTransaction();

      expect(getAllByTestId("request-banners")).toHaveLength(1);
      expect(getByTestId("state-changes-section")).not.toContainElement(
        getByTestId("request-banners"),
      );
    },
  );

  it("keeps Confirm off only while the state changes load", () => {
    mockUseStateChangeGroups.mockReturnValue(
      enabled({ state: StateChangesViewState.LOADING, isLoading: true }),
    );
    renderTransaction();
    expect(mockButtonsProps?.isConfirmDisabled).toBe(true);

    mockUseStateChangeGroups.mockReturnValue(
      enabled({ state: StateChangesViewState.UNAVAILABLE }),
    );
    renderTransaction();
    expect(mockButtonsProps?.isConfirmDisabled).toBe(false);
  });

  it("reports whether the state changes are loading", () => {
    const onStateChangesLoadingChange = jest.fn();
    mockUseStateChangeGroups.mockReturnValue(
      enabled({ state: StateChangesViewState.LOADING, isLoading: true }),
    );
    const { rerender, unmount } = renderTransaction({
      onStateChangesLoadingChange,
    });
    expect(onStateChangesLoadingChange).toHaveBeenLastCalledWith(true);

    mockUseStateChangeGroups.mockReturnValue(enabled());
    rerender(
      <DappSignTransactionBottomSheetContent
        requestEvent={request(StellarRpcMethods.SIGN_XDR, { xdr: "AAAA" })}
        account={ACCOUNT}
        networkDetails={TESTNET_NETWORK_DETAILS}
        onCancelRequest={jest.fn()}
        onConfirm={jest.fn()}
        isSigning={false}
        transactionScanResult={SCAN_RESULT}
        onStateChangesLoadingChange={onStateChangesLoadingChange}
      />,
    );
    expect(onStateChangesLoadingChange).toHaveBeenLastCalledWith(false);

    unmount();
    expect(onStateChangesLoadingChange).toHaveBeenLastCalledWith(false);
  });

  describe("while the flags have not loaded", () => {
    beforeEach(() => {
      jest.useFakeTimers();
      useRemoteConfigStore.setState({ isInitialized: false });
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it("keeps Confirm off, whether or not the feature is on", () => {
      const onStateChangesLoadingChange = jest.fn();
      mockUseStateChangeGroups.mockReturnValue(disabled);

      renderTransaction({ onStateChangesLoadingChange });

      expect(mockButtonsProps?.isConfirmDisabled).toBe(true);
      expect(onStateChangesLoadingChange).toHaveBeenLastCalledWith(true);
    });

    it("turns Confirm on once they load", () => {
      mockUseStateChangeGroups.mockReturnValue(disabled);
      renderTransaction();

      act(() => useRemoteConfigStore.setState({ isInitialized: true }));

      expect(mockButtonsProps?.isConfirmDisabled).toBe(false);
    });

    it("stops waiting after the timeout, so signing is never held", () => {
      mockUseStateChangeGroups.mockReturnValue(disabled);
      renderTransaction();

      act(() => {
        jest.advanceTimersByTime(SIMULATE_STATE_CHANGES_TIMEOUT_MS);
      });

      expect(mockButtonsProps?.isConfirmDisabled).toBe(false);
    });
  });

  it("does not simulate a request that can't be displayed", () => {
    mockUseStateChangeGroups.mockReturnValue(enabled());

    renderTransaction({ isUndisplayable: true });

    expect(
      mockUseStateChangeGroups.mock.calls[0][0].transactionXdr,
    ).toBeUndefined();
  });

  it("has no calls warning when every call was previewed", () => {
    mockUseStateChangeGroups.mockReturnValue(enabled());

    const { queryByTestId, getByTestId } = renderTransaction();

    expect(queryByTestId("calls-not-previewed-banner")).toBeNull();
    expect(getByTestId("sign-transaction-title")).toHaveTextContent(
      "dappRequestBottomSheetContent.confirmTransaction",
    );
    expect(mockButtonsProps?.isConfirmDestructive).toBe(false);
    expect(mockCallsSheetProps).toBeUndefined();
  });

  it("warns about calls that were not previewed", () => {
    mockUseStateChangeGroups.mockReturnValue(
      enabled({ callsNotPreviewed: CALLS }),
    );

    const { getByTestId } = renderTransaction();

    expect(getByTestId("calls-not-previewed-banner")).toHaveTextContent("2");
    // The warning sits above the section, not in it.
    expect(getByTestId("state-changes-section")).not.toContainElement(
      getByTestId("calls-not-previewed-banner"),
    );
    expect(getByTestId("sign-transaction-title")).toHaveTextContent(
      "stateChanges.unexpectedAuthorization",
    );
    expect(mockButtonsProps?.isConfirmDestructive).toBe(true);
    expect(mockCallsSheetProps?.calls).toBe(CALLS);
  });

  it("still shows the memo row", () => {
    mockUseStateChangeGroups.mockReturnValue(enabled());

    const { getByText } = renderTransaction({ isMemoMissing: true });

    expect(getByText("transactionAmountScreen.details.memo")).toBeTruthy();
    expect(getByText("common.required")).toBeTruthy();
  });
});

describe("the auth entry sheet", () => {
  it("has no state changes section while the feature is off", () => {
    mockUseStateChangeGroups.mockReturnValue(disabled);

    const { queryByTestId, getByTestId } = renderAuthEntry();

    expect(queryByTestId("state-changes-section")).toBeNull();
    expect(getByTestId("request-banners")).toBeTruthy();
    expect(mockButtonsProps?.isConfirmDisabled).toBe(false);
    // The sheet keeps its raw entry, title and link.
    expect(getByTestId("auth-entry-xdr")).toBeTruthy();
    expect(getByTestId("sign-auth-entry-title")).toHaveTextContent(
      "dappRequestBottomSheetContent.signAuthEntry",
    );
    expect(getByTestId("auth-entry-details-button")).toHaveTextContent(
      "default label",
    );
  });

  it("simulates the entry and shows the section under the warnings", () => {
    mockUseStateChangeGroups.mockReturnValue(enabled());

    const { getByTestId, getAllByTestId, queryByTestId } = renderAuthEntry();

    expect(mockUseStateChangeGroups).toHaveBeenCalledWith({
      authEntryXdr: "BBBB",
      accountAddress: ACCOUNT.publicKey,
      network: NETWORKS.TESTNET,
    });
    expect(mockSectionProps).toMatchObject({
      groups: GROUPS,
      requestType: "authEntry",
    });
    expect(getAllByTestId("request-banners")).toHaveLength(1);
    expect(getByTestId("state-changes-section")).not.toContainElement(
      getByTestId("request-banners"),
    );
    // The rows stand in for the raw entry.
    expect(queryByTestId("auth-entry-xdr")).toBeNull();
    expect(getByTestId("sign-auth-entry-title")).toHaveTextContent(
      "stateChanges.confirmAuthorization",
    );
    expect(getByTestId("auth-entry-details-button")).toHaveTextContent(
      "stateChanges.authorizationDetails",
    );
  });

  it("moves the warnings into the section when the entry may fail", () => {
    mockUseStateChangeGroups.mockReturnValue(
      enabled({ state: StateChangesViewState.MAY_FAIL, groups: [] }),
    );

    const { getByTestId, getAllByTestId } = renderAuthEntry();

    expect(getAllByTestId("request-banners")).toHaveLength(1);
    expect(getByTestId("state-changes-section")).toContainElement(
      getByTestId("request-banners"),
    );
  });

  it("keeps Confirm off while the state changes load", () => {
    mockUseStateChangeGroups.mockReturnValue(
      enabled({ state: StateChangesViewState.LOADING, isLoading: true }),
    );

    renderAuthEntry();

    expect(mockButtonsProps?.isConfirmDisabled).toBe(true);
  });

  it("warns about calls that were not previewed", () => {
    mockUseStateChangeGroups.mockReturnValue(
      enabled({ callsNotPreviewed: CALLS }),
    );

    const { getByTestId } = renderAuthEntry();

    expect(getByTestId("calls-not-previewed-banner")).toHaveTextContent("2");
    expect(getByTestId("sign-auth-entry-title")).toHaveTextContent(
      "stateChanges.unexpectedAuthorization",
    );
    expect(mockButtonsProps?.isConfirmDestructive).toBe(true);
    expect(mockCallsSheetProps?.calls).toBe(CALLS);
  });

  it("keeps its title when every call was previewed", () => {
    mockUseStateChangeGroups.mockReturnValue(enabled());

    const { getByTestId, queryByTestId } = renderAuthEntry();

    expect(queryByTestId("calls-not-previewed-banner")).toBeNull();
    expect(getByTestId("sign-auth-entry-title")).toHaveTextContent(
      "stateChanges.confirmAuthorization",
    );
    expect(mockButtonsProps?.isConfirmDestructive).toBe(false);
  });

  it("reports that approving has to wait, like the transaction sheet", () => {
    const onStateChangesLoadingChange = jest.fn();
    mockUseStateChangeGroups.mockReturnValue(
      enabled({ state: StateChangesViewState.LOADING, isLoading: true }),
    );

    const { unmount } = renderAuthEntry({ onStateChangesLoadingChange });
    expect(onStateChangesLoadingChange).toHaveBeenLastCalledWith(true);

    unmount();
    expect(onStateChangesLoadingChange).toHaveBeenLastCalledWith(false);
  });
});
