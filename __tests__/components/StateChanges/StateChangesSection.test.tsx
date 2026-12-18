import { StrKey } from "@stellar/stellar-sdk";
import { fireEvent } from "@testing-library/react-native";
import { toIconToken } from "components/StateChanges/StateChangeTokenIcon";
import {
  StateChangesRequestType,
  StateChangesSection,
} from "components/StateChanges/StateChangesSection";
import {
  StateChangeGroup,
  StateChangeRowLayout,
  StateChangeTone,
} from "components/StateChanges/types";
import { Text } from "components/sds/Typography";
import { NETWORKS } from "config/constants";
import { TokenTypeWithCustomToken } from "config/types";
import { getNativeContractDetails } from "helpers/soroban";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { StateChangesViewState } from "services/simulateStateChanges/types";

const USDC = StrKey.encodeContract(Buffer.alloc(32, 1));
const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

const groups: StateChangeGroup[] = [
  {
    key: "group-0",
    rows: [
      {
        layout: StateChangeRowLayout.VALUES,
        label: "You send",
        values: [
          {
            text: "-100.00 USDC",
            tone: StateChangeTone.NEGATIVE,
            secondary: "$100.00",
            token: {
              token_id: USDC,
              code: "USDC",
              issuer: ISSUER,
              decimals: 7,
            },
          },
          { text: "-1.00 XLM", tone: StateChangeTone.NEGATIVE },
        ],
      },
      {
        layout: StateChangeRowLayout.VALUES,
        label: "Signer added",
        values: [
          {
            text: "Account 3",
            tone: StateChangeTone.DEFAULT,
            secondary: "Weight: 5",
            ownAccountAddress: ISSUER,
          },
        ],
      },
    ],
  },
  {
    key: "group-1",
    rows: [
      {
        layout: StateChangeRowLayout.STACKED,
        label: "Home domain set",
        text: "example.com",
      },
    ],
  },
  {
    key: "group-2",
    rows: [
      {
        layout: StateChangeRowLayout.DETAILS,
        label: "Data entry added",
        pairs: [
          { label: "Key", text: "Config" },
          { label: "Value", text: "v1" },
        ],
      },
    ],
  },
];

const renderSection = (
  props: Partial<React.ComponentProps<typeof StateChangesSection>> = {},
) =>
  renderWithProviders(
    <StateChangesSection
      state={StateChangesViewState.CHANGES}
      groups={groups}
      requestType={StateChangesRequestType.TRANSACTION}
      network={NETWORKS.PUBLIC}
      {...props}
    />,
  );

describe("StateChangesSection", () => {
  it("shows the heading and every group with its rows", () => {
    const { getByText, getAllByTestId, queryByTestId } = renderSection();

    expect(getByText("Estimated changes")).toBeTruthy();
    expect(getAllByTestId("state-changes-group")).toHaveLength(3);
    [
      "You send",
      "-100.00 USDC",
      "$100.00",
      "-1.00 XLM",
      "Signer added",
      "Account 3",
      "Weight: 5",
      "Home domain set",
      "example.com",
      "Data entry added",
      "Key",
      "Config",
      "Value",
      "v1",
    ].forEach((text) => expect(getByText(text)).toBeTruthy());
    expect(queryByTestId("state-changes-loading")).toBeNull();
    expect(queryByTestId("state-changes-no-rows")).toBeNull();
    expect(queryByTestId("state-changes-may-fail")).toBeNull();
    expect(queryByTestId("state-changes-unavailable")).toBeNull();
  });

  it("shows placeholder rows while loading", () => {
    const { getByTestId, queryByTestId } = renderSection({
      state: StateChangesViewState.LOADING,
      groups: [],
    });

    expect(getByTestId("state-changes-loading")).toBeTruthy();
    expect(queryByTestId("state-changes-group")).toBeNull();
  });

  it.each([
    ["no rows", StateChangesViewState.NO_ROWS],
    ["rows that all have nothing to show", StateChangesViewState.CHANGES],
  ])("shows the notice, never 'no changes', with %s", (_name, state) => {
    const { getByText, queryByTestId } = renderSection({ state, groups: [] });

    expect(
      getByText("This preview may not show all changes to your account."),
    ).toBeTruthy();
    expect(queryByTestId("state-changes-group")).toBeNull();
  });

  it.each([
    [StateChangesViewState.MAY_FAIL, "This transaction may fail"],
    [StateChangesViewState.UNAVAILABLE, "Unable to preview changes"],
  ])("shows a warning and no rows when the state is %s", (state, text) => {
    // A stale list must not show next to the warning.
    const { getByText, queryByTestId } = renderSection({ state });

    expect(getByText(text)).toBeTruthy();
    expect(queryByTestId("state-changes-group")).toBeNull();
    expect(queryByTestId("state-changes-no-rows")).toBeNull();
  });

  it("shows the request's other warnings with its own", () => {
    const { getByText } = renderSection({
      state: StateChangesViewState.MAY_FAIL,
      banners: <Text>Flagged as malicious</Text>,
    });

    expect(getByText("Flagged as malicious")).toBeTruthy();
    expect(getByText("This transaction may fail")).toBeTruthy();
  });

  it("opens and closes the notice from the heading", () => {
    const { getByTestId, queryByTestId, getByText } = renderSection();

    expect(queryByTestId("state-changes-notice")).toBeNull();

    fireEvent.press(getByTestId("state-changes-heading"));
    expect(
      getByText(
        "These changes are estimates and may be incomplete or differ from actual results.",
      ),
    ).toBeTruthy();

    fireEvent.press(getByTestId("state-changes-heading"));
    expect(queryByTestId("state-changes-notice")).toBeNull();
  });

  it("uses the auth entry wording for an auth entry", () => {
    const { getByText, getByTestId } = renderSection({
      state: StateChangesViewState.MAY_FAIL,
      requestType: StateChangesRequestType.AUTH_ENTRY,
    });

    expect(getByText("This authorization may fail")).toBeTruthy();
    fireEvent.press(getByTestId("state-changes-heading"));
    expect(getByTestId("state-changes-notice")).toHaveTextContent(
      /only what this authorization allows/,
    );
  });
});

describe("toIconToken", () => {
  it("is the native token for the network's XLM contract", () => {
    const { contract } = getNativeContractDetails(NETWORKS.TESTNET);

    expect(
      toIconToken({ token_id: contract, decimals: 7 }, NETWORKS.TESTNET),
    ).toEqual({ type: TokenTypeWithCustomToken.NATIVE, code: "XLM" });
    // The same contract id is not XLM on another network.
    expect(
      toIconToken({ token_id: contract, decimals: 7 }, NETWORKS.PUBLIC),
    ).toMatchObject({ type: TokenTypeWithCustomToken.CUSTOM_TOKEN });
  });

  it("is a classic token when the token has an issuer", () => {
    expect(
      toIconToken(
        { token_id: USDC, code: "USDC", issuer: ISSUER, decimals: 7 },
        NETWORKS.PUBLIC,
      ),
    ).toEqual({ code: "USDC", issuer: { key: ISSUER } });
  });

  it("is a contract token otherwise", () => {
    expect(
      toIconToken(
        { token_id: USDC, symbol: "TKN", decimals: 6 },
        NETWORKS.PUBLIC,
      ),
    ).toEqual({
      code: "TKN",
      issuer: { key: USDC },
      type: TokenTypeWithCustomToken.CUSTOM_TOKEN,
    });
  });
});
