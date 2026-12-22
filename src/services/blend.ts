import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { isEarnSupportedPool } from "config/blend";
import {
  ApiAccountPositions,
  ApiBlendCatalogPool,
  ApiBlendCatalogReserve,
  ApiBlendEarnAssetOption,
  ApiBlendEarnOptionsCatalog,
  ApiBlendEarnPool,
  ApiBlendPoolsCatalog,
  ApiBlendSupplyRow,
  ApiPoolPosition,
  BlendAccountPositions,
  BlendCatalogPool,
  BlendCatalogReserve,
  BlendEarnAssetOption,
  BlendEarnPool,
  BlendPoolPosition,
  BlendSupplyPosition,
} from "config/blendTypes";
import {
  NETWORKS,
  NetworkDetails,
  mapNetworkToNetworkDetails,
} from "config/constants";
import { logger } from "config/logger";
import { BlendReserveData, parseReserveRetval } from "helpers/blendLiquidity";
import { freighterBackendV2, simulateTransaction } from "services/backend";

/**
 * Clients for freighter-backend-v2's Blend endpoints.
 *
 * `networkDetails.network` is already exactly "PUBLIC" / "TESTNET" (the NETWORKS
 * enum), which is what the handler validates against. Networks outside those two
 * are rejected with a 400 — callers should gate on `isEarnSupportedNetwork`
 * rather than relying on the error.
 *
 * The earn options and the pool catalog keep only the pools Freighter
 * supports (`isEarnSupportedPool`, the Fixed pool today), so nothing offers
 * a deposit into another pool. The account's positions cover every Blend pool.
 */

const mapEarnPool = (pool: ApiBlendEarnPool): BlendEarnPool => ({
  id: pool.id,
  name: pool.name,
  supplyApy: pool.supply_apy,
  emissionsSupplyApr: pool.emissions_supply_apr,
  suppliedUsd: pool.supplied_usd,
});

const mapEarnAssetOption = (
  option: ApiBlendEarnAssetOption,
): BlendEarnAssetOption => ({
  assetId: option.asset_id,
  symbol: option.symbol,
  name: option.name,
  decimals: option.decimals,
  pools: (option.pools || []).map(mapEarnPool),
});

const mapCatalogReserve = (
  reserve: ApiBlendCatalogReserve,
): BlendCatalogReserve => ({
  assetId: reserve.asset_id,
  symbol: reserve.symbol,
  name: reserve.name,
  decimals: reserve.decimals,
  enabled: reserve.enabled,
  utilization: reserve.utilization,
  supplyApy: reserve.supply_apy,
  borrowApy: reserve.borrow_apy,
  emissionsSupplyApr: reserve.emissions_supply_apr,
  suppliedUsd: reserve.supplied_usd,
  borrowedUsd: reserve.borrowed_usd,
  priceUsd: reserve.price_usd,
});

const mapCatalogPool = (pool: ApiBlendCatalogPool): BlendCatalogPool => ({
  id: pool.id,
  name: pool.name,
  status: pool.status,
  suppliedUsd: pool.supplied_usd,
  borrowedUsd: pool.borrowed_usd,
  interestApy: pool.interest_apy,
  netApy: pool.net_apy,
  // Normalised to null while the backend still omits the field, so callers have
  // one "unavailable" case to render rather than two.
  backstopUsd: pool.backstop_usd ?? null,
  reserves: (pool.reserves || []).map(mapCatalogReserve),
});

/**
 * Assets that can be deposited into a Blend pool, with each pool's headline
 * rate. Only the supported pool's offers are kept, and an asset with no offer
 * left is dropped, so the token picker and the empty Positions tab's "Earn up
 * to" only count rates Freighter can deposit at.
 *
 * Auth-signing note: this call passes `network` via axios's `params` option
 * rather than folding it into the URL string (as the browser-extension
 * original does). That is safe with this app's interceptor —
 * `attachAuth.ts`'s `deriveServerPath` signs `instance.getUri(config)`, which
 * is axios's own baseURL+url+params join, i.e. pathname *plus* query string.
 * So the signed `methodAndPath` already includes `?network=...` by
 * construction, same as the extension; a `params` object cannot produce a
 * signature/wire-path mismatch here. (This has not been confirmed against a
 * live backend — freighter-backend-v2's Blend routes are only on its
 * `main-blend` branch, not deployed to dev/stg/prd — but it is settled from
 * reading `attachAuth.ts` + `buildAuthJwt.ts`.)
 */
