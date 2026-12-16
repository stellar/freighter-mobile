import {
  NotPreviewedCall,
  NotPreviewedCallRow,
  OwnAccount,
  StateChangeTone,
} from "components/StateChanges/types";
import {
  formatNumber,
  formatTokenForDisplay,
  toWholeUnits,
} from "helpers/formatAmount";
import { truncateAddress } from "helpers/stellar";
import {
  CallEffect,
  CallEffectType,
  CallNotPreviewed,
  SimulatedToken,
} from "services/simulateStateChanges/types";

type Translate = (key: string, options?: Record<string, string>) => string;

export interface ProcessCallsNotPreviewedParams {
  calls: CallNotPreviewed[];
  tokens: Map<string, SimulatedToken>;
  /** The wallet's accounts, shown by name instead of by address. */
  ownAccounts: OwnAccount[];
  t: Translate;
}

// An effect's type is a plain string, so a new one is not an error.
const EFFECT: Record<keyof typeof CallEffectType, string> = CallEffectType;
const TOKEN_EFFECTS = new Set([EFFECT.TRANSFER, EFFECT.APPROVE, EFFECT.BURN]);

/**
 * Turns the calls the simulation did not use into the boxes the "Not
 * previewed" sheet shows. A standard token call lists what it would move or
 * allow. Any other call names only its contract.
 */
export const processCallsNotPreviewed = ({
  calls,
  tokens,
  ownAccounts,
  t,
}: ProcessCallsNotPreviewedParams): NotPreviewedCall[] => {
  const accountNames = new Map(
    ownAccounts.map((account) => [account.publicKey, account.name]),
  );
  const address = (value: string) =>
    accountNames.get(value) ?? truncateAddress(value);

  const tokenRows = (effect: CallEffect, tokenId: string) => {
    const rows: NotPreviewedCallRow[] = [];
    const add = (label: string, text?: string, tone?: StateChangeTone) => {
      if (text) rows.push({ label: t(label), text, tone });
    };

    const token = tokens.get(tokenId);
    const code = token && (token.code || token.symbol || token.name);
    add("stateChanges.notPreviewed.token", code || truncateAddress(tokenId));

    // An amount is never shown without the token's decimals.
    if (token && effect.amount) {
      add(
        "stateChanges.notPreviewed.amount",
        formatTokenForDisplay(
          toWholeUnits(effect.amount, token.decimals),
          code || "",
        ).trim(),
        StateChangeTone.NEGATIVE,
      );
    }

    const isApprove = effect.type === EFFECT.APPROVE;
    add(
      isApprove
        ? "stateChanges.notPreviewed.owner"
        : "stateChanges.notPreviewed.from",
      effect.from && address(effect.from),
    );
    add("stateChanges.notPreviewed.to", effect.to && address(effect.to));
    add("stateChanges.spender", effect.spender && address(effect.spender));
    if (isApprove && effect.expiration_ledger !== undefined) {
      add(
        "stateChanges.notPreviewed.expiryLedger",
        formatNumber(effect.expiration_ledger),
      );
    }

    return rows;
  };

  return calls.map((call, index) => {
    const { effect } = call;
    const key = `${call.auth_entry_index ?? ""}-${call.path.join(".")}-${index}`;

    if (effect?.type === EFFECT.CREATE_CONTRACT) {
      return {
        key,
        title: t("stateChanges.notPreviewed.contractCreation"),
        rows: [],
      };
    }

    const title = call.function || t("stateChanges.notPreviewed.unknownCall");
    const tokenId = effect?.token_id || call.contract_id;

    if (effect && tokenId && TOKEN_EFFECTS.has(effect.type)) {
      return { key, title, rows: tokenRows(effect, tokenId) };
    }

    return {
      key,
      title,
      rows: call.contract_id
        ? [
            {
              label: t("stateChanges.notPreviewed.contract"),
              text: truncateAddress(call.contract_id),
            },
          ]
        : [],
    };
  });
};
