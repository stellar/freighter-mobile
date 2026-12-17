import { Asset as SdkToken, Networks, StrKey } from "@stellar/stellar-sdk";
import BigNumber from "bignumber.js";
import {
  NATIVE_TOKEN_CODE,
  BASE_RESERVE,
  MIN_TRANSACTION_FEE,
  NetworkDetails,
} from "config/constants";
import { logger } from "config/logger";
import {
  Balance,
  NativeToken,
  TokenIdentifier,
  TokenPrice,
  TokenPricesMap,
  PricedBalanceMap,
  PricedBalance,
  TokenTypeWithCustomToken,
  NonNativeToken,
  Token,
} from "config/types";
import {
  isNativeAssetId,
  isNativeBalance,
  isNativeToken,
} from "helpers/assetIdentity";
import { formatFiatAmount, NO_FIAT_VALUE } from "helpers/formatAmount";
import { isContractId } from "helpers/soroban";

interface GetTokenPriceFromBalanceParams {
  prices: TokenPricesMap;
  balance: Balance;
}

interface CalculateSpendableAmountParams {
  balance: Balance;
  subentryCount?: number;
  transactionFee?: string;
}

interface IsAmountSpendableParams {
  amount: string;
  balance: Balance;
  subentryCount?: number;
  transactionFee?: string;
}

/**
 * Gets the human-readable share code for a liquidity pool balance
 *
 * This function extracts the token codes from both reserves in a liquidity pool
 * and formats them as a readable string (e.g., "XLM / USDC"). It handles the case
 * where one or both tokens might be the native XLM token.
 *
 * @param {Balance} balance - The balance object to extract share code from
 * @returns {string} Formatted share code string (e.g., "XLM / USDC") or empty string if not applicable
 *
 * @example
 * // Get share code for a liquidity pool balance
 * const lpShareCode = getLPShareCode(lpBalance); // Returns "XLM / USDC"
 */
export const getLPShareCode = (balance: Balance) => {
  const reserves = "reserves" in balance ? balance.reserves : [];
  if (!reserves[0] || !reserves[1]) {
    return "";
  }

  let tokenA = reserves[0].asset.split(":")[0];
  let tokenB = reserves[1].asset.split(":")[0];

  if (tokenA === SdkToken.native().toString()) {
    tokenA = SdkToken.native().code;
  }
  if (tokenB === SdkToken.native().toString()) {
    tokenB = SdkToken.native().code;
  }

  return `${tokenA} / ${tokenB}`;
};

/**
 * Determines if a balance or token object represents a liquidity pool
 *
 * This is a type guard function that checks if a balance or token object has the
 * required properties to be considered a liquidity pool. It handles both Balance objects
 * and raw Token objects.
 *
 * For Balance objects, it checks for the presence of `liquidityPoolId` and `reserves` properties.
 * For Token objects, it checks if the type is `LIQUIDITY_POOL_SHARES`.
 *
 * @param {Balance | Token} balanceOrToken - The balance or token object to check
 * @returns {boolean} True if the object is a liquidity pool, false otherwise
 *
 * @example
 * // Check if a balance is a liquidity pool
 * if (isLiquidityPool(balance)) {
 *   // It's a liquidity pool, access LP-specific properties
 *   console.log(balance.liquidityPoolId);
 * } else {
 *   // It's a regular token balance
 *   console.log(balance.token.code);
 * }
 *
 * // Check if a token is a liquidity pool
 * if (isLiquidityPool(token)) {
 *   // It's a liquidity pool token
 *   console.log(token.type); // "liquidity_pool_shares"
 * } else {
 *   // It's a regular token
 *   console.log(token.code);
 * }
 */
export const isLiquidityPool = (balanceOrToken: Balance | Token): boolean => {
  // Liquidity pool balance
  if ("liquidityPoolId" in balanceOrToken && "reserves" in balanceOrToken) {
    return true;
  }

  // Liquidity pool "token" (not a balance)
  if (
    "type" in balanceOrToken &&
    balanceOrToken.type === TokenTypeWithCustomToken.LIQUIDITY_POOL_SHARES
  ) {
    return true;
  }

  return false;
};

