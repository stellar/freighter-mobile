import { NETWORKS, STORAGE_KEYS } from "config/constants";
import { dataStorage } from "services/storage/storageFactory";

/**
 * Client-side funding state for one own account on one network.
 *
 * The key holds the network and the `account_id_hash`, never the G address.
 */
export interface FundingRecord {
  /**
   * Event state. Only results from the active-account fetch change it.
   * - not set: no active-account result yet
   * - unfunded: the last active-account result was unfunded
   * - pending: a transition to funded occurred, but consent dropped the event
   * - funded: the last active-account result was funded, and nothing is left
   *   to report
   */
  status?: "unfunded" | "pending" | "funded";
}

const getStorageKey = (network: NETWORKS, accountIdHash: string): string =>
  `${STORAGE_KEYS.ACCOUNT_FUNDING_RECORD_PREFIX}${network}:${accountIdHash}`;

/** Promise chains per storage key, so one read-modify-write runs at a time. */
const recordLocks = new Map<string, Promise<unknown>>();

const parseRecord = (raw: string | null): FundingRecord | null => {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as FundingRecord;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

/**
 * Reads one funding record from AsyncStorage.
 *
 * @returns The record, or null when there is none or it cannot be read
 */
export const loadFundingRecord = async (
  network: NETWORKS,
  accountIdHash: string,
): Promise<FundingRecord | null> =>
  parseRecord(await dataStorage.getItem(getStorageKey(network, accountIdHash)));

/** Writes one funding record to AsyncStorage. */
export const saveFundingRecord = async (
  network: NETWORKS,
  accountIdHash: string,
  record: FundingRecord,
): Promise<void> => {
  await dataStorage.setItem(
    getStorageKey(network, accountIdHash),
    JSON.stringify(record),
  );
};

/**
 * Runs `task` after every earlier task for the same record has finished.
 * AsyncStorage is asynchronous, so without this lock two parallel updates
 * could both read the old status and both emit the event.
 */
export const withFundingRecordLock = <T>(
  network: NETWORKS,
  accountIdHash: string,
  task: () => Promise<T>,
): Promise<T> => {
  const key = getStorageKey(network, accountIdHash);
  const previous = recordLocks.get(key) ?? Promise.resolve();
  const next = previous.then(task, task);
  const settled = next.catch(() => undefined);

  recordLocks.set(key, settled);
  settled.then(() => {
    if (recordLocks.get(key) === settled) {
      recordLocks.delete(key);
    }
  });

  return next;
};

/** Clears the in-memory state. For tests only. */
export const resetFundingRecordsCacheForTests = (): void => {
  recordLocks.clear();
};
