import { StrKey } from "@stellar/stellar-sdk";
import { renderHook } from "@testing-library/react-hooks";
import BigNumber from "bignumber.js";
import {
  StateChangeRowLayout,
  TokenLegitimacy,
} from "components/StateChanges/types";
import { NETWORKS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { usePricesStore } from "ducks/prices";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { useSimulatedStateChanges } from "hooks/useSimulatedStateChanges";
import { useStateChangeGroups } from "hooks/useStateChangeGroups";
import { useTokenLegitimacy } from "hooks/useTokenLegitimacy";
import { StateChangesViewState } from "services/simulateStateChanges/types";

jest.mock("hooks/useSimulatedStateChanges", () => ({
  useSimulatedStateChanges: jest.fn(),
}));
jest.mock("hooks/useTokenLegitimacy", () => ({
  useTokenLegitimacy: jest.fn(),
}));
jest.mock("hooks/useAppTranslation", () => ({
  __esModule: true,
  default: () => ({ t: (key: string) => key }),
}));

const mockSimulated = useSimulatedStateChanges as jest.Mock;
const mockLegitimacy = useTokenLegitimacy as jest.Mock;

const ACCOUNT = "GDVEU3DD4KOFECV66VIHWEZOYX4ZKR3WV27L464SIIPOU2IUI3JCZA57";
const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC = StrKey.encodeContract(Buffer.alloc(32, 1));

const token = { token_id: USDC, code: "USDC", issuer: ISSUER, decimals: 7 };
const simulated = {
  state: StateChangesViewState.CHANGES,
  isLoading: false,
  changes: [
    {
      variant: "BalanceChange",
      type: "BALANCE",
      reason: "DEBIT",
      account_address: ACCOUNT,
      operation_index: 0,
      token_id: USDC,
      amount: "100000000",
    },
    {
      variant: "SignerAddedChange",
      type: "SIGNER",
      reason: "ADD",
      account_address: ACCOUNT,
      operation_index: 0,
      signer_address: ISSUER,
      new_weight: 1,
    },
  ],
  tokens: new Map([[USDC, token]]),
  callsCompared: true,
  callsNotPreviewed: [],
};

const params = {
  transactionXdr: "AAAA",
  accountAddress: ACCOUNT,
  network: NETWORKS.PUBLIC,
};

describe("useStateChangeGroups", () => {
  const fetchPricesForTokenIds = jest.fn(() => Promise.resolve(true));

  beforeEach(() => {
    jest.clearAllMocks();
    mockSimulated.mockReturnValue(simulated);
    mockLegitimacy.mockReturnValue({ legitimacy: new Map(), isLoading: false });
    useRemoteConfigStore.setState({ sign_state_changes_enabled: true });
    useAuthenticationStore.setState({
      allAccounts: [{ id: "1", name: "Account 3", publicKey: ISSUER }],
    });
    usePricesStore.setState({ pricesByNetwork: {}, fetchPricesForTokenIds });
  });

  it("simulates nothing while the feature is off", () => {
    useRemoteConfigStore.setState({ sign_state_changes_enabled: false });

    const { result } = renderHook(() => useStateChangeGroups(params));

    expect(result.current.isEnabled).toBe(false);
    expect(mockSimulated).toHaveBeenCalledWith({
      transactionXdr: undefined,
      authEntryXdr: undefined,
      accountAddress: ACCOUNT,
      network: NETWORKS.PUBLIC,
    });
  });

  it("returns the groups, with own accounts by name", () => {
    const { result } = renderHook(() => useStateChangeGroups(params));

    expect(mockSimulated).toHaveBeenCalledWith({
      transactionXdr: "AAAA",
      authEntryXdr: undefined,
      accountAddress: ACCOUNT,
      network: NETWORKS.PUBLIC,
    });
    expect(result.current).toMatchObject({
      isEnabled: true,
      state: StateChangesViewState.CHANGES,
      isLoading: false,
    });
    expect(result.current.groups).toMatchObject([
      {
        rows: [
          {
            layout: StateChangeRowLayout.VALUES,
            label: "stateChanges.signerAdded",
            values: [{ text: "Account 3", ownAccountAddress: ISSUER }],
          },
          {
            label: "stateChanges.youSend",
            values: [{ text: "-10.00 USDC", secondary: undefined }],
          },
        ],
      },
    ]);
  });

  it("asks for the prices of the tokens in the changes", () => {
    renderHook(() => useStateChangeGroups(params));

    expect(fetchPricesForTokenIds).toHaveBeenCalledWith({
      tokens: [`USDC:${ISSUER}`],
      network: NETWORKS.PUBLIC,
    });
  });

  it("adds a fiat value when the app has a price", () => {
    usePricesStore.setState({
      pricesByNetwork: {
        [NETWORKS.PUBLIC]: {
          [`USDC:${ISSUER}`]: { currentPrice: new BigNumber("1.5") },
        },
      },
    } as never);

    const { result } = renderHook(() => useStateChangeGroups(params));

    expect(result.current.groups[0].rows[1]).toMatchObject({
      values: [{ text: "-10.00 USDC", secondary: "$15.00" }],
    });
  });

  it("puts the mark of a token on its rows", () => {
    mockLegitimacy.mockReturnValue({
      legitimacy: new Map([[USDC, TokenLegitimacy.VERIFIED]]),
      isLoading: false,
    });

    const { result } = renderHook(() => useStateChangeGroups(params));

    expect(mockLegitimacy).toHaveBeenCalledWith([token], NETWORKS.PUBLIC);
    expect(result.current.groups[0].rows[1]).toMatchObject({
      values: [{ text: "-10.00 USDC", legitimacy: TokenLegitimacy.VERIFIED }],
    });
  });

  it("keeps loading until the marks are known", () => {
    mockLegitimacy.mockReturnValue({ legitimacy: new Map(), isLoading: true });

    const { result } = renderHook(() => useStateChangeGroups(params));

    expect(result.current).toMatchObject({
      state: StateChangesViewState.LOADING,
      isLoading: true,
      groups: [],
    });
  });

  it("returns the calls that were not previewed", () => {
    mockSimulated.mockReturnValue({
      ...simulated,
      callsNotPreviewed: [
        { contract_id: USDC, function: "set_admin", path: [] },
      ],
    });

    const { result } = renderHook(() => useStateChangeGroups(params));

    expect(result.current.callsNotPreviewed).toMatchObject([
      {
        title: "set_admin",
        rows: [{ label: "stateChanges.notPreviewed.contract" }],
      },
    ]);
  });

  it("uses another network's prices for nothing", () => {
    usePricesStore.setState({
      pricesByNetwork: {
        [NETWORKS.TESTNET]: {
          [`USDC:${ISSUER}`]: { currentPrice: new BigNumber("1.5") },
        },
      },
    } as never);

    const { result } = renderHook(() => useStateChangeGroups(params));

    expect(result.current.groups[0].rows[1]).toMatchObject({
      values: [{ secondary: undefined }],
    });
  });
});
