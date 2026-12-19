import BigNumber from "bignumber.js";
import { EmptyState } from "components/EmptyState";
import { formatRate } from "components/screens/EarnScreen/helpers";
import { Button } from "components/sds/Button";
import { Text, tightLineHeight } from "components/sds/Typography";
import { pxValue } from "helpers/dimensions";
import { formatFiatAmount } from "helpers/formatAmount";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React from "react";
import { View } from "react-native";

interface PositionsEmptyStateProps {
  /** A year's earnings on the wallet's tokens, in USD; null if unknown. */
  projectedUsd: string | null;
  /** The best rate on offer, the fallback figure; null if unknown too. */
  bestApy: number | null;
  /** Start Earning is offered only where deposits are (`earn_deposit`). */
  canDeposit: boolean;
  onStartEarningPress: () => void;
}

/**
 * The Positions tab with nothing supplied: Home's empty card, as Tokens and
 * Collectibles show theirs, with an "Earn up to" row.
 *
 * "Earn up to" is what the wallet's own tokens would earn in a year, each at
 * its rate in the pool Earn deposits into, when that comes to $1.00 or more.
 * Under $1.00, or with none of them held, it shows that pool's best rate
 * instead; the dollar figure under $1.00 only when the rate isn't known. With
 * neither figure known the row is left out. With deposits off the card
 * stays, without its button: it informs, it doesn't offer.
 */
export const PositionsEmptyState: React.FC<PositionsEmptyStateProps> = ({
  projectedUsd,
  bestApy,
  canDeposit,
  onStartEarningPress,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const hasProjection = projectedUsd !== null || bestApy !== null;
  const showsUsd =
    projectedUsd !== null &&
    (bestApy === null || new BigNumber(projectedUsd).gte(1));

  const projection = hasProjection ? (
    <View
      className="items-center gap-[4px] px-[16px] py-[8px]"
      style={{
        borderTopWidth: 1,
        borderBottomWidth: 1,
        borderColor: themeColors.border.primary,
      }}
      testID="positions-empty-projection"
    >
      <Text
        sm
        medium
        secondary
        textAlign="center"
        style={tightLineHeight("sm")}
      >
        {t("positions.empty.earnUpTo")}
      </Text>
      {/* The gap is the space after "/", as on the extension. */}
      <View className="flex-row flex-wrap items-center justify-center gap-[4px]">
        <Text
          md
          semiBold
          color={themeColors.green[11]}
          testID="positions-empty-projection-figure"
        >
          {`${
            showsUsd ? formatFiatAmount(projectedUsd) : formatRate(bestApy)
          } /`}
        </Text>
        <Text sm medium secondary style={tightLineHeight("sm")}>
          {t("positions.empty.perYear")}
        </Text>
      </View>
    </View>
  ) : null;

  return (
    <EmptyState
      title={t("positions.empty.title")}
      description={t("positions.empty.description")}
      details={projection}
      contentPaddingHorizontal={32}
      // The card sits 16pt from the screen's edges and 8pt under the tab
      // row, as the collectibles card does. The tab's contents start 8pt
      // under the row and pad 24pt at the sides, so the card reaches 8pt
      // past them.
      style={{ marginHorizontal: -pxValue(8) }}
      testID="positions-empty-state"
    >
      {canDeposit ? (
        <Button
          secondary
          lg
          onPress={onStartEarningPress}
          testID="positions-start-earning-button"
        >
          {t("positions.empty.startEarning")}
        </Button>
      ) : null}
    </EmptyState>
  );
};