/**
 * Gets a unique identifier for a token or balance
 *
 * This function generates a consistent identifier string that can be used
 * to look up prices or other data for a token. It handles both Balance objects
 * and raw Token objects.
 *
 * For native XLM tokens, returns "XLM"
 * For other tokens, returns "CODE:ISSUER_KEY"
 * For liquidity pools or unknown types, returns empty string
 *
 * @param {Balance | NativeToken | NonNativeToken} item - The balance or token to identify
 * @returns {TokenIdentifier} The token identifier string or empty string for liquidity pools/unknown types
 *
 * @example
 * // Get identifier from balance
 * const xlmBalanceId = getTokenIdentifier(nativeBalance); // "XLM"
 *
 * // Get identifier from token
 * const tokenId = getTokenIdentifier(balance.token); // "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"
 */
export const getTokenIdentifier = (
  item: Balance | NativeToken | NonNativeToken,
): TokenIdentifier => {
  // Handle liquidity pools - they don't have token identifiers
  if (isLiquidityPool(item as Balance)) {
    return "";
  }

  let token;

  if ("token" in item) {
    token = item.token;
  } else {
    token = item;
  }

  // Native token. `isLiquidityPool` returns a boolean rather than a type
  // predicate, so the early return above doesn't narrow `token` — the `in`
  // check is what rules out the LP shape for the type system.
  if ("type" in token && isNativeToken(token)) {
    return NATIVE_TOKEN_CODE;
  }

  // Token with issuer
  if ("code" in token && "issuer" in token) {
    return `${token.code}:${token.issuer.key}`;
  }

  // Fallback for unknown types
  return "";
};

/**
 * Extracts unique token identifiers from a collection of balances
 *
 * This function processes a map of balance objects and extracts a unique
 * list of token identifiers that can be used for price lookups or other operations.
 * It filters out empty strings and duplicates from the result.
 *
 * @param {Record<string, Balance>} balances - Record of balance identifiers to Balance objects
 * @returns {TokenIdentifier[]} Array of unique token identifiers for price lookup
 *
 * @example
 * // Get token identifiers from account balances
 * const { balances } = useBalancesStore();
 * const tokenIds = getTokenIdentifiersFromBalances(balances);
 * // tokenIds might be ["XLM", "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"]
 */
/**
 * Drops the hidden tokens from a balances map. Returns the same map instance
 * when nothing is hidden, so memoized consumers don't re-render for nothing.
 *
 * @param balances - A map keyed by balance identifier
 * @param hiddenTokenIds - The identifiers to leave out
 */
export const omitHiddenBalances = <T>(
  balances: Record<string, T>,
  hiddenTokenIds: string[] | undefined,
): Record<string, T> => {
  if (!hiddenTokenIds?.length) {
    return balances;
  }

  return Object.fromEntries(
    Object.entries(balances).filter(([id]) => !hiddenTokenIds.includes(id)),
  );
};

export const getTokenIdentifiersFromBalances = (
  balances: Record<string, Balance>,
): TokenIdentifier[] => {
  const tokenIds: TokenIdentifier[] = [];

  Object.values(balances).forEach((balance) => {
    const identifier = getTokenIdentifier(balance);
    if (identifier) {
      tokenIds.push(identifier);
    }
  });

  // Remove duplicates
  return [...new Set(tokenIds)];
};

/**
 * Retrieves token price data for a given balance from the prices map
 *
 * This function looks up price data for a token by first converting the balance
 * to a token identifier, then retrieving the corresponding price data from the
 * prices map. It handles cases where the token might not exist in the prices map.
 *
 * @param {GetTokenPriceFromBalanceParams} params - Object containing prices map and balance
 * @returns {TokenPrice | null} The price data or null if not found
 *
 * @example
 * // Get price using balance object
 * const { prices } = usePricesStore();
 * const { balances } = useBalancesStore();
 * const nativeBalance = balances["native"];
 * const xlmPrice = getTokenPriceFromBalance({ prices, balance: nativeBalance });
 *
 * // Use the price data
 * if (xlmPrice) {
 *   console.log(`XLM price: $${xlmPrice.currentPrice.toString()}`);
 *   console.log(`24h change: ${xlmPrice.percentagePriceChange24h.toString()}%`);
 * }
 */
