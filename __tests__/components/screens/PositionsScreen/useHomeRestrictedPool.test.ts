import { act, renderHook } from "@testing-library/react-native";
import {
  NATIVE_SAC,
  POOL_ID,
  USDC_SAC,
  catalogPool,
  liquidityRead,
  poolPosition,
  supplyRow,
} from "__tests__/support/positionFixtures";
import {
  setLoadedPositions,
  setPoolsCatalog,
} from "__tests__/support/positionsStore";
import { readWithdrawAvailable } from "components/screens/PositionsScreen/helpers/withdrawLiquidity";
import { useHomeRestrictedPool } from "components/screens/PositionsScreen/hooks/useHomeRestrictedPool";
import { NETWORKS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { usePositionsStore } from "ducks/positions";
import { useRemoteConfigStore } from "ducks/remoteConfig";

jest.mock("hooks/useGetActiveAccount", () => ({
  __esModule: true,
  default: () => ({ account: { publicKey: "GACCOUNT" } }),
}));
jest.mock(
  "components/screens/PositionsScreen/helpers/withdrawLiquidity",
  () => ({
    ...jest.requireActual(
      "components/screens/PositionsScreen/helpers/withdrawLiquidity",
    ),
    readWithdrawAvailable: jest.fn(),
  }),
);

const mockRead = readWithdrawAvailable as jest.Mock;

/** 500.1223 USDC and 100 XLM supplied. */
const twoTokens = () =>
  setLoadedPositions([
    poolPosition({
      supply: [
        supplyRow(),
        supplyRow({
          assetId: NATIVE_SAC,
          symbol: "XLM",
          name: null,
          decimals: 7,
          totalTokens: "1000000000",
        }),
      ],
    }),
  ]);

const setup = () =>
  renderHook(() =>
    useHomeRestrictedPool({ publicKey: "GACCOUNT", network: NETWORKS.PUBLIC }),
  );

const flush = () => act(async () => {});

describe("useHomeRestrictedPool", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usePositionsStore.getState().reset();
    useAuthenticationStore.setState({ network: NETWORKS.PUBLIC });
    useRemoteConfigStore.setState({
      isInitialized: true,
      positions_enabled: true,
      earn_deposit: true,
      earn_withdraw: true,
    });
    twoTokens();
    setPoolsCatalog([catalogPool({ status: "FROZEN" })]);
    // Everything can be withdrawn, unless a test says otherwise.
    mockRead.mockImplementation(({ assetId }) =>
      Promise.resolve(
        liquidityRead(
          assetId === USDC_SAC ? BigInt("5001223000") : BigInt("1000000000"),
        ),
      ),
    );
  });

  it("reads nothing while Earn's pool isn't frozen", async () => {
    setPoolsCatalog([catalogPool({ status: "ACTIVE" })]);

    const { result } = setup();
    await flush();

    expect(mockRead).not.toHaveBeenCalled();
    expect(result.current.restrictedPoolId).toBeNull();
  });

  it("reads each token once in a frozen pool, and isn't restricted when they all withdraw in full", async () => {
    const { result } = setup();
    await flush();

    expect(mockRead).toHaveBeenCalledTimes(2);
    expect(mockRead).toHaveBeenCalledWith(
      expect.objectContaining({
        poolId: POOL_ID,
        assetId: USDC_SAC,
        publicKey: "GACCOUNT",
      }),
    );
    expect(result.current.restrictedPoolId).toBeNull();
  });

  it("names the pool when a token can be withdrawn only in part", async () => {
    mockRead.mockImplementation(({ assetId }) =>
      Promise.resolve(
        liquidityRead(
          assetId === USDC_SAC ? BigInt("2800000000") : BigInt("1000000000"),
        ),
      ),
    );

    const { result } = setup();
    await flush();

    expect(result.current.restrictedPoolId).toBe(POOL_ID);
  });

  it("names the pool when a token can't be withdrawn at all", async () => {
    mockRead.mockImplementation(({ assetId }) =>
      Promise.resolve(
        liquidityRead(assetId === USDC_SAC ? BigInt(0) : BigInt("1000000000")),
      ),
    );

    const { result } = setup();
    await flush();

    expect(result.current.restrictedPoolId).toBe(POOL_ID);
  });

  it("stays unrestricted while the liquidity can't be read", async () => {
    mockRead.mockResolvedValue(null);

    const { result } = setup();
    await flush();

    expect(result.current.restrictedPoolId).toBeNull();
  });

  it("reads again on refresh", async () => {
    const { result } = setup();
    await flush();
    mockRead.mockClear();

    await act(async () => {
      await result.current.refresh();
    });

    expect(mockRead).toHaveBeenCalledTimes(2);
  });

  it("reads nothing while earn_withdraw is off", async () => {
    useRemoteConfigStore.setState({ earn_withdraw: false });

    const { result } = setup();
    await flush();

    expect(mockRead).not.toHaveBeenCalled();
    expect(result.current.restrictedPoolId).toBeNull();
  });

  // Restricted shows only where Deposit is offered: the frozen notice has
  // always explained a disabled Deposit, so Home keeps its Frozen badge
  // otherwise.
  it("reads nothing, and names no pool, while deposits are off", async () => {
    useRemoteConfigStore.setState({ earn_deposit: false });
    mockRead.mockResolvedValue(liquidityRead(BigInt("2800000000")));

    const { result } = setup();
    await flush();

    expect(mockRead).not.toHaveBeenCalled();
    expect(result.current.restrictedPoolId).toBeNull();
  });
});
