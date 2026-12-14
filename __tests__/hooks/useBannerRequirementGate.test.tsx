import { useNavigation } from "@react-navigation/native";
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { NETWORKS, TRUSTLINES_HELP_URL } from "config/constants";
import { MANAGE_TOKENS_ROUTES, ROOT_NAVIGATOR_ROUTES } from "config/routes";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useBlockaidTokenScansStore } from "ducks/blockaidTokenScans";
import { BannerAction } from "helpers/promoBanner";
import { renderWithProviders } from "helpers/testUtils";
import { useBannerRequirementGate } from "hooks/useBannerRequirementGate";
import React from "react";
import { Text, TouchableOpacity } from "react-native";

jest.mock("@react-native-async-storage/async-storage");

const mockPresent = jest.fn();
const mockDismiss = jest.fn();
// The props each sheet was last drawn with, in the order they are drawn:
// the prompt, then the Add token sheet.
let mockSheetProps: any[] = [];
// Draws a sheet's content in place and records which sheet opened.
jest.mock("components/BottomSheet", () => {
  const { useImperativeHandle, useRef } = jest.requireActual("react");

  const MockBottomSheet = (props: any) => {
    const { modalRef, customContent } = props;
    const slot = useRef(-1);
    if (slot.current === -1) {
      slot.current = mockSheetProps.length;
    }
    mockSheetProps[slot.current] = props;
    useImperativeHandle(modalRef, () => ({
      present: () => mockPresent(modalRef),
      dismiss: () => mockDismiss(modalRef),
    }));

    return customContent;
  };

  return { __esModule: true, default: MockBottomSheet };
});

jest.mock(
  "components/screens/AddTokenScreen/AddTokenBottomSheetContent",
  () => {
    const { Text: MockText, TouchableOpacity: MockTouchable } =
      jest.requireActual("react-native");

    return {
      __esModule: true,
      default: ({ token, onAddToken, onCancel }: any) => (
        <>
          <MockText testID="add-token-code">{token?.tokenCode}</MockText>
          <MockText testID="add-token-issuer">{token?.issuer}</MockText>
          <MockTouchable testID="add-token-confirm" onPress={onAddToken} />
          <MockTouchable testID="add-token-cancel" onPress={onCancel} />
        </>
      ),
    };
  },
);

const mockAddToken = jest.fn();
let mockOnSuccess: (() => void) | undefined;
let mockIsAddingToken = false;
jest.mock("hooks/useManageToken", () => ({
  useManageToken: ({ onSuccess }: { onSuccess?: () => void }) => {
    mockOnSuccess = onSuccess;

    return { addToken: mockAddToken, isAddingToken: mockIsAddingToken };
  },
}));

const mockOpenInAppBrowser = jest.fn(() => Promise.resolve());
jest.mock("hooks/useInAppBrowser", () => ({
  useInAppBrowser: () => ({ open: mockOpenInAppBrowser }),
}));

jest.mock("hooks/useGetActiveAccount", () => ({
  __esModule: true,
  default: () => ({ account: { publicKey: "GABC", accountName: "Account 1" } }),
}));

jest.mock("services/analytics", () => ({
  analytics: {
    trackAddTokenRejected: jest.fn(),
    trackInternalSignedTransactionRejected: jest.fn(),
  },
}));

const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC = `USDC:${ISSUER}`;
const action: BannerAction = {
  type: "screen",
  screen: "receive",
  requires: {
    type: "trustline",
    asset: USDC,
    prompt: {
      title: "Add USDC to receive it",
      body: "You need to add USDC before you can receive it.",
      button: "Add USDC",
    },
  },
};

const run = jest.fn();

const Harness = ({ gated = action }: { gated?: BannerAction }) => {
  const { runWhenMet, sheets } = useBannerRequirementGate();

  return (
    <>
      <TouchableOpacity
        testID="go"
        onPress={() => runWhenMet(gated, "usdc", run)}
      >
        <Text>Go</Text>
      </TouchableOpacity>
      {sheets}
    </>
  );
};

const mockFetchAccountBalances = jest.fn(() => Promise.resolve());

