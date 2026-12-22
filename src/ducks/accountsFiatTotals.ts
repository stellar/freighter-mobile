import { BigNumber } from "bignumber.js";
import { BlendPoolPosition } from "config/blendTypes";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import { logger } from "config/logger";
import { BalanceMap, TokenPricesMap } from "config/types";
import { usePricesStore } from "ducks/prices";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import {
  getTokenIdentifier,
  getTokenIdentifiersFromBalances,
  omitHiddenBalances,
} from "helpers/balances";
import { getBalanceInWholeUnits } from "helpers/formatAmount";
import { retrieveHiddenTokens } from "helpers/hiddenTokens";
import {
  HomeTotal,
  HomeTotalPositionsPart,
  getAccountTotalLabel,
  getHomeTotal,
  hasFailedReason,
  isPositionsOffered,
} from "helpers/homeTotal";
import { isMainnet } from "helpers/networks";
import { fetchBalances } from "services/backend";
import { getBlendPositionsForAccounts } from "services/blend";
import { create } from "zustand";

/**
 * Number of accounts fetched concurrently per batch. Batches run sequentially
 * so a wallet with many accounts doesn't fire all its balance requests at
 * once (the backend rate-limits per IP).
 */
export const ACCOUNTS_FIAT_TOTALS_BATCH_SIZE = 6;

/**
 * How long fetched totals stay fresh. Within this window a re-open of the
 * account list reuses the cached totals instead of refetching every account.
 */
export const ACCOUNTS_FIAT_TOTALS_TTL_MS = 3 * 60 * 1000;

interface FetchAccountsFiatTotalsParams {
  publicKeys: string[];
  network: NETWORKS;
  forceRefresh?: boolean;
  /**
   * Account to skip in the fetch — pass the active account, whose total is
   * already kept current from the app's own balances via
   * `syncAccountFiatTotal`, saving one request per cycle.
   */
  excludePublicKey?: string;
}

interface SyncAccountFiatTotalParams {
  publicKey: string;
  network: NETWORKS;
  /** The active account's total, as Home shows it (`useTotalBalance`). */
  total: HomeTotal;
}

/**
 * One account's entry in the wallets list.
 *
 * The label is the finished display string rather than a number, because the
 * choice between "$1,234.56", "$0.00" and "--" needs inputs (funded state,
 * whether anything priced, whether a read failed) that only the fetch cycle
 * holds — see `getHomeTotal`. `hasError` is kept alongside so an account with
 * a failed read is retried by the next trigger instead of being treated as
 * successfully fetched.
 */
export interface AccountFiatTotal {
  label: string;
  hasError: boolean;
}

/**
 * State for the accounts fiat totals store
 *
 * @interface AccountsFiatTotalsState
 * @property {Record<string, AccountFiatTotal>} fiatTotals - Display entry keyed
 *   by publicKey. A missing key means the account hasn't been fetched yet (the
 *   row spinner covers that); a present entry always carries a label to show,
 *   "--" included. The active account's entry is maintained by
 *   `syncAccountFiatTotal`, not fetched.
 * @property {boolean} isLoading - Whether a fetch cycle is in flight
 * @property {number | null} lastUpdatedAt - Timestamp of the last completed fetch
 * @property {NETWORKS | null} lastNetwork - Network the current totals belong to
 * @property {Function} fetchAccountsFiatTotals - Fetches USD totals for the given accounts
 */
interface AccountsFiatTotalsState {
  fiatTotals: Record<string, AccountFiatTotal>;
  isLoading: boolean;
  lastUpdatedAt: number | null;
  lastNetwork: NETWORKS | null;
  fetchAccountsFiatTotals: (
    params: FetchAccountsFiatTotalsParams,
  ) => Promise<void>;
  syncAccountFiatTotal: (params: SyncAccountFiatTotalParams) => void;
  /**
   * Wipes all totals and aborts any in-flight fetch cycle. Called from
   * `clearAccountData` so one wallet lifetime's totals never bleed into the
   * next (e.g. wipe → restore of the same seed within the TTL).
   */
  resetAccountsFiatTotals: () => void;
}

