import { Keypair } from "@stellar/stellar-sdk";

// In-memory only — never persisted. Freshness enforced by explicit eviction
// (logout / soft-lock / wipe) plus the AUTHENTICATED+hash-TTL gate in getAuthKeypair.
let cache: Keypair | null = null;

// Goes up on each eviction. A derivation reads it before it starts and
// writes its keypair only if no eviction ran meanwhile (for example, a lock
// during the derivation).
let epoch = 0;

export const getCachedAuthKeypair = (): Keypair | null => cache;
export const setCachedAuthKeypair = (kp: Keypair): void => {
  cache = kp;
};

/** The current eviction epoch. Pass it to setCachedAuthKeypairIfCurrent. */
export const getAuthKeypairCacheEpoch = (): number => epoch;

/**
 * Writes the keypair only if no eviction ran after `expectedEpoch` was read.
 * Returns true if it wrote the keypair.
 */
export const setCachedAuthKeypairIfCurrent = (
  kp: Keypair,
  expectedEpoch: number,
): boolean => {
  if (expectedEpoch !== epoch) {
    return false;
  }

  cache = kp;

  return true;
};

export const clearAuthKeypairCache = (): void => {
  epoch += 1;
  cache = null;
};
