import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { AddTokenPromptBottomSheet } from "components/AddTokenPromptBottomSheet";
import { AddTrustlineBottomSheet } from "components/AddTrustlineBottomSheet";
import BottomSheet from "components/BottomSheet";
import { TrustlineInfoBottomSheet } from "components/screens/SwapScreen/components/TrustlineInfoBottomSheet";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import { ActiveAccount } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useDebugStore } from "ducks/debug";
import { isMainnet } from "helpers/networks";
import { useAddTokenSecurityFlow } from "hooks/useAddTokenSecurityFlow";
import useAppTranslation from "hooks/useAppTranslation";
import { useManageToken } from "hooks/useManageToken";
import React, { useCallback, useMemo, useRef, useState } from "react";
import { scanToken } from "services/blockaid/api";
import { SecurityLevel } from "services/blockaid/constants";
import {
  assessTokenSecurity,
  createSecurityAssessment,
  extractSecurityWarnings,
  SecurityWarning,
} from "services/blockaid/helper";
import { SecurityAssessment } from "services/blockaid/types";
import { getNetworkFees, stellarSdkServer } from "services/stellar";

/** What the add needs before its sheet opens. */
interface TrustlineDetails {
  scan: SecurityAssessment;
  warnings: SecurityWarning[];
  /** The fee the sheet shows and the add signs with, in XLM. */
  feeXlm: string;
}

/**
 * Reads the fee the add will sign with and, on mainnet, scans the token with
 * Blockaid. Never rejects:
 * - Blockaid scans mainnet only, so elsewhere the token reads as safe with no
 *   warnings, as Add Token's search shows it;
 * - on mainnet a failed scan reads as unable to scan, as on Add Token;
 * - a failed fee read is the network minimum (`getNetworkFees`'s fallback).
 */
const loadTrustlineDetails = async ({
  token,
  network,
  debugOverride,
}: {
  token: { code: string; issuer: string };
  network: NETWORKS;
  debugOverride: SecurityLevel | null;
}): Promise<TrustlineDetails> => {
  const { networkUrl } = mapNetworkToNetworkDetails(network);
  const feesRead = getNetworkFees(stellarSdkServer(networkUrl));

  if (!isMainnet(network)) {
    const { recommendedFee } = await feesRead;

    return {
      scan: createSecurityAssessment(SecurityLevel.SAFE),
      warnings: [],
      feeXlm: recommendedFee,
    };
  }

  const [scanResult, { recommendedFee }] = await Promise.all([
    scanToken({ tokenCode: token.code, tokenIssuer: token.issuer, network })
      // Left undefined, the assessment below reads it as unable to scan.
      .catch(() => undefined),
    feesRead,
  ]);

  return {
    scan: assessTokenSecurity(scanResult, debugOverride),
    warnings: extractSecurityWarnings(scanResult),
    feeXlm: recommendedFee,
  };
};

export interface AddTrustlineSheetsProps {
  /** Presents the prompt; the screen's own line or button does it. */
  promptRef: React.RefObject<BottomSheetModal | null>;
  account: ActiveAccount | null;
  network: NETWORKS;
  /** A classic token: its code and its G… issuer. */
  token: { code: string; issuer: string };
  promptTitle: string;
  promptBody: string;
  promptButton: string;
  /** Runs once the trustline is added and balances have been read again. */
  onAdded?: () => void;
}

/**
 * Adds a missing trustline from inside a flow: the prompt asking for it,
 * then the add-trustline sheet, through the app's add-token path
 * (`useManageToken` → `useManageTokens` → `buildChangeTrustTx`). It follows
 * Add Token's Blockaid flow through `useAddTokenSecurityFlow`: the security
 * details first for a token Blockaid couldn't scan, the hand-off between them
 * and the add sheet, and a rejection reported whenever the user leaves without
 * approving. The prompt's link and the sheet's reserve banner explain
 * trustlines in `TrustlineInfoBottomSheet`.
 *
 * The token's scan and the fee are read as the prompt opens, and "Add" waits
 * for them if they're still out: the fee shown is the fee the add signs with.
 */
