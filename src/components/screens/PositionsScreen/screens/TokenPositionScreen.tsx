import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { AddTrustlineSheets } from "components/AddTrustlineSheets";
import { TokenIcon } from "components/TokenIcon";
import { BaseLayout } from "components/layout/BaseLayout";
import { EarnDetailsCard } from "components/screens/EarnScreen/components/EarnDetailsCard";
import {
  PoolFrozenSheet,
  usePoolFrozenSheet,
} from "components/screens/EarnScreen/components/PoolFrozenBottomSheet";
import { PoolFrozenNotice } from "components/screens/EarnScreen/components/PoolFrozenNotice";
import { PositionNoticeLine } from "components/screens/EarnScreen/components/PositionNoticeLine";
import {
  formatAccountUsd,
  formatRate,
} from "components/screens/EarnScreen/helpers";
import { PositionActionsFooter } from "components/screens/PositionsScreen/components/PositionActionsFooter";
import { PositionActivityList } from "components/screens/PositionsScreen/components/PositionActivityList";
import { PositionOverview } from "components/screens/PositionsScreen/components/PositionOverview";
import {
  PositionFigures,
  PositionSection,
  PositionTokenLine,
  useGainColor,
} from "components/screens/PositionsScreen/components/PositionParts";
import { PositionWarningAlert } from "components/screens/PositionsScreen/components/PositionWarningAlert";
import {
  WithdrawInfoSheet,
  WithdrawLiquiditySheet,
  useWithdrawLiquiditySheet,
} from "components/screens/PositionsScreen/components/WithdrawLiquidityBottomSheet";
import {
  formatPositionGain,
  getGainTone,
  getPositionPoolName,
} from "components/screens/PositionsScreen/helpers/positionFigures";
import {
  getPositionRowName,
  getPositionRowToken,
} from "components/screens/PositionsScreen/helpers/positionRows";
import {
  getGainPercent,
  getPositionSummary,
} from "components/screens/PositionsScreen/helpers/positionSummaries";
import { getRowRawAmounts } from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import {
  getInfoSheetForState,
  getTokenWithdrawView,
  isWithdrawTrustlineMissing,
} from "components/screens/PositionsScreen/helpers/withdrawView";
import { useCatalogPool } from "components/screens/PositionsScreen/hooks/useCatalogPool";
import { useCloseWhenGone } from "components/screens/PositionsScreen/hooks/useCloseWhenGone";
import {
  useIsEarnDepositAvailable,
  useIsEarnWithdrawAvailable,
} from "components/screens/PositionsScreen/hooks/useEarnAvailability";
import {
  holdsTokenToDeposit,
  useEarnEntry,
} from "components/screens/PositionsScreen/hooks/useEarnEntry";
import { usePoolPosition } from "components/screens/PositionsScreen/hooks/usePoolPosition";
import { usePositionPullRefresh } from "components/screens/PositionsScreen/hooks/usePositionPullRefresh";
import { useWithdrawLiquidity } from "components/screens/PositionsScreen/hooks/useWithdrawLiquidity";
import Icon from "components/sds/Icon";
import Tabs from "components/sds/Tabs";
import { isEarnSupportedPool } from "config/blend";
import { DEFAULT_PADDING } from "config/constants";
import { ROOT_NAVIGATOR_ROUTES, RootStackParamList } from "config/routes";
import { useBalancesStore } from "ducks/balances";
import { usePositionsStore } from "ducks/positions";
import { useTransactionSettingsStore } from "ducks/transactionSettings";
import { getWithdrawState, getWithdrawableRaw } from "helpers/blendLiquidity";
import { pxValue } from "helpers/dimensions";
import {
  NO_FIAT_VALUE,
  formatBigNumberForDisplay,
  formatFiatOrUnknown,
  formatTokenOrUnknown,
  toWholeUnits,
} from "helpers/formatAmount";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  LayoutChangeEvent,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { POOL_FROZEN_INFO_SOURCE } from "services/analytics/earn";
import { trackEarnPoolDetailsTabSelected } from "services/analytics/positions";

