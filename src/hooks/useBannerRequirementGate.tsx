import { BottomSheetModal } from "@gorhom/bottom-sheet";
import BottomSheet from "components/BottomSheet";
import { BottomSheetHeader } from "components/BottomSheetHeader";
import {
  getRequirementViews,
  getRequirementViewsOfType,
  REQUIREMENT_VIEWS,
  RequirementNextMove,
  RequirementResolverHandle,
} from "components/promoBanner/requirements";
import { Button } from "components/sds/Button";
import { Text } from "components/sds/Typography";
import { useAuthenticationStore } from "ducks/auth";
import { useBalancesStore } from "ducks/balances";
import { getBannerActionAvailability } from "helpers/bannerActionAvailability";
import { getRequirementIdentity } from "helpers/bannerRequirements";
import { BannerAction, BannerRequirement } from "helpers/promoBanner";
import { getUnmetRequirement } from "helpers/promoBannerActions";
import { readBannerActionState } from "hooks/useBannerActionAvailability";
import { useBannerText } from "hooks/useBannerText";
import useColors from "hooks/useColors";
import useGetActiveAccount from "hooks/useGetActiveAccount";
import React, { useCallback, useRef, useState } from "react";
import { View } from "react-native";

const resolvedKey = (
  publicKey: string,
  network: string,
  requirement: BannerRequirement,
) => `${publicKey}:${network}:${getRequirementIdentity(requirement)}`;

interface RequirementRequest {
  bannerId: string;
  requirement: BannerRequirement;
  // Runs the action once the requirement is met.
  run: () => void;
}

const KINDS = Object.keys(REQUIREMENT_VIEWS) as BannerRequirement["type"][];

/**
 * Holds back a banner action until the account has what the action
 * requires. This is the same for every kind of requirement. What differs
 * by kind is in two places: its rules (helpers/bannerRequirements) say
 * when it is met and whether this account can put it right, and its views
 * (components/promoBanner/requirements) draw the app's own step. A new
 * kind adds one of each and changes nothing here.
 *
 * `runWhenMet` runs an action at once when nothing is missing. Otherwise it
 * opens a sheet with the payload's prompt, which can end with a note from
 * the kind. From there the user goes on to the kind's step. Once that step
 * succeeds the balances are loaded again, and then the action runs.
 * Leaving the prompt or the step cancels the request, and nothing runs.
 *
 * The balances are read as the buttons read them: a snapshot from another
 * account or network counts as none. When the kind's step cannot work for
 * the account, or its balances have not arrived, the press is dropped. A
 * page draws such a button disabled.
 *
 * `sheets` must be rendered by the screen that calls `runWhenMet`.
 */