export const AddTrustlineSheets: React.FC<AddTrustlineSheetsProps> = ({
  promptRef,
  account,
  network,
  token,
  promptTitle,
  promptBody,
  promptButton,
  onAdded,
}) => {
  const { t } = useAppTranslation();
  const { code, issuer } = token;
  const overriddenBlockaidResponse = useDebugStore(
    (state) => state.overriddenBlockaidResponse,
  );
  const fetchAccountBalances = useBalancesStore(
    (state) => state.fetchAccountBalances,
  );

  const addSheetRef = useRef<BottomSheetModal>(null);
  const trustlineInfoRef = useRef<BottomSheetModal>(null);

  const [details, setDetails] = useState<TrustlineDetails | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  // The details read for the prompt that's open, shared by its re-openings
  // under the trustline sheet and by "Add". Cleared when the prompt closes.
  const pendingDetailsRef = useRef<Promise<TrustlineDetails> | null>(null);
  // Counts "Add" presses and prompt closings, so a press whose details land
  // after the prompt closed opens nothing.
  const addAttemptRef = useRef(0);

  const handleAdded = useCallback(() => {
    if (!account) {
      return;
    }
    // Balances show the new trustline, as after Add Token's add.
    fetchAccountBalances({ publicKey: account.publicKey, network }).then(() =>
      onAdded?.(),
    );
  }, [account, network, fetchAccountBalances, onAdded]);

  const manageTokenDetails = useMemo(() => ({ code, issuer }), [code, issuer]);
  const { addToken, isAddingToken } = useManageToken({
    account,
    network,
    token: manageTokenDetails,
    bottomSheetRefAdd: addSheetRef,
    onSuccess: handleAdded,
    fee: details?.feeXlm,
  });

  const scan = details?.scan ?? createSecurityAssessment(SecurityLevel.SAFE);
  const {
    presentAdd,
    confirmAdd,
    cancelAdd,
    openSecurityDetails,
    addSheetModalProps,
    securitySheet,
  } = useAddTokenSecurityFlow({
    addSheetRef,
    assessment: scan,
    warnings: details?.warnings,
    tokenCode: code,
    // A trustline add always signs.
    signs: true,
    addToken,
  });

  const loadDetails = useCallback(() => {
    if (!pendingDetailsRef.current) {
      pendingDetailsRef.current = loadTrustlineDetails({
        token: { code, issuer },
        network,
        debugOverride: overriddenBlockaidResponse,
      });
    }
    return pendingDetailsRef.current;
  }, [code, issuer, network, overriddenBlockaidResponse]);

  const handleAddPress = useCallback(() => {
    addAttemptRef.current += 1;
    const attempt = addAttemptRef.current;
    setIsPreparing(true);

    loadDetails().then((loaded) => {
      setIsPreparing(false);
      if (addAttemptRef.current !== attempt) {
        return;
      }

      setDetails(loaded);
      promptRef.current?.dismiss();
      presentAdd(loaded.scan.isUnableToScan);
    });
  }, [loadDetails, presentAdd, promptRef]);

  const openTrustlineInfo = useCallback(() => {
    trustlineInfoRef.current?.present();
  }, []);

  return (
    <>
      <BottomSheet
        modalRef={promptRef}
        bottomSheetModalProps={{
          // gorhom makes the sheet one accessibility element by default,
          // which hides its buttons from VoiceOver and from Maestro on iOS.
          accessible: false,
          onChange: (index: number) => {
            if (index >= 0) {
              loadDetails();
            }
          },
          onDismiss: () => {
            addAttemptRef.current += 1;
            pendingDetailsRef.current = null;
            setIsPreparing(false);
          },
        }}
        customContent={
          <AddTokenPromptBottomSheet
            title={promptTitle}
            body={promptBody}
            linkText={t("earnWithdraw.trustlinePrompt.link")}
            onLinkPress={openTrustlineInfo}
            buttonText={promptButton}
            onButtonPress={handleAddPress}
            isButtonLoading={isPreparing}
            onClose={() => promptRef.current?.dismiss()}
          />
        }
      />
      <BottomSheet
        modalRef={addSheetRef}
        bottomSheetModalProps={{
          accessible: false,
          ...addSheetModalProps,
        }}
        customContent={
          <AddTrustlineBottomSheet
            token={token}
            account={account}
            network={network}
            feeXlm={details?.feeXlm ?? null}
            isAdding={isAddingToken}
            isMalicious={scan.isMalicious}
            isSuspicious={scan.isSuspicious}
            isUnableToScan={scan.isUnableToScan}
            onSecurityWarningPress={openSecurityDetails}
            onReservePress={openTrustlineInfo}
            onCancel={cancelAdd}
            onConfirm={confirmAdd}
            proceedAnywayAction={confirmAdd}
          />
        }
      />
      {securitySheet}
      <BottomSheet
        modalRef={trustlineInfoRef}
        bottomSheetModalProps={{ accessible: false }}
        customContent={
          <TrustlineInfoBottomSheet
            bottomSheetModalRef={trustlineInfoRef}
            tokenCode={code}
          />
        }
      />
    </>
  );
};
