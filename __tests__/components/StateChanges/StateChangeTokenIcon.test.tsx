import { StrKey } from "@stellar/stellar-sdk";
import { StateChangeTokenIcon } from "components/StateChanges/StateChangeTokenIcon";
import { TokenLegitimacy } from "components/StateChanges/types";
import { NETWORKS } from "config/constants";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const token = {
  token_id: StrKey.encodeContract(Buffer.alloc(32, 1)),
  symbol: "USDC",
  decimals: 7,
};

const MARKS = Object.values(TokenLegitimacy);

describe("StateChangeTokenIcon", () => {
  it("shows no mark by default", () => {
    const { queryByTestId } = renderWithProviders(
      <StateChangeTokenIcon token={token} network={NETWORKS.PUBLIC} />,
    );

    MARKS.forEach((mark) => {
      expect(queryByTestId(`state-change-token-${mark}`)).toBeNull();
    });
  });

  it.each(MARKS)("shows only the %s mark", (legitimacy) => {
    const { getByTestId, queryByTestId } = renderWithProviders(
      <StateChangeTokenIcon
        token={token}
        network={NETWORKS.PUBLIC}
        legitimacy={legitimacy}
      />,
    );

    const badge = getByTestId(`state-change-token-${legitimacy}`);
    expect(badge.props.accessibilityLabel).toBeTruthy();
    expect(badge.props.accessible).toBe(true);
    MARKS.filter((mark) => mark !== legitimacy).forEach((mark) => {
      expect(queryByTestId(`state-change-token-${mark}`)).toBeNull();
    });
  });
});
