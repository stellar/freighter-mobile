import { readWithdrawAvailable } from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { NETWORKS } from "config/constants";
import { useCallback, useEffect, useRef, useState } from "react";

export type WithdrawLiquidityAsset = { assetId: string; totalRaw: bigint };

type Available = Readonly<Record<string, bigint | null>>;

/** A later unknown never replaces a value that was read. */
const merge = (previous: Available, assetId: string, value: bigint | null) =>
  value === null &&
  previous[assetId] !== undefined &&
  previous[assetId] !== null
    ? previous
    : { ...previous, [assetId]: value };

/**
 * What the app offers of each of a pool's tokens (each read's `availableRaw`),
 * read when the pool, account, network or set of tokens changes (never when
 * only the amounts do) and again on `refresh`. A key that is absent hasn't
 * been read; null is unknown. A result that lands after the inputs changed is
 * dropped.
 */
export const useWithdrawLiquidity = ({
  poolId,
  publicKey,
  network,
  assets,
  isEnabled,
}: {
  poolId: string | undefined;
  publicKey: string | undefined;
  network: NETWORKS;
  assets: WithdrawLiquidityAsset[];
  isEnabled: boolean;
}) => {
  const [availableByAsset, setAvailableByAsset] = useState<Available>({});
  const [isReading, setIsReading] = useState(false);
  const requestId = useRef(0);
  const assetsRef = useRef(assets);
  assetsRef.current = assets;
  const assetKey = assets
    .map((asset) => asset.assetId)
    .sort()
    .join(",");

  const read = useCallback(async () => {
    requestId.current += 1;
    const id = requestId.current;
    if (!isEnabled || !poolId || !publicKey) {
      setIsReading(false);
      return;
    }

    setIsReading(true);
    await Promise.all(
      assetsRef.current.map(async ({ assetId, totalRaw }) => {
        const liquidity = await readWithdrawAvailable({
          poolId,
          assetId,
          publicKey,
          network,
          totalRaw,
        });
        if (id === requestId.current) {
          setAvailableByAsset((previous) =>
            merge(previous, assetId, liquidity?.availableRaw ?? null),
          );
        }
      }),
    );
    if (id === requestId.current) {
      setIsReading(false);
    }
  }, [isEnabled, poolId, publicKey, network]);

  // Keeps the state it has when it's already empty, so mounting renders once.
  useEffect(() => {
    setAvailableByAsset((previous) =>
      Object.keys(previous).length === 0 ? previous : {},
    );
  }, [poolId, publicKey, network]);

  useEffect(() => {
    read();
    return () => {
      requestId.current += 1;
    };
    // The key stands for the asset ids; totals are read through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read, assetKey]);

  const setAvailable = useCallback(
    (assetId: string, value: bigint | null) =>
      setAvailableByAsset((previous) => merge(previous, assetId, value)),
    [],
  );

  return { availableByAsset, isReading, refresh: read, setAvailable };
};
