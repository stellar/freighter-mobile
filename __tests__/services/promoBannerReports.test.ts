import * as Sentry from "@sentry/react-native";
import { useAnalyticsStore } from "ducks/analytics";
import {
  FIXTURE_IMAGE_HOSTS,
  validPayload,
} from "helpers/promoBanner/fixtures";
import { readPromoBannerFlags } from "helpers/promoBannerFlags";
import {
  reportRejectedPromoBanners,
  resetPromoBannerReports,
  withoutAccount,
} from "services/promoBannerReports";

const mockScope = {
  setLevel: jest.fn(),
  setFingerprint: jest.fn(),
  setTag: jest.fn(),
  setExtras: jest.fn(),
  addEventProcessor: jest.fn(),
};

jest.mock("@sentry/react-native", () => ({
  withScope: jest.fn(),
  captureMessage: jest.fn(),
  getClient: jest.fn(),
}));

const mockWithScope = Sentry.withScope as jest.Mock;
const mockCaptureMessage = Sentry.captureMessage as jest.Mock;
const mockGetClient = Sentry.getClient as jest.Mock;

const on = (payload: unknown) => ({ value: "on", payload });

const brokenPayload = {
  ...validPayload,
  card: {
    ...validPayload.card,
    theme: {
      type: "image",
      image_url: "https://evil.example.com/card.png",
      background_color: "#070908",
    },
  },
  translations: { pt: { "Swap to USD": "Trocar" } },
};

