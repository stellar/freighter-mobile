import { PositionsEmptyState } from "components/screens/PositionsScreen/components/PositionsEmptyState";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const renderEmptyState = ({
  projectedUsd,
  bestApy,
}: {
  projectedUsd: string | null;
  bestApy: number | null;
}) =>
  renderWithProviders(
    <PositionsEmptyState
      projectedUsd={projectedUsd}
      bestApy={bestApy}
      canDeposit
      onStartEarningPress={jest.fn()}
    />,
  );

describe("PositionsEmptyState's Earn up to figure", () => {
  it("shows a year's earnings of $1.00 or more", () => {
    const { getByTestId } = renderEmptyState({
      projectedUsd: "25.00",
      bestApy: 0.1185,
    });

    expect(getByTestId("positions-empty-projection-figure")).toHaveTextContent(
      "$25.00 /",
    );
  });

  it("shows exactly $1.00 as earnings", () => {
    const { getByTestId } = renderEmptyState({
      projectedUsd: "1.00",
      bestApy: 0.1185,
    });

    expect(getByTestId("positions-empty-projection-figure")).toHaveTextContent(
      "$1.00 /",
    );
  });

  it("shows the best rate instead of earnings under $1.00", () => {
    const { getByTestId } = renderEmptyState({
      projectedUsd: "0.99",
      bestApy: 0.1185,
    });

    expect(getByTestId("positions-empty-projection-figure")).toHaveTextContent(
      "11.85% /",
    );
  });

  it("shows earnings under $1.00 when the rate is unknown", () => {
    const { getByTestId } = renderEmptyState({
      projectedUsd: "0.99",
      bestApy: null,
    });

    expect(getByTestId("positions-empty-projection-figure")).toHaveTextContent(
      "$0.99 /",
    );
  });

  it("leaves the row out with neither figure", () => {
    const { getByTestId, queryByTestId } = renderEmptyState({
      projectedUsd: null,
      bestApy: null,
    });

    expect(getByTestId("positions-empty-state")).toBeTruthy();
    expect(queryByTestId("positions-empty-projection")).toBeNull();
  });
});
