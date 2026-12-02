import { renderHook } from "@testing-library/react-hooks";
import { useDefaultSwapDestination } from "components/screens/SwapScreen/hooks/useDefaultSwapDestination";
import { DEFAULT_SWAP_DEST_TOKEN_ID, NETWORKS } from "config/constants";
import { useBalancesStore } from "ducks/balances";
import { scanToken } from "services/blockaid/api";

jest.mock("services/blockaid/api", () => ({
  scanToken: jest.fn(() => new Promise(() => {})),
}));

const PUBLIC_KEY = "GACJYENHYW2LGHBNNGNZ4NCBGZYVTGTZM4CJLQIOQQ5IUZU3SYWOW5EK";
const DEFAULT_ID = DEFAULT_SWAP_DEST_TOKEN_ID[NETWORKS.PUBLIC]!;

const renderSeeding = (preferredDestinationId?: string) => {
  const setDestinationToken = jest.fn();

  renderHook(() =>
    useDefaultSwapDestination({
      network: NETWORKS.PUBLIC,
      publicKey: PUBLIC_KEY,
      swapFromTokenId: "native",
      preferredDestinationId,
      destinationTokenDescriptor: null,
      setDestinationToken,
    }),
  );

  return setDestinationToken;
};

describe("useDefaultSwapDestination", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useBalancesStore.setState({
      balances: { [DEFAULT_ID]: {} } as any,
      fetchedPublicKey: PUBLIC_KEY,
      fetchedNetwork: NETWORKS.PUBLIC,
      hiddenTokenIds: [],
    });
  });

  afterEach(() => {
    useBalancesStore.setState({ hiddenTokenIds: [] });
  });

  it("seeds the network's default destination", () => {
    const setDestinationToken = renderSeeding();

    expect(setDestinationToken).toHaveBeenCalledWith(
      expect.objectContaining({ id: DEFAULT_ID, requiresTrustline: false }),
    );
  });

  it("leaves the destination empty when the default token is hidden", () => {
    useBalancesStore.setState({ hiddenTokenIds: [DEFAULT_ID] });

    const setDestinationToken = renderSeeding();

    expect(setDestinationToken).not.toHaveBeenCalled();
  });

  describe("with a preferred destination", () => {
    const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    const CONTRACT = "CA6PUJLBYKZKUEKLZJMKBZLEKP2OTHANDEOWSFF44FTSYLKQPIICCJBE";

    it("seeds it in place of the default and scans one the account lacks", () => {
      const setDestinationToken = renderSeeding(`EURC:${ISSUER}`);

      expect(setDestinationToken).toHaveBeenCalledTimes(1);
      expect(setDestinationToken).toHaveBeenCalledWith(
        expect.objectContaining({
          id: `EURC:${ISSUER}`,
          requiresTrustline: true,
        }),
      );
      expect(scanToken).toHaveBeenCalledWith({
        tokenCode: "EURC",
        tokenIssuer: ISSUER,
        network: NETWORKS.PUBLIC,
      });
    });

    it("seeds a held contract token without a scan of its own", () => {
      useBalancesStore.setState({
        balances: { [`USDe:${CONTRACT}`]: { decimals: 18 } } as any,
      });

      const setDestinationToken = renderSeeding(`USDe:${CONTRACT}`);

      expect(setDestinationToken).toHaveBeenCalledWith(
        expect.objectContaining({ id: `USDe:${CONTRACT}`, decimals: 18 }),
      );
      expect(scanToken).not.toHaveBeenCalled();
    });

    it("falls back to the default when the screen cannot use it", () => {
      // A contract token the account does not hold, then the swap's source.
      expect(renderSeeding(`USDe:${CONTRACT}`)).toHaveBeenCalledWith(
        expect.objectContaining({ id: DEFAULT_ID }),
      );
      expect(renderSeeding("XLM")).toHaveBeenCalledWith(
        expect.objectContaining({ id: DEFAULT_ID }),
      );
    });
  });
});
