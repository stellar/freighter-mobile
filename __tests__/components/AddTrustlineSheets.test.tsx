import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { act, fireEvent, waitFor } from "@testing-library/react-native";
import { USDC_ISSUER, USDC_SAC } from "__tests__/support/positionFixtures";
import { AddTrustlineSheets } from "components/AddTrustlineSheets";
import { TrustlineInfoBottomSheet } from "components/screens/SwapScreen/components/TrustlineInfoBottomSheet";
import { NETWORKS } from "config/constants";
import { ActiveAccount } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { truncateAddress } from "helpers/stellar";
import { renderWithProviders } from "helpers/testUtils";
import { useManageToken } from "hooks/useManageToken";
import React from "react";
import { analytics } from "services/analytics";
import { scanToken } from "services/blockaid/api";
import { getNetworkFees } from "services/stellar";

// A sheet shows its content only while presented, as gorhom's modals do.
// Presenting reports index 0 and dismissing an open sheet reports -1 and
// then the dismissal, so the component's hand-off logic runs as it would.
// Each sheet's latest modal props are kept by the component its content
// renders.
const mockModalProps = new Map<unknown, { accessible?: boolean } | undefined>();
jest.mock("components/BottomSheet", () => {
  /* eslint-disable global-require, @typescript-eslint/no-var-requires */
  const ReactModule = require("react");
  const RNModule = require("react-native");
  /* eslint-enable global-require, @typescript-eslint/no-var-requires */

  const SheetStub = ({
    modalRef,
    customContent,
    bottomSheetModalProps,
  }: {
    modalRef: React.Ref<unknown>;
    customContent?: React.ReactNode;
    bottomSheetModalProps?: {
      accessible?: boolean;
      onChange?: (index: number) => void;
      onDismiss?: () => void;
    };
  }) => {
    mockModalProps.set(
      (customContent as React.ReactElement | undefined)?.type,
      bottomSheetModalProps,
    );
    const [isOpen, setIsOpen] = ReactModule.useState(false);
    const isOpenRef = ReactModule.useRef(false);
    const modalPropsRef = ReactModule.useRef(bottomSheetModalProps);
    modalPropsRef.current = bottomSheetModalProps;

    ReactModule.useImperativeHandle(
      modalRef,
      () => ({
        present: () => {
          isOpenRef.current = true;
          setIsOpen(true);
          modalPropsRef.current?.onChange?.(0);
        },
        dismiss: () => {
          if (!isOpenRef.current) {
            return;
          }
          isOpenRef.current = false;
          setIsOpen(false);
          modalPropsRef.current?.onChange?.(-1);
          modalPropsRef.current?.onDismiss?.();
        },
      }),
      [],
    );

    return isOpen
      ? ReactModule.createElement(RNModule.View, null, customContent)
      : null;
  };

  return { __esModule: true, default: SheetStub };
});

const mockAddToken = jest.fn();
jest.mock("hooks/useManageToken", () => ({
  useManageToken: jest.fn(() => ({
    addToken: mockAddToken,
    removeToken: jest.fn(),
    isAddingToken: false,
    isRemovingToken: false,
  })),
}));

jest.mock("services/analytics", () => ({
  analytics: {
    track: jest.fn(),
    trackAddTokenRejected: jest.fn(),
    trackInternalSignedTransactionRejected: jest.fn(),
  },
}));

jest.mock("services/blockaid/api", () => ({
  ...jest.requireActual("services/blockaid/api"),
  scanToken: jest.fn(),
}));

jest.mock("services/stellar", () => ({
  ...jest.requireActual("services/stellar"),
  getNetworkFees: jest.fn(),
}));

const mockScanToken = scanToken as jest.Mock;
const mockGetNetworkFees = getNetworkFees as jest.Mock;
const mockUseManageToken = useManageToken as jest.Mock;

const FEE_XLM = "0.00025";

const ACCOUNT: ActiveAccount = {
  publicKey: "GAZAJVMMEWVIQRP6RXQYTVAITE7SC2CBHALQTVW2N4DYBYPWZUH5VJGG",
  privateKey: "mock-private-key",
  accountName: "Account 1",
  id: "account-1",
  subentryCount: 0,
};

const tokenScan = (resultType: string, description = "") => ({
  result_type: resultType,
  features: description
    ? [{ description, feature_id: "KNOWN_SCAM", type: resultType }]
    : [],
});

