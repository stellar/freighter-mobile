import Blockaid from "@blockaid/client";
import BigNumber from "bignumber.js";
import { DEFAULT_DECIMALS, NATIVE_TOKEN_CODE } from "config/constants";
import { t } from "i18next";
import {
  BLOCKAID_RESULT_TYPES,
  SecurityLevel,
  SECURITY_LEVEL_MAP,
  TOKEN_SECURITY_LEVEL_MESSAGE_KEYS,
  SITE_SECURITY_LEVEL_MESSAGE_KEYS,
  TRANSACTION_SECURITY_LEVEL_MESSAGE_KEYS,
  ValidationSeverity,
} from "services/blockaid/constants";
import type { SecurityAssessment } from "services/blockaid/types";

// Keep this helper UI-agnostic – no UI imports/hooks here

/**
 * Security warning interface for UI display. `severity` drives the
 * per-row icon (red X for malicious, amber triangle for warning) and
 * the de-dup precedence when source + destination produce the same
 * `feature_id` — malicious wins over warning.
 */
export interface SecurityWarning {
  id: string;
  description: string;
  severity: "warning" | "malicious";
}

/**
 * Transaction context for unfunded destination detection
 * Avoids parsing error strings by using actual transaction data
 */
export interface UnfundedDestinationContext {
  /** Asset code being sent, for display copy. */
  assetCode: string;
  /** True only when the selected asset is the native lumen (type-derived). */
  isNativeAsset: boolean;
  /** Whether the destination account exists and is funded */
  isDestinationFunded: boolean;
  /**
   * Whether this payment amount can create a new account when asset is XLM.
   * If false for XLM, we treat the transaction as expected to fail.
   */
  canCreateAccountWithAmount?: boolean;
  /**
   * True when the send uses classic Stellar account semantics: native XLM,
   * credit_alphanum assets, or a Stellar Asset Contract (SAC) wrapping one
   * of those — all of which require a funded classic destination account.
   * False for pure Soroban custom tokens and collectibles, whose contract
   * `transfer` doesn't require the destination to exist on the classic
   * ledger.
   */
  isClassicAsset: boolean;
  /**
   * True when the destination is a contract (C...) or muxed contract
   * (W...) address. Contract addresses don't need deployed contracts to
   * receive transfers — the balance entry lives inside the token
   * contract's own storage rather than as a classic trustline or account
   * ledger entry — so the unfunded-destination warning doesn't apply even
   * for classic assets. False for G... and M... addresses, whose classic
   * account must exist for a classic-asset send to succeed.
   */
  isContractDestination: boolean;
}

/**
 * Determines security level from Blockaid result type
 * Centralized logic for consistent security assessment
 */
const getSecurityLevel = (resultType: string): SecurityLevel =>
  SECURITY_LEVEL_MAP[resultType as keyof typeof SECURITY_LEVEL_MAP] ||
  SecurityLevel.SAFE;

/**
 * Creates security assessment with proper i18n translation
 * Ensures user-facing messages are properly localized
 */
export const createSecurityAssessment = (
  level: SecurityLevel,
  messageKey?: string,
  fallbackMessage?: string,
): SecurityAssessment => ({
  level,
  isSuspicious:
    level !== SecurityLevel.SAFE &&
    level !== SecurityLevel.MALICIOUS &&
    level !== SecurityLevel.UNABLE_TO_SCAN &&
    level !== SecurityLevel.EXPECTED_TO_FAIL,
  isMalicious: level === SecurityLevel.MALICIOUS,
  isExpectedToFail: level === SecurityLevel.EXPECTED_TO_FAIL,
  isUnableToScan: level === SecurityLevel.UNABLE_TO_SCAN,
  details: messageKey
    ? t(messageKey, { defaultValue: fallbackMessage })
    : undefined,
});