export const getTokenPriceFromBalance = ({
  prices,
  balance,
}: GetTokenPriceFromBalanceParams): TokenPrice | null => {
  const tokenId = getTokenIdentifier(balance);
  if (!tokenId) {
    return null; // Liquidity pools or unknown token types
  }

  const priceData = prices[tokenId];
  if (!priceData) {
    return null; // Token not found in prices map
  }

  return priceData;
};

/**
 * Sorts a map of balances according to specific rules:
 * 1. Regular balances are sorted by fiatTotal in descending order
 * 2. Liquidity pool balances are sorted by total amount in descending order
 * 3. LP balances are always at the bottom
 *
 * @param {PricedBalanceMap} balances - Map of balances to sort
 * @returns {PricedBalanceMap} Sorted map of balances
 */
export const sortBalances = (balances: PricedBalanceMap): PricedBalanceMap => {
  // Convert to array of entries and separate into regular and LP balances
  const entries = Object.entries(balances);
  const [regularBalances, lpBalances] = entries.reduce<
    [Array<[string, PricedBalance]>, Array<[string, PricedBalance]>]
  >(
    ([regular, lp], [id, balance]) => {
      if (isLiquidityPool(balance)) {
        return [regular, [...lp, [id, balance]]];
      }
      return [[...regular, [id, balance]], lp];
    },
    [[], []],
  );

  // Sort regular balances by fiatTotal
  regularBalances.sort(([, a], [, b]) => {
    const fiatTotalA = a.fiatTotal || new BigNumber(0);
    const fiatTotalB = b.fiatTotal || new BigNumber(0);
    return fiatTotalB.minus(fiatTotalA).toNumber();
  });

  // Sort LP balances by total amount
  lpBalances.sort(([, a], [, b]) => {
    const totalA = a.total || new BigNumber(0);
    const totalB = b.total || new BigNumber(0);
    return totalB.minus(totalA).toNumber();
  });

  // Combine sorted regular balances with sorted LP balances at the bottom
  const sortedEntries = [...regularBalances, ...lpBalances];

  // Convert back to object
  return Object.fromEntries(sortedEntries);
};

export const formatTokenIdentifier = (tokenIdentifier: string) => {
  const formattedTokenIdentifier = tokenIdentifier.split(":");

  if (formattedTokenIdentifier.length === 1) {
    return {
      tokenCode: formattedTokenIdentifier[0],
      issuer: "",
    };
  }

  return {
    tokenCode: formattedTokenIdentifier[0],
    issuer: formattedTokenIdentifier[1],
  };
};

/**
 * Determines the token type based on the token identifier
 *
 * This function takes a token identifier (e.g., "XLM", "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN")
 * and returns the corresponding token type from the Stellar SDK.
 *
 * @param {string} tokenIdentifier - The token identifier to determine the type of
 * @returns {TokenTypeWithCustomToken} The corresponding token type from the Stellar SDK
 *
 * @example
 * // Get token type for a token identifier
 * const tokenType = getTokenType("USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN");
 * // tokenType will be "credit_alphanum4"
 */
export const getTokenType = (
  tokenIdentifier: string,
): TokenTypeWithCustomToken => {
  if (isNativeAssetId(tokenIdentifier)) {
    return TokenTypeWithCustomToken.NATIVE;
  }

  if (tokenIdentifier.includes(":")) {
    const { tokenCode, issuer } = formatTokenIdentifier(tokenIdentifier);

    if (issuer.startsWith("C")) {
      return TokenTypeWithCustomToken.CUSTOM_TOKEN;
    }

    if (tokenCode.length <= 4) {
      return TokenTypeWithCustomToken.CREDIT_ALPHANUM4;
    }

    if (tokenCode.length >= 5 && tokenCode.length <= 12) {
      return TokenTypeWithCustomToken.CREDIT_ALPHANUM12;
    }
  }

  return TokenTypeWithCustomToken.LIQUIDITY_POOL_SHARES;
};

