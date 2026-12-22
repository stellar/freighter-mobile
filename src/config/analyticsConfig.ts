import { ALL_ROUTES_OBJECT } from "config/routes";

// Section refs (§N) below are to the token-price-graphs design doc:
// wallet-eng-monorepo/design-docs/token-price-graphs/token-price-graphs-design.md

/**
 * Analytics Event Definitions
 *
 * These events define all analytics tracking points in the Freighter mobile app.
 * Events are organized by category for better maintainability.
 */
export enum AnalyticsEvent {
  // Canonical screen-view event (#2883).
  //
  // Every screen load emits THIS single event carrying { screen_name, flow,
  // surface, step? }. The VIEW_* members below hold each screen's canonical
  // `screen_name` directly as their value; they are the identifiers that
  // components firing screen views manually (bottom sheets / detail sheets)
  // reference, and are NEVER emitted as event names themselves — they only
  // populate the `screen_name` prop on `screen.viewed`.
  SCREEN_VIEWED = "screen.viewed",

  // Screen Navigation Events (Auto-generated from routes)
  VIEW_WELCOME = "welcome",
  VIEW_CHOOSE_PASSWORD = "account_creator",
  VIEW_RECOVERY_PHRASE = "mnemonic_phrase",
  VIEW_IMPORT_WALLET = "recover_account",
  VIEW_LOCK_SCREEN = "unlock_account",
  VIEW_HOME = "account",
  VIEW_HISTORY = "account_history",
  VIEW_DISCOVERY = "discover",
  VIEW_TOKEN_DETAILS = "asset_detail",
  VIEW_ACCOUNT_QR_CODE = "view_public_key_generator",
  // Unified Scan/Receive screen (main #944): fires this per-tab view manually.
  // snake_case screen_name per the property-model grammar (was the legacy
  // "loaded screen: scan qr code").
  VIEW_SCAN_QR_CODE = "scan_qr_code",
  VIEW_GRANT_DAPP_ACCESS = "grant_access",
  VIEW_SIGN_DAPP_TRANSACTION = "sign_transaction",
  VIEW_SIGN_DAPP_TRANSACTION_DETAILS = "sign_transaction_details",
  // Canonical cross-platform name (RFC #2883): the extension emits
  // `sign_auth_entry` for the same dApp auth-entry signing screen. Mobile has
  // only this (details bottom-sheet) variant of the screen -- there is no
  // separate base `sign_auth_entry` -- so the value is reconciled to the
  // shared name to keep cross-platform funnels joined. The `_DETAILS` member
  // suffix reflects mobile's component structure and is unrelated to the wire value.
  VIEW_SIGN_DAPP_AUTH_ENTRY_DETAILS = "sign_auth_entry",
  VIEW_SEND_SEARCH_CONTACTS = "send_payment_to",
  VIEW_SEND_AMOUNT = "send_payment_amount",
  VIEW_SEND_CONFIRM = "send_payment_confirm",
  VIEW_SEND_TRANSACTION_DETAILS = "send_transaction_details",
  VIEW_SEND_PROCESSING = "send_payment_processing",
  VIEW_SEND_SUCCESS = "send_payment_success",
  VIEW_SWAP = "swap",
  VIEW_SWAP_AMOUNT = "swap_amount",
  // The Earn swap's "Swap from" sheet, as the extension names its source step.
  VIEW_SWAP_FROM_ASSET = "swap_from_asset",
  VIEW_SWAP_CONFIRM = "swap_confirm",
  VIEW_SWAP_TRANSACTION_DETAILS = "swap_transaction_details",
  VIEW_SWAP_PROCESSING = "swap_processing",
  VIEW_SWAP_SUCCESS = "swap_success",
  VIEW_SETTINGS = "settings",
  VIEW_PREFERENCES = "preferences",
  VIEW_CHANGE_NETWORK = "manage_network",
  VIEW_NETWORK_SETTINGS = "network_settings",
  VIEW_SHARE_FEEDBACK = "leave_feedback",
  VIEW_ABOUT = "about",
  VIEW_SECURITY = "security",
  VIEW_SHOW_RECOVERY_PHRASE = "show_recovery_phrase",
  VIEW_UNLOCK_RECOVERY_PHRASE = "unlock_recovery_phrase",
  VIEW_UNLOCK_SECRET_KEY = "unlock_secret_key",
  VIEW_SHOW_SECRET_KEY = "show_secret_key",
  VIEW_ACCOUNTS_RECOVERY = "accounts_recovery",
  VIEW_EDIT_ACCOUNT = "edit_account",
  VIEW_MANAGE_CONNECTED_APPS = "manage_connected_apps",
  VIEW_MANAGE_TOKENS = "manage_assets",
  VIEW_ADD_TOKEN = "add_asset",
  VIEW_REMOVE_TOKEN = "remove_asset",
  VIEW_MANAGE_WALLETS = "manage_wallets",
  VIEW_ADD_WALLET = "add_wallet",
  VIEW_CREATE_WALLET = "create_wallet",
  VIEW_IMPORT_SECRET_KEY = "import_secret_key",
  VIEW_BUY_XLM = "add_fund",
  VIEW_SEARCH_TOKEN = "search_asset",
  VIEW_ADD_TOKEN_MANUALLY = "add_asset_manually",

