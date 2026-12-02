import { PROMO_BANNER_MAX_PAYLOAD_BYTES } from "config/promoBanner";
import {
  FIXTURE_IMAGE_HOSTS,
  validPayload,
} from "helpers/promoBanner/fixtures";
import {
  checkBannerPreview,
  collectBannerTexts,
  getUtf8ByteLength,
  toPreviewBannerId,
} from "helpers/promoBannerPreview";

const check = (payload: unknown, bannerId = "ethena") =>
  checkBannerPreview(bannerId, JSON.stringify(payload), FIXTURE_IMAGE_HOSTS);

describe("promoBannerPreview", () => {
  it("gives a previewed banner an id no flag can have", () => {
    expect(toPreviewBannerId("ethena")).toBe("preview.ethena");
  });

  it("counts UTF-8 bytes", () => {
    expect(getUtf8ByteLength("abc")).toBe(3);
    expect(getUtf8ByteLength("ç")).toBe(2);
    expect(getUtf8ByteLength("€")).toBe(3);
    expect(getUtf8ByteLength("😀")).toBe(4);
  });

  it("collects every English string in the payload", () => {
    const texts = collectBannerTexts(validPayload, FIXTURE_IMAGE_HOSTS);

    expect(texts).toEqual(
      expect.arrayContaining([
        validPayload.card.title,
        validPayload.card.subtitle,
        validPayload.page?.hero.scroll_cue,
        validPayload.page?.items[0].description,
        validPayload.page?.items[0].buttons[0].label,
        validPayload.page?.footer_link?.label,
      ]),
    );
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("is empty before anything is pasted", () => {
    expect(checkBannerPreview("ethena", "  ", FIXTURE_IMAGE_HOSTS)).toEqual({
      status: "empty",
    });
  });

  it("accepts the sample payload", () => {
    const result = check(validPayload);

    expect(result.status).toBe("valid");
    if (result.status !== "valid") return;
    expect(result.banner.id).toBe("ethena");
    expect(result.size.limit).toBe(PROMO_BANNER_MAX_PAYLOAD_BYTES);
    expect(result.size.bytes).toBe(
      getUtf8ByteLength(JSON.stringify(validPayload)),
    );
    expect(result.size.isOverLimit).toBe(false);
  });

  it("lists every failed path of a broken payload", () => {
    const result = check({
      ...validPayload,
      card: { ...validPayload.card, title: "" },
      priority: "high",
      surprise: true,
    });

    expect(result.status).toBe("invalid");
    if (result.status !== "invalid") return;
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^card\.title: /),
        expect.stringMatching(/^priority: /),
        expect.stringMatching(/^surprise: /),
      ]),
    );
    expect(result.size).toBeDefined();
  });

  it("reports text that is not JSON", () => {
    const result = checkBannerPreview("ethena", "{ nope", FIXTURE_IMAGE_HOSTS);

    expect(result.status).toBe("invalid");
    if (result.status !== "invalid") return;
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/^payload: is not valid JSON/);
  });

  it("rejects an id a flag could not have", () => {
    const result = check(validPayload, "Bad-Id");

    expect(result.status).toBe("invalid");
    if (result.status !== "invalid") return;
    expect(result.errors).toEqual([expect.stringMatching(/^flag name: /)]);
  });

  it("applies the same image hosts as a live flag", () => {
    const result = checkBannerPreview(
      "ethena",
      JSON.stringify(validPayload),
      [],
    );

    expect(result.status).toBe("invalid");
    if (result.status !== "invalid") return;
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/icon_url: host not allowed$/),
      ]),
    );
  });

  it("says when a newer schema_version would be hidden without an alert", () => {
    expect(check({ ...validPayload, schema_version: 3 }).status).toBe(
      "unsupported_version",
    );
  });

  it("flags a payload over the size limit", () => {
    const result = check({
      ...validPayload,
      card: {
        ...validPayload.card,
        subtitle: "x".repeat(PROMO_BANNER_MAX_PAYLOAD_BYTES),
      },
    });

    // Size is reported whatever else the validator says about the payload.
    expect(result.status).not.toBe("empty");
    expect("size" in result && result.size?.isOverLimit).toBe(true);
  });

  it("lists, per language, the strings with no translation", () => {
    const result = check({
      ...validPayload,
      translations: {
        pt: { [validPayload.card.title]: "Conheça a Ethena na Stellar" },
        es: {},
      },
    });

    expect(result.status).toBe("valid");
    if (result.status !== "valid") return;
    const texts = collectBannerTexts(validPayload, FIXTURE_IMAGE_HOSTS);
    expect(result.languages).toEqual(["pt", "es"]);
    expect(result.missingTranslations.pt).not.toContain(
      validPayload.card.title,
    );
    expect(result.missingTranslations.pt).toHaveLength(texts.length - 1);
    expect(result.missingTranslations.es).toEqual(texts);
  });

  it("finds nothing missing when a language covers every string", () => {
    const texts = collectBannerTexts(validPayload, FIXTURE_IMAGE_HOSTS);
    const result = check({
      ...validPayload,
      translations: {
        pt: Object.fromEntries(texts.map((text) => [text, `pt ${text}`])),
      },
    });

    expect(result.status === "valid" && result.missingTranslations.pt).toEqual(
      [],
    );
  });

  describe("schema version 2", () => {
    const RECIPIENT =
      "GA6SXIZIKLJHCZI2KEOBEUUOFMM4JUPPM2UTWX6STAWT25JWIEUFIMFF";
    const prefilledSend = {
      type: "screen",
      screen: "send",
      params: { amount: "12.5", recipient: RECIPIENT },
    };
    const withPrefill = (schemaVersion: number) => ({
      schema_version: schemaVersion,
      card: { title: "Send a tip" },
      action: prefilledSend,
    });

    it("accepts a prefilled Send in a version 2 payload", () => {
      const result = check(withPrefill(2));

      expect(result.status).toBe("valid");
      if (result.status !== "valid") return;
      expect(result.banner.action).toEqual(prefilledSend);
    });

    it("lists a field that needs a newer version like any other error", () => {
      const result = check(withPrefill(1));

      expect(result.status).toBe("invalid");
      if (result.status !== "invalid") return;
      expect(result.errors).toEqual(
        expect.arrayContaining([
          "action.params.amount: needs schema_version 2",
          "action.params.recipient: needs schema_version 2",
        ]),
      );
    });

    it("still finds the untranslated strings of a version 2 payload", () => {
      const result = check({
        ...validPayload,
        schema_version: 2,
        translations: { pt: {} },
      });

      expect(result.status).toBe("valid");
      if (result.status !== "valid") return;
      expect(result.missingTranslations.pt).toEqual(
        collectBannerTexts(
          { ...validPayload, schema_version: 2 },
          FIXTURE_IMAGE_HOSTS,
        ),
      );
      expect(result.missingTranslations.pt).toContain(validPayload.card.title);
    });
  });
});