export const getBlendEarnOptions = async ({
  networkDetails,
}: {
  networkDetails: NetworkDetails;
}): Promise<BlendEarnAssetOption[]> => {
  const { data } = await freighterBackendV2.get<{
    data?: ApiBlendEarnOptionsCatalog;
  }>("/protocols/blend/earn-options", {
    params: { network: networkDetails.network },
  });

  // A 200 without a `data` payload is still a failure — returning undefined
  // would violate the return contract. The callers report the thrown error,
  // so here, and below, the reason is only a breadcrumb.
  if (!data?.data) {
    logger.warn("getBlendEarnOptions", "Missing data envelope");
    throw new Error("Failed to fetch Blend earn options");
  }

  return (data.data.options || [])
    .map(mapEarnAssetOption)
    .map((option) => ({
      ...option,
      pools: option.pools.filter((pool) =>
        isEarnSupportedPool(pool.id, networkDetails),
      ),
    }))
    .filter((option) => option.pools.length > 0);
};

/**
 * The pool catalog, narrowed to the supported pool: its status, rates and
 * reserves, for the pool details sheet, a position's Deposit and whether the
 * pool is frozen.
 */
export const getBlendPools = async ({
  networkDetails,
}: {
  networkDetails: NetworkDetails;
}): Promise<BlendCatalogPool[]> => {
  const { data } = await freighterBackendV2.get<{
    data?: ApiBlendPoolsCatalog;
  }>("/protocols/blend/pools", {
    params: { network: networkDetails.network },
  });

  if (!data?.data) {
    logger.warn("getBlendPools", "Missing data envelope");
    throw new Error("Failed to fetch Blend pools");
  }

  return (data.data.pools || [])
    .map(mapCatalogPool)
    .filter((pool) => isEarnSupportedPool(pool.id, networkDetails));
};

const isRawAmount = (value: unknown): value is string =>
  typeof value === "string" && /^\d+$/.test(value);

/**
 * The two buckets of a supply row. When neither is usable the whole total is
 * collateral, since deposits only create collateral; when only one is, the
 * other reads zero.
 */
const getSupplyBuckets = (row: ApiBlendSupplyRow) => {
  const hasCollateral = isRawAmount(row.collateral_tokens);
  const hasPlain = isRawAmount(row.supplied_tokens);
  if (!hasCollateral && !hasPlain) {
    return {
      collateralTokens: row.total_tokens || "0",
      plainSupplyTokens: "0",
    };
  }
  return {
    collateralTokens: hasCollateral ? row.collateral_tokens : "0",
    plainSupplyTokens: hasPlain ? row.supplied_tokens : "0",
  };
};

const mapSupplyPosition = (row: ApiBlendSupplyRow): BlendSupplyPosition => ({
  assetId: row.asset_id,
  symbol: row.symbol,
  name: row.name,
  decimals: row.decimals,
  // Plain supply plus collateral: deposits use SupplyCollateral, so the
  // balance lands in `collateral_tokens` and `supplied_tokens` reads zero.
  totalTokens: row.total_tokens || "0",
  ...getSupplyBuckets(row),
  usdValue: row.usd_value,
  apy: row.apy,
  emissionsApr: row.emissions_apr,
  interestEarned: row.interest_earned || "0",
  interestEarnedUsd: row.interest_earned_usd,
  priceUsd: row.price_usd,
});

const mapPoolPosition = (position: ApiPoolPosition): BlendPoolPosition => ({
  protocol: position.protocol,
  poolId: position.id,
  name: position.name ?? null,
  netUsd: position.net_usd ?? null,
  suppliedUsd: position.supplied_usd ?? null,
  netApy: position.net_apy ?? null,
  supply: position.blend
    ? (position.blend.supply || []).map(mapSupplyPosition)
    : null,
});

/**
 * A pool where the account supplies nothing: one it has fully left, which the
 * backend still lists, or one where it only borrows. Positions show supplied
 * tokens only, so there would be nothing to show. A pool with no detail at
 * all stays, since its holdings are unknown rather than empty.
 */
const suppliesNothing = (position: ApiPoolPosition) =>
  !!position.blend && !position.blend.supply?.length;

/**
 * The screens show every position as Blend's, so a row from another protocol,
 * which the endpoint's shape allows for, is left out.
 */
const BLEND_PROTOCOL = "blend";

/**
 * One account's entry of the positions endpoint: the Blend pools it supplies
 * to, mapped, in the order the backend lists them. See `getBlendPositions`
 * for what is left out.
 */
const mapAccountPositions = (
  account: ApiAccountPositions | undefined,
): BlendPoolPosition[] =>
  (account?.positions || [])
    .filter(
      (position) =>
        position.protocol === BLEND_PROTOCOL && !suppliesNothing(position),
    )
    .map(mapPoolPosition);

const postPositions = async (
  addresses: string[],
  networkDetails: NetworkDetails,
  caller: string,
): Promise<ApiAccountPositions[]> => {
  const { data } = await freighterBackendV2.post<{
    data?: ApiAccountPositions[];
  }>(
    "/accounts/positions",
    { addresses },
    { params: { network: networkDetails.network } },
  );

  if (!data?.data) {
    logger.warn(caller, "Missing data envelope");
    throw new Error("Failed to fetch Blend positions");
  }

  return data.data;
};

