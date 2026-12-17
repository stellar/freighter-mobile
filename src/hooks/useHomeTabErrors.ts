import { HomeErrorTab } from "components/screens/HomeScreen/HomeTabErrorPanel";
import { useAccountPositions } from "components/screens/PositionsScreen/hooks/useAccountPositions";
import { useArePositionsAvailable } from "components/screens/PositionsScreen/hooks/useEarnAvailability";
import { useAuthenticationStore } from "ducks/auth";
import { balancesKeyFor, useBalancesStore } from "ducks/balances";
import { collectiblesKeyFor, useCollectiblesStore } from "ducks/collectibles";
import useGetActiveAccount from "hooks/useGetActiveAccount";
import { useMemo } from "react";

export type HomeTabErrors = Record<HomeErrorTab, boolean>;

/**
 * Which Home tabs show their error panel: the ones whose data never loaded for
 * the active account and network, and failed. Each store holds its `error`
 * only until a read succeeds for that key, so a failed refresh over good data
 * never shows up here.
 */
export const useHomeTabErrors = (): HomeTabErrors => {
  const { account } = useGetActiveAccount();
  const network = useAuthenticationStore((state) => state.network);
  const publicKey = account?.publicKey;

  const balancesError = useBalancesStore((state) => state.error);
  const balancesErrorKey = useBalancesStore((state) => state.errorKey);
  const collectiblesError = useCollectiblesStore((state) => state.error);
  const collectiblesFetchedKey = useCollectiblesStore(
    (state) => state.fetchedKey,
  );
  const arePositionsAvailable = useArePositionsAvailable();
  const { error: positionsError } = useAccountPositions();

  const tokens =
    !!publicKey &&
    balancesError != null &&
    balancesErrorKey === balancesKeyFor(publicKey, network);
  const positions = arePositionsAvailable && positionsError != null;
  const collectibles =
    !!publicKey &&
    collectiblesError != null &&
    collectiblesFetchedKey === collectiblesKeyFor(publicKey, network);

  return useMemo(
    () => ({ tokens, positions, collectibles }),
    [tokens, positions, collectibles],
  );
};
