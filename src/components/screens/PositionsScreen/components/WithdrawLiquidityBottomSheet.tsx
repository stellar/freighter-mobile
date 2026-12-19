import { BottomSheetModal } from "@gorhom/bottom-sheet";
import BottomSheet from "components/BottomSheet";
import { BottomSheetHeader } from "components/BottomSheetHeader";
import { Button } from "components/sds/Button";
import { Text } from "components/sds/Typography";
import { NO_FIAT_VALUE } from "helpers/formatAmount";
import useAppTranslation from "hooks/useAppTranslation";
import React, { useCallback, useRef, useState } from "react";
import { View } from "react-native";
import { trackEarnWithdrawLimitedInfoOpened } from "services/analytics/earn";

/**
 * Which sheet explains a withdrawal: part of the token can be withdrawn
 * ("limited"), none of it can ("unavailable"), or either of those in a frozen
 * pool, which also takes no deposits ("restricted",
 * "restricted_unavailable").
 */
export type WithdrawInfoSheet =
  | "limited"
  | "unavailable"
  | "restricted"
  | "restricted_unavailable";

/** The screen a withdrawal's sheet was opened from. */
export type WithdrawInfoSource =
  | "pool_screen"
  | "token_screen"
  | "amount_screen"
  | "review";

/** What `useWithdrawLiquiditySheet`'s `open` shows, and where from. */
export type WithdrawInfoSheetParams = {
  sheet: WithdrawInfoSheet;
  source: WithdrawInfoSource;
  poolId: string;
  /** The token's code; null for a sheet about the whole pool. */
  assetCode: string | null;
  /** The position, e.g. "500.12 USDC", for the limited and unavailable sheets. */
  totalText?: string;
  /** What can be withdrawn of it now, e.g. "280 USDC". */
  availableText?: string;
};

/** Each sheet's copy, under `earnWithdraw.sheet`. */
const SHEET_COPY_KEYS: Record<
  WithdrawInfoSheet,
  "limited" | "unavailable" | "restricted" | "restrictedUnavailable"
> = {
  limited: "limited",
  unavailable: "unavailable",
  restricted: "restricted",
  restricted_unavailable: "restrictedUnavailable",
};

export interface WithdrawLiquidityBottomSheetProps {
  sheet: WithdrawInfoSheet;
  /** The position; the limited and unavailable sheets show "--" without it. */
  totalText?: string;
  /** What can be withdrawn of the position now. */
  availableText?: string;
  onClose: () => void;
}

/** One label and amount on the sheet's card. */
const AmountRow: React.FC<{ label: string; value: string; testID: string }> = ({
  label,
  value,
  testID,
}) => (
  <View className="flex-row items-center justify-between gap-[12px]">
    <Text sm secondary>
      {label}
    </Text>
    <Text sm semiBold primary testID={testID}>
      {value}
    </Text>
  </View>
);

/**
 * Why a token can be withdrawn only in part, or not at all, alone or in a
 * frozen pool, and what that means for the funds that stay. The limited and
 * unavailable sheets also show the position and what can be withdrawn of it
 * now. Its one button, Got it, only closes it. A "Learn more" link is left
 * out until it has somewhere to go, as on the frozen-pool sheet.
 */
export const WithdrawLiquidityBottomSheet: React.FC<
  WithdrawLiquidityBottomSheetProps
> = ({ sheet, totalText, availableText, onClose }) => {
  const { t } = useAppTranslation();
  const copy = SHEET_COPY_KEYS[sheet];
  const showsAmounts = sheet === "limited" || sheet === "unavailable";

  return (
    <View className="gap-[24px]" testID="withdraw-liquidity-sheet">
      <BottomSheetHeader
        title={t(`earnWithdraw.sheet.${copy}.title`)}
        onClose={onClose}
        closeTestID="withdraw-liquidity-sheet-close"
      />

      <View className="gap-[8px]">
        <Text sm regular secondary>
          {t(`earnWithdraw.sheet.${copy}.intro`)}
        </Text>
        {showsAmounts ? (
          <View className="gap-[8px] rounded-[16px] bg-background-tertiary p-[16px]">
            <AmountRow
              label={t("earnWithdraw.sheet.totalPosition")}
              value={totalText ?? NO_FIAT_VALUE}
              testID="withdraw-liquidity-sheet-total"
            />
            <AmountRow
              label={t("earnWithdraw.sheet.availableToWithdraw")}
              value={availableText ?? NO_FIAT_VALUE}
              testID="withdraw-liquidity-sheet-available"
            />
          </View>
        ) : null}
        <Text sm regular secondary>
          <Text sm medium primary>
            {t(`earnWithdraw.sheet.${copy}.lead`)}
          </Text>{" "}
          {t(`earnWithdraw.sheet.${copy}.rest`)}
        </Text>
      </View>

      <Button
        secondary
        xl
        isFullWidth
        onPress={onClose}
        testID="withdraw-liquidity-sheet-action"
      >
        {t("earnPoolFrozen.sheet.gotIt")}
      </Button>
    </View>
  );
};

/**
 * The withdrawal sheet, for a screen to render once and open with
 * `useWithdrawLiquiditySheet`'s `open`, which says which sheet to show.
 */
export const WithdrawLiquiditySheet: React.FC<{
  modalRef: React.RefObject<BottomSheetModal | null>;
  params: WithdrawInfoSheetParams | null;
}> = ({ modalRef, params }) => {
  const handleClose = useCallback(() => {
    modalRef.current?.dismiss();
  }, [modalRef]);

  return (
    <BottomSheet
      modalRef={modalRef}
      bottomSheetModalProps={{ accessible: false }}
      customContent={
        params ? (
          <WithdrawLiquidityBottomSheet
            sheet={params.sheet}
            totalText={params.totalText}
            availableText={params.availableText}
            onClose={handleClose}
          />
        ) : null
      }
    />
  );
};

/**
 * The means to explain a withdrawal: the `modalRef` and `params` for the
 * screen's `WithdrawLiquiditySheet`, and `open`, which shows the sheet `params`
 * names and reports it. Every screen that explains a token's liquidity or a
 * restricted pool shares it: the pool and token screens, the amount screen
 * and Review.
 */
export const useWithdrawLiquiditySheet = () => {
  const modalRef = useRef<BottomSheetModal>(null);
  const [params, setParams] = useState<WithdrawInfoSheetParams | null>(null);

  const open = useCallback((next: WithdrawInfoSheetParams) => {
    trackEarnWithdrawLimitedInfoOpened({
      assetCode: next.assetCode,
      poolId: next.poolId,
      sheet: next.sheet,
      source: next.source,
    });
    setParams(next);
    modalRef.current?.present();
  }, []);

  return { modalRef, params, open };
};