  // Earn (Blend deposit). Values match the extension's decided funnel
  // (earn_intro -> earn_deposit_select_token -> earn_deposit_amount ->
  // earn_deposit_review -> earn_deposit_processing -> earn_deposit_success)
  // so the two platforms merge into one funnel in Amplitude.
  // VIEW_EARN_INTRO/_REVIEW/_PROCESSING/_SUCCESS are fired manually (see
  // SCREEN_CATALOG / call sites below) since none of the four is a registered
  // route — the intro is a first-entry bottom sheet, not a screen.
  // VIEW_EARN_TOKEN_PICKER is fired manually too, once the intro drawn in the
  // picker's place is out of the way.
  VIEW_EARN_INTRO = "earn_intro",
  VIEW_EARN_TOKEN_PICKER = "earn_deposit_select_token",
  VIEW_EARN_AMOUNT = "earn_deposit_amount",
  VIEW_EARN_REVIEW = "earn_deposit_review",
  VIEW_EARN_TRANSACTION_DETAILS = "earn_deposit_transaction_details",
  VIEW_EARN_PROCESSING = "earn_deposit_processing",
  VIEW_EARN_SUCCESS = "earn_deposit_success",

  // Earn withdraw (Blend), named as the extension names them. The amount
  // screen is a route; the rest are fired manually, as their deposit
  // counterparts are.
  VIEW_EARN_WITHDRAW_AMOUNT = "earn_withdraw_amount",
  VIEW_EARN_WITHDRAW_REVIEW = "earn_withdraw_review",
  VIEW_EARN_WITHDRAW_TRANSACTION_DETAILS = "earn_withdraw_transaction_details",
  VIEW_EARN_WITHDRAW_PROCESSING = "earn_withdraw_processing",
  VIEW_EARN_WITHDRAW_SUCCESS = "earn_withdraw_success",

  // ---------------------------------------------------------------------------
  // Domain (action / outcome) events (#2883)
  //
  // Wire strings follow the shared cross-platform grammar `domain.action_past`
  // (dot domain, snake_case verb phrase). Terminal outcomes are separate events
  // (`completed` / `failed` / `rejected` / `blocked` / `submitted`). Several
  // legacy events collapse into one event carrying a discriminator property
  // (scan_target / decision / side / payment_type / safety / operation /
  // reason_code) supplied at the call site. `schema_version`, `surface`,
  // `network` and `account_id_hash` are added by buildCommonContext and must
  // NOT be hand-added at call sites.
  // ---------------------------------------------------------------------------

  // Onboarding / account creation
  CREATE_PASSWORD_SUCCESS = "onboarding.password_created",
  // carries reason_code
  CREATE_PASSWORD_FAIL = "onboarding.password_create_failed",
  VIEWED_RECOVERY_PHRASE = "onboarding.recovery_phrase_viewed",
  // Fires once from the signUp store action's success path (create-account
  // terminal point) — NOT from the recovery-phrase / biometrics UI screens.
  // The import/recover flow emits account_recovery.completed instead, matching
  // the extension's create-vs-recover split. Completion lifecycle still differs
  // from the extension (mobile: wallet-creation call; extension: mnemonic
  // confirm), so the two series aren't naively comparable.
  ACCOUNT_CREATOR_FINISHED = "onboarding.completed",

  // Authentication / recovery
  // NOTE: re-auth has no cross-platform mapping in #2883; the grammar is
  // applied consistently here (terminal completed / failed) and flagged for
  // review.
  RE_AUTH_SUCCESS = "reauth.completed",
  RE_AUTH_FAIL = "reauth.failed",
  RECOVER_ACCOUNT_SUCCESS = "account_recovery.completed",
  // carries reason_code
  RECOVER_ACCOUNT_FAIL = "account_recovery.failed",

  // Payments / send
  // payment.completed carries payment_type (payment | path_payment). Path /
  // routed payment outcomes are reported as swaps (see the analytics helper),
  // so a path-payment success emits swap.completed and a failure swap.failed.
  SEND_PAYMENT_SUCCESS = "payment.completed",
  // carries reason_code (direct payments only; path outcomes -> swap.failed)
  SEND_PAYMENT_FAIL = "payment.failed",
  SEND_PAYMENT_SET_MAX = "payment.max_amount_selected",
  // Reserved: not currently emitted on either platform (the legacy
  // type-selection events were retired without a replacement call site). Would
  // carry payment_type (payment | path_payment) if wired.
  PAYMENT_TYPE_SELECTED = "payment.type_selected",
  SEND_PAYMENT_RECENT_ADDRESS = "payment.recipient_recent_selected",
  // carries reason_code
  SIMULATE_TOKEN_PAYMENT_ERROR = "payment.simulation_failed",

  // Swap
  SWAP_SUCCESS = "swap.completed",
  // carries reason_code
  SWAP_FAIL = "swap.failed",
  // Consolidates the to-/from-picker opened events; carries side (from | to).
  SWAP_PICKER_OPENED = "swap.picker_opened",
  SWAP_DIRECTION_TOGGLED = "swap.direction_toggled",
  SWAP_TRENDING_TOKEN_TAPPED = "swap.trending_token_tapped",
  SWAP_TRENDING_SWAP_TO_PRESSED = "swap.trending_swap_to_pressed",
  SWAP_DESTINATION_SELECTED = "swap.destination_selected",
  SWAP_SOURCE_SELECTED = "swap.source_selected",
  SWAP_TRUSTLINE_ADDED = "swap.trustline_added",
  SWAP_XLM_RESERVE_INSUFFICIENT_SHOWN = "swap.xlm_reserve_insufficient_shown",
  SWAP_QUOTE_EXPIRED = "swap.quote_expired",

