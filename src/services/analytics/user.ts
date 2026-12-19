import * as amplitude from "@amplitude/analytics-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { logger } from "config/logger";
import { useAnalyticsStore } from "ducks/analytics";
import { STORAGE_KEYS, DEBUG_CONFIG } from "services/analytics/constants";
import { isInitialized } from "services/analytics/core";
import nacl from "tweetnacl";

// -----------------------------------------------------------------------------
// USER ID MANAGEMENT
// -----------------------------------------------------------------------------

// Fallback user ID for when AsyncStorage fails persistently
let sessionUserId: string | null = null;

// The id for the rest of the session, set by adoptWalletUserId (the wallet
// id) or by clearWalletUserId (a fresh random id). It takes precedence over
// storage, so a pending read or a failed write cannot put back a stale or
// erased id.
let sessionOverrideUserId: string | null = null;

// Goes up on each adopt and clear. A getUserId or identifyUser call that
// started before an adopt or a clear sees the change and does not apply
// its stale result.
let identityGeneration = 0;

/** The current identity generation. reconcile passes it to adopt. */
export const getIdentityGeneration = (): number => identityGeneration;

// Runs adopt and clear one at a time, so their storage writes cannot
// interleave (for example, an adopt write that lands after a clear).
let identityQueue: Promise<void> = Promise.resolve();
const runExclusive = (task: () => Promise<void>): Promise<void> => {
  identityQueue = identityQueue.then(task, task);
  return identityQueue;
};

/**
 * The wallet-level analytics user id is the lowercase hex auth public key
 * (64 chars). Only this id goes to Amplitude as `user_id`.
 */
const WALLET_USER_ID_PATTERN = /^[0-9a-f]{64}$/;

/** Tells if an id is the wallet-level (seed-derived) analytics user id. */
export const isWalletUserId = (id: string | null | undefined): id is string =>
  !!id && WALLET_USER_ID_PATTERN.test(id);

/**
 * Generates a random numeric user ID (same format as the extension). Only
 * Sentry gets this id. Amplitude only gets the wallet id (see identifyUser).
 * Uses a cryptographically secure source (tweetnacl, as the key encryption
 * does), not Math.random().
 */
const generateRandomUserId = (): string => {
  const bytes = nacl.randomBytes(8);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return `${view.getUint32(0)}${view.getUint32(4)}`;
};

/**
 * Gets the persisted user ID (the wallet id after the first unlock, else a
 * random per-install id) with fallback strategy:
 * 0. Use the session override id (adopted wallet id), if any
 * 1. Try to get from AsyncStorage
 * 2. Generate new one and store it
 * 3. Use session-only ID if storage fails
 */
export const getUserId = async (): Promise<string> => {
  if (sessionOverrideUserId) {
    sessionUserId = sessionOverrideUserId;

    return sessionOverrideUserId;
  }

  const generation = identityGeneration;

  try {
    const storedId = await AsyncStorage.getItem(STORAGE_KEYS.METRICS_USER_ID);

    // An adopt or a clear ran while the read was pending. Prefer its result.
    if (sessionOverrideUserId) {
      sessionUserId = sessionOverrideUserId;

      return sessionOverrideUserId;
    }

    // The stored id can be stale after an adopt or a clear. Both set the
    // override, so this is a safety net: do not cache or return a stale id.
    if (generation !== identityGeneration) {
      sessionUserId = generateRandomUserId();

      return sessionUserId;
    }

    if (storedId) {
      sessionUserId = storedId;

      return storedId;
    }

    const newId = generateRandomUserId();

    // Do not write a random id over an id that an adopt wrote meanwhile.
    if (generation !== identityGeneration) {
      sessionUserId = newId;

      return newId;
    }

    try {
      await AsyncStorage.setItem(STORAGE_KEYS.METRICS_USER_ID, newId);

      sessionUserId = newId;

      return newId;
    } catch (setError) {
      // Session-only fallback is in place, but if AsyncStorage
      // rejects writes in production, every launch generates a
      // fresh session ID and we lose cross-session analytics +
      // Sentry user correlation. Warn so we have a breadcrumb
      // signal of that drift without flooding Sentry (this fires
      // at most once per launch).
      logger.warn(
        DEBUG_CONFIG.LOG_PREFIX,
        "Failed to persist user ID, using session-only",
        setError,
      );

      sessionUserId = newId;

      return newId;
    }
  } catch (getError) {
    logger.error(
      DEBUG_CONFIG.LOG_PREFIX,
      "AsyncStorage completely failed",
      getError,
    );

    // Return cached session ID if available
    if (sessionUserId) {
      logger.debug(DEBUG_CONFIG.LOG_PREFIX, "Using cached session user ID");

      return sessionUserId;
    }

    // Generate new session-only ID as last resort
    sessionUserId = generateRandomUserId();
    logger.debug(DEBUG_CONFIG.LOG_PREFIX, "Generated new session-only user ID");

    return sessionUserId;
  }
};

