import { NativeModules } from "react-native";

interface PrivacyShieldModule {
  hide?: () => Promise<void>;
  // iOS only.
  setSystemPromptActive?: (active: boolean) => Promise<void>;
}

const getModule = (): PrivacyShieldModule | undefined =>
  NativeModules.PrivacyShield as PrivacyShieldModule | undefined;

// JS mirror of whether the native shield is covering the app after a
// background. Only backgrounds are tracked: on iOS the shield also goes up
// while the app is merely inactive, but it drops on its own when the app
// returns, so callers holding a biometric prompt only need this case.
let shieldVisible = false;
const shieldHiddenListeners = new Set<() => void>();

/**
 * Records that the native shield was raised (call on backgrounding). No-op
 * when the native module is unavailable so platforms without a shield don't
 * report a phantom cover.
 */
export const markPrivacyShieldVisible = (): void => {
  if (getModule()?.hide) {
    shieldVisible = true;
  }
};

/** Whether the native shield is believed to be covering the app right now. */
export const isPrivacyShieldVisible = (): boolean => shieldVisible;

/**
 * Subscribes to the moment the shield is dismissed. Returns an unsubscribe
 * function. Fires once per hidePrivacyShield call.
 */
export const onPrivacyShieldHidden = (listener: () => void): (() => void) => {
  shieldHiddenListeners.add(listener);
  return () => {
    shieldHiddenListeners.delete(listener);
  };
};

/**
 * Dismisses the native privacy shield (iOS overlay window / Android overlay
 * view) once the JS auto-lock decision has settled, so the wallet is revealed
 * only after a soft-lock overlay (if any) has mounted. No-op if the native
 * module isn't available — the native side has its own fallback timer.
 * Notifies onPrivacyShieldHidden listeners once the shield is gone.
 */
export const hidePrivacyShield = (): void => {
  const finish = () => {
    shieldVisible = false;
    shieldHiddenListeners.forEach((listener) => listener());
  };

  const privacyShield = getModule();
  if (!privacyShield?.hide) {
    finish();
    return;
  }

  privacyShield
    .hide()
    .catch(() => {
      // Best effort — the native fallback timer removes the shield regardless
    })
    .finally(finish);
};

const setSystemPromptActive = async (active: boolean): Promise<void> => {
  try {
    await getModule()?.setSystemPromptActive?.(active);
  } catch {
    // Best effort — native expires the flag on its own
  }
};

/**
 * Runs something that may show a system prompt (Face ID, the paste permission
 * alert) with the native side told it's the app's own, so iOS doesn't raise
 * the privacy shield behind it (the prompt makes the app inactive, which
 * otherwise raises the shield).
 */
export const withSystemPrompt = async <T>(
  prompt: () => Promise<T>,
): Promise<T> => {
  await setSystemPromptActive(true);
  try {
    return await prompt();
  } finally {
    await setSystemPromptActive(false);
  }
};
