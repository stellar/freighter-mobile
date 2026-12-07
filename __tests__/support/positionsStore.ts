import { poolPosition } from "__tests__/support/positionFixtures";
import {
  BlendCatalogPool,
  BlendEarnAssetOption,
  BlendPoolPosition,
} from "config/blendTypes";
import { NETWORKS } from "config/constants";
import { positionsKeyFor, usePositionsStore } from "ducks/positions";

/**
 * The positions store as screen tests set it up. Kept apart from
 * `positionFixtures`, which only builds data, so the pure helper tests don't
 * load the store.
 */

/** The store as a read of this account's positions leaves it. */
export const setLoadedPositions = (
  positions: BlendPoolPosition[] = [poolPosition()],
  {
    publicKey = "GACCOUNT",
    network = NETWORKS.PUBLIC,
    hasLoaded = true,
  }: { publicKey?: string; network?: NETWORKS; hasLoaded?: boolean } = {},
) =>
  usePositionsStore.setState({
    fetchedKey: positionsKeyFor(publicKey, network),
    positions,
    hasLoaded,
  });

/** The pool catalog, read for `network`. */
export const setPoolsCatalog = (
  pools: BlendCatalogPool[],
  network: NETWORKS = NETWORKS.PUBLIC,
) => usePositionsStore.setState({ pools, poolsNetwork: network });

/** The earn catalog, read for `network`. */
export const setEarnOptions = (
  earnOptions: BlendEarnAssetOption[],
  network: NETWORKS = NETWORKS.PUBLIC,
) => usePositionsStore.setState({ earnOptions, earnOptionsNetwork: network });