// The balances of the active account on the active network.
const setBalances = (ids: string[], snapshot: object = {}) =>
  useBalancesStore.setState({
    balances: Object.fromEntries(ids.map((id) => [id, {}])),
    isFunded: true,
    fetchedPublicKey: "GABC",
    fetchedNetwork: useAuthenticationStore.getState().network,
    fetchAccountBalances: mockFetchAccountBalances,
    ...snapshot,
  } as never);

const [PROMPT, ADD_TOKEN] = [0, 1];
const dismissSheet = (sheet: number) =>
  act(() => mockSheetProps[sheet].bottomSheetModalProps.onDismiss());

// The trustline went through: the hook is told, and loads the balances.
const reportAdded = () =>
  act(async () => {
    mockOnSuccess?.();
    await Promise.resolve();
  });

const mockScan = (resultType?: string) => {
  const scanBulkWithCache = jest.fn(() =>
    Promise.resolve({
      results: resultType
        ? { [`USDC-${ISSUER}`]: { result_type: resultType } }
        : {},
    }),
  );
  useBlockaidTokenScansStore.setState({ scanBulkWithCache } as never);

  return scanBulkWithCache;
};

// The prompt's button scans before it moves on, so the press is awaited.
const confirmPrompt = () =>
  act(async () => {
    fireEvent.press(screen.getByTestId("promo-banner-requirement-confirm"));
    await Promise.resolve();
  });

