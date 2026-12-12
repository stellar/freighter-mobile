import { BlendPoolIcon } from "components/screens/EarnScreen/components/BlendPoolIcon";
import {
  formatAccountUsd,
  formatRate,
} from "components/screens/EarnScreen/helpers";
import { useGainColor } from "components/screens/PositionsScreen/components/PositionParts";
import {
  formatGainBadge,
  getGainTone,
  getPositionPoolName,
} from "components/screens/PositionsScreen/helpers/positionFigures";
import { getPoolPositionSummary } from "components/screens/PositionsScreen/helpers/positionSummaries";
import Icon from "components/sds/Icon";
import { Text, tightLineHeight } from "components/sds/Typography";
import { BlendPoolPosition } from "config/blendTypes";
import { NO_FIAT_VALUE } from "helpers/formatAmount";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React from "react";
import { TouchableOpacity, View } from "react-native";

const ICON_SIZE = 40;
/** Blend's app icon rounds at 19% of its size. */
const ICON_RADIUS = 7.6;
const ACCENT_WIDTH = 3;

const FROZEN_ICON_SIZE = 14;

interface PoolPositionCardProps {
  position: BlendPoolPosition;
  /** The pool takes no deposits: a "Frozen" badge on the card's right. */
  isFrozen?: boolean;
  /**
   * The pool is frozen and limits withdrawals of a token the account holds
   * there: the badge says "Restricted" in place of "Frozen".
   */
  isRestricted?: boolean;
  onPress: (position: BlendPoolPosition) => void;
}

/**
 * One pool the account supplies to, on Home's Positions tab: the pool and its
 * provider, what the account holds there, its gain on principal, and the
 * pool's net APY, on a card with a blue edge. Unknown figures read "--",
 * never zero or a missing badge. A frozen pool's card says so, and says
 * "Restricted" instead when the pool also limits a withdrawal.
 */
export const PoolPositionCard: React.FC<PoolPositionCardProps> = ({
  position,
  isFrozen = false,
  isRestricted = false,
  onPress,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const gainColor = useGainColor();
  const summary = getPoolPositionSummary(position);
  const gainBadge = formatGainBadge(summary.gainPercent);

  return (
    <TouchableOpacity
      onPress={() => onPress(position)}
      activeOpacity={0.7}
      accessibilityRole="button"
      className="flex-row items-center gap-[12px] overflow-hidden px-[16px] py-[12px]"
      style={{
        backgroundColor: themeColors.background.secondary,
        borderTopLeftRadius: 8,
        borderBottomLeftRadius: 8,
        borderTopRightRadius: 16,
        borderBottomRightRadius: 16,
      }}
      testID={`pool-card-${position.poolId}`}
    >
      <View
        className="absolute bottom-0 left-0 top-0"
        style={{ width: ACCENT_WIDTH, backgroundColor: themeColors.lilac[9] }}
      />
      <View className="flex-1 flex-row items-center gap-[12px]">
        <BlendPoolIcon
          style={{
            width: ICON_SIZE,
            height: ICON_SIZE,
            borderRadius: ICON_RADIUS,
          }}
        />
        <View className="flex-1">
          {/* A long name is cut short; Blend's name after it always shows. */}
          <View className="flex-row">
            <Text
              sm
              regular
              primary
              numberOfLines={1}
              style={[tightLineHeight("sm"), { flexShrink: 1 }]}
              testID={`pool-card-name-${position.poolId}`}
            >
              {getPositionPoolName(position.name, t)}
            </Text>
            <Text
              sm
              regular
              secondary
              style={[tightLineHeight("sm"), { flexShrink: 0 }]}
              testID={`pool-card-provider-${position.poolId}`}
            >
              {` · ${t("earnTokenPicker.protocolName")}`}
            </Text>
          </View>
          <View className="flex-row items-end">
            <Text
              md
              medium
              primary
              testID={`pool-card-value-${position.poolId}`}
            >
              {formatAccountUsd(summary.totalUsd)}
            </Text>
            <View className="px-[4px] py-[2px]">
              <Text
                xs
                semiBold
                color={gainColor(getGainTone(gainBadge))}
                style={tightLineHeight("xs")}
                testID={`pool-card-gain-${position.poolId}`}
              >
                {gainBadge ?? NO_FIAT_VALUE}
              </Text>
            </View>
          </View>
          <Text
            xs
            medium
            secondary
            style={tightLineHeight("xs")}
            testID={`pool-card-apy-${position.poolId}`}
          >
            {/* Unknown reads "-- Net APY", as the token rows read "-- APY". */}
            {t("positions.netApy", { rate: formatRate(summary.apy) })}
          </Text>
        </View>
      </View>
      {isFrozen || isRestricted ? (
        <View
          className="flex-row items-center gap-[4px] rounded-full px-[12px] py-[4px]"
          style={{
            backgroundColor: themeColors.background.tertiary,
            borderWidth: 1,
            borderColor: themeColors.border.primary,
          }}
          testID={`pool-card-${isRestricted ? "restricted" : "frozen"}-${
            position.poolId
          }`}
        >
          <Icon.Snowflake01
            size={FROZEN_ICON_SIZE}
            color={themeColors.foreground.primary}
          />
          <Text xs medium secondary style={tightLineHeight("xs")}>
            {isRestricted
              ? t("earnWithdraw.restrictedBadge")
              : t("earnPoolFrozen.badge")}
          </Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
};
