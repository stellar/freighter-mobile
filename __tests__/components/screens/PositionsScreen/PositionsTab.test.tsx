import { fireEvent } from "@testing-library/react-native";
import {
  POOL_ID,
  catalogPool,
  earnOffer,
  earnOption,
  poolPosition,
  pricedUsdcBalance,
  supplyRow,
} from "__tests__/support/positionFixtures";
import {
  setEarnOptions,
  setLoadedPositions,
  setPoolsCatalog,
} from "__tests__/support/positionsStore";
import { PositionsTab } from "components/screens/PositionsScreen/components/PositionsTab";
import { NETWORKS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { usePositionsStore } from "ducks/positions";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

jest.mock("hooks/useGetActiveAccount", () => ({
  __esModule: true,
  default: () => ({ account: { publicKey: "GACCOUNT" } }),
}));

const props = () => ({
  canDeposit: true,
  onPoolPress: jest.fn(),
  onDepositPress: jest.fn(),
  onStartEarningPress: jest.fn(),
});

describe("PositionsTab", () => {
  beforeEach(() => {
    usePositionsStore.getState().reset();
    useAuthenticationStore.setState({ network: NETWORKS.PUBLIC });
    useBalancesStore.setState({ pricedBalances: {} });
  });

  it("spins until this account's positions have loaded", () => {
    const { getByTestId } = renderWithProviders(<PositionsTab {...props()} />);

    expect(getByTestId("positions-tab-spinner")).toBeTruthy();
  });

  it("never shows another account's positions while this one's load", () => {
    setLoadedPositions([poolPosition()], { publicKey: "GOTHER" });

    const { getByTestId, queryByTestId } = renderWithProviders(
      <PositionsTab {...props()} />,
    );

    expect(getByTestId("positions-tab-spinner")).toBeTruthy();
    expect(queryByTestId(`pool-card-${POOL_ID}`)).toBeNull();
  });

  it("says the positions couldn't load, never that there are none", () => {
    setLoadedPositions([], { hasLoaded: false });
    usePositionsStore.setState({ error: "Network Error" });

    const { getByText, queryByTestId } = renderWithProviders(
      <PositionsTab {...props()} />,
    );

    expect(getByText("Failed to fetch your positions.")).toBeTruthy();
    expect(queryByTestId("positions-empty-state")).toBeNull();
  });

  describe("with positions", () => {
    it("shows each pool's name, total, gain and net APY", () => {
      setLoadedPositions();

      const { getByTestId, getByText } = renderWithProviders(
        <PositionsTab {...props()} />,
      );

      expect(getByText(/Fixed v2.1 Pool/)).toBeTruthy();
      expect(getByTestId(`pool-card-value-${POOL_ID}`)).toHaveTextContent(
        "$800.12",
      );
      // $0.12 of interest on $500.00 of principal.
      expect(getByTestId(`pool-card-gain-${POOL_ID}`)).toHaveTextContent(
        "+0.02%",
      );
      expect(getByTestId(`pool-card-apy-${POOL_ID}`)).toHaveTextContent(
        "11.32% Net APY",
      );
    });

    it("reads an unknown gain and rate as --, never as zero", () => {
      setLoadedPositions([
        poolPosition({
          netApy: null,
          supply: [supplyRow({ interestEarnedUsd: null })],
        }),
      ]);

      const { getByTestId } = renderWithProviders(
        <PositionsTab {...props()} />,
      );

      expect(getByTestId(`pool-card-gain-${POOL_ID}`)).toHaveTextContent("--");
      expect(getByTestId(`pool-card-apy-${POOL_ID}`)).toHaveTextContent(
        "-- Net APY",
      );
    });

    it("marks a frozen pool's card", () => {
      setLoadedPositions();
      setPoolsCatalog([catalogPool({ status: "ADMIN_FROZEN" })]);

      const { getByTestId } = renderWithProviders(
        <PositionsTab {...props()} />,
      );

      expect(getByTestId(`pool-card-frozen-${POOL_ID}`)).toHaveTextContent(
        "Frozen",
      );
    });

    it("marks no card frozen while its pool takes deposits, or before its status is known", () => {
      setLoadedPositions();

      const { queryByTestId, rerender } = renderWithProviders(
        <PositionsTab {...props()} />,
      );
      expect(queryByTestId(`pool-card-frozen-${POOL_ID}`)).toBeNull();

      // Another network's catalog says nothing about this one's pool.
      setPoolsCatalog([catalogPool({ status: "FROZEN" })], NETWORKS.TESTNET);
      rerender(<PositionsTab {...props()} />);
      expect(queryByTestId(`pool-card-frozen-${POOL_ID}`)).toBeNull();

      setPoolsCatalog([catalogPool({ status: "ACTIVE" })]);
      rerender(<PositionsTab {...props()} />);
      expect(queryByTestId(`pool-card-frozen-${POOL_ID}`)).toBeNull();
    });

    it("opens a pool from its card", () => {
      setLoadedPositions();
      const tabProps = props();

      const { getByTestId } = renderWithProviders(
        <PositionsTab {...tabProps} />,
      );
      fireEvent.press(getByTestId(`pool-card-${POOL_ID}`));

      expect(tabProps.onPoolPress).toHaveBeenCalledWith(
        expect.objectContaining({ poolId: POOL_ID }),
      );
    });

    it("ends the list with Deposit where deposits are offered", () => {
      setLoadedPositions();
      const tabProps = props();

      const { getByTestId } = renderWithProviders(
        <PositionsTab {...tabProps} />,
      );
      fireEvent.press(getByTestId("positions-deposit-button"));

      expect(tabProps.onDepositPress).toHaveBeenCalled();
    });

    it("offers no Deposit while deposits are off", () => {
      setLoadedPositions();

      const { queryByTestId } = renderWithProviders(
        <PositionsTab {...props()} canDeposit={false} />,
      );

      expect(queryByTestId("positions-deposit-button")).toBeNull();
    });
  });

  describe("with nothing supplied", () => {
    it("projects a year of earnings on the tokens the wallet holds", () => {
      setLoadedPositions([]);
      setEarnOptions([earnOption({ pools: [earnOffer({ supplyApy: 0.1 })] })]);
      useBalancesStore.setState({
        pricedBalances: pricedUsdcBalance(500) as never,
      });

      const { getByTestId } = renderWithProviders(
        <PositionsTab {...props()} />,
      );

      // 500 USDC at 10% a year.
      expect(
        getByTestId("positions-empty-projection-figure"),
      ).toHaveTextContent("$50.00 /");
    });

    it("falls back to the best rate on offer when the wallet holds none of it", () => {
      setLoadedPositions([]);
      setEarnOptions([earnOption()]);

      const { getByTestId } = renderWithProviders(
        <PositionsTab {...props()} />,
      );

      expect(
        getByTestId("positions-empty-projection-figure"),
      ).toHaveTextContent("16.94% /");
    });

    it("leaves the projection out without the catalog", () => {
      setLoadedPositions([]);

      const { getByTestId, queryByTestId } = renderWithProviders(
        <PositionsTab {...props()} />,
      );

      expect(getByTestId("positions-empty-state")).toBeTruthy();
      expect(queryByTestId("positions-empty-projection")).toBeNull();
    });

    it("ignores another network's catalog", () => {
      setLoadedPositions([]);
      setEarnOptions(
        [earnOption({ pools: [earnOffer({ name: null, supplyApy: 0.1 })] })],
        NETWORKS.TESTNET,
      );

      const { queryByTestId } = renderWithProviders(
        <PositionsTab {...props()} />,
      );

      expect(queryByTestId("positions-empty-projection")).toBeNull();
    });

    it("starts Earn from the card where deposits are offered", () => {
      setLoadedPositions([]);
      const tabProps = props();

      const { getByTestId } = renderWithProviders(
        <PositionsTab {...tabProps} />,
      );
      fireEvent.press(getByTestId("positions-start-earning-button"));

      expect(tabProps.onStartEarningPress).toHaveBeenCalled();
    });

    it("keeps the card, without its button, while deposits are off", () => {
      setLoadedPositions([]);

      const { getByTestId, queryByTestId } = renderWithProviders(
        <PositionsTab {...props()} canDeposit={false} />,
      );

      expect(getByTestId("positions-empty-state")).toBeTruthy();
      expect(queryByTestId("positions-start-earning-button")).toBeNull();
    });
  });
});
