import { HomeErrorTab } from "components/screens/HomeScreen/HomeTabErrorPanel";
import { useAccountPositions } from "components/screens/PositionsScreen/hooks/useAccountPositions";
import { useArePositionsAvailable } from "components/screens/PositionsScreen/hooks/useEarnAvailability";
import { useAuthenticationStore } from "ducks/auth";
import { balancesKeyFor, useBalancesStore } from "ducks/balances";
import { collectiblesKeyFor, useCollectiblesStore } from "ducks/collectibles";
import { TabType } from "ducks/homeTabs";
import useGetActiveAccount from "hooks/useGetActiveAccount";
import { useEffect, useMemo } from "react";
import { trackHomeTabErrorShown } from "services/analytics/home";

export type HomeTabErrors = Record<HomeErrorTab, boolean>;

/**
 * Which Home tabs show their error panel: the ones whose data never loaded for
 * the active account and network, and failed. Each store holds its `error`
 * only until a read succeeds for that key, so a failed refresh over good data
 * never shows up here.
 */
export const useHomeTabErrors = (): HomeTabErrors => {
  const { account } = useGetActiveAccount();
  const network = useAuthenticationStore((state) => state.network);
  const publicKey = account?.publicKey;

  const balancesError = useBalancesStore((state) => state.error);
  const balancesErrorKey = useBalancesStore((state) => state.errorKey);
  const collectiblesError = useCollectiblesStore((state) => state.error);
  const collectiblesFetchedKey = useCollectiblesStore(
    (state) => state.fetchedKey,
  );
  const arePositionsAvailable = useArePositionsAvailable();
  const { error: positionsError } = useAccountPositions();

  const tokens =
    !!publicKey &&
    balancesError != null &&
    balancesErrorKey === balancesKeyFor(publicKey, network);
  const positions = arePositionsAvailable && positionsError != null;
  const collectibles =
    !!publicKey &&
    collectiblesError != null &&
    collectiblesFetchedKey === collectiblesKeyFor(publicKey, network);

  return useMemo(
    () => ({ tokens, positions, collectibles }),
    [tokens, positions, collectibles],
  );
};

// The tabs whose error panel was already reported for the current account and
// network. Module-level, so Home remounting (a deposit's navigation reset, for
// one) doesn't report an error that is still on screen again.
const reportedTabErrors = new Set<HomeErrorTab>();
let reportedAccountKey: string | null = null;

/** Forgets what was reported. For tests. */
export const resetReportedHomeTabErrors = () => {
  reportedTabErrors.clear();
  reportedAccountKey = null;
};

const HOME_ERROR_TABS: HomeErrorTab[] = ["tokens", "positions", "collectibles"];

/**
 * Reports `home.tab_error_shown` once per occurrence of a tab's error panel:
 * when the panel is on screen (its tab active and in error). A tab's entry is
 * dropped when its error clears, and all entries when the account or network
 * (`accountKey`) changes.
 */
export const useTrackHomeTabErrorShown = ({
  activeTab,
  errors,
  accountKey,
}: {
  activeTab: TabType;
  errors: HomeTabErrors;
  accountKey: string;
}) => {
  const { tokens, positions, collectibles } = errors;

  useEffect(() => {
    if (reportedAccountKey !== accountKey) {
      reportedTabErrors.clear();
      reportedAccountKey = accountKey;
    }

    const current: HomeTabErrors = { tokens, positions, collectibles };
    HOME_ERROR_TABS.forEach((tab) => {
      if (!current[tab]) {
        reportedTabErrors.delete(tab);
      } else if (activeTab === tab && !reportedTabErrors.has(tab)) {
        reportedTabErrors.add(tab);
        trackHomeTabErrorShown(tab);
      }
    });
  }, [activeTab, tokens, positions, collectibles, accountKey]);
};
