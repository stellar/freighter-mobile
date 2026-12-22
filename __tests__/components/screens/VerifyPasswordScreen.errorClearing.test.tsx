import { act, fireEvent } from "@testing-library/react-native";
import VerifyPasswordScreen from "components/screens/VerifyPasswordScreen";
import { LoginType } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

jest.mock("components/sds/BiometricToggleButton", () => ({
  BiometricToggleButton: () => null,
}));

jest.mock("components/sds/Avatar", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("ducks/auth", () => ({
  ...jest.requireActual("ducks/auth"),
  getActiveAccountPublicKey: jest.fn().mockResolvedValue("GABC"),
}));

const renderScreen = async () => {
  const screen = renderWithProviders(
    <VerifyPasswordScreen
      navigation={{ reset: jest.fn() } as never}
      route={
        { params: { kind: "existingPhrase", sourceId: "phrase-1" } } as never
      }
    />,
  );

  // Lets the active account's public key load inside act()
  await act(async () => {});

  return screen;
};

describe("VerifyPasswordScreen", () => {
  beforeEach(() => {
    useAuthenticationStore.setState({
      signInMethod: LoginType.PASSWORD,
      isCreatingAccount: false,
      error: null,
    });
  });

  it("clears a wrong password's error once the password is edited", async () => {
    const { getByTestId, queryByText } = await renderScreen();

    act(() => {
      useAuthenticationStore.setState({
        error: "Invalid password. Please try again.",
      });
    });
    expect(queryByText("Invalid password. Please try again.")).toBeTruthy();

    fireEvent.changeText(getByTestId("password-input"), "retyped");

    expect(queryByText("Invalid password. Please try again.")).toBeNull();
    expect(useAuthenticationStore.getState().error).toBeNull();
  });
});
