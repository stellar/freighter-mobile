import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { AddTokenPromptBottomSheet } from "components/AddTokenPromptBottomSheet";
import BottomSheet from "components/BottomSheet";
import AddTokenBottomSheetContent from "components/screens/AddTokenScreen/AddTokenBottomSheetContent";
import { NETWORKS } from "config/constants";
import { FormattedSearchTokenRecord } from "config/types";
import { ActiveAccount } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { useDebugStore } from "ducks/debug";
import { getTokenType } from "helpers/balances";
import { isMainnet } from "helpers/networks";
import { useAddTokenSecurityFlow } from "hooks/useAddTokenSecurityFlow";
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

/** Blockaid's verdict on the token, which the add needs before it opens. */
interface TrustlineDetails {
  scan: SecurityAssessment;
  warnings: SecurityWarning[];
}

/**
 * Scans the token with Blockaid on mainnet. Never rejects:
 * - Blockaid scans mainnet only, so elsewhere the token reads as safe with no
 *   warnings, as Add Token's search shows it;
 * - on mainnet a failed scan reads as unable to scan, as on Add Token.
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
  if (!isMainnet(network)) {
    return {
      scan: createSecurityAssessment(SecurityLevel.SAFE),
      warnings: [],
    };
  }

  const scanResult = await scanToken({
    tokenCode: token.code,
    tokenIssuer: token.issuer,
    network,
  })
    // Left undefined, the assessment below reads it as unable to scan.
    .catch(() => undefined);

  return {
    scan: assessTokenSecurity(scanResult, debugOverride),
    warnings: extractSecurityWarnings(scanResult),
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
 * then Add Token's own sheet (`AddTokenBottomSheetContent`), through the
 * app's add-token path (`useManageToken` → `useManageTokens` →
 * `buildChangeTrustTx`). It follows Add Token's Blockaid flow through
 * `useAddTokenSecurityFlow`: the security details first for a token Blockaid
 * couldn't scan, the hand-off between them and the add sheet, and a rejection
 * reported whenever the user leaves without approving.
 *
 * The token's scan is read as the prompt opens, and "Add" waits for it if
 * it's still out.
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
  const { code, issuer } = token;
  const overriddenBlockaidResponse = useDebugStore(
    (state) => state.overriddenBlockaidResponse,
  );
  const fetchAccountBalances = useBalancesStore(
    (state) => state.fetchAccountBalances,
  );

  const addSheetRef = useRef<BottomSheetModal>(null);

  const [details, setDetails] = useState<TrustlineDetails | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  // The details read for the prompt that's open, shared by its re-openings
  // and by "Add". Cleared when the prompt closes.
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

  const tokenType = useMemo(
    () => getTokenType(`${code}:${issuer}`),
    [code, issuer],
  );
  const manageTokenDetails = useMemo(
    () => ({ code, issuer, type: tokenType }),
    [code, issuer, tokenType],
  );
  const { addToken, isAddingToken } = useManageToken({
    account,
    network,
    token: manageTokenDetails,
    bottomSheetRefAdd: addSheetRef,
    onSuccess: handleAdded,
  });

  // The token as Add Token's sheet reads a search result. A position carries
  // no home domain, so the sheet shows none.
  const sheetToken = useMemo<FormattedSearchTokenRecord>(
    () => ({
      tokenCode: code,
      issuer,
      tokenType,
      domain: "",
      hasTrustline: false,
      isNative: false,
    }),
    [code, issuer, tokenType],
  );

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
          <AddTokenBottomSheetContent
            token={sheetToken}
            account={account}
            onCancel={cancelAdd}
            // As on Add Token: the sheet's approve button awaits the add's
            // promise, which its void-typed props pass through.
            // eslint-disable-next-line @typescript-eslint/no-misused-promises
            onAddToken={confirmAdd}
            // eslint-disable-next-line @typescript-eslint/no-misused-promises
            proceedAnywayAction={confirmAdd}
            isAddingToken={isAddingToken}
            isMalicious={scan.isMalicious}
            isSuspicious={scan.isSuspicious}
            isUnableToScanToken={scan.isUnableToScan}
            onSecurityWarningPress={openSecurityDetails}
          />
        }
      />
      {securitySheet}
    </>
  );
};
