import { waitFor } from "@testing-library/react-native";
import TokenStatsSection from "components/screens/TokenDetailsScreen/components/PriceHistory/TokenStatsSection";
import { NETWORKS } from "config/constants";
import { TokenStats } from "config/types";
import {
  usePriceHistoryStore,
  resetInFlightRequests,
} from "ducks/priceHistory";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { formatPriceHistoryLabel } from "helpers/priceHistoryChart";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { fetchTokenStats } from "services/backend";

jest.mock("services/backend", () => ({
  fetchTokenPriceHistory: jest.fn(),
  fetchTokenStats: jest.fn(),
}));

jest.mock("config/logger", () => ({
  logger: {
    error: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  },
}));

const mockFetchStats = fetchTokenStats as jest.MockedFunction<
  typeof fetchTokenStats
>;

const renderSection = (
  props: Partial<React.ComponentProps<typeof TokenStatsSection>> = {},
) =>
  renderWithProviders(
    <TokenStatsSection tokenId="native" network={NETWORKS.PUBLIC} {...props} />,
  );

describe("TokenStatsSection", () => {
  beforeEach(() => {
    resetInFlightRequests();
    jest.clearAllMocks();
    useRemoteConfigStore.setState({
      isInitialized: true,
      use_token_price_history: true,
    });
    usePriceHistoryStore.setState({
      historyByNetwork: {},
      statsByNetwork: {},
      historyStatusByKey: {},
    });
  });

  it("renders only the rows present in the payload", async () => {
    mockFetchStats.mockResolvedValue({
      token: "native",
      supplyOnStellar: "105443902087.3472865",
      holders: 9926520,
    } as TokenStats);

    const { getByText } = renderSection();

    await waitFor(() => {
      expect(getByText("Token Stats")).toBeTruthy();
    });
    expect(getByText("Supply on Stellar")).toBeTruthy();
    expect(getByText("105,443,902,087")).toBeTruthy();
    expect(getByText("Holders")).toBeTruthy();
    expect(getByText("9,926,520")).toBeTruthy();
  });

  it("omits absent fields instead of rendering empty rows", async () => {
    mockFetchStats.mockResolvedValue({
      token: "native",
      holders: 42,
    } as TokenStats);

    const { getByText, queryByText } = renderSection();

    await waitFor(() => {
      expect(getByText("Holders")).toBeTruthy();
    });
    expect(queryByText("Supply on Stellar")).toBeNull();
  });

  it("hides the whole section when no rows are returned", async () => {
    mockFetchStats.mockResolvedValue({ token: "native" } as TokenStats);

    const { queryByText } = renderSection();

    await waitFor(() => {
      expect(mockFetchStats).toHaveBeenCalled();
    });
    expect(queryByText("Token Stats")).toBeNull();
  });

  it("hides the section (and never fetches) off mainnet", () => {
    const { queryByText } = renderSection({ network: NETWORKS.TESTNET });

    expect(queryByText("Token Stats")).toBeNull();
    expect(mockFetchStats).not.toHaveBeenCalled();
  });

  it("hides the section (and never fetches) when the kill switch is off", () => {
    useRemoteConfigStore.setState({
      isInitialized: true,
      use_token_price_history: false,
    });

    const { queryByText } = renderSection();

    expect(queryByText("Token Stats")).toBeNull();
    expect(mockFetchStats).not.toHaveBeenCalled();
  });

  it("hides the section on a failed fetch rather than an empty card", async () => {
    mockFetchStats.mockRejectedValue(new Error("boom"));

    const { queryByText } = renderSection();

    await waitFor(() => {
      expect(mockFetchStats).toHaveBeenCalled();
    });
    expect(queryByText("Token Stats")).toBeNull();
  });

  describe("expanded rows", () => {
    it("renders every row in order for the global scope, with the footnote", async () => {
      mockFetchStats.mockResolvedValue({
        token: "native",
        marketCapScope: "global",
        marketCap: 5189304046,
        fullyDilutedValuation: 11503600000,
        dailyVolume: 45173.09,
        weeklyVolume: 6927272.62,
        allTimeHigh: 0.2564546,
        allTimeLow: 0.115036,
        supplyOnStellar: "105443902087.3472865",
        holders: 9926520,
      } as TokenStats);

      const { getByText, getByTestId, toJSON } = renderSection();

      await waitFor(() => {
        expect(getByText("Market cap")).toBeTruthy();
      });
      expect(getByText("$5.19B")).toBeTruthy();
      expect(getByText("Fully diluted value")).toBeTruthy();
      expect(getByText("$11.50B")).toBeTruthy();
      expect(getByText("24h volume")).toBeTruthy();
      expect(getByText("$45.17K")).toBeTruthy();
      expect(getByText("7d volume")).toBeTruthy();
      expect(getByText("$6.93M")).toBeTruthy();
      expect(getByText(formatPriceHistoryLabel("0.2564546"))).toBeTruthy();
      expect(getByText(formatPriceHistoryLabel("0.115036"))).toBeTruthy();

      const tree = JSON.stringify(toJSON());
      const order = [
        "Market cap",
        "Fully diluted value",
        "24h volume",
        "7d volume",
        "All-time high",
        "All-time low",
        "Supply on Stellar",
        "Holders",
      ].map((label) => tree.indexOf(`"${label}"`));
      expect(order.every((i) => i >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);

      expect(getByTestId("token-stats-ath-note")).toHaveTextContent(
        "All-time high and low use daily volume-weighted prices.",
      );
    });

    it("labels the stellar scope as on Stellar", async () => {
      mockFetchStats.mockResolvedValue({
        token: "USDC",
        marketCapScope: "stellar",
        marketCap: 332414995,
      } as TokenStats);

      const { getByText } = renderSection();

      await waitFor(() => {
        expect(getByText("Market cap on Stellar")).toBeTruthy();
      });
      expect(getByText("$332.41M")).toBeTruthy();
    });

    it("treats an unknown scope as on Stellar", async () => {
      mockFetchStats.mockResolvedValue({
        token: "USDC",
        marketCapScope: "chain",
        marketCap: 1,
      } as TokenStats);

      const { getByText } = renderSection();

      await waitFor(() => {
        expect(getByText("Market cap on Stellar")).toBeTruthy();
      });
    });

    it("treats a missing scope as on Stellar", async () => {
      mockFetchStats.mockResolvedValue({
        token: "USDC",
        fullyDilutedValuation: 50,
      } as TokenStats);

      const { getByText } = renderSection();

      await waitFor(() => {
        expect(getByText("Fully diluted value on Stellar")).toBeTruthy();
      });
    });

    it("renders a zero volume and no footnote without ATH/ATL", async () => {
      mockFetchStats.mockResolvedValue({
        token: "USDC",
        dailyVolume: 0,
      } as TokenStats);

      const { getByText, queryByTestId } = renderSection();

      await waitFor(() => {
        expect(getByText("24h volume")).toBeTruthy();
      });
      expect(getByText("$0.00")).toBeTruthy();
      expect(queryByTestId("token-stats-ath-note")).toBeNull();
    });

    it("omits an all-time price that formats to zero", async () => {
      mockFetchStats.mockResolvedValue({
        token: "native",
        allTimeHigh: 4e-9,
        allTimeLow: 4e-9,
        holders: 5,
      } as TokenStats);

      const { getByText, queryByText, queryByTestId } = renderSection();

      await waitFor(() => {
        expect(getByText("Holders")).toBeTruthy();
      });
      expect(queryByText("All-time high")).toBeNull();
      expect(queryByText("All-time low")).toBeNull();
      expect(queryByTestId("token-stats-ath-note")).toBeNull();
    });

    it("keeps the all-time high when only the low formats to zero", async () => {
      mockFetchStats.mockResolvedValue({
        token: "native",
        allTimeHigh: 0.25,
        allTimeLow: 4e-9,
      } as TokenStats);

      const { getByText, queryByText, getByTestId } = renderSection();

      await waitFor(() => {
        expect(getByText("All-time high")).toBeTruthy();
      });
      expect(queryByText("All-time low")).toBeNull();
      expect(getByTestId("token-stats-ath-note")).toBeTruthy();
    });

    it("renders only the two old rows and no footnote for an old payload", async () => {
      mockFetchStats.mockResolvedValue({
        token: "native",
        supplyOnStellar: "100",
        holders: 5,
      } as TokenStats);

      const { getByText, queryByText, queryByTestId } = renderSection();

      await waitFor(() => {
        expect(getByText("Holders")).toBeTruthy();
      });
      expect(getByText("Supply on Stellar")).toBeTruthy();
      expect(queryByText("Market cap")).toBeNull();
      expect(queryByText("24h volume")).toBeNull();
      expect(queryByTestId("token-stats-ath-note")).toBeNull();
    });
  });
});