/**
 * Sums the USD value of every priced token in an account's balances, each
 * valued in whole units. Tokens without a known price (LP shares, unpriced
 * custom tokens, price fetch failures) contribute zero.
 *
 * Also reports how many tokens actually priced, which is what separates a
 * genuine zero from a total that couldn't be read: a funded account where
 * nothing priced sums to zero, but that zero is not a fact about its worth.
 */
const computeFiatTotal = (
  balances: BalanceMap,
  prices: TokenPricesMap,
): { total: BigNumber; pricedCount: number } =>
  Object.values(balances).reduce(
    (acc, balance) => {
      const identifier = getTokenIdentifier(balance);
      const currentPrice = identifier ? prices[identifier]?.currentPrice : null;

      if (!currentPrice) {
        return acc;
      }

      return {
        total: acc.total.plus(
          getBalanceInWholeUnits(balance).multipliedBy(currentPrice),
        ),
        pricedCount: acc.pricedCount + 1,
      };
    },
    { total: new BigNumber(0), pricedCount: 0 },
  );

/**
 * Accounts Fiat Totals Store
 *
 * Holds the total USD value of EVERY account in the wallet (not just the
 * active one) for the account-switcher list. Balances are fetched per account
 * in small sequential batches and priced through the shared prices store
 * cache, with results applied progressively so rows fill in batch by batch.
 *
 * Fetches are deliberately infrequent — users mostly live on one account, so
 * the list only refreshes on the Home warm-up (once per network landing),
 * pull-to-refresh, sheet open (TTL-gated) and account switches; the active
 * account's own row is instead kept current from the app's balances via
 * `syncAccountFiatTotal`. Notably, neither the 30s balances poll nor
 * active-account movement triggers a refetch of the other accounts.
 *
 * Fiat values are mainnet-only: on other networks the store clears itself and
 * never hits the backend.
 */
