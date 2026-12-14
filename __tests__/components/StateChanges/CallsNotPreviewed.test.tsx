import { fireEvent } from "@testing-library/react-native";
import {
  CallsNotPreviewedBanner,
  CallsNotPreviewedSheet,
} from "components/StateChanges/CallsNotPreviewed";
import { StateChangeTone } from "components/StateChanges/types";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

jest.mock("components/BottomSheet", () => {
  const { View: MockView } = jest.requireActual("react-native");
  return {
    __esModule: true,
    default: (props: {
      scrollViewHeaderComponent?: () => React.ReactNode;
      customContent: React.ReactNode;
    }) => (
      <MockView>
        {props.scrollViewHeaderComponent?.()}
        {props.customContent}
      </MockView>
    ),
  };
});

describe("CallsNotPreviewedBanner", () => {
  it.each([
    [1, "1 call not previewed"],
    [4, "4 calls not previewed"],
  ])("counts %s", (count, text) => {
    const { getByText } = renderWithProviders(
      <CallsNotPreviewedBanner count={count} onPress={jest.fn()} />,
    );

    expect(getByText(text)).toBeTruthy();
  });

  it("opens the list when pressed", () => {
    const onPress = jest.fn();
    const { getByTestId } = renderWithProviders(
      <CallsNotPreviewedBanner count={2} onPress={onPress} />,
    );

    fireEvent.press(getByTestId("calls-not-previewed-banner"));

    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("CallsNotPreviewedSheet", () => {
  const calls = [
    {
      key: "a",
      title: "transfer",
      rows: [
        { label: "Token", text: "USDC" },
        {
          label: "Amount",
          text: "5,000.00 USDC",
          tone: StateChangeTone.NEGATIVE,
        },
      ],
    },
    { key: "b", title: "set_admin", rows: [] },
  ];

  it("explains the list and shows one box per call", () => {
    const { getByText, getAllByTestId } = renderWithProviders(
      <CallsNotPreviewedSheet modalRef={{ current: null }} calls={calls} />,
    );

    expect(getByText("Not previewed")).toBeTruthy();
    expect(
      getByText(
        "These calls were not used in the simulation but may still be executed if you confirm.",
      ),
    ).toBeTruthy();
    expect(getAllByTestId("not-previewed-call")).toHaveLength(2);
    expect(getByText("transfer")).toBeTruthy();
    expect(getByText("5,000.00 USDC")).toBeTruthy();
    expect(getByText("set_admin")).toBeTruthy();
  });

  it("goes back through the sheet's ref", () => {
    const dismiss = jest.fn();
    const { getByTestId } = renderWithProviders(
      <CallsNotPreviewedSheet
        modalRef={{ current: { dismiss } } as never}
        calls={calls}
      />,
    );

    fireEvent.press(getByTestId("calls-not-previewed-back-button"));

    expect(dismiss).toHaveBeenCalledTimes(1);
  });
});
