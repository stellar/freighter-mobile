import { useFocusEffect } from "@react-navigation/native";
import { getCatalogTokenCode } from "components/screens/EarnScreen/helpers/catalogTokenCode";
import { hasDepositableBalance } from "components/screens/EarnScreen/helpers/depositAmount";
import { parseCanonicalAsset } from "components/screens/EarnScreen/helpers/earnSwapDestination";
import { getBlendPoolId } from "config/blend";
import { BlendEarnAssetOption } from "config/blendTypes";
import {
  DEFAULT_DECIMALS,
  mapNetworkToNetworkDetails,
  NetworkDetails,
} from "config/constants";
import { PricedBalance, PricedBalanceMap } from "config/types";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useEarnStore } from "ducks/earn";
import { usePositionsStore } from "ducks/positions";
import { useTransactionSettingsStore } from "ducks/transactionSettings";
import { isNativeContract } from "helpers/assetIdentity";
import { getBalanceByContractId } from "helpers/balances";
import { compareByValueDesc } from "helpers/compareByValue";
import { getBalanceInWholeUnits } from "helpers/formatAmount";
import useGetActiveAccount from "hooks/useGetActiveAccount";
import { useCallback, useEffect, useMemo, useState } from "react";

/** One row in the picker. */
export interface EarnTokenOption {
  /** The reserve's asset contract address (a SAC for every current reserve). */
  assetId: string;
  code: string;
  decimals: number;
  /** Total in whole tokens, "0" when the account holds none. */
  total: string;
  /**
   * Supply interest rate, without BLND emissions, as a decimal fraction
   * (0.1694 = 16.94%), or null when the
   * pool oracle has no fresh price and the rate is genuinely unknown.
   */
  apy: number | null;
  poolId: string;
  /**
   * The catalog's canonical asset id -- "CODE:ISSUER" for classic assets,
   * null for native XLM (and for anything the catalog leaves unnamed).
   *
   * Carried because Earn's reserves are addressed by SAC contract id, but
   * swapping into one is classic-only (`pathPaymentStrictSend` rejects
   * contract-id assets), so the swap destination has to be rebuilt from the
   * issuer. `assetId` cannot supply it -- a SAC address is not decomposable
   * back into code + issuer.
   */
  canonicalId: string | null;
  /**
   * True when this reserve's contract address is the network's native SAC.
   * Decided by comparing `assetId` to the derived native contract address —
   * NEVER by `code === "XLM"` — because any issuer can mint a classic asset
   * coded "XLM" (the same trap `getBalanceByContractId` guards against).
   * Lets `EarnTokenRow` build the right `TokenIcon` input without a held
   * balance to read the real token shape from.
   */
  isNative: boolean;
  /**
   * The balance backing this row, when the account holds any. Carries the
   * real Token shape so the row renders the exact icon instead of
   * reconstructing one from catalog data alone. Undefined when the account
   * holds none; XLM held only as its minimum balance keeps it, though its
   * row is listed as not held.
   */
  balance?: PricedBalance;
}

/**
 * Partitions the catalog into held rows, the ones with something to deposit,
 * and the rest.
 *
 * Exported and dependency-injected (`findBalance`) so the partitioning rules
 * can be tested without a React tree or a network.
 */
export const buildEarnTokenRows = ({
  options,
  poolId,
  balances,
  networkDetails,
  subentryCount,
  transactionFee,
  findBalance = getBalanceByContractId,
}: {
  options: BlendEarnAssetOption[];
  poolId: string;
  balances: PricedBalanceMap;
  networkDetails: NetworkDetails;
  /** For XLM's spendable amount, as the picker's row and the amount screen. */
  subentryCount?: number;
  /** For XLM's spendable amount, as the picker's row and the amount screen. */
  transactionFee?: string;
  findBalance?: (
    contractId: string,
    balances: PricedBalanceMap,
    networkDetails: NetworkDetails,
  ) => PricedBalance | undefined;
}) => {
  const held: EarnTokenOption[] = [];
  const supported: EarnTokenOption[] = [];

  options.forEach((option) => {
    const offer = option.pools.find((pool) => pool.id === poolId);
    if (!offer) {
      return;
    }

    const balance = findBalance(option.assetId, balances, networkDetails);
    const total = balance?.total ? getBalanceInWholeUnits(balance) : null;

    const isNative = isNativeContract(
      option.assetId,
      networkDetails.networkPassphrase,
    );

    // An unfunded account has no XLM balance to read the code from, so the
    // native contract names it (see `getCatalogTokenCode`).
    const code = getCatalogTokenCode({
      assetId: option.assetId,
      symbol: option.symbol,
      heldCode: balance && "token" in balance ? balance.token.code : undefined,
      canonicalCode: parseCanonicalAsset(option.name)?.code,
      isNative,
    });

    const row: EarnTokenOption = {
      assetId: option.assetId,
      code,
      decimals: option.decimals ?? DEFAULT_DECIMALS,
      total: total ? total.toFixed() : "0",
      // Supply interest only. BLND emissions (`emissionsSupplyApr`) are left
      // out on purpose: Blend's own app shows them apart from the interest
      // rate, and not at all for v2.1 pools, whose emissions can't be claimed
      // yet. Showing them would take a component of their own. Null means no
      // fresh oracle price: unknown, not zero.
      apy: offer.supplyApy,
      poolId: offer.id,
      canonicalId: option.name,
      isNative,
      balance,
    };

    // XLM's total includes the minimum balance, which can't be deposited, so
    // XLM counts as held only when some of it is spendable: the amount its
    // row shows and the amount screen offers. Held only as the reserve, it
    // is listed with the tokens the account doesn't hold, whose tap offers
    // ways to get more. A position's Deposit counts by the same rule.
    if (hasDepositableBalance({ balance, subentryCount, transactionFee })) {
      held.push(row);
    } else {
      supported.push(row);
    }
  });

  // The wallet's tokens list the highest USD value first, then the ones
  // with no price, by amount (see `compareByValueDesc`). The other section
  // holds nothing to deposit, so it keeps the catalog's order.
  held.sort((a, b) =>
    compareByValueDesc(
      { usd: a.balance?.fiatTotal, amount: a.total },
      { usd: b.balance?.fiatTotal, amount: b.total },
    ),
  );

  return { held, supported };
};

