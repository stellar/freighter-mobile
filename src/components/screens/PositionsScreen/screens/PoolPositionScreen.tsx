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
import { PositionDepositFooter } from "components/screens/PositionsScreen/components/PositionDepositFooter";
import {
  PositionFigures,
  PositionSection,
  PositionTokenLine,
} from "components/screens/PositionsScreen/components/PositionParts";
import { PositionWarningAlert } from "components/screens/PositionsScreen/components/PositionWarningAlert";
import {
  WithdrawLiquiditySheet,
  useWithdrawLiquiditySheet,
} from "components/screens/PositionsScreen/components/WithdrawLiquidityBottomSheet";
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
import { getRowRawAmounts } from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { getPoolRowWithdrawLabel } from "components/screens/PositionsScreen/helpers/withdrawView";
import { useCatalogPool } from "components/screens/PositionsScreen/hooks/useCatalogPool";
import { useCloseWhenGone } from "components/screens/PositionsScreen/hooks/useCloseWhenGone";
import {
  useIsEarnDepositAvailable,
  useIsEarnWithdrawAvailable,
} from "components/screens/PositionsScreen/hooks/useEarnAvailability";
import { useEarnEntry } from "components/screens/PositionsScreen/hooks/useEarnEntry";
import { usePoolPosition } from "components/screens/PositionsScreen/hooks/usePoolPosition";
import { usePositionPullRefresh } from "components/screens/PositionsScreen/hooks/usePositionPullRefresh";
import { useWithdrawLiquidity } from "components/screens/PositionsScreen/hooks/useWithdrawLiquidity";
import { Text } from "components/sds/Typography";
import { isEarnSupportedPool } from "config/blend";
import { DEFAULT_PADDING } from "config/constants";
import { ROOT_NAVIGATOR_ROUTES, RootStackParamList } from "config/routes";
import { getWithdrawState, isPoolRestricted } from "helpers/blendLiquidity";
import { pxValue } from "helpers/dimensions";
import { formatTokenOrUnknown } from "helpers/formatAmount";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React, { useCallback, useMemo, useState } from "react";
import {
  LayoutChangeEvent,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
 * position. A frozen pool adds a line saying deposits are limited, which opens
 * the reason. It reads the live positions, so a refresh updates it in place,
 * and it closes when a refresh drops the pool (fully withdrawn) or Positions
 * go away (the flag, or a network without Earn). Pulling it down reads the
 * positions and its tokens' Activity again, and in Earn's pool the pool's
 * status too (see `usePositionPullRefresh`).
 *
 * In the pool Earn offers, with the `earn_deposit` flag on, Deposit is pinned
 * to the bottom, and opens Earn's token picker for another deposit. Unlike a
 * token's Deposit it needs no catalog entry: the picker reads its own, as
 * from Home. While the pool is frozen, Deposit stays in view, disabled, under
 * the frozen line, which moves down with it.
 */
export const PoolPositionScreen: React.FC<PoolPositionScreenProps> = ({
  navigation,
  route,
}) => {
  const { poolId } = route.params;
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const { bottom: bottomInset } = useSafeAreaInsets();
  const {
    account,
    network,
    networkDetails,
    isAvailable,
    hasLoaded,
    position,
    rows,
  } = usePoolPosition(poolId);
  const isEarnPool = isEarnSupportedPool(poolId, networkDetails);
  const isEarnDepositAvailable = useIsEarnDepositAvailable();
  const canDeposit = isEarnDepositAvailable && isEarnPool;

  const isEarnWithdrawAvailable = useIsEarnWithdrawAvailable();
  const assets = useMemo(
    () =>
      rows.map((row) => ({
        assetId: row.assetId,
        totalRaw: getRowRawAmounts(row).totalRaw,
      })),
    [rows],
  );
  // Read once on open and again on the pull, never on the positions poll.
  const { availableByAsset, refresh: refreshLiquidity } = useWithdrawLiquidity({
    poolId,
    publicKey: account?.publicKey,
    network,
    assets,
    isEnabled: isEarnWithdrawAvailable,
  });

  const { isRefreshing, refresh } = usePositionPullRefresh({
    publicKey: account?.publicKey,
    network,
    readsCatalog: isEarnPool,
    alsoRefresh: refreshLiquidity,
  });

  // A frozen pool takes no deposits. The notice says so whenever it is, as it
  // explains the card's Frozen badge, Deposit offered or not.
  const {
    isFrozen,
    modalRef: frozenSheetRef,
    open: openFrozenSheet,
  } = usePoolFrozenSheet(useCatalogPool(poolId));
  const openFrozenReason = useCallback(
    () => openFrozenSheet(POOL_FROZEN_INFO_SOURCE.POOL_CARD),
    [openFrozenSheet],
  );

  // Restricted only where Deposit is offered, as on the token screen: the
  // alert explains Deposit being disabled. Elsewhere the notice stays.
  const rowStates = rows.map((row) =>
    getWithdrawState(
      getRowRawAmounts(row).totalRaw,
      availableByAsset[row.assetId],
    ),
  );
  const isRestricted =
    isEarnWithdrawAvailable &&
    isPoolRestricted(canDeposit && isFrozen, rowStates);
  const {
    modalRef: liquiditySheetRef,
    params: liquiditySheetParams,
    open: openLiquiditySheet,
  } = useWithdrawLiquiditySheet();
  const openRestrictedSheet = useCallback(
    () =>
      openLiquiditySheet({
        sheet: "restricted",
        source: "pool_screen",
        poolId,
        assetCode: null,
      }),
    [openLiquiditySheet, poolId],
  );

  const { openEarn } = useEarnEntry(navigation);
  const handleDepositPress = useCallback(() => {
    openEarn("pool_card");
  }, [openEarn]);

  const [ctaHeight, setCtaHeight] = useState(0);
  const handleCtaLayout = useCallback((event: LayoutChangeEvent) => {
    setCtaHeight(event.nativeEvent.layout.height);
  }, []);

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
  const sidePadding = pxValue(DEFAULT_PADDING);

  return (
    <BaseLayout
      insets={{ top: false, bottom: false, left: false, right: false }}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: sidePadding,
          paddingBottom: canDeposit ? ctaHeight : bottomInset + sidePadding,
        }}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              refresh();
            }}
            tintColor={themeColors.secondary}
          />
        }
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

        {isRestricted ? (
          <View className="pt-[24px]">
            <PositionWarningAlert
              title={t("earnWithdraw.alert.restrictedTitle")}
              body={t("earnWithdraw.alert.restrictedPoolBody")}
              onPress={openRestrictedSheet}
              testID="pool-position-restricted-alert"
            />
          </View>
        ) : null}

        {/* With Deposit offered, the line sits above it instead. */}
        {isFrozen && !canDeposit ? (
          <View className="items-start pt-[24px]">
            <PoolFrozenNotice onPress={openFrozenReason} />
          </View>
        ) : null}

        <View className="pt-[24px]">
          <PositionSection
            title={t("positions.poolScreen.suppliedTokens")}
            titleSize="md"
          >
            <View className="gap-[12px]">
              {rows.map((row, index) => {
                const label = getPoolRowWithdrawLabel(rowStates[index]);
                return (
                  <PositionTokenLine
                    key={row.assetId}
                    icon={<TokenIcon token={getPositionRowToken(row)} />}
                    name={getPositionRowName(row)}
                    subtitle={
                      label
                        ? t(`earnWithdraw.rowLabel.${label}`)
                        : t("positions.apy", { rate: formatRate(row.apy) })
                    }
                    subtitleColor={label ? themeColors.amber[11] : undefined}
                    value={formatAccountUsd(row.suppliedUsd)}
                    amount={formatTokenOrUnknown(row.suppliedTokens, row.code)}
                    cardRadius={12}
                    iconGap={12}
                    onPress={() => handleTokenPress(row)}
                    testID={`position-row-${row.code}`}
                  />
                );
              })}
            </View>
          </PositionSection>
        </View>
      </ScrollView>

      {canDeposit ? (
        <PositionDepositFooter
          isFrozen={isFrozen}
          onFrozenNoticePress={openFrozenReason}
          onDepositPress={handleDepositPress}
          onLayout={handleCtaLayout}
          testIDPrefix="pool-position"
          // The alert above says why Deposit is disabled.
          line={isRestricted ? null : undefined}
        />
      ) : null}
      <PoolFrozenSheet modalRef={frozenSheetRef} />
      <WithdrawLiquiditySheet
        modalRef={liquiditySheetRef}
        params={liquiditySheetParams}
      />
    </BaseLayout>
  );
};

export default PoolPositionScreen;
