import { NETWORKS } from "config/constants";
import {
  isApiError,
  isRequestCanceled,
  logApiError,
} from "services/apiFactory";
import { freighterBackendV2 } from "services/backend";
import {
  parseRejectionCode,
  parseStateChangesResponse,
} from "services/simulateStateChanges/helper";
import {
  SimulateStateChangesParams,
  SimulateStateChangesResult,
  SimulateStateChangesStatus,
} from "services/simulateStateChanges/types";

const SIMULATE_STATE_CHANGES_ENDPOINT = "/simulate-state-changes";

/** How long a sign view waits for the simulation before it gives up. */
export const SIMULATE_STATE_CHANGES_TIMEOUT_MS = 3000;

/**
 * The request's own limit. It is longer than the sign view's wait so that
 * the view's timer always fires first and records the timeout.
 */
export const SIMULATE_STATE_CHANGES_REQUEST_TIMEOUT_MS =
  SIMULATE_STATE_CHANGES_TIMEOUT_MS + 2000;

const SUPPORTED_NETWORKS = new Set<NETWORKS>([
  NETWORKS.PUBLIC,
  NETWORKS.TESTNET,
]);

const UNAVAILABLE: SimulateStateChangesResult = {
  status: SimulateStateChangesStatus.UNAVAILABLE,
};

/**
 * Asks the backend what a transaction, or the call an auth entry allows,
 * would change on one account.
 *
 * It never throws. State changes that cannot be shown come back as a result, so
 * it cannot block signing.
 */
export const simulateStateChanges = async (
  params: SimulateStateChangesParams,
): Promise<SimulateStateChangesResult> => {
  const { accountAddress, network, signal } = params;

  if (!SUPPORTED_NETWORKS.has(network)) return UNAVAILABLE;

  const body = params.authEntryXdr
    ? { auth_entry_xdr: params.authEntryXdr, account_address: accountAddress }
    : {
        transaction_xdr: params.transactionXdr,
        account_address: accountAddress,
      };

  try {
    const { data } = await freighterBackendV2.post<{ data?: unknown }>(
      SIMULATE_STATE_CHANGES_ENDPOINT,
      body,
      {
        params: { network },
        timeout: SIMULATE_STATE_CHANGES_REQUEST_TIMEOUT_MS,
        signal,
      },
    );

    const response = parseStateChangesResponse(data?.data);
    if (!response) {
      throw new Error("Invalid response from server");
    }

    return { status: SimulateStateChangesStatus.OK, response };
  } catch (error) {
    if (isRequestCanceled(error)) return UNAVAILABLE;

    const code = isApiError(error) ? parseRejectionCode(error.data) : null;
    if (code) {
      return { status: SimulateStateChangesStatus.REJECTED, code };
    }

    logApiError(
      "simulateStateChanges",
      "Network unreachable while simulating state changes",
      "Error simulating state changes",
      error,
    );

    return UNAVAILABLE;
  }
};
