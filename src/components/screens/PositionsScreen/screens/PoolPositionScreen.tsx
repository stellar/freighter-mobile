import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { TokenIcon } from "components/TokenIcon";
import { BaseLayout } from "components/layout/BaseLayout";
import { BlendPoolChip } from "components/screens/EarnScreen/components/BlendPoolChip";
import {
  PoolFrozenSheet,
  usePoolFrozenSheet,
} from "components/screens/EarnScreen/components/PoolFrozenBottomSheet";
import { PoolFrozenNotice } from "components/screens/EarnScreen/components/PoolFrozenNotice";
import {
  formatAccountUsd,
  formatRate,
} from "components/screens/EarnScreen/helpers";
import {
  PositionFigures,
  PositionSection,
  PositionTokenLine,
} from "components/screens/PositionsScreen/components/PositionParts";
import {
  formatPositionGain,
  getPositionPoolName,
} from "components/screens/PositionsScreen/helpers/positionFigures";
import {
  PositionTokenRow,
  getPositionRowName,
  getPositionRowToken,
} from "components/screens/PositionsScreen/helpers/positionRows";
import { getPoolPositionSummary } from "components/screens/PositionsScreen/helpers/positionSummaries";
import { useCatalogPool } from "components/screens/PositionsScreen/hooks/useCatalogPool";
import { useCloseWhenGone } from "components/screens/PositionsScreen/hooks/useCloseWhenGone";
import { usePoolPosition } from "components/screens/PositionsScreen/hooks/usePoolPosition";
import { Text } from "components/sds/Typography";
import { isEarnSupportedPool } from "config/blend";
import { DEFAULT_PADDING } from "config/constants";
import { ROOT_NAVIGATOR_ROUTES, RootStackParamList } from "config/routes";
import { pxValue } from "helpers/dimensions";
import { formatTokenOrUnknown } from "helpers/formatAmount";
import useAppTranslation from "hooks/useAppTranslation";
import React, { useCallback } from "react";
import { ScrollView, View } from "react-native";
import {
  POOL_FROZEN_INFO_SOURCE,
  trackEarnPoolDetailsOpened,
} from "services/analytics/earn";
import { trackPositionsRowSelected } from "services/analytics/positions";

const CHIP_ICON_SIZE = 20;

type PoolPositionScreenProps = NativeStackScreenProps<
  RootStackParamList,
  typeof ROOT_NAVIGATOR_ROUTES.POOL_POSITION_SCREEN
>;

/**
 * Everything the account holds in one pool: the pool's total and its gain on
 * principal, then one card per supplied token, each opening that token's
 * position. A frozen pool adds a line under the figures saying deposits are
 * limited, which opens the reason. It reads the live positions, so a refresh
 * updates it in place, and it closes when a refresh drops the pool (fully
 * withdrawn) or Positions go away (the flag, or a network without Earn).
 */
export const PoolPositionScreen: React.FC<PoolPositionScreenProps> = ({
  navigation,
  route,
}) => {
  const { poolId } = route.params;
  const { t } = useAppTranslation();
  const { networkDetails, isAvailable, hasLoaded, position, rows } =
    usePoolPosition(poolId);

  // A frozen pool takes no deposits. The notice says so whenever it is, as it
  // explains the card's Frozen badge, Deposit offered or not.
  const {
    isFrozen,
    modalRef: frozenSheetRef,
    open: openFrozenSheet,
  } = usePoolFrozenSheet(useCatalogPool(poolId));

  // A token screen open over this one closes itself too.
  useCloseWhenGone({
    isGone: !isAvailable || (hasLoaded && !position),
    navigation,
    routeKey: route.key,
  });

  const handleTokenPress = useCallback(
    (row: PositionTokenRow) => {
      trackPositionsRowSelected({
        poolId: row.poolId,
        protocol: row.protocol,
        assetCode: row.code,
      });
      // In Earn's pool the token's screen carries the pool's Overview, so
      // opening it counts as opening the pool's details, as in the extension.
      // Another pool's token screen has no Overview.
      if (isEarnSupportedPool(row.poolId, networkDetails)) {
        trackEarnPoolDetailsOpened({
          poolId: row.poolId,
          source: "position_row",
        });
      }
      navigation.navigate(ROOT_NAVIGATOR_ROUTES.TOKEN_POSITION_SCREEN, {
        poolId: row.poolId,
        assetId: row.assetId,
        tokenCode: row.code,
      });
    },
    [navigation, networkDetails],
  );

  if (!position) {
    return <BaseLayout insets={{ top: false }}>{null}</BaseLayout>;
  }

  const summary = getPoolPositionSummary(position);

  return (
    <BaseLayout insets={{ top: false, left: false, right: false }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: pxValue(DEFAULT_PADDING) }}
        testID="pool-position-screen"
      >
        <View className="gap-[12px]">
          <View className="items-start gap-[8px]">
            <BlendPoolChip
              label={t("earnTokenPicker.protocolName")}
              iconSize={CHIP_ICON_SIZE}
            />
            <Text md medium secondary testID="pool-position-name">
              {getPositionPoolName(position.name, t)}
            </Text>
          </View>
          <PositionFigures
            total={formatAccountUsd(summary.totalUsd)}
            gain={formatPositionGain(summary.interestUsd, summary.gainPercent)}
            testIDPrefix="pool-position"
          />
        </View>

        {isFrozen ? (
          <View className="items-start pt-[24px]">
            <PoolFrozenNotice
              onPress={() => openFrozenSheet(POOL_FROZEN_INFO_SOURCE.POOL_CARD)}
            />
          </View>
        ) : null}

        <View className="pt-[24px]">
          <PositionSection
            title={t("positions.poolScreen.suppliedTokens")}
            titleSize="md"
          >
            <View className="gap-[12px]">
              {rows.map((row) => (
                <PositionTokenLine
                  key={row.assetId}
                  icon={<TokenIcon token={getPositionRowToken(row)} />}
                  name={getPositionRowName(row)}
                  subtitle={t("positions.apy", { rate: formatRate(row.apy) })}
                  value={formatAccountUsd(row.suppliedUsd)}
                  amount={formatTokenOrUnknown(row.suppliedTokens, row.code)}
                  cardRadius={12}
                  iconGap={12}
                  onPress={() => handleTokenPress(row)}
                  testID={`position-row-${row.code}`}
                />
              ))}
            </View>
          </PositionSection>
        </View>
      </ScrollView>
      <PoolFrozenSheet modalRef={frozenSheetRef} />
    </BaseLayout>
  );
};

export default PoolPositionScreen;