/**
 * Build a SecurityAssessment directly from a pre-classified SecurityLevel.
 *
 * Used for non-held swap destinations: the descriptor carries `securityLevel`
 * from the bulk scan that ran during token discovery in `useSwapTokenLookup`,
 * so there's no token-scan object to feed `assessTokenSecurity`. Mirrors the
 * pattern used by Add-a-token (`AddTokenScreen.tsx:170-175`) where the search
 * record's pre-computed signals drive the UI directly.
 *
 * When `level` is undefined we default to UNABLE_TO_SCAN — same fall-through
 * `assessTokenSecurity` uses when its scan input is missing.
 */
export const assessTokenSecurityFromLevel = (
  level: SecurityLevel | undefined,
  debugOverride?: SecurityLevel | null,
): SecurityAssessment => {
  const effectiveLevel = debugOverride ?? level ?? SecurityLevel.UNABLE_TO_SCAN;
  const messageKeys = TOKEN_SECURITY_LEVEL_MESSAGE_KEYS[effectiveLevel];
  return createSecurityAssessment(
    effectiveLevel,
    messageKeys?.title,
    messageKeys?.description,
  );
};

/**
 * Token Security Assessment
 *
 * Evaluates token scan results using result_type for consistent security classification.
 * Returns "Unable to scan" state when scanResult is null/undefined (scan failed).
 *
 * @param scanResult - The Blockaid token scan result
 * @returns SecurityAssessment with type-safe level and localized details
 */
export const assessTokenSecurity = (
  scanResult?: Blockaid.TokenScanResponse,
  debugOverride?: SecurityLevel | null,
): SecurityAssessment => {
  if (debugOverride) {
    const messageKeys = TOKEN_SECURITY_LEVEL_MESSAGE_KEYS[debugOverride];
    return createSecurityAssessment(
      debugOverride,
      messageKeys.title,
      messageKeys.description,
    );
  }

  // If scanResult is null/undefined, it means the scan failed
  if (!scanResult) {
    const messageKeys =
      TOKEN_SECURITY_LEVEL_MESSAGE_KEYS[SecurityLevel.UNABLE_TO_SCAN];
    return createSecurityAssessment(
      SecurityLevel.UNABLE_TO_SCAN as SecurityLevel,
      messageKeys.title,
      messageKeys.description,
    );
  }

  if (!scanResult.result_type) {
    return createSecurityAssessment(SecurityLevel.SAFE);
  }

  const level = getSecurityLevel(scanResult.result_type);
  const messageKeys = TOKEN_SECURITY_LEVEL_MESSAGE_KEYS[level];

  return createSecurityAssessment(
    level,
    messageKeys.title,
    messageKeys.description,
  );
};

/**
 * Site Security Assessment
 *
 * Evaluates site scan results using status + is_malicious for site-specific logic.
 * miss = suspicious (warning), hit with is_malicious = malicious (error), hit with is_malicious = false (safe).
 * Returns "Unable to scan" state when scanResult is null/undefined (scan failed).
 *
 * @param scanResult - The Blockaid site scan result
 * @returns SecurityAssessment with type-safe level and localized details
 */
export const assessSiteSecurity = (
  scanResult?: Blockaid.SiteScanResponse,
  debugOverride?: SecurityLevel | null,
): SecurityAssessment => {
  if (debugOverride) {
    const messageKeys = SITE_SECURITY_LEVEL_MESSAGE_KEYS[debugOverride];
    return createSecurityAssessment(
      debugOverride,
      messageKeys.title,
      messageKeys.description,
    );
  }

  // If scanResult is null/undefined, it means the scan failed
  if (!scanResult) {
    const messageKeys =
      SITE_SECURITY_LEVEL_MESSAGE_KEYS[SecurityLevel.UNABLE_TO_SCAN];
    return createSecurityAssessment(
      SecurityLevel.UNABLE_TO_SCAN as SecurityLevel,
      messageKeys.title,
      messageKeys.description,
    );
  }

  // Site not found in database = suspicious (warning)
  if (scanResult.status === "miss") {
    const messageKeys =
      SITE_SECURITY_LEVEL_MESSAGE_KEYS[SecurityLevel.SUSPICIOUS];
    return createSecurityAssessment(
      SecurityLevel.SUSPICIOUS,
      messageKeys.title,
      messageKeys.description,
    );
  }

  if (scanResult.is_malicious) {
    const messageKeys =
      SITE_SECURITY_LEVEL_MESSAGE_KEYS[SecurityLevel.MALICIOUS];
    return createSecurityAssessment(
      SecurityLevel.MALICIOUS,
      messageKeys.title,
      messageKeys.description,
    );
  }

  // Site found but not malicious = safe
  const messageKeys = SITE_SECURITY_LEVEL_MESSAGE_KEYS[SecurityLevel.SAFE];
  return createSecurityAssessment(
    SecurityLevel.SAFE,
    messageKeys.title,
    messageKeys.description,
  );
};

