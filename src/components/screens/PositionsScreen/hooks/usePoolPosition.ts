import { toPositionTokenRows } from "components/screens/PositionsScreen/helpers/positionRows";
import { useAccountPositions } from "components/screens/PositionsScreen/hooks/useAccountPositions";
import { useArePositionsAvailable } from "components/screens/PositionsScreen/hooks/useEarnAvailability";
import {
  useBlendCatalogs,
  usePositionsRefresh,
} from "components/screens/PositionsScreen/hooks/usePositionsRefresh";
import { mapNetworkToNetworkDetails } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import useGetActiveAccount from "hooks/useGetActiveAccount";
import { useMemo } from "react";

/**
 * One pool's position on the active account and network, for the pool and
 * token position screens. It keeps the positions and the Blend catalogs (a
 * pool's status, a token's Deposit) fresh while the screen is focused, as
 * Home does, and returns the pool's position and its supplied tokens' rows:
 * null and none until a read has them, or once a refresh drops the pool.
 */
export const usePoolPosition = (poolId: string) => {
  const { account } = useGetActiveAccount();
  const network = useAuthenticationStore((state) => state.network);
  const networkDetails = useMemo(
    () => mapNetworkToNetworkDetails(network),
    [network],
  );
  const isAvailable = useArePositionsAvailable();
  usePositionsRefresh({ publicKey: account?.publicKey, network, isAvailable });
  useBlendCatalogs({ network, isNeeded: isAvailable });

  const { positions, hasLoaded } = useAccountPositions();
  const position = positions.find((pool) => pool.poolId === poolId) ?? null;
  const rows = useMemo(
    () => (position ? toPositionTokenRows({ position, networkDetails }) : []),
    [position, networkDetails],
  );

  return {
    account,
    network,
    networkDetails,
    /** Positions are on for this network (see `useArePositionsAvailable`). */
    isAvailable,
    /** A read of this account's positions has succeeded at least once. */
    hasLoaded,
    position,
    rows,
  };
};
