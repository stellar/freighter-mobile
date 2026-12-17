import Blockaid from "@blockaid/client";
import { NATIVE_TOKEN_NAME, NETWORKS, STORAGE_KEYS } from "config/constants";
import { logger } from "config/logger";
import {
  BalanceMap,
  CustomTokenStorage,
  PricedBalanceMap,
  TokenPricesMap,
} from "config/types";
import { usePricesStore } from "ducks/prices";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { isNativeAssetId, isNativeToken } from "helpers/assetIdentity";
import {
  getLPShareCode,
  isLiquidityPool,
  sortBalances,
} from "helpers/balances";
import { getBalanceInWholeUnits } from "helpers/formatAmount";
import {
  addHiddenTokenToStorage,
  removeHiddenTokenFromStorage,
  retrieveHiddenTokens,
} from "helpers/hiddenTokens";
import { isMainnet } from "helpers/networks";
import { reportActiveAccountBalances } from "services/analytics/accountFunding";
import { ApiError, logApiError } from "services/apiFactory";
import { fetchBalances } from "services/backend";
import { dataStorage } from "services/storage/storageFactory";
import { create } from "zustand";

/** The account and network a balances fetch belongs to. */
export const balancesKeyFor = (publicKey: string, network: NETWORKS) =>
  `${publicKey}:${network}`;

/**
 * A balances read is running with nothing listed and nothing loaded yet for
 * this account and network (`key`), which is when the tokens list shows its
 * spinner: the first load for an account (after unlock, or a switch to
 * another account) until its balances are priced. Whatever must stand down
 * with that spinner, like Home's Add token button, reads this too. A read
 * over loaded balances (Home's pull to refresh, the poll) updates them in
 * place, an unfunded account's empty ones included.
 */
export const isLoadingFirstBalances = (
  state: Pick<BalancesState, "isLoading" | "pricedBalances" | "loadedKey">,
  key: string,
): boolean =>
  state.isLoading &&
  Object.keys(state.pricedBalances).length === 0 &&
  state.loadedKey !== key;

/**
 * The account and network of the fetch started last, and a generation that
 * changes only when that key does. A fetch from an earlier generation (an
 * account or network switch since it started) writes nothing when it lands.
 * Overlapping fetches for the same key all write, the last writer winning.
 */
let latestFetchKey: string | null = null;
let fetchGeneration = 0;

/**
 * Makes every fetch still running write nothing when it lands, for when the
 * store is cleared under them (an account switch, a new or imported account).
 */
export const invalidateBalancesFetches = () => {
  latestFetchKey = null;
  fetchGeneration += 1;
};

/**
 * Balances State Interface
 *
 * Defines the structure of the balances state store using Zustand.
 * This store manages account balances for a given public key and network,
 * along with loading and error states, and methods to fetch the balances.
 *
 * @interface BalancesState
 * @property {BalanceMap} balances - Object mapping balance IDs to Balance objects
 * @property {PricedBalanceMap} pricedBalances - Object mapping balance IDs to PricedBalance objects
 * @property {boolean} isLoading - Indicates if balance data is currently being fetched
 * @property {boolean} isFunded - Whether the account is funded
 * @property {number} subentryCount - The number of subentries for the account
 * @property {string | null} error - Error message of a failed fetch, set only while nothing ever loaded for `errorKey`
 * @property {string | null} fetchedPublicKey - The public key the current balances snapshot was fetched for, null before the first fetch
 * @property {NETWORKS | null} fetchedNetwork - The network the current balances snapshot was fetched for, null before the first fetch
 * @property {string | null} loadedKey - The account and network whose balances and (mainnet) prices have come back at least once
 * @property {string | null} errorKey - The account and network `error` belongs to
 * @property {string[]} hiddenTokenIds - Balance identifiers the user hid for the fetched account and network
 * @property {Function} fetchAccountBalances - Function to fetch account balances from the backend
 * @property {Function} hideToken - Hides a token from the balances list and persists the choice
 * @property {Function} unhideToken - Reverses hideToken
 */
