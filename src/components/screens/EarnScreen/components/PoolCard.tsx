import { BlendPoolIcon } from "components/screens/EarnScreen/components/BlendPoolIcon";
import { formatRate } from "components/screens/EarnScreen/helpers";
import { getPoolDisplayName } from "components/screens/EarnScreen/helpers/poolDisplayName";
import { getPositionPoolName } from "components/screens/PositionsScreen/helpers/positionFigures";
import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import { BlendCatalogPool } from "config/blendTypes";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React from "react";
import { TouchableOpacity, View } from "react-native";

export interface PoolCardProps {
  pool: BlendCatalogPool | null;
  /**
   * The pool's raw on-chain name, for a pool the catalog doesn't describe
   * (`pool` null): a withdrawal names the position's pool. Null names it as
   * the positions do ("Blend pool"). Additive -- with neither a `pool` nor a
   * `name` the card renders nothing, as before.
   */
  name?: string | null;
  /**
   * One secondary line above the name, e.g. "From", in place of "by Blend"
   * under the name and the APY ribbon above the card. Additive.
   */
  caption?: string;
  /** Selected asset's headline APY, as read off the earn duck. */
  apy: number | null;
  /**
   * Opens `PoolDetailsBottomSheet`. Without it the card isn't pressable and
   * has no chevron.
   */
  onPress?: () => void;
  testID?: string;
}

/**
 * The amount screen's pool card: a "Deposit APY" ribbon sitting flush on top
 * of the pool row (Blend mark, pool name, "by Blend" and a chevron button).
 * The whole row opens the pool details sheet.
 *
 * The ribbon is a top-rounded strip inset 16 on each side, in success green on
 * a pale green fill, like the picker's APY pills. When the asset has no fresh
 * APY (`apy === null`) the ribbon is omitted rather than showing a rate that
 * isn't known.
 *
 * A withdrawal shows the same row as its source: `caption` "From" over the
 * position's pool `name`, with no ribbon and, with no `onPress`, nothing to
 * press.
 */
export const PoolCard: React.FC<PoolCardProps> = ({
  pool,
  name,
  caption,
  apy,
  onPress,
  testID,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();

  if (!pool && name === undefined) {
    return null;
  }

  let poolName: string | null;
  if (pool) {
    poolName = pool.name ? getPoolDisplayName(pool.name, t) : null;
  } else {
    poolName = getPositionPoolName(name ?? null, t);
  }

  const rowContent = (
    <>
      <View className="flex-1 flex-row items-center gap-[16px]">
        <BlendPoolIcon className="size-[40px] rounded-full" />
        <View className="flex-1">
          {!!caption && (
            <Text sm medium secondary numberOfLines={1}>
              {caption}
            </Text>
          )}
          {!!poolName && (
            <Text md medium primary numberOfLines={1}>
              {poolName}
            </Text>
          )}
          {!caption && (
            <Text sm medium secondary numberOfLines={1}>
              {t("earnAmount.poolCard.byBlend")}
            </Text>
          )}
        </View>
      </View>
      {onPress && (
        <View
          className="h-[34px] items-center justify-center rounded-full bg-base-0 px-[10px] py-[6px]"
          testID={testID ? `${testID}-chevron` : undefined}
        >
          <Icon.ChevronRight size={14} color={themeColors.foreground.primary} />
        </View>
      )}
    </>
  );

  const rowClassName =
    "flex-row items-center gap-[16px] rounded-[16px] bg-background-secondary px-[16px] py-[12px]";

  return (
    <View testID={testID}>
      {apy !== null && !caption && (
        <View className="px-[16px]">
          <View
            className="items-center justify-center rounded-t-[16px] px-[12px] py-[4px]"
            style={{ backgroundColor: themeColors.green[4] }}
          >
            <Text xs medium color={themeColors.green[11]}>
              {t("earnAmount.poolCard.depositApy", { rate: formatRate(apy) })}
            </Text>
          </View>
        </View>
      )}

      {onPress ? (
        <TouchableOpacity
          onPress={onPress}
          activeOpacity={0.7}
          className={rowClassName}
          testID={testID ? `${testID}-row` : undefined}
          accessibilityRole="button"
          accessibilityLabel={t("earnAmount.poolCard.accessibilityLabel")}
        >
          {rowContent}
        </TouchableOpacity>
      ) : (
        <View
          className={rowClassName}
          testID={testID ? `${testID}-row` : undefined}
        >
          {rowContent}
        </View>
      )}
    </View>
  );
};

export default PoolCard;
