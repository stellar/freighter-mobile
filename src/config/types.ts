import Blockaid from "@blockaid/client";
import { AssetType as TokenType, Horizon } from "@stellar/stellar-sdk";
import BigNumber from "bignumber.js";
import { NETWORKS } from "config/constants";
import { SecurityLevel } from "services/blockaid/constants";
import { SecurityWarning } from "services/blockaid/helper";

export type Account = {
  /**
   * The keystore id exactly as the key manager issued it. Stable and unique;
   * every lookup resolves by it, never by list position.
   */
  id: string;
  /**
   * The `SecretSource` this account is rooted in: the phrase it was derived
   * from, or its own secret key for a standalone import. Absent on records
   * written before sources existed until sign-in fills it in.
   */
  sourceId?: string;
  name: string;
  publicKey: string;
  importedFromSecretKey?: boolean;
};

export type KeyPair = {
  publicKey: string;
  privateKey: string;
};

export enum TokenTypeWithCustomToken {
  CUSTOM_TOKEN = "custom_token",
  NATIVE = "native",
  CREDIT_ALPHANUM4 = "credit_alphanum4",
  CREDIT_ALPHANUM12 = "credit_alphanum12",
  LIQUIDITY_POOL_SHARES = "liquidity_pool_shares",
}

export enum NetworkCongestion {
  LOW = "Low",
  MEDIUM = "Medium",
  HIGH = "High",
}

export enum FeePriority {
  LOW = "low",
  MEDIUM = "medium",
  HIGH = "high",
  CUSTOM = "custom",
}

/**
 * Recommended inclusion fees (in XLM) for each non-custom priority tier,
 * derived from the Horizon `feeStats().max_fee` percentile distribution.
 */
export type FeePresets = Record<
  FeePriority.LOW | FeePriority.MEDIUM | FeePriority.HIGH,
  string
>;

/** Network congestion maps 1:1 to the default fee priority tier. */
export const CONGESTION_TO_FEE_PRIORITY: Record<
  NetworkCongestion,
  FeePriority.LOW | FeePriority.MEDIUM | FeePriority.HIGH
> = {
  [NetworkCongestion.LOW]: FeePriority.LOW,
  [NetworkCongestion.MEDIUM]: FeePriority.MEDIUM,
  [NetworkCongestion.HIGH]: FeePriority.HIGH,
};

export enum HookStatus {
  IDLE = "idle",
  LOADING = "loading",
  SUCCESS = "success",
  ERROR = "error",
  REFRESHING = "refreshing",
}

/**
 * A secret the wallet holds that roots accounts: one seed phrase, or one
 * standalone imported secret key. Hardware accounts have no secret and are
 * never a source. See unified-user-model/v2.md "Enumerating a wallet's
 * identities".
 */
export enum SecretSourceType {
  PHRASE = "phrase",
  SECRET_KEY = "secret_key",
}

export interface SecretSource {
  /**
   * The source's v2 identity: `deriveAuthKeypair(mnemonic).userId` for a
   * phrase, `deriveSourceIdentity(seed32).sourceId` for a secret key.
   */
  id: string;
  type: SecretSourceType;
  /** Sequential within its type: "Seed Phrase 1", "Secret Key 1", ... */
  label: string;
  /** Epoch milliseconds. */
  createdAt: number;
}

export type SecretSourceMap = Record<string, SecretSource>;

/** Every mnemonic the unlocked session holds, keyed by phrase source id. */
export type MnemonicMap = Record<string, string>;

export interface TemporaryStore {
  privateKeys: Record<string, string>;
  /**
   * The held phrases keyed by source id. A standalone secret key is a source
   * with no mnemonic, so a secret-key-only wallet holds an empty map.
   */
  mnemonics: MnemonicMap;
  password: string;
}

export type HashKey = {
  hashKey: string;
  salt: string;
  expiresAt: number;
  // Wall-clock time the key was (re)anchored. Used to detect a backward clock
  // change: a key that claims to have been generated in the future means the
  // device clock moved back below its creation time. Optional for backward
  // compatibility with keys persisted before this field existed.
  generatedAt?: number;
};

export const AUTH_STATUS = {
  // User is not authenticated. No hash key or temporary store found.
  NOT_AUTHENTICATED: "NOT_AUTHENTICATED",
  // User is authenticated. Hash key is not expired and temporary store is found.
  AUTHENTICATED: "AUTHENTICATED",
  // User is authenticated. Hash key is expired and temporary store is found.
  HASH_KEY_EXPIRED: "HASH_KEY_EXPIRED",
  // User is locked. Hash key is expired but temporary store with private keys is preserved.
  LOCKED: "LOCKED",
} as const;