interface BalancesState {
  balances: BalanceMap;
  pricedBalances: PricedBalanceMap;
  scanResults: Blockaid.TokenBulk.TokenBulkScanResponse["results"];
  isLoading: boolean;
  isFunded: boolean;
  subentryCount: number;
  /**
   * Contract IDs in `balances` that are there only because the user saved them
   * locally. The balances view offers removal for these and hide-only for
   * everything else the backend returns on its own.
   */
  localOnlyTokenIds: string[];
  /**
   * Set only while nothing ever loaded for `errorKey`: a failed refresh keeps
   * the last good balances on screen instead.
   */
  error: string | null;
  fetchedPublicKey: string | null;
  fetchedNetwork: NETWORKS | null;
  /** The account:network whose balances AND (mainnet) prices have come back at least once. */
  loadedKey: string | null;
  /** The account:network `error` belongs to; set only when nothing ever loaded for it. */
  errorKey: string | null;
  /**
   * Balance identifiers the user hid. `balances` and `pricedBalances` still
   * hold them, so one source of truth feeds both the visible list and the
   * hidden-tokens sheet; consumers filter with this list.
   */
  hiddenTokenIds: string[];
  fetchAccountBalances: (params: {
    publicKey: string;
    network: NETWORKS;
    contractIds?: string[];
  }) => Promise<void>;
  hideToken: (params: HiddenTokenParams) => Promise<void>;
  unhideToken: (params: HiddenTokenParams) => Promise<void>;
  getBalances: () => BalanceMap;
}

interface HiddenTokenParams {
  publicKey: string;
  network: NETWORKS;
  /** The balance identifier, as keyed in `balances` */
  tokenId: string;
}

/**
 * Whether the store's balances snapshot belongs to the given account and
 * network, so an in-memory update for them is safe to apply.
 */
const isSnapshotFor = (
  state: Pick<BalancesState, "fetchedPublicKey" | "fetchedNetwork">,
  publicKey: string,
  network: NETWORKS,
) => state.fetchedPublicKey === publicKey && state.fetchedNetwork === network;

/**
 * Processes balances and creates priced balances with display information
 *
 * @param balances - The raw balances from the API
 * @param statePricedBalances - Current priced balances to preserve price data
 * @returns A map of priced balances with display information
 */
const getExistingPricedBalances = (
  balances: BalanceMap,
  statePricedBalances: PricedBalanceMap,
): PricedBalanceMap => {
  // Create entries by mapping over balances
  const entries = Object.entries(balances).map(([id, balance]) => {
    // Get existing price data for this balance if available
    const existingPriceData = statePricedBalances[id];

    // Determine the token code based on balance type
    let tokenCode: string;
    let displayName: string;

    if (isLiquidityPool(balance) || !("token" in balance)) {
      // Handle liquidity pool balances
      tokenCode = getLPShareCode(balance);
      displayName = tokenCode;
    } else {
      // Handle regular token balances
      tokenCode = balance.token.code;
      displayName = isNativeToken(balance.token)
        ? NATIVE_TOKEN_NAME
        : tokenCode;
    }

    // Create the priced balance object and keep existing price data if available
    const pricedBalance = {
      ...balance,
      tokenCode,
      displayName,
      // Preserve existing price data if available
      currentPrice: existingPriceData?.currentPrice,
      percentagePriceChange24h: existingPriceData?.percentagePriceChange24h,
      fiatCode: existingPriceData?.fiatCode,
      // fiatTotal is a derived product (total × price), so recompute it
      // against THIS balance's total instead of carrying the previous map's
      // product verbatim — the carried value belongs to whatever balance
      // produced it (e.g. another account's XLM right after an add/import
      // wallet, or a pre-send total), and on price-fetch failures this map
      // becomes state, making the wrong value stick.
      fiatTotal:
        existingPriceData?.currentPrice &&
        getBalanceInWholeUnits(balance).multipliedBy(
          existingPriceData.currentPrice,
        ),
    };

    // Return entry as [id, pricedBalance] tuple
    return [id, pricedBalance] as [string, typeof pricedBalance];
  });

  // Convert the entries array to an object and sort it
  return sortBalances(Object.fromEntries(entries) as PricedBalanceMap);
};

/**
 * Updates priced balances with new price data from the prices store
 *
 * @param existingPricedBalances - Current priced balances to update
 * @param prices - New price data from the prices store
 * @returns Updated priced balances with new price data
 */