  // Earn deposit (Blend). No amounts/fiat on either event (product decision,
  // non-negotiable) -- only asset_code, pool_id, apy, matching how
  // payment.completed / swap.completed are shaped. Named earn.deposit_* to
  // match the extension's event name exactly (it uses earn.deposit_completed
  // / earn.deposit_failed) rather than mobile's usual <noun>_<verb> shape, so
  // the two platforms land in the same Amplitude funnel instead of splitting
  // it -- the VIEW_EARN_* events above already match the extension this way.
  EARN_DEPOSIT_SUCCESS = "earn.deposit_completed",
  // carries reason_code
  EARN_DEPOSIT_FAIL = "earn.deposit_failed",
  // Closing the processing screen before the deposit settled. The outcome
  // is still reported as completed or failed.
  EARN_DEPOSIT_DISMISSED = "earn.deposit_processing_dismissed",
  // The rest of the extension's Earn funnel, by the same names
  // (services/analytics/earn.ts).
  EARN_TOKEN_SELECTED = "earn.token_selected",
  EARN_BALANCE_INSUFFICIENT_SHOWN = "earn.balance_insufficient_shown",
  EARN_FUNDING_ACTION_SELECTED = "earn.funding_action_selected",
  EARN_POOL_DETAILS_OPENED = "earn.pool_details_opened",
  // A frozen pool's sheet opened: an entry into Earn turned away, or a
  // position's notice tapped. Carries the pool's backend status and what
  // opened it.
  EARN_POOL_FROZEN_INFO_OPENED = "earn.pool_frozen_info_opened",
  EARN_MAX_AMOUNT_SELECTED = "earn.deposit_max_amount_selected",
  EARN_XLM_FEE_INSUFFICIENT_SHOWN = "earn.deposit_xlm_fee_insufficient_shown",
  EARN_SIMULATION_FAILED = "earn.deposit_simulation_failed",
  // A token position's "Your position" / "Overview" tab changed.
  EARN_POOL_DETAILS_TAB_SELECTED = "earn.pool_details_tab_selected",

  // Earn withdraw (Blend), by the names the extension uses: each carries what
  // its deposit counterpart does, with the pool (services/analytics/earn.ts
  // and transactions.ts).
  EARN_WITHDRAW_COMPLETED = "earn.withdraw_completed",
  // carries reason_code, failure_category and liquidity_failure
  EARN_WITHDRAW_FAILED = "earn.withdraw_failed",
  EARN_WITHDRAW_PROCESSING_DISMISSED = "earn.withdraw_processing_dismissed",
  EARN_WITHDRAW_MAX_SELECTED = "earn.withdraw_max_amount_selected",
  EARN_WITHDRAW_LIMITED_INFO_OPENED = "earn.withdraw_limited_info_opened",
  EARN_WITHDRAW_LIQUIDITY_CHANGED_SHOWN = "earn.withdraw_liquidity_changed_shown",
  EARN_WITHDRAW_SIMULATION_FAILED = "earn.withdraw_simulation_failed",
  EARN_WITHDRAW_XLM_FEE_INSUFFICIENT_SHOWN = "earn.withdraw_xlm_fee_insufficient_shown",

  // Home's Positions tab (services/analytics/positions.ts), named as the
  // extension's events are.
  POSITIONS_POOL_SELECTED = "positions.pool_selected",
  POSITIONS_ROW_SELECTED = "positions.row_selected",
  POSITIONS_EMPTY_CTA_SELECTED = "positions.empty_cta_selected",
  POSITIONS_ACTIVITY_ROW_SELECTED = "positions.activity_row_selected",
  POSITIONS_ACTIVITY_DETAILS_ACTION_SELECTED = "positions.activity_details_action_selected",

  // Send collectible
  SEND_COLLECTIBLE_SUCCESS = "collectible_send.completed",
  // carries reason_code
  SEND_COLLECTIBLE_FAIL = "collectible_send.failed",

  // Signing / dApp
  GRANT_DAPP_ACCESS_SUCCESS = "dapp_access.granted",
  // User declined the connection prompt; carries origin only.
  GRANT_DAPP_ACCESS_FAIL = "dapp_access.rejected",
  // System auto-declined a connection (not a user decision); carries
  // origin + reason_code (e.g. not_authenticated).
  GRANT_DAPP_ACCESS_BLOCKED = "dapp_access.blocked",
  SIGN_TRANSACTION_SUCCESS = "signing.transaction_approved",
  SIGN_TRANSACTION_FAIL = "signing.transaction_rejected",
  // Signing threw for a reason the user did not choose. Kept distinct from
  // SIGN_TRANSACTION_FAIL, which is the user declining. Mirrors the message
  // and auth-entry families, which have carried both halves from the start.
  SIGN_TRANSACTION_FAILED = "signing.transaction_failed",
  // signing.transaction_blocked (memo_required): NOT emitted on mobile — the
  // memo-required state is a passive UI gate (disabled confirm button), not a
  // reachable block/refuse branch. Extension emits it; kept for a shared catalog.
  SIGN_TRANSACTION_MEMO_REQUIRED_FAIL = "signing.transaction_blocked",
  SUBMIT_TRANSACTION_SUCCESS = "transaction.submitted",
  SIGN_MESSAGE_SUCCESS = "signing.message_approved",
  // Runtime signing failure (carries reason_code).
  SIGN_MESSAGE_FAIL = "signing.message_failed",
  // User-reject case; emitted from WalletKitProvider's reject path (distinct
  // from the runtime SIGN_MESSAGE_FAIL).
  SIGN_MESSAGE_REJECTED = "signing.message_rejected",
  SIGN_AUTH_ENTRY_SUCCESS = "signing.auth_entry_approved",
  // Runtime signing failure (carries reason_code).
  SIGN_AUTH_ENTRY_FAIL = "signing.auth_entry_failed",
  // Catalog member for the user-reject case; see SIGN_MESSAGE_REJECTED.
  SIGN_AUTH_ENTRY_REJECTED = "signing.auth_entry_rejected",

