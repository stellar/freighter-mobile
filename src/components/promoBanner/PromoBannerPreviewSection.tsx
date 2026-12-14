import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { PromoBannerCard } from "components/promoBanner/PromoBannerCard";
import { Button } from "components/sds/Button";
import { Input } from "components/sds/Input";
import { Textarea } from "components/sds/Textarea";
import { Text } from "components/sds/Typography";
import { PROMO_BANNER_IMAGE_HOSTS } from "config/promoBanner";
import { ROOT_NAVIGATOR_ROUTES, RootStackParamList } from "config/routes";
import { usePromoBannerPreviewStore } from "ducks/promoBannerPreview";
import { getBannerActionDestination } from "helpers/promoBannerActions";
import {
  BannerPreviewResult,
  checkBannerPreview,
  toPreviewBannerId,
} from "helpers/promoBannerPreview";
import {
  registerBannerTranslations,
  unregisterBannerTranslations,
} from "helpers/promoBannerText";
import useAppTranslation from "hooks/useAppTranslation";
import { BannerLanguageContext } from "hooks/useBannerText";
import useColors from "hooks/useColors";
import React, { useCallback, useEffect, useState } from "react";
import { View } from "react-native";

const ENGLISH = "en";

interface PromoBannerPreviewSectionProps {
  // Closes the debug sheet before the page preview opens over Home.
  onOpenPage: () => void;
}

/**
 * The debug sheet's banner preview. A publisher pastes a payload and sees
 * what the app would do with it as a live flag: every validation error, the
 * payload's size against the limit, the strings each language leaves
 * untranslated, and the real card and page drawn from it. Nothing here
 * reaches Home, storage or analytics.
 */
export const PromoBannerPreviewSection: React.FC<
  PromoBannerPreviewSectionProps