/**
 * Detects if a transaction is expected to fail due to unfunded destination
 * Uses transaction context (asset type + destination funding status) instead of error message parsing
 * This identifies non-XLM transfers to unfunded accounts, which cannot succeed
 *
 * @param unfundedContext - Context with asset code and destination funding status
 * @returns true if sending non-XLM to unfunded destination, false otherwise
 */
export const isUnfundedDestinationError = (
  unfundedContext?: UnfundedDestinationContext,
): boolean => {
  if (!unfundedContext) {
    return false;
  }

  // Pure Soroban custom tokens and collectibles transfer via contract
  // invocation without touching the classic account ledger, so an unfunded
  // destination is not a failure condition for them. SACs are considered
  // classic here (see isClassicAsset docs) because their `transfer` still
  // requires a funded classic destination.
  if (!unfundedContext.isClassicAsset) {
    return false;
  }

  // Contract (C...) and muxed contract (W...) destinations aren't classic
  // accounts — their balances live in the token contract's storage (see
  // isContractDestination docs) — so the unfunded-destination warning
  // doesn't apply.
  if (unfundedContext.isContractDestination) {
    return false;
  }

  // Unfunded destination errors occur when the destination doesn't exist and
  // either (a) the asset is not the native lumen, or (b) it is native but the
  // amount cannot create the account.
  const isDestinationNotFunded = !unfundedContext.isDestinationFunded;
  const isNonNative = !unfundedContext.isNativeAsset;
  const canCreateAccount =
    unfundedContext.isNativeAsset &&
    unfundedContext.canCreateAccountWithAmount === true;

  return isDestinationNotFunded && (isNonNative || !canCreateAccount);
};

/**
 * Transaction Security Assessment
 *
 * Evaluates transaction scan results using simulation + validation for transaction-specific logic.
 * Returns "Unable to scan" state when scanResult is null/undefined (scan failed).
 *
 * Priority: a risk verdict (Malicious, then Warning or Spam) wins over an
 * expected failure (simulation error or unfunded destination). Consumers that
 * combine these flags must keep the same order:
 * malicious > suspicious > expected to fail > unable to scan.
 *
 * @param scanResult - The Blockaid transaction scan result
 * @param debugOverride - Debug override for testing
 * @param unfundedContext - Optional context to determine if unfunded destination
 * @returns SecurityAssessment with type-safe level and localized details
 */