export type AuthStatus = (typeof AUTH_STATUS)[keyof typeof AUTH_STATUS];

/**
 * Represents a native Stellar token (XLM)
 */
export type NativeToken = {
  type: TokenType.native;
  code: "XLM";
};

/**
 * Represents a token issuer with their identifying information
 * @property {string} key - The public key of the issuer
 * @property {string} [name] - Optional display name of the issuer
 * @property {string} [url] - Optional website URL of the issuer
 * @property {string} [hostName] - Optional hostname for the issuer's domain
 */
export type Issuer = {
  key: string;
  name?: string;
  url?: string;
  hostName?: string;
};

/**
 * Represents a non-native Stellar token with its properties
 * @property {string} code - The token code (e.g., "USDC")
 * @property {Issuer} issuer - The token issuer information
 */
export type NonNativeToken = {
  code: string;
  issuer: Issuer;
  type?: TokenTypeWithCustomToken;
  anchorToken?: string;
  numAccounts?: BigNumber;
  amount?: BigNumber;
  bidCount?: BigNumber;
  askCount?: BigNumber;
  spread?: BigNumber;
};

/**
 * Union type representing a native XLM token, a non-native Stellar token, or a Soroban token
 */
export type Token = NonNativeToken | NativeToken;

/**
 * Base balance type with total amount
 * @property {BigNumber} total - The total balance amount
 */
export type BaseBalance = {
  total: BigNumber;
};

/**
 * Native XLM balance with available and minimum balance calculations
 * @property {BigNumber} available - Total minus selling liabilities and minimum balance
 * @property {BigNumber} minimumBalance - Required minimum XLM balance
 */
export type NativeBalance = BaseBalance & {
  token: NativeToken;
  // this should be total - sellingLiabilities - minimumBalance
  available: BigNumber;
  minimumBalance: BigNumber;
  buyingLiabilities: string;
  sellingLiabilities: string;
  blockaidData?: Blockaid.Token.TokenScanResponse;
};

export type ClassicBalance = BaseBalance & {
  token: NonNativeToken;
  // this should be total - sellingLiabilities
  available: BigNumber;
  limit: BigNumber;
  buyingLiabilities: string;
  sellingLiabilities: string;
  sponsor?: string;
  blockaidData?: Blockaid.Token.TokenScanResponse;
};

export type SorobanBalance = BaseBalance & {
  token: NonNativeToken;
  // this should be equal to total
  available: BigNumber;
  contractId: string;
  name: string;
  symbol: string;
  decimals: number;
  blockaidData?: Blockaid.Token.TokenScanResponse;
};

// Liquidity Pool balances doesn't have a "token" property
// but rather a list of tokens under the reserves property
export type LiquidityPoolBalance = BaseBalance & {
  limit: BigNumber;
  liquidityPoolId: string;
  reserves: Horizon.HorizonApi.Reserve[];
};

/**
 * Union type representing all possible balance types in the system
 * Includes native XLM, classic tokens, Soroban tokens, and liquidity pools
 */
export type Balance =
  | NativeBalance
  | ClassicBalance
  | SorobanBalance
  | LiquidityPoolBalance;

/**
 * Token identifier string format:
 * - "XLM" for native tokens
 * - "CODE:ISSUER" for other tokens (e.g., "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN")
 * - "LP_ID:lp" for liquidity pools (e.g., "4ac86c65b9f7b175ae0493da0d36cc5bc88b72677ca69fce8fe374233983d8e7:lp")
 */
export type TokenIdentifier = string;

/**
 * Maps token identifiers to their respective balances
 * @example
 * {
 *   "XLM": { type: "native", total: "100", ... },
 *   "USDC:GA5Z...": { type: "classic", total: "50", ... }
 * }
 */
export type BalanceMap = {
  [tokenIdentifier: TokenIdentifier]: Balance;
};

/**
 * Price data for a single token
 */
export interface TokenPrice {
  /** Current USD price of the token */
  currentPrice?: BigNumber | null;
  /** 24-hour percentage change in price (null if unavailable) */
  percentagePriceChange24h?: BigNumber | null;
}

/**
 * Map of token identifiers to their price information
 */
export interface TokenPricesMap {
  [tokenIdentifier: TokenIdentifier]: TokenPrice;
}

/** Closed set; the spelling is the wire contract and the analytics value. */
export const PRICE_HISTORY_RANGES = [
  "1H",
  "1D",
  "1W",
  "1M",
  "1Y",
  "ALL",
] as const;