const getUpdatedPricedBalances = (
  existingPricedBalances: PricedBalanceMap,
  prices: TokenPricesMap,
): PricedBalanceMap => {
  const updatedPricedBalances: PricedBalanceMap = { ...existingPricedBalances };

  Object.entries(prices).forEach(([id, priceData]) => {
    if (updatedPricedBalances[id]) {
      updatedPricedBalances[id] = {
        ...updatedPricedBalances[id],
        ...priceData,
        fiatCode: "USD",
        fiatTotal:
          priceData.currentPrice &&
          getBalanceInWholeUnits(updatedPricedBalances[id]).multipliedBy(
            priceData.currentPrice,
          ),
      };
    }
  });

  // Sort the updated priced balances
  return sortBalances(updatedPricedBalances);
};

/**
 * Fetches and processes priced balances with a timeout for price fetching
 *
 * @param isStale - Whether a fetch for another account or network has
 *   started since, so this one must not write
 * @returns The priced balances, and whether the price fetch succeeded. On a
 *   price error the balances keep their old prices, so only `pricesOk` tells
 *   the two cases apart.
 */
const fetchPricedBalances = async (
  set: (state: Partial<BalancesState>) => void,
  balances: BalanceMap,
  statePricedBalances: PricedBalanceMap,
  params: { publicKey: string; network: NETWORKS },
  isStale: () => boolean,
): Promise<{ pricedBalances: PricedBalanceMap; pricesOk: boolean }> => {
  // Initialize pricedBalances with basic balance data
  const existingPricedBalances = getExistingPricedBalances(
    balances,
    statePricedBalances,
  );

  const { fetchPricesForBalances } = usePricesStore.getState();

  // Fetch updated prices for the balances using the prices store
  const priceFetchPromise = fetchPricesForBalances({
    balances,
    publicKey: params.publicKey,
    network: params.network,
  });

  // Wait a maximum of 3 seconds for prices to be fetched
  try {
    await Promise.race([
      priceFetchPromise,
      new Promise((_, reject) =>
        // eslint-disable-next-line no-promise-executor-return
        setTimeout(() => reject(new Error("Price fetch timeout")), 3000),
      ),
    ]);
  } catch (error) {
    // If price fetch times out, set existing data and continue fetching
    if (!isStale()) {
      set({ pricedBalances: existingPricedBalances, isLoading: false });
    }
  }

  // Make sure to wait until the prices finishes fetching
  const pricesOk = (await priceFetchPromise) === true;

  // Get the updated prices for this network from the store
  const { pricesByNetwork, error: pricesError } = usePricesStore.getState();
  const prices = pricesByNetwork[params.network] ?? {};

  if (pricesError || Object.keys(prices).length === 0) {
    // Return existing data in case of price fetch error
    return { pricedBalances: existingPricedBalances, pricesOk };
  }

  // Update pricedBalances with price data from the prices store
  return {
    pricedBalances: getUpdatedPricedBalances(existingPricedBalances, prices),
    pricesOk,
  };
};

/**
 * Extracts scan results from balances returned by the backend
 * Backend already performs Blockaid scans and includes blockaidData in each balance
 *
 * @param balances The balances with blockaidData from backend
 * @param network The current network
 * @returns An object with scan results extracted from balance blockaidData
 */
const extractScanResultsFromBalances = (
  pricedBalances: PricedBalanceMap,
  network: NETWORKS,
) => {
  if (!isMainnet(network)) {
    return {};
  }

  const scanResults: Record<string, Blockaid.Token.TokenScanResponse> = {};

  Object.entries(pricedBalances).forEach(([tokenIdentifier, balance]) => {
    // Native has no scan result; liquidity pools are detected by their shape.
    if (isNativeAssetId(tokenIdentifier) || isLiquidityPool(balance)) {
      return;
    }

    const blockaidData =
      "blockaidData" in balance
        ? (balance as { blockaidData?: Blockaid.Token.TokenScanResponse })
            .blockaidData
        : undefined;
    if (blockaidData) {
      const scanKey = tokenIdentifier.includes(":")
        ? tokenIdentifier.replace(":", "-")
        : tokenIdentifier;
      scanResults[scanKey] = blockaidData;
    }
  });

  return { results: scanResults, error: null };
};

