import { fireEvent } from "@testing-library/react-native";
import { PoolCard } from "components/screens/EarnScreen/components/PoolCard";
import { BlendCatalogPool } from "config/blendTypes";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const POOL = { id: "CPOOL", name: "Fixed v2.1" } as BlendCatalogPool;

describe("PoolCard", () => {
  describe("name", () => {
    it("shows a pool the catalog doesn't describe by the name it's given", () => {
      const { getByText } = renderWithProviders(
        <PoolCard pool={null} name="YieldBlox" apy={null} />,
      );

      expect(getByText("YieldBlox Pool")).toBeTruthy();
    });

    it("names a pool given no name as the positions do", () => {
      const { getByText } = renderWithProviders(
        <PoolCard pool={null} name={null} apy={null} />,
      );

      expect(getByText("Blend pool")).toBeTruthy();
    });

    it("shows nothing with neither a catalog pool nor a name, as before", () => {
      const { queryByTestId, queryByText } = renderWithProviders(
        <PoolCard pool={null} apy={0.1694} onPress={jest.fn()} testID="pool" />,
      );

      expect(queryByTestId("pool")).toBeNull();
      expect(queryByText(/Pool|pool|Blend/)).toBeNull();
    });
  });

  describe("caption", () => {
    it("puts the caption above the name, in place of by Blend and the APY", () => {
      const { getByText, queryByText, toJSON } = renderWithProviders(
        <PoolCard pool={POOL} apy={0.1694} caption="From" />,
      );

      expect(getByText("From")).toBeTruthy();
      expect(queryByText("by Blend")).toBeNull();
      expect(queryByText("Deposit APY: 16.94%")).toBeNull();
      const tree = JSON.stringify(toJSON());
      expect(tree.indexOf("From")).toBeLessThan(
        tree.indexOf("Fixed v2.1 Pool"),
      );
    });

    it("shows by Blend under the name and the APY above it without one", () => {
      const { getByText, toJSON } = renderWithProviders(
        <PoolCard pool={POOL} apy={0.1694} onPress={jest.fn()} />,
      );

      expect(getByText("Deposit APY: 16.94%")).toBeTruthy();
      const tree = JSON.stringify(toJSON());
      expect(tree.indexOf("by Blend")).toBeGreaterThan(
        tree.indexOf("Fixed v2.1 Pool"),
      );
    });
  });

  describe("onPress", () => {
    it("makes the card a button, with a chevron, that opens the pool", () => {
      const onPress = jest.fn();
      const { getByRole, getByTestId } = renderWithProviders(
        <PoolCard pool={POOL} apy={null} onPress={onPress} testID="pool" />,
      );

      fireEvent.press(getByRole("button", { name: "View pool details" }));

      expect(onPress).toHaveBeenCalledTimes(1);
      expect(getByTestId("pool-chevron")).toBeTruthy();
    });

    it("leaves the card a plain row, with no chevron, without it", () => {
      const { getByText, queryByRole, queryByTestId } = renderWithProviders(
        <PoolCard pool={null} name="Fixed v2.1" apy={null} testID="pool" />,
      );

      expect(getByText("Fixed v2.1 Pool")).toBeTruthy();
      expect(queryByRole("button")).toBeNull();
      expect(queryByTestId("pool-chevron")).toBeNull();
    });
  });
});
