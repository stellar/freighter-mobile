import { fireEvent, waitFor } from "@testing-library/react-native";
import {
  AddTokenActions,
  AddTokenActionsProps,
  AddTokenSecurityBanner,
  AddTokenSecurityBannerProps,
} from "components/AddTokenActions";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

const renderActions = (overrides: Partial<AddTokenActionsProps> = {}) => {
  const props: AddTokenActionsProps = {
    onCancel: jest.fn(),
    onConfirm: jest.fn(),
    proceedAnywayAction: jest.fn(),
    isLoading: false,
    isMalicious: false,
    isSuspicious: false,
    isUnableToScan: false,
    confirmLabel: "Confirm",
    ...overrides,
  };

  return { props, ...renderWithProviders(<AddTokenActions {...props} />) };
};

const renderBanner = (overrides: Partial<AddTokenSecurityBannerProps> = {}) =>
  renderWithProviders(
    <AddTokenSecurityBanner
      isMalicious={false}
      isSuspicious={false}
      isUnableToScan={false}
      {...overrides}
    />,
  );

describe("AddTokenActions", () => {
  it("offers Cancel beside the confirm label for a token with no warning", async () => {
    const { props, getByText, queryByText } = renderActions({
      confirmLabel: "Approve",
    });

    expect(queryByText("Continue")).toBeNull();
    expect(queryByText("Approve anyway")).toBeNull();

    // The confirm button asks for biometrics first, which resolves later.
    fireEvent.press(getByText("Approve"));
    await waitFor(() => expect(props.onConfirm).toHaveBeenCalledTimes(1));
    expect(props.proceedAnywayAction).not.toHaveBeenCalled();

    fireEvent.press(getByText("Cancel"));
    expect(props.onCancel).toHaveBeenCalledTimes(1);
  });

  it("offers Continue, proceeding anyway, for a token Blockaid couldn't scan", async () => {
    const { props, getByText, queryByText } = renderActions({
      isUnableToScan: true,
    });

    expect(queryByText("Confirm")).toBeNull();

    fireEvent.press(getByText("Continue"));
    await waitFor(() =>
      expect(props.proceedAnywayAction).toHaveBeenCalledTimes(1),
    );
    expect(props.onConfirm).not.toHaveBeenCalled();

    fireEvent.press(getByText("Cancel"));
    expect(props.onCancel).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Partial<AddTokenActionsProps>]>([
    ["malicious", { isMalicious: true }],
    ["suspicious", { isSuspicious: true }],
  ])(
    "offers Approve anyway under Cancel for a %s token",
    async (_verdict, verdict) => {
      const { props, getByText, queryByText } = renderActions(verdict);

      expect(queryByText("Confirm")).toBeNull();
      expect(queryByText("Continue")).toBeNull();

      fireEvent.press(getByText("Approve anyway"));
      await waitFor(() =>
        expect(props.proceedAnywayAction).toHaveBeenCalledTimes(1),
      );
      expect(props.onConfirm).not.toHaveBeenCalled();

      fireEvent.press(getByText("Cancel"));
      expect(props.onCancel).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps Cancel from leaving while the add runs", () => {
    const { getByText } = renderActions({ isLoading: true });

    expect(getByText("Cancel")).toBeDisabled();
  });
});

describe("AddTokenSecurityBanner", () => {
  it.each<[string, Partial<AddTokenSecurityBannerProps>, string]>([
    ["malicious", { isMalicious: true }, "This token was flagged as malicious"],
    [
      "suspicious",
      { isSuspicious: true },
      "This token was flagged as suspicious",
    ],
    ["unscanned", { isUnableToScan: true }, "Proceed with caution"],
  ])(
    "warns about a %s token, opening the details on a press",
    (_verdict, verdict, text) => {
      const onPress = jest.fn();
      const { getByText } = renderBanner({ ...verdict, onPress });

      fireEvent.press(getByText(text));

      expect(onPress).toHaveBeenCalledTimes(1);
    },
  );

  it("shows nothing for a token with no warning", () => {
    const { queryByText } = renderBanner();

    expect(queryByText(/flagged as/)).toBeNull();
    expect(queryByText("Proceed with caution")).toBeNull();
  });
});
