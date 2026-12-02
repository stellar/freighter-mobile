import {
  dismissPromoBanner,
  getDismissedPromoBannerIds,
} from "helpers/promoBannerDismissal";
import { create } from "zustand";

interface PromoBannerDismissalState {
  // Null until the stored set has been read, and after a failed read. Either
  // way no banner shows.
  dismissedIds: string[] | null;
  loadDismissedIds: () => Promise<void>;
  /**
   * Hides the banner at once and saves the dismissal.
   *
   * @returns Whether the dismissal was saved
   */
  dismiss: (id: string) => Promise<boolean>;
}

export const usePromoBannerDismissalStore = create<PromoBannerDismissalState>()(
  (set, get) => ({
    dismissedIds: null,

    loadDismissedIds: async () => {
      const stored = await getDismissedPromoBannerIds();
      if (stored === null) {
        return;
      }
      // Keeps an id dismissed while this read was in flight.
      const current = get().dismissedIds ?? [];
      set({ dismissedIds: [...new Set([...stored, ...current])] });
    },

    dismiss: async (id) => {
      const current = get().dismissedIds ?? [];
      if (!current.includes(id)) {
        set({ dismissedIds: [...current, id] });
      }

      return dismissPromoBanner(id);
    },
  }),
);

/** Whether a banner is hidden. True while the stored set is unknown. */
export const isPromoBannerDismissed = (
  dismissedIds: string[] | null,
  id: string,
): boolean => dismissedIds === null || dismissedIds.includes(id);
