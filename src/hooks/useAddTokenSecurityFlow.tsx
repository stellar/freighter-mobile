import { BottomSheetModal } from "@gorhom/bottom-sheet";
import BottomSheet from "components/BottomSheet";
import { SecurityDetailBottomSheet } from "components/blockaid";
import useAppTranslation from "hooks/useAppTranslation";
import React, { useCallback, useMemo, useRef } from "react";
import { analytics } from "services/analytics";
import { SecurityContext, SecurityLevel } from "services/blockaid/constants";
import { SecurityWarning } from "services/blockaid/helper";
import { SecurityAssessment } from "services/blockaid/types";

/**
 * An add-token attempt's Blockaid flow, shared by Add Token and the
 * add-trustline sheets:
 * - a token Blockaid couldn't scan opens on its security details, and any
 *   other token on its add sheet;
 * - the add sheet's warning banner and the details' proceed button hand the
 *   attempt between the two sheets;
 * - leaving the attempt without approving reports a rejection, unless the add
 *   never signs.
 *
 * Returns the add sheet's handlers and modal callbacks, and `securitySheet`,
 * the security details sheet, to render once. `reportDismissal` lets another
 * signing sheet on the same screen, like Add Token's removal, report the same
 * way.
 */
export const useAddTokenSecurityFlow = ({
  addSheetRef,
  assessment,
  warnings,
  tokenCode,
  signs,
  addToken,
}: {
  /** The add sheet, which `useManageToken` also closes once the add lands. */
  addSheetRef: React.RefObject<BottomSheetModal | null>;
  /** Blockaid's verdict on the token. */
  assessment: SecurityAssessment;
  /** The scan's warnings, listed in the security details. */
  warnings?: SecurityWarning[];
  /** The token's code, for the rejection analytics; none until one is picked. */
  tokenCode?: string;
  /**
   * Whether the add signs a transaction. A custom token is stored locally and
   * never signs, so leaving its add is no rejection.
   */
  signs: boolean;
  /** Adds the token: `useManageToken`'s `addToken`. */
  addToken: () => Promise<void>;
}) => {
  const { t } = useAppTranslation();
  const securitySheetRef = useRef<BottomSheetModal>(null);
  const { isMalicious, isSuspicious, isUnableToScan, details } = assessment;

  const securityWarnings = useMemo<SecurityWarning[]>(() => {
    if (isUnableToScan) {
      return [
        {
          id: "unable-to-scan",
          description: details || t("blockaid.unableToScan.token"),
          severity: "warning",
        },
      ];
    }

    return warnings || [];
  }, [isUnableToScan, details, warnings, t]);

  const securitySeverity = useMemo(() => {
    if (isMalicious) return SecurityLevel.MALICIOUS;
    if (isSuspicious) return SecurityLevel.SUSPICIOUS;
    if (isUnableToScan) return SecurityLevel.UNABLE_TO_SCAN;

    return undefined;
  }, [isMalicious, isSuspicious, isUnableToScan]);

  // True once the user approves. Cleared as each sheet opens, because a
  // dismissal does not always run.
  const hasApprovedAddRef = useRef(false);

  // True while one sheet closes to open another sheet of the same attempt.
  // The add sheet and the security detail sheet hand off to each other, and
  // that hand-off is not a decision.
  const isSheetHandoffRef = useRef(false);

  /**
   * Reports a rejection when the user leaves a signing sheet without
   * approving, by any route.
   */
  const reportDismissal = useCallback(
    (approved: React.MutableRefObject<boolean>, sheetSigns: boolean) => {
      if (isSheetHandoffRef.current) {
        isSheetHandoffRef.current = false;
        return;
      }
      if (approved.current || !sheetSigns) {
        return;
      }
      analytics.trackInternalSignedTransactionRejected();
    },
    [],
  );

  const clearApprovalOnOpen = useCallback((index: number) => {
    if (index >= 0) {
      hasApprovedAddRef.current = false;
    }
  }, []);

  const reportAddDismissal = useCallback(
    () => reportDismissal(hasApprovedAddRef, signs),
    [reportDismissal, signs],
  );

  /**
   * Opens the add. A token Blockaid couldn't scan shows why first. Takes the
   * verdict the caller is setting, which its state doesn't hold yet.
   */
  const presentAdd = useCallback(
    (isTokenUnableToScan: boolean) => {
      if (isTokenUnableToScan) {
        securitySheetRef.current?.present();
      } else {
        addSheetRef.current?.present();
      }
    },
    [addSheetRef],
  );

  /** The add sheet's confirm and its approve-anyway. */
  const confirmAdd = useCallback(() => {
    hasApprovedAddRef.current = true;
    return addToken();
  }, [addToken]);

  const cancelAdd = useCallback(() => {
    if (tokenCode !== undefined) {
      analytics.trackAddTokenRejected(tokenCode);
    }

    addSheetRef.current?.dismiss();
  }, [addSheetRef, tokenCode]);

  const handleProceedAnyway = useCallback(() => {
    // The user either returns to the add sheet or approves here. Both end the
    // security detail sheet without a rejection.
    if (isUnableToScan) {
      isSheetHandoffRef.current = true;
    } else {
      hasApprovedAddRef.current = true;
    }

    securitySheetRef.current?.dismiss();

    // Unable to scan: the add sheet, with its banner, still asks to confirm.
    if (isUnableToScan) {
      addSheetRef.current?.present();
    } else {
      addToken();
    }
  }, [addSheetRef, addToken, isUnableToScan]);

  /** The add sheet's warning banner. */
  const openSecurityDetails = useCallback(() => {
    // The add sheet hands the same attempt to the security detail sheet.
    isSheetHandoffRef.current = true;
    addSheetRef.current?.dismiss();
    securitySheetRef.current?.present();
  }, [addSheetRef]);

  const securitySheet = (
    <BottomSheet
      modalRef={securitySheetRef}
      bottomSheetModalProps={{
        accessible: false,
        onChange: clearApprovalOnOpen,
        // This sheet is the last step of an add attempt that carries a
        // security warning. Leaving it without approval is a rejection.
        onDismiss: reportAddDismissal,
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
            isUnableToScan
              ? t("common.continue")
              : t("addTokenScreen.approveAnyway")
          }
        />
      }
    />
  );

  return {
    presentAdd,
    confirmAdd,
    cancelAdd,
    openSecurityDetails,
    /** The add sheet's modal callbacks, for its `bottomSheetModalProps`. */
    addSheetModalProps: {
      onChange: clearApprovalOnOpen,
      onDismiss: reportAddDismissal,
    },
    securitySheet,
    reportDismissal,
  };
};
