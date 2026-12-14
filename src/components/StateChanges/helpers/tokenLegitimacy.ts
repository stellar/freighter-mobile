import { Asset } from "@stellar/stellar-sdk";
import { TokenLegitimacy } from "components/StateChanges/types";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import { getNativeContractDetails } from "helpers/soroban";
import { isTokenInVerifiedIds } from "helpers/verifiedTokenIds";
import { SECURITY_LEVEL_MAP, SecurityLevel } from "services/blockaid/constants";
import { SimulatedToken } from "services/simulateStateChanges/types";

export const isNativeToken = (
  token: SimulatedToken,
  network: NETWORKS,
): boolean => token.token_id === getNativeContractDetails(network).contract;

/**
 * True when the token is the contract of the classic asset its code and
 * issuer name. A code and issuer that do not lead back to the token's own
 * contract are not trusted.
 */
const isClassicAsset = (token: SimulatedToken, network: NETWORKS): boolean => {
  if (!token.code || !token.issuer) return false;

  try {
    const { networkPassphrase } = mapNetworkToNetworkDetails(network);

    return (
      new Asset(token.code, token.issuer).contractId(networkPassphrase) ===
      token.token_id
    );
  } catch {
    return false;
  }
};

/** The id the token scan knows the token by, or null when it has none. */
export const getTokenScanId = (
  token: SimulatedToken,
  network: NETWORKS,
): string | null => {
  if (isNativeToken(token, network)) return null;
  if (isClassicAsset(token, network)) return `${token.code}-${token.issuer}`;

  const code = token.symbol || token.name;

  return code ? `${code}-${token.token_id}` : null;
};

/** True when the verified token lists vouch for this exact token. */
export const isTokenVerified = (
  verifiedIds: Set<string>,
  token: SimulatedToken,
  network: NETWORKS,
): boolean => {
  const tokenCode = token.code || token.symbol || "";

  if (isTokenInVerifiedIds(verifiedIds, { tokenCode, issuer: token.token_id }))
    return true;

  return (
    isClassicAsset(token, network) &&
    isTokenInVerifiedIds(verifiedIds, {
      tokenCode,
      issuer: token.issuer ?? "",
    })
  );
};

/**
 * The mark a token gets. A warning from the scan always wins. The positive
 * mark needs both a benign scan and a place on a verified list. Anything else,
 * a missing scan included, gets no mark.
 */
export const getTokenLegitimacy = ({
  scanResultType,
  isVerified,
}: {
  scanResultType?: string;
  isVerified: boolean;
}): TokenLegitimacy | undefined => {
  const level = scanResultType
    ? SECURITY_LEVEL_MAP[scanResultType as keyof typeof SECURITY_LEVEL_MAP]
    : undefined;

  if (level === SecurityLevel.MALICIOUS) return TokenLegitimacy.MALICIOUS;
  if (level === SecurityLevel.SUSPICIOUS) return TokenLegitimacy.SUSPICIOUS;
  if (level === SecurityLevel.SAFE && isVerified)
    return TokenLegitimacy.VERIFIED;

  return undefined;
};
