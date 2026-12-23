/* eslint-disable @fnando/consistent-import/consistent-import */
import { NETWORKS } from "config/constants";
import { useRemoteConfigStore } from "ducks/remoteConfig";
import { PromoBanner } from "helpers/promoBanner";
import {
  FIXTURE_IMAGE_HOSTS,
  validPayload,
} from "helpers/promoBanner/fixtures";
import {
  readPromoBannerFlags,
  selectPromoBannersForNetwork,
} from "helpers/promoBannerFlags";
import i18n from "i18n";
import { getExperimentClient } from "services/analytics/core";
import { reportRejectedPromoBanners } from "services/promoBannerReports";

import { createMockExperimentClient } from "../../__mocks__/experimentClient";

jest.mock("services/analytics/core", () => ({
  getExperimentClient: jest.fn(),
}));

jest.mock("config/logger", () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock("ducks/networkInfo", () => ({
  useNetworkStore: { getState: jest.fn(() => ({ isOffline: false })) },
}));

jest.mock("helpers/device", () => ({
  isAndroid: false,
  isIOS: true,
}));

jest.mock("react-native-device-info", () => ({
  getBundleId: jest.fn(() => "org.bundleid.test"),
  getVersion: jest.fn(() => "1.0.0"),
}));

jest.mock("config/promoBanner", () => ({
  PROMO_BANNER_IMAGE_HOSTS: ["banners.example.org"],
}));

jest.mock("services/promoBannerReports", () => ({
  reportRejectedPromoBanners: jest.fn(),
}));

const mockReport = reportRejectedPromoBanners as jest.Mock;
const mockGetExperimentClient = getExperimentClient as jest.MockedFunction<
  typeof getExperimentClient
>;

const on = (payload: unknown) => ({ value: "on", payload });

const banner = (overrides: Partial<PromoBanner>): PromoBanner =>
  ({
    ...validPayload,
    id: "a",
    priority: 0,
    networks: ["PUBLIC"],
    dismissible: true,
    translations: {},
    ...overrides,
  }) as PromoBanner;

describe("readPromoBannerFlags", () => {
  it("keeps a valid banner and fills in its id", () => {
    const result = readPromoBannerFlags(
      { promo_banner_ethena: on(validPayload), swap_enabled: { value: "on" } },
      FIXTURE_IMAGE_HOSTS,
    );

    expect(result.promoBanners).toHaveLength(1);
    expect(result.promoBanners[0].id).toBe("ethena");
    expect(result.rejectedPromoBanners).toEqual([]);
  });

  it("skips a banner flag that is switched off", () => {
    const result = readPromoBannerFlags(
      {
        promo_banner_ethena: { value: "off", payload: validPayload },
        promo_banner_broken: { value: "off", payload: { nope: true } },
        promo_banner_NoValue: undefined,
      },
      FIXTURE_IMAGE_HOSTS,
    );

    expect(result).toEqual({ promoBanners: [], rejectedPromoBanners: [] });
  });

  it("rejects a broken payload and leaves the other banners in place", () => {
    const result = readPromoBannerFlags(
      {
        promo_banner_good: on(validPayload),
        promo_banner_bad: on({
          ...validPayload,
          card: { subtitle: "No title" },
        }),
      },
      FIXTURE_IMAGE_HOSTS,
    );

    expect(result.promoBanners.map((item) => item.id)).toEqual(["good"]);
    expect(result.rejectedPromoBanners).toHaveLength(1);
    expect(result.rejectedPromoBanners[0]).toMatchObject({
      flagKey: "promo_banner_bad",
      bannerId: "bad",
      schemaVersion: 1,
    });
    expect(
      result.rejectedPromoBanners[0].errors.map((error) => error.path),
    ).toContain("card.title");
  });

  it("reports a flag whose name breaks the naming rule", () => {
    const result = readPromoBannerFlags(
      { "promo_banner_Bad-Name": on(validPayload) },
      FIXTURE_IMAGE_HOSTS,
    );

    expect(result.promoBanners).toEqual([]);
    expect(result.rejectedPromoBanners).toHaveLength(1);
    expect(result.rejectedPromoBanners[0].flagKey).toBe(
      "promo_banner_Bad-Name",
    );
    expect(result.rejectedPromoBanners[0].bannerId).toBeUndefined();
  });

  it("drops a newer schema_version without a trace", () => {
    const result = readPromoBannerFlags(
      { promo_banner_future: on({ ...validPayload, schema_version: 2 }) },
      FIXTURE_IMAGE_HOSTS,
    );

    expect(result).toEqual({ promoBanners: [], rejectedPromoBanners: [] });
  });

  it("rejects a payload that is not an object", () => {
    const result = readPromoBannerFlags(
      { promo_banner_empty: on(undefined) },
      FIXTURE_IMAGE_HOSTS,
    );

    expect(result.promoBanners).toEqual([]);
    expect(result.rejectedPromoBanners[0].bannerId).toBe("empty");
    expect(result.rejectedPromoBanners[0].schemaVersion).toBeUndefined();
  });
});

describe("selectPromoBannersForNetwork", () => {
  it("returns only the banners for the network", () => {
    const banners = [
      banner({ id: "main" }),
      banner({ id: "test", networks: ["TESTNET"] }),
      banner({ id: "both", networks: ["PUBLIC", "TESTNET"] }),
    ];

    expect(
      selectPromoBannersForNetwork(banners, NETWORKS.TESTNET).map(
        (item) => item.id,
      ),
    ).toEqual(["both", "test"]);
    expect(selectPromoBannersForNetwork(banners, NETWORKS.FUTURENET)).toEqual(
      [],
    );
  });

  it("sorts by priority, highest first, then by id", () => {
    const banners = [
      banner({ id: "b", priority: 1 }),
      banner({ id: "c", priority: 5 }),
      banner({ id: "a", priority: 1 }),
    ];

    expect(
      selectPromoBannersForNetwork(banners, NETWORKS.PUBLIC).map(
        (item) => item.id,
      ),
    ).toEqual(["c", "a", "b"]);
    // The stored list is left in fetch order.
    expect(banners.map((item) => item.id)).toEqual(["b", "c", "a"]);
  });
});

describe("fetchFeatureFlags with banner flags", () => {
  beforeEach(() => {
    useRemoteConfigStore.setState({
      promoBanners: [],
      rejectedPromoBanners: [],
    });
    jest.clearAllMocks();
  });

  it("stores the valid banners and the rejected ones", async () => {
    const client = createMockExperimentClient();
    client.all.mockReturnValue({
      promo_banner_ethena: on(validPayload),
      promo_banner_bad: on({ schema_version: 1 }),
    } as ReturnType<typeof client.all>);
    mockGetExperimentClient.mockReturnValue(client);

    await useRemoteConfigStore.getState().fetchFeatureFlags();

    const state = useRemoteConfigStore.getState();
    expect(state.promoBanners.map((item) => item.id)).toEqual(["ethena"]);
    expect(state.rejectedPromoBanners.map((item) => item.bannerId)).toEqual([
      "bad",
    ]);
  });

  it("removes a banner whose flag is gone on the next fetch", async () => {
    const client = createMockExperimentClient();
    client.all.mockReturnValue({
      promo_banner_ethena: on(validPayload),
    } as ReturnType<typeof client.all>);
    mockGetExperimentClient.mockReturnValue(client);

    await useRemoteConfigStore.getState().fetchFeatureFlags();
    expect(useRemoteConfigStore.getState().promoBanners).toHaveLength(1);

    client.all.mockReturnValue({});
    await useRemoteConfigStore.getState().fetchFeatureFlags();
    expect(useRemoteConfigStore.getState().promoBanners).toEqual([]);
  });

  it("registers a banner's translations and removes them with the banner", async () => {
    const client = createMockExperimentClient();
    client.all.mockReturnValue({
      promo_banner_ethena: on(validPayload),
    } as ReturnType<typeof client.all>);
    mockGetExperimentClient.mockReturnValue(client);

    await useRemoteConfigStore.getState().fetchFeatureFlags();
    expect(i18n.hasResourceBundle("pt", "promo_banner_ethena")).toBe(true);

    // A failed fetch keeps the banner, so it keeps its translations.
    client.fetch.mockRejectedValueOnce(new Error("offline"));
    await useRemoteConfigStore.getState().fetchFeatureFlags();
    expect(i18n.hasResourceBundle("pt", "promo_banner_ethena")).toBe(true);

    client.all.mockReturnValue({});
    await useRemoteConfigStore.getState().fetchFeatureFlags();
    expect(i18n.hasResourceBundle("pt", "promo_banner_ethena")).toBe(false);
  });

  it("keeps the last good banners when a fetch fails", async () => {
    const client = createMockExperimentClient();
    client.all.mockReturnValue({
      promo_banner_ethena: on(validPayload),
    } as ReturnType<typeof client.all>);
    mockGetExperimentClient.mockReturnValue(client);

    await useRemoteConfigStore.getState().fetchFeatureFlags();

    client.fetch.mockRejectedValueOnce(new Error("offline"));
    await useRemoteConfigStore.getState().fetchFeatureFlags();

    expect(
      useRemoteConfigStore.getState().promoBanners.map((item) => item.id),
    ).toEqual(["ethena"]);
  });

  it("hands the rejected banners to the report", async () => {
    const client = createMockExperimentClient();
    client.all.mockReturnValue({
      promo_banner_bad: on({ schema_version: 1 }),
    } as ReturnType<typeof client.all>);
    mockGetExperimentClient.mockReturnValue(client);

    await useRemoteConfigStore.getState().fetchFeatureFlags();

    expect(mockReport).toHaveBeenCalledWith([
      expect.objectContaining({ bannerId: "bad" }),
    ]);
  });

  it("keeps the fetched banners when the report throws", async () => {
    mockReport.mockImplementationOnce(() => {
      throw new Error("sentry down");
    });
    const client = createMockExperimentClient();
    client.all.mockReturnValue({
      promo_banner_ethena: on(validPayload),
    } as ReturnType<typeof client.all>);
    mockGetExperimentClient.mockReturnValue(client);

    await useRemoteConfigStore.getState().fetchFeatureFlags();

    expect(
      useRemoteConfigStore.getState().promoBanners.map((item) => item.id),
    ).toEqual(["ethena"]);
  });
});