/**
 * The picker's rows, built from the Blend catalogs Home keeps (see
 * `useBlendCatalogs`), so the list shows at once on opening. Both catalogs
 * are read again each time the picker comes into focus, and the rows update
 * in place when they land, so the rates are the latest.
 *
 * `isLoading` and `error` are this hook's own reads. The picker shows them
 * only while it has no rows: a refresh keeps the rows it has.
 */
export const useEarnTokens = () => {
  const { account } = useGetActiveAccount();
  const { network } = useAuthenticationStore();
  const { pricedBalances } = useBalancesStore();
  const transactionFee = useTransactionSettingsStore(
    (state) => state.transactionFee,
  );
  const setPool = useEarnStore((state) => state.setPool);
  // Another network's catalogs never show.
  const pools = usePositionsStore((state) =>
    state.poolsNetwork === network ? state.pools : null,
  );
  const earnOptions = usePositionsStore((state) =>
    state.earnOptionsNetwork === network ? state.earnOptions : null,
  );
  const fetchPools = usePositionsStore((state) => state.fetchPools);
  const fetchEarnOptions = usePositionsStore((state) => state.fetchEarnOptions);

  const networkDetails = useMemo(
    () => mapNetworkToNetworkDetails(network),
    [network],
  );

  // The Blend clients already keep only the supported pool, but pick it by
  // its id here too: the flow only ever deposits into this one pool.
  const poolId = getBlendPoolId(networkDetails);
  const pool = useMemo(
    () => pools?.find((candidate) => candidate.id === poolId) ?? null,
    [pools, poolId],
  );

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    if (!poolId) {
      // Defensive only: every way into Earn is gated on
      // isEarnSupportedNetwork, so this should be unreachable in practice.
      setError("Earn is not supported on this network");
      setIsLoading(false);
      return;
    }

    // The store logs its own failures.
    const reads = await Promise.all([
      fetchPools(network),
      fetchEarnOptions(network),
    ]);
    if (reads.includes(false)) {
      setError("Failed to fetch earn tokens");
    }
    setIsLoading(false);
  }, [poolId, network, fetchPools, fetchEarnOptions]);

  useFocusEffect(
    useCallback(() => {
      if (account?.publicKey && network) {
        refetch();
      }
    }, [account?.publicKey, network, refetch]),
  );

  // The rest of Earn reads the pool from its own store. It's set only once
  // the pool catalog is read: a token's Deposit sets it before opening Earn,
  // with the picker under the amount screen.
  useEffect(() => {
    if (pools) {
      setPool(pool);
    }
  }, [pools, pool, setPool]);

  // Built from the stored catalogs rather than by the reads, since the rows
  // also depend on `pricedBalances`, which the balances store repolls every
  // 30s: a deposit or swap moves a row between sections at once, with no
  // read and no remount. They wait for the pool catalog too, which a row's
  // tap hands on to the amount screen.
  const { held, supported } = useMemo(() => {
    if (!earnOptions || !pools || !poolId) {
      return { held: [], supported: [] };
    }
    return buildEarnTokenRows({
      options: earnOptions,
      poolId,
      balances: pricedBalances,
      networkDetails,
      subentryCount: account?.subentryCount ?? 0,
      transactionFee,
    });
  }, [
    earnOptions,
    pools,
    poolId,
    pricedBalances,
    networkDetails,
    account?.subentryCount,
    transactionFee,
  ]);

  return {
    isLoading,
    error,
    held,
    supported,
    pool,
    refetch,
  };
};
