import BigNumber from "bignumber.js";
import {
  OwnAccount,
  StateChangeGroup,
  StateChangeRow,
  StateChangeRowLayout,
  StateChangeTone,
  StateChangeValue,
  TokenLegitimacy,
} from "components/StateChanges/types";
import { CLASSIC_TOKEN_MAX_AMOUNT } from "config/constants";
import { formatTokenForDisplay, toWholeUnits } from "helpers/formatAmount";
import { truncateAddress } from "helpers/stellar";
import {
  SimulatedStateChange,
  SimulatedToken,
  StateChangeVariant,
} from "services/simulateStateChanges/types";

type Translate = (key: string, options?: Record<string, string>) => string;

export interface ProcessRawStateChangesParams {
  /** The rows to show, as the hook returns them. */
  changes: SimulatedStateChange[];
  tokens: Map<string, SimulatedToken>;
  /** The wallet's accounts, shown by name instead of by address. */
  ownAccounts: OwnAccount[];
  t: Translate;
  /** The fiat value of an amount of a token, when a price is known. */
  getFiatValue?: (token: SimulatedToken, amount: BigNumber) => string | null;
  /** The mark on a token's icon, when it has one. */
  getLegitimacy?: (token: SimulatedToken) => TokenLegitimacy | undefined;
}

const TRUSTLINE_LIMIT_DECIMALS = 7;
const ARROW = "→";

const DEBIT_REASONS = new Set(["DEBIT", "BURN"]);
const CREDIT_REASONS = new Set(["CREDIT", "MINT"]);
const SET_REASON = "SET";
const CLEAR_REASON = "CLEAR";

const FLAG_KEYS: Record<string, string> = {
  AUTH_REQUIRED: "stateChanges.flags.authRequired",
  AUTH_REVOCABLE: "stateChanges.flags.authRevocable",
  AUTH_IMMUTABLE: "stateChanges.flags.authImmutable",
  AUTH_CLAWBACK_ENABLED: "stateChanges.flags.clawbackEnabled",
};

const THRESHOLD_KEYS: Record<string, string> = {
  LOW: "stateChanges.thresholds.low",
  MEDIUM: "stateChanges.thresholds.medium",
  HIGH: "stateChanges.thresholds.high",
};

const AUTHORIZED_FLAGS = new Set([
  "AUTHORIZED",
  "AUTHORIZED_TO_MAINTAIN_LIABILITIES",
]);

/** The order of the sections, most serious first. */
enum Section {
  ACCOUNT_MERGED,
  SIGNERS,
  THRESHOLDS,
  FLAGS,
  SENT,
  RECEIVED,
  ALLOWANCES,
  TRUSTLINES,
  BALANCE_AUTHORIZATIONS,
  HOME_DOMAIN,
  DATA_ENTRIES,
}

/** Sections up to this one share the first group. The rest get a group each. */
const LAST_SHARED_SECTION = Section.RECEIVED;

interface BuiltRow {
  section: Section;
  rows: StateChangeRow[];
}

const lookup = (
  map: Record<string, string>,
  key: string,
): string | undefined =>
  Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;

/** Text of a data entry value, which arrives as base64. */
const decodeDataValue = (value: string): string => {
  try {
    const text = Buffer.from(value, "base64").toString("utf8");
    // Bytes that are not readable text are shown as they arrived.
    // eslint-disable-next-line no-control-regex
    return /[\u0000-\u0008\u000e-\u001f�]/.test(text) ? value : text;
  } catch {
    return value;
  }
};

const valuesRow = (
  label: string,
  values: StateChangeValue[],
): StateChangeRow => ({
  layout: StateChangeRowLayout.VALUES,
  label,
  values,
});

/**
 * Turns simulated state changes into the groups a sign view shows. A row with
 * nothing to show for it is left out.
 */
