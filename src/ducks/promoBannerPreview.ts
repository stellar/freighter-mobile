import { PromoBanner } from "helpers/promoBanner";
import { create } from "zustand";

interface PromoBannerPreviewState {
  // The banner the development preview panel is showing, carrying its
  // preview id. Held here so the page preview route can draw it.
  banner: PromoBanner | null;
  // The language the preview shows the banner in.
  language: string;
  setPreview: (banner: PromoBanner | null) => void;
  setLanguage: (language: string) => void;
}

/**
 * State of the banner preview in the debug sheet. Only development builds
 * ever write to it.
 */
export const usePromoBannerPreviewStore = create<PromoBannerPreviewState>()(
  (set) => ({
    banner: null,
    language: "en",
    setPreview: (banner) => set({ banner }),
    setLanguage: (language) => set({ language }),
  }),
);
