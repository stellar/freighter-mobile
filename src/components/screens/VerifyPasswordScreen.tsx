import { NativeStackScreenProps } from "@react-navigation/native-stack";
import InputPasswordTemplate from "components/templates/InputPasswordTemplate";
import {
  MANAGE_WALLETS_ROUTES,
  ROOT_NAVIGATOR_ROUTES,
  ManageWalletsStackParamList,
} from "config/routes";
import { useAuthenticationStore, getActiveAccountPublicKey } from "ducks/auth";
import useAppTranslation from "hooks/useAppTranslation";
import React, { useCallback, useEffect, useState } from "react";

type VerifyPasswordScreenProps = NativeStackScreenProps<
  ManageWalletsStackParamList,
  typeof MANAGE_WALLETS_ROUTES.VERIFY_PASSWORD_SCREEN
>;

const VerifyPasswordScreen: React.FC<VerifyPasswordScreenProps> = ({
  navigation,
}) => {
  const { createAccount, isCreatingAccount, error, clearError } =
    useAuthenticationStore();
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const { t } = useAppTranslation();

  useEffect(() => {
    clearError();
  }, [clearError]);

  useEffect(() => {
    const fetchActiveAccountPublicKey = async () => {
      const retrievedPublicKey = await getActiveAccountPublicKey();
      setPublicKey(retrievedPublicKey);
    };

    fetchActiveAccountPublicKey();
  }, []);

  const handleUnlock = useCallback(
    (password: string) => {
      if (isCreatingAccount) return;

      createAccount(password).then(() => {
        navigation.reset({
          index: 0,
          // @ts-expect-error: This is a valid route.
          routes: [{ name: ROOT_NAVIGATOR_ROUTES.MAIN_TAB_STACK }],
        });
      });
    },
    [createAccount, isCreatingAccount, navigation],
  );

  // The error was about the password as it was; an edited one hasn't been
  // checked yet.
  const handlePasswordChange = useCallback(() => {
    if (error) clearError();
  }, [error, clearError]);

  return (
    <InputPasswordTemplate
      publicKey={publicKey}
      error={error}
      isLoading={isCreatingAccount}
      handleContinue={handleUnlock}
      onPasswordChange={handlePasswordChange}
      continueButtonText={t("verifyPasswordScreen.actions.createNewWallet")}
      title={t("verifyPasswordScreen.verifyPasswordTemplateTitle")}
      description={t("verifyPasswordScreen.verifyPasswordTemplateDescription")}
      showLogo={false}
      insets={{ top: false, bottom: true }}
    />
  );
};

export default VerifyPasswordScreen;
