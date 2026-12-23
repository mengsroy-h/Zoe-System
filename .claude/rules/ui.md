---
paths:
  - "ZoeW/src/app/**"
  - "ZoeW/src/ui/**"
  - "ZoeW/src/styles/**"
  - "ZoeW/src/core/{modals,view-state,store,theme-pref,text}.ts"
  - "ZoeW/src/platform/{document-io,file-output,haptics,orientation}.ts"
  - "ZoeW/src/features/{export,phone-suggest,monthly-report,daily-stats}.ts"
  - "ZoeW/public/{guide.html,boot-flags.js}"
  - "ZoeW/index.html"
  - "ZoeKeyGen/{index.html,style.css}"
---

# UI structure, modals, lists, toasts and CSS

> One area of [CLAUDE.md](../../CLAUDE.md): the rules for every task live there, and its map says when to read this file.

## Rule ➜ tool that locks it

| Area | Short rule | Tool |
|---|---|---|
| **Colors COD vs DOD** | COD and DOD in one row look different: COD keeps `money-collected`/`money-pending`; DOD adds `kind-dod` (`--money-dod-collected` / `--money-dod-pending`). Measure **computed color** in a real browser; draw sites derived from `app.js`; reverse: pure COD lines never carry `kind-dod` | `semantic-ui-color-test` · `page-nav-test` |
| **Dark mode** | Owner request: ☰ ➜ ឧបករណ៍ ➜ «🎨 រូបរាង (ពណ៌ App)» = system (default) · light · dark, device setting `zoew_theme_v1` (absent or unknown ➜ system · no PIN · kept across logout · `normalizeThemePref()`/`themeIsDark()` the single deciders) · system follows `prefers-color-scheme` live and other tabs follow `storage` (`listenThemeChanges()`; a lost storage write keeps the in-memory choice) · `boot-flags.js` sets `<html data-theme>` before the stylesheet with the same decision, `DocumentEffects` keeps it from `uiState.themeDark` · the theme enters `statusBarLayerSignature()` (APK bar icon tone) · `guide.html` (⛔ no JavaScript) follows the phone: its own `@media screen and (prefers-color-scheme: dark)` (every color rule decided or reasoned `GUIDE_KEEP`) · dark colors live only in `src/styles/theme-dark.css`, imported last, inside `@media screen` (print · PDF · labels stay light) ⛔ never touch locked `app.css` for it · every color rule of `app.css`/`react-root.css` (literal color, or a fill token used as text) has a dark override or a reasoned `KEEP` entry; an override of a base selector re-declares the state variants it would beat (`.x.active` · `.parent.is-on .x`) ⛔ never inline a fill token as text color in JSX (`--primary-text` · classes) · fill tokens stay fills (white text ≥ 4.5) and text uses `--ink-*` · measured in a real browser on 9 surfaces: strongly colored fills/text keep their hue family and visible text meets WCAG 4.5 (large 3) in dark | `tools/audit-tools/zoew/tests/dark-theme.test.tsx` · `npm run theme:check` |
| **Drawer categories** | `.drawer-group` collapsed by default · state `zoew_drawer_groups_v1` · independent. A category whose items are all hidden hides its header (`refreshDrawerGroups()` single choke point). Measure with `getBoundingClientRect()` (computed `display` resolves under a hidden parent) | `page-nav-test` · `zto-sync-banner-test` |
| **Modals** | `closeModal()` clears only that modal's state (or when the stack is empty) · the last opened is on top (ZoeKeyGen `openModalHelper()` reorders z-index · ZoeW `uiState.modalStack` ➜ `Modal.tsx`) ⛔ never order by fixed z-index or DOM order · a backdrop tap closes every modal except `noDismiss` ones and `BACKDROP_KEEP_MODALS` (Config · lookup API · Excel import — owner decision: long forms · «🗑️ ផ្ទៀងផ្ទាត់មុនដកកញ្ចប់» · «📋 បញ្ចូលច្រើន» · «📥 បញ្ជីកញ្ចប់ពី ZTO» — owner decision: a stray tap never drops a check, a scan run or a pulled list; «✍️ Sign · ZTO Palm» follows it: closing drops its photos, name and stage), which still close by their buttons · Back · Escape · keyboard focus stays in the topmost layer (`listenModalFocusTrap()` · `focusTrapLayer()`: the app lock screen while locked, else the topmost modal, else the open ☰ or 🔔 drawer): a `focusin` outside it (Tab · Shift+Tab · a Bluetooth keyboard or scanner sending Tab) moves to its first focusable element (Shift+Tab ➜ the last) with `preventScroll`, toasts excepted · Tab wraps at the real ends only (document order, parts folded inside a closed `<details>` skipped) and scrolls the wrapped control into view · a scrolling list that holds no control is itself a Tab stop (`tabIndex={0}` + `aria-label`) ⛔ never let Tab reach the page behind a modal (☰ · 🔔 · filters answered Enter behind the PIN and Activation modals while the backdrop blocked every tap) · a list inside a dialog hands the finger on at its end (`.modal .table-responsive`: `overscroll-behavior-y: auto`) ⛔ never `contain` there — on a low screen its last row and «បិទ» could not be reached · ⛔ close · delete · drop questions, and any question that appears after a wait, go through `askInApp()` (`askModal`), never `confirm()`: a scanner's Enter accepts the browser's own dialog unseen by `noteScannerKeyDown()`; «ត្រឡប់ក្រោយ» holds focus, and after a yes the shop, session and row are checked again (`stillHolds`), because a modal does not stop JavaScript · a question about a row names its phone and parcel count, and a parcel another device adds to that row meanwhile voids the answer (`rowCodes()`) · closing the last modal refocuses the hardware scanner on desktop even when the caret sat in that modal's field (`safeFocusScanner()` ignores a focused text field inside `.modal` once no modal is open — `activeElementIsInModal()`; a field outside modals keeps its focus) · the scan phone modal: Enter moves phone ➜ Locker ➜ COD ➜ DOD (`enterKeyHint` next · done) and Enter on DOD only blurs ⛔ Enter never saves (a scanner's trailing Enter must not turn a stray scan into a phone or money) · ⛔ the scan dialog never saves COD or DOD above `SCAN_MONEY_MAX` (`confirmPhone()`: lookup auto-save · «រំលង» · «យល់ព្រម» alike), and neither does the price edit (`saveEditedBarcodePrice()`) ➜ toast naming the field and amount, the dialog stays open with the field focused, nothing claimed or written · a money box whose `validity.badInput` is set (typed `5-` · `1e`: the browser reports `''`) is refused the same way in both dialogs ⛔ never parsed as `0` (`tools/audit-tools/zoew/tests/price-edit-input-guard.test.ts` · `tools/audit-tools/zoew/tests/scan-modal-bad-input.test.ts`); `guide.html` states the number (derived) | `lookup-prefetch-test` · `ui-flow-test` · `layout-check` · `tools/audit-tools/zoew/tests/modal-backdrop-keep.test.tsx` · `tools/audit-tools/zoew/tests/modal-focus-trap.test.ts` · `tools/audit-tools/zoew/tests/modal-list-keyboard.test.tsx` · `tools/audit-tools/zoew/tests/modal-nested-scroll-browser.test.ts` · `tools/audit-tools/zoew/tests/ask-dialog-scanner.test.tsx` · `modal-keyboard-test` · `tools/audit-tools/zoew/tests/scanner-focus-after-close.test.tsx` · `tools/audit-tools/zoew/tests/scanner-modal-queue.test.tsx` · `modal-keyboard-device-test` (ង) · `user-guide-test` |
| **Second tap** | `listenSecondTap()` (window capture, ahead of every other click listener): a tap at the place of the previous one whose target is no longer under the finger does nothing within `SECOND_TAP_MS` of that tap's work or of the latest layer change (dialog · drawer · ⋮ menu · lock screen) ⛔ it answered questions, pressed the row behind a closed dialog and dropped a second barcode from the scan queue · the pressed control still there ➜ every tap counts · another place, a later tap, a key press ➜ normal | `tools/audit-tools/zoew/tests/second-tap-browser.test.ts` |
| **Long text in a list cell** | A long barcode or phone in the scan list and in history breaks inside its own column (`overflow-wrap: anywhere`, `react-root.css`) ⛔ never over the amount beside it, on the narrowest phone or with Android's larger text · measure text with the app's own web font installed | `tools/audit-tools/zoew/tests/list-text-fit-browser.test.ts` |
| **Progress trackers** | Polling never consumes evidence (idempotent) | `connection-recovery-test` |
| **A new day while the app stays open** | `refreshViewsOnNewDay()` (boot · the existing 60s cycle · `visibilitychange`) redraws the history list and the entry page panels once when the app-zone day changes ⛔ never a new timer for it · the monthly report opens on the new month after a month change and keeps the chosen month within one month | `tools/audit-tools/zoew/tests/shop-function-qa.test.tsx` |
| **`data-act` ↔ second listener** | `el.on<evt> =` on an element with `data-act` ➜ fail (derived from real `index.html`; reverse: elements without `data-act` are free) | `action-binding-test` |
| DOM · state after logout | No customer data left · the scan dialog belongs to the session it opened in (`scanState.pendingScanSession`: database + `authGeneration`) ➜ a confirm after a switch saves nothing and closes it ⛔ never a scan of shop A saved into shop B (another tab saved shop B's Config) · a backend teardown and every session reset end the scan flow (`endScanFlow()`: `SCAN_FLOW_MODALS`) and the teardown re-renders the emptied views (no row of the old shop stays on screen) · `clearSensitiveModalFields()` closes ☰ and 🔔 by state (`drawerOpen` · `notifyDrawerOpen` = `false`) so the login dialog is never under the drawer ⛔ never `closeSideDrawer()` there (it marks 🔔 seen) · a device copy of a shop setting follows the shop now open: an empty `zoew_settings/exchange_rate` resets the rate to the default and drops `zoew_exchange_rate` ⛔ never keep another shop's rate · device settings that belong to a shop (`zoew_lookup_api_config` · `zoew_sheet_import_config`) carry `shop` = `shopScope()` (`src/core/shop-scope.ts`: Firebase `databaseURL` · Supabase `supabaseUrl#tenant` — the cleanup journal's basis) ➜ another shop or a shop not yet known ➜ unused (`shopOwnsSetting()`); a setting without `shop` binds to the first shop that reads it · UI derived from them (ZTO list button · ☰ ZTO group) recomputes whenever the shop becomes known or changes through `refreshShopBoundUi()`: boot · Lookup save · sign-in/restore (`proceedAfterLogin()`) · Supabase account arrived/changed/cleared (adapter `onTenantChanged`) ⛔ never only when ☰ opens | `dom-hygiene` · `state-hygiene` · `setup-link-logout-test` · `tools/audit-tools/zoew/tests/setup-lookup.test.tsx` · `tools/audit-tools/zoew/tests/login-over-drawer.test.tsx` · `tools/audit-tools/zoew/tests/exchange-rate-shop-switch.test.ts` · `tools/audit-tools/zoew/tests/shop-bound-settings.test.ts` · `tools/audit-tools/zoew/tests/shop-bound-ui-refresh.test.ts` |
| Layout | Assert both sides (no overflow and no squeeze) · modals: width in `--fs-unit` text units on tablet/desktop ≥ the phone width (or fills the screen), measured transform-free (`offsetWidth`: `.modal-content` pops in with a scale) · type scale: phone `<700` · tablet `700–991` · desktop `>=992` · history rows are measured **with data** (6 and 120 rows, 320–1280): nothing covers «កញ្ចប់សរុប» or an action button (`elementFromPoint`) · phone action buttons stay inside their cell · 3-digit row numbers never overlap the customer cell · the 3 stat-card labels wrap (⛔ never `nowrap`/ellipsis: `react-root.css` overrides the locked `app.css`) · the daily summary riel amounts (`#summary*Riel`) never break before «៛» · the ✖ close buttons (☰ and 🔔 drawers · scan modal) keep their look and take taps on 44×44 (`::after`) without covering a neighbour ⛔ never enlarge the navbar ☰ · 🔔 hit area (Chromium touch adjustment hands a touch just below the navbar to the button ➜ PTR never starts; `npm run native:check`) · «📁 យក Barcode ពីរូបភាព» and «📋 បញ្ចូលច្រើន» equal in width and height · a phone in landscape (< 992px · landscape · ≤ 500px tall) reaches every scan-page control (4 modes) at rest above the tab bar: the scan panel splits into 2 columns (mode buttons + remove banner + camera · the Barcode box at the top right, above a landscape keyboard) and the tab bar goes compact (icon beside label · tap ≥ 32px), `react-root.css` only; data-page filters likewise from 336px tall ⛔ never by changing snap (a drag under its proximity snaps back to 0) · `--tabbar-height` follows the bar after rotation · portrait keeps one column and stacked tab labels | `layout-check` · `fluid-type-focus-test` |
| **Undeclared CSS variables** | `var(--x)` without `--x` kills the whole declaration | `css-var-test` |
| Toasts tell the truth | "connected" ≠ "data arrived" ≠ "signed in"; success only after a durable commit. The Config and sign-in live toasts stay 🔄 while `initFirebase()` runs (`isInitializingFirebase`: the connected flag still belongs to the old shop) ⛔ never ✅ for a shop that has not connected. The live network toast (`noteConnectionTransition`) is one self-updating element · ✅ only when every listener is fresh **and** the connection phase (`connectionFlowSnapshot()`, read as `viewState.connectionPhase`) is past `syncing` · `recovering` · `blocked` — write recovery in flight (Firebase journal · Supabase replay, `db.recoveryState().recovering` enters `recovering` like the native state) ➜ «🔄 … កំពុងផ្ទៀងផ្ទាត់ការសរសេររង់ចាំ» · blocked ➜ settled ⚠️ naming ☰ ឧបករណ៍ (`liveWritePhaseState()`; the toast and the navbar never contradict each other) · past its 20s ceiling it turns into "⚠️ longer than usual" (never vanishes silently) and a late success shows ✅ once (`expireLiveToast()`) · one recovery ➜ one ✅ (`noteDbListenerAlive()` checks `liveSuccessCount()`) · the cap of 4 evicts ✅ ➜ ℹ️/⏳ ➜ ⚠️ ➜ ❌ (oldest per kind · live toasts last; `dropOldestToast()`) so a warning never vanishes under a burst of successes · toasts shown while the app is locked: section «App lock» · a ledger reconcile that ends after an auth/database switch is `stale` (`correctRevenueLedgerToActual()`) ➜ callers never message or send Sentry money for it | `toast-truth-test` · `toast-action-truth-test` · `tools/audit-tools/zoew/tests/network-toast.test.tsx` · `tools/audit-tools/zoew/tests/toast-live-expiry.test.tsx` · `tools/audit-tools/zoew/tests/recovery-toast-dedup.test.tsx` · `tools/audit-tools/zoew/tests/toast-visibility.test.tsx` · `tools/audit-tools/zoew/tests/ledger-stale-session.test.tsx` · `tools/audit-tools/zoew/tests/remove-stale-session.test.ts` · `tools/audit-tools/zoew/tests/network-toast-phase.test.tsx` · `tools/audit-tools/zoew/tests/backend-switch-late-sdk.test.ts` |
| **PDF print view** | PDF export (`exportDataAsPDF()`) ➜ `uiState.pdfExportView` ➜ `#pdfExportPrintArea` + `beginPdfPrint()` (web print dialog · APK printer plugin) · iOS and the Android WebView lay the page out again on every paper-size/orientation change and dispatch `beforeprint`/`afterprint` around each layout while the print sheet stays open ➜ `afterprint` only arms the restore (`armPdfExportRestore()`); the print view stays until the next `pointerdown`/`keydown` (`restoreAfterPdfExport()` · a new print disarms first · logout clears at once · APK: returning from the print UI (`resume` ➜ `PRINT_RETURNED_EVENT`) clears at once) ⛔ never clear the print view on `afterprint` (the next layout prints blank pages; measured with real `page.pdf()` re-layouts, 7 papers) | `tools/audit-tools/zoew/tests/print-relayout.test.tsx` · `layout-check` · `npm run native:check` |
| **React single DOM owner** | Feature code never touches DOM (`uiState.modalDisplay` · `viewState` · `src/app/refs.ts` · exceptions in `platform/document-io.ts`) · the React layer writes DOM only via JSX or `APP_ALLOWED` exits · PTR indicator from `ptrState` · `boot-flags.js` never touches React elements · every ref has a real `ref={…}` · `commitNow()` before measuring/focus · inputs uncontrolled · class-writing checkers translated only in `tools/audit-tools/zoew/runtime/audit-compat.ts` | `npm run purity:check` |
| **Big lists ↔ re-render** | List bodies subscribe only to their own fields (`useStoreFields`) · drag-heavy parents use `Memo…` versions · `HistoryRow` compares by value (`sameHistoryRowModel()`) · in-place edits + `renderHistory()` must render (`historyRenderSeq`) · producers assign new objects · big dialogs page by 20 with totals/search over all · history table pages by 50 (`HISTORY_PAGE_ROWS`, sentinel on `.table-responsive`); Android (APK and browser/PWA — `historyRowsWindowed()` is the single decider) mounts only the measured viewport rows plus overscan (`@tanstack/react-virtual`, spacers owned by JSX, scroll writes through `app/refs.ts`); iOS and desktop keep cumulative rows; a new view key (filter · search) returns the list to the top on every platform (no cascade of page loads); `renderHistory(data, viewKey)` keeps position on same-key syncs · APK status-bar measurement only when `statusBarLayerSignature()` changes and only **after** the frame (rAF ➜ task; ⛔ never inside rAF: it forces a whole-page layout mid-animation — APK only, grows with rows) · the navigation bar uses the same measurement on the bottom inset (`navigationBarInsetPx()` · `measureNavigationBarTone()`) and sets its icon tone only when it changes (`appliedNav`; `npm run native:check` 4ឃ2) · a paging sentinel observes the element that really scrolls (`.modal-content` · `.table-responsive` · `.trash-table-wrap`) ⛔ never a root that does not scroll (it sees the sentinel at once ➜ every page renders on open) | `tools/audit-tools/zoew/tests/list-render-scope.test.tsx` · `tools/audit-tools/zoew/tests/list-paging.test.tsx` · `layout-check` · `tools/audit-tools/zoew/tests/history-paging.test.tsx` · `tools/audit-tools/zoew/scripts/history-window-check.mjs` · `perf-check` · `npm run native:check` 4ឃ |

## Rules carried by specific checkers

| Rule | Tool |
|---|---|
| `@media` rules killed by a later base rule · class variants placed before their base on elements wearing both | `css-media-override.js` |
| Every class used has a CSS rule · every CSS class rule has a user in markup or code (a removed surface takes its rules along; dead rules inside locked `app.css` wait in `DEAD_ALLOWED` with a reason) | `css-classes.js` |
| No `infinite` animation while idle (count DrawFrame **and** BeginMainThreadFrame; reverse probes; ZoeKeyGen idle = 0 frames) | `perf-check.js` |

## 🏗️ Architecture

- ⛔ Functions are not globals — only the audit build (`VITE_EXPOSE_GLOBALS=1` ➜ `tools/audit-tools/zoew/runtime/expose-globals.ts`) exposes them;
  `window.<fn>` replacement works via plugin `zoew-audit-rebind`; production builds never have these bridges. State lives
  in stores (`src/core/state.ts`).
- `zoew_scan_history_cod_dod` is the single primary source (`onValue(dbRefHistory)` ➜ `scanHistory`); no second
  projection.
- Every parcel edit runs `runTransaction` on the **server** record.

## UI structure (ZoeW)

> Derived from real `index.html` and `app.js` (`doc-scope-test` part 6). Labels are the real Khmer UI text — keep verbatim.

| Part | id | Content |
|---|---|---|
| Page 1 — data | `pageData` | daily management, number search, history table, 2 stats buttons (📅 កញ្ចប់ប្រចាំថ្ងៃ · 💵 ចំណូលប្រចាំថ្ងៃ) |
| Page 2 — scan | `pageEntry` | 4 scan modes (parcel, Locker, «🔎 មើលលេខ» phone view, remove), camera, hardware scanner, image, «📋 បញ្ចូលច្រើន» (parcel mode only: `batchScanModal` ➜ `startBatchScan()`), scan queue strip `#scanQueueStrip` (Lookup on: «📥 ជួរ N · ✅ · ⚠️ · 🔎» · «📥 បញ្ចូល N» · «👁️ មើល» ➜ `scanQueueModal`), `parcelPanel`, `lockerPanel` |
| Bottom tab bar | `pageTabBar` | page switching (`switchAppPage`) |
| Drawer | `sideDrawer` | **4 collapsible categories** (`.drawer-group`, collapsed by default, state `zoew_drawer_groups_v1`): **ការតភ្ជាប់ និងទិន្នន័យ** (Config / Reconfig · API ស្វែងរកអតិថិជន · តារាងអតិថិជន · នាំចូល Excel ទៅ Sheet) · **ZTO** (បិទតាម ZTO ស្វ័យប្រវត្តិ · ទាញបញ្ជីកញ្ចប់ពី ZTO — these and the header appear only with Fast Mode) · **ចាក់សោ និងសុវត្ថិភាព** (ចាក់សោពេលបើក App · ចូលដោយក្រយៅដៃ ឬមុខ · ប្តូរ PIN — shown only while a PIN exists) · **ឧបករណ៍** (រូបរាង (ពណ៌ App) — 3-way theme control, first in the group · កំណត់ទូ Locker · ពិនិត្យសុខភាពប្រព័ន្ធ · លុបការសរសេររង់ចាំ — shown only while writes are `blocked`, PIN · បញ្ចប់ភស្តុតាងស្កេនរង់ចាំ — visible only when retained scan evidence exists, own PIN). ⛔ ចូល/ចាកចេញ sits in `.drawer-foot` with the version |
| Top (...) | `globalMoreMenu` | Export Data · របាយការណ៍អាជីវកម្មប្រចាំខែ · កែទឹកប្រាក់/កញ្ចប់ (PIN) · អត្រាប្រាក់ · ធុងសំរាម · Reset ចំនួនយករួច (PIN) · លុបទាំងអស់ (PIN) |
| Per-row (...) | `globalMoreMenu` | កែតម្លៃកញ្ចប់ · កែលេខទូរស័ព្ទ · លុប |
| 🔔 panel (navbar right) | `notifyDrawer` | 📦 near-expiry (24h) · 📤 removed (trash `returned` «ត្រឡប់», unseen count in the badge) — both collapsible groups · 📱 កំណែ App · 📲 Push on/off · 📢 announcements/maintenance (`public/announcements.json` + seller notices · 🧹 សម្អាត) · ⛔ "Powered By ZoeW" in this panel's footer |

- (...) menus close when an outside drag or history scroll starts; taps/scrolls inside still work; the open motion
  (`#globalMoreMenu`) honors Reduce Motion and never delays closing (`history-menu-dismiss-test.js`). A scroll closes the menu
  only when it moves the button (the scroller contains the anchor · the anchor left the DOM) or follows user input made
  **after** opening (`moreMenuScrollDismisses()` · `noteMoreMenuInput()`: input inside the menu or on its button never counts ·
  a `wheel` counts only when it starts a stream after a `MORE_MENU_WHEEL_GAP_MS` pause) ⛔ momentum or wheel inertia left over
  from before the tap never closes it (`tools/audit-tools/zoew/tests/more-menu-scroll.test.ts` · `history-menu-dismiss-test.js`).
  An open menu follows its button while layout moves it (an empty phone search pulls down 150ms after the tap blurs it):
  `followMoreMenuAnchor()` re-places it each frame with the opening formula (`moreMenuPlacement()`) until the button holds still
  for `MORE_MENU_FOLLOW_QUIET_MS` (it covers a slow re-render, the glide hold and the iOS pull-down resnap correction) or
  `MORE_MENU_FOLLOW_MAX_MS` passes; any rect change re-places it (no sub-pixel threshold) ⛔ never leave the menu where the button
  was when it opened (owner report: ⋮ and … opened hundreds of px from their button · `history-menu-dismiss-test.js` row and
  header, iOS and other paths · `tools/audit-tools/zoew/tests/more-menu-follow.test.ts` slow device and resnap timing).
  The keyboard closing after the tap blurs the phone search is layout too: within `MORE_MENU_FOLLOW_MAX_MS` of opening and with
  no user input after it, a window `resize` that keeps the width (the Android WebView grows `innerHeight`), a document
  scroll (`settleDocumentScroll()` back to 0) and a scroll of a box that holds the button once the viewport height or the
  pulled-up search panel differs from opening (`moreMenuViewportKey()`: the box grows and the browser pulls its `scrollTop`
  back · with an external keyboard or scanner the height stays, yet the panel still slides down and iOS puts `#appPages`
  back to 0) leave the menu open for the follow loop (`dismissGlobalMoreMenuOnResize()` · `moreMenuResizeDismisses()` ·
  `moreMenuScrollDismisses()`); a width change, new input, a later resize or scroll, or a box scroll with both unchanged
  (momentum moves the button) still closes it ⛔ never bind `closeGlobalMoreMenu` to `resize` directly (owner report, APK: «ចុច ... ទៅវាគ្រាន់តែ glitch menu មកបន្តិច …
  មិនបើក menu ទេ» · `tools/audit-tools/zoew/tests/more-menu-keyboard-close.test.ts` · `history-menu-dismiss-test.js`
  `checkMenuSurvivesKeyboardClose()` row, scrolled row and header in Chromium with `innerHeight` 420 ➜ 760).
- **🩺 ពិនិត្យសុខភាពប្រព័ន្ធ** (drawer): **9** rows, read-only — network · database (`databaseHealthLabel()`) · clock · License
  (Supabase: shop status) · storage · Service Worker · customer table · Apps Script version · Lookup. Count derived from
  `runHealthCheck()`; verdicts follow the core-table row «Health check»; the Apps Script path makes no network call.
- `entryScanMode` (`'parcel'` / `'locker'` / `'phone'` / `'remove'`) is the single branch point; every scan source goes through
  `triggerScanAction()`; `'remove'` isn't persisted (reload ➜ `'parcel'`); `'phone'` writes nothing (core-table row «Phone view»).
- `syncHistoryExpandedLock()` sets `history-expanded` on `#appPages` only when the **active page's** `.page-side` is
  `.collapsed` (`activePanelSections()` reads the DOM) — a stuck lock makes a page unscrollable (`page-nav-test.js`).
- Layout: `.page-side` + `.page-main`; phone = flex column; **≥992px** = grid (side column `clamp(340px, 27vw, 460px)` + rest), tab bar under the navbar
  via `order`. A closed drawer has `visibility: hidden`.

## Locked CSS invariants (`src/styles/*.css`)

`ZoeW/src/styles/app.css` is pinned by `forbidden-zone-lock` (no comments); React-only CSS goes to
`react-root.css` · `native.css`.

| Selector | Rule | Why |
|---|---|---|
| `.status-dot::after` | animate `transform`/`opacity` · online blinks 3 times then stops (`animation-iteration-count: 3`) · "connecting" `infinite` | no endless paint while idle (LTPO Hz · battery) |
| `.call-btn-recall` | blinks 5.5 times then stays `--action-danger` ⛔ never `infinite` | infinite background color repaints the main thread |
| `.app-navbar` | no `backdrop-filter` · `transform` · `transition` | blur cost; the top bar never hides |
| `.modal` | plain dark backdrop | opens on every scan |
| `.scan-line` | animate `transform`, not `top` | no layout per frame while decoding |
| `.page-main` · `.table-responsive` | 5-point table rules (scoped to `.page-main`) | equal card height · modals keep 62vh |
| `.mrep-table` | `width: max-content; min-width: 100%` ⛔ not `width: 100%` | otherwise `nowrap` text overlaps instead of scrolling |
| `.app-pages` | point 3 of the 5-point table; its two declarations live in **two separate** `@media (max-width: 991px)` blocks ➜ edit one, check the other ⛔ never merge the blocks | PTR dies otherwise |
| `#appPages.panel-gliding` | `scroll-snap-type: none` | snap fights the glide |
| data search pulled up (`.page-side.search-focus`, `react-root.css`) | `.app-pages` `overflow-y: hidden` · `> .app-page.active` `height: 100%` · `.page-side.search-focus + .page-main` `flex: 1 1 0; min-height: 0; height: auto` (the list card takes only the space under the search card, like `history-expanded`) ⛔ never switch `.app-pages` `display` | the full-height card overflowed by the search card ➜ a short result list chained the drag to `#appPages` and snapped the search card under the navbar · a long list's last row sat below the screen |
| `.app-pages.history-expanded` | `display: block` + `> .app-page.active { height: 100% }` ⛔ never switch `.app-pages` `display` by mode | rebuilding the whole layout tree on every drag (`panel-motion-test` part 8) |
| `.table-responsive` | `padding-bottom: var(--tabbar-height)` | bar space inside the scroll container |
| `.page-main` / `.app-card` clip | `--tabbar-height`, not `--chrome-bottom`; Android card edges are paint only | safe-area sits below the viewport |
| `@supports (-webkit-touch-callout: none)` | separate iOS path | no `clip-path` on Safari |
| `.boot-splash` | `pointer-events: none` | never swallows taps |
| `.boot-splash-bar > span` | moves inside the bar (`width: 40%`, `translateX(0 → 150%)`) | no overflow at 320px |
| every `font-size` | `calc(N * var(--fs-unit))`, no fixed `px` (except `#pdfExportPrintArea`) | consistent scaling |
| `:focus-visible` · text inputs | 2px outline ring; `outline: none` needs a `:focus` replacement | keyboard/hardware-scanner users |
| `.modal-content` · `.modal-btns button` | 46px tall; non-text controls reset `min-height: 0; padding: 0; flex: none` | tap targets without stretched checkboxes |
| overrides of `.modal-content` and children | sit **after** the general rule (or raise specificity); guards compare `getComputedStyle()` with values derived from real CSS | equal specificity ➜ order decides ➜ silent death |
| `.btn-biometric` · `.bio-ico` · `.bio-label` | white background, red border, `margin-bottom`; label in 2 spans | not mistaken for an error box; flex `gap` needs elements |
| ZoeKeyGen `.app-container` · `#appContainer` | 2-column grid at `≥900px`, `max-width: 1180px`; show/hide by class `hidden`, not `style.display` | inline display beats the media query |

Type scale: phone `< 700px` (clamp to 1.1px) · tablet `700–991px` (floor 1.2px) · desktop `>= 992px` (up to 1.35px), two
declarations only ⛔ `< 700px` and `>= 992px` never change ⛔ ZoeKeyGen unchanged (`tabletStep: null`). Show/hide via
class, column widths in CSS. `--fs-unit` is registered (`@property --fs-unit { syntax: '<length>' }`, `react-root.css`) ➜ it computes to px
at `:root` and a height-only resize (APK keyboard) never recalcs every element ⛔ never unregister it (`perf-check` keyboard).

## Frame rate and lite mode

- `sampleFramePace()`: median of 90 rAF intervals, clamped `[10, 120]`. `longFrameThresholdMs()` = frame budget × 1.6
  (min 12ms) ⛔ no fixed number.
- `setupAdaptivePerformance()` measures twice (1.5s and 10s); `body.perf-lite` only when both drop; never touches
  business features. Each round measures the rate and the pace in **one** window (`sampleFramePace()`: budget = that
  window's median) ⛔ never in separate windows — an LTPO display switching 120 ➜ 60 between them counts every normal
  60Hz frame as long.
- High-refresh devices are learned, not guessed: `sampleScrollHz()` (passive capture `scroll` · ≤ 1 per
  `SCROLL_HZ_GAP_MS` · `DISPLAY_HZ_SAMPLES` frames · median) raises `uiState.displayHzPeak` (max only · `zoew_display_hz_peak_v1` per
  device); ≥ `HIGH_REFRESH_HZ` ➜ never `perf-lite` and an existing one is cleared (`noteDisplayHzPeak()`). Guard:
  `tools/audit-tools/zoew/tests/adaptive-refresh.test.ts`.
