import {
  AddTokenActions,
  AddTokenSecurityBanner,
} from "components/AddTokenActions";
import { BottomSheetHeader } from "components/BottomSheetHeader";
import { List } from "components/List";
import { TokenIcon } from "components/TokenIcon";
import Avatar from "components/sds/Avatar";
import { Badge } from "components/sds/Badge";
import { Banner } from "components/sds/Banner";
import { IconPosition } from "components/sds/Button";
import Icon from "components/sds/Icon";
import { Text } from "components/sds/Typography";
import {
  NATIVE_TOKEN_CODE,
  NETWORKS,
  mapNetworkToNetworkDetails,
} from "config/constants";
import { ActiveAccount } from "ducks/auth";
import { formatTokenOrUnknown } from "helpers/formatAmount";
import { getTokenSacAddress } from "helpers/soroban";
import { truncateAddress } from "helpers/stellar";
import useAppTranslation from "hooks/useAppTranslation";
import { useClipboard } from "hooks/useClipboard";
import useColors from "hooks/useColors";
import React, { useMemo } from "react";
import { TouchableOpacity, View } from "react-native";

export interface AddTrustlineBottomSheetProps {
  /** A classic token: its code and its G… issuer. */
  token: { code: string; issuer: string; iconUrl?: string };
  account: ActiveAccount | null;
  /** The network the trustline is added on, which sets the token's address. */
  network: NETWORKS;
  /** The fee the add signs with, in XLM; "--" while it's null. */
  feeXlm: string | null;
  isAdding: boolean;
  isMalicious: boolean;
  isSuspicious: boolean;
  isUnableToScan: boolean;
  onSecurityWarningPress: () => void;
  /** Explains the 0.5 XLM the trustline reserves. */
  onReservePress: () => void;
  onCancel: () => void;
  /** May return the add's promise, which the biometric button awaits. */
  onConfirm: () => void | Promise<void>;
  proceedAnywayAction?: () => void | Promise<void>;
}

/**
 * Confirms adding a token's trustline, as Add Token's sheet does: the token,
 * its Blockaid warning, the reserve the trustline takes, the account, the
 * fee and the token's contract address (its Stellar Asset Contract), then
 * Add Token's buttons. It has no domain line: a flow that opens it, like a
 * position, carries none.
 */
export const AddTrustlineBottomSheet: React.FC<
  AddTrustlineBottomSheetProps
> = ({
  token,
  account,
  network,
  feeXlm,
  isAdding,
  isMalicious,
  isSuspicious,
  isUnableToScan,
  onSecurityWarningPress,
  onReservePress,
  onCancel,
  onConfirm,
  proceedAnywayAction,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const { copyToClipboard } = useClipboard();
  const { networkPassphrase } = mapNetworkToNetworkDetails(network);

  const tokenContractId = useMemo(
    () => getTokenSacAddress(token.code, token.issuer, networkPassphrase),
    [token.code, token.issuer, networkPassphrase],
  );

  const listItems = [
    {
      key: "account",
      title: t("addTrustlineSheet.account"),
      titleColor: themeColors.text.secondary,
      trailingContent: (
        <View className="flex-row items-center gap-2">
          <Avatar
            size="sm"
            publicAddress={account?.publicKey ?? ""}
            hasBorder={false}
            hasBackground={false}
          />
          <Text md primary>
            {account?.accountName}
          </Text>
        </View>
      ),
    },
    {
      key: "fee",
      title: t("addTrustlineSheet.fee"),
      titleColor: themeColors.text.secondary,
      trailingContent: (
        <Text md primary testID="add-trustline-fee">
          {formatTokenOrUnknown(feeXlm, NATIVE_TOKEN_CODE)}
        </Text>
      ),
    },
    {
      key: "token-address",
      title: t("addTokenScreen.tokenAddress"),
      titleColor: themeColors.text.secondary,
      trailingContent: (
        <TouchableOpacity
          onPress={() => {
            copyToClipboard(tokenContractId);
          }}
          className="flex-row items-center gap-2"
        >
          <View className="p-1">
            <Icon.Copy01 size={16} color={themeColors.foreground.primary} />
          </View>
          <Text md primary testID="add-trustline-token-address">
            {truncateAddress(tokenContractId)}
          </Text>
        </TouchableOpacity>
      ),
    },
  ];

  return (
    <View className="items-center">
      <BottomSheetHeader
        layout="centered"
        title={t("addTokenScreen.addToken")}
      />

      <View className="mt-4">
        <TokenIcon
          token={{ code: token.code, issuer: { key: token.issuer } }}
          iconUrl={token.iconUrl}
        />
        {isMalicious && (
          <View className="absolute -bottom-1 -right-1 rounded-full p-1 z-10 bg-red-3">
            <Icon.AlertCircle size={12} themeColor="red" />
          </View>
        )}
      </View>

      <View className="mt-4" />
      <Text lg primary>
        {token.code}
      </Text>

      <View className="mt-4" />
      <Badge
        variant="secondary"
        size="md"
        icon={<Icon.PlusCircle size={14} />}
        iconPosition={IconPosition.LEFT}
      >
        {t("addTrustlineSheet.createTrustline", { code: token.code })}
      </Badge>

      <AddTokenSecurityBanner
        isMalicious={isMalicious}
        isSuspicious={isSuspicious}
        isUnableToScan={isUnableToScan}
        onPress={onSecurityWarningPress}
        className="mt-4"
      />

      <Banner
        variant="highlight"
        text={t("addTrustlineSheet.reserve")}
        icon={<Icon.InfoCircle size={16} themeColor="lilac" />}
        onPress={onReservePress}
        className="mt-4"
      />

      <View className="w-full mt-4">
        <List items={listItems} variant="secondary" />
      </View>

      <View className="w-full mt-6">
        <AddTokenActions
          onCancel={onCancel}
          onConfirm={onConfirm}
          proceedAnywayAction={proceedAnywayAction}
          isLoading={isAdding}
          isMalicious={isMalicious}
          isSuspicious={isSuspicious}
          isUnableToScan={isUnableToScan}
          confirmLabel={t("common.confirm")}
        />
      </View>
    </View>
  );
};
