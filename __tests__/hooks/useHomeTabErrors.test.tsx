import { act, renderHook } from "@testing-library/react-native";
import { setLoadedPositions } from "__tests__/support/positionsStore";
import { NETWORKS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { balancesKeyFor, useBalancesStore } from "ducks/balances";
import { collectiblesKeyFor, useCollectiblesStore } from "ducks/collectibles";
import { TabType } from "ducks/homeTabs";
import { usePositionsStore } from "ducks/positions";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import {
  HomeTabErrors,
  resetReportedHomeTabErrors,
  useHomeTabErrors,
  useTrackHomeTabErrorShown,
} from "hooks/useHomeTabErrors";
import { trackHomeTabErrorShown } from "services/analytics/home";

jest.mock("services/analytics/home", () => ({
  trackHomeTabErrorShown: jest.fn(),
}));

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
    rerender({});

    expect(result.current).toBe(first);
  });
});

describe("useTrackHomeTabErrorShown", () => {
  const track = trackHomeTabErrorShown as jest.Mock;
  const none: HomeTabErrors = {
    tokens: false,
    positions: false,
    collectibles: false,
  };
  type Props = {
    activeTab: TabType;
    errors: HomeTabErrors;
    accountKey: string;
  };
  const render = (props: Props) =>
    renderHook((p: Props) => useTrackHomeTabErrorShown(p), {
      initialProps: props,
    });

  beforeEach(() => {
    track.mockClear();
    resetReportedHomeTabErrors();
  });

  it("reports the active tab's error once", () => {
    render({
      activeTab: TabType.TOKENS,
      errors: { ...none, tokens: true },
      accountKey: "a",
    });

    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("tokens");
  });

  it("stays at one through rerenders, a poll and a retry with the error held", () => {
    const { rerender } = render({
      activeTab: TabType.TOKENS,
      errors: { ...none, tokens: true },
      accountKey: "a",
    });

    for (let i = 0; i < 10; i += 1) {
      rerender({
        activeTab: TabType.TOKENS,
        errors: { ...none, tokens: true },
        accountKey: "a",
      });
    }

    expect(track).toHaveBeenCalledTimes(1);
  });

  it("does not report again when the user switches tabs and back", () => {
    const errors = { ...none, tokens: true };
    const { rerender } = render({
      activeTab: TabType.TOKENS,
      errors,
      accountKey: "a",
    });

    rerender({ activeTab: TabType.COLLECTIBLES, errors, accountKey: "a" });
    rerender({ activeTab: TabType.TOKENS, errors, accountKey: "a" });

    expect(track).toHaveBeenCalledTimes(1);
  });

  it("reports an error on a hidden tab only once its tab is shown", () => {
    const errors = { ...none, collectibles: true };
    const { rerender } = render({
      activeTab: TabType.TOKENS,
      errors,
      accountKey: "a",
    });
    expect(track).not.toHaveBeenCalled();

    rerender({ activeTab: TabType.COLLECTIBLES, errors, accountKey: "a" });

    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("collectibles");
  });

  it("reports a new occurrence once the error cleared and came back", () => {
    const { rerender } = render({
      activeTab: TabType.TOKENS,
      errors: { ...none, tokens: true },
      accountKey: "a",
    });

    rerender({ activeTab: TabType.TOKENS, errors: none, accountKey: "a" });
    rerender({
      activeTab: TabType.TOKENS,
      errors: { ...none, tokens: true },
      accountKey: "a",
    });

    expect(track).toHaveBeenCalledTimes(2);
  });

  it("reports the new account's error after an account switch", () => {
    const errors = { ...none, tokens: true };
    const { rerender } = render({
      activeTab: TabType.TOKENS,
      errors,
      accountKey: "a",
    });

    rerender({ activeTab: TabType.TOKENS, errors, accountKey: "b" });

    expect(track).toHaveBeenCalledTimes(2);
  });

  it("reports Positions the same way", () => {
    const { rerender } = render({
      activeTab: TabType.POSITIONS,
      errors: { ...none, positions: true },
      accountKey: "a",
    });
    rerender({
      activeTab: TabType.POSITIONS,
      errors: { ...none, positions: true },
      accountKey: "a",
    });

    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("positions");
  });

  it("does not report again when Home unmounts and remounts with the error still held", () => {
    const props = {
      activeTab: TabType.TOKENS,
      errors: { ...none, tokens: true },
      accountKey: "a",
    };
    const first = render(props);
    first.unmount();

    render(props);

    expect(track).toHaveBeenCalledTimes(1);
  });
});