// -----------------------------------------------------------------------------
// USER IDENTIFICATION
// -----------------------------------------------------------------------------

// Track last identified user to prevent duplicate identification
let lastIdentifiedUserId: string | null = null;

/**
 * Identifies the user with analytics providers.
 * Handles graceful fallbacks if analytics is disabled or not initialized.
 */
export const identifyUser = async (): Promise<void> => {
  const {
    isEnabled,
    setUserId,
    userId: currentUserId,
  } = useAnalyticsStore.getState();

  if (!isInitialized()) {
    return;
  }

  if (!isEnabled) {
    // No consent: the Amplitude SDK must not hold the wallet id. setOptOut
    // stops event uploads, but the Experiment client
    // (initializeWithAmplitudeAnalytics) reads the SDK user id and sends it
    // with each flag fetch. The SDK also persists the id across launches.
    // Reset the dedup, so the id goes back when consent returns.
    lastIdentifiedUserId = null;
    try {
      amplitude.setUserId(undefined);
    } catch (amplitudeError) {
      logger.warn(
        DEBUG_CONFIG.LOG_PREFIX,
        "Failed to clear the Amplitude user ID",
        amplitudeError,
      );
    }

    return;
  }

  const generation = identityGeneration;

  try {
    const userId = await getUserId();

    // An adopt or a clear ran while the id was read. That call identifies
    // with the newer id, so do not apply this stale one.
    if (generation !== identityGeneration) {
      return;
    }

    // Analytics turned off while the id was read. The opt-out call already
    // cleared the Amplitude user id, so do not set it again.
    if (!useAnalyticsStore.getState().isEnabled) {
      return;
    }

    // Skip if we already identified this user recently
    if (lastIdentifiedUserId === userId && currentUserId === userId) {
      return;
    }

    try {
      // Amplitude merges anonymous (device-only) events into the first user
      // id it sees, but never merges two user ids. Thus send a user id only
      // when it is the wallet id. Before the wallet exists, events stay
      // anonymous. This also clears a random placeholder id that older
      // versions persisted in the SDK storage. Do NOT call amplitude.reset():
      // the device id must stay the same so Amplitude can merge.
      //
      // Call setUserId every time, and do not compare with
      // amplitude.getUserId(). Before the async init ends, the getter returns
      // undefined, but init later restores the saved id. The SDK queues
      // setUserId until init ends, so a queued clear wins.
      amplitude.setUserId(isWalletUserId(userId) ? userId : undefined);

      // The store id feeds Sentry, which keeps the per-install id.
      setUserId(userId);

      lastIdentifiedUserId = userId;

      logger.debug(DEBUG_CONFIG.LOG_PREFIX, `✅ User identified: ${userId}`);
    } catch (amplitudeError) {
      // Update the local store so other consumers see the resolved
      // user ID, but do NOT mark the user as identified - leaving
      // `lastIdentifiedUserId` unchanged means the next identifyUser
      // call retries the Amplitude side instead of being skipped by
      // the dedup check. Otherwise a single Amplitude failure breaks
      // user attribution for the rest of the session.
      setUserId(userId);

      // Warn so a downstream captured event can pick up this
      // breadcrumb. info would be a no-op on production builds.
      logger.warn(
        DEBUG_CONFIG.LOG_PREFIX,
        "Failed to set user ID in Amplitude, but stored locally",
        amplitudeError,
        { userId },
      );
    }
  } catch (userIdError) {
    logger.error(
      DEBUG_CONFIG.LOG_PREFIX,
      "Failed to get user ID for identification",
      {
        userIdError,
        analyticsEnabled: isEnabled,
      },
    );
  }
};