  // Assets / trustlines
  // asset.added carries asset_code + asset_issuer.
  ADD_TOKEN_SUCCESS = "asset.added",
  REMOVE_TOKEN_SUCCESS = "asset.removed",
  // carries operation (add | remove) + reason_code
  TOKEN_MANAGEMENT_FAIL = "asset.operation_failed",
  // Consolidates the add-token confirmed / rejected prompt responses; carries
  // decision (confirm | reject) + asset_code + source (manage_assets on mobile).
  ASSET_ADD_RESPONDED = "asset_add.responded",
  // Consolidates the remove-token confirmed / rejected prompt responses;
  // carries decision (confirm | reject) + asset_code + source (manage_assets).
  ASSET_REMOVE_RESPONDED = "asset_remove.responded",
  MANAGE_TOKEN_LISTS_MODIFY = "asset_list.modified",
  // Consolidates the three trustline-removal failure reasons; carries
  // reason_code (has_balance | buying_liabilities | low_reserve).
  TRUSTLINE_REMOVE_FAILED = "trustline_remove.failed",

  // Account management
  ACCOUNT_SCREEN_ADD_ACCOUNT = "account.created",
  ACCOUNT_SCREEN_IMPORT_ACCOUNT = "account.imported",
  // The active account went from unfunded (USD value zero) to funded (USD
  // value above zero) on PUBLIC. No event-specific properties.
  ACCOUNT_FUNDED = "account.funded",
  // carries reason_code
  ACCOUNT_SCREEN_IMPORT_ACCOUNT_FAIL = "account.import_failed",
  VIEW_PUBLIC_KEY_ACCOUNT_RENAMED = "account.renamed",
  COPY_PUBLIC_KEY = "account.public_key_copied",
  VIEW_PUBLIC_KEY_CLICKED_STELLAR_EXPERT = "account.stellar_expert_opened",

  // Recovery phrase
  COPY_BACKUP_PHRASE = "recovery_phrase.copied",
  DOWNLOAD_BACKUP_PHRASE = "recovery_phrase.downloaded",

  // History
  // Extension-only: mobile's history is a full tab screen (covered by
  // screen.viewed); there is no discrete "open full history" gesture to
  // instrument. Kept for a shared catalog.
  HISTORY_OPEN_FULL_HISTORY = "history.full_history_opened",
  HISTORY_OPEN_ITEM = "history.item_opened",

  // Cross-platform aligned wire string — matches the extension's `app.opened`
  // so the app-open funnel merges across platforms. (The domain.action_past
  // renames for other events land in later slices; app.opened is
  // foundation-owned, so its alignment belongs here.)
  APP_OPENED = "app.opened",

  // Blockaid
  // Consolidates the four scan events; carries scan_target
  // (domain | transaction | asset | asset_bulk) + result. A scan failure emits
  // BLOCKAID_SCAN_FAILED (scan_target + reason_code).
  BLOCKAID_SCAN_COMPLETED = "blockaid.scan_completed",
  BLOCKAID_SCAN_FAILED = "blockaid.scan_failed",
  // Reserved: the extension emits this from its "report warning" affordance
  // (reportAssetWarning / reportTransactionWarning); mobile has no such
  // affordance yet. Kept in the catalog so the wire string isn't reinvented and
  // drifts if mobile adds one — mirrors how one-sided events are reserved on
  // both platforms (e.g. transaction.submitted, dapp_access.blocked).
  BLOCKAID_WARNING_REPORTED = "blockaid.warning_reported",

  // Token price chart (design §7.5) — FROZEN cross-platform wire strings,
  // identical on the extension from day one. token_chart.loaded is an
  // OUTCOME event fired when the history fetch resolves (has_data: false on
  // empty) — deliberately NOT a screen view: screen.viewed (asset_detail)
  // already covers the detail-view open, and a chart-view event would
  // duplicate it one-for-one.
  TOKEN_CHART_LOADED = "token_chart.loaded",
  /** Per-range VIEW (cache hits included), unlike loaded's per-network-fetch. */
  TOKEN_CHART_VIEWED = "token_chart.viewed",
  TOKEN_CHART_RANGE_CHANGED = "token_chart.range_changed",
  /** Once per drag-to-inspect activation, never per move (§7.5, Phase 3). */
  TOKEN_CHART_BRUSHED = "token_chart.brushed",

  // Onramp
  COINBASE_ONRAMP_OPENED = "onramp.coinbase_opened",

  // Discover
  DISCOVER_PROTOCOL_OPENED = "discover.protocol_opened",
  DISCOVER_PROTOCOL_DETAILS_VIEWED = "discover.protocol_details_viewed",
  DISCOVER_PROTOCOL_OPENED_FROM_DETAILS = "discover.protocol_opened_from_details",
  DISCOVER_TAB_CREATED = "discover.tab_created",
  DISCOVER_TAB_CLOSED = "discover.tab_closed",
  DISCOVER_ALL_TABS_CLOSED = "discover.all_tabs_closed",
  DISCOVER_WELCOME_MODAL_VIEWED = "discover.welcome_modal_viewed",

  // Rebrand announcement (existing users only)
  REBRAND_ANNOUNCEMENT_VIEWED = "rebrand.announcement_viewed",
  // carries source (close | continue | back)
  REBRAND_ANNOUNCEMENT_DISMISSED = "rebrand.announcement_dismissed",

  // Ethena launch promo (USDe and sUSDe)
  // carries source (launch | banner)
  ETHENA_LAUNCH_PROMO_VIEWED = "ethena_launch.promo_viewed",
  // carries token (USDe | sUSDe)
  ETHENA_LAUNCH_SWAP_TAPPED = "ethena_launch.swap_tapped",
  // carries token (USDe | sUSDe)
  ETHENA_LAUNCH_RECEIVE_TAPPED = "ethena_launch.receive_tapped",
  ETHENA_LAUNCH_LEARN_MORE_TAPPED = "ethena_launch.learn_more_tapped",
  ETHENA_LAUNCH_BANNER_DISMISSED = "ethena_launch.banner_dismissed",

  // Theme picker in Preferences; same name as the extension
  // carries preferred_theme, previous_preferred_theme (system | light | dark)
  THEME_CHANGED = "theme.changed",

