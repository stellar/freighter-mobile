import { useNetworkStore } from "ducks/networkInfo";
import { useEffect, useRef } from "react";

/**
 * Calls `onReconnect` once each time the connection goes from offline back
 * online. Never on mount, and not for other network updates while online.
 */
export const useRefreshOnReconnect = (onReconnect: () => void) => {
  const isOffline = useNetworkStore((state) => state.isOffline);
  const wasOffline = useRef(isOffline);
  const latestCallback = useRef(onReconnect);
  latestCallback.current = onReconnect;

  useEffect(() => {
    if (wasOffline.current && !isOffline) {
      latestCallback.current();
    }
    wasOffline.current = isOffline;
  }, [isOffline]);
};
