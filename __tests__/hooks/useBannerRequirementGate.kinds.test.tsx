import { act, fireEvent, screen } from "@testing-library/react-native";
import { NETWORKS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import {
  canResolveRequirement,
  isRequirementMet,
} from "helpers/bannerRequirements";
import { BannerAction } from "helpers/promoBanner";
import { renderWithProviders } from "helpers/testUtils";
import { useBannerRequirementGate } from "hooks/useBannerRequirementGate";
import React from "react";
import { Text, TouchableOpacity } from "react-native";

// The gate is run here with a kind that is not a trustline: rules the test
// sets, and a step with one button for each thing a step can report. It
// shows that the gate itself knows nothing about any one kind.

jest.mock("@react-native-async-storage/async-storage");

const mockPresent = jest.fn();
const mockDismiss = jest.fn();
let mockPromptProps: any;
jest.mock("components/BottomSheet", () => {
  const { useImperativeHandle } = jest.requireActual("react");

  const MockBottomSheet = (props: any) => {
    mockPromptProps = props;
    useImperativeHandle(props.modalRef, () => ({
      present: mockPresent,
      dismiss: mockDismiss,
    }));

    return props.customContent;
  };

  return { __esModule: true, default: MockBottomSheet };
});

jest.mock("helpers/bannerRequirements", () => ({
  isRequirementMet: jest.fn(),
  canResolveRequirement: jest.fn(),
  getRequirementIdentity: (requirement: { asset: string }) => requirement.asset,
}));

const mockGo = jest.fn();
const mockPrepare = jest.fn();
jest.mock("components/promoBanner/requirements", () => {
  const { forwardRef, useImperativeHandle } = jest.requireActual("react");
  const { Text: MockText, TouchableOpacity: MockTouchable } =
    jest.requireActual("react-native");

  const FakeResolver = forwardRef(
    ({ requirement, onApproved, onResolved, onCancelled }: any, ref: any) => {
      useImperativeHandle(ref, () => ({ prepare: mockPrepare }));

      return (
        <>
          <MockText testID="fake-step-requirement">
            {requirement ? requirement.type : "none"}
          </MockText>
          <MockTouchable testID="fake-step-approved" onPress={onApproved} />
          <MockTouchable testID="fake-step-resolved" onPress={onResolved} />
          <MockTouchable testID="fake-step-cancelled" onPress={onCancelled} />
        </>
      );
    },
  );
  const views = {
    PromptNote: () => <MockText>note-from-the-kind</MockText>,
    Resolver: FakeResolver,
  };

  return {
    REQUIREMENT_VIEWS: { trustline: views },
    getRequirementViews: () => views,
    getRequirementViewsOfType: () => views,
  };
});

jest.mock("hooks/useGetActiveAccount", () => ({
  __esModule: true,
  default: () => ({ account: { publicKey: "GABC", accountName: "Account 1" } }),
}));

const mockIsMet = isRequirementMet as jest.Mock;
const mockCanResolve = canResolveRequirement as jest.Mock;
const mockFetchAccountBalances = jest.fn(() => Promise.resolve());

const action: BannerAction = {
  type: "screen",
  screen: "receive",
  requires: {
    type: "trustline",
    asset: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    prompt: {
      title: "Before you go on",
      body: "One thing first.",
      button: "Do it",
    },
  },
};

// The same kind of action, for something else.
const otherAction: BannerAction = {
  type: "screen",
  screen: "receive",
  requires: {
    type: "trustline",
    asset: "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
    prompt: { title: "Another", body: "Another thing.", button: "Do it" },
  },
};

const run = jest.fn();
const runOther = jest.fn();

const Harness = () => {
  const { runWhenMet, sheets } = useBannerRequirementGate();

  return (
    <>
      <TouchableOpacity
        testID="go"
        onPress={() => runWhenMet(action, "banner", run)}
      >
        <Text>Go</Text>
      </TouchableOpacity>
      <TouchableOpacity
        testID="go-other"
        onPress={() => runWhenMet(otherAction, "banner", runOther)}
      />
      {sheets}
    </>
  );
};

const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

const confirmPrompt = async () => {
  fireEvent.press(screen.getByTestId("promo-banner-requirement-confirm"));
  await settle();
};

describe("useBannerRequirementGate, with any kind of requirement", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsMet.mockReturnValue(false);
    mockCanResolve.mockReturnValue(true);
    mockPrepare.mockResolvedValue({ leavesFlow: false, go: mockGo });
    useAuthenticationStore.setState({
      network: NETWORKS.TESTNET,
      account: { publicKey: "GABC" },
    } as never);
    useBalancesStore.setState({
      balances: {},
      isFunded: true,
      fetchedPublicKey: "GABC",
      fetchedNetwork: NETWORKS.TESTNET,
      fetchAccountBalances: mockFetchAccountBalances,
    } as never);
  });

  it("runs the action at once when the kind says it is met", () => {
    mockIsMet.mockReturnValue(true);
    renderWithProviders(<Harness />);

    fireEvent.press(screen.getByTestId("go"));

    expect(run).toHaveBeenCalledTimes(1);
    expect(mockPresent).not.toHaveBeenCalled();
  });

  it("drops the press when the kind's step cannot work for the account", () => {
    mockCanResolve.mockReturnValue(false);
    renderWithProviders(<Harness />);

    fireEvent.press(screen.getByTestId("go"));

    expect(run).not.toHaveBeenCalled();
    expect(mockPresent).not.toHaveBeenCalled();
  });

  it("shows the payload's prompt with the kind's note, and hands the kind its requirement", () => {
    renderWithProviders(<Harness />);
    expect(screen.getByTestId("fake-step-requirement").props.children).toBe(
      "none",
    );

    fireEvent.press(screen.getByTestId("go"));

    expect(mockPresent).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Before you go on")).toBeTruthy();
    expect(screen.getByText(/^One thing first\./)).toBeTruthy();
    expect(screen.getByText("note-from-the-kind")).toBeTruthy();
    expect(screen.getByTestId("fake-step-requirement").props.children).toBe(
      "trustline",
    );
    expect(run).not.toHaveBeenCalled();
  });

  it("closes the prompt and goes on once the kind's step is ready", async () => {
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));

    await confirmPrompt();

    expect(mockPrepare).toHaveBeenCalledTimes(1);
    expect(mockDismiss).toHaveBeenCalledTimes(1);
    expect(mockGo).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });

  it("runs the action after the step is confirmed and reports it resolved", async () => {
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));
    await confirmPrompt();

    fireEvent.press(screen.getByTestId("fake-step-approved"));
    fireEvent.press(screen.getByTestId("fake-step-resolved"));
    await settle();

    expect(mockFetchAccountBalances).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  describe("a press while the balances load after the step", () => {
    const resolveWithFetchOpen = async () => {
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
      fireEvent.press(screen.getByTestId("fake-step-approved"));
      fireEvent.press(screen.getByTestId("fake-step-resolved"));
      await settle();
      expect(run).not.toHaveBeenCalled();

      return async () => {
        await act(async () => {
          finishFetch();
          await Promise.resolve();
        });
      };
    };

    it("runs once when that press runs at once", async () => {
      const finishFetch = await resolveWithFetchOpen();

      // The step is remembered as resolved, so this press runs at once.
      fireEvent.press(screen.getByTestId("go"));
      expect(run).toHaveBeenCalledTimes(1);

      await finishFetch();
      // The earlier action does not follow it.
      expect(run).toHaveBeenCalledTimes(1);
    });

    it("drops the earlier action when that press starts a new request", async () => {
      const finishFetch = await resolveWithFetchOpen();

      // A press on another action, whose requirement is not met.
      fireEvent.press(screen.getByTestId("go-other"));
      expect(mockPresent).toHaveBeenCalledTimes(2);
      await finishFetch();

      expect(run).not.toHaveBeenCalled();
      expect(runOther).not.toHaveBeenCalled();
    });
  });

  it("runs nothing for a step that resolves without being confirmed", async () => {
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));
    await confirmPrompt();

    fireEvent.press(screen.getByTestId("fake-step-resolved"));
    await settle();

    expect(run).not.toHaveBeenCalled();
  });

  it("runs nothing when the step is cancelled", async () => {
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));
    await confirmPrompt();

    fireEvent.press(screen.getByTestId("fake-step-cancelled"));
    fireEvent.press(screen.getByTestId("fake-step-approved"));
    fireEvent.press(screen.getByTestId("fake-step-resolved"));
    await settle();

    expect(run).not.toHaveBeenCalled();
  });

  it("ends the request when the kind hands the user elsewhere", async () => {
    mockPrepare.mockResolvedValue({ leavesFlow: true, go: mockGo });
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));

    await confirmPrompt();
    fireEvent.press(screen.getByTestId("fake-step-approved"));
    fireEvent.press(screen.getByTestId("fake-step-resolved"));
    await settle();

    expect(mockGo).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });

  it("goes nowhere when the prompt is closed while the step is got ready", async () => {
    let finish: (move: unknown) => void = () => {};
    mockPrepare.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));
    fireEvent.press(screen.getByTestId("promo-banner-requirement-confirm"));

    act(() => mockPromptProps.bottomSheetModalProps.onDismiss());
    await act(async () => {
      finish({ leavesFlow: false, go: mockGo });
      await Promise.resolve();
    });

    expect(mockGo).not.toHaveBeenCalled();
  });

  it("keeps the prompt when the step cannot be got ready", async () => {
    mockPrepare.mockRejectedValue(new Error("down"));
    renderWithProviders(<Harness />);
    fireEvent.press(screen.getByTestId("go"));

    await confirmPrompt();

    expect(mockDismiss).not.toHaveBeenCalled();
    expect(mockGo).not.toHaveBeenCalled();
  });
});
