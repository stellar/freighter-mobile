import { TokenIcon } from "components/TokenIcon";
import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import { Balance, Token } from "config/types";
import { formatTokenForDisplay } from "helpers/formatAmount";
import React from "react";
import { View } from "react-native";

/**
 * One row of the Sell/Receive summary on the swap review sheet, and the
 * deposited or withdrawn token's row on Earn's Reviews.
 *
 * `iconUrl` lets non-held tokens (destination side) reuse their search-row
 * logo. `isMalicious` takes precedence over `isSuspicious` for the badge
 * colour. Without a `fiatString` the row has no fiat line: a withdrawal of a
 * token with no price.
 */
export const SwapReviewTokenRow: React.FC<{
  token: Token | Balance;
  amount: string;
  symbol: string;
  fiatString?: string;
  iconUrl?: string;
  isMalicious?: boolean;
  isSuspicious?: boolean;
}> = ({
  token,
  amount,
  symbol,
  fiatString,
  iconUrl,
  isMalicious,
  isSuspicious,
}) => (
  <View className="w-full flex-row items-center gap-4">
    <View className="relative">
      <TokenIcon token={token} iconUrl={iconUrl} />
      {(isMalicious || isSuspicious) && (
        <View className="absolute bottom-0 right-0 w-4 h-4 items-center justify-center z-10">
          <Icon.AlertCircle
            size={8}
            testID="alert-icon"
            themeColor={isMalicious ? "red" : "amber"}
            withBackground
          />
        </View>
      )}
    </View>
    <View className="flex-1">
      <Text lg medium primary>
        {formatTokenForDisplay(amount, symbol)}
      </Text>
      {fiatString !== undefined && (
        <Text sm medium secondary>
          {fiatString}
        </Text>
      )}
    </View>
  </View>
);