/** The last props the add went through `useManageToken` with. */
const lastManageTokenProps = () =>
  mockUseManageToken.mock.calls[mockUseManageToken.mock.calls.length - 1][0];

const renderSheets = (network = NETWORKS.PUBLIC) => {
  const promptRef = React.createRef<BottomSheetModal>();
  const onAdded = jest.fn();
  const screen = renderWithProviders(
    <AddTrustlineSheets
      promptRef={promptRef}
      account={ACCOUNT}
      network={network}
      token={{ code: "USDC", issuer: USDC_ISSUER }}
      promptTitle="Add USDC to withdraw it"
      promptBody="You need to add USDC to your wallet before you can withdraw it. This requires a 0.5 XLM reserve."
      promptButton="Add USDC"
      onAdded={onAdded}
    />,
  );

  return { ...screen, promptRef, onAdded };
};

/** Lets pending promises settle: scans, fee reads, biometric checks. */
const flush = () => act(async () => {});

/** Opens the prompt and lets its scan and fee read land. */
const openPrompt = async (
  promptRef: React.RefObject<BottomSheetModal | null>,
) => {
  act(() => {
    promptRef.current?.present();
  });
  await flush();
};

/** Presses something whose handler finishes in a later microtask. */
const pressAndSettle = async (
  element: Parameters<typeof fireEvent.press>[0],
) => {
  fireEvent.press(element);
  await flush();
};

