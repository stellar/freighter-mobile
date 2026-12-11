import { fireEvent, screen } from "@testing-library/react-native";
import DeveloperBackendConfig from "components/screens/ChangeNetworkScreen/DeveloperBackendConfig";
import { setDevWithdrawLiquidityMode } from "config/devWithdrawLiquidity";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

jest.mock("config/devBackendConfig", () => ({
  DevBackendEnvironment: { PROD: "PROD", STG: "STG", DEV: "DEV" },
  getDevBackendV1Environment: jest.fn().mockResolvedValue("DEV"),
  getDevBackendV2Environment: jest.fn().mockResolvedValue("DEV"),
  setDevBackendV1Environment: jest.fn(),
  setDevBackendV2Environment: jest.fn(),
}));

jest.mock("config/devWithdrawLiquidity", () => ({
  DEV_WITHDRAW_LIQUIDITY_MODES: [
    "off",
    "limited",
    "zero",
    "drops_at_review",
    "refused_at_review",
  ],
  getDevWithdrawLiquidityMode: jest.fn().mockReturnValue("off"),
  setDevWithdrawLiquidityMode: jest.fn(),
}));

jest.mock("hooks/useAppTranslation", () => () => ({
  t: (key: string) => key,
}));

describe("DeveloperBackendConfig", () => {
  beforeEach(() => jest.clearAllMocks());

  it("shows the withdraw liquidity row with its five tabs", async () => {
    renderWithProviders(<DeveloperBackendConfig />);

    expect(
      await screen.findByText(
        "changeNetworkScreen.developerSettings.withdrawLiquidity",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "changeNetworkScreen.developerSettings.withdrawLiquidityHint",
      ),
    ).toBeTruthy();
    ["Off", "Limited", "Zero", "Drops", "Refused"].forEach((label) =>
      expect(screen.getByText(label)).toBeTruthy(),
    );
  });

  it("sets the mode when a tab is selected", async () => {
    renderWithProviders(<DeveloperBackendConfig />);

    fireEvent.press(await screen.findByText("Zero"));

    expect(setDevWithdrawLiquidityMode).toHaveBeenCalledWith("zero");
  });
});
