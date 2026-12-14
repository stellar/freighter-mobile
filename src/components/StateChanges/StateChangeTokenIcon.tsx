import { TokenLegitimacy } from "components/StateChanges/types";
import { TokenIcon } from "components/TokenIcon";
import Icon from "components/sds/Icon";
import { NATIVE_TOKEN_CODE, NETWORKS } from "config/constants";
import { Token, TokenTypeWithCustomToken } from "config/types";
import { getNativeContractDetails } from "helpers/soroban";
import useColors from "hooks/useColors";
import React, { useMemo } from "react";
import { View } from "react-native";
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

const BADGE_ICON_SIZE = 8;

const LegitimacyBadge: React.FC<{ legitimacy: TokenLegitimacy }> = ({
  legitimacy,
}) => {
  const { themeColors } = useColors();

  const badges = {
    [TokenLegitimacy.VERIFIED]: {
      Glyph: Icon.Check,
      background: themeColors.green[9],
    },
    [TokenLegitimacy.SUSPICIOUS]: {
      Glyph: Icon.AlertTriangle,
      background: themeColors.amber[9],
    },
    [TokenLegitimacy.MALICIOUS]: {
      Glyph: Icon.AlertCircle,
      background: themeColors.red[9],
    },
  };
  const { Glyph, background } = badges[legitimacy];

  return (
    <View
      testID={`state-change-token-${legitimacy}`}
      className="absolute bottom-[-2px] right-[-2px] w-[12px] h-[12px] rounded-full items-center justify-center z-10"
      style={{ backgroundColor: background }}
    >
      <Glyph size={BADGE_ICON_SIZE} color={themeColors.white} />
    </View>
  );
};

interface StateChangeTokenIconProps {
  token: SimulatedToken;
  network: NETWORKS;
  /** The mark on the icon, when the token has one. */
  legitimacy?: TokenLegitimacy;
}

export const StateChangeTokenIcon: React.FC<StateChangeTokenIconProps> = ({
  token,
  network,
  legitimacy,
}) => {
  const iconToken = useMemo(
    () => toIconToken(token, network),
    [token, network],
  );

  return (
    <View className="relative z-0">
      <TokenIcon token={iconToken} size="sm" singleLetterFallback />
      {legitimacy && <LegitimacyBadge legitimacy={legitimacy} />}
    </View>
  );
};