type PositionTab = "your_position" | "overview";

const TOKEN_ICON_SIZE = 40;
const EARN_BADGE_SIZE = 20;
const EARN_BADGE_ICON_SIZE = 12;

type TokenPositionScreenProps = NativeStackScreenProps<
  RootStackParamList,
  typeof ROOT_NAVIGATOR_ROUTES.TOKEN_POSITION_SCREEN
>;

/**
 * One supplied token's position: what it's worth and has earned, then a
 * "Your position" tab with its deposits, earnings and activity, and an
 * "Overview" tab about the pool. Deposits are principal and earnings are
 * interest, so the two add up to the balance at the top.
 *
 * Deposit is offered for the pool Earn offers alone, with its catalog entry
 * listing the token, and the `earn_deposit` flag on: this entry skips the
 * token picker, so it must not open deposits the flow hasn't vetted. While
 * the pool is frozen, Deposit stays in view, disabled, under a line saying
 * why, both pinned to the bottom.
 *
 * Withdraw is offered in any pool while the `earn_withdraw` flag is on:
 * beside Deposit, or alone across the width where Deposit isn't offered. It's
 * disabled while the token's decimals are unknown, as there's then no amount
 * to withdraw from. It's also disabled for a classic token whose trustline
 * the account removed, which the pool couldn't pay out: its line opens the
 * sheets that add the trustline back, and Withdraw turns on once balances
 * show it. And it's disabled, loading, while Home waits for Positions to
 * show a deposit or withdrawal on the token: until then the row holds the
 * amounts from before it.
 *
 * In any other pool the screen shows the position alone, with no tabs: the
 * Overview describes Earn's pool.
 *
 * Pulling it down reads the position and its Activity again, and in Earn's
 * pool the pool's status too (see `usePositionPullRefresh`).
 */
