import { StateChangeTokenIcon } from "components/StateChanges/StateChangeTokenIcon";
import {
  StateChangeGroup,
  StateChangeRow,
  StateChangeRowLayout,
  StateChangeTone,
  StateChangeValue,
} from "components/StateChanges/types";
import Avatar from "components/sds/Avatar";
import { Text } from "components/sds/Typography";
import { NETWORKS } from "config/constants";
import useColors from "hooks/useColors";
import React from "react";
import { View } from "react-native";

const Divider: React.FC = () => (
  <View className="h-px w-full bg-border-primary" />
);

const ValueView: React.FC<{ value: StateChangeValue; network: NETWORKS }> = ({
  value,
  network,
}) => {
  const { themeColors } = useColors();

  let color = themeColors.text.primary;
  if (value.tone === StateChangeTone.POSITIVE)
    color = themeColors.status.success;
  if (value.tone === StateChangeTone.NEGATIVE) color = themeColors.status.error;

  return (
    <View className="gap-[4px] items-end">
      <View className="flex-row items-center justify-end gap-[4px]">
        {value.ownAccountAddress && (
          <Avatar
            size="sm"
            publicAddress={value.ownAccountAddress}
            hasDarkBackground
          />
        )}
        <Text md medium color={color} textAlign="right" numberOfLines={1}>
          {value.text}
        </Text>
        {value.token && (
          <StateChangeTokenIcon
            token={value.token}
            network={network}
            legitimacy={value.legitimacy}
          />
        )}
      </View>
      {!!value.secondary && (
        <Text sm secondary textAlign="right">
          {value.secondary}
        </Text>
      )}
    </View>
  );
};

const RowView: React.FC<{ row: StateChangeRow; network: NETWORKS }> = ({
  row,
  network,
}) => {
  switch (row.layout) {
    case StateChangeRowLayout.VALUES:
      return (
        <View className="flex-row items-start gap-[8px]">
          <Text md medium secondary>
            {row.label}
          </Text>
          <View className="flex-1 gap-[8px] items-end">
            {row.values.map((value, index) => (
              <ValueView
                // The values of a row have no id and never reorder.
                // eslint-disable-next-line react/no-array-index-key
                key={index}
                value={value}
                network={network}
              />
            ))}
          </View>
        </View>
      );

    case StateChangeRowLayout.STACKED:
      return (
        <View className="gap-[4px]">
          <Text md medium secondary>
            {row.label}
          </Text>
          <Text md medium primary>
            {row.text}
          </Text>
        </View>
      );

    case StateChangeRowLayout.DETAILS:
      return (
        <View className="gap-[12px]">
          <Text md medium secondary>
            {row.label}
          </Text>
          <Divider />
          {row.pairs.map((pair) => (
            <View
              key={pair.label}
              className="flex-row items-start justify-between gap-[8px]"
            >
              <Text md medium secondary>
                {pair.label}
              </Text>
              <View className="flex-1 items-end">
                <Text md medium primary textAlign="right">
                  {pair.text}
                </Text>
              </View>
            </View>
          ))}
        </View>
      );

    default:
      return null;
  }
};

interface StateChangeGroupViewProps {
  group: StateChangeGroup;
  network: NETWORKS;
}

/** One group of the state changes section: its rows, separated by dividers. */
export const StateChangeGroupView: React.FC<StateChangeGroupViewProps> = ({
  group,
  network,
}) => (
  <View
    className="bg-background-tertiary rounded-[16px] px-[16px] py-[12px] gap-[12px]"
    testID="state-changes-group"
  >
    {group.rows.map((row, index) => (
      // The rows of a group have no id and never reorder.
      // eslint-disable-next-line react/no-array-index-key
      <React.Fragment key={index}>
        {index > 0 && <Divider />}
        <RowView row={row} network={network} />
      </React.Fragment>
    ))}
  </View>
);
