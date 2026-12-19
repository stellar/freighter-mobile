import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { act, renderHook } from "@testing-library/react-hooks";
import { useAddTokenSecurityFlow } from "hooks/useAddTokenSecurityFlow";
import i18n from "i18n";
import React from "react";
import { I18nextProvider } from "react-i18next";
import { analytics } from "services/analytics";
import { SecurityLevel } from "services/blockaid/constants";
import { createSecurityAssessment } from "services/blockaid/helper";

jest.mock("services/analytics", () => ({
  analytics: {
    trackAddTokenRejected: jest.fn(),
    trackInternalSignedTransactionRejected: jest.fn(),
  },
}));

// Add Token's and the add-trustline sheets' suites cover the hand-offs
// between the sheets. These cover what neither reaches: an add that never
// signs, an approval carried into the next opening, and another signing sheet
// reporting through the hook.
describe("useAddTokenSecurityFlow", () => {
  const addSheetRef = {
    current: { present: jest.fn(), dismiss: jest.fn() },
  } as unknown as React.RefObject<BottomSheetModal | null>;
  const addToken = jest.fn().mockResolvedValue(undefined);

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
  );

  const renderFlow = (signs: boolean) =>
    renderHook(
      () =>
        useAddTokenSecurityFlow({
          addSheetRef,
          assessment: createSecurityAssessment(SecurityLevel.SAFE),
          tokenCode: "USDC",
          signs,
          addToken,
        }),
      { wrapper },
    );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("reports no rejection when an add that never signs is left", () => {
    const { result } = renderFlow(false);

    act(() => {
      result.current.addSheetModalProps.onChange(0);
      result.current.addSheetModalProps.onDismiss();
    });

    expect(
      analytics.trackInternalSignedTransactionRejected,
    ).not.toHaveBeenCalled();
  });

  it("clears an approval as the add opens again", () => {
    const { result } = renderFlow(true);

    act(() => {
      result.current.addSheetModalProps.onChange(0);
      result.current.confirmAdd();
      // The add closes its sheet once it lands.
      result.current.addSheetModalProps.onDismiss();
    });

    expect(addToken).toHaveBeenCalledTimes(1);
    expect(
      analytics.trackInternalSignedTransactionRejected,
    ).not.toHaveBeenCalled();

    act(() => {
      result.current.addSheetModalProps.onChange(0);
      result.current.addSheetModalProps.onDismiss();
    });

    expect(
      analytics.trackInternalSignedTransactionRejected,
    ).toHaveBeenCalledTimes(1);
  });

  it("reports another signing sheet's dismissal the same way, as Add Token's removal does", () => {
    const { result } = renderFlow(true);
    const approved = { current: false };

    result.current.reportDismissal(approved, false);
    approved.current = true;
    result.current.reportDismissal(approved, true);

    expect(
      analytics.trackInternalSignedTransactionRejected,
    ).not.toHaveBeenCalled();

    approved.current = false;
    result.current.reportDismissal(approved, true);

    expect(
      analytics.trackInternalSignedTransactionRejected,
    ).toHaveBeenCalledTimes(1);
  });
});
