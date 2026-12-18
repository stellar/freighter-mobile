import { StrKey } from "@stellar/stellar-sdk";
import { getSupplyRowIdentity } from "components/screens/PositionsScreen/helpers/positionRows";
import { useAccountPositions } from "components/screens/PositionsScreen/hooks/useAccountPositions";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import { useBalancesStore } from "ducks/balances";
import { useTokenIconsStore } from "ducks/tokenIcons";
import { useEffect } from "react";

/**
 * Looks up the icons of the classic tokens the account supplies but doesn't
 * hold, as when it removed a token's trustline after depositing it. Only the
 * balances' icons are fetched elsewhere, so without this those tokens show no
 * icon on Positions, nor in the Add Token sheet Withdraw opens for a missing
 * trustline. Native XLM and Soroban-only tokens have no classic issuer to
 * look up. The icon store returns a cached icon without fetching.
 *
 * Home calls it once: it stays mounted under the pool and token screens,
 * which read the same positions.
 */
export const usePositionTokenIcons = (network: NETWORKS) => {
  const { positions } = useAccountPositions();
  const balances = useBalancesStore((state) => state.balances);
  const fetchIconUrl = useTokenIconsStore((state) => state.fetchIconUrl);

  useEffect(() => {
    const networkDetails = mapNetworkToNetworkDetails(network);
    const seen = new Set<string>();

    positions.forEach((position) => {
      (position.supply || []).forEach((row) => {
        const { code, issuer, isNative } = getSupplyRowIdentity(
          row,
          networkDetails,
        );
        if (isNative || !issuer || !StrKey.isValidEd25519PublicKey(issuer)) {
          return;
        }
        const id = `${code}:${issuer}`;
        if (seen.has(id) || balances[id]) {
          return;
        }
        seen.add(id);
        fetchIconUrl({ token: { code, issuer: { key: issuer } }, network });
      });
    });
  }, [positions, balances, network, fetchIconUrl]);
};