/**
 * The account's positions in every Blend pool the indexer tracks, with their
 * supplied tokens, in the order the backend lists them. Deposits are offered
 * in the supported pool alone (`isEarnSupportedPool`), but what the account
 * holds anywhere is its money, so it all shows. A pool it supplies nothing to
 * is left out (see `suppliesNothing`), as are its backstop deposits, which
 * the backend sends apart and nothing reads. An account with no position, or
 * one the indexer doesn't know, gets an empty list: the endpoint can't tell
 * the two apart.
 */
export const getBlendPositions = async ({
  publicKey,
  networkDetails,
}: {
  publicKey: string;
  networkDetails: NetworkDetails;
}): Promise<BlendAccountPositions> => {
  const accounts = await postPositions(
    [publicKey],
    networkDetails,
    "getBlendPositions",
  );

  // The endpoint is a batch: `data` holds one entry per requested address,
  // so unwrap the single one asked for.
  const account = accounts[0];
  return {
    totalValueUsd: account?.total_value_usd ?? null,
    positions: mapAccountPositions(account),
  };
};

/**
 * Positions for up to 100 accounts in one request, keyed by address, with the
 * same filters as `getBlendPositions`. An address the backend leaves out maps
 * to an empty list.
 */
export const getBlendPositionsForAccounts = async ({
  publicKeys,
  networkDetails,
}: {
  publicKeys: string[];
  networkDetails: NetworkDetails;
}): Promise<Record<string, BlendPoolPosition[]>> => {
  const accounts = await postPositions(
    publicKeys,
    networkDetails,
    "getBlendPositionsForAccounts",
  );
  const byAddress = new Map(
    accounts.map((account) => [account.address, account]),
  );

  return Object.fromEntries(
    publicKeys.map((publicKey) => [
      publicKey,
      mapAccountPositions(byAddress.get(publicKey)),
    ]),
  );
};

/**
 * The account's existing supplied balance for one (pool, asset), in raw token
 * units. This is the "before" side of the Review screen's `0.00 -> 500.00`.
 *
 * Returns "0" for an account with no position, which is indistinguishable by
 * design from an account unknown to the indexer.
 *
 * Callers should treat a rejection as non-fatal and render the "after" value
 * alone — a stale before-value must never block a deposit.
 */
export const getBlendSuppliedTokens = async ({
  publicKey,
  poolId,
  assetId,
  networkDetails,
}: {
  publicKey: string;
  poolId: string;
  assetId: string;
  networkDetails: NetworkDetails;
}): Promise<string> => {
  const { positions } = await getBlendPositions({ publicKey, networkDetails });

  const supplied = positions
    .find((position) => position.poolId === poolId)
    ?.supply?.find((row) => row.assetId === assetId);

  return supplied?.totalTokens || "0";
};

/**
 * A reserve's live rates and supplies, read by simulating the pool's
 * `get_reserve`, which accrues interest up to the current ledger. Any
 * account works as the source, so none is loaded. Null when the read fails
 * or the answer isn't the expected shape: the liquidity is then unknown. A
 * failed read is expected, so it isn't logged; an answer that arrives in the
 * wrong shape is, once, as the format changing is a bug to know about.
 */
export const readBlendReserve = async ({
  poolId,
  assetId,
  publicKey,
  network,
}: {
  poolId: string;
  assetId: string;
  publicKey: string;
  network: NETWORKS;
}): Promise<BlendReserveData | null> => {
  try {
    const { networkPassphrase, sorobanRpcUrl } =
      mapNetworkToNetworkDetails(network);
    if (!sorobanRpcUrl) {
      return null;
    }

    const tx = new TransactionBuilder(new Account(publicKey, "0"), {
      fee: BASE_FEE,
      networkPassphrase,
    })
      .addOperation(
        new Contract(poolId).call(
          "get_reserve",
          new Address(assetId).toScVal(),
        ),
      )
      .setTimeout(30)
      .build();

    const response = await simulateTransaction({
      xdr: tx.toXdr(),
      network_url: sorobanRpcUrl,
      network_passphrase: networkPassphrase,
    });

    const retval = response?.simulationResponse?.result?.retval;
    const reserve = parseReserveRetval(retval);
    // An answer that is there but unreadable means the backend's format
    // changed. A missing one is a failed read, which stays silent.
    if (!reserve && retval !== undefined && retval !== null) {
      logger.error(
        "readBlendReserve",
        "Unexpected get_reserve answer",
        new Error("get_reserve returned a retval of an unexpected shape"),
      );
    }
    return reserve;
  } catch {
    return null;
  }
};
