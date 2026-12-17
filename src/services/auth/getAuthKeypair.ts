import { Keypair } from "@stellar/stellar-sdk";
import { logger } from "config/logger";
import { getActiveMnemonicPhrase, isSessionAuthValid } from "ducks/auth";
import {
  getAuthKeypairCacheEpoch,
  getCachedAuthKeypair,
  setCachedAuthKeypairIfCurrent,
} from "services/auth/authKeypairCache";
import { deriveAuthKeypair } from "services/auth/deriveAuthKeypair";

// Dedupe concurrent first-derivations: the balances / prices / history calls
// that fire on unlock would otherwise each run a full PBKDF2 derivation. Shared
// while in flight, then dropped — the warm cache serves everything after.
// Scoped to the cache epoch: after an eviction (lock, logout, wipe), a new
// caller starts a fresh derivation and does not join the stale one.
let inFlight: { epoch: number; promise: Promise<Keypair | null> } | null = null;

/**
 * Returns the session's backend auth keypair, deriving and caching it on first
 * use. Total: never throws — any failure (keychain read, corrupt hash key,
 * invalid mnemonic) is logged and surfaced as `null` so request-layer callers
 * can fall back to unauthenticated rather than face an unhandled rejection.
 */
export const getAuthKeypair = async (): Promise<Keypair | null> => {
  try {
    // Cheap live-session gate (AUTHENTICATED + hash key present & not expired).
    // Runs on every path as defense-in-depth: it is the only guard on the warm
    // cache, and on the cold path it fails fast before the temp-store decrypt.
    if (!(await isSessionAuthValid())) return null;

    const cached = getCachedAuthKeypair();
    if (cached) return cached;

    const epoch = getAuthKeypairCacheEpoch();
    let current = inFlight;
    if (!current || current.epoch !== epoch) {
      current = {
        epoch,
        promise: (async () => {
          const mnemonic = await getActiveMnemonicPhrase();
          if (!mnemonic) return null;
          const { keypair } = await deriveAuthKeypair(mnemonic);
          // A lock or a wipe during the derivation evicts the cache. Then
          // the keypair is not written back, and the caller gets null.
          return setCachedAuthKeypairIfCurrent(keypair, epoch) ? keypair : null;
        })(),
      };
      inFlight = current;
    }
    try {
      return await current.promise;
    } finally {
      // Clear only this derivation. A newer one can have replaced it.
      if (inFlight === current) inFlight = null;
    }
  } catch (error) {
    logger.error("getAuthKeypair", "Failed to derive auth keypair", error);
    return null;
  }
};
