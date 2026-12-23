import { I18nManager, Platform } from "react-native";

// The module is mocked for every test (see jest.setup.js). These tests run
// the real one, through its Android path: the iOS path reads a native
// module that jest does not have, and the parsing after it is shared.
const { getDeviceLanguage, getRawDeviceLanguage } = jest.requireActual<
  typeof import("helpers/localeUtils")
>("helpers/localeUtils");

const setAndroidLocale = (localeIdentifier: string | undefined) => {
  Platform.OS = "android";
  jest
    .spyOn(I18nManager, "getConstants")
    .mockReturnValue({ localeIdentifier } as ReturnType<
      typeof I18nManager.getConstants
    >);
};

describe("localeUtils", () => {
  const originalOS = Platform.OS;

  afterEach(() => {
    Platform.OS = originalOS;
    jest.restoreAllMocks();
  });

  it("reads the language from an Android locale", () => {
    setAndroidLocale("pt_BR");
    expect(getRawDeviceLanguage()).toBe("pt");

    setAndroidLocale("EN-us");
    expect(getRawDeviceLanguage()).toBe("en");
  });

  it("does not cut a three-letter language down to another one", () => {
    // Filipino is not Finnish.
    setAndroidLocale("fil_PH");
    expect(getRawDeviceLanguage()).toBe("en");
  });

  it("falls back to English when the device reports no locale", () => {
    setAndroidLocale(undefined);
    expect(getRawDeviceLanguage()).toBe("en");
  });

  it("keeps a language the app does not ship, for remote text only", () => {
    setAndroidLocale("fr_FR");

    expect(getRawDeviceLanguage()).toBe("fr");
    // The app's own text has no French.
    expect(getDeviceLanguage()).toBe("en");
  });

  it("gives the app a language it ships", () => {
    setAndroidLocale("pt_PT");
    expect(getDeviceLanguage()).toBe("pt");
  });
});
