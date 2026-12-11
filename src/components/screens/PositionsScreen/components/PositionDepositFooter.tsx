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
 * How far above the footer's first line the page color fades in: the line
 * above the buttons when there is one, otherwise the buttons, so the line
 * always reads on the page color.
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
  /**
   * `<prefix>-cta` on the footer, `<prefix>-deposit` on Deposit and
   * `<prefix>-withdraw-button` on Withdraw.
   */
  testIDPrefix: string;
  /**
   * Withdraw, beside Deposit or alone (see `isDepositOffered`). Without it,
   * Deposit takes the whole width.
   */
  withdraw?: {
    onPress: () => void;
    isDisabled: boolean;
    /** Shows the button's spinner, which also disables it. */
    isLoading?: boolean;
    /** Filled when it's the one action left; outlined beside Deposit. */
    isPrimary: boolean;
  };
  /**
   * With `withdraw`, whether Deposit sits beside it (default). Where Deposit
   * isn't offered, Withdraw stands alone, across the whole width.
   */
  isDepositOffered?: boolean;
  /**
   * The line above the buttons. When given, even as null, it takes the
   * frozen notice's place, so the screen picks the one line to show.
   */
  line?: React.ReactNode;
}

/**
 * A position screen's Deposit, and Withdraw beside it when offered, pinned to
 * the bottom over the content, which scrolls under them and fades out above
 * them. While the pool is frozen, Deposit stays in view, disabled, under a
 * line saying why, unless the screen gives a line of its own.
 */
export const PositionDepositFooter: React.FC<PositionDepositFooterProps> = ({
  isFrozen,
  onFrozenNoticePress,
  onDepositPress,
  onLayout,
  testIDPrefix,
  withdraw,
  isDepositOffered = true,
  line,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const { bottom: bottomInset } = useSafeAreaInsets();
  const sidePadding = pxValue(DEFAULT_PADDING);

  const frozenNotice = isFrozen ? (
    <PoolFrozenNotice onPress={onFrozenNoticePress} />
  ) : null;
  const depositButton = (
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
  );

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
      {/* Takes the taps on the solid backdrop, beside and under the buttons,
          so they don't reach the content hidden behind it. Not collapsable: a
          flattened view takes no touches. */}
      <View
        className="items-center gap-[12px]"
        style={{
          paddingHorizontal: sidePadding,
          paddingBottom: bottomInset + sidePadding,
        }}
        collapsable={false}
      >
        {line === undefined ? frozenNotice : line}
        {withdraw ? (
          <View className="w-full flex-row gap-[12px]">
            {isDepositOffered ? (
              <View className="flex-1">{depositButton}</View>
            ) : null}
            <View className="flex-1">
              <Button
                secondary={withdraw.isPrimary}
                tertiary={!withdraw.isPrimary}
                xl
                isFullWidth
                disabled={withdraw.isDisabled}
                isLoading={withdraw.isLoading}
                onPress={withdraw.onPress}
                testID={`${testIDPrefix}-withdraw-button`}
              >
                {t("earnWithdraw.withdraw")}
              </Button>
            </View>
          </View>
        ) : (
          depositButton
        )}
      </View>
    </View>
  );
};
