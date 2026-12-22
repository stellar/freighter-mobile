import { StateChangeGroupView } from "components/StateChanges/StateChangeGroupView";
import { StateChangeGroup } from "components/StateChanges/types";
import { Banner } from "components/sds/Banner";
import Icon from "components/sds/Icon";
import Shimmer from "components/sds/Shimmer";
import { Text } from "components/sds/Typography";
import { NETWORKS } from "config/constants";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React, { useState } from "react";
import { TouchableOpacity, View } from "react-native";
import { StateChangesViewState } from "services/simulateStateChanges/types";

export enum StateChangesRequestType {
  TRANSACTION = "transaction",
  AUTH_ENTRY = "authEntry",
}

interface StateChangesSectionProps {
  state: StateChangesViewState;
  /** The groups to show when `state` is `CHANGES`. */
  groups: StateChangeGroup[];
  requestType: StateChangesRequestType;
  network: NETWORKS;
  /** The request's other warnings, shown with the section's own. */
  banners?: React.ReactNode;
}

const LoadingGroup: React.FC = () => (
  <View
    className="bg-background-tertiary rounded-[16px] px-[16px] py-[12px] flex-row items-start justify-between"
    testID="state-changes-loading"
  >
    <Shimmer width={102} height={24} />
    <View className="gap-[4px] items-end">
      <Shimmer width={146} height={24} />
      <Shimmer width={146} height={20} />
    </View>
  </View>
);

/**
 * The "Estimated changes" section of a sign view: the heading with its
 * notice, the warnings, and the changes in whichever state it is in.
 */
export const StateChangesSection: React.FC<StateChangesSectionProps> = ({
  state,
  groups,
  requestType,
  network,
  banners,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const [isNoticeOpen, setIsNoticeOpen] = useState(false);

  const isAuthEntry = requestType === StateChangesRequestType.AUTH_ENTRY;
  // Rows that all have nothing to show look the same to the user as no
  // rows.
  const hasGroups =
    state === StateChangesViewState.CHANGES && groups.length > 0;
  const hasNoRows =
    state === StateChangesViewState.NO_ROWS ||
    (state === StateChangesViewState.CHANGES && groups.length === 0);

  return (
    <View className="gap-[6px] w-full" testID="state-changes-section">
      <View className="z-10">
        {isNoticeOpen && (
          <View
            className="absolute bottom-full left-0 mb-[4px] max-w-[240px] rounded-[12px] px-[12px] py-[8px]"
            style={{ backgroundColor: themeColors.foreground.primary }}
            testID="state-changes-notice"
          >
            <Text sm medium color={themeColors.background.primary}>
              {t(
                isAuthEntry
                  ? "stateChanges.noticeAuthEntry"
                  : "stateChanges.notice",
              )}
            </Text>
          </View>
        )}
        <TouchableOpacity
          className="flex-row items-center gap-[4px] self-start"
          onPress={() => setIsNoticeOpen((isOpen) => !isOpen)}
          accessibilityRole="button"
          testID="state-changes-heading"
        >
          <Text sm medium secondary>
            {t("stateChanges.title")}
          </Text>
          <Icon.InfoCircle size={14} color={themeColors.text.secondary} />
        </TouchableOpacity>
      </View>

      <View className="gap-[8px]">
        {banners}

        {state === StateChangesViewState.MAY_FAIL && (
          <Banner
            variant="warning"
            text={t(
              isAuthEntry
                ? "stateChanges.mayFailAuthEntry"
                : "stateChanges.mayFail",
            )}
            showChevron={false}
            className="border border-amber-6"
            testID="state-changes-may-fail"
          />
        )}

        {state === StateChangesViewState.UNAVAILABLE && (
          <Banner
            variant="warning"
            text={t("stateChanges.unavailable")}
            showChevron={false}
            className="border border-amber-6"
            testID="state-changes-unavailable"
          />
        )}

        {state === StateChangesViewState.LOADING && <LoadingGroup />}

        {hasNoRows && (
          <View
            className="bg-background-tertiary rounded-[16px] px-[16px] py-[12px]"
            testID="state-changes-no-rows"
          >
            <Text md medium secondary>
              {t(
                isAuthEntry
                  ? "stateChanges.noRowsAuthEntry"
                  : "stateChanges.noRows",
              )}
            </Text>
          </View>
        )}

        {hasGroups && (
          <View className="gap-[12px]">
            {groups.map((group) => (
              <StateChangeGroupView
                key={group.key}
                group={group}
                network={network}
              />
            ))}
          </View>
        )}
      </View>
    </View>
  );
};
