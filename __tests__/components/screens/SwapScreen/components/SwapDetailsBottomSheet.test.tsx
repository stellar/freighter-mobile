import { fireEvent, within } from "@testing-library/react-native";
import { SwapDetailsBottomSheet } from "components/screens/SwapScreen/components/SwapDetailsBottomSheet";
import { buildSwapRouteView } from "components/screens/SwapScreen/helpers/swapRouteView";
import { SwapRoute } from "config/types";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";
import { Image } from "react-native";

const USDC = "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const EURC = "EURC:GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2";

const splitRoute: SwapRoute = {
  source: "lifi",
  fromAmount: "100",
  toAmount: "37",
  paths: [
    {
      share: "0.68",
      hops: [
        {
          venue: "Aquarius",
          from: "XLM",
          to: EURC,
          pool: "p1",
          icon: "https://icons.example/hop/aquarius.png",
        },
        {
          venue: "Soroswap",
          from: EURC,
          to: USDC,
          pool: "p2",
          icon: "https://icons.example/hop/soroswap.png",
        },
      ],
    },
    {
      share: "0.32",
      hops: [{ venue: "Aquarius", from: "XLM", to: USDC, pool: "p3" }],
    },
  ],
  fees: [],
};

const classicRoute: SwapRoute = {
  source: "classic",
  fromAmount: "100",
  toAmount: "37",
  paths: [
    { share: "1", hops: [{ venue: "stellar-dex", from: "XLM", to: USDC }] },
  ],
  fees: [],
};

const view = (route: SwapRoute) =>
  buildSwapRouteView({ route, balanceItems: [] });

const renderSheet = (route: SwapRoute | null, onClose = jest.fn()) =>
  renderWithProviders(
    <SwapDetailsBottomSheet
      networkFee="0.00001 XLM"
      rate="1 XLM ≈ 0.37 USDC"
      routeView={route ? view(route) : null}
      onClose={onClose}
    />,
  );