export type PriceHistoryRange = (typeof PRICE_HISTORY_RANGES)[number];

/**
 * `t` is the bucket-START unix timestamp; the price was obtained at the bucket
 * END (`t + resolutionSeconds`) — plot it there, never at `t`.
 */
export interface PriceHistoryPoint {
  /** Bucket-start unix timestamp, in seconds */
  t: number;
  /** Bucket close price as a decimal string (parse with BigNumber) */
  p: string;
}

/** Displayed verbatim, never recomputed client-side. */
export interface PriceHistoryChange {
  /** Absolute USD change over the range, as a decimal string */
  absolute: string;
  /** Percentage change over the range, as a decimal string */
  percent: string;
}

/**
 * No data is `points: []` with `change: null` — a 200, not an error. `change`
 * may also be null with points present (the coverage guard).
 */
export interface TokenPriceHistory {
  /**
   * The BACKEND WIRE identifier, not the id the caller passed: anything
   * resolving to native is translated to "native" and validated against that.
   * Key your own data by the identifier you asked with.
   */
  token: string;
  range: PriceHistoryRange;
  /** Derived bucket width in seconds (advisory; used only for plotting) */
  resolutionSeconds: number;
  currency: string;
  /**
   * true → manipulation warning; false → no banner; null → verdict
   * unavailable, which shows "couldn't verify", never the accusation.
   */
  lowVolume: boolean | null;
  change: PriceHistoryChange | null;
  points: PriceHistoryPoint[];
}

export interface TokenPriceHistoryResponse {
  data: TokenPriceHistory;
}

/** Unsourceable fields are absent entirely, never null. */
export interface TokenStats {
  /** The backend wire identifier — see {@link TokenPriceHistory.token}. */
  token: string;
  supplyOnStellar?: string;
  holders?: number;
}

export interface TokenStatsResponse {
  data: TokenStats;
}

/** Wire shapes of backend-v2 `POST /swap/quotes`. */
export type SwapQuoteMode = "send" | "receive";

export interface SwapHop {
  venue: string;
  from: string;
  to: string;
  pool?: string;
  /** Estimated output of this hop, in `to`'s display units (not base units). Set on every hop of a LI.FI route or on none. */
  toAmount?: string;
}

export interface SwapRoutePath {
  share: string;
  hops: SwapHop[];
}

export interface SwapFee {
  name: string;
  amount: string;
  asset: string;
}

export interface SwapRoute {
  source: string;
  fromAmount: string;
  toAmount: string;
  paths: SwapRoutePath[];
  fees: SwapFee[];
  /** LI.FI only: the Soroban resource fee in XLM. /swap/tx adds the inclusion fee. */
  resourceFee?: string;
}

export interface SwapUnavailable {
  source: string;
  reason: string;
}

export interface SwapQuotes {
  routes: SwapRoute[];
  unavailable: SwapUnavailable[];
}

export interface SwapQuotesResponse {
  data: SwapQuotes;
}

/** Wire shape of backend-v2 `POST /swap/tx`. */
export interface SwapBuildResult {
  /** Unsigned transaction envelope, base64 */
  xdr: string;
  addsTrustline: boolean;
}

export interface SwapBuildResponse {
  data: SwapBuildResult;
}

/**
 * Represents a balance with additional price and display information
 *
 * Extends the base Balance type with price data from TokenPrice and
 * adds display-related properties for UI rendering.
 *
 * @property {string} [tokenCode] - Short code representing the token (e.g., "XLM", "USDC")
 * @property {string} [fiatCode] - Currency code for fiat value display (e.g., "USD")
 * @property {BigNumber} [fiatTotal] - Total value of the balance in fiat currency
 * @property {string} [displayName] - Human-readable name for display purposes
 */
export type PricedBalance = Balance &
  TokenPrice & {
    tokenCode?: string;
    id?: string;
    fiatCode?: string;
    fiatTotal?: BigNumber | null;
    displayName?: string;
  };

/**
 * Map of token identifiers to their priced balance information
 *
 * Used to store and access balance data with price information by token identifier.
 */
export type PricedBalanceMap = {
  [tokenIdentifier: TokenIdentifier]: PricedBalance;
};

