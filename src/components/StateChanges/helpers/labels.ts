import { OwnAccount } from "components/StateChanges/types";
import { truncateAddress } from "helpers/stellar";
import { SimulatedToken } from "services/simulateStateChanges/types";

/** What a token is called: its code, or the symbol or name of one without. */
export const getTokenDisplayCode = (token?: SimulatedToken): string =>
  token?.code || token?.symbol || token?.name || "";

/**
 * Labels an address: one of the user's own accounts by its name, any other by
 * its short form.
 */
export const makeAddressLabel = (ownAccounts: OwnAccount[]) => {
  const names = new Map(
    ownAccounts.map((account) => [account.publicKey, account.name]),
  );

  return (address: string): { text: string; isOwnAccount: boolean } => {
    const name = names.get(address);

    return {
      text: name ?? truncateAddress(address),
      isOwnAccount: name !== undefined,
    };
  };
};
