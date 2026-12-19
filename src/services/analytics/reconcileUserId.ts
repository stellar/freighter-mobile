import { updateSentryContext } from "config/sentryConfig";
import { analytics } from "services/analytics";
import { getAuthUserId } from "services/auth/getAuthUserId";

/**
 * Adopts the seed-derived auth id as the canonical analytics/Sentry user id,
 * overwriting the random bootstrap id (existing-user migration). No-op when
 * locked (auth id null) or already migrated. Never throws.
 *
 * Lives outside services/analytics/user.ts on purpose: keeping the auth
 * dependency out of user.ts avoids the analytics-barrel init cycle
 * (user -> getAuthUserId -> getAuthKeypair -> ducks/auth -> barrel -> user),
 * so both files use plain static imports (no require()). Mirrors the
 * extension's reconcileAnalyticsUserId.
 */
export const reconcileAnalyticsUserId = async (): Promise<void> => {
  try {
    // If an adopt or a clear (for example, a wipe) runs while the auth id is
    // derived, this result is stale: adoptWalletUserId drops it.
    const expectedGeneration = analytics.getIdentityGeneration();
    const authId = await getAuthUserId();
    if (!authId) return; // locked / no session — keep the bootstrap id

    // Persists the id (a failed write keeps it for this session), pushes it
    // to Amplitude + the store, and dedups. Consent-gated internally
    // (identifyUser bails when analytics is disabled).
    await analytics.adoptWalletUserId(authId, { expectedGeneration });

    // useSentryContext does not re-run on the store `userId` changing, so
    // without this the auth id would only reach Sentry on the next launch.
    // updateSentryContext itself consent-gates the Sentry user identity.
    updateSentryContext();
  } catch {
    // Never throw into the fire-and-forget caller.
  }
};
