import { renderHook } from "@testing-library/react-native";
import { BigNumber } from "bignumber.js";
import { NETWORKS } from "config/constants";
import { HomeTotal } from "helpers/homeTotal";
import { useSyncAccountsFiatTotals } from "hooks/useSyncAccountsFiatTotals";

const PK = "GDNF5WJ2BEPABVBXCF4C7KZKM3XYXP27VUE3SCGPZA3VXWWZ7OFA3VPM";

const mockSyncAccountFiatTotal = jest.fn();

jest.mock("ducks/accountsFiatTotals", () => ({
  useAccountsFiatTotalsStore: (
    selector: (state: Record<string, unknown>) => unknown,
  ) => selector({ syncAccountFiatTotal: mockSyncAccountFiatTotal }),
}));

const total: HomeTotal = {
  look: "complete",
  totalUsd: new BigNumber("1437.32"),
  reasons: [],
};

describe("useSyncAccountsFiatTotals", () => {
  beforeEach(() => jest.clearAllMocks());

  it("syncs the total it is given for the active account", () => {
    renderHook(() =>
      useSyncAccountsFiatTotals({
        publicKey: PK,
        network: NETWORKS.PUBLIC,
        total,
      }),
    );

    expect(mockSyncAccountFiatTotal).toHaveBeenCalledWith({
      publicKey: PK,
      network: NETWORKS.PUBLIC,
      total,
    });
  });

  it("does not sync again when rerendered with the same total", () => {
    const { rerender } = renderHook(() =>
      useSyncAccountsFiatTotals({
        publicKey: PK,
        network: NETWORKS.PUBLIC,
        total,
      }),
    );

    rerender({});

    expect(mockSyncAccountFiatTotal).toHaveBeenCalledTimes(1);
  });

  it("syncs again when the total changes", () => {
    const { rerender } = renderHook(
      (props: { total: HomeTotal }) =>
        useSyncAccountsFiatTotals({
          publicKey: PK,
          network: NETWORKS.PUBLIC,
          total: props.total,
        }),
      { initialProps: { total } },
    );

    rerender({ total: { ...total, totalUsd: new BigNumber("1500") } });

    expect(mockSyncAccountFiatTotal).toHaveBeenCalledTimes(2);
  });

  it("does not sync without a public key", () => {
    renderHook(() =>
      useSyncAccountsFiatTotals({
        publicKey: "",
        network: NETWORKS.PUBLIC,
        total,
      }),
    );

    expect(mockSyncAccountFiatTotal).not.toHaveBeenCalled();
  });
});