export const assessTransactionSecurity = (
  scanResult?: Blockaid.StellarTransactionScanResponse,
  debugOverride?: SecurityLevel | null,
  unfundedContext?: UnfundedDestinationContext,
): SecurityAssessment => {
  if (debugOverride) {
    const messageKeys = TRANSACTION_SECURITY_LEVEL_MESSAGE_KEYS[debugOverride];
    return createSecurityAssessment(
      debugOverride,
      messageKeys.title,
      messageKeys.description,
    );
  }

  // If scanResult is null/undefined, it means the scan failed
  if (!scanResult) {
    const messageKeys =
      TRANSACTION_SECURITY_LEVEL_MESSAGE_KEYS[SecurityLevel.UNABLE_TO_SCAN];
    return createSecurityAssessment(
      SecurityLevel.UNABLE_TO_SCAN as SecurityLevel,
      messageKeys.title,
      messageKeys.description,
    );
  }

  const { simulation, validation } = scanResult;

  // A risk verdict (Malicious, Warning, Spam) wins over a simulation revert.
  const validationLevel =
    validation && "result_type" in validation
      ? getSecurityLevel(validation.result_type)
      : undefined;

  if (validationLevel && validationLevel !== SecurityLevel.SAFE) {
    const messageKeys =
      TRANSACTION_SECURITY_LEVEL_MESSAGE_KEYS[validationLevel];

    return createSecurityAssessment(
      validationLevel,
      messageKeys.title,
      messageKeys.description,
    );
  }

  // A simulation revert (e.g. a missing trustline) or an unfunded destination
  // means the transaction will fail. It is not a risk verdict, so it must not
  // read as suspicious.
  if (
    isUnfundedDestinationError(unfundedContext) ||
    (simulation && "error" in simulation)
  ) {
    const messageKeys =
      TRANSACTION_SECURITY_LEVEL_MESSAGE_KEYS[SecurityLevel.EXPECTED_TO_FAIL];
    return createSecurityAssessment(
      SecurityLevel.EXPECTED_TO_FAIL,
      messageKeys.title,
      messageKeys.description,
    );
  }

  // No validation data = safe (no message)
  const messageKeys =
    TRANSACTION_SECURITY_LEVEL_MESSAGE_KEYS[SecurityLevel.SAFE];
  return createSecurityAssessment(
    SecurityLevel.SAFE,
    messageKeys.title,
    messageKeys.description,
  );
};

/**
 * Utility function for result type warnings
 * Checks if a result type indicates a warning (suspicious but not malicious)
 *
 * @param resultType - The result type from Blockaid
 * @returns true if the result type indicates a warning, false otherwise
 */
export const isBlockaidWarning = (resultType: string): boolean =>
  resultType === BLOCKAID_RESULT_TYPES.WARNING ||
  resultType === BLOCKAID_RESULT_TYPES.SPAM;

/**
 * True when a transaction validation result is a risk verdict (Warning, Spam
 * or Malicious): the same results assessTransactionSecurity flags.
 */
const isBlockaidRiskVerdict = (resultType: string): boolean =>
  isBlockaidWarning(resultType) ||
  resultType === BLOCKAID_RESULT_TYPES.MALICIOUS;

/**
 * Extracts security warnings from Blockaid scan results
 * Matches extension behavior: sites show simple labels, tokens/transactions show detailed warnings
 *
 * @param scanResult - The Blockaid scan result (token, site, or transaction)
 * @param unfundedContext - Optional context for detecting unfunded destination
 * @returns Array of security warnings with id and description
 */
