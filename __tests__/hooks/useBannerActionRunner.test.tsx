import { useNavigation } from "@react-navigation/native";
import { renderHook, waitFor } from "@testing-library/react-native";
import BigNumber from "bignumber.js";
import { NETWORKS } from "config/constants";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { useSendRecipientStore } from "ducks/sendRecipient";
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

  it("says whether the action ran, so only real taps are counted", () => {
    const { result } = renderHook(() => useBannerActionRunner());
    const link: BannerAction = { type: "url", url: "https://docs.ethena.fi/" };

    expect(result.current(link, ATTRIBUTION)).toBe(true);
    // The same press landing twice.
    expect(result.current(link, ATTRIBUTION)).toBe(false);

    // A screen the account cannot use.
    useRemoteConfigStore.setState({ swap_enabled: false });
    const { result: other } = renderHook(() => useBannerActionRunner());
    expect(other.current({ type: "screen", screen: "swap" }, ATTRIBUTION)).toBe(
      false,
    );
  });

  it("opens Add token empty when no term is given", () => {
    run({ type: "screen", screen: "add_token" });

    expect(navigation.navigate).toHaveBeenCalledWith("ManageAssetsStack", {
      screen: "AddAssetScreen",
      params: { initialSearchTerm: undefined },
    });
  });

  describe("Send with a recipient or an amount", () => {
    const RECIPIENT =
      "GA6SXIZIKLJHCZI2KEOBEUUOFMM4JUPPM2UTWX6STAWT25JWIEUFIMFF";
    const resetSendRecipient = jest.fn();

    // Stands in for the send flow's own recipient check, which the QR
    // scanner uses too: it accepts RECIPIENT and refuses anything else.
    const searchAddress = jest.fn((address: string) => {
      useSendRecipientStore.setState(
        address === RECIPIENT
          ? {
              isValidDestination: true,
              destinationAddress: address,
              searchError: null,
            }
          : {
              isValidDestination: false,
              destinationAddress: "",
              searchError: "invalid",
            },
      );
      return Promise.resolve();
    });

    beforeEach(() => {
      useSendRecipientStore.setState({
        searchAddress,
        resetSendRecipient,
        isValidDestination: false,
        destinationAddress: "",
      });
      useTransactionSettingsStore.setState({
        recipientAddress: "",
        transactionMemo: "old memo",
        transactionMemoType: "text",
      });
    });

    it("opens the amount screen with the recipient and the amount filled in", async () => {
      run({
        type: "screen",
        screen: "send",
        params: {
          asset: `USDC:${ISSUER}`,
          amount: "12.5",
          recipient: RECIPIENT,
        },
      });

      await waitFor(() => expect(navigation.navigate).toHaveBeenCalled());
      expect(searchAddress).toHaveBeenCalledWith(RECIPIENT);
      expect(navigation.navigate).toHaveBeenCalledWith("SendPaymentStack", {
        screen: "TransactionAmountScreen",
        params: {
          tokenId: `USDC:${ISSUER}`,
          recipientAddress: RECIPIENT,
          initialAmount: "12.5",
        },
      });
      const settings = useTransactionSettingsStore.getState();
      expect(settings.recipientAddress).toBe(RECIPIENT);
      // Chosen before the amount screen mounts, so its first render reads
      // this token's balance and decimals.
      expect(settings.selectedTokenId).toBe(`USDC:${ISSUER}`);
      // A memo from an earlier send does not ride along.
      expect(settings.transactionMemo).toBe("");
      expect(settings.transactionMemoType).toBe("");
    });

    it("sends XLM to a recipient when no token is named", async () => {
      run({
        type: "screen",
        screen: "send",
        params: { recipient: RECIPIENT },
      });

      await waitFor(() => expect(navigation.navigate).toHaveBeenCalled());
      expect(navigation.navigate).toHaveBeenCalledWith("SendPaymentStack", {
        screen: "TransactionAmountScreen",
        params: {
          tokenId: "XLM",
          recipientAddress: RECIPIENT,
          initialAmount: undefined,
        },
      });
    });

    it("fills only the amount when no recipient is given", async () => {
      run({
        type: "screen",
        screen: "send",
        params: { asset: `USDC:${ISSUER}`, amount: "3" },
      });

      await waitFor(() => expect(navigation.navigate).toHaveBeenCalled());
      expect(searchAddress).not.toHaveBeenCalled();
      expect(navigation.navigate).toHaveBeenCalledWith("SendPaymentStack", {
        screen: "TransactionAmountScreen",
        params: {
          tokenId: `USDC:${ISSUER}`,
          recipientAddress: undefined,
          initialAmount: "3",
        },
      });
      // Nothing about the recipient or memo is touched.
      expect(useTransactionSettingsStore.getState().transactionMemo).toBe(
        "old memo",
      );
    });

    it("drops a recipient the send flow refuses and keeps the amount", async () => {
      run({
        type: "screen",
        screen: "send",
        params: {
          asset: `USDC:${ISSUER}`,
          amount: "3",
          recipient: `G${"A".repeat(55)}`,
        },
      });

      await waitFor(() => expect(navigation.navigate).toHaveBeenCalled());
      expect(resetSendRecipient).toHaveBeenCalledTimes(1);
      expect(navigation.navigate).toHaveBeenCalledWith("SendPaymentStack", {
        screen: "TransactionAmountScreen",
        params: {
          tokenId: `USDC:${ISSUER}`,
          recipientAddress: undefined,
          initialAmount: "3",
        },
      });
      expect(useTransactionSettingsStore.getState().recipientAddress).toBe("");
    });

    it("opens Send as usual when the recipient is refused and nothing else is left", async () => {
      run({
        type: "screen",
        screen: "send",
        params: { asset: `USDC:${ISSUER}`, recipient: `G${"A".repeat(55)}` },
      });

      await waitFor(() => expect(navigation.navigate).toHaveBeenCalled());
      expect(navigation.navigate).toHaveBeenCalledWith("SendPaymentStack", {
        screen: "SendSearchContactsScreen",
        params: { dismissToPreviousScreen: true },
      });
    });

    it("drops an amount with no held token to measure it in", async () => {
      run({
        type: "screen",
        screen: "send",
        params: { asset: `EURC:${ISSUER}`, amount: "3" },
      });
      await waitFor(() => expect(navigation.navigate).toHaveBeenCalledTimes(1));
      run({ type: "screen", screen: "send", params: { amount: "3" } });
      await waitFor(() => expect(navigation.navigate).toHaveBeenCalledTimes(2));

      expect(navigation.navigate).toHaveBeenNthCalledWith(
        1,
        "SendPaymentStack",
        { screen: "TransactionTokenScreen" },
      );
      expect(navigation.navigate).toHaveBeenNthCalledWith(
        2,
        "SendPaymentStack",
        { screen: "TransactionTokenScreen" },
      );
    });

    it("drops presses while the recipient is being checked", async () => {
      let finishCheck: () => void = () => {};
      searchAddress.mockImplementationOnce(
        (address: string) =>
          new Promise<void>((resolve) => {
            finishCheck = () => {
              useSendRecipientStore.setState({
                isValidDestination: true,
                destinationAddress: address,
              });
              resolve();
            };
          }),
      );
      const now = jest.spyOn(Date, "now").mockReturnValue(10_000);
      const { result } = renderHook(() => useBannerActionRunner());
      const send = {
        type: "screen",
        screen: "send",
        params: { recipient: RECIPIENT },
      } as const;

      expect(result.current(send, ATTRIBUTION)).toBe(true);
      // Well past the double-press guard, with the check still open.
      now.mockReturnValue(20_000);
      expect(result.current(send, ATTRIBUTION)).toBe(false);
      expect(searchAddress).toHaveBeenCalledTimes(1);

      finishCheck();
      await waitFor(() => expect(navigation.navigate).toHaveBeenCalledTimes(1));

      // Once Send has opened, a press runs again.
      now.mockReturnValue(30_000);
      await waitFor(() => expect(result.current(send, ATTRIBUTION)).toBe(true));
      now.mockRestore();
    });

    it("treats a recipient check that throws as a refusal", async () => {
      searchAddress.mockRejectedValueOnce(new Error("network"));

      run({
        type: "screen",
        screen: "send",
        params: { recipient: RECIPIENT },
      });

      await waitFor(() => expect(navigation.navigate).toHaveBeenCalled());
      expect(navigation.navigate).toHaveBeenCalledWith("SendPaymentStack", {
        screen: "TransactionTokenScreen",
      });
    });
  });
});