  // Platform-only events (retained; renamed to the shared grammar)
  QR_SCAN_SUCCESS = "qr_scan.completed",
  // carries reason_code
  QR_SCAN_ERROR = "qr_scan.failed",
  // Consolidates the banner / screen store-open events; carries
  // source (banner | screen).
  APP_UPDATE_STORE_OPENED = "app_update.store_opened",
  APP_UPDATE_CONFIRMED_SKIP_ON_SCREEN = "app_update.skip_confirmed",
  DEVICE_JAILBREAK_DETECTED = "device_security.jailbreak_detected",
  // carries reason_code
  DEVICE_JAILBREAK_FAILED = "device_security.jailbreak_detection_failed",
}

/**
 * Tags how the user reached the Swap source / destination picker, carried as
 * the `trigger` property on the SWAP_PICKER_OPENED analytics event.
 *
 * - CTA: the missing-side prompt button (e.g. "Select a token" / "Sell")
 *   on SwapAmountScreen fired the navigation.
 * - DROPDOWN: the picker chip itself was tapped.
 *
 * The property was `source` until `source` came to mean where the swap was
 * opened from on every swap event, as in the extension; the values are
 * unchanged.
 */
export enum SwapPickerEntrypoint {
  CTA = "cta",
  DROPDOWN = "dropdown",
}

/**
 * Tags which list bucket the user picked a swap token from, carried as `list`
 * on SWAP_SOURCE_SELECTED / SWAP_DESTINATION_SELECTED (it was `source` until
 * `source` came to mean where the swap was opened from). Wire values are an
 * Amplitude dashboard contract -- do not rename without coordinating with
 * analytics.
 */
export enum SwapSelectionSource {
  BALANCES = "balances",
  POPULAR = "popular",
  SEARCH = "search",
  TRENDING = "trending",
}

/** §7.5 `source` vocabulary for `token_chart.loaded`, shared with the extension. */
export enum TokenChartSource {
  BALANCES = "balances",
  SWAP_AMOUNT = "swap_amount",
  SWAP_PICKER = "swap_picker",
  ADD_TOKEN = "add_token",
}

/**
 * Cross-platform "flow" dimension for the canonical `screen.viewed` event.
 *
 * Each screen is assigned its best-fit flow so screen views can be funneled by
 * user journey in shared analytics dashboards. Values are the RFC's low-
 * cardinality flow vocabulary; a screen may omit `flow` when none fits.
 */
export enum AnalyticsFlow {
  ONBOARDING = "onboarding",
  SEND = "send",
  SWAP = "swap",
  SIGNING = "signing",
  ASSETS = "assets",
  SETTINGS = "settings",
  DISCOVERY = "discovery",
  SECURITY = "security",
  HISTORY = "history",
  EARN = "earn",
}

/**
 * Property bag carried by the single canonical `screen.viewed` event.
 *
 * - `screen_name`: canonical, cross-platform id — a named screen's VIEW_*
 *   enum value; auto-mapped routes derive it from the route name.
 * - `flow`: best-fit user journey (see AnalyticsFlow); omitted when none fits.
 * - `step`: a screen's position within a multi-step flow (see Step) rather than
 *   a distinct destination. Omitted for standalone screens.
 *
 * `surface` is intentionally NOT included here: it is added to every event by
 * the Slice-A common context (buildCommonContext -> getSurface()).
 */
/**
 * Canonical cross-platform `step` vocabulary (RFC #2883): a screen's position
 * within a multi-step flow. Closed set, applied identically on the extension —
 * a screen present on both platforms MUST carry the same `step`.
 *   - `confirm`:    the review/confirm stage before submitting (send/swap).
 *   - `processing`: the in-flight submission stage.
 *   - `success`:    the terminal completion stage of a flow.
 */
export type Step = "confirm" | "processing" | "success";

// A `type` alias (not an `interface`) so it stays assignable to the
// `Record<string, unknown>`-based `AnalyticsProps` at the track() call sites -
// interfaces are not assignable to an index signature, type aliases are.
export type ScreenViewedProps = {
  screen_name: string;
  flow?: AnalyticsFlow;
  step?: Step;
};

/**
 * Per-screen `flow`/`step` for named screens, keyed by the screen's canonical
 * `screen_name` (its VIEW_* enum value). The `screen_name` itself is the key,
 * so it isn't repeated inside. Routes NOT listed here (auto-mapped via
 * routeToScreenName) still emit `screen.viewed` with their route-derived
 * `screen_name` but carry no `flow` — see buildScreenViewedProps.
 */
