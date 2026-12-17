import { renderHook } from "@testing-library/react-hooks";
import { NETWORKS } from "config/constants";
import { useWarmUpAccountsFiatTotals } from "hooks/useWarmUpAccountsFiatTotals";

const PK_1 = "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM";
const PK_2 = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

const mockFetchAccountsFiatTotals = jest.fn();
let mockNetwork = NETWORKS.PUBLIC;
let mockIsLoadingBalances = false;
let mockIsLoadingCollectibles = false;

jest.mock("ducks/auth", () => ({
  useAuthenticationStore: (selector: (state: unknown) => unknown) =>
    selector({
      network: mockNetwork,
      allAccounts: [{ publicKey: PK_1 }, { publicKey: PK_2 }],
    }),
}));

jest.mock("ducks/balances", () => ({
  useBalancesStore: (selector: (state: unknown) => unknown) =>
    selector({ isLoading: mockIsLoadingBalances }),
}));

jest.mock("ducks/collectibles", () => ({
  useCollectiblesStore: (selector: (state: unknown) => unknown) =>
    selector({ isLoading: mockIsLoadingCollectibles }),
}));

jest.mock("ducks/accountsFiatTotals", () => ({
  useAccountsFiatTotalsStore: (selector: (state: unknown) => unknown) =>
    selector({ fetchAccountsFiatTotals: mockFetchAccountsFiatTotals }),
}));

jest.mock("hooks/useGetActiveAccount", () => ({
  __esModule: true,
  default: () => ({ account: { publicKey: PK_1 } }),
}));

describe("useWarmUpAccountsFiatTotals", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNetwork = NETWORKS.PUBLIC;
    mockIsLoadingBalances = false;
    mockIsLoadingCollectibles = false;
  });

  // The warm-up waits for one balances cycle on the network to start and end.
  const renderWarmedUp = () => {
    mockIsLoadingBalances = true;
    const hook = renderHook(() => useWarmUpAccountsFiatTotals());
    mockIsLoadingBalances = false;
    hook.rerender();
    return hook;
  };

  it("warms up one time after the first balances cycle, without the active account", () => {
    const { rerender } = renderWarmedUp();

    expect(mockFetchAccountsFiatTotals).toHaveBeenCalledTimes(1);
    expect(mockFetchAccountsFiatTotals).toHaveBeenCalledWith({
      publicKeys: [PK_1, PK_2],
      network: NETWORKS.PUBLIC,
      excludePublicKey: PK_1,
    });

    // A later balances poll on the same network does not warm up again.
    mockIsLoadingBalances = true;
    rerender();
    mockIsLoadingBalances = false;
    rerender();
    expect(mockFetchAccountsFiatTotals).toHaveBeenCalledTimes(1);
  });

  it("does not warm up before a balances cycle starts", () => {
    renderHook(() => useWarmUpAccountsFiatTotals());
    expect(mockFetchAccountsFiatTotals).not.toHaveBeenCalled();
  });

  it("waits until collectibles finish loading", () => {
    mockIsLoadingCollectibles = true;
    const { rerender } = renderWarmedUp();
    expect(mockFetchAccountsFiatTotals).not.toHaveBeenCalled();

    mockIsLoadingCollectibles = false;
    rerender();
    expect(mockFetchAccountsFiatTotals).toHaveBeenCalledTimes(1);
  });

  it("warms up again after a balances cycle on a new network", () => {
    const { rerender } = renderWarmedUp();

    mockNetwork = NETWORKS.TESTNET;
    rerender();
    // No balances cycle on testnet yet.
    expect(mockFetchAccountsFiatTotals).toHaveBeenCalledTimes(1);

    mockIsLoadingBalances = true;
    rerender();
    mockIsLoadingBalances = false;
    rerender();
    expect(mockFetchAccountsFiatTotals).toHaveBeenCalledTimes(2);
    expect(mockFetchAccountsFiatTotals).toHaveBeenLastCalledWith(
      expect.objectContaining({ network: NETWORKS.TESTNET }),
    );
  });
});