export const useBannerRequirementGate = () => {
  const { themeColors } = useColors();
  const { account } = useGetActiveAccount();
  const { network } = useAuthenticationStore();
  const [request, setRequest] = useState<RequirementRequest | null>(null);
  // True while the kind gets its step ready, for example with a scan.
  const [isPreparing, setIsPreparing] = useState(false);
  const promptRef = useRef<BottomSheetModal>(null);
  const resolvers = useRef<
    Partial<Record<string, RequirementResolverHandle | null>>
  >({});
  // The request in progress. Null once it ran or was cancelled.
  const requestRef = useRef<RequirementRequest | null>(null);
  // The request whose step the user confirmed.
  const approvedRef = useRef<RequirementRequest | null>(null);
  // True while the prompt closes to make way for the next step, which is
  // not the user leaving.
  const isAdvancing = useRef(false);
  // Requirements resolved here, by account, network and what was required.
  // The balances can trail the network for a moment, and a press in that
  // time must not ask for the same thing again.
  const resolved = useRef(new Set<string>());
  const publicKey = account?.publicKey;
  const bannerText = useBannerText(request?.bannerId ?? "");

  const handleApproved = useCallback(() => {
    approvedRef.current = requestRef.current;
  }, []);

  const handleCancelled = useCallback(() => {
    requestRef.current = null;
  }, []);

  const handleResolved = useCallback(() => {
    const met = approvedRef.current;
    approvedRef.current = null;
    // Only the request the user confirmed runs, and only while it is still
    // the one in progress.
    if (!met || requestRef.current !== met) {
      return;
    }
    // It stays the request in progress until it runs. The page is back in
    // reach while the balances load, and a press in that time replaces it,
    // so the older action does not follow the newer one.
    const runIfStillCurrent = () => {
      if (requestRef.current !== met) {
        return;
      }
      requestRef.current = null;
      met.run();
    };
    if (!publicKey) {
      runIfStillCurrent();
      return;
    }
    resolved.current.add(resolvedKey(publicKey, network, met.requirement));
    // The action reads the balances, for example to pick its token, so
    // they have to show what the step changed first. It still runs when
    // they cannot be loaded, on the balances there are.
    useBalancesStore
      .getState()
      .fetchAccountBalances({ publicKey, network })
      .catch(() => {})
      .finally(runIfStillCurrent);
  }, [publicKey, network]);

  const runWhenMet = useCallback(
    (action: BannerAction, bannerId: string, run: () => void) => {
      // A new press takes the place of any request still in progress,
      // whether this one runs at once or not.
      requestRef.current = null;
      const state = readBannerActionState();
      const requirement = getUnmetRequirement(action, state.heldIds);
      if (
        !requirement ||
        (publicKey !== undefined &&
          resolved.current.has(resolvedKey(publicKey, network, requirement)))
      ) {
        run();
        return;
      }
      if (getBannerActionAvailability(action, state) !== "available") {
        return;
      }
      const next = { bannerId, requirement, run };
      requestRef.current = next;
      setRequest(next);
      promptRef.current?.present();
    },
    [publicKey, network],
  );

  const handlePromptConfirm = useCallback(async () => {
    if (!request || isPreparing) {
      return;
    }
    // The prompt on screen is the request being confirmed.
    requestRef.current = request;
    setIsPreparing(true);
    let move: RequirementNextMove | undefined;
    try {
      move = await resolvers.current[request.requirement.type]?.prepare();
    } catch {
      // Nothing to go on to. The prompt stays, and the user can try again.
    }
    setIsPreparing(false);
    // No next step, or the user left the prompt while it was got ready.
    if (!move || requestRef.current !== request) {
      return;
    }
    isAdvancing.current = true;
    promptRef.current?.dismiss();
    if (move.leavesFlow) {
      requestRef.current = null;
    }
    move.go();
  }, [request, isPreparing]);

  const PromptNote = request
    ? getRequirementViews(request.requirement).PromptNote
    : undefined;

  const sheets = (
    <>
      <BottomSheet
        modalRef={promptRef}
        bottomSheetModalProps={{
          accessible: false,
          onDismiss: () => {
            // Closed by the user, and not to make way for the next step.
            if (!isAdvancing.current) {
              requestRef.current = null;
            }
            isAdvancing.current = false;
          },
        }}
        customContent={
          request ? (
            // Spaced as in the design: the body 2px under the title and
            // clear of the X, and the button 16px under the body.
            <View testID="promo-banner-requirement-prompt" className="gap-4">
              <View className="gap-[2px]">
                <BottomSheetHeader
                  title={bannerText(request.requirement.prompt.title)}
                  onClose={() => promptRef.current?.dismiss()}
                />
                <View className="pr-8">
                  <Text md color={themeColors.text.secondary}>
                    {bannerText(request.requirement.prompt.body)}
                    {PromptNote ? (
                      <>
                        {" "}
                        <PromptNote requirement={request.requirement} />
                      </>
                    ) : null}
                  </Text>
                </View>
              </View>
              <Button
                secondary
                xl
                isFullWidth
                isLoading={isPreparing}
                onPress={() => {
                  handlePromptConfirm();
                }}
                testID="promo-banner-requirement-confirm"
              >
                {bannerText(request.requirement.prompt.button)}
              </Button>
            </View>
          ) : null
        }
      />
      {KINDS.map((type) => {
        // Every kind's step stays mounted, so its sheets can open at once.
        // It is handed the requirement only while one of its kind is in
        // hand.
        const { Resolver } = getRequirementViewsOfType(type);

        return (
          <Resolver
            key={type}
            ref={(handle) => {
              resolvers.current[type] = handle;
            }}
            requirement={
              request?.requirement.type === type ? request.requirement : null
            }
            onApproved={handleApproved}
            onResolved={handleResolved}
            onCancelled={handleCancelled}
          />
        );
      })}
    </>
  );

  return { runWhenMet, sheets };
};