export const isPublicKeyValid = (publicKey: string) =>
  StrKey.isValidEd25519PublicKey(publicKey);

/**
 * Calculates the spendable amount for a given balance, considering minimum balance requirements
 * for XLM. Transaction fees are only subtracted from XLM balances since fees are always paid in XLM.
 *
 * @param {CalculateSpendableAmountParams} params - Object containing balance, subentry count, and transaction fee
 * @returns {BigNumber} The spendable amount after considering all constraints
 *
 * @example
 * // Calculate spendable XLM amount (subtracts fee and minimum balance)
 * const spendable = calculateSpendableAmount({ balance: xlmBalance, subentryCount: 5, transactionFee: "0.00001" });
 *
 * // Calculate spendable amount for other tokens (no fee subtraction)
 * const spendable = calculateSpendableAmount({ balance: usdcBalance });
 */
export const calculateSpendableAmount = ({
  balance,
  subentryCount = 0,
  transactionFee = MIN_TRANSACTION_FEE,
}: CalculateSpendableAmountParams): BigNumber => {
  if (!balance) return new BigNumber(0);

  const totalBalance = new BigNumber(balance.total);

  // For liquidity pools, return total balance (no fee subtraction)
  if (isLiquidityPool(balance)) {
    return totalBalance;
  }

  // For non-native tokens, return available balance or total balance
  if (!isNativeBalance(balance)) {
    // Use available balance if present
    const availableBalance =
      "available" in balance ? new BigNumber(balance.available) : totalBalance;

    return availableBalance;
  }

  // For XLM (native asset), consider minimum balance requirements and transaction fee
  if (isNativeBalance(balance)) {
    const fee = new BigNumber(transactionFee);

    // Prefer the server-derived `minimumBalance`. Both balance paths define it
    // as base reserve + selling liabilities, so it accounts for XLM locked by
    // open sell offers — which the local formula below cannot see — and it
    // also reflects sponsorship netting the local formula ignores. Falling
    // back to the local `(2 + subentryCount) * BASE_RESERVE` keeps a
    // reserve-safe floor if the field is ever missing (e.g. a balance cached
    // before this mapping landed), rather than treating the reserve as zero.
    const minBalance =
      "minimumBalance" in balance && balance.minimumBalance
        ? new BigNumber(balance.minimumBalance)
        : new BigNumber(2 + subentryCount).multipliedBy(BASE_RESERVE);

    // Calculate spendable: total - minimum balance - transaction fee
    const spendableAmount = totalBalance.minus(minBalance).minus(fee);

    // Ensure we don't go below zero
    return BigNumber.max(spendableAmount, new BigNumber(0));
  }

  return totalBalance;
};

/**
 * Validates if an amount exceeds the spendable balance
 *
 * @param {IsAmountSpendableParams} params - Object containing amount, balance, subentry count, and transaction fee
 * @returns {boolean} True if amount is valid (doesn't exceed spendable), false otherwise
 */
export const isAmountSpendable = ({
  amount,
  balance,
  subentryCount = 0,
  transactionFee = "0.00001",
}: IsAmountSpendableParams): boolean => {
  // Expect internal dot notation value, convert to BigNumber directly
  const amountBN = new BigNumber(amount);
  const spendableAmount = calculateSpendableAmount({
    balance,
    subentryCount,
    transactionFee,
  });

  return amountBN.isLessThanOrEqualTo(spendableAmount);
};

/**
 * Calculates the swap rate between two amounts with proper validation
 *
 * This function computes the conversion rate from source amount to destination amount
 * using BigNumber for precision. It validates inputs and handles edge cases like
 * zero amounts or invalid numbers.
 *
 * @param {string | number} sourceAmount - The source amount to convert from
 * @param {string | number} destinationAmount - The destination amount to convert to
 * @returns {string} The conversion rate as a string, or "0" if calculation fails
 *
 * @example
 * // Calculate conversion rate
 * const rate = calculateSwapRate("100", "150"); // Returns "1.5"
 * const invalidRate = calculateSwapRate("0", "100"); // Returns "0"
 */
