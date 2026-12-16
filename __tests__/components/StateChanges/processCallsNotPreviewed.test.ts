import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { processCallsNotPreviewed } from "components/StateChanges/helpers/processCallsNotPreviewed";
import { StateChangeTone } from "components/StateChanges/types";
import { truncateAddress } from "helpers/stellar";
import en from "i18n/locales/en/translations.json";
import { getNumberFormatSettings } from "react-native-localize";
import {
  CallNotPreviewed,
  SimulatedToken,
} from "services/simulateStateChanges/types";

const OWN = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
const SPENDER = StrKey.encodeContract(Buffer.alloc(32, 9));
const USDC = StrKey.encodeContract(Buffer.alloc(32, 1));
const UNKNOWN_TOKEN = StrKey.encodeContract(Buffer.alloc(32, 2));
const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 3));

const tokens = new Map<string, SimulatedToken>([
  [USDC, { token_id: USDC, code: "USDC", decimals: 7 }],
]);

/** Resolves a key against the English strings, like the app does. */
const t = (key: string) => {
  const text = key
    .split(".")
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown>)?.[part],
      en,
    );
  if (typeof text !== "string") throw new Error(`missing string: ${key}`);

  return text;
};

const build = (calls: CallNotPreviewed[]) =>
  processCallsNotPreviewed({
    calls,
    tokens,
    ownAccounts: [{ publicKey: OWN, name: "Account 1" }],
    t,
  });

describe("processCallsNotPreviewed", () => {
  it("lists what a transfer would move", () => {
    const [call] = build([
      {
        auth_entry_index: 0,
        contract_id: USDC,
        function: "transfer",
        path: [],
        effect: {
          type: "TRANSFER",
          token_id: USDC,
          from: OWN,
          to: OTHER,
          amount: "50000000000",
        },
      },
    ]);

    expect(call.title).toBe("transfer");
    expect(call.rows).toEqual([
      { label: "Token", text: "USDC", tone: undefined },
      {
        label: "Amount",
        text: "5,000.00 USDC",
        tone: StateChangeTone.NEGATIVE,
      },
      { label: "From", text: "Account 1", tone: undefined },
      { label: "To", text: truncateAddress(OTHER), tone: undefined },
    ]);
  });

  it("groups the expiry ledger the way the device does", () => {
    const settings = getNumberFormatSettings as jest.Mock;
    const original = settings.getMockImplementation();
    settings.mockImplementation(() => ({
      decimalSeparator: ",",
      groupingSeparator: ".",
    }));

    const [call] = build([
      {
        contract_id: USDC,
        function: "approve",
        path: [0],
        effect: {
          type: "APPROVE",
          token_id: USDC,
          from: OWN,
          spender: SPENDER,
          amount: "10000000",
          expiration_ledger: 6246040,
        },
      },
    ]);
    settings.mockImplementation(original);

    expect(call.rows[call.rows.length - 1]).toMatchObject({
      label: "Expiry ledger",
      text: "6.246.040",
    });
  });

  it("lists what an approve would allow", () => {
    const [call] = build([
      {
        contract_id: USDC,
        function: "approve",
        path: [0],
        effect: {
          type: "APPROVE",
          token_id: USDC,
          from: OWN,
          spender: SPENDER,
          amount: "10000000",
          expiration_ledger: 6246040,
        },
      },
    ]);

    expect(call.rows.map((row) => [row.label, row.text])).toEqual([
      ["Token", "USDC"],
      ["Amount", "1.00 USDC"],
      ["Owner", "Account 1"],
      ["Spender", truncateAddress(SPENDER)],
      ["Expiry ledger", "6,246,040"],
    ]);
  });

  it("shows no amount for a token it has no decimals for", () => {
    const [call] = build([
      {
        contract_id: UNKNOWN_TOKEN,
        function: "transfer",
        path: [],
        effect: {
          type: "TRANSFER",
          token_id: UNKNOWN_TOKEN,
          from: OWN,
          to: OTHER,
          amount: "50000000000",
        },
      },
    ]);

    expect(call.rows.map((row) => [row.label, row.text])).toEqual([
      ["Token", truncateAddress(UNKNOWN_TOKEN)],
      ["From", "Account 1"],
      ["To", truncateAddress(OTHER)],
    ]);
  });

  it("names only the contract of any other call", () => {
    const [call] = build([
      { contract_id: CONTRACT, function: "set_admin", path: [1, 0] },
    ]);

    expect(call).toMatchObject({
      title: "set_admin",
      rows: [{ label: "Contract", text: truncateAddress(CONTRACT) }],
    });
  });

  it("treats an effect it does not know as any other call", () => {
    const [call] = build([
      {
        contract_id: CONTRACT,
        function: "mint",
        path: [],
        effect: { type: "SOMETHING_NEW", token_id: CONTRACT, amount: "1" },
      },
    ]);

    expect(call.rows).toEqual([
      { label: "Contract", text: truncateAddress(CONTRACT) },
    ]);
  });

  it("names a contract creation", () => {
    const [call] = build([{ path: [], effect: { type: "CREATE_CONTRACT" } }]);

    expect(call).toMatchObject({ title: "Contract creation", rows: [] });
  });

  it("gives every call its own key", () => {
    const same = { contract_id: CONTRACT, function: "set_admin", path: [] };
    const keys = build([same, same]).map((call) => call.key);

    expect(new Set(keys).size).toBe(2);
  });
});