export const TokenPositionScreen: React.FC<TokenPositionScreenProps> = ({
  navigation,
  route,
}) => {
  const { poolId, assetId } = route.params;
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const gainColor = useGainColor();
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
  const isEarnDepositAvailable = useIsEarnDepositAvailable();
  const isEarnWithdrawAvailable = useIsEarnWithdrawAvailable();
  const row = rows.find((candidate) => candidate.assetId === assetId) ?? null;

  // A drained token, its pool gone, or Positions going away close this
  // screen, and the pool screen under it closes itself when it's the pool.
  useCloseWhenGone({
    isGone: !isAvailable || (hasLoaded && !row),
    navigation,
    routeKey: route.key,
  });

  const isEarnPool = isEarnSupportedPool(poolId, networkDetails);
  const [selectedTab, setTab] = useState<PositionTab>("your_position");
  const tab = isEarnPool ? selectedTab : "your_position";
  const handleTabChange = useCallback(
    (value: string | number) => {
      const next = value as PositionTab;
      // A tap on the tab already open is not a change.
      if (next === tab) {
        return;
      }
      setTab(next);
      trackEarnPoolDetailsTabSelected({ poolId, tab: next });
    },
    [tab, poolId],
  );

  const catalogPool = useCatalogPool(poolId);
  const reserve = catalogPool?.reserves.find(
    (candidate) => candidate.assetId === assetId,
  );
  const canDeposit =
    isEarnDepositAvailable && isEarnPool && !!catalogPool && !!reserve?.enabled;
  // A frozen pool takes no deposits: Deposit stays, disabled, under a line
  // that says why. Only where Deposit is offered, since it explains it.
  const {
    isFrozen: isPoolFrozen,
    modalRef: frozenSheetRef,
    open: openFrozenSheet,
  } = usePoolFrozenSheet(catalogPool);
  const isFrozen = canDeposit && isPoolFrozen;

  const pricedBalances = useBalancesStore((state) => state.pricedBalances);
  const balances = useBalancesStore((state) => state.balances);
  // Until this account's balances on this network load, every token would
  // read as missing its trustline.
  const hasBalancesLoaded = useBalancesStore(
    (state) =>
      state.fetchedPublicKey === account?.publicKey &&
      state.fetchedNetwork === network,
  );
  const trustlinePromptRef = useRef<BottomSheetModal>(null);
  const transactionFee = useTransactionSettingsStore(
    (state) => state.transactionFee,
  );
  const { depositFromPosition, withdrawFromPosition } =
    useEarnEntry(navigation);
  const handleDepositPress = useCallback(() => {
    if (!row || !catalogPool) {
      return;
    }
    depositFromPosition({
      row,
      pool: catalogPool,
      canPrefill: holdsTokenToDeposit({
        assetId: row.assetId,
        pricedBalances,
        network,
        subentryCount: account?.subentryCount ?? 0,
        transactionFee,
      }),
    });
  }, [
    row,
    catalogPool,
    depositFromPosition,
    pricedBalances,
    network,
    account?.subentryCount,
    transactionFee,
  ]);

  const handleWithdrawPress = useCallback(() => {
    if (row) {
      withdrawFromPosition(row);
    }
  }, [row, withdrawFromPosition]);

  const [ctaHeight, setCtaHeight] = useState(0);
  const handleCtaLayout = useCallback((event: LayoutChangeEvent) => {
    setCtaHeight(event.nativeEvent.layout.height);
  }, []);

  // The token's own liquidity, read once on open and again on the pull.
  const totalRaw = row ? getRowRawAmounts(row).totalRaw : null;
  const assets = useMemo(
    () => (totalRaw === null ? [] : [{ assetId, totalRaw }]),
    [assetId, totalRaw],
  );
  const { availableByAsset, refresh: refreshLiquidity } = useWithdrawLiquidity({
    poolId,
    publicKey: account?.publicKey,
    network,
    assets,
    isEnabled: isEarnWithdrawAvailable,
  });
  const availableRaw = availableByAsset[assetId];
  const withdrawState =
    totalRaw === null ? "normal" : getWithdrawState(totalRaw, availableRaw);
  const {
    modalRef: liquiditySheetRef,
    params: liquiditySheetParams,
    open: openLiquiditySheet,
  } = useWithdrawLiquiditySheet();

  // A deposit or withdrawal on this token that Positions don't show yet
  // leaves the row on the amounts from before it, which a withdrawal would
  // start from. Withdraw waits, loading, until Home sees the change or stops
  // waiting for it (see `useAwaitedPositionChangeFollow`).
  const isAwaitingChange = usePositionsStore(
    ({ awaitedChange }) =>
      !!awaitedChange &&
      awaitedChange.publicKey === account?.publicKey &&
      awaitedChange.network === network &&
      awaitedChange.poolId === poolId &&
      awaitedChange.assetId === assetId,
  );

  const { isRefreshing, refresh } = usePositionPullRefresh({
    publicKey: account?.publicKey,
    network,
    readsCatalog: isEarnPool,
    alsoRefresh: refreshLiquidity,
  });

  if (!position || !row) {
    return <BaseLayout insets={{ top: false }}>{null}</BaseLayout>;
  }

  const summary = getPositionSummary({
    position,
    focusedAssetId: assetId,
    networkDetails,
  });
  const interestUsd = summary.earnings?.usd ?? null;
  const earningGain = formatPositionGain(interestUsd, null);
  const token = getPositionRowToken(row);
  const tokenName = getPositionRowName(row);
  const sidePadding = pxValue(DEFAULT_PADDING);
  const hasFooter = canDeposit || isEarnWithdrawAvailable;
  const isTrustlineMissing = isWithdrawTrustlineMissing({
    identity: hasBalancesLoaded ? row : null,
    balances,
  });
  const withdrawView = getTokenWithdrawView({
    state: withdrawState,
    isFrozen,
    isDepositOffered: canDeposit,
    isTrustlineMissing,
  });
  const openFrozenSheetFromRow = () =>
    openFrozenSheet(POOL_FROZEN_INFO_SOURCE.POSITION_ROW);
  // In whole tokens, with every decimal the token has: a limit shown rounded
  // could read as more than can be withdrawn.
  const formatLiquidity = (raw: bigint) =>
    `${formatBigNumberForDisplay(toWholeUnits(raw, row.decimals ?? 0), {
      decimalPlaces: row.decimals ?? 0,
      useGrouping: true,
    })} ${row.code}`;
  const explainLiquidity = (sheet: WithdrawInfoSheet) =>
    openLiquiditySheet({
      sheet,
      source: "token_screen",
      poolId,
      assetCode: row.code,
      totalText: totalRaw === null ? undefined : formatLiquidity(totalRaw),
      availableText:
        totalRaw === null
          ? undefined
          : formatLiquidity(getWithdrawableRaw(totalRaw, availableRaw)),
    });

  const { alert } = withdrawView;
  const getWithdrawLine = () => {
    if (withdrawView.line === "trustline") {
      return (
        <PositionNoticeLine
          icon="info"
          text={t("earnWithdraw.line.addTrustline", { code: row.code })}
          onPress={() => trustlinePromptRef.current?.present()}
          testID="token-position-withdraw-line"
        />
      );
    }
    if (withdrawView.line === "frozen") {
      return <PoolFrozenNotice onPress={openFrozenSheetFromRow} />;
    }
    if (
      withdrawView.line === "limited" ||
      withdrawView.line === "unavailable"
    ) {
      return (
        <PositionNoticeLine
          icon="info"
          text={t(`earnWithdraw.line.${withdrawView.line}`)}
          onPress={() => explainLiquidity(getInfoSheetForState(withdrawState))}
          testID="token-position-withdraw-line"
        />
      );
    }
    return null;
  };
  const withdrawLine = getWithdrawLine();

  return (
    <BaseLayout
      insets={{ top: false, bottom: false, left: false, right: false }}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: hasFooter ? ctaHeight : bottomInset + sidePadding,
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
        testID="token-position-screen"
      >
        <View className="gap-[16px]" style={{ paddingHorizontal: sidePadding }}>
          {alert ? (
            <PositionWarningAlert
              title={t(
                alert === "restricted"
                  ? "earnWithdraw.alert.restrictedTitle"
                  : "earnWithdraw.alert.unavailableTitle",
              )}
              body={t(
                alert === "restricted"
                  ? "earnWithdraw.alert.restrictedTokenBody"
                  : "earnWithdraw.alert.unavailableBody",
              )}
              linkText={t("common.viewDetails")}
              onPress={() => explainLiquidity(alert)}
              testID="token-position-restricted-alert"
            />
          ) : null}
          <PositionFigures
            mark={<TokenIcon token={token} />}
            total={formatAccountUsd(summary.currentBalanceUsd)}
            gain={formatPositionGain(
              interestUsd,
              getGainPercent(summary.currentBalanceUsd, interestUsd),
            )}
            testIDPrefix="token-position"
          />
        </View>

        <View
          className="gap-[24px] pt-[24px]"
          style={{ paddingHorizontal: sidePadding }}
        >
          {isEarnPool ? (
            <Tabs
              size="sm"
              sizing="fill"
              options={[
                {
                  label: t("positions.tokenScreen.yourPosition"),
                  value: "your_position",
                },
                {
                  label: t("positions.tokenScreen.overview"),
                  value: "overview",
                },
              ]}
              selectedValue={tab}
              onValueChange={handleTabChange}
              testID="position-tabs"
            />
          ) : null}

          {tab === "your_position" ? (
            <>
              <PositionSection title={t("positions.tokenScreen.yourDeposits")}>
                <PositionTokenLine
                  icon={<TokenIcon token={token} />}
                  name={tokenName}
                  value={formatAccountUsd(summary.deposits?.usd ?? null)}
                  amount={formatTokenOrUnknown(
                    summary.deposits ? summary.deposits.tokens : "0",
                    row.code,
                  )}
                  testID="token-position-deposits"
                />
              </PositionSection>

              <PositionSection title={t("positions.tokenScreen.yourEarnings")}>
                <EarnDetailsCard
                  testID="token-position-earnings"
                  rows={[
                    {
                      key: "monthly",
                      label: t("positions.tokenScreen.estMonthlyEarnings"),
                      value: formatFiatOrUnknown(summary.estMonthlyUsd),
                      testID: "token-position-est-monthly",
                    },
                    {
                      key: "yearly",
                      label: t("positions.tokenScreen.estYearlyEarnings"),
                      value: formatFiatOrUnknown(summary.estYearlyUsd),
                      testID: "token-position-est-yearly",
                    },
                  ]}
                  header={
                    <PositionTokenLine
                      isCard={false}
                      icon={
                        <View
                          style={{
                            width: TOKEN_ICON_SIZE,
                            height: TOKEN_ICON_SIZE,
                          }}
                        >
                          <TokenIcon token={token} />
                          <View
                            className="absolute items-center justify-center rounded-full"
                            style={{
                              left: 26,
                              top: 24,
                              width: EARN_BADGE_SIZE,
                              height: EARN_BADGE_SIZE,
                              backgroundColor: themeColors.lilac[3],
                              // Over the token, whose image the SDS Token
                              // raises with zIndex 1.
                              zIndex: 2,
                            }}
                          >
                            <Icon.Earn
                              size={EARN_BADGE_ICON_SIZE}
                              color={themeColors.lilac[9]}
                            />
                          </View>
                        </View>
                      }
                      name={tokenName}
                      subtitle={t("positions.tokenScreen.depositApy", {
                        rate: formatRate(summary.apy),
                      })}
                      value={earningGain ?? NO_FIAT_VALUE}
                      valueColor={gainColor(getGainTone(earningGain))}
                      isValueEmphasized
                      amount={formatTokenOrUnknown(
                        summary.earnings ? summary.earnings.tokens : "0",
                        row.code,
                      )}
                      testID="token-position-earnings-line"
                    />
                  }
                />
              </PositionSection>

              {account?.publicKey ? (
                <PositionActivityList
                  row={row}
                  publicKey={account.publicKey}
                  networkDetails={networkDetails}
                />
              ) : null}
            </>
          ) : (
            <PositionOverview
              poolId={poolId}
              poolName={getPositionPoolName(position.name, t)}
            />
          )}
        </View>
      </ScrollView>

      {hasFooter ? (
        <PositionActionsFooter
          isFrozen={isFrozen}
          onFrozenNoticePress={openFrozenSheetFromRow}
          onDepositPress={handleDepositPress}
          onLayout={handleCtaLayout}
          testIDPrefix="token-position"
          // While Withdraw is off, today's footer: Deposit alone, under the
          // frozen notice when the pool is frozen.
          withdraw={
            isEarnWithdrawAvailable
              ? {
                  onPress: handleWithdrawPress,
                  isDisabled:
                    withdrawView.isWithdrawDisabled ||
                    row.suppliedTokens === null,
                  isLoading: isAwaitingChange,
                  isPrimary: withdrawView.isWithdrawPrimary,
                }
              : undefined
          }
          isDepositOffered={canDeposit}
          line={isEarnWithdrawAvailable ? withdrawLine : undefined}
        />
      ) : null}
      <PoolFrozenSheet modalRef={frozenSheetRef} />
      <WithdrawLiquiditySheet
        modalRef={liquiditySheetRef}
        params={liquiditySheetParams}
      />
      {isEarnWithdrawAvailable && isTrustlineMissing && row.issuer ? (
        <AddTrustlineSheets
          promptRef={trustlinePromptRef}
          account={account}
          network={network}
          token={{ code: row.code, issuer: row.issuer }}
          promptTitle={t("earnWithdraw.trustlinePrompt.title", {
            code: row.code,
          })}
          promptBody={t("earnWithdraw.trustlinePrompt.body", {
            code: row.code,
          })}
          promptButton={t("earnWithdraw.trustlinePrompt.button", {
            code: row.code,
          })}
        />
      ) : null}
    </BaseLayout>
  );
};

export default TokenPositionScreen;