describe("AddTrustlineSheets", () => {
  const mockFetchAccountBalances = jest.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    jest.clearAllMocks();
    mockModalProps.clear();
    mockScanToken.mockResolvedValue(tokenScan("Benign"));
    mockGetNetworkFees.mockResolvedValue({ recommendedFee: FEE_XLM });
    useBalancesStore.setState({
      fetchAccountBalances: mockFetchAccountBalances,
    });
  });

  it("shows the prompt, scanning the token and reading the fee as it opens", async () => {
    const { promptRef, getByText, queryByText } = renderSheets();

    expect(queryByText("Add USDC to withdraw it")).toBeNull();

    await openPrompt(promptRef);

    expect(getByText("Add USDC to withdraw it")).toBeTruthy();
    expect(
      getByText(/You need to add USDC to your wallet before you can withdraw/),
    ).toBeTruthy();
    expect(getByText("What is a trustline?")).toBeTruthy();
    expect(getByText("Add USDC")).toBeTruthy();
    expect(mockScanToken).toHaveBeenCalledWith({
      tokenCode: "USDC",
      tokenIssuer: USDC_ISSUER,
      network: NETWORKS.PUBLIC,
    });
    expect(mockGetNetworkFees).toHaveBeenCalledTimes(1);
  });

  it("scans once per opening, again after the prompt closes", async () => {
    const { promptRef, getByTestId } = renderSheets();

    await openPrompt(promptRef);
    // Back from the trustline sheet, the prompt opens again under it.
    await openPrompt(promptRef);
    expect(mockScanToken).toHaveBeenCalledTimes(1);

    await pressAndSettle(getByTestId("add-token-prompt-close"));
    await openPrompt(promptRef);

    expect(mockScanToken).toHaveBeenCalledTimes(2);
    expect(mockGetNetworkFees).toHaveBeenCalledTimes(2);
  });

  it("explains trustlines from its link", async () => {
    const { promptRef, getByText } = renderSheets();
    await openPrompt(promptRef);

    await pressAndSettle(getByText("What is a trustline?"));

    expect(getByText("This will add a trustline to USDC")).toBeTruthy();
  });

  // gorhom makes a sheet one accessibility element unless it's told
  // otherwise, which hides its buttons from VoiceOver on iOS.
  it("lets VoiceOver reach the trustline sheet's buttons", async () => {
    const { promptRef, getByText } = renderSheets();
    await openPrompt(promptRef);

    await pressAndSettle(getByText("What is a trustline?"));

    expect(mockModalProps.get(TrustlineInfoBottomSheet)?.accessible).toBe(
      false,
    );
  });

  it("opens the add sheet with the token, the reserve, the account, the fee and the token's address", async () => {
    const { promptRef, getByText, getByTestId, queryByText } = renderSheets();
    await openPrompt(promptRef);

    await pressAndSettle(getByText("Add USDC"));

    expect(queryByText("Add USDC to withdraw it")).toBeNull();
    expect(getByText("Add token")).toBeTruthy();
    expect(getByText("Create trustline USDC")).toBeTruthy();
    expect(getByText("0.5 XLM is required as a reserve")).toBeTruthy();
    expect(getByText("Account")).toBeTruthy();
    expect(getByText("Account 1")).toBeTruthy();
    expect(getByText("Fee")).toBeTruthy();
    expect(getByTestId("add-trustline-fee")).toHaveTextContent("0.00025 XLM");
    expect(getByText("Token Address")).toBeTruthy();
    expect(getByTestId("add-trustline-token-address")).toHaveTextContent(
      truncateAddress(USDC_SAC),
    );
    expect(getByText("Cancel")).toBeTruthy();
    expect(getByText("Confirm")).toBeTruthy();
    expect(queryByText(/flagged as/)).toBeNull();
  });

  it("explains the reserve from the add sheet", async () => {
    const { promptRef, getByText } = renderSheets();
    await openPrompt(promptRef);
    await pressAndSettle(getByText("Add USDC"));

    await pressAndSettle(getByText("0.5 XLM is required as a reserve"));

    expect(getByText("This will add a trustline to USDC")).toBeTruthy();
  });

  it("adds the token with the fee it showed, then refreshes balances and reports it added", async () => {
    const { promptRef, getByText, onAdded } = renderSheets();
    await openPrompt(promptRef);
    await pressAndSettle(getByText("Add USDC"));

    await pressAndSettle(getByText("Confirm"));

    await waitFor(() => expect(mockAddToken).toHaveBeenCalledTimes(1));
    expect(lastManageTokenProps()).toMatchObject({
      account: ACCOUNT,
      network: NETWORKS.PUBLIC,
      token: { code: "USDC", issuer: USDC_ISSUER },
      fee: FEE_XLM,
    });
    expect(onAdded).not.toHaveBeenCalled();

    // The add confirms its success through useManageToken's callback.
    act(() => {
      lastManageTokenProps().onSuccess();
    });
    await flush();

    expect(mockFetchAccountBalances).toHaveBeenCalledWith({
      publicKey: ACCOUNT.publicKey,
      network: NETWORKS.PUBLIC,
    });
    expect(onAdded).toHaveBeenCalledTimes(1);
    expect(
      analytics.trackInternalSignedTransactionRejected,
    ).not.toHaveBeenCalled();
  });

  it("reports a rejection when the add is cancelled", async () => {
    const { promptRef, getByText, queryByText } = renderSheets();
    await openPrompt(promptRef);
    await pressAndSettle(getByText("Add USDC"));

    await pressAndSettle(getByText("Cancel"));

    expect(queryByText("Add token")).toBeNull();
    expect(analytics.trackAddTokenRejected).toHaveBeenCalledWith("USDC");
    expect(
      analytics.trackInternalSignedTransactionRejected,
    ).toHaveBeenCalledTimes(1);
    expect(mockAddToken).not.toHaveBeenCalled();
  });

  it("closes without a rejection when the prompt is left", async () => {
    const { promptRef, getByTestId, queryByText } = renderSheets();
    await openPrompt(promptRef);

    await pressAndSettle(getByTestId("add-token-prompt-close"));

    expect(queryByText("Add USDC to withdraw it")).toBeNull();
    expect(
      analytics.trackInternalSignedTransactionRejected,
    ).not.toHaveBeenCalled();
  });

  it("opens nothing when the prompt closes before its details land", async () => {
    let resolveScan: (scan: unknown) => void = () => {};
    mockScanToken.mockReturnValue(
      new Promise((resolve) => {
        resolveScan = resolve;
      }),
    );
    const { promptRef, getByText, getByTestId, queryByText } = renderSheets();
    await openPrompt(promptRef);

    await pressAndSettle(getByText("Add USDC"));
    await pressAndSettle(getByTestId("add-token-prompt-close"));
    resolveScan(tokenScan("Benign"));
    await flush();

    expect(queryByText("Add token")).toBeNull();
    expect(queryByText("Proceed with caution")).toBeNull();
  });

  describe("with a token Blockaid flags", () => {
    it("warns on the add sheet, approving only anyway", async () => {
      mockScanToken.mockResolvedValue(tokenScan("Malicious", "Known scam"));
      const { promptRef, getByText, queryByText } = renderSheets();
      await openPrompt(promptRef);

      await pressAndSettle(getByText("Add USDC"));

      expect(getByText("This token was flagged as malicious")).toBeTruthy();
      expect(queryByText("Confirm")).toBeNull();

      await pressAndSettle(getByText("Approve anyway"));

      await waitFor(() => expect(mockAddToken).toHaveBeenCalledTimes(1));
    });

    it("hands its banner to Blockaid's details, which can still approve", async () => {
      mockScanToken.mockResolvedValue(tokenScan("Malicious", "Known scam"));
      const { promptRef, getByText, getByTestId, queryByText } = renderSheets();
      await openPrompt(promptRef);
      await pressAndSettle(getByText("Add USDC"));

      await pressAndSettle(getByText("This token was flagged as malicious"));

      expect(queryByText("Add token")).toBeNull();
      expect(getByText("Do not proceed")).toBeTruthy();
      expect(getByText("Known scam")).toBeTruthy();
      expect(getByTestId("security-warning-proceed-button")).toHaveTextContent(
        "Approve anyway",
      );

      await pressAndSettle(getByTestId("security-warning-proceed-button"));

      expect(mockAddToken).toHaveBeenCalledTimes(1);
      expect(queryByText("Do not proceed")).toBeNull();
      expect(
        analytics.trackInternalSignedTransactionRejected,
      ).not.toHaveBeenCalled();
    });

    it("reports a rejection when Blockaid's details are left without approving", async () => {
      mockScanToken.mockResolvedValue(tokenScan("Warning", "Low liquidity"));
      const { promptRef, getByText, getByTestId } = renderSheets();
      await openPrompt(promptRef);
      await pressAndSettle(getByText("Add USDC"));
      expect(getByText("This token was flagged as suspicious")).toBeTruthy();
      await pressAndSettle(getByText("This token was flagged as suspicious"));

      await pressAndSettle(getByTestId("security-warning-cancel-button"));

      expect(mockAddToken).not.toHaveBeenCalled();
      expect(
        analytics.trackInternalSignedTransactionRejected,
      ).toHaveBeenCalledTimes(1);
    });
  });

  describe("when the scan fails on mainnet", () => {
    beforeEach(() => {
      mockScanToken.mockRejectedValue(new Error("Token scan failed"));
    });

    it("warns first that the token couldn't be scanned, then continues to the add sheet", async () => {
      const { promptRef, getByText, getByTestId, queryByText } = renderSheets(
        NETWORKS.PUBLIC,
      );
      await openPrompt(promptRef);

      await pressAndSettle(getByText("Add USDC"));

      expect(queryByText("Add token")).toBeNull();
      expect(getByText("Unable to scan token")).toBeTruthy();
      expect(getByTestId("security-warning-proceed-button")).toHaveTextContent(
        "Continue",
      );

      await pressAndSettle(getByTestId("security-warning-proceed-button"));

      expect(getByText("Add token")).toBeTruthy();
      expect(getByText("Proceed with caution")).toBeTruthy();
      expect(queryByText("Confirm")).toBeNull();
      expect(
        analytics.trackInternalSignedTransactionRejected,
      ).not.toHaveBeenCalled();

      await pressAndSettle(getByText("Continue"));

      await waitFor(() => expect(mockAddToken).toHaveBeenCalledTimes(1));
    });
  });

  describe("off mainnet", () => {
    it("adds without a Blockaid scan, as Add Token does", async () => {
      // Blockaid scans mainnet only: the real scan throws everywhere else.
      mockScanToken.mockRejectedValue(new Error("NETWORK_NOT_SUPPORTED"));
      const { promptRef, getByText, queryByText } = renderSheets(
        NETWORKS.TESTNET,
      );
      await openPrompt(promptRef);

      await pressAndSettle(getByText("Add USDC"));

      expect(mockScanToken).not.toHaveBeenCalled();
      expect(getByText("Add token")).toBeTruthy();
      expect(queryByText("Unable to scan token")).toBeNull();
      expect(queryByText("Proceed with caution")).toBeNull();
      expect(queryByText(/flagged as/)).toBeNull();

      await pressAndSettle(getByText("Confirm"));

      await waitFor(() => expect(mockAddToken).toHaveBeenCalledTimes(1));
      expect(lastManageTokenProps()).toMatchObject({
        network: NETWORKS.TESTNET,
        fee: FEE_XLM,
      });
    });
  });
});