export const useAccountsFiatTotalsStore = create<AccountsFiatTotalsState>(
  (set, get) => {
    /**
     * Monotonic token identifying the latest fetch request. A new cycle (or a
     * non-mainnet clear) bumps it, so an in-flight batch loop from a previous
     * cycle aborts at its next checkpoint instead of writing stale totals —
     * e.g. mainnet values landing after the user switched to testnet.
     * Closure-scoped (not module-level) so it follows the store instance.
     */
    let fetchGeneration = 0;

    return {
      fiatTotals: {},
      isLoading: false,
      lastUpdatedAt: null,
      lastNetwork: null,

      fetchAccountsFiatTotals: async ({
        publicKeys,
        network,
        forceRefresh = false,
        excludePublicKey = undefined,
      }) => {
        if (!isMainnet(network)) {
          get().resetAccountsFiatTotals();

          // No feed here, so nothing is fetched and every account's total is a
          // known zero. Filled in so the row never has to infer a missing
          // entry (and never shows "--" on a network that simply has no
          // prices).
          const noFeedLabel = getAccountTotalLabel(
            getHomeTotal({
              hasPriceFeed: false,
              tokens: {
                state: "loaded",
                isFunded: false,
                totalUsd: new BigNumber(0),
                hasPrices: false,
              },
              positions: {
                state: "not_offered",
                positions: [],
                isUpdating: false,
              },
              isPastWait: true,
            }),
          );

          set({
            lastNetwork: network,
            fiatTotals: Object.fromEntries(
              publicKeys.map((publicKey) => [
                publicKey,
                { label: noFeedLabel, hasError: false },
              ]),
            ),
          });
          return;
        }

        const { fiatTotals, isLoading, lastUpdatedAt, lastNetwork } = get();

        // A forced call (pull-to-refresh, account switch) supersedes an
        // in-flight cycle instead of being dropped: the generation bump
        // below makes the old cycle abort at its next checkpoint.
        if (isLoading && !forceRefresh) {
          return;
        }

        // The active account's total is synced from the app's own balances,
        // so fetching it again would be a wasted request.
        const keysToFetch = publicKeys.filter(
          (publicKey) => publicKey !== excludePublicKey,
        );

        const isSameNetwork = lastNetwork === network;
        const isFresh =
          lastUpdatedAt !== null &&
          Date.now() - lastUpdatedAt < ACCOUNTS_FIAT_TOTALS_TTL_MS;
        // Failed entries don't count as fetched, so a reopen within the TTL
        // retries them instead of leaving rows on "--" until it expires.
        const hasAllAccounts = keysToFetch.every(
          (publicKey) =>
            fiatTotals[publicKey] != null && !fiatTotals[publicKey].hasError,
        );

        if (!forceRefresh && isSameNetwork && isFresh && hasAllAccounts) {
          return;
        }

        // Totals from another network are meaningless here — drop them so
        // the list never shows stale values while the new fetch is in
        // flight. The excluded (active) account's entry survives the clear:
        // it's owned by the sync, which only writes values for the current
        // network, and this cycle won't refetch it — on first launch the
        // sync usually lands just before this first cycle, and wiping it
        // would leave the active row stuck at $0.00.
        const preservedTotals =
          excludePublicKey != null && fiatTotals[excludePublicKey] != null
            ? { [excludePublicKey]: fiatTotals[excludePublicKey] }
            : {};

        set({
          isLoading: true,
          ...(isSameNetwork ? {} : { fiatTotals: preservedTotals }),
        });

        fetchGeneration += 1;
        const thisGeneration = fetchGeneration;
        const {
          use_balances_v2: useBalancesV2,
          isInitialized: isFlagsInitialized,
          positions_enabled: positionsEnabled,
        } = useRemoteConfigStore.getState();
        // Read once per cycle, so the flags settling mid-cycle can't give
        // one batch positions and the next none.
        const shouldFetchPositions = isPositionsOffered({
          network,
          isInitialized: !!isFlagsInitialized,
          positionsEnabled: !!positionsEnabled,
        });

        // The prices store skips identifiers it already holds, so without an
        // occasional forced pass a quote fetched once would price totals for
        // the whole session. Forced and stale (TTL-expired / other-network)
        // cycles refresh quotes; each identifier only once per cycle, so
        // tokens shared across accounts (e.g. XLM) aren't refetched per batch.
        const shouldRefreshPrices = forceRefresh || !isFresh || !isSameNetwork;
        const refreshedTokens = new Set<string>();
        // The prices store swallows fetch errors (keeping whatever quotes it
        // had), so totals computed after a failed fetch can be silently
        // understated. Track it and skip the freshness stamp below — the TTL
        // must not protect known-suspect numbers from the next trigger.
        let pricesFetchFailed = false;

        try {
          for (
            let i = 0;
            i < keysToFetch.length;
            i += ACCOUNTS_FIAT_TOTALS_BATCH_SIZE
          ) {
            const batch = keysToFetch.slice(
              i,
              i + ACCOUNTS_FIAT_TOTALS_BATCH_SIZE,
            );

            // One positions request covers the whole batch. Its failure is
            // this batch's alone: the rows fall back to their tokens figure
            // and the next trigger retries them.
            // Resolves to undefined when positions aren't offered, and to null
            // when the request failed.
            const positionsRequest: Promise<
              Record<string, BlendPoolPosition[]> | null | undefined
            > = shouldFetchPositions
              ? getBlendPositionsForAccounts({
                  publicKeys: batch,
                  networkDetails: mapNetworkToNetworkDetails(network),
                }).catch((error) => {
                  logger.warn(
                    "fetchAccountsFiatTotals",
                    "Failed to fetch positions for accounts",
                    { publicKeys: batch, error },
                  );

                  return null;
                })
              : Promise.resolve(undefined);

            // eslint-disable-next-line no-await-in-loop
            const results = await Promise.all(
              batch.map(async (publicKey) => {
                try {
                  // Deliberately no contractIds (locally-added custom
                  // tokens), so those balances are not in the total — the
                  // extension's wallets list makes the same trade-off. Held
                  // SEP-41 balances that the balances endpoint returns are
                  // still priced, because the prices backend prices contract
                  // tokens.
                  const [{ balances, isFunded }, hiddenTokenIds] =
                    await Promise.all([
                      fetchBalances({
                        publicKey,
                        network,
                        useV2: useBalancesV2,
                        shouldSkipScan: true,
                      }),
                      retrieveHiddenTokens({ publicKey, network }),
                    ]);

                  return {
                    publicKey,
                    // Hidden tokens don't count, matching the Home header and
                    // the active account's synced row.
                    balances: omitHiddenBalances(
                      balances ?? {},
                      hiddenTokenIds,
                    ),
                    isFunded: isFunded ?? false,
                  };
                } catch (error) {
                  // One account failing shouldn't blank out the whole list —
                  // its row shows "--" and the next trigger retries it. Warn
                  // (not error): a per-account fetch failing is an expected
                  // offline/backend hiccup, logged as forensic context.
                  logger.warn(
                    "fetchAccountsFiatTotals",
                    "Failed to fetch balances for account",
                    { publicKey, error },
                  );

                  return { publicKey, balances: null, isFunded: false };
                }
              }),
            );

            // Started beside the balances reads, so it is normally in by now.
            // eslint-disable-next-line no-await-in-loop
            const positionsByKey = await positionsRequest;

            const tokens = [
              ...new Set(
                results.flatMap(({ balances }) =>
                  balances ? getTokenIdentifiersFromBalances(balances) : [],
                ),
              ),
            ];

            const tokensToPrice = shouldRefreshPrices
              ? tokens.filter((token) => !refreshedTokens.has(token))
              : tokens;

            if (tokensToPrice.length > 0) {
              // On non-refreshing cycles this still dedupes against the shared
              // prices cache, so tokens held by several accounts (e.g. XLM)
              // are only requested once.
              // eslint-disable-next-line no-await-in-loop
              const pricesOk = await usePricesStore
                .getState()
                .fetchPricesForTokenIds({
                  tokens: tokensToPrice,
                  network,
                  forceRefresh: shouldRefreshPrices,
                });

              if (!pricesOk) {
                pricesFetchFailed = true;
              } else if (shouldRefreshPrices) {
                tokensToPrice.forEach((token) => refreshedTokens.add(token));
              }
            }

            // Superseded (e.g. the network switched mid-flight)? The newer
            // cycle owns the state now — abort without writing.
            if (fetchGeneration !== thisGeneration) {
              return;
            }

            const prices = usePricesStore.getState().pricesByNetwork[network];

            // The label is decided here rather than in the row because this is
            // the only place that knows all of it: whether the reads failed,
            // whether the account is funded, and whether anything priced.
            // Rows update once per batch, when every part has settled, so no
            // wait applies (`isPastWait`).
            const batchTotals: Record<string, AccountFiatTotal> = {};
            results.forEach(({ publicKey, balances, isFunded }) => {
              const { total, pricedCount } = balances
                ? computeFiatTotal(balances, prices ?? {})
                : { total: new BigNumber(0), pricedCount: 0 };
              let positionsState: HomeTotalPositionsPart["state"] = "loaded";
              if (positionsByKey === undefined) {
                positionsState = "not_offered";
              } else if (positionsByKey === null) {
                positionsState = "failed";
              }

              const homeTotal = getHomeTotal({
                // Past the guard above, so the network prices tokens.
                hasPriceFeed: true,
                tokens: {
                  state: balances ? "loaded" : "failed",
                  isFunded,
                  totalUsd: total,
                  hasPrices: pricedCount > 0,
                },
                positions: {
                  state: positionsState,
                  positions: positionsByKey?.[publicKey] ?? [],
                  isUpdating: false,
                },
                isPastWait: true,
              });

              batchTotals[publicKey] = {
                label: getAccountTotalLabel(homeTotal),
                hasError: hasFailedReason(homeTotal),
              };
            });

            set({ fiatTotals: { ...get().fiatTotals, ...batchTotals } });
          }

          // Superseded after the last batch checkpoint? The newer cycle
          // owns isLoading and the freshness stamp — don't stomp them.
          if (fetchGeneration === thisGeneration) {
            set({
              isLoading: false,
              // Totals possibly computed from missing quotes don't get the
              // TTL's protection: leave the cache stale so the next trigger
              // refetches. Legitimately unpriced tokens (no market price)
              // are unaffected — this only trips on request failures.
              lastUpdatedAt: pricesFetchFailed ? null : Date.now(),
              lastNetwork: network,
            });
          }
        } catch (error) {
          // Per-account and price errors are already handled above; this is a
          // safety net so isLoading can't get stuck if something unexpected
          // throws mid-cycle. Warn (not error): the wallets-list totals are a
          // nice-to-have, and a row with no entry keeps its shimmer until its batch
          // lands.
          logger.warn(
            "fetchAccountsFiatTotals",
            "Unexpected error during totals fetch cycle",
            { error },
          );

          if (fetchGeneration === thisGeneration) {
            set({ isLoading: false, lastNetwork: network });
          }
        }
      },

      /**
       * Keeps the active account's total in step with balances the app
       * already holds, without hitting the backend — its row is always
       * current and the fetch cycles skip it. Deliberately does NOT
       * invalidate the other accounts' cache: their values change with live
       * prices on every balances poll, and treating that drift as movement
       * used to defeat the TTL and refetch every account each poll. The
       * other rows refresh on the TTL'd triggers instead (sheet open,
       * pull-to-refresh, account switch).
       */
      syncAccountFiatTotal: ({ publicKey, network, total }) => {
        // Fiat totals are mainnet-only. Right after a switch to another
        // network, the balances store still briefly holds the previous
        // mainnet data until the refetch replaces it, so syncing in that
        // window would write USD totals into a store that was just cleared
        // for the new network.
        if (!isMainnet(network)) {
          return;
        }

        const current = get().fiatTotals[publicKey];

        // No figure yet while still loading (`loading`, or `partialLoading`
        // with nothing countable): the row keeps shimmering rather than
        // taking a placeholder. A `partialLoading` figure is part of the
        // whole, so it only fills a row that has nothing yet: an account
        // switch clears the balances while the old account is still active
        // (its total drops to the positions alone), and positions trail a
        // deposit, and neither may overwrite the row's last settled value.
        if (
          total.look === "loading" ||
          (total.look === "partialLoading" &&
            (total.totalUsd === null || current != null))
        ) {
          return;
        }

        // Same helper as the fetch cycle and the Home total, so the active
        // account's row can't disagree with the figure shown above it.
        const label = getAccountTotalLabel(total);
        const hasError = hasFailedReason(total);

        if (current?.label === label && current.hasError === hasError) {
          return;
        }

        set({
          fiatTotals: { ...get().fiatTotals, [publicKey]: { label, hasError } },
        });
      },

      resetAccountsFiatTotals: () => {
        // The generation bump aborts any in-flight cycle at its next
        // checkpoint — an external setState alone couldn't, and the old
        // cycle would write its (pre-reset) totals back a moment later.
        fetchGeneration += 1;

        set({
          fiatTotals: {},
          isLoading: false,
          lastUpdatedAt: null,
          lastNetwork: null,
        });
      },
    };
  },
);
