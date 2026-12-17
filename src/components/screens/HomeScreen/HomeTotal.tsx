import Icon from "components/sds/Icon";
import Shimmer from "components/sds/Shimmer";
import { Display, DISPLAY_SIZES } from "components/sds/Typography";
import { fsValue, pxValue } from "helpers/dimensions";
import { NO_FIAT_TOTAL, formatFiatAmount } from "helpers/formatAmount";
import { HomeTotal as HomeTotalData } from "helpers/homeTotal";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import useIsReduceMotionEnabled from "hooks/useIsReduceMotionEnabled";
import React, { useEffect } from "react";
import { TouchableOpacity, View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

// Display lg's -4% letter spacing. React Native takes the spacing in points,
// so it is a fraction of the font size.
const DISPLAY_LG_LETTER_SPACING = -0.04;

const SPINNER_SIZE = 18;
const SPINNER_BORDER = 2;
const SPINNER_PERIOD_MS = 1000;
const MARKER_SIZE = 20;
const SHIMMER_WIDTH = 160;

interface RingSpinnerProps {
  color: string;
}

/**
 * A ring with one open side, turning. Under reduced motion it stays still:
 * its presence, not its turning, says something is loading.
 */
const RingSpinner: React.FC<RingSpinnerProps> = ({ color }) => {
  const isReduceMotionEnabled = useIsReduceMotionEnabled();
  const rotation = useSharedValue(0);

  useEffect(() => {
    if (isReduceMotionEnabled) {
      return undefined;
    }
    rotation.value = withRepeat(
      withTiming(360, { duration: SPINNER_PERIOD_MS, easing: Easing.linear }),
      -1,
    );
    return () => {
      cancelAnimation(rotation);
      rotation.value = 0;
    };
  }, [isReduceMotionEnabled, rotation]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  return (
    <Animated.View
      testID="home-total-spinner"
      style={[
        {
          width: pxValue(SPINNER_SIZE),
          height: pxValue(SPINNER_SIZE),
          borderRadius: pxValue(SPINNER_SIZE) / 2,
          borderWidth: SPINNER_BORDER,
          borderColor: color,
          borderTopColor: "transparent",
        },
        animatedStyle,
      ]}
    />
  );
};

export interface HomeTotalProps {
  total: HomeTotalData;
  /** Opens the Balance information sheet; only the partial looks are pressable. */
  onInfoPress: () => void;
}

/**
 * The Home hero: the total as one of its looks. It fills a box fixed at the
 * Display lg line height, so swapping looks never moves what sits below.
 */
export const HomeTotal: React.FC<HomeTotalProps> = React.memo(
  ({ total, onInfoPress }) => {
    const { t } = useAppTranslation();
    const { themeColors } = useColors();
    const boxHeight = fsValue(DISPLAY_SIZES.lg.lineHeight);

    if (total.look === "loading") {
      return (
        <View
          className="w-full px-[16px] items-center justify-center"
          style={{ height: boxHeight }}
          accessibilityState={{ busy: true }}
        >
          <Shimmer
            testID="home-total-shimmer"
            width={pxValue(SHIMMER_WIDTH)}
            height={boxHeight}
          />
        </View>
      );
    }

    const isMuted = total.look !== "complete";
    const isLoading = total.look === "partialLoading";
    const amountText = total.totalUsd
      ? formatFiatAmount(total.totalUsd)
      : NO_FIAT_TOTAL;

    // One line only: the box is fixed to it, so a long total that wrapped
    // would spill onto the action tiles. It shrinks to fit instead, down to 60%.
    const amount = (
      <Display
        lg
        semiBold
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        color={isMuted ? themeColors.text.secondary : themeColors.text.primary}
        testID="home-total-amount"
        style={{
          letterSpacing:
            DISPLAY_LG_LETTER_SPACING * fsValue(DISPLAY_SIZES.lg.fontSize),
        }}
      >
        {amountText}
      </Display>
    );

    if (!isMuted) {
      return (
        <View
          className="w-full px-[16px] items-center justify-center"
          style={{ height: boxHeight }}
        >
          {amount}
        </View>
      );
    }

    return (
      <View
        className="w-full px-[16px] items-center justify-center"
        style={{ height: boxHeight }}
      >
        <TouchableOpacity
          testID="home-total-button"
          onPress={onInfoPress}
          accessibilityRole="button"
          accessibilityLabel={t("home.totalInfo.accessibilityLabel", {
            amount: amountText,
          })}
          accessibilityState={{ busy: isLoading }}
          className="flex-row items-center gap-[8px]"
          style={{ maxWidth: "100%" }}
        >
          <View style={{ flexShrink: 1 }}>{amount}</View>
          {isLoading ? (
            <RingSpinner color={themeColors.text.secondary} />
          ) : (
            <Icon.InfoCircle
              testID="home-total-info-marker"
              size={MARKER_SIZE}
              color={themeColors.text.secondary}
            />
          )}
        </TouchableOpacity>
      </View>
    );
  },
);

HomeTotal.displayName = "HomeTotal";

export default HomeTotal;
