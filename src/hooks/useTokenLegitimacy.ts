import {
  getTokenLegitimacy,
  getTokenScanId,
  isTokenVerified,
} from "components/StateChanges/helpers/tokenLegitimacy";
import { TokenLegitimacy } from "components/StateChanges/types";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import { useBlockaidTokenScansStore } from "ducks/blockaidTokenScans";
import { useVerifiedTokensStore } from "ducks/verifiedTokens";
import { isNativeContract } from "helpers/assetIdentity";
import { isMainnet } from "helpers/networks";
import { buildVerifiedTokenIds } from "helpers/verifiedTokenIds";
import { useEffect, useMemo, useState } from "react";
import { SimulatedToken } from "services/simulateStateChanges/types";

export const TOKEN_LEGITIMACY_TIMEOUT_MS = 3000;

type LegitimacyByTokenId = Map<string, TokenLegitimacy>;

const NO_MARKS: LegitimacyByTokenId = new Map();

interface UseTokenLegitimacyResult {
  /** The mark of each token, by token id. A token without a mark is absent. */
  legitimacy: LegitimacyByTokenId;
  isLoading: boolean;
}

/**
 * The legitimacy mark of each token, from the token scan and the verified
 * token lists. Tokens get no mark on a network the scan does not cover, or
 * when the answer does not come in time.
 */
export const useTokenLegitimacy = (
  tokens: SimulatedToken[],
  network: NETWORKS,
): UseTokenLegitimacyResult => {
  const [settled, setSettled] = useState<{
    key: string;
    legitimacy: LegitimacyByTokenId;
  } | null>(null);

  const checkedTokens = useMemo(
    () =>
      isMainnet(network)
        ? tokens.filter(
            (token) =>
              !isNativeContract(
                token.token_id,
                mapNetworkToNetworkDetails(network).networkPassphrase,
              ),
          )
        : [],
    [tokens, network],
  );

  const key = useMemo(
    () =>
      `${network}:${checkedTokens
        .map((token) => token.token_id)
        .sort()
        .join(",")}`,
    [checkedTokens, network],
  );

  useEffect(() => {
    if (checkedTokens.length === 0) return undefined;

    let isSettled = false;
    const controller = new AbortController();
    const settle = (legitimacy: LegitimacyByTokenId) => {
      if (isSettled) return;
      isSettled = true;
      setSettled({ key, legitimacy });
    };
    const timer = setTimeout(() => {
      settle(NO_MARKS);
      controller.abort();
    }, TOKEN_LEGITIMACY_TIMEOUT_MS);

    const load = async () => {
      const scanIds = new Map<string, string>();
      checkedTokens.forEach((token) => {
        const scanId = getTokenScanId(token, network);
        if (scanId) scanIds.set(token.token_id, scanId);
      });

      const [scans, verifiedTokens] = await Promise.all([
        useBlockaidTokenScansStore.getState().scanBulkWithCache({
          addressList: [...scanIds.values()],
          network,
          signal: controller.signal,
        }),
        // Without the lists no token gets the positive mark.
        useVerifiedTokensStore
          .getState()
          .getVerifiedTokens({ network })
          .catch(() => []),
      ]);

      const verifiedIds = buildVerifiedTokenIds(verifiedTokens ?? []);
      const legitimacy: LegitimacyByTokenId = new Map();
      checkedTokens.forEach((token) => {
        const scanId = scanIds.get(token.token_id);
        const mark = getTokenLegitimacy({
          scanResultType: scanId
            ? scans.results?.[scanId]?.result_type
            : undefined,
          isVerified: isTokenVerified(verifiedIds, token, network),
        });
        if (mark) legitimacy.set(token.token_id, mark);
      });

      return legitimacy;
    };

    load()
      .then(settle)
      .catch(() => settle(NO_MARKS))
      .finally(() => clearTimeout(timer));

    return () => {
      isSettled = true;
      clearTimeout(timer);
      controller.abort();
    };
    // The key stands for the tokens and the network.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (checkedTokens.length === 0) {
    return { legitimacy: NO_MARKS, isLoading: false };
  }

  return settled?.key === key
    ? { legitimacy: settled.legitimacy, isLoading: false }
    : { legitimacy: NO_MARKS, isLoading: true };
};
