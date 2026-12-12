import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { hasDepositableBalance } from "components/screens/EarnScreen/helpers/depositAmount";
import { PositionTokenRow } from "components/screens/PositionsScreen/helpers/positionRows";
import { BlendCatalogPool } from "config/blendTypes";
import {
  DEFAULT_DECIMALS,
  NETWORKS,
  mapNetworkToNetworkDetails,
} from "config/constants";
import {
  EARN_ROUTES,
  ROOT_NAVIGATOR_ROUTES,
  RootStackParamList,
} from "config/routes";
import { PricedBalanceMap } from "config/types";
import { EarnSource, useEarnStore } from "ducks/earn";
import { getBalanceByContractId } from "helpers/balances";
import { useCallback } from "react";

/**
 * Whether the wallet holds a token to deposit, by the token picker's own rule
 * (`hasDepositableBalance`): such a token opens on the amount screen, and one
 * the wallet doesn't hold on the picker, which offers Buy, Swap and Receive.
 */
export const holdsTokenToDeposit = ({
  assetId,
  pricedBalances,
  network,
  subentryCount,
  transactionFee,
}: {
  assetId: string;
  pricedBalances: PricedBalanceMap;
  network: NETWORKS;
  subentryCount: number;
  transactionFee: string;
}): boolean =>
  hasDepositableBalance({
    balance: getBalanceByContractId(
      assetId,
      pricedBalances,
      mapNetworkToNetworkDetails(network),
    ),
    subentryCount,
    transactionFee,
  });

/** A screen's navigation that reaches the root stack's routes. */
type RootNavigation = Pick<
  NativeStackNavigationProp<RootStackParamList>,
  "navigate"
>;

/**
 * The ways Earn opens from Home and Positions, each tagging the session with
 * where it began (the deposit events' `source`):
 * - `openEarn`: the token picker, from Home's Earn button, the Positions
 *   tab's Deposit button, its empty state's Start Earning, or a pool's
 *   Deposit on its position screen;
 * - `depositFromPosition`: a token's Deposit, prefilled with the token and
 *   its pool so it opens on the amount screen, with the picker under it for
 *   Back, as in the extension. A token the wallet holds none of opens on the
 *   picker instead, where it offers Buy, Swap and Receive;
 * - `withdrawFromPosition`: a token's Withdraw, on the withdraw amount screen
 *   alone, with nothing under it. Withdrawing leaves the deposit session (the
 *   earn duck) alone.
 */
export const useEarnEntry = (navigation: RootNavigation) => {
  const openEarn = useCallback(
    (source: EarnSource) => {
      useEarnStore.getState().setSource(source);
      navigation.navigate(ROOT_NAVIGATOR_ROUTES.EARN_STACK, {
        screen: EARN_ROUTES.EARN_TOKEN_PICKER_SCREEN,
      });
    },
    [navigation],
  );

  const depositFromPosition = useCallback(
    ({
      row,
      pool,
      canPrefill,
    }: {
      row: PositionTokenRow;
      pool: BlendCatalogPool;
      /** The wallet holds the token to deposit (see `holdsTokenToDeposit`). */
      canPrefill: boolean;
    }) => {
      if (!canPrefill) {
        openEarn("position_row");
        return;
      }

      // What the picker's token tap sets, so the amount screen finds
      // everything it reads. The catalog's decimals first, as the picker's.
      const reserve = pool.reserves.find(
        (candidate) => candidate.assetId === row.assetId,
      );
      const earn = useEarnStore.getState();
      earn.setPool(pool);
      earn.selectAsset({
        assetId: row.assetId,
        apy: row.apy,
        code: row.code,
        decimals: reserve?.decimals ?? row.decimals ?? DEFAULT_DECIMALS,
      });
      earn.setSource("position_row");
      earn.setIsPrefilledEntry(true);

      navigation.navigate(ROOT_NAVIGATOR_ROUTES.EARN_STACK, {
        screen: EARN_ROUTES.EARN_AMOUNT_SCREEN,
        params: { assetId: row.assetId, tokenCode: row.code },
        // Mounts the picker under it, for the amount screen's way back.
        initial: false,
      });
    },
    [navigation, openEarn],
  );

  const withdrawFromPosition = useCallback(
    (row: PositionTokenRow) => {
      navigation.navigate(ROOT_NAVIGATOR_ROUTES.EARN_STACK, {
        screen: EARN_ROUTES.EARN_WITHDRAW_AMOUNT_SCREEN,
        params: {
          poolId: row.poolId,
          assetId: row.assetId,
          tokenCode: row.code,
        },
      });
    },
    [navigation],
  );

  return { openEarn, depositFromPosition, withdrawFromPosition };
};
