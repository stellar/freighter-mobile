import { screen } from "@testing-library/react-native";
import {
  HomeErrorTab,
  HomeTabErrorPanel,
} from "components/screens/HomeScreen/HomeTabErrorPanel";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import * as RN from "react-native";
import { StyleSheet } from "react-native";
import { ReactTestInstance } from "react-test-renderer";

/** The file an image shows: Jest stands each asset in with its path. */
const fileOf = (node: ReactTestInstance) =>
  (node.props.source as { testUri: string }).testUri;

const COPY: Record<HomeErrorTab, { title: string; body: string }> = {
  tokens: {
    title: "Unable to load tokens",
    body: "Your tokens will update automatically once available.",
  },
  positions: {
    title: "Unable to load positions",
    body: "Your positions will update automatically once available.",
  },
  collectibles: {
    title: "Unable to load collectibles",
    body: "Your collectibles will update automatically once available.",
  },
};

// The sample is hidden from accessibility on purpose, which Testing Library's
// queries skip by default.
const sampleOf = (tab: HomeErrorTab) =>
  screen.getByTestId(`home-tab-error-${tab}-sample`, { hidden: true });

const TABS: HomeErrorTab[] = ["tokens", "positions", "collectibles"];

describe("HomeTabErrorPanel", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(TABS)("says why the %s tab is empty", (tab) => {
    renderWithProviders(<HomeTabErrorPanel tab={tab} />);

    expect(screen.getByTestId(`home-tab-error-${tab}`)).toBeTruthy();
    expect(screen.getByText(COPY[tab].title)).toBeTruthy();
    expect(
      screen.getByTestId(`home-tab-error-${tab}-notice-body`),
    ).toHaveTextContent(COPY[tab].body);
  });

  it.each(TABS)("shows the %s sample for each scheme", (tab) => {
    jest.spyOn(RN, "useColorScheme").mockReturnValue("light");
    const { unmount } = renderWithProviders(<HomeTabErrorPanel tab={tab} />);
    expect(fileOf(sampleOf(tab))).toMatch(
      new RegExp(`home-tab-error-${tab}-light\\.png$`),
    );
    unmount();

    jest.spyOn(RN, "useColorScheme").mockReturnValue("dark");
    renderWithProviders(<HomeTabErrorPanel tab={tab} />);
    expect(fileOf(sampleOf(tab))).toMatch(
      new RegExp(`home-tab-error-${tab}-dark\\.png$`),
    );
  });

  it("hides the sample from accessibility", () => {
    renderWithProviders(<HomeTabErrorPanel tab="tokens" />);

    const sample = sampleOf("tokens");
    expect(sample.props.accessibilityElementsHidden).toBe(true);
    expect(sample.props.importantForAccessibility).toBe("no-hide-descendants");
  });

  it("sizes the sample at its natural aspect ratio, 16pt wider than the content", () => {
    renderWithProviders(<HomeTabErrorPanel tab="tokens" />);

    const style = StyleSheet.flatten(sampleOf("tokens").props.style);
    expect(style).toMatchObject({
      aspectRatio: 370 / 173,
      marginHorizontal: -8,
      marginVertical: -8,
    });
  });

  it("shows a disabled entry button when given a label", () => {
    renderWithProviders(
      <HomeTabErrorPanel tab="tokens" entryLabel="Add token" />,
    );

    const entry = screen.getByTestId("home-tab-error-tokens-entry");
    expect(entry).toHaveTextContent("Add token");
    expect(entry.props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: true }),
    );
  });

  it("shows no entry button without a label", () => {
    renderWithProviders(<HomeTabErrorPanel tab="positions" />);

    expect(screen.queryByTestId("home-tab-error-positions-entry")).toBeNull();
  });

  it("is a notice, not a button", () => {
    renderWithProviders(<HomeTabErrorPanel tab="collectibles" />);

    expect(screen.queryByRole("button")).toBeNull();
  });
});
