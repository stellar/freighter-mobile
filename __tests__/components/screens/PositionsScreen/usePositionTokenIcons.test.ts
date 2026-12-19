import { act, renderHook } from "@testing-library/react-native";
import {
  FOO_CONTRACT,
  NATIVE_SAC,
  OTHER_POOL_ID,
  USDC_ISSUER,
  poolPosition,
  supplyRow,
} from "__tests__/support/positionFixtures";
import { setLoadedPositions } from "__tests__/support/positionsStore";
import { usePositionTokenIcons } from "components/screens/PositionsScreen/hooks/usePositionTokenIcons";
import { NETWORKS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { usePositionsStore } from "ducks/positions";
import { useTokenIconsStore } from "ducks/tokenIcons";

jest.mock("hooks/useGetActiveAccount", () => ({
  __esModule: true,
  default: () => ({ account: { publicKey: "GACCOUNT" } }),
}));

const mockFetchIconUrl = jest.fn();

const nativeRow = supplyRow({
  assetId: NATIVE_SAC,
  symbol: "XLM",
  name: null,
});
/** A Soroban-only token: its own contract stands in as issuer. */
const contractRow = supplyRow({
  assetId: FOO_CONTRACT,
  symbol: "FOO",
  name: "Foo Token",
});

const setup = () => renderHook(() => usePositionTokenIcons(NETWORKS.PUBLIC));

describe("usePositionTokenIcons", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usePositionsStore.getState().reset();
    useAuthenticationStore.setState({ network: NETWORKS.PUBLIC });
    useBalancesStore.setState({ balances: {} });
    mockFetchIconUrl.mockResolvedValue({
      imageUrl: "",
      network: NETWORKS.PUBLIC,
    });
    useTokenIconsStore.setState({ fetchIconUrl: mockFetchIconUrl });
  });

  it("looks up a supplied classic token the account doesn't hold", () => {
    setLoadedPositions([poolPosition({ supply: [supplyRow()] })]);

    setup();

    expect(mockFetchIconUrl).toHaveBeenCalledTimes(1);
    expect(mockFetchIconUrl).toHaveBeenCalledWith({
      token: { code: "USDC", issuer: { key: USDC_ISSUER } },
      network: NETWORKS.PUBLIC,
    });
  });

  it("looks a token up once when several pools hold it", () => {
    setLoadedPositions([
      poolPosition({ supply: [supplyRow()] }),
      poolPosition({ poolId: OTHER_POOL_ID, supply: [supplyRow()] }),
    ]);

    setup();

    expect(mockFetchIconUrl).toHaveBeenCalledTimes(1);
  });

  it("skips native XLM and Soroban-only tokens", () => {
    setLoadedPositions([poolPosition({ supply: [nativeRow, contractRow] })]);

    setup();

    expect(mockFetchIconUrl).not.toHaveBeenCalled();
  });

  it("leaves a held token to the balances' own lookup", () => {
    useBalancesStore.setState({
      balances: {
        [`USDC:${USDC_ISSUER}`]: {
          token: { code: "USDC", issuer: { key: USDC_ISSUER } },
        },
      } as never,
    });
    setLoadedPositions([poolPosition({ supply: [supplyRow()] })]);

    setup();

    expect(mockFetchIconUrl).not.toHaveBeenCalled();
  });

  it("looks a token up once its trustline is removed", () => {
    useBalancesStore.setState({
      balances: {
        [`USDC:${USDC_ISSUER}`]: {
          token: { code: "USDC", issuer: { key: USDC_ISSUER } },
        },
      } as never,
    });
    setLoadedPositions([poolPosition({ supply: [supplyRow()] })]);
    setup();
    expect(mockFetchIconUrl).not.toHaveBeenCalled();

    act(() => {
      useBalancesStore.setState({ balances: {} });
    });

    expect(mockFetchIconUrl).toHaveBeenCalledWith({
      token: { code: "USDC", issuer: { key: USDC_ISSUER } },
      network: NETWORKS.PUBLIC,
    });
  });
});
