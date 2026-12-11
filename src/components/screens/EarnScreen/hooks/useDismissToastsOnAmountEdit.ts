import { useCallback, useEffect, useRef } from "react";

/**
 * Takes down an Earn amount screen's error toasts once the user edits the
 * amount (not when the screen opens) and when the screen goes away. They stay
 * up until dismissed (`duration: 0`), and each is about the amount that was
 * just tried.
 *
 * @param p.tokenAmount The amount in the field
 * @param p.toastIds The toasts to take down, a list that doesn't change
 * @param p.dismissToast The toast provider's
 */
export const useDismissToastsOnAmountEdit = ({
  tokenAmount,
  toastIds,
  dismissToast,
}: {
  tokenAmount: string;
  toastIds: readonly string[];
  dismissToast: (toastId: string) => void;
}): void => {
  const dismissAll = useCallback(() => {
    toastIds.forEach((toastId) => dismissToast(toastId));
  }, [toastIds, dismissToast]);

  useEffect(() => dismissAll, [dismissAll]);

  const previousTokenAmountRef = useRef(tokenAmount);
  useEffect(() => {
    if (tokenAmount !== previousTokenAmountRef.current) {
      previousTokenAmountRef.current = tokenAmount;
      dismissAll();
    }
  }, [tokenAmount, dismissAll]);
};
