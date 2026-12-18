import { DappAuthEntryDetailsHeader } from "components/screens/WalletKit/DappAuthEntryDetailsBottomSheet";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const mockHeader = jest.fn();
jest.mock("components/BottomSheetHeader", () => ({
  PinnedBottomSheetHeader: (props: Record<string, unknown>) => {
    mockHeader(props);

    return null;
  },
}));

describe("DappAuthEntryDetailsHeader", () => {
  beforeEach(() => jest.clearAllMocks());

  it("keeps its title while state changes are off", () => {
    useRemoteConfigStore.setState({ sign_state_changes_enabled: false });

    renderWithProviders(<DappAuthEntryDetailsHeader onDismiss={jest.fn()} />);

    expect(mockHeader).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Authorization Entry Details",
        layout: "centered",
      }),
    );
  });

  it("has the title of the state changes design", () => {
    useRemoteConfigStore.setState({ sign_state_changes_enabled: true });

    renderWithProviders(<DappAuthEntryDetailsHeader onDismiss={jest.fn()} />);

    expect(mockHeader).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Authorization details",
        layout: "centered",
      }),
    );
  });
});