const SCREEN_CATALOG: Record<string, { flow?: AnalyticsFlow; step?: Step }> = {
  // Onboarding / account creation
  [AnalyticsEvent.VIEW_WELCOME]: {
    flow: AnalyticsFlow.ONBOARDING,
  },
  [AnalyticsEvent.VIEW_CHOOSE_PASSWORD]: {
    flow: AnalyticsFlow.ONBOARDING,
  },
  [AnalyticsEvent.VIEW_RECOVERY_PHRASE]: {
    flow: AnalyticsFlow.ONBOARDING,
  },
  [AnalyticsEvent.VIEW_IMPORT_WALLET]: {
    flow: AnalyticsFlow.ONBOARDING,
  },
  // Adding a wallet from a live one; the extension files these under
  // onboarding too.
  [AnalyticsEvent.VIEW_ADD_WALLET]: {
    flow: AnalyticsFlow.ONBOARDING,
  },
  [AnalyticsEvent.VIEW_CREATE_WALLET]: {
    flow: AnalyticsFlow.ONBOARDING,
  },
  // Security / re-auth / secret material
  [AnalyticsEvent.VIEW_LOCK_SCREEN]: {
    flow: AnalyticsFlow.SECURITY,
  },
  [AnalyticsEvent.VIEW_SECURITY]: {
    flow: AnalyticsFlow.SECURITY,
  },
  [AnalyticsEvent.VIEW_SHOW_RECOVERY_PHRASE]: {
    flow: AnalyticsFlow.SECURITY,
  },
  [AnalyticsEvent.VIEW_UNLOCK_RECOVERY_PHRASE]: {
    flow: AnalyticsFlow.SECURITY,
  },
  [AnalyticsEvent.VIEW_UNLOCK_SECRET_KEY]: {
    flow: AnalyticsFlow.SECURITY,
  },
  [AnalyticsEvent.VIEW_SHOW_SECRET_KEY]: {
    flow: AnalyticsFlow.SECURITY,
  },
  [AnalyticsEvent.VIEW_ACCOUNTS_RECOVERY]: {
    flow: AnalyticsFlow.SETTINGS,
  },
  [AnalyticsEvent.VIEW_EDIT_ACCOUNT]: {
    flow: AnalyticsFlow.SETTINGS,
  },
  [AnalyticsEvent.VIEW_IMPORT_SECRET_KEY]: {
    flow: AnalyticsFlow.SECURITY,
  },
  // Home / assets
  [AnalyticsEvent.VIEW_HOME]: {
    flow: AnalyticsFlow.ASSETS,
  },
  [AnalyticsEvent.VIEW_TOKEN_DETAILS]: {
    flow: AnalyticsFlow.ASSETS,
  },
  // Both tabs of the unified Scan/Receive screen. They are catalogued like any
  // other screen so the manual per-tab emission retargets to `screen.viewed`.
  [AnalyticsEvent.VIEW_ACCOUNT_QR_CODE]: {
    flow: AnalyticsFlow.ASSETS,
  },
  [AnalyticsEvent.VIEW_SCAN_QR_CODE]: {
    flow: AnalyticsFlow.ASSETS,
  },
  [AnalyticsEvent.VIEW_MANAGE_TOKENS]: {
    flow: AnalyticsFlow.ASSETS,
  },
  [AnalyticsEvent.VIEW_ADD_TOKEN]: {
    flow: AnalyticsFlow.ASSETS,
  },
  [AnalyticsEvent.VIEW_REMOVE_TOKEN]: {
    flow: AnalyticsFlow.ASSETS,
  },
  [AnalyticsEvent.VIEW_SEARCH_TOKEN]: {
    flow: AnalyticsFlow.ASSETS,
  },
  [AnalyticsEvent.VIEW_ADD_TOKEN_MANUALLY]: {
    flow: AnalyticsFlow.ASSETS,
  },
  [AnalyticsEvent.VIEW_BUY_XLM]: {
    flow: AnalyticsFlow.ASSETS,
  },
  // History
  [AnalyticsEvent.VIEW_HISTORY]: {
    flow: AnalyticsFlow.HISTORY,
  },
  // Discovery
  [AnalyticsEvent.VIEW_DISCOVERY]: {
    flow: AnalyticsFlow.DISCOVERY,
  },
  // Signing / dApp
  [AnalyticsEvent.VIEW_GRANT_DAPP_ACCESS]: {
    flow: AnalyticsFlow.SIGNING,
  },
  [AnalyticsEvent.VIEW_SIGN_DAPP_TRANSACTION]: {
    flow: AnalyticsFlow.SIGNING,
  },
  [AnalyticsEvent.VIEW_SIGN_DAPP_TRANSACTION_DETAILS]: {
    flow: AnalyticsFlow.SIGNING,
  },
  [AnalyticsEvent.VIEW_SIGN_DAPP_AUTH_ENTRY_DETAILS]: {
    flow: AnalyticsFlow.SIGNING,
  },
  // Send payment
  [AnalyticsEvent.VIEW_SEND_SEARCH_CONTACTS]: {
    flow: AnalyticsFlow.SEND,
  },
  [AnalyticsEvent.VIEW_SEND_AMOUNT]: {
    flow: AnalyticsFlow.SEND,
  },
  [AnalyticsEvent.VIEW_SEND_CONFIRM]: {
    flow: AnalyticsFlow.SEND,
    step: "confirm",
  },
  [AnalyticsEvent.VIEW_SEND_TRANSACTION_DETAILS]: {
    flow: AnalyticsFlow.SEND,
  },
  [AnalyticsEvent.VIEW_SEND_PROCESSING]: {
    flow: AnalyticsFlow.SEND,
    step: "processing",
  },
  [AnalyticsEvent.VIEW_SEND_SUCCESS]: {
    flow: AnalyticsFlow.SEND,
    step: "success",
  },
  // Swap
  [AnalyticsEvent.VIEW_SWAP]: { flow: AnalyticsFlow.SWAP },
  [AnalyticsEvent.VIEW_SWAP_AMOUNT]: {
    flow: AnalyticsFlow.SWAP,
  },
  [AnalyticsEvent.VIEW_SWAP_FROM_ASSET]: {
    flow: AnalyticsFlow.SWAP,
  },
  [AnalyticsEvent.VIEW_SWAP_CONFIRM]: {
    flow: AnalyticsFlow.SWAP,
    step: "confirm",
  },
  [AnalyticsEvent.VIEW_SWAP_TRANSACTION_DETAILS]: {
    flow: AnalyticsFlow.SWAP,
  },
  [AnalyticsEvent.VIEW_SWAP_PROCESSING]: {
    flow: AnalyticsFlow.SWAP,
    step: "processing",
  },
  [AnalyticsEvent.VIEW_SWAP_SUCCESS]: {
    flow: AnalyticsFlow.SWAP,
    step: "success",
  },
  // Settings
  [AnalyticsEvent.VIEW_SETTINGS]: {
    flow: AnalyticsFlow.SETTINGS,
  },
  [AnalyticsEvent.VIEW_PREFERENCES]: {
    flow: AnalyticsFlow.SETTINGS,
  },
  [AnalyticsEvent.VIEW_CHANGE_NETWORK]: {
    flow: AnalyticsFlow.SETTINGS,
  },
  [AnalyticsEvent.VIEW_NETWORK_SETTINGS]: {
    flow: AnalyticsFlow.SETTINGS,
  },
  [AnalyticsEvent.VIEW_SHARE_FEEDBACK]: {
    flow: AnalyticsFlow.SETTINGS,
  },
  [AnalyticsEvent.VIEW_ABOUT]: {
    flow: AnalyticsFlow.SETTINGS,
  },
  [AnalyticsEvent.VIEW_MANAGE_CONNECTED_APPS]: {
    flow: AnalyticsFlow.SETTINGS,
  },
  [AnalyticsEvent.VIEW_MANAGE_WALLETS]: {
    flow: AnalyticsFlow.SETTINGS,
  },
  // Earn (Blend deposit). VIEW_EARN_INTRO/_REVIEW/_PROCESSING/_SUCCESS are not
  // routes -- they're retargeted to screen.viewed manually (BottomSheet's
  // analyticsEvent prop for the intro and review sheets; a direct track()
  // call for the inline processing/success screen), same mechanism as the
  // Scan/Receive per-tab views above.
  [AnalyticsEvent.VIEW_EARN_INTRO]: {
    flow: AnalyticsFlow.EARN,
  },
  [AnalyticsEvent.VIEW_EARN_TOKEN_PICKER]: {
    flow: AnalyticsFlow.EARN,
  },
  [AnalyticsEvent.VIEW_EARN_AMOUNT]: {
    flow: AnalyticsFlow.EARN,
  },
  [AnalyticsEvent.VIEW_EARN_REVIEW]: {
    flow: AnalyticsFlow.EARN,
    step: "confirm",
  },
  [AnalyticsEvent.VIEW_EARN_TRANSACTION_DETAILS]: {
    flow: AnalyticsFlow.EARN,
  },
  [AnalyticsEvent.VIEW_EARN_PROCESSING]: {
    flow: AnalyticsFlow.EARN,
    step: "processing",
  },
  [AnalyticsEvent.VIEW_EARN_SUCCESS]: {
    flow: AnalyticsFlow.EARN,
    step: "success",
  },
  // Earn withdraw (Blend), each at its deposit counterpart's step. Only the
  // amount screen is a route.
  [AnalyticsEvent.VIEW_EARN_WITHDRAW_AMOUNT]: {
    flow: AnalyticsFlow.EARN,
  },
  [AnalyticsEvent.VIEW_EARN_WITHDRAW_REVIEW]: {
    flow: AnalyticsFlow.EARN,
    step: "confirm",
  },
  [AnalyticsEvent.VIEW_EARN_WITHDRAW_TRANSACTION_DETAILS]: {
    flow: AnalyticsFlow.EARN,
  },
  [AnalyticsEvent.VIEW_EARN_WITHDRAW_PROCESSING]: {
    flow: AnalyticsFlow.EARN,
    step: "processing",
  },
  [AnalyticsEvent.VIEW_EARN_WITHDRAW_SUCCESS]: {
    flow: AnalyticsFlow.EARN,
    step: "success",
  },
};

