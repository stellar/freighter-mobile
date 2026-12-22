import { Asset, Networks, StrKey } from "@stellar/stellar-sdk";
import { act, renderHook } from "@testing-library/react-hooks";
import { TokenLegitimacy } from "components/StateChanges/types";
import { NETWORKS } from "config/constants";
import { useBlockaidTokenScansStore } from "ducks/blockaidTokenScans";
import { useVerifiedTokensStore } from "ducks/verifiedTokens";
import { getNativeContractDetails } from "helpers/soroban";
import {
  TOKEN_LEGITIMACY_TIMEOUT_MS,
  useTokenLegitimacy,
} from "hooks/useTokenLegitimacy";

const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC = new Asset("USDC", ISSUER).contractId(Networks.PUBLIC);
const FAKE = StrKey.encodeContract(Buffer.alloc(32, 7));
const SCAM = StrKey.encodeContract(Buffer.alloc(32, 8));

const usdc = { token_id: USDC, code: "USDC", issuer: ISSUER, decimals: 7 };
const fake = { token_id: FAKE, symbol: "USDC", decimals: 7 };
const scam = { token_id: SCAM, symbol: "FREE", decimals: 7 };
const xlm = {
  token_id: getNativeContractDetails(NETWORKS.PUBLIC).contract,
  code: "XLM",
  decimals: 7,
};

const scanBulkWithCache = jest.fn();
const getVerifiedTokens = jest.fn();

const flush = () => act(() => Promise.resolve());

describe("useTokenLegitimacy", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    scanBulkWithCache.mockResolvedValue({
      results: {
        [`USDC-${ISSUER}`]: { result_type: "Benign" },
        [`USDC-${FAKE}`]: { result_type: "Benign" },
        [`FREE-${SCAM}`]: { result_type: "Malicious" },
      },
    });
    getVerifiedTokens.mockResolvedValue([{ code: "USDC", issuer: ISSUER }]);
    useBlockaidTokenScansStore.setState({ scanBulkWithCache } as never);
    useVerifiedTokensStore.setState({ getVerifiedTokens } as never);
  });

  it("marks the listed token, warns on the flagged one, leaves the rest", async () => {
    const tokens = [xlm, usdc, fake, scam];
    const { result } = renderHook(() =>
      useTokenLegitimacy(tokens, NETWORKS.PUBLIC),
    );

    expect(result.current.isLoading).toBe(true);
    await flush();

    expect(result.current.isLoading).toBe(false);
    expect([...result.current.legitimacy]).toEqual([
      [USDC, TokenLegitimacy.VERIFIED],
      [SCAM, TokenLegitimacy.MALICIOUS],
    ]);
    expect(scanBulkWithCache).toHaveBeenCalledWith(
      expect.objectContaining({
        addressList: [`USDC-${ISSUER}`, `USDC-${FAKE}`, `FREE-${SCAM}`],
        network: NETWORKS.PUBLIC,
      }),
    );
  });

  it("checks nothing off mainnet", () => {
    const tokens = [usdc];
    const { result } = renderHook(() =>
      useTokenLegitimacy(tokens, NETWORKS.TESTNET),
    );

    expect(result.current).toEqual({ legitimacy: new Map(), isLoading: false });
    expect(scanBulkWithCache).not.toHaveBeenCalled();
  });

  it("checks nothing when only the native token is involved", () => {
    const tokens = [xlm];
    const { result } = renderHook(() =>
      useTokenLegitimacy(tokens, NETWORKS.PUBLIC),
    );

    expect(result.current.isLoading).toBe(false);
    expect(scanBulkWithCache).not.toHaveBeenCalled();
  });

  it("gives no positive mark without a scan result", async () => {
    scanBulkWithCache.mockResolvedValue({ results: {} });
    const tokens = [usdc];
    const { result } = renderHook(() =>
      useTokenLegitimacy(tokens, NETWORKS.PUBLIC),
    );
    await flush();

    expect(result.current).toEqual({ legitimacy: new Map(), isLoading: false });
  });

  it("still warns when the verified lists cannot be loaded", async () => {
    getVerifiedTokens.mockRejectedValue(new Error("offline"));
    const tokens = [usdc, scam];
    const { result } = renderHook(() =>
      useTokenLegitimacy(tokens, NETWORKS.PUBLIC),
    );
    await flush();

    expect([...result.current.legitimacy]).toEqual([
      [SCAM, TokenLegitimacy.MALICIOUS],
    ]);
  });

  it("settles without marks when the scan fails", async () => {
    scanBulkWithCache.mockRejectedValue(new Error("storage"));
    const tokens = [usdc];
    const { result } = renderHook(() =>
      useTokenLegitimacy(tokens, NETWORKS.PUBLIC),
    );
    await flush();

    expect(result.current).toEqual({ legitimacy: new Map(), isLoading: false });
  });

  it("stops waiting after the timeout", () => {
    jest.useFakeTimers();
    scanBulkWithCache.mockReturnValue(new Promise(() => {}));
    const tokens = [usdc];
    const { result } = renderHook(() =>
      useTokenLegitimacy(tokens, NETWORKS.PUBLIC),
    );

    expect(result.current.isLoading).toBe(true);
    act(() => {
      jest.advanceTimersByTime(TOKEN_LEGITIMACY_TIMEOUT_MS);
    });

    expect(result.current).toEqual({ legitimacy: new Map(), isLoading: false });
    jest.useRealTimers();
  });
});
