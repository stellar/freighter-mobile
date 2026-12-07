import { NETWORKS } from "config/constants";
import {
  BANNER_ID_ERROR,
  BannerValidationError,
  parseBannerFlagKey,
  PromoBanner,
  validateBannerPayload,
} from "helpers/promoBanner";

// Amplitude variant values that are considered "on"
export const ON_VARIANT_VALUES = ["on", "true", "enabled", "yes"];

// A `promo_banner_` flag that is switched on and cannot be drawn: its name
// breaks the naming rule, or its payload failed validation. Kept for the
// failed-payload report.
export interface RejectedPromoBanner {
  flagKey: string;
  // Missing when the flag's name is the problem.
  bannerId?: string;
  // Only when the payload carries a whole number there.
  schemaVersion?: number;
  errors: BannerValidationError[];
}

export interface PromoBannerState {
  // Every valid banner from the last successful fetch, for all networks.
  promoBanners: PromoBanner[];
  rejectedPromoBanners: RejectedPromoBanner[];
}

const readSchemaVersion = (payload: unknown): number | undefined => {
  if (typeof payload !== "object" || payload === null) {
    return undefined;
  }
  const version = (payload as { schema_version?: unknown }).schema_version;
  return typeof version === "number" && Number.isInteger(version)
    ? version
    : undefined;
};

type FlagVariants = Record<
  string,
  { value?: string; payload?: unknown } | undefined
>;

/**
 * Picks the banner flags out of every fetched flag and validates each one on
 * its own, so a bad banner never affects another. A flag that is switched off
 * is skipped, and so is a payload with a newer schema_version, which an older
 * app is expected to meet.
 */
export const readPromoBannerFlags = (
  variants: FlagVariants,
  allowedImageHosts: readonly string[],
): PromoBannerState => {
  const promoBanners: PromoBanner[] = [];
  const rejectedPromoBanners: RejectedPromoBanner[] = [];

  Object.entries(variants).forEach(([flagKey, variant]) => {
    const parsed = parseBannerFlagKey(flagKey);
    if (parsed.kind === "not_banner") {
      return;
    }
    if (
      variant?.value === undefined ||
      !ON_VARIANT_VALUES.includes(variant.value)
    ) {
      return;
    }
    if (parsed.kind === "invalid_name") {
      rejectedPromoBanners.push({ flagKey, errors: [BANNER_ID_ERROR] });
      return;
    }

    try {
      const result = validateBannerPayload(parsed.id, variant.payload, {
        allowedImageHosts,
      });
      if (result.status === "valid") {
        promoBanners.push(result.banner);
      } else if (result.status === "invalid") {
        rejectedPromoBanners.push({
          flagKey,
          bannerId: parsed.id,
          schemaVersion: readSchemaVersion(variant.payload),
          errors: result.errors,
        });
      }
    } catch (error) {
      // The validator is not expected to throw. If it does, only this
      // banner is lost.
      rejectedPromoBanners.push({
        flagKey,
        bannerId: parsed.id,
        schemaVersion: readSchemaVersion(variant.payload),
        errors: [{ path: "", message: "could not be validated" }],
      });
    }
  });

  return { promoBanners, rejectedPromoBanners };
};

/**
 * The banners that can show on a network, highest priority first. Equal
 * priorities are ordered by id, so the order is the same on every fetch.
 */
export const selectPromoBannersForNetwork = (
  banners: PromoBanner[],
  network: NETWORKS,
): PromoBanner[] =>
  banners
    .filter((banner) => banner.networks.includes(network))
    .sort((a, b) => {
      if (a.priority !== b.priority) {
        return b.priority - a.priority;
      }
      if (a.id === b.id) {
        return 0;
      }
      return a.id < b.id ? -1 : 1;
    });