> = ({ onOpenPage }) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const setPreview = usePromoBannerPreviewStore((state) => state.setPreview);
  const language = usePromoBannerPreviewStore((state) => state.language);
  const setLanguage = usePromoBannerPreviewStore((state) => state.setLanguage);
  const [bannerId, setBannerId] = useState("");
  const [json, setJson] = useState("");
  const [result, setResult] = useState<BannerPreviewResult>({
    status: "empty",
  });

  // The banner as the preview draws it: under an id no live banner has.
  const previewBanner =
    result.status === "valid"
      ? { ...result.banner, id: toPreviewBannerId(result.banner.id) }
      : null;
  const previewBannerId = previewBanner?.id;

  // Registered while it is shown, then handed to the store for the page
  // preview route. The page preview keeps the registration alive after the
  // sheet closes, so nothing is removed here on unmount.
  useEffect(() => {
    if (result.status !== "valid") {
      return;
    }
    const banner = {
      ...result.banner,
      id: toPreviewBannerId(result.banner.id),
    };
    registerBannerTranslations(banner);
    setPreview(banner);
  }, [result, setPreview]);

  const handleCheck = useCallback(() => {
    if (previewBannerId) {
      unregisterBannerTranslations(previewBannerId);
    }
    const next = checkBannerPreview(
      bannerId.trim(),
      json,
      PROMO_BANNER_IMAGE_HOSTS,
    );
    if (next.status !== "valid") {
      setPreview(null);
    } else if (language !== ENGLISH && !next.languages.includes(language)) {
      setLanguage(ENGLISH);
    }
    setResult(next);
  }, [bannerId, json, language, previewBannerId, setLanguage, setPreview]);

  const handleClear = useCallback(() => {
    if (previewBannerId) {
      unregisterBannerTranslations(previewBannerId);
    }
    setBannerId("");
    setJson("");
    setLanguage(ENGLISH);
    setPreview(null);
    setResult({ status: "empty" });
  }, [previewBannerId, setLanguage, setPreview]);

  const handleOpenPage = useCallback(() => {
    onOpenPage();
    navigation.navigate(ROOT_NAVIGATOR_ROUTES.PROMO_BANNER_PREVIEW_SCREEN);
  }, [navigation, onOpenPage]);

  const size = result.status !== "empty" ? result.size : undefined;

  return (
    <View className="gap-3 mb-4" testID="promo-banner-preview">
      <Text lg medium>
        {t("debug.bannerPreview.title")}
      </Text>
      <Text xs color={themeColors.text.secondary}>
        {t("debug.bannerPreview.description")}
      </Text>

      <Input
        testID="promo-banner-preview-id"
        placeholder={t("debug.bannerPreview.idPlaceholder")}
        value={bannerId}
        onChangeText={setBannerId}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Textarea
        testID="promo-banner-preview-json"
        placeholder={t("debug.bannerPreview.payloadPlaceholder")}
        value={json}
        onChangeText={setJson}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
      />

      <View className="flex flex-row gap-2">
        <Button
          variant="tertiary"
          sm
          onPress={handleCheck}
          disabled={json.trim() === ""}
          testID="promo-banner-preview-check"
        >
          {t("debug.bannerPreview.check")}
        </Button>
        <Button
          variant="secondary"
          sm
          onPress={handleClear}
          testID="promo-banner-preview-clear"
        >
          {t("debug.bannerPreview.clear")}
        </Button>
      </View>

      {size !== undefined && (
        <Text
          xs
          testID="promo-banner-preview-size"
          color={
            size.isOverLimit
              ? themeColors.status.error
              : themeColors.text.secondary
          }
        >
          {t(
            size.isOverLimit
              ? "debug.bannerPreview.sizeOverLimit"
              : "debug.bannerPreview.size",
            { bytes: size.bytes, limit: size.limit },
          )}
        </Text>
      )}

      {result.status === "unsupported_version" && (
        <Text xs color={themeColors.status.warning}>
          {t("debug.bannerPreview.unsupportedVersion")}
        </Text>
      )}

      {result.status === "invalid" && (
        <View className="gap-1" testID="promo-banner-preview-errors">
          <Text xs color={themeColors.status.error}>
            {t("debug.bannerPreview.invalid")}
          </Text>
          {result.errors.map((error) => (
            <Text key={error} xs color={themeColors.status.error}>
              • {error}
            </Text>
          ))}
        </View>
      )}

      {result.status === "valid" && previewBanner && (
        <View className="gap-3">
          <Text xs color={themeColors.status.success}>
            {t("debug.bannerPreview.valid")}
          </Text>

          {result.languages.length > 0 && (
            <View className="gap-2">
              <Text xs color={themeColors.text.secondary}>
                {t("debug.bannerPreview.language")}
              </Text>
              <View className="flex flex-row gap-2 flex-wrap">
                {[
                  ENGLISH,
                  ...result.languages.filter((l) => l !== ENGLISH),
                ].map((code) => (
                  <Button
                    key={code}
                    variant={code === language ? "primary" : "secondary"}
                    sm
                    onPress={() => setLanguage(code)}
                    testID={`promo-banner-preview-language-${code}`}
                  >
                    {code}
                  </Button>
                ))}
              </View>
              {result.languages.map((code) => {
                const missing = result.missingTranslations[code];

                return (
                  <View
                    key={code}
                    className="gap-1"
                    testID={`promo-banner-preview-missing-${code}`}
                  >
                    <Text
                      xs
                      color={
                        missing.length > 0
                          ? themeColors.status.warning
                          : themeColors.text.secondary
                      }
                    >
                      {missing.length > 0
                        ? t("debug.bannerPreview.missingTranslations", {
                            language: code,
                            total: missing.length,
                          })
                        : t("debug.bannerPreview.allTranslated", {
                            language: code,
                          })}
                    </Text>
                    {missing.map((text) => (
                      <Text key={text} xs color={themeColors.text.secondary}>
                        • {text}
                      </Text>
                    ))}
                  </View>
                );
              })}
            </View>
          )}

          <Text xs color={themeColors.text.secondary}>
            {t("debug.bannerPreview.card")}
          </Text>
          <BannerLanguageContext.Provider value={language}>
            {/* The real card. Its tap and its ✕ do nothing here. */}
            <PromoBannerCard
              banner={previewBanner}
              onPress={() => {}}
              onDismiss={() => {}}
            />
          </BannerLanguageContext.Provider>

          {previewBanner.page ? (
            <Button
              tertiary
              md
              isFullWidth
              onPress={handleOpenPage}
              testID="promo-banner-preview-open-page"
            >
              {t("debug.bannerPreview.openPage")}
            </Button>
          ) : (
            previewBanner.action && (
              <Text xs color={themeColors.text.secondary}>
                {t("debug.bannerPreview.noPage", {
                  destination: getBannerActionDestination(previewBanner.action),
                })}
              </Text>
            )
          )}
        </View>
      )}
    </View>
  );
};