/**
 * Retrieves custom tokens from local storage
 *
 * @param params The network and publicKey to retrieve tokens for
 * @returns An array of custom token contract IDs for the specified network and publicKey
 */
const retrieveCustomTokens = async (params: {
  network: NETWORKS;
  publicKey: string;
}): Promise<string[]> => {
  const { network, publicKey } = params;

  try {
    const customTokenList = await dataStorage.getItem(
      STORAGE_KEYS.CUSTOM_TOKEN_LIST,
    );

    if (!customTokenList) {
      return [];
    }

    const storage = JSON.parse(customTokenList) as CustomTokenStorage;

    // Check if user has tokens for this public key and network
    if (!storage[publicKey] || !storage[publicKey][network]) {
      return [];
    }

    // Map tokens to contract IDs
    return storage[publicKey][network].map((token) => token.contractId);
  } catch (error) {
    // Log error but don't break the flow - return empty array instead
    logger.error(
      "retrieveCustomTokens",
      "Error retrieving custom tokens:",
      error,
    );

    return [];
  }
};

/**
 * Balances Store
 *
 * A Zustand store that manages the state of account balances in the application.
 * Handles fetching, storing, and error states for token balances.
 */
export const useBalancesStore = create<BalancesState>((set, get) => ({
  balances: {} as BalanceMap,
  pricedBalances: {} as PricedBalanceMap,
  scanResults: {} as Blockaid.TokenBulk.TokenBulkScanResponse["results"],
  isLoading: false,
  isFunded: false,
  subentryCount: 0,
  localOnlyTokenIds: [],
  error: null,
  fetchedPublicKey: null,
  fetchedNetwork: null,
  loadedKey: null,
  errorKey: null,
  hiddenTokenIds: [],
  fetchAccountBalances: async (params) => {
    // It can happen that the public key is not available yet during app initialization
    // In this case, we should early return and wait for the public key to be available
    // to prevent UI glitches due to balances fetching error
    if (!params.publicKey) return;

    const key = balancesKeyFor(params.publicKey, params.network);
    if (key !== latestFetchKey) {
      latestFetchKey = key;
      fetchGeneration += 1;
    }
    const generation = fetchGeneration;
    const isStale = () => fetchGeneration !== generation;

    try {
      // A first load's error holds through its retries; another account's
      // or network's goes.
      set((state) => ({
        isLoading: true,
        ...(state.errorKey === key ? {} : { error: null, errorKey: null }),
      }));

      const [customTokensContractsIds, hiddenTokenIds] = await Promise.all([
        retrieveCustomTokens({
          network: params.network,
          publicKey: params.publicKey,
        }),
        retrieveHiddenTokens({
          network: params.network,
          publicKey: params.publicKey,
        }),
      ]);
      if (isStale()) return;

      // Combine provided contract IDs with custom token contract IDs
      const allContractIds = [
        ...(params.contractIds || []),
        ...customTokensContractsIds,
      ];

      // Fetch balances with combined contract IDs. Read the v2 flag from the
      // store at call time (not a captured value) so a freshly resolved
      // Amplitude flag isn't missed — mirrors the token-prices flag below.
      const {
        balances,
        isFunded,
        subentryCount,
        localOnlyTokenIds,
        error: balancesError,
      } = await fetchBalances({
        ...params,
        contractIds: allContractIds,
        useV2: useRemoteConfigStore.getState().use_balances_v2,
      });

      if (isStale()) return;

      if (!balances) {
        throw new Error("No balances returned from API");
      }

      // Set the "raw" balances right away as they don't depend on prices being fetched
      set((state) => ({
        balances,
        isFunded: isFunded ?? false,
        subentryCount: subentryCount ?? 0,
        fetchedPublicKey: params.publicKey,
        fetchedNetwork: params.network,
        // The raw fields now belong to this key, so another key's
        // loaded mark must not sit over them.
        ...(state.loadedKey === key ? {} : { loadedKey: null }),
        localOnlyTokenIds: localOnlyTokenIds ?? [],
        hiddenTokenIds: isSnapshotFor(state, params.publicKey, params.network)
          ? state.hiddenTokenIds
          : hiddenTokenIds,
      }));

      // Get existing state priced balances to preserve price data
      const statePricedBalances = get().pricedBalances;
      const { pricedBalances, pricesOk } = await fetchPricedBalances(
        set,
        balances,
        statePricedBalances,
        params,
        isStale,
      );
      if (isStale()) return;

      const scanResult = extractScanResultsFromBalances(
        pricedBalances,
        params.network,
      );

      // Update scan results in state
      set((state) => ({
        scanResults: {
          ...state.scanResults,
          ...scanResult.results,
        },
      }));

      set({
        pricedBalances,
        isLoading: false,
        error: null,
        loadedKey: key,
        errorKey: null,
      });

      // account.funded detection. It reads only the data fetched above and
      // adds no request. Not awaited: telemetry must not delay the fetch.
      // The hidden tokens are the ones of this account, as the Home total
      // uses them.
      const currentState = get();
      reportActiveAccountBalances({
        publicKey: params.publicKey,
        network: params.network,
        isFunded,
        pricedBalances,
        hiddenTokenIds: isSnapshotFor(
          currentState,
          params.publicKey,
          params.network,
        )
          ? currentState.hiddenTokenIds
          : hiddenTokenIds,
        pricesOk,
        balancesError,
      });
    } catch (error) {
      // Backend API errors come from the axios interceptor as plain ApiError
      // objects (not Error instances) with the server's reason in `data`.
      const apiError =
        typeof error === "object" &&
        error !== null &&
        "isNetworkError" in error &&
        "status" in error
          ? (error as ApiError)
          : null;

      const message =
        apiError?.message ??
        (error instanceof Error ? error.message : "Failed to fetch balances");

      logApiError(
        "balances.fetchAccountBalances",
        "Network unreachable while fetching account balances",
        "Failed to fetch account balances",
        error,
        {
          network: params.network,
          // Structured, so sanitizeLogData can redact it for opt-out users —
          // interpolating it into an error message would bypass the redactor.
          publicKey: params.publicKey,
          ...(apiError && {
            status: apiError.status,
            isNetworkError: apiError.isNetworkError,
            responseData: apiError.data,
          }),
        },
      );

      if (isStale()) return;

      // After a good load the last good balances stay, with no error.
      set((state) =>
        state.loadedKey === key
          ? { isLoading: false }
          : { isLoading: false, error: message, errorKey: key },
      );
    }
  },
  /**
   * Hides a token from the balances list. The choice is persisted per account
   * and network, so it survives app restarts and logouts. Native XLM is never
   * hidden: it pays every fee, and Send and Swap read it from the visible list.
   *
   * @throws when the storage write fails, after logging it
   */
  hideToken: async ({ publicKey, network, tokenId }) => {
    if (isNativeAssetId(tokenId)) {
      return;
    }

    try {
      await addHiddenTokenToStorage({ publicKey, network, tokenId });

      set((state) => {
        // The store may belong to another account or network by now (a
        // switch during the write). Storage already has the change, and
        // that account's next fetch reads it, so leave the list alone.
        if (!isSnapshotFor(state, publicKey, network)) {
          return {};
        }

        return {
          hiddenTokenIds: state.hiddenTokenIds.includes(tokenId)
            ? state.hiddenTokenIds
            : [...state.hiddenTokenIds, tokenId],
        };
      });
    } catch (error) {
      logger.error("hideToken", "Error hiding token:", error);
      throw error;
    }
  },
  /**
   * Reverses {@link hideToken}.
   *
   * @throws when the storage write fails, after logging it
   */
  unhideToken: async ({ publicKey, network, tokenId }) => {
    try {
      await removeHiddenTokenFromStorage({ publicKey, network, tokenId });

      set((state) => {
        // Same guard as hideToken
        if (!isSnapshotFor(state, publicKey, network)) {
          return {};
        }

        return {
          hiddenTokenIds: state.hiddenTokenIds.filter((id) => id !== tokenId),
        };
      });
    } catch (error) {
      logger.error("unhideToken", "Error unhiding token:", error);
      throw error;
    }
  },
  getBalances: () => get().balances,
}));
