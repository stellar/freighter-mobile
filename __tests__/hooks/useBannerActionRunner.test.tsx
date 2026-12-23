import { useNavigation } from "@react-navigation/native";
import { renderHook } from "@testing-library/react-native";
import BigNumber from "bignumber.js";
import { NETWORKS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { useTransactionSettingsStore } from "ducks/transactionSettings";
import { BannerAction } from "helpers/promoBanner";
import { useBannerActionRunner } from "hooks/useBannerActionRunner";

const mockOpenInAppBrowser = jest.fn(() => Promise.resolve());
jest.mock("hooks/useInAppBrowser", () => ({
  useInAppBrowser: () => ({ open: mockOpenInAppBrowser }),
}));

const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const CONTRACT = "CA6PUJLBYKZKUEKLZJMKBZLEKP2OTHANDEOWSFF44FTSYLKQPIICCJBE";
const ACCOUNT = "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA";
const ATTRIBUTION = { bannerId: "ethena", ctaId: "swap_usde" };

const mockUseNavigation = useNavigation as jest.Mock;

describe("useBannerActionRunner", () => {
  const navigation = { navigate: jest.fn(), popTo: jest.fn() };

  const run = (action: BannerAction) => {
    const { result } = renderHook(() => useBannerActionRunner());
    result.current(action, ATTRIBUTION);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseNavigation.mockReturnValue(navigation);
    useAuthenticationStore.setState({
      account: { publicKey: ACCOUNT } as never,
      network: NETWORKS.PUBLIC,
    });
    useBalancesStore.setState({
      balances: {
        XLM: { total: new BigNumber(10) },
        [`USDC:${ISSUER}`]: { total: new BigNumber(0) },
        [`USDe:${CONTRACT}`]: { total: new BigNumber(0) },
      } as never,
      isFunded: true,
      fetchedPublicKey: ACCOUNT,
      fetchedNetwork: NETWORKS.PUBLIC,
      hiddenTokenIds: [],
    });
    useRemoteConfigStore.setState({
      discover_enabled: true,
      swap_enabled: true,
    });
    useTransactionSettingsStore.setState({ selectedTokenId: "" });
  });

  it("opens a link in the in-app browser", () => {
    run({ type: "url", url: "https://docs.ethena.fi/" });

    expect(mockOpenInAppBrowser).toHaveBeenCalledWith(
      "https://docs.ethena.fi/",
    );
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it("opens Receive on its receive tab", () => {
    run({ type: "screen", screen: "receive" });

    expect(navigation.navigate).toHaveBeenCalledWith("ScanReceiveScreen", {
      initialTab: "receive",
    });
  });

  it("opens the Discover tab", () => {
    run({ type: "screen", screen: "discover" });

    expect(navigation.popTo).toHaveBeenCalledWith("MainTabStack", {
      screen: "Discovery",
    });
  });

  it("switches tabs from Home, whose navigation has no popTo", () => {
    mockUseNavigation.mockReturnValue({ navigate: navigation.navigate });

    run({ type: "screen", screen: "discover" });

    expect(navigation.navigate).toHaveBeenCalledWith("MainTabStack", {
      screen: "Discovery",
    });
  });

  it("does nothing for Discover while it is switched off", () => {
    useRemoteConfigStore.setState({ discover_enabled: false });

    run({ type: "screen", screen: "discover" });

    expect(navigation.popTo).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it("opens Swap with both tokens and the banner's attribution", () => {
    run({
      type: "screen",
      screen: "swap",
      params: { from: `USDC:${ISSUER}`, to: `USDE:${CONTRACT}` },
    });

    expect(navigation.navigate).toHaveBeenCalledWith("SwapStack", {
      screen: "SwapAmountScreen",
      params: {
        tokenId: `USDC:${ISSUER}`,
        tokenSymbol: "USDC",
        destinationTokenId: `USDE:${CONTRACT}`,
        source: "promo_banner",
        bannerId: "ethena",
        ctaId: "swap_usde",
      },
    });
  });

  it("opens Swap from XLM when no source is named or it is not held", () => {
    run({ type: "screen", screen: "swap", params: { to: "native" } });
    run({
      type: "screen",
      screen: "swap",
      params: { from: `EURC:${ISSUER}` },
    });

    expect(navigation.navigate).toHaveBeenNthCalledWith(1, "SwapStack", {
      screen: "SwapAmountScreen",
      params: expect.objectContaining({
        tokenId: "XLM",
        tokenSymbol: "XLM",
        destinationTokenId: "XLM",
      }),
    });
    expect(navigation.navigate).toHaveBeenNthCalledWith(2, "SwapStack", {
      screen: "SwapAmountScreen",
      params: expect.objectContaining({
        tokenId: "XLM",
        tokenSymbol: "XLM",
        destinationTokenId: undefined,
      }),
    });
  });

  it("opens Swap from XLM when the source is hidden", () => {
    useBalancesStore.setState({ hiddenTokenIds: [`USDC:${ISSUER}`] });

    run({
      type: "screen",
      screen: "swap",
      params: { from: `USDC:${ISSUER}` },
    });

    expect(navigation.navigate).toHaveBeenCalledWith("SwapStack", {
      screen: "SwapAmountScreen",
      params: expect.objectContaining({
        tokenId: "XLM",
        tokenSymbol: "XLM",
      }),
    });
  });

  it("opens Send at the recipient with a held token chosen", () => {
    run({
      type: "screen",
      screen: "send",
      params: { asset: `USDE:${CONTRACT}` },
    });

    expect(useTransactionSettingsStore.getState().selectedTokenId).toBe(
      `USDe:${CONTRACT}`,
    );
    expect(navigation.navigate).toHaveBeenCalledWith("SendPaymentStack", {
      screen: "SendSearchContactsScreen",
      params: { dismissToPreviousScreen: true },
    });
  });

  it("opens Send at the token picker when the token is not held", () => {
    run({
      type: "screen",
      screen: "send",
      params: { asset: `EURC:${ISSUER}` },
    });
    run({ type: "screen", screen: "send" });

    expect(useTransactionSettingsStore.getState().selectedTokenId).toBe("");
    expect(navigation.navigate).toHaveBeenCalledTimes(2);
    expect(navigation.navigate).toHaveBeenLastCalledWith("SendPaymentStack", {
      screen: "TransactionTokenScreen",
    });
  });

  it("opens Send at the token picker when the token is hidden", () => {
    useBalancesStore.setState({ hiddenTokenIds: [`USDe:${CONTRACT}`] });

    run({
      type: "screen",
      screen: "send",
      params: { asset: `USDE:${CONTRACT}` },
    });

    expect(useTransactionSettingsStore.getState().selectedTokenId).toBe("");
    expect(navigation.navigate).toHaveBeenCalledWith("SendPaymentStack", {
      screen: "TransactionTokenScreen",
    });
  });

  it("opens Add token with the term to search", () => {
    run({ type: "screen", screen: "add_token", params: { query: CONTRACT } });

    expect(navigation.navigate).toHaveBeenCalledWith("ManageAssetsStack", {
      screen: "AddAssetScreen",
      params: { initialSearchTerm: CONTRACT },
    });
  });

  it("does nothing for Swap while it is switched off", () => {
    useRemoteConfigStore.setState({ swap_enabled: false });

    run({ type: "screen", screen: "swap", params: { to: "native" } });

    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it("does nothing for Swap and Send with nothing to spend", () => {
    useBalancesStore.setState({
      balances: { XLM: { total: new BigNumber(0) } } as never,
    });

    run({ type: "screen", screen: "swap" });
    run({ type: "screen", screen: "send" });

    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it("does nothing for Add token on an account that is not funded", () => {
    useBalancesStore.setState({ balances: {}, isFunded: false });

    run({ type: "screen", screen: "add_token", params: { query: "USDC" } });

    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it("counts balances left from another account or network as none", () => {
    useBalancesStore.setState({ fetchedNetwork: NETWORKS.TESTNET });

    run({ type: "screen", screen: "swap" });
    run({ type: "screen", screen: "send" });
    run({ type: "screen", screen: "add_token" });

    expect(navigation.navigate).not.toHaveBeenCalled();

    // Receive needs no balance.
    run({ type: "screen", screen: "receive" });

    expect(navigation.navigate).toHaveBeenCalledTimes(1);
  });

  it("runs once when a press lands twice", () => {
    const { result } = renderHook(() => useBannerActionRunner());

    result.current(
      { type: "url", url: "https://docs.ethena.fi/" },
      ATTRIBUTION,
    );
    result.current(
      { type: "url", url: "https://docs.ethena.fi/" },
      ATTRIBUTION,
    );

    expect(mockOpenInAppBrowser).toHaveBeenCalledTimes(1);
  });

  it("takes a link the browser could not open without throwing", async () => {
    mockOpenInAppBrowser.mockRejectedValueOnce(new Error("no browser"));

    run({ type: "url", url: "https://docs.ethena.fi/" });
    await Promise.resolve();

    expect(mockOpenInAppBrowser).toHaveBeenCalledTimes(1);
  });

  it("opens Add token empty when no term is given", () => {
    run({ type: "screen", screen: "add_token" });

    expect(navigation.navigate).toHaveBeenCalledWith("ManageAssetsStack", {
      screen: "AddAssetScreen",
      params: { initialSearchTerm: undefined },
    });
  });
});
