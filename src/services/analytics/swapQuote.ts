import type { SwapRoute } from "config/types";

/**
 * Which provider filled a swap, as `swap.completed` / `swap.failed` carry it
 * once the chosen route is in hand. `quote_source` because `source` on these
 * events is already the entry point; values are the backend's wire strings,
 * not the display names the Route sheet recases. The extension sends the same.
 * Quote-time attribution: the venues of the route the user reviewed, which a
 * LI.FI build may re-route before it executes.
 */
export const swapQuoteProps = (
  route: SwapRoute | null | undefined,
): { quote_source?: string; venues?: string[] } => {
  if (!route) {
    return {};
  }
  // Backend-v2 serialises a nil slice as null, not [].
  const venues: string[] = [];
  (route.paths ?? []).forEach((path) =>
    (path.hops ?? []).forEach((hop) => {
      if (!venues.includes(hop.venue)) {
        venues.push(hop.venue);
      }
    }),
  );
  return { quote_source: route.source, venues };
};