/**
 * Adopts a wallet id as the canonical analytics/Sentry user id: persists it,
 * then sends it to Amplitude (consent-gated in identifyUser). Onboarding
 * calls this as soon as the new wallet exists, before `onboarding.completed`,
 * so onboarding and post-onboarding events share one Amplitude user. The
 * unlock reconcile calls it too, with `expectedGeneration`: if an adopt or a
 * clear ran after the reconcile started, the reconcile result is stale and is
 * dropped (for example, a wipe during the reconcile). Never throws.
 */
export const adoptWalletUserId = (
  walletUserId: string,
  { expectedGeneration }: { expectedGeneration?: number } = {},
): Promise<void> =>
  runExclusive(async () => {
    if (
      expectedGeneration !== undefined &&
      expectedGeneration !== identityGeneration
    ) {
      return;
    }

    identityGeneration += 1;
    sessionOverrideUserId = walletUserId;
    sessionUserId = walletUserId;

    try {
      await AsyncStorage.setItem(STORAGE_KEYS.METRICS_USER_ID, walletUserId);
    } catch (setError) {
      logger.warn(
        DEBUG_CONFIG.LOG_PREFIX,
        "Failed to persist wallet user ID; identifying for this session only",
        setError,
      );
    }

    await identifyUser();
  });

/**
 * Forgets the wallet id when the wallet is wiped, so the next wallet's
 * onboarding is not sent under the erased wallet's Amplitude user. Clears
 * only the user id. It does not call amplitude.reset(), so the device id
 * stays the same. Never throws.
 *
 * A fresh random id replaces the erased id at once, as the session override,
 * before any storage call. Thus a read during or after the storage update
 * cannot return the erased id, and an identify or a reconcile that is still
 * in flight drops its stale result (see identityGeneration). The fresh id
 * then replaces the erased id in storage. If that write fails, the override
 * keeps the fresh id for the rest of the session.
 */
export const clearWalletUserId = (): Promise<void> =>
  runExclusive(async () => {
    const freshUserId = generateRandomUserId();

    identityGeneration += 1;
    sessionOverrideUserId = freshUserId;
    sessionUserId = freshUserId;
    lastIdentifiedUserId = null;
    useAnalyticsStore.getState().setUserId(null);

    try {
      // Unconditional: the getter can return undefined before the async init
      // ends (see identifyUser). The SDK queues the call until init ends.
      if (isInitialized()) {
        amplitude.setUserId(undefined);
      }
    } catch (amplitudeError) {
      logger.warn(
        DEBUG_CONFIG.LOG_PREFIX,
        "Failed to clear the Amplitude user ID",
        amplitudeError,
      );
    }

    try {
      await AsyncStorage.setItem(STORAGE_KEYS.METRICS_USER_ID, freshUserId);
    } catch (setError) {
      // The erased wallet id can still be in storage. The override keeps the
      // fresh id, so later reads in this session do not restore it.
      logger.warn(
        DEBUG_CONFIG.LOG_PREFIX,
        "Failed to replace the wallet user ID; using a session-only ID",
        setError,
      );
    }
  });
