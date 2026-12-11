import { TokenIcon } from "components/TokenIcon";
import { NATIVE_TOKEN_CODE, NETWORKS } from "config/constants";
import { Token, TokenTypeWithCustomToken } from "config/types";
import { getNativeContractDetails } from "helpers/soroban";
import React, { useMemo } from "react";
import { SimulatedToken } from "services/simulateStateChanges/types";

/** The token shape the app's icon component takes. */
export const toIconToken = (
  token: SimulatedToken,
  network: NETWORKS,
): Token => {
  if (token.token_id === getNativeContractDetails(network).contract) {
    return { type: TokenTypeWithCustomToken.NATIVE, code: NATIVE_TOKEN_CODE };
  }

  const code = token.code || token.symbol || token.name || "";
  if (token.issuer) {
    return { code, issuer: { key: token.issuer } };
  }

  return {
    code,
    issuer: { key: token.token_id },
    type: TokenTypeWithCustomToken.CUSTOM_TOKEN,
  };
};

interface StateChangeTokenIconProps {
  token: SimulatedToken;
  network: NETWORKS;
}

export const StateChangeTokenIcon: React.FC<StateChangeTokenIconProps> = ({
  token,
  network,
}) => {
  const iconToken = useMemo(
    () => toIconToken(token, network),
    [token, network],
  );

  return <TokenIcon token={iconToken} size="sm" singleLetterFallback />;
};
