import { fireEvent } from "@testing-library/react-native";
import {
  OTHER_POOL_ID,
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
import { StyleSheet } from "react-native";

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

  describe("when the positions never loaded", () => {
    const failFirstLoad = () => {
      setLoadedPositions([], { hasLoaded: false });
      usePositionsStore.setState({ error: "Network Error" });
    };

    it("shows the positions panel, never the empty state", () => {
      failFirstLoad();

      const { getByTestId, getByText, queryByTestId, queryByText } =
        renderWithProviders(<PositionsTab {...props()} />);

      expect(getByTestId("home-tab-error-positions")).toBeTruthy();
      expect(getByText("Unable to load positions")).toBeTruthy();
      expect(queryByTestId("positions-empty-state")).toBeNull();
      expect(queryByText("Failed to fetch your positions.")).toBeNull();
    });

    it("offers a disabled Deposit when deposits are available", () => {
      failFirstLoad();

      const { getByTestId } = renderWithProviders(
        <PositionsTab {...props()} />,
      );

      expect(getByTestId("home-tab-error-positions-entry")).toBeDisabled();
      expect(getByTestId("home-tab-error-positions-entry")).toHaveTextContent(
        "Deposit",
      );
    });

    it("offers no Deposit when deposits aren't available", () => {
      failFirstLoad();

      const { queryByTestId } = renderWithProviders(
        <PositionsTab {...props()} canDeposit={false} />,
      );

      expect(queryByTestId("home-tab-error-positions-entry")).toBeNull();
    });
  });

  it("keeps the cards when a refresh fails after a good load", () => {
    // The store keeps `error: null` once something loaded (see the store).
    setLoadedPositions();

    const { getByTestId, queryByTestId } = renderWithProviders(
      <PositionsTab {...props()} />,
    );

    expect(getByTestId(`pool-card-${POOL_ID}`)).toBeTruthy();
    expect(queryByTestId("home-tab-error-positions")).toBeNull();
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
      // $0.12 of interest on $800.00 of principal.
      expect(getByTestId(`pool-card-gain-${POOL_ID}`)).toHaveTextContent(
        "+0.02%",
      );
      expect(getByTestId(`pool-card-apy-${POOL_ID}`)).toHaveTextContent(
        "11.32% Net APY",
      );
    });

    it("cuts a long pool name short, keeping Blend's name after it in view", () => {
      setLoadedPositions([
        poolPosition({ name: "A pool with a name far too long for its card" }),
      ]);

      const { getByTestId } = renderWithProviders(
        <PositionsTab {...props()} />,
      );

      const name = getByTestId(`pool-card-name-${POOL_ID}`);
      const provider = getByTestId(`pool-card-provider-${POOL_ID}`);
      // Only the name is cut: Blend's name sits outside it and never shrinks.
      expect(name.props.numberOfLines).toBe(1);
      expect(name).toHaveTextContent(
        "A pool with a name far too long for its card Pool",
      );
      expect(name).not.toHaveTextContent(/Blend/);
      expect(provider).toHaveTextContent("· Blend");
      expect(StyleSheet.flatten(provider.props.style)).toMatchObject({
        flexShrink: 0,
      });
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

    it("marks the restricted pool's card Restricted, in place of Frozen", () => {
      setLoadedPositions();
      setPoolsCatalog([catalogPool({ status: "FROZEN" })]);

      const { getByTestId, queryByTestId } = renderWithProviders(
        <PositionsTab {...props()} restrictedPoolId={POOL_ID} />,
      );

      expect(getByTestId(`pool-card-restricted-${POOL_ID}`)).toHaveTextContent(
        "Restricted",
      );
      expect(queryByTestId(`pool-card-frozen-${POOL_ID}`)).toBeNull();
    });

    it("leaves another pool's card alone", () => {
      setLoadedPositions();
      setPoolsCatalog([catalogPool({ status: "FROZEN" })]);

      const { getByTestId, queryByTestId } = renderWithProviders(
        <PositionsTab {...props()} restrictedPoolId={OTHER_POOL_ID} />,
      );

      expect(getByTestId(`pool-card-frozen-${POOL_ID}`)).toBeTruthy();
      expect(queryByTestId(`pool-card-restricted-${POOL_ID}`)).toBeNull();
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

    it("lists Earn's pool first, then the others by USD value, then the unpriced ones by amount", () => {
      const SMALL_POOL_ID = "CSMALLPOOL";
      const UNPRICED_POOL_ID = "CUNPRICEDPOOL";
      const BIG_UNPRICED_POOL_ID = "CBIGUNPRICEDPOOL";
      const unpricedPool = (poolId: string, totalTokens: string) =>
        poolPosition({
          poolId,
          suppliedUsd: null,
          netUsd: null,
          supply: [supplyRow({ totalTokens, usdValue: null })],
        });
      setLoadedPositions([
        poolPosition({
          poolId: SMALL_POOL_ID,
          suppliedUsd: 10,
          netUsd: 10,
        }),
        // 1 token, and 1,000 below: with 7 decimals.
        unpricedPool(UNPRICED_POOL_ID, "10000000"),
        unpricedPool(BIG_UNPRICED_POOL_ID, "10000000000"),
        poolPosition({
          poolId: OTHER_POOL_ID,
          suppliedUsd: 800.12,
          netUsd: 800.12,
        }),
        // Earn's pool, worth less than two of the others.
        poolPosition({ suppliedUsd: 50, netUsd: 50 }),
      ]);

      const { getAllByTestId } = renderWithProviders(
        <PositionsTab {...props()} />,
      );

      // Only the cards themselves: their parts' testIDs go on with "-value-"
      // and the like, never straight into the pool's C... address.
      expect(
        getAllByTestId(/^pool-card-C/).map((card) => card.props.testID),
      ).toEqual([
        `pool-card-${POOL_ID}`,
        `pool-card-${OTHER_POOL_ID}`,
        `pool-card-${SMALL_POOL_ID}`,
        `pool-card-${BIG_UNPRICED_POOL_ID}`,
        `pool-card-${UNPRICED_POOL_ID}`,
      ]);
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
