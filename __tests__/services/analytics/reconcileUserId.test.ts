import { updateSentryContext } from "config/sentryConfig";
import { analytics } from "services/analytics";
import { reconcileAnalyticsUserId } from "services/analytics/reconcileUserId";
import { getAuthUserId } from "services/auth/getAuthUserId";

// config/sentryConfig is NOT globally mocked (it pulls in native Sentry +
// device-info), so stub the one function reconcile calls.
jest.mock("config/sentryConfig", () => ({
  updateSentryContext: jest.fn(),
}));

// getAuthUserId does its own keypair-resolution testing in
// getAuthUserId.test.ts; mock only the immediate dependency here.
jest.mock("services/auth/getAuthUserId", () => ({
  getAuthUserId: jest.fn(),
}));

// `analytics` (the barrel) is globally mocked in jest.setup.js. Persisting,
// identifying and the stale-result check live in adoptWalletUserId (tested
// in user.test.ts), so this suite checks only what reconcile passes to it.
const mockUpdateSentryContext = updateSentryContext as jest.Mock;
const mockGetAuthUserId = getAuthUserId as jest.Mock;
const mockAdoptWalletUserId = analytics.adoptWalletUserId as jest.Mock;
const mockGetIdentityGeneration = analytics.getIdentityGeneration as jest.Mock;

const AUTH_ID = "a".repeat(64);

describe("reconcileAnalyticsUserId", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetIdentityGeneration.mockReturnValue(0);
    mockAdoptWalletUserId.mockResolvedValue(undefined);
  });

  it("adopts the auth id and pushes it to Sentry when unlocked", async () => {
    mockGetAuthUserId.mockResolvedValue(AUTH_ID);

    await reconcileAnalyticsUserId();

    expect(mockAdoptWalletUserId).toHaveBeenCalledWith(AUTH_ID, {
      expectedGeneration: 0,
    });
    expect(mockUpdateSentryContext).toHaveBeenCalledTimes(1);
  });

  it("passes the generation from before the auth id lookup", async () => {
    // A wipe during the lookup moves the generation. adopt then sees the
    // old value and drops the stale auth id.
    mockGetIdentityGeneration.mockReturnValueOnce(4).mockReturnValue(5);
    mockGetAuthUserId.mockResolvedValue(AUTH_ID);

    await reconcileAnalyticsUserId();

    expect(mockAdoptWalletUserId).toHaveBeenCalledWith(AUTH_ID, {
      expectedGeneration: 4,
    });
  });

  it("is a no-op when locked (auth id null): no adopt, no Sentry push", async () => {
    mockGetAuthUserId.mockResolvedValue(null);

    await reconcileAnalyticsUserId();

    expect(mockAdoptWalletUserId).not.toHaveBeenCalled();
    expect(mockUpdateSentryContext).not.toHaveBeenCalled();
  });

  it("never throws into the fire-and-forget caller when getAuthUserId rejects", async () => {
    mockGetAuthUserId.mockRejectedValue(new Error("keypair derivation failed"));

    await expect(reconcileAnalyticsUserId()).resolves.toBeUndefined();

    expect(mockAdoptWalletUserId).not.toHaveBeenCalled();
    expect(mockUpdateSentryContext).not.toHaveBeenCalled();
  });

  it("never throws when adopt rejects", async () => {
    mockGetAuthUserId.mockResolvedValue(AUTH_ID);
    mockAdoptWalletUserId.mockRejectedValue(new Error("unexpected"));

    await expect(reconcileAnalyticsUserId()).resolves.toBeUndefined();
  });
});
