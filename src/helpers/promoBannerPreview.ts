import { PROMO_BANNER_MAX_PAYLOAD_BYTES } from "config/promoBanner";
import {
  BannerValidationError,
  PromoBanner,
  SUPPORTED_SCHEMA_VERSIONS,
  validateBannerPayload,
} from "helpers/promoBanner";
import { checkNode, createContext } from "helpers/promoBanner/check";
import { payload as payloadShape } from "helpers/promoBanner/schema/payload";
import { PREVIEW_ID_PREFIX } from "helpers/promoBannerText";

/**
 * A previewed banner is registered under an id no flag can have, so its
 * translations never replace those of a live banner with the same id.
 */
export const toPreviewBannerId = (bannerId: string): string =>
  `${PREVIEW_ID_PREFIX}${bannerId}`;

export interface BannerPreviewSize {
  bytes: number;
  limit: number;
  isOverLimit: boolean;
}

export type BannerPreviewResult =
  // Nothing was pasted yet.
  | { status: "empty" }
  | { status: "invalid"; errors: string[]; size?: BannerPreviewSize }
  | { status: "unsupported_version"; size: BannerPreviewSize }
  | {
      status: "valid";
      // Carries the id typed in the panel.
      banner: PromoBanner;
      size: BannerPreviewSize;
      // The languages in `translations`, in payload order.
      languages: string[];
      // Per language, the English strings that have no translation.
      missingTranslations: Record<string, string[]>;
    };

/** The length of a string in UTF-8 bytes. */
export const getUtf8ByteLength = (text: string): number => {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      // A surrogate pair is one 4-byte character.
      bytes += 4;
      index += 1;
    } else {
      bytes += 3;
    }
  }

  return bytes;
};

const formatError = (error: BannerValidationError): string =>
  error.path ? `${error.path}: ${error.message}` : error.message;

/**
 * Every piece of English text in a payload, in the order the validator
 * reads them. It runs the validator's own walk, so a text field added to
 * the schema is picked up here with no change.
 */
export const collectBannerTexts = (
  payload: unknown,
  allowedImageHosts: readonly string[],
): string[] => {
  // Read as the version the payload declares, as the validator does. Only a
  // payload the validator accepted reaches here, so the version is usable.
  const declared =
    typeof payload === "object" && payload !== null
      ? (payload as { schema_version?: unknown }).schema_version
      : undefined;
  const ctx = createContext(
    { allowedImageHosts },
    typeof declared === "number"
      ? declared
      : Math.max(...SUPPORTED_SCHEMA_VERSIONS),
  );
  checkNode(ctx, payloadShape, payload, "");

  return [...ctx.texts];
};

/**
 * Checks what a publisher pasted into the preview panel: the same
 * validation the app runs on a live flag, the payload's size against the
 * limit Amplitude accepts, and which strings each language leaves
 * untranslated.
 *
 * @param bannerId - The id the flag would have, without its prefix
 * @param json - The pasted payload
 * @param allowedImageHosts - The image hosts this build accepts
 */
export const checkBannerPreview = (
  bannerId: string,
  json: string,
  allowedImageHosts: readonly string[],
): BannerPreviewResult => {
  if (json.trim() === "") {
    return { status: "empty" };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(json);
  } catch (error) {
    return {
      status: "invalid",
      errors: [
        `payload: is not valid JSON (${
          error instanceof Error ? error.message : String(error)
        })`,
      ],
    };
  }

  // Sized as it would be stored: without the pasted whitespace.
  const bytes = getUtf8ByteLength(JSON.stringify(payload));
  const size: BannerPreviewSize = {
    bytes,
    limit: PROMO_BANNER_MAX_PAYLOAD_BYTES,
    isOverLimit: bytes > PROMO_BANNER_MAX_PAYLOAD_BYTES,
  };

  const result = validateBannerPayload(bannerId, payload, {
    allowedImageHosts,
  });

  if (result.status === "unsupported_version") {
    return { status: "unsupported_version", size };
  }
  if (result.status === "invalid") {
    return {
      status: "invalid",
      errors: result.errors.map(formatError),
      size,
    };
  }

  const texts = collectBannerTexts(payload, allowedImageHosts);
  const languages = Object.keys(result.banner.translations);
  const missingTranslations: Record<string, string[]> = {};
  languages.forEach((language) => {
    const block = result.banner.translations[language];
    missingTranslations[language] = texts.filter(
      (text) => block[text] === undefined,
    );
  });

  return {
    status: "valid",
    banner: result.banner,
    size,
    languages,
    missingTranslations,
  };
};