export const calculateSwapRate = (
  sourceAmount: string | number,
  destinationAmount: string | number,
): string => {
  const sourceAmountBN = new BigNumber(sourceAmount);
  const destinationAmountBN = new BigNumber(destinationAmount);

  // Validate input amounts
  if (sourceAmountBN.isNaN() || destinationAmountBN.isNaN()) {
    return "0";
  }

  if (sourceAmountBN.isZero()) {
    return "0";
  }

  const rate = destinationAmountBN.dividedBy(sourceAmountBN);

  // Validate the calculated rate
  if (rate.isNaN() || !rate.isFinite()) {
    return "0";
  }

  return rate.toString();
};

/**
 * Answers whether `contractId` is the Stellar Asset Contract for the classic
 * asset named `name` (a canonical `CODE:ISSUER` string).
 *
 * The SAC address is derived from the asset and compared to the contract in
 * hand, so a false positive would require a genuine SAC.
 *
 * Used to dedupe a locally added SAC against the classic trustline for the
 * same asset: the two are the same holding under different identities, and a
 * classic balance is keyed by `CODE:ISSUER` rather than by contract ID.
 */
export function isSacContractForAsset(
  name: string,
  contractId: string,
  networkPassphrase: Networks,
): boolean {
  if (!name || !name.includes(":")) {
    return false;
  }

  const [code, issuer] = name.split(":");

  try {
    return (
      new SdkToken(code, issuer).contractId(networkPassphrase) === contractId
    );
  } catch {
    // `name` is not a valid classic asset (bad code or issuer).
    return false;
  }
}

/**
 * Validates if the user has enough XLM for transaction fees
 *
 * This function checks if the user has sufficient XLM balance to pay for transaction fees.
 * All Stellar transactions require XLM fees, regardless of what tokens are being transferred.
 *
 * @param {Array<PricedBalance & { id: string; tokenType: TokenTypeWithCustomToken }>} balanceItems - Array of user's balances
 * @param {string} transactionFee - The transaction fee in XLM (default: MIN_TRANSACTION_FEE)
 * @returns {boolean} True if user has enough XLM for fees, false otherwise
 *
 * @example
 * // Check if user has enough XLM for fees
 * const hasEnoughXLM = hasXLMForFees(balanceItems, "0.00001");
 */
export const hasXLMForFees = (
  balanceItems: Array<
    PricedBalance & { id: string; tokenType: TokenTypeWithCustomToken }
  >,
  transactionFee: string = MIN_TRANSACTION_FEE,
): boolean => {
  // Find XLM balance
  const xlmBalance = balanceItems.find((item) => isNativeBalance(item));

  if (!xlmBalance) {
    return false;
  }

  // Check if XLM balance is sufficient for transaction fees
  return xlmBalance.total.isGreaterThanOrEqualTo(new BigNumber(transactionFee));
};

/**
 * Returns the issuer address from a token identifier string
 *
 * This function returns issuer from token identifier strings.
 *
 * @param {identifier} string - See getTokenIdentifier, identifier - code:issuer
 * @returns {string} String representing the issuer of the identifier
 *
 * @example
 * // Check if user has enough XLM for fees
 * const hasEnoughXLM = hasXLMForFees(balanceItems, "0.00001");
 */
export const getIssuerFromIdentifier = (
  identifier: ReturnType<typeof getTokenIdentifier>,
) => {
  const delimeter = ":";
  if (!identifier.includes(delimeter)) {
    return "";
  }

  /* eslint-disable */
  const [_, issuer] = identifier.split(delimeter);
  /* eslint-enable */
  return issuer;
};

interface GetTotalUsdLabelParams {
  /** Balances failed to load for the account. */
  hasError: boolean;
  /** Whether the network prices tokens at all (mainnet-only today). */
  hasPriceFeed: boolean;
  isFunded: boolean;
  /**
   * Whether any of the account's own held tokens resolved to a price. False
   * when the price fetch failed or returned nothing for them — which is what
   * separates a genuine zero from a total that could not be read.
   */
  hasPrices: boolean;
  /** Omit where no total was computed; the branches that ignore it win. */
  totalUsd?: BigNumber;
}

