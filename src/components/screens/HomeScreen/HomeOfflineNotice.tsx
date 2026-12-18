import { AlertCard } from "components/AlertCard";
import { DEFAULT_PADDING } from "config/constants";
import { useNetworkStore } from "ducks/networkInfo";
import { pxValue } from "helpers/dimensions";
import useAppTranslation from "hooks/useAppTranslation";
import React from "react";
import { View } from "react-native";

/**
 * Tells Home's reader the figures on screen may be out of date while the
 * device is offline. Renders nothing once the connection is back.
 */
export const HomeOfflineNotice: React.FC = () => {
  const { t } = useAppTranslation();
  const isOffline = useNetworkStore((state) => state.isOffline);

  if (!isOffline) {
    return null;
  }

  return (
    <View
      testID="home-offline-notice"
      style={{
        paddingHorizontal: pxValue(DEFAULT_PADDING),
        marginBottom: pxValue(16),
      }}
    >
      <AlertCard
        hasIcon
        message={t("home.offline")}
        testID="home-offline-notice-card"
      />
    </View>
  );
};
