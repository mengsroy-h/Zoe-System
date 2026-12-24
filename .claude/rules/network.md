---
paths:
  - "ZoeW/src/services/{connection,connection-flow,network,db-listeners,daily-window,firebase-init,firebase-sdk,firebase-websocket-observation,firebase-auth-owner,local-logout-intent,supabase-rtdb,supabase-transport,supabase-sdk,supabase-backend,backend-types}.ts"
  - "ZoeW/src/platform/{sdk-listener-owner,boot-clock}.ts"
  - "ZoeW/src/core/{version,clock,elapsed,timezone,session-verification,state,store,shop-scope,storage,idb-store}.ts"
  - "ZoeW/src/sw/**"
  - "ZoeW/src/main.tsx"
  - "ZoeW/src/app/lifecycle/**"
  - "ZoeW/src/app/behaviors/health-live.ts"
  - "ZoeW/src/app/components/health/**"
  - "ZoeW/src/features/{auth,config,session,health-check,health-advice,health-license-status,health-database-read,pending-writes}.ts"
  - "ZoeW/{index.html,vite.config.mts,scripts/**,public/**}"
  - "ZoeKeyGen/{sw.js,app.js}"
---

# Connection, listeners, Service Worker, clock, health check

> One area of [CLAUDE.md](../../CLAUDE.md): the rules for every task live there, and its map says when to read this file.

## Rule ➜ tool that locks it