describe("reportRejectedPromoBanners", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetPromoBannerReports();
    mockWithScope.mockImplementation(
      (callback: (scope: typeof mockScope) => void) => callback(mockScope),
    );
    mockGetClient.mockReturnValue({ getOptions: () => ({}) });
    jest.spyOn(useAnalyticsStore.persist, "hasHydrated").mockReturnValue(true);
    useAnalyticsStore.setState({ isEnabled: true });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("reports a rejected payload with its banner, version and failed paths", () => {
    const { rejectedPromoBanners } = readPromoBannerFlags(
      { promo_banner_ethena: on(brokenPayload) },
      FIXTURE_IMAGE_HOSTS,
    );

    reportRejectedPromoBanners(rejectedPromoBanners);

    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
    expect(mockCaptureMessage).toHaveBeenCalledWith(
      "Promo banner payload rejected",
    );
    expect(mockScope.setFingerprint).toHaveBeenCalledWith([
      "promo-banner-payload-rejected",
      "ethena",
    ]);
    const [extras] = mockScope.setExtras.mock.calls[0] as [
      { banner_id: string; schema_version: number; errors: string[] },
    ];
    expect(extras.banner_id).toBe("ethena");
    expect(extras.schema_version).toBe(1);
    expect(extras.errors).toEqual(
      expect.arrayContaining([
        "card.theme.image_url: host not allowed",
        'translations.pt["Swap to USD"]: matches no text in the payload',
      ]),
    );
  });

  it("sends nothing from the payload but the failed paths", () => {
    const { rejectedPromoBanners } = readPromoBannerFlags(
      { promo_banner_ethena: on(brokenPayload) },
      FIXTURE_IMAGE_HOSTS,
    );

    reportRejectedPromoBanners(rejectedPromoBanners);

    const sent = JSON.stringify(mockScope.setExtras.mock.calls);
    expect(sent).not.toContain(validPayload.card.subtitle);
    expect(sent).not.toContain("sushi.com");
    expect(Object.keys(mockScope.setExtras.mock.calls[0][0]).sort()).toEqual([
      "banner_id",
      "errors",
      "schema_version",
    ]);
  });

  it("reports a flag whose name breaks the naming rule, keyed by the flag", () => {
    const { rejectedPromoBanners } = readPromoBannerFlags(
      { "promo_banner_Bad-Name": on(validPayload) },
      FIXTURE_IMAGE_HOSTS,
    );

    reportRejectedPromoBanners(rejectedPromoBanners);

    expect(mockScope.setFingerprint).toHaveBeenCalledWith([
      "promo-banner-payload-rejected",
      "promo_banner_Bad-Name",
    ]);
    const [extras] = mockScope.setExtras.mock.calls[0] as [
      { schema_version: number | null; errors: string[] },
    ];
    expect(extras.schema_version).toBeNull();
    expect(extras.errors).toEqual([
      "flag name: must be promo_banner_ followed by 1 to 48 lowercase letters, digits or underscores",
    ]);
  });

  it("does not report a newer schema_version or a flag that is off", () => {
    const { rejectedPromoBanners } = readPromoBannerFlags(
      {
        promo_banner_future: on({ ...validPayload, schema_version: 4 }),
        promo_banner_off: { value: "off", payload: brokenPayload },
      },
      FIXTURE_IMAGE_HOSTS,
    );

    reportRejectedPromoBanners(rejectedPromoBanners);

    expect(mockCaptureMessage).not.toHaveBeenCalled();
  });

  it("reports a banner once per session, across hourly fetches", () => {
    const { rejectedPromoBanners } = readPromoBannerFlags(
      {
        promo_banner_ethena: on(brokenPayload),
        promo_banner_other: on({ schema_version: 1 }),
      },
      FIXTURE_IMAGE_HOSTS,
    );

    reportRejectedPromoBanners(rejectedPromoBanners);
    reportRejectedPromoBanners(rejectedPromoBanners);

    expect(mockCaptureMessage).toHaveBeenCalledTimes(2);
    expect(mockScope.setFingerprint).toHaveBeenCalledWith([
      "promo-banner-payload-rejected",
      "other",
    ]);
  });

  it("sends nothing while data sharing is off, and reports once it is on", () => {
    const { rejectedPromoBanners } = readPromoBannerFlags(
      { promo_banner_ethena: on(brokenPayload) },
      FIXTURE_IMAGE_HOSTS,
    );
    useAnalyticsStore.setState({ isEnabled: false });

    reportRejectedPromoBanners(rejectedPromoBanners);
    expect(mockCaptureMessage).not.toHaveBeenCalled();

    useAnalyticsStore.setState({ isEnabled: true });
    reportRejectedPromoBanners(rejectedPromoBanners);
    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
  });

  it("waits for the stored consent, then reports", () => {
    const { rejectedPromoBanners } = readPromoBannerFlags(
      { promo_banner_ethena: on(brokenPayload) },
      FIXTURE_IMAGE_HOSTS,
    );
    const hasHydrated = jest
      .spyOn(useAnalyticsStore.persist, "hasHydrated")
      .mockReturnValue(false);

    reportRejectedPromoBanners(rejectedPromoBanners);
    expect(mockCaptureMessage).not.toHaveBeenCalled();

    hasHydrated.mockReturnValue(true);
    reportRejectedPromoBanners(rejectedPromoBanners);
    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
  });

  it("waits for Sentry to start, then reports", () => {
    const { rejectedPromoBanners } = readPromoBannerFlags(
      { promo_banner_ethena: on(brokenPayload) },
      FIXTURE_IMAGE_HOSTS,
    );

    mockGetClient.mockReturnValue(undefined);
    reportRejectedPromoBanners(rejectedPromoBanners);
    mockGetClient.mockReturnValue({ getOptions: () => ({ enabled: false }) });
    reportRejectedPromoBanners(rejectedPromoBanners);
    expect(mockCaptureMessage).not.toHaveBeenCalled();

    mockGetClient.mockReturnValue({ getOptions: () => ({}) });
    reportRejectedPromoBanners(rejectedPromoBanners);
    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
  });

  it("takes the account's public key off the report", () => {
    const { rejectedPromoBanners } = readPromoBannerFlags(
      { promo_banner_ethena: on(brokenPayload) },
      FIXTURE_IMAGE_HOSTS,
    );

    reportRejectedPromoBanners(rejectedPromoBanners);

    expect(mockScope.addEventProcessor).toHaveBeenCalledWith(withoutAccount);
    expect(
      withoutAccount({
        user: { id: "user-1" },
        tags: { publicKey: "GABC", banner_id: "ethena" },
        contexts: {
          appContext: { publicKey: "GABC", network: "PUBLIC" },
          device: { family: "iPhone" },
        },
      }),
    ).toEqual({
      user: { id: "user-1" },
      tags: { banner_id: "ethena" },
      contexts: {
        appContext: { network: "PUBLIC" },
        device: { family: "iPhone" },
      },
    });
    expect(withoutAccount({ message: "x" })).toEqual({
      message: "x",
      tags: {},
      contexts: undefined,
    });
  });
});