export const extractSecurityWarnings = (
  scanResult?:
    | Blockaid.TokenScanResponse
    | Blockaid.SiteScanResponse
    | Blockaid.StellarTransactionScanResponse,
  unfundedContext?: UnfundedDestinationContext,
): Array<SecurityWarning> => {
  const warnings: Array<SecurityWarning> = [];

  if (!scanResult) {
    return warnings;
  }

  // Only check unfunded destination if this is a transaction scan result
  let isUnfunded = false;
  let isNativeUnderMinimum = false;

  if ("simulation" in scanResult) {
    isUnfunded = isUnfundedDestinationError(unfundedContext);
    isNativeUnderMinimum =
      isUnfunded &&
      unfundedContext?.isNativeAsset === true &&
      unfundedContext?.canCreateAccountWithAmount === false;
  }

  // Handle site scan results
  if ("status" in scanResult) {
    if (scanResult.status === "miss") {
      warnings.push({
        id: "site-miss",
        description: t("blockaid.security.site.suspicious"),
        severity: "warning",
      });

      return warnings;
    }

    if (scanResult.status === "hit" && scanResult.is_malicious) {
      warnings.push({
        id: "site-malicious",
        description: t("blockaid.security.site.malicious"),
        severity: "malicious",
      });

      return warnings;
    }

    return warnings;
  }

  // Token-scan features carry their own `type` field. Blockaid uses Benign
  // and Info for positive trust signals (e.g. HIGH_REPUTATION_TOKEN,
  // LISTED_ON_CENTRALIZED_EXCHANGE) — those MUST NOT surface as "do not
  // proceed" reasons. Only Warning and Malicious become rows; severity is
  // carried forward so the renderer picks the right per-row icon.
  if ("features" in scanResult && scanResult.features) {
    scanResult.features.forEach((feature) => {
      if (feature.type !== "Warning" && feature.type !== "Malicious") {
        return;
      }
      warnings.push({
        id: feature.feature_id,
        description: feature.description,
        severity: feature.type === "Malicious" ? "malicious" : "warning",
      });
    });
  }

  if ("simulation" in scanResult) {
    if (
      !isUnfunded &&
      scanResult.simulation &&
      "error" in scanResult.simulation
    ) {
      warnings.push({
        id: "simulation-error",
        description: scanResult.simulation.error,
        // The revert reason explains a failure, not a risk.
        severity: "warning",
      });
    }

    // Check if this scan result indicates unfunded destination (transaction expected to fail)
    if (isUnfunded) {
      // Only add the detailed explanation - the title already says "Transaction is expected to fail"
      const descriptionKey = isNativeUnderMinimum
        ? "blockaid.security.transaction.unfundedDestinationNative"
        : "blockaid.security.transaction.unfundedDestination";

      warnings.push({
        id: "unfunded-destination-details",
        description: t(descriptionKey),
        severity: "warning",
      });

      // Do not surface Blockaid technical messages for unfunded accounts,
      // unless Blockaid flagged the transaction as a risk.
      const hasRiskVerdict =
        !!scanResult.validation &&
        "result_type" in scanResult.validation &&
        isBlockaidRiskVerdict(scanResult.validation.result_type);
      if (!hasRiskVerdict) {
        return warnings;
      }
    }

    if (
      scanResult.validation &&
      "result_type" in scanResult.validation &&
      "description" in scanResult.validation
    ) {
      const resultType = scanResult.validation.result_type;

      if (isBlockaidRiskVerdict(resultType)) {
        warnings.push({
          id: `validation-${resultType.toLowerCase()}`,
          description: scanResult.validation.description,
          severity:
            resultType === BLOCKAID_RESULT_TYPES.MALICIOUS
              ? "malicious"
              : "warning",
        });
      }
    }
  }

  return warnings;
};

export interface ValidationFlaggedEntity {
  address: string;
  severity: ValidationSeverity;
  classification?: string;
}

/**
 * Extracts any Stellar account addresses mentioned in the Blockaid validation.description
 * and classifies them as malicious or suspicious based on the result_type.
 *
 * Example description:
 * "Gaining account GBXQAA7X3TBSXA7BUOCAR6U2BY7VQZZJMAOFLCGT6EL3RL22X5VFNSV6 is classified as custom_malicious"
 */
export const extractFlaggedEntitiesFromTransaction = (
  scanResult?: Blockaid.StellarTransactionScanResponse,
): ValidationFlaggedEntity[] => {
  if (!scanResult || !scanResult.validation) {
    return [];
  }

  const validation = scanResult.validation as unknown as {
    description?: string;
    result_type?: string;
    classification?: string;
  };

  const description = validation.description || "";
  if (!description) {
    return [];
  }

  const resultType = (validation.result_type || "").toUpperCase();
  const severity: ValidationFlaggedEntity["severity"] =
    resultType === BLOCKAID_RESULT_TYPES.MALICIOUS
      ? ValidationSeverity.MALICIOUS
      : ValidationSeverity.SUSPICIOUS;

  // Match Stellar account public keys (G... 56 chars base32)
  const ADDRESS_REGEX = /G[A-Z2-7]{55}/g;
  const matches = description.match(ADDRESS_REGEX) || [];

  const unique = Array.from(new Set(matches));

  return unique.map((address) => ({
    address,
    severity,
    classification: validation.classification,
  }));
};

export interface TransactionBalanceChange {
  assetCode: string;
  assetIssuer?: string;
  isNative: boolean;
  /** Amount already divided by the asset's decimals */
  amount: BigNumber;
  isCredit: boolean;
}

