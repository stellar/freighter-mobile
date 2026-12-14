import * as Sentry from "@sentry/react-native";
import { useAnalyticsStore } from "ducks/analytics";
import { RejectedPromoBanner } from "helpers/promoBannerFlags";

export const PROMO_BANNER_REJECTED_TITLE = "Promo banner payload rejected";
export const PROMO_BANNER_REJECTED_FINGERPRINT =
  "promo-banner-payload-rejected";

// The banners already reported since the app was opened. Flags are fetched
// again every hour, and one report per banner per session is enough.
const reportedKeys = new Set<string>();

/** Forgets which banners were reported. For tests. */
export const resetPromoBannerReports = (): void => {
  reportedKeys.clear();
};

// A report sent before the stored consent has loaded, or before Sentry has
// started, goes nowhere. The banner must not be marked as reported then.
const canReport = (): boolean => {
  if (!useAnalyticsStore.persist.hasHydrated()) {
    return false;
  }
  if (!useAnalyticsStore.getState().isEnabled) {
    return false;
  }
  const client = Sentry.getClient();
  return !!client && client.getOptions().enabled !== false;
};

/**
 * Takes the account's public key off a report. The app puts it on every
 * Sentry event as a tag and in `appContext`, which helps with a crash. A
 * rejected banner has nothing to do with the account. The Sentry user id
 * stays, because it is what counts the wallets a bad publish reached.
 */
export const withoutAccount = (event: Sentry.Event): Sentry.Event => {
  const { publicKey: tagKey, ...tags } = event.tags ?? {};
  const { publicKey: contextKey, ...appContext } =
    event.contexts?.appContext ?? {};

  return {
    ...event,
    tags,
    contexts: event.contexts?.appContext
      ? { ...event.contexts, appContext }
      : event.contexts,
  };
};

/**
 * Reports each banner flag that is switched on and cannot be drawn, so a
 * broken campaign does not go unnoticed. A report names the banner and
 * lists every failed rule as `path: message`. It carries no payload text
 * and nothing about the user's account.
 *
 * Every report for one banner has the same fingerprint, so one bad publish
 * is one Sentry issue with a count of affected wallets. A payload with a
 * newer schema_version never reaches here: an older app is expected to meet
 * one.
 *
 * Nothing is sent while data sharing is off or before Sentry has started.
 * Such a banner is not marked as reported, so the next hourly fetch tries
 * it again.
 */
export const reportRejectedPromoBanners = (
  rejected: RejectedPromoBanner[],
): void => {
  if (!canReport()) {
    return;
  }

  rejected.forEach(({ flagKey, bannerId, schemaVersion, errors }) => {
    // A flag with a bad name has no banner id, so its key stands in.
    const key = bannerId ?? flagKey;
    if (reportedKeys.has(key)) {
      return;
    }
    reportedKeys.add(key);

    Sentry.withScope((scope) => {
      scope.setLevel("error");
      scope.setFingerprint([PROMO_BANNER_REJECTED_FINGERPRINT, key]);
      scope.setTag("banner_id", key);
      scope.setExtras({
        banner_id: key,
        schema_version: schemaVersion ?? null,
        errors: errors.map((error) =>
          error.path ? `${error.path}: ${error.message}` : error.message,
        ),
      });
      scope.addEventProcessor(withoutAccount);
      Sentry.captureMessage(PROMO_BANNER_REJECTED_TITLE);
    });
  });
};