/**
 * Picks what to show for an account's total USD value.
 *
 * Zero and "no value" are different answers. Zero is a fact when there is
 * nothing to value; the placeholder means the total could not be determined.
 *
 * This is the single place that decision is made, so the Home header and every
 * wallets-list row always agree. Ported from the extension's `getTotalUsdLabel`
 * to keep both clients on one rule.
 */
export const getTotalUsdLabel = ({
  hasError,
  hasPriceFeed,
  isFunded,
  hasPrices,
  totalUsd,
}: GetTotalUsdLabelParams): string => {
  // Balances are unknown, so any figure would be a claim rather than a total.
  if (hasError) {
    return NO_FIAT_VALUE;
  }

  // Nothing to value: the network prices no tokens, or the account holds
  // none. "$0.00" here is a real zero, not a stand-in for a total that could
  // not be read.
  if (!hasPriceFeed || !isFunded) {
    return formatFiatAmount("0");
  }

  // A funded account on a network that prices tokens, yet nothing priced —
  // the total exists but could not be read.
  if (!hasPrices) {
    return NO_FIAT_VALUE;
  }

  return formatFiatAmount(totalUsd ?? "0");
};

/**
 * Finds the held balance corresponding to a Soroban asset contract address.
 *
 * Blend's catalog addresses every reserve by contract ID, while balances are
 * keyed by TokenIdentifier ("XLM" / "CODE:ISSUER"). Bridging the two means
 * deriving each balance's SAC address and comparing.
 *
 * Native XLM is the case that breaks naive implementations: it has no issuer,
 * so any check shaped like `"issuer" in balance.token` silently skips the most
 * common asset in the wallet. It is handled explicitly, first.
 *
 * Soroban balances already carry their own `contractId` and match directly.
 * Liquidity pool balances have no `token` at all and never match.
 */
export const getBalanceByContractId = (
  contractId: string,
  balances: PricedBalanceMap,
  networkDetails: NetworkDetails,
): PricedBalance | undefined =>
  Object.values(balances).find((balance) => {
    // Soroban tokens carry their contract address directly.
    if ("contractId" in balance && balance.contractId === contractId) {
      return true;
    }

    // Liquidity pool shares have no token and cannot be a Blend reserve.
    if (!("token" in balance)) {
      return false;
    }

    try {
      if (isNativeToken(balance.token)) {
        return (
          SdkToken.native().contractId(networkDetails.networkPassphrase) ===
          contractId
        );
      }

      if (!("issuer" in balance.token)) {
        return false;
      }

      const issuerKey = balance.token.issuer.key;
      // A contract-ID issuer is not a classic asset and has no derivable SAC.
      if (isContractId(issuerKey)) {
        return false;
      }

      return (
        new SdkToken(balance.token.code, issuerKey).contractId(
          networkDetails.networkPassphrase,
        ) === contractId
      );
    } catch (error) {
      logger.error(
        "getBalanceByContractId",
        "Failed to derive SAC address for balance",
        error,
      );
      return false;
    }
  });

/**
 * Sums `fiatTotal` over the priced balances that the user did not hide.
 *
 * It is the tokens part of the Home total (`useTotalBalance`) and the
 * `account.funded` detection's sum, so the two cannot differ. The Home
 * header adds positions on top of it; `account.funded` stays tokens only.
 *
 * @param pricedBalances - The priced balances of one account
 * @param hiddenTokenIds - The balance identifiers that the user hid
 * @returns The USD total, and whether at least one visible balance has a price
 */
export const sumVisibleFiatTotals = (
  pricedBalances: PricedBalanceMap,
  hiddenTokenIds: string[] | undefined,
): { total: BigNumber; hasPrices: boolean } => {
  const visibleBalances = Object.values(
    omitHiddenBalances(pricedBalances, hiddenTokenIds),
  );

  return {
    total: visibleBalances.reduce(
      (sum, balance) => sum.plus(balance.fiatTotal || 0),
      new BigNumber(0),
    ),
    hasPrices: visibleBalances.some((balance) => balance.fiatTotal != null),
  };
};