| Area | Short rule | Tool |
|---|---|---|
| **Accumulating listeners** | N real cycles ➜ listener and node counts never grow | `listener-leak-test.js` |
| Clock | Section «Clock» | `clock-hygiene` |
| **Rate ceilings ↔ clock** | Elapsed time via `elapsedSince()` (backwards ➜ fail-open). Stamps it measures are minted with `Date.now()` (a `getServerNow()` stamp ➜ `Infinity` ➜ ceilings dissolve), as variables or properties. Retention stamps (`deletedAt`) keep their server-estimate minting; eligibility follows the trusted clock bounds in section «Clock». One property never holds two bases | `monotonic-gate-test` · `clock-basis-test` · `zto-sync-banner-test` |
| Connection · recovery | Complete rollout on every executing tab/device before relying on the client-only local logout fence; Service Worker `clients.claim()` does not replace running old JavaScript. Unconfirmed SDK/server logout may leave old-client credentials valid; server-revoked Supabase SIDs remain independently denied. Preserve/reconcile pending journals before updating; never clear storage or force reload unresolved work. Failed listeners come back; the SDK recovers. Local logout enters a terminal `signed-out` state immediately: reject new business writes, detach data views, retain unfinished journals, and allow explicit re-login. Bind the logout intent to backend and UID before SDK effects; verify local persistence for a restart guarantee. Capture the first implicit-auth intent synchronously before awaiting SDK restoration or persistence; retain that original proof across listener reattachment, configuration changes and role checks. A changed scope/config invalidates the pending proof. An intent already unacknowledged at startup stays invalid for implicit admission even if another tab later acknowledges that same nonce; owned credential acknowledgement remains a separate path. The first null callback consumes it; a newly created Auth or an owned explicit accepted login supplies the next admission boundary. Session storage only protects the current tab. A matching owned credential login acknowledges only its captured intent and retains that original intent witness through acceptance and role verification; a foreign logout acknowledged during or after ACK cannot be adopted by an older credential result. Rejecting that proof fences late automatic SDK callbacks too. Later logout and old request witnesses remain fenced. Observe shared intent changes with owned lifecycle cleanup. SDK timeout cannot retain decrypted credentials indefinitely; an unconfirmed SDK logout without durable local intent must warn against closing, refreshing or opening another tab, never claim a completed logout. A switch between Firebase and Supabase tears the old backend down before awaiting the other SDK (`tearDownBackend()`) ➜ a late or failed SDK leaves no live old session, and the SDK retry doors (`isDatabaseInitialized` gates) complete the switch when it arrives · phase `unavailable` is never shown as online. Reloading to recover the SDK first measures reachability of the SDK host (`navigator.onLine` lies) · CSP `connect-src` allows it · Supabase shops: the real app + real adapter leave green within the liveness ceiling when the server drops or hangs (idle cycle · background resume), reconnect alone and receive changes made meanwhile; realtime down ➜ the poll fallback still delivers · a channel that isn't `SUBSCRIBED` (`CLOSED` · `CHANNEL_ERROR` · `TIMED_OUT` · `subscribe()` throws) is re-created on `SB_REALTIME_RETRY_STEPS_MS` (one timer · reset on `SUBSCRIBED` · a channel that rejoins by itself is kept · statuses from torn-down channels are ignored) · the fallback poll timer is re-armed only when realtime health changes or none is pending ⛔ never on every status (a failing channel reports on each retry and would postpone the poll for its whole first minute) | `connection-recovery-test` · `tools/audit-tools/zoew/tests/supabase-poll-starvation.test.ts` · `netlify-config-scope-test` · `supabase-app-network-e2e-test` · `tools/audit-tools/zoew/tests/supabase-unsent-tx.test.ts` · `tools/audit-tools/zoew/tests/supabase-realtime-ws.test.ts` · `tools/audit-tools/zoew/tests/backend-switch-late-sdk.test.ts` |
| **Zombie socket** | `.info/connected` = `true` is no proof. `probeDatabaseLiveness()` decides: real round trip (`get()` on `DB_LIVENESS_PROBE_PATH`; any reply incl. `permission_denied` = alive); only a 10s timeout disconnects (`forceDatabaseReconnect()`). Doors: hung `dbOp`/scan claim · wake from background ≥ 30s · 60s cycle (visible, no round trip in 55s). Never probe while a listener is pending · ≤ 1 disconnect per 30s · slow but alive ➜ no disconnect | `emu/app-network-e2e-test` |
| **Listeners dying alone** | Siblings never announce recovery for a dead listener — `.info/connected` and `.info/serverTimeOffset` too | `connection-recovery-test` |
| **Stale callbacks** | Every `onValue` callback has a generation gate (`listenerGeneration !== dbListenerGeneration`) — old callbacks after a database/auth switch never write old data or call `noteDbListenerAlive()`. The ownership proxy drops a data row's callbacks once its uid · auth generation · stored Config change ➜ every session change re-attaches: a uid change without a signed-out snapshot (Firebase cross-tab sync) runs the signed-out view reset (`clearSignedInView()` + `clearSensitiveModalFields()`) before `proceedAfterLogin()` · `proceedAfterLogin()` and Activation attach unless the rows belong to the current generation (`dbListenersBelongToSession()`; a re-login after a sign-out the SDK refused keeps `isDatabaseInitialized` with dead rows), and a sign-in that attaches shows its live sign-in toast (the same check, never `isDatabaseInitialized`) · a Config saved in another tab (`storage` on `zoew_firebase_config`) re-runs `initFirebase()` (`followStoredFirebaseConfig()`) ⛔ never leave rows attached across a session change (the view freezes while the phase says `ready`). Measured over real `DB_LISTENER_KEYS`. A backend switch (`initFirebase()` teardown, both apps) unsubscribes the old auth listener, clears its 8s recovery timer and bumps `authGeneration` **before** `deleteApp()` — Firebase delivers a pending `onAuthStateChanged` after `deleteApp()` — and detaches the old listeners through the old SDK (`firebaseState.fb` takes the new SDK only after teardown) · `setupAuthListener()` keeps one recovery timer (`authRecoveryTimeout`) ➜ a second call never leaves the old one armed · its stuck-auth recovery (`attemptAuthStorageRecovery()` deletes the Firebase IndexedDB every tab of the origin shares) runs only while the tab is visible ⛔ never from a hidden tab (it waits for `visibilitychange`) | `connection-recovery-test` · `tools/audit-tools/zoew/tests/registry-session-race.test.ts` · `tools/audit-tools/zoew/tests/backend-switch-detach.test.ts` · `tools/audit-tools/zoew/tests/session-listener-scope.test.ts` |
| **Daily window** | The daily revenue and pickup listeners ask only the days from `dailyWindowStartKey()` (the first day of the month `DAILY_WINDOW_MONTHS` − 1 back, app zone) through `orderByKey` + `startAt`; older days load on request (`requestDailyArchive()`: `endBefore` on both roots · `ready` only once both answer · a failure ➜ `failed`, one Sentry `zone: 'data'` until the next `ready` or a new session, no new attempt for `DAILY_ARCHIVE_RETRY_MS` · re-attached by every listener init of the same database + `authGeneration`; every listener init ends with `notifyDailyArchiveWatchers()`, so a wait of an earlier session ends there) and the view is the older days merged under the window · every screen or decision that reads a day passes `dailyScopeLoaded(scope)` (`''` = every day): data summary · daily stats · monthly report (screen · Excel · PDF) · collected and pickup measurability · Reset of «ទាំងអស់» · package count guard · ZTO list preview and import (the purged-pickup check needs every day; an import pressed before the older days arrive waits ≤ `DAILY_ARCHIVE_WAIT_MS` through `waitDailyArchive()`, then continues only in the same session and list, else refuses) ⛔ never a number or a decision from a partial view · a screen that needs older days requests them and re-renders through `watchDailyArchive()` · money writes and proofs read the server, never this view (Firebase runs a transaction's first pass on its local cache and a `startAt` view holds no day before it ➜ the updater saw `null`, returned nothing and the write never left the device) ➜ `runTransactionResolved()` first holds a plain `onValue` on a daily-root day that `dailyScopeLoaded(day)` does not cover (`txHoldDailyDay()`), runs the transaction after its first snapshot and drops it once the transaction settles; a session that ends before that snapshot ends the hold with `CONNECTION_SCOPE_CHANGED` (`not-applied`, nothing sent) ⛔ never a hold left pending across a session switch · a transaction that waits behind an unresolved one on the same path decides the hold again when it runs · the native pickup Reset holds its day the same way (a refused read ➜ `pickup_reset_refused`, nothing sent) · a refused read fails the transaction with that error ⛔ never run the updater on that empty cache · this covers days before the window only (a day inside it before the first window snapshot is the same as before the window existed) · a pickup mark on a day the view does not hold has an unknown prior state (`applyPickupMarksInMemory()` writes no partial day and returns `unknown`) ➜ its revert and a phone-edit reconcile decide that key from fresh server history + trash (`revertPickupMarks()` · `reapplyPickupMarks()`), a key found nowhere is left to pickup recovery ⛔ never undo it from the view · an SDK without `query` keeps the whole-root listener (no window) · detach drops every daily listener and the days it holds · the Supabase adapter answers these queries like the Firebase SDK (`sbQuery()`: key order `nameCompare` · an empty range ➜ `null` · `off(query)` that query only · `off(ref)` every query there) and the connection proxy registers a query under its base path (`off(query)` stops that query only · `off(ref)` every stream there) · an older-days snapshot or failure keeps the window days of the current view (`applyDailyView(kind, true)`: the days this device changed in memory since the last window snapshot stay until the next one) · a refused ZTO import names the older-days state (`dailyArchiveNote()`) · extraction checkers run the window on by default (`dailyWindowRuntime()`: every fixture day inside it, older days pending ➜ `''` scope unmeasurable) and pass `window: 'ready'` only where a scenario needs every day, each beside an assertion of the pending refusal or a reason | `tools/audit-tools/zoew/tests/daily-window.test.ts` · `tools/audit-tools/zoew/tests/supabase-daily-query.test.ts` · `tools/audit-tools/zoew/tests/pickup-old-day-revert.test.ts` · `tools/audit-tools/zoew/tests/tx-outcome-daily-hold.test.ts` · `emu/tx-disconnect` · `emu/supabase-adapter-parity` |
| **Each listener reports its own key** | A callback passing a sibling key hides its death from `dbListenerFailedPaths` (`dbListenerViewIsStale()` dies silently) | `listener-pending-key-test` |
| Reconnect ladder | The cycle never cuts a handshake | `reconnect-ladder-test` |
| Timeout · retry | Every `fetch` truly aborts — supabase-js too (`sbFetchWithCeiling()` is its `global.fetch`); Supabase SDK/RPC and KeyGen admin requests reject redirects before a second request can forward credentials · the Supabase `rpc()` token step has the same ceiling as its POST (`sbWithin()`) · no token while a session is still stored (refresh failing on a passing outage · supabase-js cooldown) ➜ `SbNetworkError('auth-unavailable')` (retry), never an anonymous RPC whose 401 becomes a final permission denial · with no session at all (sign-out clears it before the data views detach) every RPC is refused on the device the same way: no function is granted to `anon`, so an anonymous answer only looked like lost rights (`tools/audit-tools/zoew/tests/supabase-signout-offline.test.ts`) · a gateway 5xx on `rpc()` (`sbStatusIsGateway()`: 502 · 503 · 504 · 520–530) may follow a commit ➜ `SbNetworkError` (same `op_id` resent), never a final rejection; every resend of one write or transaction waits on that operation's own growing step (`retrySteps` by its attempts) ⛔ never only the shared step a successful pull resets (a server that keeps timing out received a resend every step 1); PostgREST 4xx and 500 stay final, except a 500 carrying Postgres `57014` (statement_timeout ➜ `SbNetworkError`, the same `op_id` resent) · a response body that cannot be read (transport) and a 2xx `zoe_write` reply that is empty or not JSON (adapter `rpc()`) are `SbNetworkError` too; other calls keep `bad_response` · a GoTrue 429 on a *refresh* is transient (`sbSoftenRefreshRateLimit()` ➜ 503 for supabase-js: the session stays) — a fast device clock makes every token look expired; sign-in 429 stays 429 · the adapter warns once when the server clock differs by more than `SB_CLOCK_SKEW_WARN_MS` (`onClockSkew`) | `network-timeout-test` · `tools/audit-tools/zoew/tests/supabase-transport-hang.test.ts` · `tools/audit-tools/zoew/tests/supabase-auth-unavailable.test.ts` · `tools/audit-tools/zoew/tests/supabase-gateway-5xx.test.ts` · `tools/audit-tools/zoew/tests/supabase-write-bad-body.test.ts` · `tools/audit-tools/zoew/tests/supabase-clock-skew.test.ts` · `tools/audit-tools/zoew/tests/supabase-write-retry-backoff.test.ts` |
| Network pressure | Concurrency ceilings | `network-pressure` · `license-network-pressure` |
| Service worker | Cache-first. Every fetch filling the SW cache uses `cache: 'no-cache'` (both apps: install `CORE_SHELL`/`OPTIONAL_SHELL` · revalidate · shell misses) · `immutable` only on hashed names (`/assets/*`) · navigation and direct assets like `/app.js` ➜ `index.html`; `guide.html` and `/guide` ➜ guide cache · sensitive queries never in cache keys · an HTML response never enters the cache under a non-HTML shell key (`responseFitsKey()`: during a deploy Netlify answers an old hashed asset with `index.html` 200 ➜ cached as the chunk, the dynamic import fails until the next SW) — install too: CORE entries are checked after `addAll` (`shellEntriesFit()` ➜ HTML under a non-HTML key fails the install) and an OPTIONAL entry answered with HTML is deleted · after the shell is cached the live `sw.js` must still name this `CACHE_VERSION` (`deployUnchangedDuringInstall()`: another version ➜ the install fails — unhashed files of two deploys never share a cache; unreadable · hung past `INSTALL_DEPLOY_CHECK_TIMEOUT_MS` ➜ accepted) · ⛔ background refresh and the cache-miss path never put a **new deploy** into an **old** cache (`shellDeployIsCurrent()` gate — the miss answers from the network at once and stores only after the gate, hashed `/assets/*` excepted; new versions arrive only as one install group) · both apps · ZoeW: the `supabase-backend` chunk is a separate install group (`__BACKEND_SHELL__`) installed only when a previous cache used it (usage marker written by the fetch handler) ⛔ never back into `CORE_SHELL` (Firebase shops would download it) · install ceilings and Cache API failure: section «Service Worker» | `sw-cache-failure-test` · `sw-backend-chunk-test` · `sw-shell-latency` · `sw-install-integrity` · `sw-cache-key` · `sw-revalidate-pressure` · `offline-shell` · `user-guide-test` · `netlify-config-scope-test` part 5 |
| **SW ↔ page wiring** | Measured with real app · SW · browser, posting from the SW context: `zoew-open-notify` ➜ 🔔 panel · `zoew-push` ➜ fetch notices · message types derived from `sw.js` · `visibilitychange`/`focus`/`online` ➜ `reg.update()` after a 15-minute ceiling · `controllerchange` ➜ "new version" only when a controller existed since load · `vite:preloadError` (a lazy chunk of a deploy that is gone) ➜ "new version" so the owner reloads | `sw-client-wiring-test` |
| **Unbounded waits** | "Connected but dead" networks hang, not throw · RTDB hangs offline (in-flight locks stick) · cleanup locks release · late writes finish their work · user sees a message · a write queued before `deleteApp()` never settles (measured on the real SDK) ➜ the backend teardown in `initFirebase()` releases every mutex only a late handler would release (`exchangeRateSaveInFlight`) · a database call through `owner.sdk` or a local `sdk` needs the same ceiling as `fb.X` | `stall-guard-test` · `db-stall-guard-test` · `write-stall-guard-test` · `tools/audit-tools/zoew/tests/exchange-rate-backend-switch.test.ts` |
| **Loops that never end** | Bounds are structural: no arithmetic on `Infinity` · Firebase numbers aren't bounds · `Number.isFinite()` isn't enough · cover `while` · `do-while` · condition-less and counting `for` · start points from arguments (harden inside helpers like `matchingBraceIndex(src, -Infinity)`) · one-sided clamps aren't protection (`clampLockerCount()` for reads and writes). Measured by real runs in a separate process (time + heap) with a reverse direction · both apps | `loop-termination-test` |
| **Blocked storage** | The `window.localStorage` **getter** itself throws | `storage-guard` · `storage-blocked-boot-test` |
| **Absent dependency** | A synchronous `TypeError` bypasses `.catch()` | `camera-resume-test` |
| **Health check** | Read-only · never forces PIN · "can't check" = ⚠️ · ✅ only on something measured · the backend comes from the stored Config (`healthBackendKind()`: none · Firebase · Supabase ⛔ never `viewState.backendKind` alone — it stays `firebase` until an SDK loads) ➜ no Config (fresh install) ➜ the database row «Server (Firebase · Supabase)» ❌ and its 💡 step names both ways to connect (Setup Link/QR · manual Firebase + Activation Key · manual Supabase + shop account), the License row ℹ️ (an Activation Key belongs to Firebase only) ⛔ never Firebase-only advice while both backends are supported · secrets never in DOM (8-char fingerprint only) · real `fetchWithTimeout` · an old round never overwrites a new one (`uiState.healthRunSeq`) · ZTO row: `cookieState` is per container ("never used" = ⚠️); Argus acceptance is historical ℹ️ with its age, not live upstream proof; Palm needs fresh `verified:true` from explicit Recheck only (no live upstream probe on open or polling) · passive Palm shows recent verification as historical info only, never green; scope change clears it · invalidation aborts cancellable probes and drops stale results · renewal info (`renewals` · `observed` · `setCookie`) and the Cookie life history (`cookie.life` ➜ `ztoCookieLifeText()`: only ended lives, ≤ 3) never change the verdict; a sign-list text mismatch (`list.signedMismatch.observed`) turns historical ℹ️ into ⚠️, never ❌ · Cookie age from the Blob (`blobSyncAgeMs` · `blobRenewAgeMs`) · License row shows Key validity (≤ `LICENSE_NEAR_EXPIRY_DAYS` ➜ ⚠️) · 💡 advice under the rows (`buildHealthAdvice()` ➜ `uiState.healthAdvice`, `HealthAdviceBox`): derived only from the measured rows (no network · no write) · root cause first — offline suppresses the database · clock · lookup · license steps and names them «heal by themselves», a dead database suppresses the clock · ❌ before ⚠️ · ≤ `HEALTH_ADVICE_MAX_STEPS` steps, no duplicates · ℹ️ rows never advise · it is not a 🩺 row (the row count stays derived) · cleared with the rows on logout | `health-check-test` · `zto-cookie-store-test` · `zto-cookie-sync-test` · `tools/audit-tools/zoew/tests/health-advice.test.ts` · `tools/audit-tools/zoew/tests/health-no-backend.test.ts` |

## Rules carried by specific checkers

| Rule | Tool |
|---|---|
| Every path making the app usable arms `armSessionExpiryCheck()` (a `'pending'` gate nobody settles is a trap) | `periodic-network-guard-test.js` |
| SW passes the abort signal via `networkOptions` (navigate targets are strings) — measure the real `fetch` handler | `sw-abort-propagation-test.js` |

## Listener and connection recovery

- `handleDbListenerError(err, pathKey)` always gets the path key ⛔ never pass bare `handleDbListenerError`.
- `dbListenerViewIsStale(key)` is the single "untrustworthy view" basis ⛔ never `dbListenerPendingPaths.has()` directly.
- Keys come from shared constants (`DB_LISTENER_KEYS` · `DB_LISTENER_KEY_DELETED`); `initDatabaseListeners()` builds a
  `listenerRefs` map.
- `.info/*` follows the same rules (`infoListenerFailedPaths` · `noteInfoListenerAlive(pathKey)`); only `.info/connected`
  dying may announce a network drop; fix both apps.
- Progress is a timestamp (`dbListenerProgressAt`) written in `noteDbListenerAlive()` ⛔ never overwrite evidence in a
  poll.
- `canCycleDatabaseConnection()`: cycling only when `hasEverConnectedToDatabase` or `networkJustReturned`.
- `retryFirebaseSdkNow()` runs on `online` **and** `visibilitychange` in both apps (assert the events directly).
- `FIREBASE_SDK_RETRY_MIN_GAP_MS` (3s) < the ladder's first step (5s); `clearFirebaseSdkRetry()` never resets
  `lastFirebaseSdkAttemptAt`.
- SDK recovery = page reload (`reloadForFirebaseSdk()`): `firebaseSdkUnavailable` · `navigator.onLine !== false` · no
  open modal (`anyModalIsOpen()`) · `FIREBASE_SDK_RELOAD_MAX` (3) · `FIREBASE_SDK_RELOAD_MIN_GAP_MS` (20s) · reachability probe first
  (`probeFirebaseSdkHost()` · `FIREBASE_SDK_PROBE_URL` · `firebaseSdkProbeInFlight`; unreachable ➜ don't spend the
  ceiling; gate re-checked after the probe) · CSP allows the probe origin · both apps. `recoverFirebaseSdk()` exits when
  `!firebaseSdkUnavailable`. Cap spent (`firebaseSdkNeedsRefresh()`: a failed module import stays failed for the page) ➜
  the ladder · `online` · `visibilitychange` stop retrying and the status + toast say «សូម Refresh ទំព័រ» (a late SDK still
  arrives through `armLateFirebaseSdkListener()`) ⛔ never reload past the cap, not even when the probe turns reachable.
- `dbListenerResyncIsProgressing()` delays (`DB_LISTENER_PROGRESS_GRACE_MS` 20s), never blocks.
- `pendingHistoryPatches` rerun on reconnect; only `disconnect` or SDK `already deleted` may queue; opt-in per call site
  (`saveEditedPhone()` never) ⛔ never flush from the 60s cycle (`HISTORY_PATCH_RETRY_MAX`).

## Clock

- Expiry views and push schedules require a trusted finite server-clock offset. While the offset is unresolved, preserve the saved schedule and expose the view as unmeasurable; force refresh does not bypass that gate. Regression scenarios must start with fresh history and an incorrect device clock before the first trusted offset.

Retention/revenue event timestamps (`createdAt` · `closedAt` · `deletedAt` · `lockerUpdatedAt`) use the server-time
estimate **`getServerNow()`**. Age eligibility uses trusted `getServerClockBounds()`: lower for minimum-age removal,
upper for maximum-age replay/security admission; crossing a boundary waits without discarding proof. Do not replace
ZoeW scan timestamps with a conservative bound or rewrite original ZTO/persisted times. Local cosmetic timers (PIN lockout · salt id · scan debounce · script deadlines · cache TTL) keep
raw `Date.now()` on purpose.

- Search argument-less `new Date()` too; `clock-hygiene.js` scans the AST in 4 directions with no dead allowlist entries.
- Business calendar `Asia/Phnom_Penh`: `appZoneParts()` (Intl + fixed UTC+7 fallback) · `getZoneDateKey(ms, dayOffset)`
  ⛔ never `d.setDate(d.getDate() - 1)` · `getFormattedClockTime(ms)` for `item.time`. ⛔ Old data never recomputed;
  stored format `HH:MM:SS (YYYY-MM-DD)` never changes; sorting via `formatScanStamp(raw)` (fail-open).
- `elapsedSince(mark)`: `!mark` or `delta < 0` ➜ `Infinity` (fail-open); shared byte-identical in both apps. Deadline
  comparisons (`Date.now() < lockoutUntil`) stay.
- Destructive cleanup requires `serverClockIsTrustworthy()` and `isDatabaseConnected`; never remove either gate from
  `runAutomaticCleanupRules()` or `runAutomaticDeletedCleanup()`. Central clock validation compares wall and monotonic
  elapsed time only to detect uncertainty, never to prove tampering or parcel age. Suspension and clock changes wait for
  a fresh server sample; bounded refresh must recover without a permanent latch. Never add cleanup-local jump detectors.
  The one exception is the Android APK sleep bridge: `setServerClockSuspensionProbe()` (wired only in `setupNativeShell()`
  to `ZoeBootClock`, `elapsedRealtime − uptimeMillis`) records a sleep base per accepted sample; a later divergence keeps
  the sample only when the measured sleep explains the wall elapsed within `SERVER_CLOCK_DIVERGENCE_MS`. While the probe
  runs (ceiling `SERVER_CLOCK_SUSPENSION_PROBE_MS`) every consumer sees an untrusted clock, user actions wait
  (`sessionUserActionAllowed()`), `runSessionExpiryCheck()` and `getFirebaseSessionVerdict()` await `serverClockSettled()`,
  and leases from before the sleep are invalidated. A mismatch, a backward wall step, a late base read, a failed or hung
  probe, web and iPhone all invalidate as before ⛔ never bridge without a base read taken while the interval still held.
  `requestServerClockRefresh()` clears the refresh gap on `online` and on «ផ្ទៀងផ្ទាត់ម្ដងទៀត»; the session card shows
  a calm «កំពុងផ្ទៀងផ្ទាត់វគ្គ…» for `SESSION_VERIFICATION_QUIET_MS` (offline ➜ the full card at once). Guards:
  `session-wake-clock.test.tsx` · `native/boot-clock.test.ts` · `npm run android:check`.
- Server time advances from an accepted epoch and monotonic sample. Reject ambiguous or excessive request timing;
  cached offsets and listener reattachment cannot establish freshness. Native Firebase `.info` callbacks and an observed
  disconnected-to-connected handshake cannot prove sample age; native clock authority requires a request-bound verified
  time sample with its original wall and monotonic receipt metadata. Supabase retains immutable bounded RPC samples.
  Keep estimate and uncertainty distinct; an RPC midpoint is not exact authority. Transfer the original interval into
  license verification, never recertify a numeric offset with zero uncertainty. Compare overlapping intervals for resamples.
  Uncertainty invalidates old clock-operation leases even if a new sample arrives before a consumer checks; normal
  resamples keep valid leases. Endpoint failure holds new time-sensitive work but preserves a continuous trusted offline anchor.
- New business timestamps require trusted admission and clock-generation fences through awaited work and speculative
  updaters. Committed outcome proofs, compensation and persisted original timestamps remain recoverable; never discard
  unknown evidence or replace an original ZTO timestamp with current time. Session expiry uses clock certainty independently
  of database connectivity; uncertainty must not silently grant an indefinitely live session. Guards: `server-clock-continuity`
  and `server-clock-estimator` Vitest suites, `cleanup-clock-guard-test`, and the affected operation-recovery suites.
- Raw-offset compatibility keeps `serverClockOffsetIsFromServer(offsetMs)` = `offsetMs !== 0 || isDatabaseConnected || hasEverConnectedToDatabase`;
  non-number values return at once. Immutable metadata-backed zero-offset samples instead require the complete validated
  interval. Native `.info/serverTimeOffset` alone never establishes freshness. A backend switch resets `serverClockTrusted`
  and the offset; the old backend never vouches for the new one.

## Service Worker

- Cache-first, `CACHE_VERSION` `<app>-vN`; cleanup filter scans only its own prefix ⛔ never widen it.
- `CORE_SHELL` uses atomic `cache.addAll()` ⛔ no whole-install ceiling on it (a slow but progressing download of the shell must
  finish; a hung CORE request leaves install to the browser's own event limit). Each `OPTIONAL_SHELL` entry settles within
  `OPTIONAL_INSTALL_TIMEOUT_MS` (abort + structural resolve) ➜ a hung optional never holds install or `skipWaiting()`; both apps.
- Activate cache cleanup failure still reaches `clients.claim()`; prefix filters stay unchanged. Cache API failure is never fatal: `networkOnly(request)` in 2 places (`cache.match()` second `.then` argument ·
  `caches.open()` outer `.catch`) resolves to `Response.error()` on a network failure; the `./index.html` fallback resolves it directly. Navigation miss or
  Cache API rejection fetches the same shell `cacheKey` with `request.signal` ⛔ never cache JS under the `index.html` key.
- `/.netlify/functions/` ➜ `networkOnly()` (never cached).
- Cached HTML stays with its SW version; `shellDeployIsCurrent()` and `revalidateShell()` settle within 6s
  (`tools/audit-tools/zoew/tests/sw-revalidation-timeout.test.ts`).

## Short rules

- Reconfig during SDK load: `initFirebase()` reads config before `await waitForFirebaseSDK()`; `finally` reruns only if
  the stored config changed ⛔ never unconditionally (stacks with `scheduleFirebaseSdkRetry()`). Both apps
  (`saveFirebaseConfig()` writes `zoew_firebase_config`). ⛔ Guards for two-app rules must read both apps.
- `rememberCustomerTableRow()` feeds network lookups back ⛔ never insert empty rows for "not found".
  `customerTableIsPartial`: partial miss ➜ network; fresh complete miss ➜ nothing scheduled; scheduled pulls give up
  after `CUSTOMER_TABLE_SOON_MAX_WAIT_MS`.
- In the phone modal (Lookup off · a «📋 បញ្ចូលច្រើន» run opened without the queue) `armLookupFocus()`: focus after `LOOKUP_FOCUS_GRACE_MS` (250ms) once, unless the user typed (`scanState.phoneModalTyped`
  or the phone field holds text), a text field inside the modal has focus, the modal closed or `pendingBarcode` changed ⛔ never
  pull the caret out of a field being typed (the next digit landed in the phone field). Lookup auto-save
  (`applyLookupFillToModal()` ➜ `confirmPhone(false)`) runs only while nobody typed in the scan dialog: `scanState.phoneModalTyped`
  = any `input` on its four fields (`notePhoneModalInput()`; reset by `triggerScanAction()`; lookup fills write without an
  event) ➜ typed: fill empty fields only + ℹ️ with the lookup COD/DOD, the person saves ⛔ never save a value mid-typing
  (`tools/audit-tools/zoew/tests/scanner-modal-queue.test.tsx` · `lookup-prefetch-test`; `auto-lookup.ts` is in the ZTO lock).
- `pickupResetInFlight` releases in `resetClearHistoryOperationState()`.
- Parcel price edits, phone edits (menu and wrong-number button) and exchange-rate changes require the existing Security PIN before opening an editor. Keep raw editor openers outside button actions; bind deferred PIN targets to the original auth/database owner.
- `PIN_PROMPT_MESSAGES` / `requestPinBeforeConfig(targetAction, promptKey)`: every PIN-protected action has its own entry
  ⛔ never reuse another action's key; `promptKey` changes text only (`applyPinPromptText()`) · ⛔ a target (and `openConfigModal`, the
  `null` default) is never a name buttons can call (`ACTION_REGISTRY` · `ACTION_ALLOWLIST`) unless it re-gates itself with
  `requestPinBeforeConfig(itself, …)` · `pinSetupModal` opens only while no PIN is stored (`pin-prompt-test.js`). The PIN dialog
  submits on Enter (`<form onSubmit>` ➜ `submitSecurityPinForm`) and focuses its field on desktop only (`isMobileDevice()`: a phone keeps the
  keyboard closed) (`layout-check`).
- **PIN then continue** (owner request): a button that needs the locked PIN key opens the PIN dialog from the tap itself and resumes that same action after a correct
  PIN: Sign · customer table (open and 🔄, `askPinForCustomerTable()`) · «📥 ទាញបញ្ជី» from Sheet. Pass the target through `resumeInSameSession()`: another
  shop or `authGeneration` ➜ a «tap again» message, nothing runs · the target re-checks its own conditions from fresh state · a cancelled PIN leaves nothing
  pending ⛔ never open the dialog from background work (`fetchCustomerDataTableRows()` · prefetch · retries only set the status text)
  (`tools/audit-tools/zoew/tests/pin-unlock-continues.test.tsx` · `pin-prompt-test`).
- Biometrics wrap the PIN, never replace it: `deriveLookupSecretKey(pin)` · enabling needs the real PIN · decrypted PINs
  are verified against `zoew_security_pin_hash` · PIN change unbinds · `completePinUnlock()` is the single success path ·
  web biometrics in both apps accept WebAuthn PRF only ⛔ never a `device` mode (a raw key stored beside the wrapped PIN = the PIN
  in plain sight): no PRF ➜ no enrollment (use the PIN) · the APK uses native biometrics · enrollment creates a discoverable passkey in both apps (`residentKey: 'required'`: Android
  Google Password Manager gives PRF only to passkeys) · PRF results from `create()` are used at once, `prf: {}` (no `enabled`) asks `get()`, only
  `enabled: false` means unsupported · a cancelled second scan is a cancel, never «unsupported» (`biometricPrfEval()` throws; `biometricPrfFirst` ·
  `biometricPrfEval` · `biometricPrfBytes` byte-identical in both apps) (`biometric-no-device-mode.test.tsx` · `biometric-android-prf.test.ts` ·
  `biometric-unlock-test` · `keygen-biometric-test`).
- `linkIsFrugal()` fails open and skips only optional work.
