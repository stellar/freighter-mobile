import { POOL_ID, poolPosition } from "__tests__/support/positionFixtures";
import { PoolPositionCard } from "components/screens/PositionsScreen/components/PoolPositionCard";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const renderCard = (
  props: Partial<React.ComponentProps<typeof PoolPositionCard>> = {},
) =>
  renderWithProviders(
    <PoolPositionCard
      position={poolPosition()}
      onPress={jest.fn()}
      {...props}
    />,
  );

describe("PoolPositionCard", () => {
  it("carries no badge while its pool takes deposits", () => {
    const { queryByTestId } = renderCard();

    expect(queryByTestId(`pool-card-frozen-${POOL_ID}`)).toBeNull();
    expect(queryByTestId(`pool-card-restricted-${POOL_ID}`)).toBeNull();
  });

  it("says Frozen while its pool takes no deposits", () => {
    const { getByTestId, queryByTestId } = renderCard({ isFrozen: true });

    expect(getByTestId(`pool-card-frozen-${POOL_ID}`)).toHaveTextContent(
      "Frozen",
    );
    expect(queryByTestId(`pool-card-restricted-${POOL_ID}`)).toBeNull();
  });

  it("says Restricted, not Frozen, when its pool also limits withdrawals", () => {
    const { getByTestId, queryByTestId, queryByText } = renderCard({
      isFrozen: true,
      isRestricted: true,
    });

    expect(getByTestId(`pool-card-restricted-${POOL_ID}`)).toHaveTextContent(
      "Restricted",
    );
    expect(queryByTestId(`pool-card-frozen-${POOL_ID}`)).toBeNull();
    expect(queryByText("Frozen")).toBeNull();
  });
});
