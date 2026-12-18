import { DappRequestButtons } from "components/screens/WalletKit/DappRequestButtons";
import { renderWithProviders } from "helpers/testUtils";
import React from "react";

jest.mock("hooks/useAppTranslation", () => ({
  __esModule: true,
  default: () => ({ t: (key: string) => key }),
}));

const renderButtons = (
  props: Partial<React.ComponentProps<typeof DappRequestButtons>> = {},
) => {
  const onConfirm = jest.fn();
  const onCancelRequest = jest.fn();
  const view = renderWithProviders(
    <DappRequestButtons
      isSigning={false}
      onCancelRequest={onCancelRequest}
      onConfirm={onConfirm}
      {...props}
    />,
  );

  return { ...view, onConfirm, onCancelRequest };
};

describe("DappRequestButtons isConfirmDisabled", () => {
  it("leaves Confirm on by default", () => {
    const { getByTestId } = renderButtons();

    expect(getByTestId("dapp-request-confirm-button")).toBeEnabled();
  });

  it("turns Confirm off and leaves Cancel on", () => {
    const { getByTestId } = renderButtons({ isConfirmDisabled: true });

    expect(getByTestId("dapp-request-confirm-button")).toBeDisabled();
    expect(getByTestId("dapp-request-cancel-button")).toBeEnabled();
  });

  it.each([
    ["malicious", { isMalicious: true }],
    ["suspicious", { isSuspicious: true }],
    ["expected to fail", { isExpectedToFail: true }],
    ["unable to scan", { isUnableToScan: true }],
  ])("turns the confirm action off on a %s request too", (_name, flags) => {
    const off = renderButtons({ ...flags, isConfirmDisabled: true });
    expect(off.UNSAFE_getByProps({ biometric: true }).props.disabled).toBe(
      true,
    );

    const on = renderButtons(flags);
    expect(on.UNSAFE_getByProps({ biometric: true }).props.disabled).toBe(
      false,
    );
  });
});

describe("DappRequestButtons isConfirmDestructive", () => {
  it("draws Confirm as usual by default", () => {
    const view = renderButtons();

    expect(view.UNSAFE_getByProps({ biometric: true }).props).toMatchObject({
      secondary: true,
      destructive: false,
    });
  });

  it.each([
    ["a plain", {}],
    ["an unable to scan", { isUnableToScan: true }],
  ])("draws Confirm as a warning on %s request", (_name, flags) => {
    const view = renderButtons({ ...flags, isConfirmDestructive: true });

    expect(view.UNSAFE_getByProps({ biometric: true }).props).toMatchObject({
      secondary: false,
      destructive: true,
    });
  });
});
