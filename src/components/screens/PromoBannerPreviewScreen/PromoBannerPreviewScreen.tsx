import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ShowcasePageView } from "components/promoBanner/ShowcasePageView";
import { PROMO_BANNER_PAGE_FADE_MS } from "components/promoBanner/useHeroEntrance";
import { ROOT_NAVIGATOR_ROUTES, RootStackParamList } from "config/routes";
import { usePromoBannerPreviewStore } from "ducks/promoBannerPreview";
import { BannerAction } from "helpers/promoBanner";
import { getBannerActionDestination } from "helpers/promoBannerActions";
import useAppTranslation from "hooks/useAppTranslation";
import { BannerLanguageContext } from "hooks/useBannerText";
import React, { useCallback, useEffect } from "react";
import { Alert } from "react-native";

type PromoBannerPreviewScreenProps = NativeStackScreenProps<
  RootStackParamList,
  typeof ROOT_NAVIGATOR_ROUTES.PROMO_BANNER_PREVIEW_SCREEN
>;

/**
 * The expanded page of the banner pasted into the debug sheet, drawn with
 * the real page component in the language the preview has selected. The
 * route exists only in development builds. Buttons name what they would
 * open and go nowhere, and no engagement event is sent.
 */
export const PromoBannerPreviewScreen: React.FC<
  PromoBannerPreviewScreenProps
> = ({ navigation }) => {
  const { t } = useAppTranslation();
  const banner = usePromoBannerPreviewStore((state) => state.banner);
  const language = usePromoBannerPreviewStore((state) => state.language);
  const hasPage = !!banner?.page;

  useEffect(() => {
    if (!hasPage && navigation.canGoBack()) {
      navigation.goBack();
    }
  }, [hasPage, navigation]);

  const handleClose = useCallback(() => navigation.goBack(), [navigation]);
  const handleAction = useCallback(
    (action: BannerAction, ctaId: string) => {
      Alert.alert(
        t("debug.bannerPreview.actionAlertTitle"),
        t("debug.bannerPreview.actionAlertMessage", {
          ctaId,
          destination: getBannerActionDestination(action),
        }),
      );
    },
    [t],
  );

  if (!banner?.page) {
    return null;
  }

  return (
    <BannerLanguageContext.Provider value={language}>
      <ShowcasePageView
        banner={banner}
        page={banner.page}
        onClose={handleClose}
        onAction={handleAction}
        entranceDelayMs={PROMO_BANNER_PAGE_FADE_MS}
      />
    </BannerLanguageContext.Provider>
  );
};
