import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { AddTokenPromptBottomSheet } from "components/AddTokenPromptBottomSheet";
import { AddTrustlineBottomSheet } from "components/AddTrustlineBottomSheet";
import BottomSheet from "components/BottomSheet";
import { SecurityDetailBottomSheet } from "components/blockaid";
import { TrustlineInfoBottomSheet } from "components/screens/SwapScreen/components/TrustlineInfoBottomSheet";
import { NETWORKS, mapNetworkToNetworkDetails } from "config/constants";
import { ActiveAccount } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useDebugStore } from "ducks/debug";
import useAppTranslation from "hooks/useAppTranslation";
import { useManageToken } from "hooks/useManageToken";
import React, { useCallback, useMemo, useRef, useState } from "react";
import { analytics } from "services/analytics";
import { scanToken } from "services/blockaid/api";
import { SecurityContext, SecurityLevel } from "services/blockaid/constants";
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
 * Scans the token with Blockaid and reads the fee the add will sign with.
 * Never rejects: a failed scan reads as unable to scan, as on Add Token
 * (Blockaid scans mainnet only, so every other network lands there), and a
 * failed fee read is the network minimum (`getNetworkFees`'s fallback).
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
  const [scanResult, { recommendedFee }] = await Promise.all([
    scanToken({ tokenCode: token.code, tokenIssuer: token.issuer, network })
      // Left undefined, the assessment below reads it as unable to scan.
      .catch(() => undefined),
    getNetworkFees(stellarSdkServer(networkUrl)),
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
 * (`useManageToken` → `useManageTokens` → `buildChangeTrustTx`). It keeps
 * Add Token's Blockaid scan and its hand-off between the add sheet and
 * `SecurityDetailBottomSheet`, and reports a rejection whenever the user
 * leaves without approving. The prompt's link and the sheet's reserve
 * banner explain trustlines in `TrustlineInfoBottomSheet`.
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
  const securitySheetRef = useRef<BottomSheetModal>(null);
  const trustlineInfoRef = useRef<BottomSheetModal>(null);

  const [details, setDetails] = useState<TrustlineDetails | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  // The details read for the prompt that's open, shared by its re-openings
  // under the trustline sheet and by "Add". Cleared when the prompt closes.
  const pendingDetailsRef = useRef<Promise<TrustlineDetails> | null>(null);
  // Counts "Add" presses and prompt closings, so a press whose details land
  // after the prompt closed opens nothing.
  const addAttemptRef = useRef(0);

  const scan = details?.scan ?? createSecurityAssessment(SecurityLevel.SAFE);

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

  const securityWarnings = useMemo<SecurityWarning[]>(() => {
    if (scan.isUnableToScan) {
      return [
        {
          id: "unable-to-scan",
          description: scan.details || t("blockaid.unableToScan.token"),
          severity: "warning",
        },
      ];
    }

    return details?.warnings ?? [];
  }, [scan.isUnableToScan, scan.details, details?.warnings, t]);

  const securitySeverity = useMemo(() => {
    if (scan.isMalicious) return SecurityLevel.MALICIOUS;
    if (scan.isSuspicious) return SecurityLevel.SUSPICIOUS;
    if (scan.isUnableToScan) return SecurityLevel.UNABLE_TO_SCAN;

    return undefined;
  }, [scan.isMalicious, scan.isSuspicious, scan.isUnableToScan]);

  // True once the user approves. Cleared as each sheet opens, because a
  // dismissal does not always run.
  const hasApprovedAddRef = useRef(false);

  // True while one sheet closes to open another sheet of the same attempt.
  // The add sheet and the security detail sheet hand off to each other, and
  // that hand-off is not a decision.
  const isSheetHandoffRef = useRef(false);

  /**
   * Reports a rejection when the user leaves the add without approving, by
   * any route. A trustline add always signs.
   */
  const reportDismissal = useCallback(() => {
    if (isSheetHandoffRef.current) {
      isSheetHandoffRef.current = false;
      return;
    }
    if (hasApprovedAddRef.current) {
      return;
    }
    analytics.trackInternalSignedTransactionRejected();
  }, []);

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
      // An unscanned token shows why first, as on Add Token.
      if (loaded.scan.isUnableToScan) {
        securitySheetRef.current?.present();
      } else {
        addSheetRef.current?.present();
      }
    });
  }, [loadDetails, promptRef]);

  const handleConfirm = useCallback(() => {
    hasApprovedAddRef.current = true;
    addToken();
  }, [addToken]);

  const handleCancel = useCallback(() => {
    analytics.trackAddTokenRejected(code);
    addSheetRef.current?.dismiss();
  }, [code]);

  const handleProceedAnyway = useCallback(() => {
    // The user either returns to the add sheet or approves here. Both end the
    // security detail sheet without a rejection.
    if (scan.isUnableToScan) {
      isSheetHandoffRef.current = true;
    } else {
      hasApprovedAddRef.current = true;
    }

    securitySheetRef.current?.dismiss();

    // Unable to scan: the add sheet, with its banner, still asks to confirm.
    if (scan.isUnableToScan) {
      addSheetRef.current?.present();
    } else {
      addToken();
    }
  }, [addToken, scan.isUnableToScan]);

  const handleSecurityWarningPress = useCallback(() => {
    // The add sheet hands the same attempt to the security detail sheet.
    isSheetHandoffRef.current = true;
    addSheetRef.current?.dismiss();
    securitySheetRef.current?.present();
  }, []);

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
          onChange: (index: number) => {
            if (index >= 0) {
              hasApprovedAddRef.current = false;
            }
          },
          onDismiss: reportDismissal,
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
            onSecurityWarningPress={handleSecurityWarningPress}
            onReservePress={openTrustlineInfo}
            onCancel={handleCancel}
            onConfirm={handleConfirm}
            proceedAnywayAction={handleConfirm}
          />
        }
      />
      <BottomSheet
        modalRef={securitySheetRef}
        bottomSheetModalProps={{
          onChange: (index: number) => {
            if (index >= 0) {
              hasApprovedAddRef.current = false;
            }
          },
          // This sheet is the last step of an add that carries a security
          // warning. Leaving it without approval is a rejection.
          onDismiss: reportDismissal,
        }}
        customContent={
          <SecurityDetailBottomSheet
            warnings={securityWarnings}
            onCancel={() => securitySheetRef.current?.dismiss()}
            onProceedAnyway={handleProceedAnyway}
            onClose={() => securitySheetRef.current?.dismiss()}
            severity={securitySeverity}
            securityContext={SecurityContext.TOKEN}
            proceedAnywayText={
              scan.isUnableToScan
                ? t("common.continue")
                : t("addTokenScreen.approveAnyway")
            }
          />
        }
      />
      <BottomSheet
        modalRef={trustlineInfoRef}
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
