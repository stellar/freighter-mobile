import { NETWORKS } from "config/constants";
import { useAccountsFiatTotalsStore } from "ducks/accountsFiatTotals";
import { HomeTotal } from "helpers/homeTotal";
import { useEffect } from "react";

interface UseSyncAccountsFiatTotalsParams {
  publicKey: string;
  network: NETWORKS;
  /** The active account's total, as Home shows it (`useTotalBalance`). */
  total: HomeTotal;
}

/**
 * Mirrors the active account's total into the accounts fiat totals store
 * (the manage-accounts sheet's per-account USD values). The total is the one
 * Home shows, positions included, and `useTotalBalance` returns the same
 * object until its look, figure or reasons change, so the row stays current
 * without extra requests; fetch cycles skip the active account entirely, and
 * the other accounts' rows only refresh on the explicit triggers (warm-up,
 * pull-to-refresh, sheet open, account switch).
 *
 * `useTotalBalance` reports "loading" for a snapshot that belongs to another
 * account or network, and the store writes nothing for it, so an account
 * switch never lands the old account's total under the new key. The switch
 * clears the balances before the new account is active, so the old account's
 * total briefly drops to its positions alone ("partialLoading"); the store
 * keeps a row's settled value through that look.
 */
export const useSyncAccountsFiatTotals = ({
  publicKey,
  network,
  total,
}: UseSyncAccountsFiatTotalsParams) => {
  const syncAccountFiatTotal = useAccountsFiatTotalsStore(
    (state) => state.syncAccountFiatTotal,
  );

  useEffect(() => {
    if (!publicKey) {
      return;
    }

    syncAccountFiatTotal({ publicKey, network, total });
  }, [publicKey, network, total, syncAccountFiatTotal]);
};
