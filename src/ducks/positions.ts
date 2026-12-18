import { AwaitedPositionChange } from "components/screens/PositionsScreen/helpers/awaitedPositionChange";
import {
  BlendCatalogPool,
  BlendEarnAssetOption,
  BlendPoolPosition,
} from "config/blendTypes";
import {
  NETWORKS,
  NetworkDetails,
  mapNetworkToNetworkDetails,
} from "config/constants";
import { logger } from "config/logger";
import {
  getBlendEarnOptions,
  getBlendPools,
  getBlendPositions,
} from "services/blend";
import { create } from "zustand";

/**
 * Numbers every positions read, so only the one started last may write: a
 * slow read of older positions can never put them back over newer ones.
 */
let positionsReadId = 0;

/** A catalog read in flight, and the network it is for. */
interface CatalogRead {
  network: NETWORKS;
  /** Settles true once the catalog is stored, false if the read failed. */
  done: Promise<boolean>;
}

/**
 * Each catalog's read in flight, so the screens that keep the catalogs
 * fresh (Home, a pool or token screen over it, and Earn's token picker)
 * never request the same catalog twice at once.
 */
const catalogReadsInFlight: {
  pools: CatalogRead | null;
  earnOptions: CatalogRead | null;
} = { pools: null, earnOptions: null };

/**
 * Reads one catalog for `network` and stores it with `read`. While a read of
 * it for that network is in flight, a caller waits for that read instead.
 * Settles true once the catalog is stored; a failure is logged, leaves what
 * the store holds, and settles false.
 */
const readCatalogOnce = (
  catalog: keyof typeof catalogReadsInFlight,
  network: NETWORKS,
  read: (networkDetails: NetworkDetails) => Promise<void>,
): Promise<boolean> => {
  const inFlight = catalogReadsInFlight[catalog];
  if (inFlight?.network === network) {
    return inFlight.done;
  }

  // Starts on the next tick, so the read is registered before any of it
  // runs, even a part that fails at once.
  const done: Promise<boolean> = Promise.resolve()
    .then(() => read(mapNetworkToNetworkDetails(network)))
    .then(
      () => true,
      (error) => {
        logger.error("usePositionsStore", `Failed to fetch ${catalog}`, error);
        return false;
      },
    )
    .finally(() => {
      if (catalogReadsInFlight[catalog]?.done === done) {
        catalogReadsInFlight[catalog] = null;
      }
    });
  catalogReadsInFlight[catalog] = { network, done };
  return done;
};

/** The account and network a positions read belongs to. */
export const positionsKeyFor = (publicKey: string, network: NETWORKS) =>
  `${publicKey}:${network}`;

interface PositionsState {
  /** The account and network the positions below belong to. */
  fetchedKey: string | null;
  positions: BlendPoolPosition[];
  /** A read for `fetchedKey` has succeeded at least once. */
  hasLoaded: boolean;
  isLoading: boolean;
  /**
   * When the last read for `fetchedKey` started, in epoch ms; 0 before any.
   * Refreshes time themselves from it, so coming back to a screen never
   * reads again sooner than the refresh interval.
   */
  lastReadStartedAt: number;
  /**
   * Set only while nothing good is there to show: a failed refresh keeps the
   * last positions on screen instead.
   */
  error: string | null;
  /**
   * The pool catalog, for a token's Deposit and whether a pool is frozen;
   * null until read.
   */
  pools: BlendCatalogPool[] | null;
  poolsNetwork: NETWORKS | null;
  /** When the pool catalog was last read, in epoch ms; 0 before any. */
  poolsReadAt: number;
  /**
   * The earn catalog, for Earn's token picker and the empty tab's "Earn up
   * to"; null until read.
   */
  earnOptions: BlendEarnAssetOption[] | null;
  earnOptionsNetwork: NETWORKS | null;
  /** When the earn catalog was last read, in epoch ms; 0 before any. */
  earnOptionsReadAt: number;
  /** A deposit or withdrawal Home is waiting to see (see `AwaitedPositionChange`). */
  awaitedChange: AwaitedPositionChange | null;

  fetchPositions: (params: {
    publicKey: string;
    network: NETWORKS;
  }) => Promise<BlendPoolPosition[] | null>;
  /** Settles true once the pool catalog is stored, false if the read failed. */
  fetchPools: (network: NETWORKS) => Promise<boolean>;
  /** Settles true once the earn catalog is stored, false if the read failed. */
  fetchEarnOptions: (network: NETWORKS) => Promise<boolean>;
  setAwaitedChange: (awaitedChange: AwaitedPositionChange | null) => void;
  reset: () => void;
}

const initialState = {
  fetchedKey: null,
  positions: [],
  hasLoaded: false,
  isLoading: false,
  lastReadStartedAt: 0,
  error: null,
  pools: null,
  poolsNetwork: null,
  poolsReadAt: 0,
  earnOptions: null,
  earnOptionsNetwork: null,
  earnOptionsReadAt: 0,
  awaitedChange: null,
};

/**
 * Home's Blend positions: the Positions tab and the pool and token screens it
 * opens all read them from here, so a refresh updates every one of them.
 */
export const usePositionsStore = create<PositionsState>()((set, get) => ({
  ...initialState,

  fetchPositions: async ({ publicKey, network }) => {
    positionsReadId += 1;
    const readId = positionsReadId;
    const key = positionsKeyFor(publicKey, network);

    // Another account's, or another network's, positions must never show
    // while this one's load.
    if (get().fetchedKey !== key) {
      set({ fetchedKey: key, positions: [], hasLoaded: false, error: null });
    }
    set({ isLoading: true, lastReadStartedAt: Date.now() });

    try {
      const { positions } = await getBlendPositions({
        publicKey,
        networkDetails: mapNetworkToNetworkDetails(network),
      });
      if (readId !== positionsReadId) {
        return null;
      }
      set({ positions, hasLoaded: true, isLoading: false, error: null });
      return positions;
    } catch (error) {
      if (readId !== positionsReadId) {
        return null;
      }
      logger.error("usePositionsStore", "Failed to fetch positions", error);
      const message = error instanceof Error ? error.message : String(error);
      set((state) => ({
        isLoading: false,
        error: state.hasLoaded ? null : message,
      }));
      return null;
    }
  },

  fetchPools: (network) =>
    readCatalogOnce("pools", network, async (networkDetails) => {
      const pools = await getBlendPools({ networkDetails });
      set({ pools, poolsNetwork: network, poolsReadAt: Date.now() });
    }),

  fetchEarnOptions: (network) =>
    readCatalogOnce("earnOptions", network, async (networkDetails) => {
      const earnOptions = await getBlendEarnOptions({ networkDetails });
      set({
        earnOptions,
        earnOptionsNetwork: network,
        earnOptionsReadAt: Date.now(),
      });
    }),

  setAwaitedChange: (awaitedChange) => set({ awaitedChange }),

  reset: () => {
    positionsReadId += 1;
    catalogReadsInFlight.pools = null;
    catalogReadsInFlight.earnOptions = null;
    set({ ...initialState });
  },
}));
