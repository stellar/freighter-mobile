import { act, renderHook } from "@testing-library/react-hooks";
import { setLoadedPositions } from "__tests__/support/positionsStore";
import { NETWORKS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { balancesKeyFor, useBalancesStore } from "ducks/balances";
import { collectiblesKeyFor, useCollectiblesStore } from "ducks/collectibles";
import { usePositionsStore } from "ducks/positions";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { useHomeTabErrors } from "hooks/useHomeTabErrors";

const PK = "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM";
const OTHER_PK = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

jest.mock("hooks/useGetActiveAccount", () => ({
  __esModule: true,
  default: () => ({
    account: {
      publicKey: "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM",
    },
  }),
}));

const failPositions = () =>
  act(() => {
    setLoadedPositions([], {
      publicKey: PK,
      network: NETWORKS.PUBLIC,
      hasLoaded: false,
    });
    usePositionsStore.setState({ error: "Network Error" });
  });

describe("useHomeTabErrors", () => {
  beforeEach(() => {
    useAuthenticationStore.setState({ network: NETWORKS.PUBLIC });
    useBalancesStore.setState({ error: null, errorKey: null, loadedKey: null });
    useCollectiblesStore.setState({
      error: null,
      fetchedKey: null,
      hasLoaded: false,
    });
    usePositionsStore.getState().reset();
    useRemoteConfigStore.setState({
      isInitialized: true,
      positions_enabled: true,
    });
  });

  it("reports nothing when every tab loads", () => {
    const { result } = renderHook(() => useHomeTabErrors());

    expect(result.current).toEqual({
      tokens: false,
      positions: false,
      collectibles: false,
    });
  });

  it("reports tokens when the balances read failed for this account and network", () => {
    useBalancesStore.setState({
      error: "boom",
      errorKey: balancesKeyFor(PK, NETWORKS.PUBLIC),
    });

    const { result } = renderHook(() => useHomeTabErrors());

    expect(result.current).toEqual({
      tokens: true,
      positions: false,
      collectibles: false,
    });
  });

  it("ignores another account's balances error", () => {
    useBalancesStore.setState({
      error: "boom",
      errorKey: balancesKeyFor(OTHER_PK, NETWORKS.PUBLIC),
    });

    const { result } = renderHook(() => useHomeTabErrors());

    expect(result.current.tokens).toBe(false);
  });

  it("ignores the same account's balances error on another network", () => {
    useBalancesStore.setState({
      error: "boom",
      errorKey: balancesKeyFor(PK, NETWORKS.TESTNET),
    });

    const { result } = renderHook(() => useHomeTabErrors());

    expect(result.current.tokens).toBe(false);
  });

  it("reports collectibles when the read failed for this account and network", () => {
    useCollectiblesStore.setState({
      error: "boom",
      fetchedKey: collectiblesKeyFor(PK, NETWORKS.PUBLIC),
    });

    const { result } = renderHook(() => useHomeTabErrors());

    expect(result.current.collectibles).toBe(true);
  });

  it("ignores another account's collectibles error", () => {
    useCollectiblesStore.setState({
      error: "boom",
      fetchedKey: collectiblesKeyFor(OTHER_PK, NETWORKS.PUBLIC),
    });

    const { result } = renderHook(() => useHomeTabErrors());

    expect(result.current.collectibles).toBe(false);
  });

  it("reports positions when they are offered and the read failed", () => {
    failPositions();

    const { result } = renderHook(() => useHomeTabErrors());

    expect(result.current.positions).toBe(true);
  });

  it("never reports positions when they are not offered", () => {
    failPositions();
    act(() => {
      useRemoteConfigStore.setState({ positions_enabled: false });
    });

    const { result } = renderHook(() => useHomeTabErrors());

    expect(result.current.positions).toBe(false);
  });

  it("keeps the same object while the three booleans hold", () => {
    const { result, rerender } = renderHook(() => useHomeTabErrors());
    const first = result.current;

    act(() => {
      useBalancesStore.setState({ isLoading: true });
    });
    rerender();

    expect(result.current).toBe(first);
  });
});
