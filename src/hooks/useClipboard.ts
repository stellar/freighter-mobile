import Clipboard from "@react-native-clipboard/clipboard";
import { withSystemPrompt } from "helpers/privacyShield";
import useAppTranslation from "hooks/useAppTranslation";
import { useToast } from "providers/ToastProvider";
import { useCallback } from "react";

interface CopyToClipboardOptions {
  /** Whether to hide the toast notification (default: false) */
  hideNotification?: boolean;
  /** Custom message for the toast notification */
  notificationMessage?: string;
  /** Custom toast variant (default: "success") */
  toastVariant?: "primary" | "secondary" | "success" | "error" | "warning";
}

interface UseClipboardResult {
  /** Copy text to clipboard and optionally show a toast notification */
  copyToClipboard: (text: string, options?: CopyToClipboardOptions) => void;
  /** Get text from clipboard */
  getClipboardText: () => Promise<string>;
}

/**
 * Hook for copying text to clipboard with optional toast notification
 *
 * @returns Object containing copyToClipboard function
 *
 * @example
 * const { copyToClipboard } = useClipboard();
 *
 * // Basic usage
 * copyToClipboard("Hello World");
 *
 * // With custom options
 * copyToClipboard("Hello World", {
 *   showNotification: true,
 *   notificationMessage: "Custom message",
 *   toastVariant: "success"
 * });
 */
export const useClipboard = (): UseClipboardResult => {
  const { showToast } = useToast();
  const { t } = useAppTranslation();

  const copyToClipboard = useCallback(
    (text: string, options: CopyToClipboardOptions = {}) => {
      try {
        Clipboard.setString(text);

        if (options.hideNotification) return;

        showToast({
          title: options.notificationMessage || t("common.copied"),
          variant: options.toastVariant || "success",
          toastId: "copy-toast",
        });
      } catch (error) {
        showToast({
          title: t("clipboard.failed"),
          variant: "error",
          toastId: "copy-error-toast",
        });
      }
    },
    [showToast, t],
  );

  // Flagged as a system prompt: iOS may show a paste permission alert, which
  // would otherwise raise the privacy shield.
  const getClipboardText = useCallback(
    () => withSystemPrompt(() => Clipboard.getString()),
    [],
  );

  return { copyToClipboard, getClipboardText };
};
