import { renderHook } from "@testing-library/react-native";
import { useDismissToastsOnAmountEdit } from "components/screens/EarnScreen/hooks/useDismissToastsOnAmountEdit";

const TOAST_IDS = ["earn-simulate-failed", "earn-withdraw-failed"];

describe("useDismissToastsOnAmountEdit", () => {
  const dismissToast = jest.fn();

  const renderWithAmount = () =>
    renderHook(
      ({ tokenAmount }: { tokenAmount: string }) =>
        useDismissToastsOnAmountEdit({
          tokenAmount,
          toastIds: TOAST_IDS,
          dismissToast,
        }),
      { initialProps: { tokenAmount: "300" } },
    );

  beforeEach(() => {
    dismissToast.mockClear();
  });

  it("leaves the toasts up when the screen opens", () => {
    renderWithAmount();

    expect(dismissToast).not.toHaveBeenCalled();
  });

  it("leaves them up while the amount stays the same", () => {
    const { rerender } = renderWithAmount();

    rerender({ tokenAmount: "300" });

    expect(dismissToast).not.toHaveBeenCalled();
  });

  it("takes them down once the amount is edited", () => {
    const { rerender } = renderWithAmount();

    rerender({ tokenAmount: "250" });

    expect(dismissToast.mock.calls).toEqual([
      ["earn-simulate-failed"],
      ["earn-withdraw-failed"],
    ]);
  });

  it("takes them down when the screen goes away", () => {
    const { unmount } = renderWithAmount();

    unmount();

    expect(dismissToast.mock.calls).toEqual([
      ["earn-simulate-failed"],
      ["earn-withdraw-failed"],
    ]);
  });
});
