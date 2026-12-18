import BigNumber from "bignumber.js";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import { Balance, PricedBalance, Token } from "config/types";
import { useBalancesStore } from "ducks/balances";
import { formatTokenIdentifier, getTokenIdentifier } from "helpers/balances";
import { startConfirmationPriceSnapshot } from "helpers/confirmationPriceSnapshot";
import {
  canonicalIdFromIdentity,
  classifyAssetIdentity,
  deriveLegUsd,
} from "helpers/usdVolume";
import { PaymentVolume } from "services/analytics/types";

/**
 * Starts measuring an Earn deposit's or withdrawal's USD volume the way Send
 * measures a payment's: one price fetch, begun once signing has succeeded
 * and right before the submit, falling back to the price the flow showed (a
 * priced balance's; none for a bare token). `amount` is the amount shown.
 * `resolve()` freezes the volume for the outcome event; `cancel()` drops the
 * fetch of a transaction that never reached the network.
 */
export const startEarnVolume = (
  {
    amount,
    token,
  }: {
    amount: string;
    token: PricedBalance | Balance | Token;
  },
  network: NETWORKS,
) => {
  const { tokenCode, issuer } = formatTokenIdentifier(
    getTokenIdentifier(token),
  );
  // The token is the one the reserve's contract wraps, so the transaction is
  // reported under the identity a payment of that token would have.
  const identity = classifyAssetIdentity(
    tokenCode,
    issuer || undefined,
    mapNetworkToNetworkDetails(network),
    Object.values(useBalancesStore.getState().balances),
  );
  const canonicalId = canonicalIdFromIdentity(identity);
  const snapshotHandle = startConfirmationPriceSnapshot({
    canonicalIds: [canonicalId],
    network,
    cachedDisplayPrices: {
      [canonicalId]: {
        currentPrice:
          "currentPrice" in token ? (token.currentPrice ?? null) : null,
      },
    },
  });

  return {
    resolve: (): PaymentVolume => {
      const snapshot = snapshotHandle.resolve();
      return {
        identity,
        amount: new BigNumber(amount || 0).toNumber(),
        sourceLeg: deriveLegUsd(
          amount,
          snapshot.pricesById?.[canonicalId]?.currentPrice,
        ),
        priceSource: snapshot.source,
        priceFreshness: snapshot.freshness,
      };
    },
    cancel: () => snapshotHandle.cancel(),
  };
};
