/* eslint-disable react/no-unstable-nested-components */
import { BottomSheetModal } from "@gorhom/bottom-sheet";
import {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from "@react-navigation/native-stack";
import BottomSheet from "components/BottomSheet";
import { DefaultListFooter } from "components/DefaultListFooter";
import Spinner from "components/Spinner";
import { TokenRowDivider } from "components/TokenRowStyle";
import { BaseLayout } from "components/layout/BaseLayout";
import { SwapTokenRow } from "components/screens/SwapScreen/components/SwapTokenRow";
import { UnverifiedTokenInfoBottomSheet } from "components/screens/SwapScreen/components/UnverifiedTokenInfoBottomSheet";
import { VerifiedTokenInfoBottomSheet } from "components/screens/SwapScreen/components/VerifiedTokenInfoBottomSheet";
import {
  descriptorFromBalance,
  descriptorFromSearchRecord,
  getItemKey,
  isHeldToken,
  detailsRouteForRecord,
  recordTokenId,
  withTokenDecimals,
} from "components/screens/SwapScreen/helpers";
import {
  useSwapToEmptyStates,
  useSwapToSections,
} from "components/screens/SwapScreen/hooks";
import { useSwapTokenLookup } from "components/screens/SwapScreen/hooks/useSwapTokenLookup";
import Icon from "components/sds/Icon";
import { Input } from "components/sds/Input";
import { Text } from "components/sds/Typography";
import {
  AnalyticsEvent,
  SwapSelectionSource,
  TokenChartSource,
} from "config/analyticsConfig";
import { SWAP_SELECTION_TYPES } from "config/constants";
import {
  ROOT_NAVIGATOR_ROUTES,
  RootStackParamList,
  SWAP_ROUTES,
  SwapStackParamList,
} from "config/routes";
import { FormattedSearchTokenRecord } from "config/types";
import { useAuthenticationStore } from "ducks/auth";
import { useSwapStore } from "ducks/swap";
import { isNativeAssetId } from "helpers/assetIdentity";
import { metricAssetCode } from "helpers/tokenClassification";
import useAppTranslation from "hooks/useAppTranslation";
import { type HeldBalanceItem } from "hooks/useBalancesList";
import { useBalancesList } from "hooks/useBalancesList";
import { useClipboard } from "hooks/useClipboard";
import useColors from "hooks/useColors";
import useGetActiveAccount from "hooks/useGetActiveAccount";
import usePriceHistoryEnabled from "hooks/usePriceHistoryEnabled";
import { useToast } from "providers/ToastProvider";
import React, { useEffect, useRef } from "react";
import {
  InteractionManager,
  SectionList,
  TouchableOpacity,
  View,
} from "react-native";
import { analytics } from "services/analytics";
import { swapSourceProps } from "services/analytics/swapSource";

type SwapToScreenProps = NativeStackScreenProps<
  SwapStackParamList,
  typeof SWAP_ROUTES.SWAP_SCREEN
>;

/**
 * Swap's token picker, for the token to swap from or to. It searches as you
 * type and lists your tokens ("Your tokens", in the shared token row, divided
 * up to the last row) and, when picking the token to swap to, popular tokens
 * and search results you don't hold yet.
 */
export const SwapToScreen: React.FC<SwapToScreenProps> = ({
  navigation,
  route,
}) => {
  const { t } = useAppTranslation();
  const { themeColors } = useColors();
  const { getClipboardText } = useClipboard();
  const { showToast } = useToast();
  const { selectionType } = route.params;
  const {
    setSourceToken,
    setDestinationToken,
    sourceTokenId,
    destinationToken,
    entrySource,
  } = useSwapStore();
  const { network } = useAuthenticationStore();
  const { account } = useGetActiveAccount();
  const canViewDetails = usePriceHistoryEnabled(network);
  const { balanceItems } = useBalancesList({
    publicKey: account?.publicKey ?? "",
    network,
  });

  const {
    yourTokens,
    popularTokens,
    heldSearchMatches,
    verifiedSearchMatches,
    unverifiedSearchMatches,
    stellarExpertDown,
    status,
    searchTerm,
    handleSearch,
  } = useSwapTokenLookup({
    network,
    balanceItems,
    // "Swap from" picker only chooses among held tokens — skip the
    // trending fetch and the per-keystroke stellar.expert search so
    // typing in the search box stays instant.
    holdsOnly: selectionType === SWAP_SELECTION_TYPES.SOURCE,
    publicKey: account?.publicKey,
  });

  const handlePasteFromClipboard = () => {
    getClipboardText().then(handleSearch);
  };

  const verifiedInfoSheetRef = useRef<BottomSheetModal>(null);
  const unverifiedInfoSheetRef = useRef<BottomSheetModal>(null);

  const sections = useSwapToSections({
    searchTerm,
    heldSearchMatches,
    verifiedSearchMatches,
    unverifiedSearchMatches,
    yourTokens,
    popularTokens,
    selectionType,
  });

  const { isSearching, showNoResults } = useSwapToEmptyStates({
    searchTerm,
    status,
    heldSearchMatches,
    verifiedSearchMatches,
    unverifiedSearchMatches,
  });

  // Dismiss the picker, then apply the store writes after the slide
  // completes. Doing the writes synchronously re-renders the revealed amount
  // screen mid-transition, which on Android cancels the dismiss animation
  // (the flash); deferring keeps the slide smooth.
  const dismissThenApply = (apply: () => void) => {
    navigation.goBack();
    InteractionManager.runAfterInteractions(apply);
  };

  // A Soroban pick can wait on /token-details; these let a newer pick or the
  // picker closing win over its late result.
  const pickIdRef = useRef(0);
  const pendingPickRef = useRef<string | null>(null);
  useEffect(
    () => () => {
      pickIdRef.current += 1;
    },
    [],
  );

  const handleHeldPress = (
    balance: HeldBalanceItem,
    source:
      | SwapSelectionSource.BALANCES
      | SwapSelectionSource.POPULAR
      | SwapSelectionSource.SEARCH,
  ) => {
    pickIdRef.current += 1;
    pendingPickRef.current = null;
    const descriptor = descriptorFromBalance(balance);
    if (selectionType === SWAP_SELECTION_TYPES.SOURCE) {
      // Source picker is holdsOnly, so `source` is either BALANCES (idle)
      // or SEARCH (active-search match against a held token). POPULAR
      // never reaches the source picker.
      const sourceSource:
        | SwapSelectionSource.BALANCES
        | SwapSelectionSource.SEARCH =
        source === SwapSelectionSource.SEARCH
          ? SwapSelectionSource.SEARCH
          : SwapSelectionSource.BALANCES;
      analytics.track(AnalyticsEvent.SWAP_SOURCE_SELECTED, {
        asset_code: metricAssetCode(balance.tokenCode, descriptor.issuer) ?? "",
        asset_issuer: descriptor.issuer ?? "",
        list: sourceSource,
        ...swapSourceProps(entrySource),
      });
      dismissThenApply(() => {
        // If the new source equals the current destination, clear destination
        // so the user can pick a different token there.
        if (destinationToken && destinationToken.id === balance.id) {
          setDestinationToken(null);
        }
        // setSourceToken resets the amount on an actual token change (see the
        // swap store), preventing the prior amount from briefly tripping the
        // insufficient-balance check against the new token's balance.
        setSourceToken(balance.id, balance.tokenCode ?? "");
      });
    } else {
      analytics.track(AnalyticsEvent.SWAP_DESTINATION_SELECTED, {
        asset_code: metricAssetCode(balance.tokenCode, descriptor.issuer) ?? "",
        asset_issuer: descriptor.issuer ?? "",
        requires_trustline: descriptor.requiresTrustline,
        list: source,
        ...swapSourceProps(entrySource),
      });
      dismissThenApply(() => {
        // If the new destination equals the current source, clear source so
        // the user can pick a different token there.
        if (sourceTokenId && sourceTokenId === descriptor.id) {
          setSourceToken("", "");
        }
        setDestinationToken(descriptor);
      });
    }
  };

  // Non-held tokens only appear in destination mode (popularTokens / non-held
  // search results). The source picker lists held tokens only, so this handler
  // is always destination-mode.
  const selectRecord = (
    record: FormattedSearchTokenRecord,
    source: SwapSelectionSource.POPULAR | SwapSelectionSource.SEARCH,
  ) => {
    const descriptor = descriptorFromSearchRecord(record);
    analytics.track(AnalyticsEvent.SWAP_DESTINATION_SELECTED, {
      asset_code: metricAssetCode(record.tokenCode, descriptor.issuer),
      asset_issuer: descriptor.issuer ?? "",
      requires_trustline: descriptor.requiresTrustline,
      list: source,
      ...swapSourceProps(entrySource),
    });
    dismissThenApply(() => {
      // If the new destination equals the current source, clear source.
      if (sourceTokenId && sourceTokenId === descriptor.id) {
        setSourceToken("", "");
      }
      setDestinationToken(descriptor);
    });
  };

  // navigate() bubbles from the swap stack up to the root stack.
  const openTokenDetails = (
    record: FormattedSearchTokenRecord,
    source: TokenChartSource,
    swapSelectionSource: SwapSelectionSource,
  ) => {
    pickIdRef.current += 1;
    pendingPickRef.current = null;
    (
      navigation as unknown as NativeStackNavigationProp<RootStackParamList>
    ).navigate(ROOT_NAVIGATOR_ROUTES.TOKEN_DETAILS_SCREEN, {
      ...detailsRouteForRecord(record, balanceItems),
      record,
      source,
      swapSelectionSource,
      swapSelectionType: selectionType,
    });
  };

  // A held row has no search record; the screen resolves it from balances.
  const openHeldTokenDetails = (
    balance: HeldBalanceItem,
    swapSelectionSource: SwapSelectionSource,
  ) => {
    pickIdRef.current += 1;
    pendingPickRef.current = null;
    (
      navigation as unknown as NativeStackNavigationProp<RootStackParamList>
    ).navigate(ROOT_NAVIGATOR_ROUTES.TOKEN_DETAILS_SCREEN, {
      tokenId: balance.id,
      tokenSymbol: balance.tokenCode ?? "",
      source: TokenChartSource.SWAP_PICKER,
      swapSelectionSource,
      swapSelectionType: selectionType,
    });
  };

  const heldViewDetails = (
    balance: HeldBalanceItem,
    swapSelectionSource: SwapSelectionSource,
  ) =>
    canViewDetails
      ? () => openHeldTokenDetails(balance, swapSelectionSource)
      : undefined;

  const handleRecordPress = (
    record: FormattedSearchTokenRecord,
    source: SwapSelectionSource.POPULAR | SwapSelectionSource.SEARCH,
  ) => {
    const recordId = recordTokenId(record);
    if (pendingPickRef.current === recordId) return;
    pickIdRef.current += 1;
    const pickId = pickIdRef.current;
    pendingPickRef.current = recordId;
    // Only the latest pick, made while the picker is open, may apply.
    const isLatest = () => {
      if (pickId !== pickIdRef.current) return false;
      pendingPickRef.current = null;
      return true;
    };
    withTokenDecimals(
      record,
      { publicKey: account?.publicKey ?? "", network },
      (resolved) => {
        if (isLatest()) selectRecord(resolved, source);
      },
      () => {
        if (!isLatest()) return;
        showToast({
          variant: "error",
          title: t("swapScreen.errors.tokenDetailsUnavailable"),
          toastId: "swap-token-details-unavailable",
        });
      },
    );
  };

  return (
    <BaseLayout insets={{ top: false, bottom: false }}>
      <BottomSheet
        modalRef={verifiedInfoSheetRef}
        customContent={
          <VerifiedTokenInfoBottomSheet
            bottomSheetModalRef={verifiedInfoSheetRef}
          />
        }
      />
      <BottomSheet
        modalRef={unverifiedInfoSheetRef}
        customContent={
          <UnverifiedTokenInfoBottomSheet
            bottomSheetModalRef={unverifiedInfoSheetRef}
          />
        }
      />
      <View className="pt-4">
        <Input
          placeholder={t("addTokenScreen.searchPlaceholder")}
          value={searchTerm}
          onChangeText={handleSearch}
          fieldSize="lg"
          autoCapitalize="none"
          autoCorrect={false}
          leftElement={
            <Icon.SearchMd size={16} color={themeColors.foreground.primary} />
          }
          endButton={{
            content: t("common.paste"),
            onPress: handlePasteFromClipboard,
          }}
        />
      </View>
      {/* 16px gap below the Input — mirrors the <View className="h-4" />
          spacer used by the Add-a-Token search box so the two pickers feel
          consistent regardless of which empty-state / list renders next. */}
      <View className="h-4" />

      {stellarExpertDown && (
        <View className="py-2">
          <Text sm secondary>
            {t("swapScreen.stellarExpertDown")}
          </Text>
        </View>
      )}

      {isSearching && (
        <View className="items-center py-8">
          <Spinner size="large" testID="search-loading-spinner" />
        </View>
      )}

      {showNoResults && !stellarExpertDown && (
        <View className="py-8">
          <Text sm secondary>
            {t("swapScreen.noResults", { term: searchTerm })}
          </Text>
        </View>
      )}

      {!isSearching && !showNoResults && (
        <SectionList
          sections={sections}
          keyExtractor={getItemKey}
          // Default sticky headers don't match the design — the "Your tokens"
          // and "Popular tokens" titles should scroll with the rows above
          // and below them.
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          ListFooterComponent={DefaultListFooter}
          renderSectionHeader={({ section }) => {
            let infoRef: React.RefObject<BottomSheetModal | null> | null = null;
            if (section.kind === "verified") {
              infoRef = verifiedInfoSheetRef;
            } else if (section.kind === "unverified") {
              infoRef = unverifiedInfoSheetRef;
            }
            if (infoRef) {
              // Tappable region spans the whole header (title + (i)) so the
              // user doesn't have to hit the small 16px icon.
              return (
                <TouchableOpacity
                  className="mt-4 mb-6 flex-row items-center gap-2 self-start"
                  hitSlop={10}
                  onPress={() => infoRef.current?.present()}
                  testID={`swap-to-${section.kind}-info-button`}
                >
                  <Text md medium secondary>
                    {section.title}
                  </Text>
                  <Icon.InfoCircle
                    size={16}
                    color={themeColors.foreground.secondary}
                  />
                </TouchableOpacity>
              );
            }
            return (
              <View className="mt-4 mb-6 flex-row items-center gap-2">
                <Text md medium secondary>
                  {section.title}
                </Text>
              </View>
            );
          }}
          renderItem={({ item, index, section }) => {
            const isSearchActive = !!searchTerm;
            // Only the "Your tokens" section takes the shared token row style
            // and a divider between its rows, none under the last. A held
            // token shown in another section keeps the default row.
            const isYourTokens = section.kind === "held";
            const isDivided = isYourTokens && index < section.data.length - 1;

            // "Your tokens" section always uses the held variant
            if (isYourTokens && isHeldToken(item)) {
              return (
                <>
                  <SwapTokenRow
                    variant="held"
                    rowStyle="shared"
                    balance={item}
                    network={network}
                    testID={`token-option-${item.tokenCode}`}
                    onViewDetails={heldViewDetails(
                      item,
                      SwapSelectionSource.BALANCES,
                    )}
                    onPress={() =>
                      handleHeldPress(item, SwapSelectionSource.BALANCES)
                    }
                  />
                  {isDivided ? <TokenRowDivider /> : null}
                </>
              );
            }

            // For Results section: check if the record matches a held balance
            if (!isHeldToken(item)) {
              const record = item;
              const heldMatch = balanceItems.find(
                (b) =>
                  b.id === recordTokenId(record) ||
                  ("contractId" in b && b.contractId === record.issuer) ||
                  (record.isNative && isNativeAssetId(b.id)),
              );

              if (heldMatch) {
                return (
                  <>
                    <SwapTokenRow
                      variant="held"
                      // An active search lists its held matches here, as
                      // records, under the "Your tokens" header.
                      rowStyle={isYourTokens ? "shared" : "default"}
                      balance={heldMatch}
                      network={network}
                      testID={`token-option-${heldMatch.tokenCode}`}
                      onViewDetails={heldViewDetails(
                        heldMatch,
                        isSearchActive
                          ? SwapSelectionSource.SEARCH
                          : SwapSelectionSource.POPULAR,
                      )}
                      onPress={() =>
                        handleHeldPress(
                          heldMatch,
                          isSearchActive
                            ? SwapSelectionSource.SEARCH
                            : SwapSelectionSource.POPULAR,
                        )
                      }
                    />
                    {isDivided ? <TokenRowDivider /> : null}
                  </>
                );
              }

              // Source mode never shows non-held tokens
              if (selectionType === SWAP_SELECTION_TYPES.SOURCE) {
                return null;
              }

              return (
                <SwapTokenRow
                  variant="non-held"
                  record={record}
                  network={network}
                  testID={`token-option-${record.tokenCode}`}
                  onViewDetails={
                    canViewDetails
                      ? () =>
                          openTokenDetails(
                            record,
                            TokenChartSource.SWAP_PICKER,
                            isSearchActive
                              ? SwapSelectionSource.SEARCH
                              : SwapSelectionSource.POPULAR,
                          )
                      : undefined
                  }
                  onPress={() =>
                    handleRecordPress(
                      record,
                      isSearchActive
                        ? SwapSelectionSource.SEARCH
                        : SwapSelectionSource.POPULAR,
                    )
                  }
                />
              );
            }

            // Defensive: a held token leaking outside the yourTokens
            // section would mean useSwapToSections' classification went
            // out of sync with this renderer. We don't crash, but we
            // surface it during development.
            if (__DEV__ && isHeldToken(item)) {
              // eslint-disable-next-line no-console
              console.warn(
                "SwapToScreen: held token rendered outside yourTokens section",
                item,
              );
            }

            return null;
          }}
        />
      )}
    </BaseLayout>
  );
};

export default SwapToScreen;