describe("SwapDetailsBottomSheet", () => {
  it("opens the route from Details and returns with the back arrow", () => {
    const { getByTestId, getByText, queryByTestId } = renderSheet(splitRoute);

    expect(getByText("Details")).toBeTruthy();
    expect(getByText("2 providers")).toBeTruthy();

    fireEvent.press(getByTestId("swap-details-route-row"));

    expect(getByTestId("swap-route-sheet")).toBeTruthy();
    expect(queryByTestId("swap-details-sheet")).toBeNull();
    expect(getByText("Split across 2 paths")).toBeTruthy();
    expect(getByText("68%")).toBeTruthy();
    expect(getByText("32%")).toBeTruthy();
    expect(getByText("2 pools")).toBeTruthy();
    expect(getByText("1 pool")).toBeTruthy();

    fireEvent.press(getByTestId("swap-route-back"));

    expect(getByTestId("swap-details-sheet")).toBeTruthy();
    expect(queryByTestId("swap-route-sheet")).toBeNull();
  });

  it("closes from the route with the X", () => {
    const onClose = jest.fn();
    const { getByTestId } = renderSheet(splitRoute, onClose);

    fireEvent.press(getByTestId("swap-details-route-row"));
    fireEvent.press(getByTestId("swap-route-close"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("expands a path into its tokens and venues, without amounts", () => {
    const { getByTestId, queryByTestId, getAllByText } =
      renderSheet(splitRoute);
    fireEvent.press(getByTestId("swap-details-route-row"));

    expect(queryByTestId("swap-route-path-0-steps")).toBeNull();
    fireEvent.press(getByTestId("swap-route-path-0"));

    const steps = within(getByTestId("swap-route-path-0-steps"));
    expect(steps.getByText("XLM")).toBeTruthy();
    expect(steps.getByText("EURC")).toBeTruthy();
    expect(steps.getByText("USDC")).toBeTruthy();
    expect(steps.getByText("Aquarius")).toBeTruthy();
    // Soroswap is in the chips and the expanded path.
    expect(getAllByText("Soroswap")).toHaveLength(2);
  });

  it("lists each hop's estimated output under an Amount header", () => {
    const { getByTestId } = renderSheet({
      ...splitRoute,
      paths: [
        {
          share: "1",
          hops: [
            {
              venue: "Aquarius",
              from: "XLM",
              to: USDC,
              pool: "p1",
              toAmount: "24.45",
            },
          ],
        },
      ],
    });
    fireEvent.press(getByTestId("swap-details-route-row"));
    fireEvent.press(getByTestId("swap-route-path-0"));

    const steps = within(getByTestId("swap-route-path-0-steps"));
    expect(steps.getByText("Amount")).toBeTruthy();
    expect(steps.getByText("24.45 USDC")).toBeTruthy();
  });

  it("leaves out the Amount header when hops carry no amounts", () => {
    const { getByTestId } = renderSheet(splitRoute);
    fireEvent.press(getByTestId("swap-details-route-row"));
    fireEvent.press(getByTestId("swap-route-path-0"));

    const steps = within(getByTestId("swap-route-path-0-steps"));
    expect(steps.queryByText("Amount")).toBeNull();
  });

  it("gives each venue the icon on its hop", () => {
    const { getByTestId, getAllByTestId } = renderSheet(splitRoute);
    fireEvent.press(getByTestId("swap-details-route-row"));

    const providers = getAllByTestId("swap-route-provider");
    expect(providers).toHaveLength(2);
    expect(within(providers[0]).getByText("Aquarius")).toBeTruthy();
    expect(within(providers[0]).UNSAFE_getByType(Image).props.source).toEqual({
      uri: "https://icons.example/hop/aquarius.png",
    });
    expect(within(providers[1]).getByText("Soroswap")).toBeTruthy();
    expect(within(providers[1]).UNSAFE_getByType(Image).props.source).toEqual({
      uri: "https://icons.example/hop/soroswap.png",
    });
  });

  it("shows the generic icon for a venue whose hop carries none", () => {
    const noIcon: SwapRoute = {
      ...splitRoute,
      paths: [
        { share: "1", hops: [{ venue: "Comet", from: "XLM", to: USDC }] },
      ],
    };
    const { getByTestId, getAllByTestId } = renderSheet(noIcon);
    fireEvent.press(getByTestId("swap-details-route-row"));

    const providers = getAllByTestId("swap-route-provider");
    expect(providers).toHaveLength(1);
    expect(within(providers[0]).getByText("Comet")).toBeTruthy();
    expect(
      within(providers[0]).getByTestId("swap-venue-icon-generic"),
    ).toBeTruthy();
  });

  it("previews at most three providers in the Route row, then +N", () => {
    const venues = ["Aquarius", "Soroswap", "Phoenix", "Comet", "Blend"];
    const manyProviders: SwapRoute = {
      ...splitRoute,
      paths: [
        {
          share: "1",
          hops: venues.map((venue, i) => ({
            venue,
            from: i === 0 ? "XLM" : EURC,
            to: i === venues.length - 1 ? USDC : EURC,
            pool: `p${i}`,
          })),
        },
      ],
    };
    const { getByTestId } = renderSheet(manyProviders);
    const row = getByTestId("swap-details-route-row");

    expect(within(row).queryAllByTestId(/^swap-venue-icon/)).toHaveLength(3);
    expect(within(row).getByText("+2")).toBeTruthy();
  });

  it("lays the provider chips out in one horizontally scrolling row", () => {
    const { getByTestId } = renderSheet(splitRoute);
    fireEvent.press(getByTestId("swap-details-route-row"));

    const row = getByTestId("swap-route-providers");
    expect(row.props.horizontal).toBe(true);
    expect(within(row).getAllByTestId("swap-route-provider")).toHaveLength(2);
  });

  it("classic stand-in: one path at 100%, no pool count", () => {
    const { getByTestId, getByText, queryByTestId } = renderSheet(classicRoute);

    expect(getByText("1 provider")).toBeTruthy();
    fireEvent.press(getByTestId("swap-details-route-row"));

    expect(getByText("1 path")).toBeTruthy();
    expect(getByText("100%")).toBeTruthy();
    expect(queryByTestId("swap-route-path-0-pools")).toBeNull();
  });

  it("shows Send's Soroban fee note only when asked", () => {
    const note = /For Soroban transactions, we run a quick simulation first/;
    const soroban = renderWithProviders(
      <SwapDetailsBottomSheet
        networkFee="0.0858559 XLM"
        rate=""
        routeView={null}
        showSorobanFeeNote
        onClose={jest.fn()}
      />,
    );
    expect(soroban.getByText(note)).toBeTruthy();
    soroban.unmount();

    const classic = renderSheet(null);
    expect(classic.queryByText(note)).toBeNull();
  });

  it("hides the Route row without a route", () => {
    const { getByTestId, queryByTestId } = renderSheet(null);

    expect(getByTestId("swap-details-sheet")).toBeTruthy();
    expect(queryByTestId("swap-details-route-row")).toBeNull();
  });
});