/**
 * True when `event` is a known screen-view — i.e. a canonical `screen_name`
 * present in SCREEN_CATALOG. Such events are retargeted to the single
 * `screen.viewed` event; everything else (action/domain events) is tracked
 * unchanged.
 */
export const isScreenViewEvent = (event: string): boolean =>
  event in SCREEN_CATALOG;

/**
 * Builds the `screen.viewed` property bag for a screen: the `screen_name`
 * itself (a named screen passes its VIEW_* enum value; an auto-mapped route
 * passes its route-derived name) plus the catalogued `flow`/`step` (omitted
 * when the screen is not catalogued or carries none).
 */
export const buildScreenViewedProps = (
  screenName: string,
): ScreenViewedProps => {
  const meta = SCREEN_CATALOG[screenName];
  const props: ScreenViewedProps = { screen_name: screenName };
  if (meta?.flow) props.flow = meta.flow;
  if (meta?.step) props.step = meta.step;
  return props;
};

/**
 * Retargeting helper for manual screen-view emission sites (e.g. bottom
 * sheets that present a "screen"). Returns the `screen.viewed` props for a
 * catalogued screen-view event, or null for any non-screen event (which
 * should be tracked unchanged).
 */
export const getScreenViewedProps = (
  event: string,
): ScreenViewedProps | null =>
  isScreenViewEvent(event) ? buildScreenViewedProps(event) : null;

/**
 * Route-to-Analytics Mapping Configuration
 *
 * This configuration defines how routes are mapped to analytics events.
 * The system uses automatic transformation with manual overrides for special cases.
 */

/**
 * Automatically identifies routes that should NOT have analytics events.
 * Filters by "Stack" suffix to exclude navigator-level routes.
 */
const getRoutesWithoutAnalytics = (): Set<string> => {
  const excludedRoutes = new Set<string>();

  ALL_ROUTES_OBJECT.forEach((routeObject) => {
    Object.values(routeObject).forEach((routeName) => {
      // Exclude navigator-level routes (end with "Stack")
      if (typeof routeName === "string" && routeName.endsWith("Stack")) {
        excludedRoutes.add(routeName);
      }
    });
  });

  // The unified Scan/Receive screen fires per-tab view events manually
  // (VIEW_SCAN_QR_CODE / VIEW_ACCOUNT_QR_CODE), so the route itself must not
  // auto-track a generic view event.
  excludedRoutes.add("ScanReceiveScreen");

  // The reveal screen names itself from the step it's on (unlock_* first,
  // then show_* once the password is accepted). Tracking the route on
  // navigate would count a reveal before the password was checked.
  excludedRoutes.add("RevealSecretScreen");

  // The Earn token picker draws the first-run intro in its place, so it
  // reports its own view (VIEW_EARN_TOKEN_PICKER) once the picker is what
  // shows, as the extension does after its intro.
  excludedRoutes.add("EarnTokenPickerScreen");

  // A position's screens report no views, as in the extension, whose are
  // sheets over Home: opening them is `positions.pool_selected` and
  // `positions.row_selected`.
  excludedRoutes.add("PoolPositionScreen");
  excludedRoutes.add("TokenPositionScreen");

  return excludedRoutes;
};

