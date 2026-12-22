import { images } from "assets/images";
import { InlineAddButton } from "components/InlineAddButton";
import { PositionWarningAlert } from "components/screens/PositionsScreen/components/PositionWarningAlert";
import { DEFAULT_PADDING } from "config/constants";
import { DEFAULT_COLOR_SCHEME } from "config/theme";
import { pxValue } from "helpers/dimensions";
import useAppTranslation from "hooks/useAppTranslation";
import React from "react";
import { Image, View, useColorScheme } from "react-native";

export type HomeErrorTab = "tokens" | "positions" | "collectibles";

/**
 * Each blurred sample's @1x size in points: the sample (354pt wide) plus the
 * blur's 8pt fade on every side. The image is drawn at this aspect ratio,
 * 16pt wider than the content (a wrapper with -8pt margins), so the sample's visible edge
 * lines up with the notice and the entry button.
 */
const BLURRED_SAMPLE_SIZE: Record<
  HomeErrorTab,
  { width: number; height: number }
> = {
  tokens: { width: 370, height: 173 },
  positions: { width: 370, height: 102 },
  collectibles: { width: 370, height: 245 },
};

const BLUR_FADE = 8;

const getSampleSource = (tab: HomeErrorTab, isLight: boolean) => {
  switch (tab) {
    case "tokens":
      return isLight
        ? images.homeTabErrorTokensLight
        : images.homeTabErrorTokensDark;
    case "positions":
      return isLight
        ? images.homeTabErrorPositionsLight
        : images.homeTabErrorPositionsDark;
    default:
      return isLight
        ? images.homeTabErrorCollectiblesLight
        : images.homeTabErrorCollectiblesDark;
  }
};

const noop = () => undefined;

interface HomeTabErrorPanelProps {
  tab: HomeErrorTab;
  /**
   * The tab's entry button ("Add token", "Deposit", "Add collectible"),
   * shown disabled under the sample. Without it there is no button.
   */
  entryLabel?: string;
}

/**
 * What a Home tab shows when its data never loaded for this account and
 * network: a warning notice over a blurred, non-interactive sample of the
 * tab, and the tab's entry button disabled under it. A static image, light or
 * dark by the app's theme, because Android can't blur what is behind a view.
 *
 * The tabs Tokens and Positions pad their own sides; Collectibles' content is
 * full width, so its panel insets itself.
 */
export const HomeTabErrorPanel: React.FC<HomeTabErrorPanelProps> = ({
  tab,
  entryLabel,
}) => {
  const { t } = useAppTranslation();
  const isLight = (useColorScheme() ?? DEFAULT_COLOR_SCHEME) === "light";
  const { width, height } = BLURRED_SAMPLE_SIZE[tab];
  const testID = `home-tab-error-${tab}`;

  return (
    <View
      className="gap-[12px]"
      style={
        tab === "collectibles"
          ? { paddingHorizontal: pxValue(DEFAULT_PADDING) }
          : undefined
      }
      testID={testID}
    >
      <PositionWarningAlert
        title={t(`home.tabError.${tab}.title`)}
        body={t(`home.tabError.${tab}.body`)}
        testID={`${testID}-notice`}
      />
      {/* A static asset's own width and height go in front of the Image's
          style, so the width is set explicitly here and the image fills the
          wrapper, which the negative margins widen past the content. */}
      <View
        style={{ marginVertical: -BLUR_FADE, marginHorizontal: -BLUR_FADE }}
        testID={`${testID}-sample-frame`}
      >
        <Image
          source={getSampleSource(tab, isLight)}
          resizeMode="contain"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: "100%",
            height: undefined,
            aspectRatio: width / height,
          }}
          testID={`${testID}-sample`}
        />
      </View>
      {entryLabel ? (
        <InlineAddButton
          label={entryLabel}
          onPress={noop}
          disabled
          testID={`${testID}-entry`}
        />
      ) : null}
    </View>
  );
};
