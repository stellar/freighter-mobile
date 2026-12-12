import Icon from "components/sds/Icon";
import Tabs from "components/sds/Tabs";
import { Text } from "components/sds/Typography";
import {
  DevBackendEnvironment,
  getDevBackendV1Environment,
  getDevBackendV2Environment,
  setDevBackendV1Environment,
  setDevBackendV2Environment,
} from "config/devBackendConfig";
import {
  DEV_WITHDRAW_LIQUIDITY_MODES,
  DevWithdrawLiquidityMode,
  getDevWithdrawLiquidityMode,
  setDevWithdrawLiquidityMode,
} from "config/devWithdrawLiquidity";
import useAppTranslation from "hooks/useAppTranslation";
import useColors from "hooks/useColors";
import React, { useEffect, useState } from "react";
import { View } from "react-native";

/**
 * Developer Backend Configuration Component
 *
 * Allows devs and QA members to switch between PROD, STG, and DEV backend environments
 * for both Backend V1 and V2. Only visible in "Freighter Dev" builds.
 *
 * Backend selections are persisted in AsyncStorage and take effect after app restart.
 */
const DeveloperBackendConfig: React.FC = () => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();

  const [backendV1Env, setBackendV1Env] = useState<DevBackendEnvironment>(
    DevBackendEnvironment.DEV,
  );
  const [backendV2Env, setBackendV2Env] = useState<DevBackendEnvironment>(
    DevBackendEnvironment.DEV,
  );

  const [withdrawLiquidityMode, setWithdrawLiquidityMode] =
    useState<DevWithdrawLiquidityMode>(getDevWithdrawLiquidityMode());

  // Load saved backend environments on mount
  useEffect(() => {
    const loadBackendEnvironments = async () => {
      const v1Env = await getDevBackendV1Environment();
      const v2Env = await getDevBackendV2Environment();
      setBackendV1Env(v1Env);
      setBackendV2Env(v2Env);
    };

    loadBackendEnvironments();
  }, []);

  const handleSetBackendV1Environment = (env: DevBackendEnvironment) => {
    setBackendV1Env(env);
    setDevBackendV1Environment(env);
  };

  const handleSetBackendV2Environment = (env: DevBackendEnvironment) => {
    setBackendV2Env(env);
    setDevBackendV2Environment(env);
  };

  const handleSetWithdrawLiquidityMode = (mode: DevWithdrawLiquidityMode) => {
    setWithdrawLiquidityMode(mode);
    setDevWithdrawLiquidityMode(mode);
  };

  const backendEnvironmentOptions = [
    { label: "PROD", value: DevBackendEnvironment.PROD },
    { label: "STG", value: DevBackendEnvironment.STG },
    { label: "DEV", value: DevBackendEnvironment.DEV },
  ];

  const withdrawLiquidityLabels: Record<DevWithdrawLiquidityMode, string> = {
    off: "Off",
    limited: "Limited",
    zero: "Zero",
    drops_at_review: "Drops",
    refused_at_review: "Refused",
  };
  const withdrawLiquidityOptions = DEV_WITHDRAW_LIQUIDITY_MODES.map((mode) => ({
    label: withdrawLiquidityLabels[mode],
    value: mode,
  }));

  return (
    <View className="flex flex-col gap-1 p-4 rounded-[12px] bg-background-secondary">
      <View className="flex flex-row items-center gap-2 mb-2">
        <Icon.AlertTriangle themeColor="amber" />
        <Text sm semiBold color={themeColors.status.warning}>
          {t("changeNetworkScreen.developerSettings.title")}
        </Text>
      </View>
      <Text xs color={themeColors.status.warning}>
        {t("changeNetworkScreen.developerSettings.warning")}
      </Text>

      <View className="flex flex-col gap-2 mt-5">
        <Text secondary sm medium>
          {t("changeNetworkScreen.developerSettings.backendV1Environment")}
        </Text>
        <Tabs
          sizing="fill"
          options={backendEnvironmentOptions}
          selectedValue={backendV1Env}
          onValueChange={(value) =>
            handleSetBackendV1Environment(value as DevBackendEnvironment)
          }
        />
      </View>

      <View className="flex flex-col gap-2 mt-3">
        <Text secondary sm medium>
          {t("changeNetworkScreen.developerSettings.backendV2Environment")}
        </Text>
        <Tabs
          sizing="fill"
          options={backendEnvironmentOptions}
          selectedValue={backendV2Env}
          onValueChange={(value) =>
            handleSetBackendV2Environment(value as DevBackendEnvironment)
          }
        />
      </View>

      <View className="flex flex-col gap-2 mt-3">
        <Text secondary sm medium>
          {t("changeNetworkScreen.developerSettings.withdrawLiquidity")}
        </Text>
        <Text xs secondary>
          {t("changeNetworkScreen.developerSettings.withdrawLiquidityHint")}
        </Text>
        <Tabs
          sizing="fill"
          options={withdrawLiquidityOptions}
          selectedValue={withdrawLiquidityMode}
          onValueChange={(value) =>
            handleSetWithdrawLiquidityMode(value as DevWithdrawLiquidityMode)
          }
        />
      </View>
    </View>
  );
};

export default DeveloperBackendConfig;