export interface SearchTokenResponse {
  _links: {
    self: {
      href: string;
    };
    prev: {
      href: string;
    };
    next: {
      href: string;
    };
  };
  _embedded: {
    records: {
      asset: string;
      supply: string;
      traded_amount: number;
      payments_amount: number;
      payments: number;
      trades: number;
      trustlines: number[];
      price: number;
      created: number;
      domain?: string;
      price7d?: [timestamp: number, price: number][];
      volume7d?: number;
      rating: {
        age: number;
        activity: number;
        trustlines: number;
        liquidity: number;
        volume7d: number;
        interop: number;
        average: number;
      };
      paging_token: number;
      tomlInfo?: {
        code: string;
        issuer: string;
        image?: string;
        decimals?: number;
        name?: string;
        status?: string;
        anchorAssetType?: string;
        anchorAsset?: string;
        orgName?: string;
        orgLogo?: string;
      };
      code?: string;
      token_name?: string;
      decimals?: number;
      features?: string[];
    }[];
  };
}

export interface TokenDetailsResponse {
  name: string;
  decimals: number;
  symbol: string;
  balance?: string;
}

export interface GetTokenDetailsParams {
  contractId: string;
  publicKey: string;
  network: NETWORKS;
  shouldFetchBalance?: boolean;
  signal?: AbortSignal;
  /** Throw a failed request instead of answering null, as for a non-token. */
  throwOnFailure?: boolean;
}

export type FormattedSearchTokenRecord = {
  tokenCode: string;
  domain: string;
  hasTrustline: boolean;
  iconUrl?: string;
  issuer: string;
  isNative: boolean;
  tokenType?: TokenTypeWithCustomToken;
  name?: string;
  decimals?: number;
  isSuspicious?: boolean;
  isMalicious?: boolean;
  isUnableToScan?: boolean;
  securityLevel?: SecurityLevel;
  securityWarnings?: SecurityWarning[];
  /**
   * Whether the user hid this token from the balances list. Derived at
   * render time from the balances store so a search row flips from Unhide
   * back to the regular menu as soon as the token is unhidden.
   */
  isHidden?: boolean;
  /**
   * Spot price from the stellar.expert search response. Used as a fallback
   * when the freighter-backend /token-prices endpoint returns no entry for
   * this token (no 24h % available in this fallback case).
   */
  price?: number;
};

/**
 * Custom token metadata for a single token
 */
export type CustomToken = {
  contractId: string;
  symbol: string;
  name: string;
  decimals: number;
};

/**
 * Storage structure for custom tokens, organized by publicKey -> network -> tokens
 * This allows efficiently storing and retrieving custom tokens for any account across networks
 */
export type CustomTokenStorage = {
  [publicKey: string]: {
    [network: string]: CustomToken[];
  };
};

/**
 * Hidden tokens keyed by public key and network. Each entry is the balance
 * identifier the balances map uses as its key ("XLM", "CODE:ISSUER" or
 * "SYMBOL:CONTRACT_ID").
 */
export type HiddenTokenStorage = {
  [publicKey: string]: {
    [network: string]: string[];
  };
};

/**
 * Represents a collectible contract with its associated token IDs
 */
export type CollectibleContract = {
  contractId: string;
  tokenIds: string[];
};

/**
 * Storage structure for collectibles, organized by publicKey -> network -> contracts
 * This allows efficiently storing and retrieving collectible contracts for any account across networks
 */
export type CollectiblesStorage = {
  [publicKey: string]: {
    [network: string]: CollectibleContract[];
  };
};

/**
 * Represents the JSON NFT metadata of a collectible
 * @see https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0050.md#notes-on-name-symbol-and-token_uri
 *
 * @property {string} name - The name of the collectible
 * @property {string} description - The description of the collectible
 * @property {string} image - The image of the collectible
 * @property {string} external_url - The external URL of the collectible
 * @property {Object[]} attributes - The attributes of the collectible
 */
export type CollectibleMetadata = {
  name?: string;
  description?: string;
  image?: string;
  external_url?: string;
  attributes?: {
    trait_type?: string;
    value?: string | number;

    // the below are not being used in the frontend yet
    display_type?: string;
    max_value?: number;
  }[];
};

/**
 * Represents a discover protocol from the backend API
 */
export type DiscoverProtocol = {
  /**
   * Rendered via LinkedText (components/LinkedText): supports markdown-style
   * `[text](https://...)` links and bare `https://` URLs, which render as
   * tappable links. No other markdown/HTML is parsed.
   */
  description: string;
  iconUrl: string;
  name: string;
  websiteUrl: string;
  tags: string[];
  backgroundUrl?: string;
  isTrending: boolean;
};

export interface MemoRequiredAccount {
  address: string;
  name: string;
  domain: string | null;
  tags: string[];
}

export interface MemoRequiredAccountsApiResponse {
  _links: Record<string, { href: string }>;
  _embedded: {
    records: MemoRequiredAccount[];
  };
}
