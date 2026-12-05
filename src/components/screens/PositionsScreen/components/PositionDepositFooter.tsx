import { FooterFade } from "components/layout/FooterFade";
import { PoolFrozenNotice } from "components/screens/EarnScreen/components/PoolFrozenNotice";
import { Button } from "components/sds/Button";
import { DEFAULT_PADDING } from "config/constants";
import { pxValue } from "helpers/dimensions";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React from "react";
import { LayoutChangeEvent, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * How far above the footer's first line the page color fades in: a frozen
 * pool's notice when there is one, otherwise Deposit, so the notice always
 * reads on the page color.
 */
const FADE_HEIGHT = 48;

interface PositionDepositFooterProps {
  /** The pool takes no deposits: Deposit is disabled, under a line saying why. */
  isFrozen: boolean;
  /** The frozen line, which opens the reason. */
  onFrozenNoticePress: () => void;
  onDepositPress: () => void;
  /** The footer's size, for the content under it to pad its end by. */
  onLayout: (event: LayoutChangeEvent) => void;
  /** `<prefix>-cta` on the footer, `<prefix>-deposit` on Deposit. */
  testIDPrefix: string;
}

/**
 * A position screen's Deposit, pinned to the bottom over the content, which
 * scrolls under it and fades out above it. Withdraw is not offered yet, so
 * Deposit takes the whole width. While the pool is frozen, Deposit stays in
 * view, disabled, under a line saying why.
 */
export const PositionDepositFooter: React.FC<PositionDepositFooterProps> = ({
  isFrozen,
  onFrozenNoticePress,
  onDepositPress,
  onLayout,
  testIDPrefix,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const { bottom: bottomInset } = useSafeAreaInsets();
  const sidePadding = pxValue(DEFAULT_PADDING);

  return (
    <View
      className="absolute bottom-0 left-0 right-0"
      style={{ paddingTop: FADE_HEIGHT }}
      // The faded strip above the footer's first line still scrolls the
      // content under it.
      pointerEvents="box-none"
      onLayout={onLayout}
      testID={`${testIDPrefix}-cta`}
    >
      <FooterFade color={themeColors.base[0]} fadeHeight={FADE_HEIGHT} />
      {/* Takes the taps on the solid backdrop, beside and under Deposit, so
          they don't reach the content hidden behind it. Not collapsable: a
          flattened view takes no touches. */}
      <View
        className="items-center gap-[12px]"
        style={{
          paddingHorizontal: sidePadding,
          paddingBottom: bottomInset + sidePadding,
        }}
        collapsable={false}
      >
        {isFrozen ? <PoolFrozenNotice onPress={onFrozenNoticePress} /> : null}
        <Button
          secondary
          xl
          isFullWidth
          disabled={isFrozen}
          onPress={onDepositPress}
          testID={`${testIDPrefix}-deposit`}
        >
          {t("positions.deposit")}
        </Button>
      </View>
    </View>
  );
};