type AccountAssetDiff = {
  asset: {
    type: string;
    code?: string;
    symbol?: string;
    issuer?: string;
    address?: string;
    decimals?: number;
  };
  in?: { raw_value?: number | string | null } | null;
  out?: { raw_value?: number | string | null } | null;
};

/**
 * Extracts per-asset balance changes from a Blockaid transaction simulation.
 *
 * Reads `assets_diffs[publicKey]` — the diffs Blockaid attributes to the
 * signing account — rather than `account_summary`, which summarizes whichever
 * account was passed to the scan as `account_address`. The backend derives
 * that from the transaction's source account, so for a transaction whose
 * source is not the signing account (an operation-level `source`, for
 * example) `account_summary` describes a different account than the one being
 * asked to sign. Matches the extension, which keys off the signing account.
 *
 * - Returns null when simulation is unavailable or failed ("unable to
 *   simulate"), or when there is no account to attribute diffs to
 * - Returns [] when there are no balance changes for this account
 * - Otherwise returns a list of signed deltas per asset
 */
export const getTransactionBalanceChanges = (
  scanResult?: Blockaid.StellarTransactionScanResponse,
  publicKey?: string,
): TransactionBalanceChange[] | null => {
  // Missing result or simulation error -> treat as "unable to simulate"
  if (
    !scanResult ||
    !scanResult.simulation ||
    "error" in scanResult.simulation
  ) {
    return null;
  }

  // Without an account there is nothing to attribute the diffs to. Report
  // "unable to simulate" rather than the stronger "no balance changes".
  if (!publicKey) {
    return null;
  }

  // assets_diffs maps an account address to that account's in/out raw deltas
  type SimulationSummary = {
    assets_diffs?: Record<string, AccountAssetDiff[] | undefined>;
  };

  const sim = scanResult.simulation as unknown as SimulationSummary;
  const diffs = sim.assets_diffs?.[publicKey];

  if (!Array.isArray(diffs) || diffs.length === 0) {
    return [];
  }

  const changes: TransactionBalanceChange[] = diffs
    .map((diff) => {
      const inRaw = diff.in?.raw_value;
      const outRaw = diff.out?.raw_value;

      const hasIn = inRaw !== null && inRaw !== undefined;
      const hasOut = outRaw !== null && outRaw !== undefined;

      if (!hasIn && !hasOut) {
        return undefined;
      }

      const rawInteger = hasIn ? inRaw : outRaw;
      const isCredit = hasIn;

      if (
        (typeof rawInteger !== "number" && typeof rawInteger !== "string") ||
        rawInteger === "" ||
        (typeof rawInteger === "number" && !Number.isFinite(rawInteger))
      ) {
        return undefined;
      }

      const { asset } = diff;
      const isNative = asset.type === "NATIVE";

      let code: string | null;
      if (typeof asset.symbol === "string") {
        code = asset.symbol;
      } else if (typeof asset.code === "string") {
        code = asset.code;
      } else {
        code = isNative ? NATIVE_TOKEN_CODE : null;
      }

      let assetIssuer: string | null | undefined;
      if (isNative) {
        assetIssuer = undefined;
      } else if (typeof asset.issuer === "string") {
        assetIssuer = asset.issuer;
      } else if (typeof asset.address === "string") {
        assetIssuer = asset.address;
      } else {
        assetIssuer = null;
      }

      if (code === null || assetIssuer === null) {
        return undefined;
      }

      const rawDecimals = asset.decimals;
      if (
        rawDecimals !== undefined &&
        !(
          typeof rawDecimals === "number" &&
          Number.isFinite(rawDecimals) &&
          Number.isInteger(rawDecimals) &&
          rawDecimals >= 0 &&
          rawDecimals <= 19
        )
      ) {
        return undefined;
      }
      const decimals = rawDecimals ?? DEFAULT_DECIMALS;

      const amount = new BigNumber(rawInteger).dividedBy(
        new BigNumber(10).pow(decimals),
      );

      return {
        assetCode: code,
        assetIssuer,
        isNative,
        amount,
        isCredit,
      };
    })
    .filter(Boolean) as TransactionBalanceChange[];

  return changes;
};
