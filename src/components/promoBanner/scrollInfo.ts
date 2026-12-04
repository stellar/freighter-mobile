import { useCallback, useRef } from "react";

export interface BannerScrollInfo {
  offsetY: number;
  contentHeight: number;
  viewportHeight: number;
}

/**
 * Collects a scroll view's sizes as they arrive and reports them once both
 * are known, so how much of the page is in view can be measured before the
 * first scroll event.
 */
export const useScrollInfoReporter = (
  onScrollInfo?: (info: BannerScrollInfo) => void,
) => {
  const scrollInfo = useRef<BannerScrollInfo>({
    offsetY: 0,
    contentHeight: 0,
    viewportHeight: 0,
  });

  return useCallback(
    (change: Partial<BannerScrollInfo>) => {
      scrollInfo.current = { ...scrollInfo.current, ...change };
      const { contentHeight, viewportHeight } = scrollInfo.current;
      if (contentHeight > 0 && viewportHeight > 0) {
        onScrollInfo?.(scrollInfo.current);
      }
    },
    [onScrollInfo],
  );
};
