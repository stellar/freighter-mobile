import BigNumber from "bignumber.js";
import { TokenIcon } from "components/TokenIcon";
import {
  formatRate,
  getEarnOptionToken,
} from "components/screens/EarnScreen/helpers";
import { EarnTokenOption } from "components/screens/EarnScreen/hooks/useEarnTokens";
import { Text } from "components/sds/Typography";
import { formatTokenForDisplay } from "helpers/formatAmount";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React from "react";
import { TouchableOpacity, View } from "react-native";

export interface EarnTokenRowProps {
  option: EarnTokenOption;
  onPress: () => void;
  /** Forwarded to the row's TouchableOpacity so e2e flows can tap a specific token. */
  testID?: string;
  /**
   * The balance to show when it isn't the token's total: for XLM, what is
   * spendable once the minimum balance and the fee are set aside. Defaults
   * to `option.total`.
   */
  amount?: string;
  /**
   * A row that can't be picked, as in a frozen pool: no tap, the icon at half
   * strength and a grey rate. The card and its text stay as they are.
   */
  isDisabled?: boolean;
}

/**
 * The pool's headline rate as a pill: "16.94% APY" in success green on a
 * pale green fill. Shared by the token picker and the Earn swap sheet.
 *
 * A null rate means the pool oracle has no fresh price. The pill then reads
 * "-- APY" in neutral grays rather than green, so an unknown rate is never
 * dressed up as a yield, and without the asterisk that ties a rate to the
 * picker's footnote. On a row that can't be picked, the rate is grey too.
 */
export const EarnApyPill: React.FC<{
  apy: number | null;
  isDisabled?: boolean;
  testID?: string;
}> = ({ apy, isDisabled = false, testID }) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const isKnown = apy !== null;
  const isGreen = isKnown && !isDisabled;

  const getBackgroundColor = () => {
    if (isDisabled) {
      return themeColors.state.secondary;
    }
    return isKnown ? themeColors.green[4] : themeColors.background.secondary;
  };

  return (
    <View
      className="items-center justify-center rounded-full px-[12px] py-[4px]"
      style={{ backgroundColor: getBackgroundColor() }}
      testID={testID}
    >
      <Text
        xs
        medium
        color={isGreen ? themeColors.green[11] : themeColors.text.secondary}
      >
        {t(
          isKnown ? "earnTokenPicker.apyPill" : "earnTokenPicker.apyPillNoRate",
          { rate: formatRate(apy) },
        )}
      </Text>
    </View>
  );
};

/**
 * Single row for the Earn token picker: icon + display name + balance on the
 * left, the pool's headline APY pill on the right, on a tertiary card.
 */
export const EarnTokenRow: React.FC<EarnTokenRowProps> = ({
  option,
  onPress,
  testID,
  amount = option.total,
  isDisabled = false,
}) => {
  // The held balance's token, or for a zero-balance row a token keyed the way
  // the icon cache keys it (see `getEarnOptionToken`).
  const token = getEarnOptionToken(option);

  // The token's display name ("Stellar Lumens" for native XLM, otherwise the
  // code) is the primary line. Zero-balance rows have no `balance` to read it
  // from, so they name it the same way themselves.
  const primaryText =
    option.balance?.displayName ??
    (option.isNative ? "Stellar Lumens" : option.code);

  // A zero balance reads "0 EURC" rather than `formatTokenForDisplay`'s
  // "0.00 EURC".
  const balanceText = new BigNumber(amount).gt(0)
    ? formatTokenForDisplay(amount, option.code)
    : `0 ${option.code}`;

  return (
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.7}
      className="flex-row items-center gap-[16px] rounded-[16px] bg-background-tertiary px-[16px] py-[12px]"
    >
      <View style={isDisabled ? { opacity: 0.5 } : undefined}>
        <TokenIcon token={token} />
      </View>
      <View className="flex-1">
        <Text md primary medium numberOfLines={1}>
          {primaryText}
        </Text>
        <Text sm secondary medium numberOfLines={1}>
          {balanceText}
        </Text>
      </View>
      <EarnApyPill apy={option.apy} isDisabled={isDisabled} />
    </TouchableOpacity>
  );
};

export default EarnTokenRow;