// Routes that should NOT have analytics events (automatically generated)
export const ROUTES_WITHOUT_ANALYTICS = getRoutesWithoutAnalytics();

/**
 * Manual overrides for routes that don't follow the auto-transformation pattern.
 *
 * These are special cases where the automatic transformation doesn't produce
 * the correct analytics event name. Keep this list minimal!
 */
export const CUSTOM_ROUTE_MAPPINGS: Record<string, AnalyticsEvent> = {
  // Auth flow overrides (extension uses different names)
  ChoosePasswordScreen: AnalyticsEvent.VIEW_CHOOSE_PASSWORD,
  RecoveryPhraseScreen: AnalyticsEvent.VIEW_RECOVERY_PHRASE,
  ImportWalletScreen: AnalyticsEvent.VIEW_IMPORT_WALLET,
  LockScreen: AnalyticsEvent.VIEW_LOCK_SCREEN,

  // Add wallet override (extension uses a different name)
  AddAnotherWalletScreen: AnalyticsEvent.VIEW_ADD_WALLET,

  // Main tab overrides (extension uses different names)
  Home: AnalyticsEvent.VIEW_HOME,
  History: AnalyticsEvent.VIEW_HISTORY,
  Discovery: AnalyticsEvent.VIEW_DISCOVERY,

  // Root navigator overrides
  TokenDetailsScreen: AnalyticsEvent.VIEW_TOKEN_DETAILS,

  // Send payment overrides (extension uses different names)
  SendSearchContactsScreen: AnalyticsEvent.VIEW_SEND_SEARCH_CONTACTS,
  TransactionAmountScreen: AnalyticsEvent.VIEW_SEND_AMOUNT,

  // Settings overrides
  ChangeNetworkScreen: AnalyticsEvent.VIEW_CHANGE_NETWORK,
  ShareFeedbackScreen: AnalyticsEvent.VIEW_SHARE_FEEDBACK,
  // The legacy reveal splits across two routes: the password prompt is the
  // unlock step and the phrase itself is the show step, like Edit account.
  ShowRecoveryPhraseScreen: AnalyticsEvent.VIEW_UNLOCK_RECOVERY_PHRASE,
  YourRecoveryPhraseScreen: AnalyticsEvent.VIEW_SHOW_RECOVERY_PHRASE,

  // Buy XLM override
  BuyXLMScreen: AnalyticsEvent.VIEW_BUY_XLM,

  // Earn amount screens: their views are named for the flow (deposit or
  // withdraw), which the route names don't carry on their own.
  EarnAmountScreen: AnalyticsEvent.VIEW_EARN_AMOUNT,
  EarnWithdrawAmountScreen: AnalyticsEvent.VIEW_EARN_WITHDRAW_AMOUNT,
};

/**
 * Derives a canonical `screen_name` directly from a React Navigation route
 * name: drop the "Screen" suffix, split PascalCase, lowercase, and join runs
 * of non-alphanumeric chars with a single "_".
 *
 * Examples:
 * - "WelcomeScreen"    → "welcome"
 * - "SettingsScreen"   → "settings"
 * - "SwapAmountScreen" → "swap_amount"
 */
export const routeToScreenName = (routeName: string): string =>
  routeName
    .replace(/Screen$/, "")
    .replace(/([A-Z])/g, " $1") // Add space before capitals
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

/**
 * Resolves a route to its canonical `screen_name`, or null when the route
 * carries no analytics. A manual override (CUSTOM_ROUTE_MAPPINGS) wins;
 * otherwise the name is derived from the route.
 */
export const processRouteForAnalytics = (routeName: string): string | null => {
  // Check exclusion list first
  if (ROUTES_WITHOUT_ANALYTICS.has(routeName)) {
    return null;
  }

  // Check manual overrides first
  if (CUSTOM_ROUTE_MAPPINGS[routeName]) {
    return CUSTOM_ROUTE_MAPPINGS[routeName];
  }

  // Derive the screen_name directly for all other routes
  return routeToScreenName(routeName);
};

/**
 * Generates the complete route-to-screen_name mapping using ALL_ROUTE_OBJECTS.
 *
 * This function automatically discovers all routes and creates analytics mappings
 * without requiring manual maintenance of route lists.
 */
export const generateRouteToAnalyticsMapping = () => {
  const mapping: Record<string, string | null> = {};

  ALL_ROUTES_OBJECT.forEach((routeObject) => {
    Object.values(routeObject).forEach((routeName) => {
      if (typeof routeName === "string") {
        mapping[routeName] = processRouteForAnalytics(routeName);
      }
    });
  });

  return mapping;
};

/**
 * Pre-generated mapping of routes to analytics events.
 *
 * This mapping is generated once at module load time and provides
 * O(1) lookup performance for route-to-analytics conversion.
 */
export const ROUTE_TO_ANALYTICS_EVENT_MAP = generateRouteToAnalyticsMapping();

/**
 * Type-safe route discovery for compile-time checking.
 *
 * This type ensures that all route objects are properly typed
 * and can be used for analytics mapping.
 */
export type RouteObject = (typeof ALL_ROUTES_OBJECT)[number];