export const processRawStateChanges = ({
  changes,
  tokens,
  ownAccounts,
  t,
  getFiatValue,
  getLegitimacy,
}: ProcessRawStateChangesParams): StateChangeGroup[] => {
  const accountNames = new Map(
    ownAccounts.map((account) => [account.publicKey, account.name]),
  );

  const tokenCode = (token: SimulatedToken): string =>
    token.code || token.symbol || token.name || truncateAddress(token.token_id);

  const resolveToken = (tokenId: string): SimulatedToken =>
    tokens.get(tokenId) ?? { token_id: tokenId, decimals: 0 };

  const addressValue = (
    address: string,
    secondary?: string,
  ): StateChangeValue => {
    const name = accountNames.get(address);

    return {
      text: name ?? truncateAddress(address),
      tone: StateChangeTone.DEFAULT,
      secondary,
      ownAccountAddress: name === undefined ? undefined : address,
    };
  };

  const trustlineKey = (change: {
    token_id?: string;
    liquidity_pool_id?: string;
  }): string | undefined => change.token_id ?? change.liquidity_pool_id;

  // A new trustline comes with its starting authorization, which is not a
  // change worth a row of its own.
  const addedTrustlines = new Set(
    changes.flatMap((change) =>
      change.variant === StateChangeVariant.TRUSTLINE_ADDED
        ? [trustlineKey(change)]
        : [],
    ),
  );

  /** The token of a trustline or balance authorization row. */
  const trustlineValue = (
    change: { token_id?: string; liquidity_pool_id?: string },
    secondary?: string,
  ): StateChangeValue => {
    if (!change.token_id) {
      return {
        text: t("stateChanges.liquidityPool"),
        tone: StateChangeTone.DEFAULT,
        secondary,
      };
    }

    const token = resolveToken(change.token_id);

    return {
      text: tokenCode(token),
      tone: StateChangeTone.DEFAULT,
      secondary,
      token,
      legitimacy: getLegitimacy?.(token),
    };
  };

  const formatLimit = (limit: string): string => {
    const whole = toWholeUnits(limit, TRUSTLINE_LIMIT_DECIMALS);

    return whole.isEqualTo(CLASSIC_TOKEN_MAX_AMOUNT)
      ? t("stateChanges.unlimited")
      : formatTokenForDisplay(whole);
  };

  const buildRow = (change: SimulatedStateChange): BuiltRow | null => {
    switch (change.variant) {
      case StateChangeVariant.BALANCE: {
        const isDebit = DEBIT_REASONS.has(change.reason);
        if (!isDebit && !CREDIT_REASONS.has(change.reason)) return null;

        const token = resolveToken(change.token_id);
        const amount = toWholeUnits(change.amount, token.decimals).abs();

        return {
          section: isDebit ? Section.SENT : Section.RECEIVED,
          rows: [
            valuesRow(
              t(isDebit ? "stateChanges.youSend" : "stateChanges.youReceive"),
              [
                {
                  text: `${isDebit ? "-" : "+"}${formatTokenForDisplay(
                    amount,
                    tokenCode(token),
                  )}`,
                  tone: isDebit
                    ? StateChangeTone.NEGATIVE
                    : StateChangeTone.POSITIVE,
                  secondary: getFiatValue?.(token, amount) ?? undefined,
                  token,
                  legitimacy: getLegitimacy?.(token),
                },
              ],
            ),
          ],
        };
      }

      case StateChangeVariant.ACCOUNT_MERGED:
        return {
          section: Section.ACCOUNT_MERGED,
          rows: [
            valuesRow(t("stateChanges.accountMerged"), [
              addressValue(
                change.destination_address,
                t("stateChanges.destination"),
              ),
            ]),
          ],
        };

      case StateChangeVariant.SIGNER_ADDED:
        return {
          section: Section.SIGNERS,
          rows: [
            valuesRow(t("stateChanges.signerAdded"), [
              addressValue(
                change.signer_address,
                t("stateChanges.weight", { weight: `${change.new_weight}` }),
              ),
            ]),
          ],
        };

      case StateChangeVariant.SIGNER_UPDATED:
        return {
          section: Section.SIGNERS,
          rows: [
            valuesRow(t("stateChanges.signerUpdated"), [
              addressValue(
                change.signer_address,
                t("stateChanges.weight", {
                  weight: `${change.old_weight} ${ARROW} ${change.new_weight}`,
                }),
              ),
            ]),
          ],
        };

      case StateChangeVariant.SIGNER_REMOVED:
        return {
          section: Section.SIGNERS,
          rows: [
            valuesRow(t("stateChanges.signerRemoved"), [
              addressValue(
                change.signer_address,
                t("stateChanges.previousWeight", {
                  weight: `${change.old_weight}`,
                }),
              ),
            ]),
          ],
        };

      case StateChangeVariant.THRESHOLD: {
        const levelKey = lookup(THRESHOLD_KEYS, change.threshold);

        return {
          section: Section.THRESHOLDS,
          rows: [
            valuesRow(t("stateChanges.thresholdUpdated"), [
              {
                text: `${change.old_threshold} ${ARROW} ${change.new_threshold}`,
                tone: StateChangeTone.DEFAULT,
                secondary: levelKey ? t(levelKey) : undefined,
              },
            ]),
          ],
        };
      }

      case StateChangeVariant.ACCOUNT_FLAGS: {
        const isSet = change.reason === SET_REASON;
        if (!isSet && change.reason !== CLEAR_REASON) return null;

        const values = change.flags
          .map((flag) => lookup(FLAG_KEYS, flag))
          .filter((key): key is string => key !== undefined)
          .map((key) => ({ text: t(key), tone: StateChangeTone.DEFAULT }));
        if (values.length === 0) return null;

        return {
          section: Section.FLAGS,
          rows: [
            valuesRow(
              t(isSet ? "stateChanges.flagsSet" : "stateChanges.flagsCleared"),
              values,
            ),
          ],
        };
      }

      case StateChangeVariant.HOME_DOMAIN_SET:
        return {
          section: Section.HOME_DOMAIN,
          rows: [
            {
              layout: StateChangeRowLayout.STACKED,
              label: t("stateChanges.homeDomainSet"),
              text: change.home_domain,
            },
          ],
        };

      case StateChangeVariant.HOME_DOMAIN_UPDATED:
        return {
          section: Section.HOME_DOMAIN,
          rows: [
            {
              layout: StateChangeRowLayout.STACKED,
              label: t("stateChanges.homeDomainUpdated"),
              text: change.new_home_domain,
            },
          ],
        };

      case StateChangeVariant.HOME_DOMAIN_CLEARED:
        return {
          section: Section.HOME_DOMAIN,
          rows: [
            {
              layout: StateChangeRowLayout.STACKED,
              label: t("stateChanges.homeDomainRemoved"),
              text: change.old_home_domain,
            },
          ],
        };

      case StateChangeVariant.DATA_ENTRY_ADDED:
      case StateChangeVariant.DATA_ENTRY_UPDATED:
      case StateChangeVariant.DATA_ENTRY_REMOVED: {
        let label = t("stateChanges.dataEntryRemoved");
        let value = "";
        if (change.variant === StateChangeVariant.DATA_ENTRY_ADDED) {
          label = t("stateChanges.dataEntryAdded");
          value = decodeDataValue(change.value);
        } else if (change.variant === StateChangeVariant.DATA_ENTRY_UPDATED) {
          label = t("stateChanges.dataEntryUpdated");
          value = `${decodeDataValue(change.old_value)} ${ARROW} ${decodeDataValue(change.new_value)}`;
        } else {
          value = decodeDataValue(change.old_value);
        }

        return {
          section: Section.DATA_ENTRIES,
          rows: [
            {
              layout: StateChangeRowLayout.DETAILS,
              label,
              pairs: [
                { label: t("stateChanges.dataEntryKey"), text: change.name },
                { label: t("stateChanges.dataEntryValue"), text: value },
              ],
            },
          ],
        };
      }

      case StateChangeVariant.ALLOWANCE: {
        const token = resolveToken(change.token_id);
        const amount = toWholeUnits(change.amount, token.decimals).abs();
        const spender = valuesRow(t("stateChanges.spender"), [
          addressValue(change.spender),
        ]);

        const allowance = amount.isZero()
          ? valuesRow(t("stateChanges.allowanceRevoked"), [
              {
                text: tokenCode(token),
                tone: StateChangeTone.DEFAULT,
                token,
                legitimacy: getLegitimacy?.(token),
              },
            ])
          : valuesRow(t("stateChanges.youApprove"), [
              {
                text: formatTokenForDisplay(amount, tokenCode(token)),
                tone: StateChangeTone.DEFAULT,
                secondary: getFiatValue?.(token, amount) ?? undefined,
                token,
                legitimacy: getLegitimacy?.(token),
              },
            ]);

        return { section: Section.ALLOWANCES, rows: [allowance, spender] };
      }

      case StateChangeVariant.TRUSTLINE_ADDED:
        return {
          section: Section.TRUSTLINES,
          rows: [
            valuesRow(t("stateChanges.trustlineAdded"), [
              trustlineValue(
                change,
                t("stateChanges.limit", { limit: formatLimit(change.limit) }),
              ),
            ]),
          ],
        };

      case StateChangeVariant.TRUSTLINE_UPDATED:
        return {
          section: Section.TRUSTLINES,
          rows: [
            valuesRow(t("stateChanges.trustlineUpdated"), [
              trustlineValue(
                change,
                t("stateChanges.limit", {
                  limit: `${formatLimit(change.old_limit)} ${ARROW} ${formatLimit(change.new_limit)}`,
                }),
              ),
            ]),
          ],
        };

      case StateChangeVariant.TRUSTLINE_REMOVED:
        return {
          section: Section.TRUSTLINES,
          rows: [
            valuesRow(t("stateChanges.trustlineRemoved"), [
              trustlineValue(change),
            ]),
          ],
        };

      case StateChangeVariant.BALANCE_AUTHORIZATION: {
        const isSet = change.reason === SET_REASON;
        if (!isSet && change.reason !== CLEAR_REASON) return null;
        if (isSet && addedTrustlines.has(trustlineKey(change))) return null;
        if (
          change.flags?.length &&
          !change.flags.some((flag) => AUTHORIZED_FLAGS.has(flag))
        ) {
          return null;
        }

        return {
          section: Section.BALANCE_AUTHORIZATIONS,
          rows: [
            valuesRow(
              t(
                isSet
                  ? "stateChanges.balanceAuthorized"
                  : "stateChanges.balanceUnauthorized",
              ),
              [trustlineValue(change)],
            ),
          ],
        };
      }

      default:
        return null;
    }
  };

  const built = changes
    .map(buildRow)
    .filter((row): row is BuiltRow => row !== null)
    // Array.prototype.sort is stable, so rows of a section keep their order.
    .sort((a, b) => a.section - b.section);

  const groups: StateChangeGroup[] = [];
  const sharedRows: StateChangeRow[] = [];

  built.forEach(({ section, rows }) => {
    if (section > LAST_SHARED_SECTION) {
      groups.push({ key: `group-${groups.length + 1}`, rows });
      return;
    }

    rows.forEach((row) => {
      const previous = sharedRows[sharedRows.length - 1];
      // Changes of one kind are listed under one label.
      if (
        row.layout === StateChangeRowLayout.VALUES &&
        previous?.layout === StateChangeRowLayout.VALUES &&
        previous.label === row.label
      ) {
        previous.values.push(...row.values);
      } else {
        sharedRows.push(row);
      }
    });
  });

  return sharedRows.length > 0
    ? [{ key: "group-0", rows: sharedRows }, ...groups]
    : groups;
};