describe("useBannerRequirementGate", () => {
  const navigate = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockOnSuccess = undefined;
    mockIsAddingToken = false;
    mockSheetProps = [];
    (useNavigation as jest.Mock).mockReturnValue({ navigate });
    useAuthenticationStore.setState({
      network: NETWORKS.TESTNET,
      account: { publicKey: "GABC" },
    } as never);
    setBalances(["XLM"]);
  });

  it("runs the action at once when the account holds the asset", () => {
    setBalances(["XLM", USDC]);
    renderWithProviders(<Harness />);

    fireEvent.press(screen.getByTestId("go"));

    expect(run).toHaveBeenCalledTimes(1);
    expect(mockPresent).not.toHaveBeenCalled();
  });

  it("runs an action with no requirement at once", () => {
    renderWithProviders(
      <Harness gated={{ type: "screen", screen: "receive" }} />,
    );

    fireEvent.press(screen.getByTestId("go"));

    expect(run).toHaveBeenCalledTimes(1);
  });

  it("shows the payload's prompt and holds the action back", () => {
    renderWithProviders(<Harness />);

    fireEvent.press(screen.getByTestId("go"));

    expect(run).not.toHaveBeenCalled();
    expect(mockPresent).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Add USDC to receive it")).toBeTruthy();
    // The body goes on with the app's own line, so it is matched in part.
    expect(
      screen.getByText(/^You need to add USDC before you can receive it\./),
    ).toBeTruthy();
    expect(screen.getByText("Add USDC")).toBeTruthy();
  });

  it("ends the prompt with the app's own reserve line and help link", () => {
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));

    expect(
      screen.getByTestId("promo-banner-requirement-reserve"),
    ).toHaveTextContent("This requires a 0.5 XLM reserve.");
    const help = screen.getByTestId("promo-banner-requirement-help");
    expect(help).toHaveTextContent("What is a trustline?");

    // The link opens the docs. The prompt stays, and nothing else runs.
    fireEvent.press(help);
    expect(mockOpenInAppBrowser).toHaveBeenCalledWith(TRUSTLINES_HELP_URL);
    expect(mockDismiss).not.toHaveBeenCalled();
    expect(mockPresent).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });

  it("goes on to the wallet's Add token sheet for the named asset", async () => {
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));

    await confirmPrompt();

    expect(mockPresent).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("add-token-code").props.children).toBe("USDC");
    expect(screen.getByTestId("add-token-issuer").props.children).toBe(ISSUER);
    expect(run).not.toHaveBeenCalled();
  });

  it("runs the action only after the trustline is confirmed", async () => {
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));
    await confirmPrompt();

    fireEvent.press(screen.getByTestId("add-token-confirm"));
    expect(mockAddToken).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();

    await reportAdded();
    expect(run).toHaveBeenCalledTimes(1);

    // A second success report does not run it again.
    await reportAdded();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("loads the balances again before the action runs", async () => {
    let finishFetch = () => {};
    mockFetchAccountBalances.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishFetch = resolve;
        }),
    );
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));
    await confirmPrompt();
    fireEvent.press(screen.getByTestId("add-token-confirm"));

    await reportAdded();
    expect(mockFetchAccountBalances).toHaveBeenCalledWith({
      publicKey: "GABC",
      network: NETWORKS.TESTNET,
    });
    expect(run).not.toHaveBeenCalled();

    await act(async () => {
      finishFetch();
      await Promise.resolve();
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("still runs the action when the balances cannot be loaded", async () => {
    mockFetchAccountBalances.mockRejectedValueOnce(new Error("down"));
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));
    await confirmPrompt();
    fireEvent.press(screen.getByTestId("add-token-confirm"));

    await reportAdded();
    await act(async () => {
      await Promise.resolve();
    });

    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not ask again while the balances trail the new trustline", async () => {
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));
    await confirmPrompt();
    fireEvent.press(screen.getByTestId("add-token-confirm"));
    await reportAdded();
    expect(run).toHaveBeenCalledTimes(1);

    // The store still shows the balances from before the trustline.
    fireEvent.press(screen.getByTestId("go"));

    expect(run).toHaveBeenCalledTimes(2);
    expect(mockPresent).toHaveBeenCalledTimes(2);
  });

  it("runs nothing when the add fails", async () => {
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));
    await confirmPrompt();

    // The add sheet closes itself after a failed add, with no success.
    fireEvent.press(screen.getByTestId("add-token-confirm"));
    dismissSheet(ADD_TOKEN);

    expect(run).not.toHaveBeenCalled();
    expect(mockFetchAccountBalances).not.toHaveBeenCalled();
  });

  it("cancels the request when the prompt is closed", async () => {
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));

    dismissSheet(PROMPT);
    // A success that belongs to nothing runs nothing.
    await reportAdded();

    expect(run).not.toHaveBeenCalled();
  });

  it("cancels the request when the Add token sheet is swiped away", async () => {
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));
    await confirmPrompt();
    // The prompt closing to make way is not the user leaving.
    dismissSheet(PROMPT);

    act(() => mockSheetProps[ADD_TOKEN].bottomSheetModalProps.onChange(0));
    dismissSheet(ADD_TOKEN);
    await reportAdded();

    expect(run).not.toHaveBeenCalled();
  });

  it("keeps the Add token sheet open while its transaction is on its way", () => {
    renderWithProviders(<Harness />);
    expect(mockSheetProps[ADD_TOKEN].enablePanDownToClose).toBe(true);
    expect(mockSheetProps[ADD_TOKEN].shouldCloseOnPressBackdrop).toBe(true);

    mockIsAddingToken = true;
    screen.rerender(<Harness />);

    expect(mockSheetProps[ADD_TOKEN].enablePanDownToClose).toBe(false);
    expect(mockSheetProps[ADD_TOKEN].shouldCloseOnPressBackdrop).toBe(false);
  });

  it("runs only the request whose trustline was confirmed", async () => {
    const other = jest.fn();
    const Two = () => {
      const { runWhenMet, sheets } = useBannerRequirementGate();

      return (
        <>
          <TouchableOpacity
            testID="first"
            onPress={() => runWhenMet(action, "usdc", run)}
          />
          <TouchableOpacity
            testID="second"
            onPress={() => runWhenMet(action, "other", other)}
          />
          {sheets}
        </>
      );
    };
    renderWithProviders(<Two />);
    fireEvent.press(screen.getByTestId("first"));
    await confirmPrompt();
    fireEvent.press(screen.getByTestId("add-token-confirm"));

    // Another request starts before the first trustline reports back.
    fireEvent.press(screen.getByTestId("second"));
    await reportAdded();

    expect(run).not.toHaveBeenCalled();
    expect(other).not.toHaveBeenCalled();
  });

  describe("balances that cannot be trusted", () => {
    it("drops the press when they belong to another account", () => {
      setBalances(["XLM", USDC], { fetchedPublicKey: "GOTHER" });
      renderWithProviders(<Harness />);

      fireEvent.press(screen.getByTestId("go"));

      // Not run on the other account's trustline, and no prompt either.
      expect(run).not.toHaveBeenCalled();
      expect(mockPresent).not.toHaveBeenCalled();
    });

    it("drops the press before any have loaded", () => {
      setBalances([], { fetchedPublicKey: null, fetchedNetwork: null });
      renderWithProviders(<Harness />);

      fireEvent.press(screen.getByTestId("go"));

      expect(run).not.toHaveBeenCalled();
      expect(mockPresent).not.toHaveBeenCalled();
    });

    it("drops the press on an account that is not funded", () => {
      setBalances([], { isFunded: false });
      renderWithProviders(<Harness />);

      fireEvent.press(screen.getByTestId("go"));

      expect(run).not.toHaveBeenCalled();
      expect(mockPresent).not.toHaveBeenCalled();
    });
  });

  it("runs nothing when the user cancels the Add token sheet", async () => {
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));
    await confirmPrompt();

    fireEvent.press(screen.getByTestId("add-token-cancel"));

    expect(mockAddToken).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  describe("on Mainnet", () => {
    beforeEach(() => {
      useAuthenticationStore.setState({ network: NETWORKS.PUBLIC });
      setBalances(["XLM"]);
    });

    it("stops when the prompt is closed while the scan runs", async () => {
      let finishScan: (value: unknown) => void = () => {};
      useBlockaidTokenScansStore.setState({
        scanBulkWithCache: jest.fn(
          () =>
            new Promise((resolve) => {
              finishScan = resolve;
            }),
        ),
      } as never);
      renderWithProviders(<Harness />);
      fireEvent.press(screen.getByTestId("go"));
      await confirmPrompt();

      dismissSheet(PROMPT);
      await act(async () => {
        finishScan({
          results: { [`USDC-${ISSUER}`]: { result_type: "Benign" } },
        });
        await Promise.resolve();
      });

      // Neither the Add token sheet nor the Add token screen opens.
      expect(mockPresent).toHaveBeenCalledTimes(1);
      expect(navigate).not.toHaveBeenCalled();
    });

    it("opens the Add token sheet for an asset the scan clears", async () => {
      const scan = mockScan("Benign");
      renderWithProviders(<Harness />);
      fireEvent.press(screen.getByTestId("go"));

      await confirmPrompt();

      await waitFor(() => expect(mockPresent).toHaveBeenCalledTimes(2));
      expect(scan).toHaveBeenCalledWith({
        addressList: [`USDC-${ISSUER}`],
        network: NETWORKS.PUBLIC,
      });
      expect(navigate).not.toHaveBeenCalled();
    });

    it.each([
      ["flags as malicious", "Malicious"],
      ["flags with a warning", "Warning"],
      ["flags as spam", "Spam"],
      ["returns nothing for", undefined],
    ])(
      "sends an asset the scan %s to the Add token screen and drops the action",
      async (_name, resultType) => {
        mockScan(resultType);
        renderWithProviders(<Harness />);
        fireEvent.press(screen.getByTestId("go"));

        await confirmPrompt();

        await waitFor(() =>
          expect(navigate).toHaveBeenCalledWith(
            ROOT_NAVIGATOR_ROUTES.MANAGE_TOKENS_STACK,
            {
              screen: MANAGE_TOKENS_ROUTES.ADD_TOKEN_SCREEN,
              params: { initialSearchTerm: "USDC" },
            },
          ),
        );
        expect(mockPresent).toHaveBeenCalledTimes(1);
        await reportAdded();
        expect(run).not.toHaveBeenCalled();
      },
    );

    it("does not take a result with no verdict as cleared", async () => {
      // The scan answered for the asset, but said nothing about it.
      useBlockaidTokenScansStore.setState({
        scanBulkWithCache: jest.fn(() =>
          Promise.resolve({ results: { [`USDC-${ISSUER}`]: {} } }),
        ),
      } as never);
      renderWithProviders(<Harness />);
      fireEvent.press(screen.getByTestId("go"));

      await confirmPrompt();

      await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
      // The Add token sheet, which signs, did not open.
      expect(mockPresent).toHaveBeenCalledTimes(1);
    });

    it("treats a scan that fails as one that did not clear the asset", async () => {
      useBlockaidTokenScansStore.setState({
        scanBulkWithCache: jest.fn(() => Promise.reject(new Error("down"))),
      } as never);
      renderWithProviders(<Harness />);
      fireEvent.press(screen.getByTestId("go"));

      await confirmPrompt();

      await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
      expect(mockPresent).toHaveBeenCalledTimes(1);
    });
  });
});
