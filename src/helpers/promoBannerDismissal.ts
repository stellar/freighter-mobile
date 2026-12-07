import { STORAGE_KEYS } from "config/constants";
import { logger } from "config/logger";
import { dataStorage } from "services/storage/storageFactory";

const LOG_TAG = "promoBannerDismissal";

// A stored value that is not a list of ids reads as an empty set, and the
// next dismissal replaces it.
const parseIds = (stored: string | null): string[] => {
  if (!stored) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(stored);

    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch (error) {
    return [];
  }
};

/**
 * The ids of the remote banners the user closed. The set is per install: it
 * is shared by every account and network, and a wallet wipe keeps it. Ids of
 * flags that no longer exist stay in it.
 *
 * Returns null when storage cannot be read. Callers treat that as every banner being
 * dismissed, so a storage error cannot bring a closed banner back.
 */
export const getDismissedPromoBannerIds = async (): Promise<
  string[] | null
> => {
  try {
    return parseIds(
      await dataStorage.getItem(STORAGE_KEYS.DISMISSED_PROMO_BANNER_IDS),
    );
  } catch (error) {
    logger.error(LOG_TAG, "Failed to read dismissed banners", error);

    return null;
  }
};

// A dismissal reads the whole set and writes it back. Run them one at a time
// so that two banners closed together don't overwrite each other.
let dismissalQueue: Promise<unknown> = Promise.resolve();

const withDismissalLock = <T>(fn: () => Promise<T>): Promise<T> => {
  const result = dismissalQueue.then(fn);
  dismissalQueue = result.catch(() => undefined);

  return result;
};

/**
 * Adds a banner id to the dismissed set.
 *
 * @returns Whether the dismissal was saved
 */
export const dismissPromoBanner = (id: string): Promise<boolean> =>
  withDismissalLock(async () => {
    try {
      const ids = parseIds(
        await dataStorage.getItem(STORAGE_KEYS.DISMISSED_PROMO_BANNER_IDS),
      );
      if (!ids.includes(id)) {
        await dataStorage.setItem(
          STORAGE_KEYS.DISMISSED_PROMO_BANNER_IDS,
          JSON.stringify([...ids, id]),
        );
      }

      return true;
    } catch (error) {
      logger.error(LOG_TAG, "Failed to save banner dismissal", error);

      return false;
    }
  });
