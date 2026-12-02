import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { screen } from "@testing-library/react-native";
import AddTokenScreen from "components/screens/AddTokenScreen";
import {
  MANAGE_TOKENS_ROUTES,
  ManageTokensStackParamList,
} from "config/routes";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

jest.mock("@react-native-async-storage/async-storage");

const mockHandleSearch = jest.fn();
jest.mock("hooks/useTokenLookup", () => ({
  useTokenLookup: () => ({
    searchResults: [],
    verifiedTokens: [],
    unverifiedTokens: [],
    hasScanFailed: false,
    status: "idle" as const,
    handleSearch: mockHandleSearch,
    resetSearch: jest.fn(),
  }),
}));

jest.mock("hooks/useBalancesList", () => ({
  useBalancesList: () => ({
    balanceItems: [],
    hiddenBalanceItems: [],
    handleRefresh: jest.fn(),
  }),
}));

jest.mock("hooks/useManageToken", () => ({
  useManageToken: () => ({
    addToken: jest.fn(),
    removeToken: jest.fn(),
    isAddingToken: false,
    isRemovingToken: false,
  }),
}));

jest.mock("hooks/useRightHeader", () => ({
  useRightHeaderButton: jest.fn(),
}));

type Props = NativeStackScreenProps<
  ManageTokensStackParamList,
  typeof MANAGE_TOKENS_ROUTES.ADD_TOKEN_SCREEN
>;

const renderScreen = (params: Props["route"]["params"]) =>
  renderWithProviders(
    <AddTokenScreen
      {...({
        navigation: { navigate: jest.fn(), goBack: jest.fn() },
        route: {
          key: "add-token",
          name: MANAGE_TOKENS_ROUTES.ADD_TOKEN_SCREEN,
          params,
        },
      } as unknown as Props)}
    />,
  );

describe("AddTokenScreen initial search", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("starts empty and searches nothing without a term", () => {
    renderScreen(undefined);

    expect(screen.getByTestId("add-token-search-input").props.value).toBe("");
    expect(mockHandleSearch).not.toHaveBeenCalled();
  });

  it("fills the search and runs it once when opened with a term", () => {
    const { rerender } = renderScreen({ initialSearchTerm: "  USDe " });

    expect(screen.getByTestId("add-token-search-input").props.value).toBe(
      "USDe",
    );
    expect(mockHandleSearch).toHaveBeenCalledTimes(1);
    expect(mockHandleSearch).toHaveBeenCalledWith("USDe");

    rerender(
      <AddTokenScreen
        {...({
          navigation: { navigate: jest.fn(), goBack: jest.fn() },
          route: {
            key: "add-token",
            name: MANAGE_TOKENS_ROUTES.ADD_TOKEN_SCREEN,
            params: { initialSearchTerm: "  USDe " },
          },
        } as unknown as Props)}
      />,
    );

    expect(mockHandleSearch).toHaveBeenCalledTimes(1);
  });
});
