import { BottomSheetModal } from "@gorhom/bottom-sheet";
import BottomSheet from "components/BottomSheet";
import { PinnedBottomSheetHeader } from "components/BottomSheetHeader";
import {
  NotPreviewedCall,
  StateChangeTone,
} from "components/StateChanges/types";
import { Banner } from "components/sds/Banner";
import { Text } from "components/sds/Typography";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React, { useCallback } from "react";
import { View } from "react-native";

interface CallsNotPreviewedBannerProps {
  count: number;
  /** Opens the sheet that lists the calls. */
  onPress: () => void;
}

/** The warning that the request allows calls the simulation did not use. */
export const CallsNotPreviewedBanner: React.FC<
  CallsNotPreviewedBannerProps
> = ({ count, onPress }) => {
  const { t } = useAppTranslation();

  return (
    <Banner
      variant="error"
      text={
        count === 1
          ? t("stateChanges.callNotPreviewed")
          : t("stateChanges.callsNotPreviewed", { count })
      }
      onPress={onPress}
      className="border border-red-6"
      testID="calls-not-previewed-banner"
    />
  );
};

const CallView: React.FC<{ call: NotPreviewedCall }> = ({ call }) => {
  const { themeColors } = useColors();

  return (
    <View
      className="bg-background-tertiary rounded-[16px] px-[16px] py-[12px] gap-[8px]"
      testID="not-previewed-call"
    >
      <Text md medium primary>
        {call.title}
      </Text>
      {call.rows.map((row) => (
        <View
          key={row.label}
          className="flex-row items-start justify-between gap-[8px]"
        >
          <Text md medium secondary>
            {row.label}
          </Text>
          <View className="flex-1 items-end">
            <Text
              md
              medium
              color={
                row.tone === StateChangeTone.NEGATIVE
                  ? themeColors.status.error
                  : themeColors.text.primary
              }
              textAlign="right"
            >
              {row.text}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
};

interface CallsNotPreviewedSheetProps {
  /** The ref the sheet opens and closes through. */
  modalRef: React.RefObject<BottomSheetModal | null>;
  calls: NotPreviewedCall[];
}

/** The "Not previewed" sheet: one box per call the simulation did not use. */
export const CallsNotPreviewedSheet: React.FC<CallsNotPreviewedSheetProps> = ({
  modalRef,
  calls,
}) => {
  const { t } = useAppTranslation();

  const renderHeader = useCallback(
    () => (
      <PinnedBottomSheetHeader
        title={t("stateChanges.notPreviewed.title")}
        layout="centered"
        spaceBelow={16}
        onBack={() => modalRef.current?.dismiss()}
        backTestID="calls-not-previewed-back-button"
      />
    ),
    [modalRef, t],
  );

  return (
    <BottomSheet
      modalRef={modalRef}
      scrollable
      enablePanDownToClose={false}
      scrollViewHeaderComponent={renderHeader}
      customContent={
        <View className="w-full gap-[12px]" testID="calls-not-previewed-sheet">
          <Text md secondary>
            {t("stateChanges.notPreviewed.description")}
          </Text>
          {calls.map((call) => (
            <CallView key={call.key} call={call} />
          ))}
        </View>
      }
    />
  );
};
