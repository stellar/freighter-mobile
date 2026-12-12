import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { NETWORKS } from "config/constants";
import { TokenTypeWithCustomToken } from "config/types";
import { ActiveAccount } from "ducks/auth";
import { useTokenIconsStore } from "ducks/tokenIcons";
import { useManageTokens } from "hooks/useManageTokens";
import { useCallback } from "react";
import { analytics } from "services/analytics";

/**
 * Represents token details for management operations
 * @property {string} [id] - Optional token identifier (usually code:issuer)
 * @property {string} code - Token code (e.g., "USDC", "BTC")
 * @property {number} [decimals] - Number of decimal places for the token
 * @property {TokenTypeWithCustomToken} [type] - Token type (native, credit, custom, etc.)
 * @property {string} [name] - Human-readable token name
 * @property {string} issuer - Token issuer public key
 * @property {string} [iconUrl] - Icon URL found during token search (used to cache immediately on Home Screen)
 */
type TokenDetails = {
  id?: string;
  code: string;
  decimals?: number;
  type?: TokenTypeWithCustomToken;
  name?: string;
  issuer: string;
  iconUrl?: string;
};

interface ManageTokenProps {
  account: ActiveAccount | null;
  bottomSheetRefAdd?: React.RefObject<BottomSheetModal | null>;
  bottomSheetRefRemove?: React.RefObject<BottomSheetModal | null>;
  network: NETWORKS;
  onSuccess?: () => void;
  token: TokenDetails | null;
  /**
   * The fee, in XLM, the add signs a trustline with: the one its sheet
   * showed. Without one, the build reads the network's recommended fee.
   */
  fee?: string;
}

export const useManageToken = ({
  account,
  bottomSheetRefAdd,
  bottomSheetRefRemove,
  network,
  onSuccess,
  token,
  fee,
}: ManageTokenProps) => {
  const {
    addToken: addTokenAction,
    removeToken: removeTokenAction,
    isAddingToken,
    isRemovingToken,
  } = useManageTokens({
    network,
    account,
    onSuccess,
  });

  const addToken = useCallback(async () => {
    if (!token) {
      return;
    }
    const { code, decimals, issuer, name, type, iconUrl } = token;
    analytics.trackAddTokenConfirmed(token.code);

    if (iconUrl) {
      // Pre-cache the icon found during search so the Home Screen shows it
      // immediately rather than waiting for the 5-second background refresh.
      //
      // Security: `isValidated: false` means the URL goes through the normal
      // validateIconOnAccess verification path before being trusted.  The
      // previous pattern (isValidated:true, isValid:true) bypassed all checks,
      // allowing an attacker-controlled token to insert an unverified external
      // URL that would be permanently persisted and prefetched on every launch.
      const identifier = `${code}:${issuer}`;
      const store = useTokenIconsStore.getState();

      store.cacheTokenIcons({
        icons: {
          [identifier]: {
            imageUrl: iconUrl,
            network,
            isValidated: false,
            isValid: null,
          },
        },
      });

      // Kick off validation immediately (non-blocking) so the icon doesn't
      // have to wait for the 5-second background refresh cycle.
      store.validateIconOnAccess(identifier);
    }

    await addTokenAction({
      decimals,
      issuer,
      name,
      tokenCode: code,
      tokenType: type,
      fee,
    });

    if (bottomSheetRefAdd) {
      bottomSheetRefAdd.current?.dismiss();
    }
  }, [token, addTokenAction, bottomSheetRefAdd, network, fee]);

  const removeToken = useCallback(async () => {
    if (!token) {
      return;
    }
    const { id, code, issuer, type } = token;
    analytics.trackRemoveTokenConfirmed(token.code);

    // Search results (e.g. the Add Token list) carry no `id`, so fall back to
    // the canonical `code:issuer` identifier — otherwise removeToken throws
    // "No token ID or token record provided". Screens that pass an `id`
    // (e.g. Token Details) are unaffected.
    await removeTokenAction({
      tokenId: id ?? `${code}:${issuer}`,
      tokenType: type,
    });

    if (bottomSheetRefRemove) {
      bottomSheetRefRemove.current?.dismiss();
    }
  }, [token, removeTokenAction, bottomSheetRefRemove]);

  return {
    addToken,
    isAddingToken,
    isRemovingToken,
    removeToken,
  };
};
