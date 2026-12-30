const APP_VERSION = '2.25.7';

const appLocalStore = (function () { try { return window.localStorage; } catch (e) { return null; } })();
const appSessionStore = (function () { try { return window.sessionStorage; } catch (e) { return null; } })();

let authButtonIsLoggedIn = false;

const ACTION_ALLOWLIST = [
    "blockFormSubmit",
    "clearSigningKey",
    "closeModal",
    "confirmExtendKey",
    "copyGeneratedKey",
    "copySbInviteCode",
    "copySbInviteLink",
    "copySbResetCode",
    "copySetupLink",
    "copyTextarea",
    "dismissKeypairModal",
    "doLogin",
    "generateLicenseKey",
    "refreshSecureKeySetup",
    "openSetupSeatInventory",
    "refreshSecureSeatInventory",
    "inspectSecureKeyEnrollment",
    "createLicenseInvitation",
    "refreshLicenseInvitations",
    "copyLicenseInvitation",
    "approveSecureKeyEnrollment",
    "generateNewKeypair",
    "generateSetupLink",
    "goToKgNext",
    "loadSigningKey",
    "lockKeygenSession",
    "navAuthFlow",
    "openConfigFlow",
    "refreshKeyList",
    "refreshNoticeList",
    "runBiometricUnlock",
    "saveFirebaseConfig",
    "saveNewSecurityPin",
    "saveSbInviteQr",
    "saveSetupLinkQr",
    "sbAdminLogin",
    "sbAdminLogout",
    "sbAdminRefresh",
    "sbCreateTenant",
    "sbInviteAddZto",
    "sbIssueResetCode",
    "sbSetPalmRoute",
    "sendNotice",
    "switchKgTab",
    "toggleBiometricUnlock",
    "verifySecurityPin",
    "openKgSettings",
    "kgStartNewShop",
    "kgToggleNewShop",
    "setSbTenantFilter",
    "setKeyFilter",
    "renderSbTenantList",
    "renderKeyList",
    "saveSetupLinkBaseUrl",
    "setKgAskDays",
    "refreshKgAskPreview",
    "confirmKgAsk",
    "cancelKgAsk",
    "setExtendDays",
    "refreshExtendPreview"
];
function readActionArgs(el, event) {
    const raw = el.getAttribute('data-args');
    let args = [];
    if (raw) {
        try { args = JSON.parse(raw); } catch (e) { args = []; }
        if (!Array.isArray(args)) args = [args];
    } else {
        const a1 = el.getAttribute('data-a1');
        const a2 = el.getAttribute('data-a2');
        if (a1 !== null) args.push(a1);
        if (a2 !== null) args.push(a2);
    }
    if (el.getAttribute('data-evt')) args.unshift(event);
    if (el.getAttribute('data-self')) args.unshift(el);
    return args;
}

function runElementAction(el, event) {
    const name = el.getAttribute('data-act');
    if (!name || ACTION_ALLOWLIST.indexOf(name) === -1) return;
    const fn = window[name];
    if (typeof fn !== 'function') return;
    fn.apply(null, readActionArgs(el, event));
}

function setupActionDelegation() {
    ['click', 'change', 'input', 'submit'].forEach((type) => {
        document.addEventListener(type, (event) => {
            const el = event.target && event.target.closest ? event.target.closest('[data-act]') : null;
            if (!el) return;
            const want = el.getAttribute('data-on') || 'click';
            if (want !== type) return;
            runElementAction(el, event);
        });
    });
}
function blockFormSubmit(event) {
    if (event) event.preventDefault();
}

const LICENSE_APP_CODE = 'ZOE';

function renderAppVersionLabels() {
    document.querySelectorAll('[data-app-version]').forEach((el) => {
        el.textContent = 'កំណែប្រព័ន្ធ: ' + APP_VERSION;
    });
}

renderAppVersionLabels();

function elapsedSince(mark) {
    if (!mark) return Infinity;
    const delta = Date.now() - mark;
    return delta >= 0 ? delta : Infinity;
}

function keygenIdleStamp() {
    const wall = Date.now();
    let mono = NaN;
    try { mono = performance.now(); } catch (e) {}
    return { wall: wall, mono: mono };
}

function keygenIdleElapsed(mark) {
    if (!mark || !Number.isFinite(mark.wall) || !Number.isFinite(mark.mono)) return Infinity;
    const now = keygenIdleStamp();
    const wall = now.wall - mark.wall;
    const mono = now.mono - mark.mono;
    return Number.isFinite(wall) && Number.isFinite(mono) && wall >= 0 && mono >= 0 && Math.abs(wall - mono) <= 2000 ? mono : Infinity;
}

const BOOT_SPLASH_MIN_MS = 380;
const BOOT_REVEAL_CLEANUP_MS = 760;
const bootSplashStartedAt = Date.now();

function hideBootSplash() {
    const splash = document.getElementById('bootSplash');
    if (!splash || splash.classList.contains('boot-splash-out')) return;
    splash.classList.add('boot-splash-out');
    document.body.classList.add('boot-reveal');
    setTimeout(() => {
        splash.classList.add('boot-splash-gone');
        document.body.classList.remove('boot-reveal');
    }, BOOT_REVEAL_CLEANUP_MS);
}

function revealAppAfterBoot() {
    const wait = Math.max(0, BOOT_SPLASH_MIN_MS - elapsedSince(bootSplashStartedAt));
    setTimeout(() => {
        requestAnimationFrame(() => requestAnimationFrame(hideBootSplash));
    }, wait);
}

(function () {

    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', () => { if (anyModalIsOpen()) window.scrollTo(0, 0); });
    }

    function kickUserOut() {
        window.location.replace("about:blank");
    }

    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    let devToolsHitCount = 0;

    document.addEventListener('keydown', function (e) {
        if (
            e.key === 'F12' ||
            (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'i' || e.key === 'J' || e.key === 'j' || e.key === 'C' || e.key === 'c')) ||
            (e.ctrlKey && (e.key === 'U' || e.key === 'u'))
        ) {
            e.preventDefault();
            e.stopPropagation();
            kickUserOut();
            return false;
        }
    }, true);

    document.addEventListener('contextmenu', function (e) {
        e.preventDefault();
        return false;
    }, true);

    const baseWidthGap = window.outerWidth - window.innerWidth;
    const baseHeightGap = window.outerHeight - window.innerHeight;

    function checkDevTools() {
        if (isMobile) return;
        const widthGrew = (window.outerWidth - window.innerWidth) - baseWidthGap > 160;
        const heightGrew = (window.outerHeight - window.innerHeight) - baseHeightGap > 160;
        if (widthGrew !== heightGrew) {
            devToolsHitCount++;
            if (devToolsHitCount >= 2) kickUserOut();
        } else {
            devToolsHitCount = 0;
        }
    }
    setInterval(checkDevTools, 1000);

    function showUpdateAvailableBanner() {
        if (document.getElementById('zoeUpdateBanner')) return;
        const banner = document.createElement('div');
        banner.id = 'zoeUpdateBanner';
        banner.className = 'app-update-banner';
        const label = document.createElement('span');
        label.textContent = '🔄 មានកំណែថ្មីរបស់កម្មវិធី — សូម Refresh នៅពេលងាយស្រួល';
        const refreshBtn = document.createElement('button');
        refreshBtn.type = 'button';
        refreshBtn.className = 'app-update-refresh';
        refreshBtn.textContent = 'Refresh ឥឡូវនេះ';
        refreshBtn.addEventListener('click', () => window.location.reload());
        const dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'app-update-dismiss';
        dismissBtn.textContent = '✕';
        dismissBtn.setAttribute('aria-label', 'បិទ');
        dismissBtn.addEventListener('click', () => banner.remove());
        banner.appendChild(label);
        banner.appendChild(refreshBtn);
        banner.appendChild(dismissBtn);
        document.body.appendChild(banner);
    }

    if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('./sw.js').then((reg) => {
                const SW_UPDATE_MIN_GAP_MS = 15 * 60 * 1000;
                let lastSwUpdateAt = Date.now();
                const throttledSwUpdate = () => {
                    if (navigator.onLine === false) return;
                    if (elapsedSince(lastSwUpdateAt) < SW_UPDATE_MIN_GAP_MS) return;
                    lastSwUpdateAt = Date.now();
                    reg.update().catch(() => {});
                };
                document.addEventListener('visibilitychange', () => {
                    if (document.visibilityState === 'visible') throttledSwUpdate();
                });
                window.addEventListener('focus', throttledSwUpdate);
                window.addEventListener('online', throttledSwUpdate);

                setInterval(throttledSwUpdate, 30 * 60 * 1000);
            }).catch(() => {});

            let hadController = !!navigator.serviceWorker.controller;
            navigator.serviceWorker.addEventListener('controllerchange', () => {
                if (hadController) showUpdateAvailableBanner();
                else hadController = true;
            });
        });
    }
})();

let firebaseConfig = null;
let fb = null;
let auth = null;
let db = null;
let authUnsubscribe = null;
let authRecoveryTimeout = null;
let authGeneration = 0;
let keygenLoginOwner = null;
const LOCAL_LOGOUT_INTENT_PREFIX = 'zoekeygen_local_logout_v1:';

function createLocalLogoutIntentStore(local, session) {
    const stores = [local, session];
    const memory = new Map();
    const identity = (scope, uid) => typeof scope === 'string' && scope.length > 0 && typeof uid === 'string' && uid.length > 0;
    const prefix = (scope) => LOCAL_LOGOUT_INTENT_PREFIX + JSON.stringify(scope) + ':';
    const keyFor = (scope, uid) => prefix(scope) + JSON.stringify(uid);
    const valid = (value) => typeof value === 'string' && value.length > 0 && value.length <= 128;
    const read = (store, key) => {
        try {
            if (!store) return { available: false, value: null };
            const value = store.getItem(key);
            return { available: value === null || typeof value === 'string', value };
        } catch (e) { return { available: false, value: null }; }
    };
    const write = (store, key, value) => {
        try {
            if (!store) return false;
            store.setItem(key, value);
            const check = read(store, key);
            return check.available && check.value === value;
        } catch (e) { return false; }
    };
    const blocked = (scope, uid) => {
        if (!identity(scope, uid)) return true;
        const key = keyFor(scope, uid);
        if (memory.has(key)) return true;
        return stores.some((store) => {
            const intent = read(store, key), acknowledged = read(store, key + ':ack');
            return !intent.available || !acknowledged.available
                || intent.value !== null && (!valid(intent.value) || acknowledged.value !== intent.value);
        });
    };
    const capture = (scope) => {
        const captured = { scope, ready: typeof scope === 'string' && scope.length > 0, stores: [], memory: new Map(), unacknowledged: new Set() };
        if (!captured.ready) return captured;
        for (const [key, value] of memory) if (key.startsWith(prefix(scope))) { captured.memory.set(key, value); captured.unacknowledged.add(key); }
        for (const store of stores) {
            const rows = new Map();
            captured.stores.push(rows);
            try {
                if (!store || !Number.isSafeInteger(store.length) || store.length < 0 || typeof store.key !== 'function') throw new Error('unavailable');
                if (!read(store, prefix(scope)).available) throw new Error('unavailable');
                for (let i = 0; i < store.length; i++) {
                    const key = store.key(i);
                    if (typeof key !== 'string' || !key.startsWith(prefix(scope)) || key.endsWith(':ack')) continue;
                    const current = read(store, key);
                    if (!current.available || current.value !== null && !valid(current.value)) throw new Error('unavailable');
                    if (current.value !== null) {
                        rows.set(key, current.value);
                        const acknowledged = read(store, key + ':ack');
                        if (!acknowledged.available || acknowledged.value !== current.value) captured.unacknowledged.add(key);
                    }
                }
            } catch (e) { captured.ready = false; }
        }
        return captured;
    };
    return {
        blocked,
        capture,
        fence(scope, uid) {
            if (identity(scope, uid)) {
                const key = keyFor(scope, uid);
                const current = stores.map((store) => read(store, key)).find((value) => value.available && valid(value.value));
                memory.set(key, current?.value || 'unpersisted');
            }
        },
        witness(scope, uid, captured = undefined, initial = false) {
            if (!identity(scope, uid) || typeof initial !== 'boolean') return () => false;
            if (captured !== undefined && (!captured?.ready || captured.scope !== scope || !Array.isArray(captured.stores)
                || captured.stores.length !== stores.length || captured.stores.some((rows) => typeof rows?.get !== 'function'))) return () => false;
            const key = keyFor(scope, uid), own = captured === undefined ? memory.get(key) : undefined;
            let before;
            try { before = captured === undefined ? stores.map((store) => read(store, key))
                : stores.map((_store, index) => ({ available: true, value: captured.stores[index].get(key) ?? null })); }
            catch (e) { return () => false; }
            let ended = blocked(scope, uid);
            try { if (initial && (typeof captured?.unacknowledged?.has !== 'function' || captured.unacknowledged.has(key))) ended = true; }
            catch (e) { return () => false; }
            return () => {
                if (ended) return false;
                ended = memory.get(key) !== own || stores.some((store, index) => {
                    const current = read(store, key);
                    return !current.available || !before[index].available || current.value !== before[index].value;
                }) || blocked(scope, uid);
                return !ended;
            };
        },
        affects(scope, uid, key) { return identity(scope, uid) && key === keyFor(scope, uid); },
        note(scope, uid) {
            if (!identity(scope, uid)) return false;
            let token;
            try { token = crypto.randomUUID(); }
            catch (e) { token = Date.now().toString(36) + ':' + Math.random().toString(36).slice(2); }
            const key = keyFor(scope, uid);
            memory.set(key, token);
            const durable = write(stores[0], key, token);
            write(stores[1], key, token);
            return durable;
        },
        acknowledge(scope, uid, captured) {
            if (!identity(scope, uid) || !captured?.ready || captured.scope !== scope) return false;
            const key = keyFor(scope, uid);
            const memoryToken = memory.get(key);
            if (memoryToken !== captured.memory.get(key)) return false;
            const tokens = [];
            for (let i = 0; i < stores.length; i++) {
                const current = read(stores[i], key);
                if (!current.available || current.value !== (captured.stores[i].get(key) ?? null)) return false;
                tokens.push(current.value);
            }
            for (let i = 0; i < stores.length; i++) if (tokens[i] !== null && !write(stores[i], key + ':ack', tokens[i])) return false;
            for (let i = 0; i < stores.length; i++) {
                const current = read(stores[i], key);
                if (!current.available || current.value !== tokens[i]) return false;
            }
            if (memory.get(key) === memoryToken) memory.delete(key);
            return !blocked(scope, uid);
        }
    };
}


const localLogoutIntent = createLocalLogoutIntentStore(appLocalStore, appSessionStore);
const acceptedLogoutIntents = new WeakMap();
const initialAuthLogoutIntents = new WeakMap();
let keygenLogoutOwner = null;
let sensitiveSessionGeneration = 0;
let pendingRoleRecheck = false;
let isDatabaseConnected = false;
let hasEverConnectedToDatabase = false;
let networkJustReturned = false;
let reconnectWatchdogTimer = null;
let reconnectWatchdogAttempt = 0;
let lastForcedReconnectAt = 0;
let lastRoleRestOutcome = '';
const ROLE_CHECK_CONNECT_WAIT_MS = 45000;
const SLOW_NETWORK_NOTICE_MS = 4000;
let isInitializingFirebase = false;
let isDatabaseInitialized = false;
let dbRefConnected = null;
let dbRefServerTimeOffset = null;
let infoListenerGeneration = 0;
let serverTimeOffsetMs = 0;
let serverTimeSynced = false;
let serverTimeSyncWaiters = [];

function serverClockOffsetIsFromServer(offsetMs) {
    return offsetMs !== 0 || isDatabaseConnected || hasEverConnectedToDatabase;
}

const RECONNECT_FORCE_MIN_GAP_MS = 3000;
const RECONNECT_WATCHDOG_STEPS_MS = [5000, 10000, 20000, 40000, 60000];
const INFO_LISTENER_RECOVERY_STEPS_MS = [2000, 5000, 10000, 20000, 30000];
const INFO_LISTENER_KEY_CONNECTED = 'connected';
const INFO_LISTENER_KEY_OFFSET = 'serverTimeOffset';
const infoListenerFailedPaths = new Set();
const CONNECTING_GRACE_ATTEMPTS = 3;

function connectionLooksOnline() {
    return isDatabaseConnected && navigator.onLine !== false;
}

function connectionIsSettlingIn() {
    if (isDatabaseConnected || navigator.onLine === false) return false;
    if (firebaseSdkUnavailable) return false;
    return reconnectWatchdogAttempt < CONNECTING_GRACE_ATTEMPTS;
}

const FIREBASE_SDK_RETRY_STEPS_MS = [5000, 10000, 20000, 30000, 60000];
const FIREBASE_SDK_RETRY_MIN_GAP_MS = 3000;
const FIREBASE_SDK_RELOAD_KEY = 'zoe_firebase_sdk_reload_count';
const FIREBASE_SDK_RELOAD_MAX = 3;
const FIREBASE_SDK_RELOAD_MIN_GAP_MS = 20000;
const FIREBASE_SDK_PROBE_URL = 'https://www.gstatic.com/generate_204';
const FIREBASE_SDK_PROBE_TIMEOUT_MS = 8000;
const FIREBASE_SDK_REFRESH_TEXT = '⚠️ ភ្ជាប់ Server មិនបានទេ — សូមពិនិត្យបណ្តាញ រួច Refresh ទំព័រ';
let firebaseSdkRetryTimer = null;
let firebaseSdkRetryAttempt = 0;
let lastFirebaseSdkAttemptAt = 0;
let lastFirebaseSdkReloadAt = 0;
let firebaseSdkProbeInFlight = false;
let infoListenersFailed = false;
let infoListenerRecoveryTimer = null;
let infoListenerRecoveryAttempt = 0;
let lateFirebaseSdkListenerArmed = false;
let firebaseSdkUnavailable = false;
let sdkUnavailableNoticeShown = false;

function clearFirebaseSdkRetry() {
    if (firebaseSdkRetryTimer) {
        clearTimeout(firebaseSdkRetryTimer);
        firebaseSdkRetryTimer = null;
    }
    firebaseSdkRetryAttempt = 0;
}

function resetFirebaseSdkRetryHealth() {
    clearFirebaseSdkRetry();
    lastFirebaseSdkAttemptAt = 0;
    lastFirebaseSdkReloadAt = 0;
    safeStoreRemove(appSessionStore, FIREBASE_SDK_RELOAD_KEY);
}

function anyModalIsOpen() {
    const modals = document.querySelectorAll('.modal');
    for (let i = 0; i < modals.length; i++) {
        const el = modals[i];
        if (el.classList && el.classList.contains('active')) return true;
        if (el.style && el.style.display === 'flex') return true;
    }
    return false;
}

function firebaseSdkReloadCount() {
    try {
        const raw = appSessionStore.getItem(FIREBASE_SDK_RELOAD_KEY);
        return parseInt(raw, 10) || 0;
    } catch (e) {
        return FIREBASE_SDK_RELOAD_MAX;
    }
}

function probeFirebaseSdkHost() {
    try {
        return fetchWithTimeout(FIREBASE_SDK_PROBE_URL, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', credentials: 'omit' },
            FIREBASE_SDK_PROBE_TIMEOUT_MS, 'Firebase SDK probe timed out').then(() => true, () => false);
    } catch (e) {
        return Promise.resolve(false);
    }
}

function firebaseSdkReloadAllowed() {
    if (!firebaseSdkUnavailable) return false;
    if (typeof window.firebaseSDK !== 'undefined' && window.firebaseSDK) return false;
    if (navigator.onLine === false) return false;
    if (anyModalIsOpen()) return false;
    if (firebaseSdkReloadCount() >= FIREBASE_SDK_RELOAD_MAX) return false;
    return elapsedSince(lastFirebaseSdkReloadAt) >= FIREBASE_SDK_RELOAD_MIN_GAP_MS;
}

function firebaseSdkNeedsRefresh() {
    if (!firebaseSdkUnavailable) return false;
    if (typeof window.firebaseSDK !== 'undefined' && window.firebaseSDK) return false;
    return firebaseSdkReloadCount() >= FIREBASE_SDK_RELOAD_MAX;
}

function reloadForFirebaseSdk() {
    if (!firebaseSdkReloadAllowed()) return false;
    if (firebaseSdkProbeInFlight) return true;
    firebaseSdkProbeInFlight = true;
    probeFirebaseSdkHost().then((reachable) => {
        firebaseSdkProbeInFlight = false;
        if (reachable && firebaseSdkReloadAllowed()) {
            lastFirebaseSdkReloadAt = Date.now();
            safeStoreSet(appSessionStore, FIREBASE_SDK_RELOAD_KEY, String(firebaseSdkReloadCount() + 1));
            window.location.reload();
            return;
        }
        if (firebaseSdkUnavailable) scheduleFirebaseSdkRetry();
    });
    return true;
}

function armLateFirebaseSdkListener() {
    if (lateFirebaseSdkListenerArmed) return;
    lateFirebaseSdkListenerArmed = true;
    window.addEventListener('firebasesdkready', () => {
        lateFirebaseSdkListenerArmed = false;
        if (isDatabaseInitialized || isInitializingFirebase) return;
        clearFirebaseSdkRetry();
        initFirebase();
    }, { once: true });
}

function recoverFirebaseSdk() {
    if (!firebaseSdkUnavailable) { clearFirebaseSdkRetry(); return; }
    if (reloadForFirebaseSdk()) return;
    initFirebase();
}

function scheduleFirebaseSdkRetry() {
    if (firebaseSdkRetryTimer || isDatabaseInitialized) return;
    if (firebaseSdkNeedsRefresh()) return;
    const step = FIREBASE_SDK_RETRY_STEPS_MS[Math.min(firebaseSdkRetryAttempt, FIREBASE_SDK_RETRY_STEPS_MS.length - 1)];
    firebaseSdkRetryAttempt++;
    firebaseSdkRetryTimer = setTimeout(() => {
        firebaseSdkRetryTimer = null;
        if (isDatabaseInitialized) { clearFirebaseSdkRetry(); return; }
        lastFirebaseSdkAttemptAt = Date.now();
        recoverFirebaseSdk();
    }, step);
}

function retryFirebaseSdkNow() {
    if (!firebaseSdkUnavailable || isDatabaseInitialized) return;
    if (navigator.onLine === false) return;
    if (firebaseSdkNeedsRefresh()) return;
    const sinceLastAttempt = elapsedSince(lastFirebaseSdkAttemptAt);
    if (sinceLastAttempt < FIREBASE_SDK_RETRY_MIN_GAP_MS) {
        if (!firebaseSdkRetryTimer) {
            firebaseSdkRetryTimer = setTimeout(() => {
                firebaseSdkRetryTimer = null;
                retryFirebaseSdkNow();
            }, FIREBASE_SDK_RETRY_MIN_GAP_MS - sinceLastAttempt);
        }
        return;
    }
    clearFirebaseSdkRetry();
    lastFirebaseSdkAttemptAt = Date.now();
    recoverFirebaseSdk();
}

function renderConnectionStatus() {
    const dot = document.getElementById('statusDot');
    const txt = document.getElementById('firebaseStatusText');
    const online = connectionLooksOnline();
    const settling = !online && connectionIsSettlingIn();
    if (dot) {
        dot.classList.toggle('online', online);
        dot.classList.toggle('connecting', settling);
    }
    if (txt) {
        txt.classList.toggle('is-online', online);
        txt.classList.toggle('is-connecting', !online && settling);
        txt.classList.toggle('is-offline', !online && !settling);
        txt.textContent = online ? 'ភ្ជាប់បណ្ដាញ' : (settling ? 'កំពុងភ្ជាប់...' : (firebaseSdkNeedsRefresh() ? 'សូម Refresh ទំព័រ' : 'ក្រៅបណ្ដាញ'));
    }
    refreshLiveToasts();
}

function clearReconnectWatchdog() {
    if (reconnectWatchdogTimer) {
        clearTimeout(reconnectWatchdogTimer);
        reconnectWatchdogTimer = null;
    }
    reconnectWatchdogAttempt = 0;
}

function canCycleDatabaseConnection() {
    return hasEverConnectedToDatabase || networkJustReturned;
}

function forceDatabaseReconnect() {
    if (!fb || !db || typeof fb.goOnline !== 'function') return false;
    if (elapsedSince(lastForcedReconnectAt) < RECONNECT_FORCE_MIN_GAP_MS) return false;
    lastForcedReconnectAt = Date.now();
    try {
        if (canCycleDatabaseConnection() && typeof fb.goOffline === 'function') {
            networkJustReturned = false;
            fb.goOffline(db);
        }
    } catch (e) {}
    try { fb.goOnline(db); } catch (e) { return false; }
    return true;
}

function scheduleReconnectWatchdog() {
    if (reconnectWatchdogTimer) return;
    if (!fb || !db) return;
    const step = RECONNECT_WATCHDOG_STEPS_MS[Math.min(reconnectWatchdogAttempt, RECONNECT_WATCHDOG_STEPS_MS.length - 1)];
    reconnectWatchdogTimer = setTimeout(() => {
        reconnectWatchdogTimer = null;
        if (isDatabaseConnected || navigator.onLine === false) { clearReconnectWatchdog(); return; }
        reconnectWatchdogAttempt++;
        renderConnectionStatus();
        forceDatabaseReconnect();
        scheduleReconnectWatchdog();
    }, step);
}

function nudgeDatabaseConnection() {
    if (!fb || !db || typeof fb.goOnline !== 'function') return;
    if (isDatabaseConnected) { try { fb.goOnline(db); } catch (e) {} return; }
    if (navigator.onLine === false) return;
    forceDatabaseReconnect();
    scheduleReconnectWatchdog();
}

function setupConnectionRecovery() {
    window.addEventListener('online', () => {
        networkJustReturned = true;
        renderConnectionStatus();
        retryFirebaseSdkNow();
        nudgeDatabaseConnection();
        retryPendingRoleCheck();
        if (window.ZoeLicense && typeof ZoeLicense.syncServerTime === 'function') {
            ZoeLicense.syncServerTime().catch(() => {});
        }
    });
    window.addEventListener('offline', () => {
        clearReconnectWatchdog();
        renderConnectionStatus();
    });
}

function getServerNow() {
    return window.ZoeLicense ? window.ZoeLicense.getServerNow() : Date.now() + serverTimeOffsetMs;
}

function getTrustedServerNow() {
    if (!window.ZoeLicense || typeof window.ZoeLicense.getTrustedServerNow !== 'function') return null;
    const now = window.ZoeLicense.getTrustedServerNow();
    return Number.isFinite(now) && now > 0 ? now : null;
}

function captureKeygenClock() {
    const now = getTrustedServerNow();
    if (now === null) return null;
    return { now: now, generation: window.ZoeLicense.getServerTimeGeneration() };
}

function keygenClockIsCurrent(clock) {
    return !!clock && getTrustedServerNow() !== null && clock.generation === window.ZoeLicense.getServerTimeGeneration();
}

function waitForServerTimeSync(timeoutMs) {
    if (getTrustedServerNow() !== null) return Promise.resolve(true);
    serverTimeSynced = false;
    return new Promise((resolve) => {
        let settled = false;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            const index = serverTimeSyncWaiters.indexOf(onSync);
            if (index !== -1) serverTimeSyncWaiters.splice(index, 1);
            resolve(result && getTrustedServerNow() !== null);
        };
        const onSync = () => finish(true);
        const timer = setTimeout(() => finish(true), timeoutMs);
        serverTimeSyncWaiters.push(onSync);

        if (window.ZoeLicense) {
            window.ZoeLicense.syncServerTime().then((ok) => {
                if (settled || !ok) return;
                const offset = window.ZoeLicense.getServerTimeOffset();
                if (Number.isFinite(offset)) {
                    serverTimeOffsetMs = offset;
                    serverTimeSynced = true;
                    finish(true);
                }
            }).catch(() => {});
        }
    });
}

const TOAST_LIFETIME_MS = 3000;
const TOAST_LIVE_LIMIT_MS = 20000;
const TOAST_CLASSES = { info: 'toast-info', success: 'toast-success', warn: 'toast-warn', error: 'toast-error' };
const SESSION_SIGNED_OUT_TOAST = '⚠️ បានចាកចេញពីប្រព័ន្ធ — សូមចូលប្រព័ន្ធម្ដងទៀត';
const TOAST_KIND_MARKS = [
    ['error', ['❌', '⛔', '🚫']],
    ['warn', ['⚠️', '⏱️']],
    ['success', ['✅', '🎉', '🔓']]
];

function toastKindOf(msg) {
    const text = String(msg === null || msg === undefined ? '' : msg).trim();
    for (let i = 0; i < TOAST_KIND_MARKS.length; i++) {
        const marks = TOAST_KIND_MARKS[i][1];
        for (let j = 0; j < marks.length; j++) {
            if (text.indexOf(marks[j]) === 0) return TOAST_KIND_MARKS[i][0];
        }
    }
    return 'info';
}

function paintToast(el, msg, kind) {
    const resolved = TOAST_CLASSES[kind] ? kind : toastKindOf(msg);
    Object.keys(TOAST_CLASSES).forEach((name) => el.classList.toggle(TOAST_CLASSES[name], name === resolved));
    el.textContent = msg;
}

function armToastDismiss(el, delay) {
    if (el.dismissTimer) clearTimeout(el.dismissTimer);
    el.dismissTimer = setTimeout(() => {
        el.dismissTimer = null;
        el.classList.remove('show');
        setTimeout(() => el.remove(), 300);
    }, delay);
}

function dropOldestToast(container) {
    const children = container.children;
    let victim = null;
    for (let i = 0; i < children.length; i++) {
        if (children[i].dataset && children[i].dataset.liveToast !== undefined) continue;
        victim = children[i];
        break;
    }
    if (!victim) victim = container.firstChild;
    if (!victim) return;
    if (victim.dismissTimer) { clearTimeout(victim.dismissTimer); victim.dismissTimer = null; }
    container.removeChild(victim);
}

function showToast(msg, kind) {
    const container = document.getElementById('toastContainer');
    if (!container) return null;
    while (container.children.length >= 4) dropOldestToast(container);
    const toast = document.createElement('div');
    toast.className = 'toast';
    paintToast(toast, msg, kind);
    container.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    armToastDismiss(toast, TOAST_LIFETIME_MS);
    return toast;
}

function settleLiveToast(el) {
    delete el.dataset.liveToast;
    armToastDismiss(el, TOAST_LIFETIME_MS);
}

function showLiveToast(key) {
    const state = liveToastState(key);
    if (!state) return null;
    const toast = showToast(state.msg, state.kind);
    if (!toast || state.settled) return toast;
    toast.dataset.liveToast = key;
    armToastDismiss(toast, TOAST_LIVE_LIMIT_MS);
    return toast;
}

function refreshLiveToasts() {
    const container = document.getElementById('toastContainer');
    if (!container || typeof container.querySelectorAll !== 'function') return;
    const live = container.querySelectorAll('[data-live-toast]');
    for (let i = 0; i < live.length; i++) {
        const el = live[i];
        const state = liveToastState(el.dataset.liveToast);
        if (!state) { settleLiveToast(el); continue; }
        paintToast(el, state.msg, state.kind);
        if (state.settled) settleLiveToast(el);
    }
}

function liveToastState(key) {
    if (key !== 'signin' && key !== 'config') return null;
    if (key === 'signin' && (!isSignedInUiActive || !auth || !auth.currentUser)) {
        return { msg: SESSION_SIGNED_OUT_TOAST, kind: 'warn', settled: true };
    }
    if (navigator.onLine === false) {
        return key === 'signin'
            ? { msg: '⚠️ ចូលប្រព័ន្ធរួច តែឧបករណ៍ក្រៅបណ្ដាញ — បញ្ជី Key មិនទាន់សម័យ', kind: 'warn', settled: false }
            : { msg: '⚠️ រក្សាទុក Config រួច តែឧបករណ៍ក្រៅបណ្ដាញ — មិនទាន់ភ្ជាប់ Server ទេ', kind: 'warn', settled: false };
    }
    if (!connectionLooksOnline()) {
        return { msg: '🔄 កំពុងតភ្ជាប់ទៅ Server...', kind: 'info', settled: false };
    }
    return key === 'signin'
        ? { msg: '✅ ចូលប្រព័ន្ធជោគជ័យ — ភ្ជាប់ Server រួចរាល់', kind: 'success', settled: true }
        : { msg: '✅ ភ្ជាប់ Server រួចរាល់!', kind: 'success', settled: true };
}

function invalidateSensitiveSession() {
    sensitiveSessionGeneration++;
    clearSecureKeySetup();
    const setupSecret = document.getElementById('setupLookupSecretInput');
    if (setupSecret) setupSecret.value = '';
    const setupUrl = document.getElementById('setupLookupUrlInput');
    if (setupUrl && setupUrl.value) setupUrl.value = lookupSetupScrubUrl(setupUrl.value);
    const setupCode = document.getElementById('setupLookupCodeOutput');
    if (setupCode) setupCode.textContent = '';
    lastGeneratedSetupLink = '';
    const setupResult = document.getElementById('setupLinkResultText');
    if (setupResult) setupResult.textContent = '';
    const setupQr = document.getElementById('setupLinkQrContainer');
    if (setupQr) setupQr.innerHTML = '';
    const setupBox = document.getElementById('setupLinkResultBox');
    if (setupBox) setupBox.classList.add('hidden');
    const setupQrSave = document.getElementById('setupLinkQrSaveBtn');
    if (setupQrSave) setupQrSave.classList.add('hidden');
}

function captureSensitiveSession(requireAuthorizedUi) {
    const user = auth && auth.currentUser ? auth.currentUser : null;
    if (requireAuthorizedUi && (!user || !isSignedInUiActive || !keygenSessionIntentCurrent(user))) return null;
    return { sensitiveSessionGeneration, authGeneration, user, auth, scope: keygenAuthScope(),
        intentCurrent: requireAuthorizedUi && user ? localLogoutIntent.witness(keygenAuthScope(), user.uid) : null };
}

function isSensitiveSessionCurrent(token, requireAuthorizedUi) {
    if (!token || token.sensitiveSessionGeneration !== sensitiveSessionGeneration) return false;
    if (!requireAuthorizedUi) return true;
    return !!(adminOperationIsCurrent(token) && auth.currentUser === token.user);
}

function adminOwnerIsCurrent(operation) {
    return !!(operation && operation.user && isSignedInUiActive && auth && operation.auth === auth
        && operation.scope === keygenAuthScope() && auth.currentUser && auth.currentUser.uid === operation.user.uid
        && keygenSessionIntentCurrent(auth.currentUser) && typeof operation.intentCurrent === 'function' && operation.intentCurrent());
}

function adminOperationIsCurrent(operation) {
    return adminOwnerIsCurrent(operation) && operation.authGeneration === authGeneration;
}

function clearPinInputValues() {
    const pinIn = document.getElementById('securityPinInput');
    if (pinIn) pinIn.value = '';
    const newPinIn = document.getElementById('newSecurityPinInput');
    if (newPinIn) newPinIn.value = '';
}

function clearKeypairOutputs() {
    keypairPrivateCopied = false;
    const privateOut = document.getElementById('newPrivateKeyOutput');
    if (privateOut) privateOut.value = '';
    const publicOut = document.getElementById('newPublicKeyOutput');
    if (publicOut) publicOut.value = '';
}

function safeStoreGet(store, key) {
    try { return store ? store.getItem(key) : null; } catch (e) { return null; }
}

function safeStoreSet(store, key, value) {
    try { return store ? (store.setItem(key, String(value)), true) : false; } catch (e) { return false; }
}

function safeStoreRemove(store, key) {
    try { return store ? (store.removeItem(key), true) : false; } catch (e) { return false; }
}

const MODAL_BASE_Z = 1000;

function openModalHelper(id) {
    const el = document.getElementById(id);
    if (!el) return;
    const zOf = (m) => { const z = parseInt(m.style.zIndex, 10); return Number.isFinite(z) ? z : MODAL_BASE_Z; };
    const below = Array.from(document.querySelectorAll('.modal.active')).filter((m) => m !== el).sort((a, b) => zOf(a) - zOf(b));
    below.concat(el).forEach((m, i) => { m.style.zIndex = String(MODAL_BASE_Z + 1 + i); });
    el.classList.add('active');
    document.documentElement.classList.add('modal-open');
}

function closeModal(id) {
    const el = document.getElementById(id);
    if (el) {
        el.classList.remove('active');
        el.style.zIndex = '';
    }
    document.documentElement.classList.toggle('modal-open', document.querySelectorAll('.modal.active').length > 0);
    if (id === 'pinModal' || id === 'pinSetupModal') {
        invalidateSensitiveSession();
        clearPinInputValues();
        pinTargetAction = null;
    }
    if (id === 'secureKeySetupModal') clearSecureKeySetup();
    if (id === 'secureSeatInventoryModal') {
        if (el) el.inventoryOwner = null;
        ['secureSeatInventoryId', 'secureSeatInventoryStatus', 'secureSeatInventoryList'].forEach((name) => {
            const field = document.getElementById(name);
            if (field) field.textContent = '';
        });
    }
    if (id === 'keypairModal') {
        clearKeypairOutputs();
    }
    if (id === 'kgAskModal' && kgAskPending) {
        const pending = kgAskPending;
        kgAskPending = null;
        pending.resolve(null);
    }
}

function setupModalFocusTrap() {
    const layer = () => Array.from(document.querySelectorAll('.modal.active'))
        .filter((el) => el.getClientRects().length > 0 && window.getComputedStyle(el).visibility !== 'hidden')
        .sort((a, b) => (Number(b.style.zIndex) || MODAL_BASE_Z) - (Number(a.style.zIndex) || MODAL_BASE_Z))[0];
    const items = (el) => Array.from(el.querySelectorAll('input, select, textarea, button, a[href], [tabindex]'))
        .filter((target) => !target.disabled && target.tabIndex >= 0 && target.getClientRects().length > 0 && window.getComputedStyle(target).visibility !== 'hidden');
    const focus = (el, backwards) => {
        const list = items(el);
        const target = list[backwards ? list.length - 1 : 0] || el;
        if (target === el) el.tabIndex = -1;
        target.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab' || event.defaultPrevented) return;
        const top = layer();
        if (!top) return;
        const list = items(top);
        const index = list.indexOf(document.activeElement);
        if (index >= 0 && (event.shiftKey ? index > 0 : index < list.length - 1)) return;
        event.preventDefault();
        focus(top, event.shiftKey);
    }, true);
    document.addEventListener('focusin', (event) => {
        const top = layer();
        if (top && event.target && !top.contains(event.target)) focus(top, false);
    }, true);
}

function withTimeout(promise, ms, timeoutMsg) {
    const timeoutErr = new Error(timeoutMsg || 'Timed out');
    let timer;
    return Promise.race([
        promise.finally(() => clearTimeout(timer)),
        new Promise((_, reject) => { timer = setTimeout(() => reject(timeoutErr), ms); })
    ]);
}

function retryAsync(fn, attempts, delayMs, lease = null) {
    const run = (remaining, delay) => {
        if (lease && !lease.current()) return Promise.reject(Object.assign(new Error('Connection session changed'), { code: 'CONNECTION_SCOPE_CHANGED', noRetry: true }));
        return fn().catch((err) => {
            if (remaining <= 1 || (err && err.noRetry)) throw err;
            return new Promise((resolve) => setTimeout(resolve, delay)).then(() => run(remaining - 1, delay * 2));
        });
    };
    return run(attempts, delayMs);
}

function waitForFirebaseSDK(timeoutMs = 15000) {
    if (window.firebaseSDK) return Promise.resolve(window.firebaseSDK);
    return new Promise((resolve, reject) => {
        const notReadyErr = new Error('Firebase SDK failed to load (network/CDN issue)');
        notReadyErr.code = 'SDK_UNAVAILABLE';
        let timer = null;
        const onFailed = () => { firebaseSdkUnavailable = true; };
        const onReady = () => {
            clearTimeout(timer);
            window.removeEventListener('firebasesdkfailed', onFailed);
            resolve(window.firebaseSDK);
        };
        if (window.firebaseSDKFailed) onFailed();
        window.addEventListener('firebasesdkfailed', onFailed, { once: true });
        window.addEventListener('firebasesdkready', onReady, { once: true });
        timer = setTimeout(() => {
            window.removeEventListener('firebasesdkfailed', onFailed);
            window.removeEventListener('firebasesdkready', onReady);
            if (window.firebaseSDK) resolve(window.firebaseSDK);
            else reject(notReadyErr);
        }, timeoutMs);
    });
}

async function enforceSessionOnlyAuthPersistence() {
    if (!fb || !auth || typeof fb.setPersistence !== 'function' || !fb.browserSessionPersistence) {
        throw new Error('Firebase session persistence unavailable');
    }
    await fb.setPersistence(auth, fb.browserSessionPersistence);
}

function scheduleInfoListenerRecovery() {
    if (infoListenerRecoveryTimer) return;
    const step = INFO_LISTENER_RECOVERY_STEPS_MS[Math.min(infoListenerRecoveryAttempt, INFO_LISTENER_RECOVERY_STEPS_MS.length - 1)];
    infoListenerRecoveryAttempt++;
    infoListenerRecoveryTimer = setTimeout(() => {
        infoListenerRecoveryTimer = null;
        if (!infoListenersFailed) return;
        if (!db || !fb) { scheduleInfoListenerRecovery(); return; }
        attachInfoListeners();
        scheduleInfoListenerRecovery();
    }, step);
}

function clearInfoListenerRecovery() {
    if (infoListenerRecoveryTimer) {
        clearTimeout(infoListenerRecoveryTimer);
        infoListenerRecoveryTimer = null;
    }
    infoListenerRecoveryAttempt = 0;
    infoListenersFailed = false;
    infoListenerFailedPaths.clear();
}

function noteInfoListenerAlive(pathKey) {
    if (pathKey) infoListenerFailedPaths.delete(pathKey);
    if (infoListenerFailedPaths.size) return;
    clearInfoListenerRecovery();
}

function handleInfoListenerError(err, pathKey) {
    if (pathKey) infoListenerFailedPaths.add(pathKey);
    infoListenersFailed = true;
    if (!pathKey || pathKey === INFO_LISTENER_KEY_CONNECTED) isDatabaseConnected = false;
    renderConnectionStatus();
    if (navigator.onLine !== false) scheduleReconnectWatchdog();
    scheduleInfoListenerRecovery();
}

function detachInfoListeners() {
    infoListenerGeneration++;
    if (!fb) return;
    if (dbRefConnected) { try { fb.off(dbRefConnected); } catch (e) {} }
    if (dbRefServerTimeOffset) { try { fb.off(dbRefServerTimeOffset); } catch (e) {} }
}

function attachInfoListeners() {
    detachInfoListeners();
    if (!db || !fb || !dbRefConnected || !dbRefServerTimeOffset) return false;
    const listenerGeneration = ++infoListenerGeneration;
    infoListenerFailedPaths.clear();
    infoListenerFailedPaths.add(INFO_LISTENER_KEY_CONNECTED);
    infoListenerFailedPaths.add(INFO_LISTENER_KEY_OFFSET);

    fb.onValue(dbRefConnected, (snap) => {
        if (listenerGeneration !== infoListenerGeneration) return;
        noteInfoListenerAlive(INFO_LISTENER_KEY_CONNECTED);
        isDatabaseConnected = snap.val() === true;
        if (isDatabaseConnected) hasEverConnectedToDatabase = true;
        if (isDatabaseConnected) clearReconnectWatchdog();
        else if (navigator.onLine !== false) scheduleReconnectWatchdog();
        renderConnectionStatus();
        if (isDatabaseConnected) retryPendingRoleCheck();
    }, (err) => {
        if (listenerGeneration !== infoListenerGeneration) return;
        handleInfoListenerError(err, INFO_LISTENER_KEY_CONNECTED);
    });

    fb.onValue(dbRefServerTimeOffset, (snap) => {
        if (listenerGeneration !== infoListenerGeneration) return;
        noteInfoListenerAlive(INFO_LISTENER_KEY_OFFSET);
        const val = snap.val();
        if (!Number.isFinite(val) || !serverClockOffsetIsFromServer(val) || !window.ZoeLicense) return;
        window.ZoeLicense.syncServerTime().then((ok) => {
            if (!ok || listenerGeneration !== infoListenerGeneration || getTrustedServerNow() === null) return;
            serverTimeOffsetMs = window.ZoeLicense.getServerTimeOffset();
            serverTimeSynced = true;
            serverTimeSyncWaiters.splice(0).forEach((fn) => fn());
            startSecureKeyReads();
        }).catch(() => {});
    }, (err) => {
        if (listenerGeneration !== infoListenerGeneration) return;
        handleInfoListenerError(err, INFO_LISTENER_KEY_OFFSET);
    });

    return true;
}

async function initFirebase() {
    const savedConfig = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    if (!savedConfig) {
        checkPinAndOpenConfig();
        return false;
    }
    if (isInitializingFirebase) return false;
    isInitializingFirebase = true;
    invalidateSensitiveSession();

    try {
        firebaseConfig = JSON.parse(savedConfig);
        fb = await waitForFirebaseSDK();
        firebaseSdkUnavailable = false;
        sdkUnavailableNoticeShown = false;
        resetFirebaseSdkRetryHealth();

        const existingApps = fb.getApps();
        if (existingApps.length) {
            if (authUnsubscribe) { try { authUnsubscribe(); } catch (e) {} authUnsubscribe = null; }
            if (authRecoveryTimeout) { clearTimeout(authRecoveryTimeout); authRecoveryTimeout = null; }
            authGeneration++;
            keyListSessionGeneration++;
            keyListCache = [];
            dropSecureKeyStore();
            noticeListCache = [];
            detachInfoListeners();
            if (typeof fb.deleteApp === 'function') {
                await Promise.all(existingApps.map(a => fb.deleteApp(a).catch(() => {})));
            }
            serverTimeSynced = false;
            serverTimeOffsetMs = 0;
            if (window.ZoeLicense) window.ZoeLicense.resetServerTime();
            isDatabaseConnected = false;
            hasEverConnectedToDatabase = false;
            networkJustReturned = false;
        }

        const firebaseApp = fb.getApps().length ? fb.getApps()[0] : fb.initializeApp(firebaseConfig);
        auth = fb.getAuth(firebaseApp);
        captureInitialAuthLogoutIntent(auth);
        await enforceSessionOnlyAuthPersistence();
        db = fb.getDatabase(firebaseApp);
        try { fb.goOnline(db); } catch (e) {}

        dbRefConnected = fb.ref(db, '.info/connected');
        dbRefServerTimeOffset = fb.ref(db, '.info/serverTimeOffset');
        attachInfoListeners();

        setupAuthListener();
        isDatabaseInitialized = true;
        return true;
    } catch (e) {
        if (e && e.code === 'SDK_UNAVAILABLE') {
            firebaseSdkUnavailable = true;
            armLateFirebaseSdkListener();
            renderConnectionStatus();
            if (!sdkUnavailableNoticeShown) {
                sdkUnavailableNoticeShown = true;
                showToast(firebaseSdkNeedsRefresh() ? FIREBASE_SDK_REFRESH_TEXT : '⚠️ ភ្ជាប់ Server មិនបានទេ — សូមពិនិត្យបណ្តាញ។ កំពុងព្យាយាមម្តងទៀត...');
            }
            scheduleFirebaseSdkRetry();
            return false;
        }
        console.error("Invalid Saved Config", e);
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: "Invalid Saved Config" });
        checkPinAndOpenConfig();
        return false;
    } finally {
        isInitializingFirebase = false;
        let currentConfig = savedConfig;
        try { currentConfig = appLocalStore.getItem('zoew_firebase_config'); } catch (e) {}
        if (currentConfig !== savedConfig) initFirebase();
    }
}

async function hashPin(pin) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(pin), { name: 'PBKDF2' }, false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: enc.encode('zoekeygen_pin_verify_v1'), iterations: 150000, hash: 'SHA-256' },
        keyMaterial,
        256
    );
    return 'pbkdf2:' + Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function verifyStoredPin(enteredPin, savedHash) {
    if (!savedHash) return false;
    return (await hashPin(enteredPin)) === savedHash;
}

let pinTargetAction = null;

function requestPinBeforeConfig(targetAction, message) {
    pinTargetAction = targetAction || openConfigModal;
    clearPinInputValues();
    const savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash');
    if (!savedPin) {
        openModalHelper('pinSetupModal');
    } else {
        const msgEl = document.getElementById('pinModalMsg');
        if (msgEl) msgEl.textContent = message || 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បី Config ឬ Reconfig';
        openModalHelper('pinModal');
        refreshBiometricUi();
        if (isBiometricEnabled()) runBiometricUnlock();
    }
}

const BIOMETRIC_STORAGE_KEY = 'zoekeygen_biometric_v1';
const BIOMETRIC_PRF_SALT = 'zoekeygen-biometric-pin-wrap-v1';
let biometricUnlockInFlight = false;

function bytesToB64(buf) {
    const bytes = new Uint8Array(buf);
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return btoa(out);
}

function b64ToBytes(b64) {
    const raw = atob(b64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
}

function readBiometricRecord() {
    try {
        const raw = safeStoreGet(appLocalStore, BIOMETRIC_STORAGE_KEY);
        if (!raw) return null;
        const rec = JSON.parse(raw);
        if (!rec || rec.mode !== 'prf' || typeof rec.credentialId !== 'string' || !rec.credentialId) return null;
        if (!rec.wrapped || typeof rec.wrapped.iv !== 'string' || typeof rec.wrapped.data !== 'string') return null;
        return rec;
    } catch (e) {
        return null;
    }
}

function clearBiometricRecord() {
    return safeStoreRemove(appLocalStore, BIOMETRIC_STORAGE_KEY);
}

function isBiometricEnabled() {
    return !!readBiometricRecord();
}

async function biometricPlatformAvailable() {
    try {
        if (!window.isSecureContext) return false;
        if (!window.PublicKeyCredential || !navigator.credentials) return false;
        if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return false;
        return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch (e) {
        return false;
    }
}

async function wrapPinWithRawKey(pin, rawKey) {
    const key = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(pin));
    return { iv: bytesToB64(iv), data: bytesToB64(cipher) };
}

async function unwrapPinWithRawKey(wrapped, rawKey) {
    try {
        const key = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['decrypt']);
        const plain = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: b64ToBytes(wrapped.iv) },
            key,
            b64ToBytes(wrapped.data)
        );
        return new TextDecoder().decode(plain);
    } catch (e) {
        return '';
    }
}

function biometricPrfFirst(results) {
    const first = results && results.prf && results.prf.results && results.prf.results.first;
    return first ? new Uint8Array(first) : null;
}

async function biometricPrfEval(credentialId) {
    const assertion = await navigator.credentials.get({
        publicKey: {
            challenge: crypto.getRandomValues(new Uint8Array(32)),
            rpId: window.location.hostname,
            allowCredentials: [{ type: 'public-key', id: b64ToBytes(credentialId), transports: ['internal'] }],
            userVerification: 'required',
            timeout: 60000,
            extensions: { prf: { eval: { first: new TextEncoder().encode(BIOMETRIC_PRF_SALT) } } }
        }
    });
    return biometricPrfFirst(assertion && assertion.getClientExtensionResults());
}

async function biometricPrfBytes(credentialId) {
    try {
        return await biometricPrfEval(credentialId);
    } catch (e) {
        return null;
    }
}

async function enrollBiometricRecord(pin) {
    const credential = await navigator.credentials.create({
        publicKey: {
            challenge: crypto.getRandomValues(new Uint8Array(32)),
            rp: { name: 'ZoeKeyGen', id: window.location.hostname },
            user: {
                id: crypto.getRandomValues(new Uint8Array(16)),
                name: 'zoekeygen-admin',
                displayName: 'ZoeKeyGen'
            },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
            authenticatorSelection: {
                authenticatorAttachment: 'platform',
                userVerification: 'required',
                residentKey: 'required',
                requireResidentKey: true
            },
            timeout: 60000,
            attestation: 'none',
            extensions: { prf: { eval: { first: new TextEncoder().encode(BIOMETRIC_PRF_SALT) } } }
        }
    });
    if (!credential) return null;
    const credentialId = bytesToB64(credential.rawId);
    let ext = {};
    try {
        ext = credential.getClientExtensionResults() || {};
    } catch (e) {
        ext = {};
    }
    if (!ext.prf || ext.prf.enabled === false) return { unsupported: true };
    const rawKey = biometricPrfFirst(ext) || await biometricPrfEval(credentialId);
    if (!rawKey) return { unsupported: true };
    return { mode: 'prf', credentialId, wrapped: await wrapPinWithRawKey(pin, rawKey) };
}

async function biometricUnlockPin() {
    const rec = readBiometricRecord();
    if (!rec) return '';
    const rawKey = await biometricPrfBytes(rec.credentialId);
    if (!rawKey) return '';
    return await unwrapPinWithRawKey(rec.wrapped, rawKey);
}

function setBiometricBusy(busy) {
    const btn = document.getElementById('pinBiometricBtn');
    if (btn) btn.disabled = !!busy;
}

function refreshBiometricUi() {
    const enabled = isBiometricEnabled();
    const btn = document.getElementById('pinBiometricBtn');
    if (btn) btn.classList.toggle('hidden', !enabled);
    const state = document.getElementById('biometricToggleState');
    if (state) state.textContent = enabled ? 'បើក' : 'បិទ';
}

const PIN_LOCKOUT_MS = 60000;

function pinLockoutSecondsLeft() {
    const until = parseInt(safeStoreGet(appLocalStore, 'zoew_pin_lockout_until') || '0');
    const left = until ? until - Date.now() : 0;
    if (left <= 0) return 0;
    if (left <= PIN_LOCKOUT_MS) return Math.ceil(left / 1000);
    safeStoreSet(appLocalStore, 'zoew_pin_lockout_until', String(Date.now() + PIN_LOCKOUT_MS));
    return PIN_LOCKOUT_MS / 1000;
}

async function runBiometricUnlock() {
    if (biometricUnlockInFlight || isVerifyingPin || !isBiometricEnabled()) return false;
    if (pinLockoutSecondsLeft() > 0) return false;
    const pinGeneration = sensitiveSessionGeneration;
    biometricUnlockInFlight = true;
    setBiometricBusy(true);
    try {
        const pin = await biometricUnlockPin();
        if (!pin || pinGeneration !== sensitiveSessionGeneration || !isPinFlowPending()) return false;
        const savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash');
        if (!savedPin || !(await verifyStoredPin(pin, savedPin))) {
            clearBiometricRecord();
            refreshBiometricUi();
            showToast('⚠️ ការចងក្រយៅដៃ/មុខលែងត្រូវនឹង PIN បច្ចុប្បន្នទេ! សូមវាយ PIN រួចបើកវាឡើងវិញក្នុង ⚙️ Config។');
            return false;
        }
        if (pinGeneration !== sensitiveSessionGeneration || !isPinFlowPending()) return false;
        return await completePinUnlock(pin, pinGeneration);
    } catch (e) {
        return false;
    } finally {
        biometricUnlockInFlight = false;
        setBiometricBusy(false);
    }
}

async function startBiometricEnrollment(verifiedPin) {
    if (biometricUnlockInFlight) return;
    if (!verifiedPin) {
        alert('មិនអាចបើកបានទេ! សូមវាយលេខកូដ PIN ម្តងទៀត។');
        return;
    }
    if (!(await biometricPlatformAvailable())) {
        alert('ឧបករណ៍នេះមិនគាំទ្រការស្កេនក្រយៅដៃ ឬមុខទេ។ ត្រូវការ Windows Hello · Touch ID · Face ID · ឬក្រយៅដៃ Android ដែលបើករួច ហើយបើក ZoeKeyGen តាម HTTPS។');
        return;
    }
    const operation = captureSensitiveSession(true);
    if (!operation) { alert('សូមចូលប្រព័ន្ធជាមុនសិន!'); return; }
    biometricUnlockInFlight = true;
    try {
        const rec = await enrollBiometricRecord(verifiedPin);
        if (!isSensitiveSessionCurrent(operation, true)) return;
        if (!rec) {
            showToast('❌ មិនអាចចងក្រយៅដៃ ឬមុខបានទេ!');
            return;
        }
        if (rec.unsupported) {
            alert('Browser/ឧបករណ៍នេះមិនគាំទ្រការចាក់សោ PIN ដោយក្រយៅដៃ ឬមុខពិត (WebAuthn PRF) ទេ ➜ ZoeKeyGen មិនរក្សា PIN ក្នុងឧបករណ៍ដោយគ្មានការការពារ។ សូមប្រើ Chrome/Edge ថ្មី ឬ Safari 18+ · លើ Android ៖ រក្សា passkey ក្នុង Google Password Manager ។');
            return;
        }
        if (!safeStoreSet(appLocalStore, BIOMETRIC_STORAGE_KEY, JSON.stringify(rec))) {
            showToast('❌ អង្គចងចាំឧបករណ៍ពេញ! មិនអាចរក្សាទុកបានទេ។');
            return;
        }
        refreshBiometricUi();
        showToast('✅ បើករួច! លើកក្រោយស្កេនក្រយៅដៃ ឬមុខ ជំនួសការវាយ PIN។');
    } catch (e) {
        if (isSensitiveSessionCurrent(operation, true)) showToast('❌ បានបោះបង់ ឬមិនអាចចងក្រយៅដៃ ឬមុខបានទេ!');
    } finally {
        biometricUnlockInFlight = false;
    }
}

function toggleBiometricUnlock() {
    if (isBiometricEnabled()) {
        if (!confirm('បិទការចូលដោយក្រយៅដៃ ឬមុខ? អ្នកនឹងត្រូវវាយលេខកូដ PIN ដូចមុនវិញ។')) return;
        if (!clearBiometricRecord()) {
            showToast('❌ មិនអាចបិទការចូលដោយក្រយៅដៃ ឬមុខបានទេ — ការកំណត់នៅដដែល។');
            return;
        }
        refreshBiometricUi();
        showToast('✅ បានបិទការចូលដោយក្រយៅដៃ ឬមុខ។');
        return;
    }
    requestPinBeforeConfig(startBiometricEnrollment, 'បញ្ចូល PIN ដើម្បីបើកការចូលដោយក្រយៅដៃ ឬមុខ');
}

let signingKeySessionKey = null;

async function deriveSigningKeySessionKey(pin) {
    try {
        const enc = new TextEncoder();
        const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(pin), { name: 'PBKDF2' }, false, ['deriveKey']);
        return await crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: enc.encode('zoekeygen_signing_key_at_rest_v1'), iterations: 150000, hash: 'SHA-256' },
            keyMaterial,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
    } catch (e) {
        return null;
    }
}

const SIGNING_KEY_SESSION_STORAGE_KEY = 'zoekeygen_signing_key_enc';

async function persistSigningKeyForSession() {
    const operation = captureSensitiveSession(true);
    const privateKeyJwk = signingPrivateKeyJwk;
    const sessionKey = signingKeySessionKey;
    if (!operation || !privateKeyJwk) return;
    const rememberCb = document.getElementById('rememberSigningKeyCheckbox');
    if (!sessionKey) {
        if (rememberCb) rememberCb.checked = false;
        showToast('⚠️ មិនអាចចងចាំ Signing Key បានទេ (បង្កើតសោពី PIN មិនបាន) — សូម Load Key ម្តងទៀតពេលត្រូវការ');
        return;
    }
    try {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const cipherBuf = await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv }, sessionKey, new TextEncoder().encode(JSON.stringify(privateKeyJwk))
        );
        if (!isSensitiveSessionCurrent(operation, true) || signingPrivateKeyJwk !== privateKeyJwk || signingKeySessionKey !== sessionKey) return;
        appSessionStore.setItem(SIGNING_KEY_SESSION_STORAGE_KEY, JSON.stringify({ iv: Array.from(iv), data: Array.from(new Uint8Array(cipherBuf)) }));
        showToast('🔒 Signing Key ត្រូវបានចងចាំសម្រាប់ Session នេះ (Encrypted ដោយ PIN)');
    } catch (e) {
        if (!isSensitiveSessionCurrent(operation, true) || signingPrivateKeyJwk !== privateKeyJwk || signingKeySessionKey !== sessionKey) return;
        if (rememberCb) rememberCb.checked = false;
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'persistSigningKeyForSession' });
        showToast('⚠️ មិនអាចចងចាំ Signing Key សម្រាប់ Session នេះបានទេ — សូម Load Key ម្តងទៀតពេលត្រូវការ');
    }
}

async function tryRestoreSigningKeyFromSession() {
    const operation = captureSensitiveSession(true);
    const sessionKey = signingKeySessionKey;
    if (!operation || signingPrivateKeyJwk || !sessionKey) return;
    const raw = safeStoreGet(appSessionStore, SIGNING_KEY_SESSION_STORAGE_KEY);
    if (!raw) return;
    try {
        const encObj = JSON.parse(raw);
        const plainBuf = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: new Uint8Array(encObj.iv) }, sessionKey, new Uint8Array(encObj.data)
        );
        const restoredKeyJwk = JSON.parse(new TextDecoder().decode(plainBuf));
        await validateSigningKeyAgainstShippedPublicKey(restoredKeyJwk);
        if (!isSensitiveSessionCurrent(operation, true) || signingKeySessionKey !== sessionKey) return;
        signingPrivateKeyJwk = restoredKeyJwk;
        signingKeyLastUseAt = keygenIdleStamp();
        startSecureKeyReads();
        updateSigningKeyBadge();
        const cb = document.getElementById('rememberSigningKeyCheckbox');
        if (cb) cb.checked = true;
        showToast('🔓 Signing Key ត្រូវបានស្ដារមកវិញ!');
    } catch (e) {
        if (!isSensitiveSessionCurrent(operation, true) || signingKeySessionKey !== sessionKey) return;
        safeStoreRemove(appSessionStore, SIGNING_KEY_SESSION_STORAGE_KEY);
        const cb = document.getElementById('rememberSigningKeyCheckbox');
        if (cb) cb.checked = false;
        showToast('⚠️ មិនអាចដោះសោ Signing Key ដែលបានចងចាំបានទេ — សូម Load Key ម្តងទៀត');
    }
}

async function saveNewSecurityPin() {
    const newPinIn = document.getElementById('newSecurityPinInput');
    const pinVal = newPinIn ? newPinIn.value.trim() : '';
    if (!pinVal || pinVal.length < 6) {
        if (newPinIn) newPinIn.value = '';
        alert("Security PIN ត្រូវមានយ៉ាងតិច ៦ តួអក្សរ ដើម្បីសុវត្ថិភាព!");
        return;
    }
    const pinGeneration = sensitiveSessionGeneration;
    const targetAction = pinTargetAction || openConfigModal;
    try {
        const pinHash = await hashPin(pinVal);
        if (pinGeneration !== sensitiveSessionGeneration) return;
        const derivedKey = await deriveSigningKeySessionKey(pinVal);
        if (pinGeneration !== sensitiveSessionGeneration) return;
        appLocalStore.setItem('zoew_security_pin_hash', pinHash);
        clearBiometricRecord();
        refreshBiometricUi();
        signingKeySessionKey = derivedKey;
    } catch (e) {
        if (pinGeneration !== sensitiveSessionGeneration) return;
        alert("មិនអាចកំណត់ PIN បានទេ! សូមប្រើ HTTPS ហើយសាកល្បងម្តងទៀត។");
        return;
    } finally {
        if (newPinIn) newPinIn.value = '';
    }
    closeModal('pinSetupModal');
    showToast("✅ បានកំណត់ Security PIN រួចរាល់!");
    targetAction(pinVal);
}

let isVerifyingPin = false;

async function completePinUnlock(pin, pinGeneration) {
    safeStoreRemove(appLocalStore, 'zoew_pin_fail_count');
    safeStoreRemove(appLocalStore, 'zoew_pin_lockout_until');
    const derivedKey = await deriveSigningKeySessionKey(pin);
    if (pinGeneration !== sensitiveSessionGeneration) return false;
    signingKeySessionKey = derivedKey;
    const targetAction = pinTargetAction || openConfigModal;
    closeModal('pinModal');
    targetAction(pin);
    return true;
}

async function verifySecurityPin() {
    if (isVerifyingPin) return;
    const pinIn = document.getElementById('securityPinInput');
    const enteredPin = pinIn ? pinIn.value.trim() : '';
    if (pinIn) pinIn.value = '';
    const savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash');

    const secondsLeft = pinLockoutSecondsLeft();
    if (secondsLeft > 0) {
        alert(`បញ្ចូល PIN ខុសច្រើនដងពេក! សូមរង់ចាំ ${secondsLeft} វិនាទី។`);
        return;
    }

    const pinGeneration = sensitiveSessionGeneration;
    isVerifyingPin = true;
    try {
        if (savedPin && (await verifyStoredPin(enteredPin, savedPin))) {
            if (pinGeneration !== sensitiveSessionGeneration) return;
            await completePinUnlock(enteredPin, pinGeneration);
        } else {
            if (pinGeneration !== sensitiveSessionGeneration) return;
            const failCount = (parseInt(appLocalStore.getItem('zoew_pin_fail_count') || '0') || 0) + 1;
            if (failCount >= 5) {
                appLocalStore.setItem('zoew_pin_lockout_until', (Date.now() + PIN_LOCKOUT_MS).toString());
                appLocalStore.setItem('zoew_pin_fail_count', '0');
                alert("បញ្ចូល PIN ខុសច្រើនដងពេក! សូមរង់ចាំ ១ នាទី។");
            } else {
                appLocalStore.setItem('zoew_pin_fail_count', failCount.toString());
                alert("លេខ PIN មិនត្រឹមត្រូវទេ!");
            }
        }
    } catch (e) {
        if (pinGeneration !== sensitiveSessionGeneration) return;
        alert("មិនអាចផ្ទៀងផ្ទាត់ PIN បានទេ!");
    } finally {
        isVerifyingPin = false;
    }
}

function isPinFlowPending() {
    const pinModal = document.getElementById('pinModal');
    const pinSetupModal = document.getElementById('pinSetupModal');
    return !!((pinModal && pinModal.classList.contains('active')) || (pinSetupModal && pinSetupModal.classList.contains('active')));
}

function requestSessionSigningKeyRestoreIfEligible() {
    if (!isSignedInUiActive || !auth || !auth.currentUser || signingPrivateKeyJwk) return;
    if (!safeStoreGet(appSessionStore, SIGNING_KEY_SESSION_STORAGE_KEY) || isPinFlowPending()) return;
    requestPinBeforeConfig(tryRestoreSigningKeyFromSession, 'បញ្ចូល PIN ដើម្បីស្ដារ Signing Key ដែលបានចងចាំពីមុន');
}

function checkPinAndOpenConfig() {
    const savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash');
    pinTargetAction = openConfigModal;
    if (!savedPin) openModalHelper('pinSetupModal');
    else requestPinBeforeConfig(openConfigModal);
}

function openConfigFlow() {
    requestPinBeforeConfig(openConfigModal);
}

function openConfigModal() {
    const savedConfig = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    if (savedConfig) {
        const cfgInput = document.getElementById('firebaseConfigInput');
        if (cfgInput) cfgInput.value = savedConfig;
    }
    openModalHelper('configModal');
}

const FIREBASE_CONFIG_KEYS = ['apiKey', 'authDomain', 'databaseURL', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];

function stripJsCommentsOutsideStrings(source) {
    let out = '';
    let quote = '';
    let i = 0;
    while (i < source.length) {
        const ch = source[i];
        const next = source[i + 1];
        if (quote) {
            out += ch;
            if (ch === '\\') {
                if (next !== undefined) out += next;
                i += 2;
                continue;
            }
            if (ch === quote) quote = '';
            i++;
            continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') {
            quote = ch;
            out += ch;
            i++;
            continue;
        }
        if (ch === '/' && next === '/') {
            while (i < source.length && source[i] !== '\n') i++;
            continue;
        }
        if (ch === '/' && next === '*') {
            i += 2;
            while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
            i += 2;
            continue;
        }
        out += ch;
        i++;
    }
    return out;
}

function matchingBraceIndex(source, start) {
    const text = typeof source === 'string' ? source : '';
    let from = Math.floor(Number(start));
    if (!Number.isFinite(from) || from < 0) from = 0;
    let depth = 0;
    let quote = '';
    for (let i = from; i < text.length; i++) {
        const ch = text[i];
        if (quote) {
            if (ch === '\\') {
                i++;
                continue;
            }
            if (ch === quote) quote = '';
            continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') {
            quote = ch;
            continue;
        }
        if (ch === '{') depth++;
        else if (ch === '}') {
            depth--;
            if (depth === 0) return i;
        }
    }
    return -1;
}

function extractFirebaseConfigObject(source) {
    const marker = /firebaseConfig\s*=\s*\{/.exec(source);
    if (marker) {
        const open = source.indexOf('{', marker.index);
        const close = matchingBraceIndex(source, open);
        if (close !== -1) return source.slice(open, close + 1);
    }
    let from = source.indexOf('{');
    while (from !== -1) {
        const close = matchingBraceIndex(source, from);
        if (close !== -1) {
            const text = source.slice(from, close + 1);
            if (text.indexOf('apiKey') !== -1) return text;
        }
        from = source.indexOf('{', from + 1);
    }
    return '';
}

function firebaseObjectTextToJson(text) {
    let out = '';
    let quote = '';
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quote) {
            if (ch === '\\') {
                out += ch + (text[i + 1] === undefined ? '' : text[i + 1]);
                i++;
                continue;
            }
            if (ch === quote) {
                out += '"';
                quote = '';
                continue;
            }
            if (ch === '"') {
                out += '\\"';
                continue;
            }
            out += ch;
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            out += '"';
            continue;
        }
        out += ch;
    }
    return out
        .replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)\s*:/g, '$1"$2":')
        .replace(/,(\s*[}\]])/g, '$1');
}

function normalizeFirebaseConfig(raw) {
    const text = String(raw === null || raw === undefined ? '' : raw).trim();
    if (!text) throw new Error('EMPTY');
    let parsed = null;
    try {
        parsed = JSON.parse(text);
    } catch (strictErr) {
        const objectText = extractFirebaseConfigObject(stripJsCommentsOutsideStrings(text));
        if (!objectText) throw new Error('NO_OBJECT');
        try {
            parsed = JSON.parse(firebaseObjectTextToJson(objectText));
        } catch (looseErr) {
            throw new Error('BAD_SYNTAX');
        }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('NO_OBJECT');
    const config = {};
    const extras = [];
    Object.keys(parsed).forEach((key) => {
        const value = parsed[key];
        if (FIREBASE_CONFIG_KEYS.indexOf(key) === -1) {
            extras.push(key);
            return;
        }
        if (value === null || value === undefined || value === '') return;
        config[key] = String(value);
    });
    const missing = [];
    if (!config.apiKey) missing.push('apiKey');
    if (!config.databaseURL) missing.push('databaseURL');
    if (missing.length) {
        const err = new Error('MISSING');
        err.missing = missing;
        throw err;
    }
    return { config: config, extras: extras };
}

function firebaseConfigErrorMessage(err) {
    const code = err && err.message ? err.message : '';
    const missing = err && err.missing ? err.missing : [];
    if (code === 'EMPTY') return 'សូមបញ្ចូល Firebase Config!';
    if (code === 'NO_OBJECT') return 'រកមិនឃើញ Firebase Config ក្នុងអត្ថបទដែលបានបិទភ្ជាប់ទេ។ សូម copy ទាំងស្រុងពី Firebase Console ➜ Project settings ➜ Your apps។';
    if (code === 'BAD_SYNTAX') return 'អានទម្រង់ Config មិនកើតទេ។ សូម copy ពី Firebase Console ម្តងទៀត ដោយកុំកែអ្វីសោះ។';
    if (code === 'MISSING' && missing.indexOf('databaseURL') !== -1) return 'Config នេះគ្មាន databaseURL ទេ។ Firebase មិនដាក់វាក្នុង snippet ទេ បើមិនទាន់បង្កើត Realtime Database — សូមបើក Firebase Console ➜ Realtime Database ➜ Create Database រួច copy Config ម្តងទៀត។';
    if (code === 'MISSING') return 'Config ត្រូវមាន apiKey និង databaseURL!';
    return 'Firebase Config មិនត្រឹមត្រូវទេ!';
}

function readNormalizedFirebaseConfig(cfgInput) {
    const raw = cfgInput.value.trim();
    if (!raw) { alert('សូមបញ្ចូល Firebase Config!'); return null; }
    let normalized;
    try {
        normalized = normalizeFirebaseConfig(raw);
    } catch (e) {
        alert(firebaseConfigErrorMessage(e));
        return null;
    }
    cfgInput.value = JSON.stringify(normalized.config, null, 2);
    return normalized;
}

function saveFirebaseConfig() {
    const cfgInput = document.getElementById('firebaseConfigInput');
    if (!cfgInput) return;
    const normalized = readNormalizedFirebaseConfig(cfgInput);
    if (!normalized) return;
    const parsed = normalized.config;
    if (!safeStoreSet(appLocalStore, 'zoew_firebase_config', JSON.stringify(parsed))) {
        alert("រក្សាទុក Config មិនបានទេ! សូមពិនិត្យទំហំផ្ទុករបស់ browser។");
        return;
    }
    if (normalized.extras.length) showToast("ℹ️ រំលងវាលដែលមិនមែនរបស់ Firebase៖ " + normalized.extras.join(', '));
    closeModal('configModal');
    initFirebase();
    showLiveToast('config');
}

function showLoginModalWithPrefill() {
    invalidateSensitiveSession();
    keygenLoginOwner = null;
    const loginBtn = document.getElementById('loginBtn');
    if (loginBtn) { loginBtn.disabled = false; loginBtn.textContent = 'ចូលប្រព័ន្ធ'; }
    const losingUncopiedKeypair = hasUncopiedKeypair();
    keypairPrivateCopied = false;
    isGeneratingKey = false;
    generateKeyOwner = null;
    const genBtn = document.getElementById('genGenerateBtn');
    if (genBtn) { genBtn.disabled = false; genBtn.textContent = '🔐 Generate Key'; }
    if (!isPinFlowPending()) pinTargetAction = null;
    document.getElementById('appContainer').classList.add('hidden');
    isSignedInUiActive = false;
    refreshLiveToasts();
    keyListSessionGeneration++;
    keyListRefreshOwner = null;
    keyListCache = [];
    dropSecureKeyStore();
    keyListPressed = false;
    keyListRenderHeld = false;
    const keyListBody = document.getElementById('keyListBody');
    if (keyListBody) keyListBody.innerHTML = '';
    kgOpenItems.shop.clear();
    kgOpenItems.key.clear();
    keyListFilter = 'all';
    sbTenantFilter = 'all';
    ['keySearchInput', 'sbTenantSearchInput'].forEach((id) => { const el = document.getElementById(id); if (el) el.value = ''; });
    ['kgAttentionList', 'kgHomeShopText', 'kgHomeKeyText', 'kgLiveList', 'kgHomeLiveText', 'sbLiveLegend'].forEach((id) => { const el = document.getElementById(id); if (el) el.textContent = ''; });
    ['kgLiveCard', 'kgHomeLiveText'].forEach((id) => { const el = document.getElementById(id); if (el) el.classList.add('hidden'); });
    const newShopBox = document.getElementById('sbNewShopBox');
    if (newShopBox) newShopBox.classList.add('hidden');
    ['kgAskTitle', 'kgAskText', 'kgAskPreview', 'kgAskChoiceBox', 'kgAskOkBtn', 'extendPreview'].forEach((id) => { const el = document.getElementById(id); if (el) el.textContent = ''; });
    ['kgAskDaysInput', 'extendDaysInput'].forEach((id) => { const el = document.getElementById(id); if (el) el.value = ''; });
    noticeListCache = [];
    noticeReadFailed = false;
    noticeRefreshOwner = null;
    noticeSendOwner = null;
    isSendingNotice = false;
    const noticeSendBtn = document.getElementById('noticeSendBtn');
    if (noticeSendBtn) { noticeSendBtn.disabled = false; noticeSendBtn.textContent = NOTICE_SEND_LABEL; }
    const noticeListBody = document.getElementById('noticeListBody');
    if (noticeListBody) noticeListBody.innerHTML = '';
    const noticeTitleInput = document.getElementById('noticeTitleInput');
    if (noticeTitleInput) noticeTitleInput.value = '';
    const noticeBodyInput = document.getElementById('noticeBodyInput');
    if (noticeBodyInput) noticeBodyInput.value = '';
    document.querySelectorAll('.modal').forEach((m) => {
        if (m.id !== 'loginModal') closeModal(m.id);
    });

    clearGeneratedKeyResult();

    lastGeneratedSetupLink = '';
    lookupSetupGeneration++;
    const lookupSecretInput = document.getElementById('setupLookupSecretInput');
    if (lookupSecretInput) lookupSecretInput.value = '';
    const lookupUrlInput = document.getElementById('setupLookupUrlInput');
    if (lookupUrlInput) lookupUrlInput.value = '';
    const lookupCodeOutput = document.getElementById('setupLookupCodeOutput');
    if (lookupCodeOutput) lookupCodeOutput.textContent = '';
    const setupLinkConfigInput = document.getElementById('setupLinkConfigInput');
    if (setupLinkConfigInput) setupLinkConfigInput.value = '';
    const setupLinkResultText = document.getElementById('setupLinkResultText');
    if (setupLinkResultText) setupLinkResultText.textContent = '';
    const setupLinkResultBox = document.getElementById('setupLinkResultBox');
    if (setupLinkResultBox) setupLinkResultBox.classList.add('hidden');
    const setupLinkQrContainer = document.getElementById('setupLinkQrContainer');
    if (setupLinkQrContainer) setupLinkQrContainer.innerHTML = '';

    const sbSession = sbAdminSession;
    sbAdminReset(false);
    if (sbSession) sbAdminRevoke(sbSession);
    clearSigningKey(true);
    openModalHelper('loginModal');
    if (losingUncopiedKeypair) {
        alert('⚠️ Keypair ថ្មីដែលអ្នកទើបបង្កើត ត្រូវបានលុបចោល ព្រោះអ្នកបានចាកចេញពីប្រព័ន្ធ ហើយអ្នកមិនទាន់បានចម្លង Private Key ទុកទេ។ នេះជាការការពារ (Private Key មិនត្រូវនៅសល់លើឧបករណ៍បន្ទាប់ពី Logout)។ សូមចូលម្តងទៀត ហើយបង្កើត Keypair ថ្មី — កុំភ្លេចចម្លងវាភ្លាមៗ។');
    }
    ['securityPinInput', 'newSecurityPinInput'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    const savedEmail = safeStoreGet(appLocalStore, 'remembered_email');
    const emailInput = document.getElementById('loginEmailInput');
    const passwordInput = document.getElementById('loginPasswordInput');
    const rememberCb = document.getElementById('rememberMeCheckbox');
    if (emailInput) emailInput.value = savedEmail || '';
    if (passwordInput) passwordInput.value = '';
    if (rememberCb) rememberCb.checked = !!savedEmail;
}

function keygenAuthScope(value = auth) {
    const options = value && value.app && value.app.options;
    const url = options && typeof options.databaseURL === 'string' ? options.databaseURL.trim().replace(/\/+$/, '').toLowerCase() : '';
    if (url) return 'fb:' + url;
    return options && typeof options.projectId === 'string' && options.projectId.trim() ? 'fbp:' + options.projectId.trim().toLowerCase() : '';
}

function captureInitialAuthLogoutIntent(value = auth) {
    if (!value || typeof value !== 'object') return null;
    const scope = keygenAuthScope(value);
    const config = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    let initialIntent = initialAuthLogoutIntents.get(value);
    if (!initialIntent) {
        initialIntent = { scope, config, captured: localLogoutIntent.capture(scope) };
        initialAuthLogoutIntents.set(value, initialIntent);
    }
    return initialIntent;
}

function keygenSessionIntentCurrent(user) {
    const scope = keygenAuthScope();
    if (!user || !user.uid || localLogoutIntent.blocked(scope, user.uid)) return false;
    const accepted = acceptedLogoutIntents.get(auth);
    if (accepted) return accepted.user === user && accepted.scope === scope
        && accepted.config === safeStoreGet(appLocalStore, 'zoew_firebase_config') && accepted.current();
    const initialIntent = initialAuthLogoutIntents.get(auth);
    return !initialIntent || localLogoutIntent.witness(scope, user.uid,
        initialIntent.scope === scope && initialIntent.config === safeStoreGet(appLocalStore, 'zoew_firebase_config') ? initialIntent.captured : null, true)();
}

function keygenLoginBackendIsReady() {
    if (isInitializingFirebase || firebaseSdkUnavailable) return false;
    try {
        const config = JSON.parse(safeStoreGet(appLocalStore, 'zoew_firebase_config'));
        const options = auth && auth.app && auth.app.options;
        return !!(config && options && typeof config.apiKey === 'string' && config.apiKey
            && typeof config.databaseURL === 'string' && config.databaseURL
            && FIREBASE_CONFIG_KEYS.every((key) => config[key] === options[key]));
    } catch (e) {
        return false;
    }
}

async function doLogin() {
    const emailIn = document.getElementById('loginEmailInput');
    const passIn = document.getElementById('loginPasswordInput');
    const rememberCb = document.getElementById('rememberMeCheckbox');
    const email = emailIn ? emailIn.value.trim() : '';
    const password = passIn ? passIn.value : '';
    if (!email || !password) { alert("សូមបញ្ចូលអ៊ីមែល និងពាក្យសម្ងាត់!"); return; }
    if (!keygenLoginBackendIsReady()) {
        showToast('⚠️ ការភ្ជាប់ Server មិនទាន់រួចរាល់ — សូមរង់ចាំ ឬ Refresh ទំព័រ។');
        return;
    }

    const scope = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    const intentScope = keygenAuthScope();
    const intentAtLogin = localLogoutIntent.capture(intentScope);
    if (!intentAtLogin.ready) {
        showToast('⚠️ មិនអាចផ្ទៀងផ្ទាត់វគ្គក្នុងឧបករណ៍នេះបានទេ — សូមអនុញ្ញាត Storage រួចចូលម្ដងទៀត។');
        return;
    }
    if (keygenLoginOwner && keygenLoginOwner.auth === auth && keygenLoginOwner.fb === fb
        && keygenLoginOwner.scope === scope && keygenLoginOwner.generation === authGeneration) return;
    const owner = { auth: auth, fb: fb, scope: scope, generation: authGeneration };
    keygenLogoutOwner = null;
    keygenLoginOwner = owner;
    const isCurrent = () => keygenLoginOwner === owner && auth === owner.auth && fb === owner.fb
        && safeStoreGet(appLocalStore, 'zoew_firebase_config') === owner.scope && keygenLoginBackendIsReady();
    const rememberMe = !!(rememberCb && rememberCb.checked);
    const loginBtn = document.getElementById('loginBtn');
    const originalBtnText = loginBtn && !loginBtn.disabled ? loginBtn.textContent : 'ចូលប្រព័ន្ធ';
    if (loginBtn) { loginBtn.disabled = true; loginBtn.textContent = 'កំពុងចូល...'; }
    try {
        if (!owner.fb || !owner.auth) {
            const loaded = await waitForFirebaseSDK();
            if (!isCurrent() || authGeneration !== owner.generation) return;
            owner.fb = loaded;
            fb = loaded;
        }
        await enforceSessionOnlyAuthPersistence();
        if (!isCurrent() || authGeneration !== owner.generation) return;
        const cred = await withTimeout(owner.fb.signInWithEmailAndPassword(owner.auth, email, password), 15000, 'Login timed out');
        if (!isCurrent() || (authGeneration !== owner.generation && (!cred || owner.auth.currentUser !== cred.user))) return;
        const acknowledged = !!(cred && cred.user && localLogoutIntent.acknowledge(intentScope, cred.user.uid, intentAtLogin));
        const intentCurrent = acknowledged ? localLogoutIntent.witness(intentScope, cred.user.uid, intentAtLogin) : () => false;
        if (!acknowledged || !intentCurrent()) {
            if (cred && cred.user) localLogoutIntent.fence(intentScope, cred.user.uid);
            authGeneration++;
            showLoginModalWithPrefill();
            showToast('⚠️ វគ្គក្នុងឧបករណ៍នេះបានប្រែប្រួល ឬ Storage មិនអាចបញ្ជាក់បាន — សូមចូលម្ដងទៀត។');
            return;
        }
        acceptedLogoutIntents.set(owner.auth, { user: cred.user, scope: intentScope, config: owner.scope,
            current: intentCurrent });
        if (rememberMe) appLocalStore.setItem('remembered_email', email);
        else appLocalStore.removeItem('remembered_email');
        if (authGeneration === owner.generation && cred && cred.user) {
            authGeneration++;
            verifyAdminRoleThenProceed(cred.user, authGeneration);
        }
    } catch (e) {
        if (!isCurrent() || authGeneration !== owner.generation) return;
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'doLogin' });
        alert(e && e.message === 'Login timed out'
            ? "អស់ពេល (Timeout)! សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត ហើយសាកល្បងម្តងទៀត។"
            : "ចូលប្រព័ន្ធមិនបានទេ! សូមពិនិត្យអ៊ីមែល/ពាក្យសម្ងាត់ម្តងទៀត។");
    } finally {
        if (keygenLoginOwner === owner) {
            if (isCurrent() && passIn && passIn.value === password) passIn.value = '';
            keygenLoginOwner = null;
            if (loginBtn) { loginBtn.disabled = false; loginBtn.textContent = originalBtnText; }
        }
    }
}

function readDatabaseUrlFromConfig() {
    try {
        const raw = appLocalStore.getItem('zoew_firebase_config');
        if (!raw) return '';
        const cfg = JSON.parse(raw);
        const url = cfg && cfg.databaseURL ? String(cfg.databaseURL) : '';
        return url.replace(/\/+$/, '');
    } catch (e) {
        return '';
    }
}

function fetchWithTimeout(url, options, ms, timeoutMsg, readBody) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const opts = Object.assign({}, options || {});
    const sourceSignal = opts.signal || null;
    if (controller) opts.signal = controller.signal;
    const timeoutErr = new Error(timeoutMsg || 'Timed out');
    let settled = false;
    let timer = null;
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
            if (sourceSignal && typeof sourceSignal.removeEventListener === 'function') {
                sourceSignal.removeEventListener('abort', abortFromSource);
            }
        };
        const abortFromSource = () => {
            if (settled) return;
            settled = true;
            if (controller) { try { controller.abort(); } catch (e) {} }
            cleanup();
            const error = new Error('Aborted');
            error.name = 'AbortError';
            reject(error);
        };
        if (sourceSignal && typeof sourceSignal.addEventListener === 'function') {
            if (sourceSignal.aborted) {
                abortFromSource();
                return;
            }
            sourceSignal.addEventListener('abort', abortFromSource, { once: true });
        }
        timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            if (controller) { try { controller.abort(); } catch (e) {} }
            cleanup();
            reject(timeoutErr);
        }, ms);
        fetch(url, opts).then((res) => {
            if (settled) return null;
            if (!readBody) return { res: res, body: undefined };
            return Promise.resolve(readBody(res)).then((body) => ({ res: res, body: body }));
        }, (err) => {
            if (settled) return null;
            settled = true;
            cleanup();
            reject(err);
            return null;
        }).then((out) => {
            if (settled || !out) return;
            settled = true;
            cleanup();
            resolve(out);
        }, (err) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(err);
        });
    });
}

function isFirebaseDatabaseHost(url) {
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:') return false;
        const host = parsed.hostname.toLowerCase();
        return host.endsWith('.firebaseio.com') || host.endsWith('.firebasedatabase.app');
    } catch (e) {
        return false;
    }
}

async function readUserRoleViaRest(user) {
    const base = readDatabaseUrlFromConfig();
    if (base && !isFirebaseDatabaseHost(base)) {
        lastRoleRestOutcome = 'blocked: non-firebase databaseURL';
        throw new Error('REST role check unavailable');
    }
    if (!base || !user || !user.uid || typeof user.getIdToken !== 'function' || typeof fetch !== 'function') {
        lastRoleRestOutcome = 'unavailable';
        throw new Error('REST role check unavailable');
    }
    let out;
    try {
        const token = await user.getIdToken();
        out = await fetchWithTimeout(
            base + '/user_roles/' + encodeURIComponent(user.uid) + '.json?auth=' + encodeURIComponent(token),
            { cache: 'no-store' }, ROLE_CHECK_CONNECT_WAIT_MS, 'REST role check timed out',
            (r) => (r.ok ? r.json() : null));
    } catch (e) {
        lastRoleRestOutcome = 'blocked: ' + ((e && e.message) || 'unknown');
        throw e;
    }
    if (!out.res.ok) {
        lastRoleRestOutcome = 'http ' + out.res.status;
        throw new Error('REST role check failed: ' + out.res.status);
    }
    lastRoleRestOutcome = 'ok';
    return out.body;
}

function readUserRole(user) {
    const sdkRead = window.firebaseSDK.get(window.firebaseSDK.ref(db, `user_roles/${user.uid}`)).then((snap) => snap.val());
    if (isDatabaseConnected) {
        lastRoleRestOutcome = 'not needed';
        return withTimeout(sdkRead, 15000, 'Role check timed out');
    }
    const timeoutErr = new Error('Role check timed out');
    const restRead = readUserRoleViaRest(user);
    return new Promise((resolve, reject) => {
        let settled = false;
        let outstanding = 2;
        let sdkError = null;
        let restError = null;
        let timer = null;
        let slowNoticeTimer = setTimeout(() => {
            slowNoticeTimer = null;
            if (!settled) showToast("⚠️ បណ្ដាញយឺត! កំពុងភ្ជាប់ Server... សូមរង់ចាំបន្តិច");
        }, SLOW_NETWORK_NOTICE_MS);
        const finish = (fn, value) => {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            if (slowNoticeTimer) clearTimeout(slowNoticeTimer);
            fn(value);
        };
        const onFailure = () => {
            outstanding--;
            if (outstanding === 0) finish(reject, sdkError || restError || timeoutErr);
        };
        timer = setTimeout(() => finish(reject, timeoutErr), ROLE_CHECK_CONNECT_WAIT_MS);
        sdkRead.then((value) => finish(resolve, value), (err) => { sdkError = err; onFailure(); });
        restRead.then((value) => finish(resolve, value), (err) => { restError = err; onFailure(); });
    });
}

function retryPendingRoleCheck() {
    if (!pendingRoleRecheck) return;
    if (!auth || !auth.currentUser) return;
    if (localLogoutIntent.blocked(keygenAuthScope(), auth.currentUser.uid)) return;
    authGeneration++;
    verifyAdminRoleThenProceed(auth.currentUser, authGeneration);
}

async function verifyAdminRoleThenProceed(user, myAuthGeneration) {
    const roleAuth = auth, roleFb = fb, roleScope = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    const intentScope = keygenAuthScope(roleAuth);
    const accepted = acceptedLogoutIntents.get(roleAuth);
    const initialIntent = initialAuthLogoutIntents.get(roleAuth);
    const useAccepted = accepted && accepted.user === user && accepted.scope === intentScope && accepted.config === roleScope;
    const useInitial = !useAccepted && !!initialIntent;
    const initialCapture = useInitial && initialIntent.scope === intentScope && initialIntent.config === roleScope ? initialIntent.captured : null;
    const intentCurrent = useAccepted ? accepted.current : localLogoutIntent.witness(intentScope, user && user.uid, useInitial ? initialCapture : undefined, !!useInitial);
    const current = () => {
        if (auth !== roleAuth || fb !== roleFb || !roleAuth || !user || roleAuth.currentUser !== user
            || safeStoreGet(appLocalStore, 'zoew_firebase_config') !== roleScope || myAuthGeneration !== authGeneration) return false;
        if (!intentCurrent()) {
            if (useInitial) {
                localLogoutIntent.fence(intentScope, user.uid);
                authGeneration++;
                pendingRoleRecheck = false;
                updateAuthButton(false);
                showLoginModalWithPrefill();
            }
            return false;
        }
        return keygenSessionIntentCurrent(user);
    };
    if (!current()) return;
    pendingRoleRecheck = false;
    try {
        const role = await readUserRole(user);
        if (!current()) return;
        if (role !== 'admin') {
            showToast("⛔ គណនីនេះគ្មានសិទ្ធិចូល ZoeKeyGen ទេ! តម្រូវឲ្យជា Admin ប៉ុណ្ណោះ។");
            await logoutApp(true);
            return;
        }
    } catch (e) {
        if (!current()) return;
        console.error("Role verification failed:", e);
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: "Role verification failed:", connected: isDatabaseConnected, restRoleRead: lastRoleRestOutcome });
        if (e && e.message === 'Role check timed out') {
            pendingRoleRecheck = true;
            showLoginModalWithPrefill();
            showToast("⚠️ ការតភ្ជាប់អ៊ីនធឺណិតយឺត! មិនទាន់ផ្ទៀងផ្ទាត់សិទ្ធិបានទេ — ប្រព័ន្ធនឹងព្យាយាមម្ដងទៀតដោយស្វ័យប្រវត្តិ។");
            return;
        }
        showToast("⚠️ មិនអាចផ្ទៀងផ្ទាត់សិទ្ធិបានទេ! សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត ហើយសាកល្បងចូលម្តងទៀត។");
        await logoutApp(true);
        return;
    }

    acceptedLogoutIntents.set(roleAuth, { user, scope: intentScope, config: roleScope, current: intentCurrent });
    if (initialAuthLogoutIntents.get(roleAuth) === initialIntent) initialAuthLogoutIntents.delete(roleAuth);
    closeModal('loginModal');
    document.getElementById('appContainer').classList.remove('hidden');
    updateAuthButton(true);
    const wasAlreadySignedIn = isSignedInUiActive;
    isSignedInUiActive = true;
    if (!wasAlreadySignedIn) showLiveToast('signin');
    requestSessionSigningKeyRestoreIfEligible();
    refreshKeyList();
    refreshNoticeList();
}

const AUTH_STUCK_RECOVERY_FLAG = 'zoe_auth_recovery_attempted';

async function attemptAuthStorageRecovery(isCurrent = () => true) {
    const canRecover = () => isCurrent() && !document.hidden;
    if (!canRecover()) return;
    if (safeStoreGet(appSessionStore, AUTH_STUCK_RECOVERY_FLAG)) {
        showLoginModalWithPrefill();
        return;
    }
    try {
        if ('indexedDB' in window && typeof indexedDB.databases === 'function') {
            const dbs = await indexedDB.databases();
            for (const database of dbs) {
                if (!canRecover()) return;
                if (!database.name || !/firebase/i.test(database.name)) continue;
                safeStoreSet(appSessionStore, AUTH_STUCK_RECOVERY_FLAG, '1');
                await new Promise((resolve) => {
                    const req = indexedDB.deleteDatabase(database.name);
                    req.onsuccess = () => resolve();
                    req.onerror = () => resolve();
                    req.onblocked = () => resolve();
                });
            }
        }
    } catch (e) {}
    if (!canRecover()) return;
    safeStoreSet(appSessionStore, AUTH_STUCK_RECOVERY_FLAG, '1');
    window.location.reload();
}

function setupAuthListener() {
    if (!auth) return;
    if (authUnsubscribe) { try { authUnsubscribe(); } catch (e) {} authUnsubscribe = null; }
    if (authRecoveryTimeout) { clearTimeout(authRecoveryTimeout); authRecoveryTimeout = null; }

    const listenerAuth = auth;
    const listenerFb = fb;
    const listenerScope = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    const intentScope = keygenAuthScope(listenerAuth);
    captureInitialAuthLogoutIntent(listenerAuth);
    const recoveryGeneration = authGeneration;
    let active = true;
    let pending = true;
    let recovering = false;
    let waitingVisibility = false;
    const isCurrent = () => active && auth === listenerAuth && fb === listenerFb
        && safeStoreGet(appLocalStore, 'zoew_firebase_config') === listenerScope;
    const onLogoutStorage = (event) => {
        if (!isCurrent() || event.storageArea && event.storageArea !== appLocalStore) return;
        const user = listenerAuth.currentUser;
        if (!user || !localLogoutIntent.affects(intentScope, user.uid, event.key)) return;
        const accepted = acceptedLogoutIntents.get(listenerAuth);
        if (accepted && accepted.user === user && accepted.scope === intentScope && accepted.current()) return;
        if (event.oldValue === event.newValue && !localLogoutIntent.blocked(intentScope, user.uid)) return;
        localLogoutIntent.fence(intentScope, user.uid);
        authGeneration++;
        pendingRoleRecheck = false;
        updateAuthButton(false);
        showLoginModalWithPrefill();
    };
    const clearVisibilityWait = () => {
        if (waitingVisibility) document.removeEventListener('visibilitychange', recoverStuckAuth);
        waitingVisibility = false;
    };
    const recoverStuckAuth = () => {
        if (!isCurrent() || !pending || authGeneration !== recoveryGeneration || authRecoveryTimeout !== recoveryTimer) {
            clearVisibilityWait();
            return;
        }
        if (recovering) return;
        if (document.hidden) {
            if (!waitingVisibility) document.addEventListener('visibilitychange', recoverStuckAuth);
            waitingVisibility = true;
            return;
        }
        clearVisibilityWait();
        recovering = true;
        const finished = () => {
            recovering = false;
            if (isCurrent() && pending && authGeneration === recoveryGeneration && document.hidden) recoverStuckAuth();
        };
        Promise.resolve(attemptAuthStorageRecovery(() => isCurrent() && pending
            && authGeneration === recoveryGeneration && authRecoveryTimeout === recoveryTimer)).then(finished, finished);
    };
    const recoveryTimer = setTimeout(recoverStuckAuth, 8000);
    authRecoveryTimeout = recoveryTimer;
    const unsubscribe = listenerFb.onAuthStateChanged(listenerAuth, (user) => {
        if (!isCurrent() || user !== listenerAuth.currentUser) return;
        pending = false;
        clearVisibilityWait();
        clearTimeout(recoveryTimer);
        if (authRecoveryTimeout === recoveryTimer) authRecoveryTimeout = null;
        if (user && keygenLoginOwner && keygenLoginOwner.auth === listenerAuth && keygenLoginOwner.fb === listenerFb
            && keygenLoginOwner.scope === listenerScope) return;
        authGeneration++;
        const myAuthGeneration = authGeneration;
        if (user) {
            if (localLogoutIntent.blocked(intentScope, user.uid)) {
                localLogoutIntent.fence(intentScope, user.uid);
                pendingRoleRecheck = false;
                updateAuthButton(false);
                showLoginModalWithPrefill();
                return;
            }
            verifyAdminRoleThenProceed(user, myAuthGeneration);
        } else {
            initialAuthLogoutIntents.delete(listenerAuth);
            pendingRoleRecheck = false;
            updateAuthButton(false);
            showLoginModalWithPrefill();
        }
    });
    window.addEventListener('storage', onLogoutStorage);
    authUnsubscribe = () => {
        active = false;
        window.removeEventListener('storage', onLogoutStorage);
        pending = false;
        clearVisibilityWait();
        clearTimeout(recoveryTimer);
        if (authRecoveryTimeout === recoveryTimer) authRecoveryTimeout = null;
        unsubscribe();
    };
}

function dropSignedOutUser(authInstance, user) {
    if (!authInstance || !user || authInstance.currentUser !== user) return;
    try {
        if (typeof user._stopProactiveRefresh === 'function') user._stopProactiveRefresh();
        authInstance.currentUser = null;
    } catch (e) {}
}

async function logoutApp(auto) {
    if (!auto && hasUncopiedKeypair() && !confirm('អ្នកមិនទាន់ចម្លង Private Key នៃ Keypair ថ្មីទេ! ការចាកចេញនឹងលុបវាជារៀងរហូត។ ចាកចេញមែនទេ?')) return;
    authGeneration++;
    const owner = { auth, fb, scope: safeStoreGet(appLocalStore, 'zoew_firebase_config'), user: auth && auth.currentUser };
    keygenLogoutOwner = owner;
    const durable = !owner.user || !owner.user.uid || localLogoutIntent.note(keygenAuthScope(owner.auth), owner.user.uid);
    const current = () => keygenLogoutOwner === owner && auth === owner.auth && fb === owner.fb
        && safeStoreGet(appLocalStore, 'zoew_firebase_config') === owner.scope
        && (!owner.auth || !owner.auth.currentUser || owner.auth.currentUser === owner.user);
    pendingRoleRecheck = false;
    updateAuthButton(false);
    showLoginModalWithPrefill();
    try {
        if (!owner.fb || !owner.auth || typeof owner.fb.signOut !== 'function') throw new Error('Sign out unavailable');
        await withTimeout(Promise.resolve().then(() => current() ? owner.fb.signOut(owner.auth) : undefined), 15000, 'Sign out timed out');
        if (current() && owner.auth.currentUser) throw new Error('Sign out not confirmed');
        if (current()) showToast('✅ បានចាកចេញពីប្រព័ន្ធ!');
    } catch (e) {
        dropSignedOutUser(owner.auth, owner.user);
        if (current()) showToast(durable
            ? '⚠️ វគ្គក្នុងឧបករណ៍ត្រូវបានបិទ ប៉ុន្តែមិនអាចបញ្ជាក់ការចាកចេញពី Firebase — សូមចូលម្ដងទៀត។'
            : '⚠️ មិនអាចបញ្ជាក់ការចាកចេញ ឬរក្សាសោវគ្គក្នុង Storage បានទេ — កុំបិទ ឬ Refresh ទំព័រ ឬបើក tab ថ្មី រហូតដល់ការចាកចេញបានបញ្ជាក់។');
    } finally {
        if (keygenLogoutOwner === owner) keygenLogoutOwner = null;
    }
}

function navAuthFlow() {
    if (authButtonIsLoggedIn) logoutApp();
    else showLoginModalWithPrefill();
}

function updateAuthButton(isLoggedIn) {
    authButtonIsLoggedIn = !!isLoggedIn;
    const btn = document.getElementById('navAuthBtn');
    if (!btn) return;
    btn.textContent = authButtonIsLoggedIn ? '🚪 ចាកចេញ' : '🔑 ចូល';
    if (authButtonIsLoggedIn) keygenLastActivityAt = keygenIdleStamp();
    refreshKgStatus();
}

let signingPrivateKeyJwk = null;
const SIGNING_KEY_IDLE_MS = 15 * 60 * 1000;
let signingKeyLastUseAt = 0;

function noteSigningKeyActivity() {
    if (!signingPrivateKeyJwk || expireIdleSigningKey()) return;
    signingKeyLastUseAt = keygenIdleStamp();
}

function expireIdleSigningKey() {
    if (!signingPrivateKeyJwk || isGeneratingKey) return false;
    if (keygenIdleElapsed(signingKeyLastUseAt) < SIGNING_KEY_IDLE_MS) return false;
    invalidateSensitiveSession();
    signingPrivateKeyJwk = null;
    signingKeySessionKey = null;
    signingKeyLastUseAt = 0;
    dropSecureKeyStore();
    updateSigningKeyBadge();
    requestSessionSigningKeyRestoreIfEligible();
    showToast(isPinFlowPending()
        ? '🔒 Signing Key ត្រូវបានដកចេញពីសតិ ក្រោយមិនប្រើ ១៥ នាទី — វាយ PIN ដើម្បីស្ដារវិញ'
        : '🔒 Signing Key ត្រូវបានដកចេញពីសតិ ក្រោយមិនប្រើ ១៥ នាទី — សូម Load ម្តងទៀត');
    return true;
}

function updateSigningKeyBadge() {
    const form = document.getElementById('signingKeyForm');
    if (form) form.classList.toggle('hidden', !!signingPrivateKeyJwk);
    const help = document.getElementById('signingKeyHelp');
    if (help) help.classList.toggle('hidden', !!signingPrivateKeyJwk);
    refreshKgStatus();
    renderKeyListQuiet();
    const badge = document.getElementById('signingKeyStatusBadge');
    if (!badge) return;
    if (signingPrivateKeyJwk) {
        badge.textContent = 'Loaded ✓';
        badge.style.background = 'var(--success-light)';
        badge.style.color = '#067a55';
    } else {
        badge.textContent = 'មិនទាន់ Load';
        badge.style.background = 'var(--danger-light)';
        badge.style.color = '#a3123a';
    }
}

async function validateSigningKeyAgainstShippedPublicKey(jwk) {
    if (!jwk || !jwk.d || jwk.kty !== 'EC' || jwk.crv !== 'P-256') throw new Error('invalid key shape');
    const { keyString } = await window.ZoeLicense.signNewKey(jwk, { appCode: LICENSE_APP_CODE, days: 1 });
    const verifyResult = await window.ZoeLicense.verifyKeyString(keyString, LICENSE_APP_CODE);
    if (!verifyResult.valid) throw new Error('private key does not pair with the shipped public key');
}

const SIGNING_KEY_JWK_FIELDS = ['kty', 'crv', 'd', 'x', 'y'];
const SIGNING_KEY_TEXT_ERRORS = {
    'not-json': 'Private Key មិនត្រឹមត្រូវទេ! រកមិនឃើញ JSON JWK — សូមចម្លងម្តងទៀតពី Password Manager ឬប៊ូតុង «📋 ចម្លង Private Key»។',
    'public-key': 'នេះជា Public Key (គ្មានវាល "d") — សូមបិទភ្ជាប់ Private Key វិញ។',
    shape: 'Private Key មិនត្រឹមត្រូវទេ! សូមពិនិត្យ JSON JWK (ECDSA P-256) ម្តងទៀត។'
};

function normalizeSigningKeyText(raw) {
    let text = String(raw || '')
        .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')
        .replace(/[\u00A0\u2007\u202F]/g, ' ')
        .replace(/[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/g, '"')
        .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
        .replace(/[\r\n\t]+/g, '')
        .trim();
    if (text.indexOf('"') === -1) text = text.replace(/'/g, '"');
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) return { error: 'not-json' };
    let obj = null;
    try { obj = JSON.parse(text.slice(start, end + 1)); } catch (e) { return { error: 'not-json' }; }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { error: 'not-json' };
    if (!obj.d && obj.x && obj.y) return { error: 'public-key' };
    const jwk = {};
    SIGNING_KEY_JWK_FIELDS.forEach((k) => { if (typeof obj[k] === 'string') jwk[k] = obj[k].replace(/\s+/g, ''); });
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.d || !jwk.x || !jwk.y) return { error: 'shape' };
    return { jwk: jwk };
}

async function loadSigningKey(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    const input = document.getElementById('privateKeyInput');
    const raw = input ? input.value.trim() : '';
    if (!raw) { alert('សូមបិទភ្ជាប់ Private Key JWK សិន!'); return; }
    const operation = captureSensitiveSession(true);
    if (!operation) { alert('សូមចូលប្រព័ន្ធជាមុនសិន!'); return; }
    try {
        const parsed = normalizeSigningKeyText(raw);
        if (parsed.error) { alert(SIGNING_KEY_TEXT_ERRORS[parsed.error]); return; }
        const jwk = parsed.jwk;
        await validateSigningKeyAgainstShippedPublicKey(jwk);
        if (!isSensitiveSessionCurrent(operation, true)) return;
        signingPrivateKeyJwk = jwk;
        signingKeyLastUseAt = keygenIdleStamp();
        startSecureKeyReads();
        if (input) input.value = '';
        updateSigningKeyBadge();
        showToast('✅ Signing Key ត្រូវបាន Load ដោយជោគជ័យ!');

        const rememberCb = document.getElementById('rememberSigningKeyCheckbox');
        if (rememberCb && rememberCb.checked) {
            if (signingKeySessionKey) {
                await persistSigningKeyForSession();
            } else {
                requestPinBeforeConfig(persistSigningKeyForSession, 'បញ្ចូល PIN ដើម្បីចងចាំ Signing Key នេះសម្រាប់ Session នេះ');
            }
        }
    } catch (e) {
        if (!isSensitiveSessionCurrent(operation, true)) return;
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'loadSigningKey' });
        alert(e && e.message === 'private key does not pair with the shipped public key'
            ? 'Private Key នេះមិនផ្គូផ្គងនឹង Public Key ដែលមានក្នុង license-verify.js ទេ! Key ដែលចេញដោយវានឹងផ្ទៀងផ្ទាត់មិនកើតនៅគ្រប់ App។ បើជា Keypair ថ្មីដែលទើបបង្កើត ៖ ដាក់ Public Key ថ្មីក្នុង license-verify.js របស់ App ទាំងអស់ ហើយ Deploy សិន ទើប Load បាន។ បើមិនមែន ៖ សូមប្រើ Private Key ដែលត្រូវគ្នា។'
            : 'Private Key មិនត្រឹមត្រូវទេ! សូមពិនិត្យ JSON JWK (ECDSA P-256) ម្តងទៀត។');
    }
}

function clearSigningKey(silent) {
    invalidateSensitiveSession();
    signingPrivateKeyJwk = null;
    signingKeySessionKey = null;
    signingKeyLastUseAt = 0;
    dropSecureKeyStore();
    const input = document.getElementById('privateKeyInput');
    if (input) input.value = '';
    safeStoreRemove(appSessionStore, SIGNING_KEY_SESSION_STORAGE_KEY);
    const rememberCb = document.getElementById('rememberSigningKeyCheckbox');
    if (rememberCb) rememberCb.checked = false;
    isGeneratingKey = false;
    generateKeyOwner = null;
    const genBtn = document.getElementById('genGenerateBtn');
    if (genBtn) { genBtn.disabled = false; genBtn.textContent = '🔐 Generate Key'; }
    updateSigningKeyBadge();
    if (!silent) showToast('✅ បានសម្អាត Signing Key ចេញពីសតិ');
}

let keypairPrivateCopied = false;

function hasUncopiedKeypair() {
    if (keypairPrivateCopied) return false;
    const modal = document.getElementById('keypairModal');
    if (!modal || !modal.classList.contains('active')) return false;
    const out = document.getElementById('newPrivateKeyOutput');
    return !!(out && out.value);
}

function dismissKeypairModal() {
    if (hasUncopiedKeypair() && !confirm('អ្នកមិនទាន់ចម្លង Private Key ទុកនៅឡើយទេ! បើបិទប្រអប់នេះ វានឹងបាត់បង់ជារៀងរហូត ហើយអ្នកត្រូវបង្កើត Keypair ថ្មីម្តងទៀត។ បិទមែនទេ?')) return;
    closeModal('keypairModal');
}

async function generateNewKeypair() {
    const operation = captureSensitiveSession(true);
    if (!operation) { alert('សូមចូលប្រព័ន្ធជាមុនសិន!'); return; }
    if (!confirm('ការបង្កើត Keypair ថ្មីនឹងធ្វើឲ្យ Key ចាស់ៗប្រើលែងកើត លុះត្រាតែអ្នកយក Public Key ថ្មីទៅដាក់ជំនួសក្នុង license-verify.js របស់គ្រប់ App ។ បន្តទេ?')) return;
    try {
        const { publicKeyJwk, privateKeyJwk } = await window.ZoeLicense.generateKeyPair();
        if (!isSensitiveSessionCurrent(operation, true)) return;
        keypairPrivateCopied = false;
        document.getElementById('newPrivateKeyOutput').value = JSON.stringify(privateKeyJwk);
        document.getElementById('newPublicKeyOutput').value = JSON.stringify(publicKeyJwk);
        openModalHelper('keypairModal');
    } catch (e) {
        if (!isSensitiveSessionCurrent(operation, true)) return;
        alert('មិនអាចបង្កើត Keypair បានទេ!');
    }
}

async function copySensitiveText(text, isValueCurrent, onCopied) {
    if (!text) return;
    const operation = captureSensitiveSession(true);
    if (!operation) return;
    const isCurrent = () => isSensitiveSessionCurrent(operation, true) && isValueCurrent();
    let copied = false;
    try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(text);
            copied = true;
        }
    } catch (e) {}
    if (!isCurrent()) return;
    if (!copied) {
        let textarea = null;
        try {
            textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', 'true');
            textarea.style.position = 'fixed';
            textarea.style.left = '-9999px';
            document.body.appendChild(textarea);
            textarea.select();
            copied = document.execCommand('copy') === true;
        } catch (e) {}
        finally {
            if (textarea) { textarea.value = ''; textarea.remove(); }
        }
    }
    if (!isCurrent()) return;
    if (copied) onCopied();
    else showToast('⚠️ មិនអាចចម្លងដោយស្វ័យប្រវត្តិបានទេ។ សូមចម្លងអត្ថបទដោយដៃ។');
}

function copyTextarea(id) {
    const el = document.getElementById(id);
    if (!el) return;
    const text = el.value;
    return copySensitiveText(text, () => document.getElementById(id) === el && el.value === text, () => {
        if (id === 'newPrivateKeyOutput') keypairPrivateCopied = true;
        showToast('✅ បានចម្លង!');
    });
}

let lastGeneratedKey = '';

function clearGeneratedKeyResult() {
    lastGeneratedKey = '';
    const genResultKey = document.getElementById('genResultKey');
    if (genResultKey) genResultKey.textContent = '';
    const genResultBox = document.getElementById('genResultBox');
    if (genResultBox) genResultBox.classList.add('hidden');
}

let isGeneratingKey = false;
let generateKeyOwner = null;

async function generateLicenseKey() {
    if (isGeneratingKey) return;
    const operation = captureSensitiveSession(true);
    const privateKeyJwk = signingPrivateKeyJwk;
    if (!privateKeyJwk) { alert('សូម Load Signing Key សិន (មើលប្រអប់ខាងលើ)!'); return; }
    if (!db || !operation) { alert('សូមចូលប្រព័ន្ធ និងភ្ជាប់ Firebase សិន!'); return; }
    const operationDb = db;
    const generateIsCurrent = () => adminOperationIsCurrent(operation) && db === operationDb && signingPrivateKeyJwk === privateKeyJwk;
    let clock = null;
    const generateWrite = (run) => () => (generateIsCurrent() && keygenClockIsCurrent(clock) ? run() : Promise.reject(Object.assign(new Error('Generate key session or clock changed'), { noRetry: true, code: 'clock-unverified' })));

    const appSelect = LICENSE_APP_CODE;
    const days = parseFloat(document.getElementById('genDaysInput').value) || 0;
    const devicesInput = document.getElementById('genDevicesInput');
    const maxDevices = seatLimitOf(devicesInput ? devicesInput.value : 1);
    const note = document.getElementById('genNoteInput').value.trim();

    if (days <= 0) { alert('សុពលភាពត្រូវធំជាង 0 ថ្ងៃ!'); return; }

    const genBtn = document.getElementById('genGenerateBtn');
    const owner = {};
    generateKeyOwner = owner;
    isGeneratingKey = true;
    if (genBtn) { genBtn.disabled = true; genBtn.textContent = 'កំពុងផ្ទៀងផ្ទាត់ម៉ោង Server...'; }

    const myGeneration = keyListSessionGeneration;
    try {
        const timeSynced = await waitForServerTimeSync(15000);
        if (!generateIsCurrent()) return;
        clock = captureKeygenClock();
        if (!timeSynced || !clock) {
            alert('មិនអាចផ្ទៀងផ្ទាត់ម៉ោង Server បានទេ! សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត ហើយសាកល្បងម្តងទៀត (ដើម្បីកុំឲ្យថ្ងៃចេញ/ផុតកំណត់របស់ Key ខុសពីម៉ោងម៉ាស៊ីនរបស់អ្នក)។');
            return;
        }
        if (genBtn) genBtn.textContent = 'កំពុងបង្កើត...';

        const { keyString, payload } = await window.ZoeLicense.signNewKey(privateKeyJwk, { appCode: appSelect, days: days, issuedAt: clock.now });
        if (!generateIsCurrent()) return;
        if (!keygenClockIsCurrent(clock)) throw Object.assign(new Error('Generate key clock changed'), { code: 'clock-unverified' });

        const targetPaths = [appSelect];
        const publicRecord = {
            expiresAt: payload.exp * 1000,
            revoked: false,
            maxDevices: maxDevices,
            seatProtocol: 2
        };
        const metaRecord = {
            issuedAt: payload.iat * 1000,
            scope: appSelect,
            note: note || '',
            createdBy: operation.user.email || operation.user.uid,
            secureIssued: true
        };

        let generateAlreadyTimedOut = false;
        const myGenerate = generateLicenseKey.generation = (generateLicenseKey.generation || 0) + 1;
        const writePromise = Promise.allSettled(targetPaths.map((p) => retryAsync(generateWrite(() => fb.update(fb.ref(operationDb), {
            [`license_keys/${p}/${payload.id}`]: publicRecord,
            [`license_keys_meta/${p}/${payload.id}`]: metaRecord
        })), 3, 1000)));
        writePromise.then(async (bgResults) => {
            if (!generateAlreadyTimedOut) return;
            if (myGeneration !== keyListSessionGeneration || !generateIsCurrent()) return;
            const bgSucceededPaths = targetPaths.filter((p, i) => bgResults[i].status !== 'rejected');
            if (bgSucceededPaths.length > 0) {
                const landed = `⏱️ Key ${payload.id} ដែលអស់ពេលមុន ត្រូវបានបង្កើតជោគជ័យទីបំផុតសម្រាប់: ${bgSucceededPaths.join(', ')} — `;
                if (myGenerate === generateLicenseKey.generation) {
                    await publishSecureGeneratedKey({ database: operationDb, current: () => generateIsCurrent() && myGenerate === generateLicenseKey.generation }, payload.id, keyString);
                    if (!generateIsCurrent()) return;
                    showToast(landed + 'Key បង្ហាញក្នុងប្រអប់លទ្ធផលហើយ សូមចម្លងវាប្រគល់អតិថិជន (កុំបង្កើត Key ត្រួតគ្នា)!');
                } else {
                    showToast(landed + 'សូមកុំបង្កើត Key ត្រួតគ្នា, ពិនិត្យ Key List ជាមុនសិន!');
                }
                refreshKeyList();
            }
        }).catch(() => {
            if (generateIsCurrent()) showToast('⚠️ សូមចុច Refresh ហើយបន្តរៀបចំ Key សុវត្ថិភាពពីតារាង។');
        });

        let results;
        try {
            results = await withTimeout(writePromise, 25000, 'Generate key timed out');
        } catch (timeoutErr) {
            if (timeoutErr && timeoutErr.message === 'Generate key timed out') generateAlreadyTimedOut = true;
            throw timeoutErr;
        }
        if (!generateIsCurrent()) return;
        const failedPaths = targetPaths.filter((p, i) => results[i].status === 'rejected');
        const succeededPaths = targetPaths.filter((p) => !failedPaths.includes(p));

        if (succeededPaths.length === 0) {
            throw (results.find((r) => r.status === 'rejected') || {}).reason || new Error('Generate key failed');
        }

        let appPathsTagFailed = false;
        if (failedPaths.length > 0) {
            const tagResults = await Promise.allSettled(succeededPaths.map((p) => retryAsync(generateWrite(() => fb.update(fb.ref(operationDb, `license_keys_meta/${p}/${payload.id}`), { appPaths: succeededPaths })), 3, 1000)));
            if (!generateIsCurrent()) return;
            appPathsTagFailed = tagResults.some((r) => r.status === 'rejected');
            if (appPathsTagFailed) {
                const tagErr = (tagResults.find((r) => r.status === 'rejected') || {}).reason || new Error('appPaths tagging failed');
                console.error('Failed to tag appPaths after partial key generation', tagErr);
                if (window.ZoeErrors) ZoeErrors.capture(tagErr, { context: 'generateLicenseKey appPaths tagging failed after retries', keyId: payload.id, succeededPaths, failedPaths });
            }
        }

        if (!generateIsCurrent()) return;
        await publishSecureGeneratedKey({ database: operationDb, current: () => generateIsCurrent() && myGenerate === generateLicenseKey.generation }, payload.id, keyString);
        if (!generateIsCurrent()) return;
        document.getElementById('genNoteInput').value = '';

        if (failedPaths.length === 0) {
            showToast('✅ បានបង្កើត Key សុវត្ថិភាព។ សូមបន្តអនុម័តឧបករណ៍ក្នុងប្រអប់ណែនាំ។');
        } else {
            const extraWarning = appPathsTagFailed
                ? '\n\n⚠️ បន្ថែមទៀត Key List នៅក្នុង App នេះប្រហែលជាមិនបង្ហាញត្រឹមត្រូវថា Key នេះ Active នៅ App ណាខ្លះទេ — សូមពិនិត្យផ្ទាល់នៅ Firebase Console (path license_keys) មុននឹង Revoke ឬបន្ថែមសុពលភាព Key នេះ។'
                : '';
            alert(`⚠️ ជោគជ័យមិនពេញលេញ! Key នេះកត់ត្រាទុកសម្រាប់តែ App: ${succeededPaths.join(', ')}\nបរាជ័យសម្រាប់: ${failedPaths.join(', ')} — Key នេះនឹងមិនអាចប្រើប្រាស់នៅ App ដែលបរាជ័យទេ លុះត្រាតែបង្កើត Key ថ្មីដាច់ដោយឡែកសម្រាប់ App នោះ។${extraWarning}`);
        }
        refreshKeyList();
    } catch (e) {
        if (!generateIsCurrent()) return;
        if (e && e.code === 'clock-unverified') {
            alert('មិនអាចផ្ទៀងផ្ទាត់ម៉ោង Server បានទេ! សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត ហើយសាកល្បងម្តងទៀត។');
            return;
        }
        console.error(e);
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'generateLicenseKey' });
        alert(e && e.message === 'Generate key timed out'
            ? '⏳ ការបង្កើត Key មិនទាន់បញ្ជាក់ទេ (អ៊ីនធឺណិតយឺត ឬដាច់)។ Key អាចនឹងចុះដោយស្វ័យប្រវត្តិពេលភ្ជាប់វិញ — សូមចុច 🔄 Refresh មើល Key List មុនបង្កើតម្តងទៀត (កុំបង្កើត Key ត្រួតគ្នា)។'
            : 'មិនទាន់បញ្ជាក់ការបង្កើត Key សុវត្ថិភាព។ សូម Refresh មើលតារាងមុនបង្កើតម្ដងទៀត។ បើគ្មាន Key សូមពិនិត្យ Firebase Rules សម្រាប់ Key សុវត្ថិភាព និងសិទ្ធិគណនី។');
    } finally {
        if (generateKeyOwner === owner) {
            generateKeyOwner = null;
            isGeneratingKey = false;
            if (genBtn) { genBtn.disabled = false; genBtn.textContent = '🔐 Generate Key'; }
        }
    }
}

function copyGeneratedKey() {
    const text = lastGeneratedKey;
    return copySensitiveText(text, () => lastGeneratedKey === text, () => showToast('✅ បានចម្លង Key!'));
}

const SETUP_LINK_URL_KEY = 'zoekeygen_setup_url_ZOE';
let lastGeneratedSetupLink = '';
let lookupSetupGeneration = 0;

function restoreSetupLinkBaseUrl() {
    const urlInput = document.getElementById('setupLinkUrlInput');
    if (urlInput) urlInput.value = safeStoreGet(appLocalStore, SETUP_LINK_URL_KEY) || '';
}

function lookupSetupMetadata(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('bad lookup');
    if ('headerValue' in value || 'code' in value || 'setupCode' in value) throw new Error('plaintext lookup');
    if (typeof value.url !== 'string' || value.url.length > 4096 || !value.url.includes('{barcode}')) throw new Error('bad lookup URL');
    const url = value.url.trim();
    const destination = new URL(url);
    if (destination.protocol !== 'https:' || destination.username || destination.password) throw new Error('bad lookup URL');
    if (Array.from(destination.searchParams.keys()).some((name) => lookupSetupSecretName(name))) throw new Error('secret in lookup URL');
    if (typeof value.enabled !== 'boolean' || typeof value.fastMode !== 'boolean') throw new Error('bad lookup flags');
    const headerName = typeof value.headerName === 'string' ? value.headerName.trim() : '';
    if (headerName.length > 128 || (headerName && !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(headerName))) throw new Error('bad lookup header');
    const fields = {};
    for (const name of ['phoneField', 'codField', 'dodField']) {
        const field = value[name];
        if (typeof field !== 'string' || !field.trim() || field.length > 128) throw new Error('bad lookup field');
        fields[name] = field.trim();
    }
    const metadata = { url, enabled: value.enabled, fastMode: value.fastMode, headerName, phoneField: fields['phoneField'], codField: fields['codField'], dodField: fields['dodField'] };
    if ('secretParam' in value) {
        if (value.secretParam !== 'key' || headerName || !/(^|\.)script\.google(usercontent)?\.com$/i.test(destination.hostname)) throw new Error('bad lookup secret');
        metadata.secretParam = 'key';
    }
    if ('shop' in value) {
        if (typeof value.shop !== 'string' || value.shop.length > 512) throw new Error('bad lookup shop');
        const target = new URL(value.shop);
        if (target.protocol !== 'https:' || target.username || target.password || target.search || target.pathname !== '/' ||
            !/^#[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target.hash)) throw new Error('bad lookup shop');
        metadata.shop = target.origin + target.hash;
    }
    return metadata;
}

function lookupSetupAad(value) {
    return new TextEncoder().encode('zoe-setup-lookup-v2\n' + JSON.stringify(lookupSetupMetadata(value)));
}

function lookupSetupSecretName(name) {
    const text = String(name);
    if (/token|secret|password|passwd|passphrase|passcode|credential|signature|apikey|accesskey|privatekey|bearer|authorization/.test(text.toLowerCase())) return true;
    const words = text.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/);
    return words.some((word) => /^(?:key|pin|pass|pwd|otp|sig|auth|jwt|hmac|session|cookie)$/.test(word));
}

function lookupSetupScrubUrl(url) {
    const text = typeof url === 'string' ? url : '';
    const hashAt = text.indexOf('#');
    const head = hashAt === -1 ? text : text.slice(0, hashAt);
    const queryAt = head.indexOf('?');
    if (queryAt === -1) return text;
    const decode = (part) => { try { return decodeURIComponent(part.replace(/\+/g, ' ')); } catch (e) { return part; } };
    const kept = head.slice(queryAt + 1).split('&').filter((pair) => !lookupSetupSecretName(decode(pair.split('=')[0])));
    return head.slice(0, queryAt) + (kept.length ? '?' + kept.join('&') : '') + (hashAt === -1 ? '' : text.slice(hashAt));
}

function lookupSetupSplitKey(url) {
    const hashAt = url.indexOf('#');
    const head = hashAt === -1 ? url : url.slice(0, hashAt);
    const queryAt = head.indexOf('?');
    if (queryAt === -1) return { url, key: null };
    let key = null;
    const decode = (text) => { try { return decodeURIComponent(text.replace(/\+/g, ' ')); } catch (e) { return text; } };
    const kept = head.slice(queryAt + 1).split('&').filter((pair) => {
        const name = pair.split('=')[0];
        if (decode(name) !== 'key') return true;
        if (key === null) key = decode(pair.slice(name.length + 1));
        return false;
    });
    return { url: head.slice(0, queryAt) + (kept.length ? '?' + kept.join('&') : '') + (hashAt === -1 ? '' : url.slice(hashAt)), key };
}

function lookupSetupCode() {
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    let code = '';
    for (let i = 0; i < 16; i++) code += alphabet[bytes[i] & 31];
    return code.replace(/(.{4})(?=.)/g, '$1-');
}

function lookupSetupCodeText(code) {
    const text = String(code === null || code === undefined ? '' : code)
        .replace(/[\u17E0-\u17E9]/g, (digit) => String(digit.charCodeAt(0) - 0x17E0))
        .toUpperCase().replace(/[\s\u00AD\u200B-\u200D\u2060\u2010-\u2015\u2212-]+/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    return /^[0-9A-HJKMNP-TV-Z]{16}$/.test(text) ? text : '';
}

async function encryptSetupLookup(metadata, secret, code) {
    code = lookupSetupCodeText(code);
    if (!code || typeof secret !== 'string' || secret.length > 4096) throw new Error('bad lookup secret');
    const plaintext = new TextEncoder().encode(secret);
    if (plaintext.length > 4096) throw new Error('bad lookup secret');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 300000 }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: lookupSetupAad(metadata) }, key, plaintext);
    const base64 = (bytes) => btoa(String.fromCharCode(...bytes));
    return { v: 2, salt: base64(salt), iv: base64(iv), ct: base64(new Uint8Array(cipher)), iter: 300000 };
}

function lookupSetupBaseUrl(value) {
    const base = new URL(value);
    if (base.protocol !== 'https:' || base.username || base.password) throw new Error('bad base');
    base.search = '';
    base.hash = '';
    return base;
}

function generateSetupLink() {
    lookupSetupGeneration++;
    lastGeneratedSetupLink = '';
    const codeOutput = document.getElementById('setupLookupCodeOutput');
    if (codeOutput) codeOutput.textContent = '';
    const resultBox = document.getElementById('setupLinkResultBox');
    if (resultBox) resultBox.classList.add('hidden');
    const resultText = document.getElementById('setupLinkResultText');
    if (resultText) resultText.textContent = '';
    const qrContainer = document.getElementById('setupLinkQrContainer');
    if (qrContainer) qrContainer.innerHTML = '';
    const qrSave = document.getElementById('setupLinkQrSaveBtn');
    if (qrSave) qrSave.classList.add('hidden');
    const lookupChoice = document.getElementById('setupLookupIncludeCheckbox');
    if (lookupChoice && lookupChoice.checked) return generateLookupSetupLink();
    const urlInput = document.getElementById('setupLinkUrlInput');
    const cfgInput = document.getElementById('setupLinkConfigInput');
    if (!urlInput || !cfgInput) return;

    let base;
    try { base = lookupSetupBaseUrl(urlInput.value.trim()); }
    catch (e) { alert('សូមបញ្ចូល Base URL ត្រឹមត្រូវ (ចាប់ផ្តើមដោយ https://)!'); return; }

    let candidate;
    try { candidate = JSON.parse(cfgInput.value); } catch (e) {}
    let normalized;
    if (candidate && (candidate.supabaseUrl || candidate.supabaseKey)) {
        const problem = sbAdminConfigProblem(candidate.supabaseUrl, candidate.supabaseKey);
        if (problem) { alert(problem); return; }
        const config = { supabaseUrl: candidate.supabaseUrl.trim().replace(/\/+$/, ''), supabaseKey: candidate.supabaseKey.trim() };
        if (typeof candidate.loginDomain === 'string') config.loginDomain = candidate.loginDomain;
        if (typeof candidate.invite === 'string') config.invite = candidate.invite;
        normalized = { config, extras: [] };
    } else normalized = readNormalizedFirebaseConfig(cfgInput);
    if (!normalized) return;
    const parsed = normalized.config;
    if (normalized.extras.length) showToast('ℹ️ រំលងវាលដែលមិនមែនរបស់ Firebase៖ ' + normalized.extras.join(', '));

    safeStoreSet(appLocalStore, SETUP_LINK_URL_KEY, base.href);

    let b64;
    try {
        b64 = btoa(unescape(encodeURIComponent(JSON.stringify(parsed))));
    } catch (e) {
        alert('មិនអាចបង្កើត Link បានទេ! សូមពិនិត្យ Config JSON');
        return;
    }

    base.hash = 'setup=' + encodeURIComponent(b64);
    lastGeneratedSetupLink = base.href;
    if (resultText) resultText.textContent = lastGeneratedSetupLink;
    if (resultBox) resultBox.classList.remove('hidden');

    try {
        const drawn = renderQrInto(qrContainer, lastGeneratedSetupLink);
        if (qrSave) qrSave.classList[drawn ? 'remove' : 'add']('hidden');
    } catch (e) {
        if (qrContainer) qrContainer.innerHTML = '';
        if (qrSave) qrSave.classList.add('hidden');
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'generateSetupLink QR render' });
    }
}

async function generateLookupSetupLink() {
    const session = captureSensitiveSession(true);
    if (!session) return;
    const generation = ++lookupSetupGeneration;
    let targetSession = null;
    const current = () => generation === lookupSetupGeneration && isSensitiveSessionCurrent(session, true)
        && (!targetSession || sbAdminIsCurrent(targetSession));
    const element = (id) => document.getElementById(id);
    const value = (id) => element(id) ? element(id).value.trim() : '';
    const checked = (id) => !!(element(id) && element(id).checked);
    let secret = value('setupLookupSecretInput');
    let code = '';
    let appsScriptKeyMissing = false;
    let appsScriptKeyWithHeader = false;
    const rawLookupUrl = value('setupLookupUrlInput');
    lastGeneratedSetupLink = '';
    if (element('setupLookupSecretInput')) element('setupLookupSecretInput').value = '';
    if (element('setupLookupCodeOutput')) element('setupLookupCodeOutput').textContent = '';
    if (element('setupLinkResultText')) element('setupLinkResultText').textContent = '';
    if (element('setupLinkQrContainer')) element('setupLinkQrContainer').innerHTML = '';
    if (element('setupLinkResultBox')) element('setupLinkResultBox').classList.add('hidden');
    try {
        const base = lookupSetupBaseUrl(value('setupLinkUrlInput'));
        const payload = {};
        const raw = value('setupLinkConfigInput');
        if (raw) {
            let parsed;
            try { parsed = JSON.parse(raw); } catch (e) {}
            if (parsed && parsed.supabaseUrl && parsed.supabaseKey) {
                const problem = sbAdminConfigProblem(parsed.supabaseUrl, parsed.supabaseKey);
                if (problem) throw new Error('bad backend');
                payload.supabaseUrl = parsed.supabaseUrl.trim().replace(/\/+$/, '');
                payload.supabaseKey = parsed.supabaseKey.trim();
                if (typeof parsed.loginDomain === 'string') payload.loginDomain = parsed.loginDomain;
                if (typeof parsed.invite === 'string') payload.invite = parsed.invite;
            } else {
                const normalized = normalizeFirebaseConfig(raw);
                Object.assign(payload, normalized.config);
            }
        }
        const typedLookupUrl = rawLookupUrl.startsWith('/') && !rawLookupUrl.startsWith('//') ? base.origin + rawLookupUrl : rawLookupUrl;
        const split = lookupSetupSplitKey(typedLookupUrl);
        const lookupFields = { url: split.url, enabled: checked('setupLookupEnabledCheckbox'), fastMode: checked('setupLookupFastCheckbox'), headerName: value('setupLookupHeaderInput'), phoneField: value('setupLookupPhoneInput') || 'phone', codField: value('setupLookupCodInput') || 'cod', dodField: value('setupLookupDodInput') || 'dod' };
        if (split.key !== null) {
            const appsScriptHost = /(^|\.)script\.google(usercontent)?\.com$/i.test(new URL(split.url).hostname);
            if (!split.key && appsScriptHost) {
                appsScriptKeyMissing = true;
                throw new Error('missing lookup key');
            }
            if (split.key && (secret || lookupFields.headerName) && appsScriptHost) {
                appsScriptKeyWithHeader = true;
                throw new Error('apps script key with header');
            }
            if (!split.key || secret) throw new Error('bad lookup key');
            secret = split.key;
            lookupFields.secretParam = 'key';
        }
        const lookup = lookupSetupMetadata(lookupFields);
        if (!lookup.secretParam && /(^|\.)script\.google(usercontent)?\.com$/i.test(new URL(lookup.url).hostname)) {
            appsScriptKeyMissing = true;
            throw new Error('missing lookup key');
        }
        const tenantId = value('setupLookupTenantSelect');
        if (tenantId) {
            targetSession = sbAdminSession;
            const tenant = sbTenantCache.find((row) => row.id === tenantId);
            if (!sbAdminIsCurrent(targetSession) || !tenant || sbTenantState(tenant) !== 'active' ||
                payload.supabaseUrl !== targetSession.url) throw new Error('bad lookup target');
            lookup.shop = targetSession.url + '#' + tenant.id;
        }
        if (secret && !lookup.headerName && !lookup.secretParam) throw new Error('missing header');
        code = lookupSetupCode();
        lookup.keyEnc = await encryptSetupLookup(lookup, secret, code);
        secret = '';
        if (!current()) return;
        payload.lookup = lookup;
        base.hash = 'setup=' + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(payload)))));
        lastGeneratedSetupLink = base.href;
        if (element('setupLinkResultText')) element('setupLinkResultText').textContent = lastGeneratedSetupLink;
        if (element('setupLookupCodeOutput')) element('setupLookupCodeOutput').textContent = '🔐 ' + code + ' — ប្រាប់អ្នកទទួលដាច់ដោយឡែកពី Link/QR ហើយកត់ទុកឥឡូវនេះ។';
        if (element('setupLinkResultBox')) element('setupLinkResultBox').classList.remove('hidden');
        safeStoreSet(appLocalStore, SETUP_LINK_URL_KEY, base.origin + base.pathname);
        try {
            const drawn = renderQrInto(element('setupLinkQrContainer'), lastGeneratedSetupLink);
            if (element('setupLinkQrSaveBtn')) element('setupLinkQrSaveBtn').classList[drawn ? 'remove' : 'add']('hidden');
        } catch (e) {
            if (element('setupLinkQrContainer')) element('setupLinkQrContainer').innerHTML = '';
            if (element('setupLinkQrSaveBtn')) element('setupLinkQrSaveBtn').classList.add('hidden');
            showToast('⚠️ Link នេះវែងពេក បង្កើត QR មិនបានទេ — សូមចម្លង Link ផ្ញើជំនួស QR (កូដ ១៦ តួ ប្រាប់ដាច់ដោយឡែកដដែល)។');
        }
        if (lookup.secretParam) {
            const urlField = element('setupLookupUrlInput');
            if (urlField && urlField.value.trim() === rawLookupUrl) urlField.value = lookupSetupSplitKey(rawLookupUrl).url;
            showToast('ℹ️ key ក្នុង URL Apps Script ត្រូវបានរុំដោយកូដ ១៦ តួ — មិននៅក្នុង Link/QR ទេ។');
        }
    } catch (e) {
        if (current() && appsScriptKeyWithHeader) alert('មិនអាចបង្កើត Setup Link បានទេ! URL Google Apps Script មាន key រួចហើយ ហើយ Apps Script មិនទទួល Header ទេ ➜ សូមទុកឈ្មោះ Header និងកូនសោ Header សម្ងាត់ឲ្យទទេ រួចចុចបង្កើតម្តងទៀត។ key ក្នុង URL ត្រូវបានរុំដោយកូដ ១៦ តួដោយស្វ័យប្រវត្តិ (មិននៅក្នុង Link/QR ទេ)។');
        else if (current()) alert(appsScriptKeyMissing
            ? 'មិនអាចបង្កើត Setup Link បានទេ! URL Google Apps Script គ្មាន key ទេ — Apps Script មិនទទួល Header ទេ ហើយ Link នេះនឹងធ្វើឲ្យការស្វែងរកពី Sheet របស់ហាងបរាជ័យទាំងអស់។ សូមបិទភ្ជាប់ URL Apps Script ពេញម្តងទៀតដែលមាន &key=… (ក្រោយបង្កើតរួច · logout ឬការចាក់សោ ZoeKeyGen ដក key ចេញពីវាល URL)។'
            : 'មិនអាចបង្កើត Setup Link បានទេ! សូមពិនិត្យ Base URL HTTPS · URL API ដែលមាន {barcode} · Header · Config Firebase/Supabase · ឈ្មោះ query ក្នុង URL API មិនត្រូវមានពាក្យ token · secret · password · passwd · passphrase · passcode · credential · signature · apikey · accesskey · privatekey · bearer · authorization នៅកន្លែងណាក៏ដោយ (ឧ. authtoken · clientSecret) ឬពាក្យខ្លី key · pin · pass · pwd · otp · sig · auth · jwt · hmac · session · cookie ជាផ្នែកដាច់នៃឈ្មោះ (ឧ. api_key · authCode) — ប្រើ Header ជំនួស (key របស់ Apps Script ត្រូវរុំដោយកូដ ១៦ តួ)។');
    } finally {
        secret = '';
        code = '';
    }
}

function makeQrCode(text) {
    if (!text || !window.qrcode) return null;
    const code = qrcode(0, 'M');
    code.addData(text);
    code.make();
    return code;
}

function renderQrInto(container, text) {
    if (!container) return false;
    container.innerHTML = '';
    const code = makeQrCode(text);
    if (!code) return false;
    container.innerHTML = code.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
    return true;
}

const QR_MAX_MODULES = 177;

function downloadQrPng(text, fileName) {
    const code = makeQrCode(text);
    if (!code) return false;
    const modules = Math.min(code.getModuleCount(), QR_MAX_MODULES);
    const cell = 8;
    const quiet = cell * 4;
    const size = modules * cell + quiet * 2;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#000000';
    for (let r = 0; r < modules; r++) {
        for (let c = 0; c < modules; c++) {
            if (code.isDark(r, c)) ctx.fillRect(quiet + c * cell, quiet + r * cell, cell, cell);
        }
    }
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = fileName;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return true;
}

function saveQrImage(text, fileName) {
    if (!text) {
        showToast('⚠️ មិនទាន់មាន Link សម្រាប់ QR ទេ!');
        return false;
    }
    let saved = false;
    try {
        saved = downloadQrPng(text, fileName);
    } catch (e) {
        saved = false;
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'saveQrImage' });
    }
    showToast(saved ? '✅ បានរក្សាទុក QR ជារូបភាព (PNG)' : '❌ រក្សាទុក QR មិនបាន!');
    return saved;
}

function saveSetupLinkQr() {
    return saveQrImage(lastGeneratedSetupLink, 'zoew-setup-link-qr.png');
}

function copySetupLink() {
    const text = lastGeneratedSetupLink;
    return copySensitiveText(text, () => lastGeneratedSetupLink === text, () => showToast('✅ បានចម្លង Link!'));
}

let isSignedInUiActive = false;
let keyListCache = [];
let seatReadFailed = false;
let keyListSessionGeneration = 0;
let keyListRefreshOwner = null;
let keyListBodyReady = false;
let keyListPressed = false;
let keyListRenderHeld = false;
let keyListRenderTimer = null;
const KEY_LIST_RENDER_DELAY_MS = 250;
const APP_LABELS = { ZOE: 'ZoeW', ALL: 'ទាំងអស់' };
const LICENSE_SEAT_SLOT_NAMES = ['d1', 'd2', 'd3', 'd4', 'd5'];
const LICENSE_SEAT_MAX = LICENSE_SEAT_SLOT_NAMES.length;
function seatLimitOf(value) {
    const n = Math.floor(Number(value));
    if (!isFinite(n) || n < 1) return 1;
    return n > LICENSE_SEAT_MAX ? LICENSE_SEAT_MAX : n;
}
function seatMetaText(value, max) {
    if (typeof value !== 'string') return '';
    const text = value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();
    if (!text || text === '-') return '';
    return text.length > max ? text.slice(0, max) : text;
}
function seatMetaOf(meta) {
    if (!meta || typeof meta !== 'object') return null;
    const out = { model: seatMetaText(meta.model, 80), platform: seatMetaText(meta.platform, 40), serial: seatMetaText(meta.serial, 64) };
    return out.model || out.platform || out.serial ? out : null;
}
function seatDeviceLabel(d) {
    const parts = [];
    if (d.meta && d.meta.model) parts.push(d.meta.model);
    if (d.meta && d.meta.platform) parts.push(d.meta.platform);
    parts.push(d.meta && d.meta.serial ? 'Serial ' + d.meta.serial : 'ID ' + d.device.slice(0, 6) + '…');
    parts.push('ចងនៅ ' + (d.at > 0 ? new Date(d.at).toLocaleDateString('km-KH', { timeZone: 'Asia/Phnom_Penh' }) : '-'));
    return d.slot + ' · ' + parts.join(' · ');
}
function seatDevicesOf(node, limit) {
    const out = [];
    if (!node || typeof node !== 'object') return out;
    LICENSE_SEAT_SLOT_NAMES.slice(0, seatLimitOf(limit)).forEach((slot) => {
        const rec = node[slot];
        if (rec && typeof rec === 'object' && typeof rec.device === 'string' && rec.device) {
            out.push({ slot: slot, device: rec.device, at: typeof rec.at === 'number' ? rec.at : 0, meta: seatMetaOf(rec.meta) });
        }
    });
    return out;
}

function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function refreshKeyList(recheck) {
    const tbody = document.getElementById('keyListBody');
    if (!tbody || !db) return;
    const refreshOwner = {};
    keyListRefreshOwner = refreshOwner;
    keyListBodyReady = false;
    if (recheck === true) recheckSecureKeys();
    tbody.innerHTML = '<div class="kg-empty">កំពុងផ្ទុក...</div>';
    const myGeneration = keyListSessionGeneration;
    try {
        const [publicResult, metaResult, seatResult] = await withTimeout(Promise.allSettled([
            fb.get(fb.ref(db, 'license_keys')),
            fb.get(fb.ref(db, 'license_keys_meta')),
            fb.get(fb.ref(db, 'license_seats'))
        ]), 15000, 'Refresh timed out');
        if (myGeneration !== keyListSessionGeneration || keyListRefreshOwner !== refreshOwner) return;
        if (publicResult.status === 'rejected') throw publicResult.reason;
        const publicSnap = publicResult.value;
        const publicData = publicSnap.exists() ? publicSnap.val() : {};
        if (metaResult.status === 'rejected') {
            console.error(metaResult.reason);
            if (window.ZoeErrors) ZoeErrors.capture(metaResult.reason, { context: 'refreshKeyList metaSnap' });
        }
        const metaData = (metaResult.status === 'fulfilled' && metaResult.value.exists()) ? metaResult.value.val() : {};
        seatReadFailed = seatResult.status === 'rejected';
        if (seatReadFailed) console.error(seatResult.reason);
        const seatData = (seatResult.status === 'fulfilled' && seatResult.value.exists()) ? seatResult.value.val() : {};

        const byId = Object.create(null);
        [LICENSE_APP_CODE].forEach((appCode) => {
            const bucket = publicData[appCode] || {};
            Object.keys(bucket).forEach((id) => {
                if (!byId[id]) byId[id] = { id: id, existsIn: [], perApp: {} };
                byId[id].existsIn.push(appCode);
                byId[id].perApp[appCode] = bucket[id] || {};
            });
        });

        const rows = Object.keys(byId).map((id) => {
            const entry = byId[id];
            const metaAppCode = entry.existsIn.find((appCode) => metaData[appCode] && metaData[appCode][id]) || entry.existsIn[0];
            const meta = (metaData[metaAppCode] && metaData[metaAppCode][id]) || {};
            const paths = entry.existsIn.slice().sort();
            const scope = meta.scope || (paths.length > 1 ? 'ALL' : paths[0]);
            const revokedFlags = paths.map((p) => !!entry.perApp[p].revoked);
            const expiryValues = paths.map((p) => entry.perApp[p].expiresAt);
            const revoked = revokedFlags.every((v) => v);
            let expiresAt;
            expiryValues.forEach((v) => {
                if (typeof v !== 'number') return;
                if (expiresAt === undefined || v < expiresAt) expiresAt = v;
            });
            const inconsistent = revokedFlags.some((v) => v !== revokedFlags[0])
                || expiryValues.some((v) => v !== expiryValues[0]);
            let seatNode = null;
            paths.forEach((p) => { if (!seatNode && seatData[p] && seatData[p][id]) seatNode = seatData[p][id]; });
            let maxDevices = 1;
            paths.forEach((p) => {
                const raw = entry.perApp[p] && entry.perApp[p].maxDevices;
                if (typeof raw === 'number' && raw >= 1) maxDevices = seatLimitOf(raw);
            });
            return Object.assign({ id: id }, meta, {
                scope: scope, paths: paths, perApp: entry.perApp,
                inconsistent: inconsistent, revoked: revoked, expiresAt: expiresAt,
                maxDevices: maxDevices, seatDevices: seatDevicesOf(seatNode, maxDevices)
            });
        });

        rows.sort((a, b) => (b.issuedAt || 0) - (a.issuedAt || 0));
        keyListCache = rows;
        startSecureKeyReads();
        renderKeyList();
    } catch (e) {
        if (myGeneration !== keyListSessionGeneration || keyListRefreshOwner !== refreshOwner) return;
        console.error(e);
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'refreshKeyList' });
        tbody.innerHTML = '<div class="kg-empty">មិនអាចផ្ទុកទិន្នន័យបានទេ</div>';
    }
}

const KG_SOON_MS = 7 * 86400000;
const kgOpenItems = { shop: new Set(), key: new Set() };
let keyListFilter = 'all';
let sbTenantFilter = 'all';

function khmerNumber(n) {
    return String(n).replace(/\d/g, (d) => '០១២៣៤៥៦៧៨៩'[Number(d)]);
}

function kgSearchText(id) {
    const el = document.getElementById(id);
    return el && typeof el.value === 'string' ? el.value.trim().toLowerCase() : '';
}

function kgDateText(ms) {
    return new Date(ms).toLocaleDateString('km-KH', { timeZone: 'Asia/Phnom_Penh' });
}

function kgDaysLeftText(ms, now) {
    const days = Math.ceil((ms - now) / 86400000);
    if (days > 0) return 'ផុតក្នុង ' + khmerNumber(days) + ' ថ្ងៃ';
    const ago = Math.floor((now - ms) / 86400000);
    return ago > 0 ? 'ផុតកំណត់ ' + khmerNumber(ago) + ' ថ្ងៃមុន' : 'ផុតកំណត់ថ្ងៃនេះ';
}

function kgSetFilterChips(barId, filter, counts) {
    const bar = document.getElementById(barId);
    if (!bar || typeof bar.querySelectorAll !== 'function') return;
    bar.querySelectorAll('[data-filter]').forEach((chip) => {
        const on = chip.getAttribute('data-filter') === filter;
        chip.classList.toggle('on', on);
        chip.setAttribute('aria-pressed', on ? 'true' : 'false');
        const count = chip.querySelector('span');
        const key = chip.getAttribute('data-filter');
        if (count && Object.prototype.hasOwnProperty.call(counts, key)) count.textContent = khmerNumber(counts[key]);
    });
}

function toggleKgItem(kind, id) {
    const set = kgOpenItems[kind];
    if (!set || !id) return;
    if (set.has(id)) set.delete(id); else set.add(id);
    if (kind === 'shop') renderSbTenantList(); else renderKeyList();
}

const SECURE_KEY_LOCKED_TEXT = 'Load Signing Key ដើម្បីពិនិត្យ';
const SECURE_KEY_WHY = { failed: 'អានមិនបាន', changing: 'រង់ចាំបញ្ជាក់ការកែ', reading: 'កំពុងផ្ទៀង…' };

function isSecureKeyRow(row) {
    return row.paths.some((p) => row.perApp[p] && row.perApp[p].seatProtocol === 2);
}

function keyRowTruth(row, store = secureKeyStoreNow()) {
    if (!isSecureKeyRow(row)) return { secure: false, known: true, staged: false, revoked: !!row.revoked, expiresAt: row.expiresAt };
    const entry = store ? store.keys.get(row.id) : null;
    if (!entry || !entry.state) return { secure: true, known: false, why: !store ? SECURE_KEY_LOCKED_TEXT : (entry && SECURE_KEY_WHY[entry.status]) || SECURE_KEY_WHY.reading };
    return { secure: true, known: true, staged: entry.state.mode !== 'active', revoked: entry.state.revoked, expiresAt: entry.state.licenseExpiresAt };
}

function keyRowCategory(row, now, truth = keyRowTruth(row)) {
    if (!truth.known) return 'unverified';
    if (truth.revoked || (truth.expiresAt && now > truth.expiresAt)) return 'off';
    if (truth.staged) return 'staged';
    if (truth.expiresAt && truth.expiresAt - now <= KG_SOON_MS) return 'soon';
    return 'active';
}

function setKeyFilter(filter) {
    keyListFilter = ['all', 'active', 'soon', 'off', 'unverified'].indexOf(filter) === -1 ? 'all' : filter;
    renderKeyList();
}

function renderKeyListSoon() {
    if (keyListRenderTimer) return;
    keyListRenderTimer = setTimeout(() => {
        keyListRenderTimer = null;
        renderKeyListQuiet();
    }, KEY_LIST_RENDER_DELAY_MS);
}

function renderKeyListQuiet() {
    if (!isSignedInUiActive || !keyListCache.length) return;
    if (keyListPressed) {
        keyListRenderHeld = true;
        return;
    }
    if (!keyListBodyReady) {
        refreshKgStatus();
        return;
    }
    const body = document.getElementById('keyListBody');
    const focusKey = body ? sbListFocusKey(body) : null;
    renderKeyList();
    if (body) sbListRestoreFocus(body, focusKey);
}

function keyListPress(event) {
    const target = event && event.target;
    if (target && typeof target.closest === 'function' && target.closest('#keyListBody, #kgAttentionList')) keyListPressed = true;
}

function keyListRelease() {
    if (!keyListPressed) return;
    keyListPressed = false;
    if (!keyListRenderHeld) return;
    keyListRenderHeld = false;
    renderKeyListSoon();
}

function renderKeyList() {
    const tbody = document.getElementById('keyListBody');
    if (!tbody) return;
    keyListBodyReady = true;
    const now = getServerNow();
    const store = secureKeyStoreNow();
    const truths = new Map(keyListCache.map((row) => [row, keyRowTruth(row, store)]));
    const counts = { all: keyListCache.length, active: 0, soon: 0, off: 0, unverified: 0 };
    keyListCache.forEach((row) => {
        const category = keyRowCategory(row, now, truths.get(row));
        if (category === 'soon') { counts.soon++; counts.active++; } else if (counts[category] !== undefined) counts[category]++;
    });
    kgSetFilterChips('keyFilterBar', keyListFilter, counts);
    refreshKgStatus();
    if (!keyListCache.length) {
        tbody.innerHTML = '<div class="kg-empty">មិនទាន់មាន Key</div>';
        return;
    }
    const query = kgSearchText('keySearchInput');
    const shown = keyListCache.filter((row) => {
        const category = keyRowCategory(row, now, truths.get(row));
        if (keyListFilter === 'active' && category !== 'active' && category !== 'soon') return false;
        if (keyListFilter !== 'all' && keyListFilter !== 'active' && category !== keyListFilter) return false;
        return !query || String(row.id).toLowerCase().indexOf(query) !== -1 || String(row.note || '').toLowerCase().indexOf(query) !== -1;
    });
    if (!shown.length) {
        tbody.innerHTML = '<div class="kg-empty">គ្មាន Key ត្រូវនឹងការស្វែងរក ឬតម្រងនេះ</div>';
        return;
    }
    tbody.innerHTML = shown.map((row) => {
        const truth = truths.get(row);
        const secure = truth.secure;
        const category = keyRowCategory(row, now, truth);
        let statusHtml;
        if (category === 'unverified') statusHtml = '<span class="badge badge-scope">🔐 មិនទាន់ផ្ទៀង · ' + escapeHtml(truth.why) + '</span>';
        else if (category === 'staged') statusHtml = '<span class="badge badge-scope">🔐 ត្រៀម · មិនទាន់សកម្ម</span>';
        else if (truth.revoked) statusHtml = '<span class="badge badge-revoked">Revoked</span>';
        else if (category === 'off') statusHtml = '<span class="badge badge-expired">ផុតកំណត់</span>';
        else if (category === 'soon') statusHtml = '<span class="badge badge-expired">' + escapeHtml(kgDaysLeftText(truth.expiresAt, now)) + '</span>';
        else statusHtml = '<span class="badge badge-active">Active</span>';

        const expStr = !truth.known ? 'ពិនិត្យពី Server សុវត្ថិភាព' : truth.expiresAt ? kgDateText(truth.expiresAt) : '-';

        let seatHtml;
        if (secure) {
            seatHtml = `<button class="btn-mini seat-action-info" data-key-id="${escapeHtml(row.id)}" data-action="secure-inventory">📱 មើលឧបករណ៍ · ID / ម៉ូដែល</button>`;
        } else if (seatReadFailed) {
            seatHtml = `<span class="badge badge-scope" title="${escapeHtml('អាន license_seats មិនបានទេ — សូមប្រាកដថា Firebase Rules ថ្មីត្រូវបាន Publish រួច')}">⚠️ ពិនិត្យមិនបាន</span>`;
        } else if (row.seatDevices.length > 0) {
            const boundText = row.seatDevices.map(seatDeviceLabel).join(' · ');
            seatHtml = `<span class="badge badge-active" title="${escapeHtml(boundText)}">📱 ${row.seatDevices.length}/${escapeHtml(String(row.maxDevices))}</span>`
                + `<div class="seat-device-list">${row.seatDevices.map((d) => `<div class="seat-device-line">${escapeHtml(seatDeviceLabel(d))}</div>`).join('')}</div>`;
        } else {
            seatHtml = `<span class="badge badge-scope">📱 ទំនេរ (0/${escapeHtml(String(row.maxDevices))})</span>`;
        }

        if (!secure && row.inconsistent) {
            const perAppText = row.paths.map((p) => (APP_LABELS[p] || p) + ' = '
                + (row.perApp[p].revoked ? 'Revoked' : 'Active') + ', ផុតកំណត់ '
                + (row.perApp[p].expiresAt ? kgDateText(row.perApp[p].expiresAt) : '-')).join(' · ');
            statusHtml += ` <span class="badge badge-revoked" title="${escapeHtml('ស្ថានភាពមិនដូចគ្នារវាង App (ការធ្វើបច្ចុប្បន្នភាពមុនជោគជ័យមិនពេញលេញ)៖ ' + perAppText)}">⚠️ មិនត្រូវគ្នា</span>`;
        }

        const scopeHtml = `<span class="badge badge-scope">${escapeHtml(APP_LABELS[row.scope] || row.scope)}</span>`;
        const open = kgOpenItems.key.has(row.id);

        return `<div class="kg-item" data-open="${open ? 'true' : 'false'}">
            <div class="kg-item-head">
                <div class="kg-item-main">
                    <div class="kg-item-top"><b>${escapeHtml(row.note || 'គ្មានចំណាំ')}</b> ${statusHtml}</div>
                    <div class="kg-item-meta"><code>${escapeHtml(row.id)}</code> · ${scopeHtml} · ផុត ${escapeHtml(expStr)}</div>
                    <div class="kg-item-seats">${seatHtml}</div>
                </div>
                <button type="button" class="kg-more" data-key-id="${escapeHtml(row.id)}" data-action="key-toggle" aria-expanded="${open ? 'true' : 'false'}" aria-label="គ្រប់គ្រង Key">•••</button>
            </div>
            <div class="kg-item-panel">
                <div class="btn-row">
                    <button class="btn-mini" data-key-id="${escapeHtml(row.id)}" data-action="revoke">${secure ? '⛔ បិទ / បើក' : row.revoked ? '✅ សង្គ្រោះ' : '⛔ Revoke'}</button>
                    <button class="btn-mini" data-key-id="${escapeHtml(row.id)}" data-action="extend">⏳ បន្ថែម</button>
                    <button class="btn-mini" data-key-id="${escapeHtml(row.id)}" data-action="devices">📱 ចំនួនឧបករណ៍</button>
                    <button class="btn-mini" data-key-id="${escapeHtml(row.id)}" data-action="release">🔓 ដោះឧបករណ៍</button>
                    <button class="btn-mini seat-action-info" data-key-id="${escapeHtml(row.id)}" data-action="${secure && row.secureIssued === true ? 'secure-setup' : 'secure-seats'}">${secure && row.secureIssued === true ? '🔐 រៀបចំ / បន្ត Key សុវត្ថិភាព' : '🔐 គ្រប់គ្រងឧបករណ៍សុវត្ថិភាព'}</button>
                </div>
            </div>
        </div>`;
    }).join('');
}

function seatSellerContext() {
    const operation = captureSensitiveSession(true);
    const database = db;
    const privateKey = signingPrivateKeyJwk;
    const current = () => !!operation && adminOperationIsCurrent(operation) && isSensitiveSessionCurrent(operation, true) && db === database && signingPrivateKeyJwk === privateKey;
    return { operation, database, privateKey, current };
}

async function seatSellerRow(context, id) {
    if (!context.current()) throw Object.assign(new Error('seat-session-changed'), { noRetry: true });
    const base = databaseUrlOf(context.database);
    if (!base || !isFirebaseDatabaseHost(base) || !/^[A-Z0-9]{16,40}$/.test(id)) throw new Error('seat-scope');
    const out = await fetchWithTimeout(base + '/license_keys/ZOE/' + id + '.json', { cache: 'no-store' }, 10000, 'Seat read timed out',
        (res) => res.ok ? res.json() : Promise.reject(new Error('seat-read-failed')));
    if (!context.current()) throw Object.assign(new Error('seat-session-changed'), { noRetry: true });
    if (!out.body || typeof out.body !== 'object' || (out.body.seatProtocol !== undefined && out.body.seatProtocol !== 1 && out.body.seatProtocol !== 2)) throw new Error('seat-row-invalid');
    return out.body;
}

async function requireLegacySeat(context, id) {
    const row = await seatSellerRow(context, id);
    if (!context.current() || row.seatProtocol === 2) throw Object.assign(new Error('seat-authority-changed'), { noRetry: true });
    return row;
}

function seatLegacyExpiresAt(value) {
    if (!Number.isFinite(value) || value <= 0) return null;
    const expiresAt = Math.floor(value);
    return Number.isSafeInteger(expiresAt) && expiresAt > 0 ? expiresAt : null;
}

async function seatSellerMark(context, id, state) {
    const markerClock = captureKeygenClock();
    if (!markerClock) throw new Error('seat-clock');
    const latest = await seatSellerRow(context, id);
    const sdk = fb;
    let watching = true;
    let watchError = null;
    let unsubscribe = () => {};
    const current = () => watching && !watchError && context.current() && fb === sdk && signingPrivateKeyJwk === context.privateKey && keygenClockIsCurrent(markerClock);
    if (!current()) throw new Error('seat-session-changed');
    const target = sdk.ref(context.database, 'license_keys/ZOE/' + id);
    let failWatch;
    const failed = new Promise((_, reject) => { failWatch = (error) => { watchError = error; reject(error); }; });
    try {
        const ready = new Promise((resolve) => {
            unsubscribe = sdk.onValue(target, (snapshot) => {
                const value = snapshot.val();
                if (!value || typeof value !== 'object' || Array.isArray(value) || (value.seatProtocol !== undefined && value.seatProtocol !== 1 && value.seatProtocol !== 2)) {
                    failWatch(new Error('seat-row-invalid'));
                    return;
                }
                resolve();
            }, failWatch);
        });
        await withTimeout(Promise.race([ready, failed]), 15000, 'Seat marker read timed out');
        if (!current()) throw new Error('seat-session-changed');
        if (latest.seatProtocol !== 2) {
            const result = await withTimeout(Promise.race([sdk.runTransaction(target, (value) => {
                if (!current() || !value || typeof value !== 'object' || Array.isArray(value)) return;
                if (value.seatProtocol === 2) return;
                if (value.seatProtocol !== undefined && value.seatProtocol !== 1) return;
                if ((value.maxDevices || 1) !== state.maxDevices || value.expiresAt !== latest.expiresAt || seatLegacyExpiresAt(value.expiresAt) !== state.licenseExpiresAt || !!value.revoked !== state.revoked) return;
                return { ...value, seatProtocol: 2 };
            }, { applyLocally: false }), failed]), 15000, 'Seat marker outcome unknown');
            if (!current()) throw new Error('seat-session-changed');
            if (!result || typeof result.committed !== 'boolean' || !result.snapshot || result.snapshot.val()?.seatProtocol !== 2) throw new Error('seat-marker-unverified');
        }
        const verified = await Promise.race([seatSellerRow(context, id), failed]);
        if (!current() || verified.seatProtocol !== 2) throw new Error('seat-marker-unverified');
    } finally {
        watching = false;
        unsubscribe();
    }
}

function seatSellerEncode(bytes) {
    return btoa(Array.from(new Uint8Array(bytes), (byte) => String.fromCharCode(byte)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const SECURE_KEY_READS_MAX = 4;
const SECURE_KEY_LATE_WRITE_MS = 5000;
let secureKeyStore = null;
let secureKeyReadsActive = 0;

function secureKeyStoreNow() {
    return secureKeyStore && secureKeyStore.current() ? secureKeyStore : null;
}

function dropSecureKeyStore() {
    if (secureKeyStore) secureKeyStore.privateKey = null;
    secureKeyStore = null;
}

function openSecureKeyStore() {
    const live = secureKeyStoreNow();
    if (live) return live;
    dropSecureKeyStore();
    const operation = captureSensitiveSession(true);
    if (!operation || !db || !signingPrivateKeyJwk) return null;
    const store = { database: db, privateKey: signingPrivateKeyJwk, keys: new Map(), clockWait: false };
    store.current = () => adminOperationIsCurrent(operation) && db === store.database && !!store.privateKey && signingPrivateKeyJwk === store.privateKey;
    secureKeyStore = store;
    return store;
}

function secureKeyEntry(store, id) {
    if (!store.keys.has(id)) store.keys.set(id, { status: 'waiting', turn: 0, state: null });
    return store.keys.get(id);
}

function recheckSecureKeys() {
    const store = secureKeyStoreNow();
    if (!store) return;
    store.keys.forEach((entry) => { if (entry.status === 'known') entry.status = 'waiting'; });
}

async function startSecureKeyReads() {
    const store = openSecureKeyStore();
    if (!store || store.clockWait) return;
    const rows = keyListCache.filter(isSecureKeyRow);
    if (!rows.length) return;
    rows.forEach((row) => {
        const entry = secureKeyEntry(store, row.id);
        if (entry.status === 'failed') entry.status = 'waiting';
    });
    if (getTrustedServerNow() === null) {
        store.clockWait = true;
        const ready = await waitForServerTimeSync(15000);
        store.clockWait = false;
        if (store !== secureKeyStoreNow()) return;
        if (!ready) {
            store.keys.forEach((entry) => { if (entry.status === 'waiting') { entry.status = 'failed'; entry.state = null; } });
            renderKeyListSoon();
            return;
        }
    }
    pumpSecureKeyReads();
}

function pumpSecureKeyReads() {
    const store = secureKeyStoreNow();
    if (!store || store.clockWait) return;
    if (getTrustedServerNow() === null) {
        startSecureKeyReads();
        return;
    }
    keyListCache.forEach((row) => {
        if (secureKeyReadsActive >= SECURE_KEY_READS_MAX || !isSecureKeyRow(row)) return;
        const entry = secureKeyEntry(store, row.id);
        if (entry.status !== 'waiting') return;
        entry.status = 'reading';
        readSecureKey(store, row.id, entry, entry.turn);
    });
    renderKeyListSoon();
}

async function readSecureKey(store, id, entry, turn) {
    secureKeyReadsActive++;
    const clock = captureKeygenClock();
    try {
        await seatSellerInspect(store, id);
    } catch (e) {
        if (entry.turn === turn && entry.status === 'reading') {
            entry.status = keygenClockIsCurrent(clock) ? 'failed' : 'waiting';
            entry.state = null;
        }
    } finally {
        secureKeyReadsActive--;
        pumpSecureKeyReads();
    }
}

function beginSecureKeyInspect(id) {
    const store = secureKeyStoreNow();
    if (!store) return () => {};
    const entry = secureKeyEntry(store, id);
    const turn = entry.turn;
    const seen = entry.state;
    return (state) => {
        if (store !== secureKeyStoreNow() || entry.turn !== turn || entry.status === 'changing') return;
        if (entry.state && entry.state !== seen && state.revision < entry.state.revision) return;
        const valid = state.revision === 0 ? state.mode === 'staged'
            : typeof state.revoked === 'boolean' && Number.isSafeInteger(state.licenseExpiresAt) && state.licenseExpiresAt > 0;
        entry.status = valid ? 'known' : 'failed';
        entry.state = valid ? { revision: state.revision, mode: state.mode, revoked: state.revoked === true, licenseExpiresAt: state.licenseExpiresAt } : null;
        renderKeyListSoon();
    };
}

function beginSecureKeyChange(id) {
    const store = secureKeyStoreNow();
    if (!store) return () => {};
    const entry = secureKeyEntry(store, id);
    const change = entry.change = {};
    entry.turn++;
    entry.status = 'changing';
    entry.state = null;
    renderKeyListSoon();
    const readAgain = () => {
        if (store !== secureKeyStoreNow() || (entry.change && entry.change !== change)) return;
        entry.change = null;
        entry.turn++;
        entry.status = 'waiting';
        pumpSecureKeyReads();
    };
    return (response, lateUntil) => {
        if (response && response.status < 500) {
            readAgain();
            return;
        }
        const now = getTrustedServerNow();
        setTimeout(readAgain, (now === null ? 60000 : Math.max(0, lateUntil - now)) + SECURE_KEY_LATE_WRITE_MS);
    };
}

async function sendSecureKeyChange(id, lateUntil, send) {
    const settle = beginSecureKeyChange(id);
    let out = null;
    try {
        out = await send();
        return out;
    } finally {
        settle(out && out.res, lateUntil);
    }
}

async function seatSellerCommand(context, id, action, revision, fields = {}) {
    const clock = captureKeygenClock();
    const current = () => context.current() && context.privateKey && signingPrivateKeyJwk === context.privateKey && keygenClockIsCurrent(clock);
    if (!clock || !current()) throw new Error('seat-signing-unavailable');
    const command = { ...fields, domain: 'zoe-license-seat-stage-v1', audience: 'https://zoew.netlify.app', app: 'ZOE', keyId: id, action, revision, expiresAt: Math.floor(clock.now) + 45000 };
    const payload = seatSellerEncode(new TextEncoder().encode(JSON.stringify(command)));
    const key = await crypto.subtle.importKey('jwk', context.privateKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    if (!current()) throw new Error('seat-session-changed');
    const signature = seatSellerEncode(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(payload)));
    if (!current() || getTrustedServerNow() >= command.expiresAt) throw new Error('seat-session-changed');
    const send = () => fetchWithTimeout('https://zoew.netlify.app/.netlify/functions/license-seat-stage', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ payload, signature })
    }, 15000, 'Seat outcome unknown', (res) => res.json());
    const out = await (action === 'inspect' ? send() : sendSecureKeyChange(id, command.expiresAt, send));
    if (!current()) throw new Error('seat-session-changed');
    if (!out.res.ok) throw new Error('seat-outcome-unverified');
    return out.body;
}

async function seatSellerInspect(context, id) {
    const land = beginSecureKeyInspect(id);
    const result = await seatSellerCommand(context, id, 'inspect', 0);
    const state = result && result.state;
    if (!state || !Number.isSafeInteger(state.revision) || state.revision < 0 || !['staged', 'active'].includes(state.mode) || !state.seats || typeof state.seats !== 'object') throw new Error('seat-state-invalid');
    land(state);
    return result;
}

async function secureSeatInventoryRows(state) {
    if (!state || !state.seats || typeof state.seats !== 'object' || Array.isArray(state.seats) ||
        !Number.isInteger(state.maxDevices) || state.maxDevices < 1 || state.maxDevices > 5) throw new Error('seat-state-invalid');
    const slots = ['d1', 'd2', 'd3', 'd4', 'd5'];
    if (Object.keys(state.seats).some(slot => !slots.slice(0, state.maxDevices).includes(slot))) throw new Error('seat-state-invalid');
    const text = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : '';
    const rows = [];
    for (const slot of slots) {
        if (!Object.prototype.hasOwnProperty.call(state.seats, slot)) continue;
        const seat = state.seats[slot];
        if (!seat || typeof seat !== 'object' || Array.isArray(seat)) throw new Error('seat-state-invalid');
        const fingerprint = await window.ZoeSeatClient.fingerprint(seat.publicKey);
        if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw new Error('seat-state-invalid');
        const display = seat.display && typeof seat.display === 'object' && !Array.isArray(seat.display) ? seat.display : {};
        rows.push({ slot, fingerprint, model: text(display.model, 80), platform: text(display.platform, 40) });
    }
    return rows;
}

function renderSecureSeatInventory(rows, state) {
    const list = document.getElementById('secureSeatInventoryList');
    list.replaceChildren();
    const summary = document.createElement('p');
    summary.className = 'secure-seat-count';
    summary.textContent = 'ឧបករណ៍បានចុះឈ្មោះ៖ ' + rows.length + '/' + state.maxDevices + ' · ' + (state.revoked ? 'Key បិទ' : state.mode === 'active' ? 'Server សកម្ម' : 'Server កំពុងត្រៀម');
    list.append(summary);
    if (!rows.length) {
        const empty = document.createElement('p');
        empty.textContent = 'មិនទាន់មានឧបករណ៍បានចុះឈ្មោះ។';
        list.append(empty);
    }
    for (const row of rows) {
        const card = document.createElement('section');
        card.className = 'secure-seat-card';
        const title = document.createElement('h4');
        title.textContent = row.slot + ' · ID ' + row.fingerprint.slice(0, 16).match(/.{4}/g).join('-');
        const model = document.createElement('p');
        model.textContent = 'ម៉ូដែល៖ ' + (row.model || 'មិនទាន់មានព័ត៌មាន');
        const platform = document.createElement('p');
        platform.textContent = 'ប្រព័ន្ធ៖ ' + (row.platform || 'មិនទាន់មានព័ត៌មាន');
        const detail = document.createElement('details');
        const label = document.createElement('summary');
        label.textContent = 'មើលស្នាមសោពេញ';
        const fingerprint = document.createElement('p');
        fingerprint.className = 'secure-seat-fingerprint';
        fingerprint.textContent = row.fingerprint;
        detail.append(label, fingerprint);
        card.append(title, model, platform, detail);
        list.append(card);
    }
}

async function openSecureSeatInventory(id) {
    const modal = document.getElementById('secureSeatInventoryModal');
    if (!modal || (modal.inventoryOwner?.busy && modal.inventoryOwner.id === id)) return;
    const context = seatSellerContext();
    if (!context.current() || !/^[A-Z0-9]{16,40}$/.test(id)) return;
    if (!context.privateKey) { alert('សូមផ្ទុក Signing Key មុនមើលបញ្ជីឧបករណ៍សុវត្ថិភាព។'); return; }
    const owner = { id, busy: true };
    modal.inventoryOwner = owner;
    const current = () => modal.inventoryOwner === owner && context.current();
    document.getElementById('secureSeatInventoryId').textContent = id;
    const status = document.getElementById('secureSeatInventoryStatus');
    const refresh = document.getElementById('secureSeatInventoryRefresh');
    document.getElementById('secureSeatInventoryList').replaceChildren();
    status.textContent = 'កំពុងអានបញ្ជីឧបករណ៍ពី Server សុវត្ថិភាព...';
    refresh.disabled = true;
    openModalHelper('secureSeatInventoryModal');
    try {
        const row = await seatSellerRow(context, id);
        if (!current() || row.seatProtocol !== 2) throw new Error('seat-marker-unverified');
        const { state } = await seatSellerInspect(context, id);
        if (!current()) return;
        if (state.revision === 0) {
            status.textContent = 'Server មិនទាន់បានត្រៀមសម្រាប់ Key នេះ។ សូមចុច «រៀបចំ / បន្ត Key សុវត្ថិភាព»។';
            return;
        }
        const rows = await secureSeatInventoryRows(state);
        if (!current()) return;
        renderSecureSeatInventory(rows, state);
        status.textContent = 'បញ្ជីពី Server សុវត្ថិភាព។ ID ជាស្នាមសោរបស់កម្មវិធី មិនមែន Serial ឧបករណ៍ទេ។ ម៉ូដែល និងប្រព័ន្ធជាព័ត៌មានពីឧបករណ៍ មិនប្រើផ្ដល់សិទ្ធិទេ។';
    } catch {
        if (current()) status.textContent = 'មិនអាចផ្ទៀងបញ្ជីឧបករណ៍បានទេ។ សូមពិនិត្យការតភ្ជាប់ ម៉ោង Server និង Signing Key រួចចុច «ពិនិត្យម្ដងទៀត»។';
    } finally {
        if (current()) { owner.busy = false; refresh.disabled = false; }
    }
}

function refreshSecureSeatInventory() {
    const owner = document.getElementById('secureSeatInventoryModal')?.inventoryOwner;
    if (owner && !owner.busy) return openSecureSeatInventory(owner.id);
}

function openSetupSeatInventory() {
    const setup = secureKeySetup;
    if (secureKeySetupCurrent(setup)) return openSecureSeatInventory(setup.id);
}

let secureKeySetup = null;

function clearSecureKeySetup() {
    secureKeySetup = null;
    const invitationControls = document.getElementById('licenseInvitationControls');
    if (invitationControls) invitationControls.disabled = false;
    const inventory = document.getElementById('secureSeatInventoryModal');
    if (inventory) inventory.inventoryOwner = null;
    ['secureSeatInventoryId', 'secureSeatInventoryStatus', 'secureSeatInventoryList'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = '';
    });
    const queue = document.getElementById('licenseInvitationQueue');
    if (queue) queue.replaceChildren();
    ['secureKeyEnrollmentInput', 'secureKeySetupKey', 'licenseInvitationReference'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    ['secureKeyFingerprint', 'secureKeySetupStatus', 'secureKeySetupId'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = '';
    });
    const approve = document.getElementById('secureKeyApproveBtn');
    if (approve) approve.disabled = true;
}

async function licenseInvitationCommand(setup, action, fields = {}) {
    const clock = captureKeygenClock();
    const current = () => secureKeySetupCurrent(setup) && keygenClockIsCurrent(clock) && signingPrivateKeyJwk === setup.context.privateKey;
    if (!clock || !current()) throw new Error('invitation-session');
    const command = { ...fields, domain: 'zoe-license-invitation-v1', audience: 'https://zoew.netlify.app', app: 'ZOE', keyId: setup.id, action, expiresAt: Math.floor(clock.now) + 45000 };
    const payload = seatSellerEncode(new TextEncoder().encode(JSON.stringify(command)));
    const key = await crypto.subtle.importKey('jwk', setup.context.privateKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    if (!current()) throw new Error('invitation-session');
    const signature = seatSellerEncode(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(payload)));
    if (!current() || getTrustedServerNow() >= command.expiresAt) throw new Error('invitation-session');
    const send = () => fetchWithTimeout('https://zoew.netlify.app/.netlify/functions/license-invitations', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ payload, signature }) }, 15000, 'Invitation outcome unknown', res => res.json());
    const out = await (action === 'approve' ? sendSecureKeyChange(setup.id, command.expiresAt, send) : send());
    if (!current()) throw new Error('invitation-unverified');
    if (!out.res.ok) {
        if (out.res.status === 503 && out.body?.reason === 'invitation-disabled') throw new Error('invitation-disabled');
        throw new Error('invitation-unverified');
    }
    return out.body;
}

function setLicenseInvitationBusy(setup, busy) {
    if (!secureKeySetupCurrent(setup)) return;
    setup.busy = busy;
    const controls = document.getElementById('licenseInvitationControls');
    if (controls) controls.disabled = busy;
}

function licenseInvitationFailureMessage(error, fallback) {
    return error?.message === 'invitation-disabled'
        ? 'សេវាអញ្ជើញមិនទាន់បើក។ សូមពិនិត្យការកំណត់សេវាអញ្ជើញក្នុង Netlify របស់ ZoeW រួច Deploy ឡើងវិញ។ អាចប្រើវិធីដោយដៃខាងលើបាន។'
        : fallback;
}

async function verifyLicenseInvitationRequest(setup, invite, request) {
    const envelope = request.enrollment;
    if (!envelope || typeof envelope.payload !== 'string' || typeof envelope.signature !== 'string') throw new Error('invitation-proof');
    const decode = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decode(envelope.payload)));
    if (body.domain !== 'zoe-license-enrollment-v1' || body.audience !== 'https://zoew.netlify.app' || body.app !== 'ZOE' || body.keyId !== setup.id || body.inviteId !== invite.inviteId || body.target !== invite.target) throw new Error('invitation-scope');
    const fingerprint = await window.ZoeSeatClient.fingerprint(body.publicKey);
    const key = await crypto.subtle.importKey('jwk', body.publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, decode(envelope.signature), new TextEncoder().encode(envelope.payload))) throw new Error('invitation-proof');
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({ payload: envelope.payload, signature: envelope.signature })))), byte => byte.toString(16).padStart(2, '0')).join('');
    const code = String(BigInt('0x' + hash) % BigInt(100000000)).padStart(8, '0');
    if (!secureKeySetupCurrent(setup) || fingerprint !== request.fingerprint || hash !== request.enrollmentHash || hash !== request.requestId || code !== request.verificationCode) throw new Error('invitation-proof');
    return code;
}

async function licenseInvitationList(setup) {
    const list = await licenseInvitationCommand(setup, 'list');
    if (!Array.isArray(list.invitations) || !Number.isSafeInteger(list.revision)) throw new Error('invitation-invalid');
    await secureKeyReceiptReady(setup, list);
    if (!secureKeySetupCurrent(setup)) throw new Error('invitation-session');
    setup.invitationList = list;
    const queue = document.getElementById('licenseInvitationQueue');
    queue.replaceChildren();
    for (const invite of list.invitations) {
        const row = document.createElement('div');
        const label = document.createElement('p');
        label.textContent = invite.target + ' · ' + invite.inviteId + ' · ' + (invite.status === 'open' ? 'កំពុងរង់ចាំ' : invite.status === 'approved' ? 'បានអនុម័តឧបករណ៍' : invite.status === 'cancelled' ? 'បានបោះបង់' : 'ផុតសុពលភាព');
        row.className = 'license-invitation-card';
        row.append(label);
        const button = (text, action, request) => {
            const el = document.createElement('button');
            el.className = 'btn-secondary ' + (action === 'approve' ? 'seat-action-success' : 'seat-action-danger');
            el.textContent = text;
            el.onclick = () => actLicenseInvitation(setup, invite, action, request);
            row.append(el);
        };
        if (invite.status === 'open') {
            const copy = document.createElement('button');
            copy.className = 'btn-secondary seat-action-info';
            copy.textContent = 'ចម្លងកូដអញ្ជើញ';
            copy.onclick = () => {
                if (!secureKeySetupCurrent(setup)) return;
                setup.invitationReference = { id: invite.inviteId, target: invite.target };
                return copyLicenseInvitation(false);
            };
            row.append(copy);
            button('បោះបង់ការអញ្ជើញ', 'cancel');
        }
        for (const request of invite.requests || []) {
            if (request.status !== 'pending') continue;
            await verifyLicenseInvitationRequest(setup, invite, request);
            const code = document.createElement('p');
            code.textContent = 'លេខផ្ទៀងផ្ទាត់៖ ' + request.verificationCode;
            row.append(code);
            button('លេខត្រូវគ្នា · អនុម័ត', 'approve', request);
            button('បដិសេធ', 'reject', request);
        }
        if (!secureKeySetupCurrent(setup)) throw new Error('invitation-session');
        queue.append(row);
    }
    return list;
}

async function refreshLicenseInvitations() {
    const setup = secureKeySetup;
    if (!secureKeySetupCurrent(setup) || setup.busy) return;
    setLicenseInvitationBusy(setup, true);
    secureKeySetupMessage(setup, 'កំពុងផ្ទៀងផ្ទាត់ជាមួយ Server… សូមរង់ចាំ។');
    try {
        await licenseInvitationList(setup);
        secureKeySetupMessage(setup, 'បានអានសំណើថ្មី។ ផ្ទៀងលេខ និងកម្មវិធីជាមួយអតិថិជនដែលអ្នកស្គាល់មុនអនុម័ត។');
    } catch (error) {
        secureKeySetupMessage(setup, licenseInvitationFailureMessage(error, 'ការអញ្ជើញមិនទាន់អាចប្រើបាន ឬលទ្ធផលមិនទាន់ច្បាស់។ សូមពិនិត្យម្ដងទៀត ឬប្រើវិធីដោយដៃ។'));
    } finally { setLicenseInvitationBusy(setup, false); }
}

async function createLicenseInvitation() {
    const setup = secureKeySetup;
    if (!secureKeySetupCurrent(setup) || setup.busy) return;
    setLicenseInvitationBusy(setup, true);
    secureKeySetupMessage(setup, 'កំពុងផ្ទៀងផ្ទាត់ជាមួយ Server… សូមរង់ចាំ។');
    try {
        const list = await licenseInvitationList(setup);
        const inspected = await secureKeySetupInspect(setup);
        const prior = setup.invitationDraft;
        const trustedNow = getTrustedServerNow();
        if (prior && !list.invitations.some(invite => invite.inviteId === prior.inviteId)
            && Number.isFinite(trustedNow) && Number.isFinite(prior.invitationExpiresAt)
            && prior.invitationExpiresAt <= trustedNow) setup.invitationDraft = null;
        if (!setup.invitationDraft) {
            const target = document.getElementById('licenseInvitationTarget').value;
            const hours = Number(document.getElementById('licenseInvitationHours').value);
            const now = getTrustedServerNow();
            if (!['pwa', 'apk'].includes(target) || !Number.isFinite(hours) || hours <= 0 || hours > 24 || now === null) throw new Error('invitation-invalid');
            const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
            const code = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => alphabet[byte & 31]).join('');
            setup.invitationDraft = { inviteId: setup.id + '.' + code, target, invitationExpiresAt: Math.min(Math.floor(now + hours * 3600000 - 60000), inspected.state.licenseExpiresAt) };
        }
        const draft = setup.invitationDraft;
        let found = list.invitations.find(i => i.inviteId === draft.inviteId);
        if (!found) {
            await licenseInvitationCommand(setup, 'create', { ...draft, keyString: document.getElementById('secureKeySetupKey').value, revision: list.revision, releaseEpoch: list.releaseEpoch });
            found = (await licenseInvitationList(setup)).invitations.find(i => i.inviteId === draft.inviteId);
        }
        if (!found || found.status !== 'open') throw new Error('invitation-unverified');
        setup.invitationReference = { id: found.inviteId, target: found.target };
        setup.invitationDraft = null;
        document.getElementById('licenseInvitationReference').value = found.inviteId;
        secureKeySetupMessage(setup, found.target === 'apk' ? 'ចម្លងកូដនេះទៅបិទភ្ជាប់ក្នុង APK ដែលបានដំឡើង។' : 'ផ្ញើតំណ ឬកូដនេះទៅអតិថិជន។');
    } catch (error) {
        secureKeySetupMessage(setup, licenseInvitationFailureMessage(error, 'មិនទាន់បញ្ជាក់ការអញ្ជើញ។ ពិនិត្យសំណើមុនសាកម្ដងទៀត។ ' + (setup.invitationDraft ? 'កូដដដែលត្រូវបានរក្សាក្នុងផ្ទាំងនេះ។ ' : '') + 'វិធីដោយដៃនៅខាងលើ។'));
    } finally { setLicenseInvitationBusy(setup, false); }
}

async function copyLicenseInvitation(link) {
    const setup = secureKeySetup;
    const ref = setup && setup.invitationReference;
    if (!ref || !secureKeySetupCurrent(setup) || (link && ref.target !== 'pwa')) return;
    const value = link ? 'https://zoew.netlify.app/#license-invite=' + ref.id : ref.id;
    return copySensitiveText(value, () => secureKeySetupCurrent(setup) && setup.invitationReference === ref, () => showToast('✅ បានចម្លង'));
}

async function actLicenseInvitation(setup, invite, action, request) {
    if (!secureKeySetupCurrent(setup) || setup.busy) return;
    setLicenseInvitationBusy(setup, true);
    secureKeySetupMessage(setup, 'កំពុងផ្ទៀងផ្ទាត់ជាមួយ Server… សូមរង់ចាំ។');
    try {
        const list = await licenseInvitationList(setup);
        const fresh = list.invitations.find(i => i.inviteId === invite.inviteId);
        const r = request && fresh && fresh.requests.find(r => r.requestId === request.requestId);
        if (!fresh || fresh.status !== 'open' || (request && (!r || r.status !== 'pending' || r.enrollmentHash !== request.enrollmentHash || r.fingerprint !== request.fingerprint || r.verificationCode !== request.verificationCode))) throw new Error('invitation-changed');
        if (r) await verifyLicenseInvitationRequest(setup, fresh, r);
        if (!confirm(action === 'approve' ? 'តើអតិថិជនដែលអ្នកស្គាល់បានបញ្ជាក់លេខ ' + r.verificationCode + ' និងកម្មវិធី ' + fresh.target + ' ដូចគ្នាមែនទេ?' : 'តើអ្នកចង់បដិសេធ ឬបោះបង់សំណើនេះមែនទេ?')) {
            secureKeySetupMessage(setup, 'បានបោះបង់សកម្មភាព។ មិនបានផ្ញើការផ្លាស់ប្ដូរទៅ Server ទេ។');
            return;
        }
        if (!secureKeySetupCurrent(setup)) return;
        await licenseInvitationCommand(setup, action, { inviteId: fresh.inviteId, revision: list.revision, releaseEpoch: list.releaseEpoch, ...(r ? { requestId: r.requestId, fingerprint: r.fingerprint, enrollmentHash: r.enrollmentHash, receiptKeyFingerprint: list.receiptKeyFingerprint } : {}) });
        await licenseInvitationList(setup);
        secureKeySetupMessage(setup, 'Server បានបញ្ជាក់សកម្មភាព។');
    } catch (error) {
        secureKeySetupMessage(setup, licenseInvitationFailureMessage(error, 'លទ្ធផលមិនទាន់ច្បាស់។ ចុចពិនិត្យសំណើមុនធ្វើសកម្មភាពម្ដងទៀត។'));
    } finally { setLicenseInvitationBusy(setup, false); }
}

async function publishSecureGeneratedKey(context, id, keyString) {
    const row = await seatSellerRow(context, id);
    if (!context.current() || row.seatProtocol !== 2) throw new Error('seat-marker-unverified');
    lastGeneratedKey = keyString;
    document.getElementById('genResultKey').textContent = keyString;
    document.getElementById('genResultBox').classList.remove('hidden');
    await openSecureKeySetup(id);
}

function secureKeySetupCurrent(setup) {
    return !!setup && secureKeySetup === setup && setup.context.current();
}

function secureKeySetupMessage(setup, text) {
    if (secureKeySetupCurrent(setup)) document.getElementById('secureKeySetupStatus').textContent = text;
}

async function secureKeyReceiptReady(setup, inspected) {
    const config = window.ZoeSeatConfig;
    if (!config || !Array.isArray(config.receiptPublicKeys) || !config.receiptPublicKeys.length) throw new Error('seat-receipt-unconfigured');
    for (const key of config.receiptPublicKeys) {
        const fingerprint = await window.ZoeSeatClient.fingerprint(key);
        if (!secureKeySetupCurrent(setup)) throw new Error('seat-session-changed');
        if (fingerprint === inspected.receiptKeyFingerprint) return;
    }
    throw new Error('seat-receipt-mismatch');
}

async function secureKeySetupInspect(setup) {
    const row = await seatSellerRow(setup.context, setup.id);
    if (!secureKeySetupCurrent(setup) || row.seatProtocol !== 2) throw new Error('seat-marker-unverified');
    const inspected = await seatSellerInspect(setup.context, setup.id);
    if (!secureKeySetupCurrent(setup)) throw new Error('seat-session-changed');
    await secureKeyReceiptReady(setup, inspected);
    return inspected;
}

async function openSecureKeySetup(id) {
    clearSecureKeySetup();
    const context = seatSellerContext();
    if (!context.current() || !context.privateKey || !/^[A-Z0-9]{16,40}$/.test(id)) return;
    const setup = { id, context, busy: true, enrollment: null };
    secureKeySetup = setup;
    openModalHelper('secureKeySetupModal');
    document.getElementById('secureKeySetupId').textContent = id;
    secureKeySetupMessage(setup, 'កំពុងពិនិត្យ Key សុវត្ថិភាពពី Server...');
    try {
        const row = await seatSellerRow(context, id);
        const metaSnap = await withTimeout(fb.get(fb.ref(context.database, 'license_keys_meta/ZOE/' + id)), 15000, 'Seat metadata timed out');
        if (!secureKeySetupCurrent(setup) || row.seatProtocol !== 2) throw new Error('seat-marker-unverified');
        const meta = metaSnap.val();
        if (!meta || meta.secureIssued !== true || meta.scope !== 'ZOE' || !Number.isSafeInteger(meta.issuedAt) || meta.issuedAt <= 0 ||
            meta.issuedAt % 1000 !== 0 || !Number.isSafeInteger(row.expiresAt) || row.expiresAt <= meta.issuedAt || row.expiresAt % 1000 !== 0 ||
            !Number.isInteger(row.maxDevices) || row.maxDevices < 1 || row.maxDevices > 5 || row.revoked !== false) throw new Error('seat-issuance-invalid');
        const payload = seatSellerEncode(new TextEncoder().encode(JSON.stringify({ a: 'ZOE', id, iat: meta.issuedAt / 1000, exp: row.expiresAt / 1000 })));
        const previous = window.ZoeLicense.parseKeyString(lastGeneratedKey);
        let keyString = previous && previous.payloadB64 === payload ? lastGeneratedKey : '';
        if (!keyString) {
            const key = await crypto.subtle.importKey('jwk', context.privateKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
            if (!secureKeySetupCurrent(setup)) return;
            const signature = seatSellerEncode(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(payload)));
            keyString = window.ZoeLicense.KEY_PREFIX + payload + '.' + signature;
        }
        if (!secureKeySetupCurrent(setup)) return;
        document.getElementById('secureKeySetupKey').value = keyString;
        let inspected = await secureKeySetupInspect(setup);
        if (inspected.state.revision === 0) {
            await seatSellerCommand(context, id, 'configure', 0, { maxDevices: row.maxDevices, licenseExpiresAt: row.expiresAt, revoked: false });
            inspected = await secureKeySetupInspect(setup);
            if (inspected.state.revision < 1 || inspected.state.maxDevices !== row.maxDevices || inspected.state.licenseExpiresAt !== row.expiresAt || inspected.state.revoked !== false) throw new Error('seat-config-unverified');
        }
        secureKeySetupRender(setup, inspected.state);
    } catch (error) {
        secureKeySetupMessage(setup, 'មិនទាន់បញ្ជាក់លទ្ធផល។ Key នេះមិនផ្ដល់សិទ្ធិមុនអនុម័តឧបករណ៍ទេ។ សូមផ្ទៀងម៉ោង Signing Key និង Server រួចចុច «ពិនិត្យ និងបន្ត»។ កុំបង្កើត Key ត្រួតគ្នា។');
    } finally {
        if (secureKeySetupCurrent(setup)) setup.busy = false;
    }
}

function secureKeySetupRender(setup, state) {
    const count = Object.keys(state.seats).length;
    const now = getTrustedServerNow();
    secureKeySetupMessage(setup, (state.revoked ? '⛔ Key ត្រូវបានបិទ។' : now === null ? '⚠️ សូមផ្ទៀងម៉ោង Server។' : state.licenseExpiresAt <= now ? '⏳ Key ផុតកំណត់។ សូមបន្ថែមសុពលភាពពីតារាង។' : state.mode === 'active' ? '✅ Server សកម្ម។ ឧបករណ៍ដែលបានអនុម័តអាចចុច Activate។' : '⏳ រង់ចាំការអនុម័តឧបករណ៍។')
        + ' ឧបករណ៍៖ ' + count + '/' + state.maxDevices + ' · ផុតកំណត់៖ ' + new Date(state.licenseExpiresAt).toLocaleDateString('km-KH', { timeZone: 'Asia/Phnom_Penh' }));
}

async function refreshSecureKeySetup() {
    const setup = secureKeySetup;
    if (!setup || setup.busy || !secureKeySetupCurrent(setup)) return;
    await openSecureKeySetup(setup.id);
}

async function inspectSecureKeyEnrollment() {
    const setup = secureKeySetup;
    if (!setup || setup.busy || !secureKeySetupCurrent(setup)) return;
    setup.busy = true;
    setup.enrollment = null;
    document.getElementById('secureKeyApproveBtn').disabled = true;
    document.getElementById('secureKeyFingerprint').textContent = '';
    const raw = document.getElementById('secureKeyEnrollmentInput').value;
    try {
        if (raw.length > 8192) throw new Error('seat-enrollment-size');
        const enrollment = JSON.parse(raw);
        if (!enrollment || typeof enrollment.payload !== 'string' || typeof enrollment.signature !== 'string' ||
            !/^[A-Za-z0-9_-]+$/.test(enrollment.payload) || !/^[A-Za-z0-9_-]+$/.test(enrollment.signature)) throw new Error('seat-enrollment-invalid');
        const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(enrollment.payload.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
        if (body.domain !== 'zoe-license-enrollment-v1' || body.audience !== 'https://zoew.netlify.app' || body.app !== 'ZOE' || body.keyId !== setup.id ||
            typeof body.nonce !== 'string' || !/^[A-Za-z0-9_-]{32,64}$/.test(body.nonce)) throw new Error('seat-enrollment-scope');
        const fingerprint = await window.ZoeSeatClient.fingerprint(body.publicKey);
        const key = await crypto.subtle.importKey('jwk', body.publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        const signature = Uint8Array.from(atob(enrollment.signature.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
        if (fingerprint !== enrollment.fingerprint || signature.length !== 64 || !await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, new TextEncoder().encode(enrollment.payload))) throw new Error('seat-enrollment-proof');
        if (!secureKeySetupCurrent(setup) || document.getElementById('secureKeyEnrollmentInput').value !== raw) return;
        setup.enrollment = { raw, envelope: enrollment, publicKey: body.publicKey, fingerprint };
        document.getElementById('secureKeyFingerprint').textContent = fingerprint;
        document.getElementById('secureKeyApproveBtn').disabled = false;
        secureKeySetupMessage(setup, 'សូមប្រៀបធៀបស្នាមសោខាងក្រោមជាមួយអេក្រង់ឧបករណ៍ផ្ទាល់ មុនចុចអនុម័ត។');
    } catch (error) {
        secureKeySetupMessage(setup, 'សំណើមិនត្រឹមត្រូវ ឬមិនមែនរបស់ Key នេះ។ សូមចម្លង JSON ពេញពីឧបករណ៍មកម្ដងទៀត។');
    } finally {
        if (secureKeySetupCurrent(setup)) setup.busy = false;
    }
}

async function approveSecureKeyEnrollment() {
    const setup = secureKeySetup;
    if (!setup || setup.busy || !secureKeySetupCurrent(setup) || !setup.enrollment) return;
    const enrollment = setup.enrollment;
    if (document.getElementById('secureKeyEnrollmentInput').value !== enrollment.raw) {
        setup.enrollment = null;
        document.getElementById('secureKeyApproveBtn').disabled = true;
        secureKeySetupMessage(setup, 'សំណើបានប្រែ។ សូមចុច «ពិនិត្យសំណើ» ម្ដងទៀត។');
        return;
    }
    if (!confirm('ស្នាមសោនេះដូចនឹងលើឧបករណ៍ផ្ទាល់មែនទេ?\n' + enrollment.fingerprint + '\nអនុម័តឧបករណ៍នេះ និងបើកការប្រើ Key សុវត្ថិភាព?')) return;
    if (!secureKeySetupCurrent(setup)) return;
    setup.busy = true;
    document.getElementById('secureKeyApproveBtn').disabled = true;
    try {
        let inspected = await secureKeySetupInspect(setup);
        let state = inspected.state;
        const now = getTrustedServerNow();
        if (now === null || state.revoked || state.licenseExpiresAt <= now) throw new Error('seat-not-available');
        const matches = (seat) => seat && seat.publicKey && seat.publicKey.x === enrollment.publicKey.x && seat.publicKey.y === enrollment.publicKey.y;
        let slot = Object.keys(state.seats).find((name) => matches(state.seats[name]));
        const epoch = state.releaseEpoch;
        if (!slot) {
            slot = LICENSE_SEAT_SLOT_NAMES.slice(0, state.maxDevices).find((name) => !state.seats[name]);
            if (!slot) throw new Error('seat-limit');
            await seatSellerCommand(setup.context, setup.id, 'enroll', state.revision, { slot, releaseEpoch: epoch, publicKey: enrollment.publicKey, enrollment: enrollment.envelope });
            inspected = await secureKeySetupInspect(setup);
            if (inspected.state.revision <= state.revision) throw new Error('seat-enrollment-unverified');
            state = inspected.state;
        }
        if (!secureKeySetupCurrent(setup) || state.releaseEpoch !== epoch || !matches(state.seats[slot]) || state.revoked) throw new Error('seat-enrollment-unverified');
        if (state.mode === 'staged') {
            await seatSellerCommand(setup.context, setup.id, 'cutover', state.revision, { expectedDevices: Object.keys(state.seats).length, receiptKeyFingerprint: inspected.receiptKeyFingerprint });
            const previousRevision = state.revision;
            inspected = await secureKeySetupInspect(setup);
            state = inspected.state;
            if (state.revision <= previousRevision) throw new Error('seat-outcome-unverified');
        }
        if (!secureKeySetupCurrent(setup) || state.mode !== 'active' || state.releaseEpoch !== epoch || !matches(state.seats[slot]) || state.revoked) throw new Error('seat-outcome-unverified');
        secureKeySetupRender(setup, state);
        setup.enrollment = null;
        document.getElementById('secureKeyEnrollmentInput').value = '';
        document.getElementById('secureKeyFingerprint').textContent = '';
        refreshKeyList();
    } catch (error) {
        if (secureKeySetupCurrent(setup)) setup.enrollment = null;
        secureKeySetupMessage(setup, 'មិនទាន់បញ្ជាក់លទ្ធផល។ សូមចុច «ពិនិត្យ និងបន្ត» ដើម្បីអានស្ថានភាពថ្មី រួចផ្ទៀងសំណើដដែលម្ដងទៀត។ បើពេញឧបករណ៍ ឬ Key បិទ/ផុតកំណត់ សូមគ្រប់គ្រងវានៅតារាង Key។');
    } finally {
        if (secureKeySetupCurrent(setup)) setup.busy = false;
    }
}

async function routeSecureSeatLifecycle(id, action, days) {
    const context = seatSellerContext();
    if (!context.current()) return true;
    try {
        const row = await seatSellerRow(context, id);
        if (row.seatProtocol !== 2) return false;
        const { state } = await seatSellerInspect(context, id);
        if (!context.current()) throw new Error('seat-session-changed');
        if (state.revision === 0) {
            alert('សូមចុច «រៀបចំ / បន្ត Key សុវត្ថិភាព» ដើម្បីបញ្ចប់ការត្រៀម Server មុនគ្រប់គ្រង Key នេះ។');
            return true;
        }
        if (state.mode !== 'active') {
            const meta = await withTimeout(fb.get(fb.ref(context.database, 'license_keys_meta/ZOE/' + id)), 15000, 'Seat metadata timed out');
            if (!context.current() || !meta.val() || meta.val().secureIssued !== true) throw new Error('seat-not-active');
        }
        const fields = { maxDevices: state.maxDevices, licenseExpiresAt: state.licenseExpiresAt, revoked: state.revoked };
        if (action === 'revoke') {
            if (!confirm(state.revoked ? 'បើក Key នេះវិញ?' : 'បិទ Key នេះសម្រាប់ឧបករណ៍ទាំងអស់?')) return true;
            fields.revoked = !state.revoked;
        } else if (action === 'devices') {
            const answer = prompt('ចំនួនឧបករណ៍ (1 ដល់ 5)', String(state.maxDevices));
            if (answer === null) return true;
            fields.maxDevices = Number(answer);
            if (!Number.isInteger(fields.maxDevices) || fields.maxDevices < 1 || fields.maxDevices > 5) throw new Error('seat-limit');
        } else if (action === 'extend') {
            const now = getTrustedServerNow();
            if (now === null || !Number.isFinite(days) || days <= 0) throw new Error('seat-clock');
            fields.licenseExpiresAt = Math.floor(Math.max(now, state.licenseExpiresAt)) + Math.round(days * 86400000);
            if (!confirm('បន្ថែមសុពលភាព ' + days + ' ថ្ងៃ?')) return true;
        } else if (action === 'release') {
            if (!confirm('ដោះឧបករណ៍ទាំងអស់? ត្រូវចុះឈ្មោះឧបករណ៍ឡើងវិញ មុនប្រើ Key នេះ។')) return true;
        } else throw new Error('seat-action');
        await seatSellerCommand(context, id, action === 'release' ? 'release' : 'configure', state.revision, action === 'release' ? {} : fields);
        const verified = await seatSellerInspect(context, id);
        if (!context.current() || verified.state.revision <= state.revision || verified.state.mode !== state.mode) throw new Error('seat-outcome-unverified');
        if (action === 'release' ? verified.state.releaseEpoch <= state.releaseEpoch || Object.keys(verified.state.seats).length !== 0
            : verified.state.maxDevices !== fields.maxDevices || verified.state.licenseExpiresAt !== fields.licenseExpiresAt || verified.state.revoked !== fields.revoked) throw new Error('seat-outcome-unverified');
        showToast('✅ បានបញ្ជាក់ការកែប្រែពី Server។');
        if (action === 'extend') closeModal('extendModal');
        refreshKeyList();
    } catch (error) {
        if (context.current()) alert('មិនទាន់បញ្ជាក់លទ្ធផល។ សូមពិនិត្យម៉ោង Server សោហត្ថលេខា និងការតភ្ជាប់ រួចចុចគ្រប់គ្រងឧបករណ៍ដើម្បីពិនិត្យ។ មិនផ្ញើឡើងវិញដោយស្វ័យប្រវត្តិទេ។');
    }
    return true;
}

async function manageSecureSeats(id) {
    if (manageSecureSeats.busy) return;
    manageSecureSeats.busy = true;
    const context = seatSellerContext();
    try {
        if (!context.current()) return;
        const row = await seatSellerRow(context, id);
        let inspected = await seatSellerInspect(context, id);
        let state = inspected.state;
        const originalRevision = state.revision;
        let verifyState = () => true;
        const count = Object.keys(state.seats).length;
        const choice = prompt('ស្ថានភាព៖ ' + (state.mode === 'active' ? 'សកម្ម' : 'ត្រៀម') + '\nឧបករណ៍៖ ' + count + '\nលំដាប់កែប្រែ៖ ' + state.revision + '\nចំនួនអនុញ្ញាត៖ ' + (state.maxDevices || 'មិនទាន់កំណត់') + '\nថ្ងៃផុតកំណត់៖ ' + (state.licenseExpiresAt ? new Date(state.licenseExpiresAt).toLocaleDateString('km-KH', { timeZone: 'Asia/Phnom_Penh' }) : 'មិនទាន់កំណត់') + '\nស្ថានភាពបិទ៖ ' + (state.revoked ? 'បិទ' : 'បើក') + '\nជំនាន់ដោះឧបករណ៍៖ ' + state.releaseEpoch + '\n\n1 = ត្រៀម ឬផ្ទៀងផ្ទាត់ការកំណត់\n2 = ចុះឈ្មោះឧបករណ៍\n3 = ដោះឧបករណ៍ទាំងអស់\n4 = ប្ដូរទៅការផ្ទៀងផ្ទាត់សុវត្ថិភាព\nបោះបង់ = បិទ');
        if (choice === null || !context.current()) return;
        if (choice === '1') {
            if (row.seatProtocol === 2) throw new Error('seat-already-active');
            if (!confirm('ចម្លងចំនួនឧបករណ៍ សុពលភាព និងស្ថានភាព Key បច្ចុប្បន្នទៅ Server សុវត្ថិភាព? មិនប្ដូរ marker របស់ Key ទេ។')) return;
            const latest = await requireLegacySeat(context, id);
            const expiresAt = seatLegacyExpiresAt(latest.expiresAt);
            if (expiresAt === null) throw new Error('seat-expiry-invalid');
            verifyState = (checked) => checked.maxDevices === (latest.maxDevices || 1) && checked.licenseExpiresAt === expiresAt && checked.revoked === !!latest.revoked;
            await seatSellerCommand(context, id, 'configure', state.revision, { maxDevices: latest.maxDevices || 1, licenseExpiresAt: expiresAt, revoked: !!latest.revoked });
        } else if (choice === '2') {
            const raw = prompt('បិទភ្ជាប់សំណើចុះឈ្មោះ JSON ពីឧបករណ៍ដែលអ្នកបានផ្ទៀងផ្ទាត់៖');
            if (raw === null) return;
            if (raw.length > 8192) throw new Error('seat-enrollment-size');
            const enrollment = JSON.parse(raw);
            const body = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(enrollment.payload.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
            if (body.domain !== 'zoe-license-enrollment-v1' || body.audience !== 'https://zoew.netlify.app' || body.app !== 'ZOE' || body.keyId !== id) throw new Error('seat-enrollment-scope');
            const fingerprint = await window.ZoeSeatClient.fingerprint(body.publicKey);
            if (!context.current() || signingPrivateKeyJwk !== context.privateKey) throw new Error('seat-session-changed');
            if (fingerprint !== enrollment.fingerprint) throw new Error('seat-enrollment-fingerprint');
            const slot = ['d1', 'd2', 'd3', 'd4', 'd5'].slice(0, state.maxDevices).find((value) => !state.seats[value]);
            if (!slot || !confirm('ចុះឈ្មោះឧបករណ៍នៅ ' + slot + '?\nស្នាមសោ៖ ' + enrollment.fingerprint + '\nសូមផ្ទៀងផ្ទាត់ស្នាមសោជាមួយឧបករណ៍ផ្ទាល់។')) return;
            verifyState = (checked) => checked.releaseEpoch === state.releaseEpoch && checked.seats[slot] && checked.seats[slot].publicKey && checked.seats[slot].publicKey.x === body.publicKey.x && checked.seats[slot].publicKey.y === body.publicKey.y;
            await seatSellerCommand(context, id, 'enroll', state.revision, { slot, releaseEpoch: state.releaseEpoch, publicKey: body.publicKey, enrollment });
        } else if (choice === '3') {
            if (!confirm('ដោះឧបករណ៍ទាំងអស់ពីការផ្ទៀងផ្ទាត់សុវត្ថិភាព? ត្រូវចុះឈ្មោះឡើងវិញ។')) return;
            verifyState = (checked) => checked.releaseEpoch === state.releaseEpoch + 1 && Object.keys(checked.seats).length === 0;
            await seatSellerCommand(context, id, 'release', state.revision);
        } else if (choice === '4') {
            if (!window.ZoeSeatConfig || !Array.isArray(window.ZoeSeatConfig.receiptPublicKeys) || !window.ZoeSeatConfig.receiptPublicKeys.length) throw new Error('seat-receipt-unconfigured');
            const fingerprints = [];
            for (const key of window.ZoeSeatConfig.receiptPublicKeys) {
                const bytes = new TextEncoder().encode(JSON.stringify({ kty: key.kty, crv: key.crv, x: key.x, y: key.y }));
                const digest = await crypto.subtle.digest('SHA-256', bytes);
                if (!context.current() || signingPrivateKeyJwk !== context.privateKey) throw new Error('seat-session-changed');
                fingerprints.push(Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(''));
            }
            if (!fingerprints.includes(inspected.receiptKeyFingerprint) || count < 1) throw new Error('seat-cutover-not-ready');
            if (state.mode === 'staged') {
                const latest = await requireLegacySeat(context, id);
                if ((latest.maxDevices || 1) !== state.maxDevices || seatLegacyExpiresAt(latest.expiresAt) !== state.licenseExpiresAt || !!latest.revoked !== state.revoked) throw new Error('seat-config-changed');
                if (!confirm('បើកការផ្ទៀងផ្ទាត់សុវត្ថិភាពលើ Server សម្រាប់ឧបករណ៍ ' + count + '? សូមបញ្ជាក់ថាគ្រប់ឧបករណ៍បានដំឡើង App ដែលគាំទ្រ។')) return;
                await seatSellerCommand(context, id, 'cutover', state.revision, { expectedDevices: count, receiptKeyFingerprint: inspected.receiptKeyFingerprint });
            }
            inspected = await seatSellerInspect(context, id);
            state = inspected.state;
            if (!context.current() || state.mode !== 'active') throw new Error('seat-cutover-unverified');
            if (!confirm('Server បានបញ្ជាក់សកម្ម។ ប្ដូរ Key នេះទៅប្រព័ន្ធសុវត្ថិភាពឥឡូវ? ឧបករណ៍ដែលមិនទាន់ចុះឈ្មោះនឹងចូលមិនបាន។ មិនអាចប្ដូរត្រឡប់បានទេ។')) return;
            await seatSellerMark(context, id, state);
        } else return;
        if (!context.current()) return;
        const checked = await seatSellerInspect(context, id);
        if (!context.current()) return;
        if (!verifyState(checked.state) || (choice !== '4' && checked.state.revision <= originalRevision)) throw new Error('seat-outcome-unverified');
        showToast('✅ បានពិនិត្យស្ថានភាពពី Server។');
        refreshKeyList();
    } catch (error) {
        if (context.current()) alert('មិនទាន់បញ្ជាក់លទ្ធផល។ សូមផ្ទៀងផ្ទាត់ការកំណត់ Server សោហត្ថលេខា ម៉ោង និងសំណើឧបករណ៍ រួចបើកពិនិត្យម្ដងទៀត។ មិនប្ដូរប្រព័ន្ធដោយស្វ័យប្រវត្តិទេ។');
    } finally { manageSecureSeats.busy = false; }
}

async function toggleRevokeKey(id) {
    if (await routeSecureSeatLifecycle(id, 'revoke')) return;
    const operation = captureSensitiveSession(true);
    const operationDb = db;
    if (!operation || !operationDb) return;
    const row = keyListCache.find((r) => r.id === id);
    if (!row) return;
    const newRevoked = !row.revoked;
    if (!confirm(newRevoked ? 'តើអ្នកចង់ Revoke Key នេះមែនទេ? អ្នកប្រើប្រាស់នឹងលែងចូល App បានក្នុងពេលឆាប់ៗ។' : 'សង្គ្រោះ Key នេះមកវិញ?')) return;
    const isCurrent = () => adminOperationIsCurrent(operation) && db === operationDb;
    let write = null;
    try {
        await requireLegacySeat({ database: operationDb, current: isCurrent }, id);
        if (!isCurrent()) return;
        write = Promise.allSettled(row.paths.map((p) => fb.update(fb.ref(operationDb, `license_keys/${p}/${id}`), { revoked: newRevoked })));
        const results = await withTimeout(write, 15000, 'Update timed out');
        if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
        const failedPaths = row.paths.filter((p, i) => results[i].status === 'rejected');
        if (failedPaths.length === 0) {
            showToast(newRevoked ? '✅ Key ត្រូវបាន Revoke!' : '✅ Key ត្រូវបានសង្គ្រោះមកវិញ!');
        } else if (failedPaths.length < row.paths.length) {
            alert(`⚠️ ជោគជ័យមិនពេញលេញ! Key ត្រូវបាន${newRevoked ? ' Revoke' : 'សង្គ្រោះ'}សម្រាប់ App: ${row.paths.filter(p => !failedPaths.includes(p)).join(', ')}\nបរាជ័យសម្រាប់: ${failedPaths.join(', ')} — សូមសាកល្បងម្តងទៀត ព្រោះ Key នេះនៅតែអាចប្រើបានលើ App ដែលបរាជ័យ!`);
        } else {
            alert('មិនអាចធ្វើបច្ចុប្បន្នភាពបានទេ!');
        }
        refreshKeyList();
    } catch (e) {
        if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'toggleRevokeKey' });
        if (write && e && e.message === 'Update timed out') {
            armAdminLateWrite(write, isCurrent, (late) => {
                if (late.every((r) => r.status !== 'rejected')) showToast(newRevoked ? '✅ Key ត្រូវបាន Revoke (ចុះយឺត)!' : '✅ Key ត្រូវបានសង្គ្រោះមកវិញ (ចុះយឺត)!');
            });
            alert(ADMIN_WRITE_PENDING_TEXT);
            return;
        }
        alert('មិនអាចធ្វើបច្ចុប្បន្នភាពបានទេ!');
    }
}

async function setKeySeatLimit(id) {
    if (await routeSecureSeatLifecycle(id, 'devices')) return;
    const operation = captureSensitiveSession(true);
    const operationDb = db;
    if (!operation || !operationDb) return;
    const row = keyListCache.find((r) => r.id === id);
    if (!row) return;
    const answer = prompt('Key នេះ Activate បានលើឧបករណ៍ប៉ុន្មាន? (១ ដល់ ' + LICENSE_SEAT_MAX + ')', String(row.maxDevices));
    if (answer === null) return;
    const next = Math.floor(Number(String(answer).trim()));
    if (!isFinite(next) || next < 1 || next > LICENSE_SEAT_MAX) {
        alert('សូមវាយលេខចន្លោះ ១ ដល់ ' + LICENSE_SEAT_MAX + '!');
        return;
    }
    if (next === row.maxDevices) return;
    if (next < row.seatDevices.length
        && !confirm('Key នេះចងនឹងឧបករណ៍ ' + row.seatDevices.length + ' រួចហើយ។\n\nការបន្ថយមក ' + next + ' ធ្វើឲ្យឧបករណ៍ដែលលើសលែងប្រើ Key នេះបាន។ បន្តទេ?')) return;
    const isCurrent = () => adminOperationIsCurrent(operation) && db === operationDb;
    let write = null;
    try {
        write = retryAsync(async () => {
            await requireLegacySeat({ database: operationDb, current: isCurrent }, id);
            if (!isCurrent()) throw Object.assign(new Error('Seat limit session changed'), { noRetry: true });
            return Promise.all(row.paths.map((p) => fb.update(fb.ref(operationDb, `license_keys/${p}/${id}`), { maxDevices: next })));
        }, 3, 1000);
        await withTimeout(write, 15000, 'Seat limit update timed out');
        if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
        showToast('✅ Key នេះ Activate បានលើឧបករណ៍ ' + next + ' ហើយ!');
        refreshKeyList();
    } catch (e) {
        if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
        console.error(e);
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'setKeySeatLimit' });
        if (write && e && e.message === 'Seat limit update timed out') {
            armAdminLateWrite(write, isCurrent, () => showToast('✅ Key នេះ Activate បានលើឧបករណ៍ ' + next + ' ហើយ (ចុះយឺត)!'));
            alert(ADMIN_WRITE_PENDING_TEXT);
            return;
        }
        alert('កំណត់ចំនួនឧបករណ៍មិនបានទេ! សូមប្រាកដថា Firebase Rules ថ្មីត្រូវបាន Publish រួច រួចសាកល្បងម្តងទៀត។');
    }
}

async function releaseKeySeat(id) {
    if (await routeSecureSeatLifecycle(id, 'release')) return;
    if (releaseKeySeat.busy) {
        showToast('⏳ កំពុងដោះឧបករណ៍មួយ — សូមរង់ចាំលទ្ធផលសិន រួចសាកល្បងម្តងទៀត។');
        return;
    }
    releaseKeySeat.busy = true;
    try {
        const operation = captureSensitiveSession(true);
        const operationDb = db;
        if (!operation || !operationDb) return;
        const row = keyListCache.find((r) => r.id === id);
        if (!row) return;
        if (seatReadFailed) {
            alert('អាន license_seats មិនបានទេ! សូម Publish Firebase Rules ថ្មីជាមុនសិន (មើល README) រួចសាកល្បងម្តងទៀត។');
            return;
        }
        if (row.seatDevices.length === 0) {
            if (row.paths.every((p) => typeof (row.perApp[p] || {}).releasedAt === 'number')) {
                alert('Key នេះមិនទាន់ចងនឹងឧបករណ៍ណាទេ — គ្មានអ្វីត្រូវដោះឡើយ។');
                return;
            }
            if (!confirm('Key នេះគ្មានឧបករណ៍ចងនៅលើ Server ទេ។ ចុះត្រាដោះ ដើម្បីឲ្យឧបករណ៍ដែល Activate មុនពេលនេះលែងប្រើ Key នេះ?')) return;
        } else if (!confirm('ដោះឧបករណ៍ទាំង ' + row.seatDevices.length + ' ចេញពី Key នេះ?\n\nក្រោយដោះ ឧបករណ៍ចាស់នឹងលែងប្រើ Key នេះបាន ហើយឧបករណ៍ថ្មីរហូតដល់ ' + row.maxDevices + ' អាច Activate បាន។')) return;
        const isCurrent = () => adminOperationIsCurrent(operation) && db === operationDb;
        const unstampedText = '⚠️ បានដោះកៅអីរួច តែ Rules License មិនទាន់ទទួល `releasedAt` ➜ ឧបករណ៍ចាស់ដែលនៅដំណើរការអាចកក់កៅអីវិញ។ សូម Publish Firebase Rules ថ្មី (មើល README) រួចដោះម្តងទៀត។';
        const release = {};
        const seatsOnly = {};
        row.paths.forEach((p) => {
            release[`license_seats/${p}/${id}`] = null;
            release[`license_keys/${p}/${id}/releasedAt`] = { '.sv': 'timestamp' };
            seatsOnly[`license_seats/${p}/${id}`] = null;
        });
        let sent;
        let stampRefused = false;
        try {
            const clock = captureKeygenClock();
            const sentAt = clock ? clock.now : NaN;
            sent = await patchLicenseViaRest(operation, operationDb, release, isCurrent);
            if (sent.outcome === 'refused') {
                stampRefused = true;
                sent = await patchLicenseViaRest(operation, operationDb, seatsOnly, isCurrent);
            }
            if (!isCurrent() || sent.outcome === 'stale') return;
            if (sent.outcome === 'unknown') {
                const nodes = await readKeyReleaseViaRest(row.paths, id, operationDb).catch(() => null);
                if (!isCurrent()) return;
                const shownAt = (p) => (row.perApp && row.perApp[p] ? row.perApp[p].releasedAt : undefined);
                if (nodes && nodes.every((n) => n.seats === null && (stampRefused
                    || (keygenClockIsCurrent(clock) && typeof n.releasedAt === 'number' && n.releasedAt >= sentAt && n.releasedAt !== shownAt(n.path))))) sent = { outcome: 'applied' };
            }
        } catch (e) {
            if (!isCurrent()) return;
            sent = { outcome: 'unknown', error: e };
        }
        if (sent.outcome !== 'applied') {
            console.error(sent.error || new Error('Release ' + sent.outcome));
            if (window.ZoeErrors) ZoeErrors.capture(sent.error || new Error('Release ' + sent.outcome), { context: 'releaseKeySeat', status: sent.status });
        }
        if (sent.outcome === 'applied') {
            if (stampRefused) alert(unstampedText);
            else showToast('✅ បានដោះឧបករណ៍! ឧបករណ៍ចាស់ឈប់ប្រើ Key ពេលពិនិត្យលើកក្រោយ ហើយឧបករណ៍ថ្មីអាច Activate បានឥឡូវ។');
        } else if (sent.outcome === 'unknown') {
            alert(RELEASE_PENDING_TEXT);
        } else {
            alert(sent.outcome === 'refused' ? 'ដោះឧបករណ៍មិនបានទេ! សូមប្រាកដថា Firebase Rules ថ្មីត្រូវបាន Publish រួច រួចសាកល្បងម្តងទៀត។'
                : sent.outcome === 'unsent' ? 'ដោះឧបករណ៍មិនបានទេ! មិនទាន់ផ្ញើអ្វីទៅ Server ទេ (អ៊ីនធឺណិត ឬ Session Login) ➜ សូមពិនិត្យអ៊ីនធឺណិត ហើយសាកល្បងម្តងទៀត។'
                    : 'ដោះឧបករណ៍មិនបានទេ! Server បដិសេធ (HTTP ' + (sent.status || '?') + ') ➜ សូម Refresh ឬ Login ម្តងទៀត ហើយសាកល្បងម្តងទៀត។');
            return;
        }
        refreshKeyList();
    } finally {
        releaseKeySeat.busy = false;
    }
}

async function patchLicenseViaRest(operation, database, body, isCurrent) {
    const base = databaseUrlOf(database);
    const user = operation && operation.user;
    if (!base || !isFirebaseDatabaseHost(base) || !user || typeof user.getIdToken !== 'function' || typeof fetch !== 'function') {
        return { outcome: 'unsent', error: new Error('REST write unavailable') };
    }
    let token;
    try {
        token = await withTimeout(Promise.resolve().then(() => user.getIdToken()), 15000, 'Release token timed out');
    } catch (e) {
        return { outcome: 'unsent', error: e };
    }
    if (!isCurrent()) return { outcome: 'stale' };
    let out;
    try {
        const keyIds = [...new Set(Object.keys(body).map((path) => path.split('/')[2]))];
        for (const id of keyIds) {
            await requireLegacySeat({ database, current: isCurrent }, id);
            if (!isCurrent()) return { outcome: 'stale' };
        }
        out = await fetchWithTimeout(base + '/.json?auth=' + encodeURIComponent(token),
            { method: 'PATCH', cache: 'no-store', body: JSON.stringify(body) }, 15000, 'Release timed out',
            (r) => Promise.resolve().then(() => r.text()).catch(() => ''));
    } catch (e) {
        return { outcome: 'unknown', error: e };
    }
    const status = out.res.status;
    if (out.res.ok) return { outcome: 'applied', status };
    if (status >= 500) return { outcome: 'unknown', status };
    return { outcome: /permission[_ ]denied/i.test(String(out.body || '')) ? 'refused' : 'failed', status };
}

function readKeyReleaseViaRest(appPaths, keyId, database) {
    const base = databaseUrlOf(database);
    if (!base || !isFirebaseDatabaseHost(base) || typeof fetch !== 'function') return Promise.reject(new Error('REST read unavailable'));
    const read = (path) => fetchWithTimeout(base + path + '.json', { cache: 'no-store' }, 10000, 'Release read-back timed out',
        (r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))).then((out) => (out.body === undefined ? null : out.body));
    return Promise.all(appPaths.map((p) => {
        const node = '/' + encodeURIComponent(p) + '/' + encodeURIComponent(keyId);
        return Promise.all([read('/license_seats' + node), read('/license_keys' + node + '/releasedAt')])
            .then((values) => ({ path: p, seats: values[0], releasedAt: values[1] }));
    }));
}

let extendTargetId = null;

const ADMIN_WRITE_PENDING_TEXT = '⏳ ការកែមិនទាន់បញ្ជាក់ទេ (អ៊ីនធឺណិតយឺត ឬដាច់)។ វាអាចនឹងចុះដោយស្វ័យប្រវត្តិពេលភ្ជាប់វិញ — សូមចុច 🔄 Refresh មើលបញ្ជី Key មុនធ្វើម្តងទៀត។';
const RELEASE_PENDING_TEXT = '⏳ មិនទាន់បញ្ជាក់ថាការដោះឧបករណ៍បានចុះឬនៅទេ (អ៊ីនធឺណិតយឺត ឬដាច់)។ សំណើនេះមិនផ្ញើម្តងទៀតដោយស្វ័យប្រវត្តិទេ — សូមចុច 🔄 Refresh មើលបញ្ជី Key មុនដោះម្តងទៀត។';

function armAdminLateWrite(write, isCurrent, onLanded) {
    Promise.resolve(write).then((value) => {
        if (!isCurrent()) return;
        onLanded(value);
        refreshKeyList();
    }, () => {
        if (!isCurrent()) return;
        refreshKeyList();
    });
}

function openExtendModal(id) {
    extendTargetId = id;
    document.getElementById('extendDaysInput').value = 30;
    openModalHelper('extendModal');
    refreshExtendPreview();
}

function databaseUrlOf(database) {
    const url = database && database.app && database.app.options ? database.app.options.databaseURL : '';
    return url ? String(url).replace(/\/+$/, '') : '';
}

async function readExpiresAtViaRest(appPath, keyId, database) {
    const base = databaseUrlOf(database);
    if (!base || !isFirebaseDatabaseHost(base) || typeof fetch !== 'function') throw new Error('REST read unavailable');
    const out = await fetchWithTimeout(base + '/license_keys/' + encodeURIComponent(appPath) + '/' + encodeURIComponent(keyId) + '/expiresAt.json',
        { cache: 'no-store' }, 10000, 'Extend read-back timed out', (r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))));
    return out.body;
}

async function confirmExtendKey() {
    if (confirmExtendKey.busy) return;
    confirmExtendKey.busy = true;
    try {
        const operation = captureSensitiveSession(true);
        const operationDb = db;
        if (!operation || !operationDb) return;
        const targetId = extendTargetId;
        const row = keyListCache.find((r) => r.id === targetId);
        if (!row) { closeModal('extendModal'); return; }
        const days = parseFloat(document.getElementById('extendDaysInput').value);
        if (isNaN(days) || days <= 0) { alert('សុពលភាពត្រូវធំជាង 0 ថ្ងៃ!'); return; }
        if (await routeSecureSeatLifecycle(targetId, 'extend', days)) return;
        const timeSynced = await waitForServerTimeSync(15000);
        if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
        const clock = captureKeygenClock();
        if (!timeSynced || !clock) {
            alert('មិនអាចផ្ទៀងផ្ទាត់ម៉ោង Server បានទេ! សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត ហើយសាកល្បងម្តងទៀត។');
            return;
        }
        const addMs = Math.round(days * 86400000);
        const from = clock.now;
        const isCurrent = () => adminOperationIsCurrent(operation) && db === operationDb;
        const extendPath = async (p) => {
            await requireLegacySeat({ database: operationDb, current: isCurrent }, targetId);
            if (!isCurrent() || !keygenClockIsCurrent(clock)) return Promise.reject(Object.assign(new Error('Extend clock changed'), { extendOutcome: 'clock' }));
            const shown = row.perApp && row.perApp[p] ? row.perApp[p].expiresAt : undefined;
            let outcome = 'missing';
            return fb.runTransaction(fb.ref(operationDb, `license_keys/${p}/${targetId}/expiresAt`), (current) => {
                if (!isCurrent() || !keygenClockIsCurrent(clock)) { outcome = 'clock'; return; }
                if (current === null || current === undefined) { outcome = 'missing'; return null; }
                if (typeof current !== 'number' || current !== shown) { outcome = 'changed'; return; }
                outcome = 'extended';
                return Math.floor(Math.max(current, from)) + addMs;
            }).then((result) => {
                const value = result && result.committed && result.snapshot ? result.snapshot.val() : null;
                if (outcome === 'extended' && typeof value === 'number' && value > 0) return value;
                throw Object.assign(new Error('Extend ' + outcome), { extendOutcome: outcome });
            }, () => {
                const expected = typeof shown === 'number' ? Math.floor(Math.max(shown, from)) + addMs : NaN;
                return readExpiresAtViaRest(p, targetId, operationDb).then((value) => {
                    if (value === expected) return value;
                    const settled = value === shown ? 'failed' : 'unknown';
                    throw Object.assign(new Error('Extend ' + settled), { extendOutcome: settled });
                }, () => {
                    throw Object.assign(new Error('Extend unknown'), { extendOutcome: 'unknown' });
                });
            });
        };
        let write = null;
        try {
            write = Promise.allSettled(row.paths.map(extendPath));
            const results = await withTimeout(write, 15000, 'Update timed out');
            if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
            const failedPaths = row.paths.filter((p, i) => results[i].status === 'rejected');
            const outcomes = results.map((r) => (r.status === 'rejected' && r.reason ? r.reason.extendOutcome : ''));
            if (failedPaths.length === 0) {
                const until = Math.max.apply(null, results.map((r) => r.value));
                showToast('✅ បានបន្ថែមសុពលភាពរួចរាល់! ផុតកំណត់ ៖ ' + new Date(until).toLocaleDateString('km-KH', { timeZone: 'Asia/Phnom_Penh' }));
            } else if (outcomes.some((o) => o === 'unknown')) {
                alert(ADMIN_WRITE_PENDING_TEXT);
            } else if (outcomes.some((o) => o === 'clock')) {
                alert('មិនអាចផ្ទៀងផ្ទាត់ម៉ោង Server បានទេ! សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត ហើយសាកល្បងម្តងទៀត។');
            } else if (outcomes.some((o) => o === 'changed')) {
                alert('⚠️ ថ្ងៃផុតកំណត់របស់ Key នេះត្រូវបានកែពីឧបករណ៍ផ្សេង — បញ្ជីត្រូវបានធ្វើឲ្យស្រស់ សូមពិនិត្យថ្ងៃផុតកំណត់ ហើយបន្ថែមម្តងទៀត។'
                    + (failedPaths.length < row.paths.length ? ' (App ដែលនៅខ្វះ ៖ ' + failedPaths.join(', ') + ')' : ''));
            } else if (outcomes.every((o) => o === 'missing')) {
                alert('⚠️ Key នេះលែងមានលើ Server — គ្មានការផ្លាស់ប្តូរ។');
            } else if (failedPaths.length < row.paths.length) {
                alert(`⚠️ ជោគជ័យមិនពេញលេញ! សូមសាកល្បងម្តងទៀតសម្រាប់ App: ${failedPaths.join(', ')}`);
            } else {
                alert('មិនអាចធ្វើបច្ចុប្បន្នភាពបានទេ!');
            }
            if (extendTargetId === targetId) closeModal('extendModal');
            refreshKeyList();
        } catch (e) {
            if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
            if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'confirmExtendKey' });
            if (extendTargetId === targetId) closeModal('extendModal');
            if (write && e && e.message === 'Update timed out') {
                armAdminLateWrite(write, isCurrent, (late) => {
                    if (late.every((r) => r.status !== 'rejected')) showToast('✅ បានបន្ថែមសុពលភាពរួចរាល់ (ចុះយឺត)!');
                });
                alert(ADMIN_WRITE_PENDING_TEXT);
                return;
            }
            alert('មិនអាចធ្វើបច្ចុប្បន្នភាពបានទេ!');
            refreshKeyList();
        }
    } finally {
        confirmExtendKey.busy = false;
    }
}

const NOTICE_TITLE_MAX = 120;
const NOTICE_BODY_MAX = 600;
const NOTICE_KEEP_MAX = 20;
const NOTICE_KIND_LABELS = { notice: '📢 សេចក្តីប្រកាស', maintenance: '🛠️ ការថែទាំប្រព័ន្ធ' };
const NOTICE_ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
const NOTICE_SEND_LABEL = '📨 ផ្ញើដំណឹង';
const ZOEW_PUSH_ORIGIN = 'https://zoew.netlify.app';
const NOTICE_PUSH_KICK_TIMEOUT_MS = 8000;
let noticeListCache = [];
let noticeReadFailed = false;
let noticeRefreshOwner = null;
let isSendingNotice = false;
let noticeSendOwner = null;

function noticeBucketPath() {
    return 'license_announcements/' + LICENSE_APP_CODE;
}

function cleanNoticeText(value) {
    return String(value == null ? '' : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
}

function buildNoticePayload(kind, title, body, at) {
    if (!Object.prototype.hasOwnProperty.call(NOTICE_KIND_LABELS, kind)) return { error: 'kind' };
    const cleanTitle = cleanNoticeText(title);
    const cleanBody = cleanNoticeText(body);
    if (!cleanTitle) return { error: 'title-empty' };
    if (cleanTitle.length > NOTICE_TITLE_MAX) return { error: 'title-long', length: cleanTitle.length };
    if (cleanBody.length > NOTICE_BODY_MAX) return { error: 'body-long', length: cleanBody.length };
    if (typeof at !== 'number' || !isFinite(at) || at <= 0) return { error: 'at' };
    const payload = { kind: kind, title: cleanTitle, at: Math.floor(at) };
    if (cleanBody) payload.body = cleanBody;
    return { payload: payload };
}

function noticeErrorMessage(built) {
    if (built.error === 'title-empty') return 'សូមវាយចំណងជើងដំណឹង!';
    if (built.error === 'title-long') return 'ចំណងជើងវែងពេក ៖ ' + built.length + ' តួ (ដល់ ' + NOTICE_TITLE_MAX + ' តួ)!';
    if (built.error === 'body-long') return 'ខ្លឹមសារវែងពេក ៖ ' + built.length + ' តួ (ដល់ ' + NOTICE_BODY_MAX + ' តួ)!';
    if (built.error === 'at') return 'មិនអាចអានម៉ោងបានទេ! សូម Refresh ហើយសាកល្បងម្តងទៀត។';
    return 'សូមជ្រើសប្រភេទដំណឹង!';
}

function newNoticeId(at) {
    const stamp = String(Math.floor(at)).padStart(13, '0').slice(-13);
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    let tail = '';
    for (let i = 0; i < bytes.length; i++) tail += NOTICE_ID_ALPHABET.charAt(bytes[i] % NOTICE_ID_ALPHABET.length);
    return 'n' + stamp + tail;
}

function noticeIdsToTrim(existingIds, keepMax) {
    const ids = (Array.isArray(existingIds) ? existingIds : []).filter((id) => typeof id === 'string').sort();
    const excess = ids.length - (keepMax - 1);
    return excess > 0 ? ids.slice(0, excess) : [];
}

function noticeRowsOf(raw) {
    if (!raw || typeof raw !== 'object') return [];
    return Object.keys(raw).filter((id) => raw[id] && typeof raw[id] === 'object').sort().reverse().map((id) => ({
        id: id,
        kind: String(raw[id].kind || ''),
        title: String(raw[id].title || ''),
        body: String(raw[id].body || ''),
        at: typeof raw[id].at === 'number' ? raw[id].at : 0
    }));
}

function kickNoticePush() {
    try {
        return fetchWithTimeout(ZOEW_PUSH_ORIGIN + '/.netlify/functions/push?op=kick', {
            method: 'POST',
            mode: 'no-cors',
            cache: 'no-store'
        }, NOTICE_PUSH_KICK_TIMEOUT_MS, 'Notice push kick timed out').then(() => true, () => false);
    } catch (e) {
        return Promise.resolve(false);
    }
}

function setNoticeSendBusy(busy) {
    const btn = document.getElementById('noticeSendBtn');
    if (!btn) return;
    btn.disabled = !!busy;
    btn.textContent = busy ? '⏳ កំពុងផ្ញើ...' : NOTICE_SEND_LABEL;
}

async function refreshNoticeList() {
    const list = document.getElementById('noticeListBody');
    const operationDb = db;
    if (!list || !operationDb) return;
    const myGeneration = keyListSessionGeneration;
    const refreshOwner = {};
    noticeRefreshOwner = refreshOwner;
    list.innerHTML = '<li class="notice-empty">កំពុងផ្ទុក...</li>';
    try {
        const snap = await withTimeout(fb.get(fb.ref(operationDb, noticeBucketPath())), 15000, 'Notice list timed out');
        if (myGeneration !== keyListSessionGeneration || db !== operationDb || noticeRefreshOwner !== refreshOwner) return;
        noticeReadFailed = false;
        noticeListCache = noticeRowsOf(snap.exists() ? snap.val() : null);
    } catch (e) {
        if (myGeneration !== keyListSessionGeneration || db !== operationDb || noticeRefreshOwner !== refreshOwner) return;
        console.error(e);
        noticeReadFailed = true;
        noticeListCache = [];
    }
    renderNoticeList();
}

function renderNoticeList() {
    const list = document.getElementById('noticeListBody');
    if (!list) return;
    if (noticeReadFailed) {
        list.innerHTML = '<li class="notice-empty">⚠️ អានបញ្ជីដំណឹងមិនបាន — សូមប្រាកដថា Firebase Rules ថ្មីត្រូវបាន Publish រួច ហើយពិនិត្យអ៊ីនធឺណិត</li>';
        return;
    }
    if (!noticeListCache.length) {
        list.innerHTML = '<li class="notice-empty">មិនទាន់មានដំណឹងដែលបានផ្ញើ</li>';
        return;
    }
    list.innerHTML = noticeListCache.map((row) => `<li class="notice-item">
            <div class="notice-head">
                <span class="badge badge-scope">${escapeHtml(NOTICE_KIND_LABELS[row.kind] || row.kind)}</span>
                <span class="notice-title">${escapeHtml(row.title)}</span>
            </div>
            ${row.body ? `<div class="notice-body">${escapeHtml(row.body)}</div>` : ''}
            <div class="notice-meta">
                <span>${escapeHtml(row.at > 0 ? new Date(row.at).toLocaleString('km-KH', { timeZone: 'Asia/Phnom_Penh' }) : '-')}</span>
                <button class="btn-mini" data-notice-id="${escapeHtml(row.id)}" data-action="delete-notice">🗑️ លុប</button>
            </div>
        </li>`).join('');
}

async function sendNotice() {
    if (isSendingNotice) return;
    const operation = captureSensitiveSession(true);
    const operationDb = db;
    if (!operation || !operationDb) { alert('សូមចូលប្រព័ន្ធសិន!'); return; }
    const kindEl = document.getElementById('noticeKindInput');
    const titleEl = document.getElementById('noticeTitleInput');
    const bodyEl = document.getElementById('noticeBodyInput');
    const built = buildNoticePayload(kindEl ? kindEl.value : '', titleEl ? titleEl.value : '', bodyEl ? bodyEl.value : '', getServerNow());
    if (!built.payload) { alert(noticeErrorMessage(built)); return; }
    if (!confirm('ផ្ញើដំណឹងនេះទៅ ZoeW គ្រប់ឧបករណ៍?\n\n' + NOTICE_KIND_LABELS[built.payload.kind] + ' ៖ ' + built.payload.title)) return;
    if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
    const bucket = noticeBucketPath();
    const owner = {};
    noticeSendOwner = owner;
    isSendingNotice = true;
    setNoticeSendBusy(true);
    let write = null;
    let writeFailed = false;
    let writeStarted = false;
    try {
        const timeSynced = await waitForServerTimeSync(15000);
        if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
        const clock = captureKeygenClock();
        if (!timeSynced || !clock) throw Object.assign(new Error('Notice clock unverified'), { code: 'clock-unverified' });
        const payload = { ...built.payload, at: Math.floor(clock.now) };
        const id = newNoticeId(payload.at);
        const snap = await withTimeout(fb.get(fb.ref(operationDb, bucket)), 15000, 'Notice read timed out');
        if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
        if (!keygenClockIsCurrent(clock)) throw Object.assign(new Error('Notice clock changed'), { code: 'clock-unverified' });
        const updates = {};
        noticeIdsToTrim(snap.exists() ? Object.keys(snap.val() || {}) : [], NOTICE_KEEP_MAX)
            .forEach((oldId) => { updates[bucket + '/' + oldId] = null; });
        updates[bucket + '/' + id] = payload;
        write = retryAsync(() => {
            if (!adminOperationIsCurrent(operation) || db !== operationDb) return Promise.reject(Object.assign(new Error('Notice send session changed'), { noRetry: true }));
            if (!keygenClockIsCurrent(clock)) return Promise.reject(Object.assign(new Error('Notice clock changed'), { noRetry: true, code: 'clock-unverified' }));
            writeStarted = true;
            return fb.update(fb.ref(operationDb), updates);
        }, 3, 1000);
        write.catch(() => { writeFailed = true; });
        await withTimeout(write, 15000, 'Notice send timed out');
        if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
        if (titleEl) titleEl.value = '';
        if (bodyEl) bodyEl.value = '';
        showToast('✅ បានផ្ញើដំណឹង! ZoeW នឹងឃើញវាក្នុងផ្ទាំង 🔔 ហើយទូរស័ព្ទដែលបើកការជូនដំណឹងនឹងលោតភ្លាម');
        kickNoticePush();
        refreshNoticeList();
    } catch (e) {
        if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
        if (e && e.code === 'clock-unverified') {
            alert(writeStarted
                ? '⏳ ការផ្ញើមិនទាន់បញ្ជាក់ទេ។ ម៉ោង Server ត្រូវការផ្ទៀងផ្ទាត់ឡើងវិញ។ សូមចុច 🔄 Refresh មើលបញ្ជី មុនផ្ញើម្តងទៀត។'
                : 'មិនអាចផ្ទៀងផ្ទាត់ម៉ោង Server បានទេ! សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត ហើយសាកល្បងម្តងទៀត។');
            return;
        }
        console.error(e);
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'sendNotice' });
        if (write && !writeFailed) {
            write.then(() => {
                if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
                showToast('✅ ដំណឹងដែលរង់ចាំ ត្រូវបានផ្ញើរួចហើយ!');
                kickNoticePush();
                refreshNoticeList();
            }, () => {});
            alert('⏳ ការផ្ញើមិនទាន់បញ្ជាក់ទេ (អ៊ីនធឺណិតយឺត ឬដាច់)។ ដំណឹងអាចនឹងផ្ញើដោយស្វ័យប្រវត្តិពេលភ្ជាប់វិញ — សូមចុច 🔄 Refresh មើលបញ្ជីខាងក្រោម មុនផ្ញើម្តងទៀត។');
        } else {
            alert('ផ្ញើដំណឹងមិនបានទេ! សូមប្រាកដថា Firebase Rules ថ្មីត្រូវបាន Publish រួច ហើយពិនិត្យអ៊ីនធឺណិត រួចសាកល្បងម្តងទៀត។');
        }
    } finally {
        if (noticeSendOwner === owner) {
            noticeSendOwner = null;
            isSendingNotice = false;
            setNoticeSendBusy(false);
        }
    }
}

async function deleteNotice(id) {
    const operation = captureSensitiveSession(true);
    const operationDb = db;
    if (!operation || !operationDb) return;
    const row = noticeListCache.find((r) => r.id === id);
    if (!row) return;
    if (!confirm('លុបដំណឹង «' + row.title + '»?\n\nZoeW នឹងលែងបង្ហាញវា ពេលទាញលើកក្រោយ។')) return;
    try {
        await withTimeout(retryAsync(() => adminOperationIsCurrent(operation) && db === operationDb
            ? fb.set(fb.ref(operationDb, noticeBucketPath() + '/' + row.id), null)
            : Promise.reject(Object.assign(new Error('Notice delete session changed'), { noRetry: true })), 3, 1000), 15000, 'Notice delete timed out');
        if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
        showToast('✅ បានលុបដំណឹង!');
        refreshNoticeList();
    } catch (e) {
        if (!adminOperationIsCurrent(operation) || db !== operationDb) return;
        console.error(e);
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'deleteNotice' });
        alert('លុបដំណឹងមិនបានទេ! សូមពិនិត្យអ៊ីនធឺណិត រួចសាកល្បងម្តងទៀត។');
    }
}

const SB_ADMIN_CONFIG_KEY = 'zoekeygen_supabase_v1';
const SB_ADMIN_TIMEOUT_MS = 15000;
const SB_ADMIN_PAGE_ROWS = 500;
const SB_ADMIN_LIST_MAX_PAGES = 200;
const SB_DEVICES_PATH = '/rest/v1/member_devices?select=tenant_id,serial,user_id,model,platform,last_seen&order=tenant_id.asc,serial.asc';
const SB_DEVICE_LIVE_MS = 10 * 60 * 1000;
const SB_DEVICE_RECENT_MS = 24 * 60 * 60 * 1000;
const SB_ACTIVITY_REFRESH_MS = 60 * 1000;
const SB_ACTIVITY_STALE_MS = 50 * 1000;
const SB_LIVE_LABELS = { on: 'កំពុងប្រើ', day: 'ប្រើក្នុង ២៤ ម៉ោង', off: 'មិនបានប្រើលើស ២៤ ម៉ោង', none: 'មិនទាន់មានឧបករណ៍', unknown: 'អានឧបករណ៍មិនបាន' };
const SB_INVITE_VALID_HOURS = 168;
const SB_RESET_VALID_HOURS = 24;
const SB_TENANT_DAYS_MAX = 3650;
const SB_BRANCH_CODE_RE = /^[A-Za-z0-9_-]{1,32}$/;
const SB_RESTORE_MODES = { palm: 'ZTO Palm', cookie: 'ZTO Cookie', local: 'Sheet / គ្មាន ZTO' };
const SB_RESTORE_MODE_HINTS = { palm: 'ហាង Login គណនី ZTO ក្នុង App', cookie: 'ប្រើ Cookie Sync ពី Windows', local: 'Google Sheet ឬមិនប្រើ API ស្វែងរក' };
const SB_RESTORE_EPOCH_MAX = 9007199254740989;
const SB_ADMIN_MISSING_RPC_TEXT = 'Supabase មិនទាន់មានមុខងារនេះទេ (migration ថ្មីមិនទាន់អនុវត្ត) — សូមរង់ចាំបន្តិច ឬពិនិត្យ Supabase ➜ Integrations ➜ GitHub!';
const SB_ADMIN_ERROR_TEXT = {
    'branch-taken': 'លេខសាខានេះមានហាងផ្សេងប្រើរួច!',
    'tenant-invalid': 'ឈ្មោះហាង ឬលេខសាខាមិនត្រឹមត្រូវ (លេខសាខា ៖ អក្សរ/លេខ ១–៣២ តួ)!',
    'expires-invalid': 'ថ្ងៃផុតកំណត់ត្រូវនៅអនាគត!',
    'tenant-inactive': 'ហាងនេះផុតកំណត់ ឬត្រូវបានបិទ — សូមពន្យារ ឬបើកវាសិន!',
    'tenant-not-found': 'រកហាងនេះមិនឃើញ!',
    'tenant-changed': 'ហាងនេះត្រូវបានកែពីឧបករណ៍ផ្សេង ឬសំណើមុនបានសម្រេចរួច — បញ្ជីត្រូវបានធ្វើបច្ចុប្បន្នភាព សូមពិនិត្យថ្ងៃផុតកំណត់មុនពន្យារម្តងទៀត!',
    'extend-invalid': 'ចំនួនថ្ងៃពន្យារមិនត្រឹមត្រូវ!',
    'member-not-found': 'រកឈ្មោះគណនីនេះមិនឃើញ!',
    'last-owner': 'មិនអាចដកម្ចាស់ចុងក្រោយបានទេ — សូមបន្ថែមម្ចាស់ហាងម្នាក់ទៀតសិន!',
    'invite-invalid': 'ការកំណត់កូដអញ្ជើញមិនត្រឹមត្រូវ!',
    'reset-invalid': 'ការកំណត់កូដប្តូរពាក្យសម្ងាត់មិនត្រឹមត្រូវ!',
    'restore-mode-invalid': 'សូមជ្រើសរបៀបស្តារ (ZTO Palm · ZTO Cookie · Sheet / គ្មាន ZTO)!',
    'restore-scope-invalid': 'Supabase URL ដែល ZoeKeyGen ប្រើ មិនត្រឹមត្រូវសម្រាប់ការកំណត់ស្តារ — សូមចាកចេញ ហើយចូល Supabase ម្តងទៀតជាមួយ https://<project>.supabase.co!',
    'policy-changed': 'ការកំណត់ស្តាររបស់ហាងនេះត្រូវបានកែពីឧបករណ៍ផ្សេង — បញ្ជីត្រូវបានធ្វើបច្ចុប្បន្នភាព សូមពិនិត្យ ហើយកែម្តងទៀត!',
    'forbidden': 'គណនីនេះមិនមែន Admin របស់ Supabase ទេ (តារាង platform_admins)!',
    'zto-palm-route:store-missing': 'Supabase មិនទាន់មាន secret ឃ្លាំង ZTO Palm ទេ — សូមកំណត់ private.set_zto_palm_store_secret_hash() សិន!',
    'zto-palm-route:changed': 'ផ្លូវ ZTO Palm ត្រូវបានប្តូរពីឧបករណ៍ផ្សេង — បានធ្វើបច្ចុប្បន្នភាព សូមពិនិត្យ ហើយសម្រេចម្តងទៀត!',
    'zto-palm-route:netlify-not-ready': 'Netlify មិនទាន់ភ្ជាប់ឃ្លាំង ZTO Palm រួមទេ (ZTO_PALM_STORE_SECRET ឬ deploy ថ្មី) — ផ្លូវ ZTO Palm មិនប្តូរ!',
    'zto-palm-route:edge-not-ready': 'Function នៅ Singapore មិនទាន់ deploy ឬមិនទាន់មាន secret ឃ្លាំងទេ — App នៅ Netlify ដដែល!',
    'zto-palm-route:secrets-differ': 'Secret ZTO របស់ Netlify និង Singapore មិនដូចគ្នាទាំងស្រុងទេ — សូមដាក់ឲ្យដូចគ្នាសិន · ផ្លូវ ZTO Palm មិនប្តូរ!',
    'zto-palm-route:netlify-not-copied': 'Netlify មិនទាន់ចម្លង Login ZTO ពី Netlify Blobs ទៅឃ្លាំងរួមរួចទេ — សូមរង់ចាំ ២ នាទី ហើយសាកម្តងទៀត · App នៅ Netlify ដដែល!'
};
const SB_PALM_NETLIFY_PROBE = 'https://zoew.netlify.app/.netlify/functions/zto-order-detail?zoe-probe=1';
const SB_PALM_EDGE_PROBE_PATH = '/functions/v1/zto-order-detail?zoe-probe=1';

function sbPalmProbeUrls(session) {
    return [SB_PALM_NETLIFY_PROBE, session.url + SB_PALM_EDGE_PROBE_PATH];
}
const SB_PALM_ROUTE_NAMES = { edge: 'Singapore (Supabase Edge)', netlify: 'Netlify (អាមេរិក)' };
const SB_PALM_PROBE_TIMEOUT_MS = 20000;
const SB_PALM_COPY_TRIES = 3;
const SB_PALM_COPY_GAP_MS = 4000;
let sbPalmRouteState = null;
let sbPalmRouteRead = false;
let sbPalmRouteSets = 0;
let sbPalmLive = null;
let sbPalmSwitching = null;
const SB_ADMIN_IDLE_MS = 15 * 60 * 1000;
let sbAdminSession = null;
let sbAdminLastUseAt = 0;
let sbAdminGeneration = 0;
let sbAdminRefreshOwner = null;
let sbAdminBusy = false;
let sbTenantCache = [];
let sbMemberCache = [];
let sbDeviceCache = [];
let sbDeviceReadFailed = false;
let sbServerClockOffset = null;
let sbActivityReadAt = 0;
let sbActivityReadServerAt = 0;
let sbActivityRefreshFailed = false;
let sbActivityOwner = null;
let sbListPressed = false;
let sbListRenderHeld = false;
let sbMemberReadFailed = false;
let sbTenantReadFailed = false;
let sbPolicyCache = {};
let sbPolicyReadFailed = false;
let sbPolicyRpcMissing = false;
let sbLastInvite = null;
let sbLastResetCode = '';

function sbAdminJwtRole(key) {
    const parts = String(key || '').split('.');
    if (parts.length !== 3) return '';
    try {
        const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((parts[1].length + 3) % 4);
        const claims = JSON.parse(atob(b64));
        return claims && typeof claims.role === 'string' ? claims.role : '';
    } catch (e) {
        return '';
    }
}

function sbAdminConfigProblem(url, key) {
    let parsed;
    try { parsed = new URL(url); } catch (e) { return 'Supabase URL មិនត្រឹមត្រូវ!'; }
    const local = parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
    if ((parsed.protocol !== 'https:' && !local) || (parsed.pathname !== '/' && parsed.pathname !== '') || parsed.search || parsed.hash || parsed.username || parsed.password) {
        return 'Supabase URL ត្រូវជា https://<project>.supabase.co (គ្មាន path)!';
    }
    if (!key) return 'សូមបញ្ចូល Publishable key!';
    if (/^sb_secret_/i.test(key) || sbAdminJwtRole(key) === 'service_role') {
        return 'ហាមដាក់ Secret key (sb_secret_… ឬ service_role) ទីនេះដាច់ខាត! សូមប្រើ Publishable key ហើយ Rotate Secret key ដែលលេចនោះ។';
    }
    return '';
}

function restoreSbAdminConfig() {
    let saved = null;
    try { saved = JSON.parse(safeStoreGet(appLocalStore, SB_ADMIN_CONFIG_KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved || typeof saved !== 'object') return;
    const fields = { sbAdminUrlInput: saved.url, sbAdminKeyInput: saved.key, sbAdminEmailInput: saved.email };
    Object.keys(fields).forEach((id) => {
        const el = document.getElementById(id);
        if (el && typeof fields[id] === 'string' && !el.value) el.value = fields[id];
    });
}

function sbInputValue(id) {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
}

async function sbAdminRequest(session, path, method, body) {
    const headers = { apikey: session.key, 'Content-Type': 'application/json', Accept: 'application/json' };
    if (session.token) headers.Authorization = 'Bearer ' + session.token;
    const init = { method: method, headers: headers, cache: 'no-store', credentials: 'omit', redirect: 'error' };
    if (body !== undefined) init.body = JSON.stringify(body);
    const out = await fetchWithTimeout(session.url + path, init, SB_ADMIN_TIMEOUT_MS, 'Supabase request timed out', (res) => res.text());
    let parsed = null;
    try { parsed = out.body ? JSON.parse(out.body) : null; } catch (e) { parsed = null; }
    return { ok: !!out.res.ok, status: out.res.status, body: parsed };
}

async function sbAdminList(session, path) {
    const rows = [];
    for (let page = 0; page < SB_ADMIN_LIST_MAX_PAGES; page++) {
        const out = await sbAdminRequest(session, path + '&limit=' + SB_ADMIN_PAGE_ROWS + '&offset=' + rows.length, 'GET');
        if (!out.ok || !Array.isArray(out.body)) return out;
        if (!out.body.length) return { ok: true, status: out.status, body: rows };
        for (const row of out.body) rows.push(row);
        if (!sbAdminIsCurrent(session)) return { ok: false, status: 0, body: null };
    }
    return { ok: false, status: 0, body: null };
}

function sbAdminIsCurrent(session) {
    return !!session && sbAdminSession === session && adminOwnerIsCurrent(session.operation);
}

function sbAdminErrorText(result) {
    if (result && result.status === 401) return 'Session Supabase ផុតកំណត់ — សូមចូល Supabase ម្តងទៀត!';
    const code = result && result.body && typeof result.body.message === 'string' ? result.body.message : '';
    if (Object.prototype.hasOwnProperty.call(SB_ADMIN_ERROR_TEXT, code)) return SB_ADMIN_ERROR_TEXT[code];
    if (result && result.body && result.body.code === 'PGRST202') return SB_ADMIN_MISSING_RPC_TEXT;
    return 'Supabase បដិសេធ (' + (code || (result ? result.status : '?')) + ')';
}

function setSbAdminBusy(busy) {
    ['sbAdminLoginBtn', 'sbCreateTenantBtn', 'sbIssueResetBtn', 'sbAdminRefreshBtn'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.disabled = !!busy;
    });
    renderSbPalmRoute(!!busy);
    document.querySelectorAll('#sbTenantListBody button').forEach((el) => { el.disabled = !!busy; });
}

async function sbAdminWrite(session, action) {
    if (sbAdminBusy || !sbAdminIsCurrent(session)) return;
    const generation = sbAdminGeneration;
    sbAdminBusy = true;
    setSbAdminBusy(true);
    try {
        return await action();
    } finally {
        if (generation === sbAdminGeneration) {
            sbAdminBusy = false;
            setSbAdminBusy(false);
        }
    }
}

async function sbAdminRpc(session, fn, args) {
    const result = await sbAdminRequest(session, '/rest/v1/rpc/' + fn, 'POST', args);
    if (result.status === 401 && sbAdminIsCurrent(session)) sbAdminReset(true);
    return result;
}

async function sbAdminLogin(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    if (sbAdminBusy) return;
    const operation = captureSensitiveSession(true);
    if (!operation) { alert('សូមចូលប្រព័ន្ធសិន!'); return; }
    const typedUrl = sbInputValue('sbAdminUrlInput').replace(/\/+$/, '');
    const key = sbInputValue('sbAdminKeyInput');
    const email = sbInputValue('sbAdminEmailInput').toLowerCase();
    const passEl = document.getElementById('sbAdminPasswordInput');
    const password = passEl ? String(passEl.value || '') : '';
    const problem = sbAdminConfigProblem(typedUrl, key);
    if (problem) { alert(problem); return; }
    const url = new URL(typedUrl).origin;
    if (!email || !password) { alert('សូមបញ្ចូលអ៊ីមែល និងពាក្យសម្ងាត់ Admin របស់ Supabase!'); return; }
    safeStoreSet(appLocalStore, SB_ADMIN_CONFIG_KEY, JSON.stringify({ url: url, key: key, email: email }));
    const generation = ++sbAdminGeneration;
    sbAdminBusy = true;
    setSbAdminBusy(true);
    try {
        const login = await sbAdminRequest({ url: url, key: key, token: '' }, '/auth/v1/token?grant_type=password', 'POST', { email: email, password: password });
        if (passEl) passEl.value = '';
        if (!adminOwnerIsCurrent(operation) || generation !== sbAdminGeneration) return;
        if (!login.ok || !login.body || typeof login.body.access_token !== 'string') {
            alert(login.status === 400 ? 'អ៊ីមែល ឬពាក្យសម្ងាត់ Admin មិនត្រឹមត្រូវ!' : 'ចូល Supabase មិនបាន (' + login.status + ')');
            return;
        }
        const session = { url: url, key: key, token: login.body.access_token, operation: operation };
        const admins = await sbAdminRequest(session, '/rest/v1/platform_admins?select=user_id', 'GET');
        if (!adminOwnerIsCurrent(operation) || generation !== sbAdminGeneration) return;
        if (!admins.ok || !Array.isArray(admins.body) || admins.body.length !== 1) {
            alert(SB_ADMIN_ERROR_TEXT.forbidden);
            return;
        }
        sbAdminSession = session;
        sbAdminLastUseAt = keygenIdleStamp();
        refreshKgStatus();
        const panel = document.getElementById('sbAdminPanel');
        if (panel) panel.classList.remove('hidden');
        const logoutBtn = document.getElementById('sbAdminLogoutBtn');
        if (logoutBtn) logoutBtn.classList.remove('hidden');
        const loginBtn = document.getElementById('sbAdminLoginBtn');
        if (loginBtn) loginBtn.classList.add('hidden');
        const adminForm = document.getElementById('sbAdminForm');
        if (adminForm) adminForm.classList.add('hidden');
        showToast('✅ ចូល Supabase ជា Admin រួចរាល់');
        await sbAdminRefresh();
    } catch (e) {
        if (!adminOwnerIsCurrent(operation) || generation !== sbAdminGeneration) return;
        console.error(e);
        alert('ភ្ជាប់ Supabase មិនបានទេ — សូមពិនិត្យ URL និងអ៊ីនធឺណិត!');
    } finally {
        if (passEl) passEl.value = '';
        if (generation === sbAdminGeneration) {
            sbAdminBusy = false;
            setSbAdminBusy(false);
        }
    }
}

function sbAdminReset(expired) {
    closeModal('kgAskModal');
    closeModal('sbInviteModal');
    sbAdminGeneration++;
    sbAdminRefreshOwner = null;
    sbAdminSession = null;
    sbAdminLastUseAt = 0;
    refreshKgStatus();
    sbAdminBusy = false;
    sbTenantCache = [];
    sbMemberCache = [];
    sbDeviceCache = [];
    sbDeviceReadFailed = false;
    sbServerClockOffset = null;
    sbActivityReadAt = 0;
    sbActivityReadServerAt = 0;
    sbActivityRefreshFailed = false;
    sbActivityOwner = null;
    sbListPressed = false;
    sbListRenderHeld = false;
    sbMemberReadFailed = false;
    sbTenantReadFailed = false;
    sbPolicyCache = {};
    sbPolicyReadFailed = false;
    sbPolicyRpcMissing = false;
    sbLastInvite = null;
    sbLastResetCode = '';
    sbPalmRouteState = null;
    sbPalmRouteRead = false;
    sbPalmLive = null;
    sbPalmSwitching = null;
    renderSbPalmRoute(false);
    renderSbLookupTargets();
    const lookupTarget = document.getElementById('setupLookupTenantSelect');
    if (lookupTarget) lookupTarget.value = '';
    lookupSetupGeneration++;
    lastGeneratedSetupLink = '';
    ['setupLinkResultText', 'setupLookupCodeOutput'].forEach((id) => { const el = document.getElementById(id); if (el) el.textContent = ''; });
    const lookupQr = document.getElementById('setupLinkQrContainer');
    if (lookupQr) lookupQr.innerHTML = '';
    setSbAdminBusy(false);
    const body = document.getElementById('sbTenantListBody');
    if (body) body.innerHTML = '';
    const legend = document.getElementById('sbLiveLegend');
    if (legend) legend.textContent = '';
    ['sbInviteResultLabel', 'sbInviteCodeText', 'sbInviteLinkText', 'sbInviteZtoCodeText', 'sbResetCodeText', 'sbPalmRouteText'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = '';
    });
    const ztoKey = document.getElementById('sbInviteZtoKeyInput');
    if (ztoKey) ztoKey.value = '';
    const ztoMode = document.getElementById('sbInviteZtoModeSelect');
    if (ztoMode) ztoMode.value = '';
    const qr = document.getElementById('sbInviteQrContainer');
    if (qr) qr.innerHTML = '';
    ['sbInviteResultBox', 'sbResetResultBox', 'sbAdminPanel', 'sbAdminLogoutBtn'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });
    const loginBtn = document.getElementById('sbAdminLoginBtn');
    if (loginBtn) loginBtn.classList.remove('hidden');
    const adminForm = document.getElementById('sbAdminForm');
    if (adminForm) adminForm.classList.remove('hidden');
    ['sbAdminPasswordInput', 'sbTenantNameInput', 'sbTenantBranchInput', 'sbTenantRestoreModeSelect', 'sbResetUsernameInput'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    if (expired === true) alert('Session Supabase ផុតកំណត់ — សូមចូល Supabase ម្តងទៀត!');
}

function sbAdminRevoke(session) {
    sbAdminRequest(session, '/auth/v1/logout?scope=local', 'POST', {}).catch(() => {});
}

function expireIdleSbAdmin() {
    const session = sbAdminSession;
    if (!session || sbAdminBusy) return false;
    if (keygenIdleElapsed(sbAdminLastUseAt) < SB_ADMIN_IDLE_MS) return false;
    sbAdminReset(false);
    sbAdminRevoke(session);
    showToast('🔒 ចាកចេញពី Supabase Admin ក្រោយមិនប្រើ ១៥ នាទី — សូមចូលម្តងទៀត');
    return true;
}

function sbAdminActivity() {
    if (!sbAdminSession || expireIdleSbAdmin()) return;
    sbAdminLastUseAt = keygenIdleStamp();
}

function sbAdminLogout() {
    const session = sbAdminSession;
    sbAdminReset(false);
    if (session) sbAdminRevoke(session);
}

async function sbAdminRefresh() {
    const session = sbAdminSession;
    if (!session || !sbAdminIsCurrent(session)) return;
    const refreshOwner = {};
    const palmSets = sbPalmRouteSets;
    sbAdminRefreshOwner = refreshOwner;
    sbActivityOwner = refreshOwner;
    const body = document.getElementById('sbTenantListBody');
    if (body) body.innerHTML = '<div class="kg-empty">កំពុងផ្ទុក...</div>';
    let tenants = null;
    let members = null;
    let devices = null;
    let policies = null;
    let clock = null;
    let palmRoute = null;
    try {
        [tenants, members, devices, policies, clock, palmRoute] = await Promise.all([
            sbAdminList(session, '/rest/v1/tenants?select=id,name,branch_code,expires_at,revoked&order=created_at.desc,id.asc'),
            sbAdminList(session, '/rest/v1/tenant_members?select=user_id,tenant_id,username,role&order=created_at.asc,user_id.asc'),
            sbAdminList(session, SB_DEVICES_PATH).catch(() => null),
            sbAdminRequest(session, '/rest/v1/rpc/admin_restore_policies', 'POST', {}).catch(() => null),
            sbAdminRequest(session, '/rest/v1/rpc/zoe_now', 'POST', {}).catch(() => null),
            sbAdminRequest(session, '/rest/v1/rpc/admin_zto_palm_route', 'POST', {}).catch(() => null)
        ]);
    } catch (e) {
        tenants = null;
    }
    if (sbActivityOwner === refreshOwner) sbActivityOwner = null;
    if (!sbAdminIsCurrent(session) || sbAdminRefreshOwner !== refreshOwner) return;
    if (tenants && tenants.status === 401) { sbAdminReset(true); return; }
    const tenantRows = sbAdminRows(tenants);
    const memberRows = sbAdminRows(members);
    sbTenantReadFailed = !tenantRows;
    sbMemberReadFailed = !memberRows;
    sbDeviceReadFailed = !sbApplyDeviceRead(devices, clock);
    sbActivityRefreshFailed = false;
    const policyMap = policies && policies.ok && policies.body && typeof policies.body === 'object' && !Array.isArray(policies.body) ? policies.body : null;
    sbPolicyReadFailed = !policyMap;
    sbPolicyRpcMissing = !policyMap && !!policies && !!policies.body && policies.body.code === 'PGRST202';
    sbPolicyCache = policyMap || {};
    sbTenantCache = tenantRows || [];
    sbMemberCache = memberRows || [];
    if (sbDeviceReadFailed) sbDeviceCache = [];
    if (palmSets === sbPalmRouteSets) {
        sbApplyPalmRoute(palmRoute);
        if (!sbPalmSwitching && sbPalmRouteValid(sbPalmRouteState) && sbPalmRouteState.storeReady) sbPalmLiveCheck(session, palmSets).catch(() => {});
        else sbPalmLive = null;
    }
    renderSbTenantList();
}

function sbPalmRouteValid(body) {
    return !!body && typeof body === 'object' && !Array.isArray(body) && body.v === 1
        && (body.route === 'edge' || body.route === 'netlify') && typeof body.storeReady === 'boolean';
}

function sbApplyPalmRoute(result) {
    sbPalmRouteRead = true;
    sbPalmRouteState = result && result.ok && sbPalmRouteValid(result.body) ? result.body : (result && result.body && result.body.code === 'PGRST202' ? { missing: true } : null);
    renderSbPalmRoute(sbAdminBusy);
}

function sbPalmMark(okay) {
    return okay ? '✅' : '❌';
}

function sbPalmProbeReason(body) {
    return body && typeof body.reason === 'string' && /^[a-z]{1,24}$/.test(body.reason) ? body.reason : 'មិនឆ្លើយ';
}

function sbPalmSideText(name, current, seenAt, index) {
    const live = sbPalmLive;
    if (live && live.checking) return name + ' ⏳';
    if (current) {
        return name + ' ✅' + (Number.isSafeInteger(seenAt) && seenAt > 0
            ? ' ' + new Date(seenAt).toLocaleTimeString('km-KH', { timeZone: 'Asia/Phnom_Penh' }) : '');
    }
    if (!live || !live.bodies) return name + ' ❌';
    const body = live.bodies[index];
    return name + ' ❌ (' + (body && body.probed === true ? 'DB មិនឃើញ probe' : sbPalmProbeReason(body)) + ')';
}

async function sbPalmLiveCheck(session, sets) {
    const owner = {};
    sbPalmLive = { owner, checking: true, bodies: null };
    renderSbPalmRoute(sbAdminBusy);
    const stillOwner = () => sbAdminIsCurrent(session) && !!sbPalmLive && sbPalmLive.owner === owner && sets === sbPalmRouteSets;
    const bodies = await Promise.all(sbPalmProbeUrls(session).map(sbPalmProbeOnce));
    if (!stillOwner()) return;
    const out = await sbAdminRequest(session, '/rest/v1/rpc/admin_zto_palm_route', 'POST', {}).catch(() => null);
    if (!stillOwner()) return;
    sbPalmLive = { owner, checking: false, bodies };
    if (out && out.ok && sbPalmRouteValid(out.body)) sbPalmRouteState = out.body;
    renderSbPalmRoute(sbAdminBusy);
}

function renderSbPalmRoute(busy) {
    const text = document.getElementById('sbPalmRouteText');
    const edgeBtn = document.getElementById('sbPalmRouteEdgeBtn');
    const netlifyBtn = document.getElementById('sbPalmRouteNetlifyBtn');
    const session = sbAdminSession;
    const state = sbPalmRouteState;
    const usable = !!session && sbPalmRouteValid(state);
    let line = '';
    if (!session) line = '';
    else if (!sbPalmRouteRead) line = 'កំពុងផ្ទុក...';
    else if (state && state.missing) line = SB_ADMIN_MISSING_RPC_TEXT;
    else if (!usable) line = 'អានផ្លូវ ZTO Palm មិនបាន — សូមចុច 🔄 Refresh!';
    else {
        line = 'ឥឡូវ ៖ ' + SB_PALM_ROUTE_NAMES[state.route]
            + (state.changedAt ? ' · ' + new Date(state.changedAt).toLocaleString('km-KH', { timeZone: 'Asia/Phnom_Penh' }) : '')
            + '\nឃ្លាំងរួម ' + sbPalmMark(state.storeReady) + ' · ' + sbPalmSideText('Netlify', state.netlifyCurrent === true, state.netlifySeenAt, 0)
            + ' · ' + sbPalmSideText('Singapore', state.edgeCurrent === true, state.edgeSeenAt, 1) + ' · Secret ដូចគ្នា ' + sbPalmMark(state.probesMatch === true)
            + ' · ចម្លង Login ' + sbPalmMark(state.netlifyCopied === true);
    }
    if (text) text.textContent = line;
    if (edgeBtn) edgeBtn.disabled = !!busy || !usable || state.route === 'edge';
    if (netlifyBtn) netlifyBtn.disabled = !!busy || !usable || state.route === 'netlify';
}

const SB_PALM_PROBE_SIDES = ['Netlify', 'Singapore'];

function sbPalmProbeOnce(url) {
    return fetchWithTimeout(url, { method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error' },
        SB_PALM_PROBE_TIMEOUT_MS, 'ZTO Palm probe timed out', (res) => res.json()).then((out) => out.body, () => null);
}

function sbPalmProbeOk(body) {
    return !!body && body.v === 1 && body.probed === true && body.copied === true;
}

async function sbProbePalmSides(session) {
    let results = [];
    for (let attempt = 0; attempt < SB_PALM_COPY_TRIES; attempt++) {
        if (attempt) await new Promise((resolve) => setTimeout(resolve, SB_PALM_COPY_GAP_MS));
        if (!sbAdminIsCurrent(session)) return false;
        results = await Promise.all(sbPalmProbeUrls(session).map(sbPalmProbeOnce));
        if (!sbAdminIsCurrent(session)) return false;
        if (!results.some((body) => body && body.v === 1 && body.probed === true && body.copied === false)) break;
    }
    const failed = results.map((body, i) => (sbPalmProbeOk(body) ? '' : SB_PALM_PROBE_SIDES[i] + ' (' + sbPalmProbeReason(body) + ')')).filter(Boolean);
    if (failed.length) {
        const copying = results.some((body) => body && body.probed === true && body.copied === false);
        alert('ផ្ទៀងឃ្លាំង ZTO Palm មិនជាប់ ៖ ' + failed.join(' · ')
            + (copying ? ' — Netlify កំពុងចម្លង Login ZTO ពី Netlify Blobs (កំណត់ត្រា Sign ថ្មីរង់ចាំ ២ នាទី) សូមសាកម្តងទៀតបន្តិចទៀត' : '')
            + ' — App នៅ Netlify ដដែល!');
        return false;
    }
    return true;
}

async function sbProbePalmNetlify(session) {
    const body = await sbPalmProbeOnce(SB_PALM_NETLIFY_PROBE);
    if (!sbAdminIsCurrent(session)) return false;
    if (body && body.v === 1 && body.probed === true) return true;
    alert('Netlify មិនទាន់ភ្ជាប់ឃ្លាំង ZTO Palm រួមទេ (' + sbPalmProbeReason(body)
        + ') — ត្រឡប់ទៅ Netlify ពេលនេះនឹងប្រើ Login និងកំណត់ត្រា Sign ចាស់ក្នុង Netlify Blobs · ដាក់ ZTO_PALM_STORE_SECRET លើ Netlify ហើយ deploy ម្តងទៀត — App នៅ Singapore ដដែល!');
    return false;
}

async function sbSetPalmRoute(route) {
    const session = sbAdminSession;
    if (!session || (route !== 'edge' && route !== 'netlify')) return;
    if (!sbPalmRouteValid(sbPalmRouteState) || sbPalmRouteState.route === route) return;
    const expected = sbPalmRouteState.route;
    const question = route === 'edge'
        ? 'ប្តូរ ZTO Palm (Login · ស្កេន · Sign) របស់ App ទាំងអស់ទៅ Singapore? App ប្តូរក្នុងប្រហែល ២ នាទី · មិនបាច់ Login ZTO ម្តងទៀត។'
        : 'ប្តូរ ZTO Palm របស់ App ទាំងអស់ត្រឡប់ទៅ Netlify វិញ? App ប្តូរក្នុងប្រហែល ២ នាទី · មិនបាច់ Login ZTO ម្តងទៀត។';
    if (!confirm(question)) return;
    const switching = {};
    sbPalmSwitching = switching;
    try {
        await sbAdminWrite(session, async () => {
            if (route === 'edge' && !(await sbProbePalmSides(session))) return;
            if (route === 'netlify' && !(await sbProbePalmNetlify(session))) return;
            let out;
            try {
                out = await sbAdminRpc(session, 'admin_set_zto_palm_route', { p_route: route, p_expected: expected });
            } catch (_) {
                if (!sbAdminIsCurrent(session)) return;
                alert('ប្តូរផ្លូវ ZTO Palm មិនបាន — សូមពិនិត្យអ៊ីនធឺណិត ហើយមើលផ្លូវបច្ចុប្បន្នខាងលើ!');
                await sbAdminRefresh();
                return;
            }
            if (!sbAdminIsCurrent(session)) return;
            if (!out.ok || !sbPalmRouteValid(out.body)) {
                alert(sbAdminErrorText(out));
                await sbAdminRefresh();
                return;
            }
            sbPalmRouteSets++;
            sbPalmRouteRead = true;
            sbPalmRouteState = out.body;
            sbPalmLive = null;
            showToast(out.body.route === 'edge' ? '⚡ ZTO Palm ប្តូរទៅ Singapore — App ប្តូរក្នុងប្រហែល ២ នាទី' : '✅ ZTO Palm ត្រឡប់ទៅ Netlify — App ប្តូរក្នុងប្រហែល ២ នាទី', 'success');
        });
    } finally {
        if (sbPalmSwitching === switching) sbPalmSwitching = null;
    }
    renderSbPalmRoute(sbAdminBusy);
}

function sbAdminRows(res) {
    return res && res.ok && Array.isArray(res.body) ? res.body : null;
}

function sbApplyDeviceRead(devices, clock) {
    const serverNow = clock && clock.ok ? clock.body : NaN;
    if (typeof serverNow === 'number' && Number.isSafeInteger(serverNow) && serverNow > 0) sbServerClockOffset = serverNow - Date.now();
    const rows = sbAdminRows(devices);
    if (!rows) return false;
    sbDeviceCache = rows.slice().sort((a, b) => String((b && b.last_seen) || '').localeCompare(String((a && a.last_seen) || '')));
    sbActivityReadAt = Date.now();
    sbActivityReadServerAt = sbActivityNow();
    return true;
}

async function sbActivityRefresh(force) {
    const session = sbAdminSession;
    if (!session || !sbAdminIsCurrent(session) || sbActivityOwner) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (force !== true && elapsedSince(sbActivityReadAt) < SB_ACTIVITY_STALE_MS) return;
    const owner = {};
    sbActivityOwner = owner;
    try {
        const [devices, clock] = await Promise.all([
            sbAdminList(session, SB_DEVICES_PATH).catch(() => null),
            sbAdminRequest(session, '/rest/v1/rpc/zoe_now', 'POST', {}).catch(() => null)
        ]);
        if (!sbAdminIsCurrent(session) || sbActivityOwner !== owner) return;
        if (devices && devices.status === 401) { sbAdminReset(true); return; }
        const read = sbApplyDeviceRead(devices, clock);
        sbActivityRefreshFailed = !read;
        if (read) sbDeviceReadFailed = false;
        renderSbTenantListQuiet();
    } finally {
        if (sbActivityOwner === owner) sbActivityOwner = null;
    }
}

function sbActivityNow() {
    return Number.isFinite(sbServerClockOffset) ? Date.now() + sbServerClockOffset : getServerNow();
}

function sbDeviceAge(device, now) {
    const seen = Date.parse(String((device && device.last_seen) || ''));
    return isFinite(seen) ? Math.max(0, now - seen) : Infinity;
}

function sbLiveOf(age) {
    if (age <= SB_DEVICE_LIVE_MS) return 'on';
    return age <= SB_DEVICE_RECENT_MS ? 'day' : 'off';
}

function sbShopActivity(tenantId, now) {
    if (sbDeviceReadFailed) return { state: 'unknown', live: 0, lastAge: Infinity, devices: [] };
    const devices = sbDeviceCache.filter((d) => d && d.tenant_id === tenantId);
    let live = 0;
    let lastAge = Infinity;
    devices.forEach((d) => {
        const age = sbDeviceAge(d, now);
        if (age <= SB_DEVICE_LIVE_MS) live++;
        if (age < lastAge) lastAge = age;
    });
    const state = !devices.length ? 'none' : live ? 'on' : sbLiveOf(lastAge);
    return { state, live, lastAge, devices };
}

function kgAgoText(age) {
    if (!isFinite(age)) return '-';
    if (age < 60000) return 'ឥឡូវនេះ';
    if (age < 3600000) return khmerNumber(Math.floor(age / 60000)) + ' នាទីមុន';
    if (age < 86400000) return khmerNumber(Math.floor(age / 3600000)) + ' ម៉ោងមុន';
    return khmerNumber(Math.floor(age / 86400000)) + ' ថ្ងៃមុន';
}

function sbActivityText(act) {
    if (act.state === 'unknown') return '⚠️ អានឧបករណ៍មិនបាន';
    if (act.state === 'none') return 'មិនទាន់មានឧបករណ៍ចូលហាង';
    if (act.state === 'on') return 'កំពុងប្រើ · ' + khmerNumber(act.live) + ' ឧបករណ៍';
    if (act.state === 'day') return 'ប្រើចុងក្រោយ ' + kgAgoText(act.lastAge);
    return 'មិនបានប្រើ ' + khmerNumber(Math.floor(act.lastAge / 86400000)) + ' ថ្ងៃ';
}

function sbLiveDotHtml(state) {
    const label = Object.prototype.hasOwnProperty.call(SB_LIVE_LABELS, state) ? SB_LIVE_LABELS[state] : SB_LIVE_LABELS.unknown;
    return '<span class="kg-live" data-live="' + escapeHtml(state) + '" role="img" aria-label="' + escapeHtml(label) + '" title="' + escapeHtml(label) + '"></span>';
}

function sbClockText(ms) {
    return new Date(ms).toLocaleTimeString('km-KH', { timeZone: 'Asia/Phnom_Penh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

function renderSbLiveLegend() {
    const legend = document.getElementById('sbLiveLegend');
    if (!legend) return;
    if (!sbAdminIsCurrent(sbAdminSession) || sbTenantReadFailed) { legend.textContent = ''; return; }
    if (sbDeviceReadFailed) {
        legend.innerHTML = sbLiveDotHtml('unknown') + escapeHtml(' អានបញ្ជីឧបករណ៍មិនបាន — មិនដឹងថាហាងណាកំពុងប្រើ');
        return;
    }
    const at = sbActivityReadServerAt ? sbClockText(sbActivityReadServerAt) : '-';
    const text = ' កំពុងប្រើ = មានឧបករណ៍បើក App ក្នុង ' + khmerNumber(SB_DEVICE_LIVE_MS / 60000) + ' នាទីចុងក្រោយ · ធ្វើបច្ចុប្បន្នភាពរាល់នាទី ('
        + at + ')' + (sbActivityRefreshFailed ? ' · ⚠️ ធ្វើបច្ចុប្បន្នភាពមិនបាន — ទិន្នន័យពេល ' + at : '');
    legend.innerHTML = sbLiveDotHtml('on') + escapeHtml(text);
}

function sbTenantState(row) {
    if (row.revoked) return 'revoked';
    const until = Date.parse(String(row.expires_at || ''));
    return isFinite(until) && until > getServerNow() ? 'active' : 'expired';
}

function sbRestoreScopeBase(session) {
    try {
        return session ? new URL(session.url).origin : '';
    } catch (e) {
        return '';
    }
}

function sbRestorePolicyOf(tenantId) {
    return Object.prototype.hasOwnProperty.call(sbPolicyCache, tenantId) && sbPolicyCache[tenantId] && typeof sbPolicyCache[tenantId] === 'object'
        ? sbPolicyCache[tenantId] : null;
}

function sbRestoreEpoch(policy) {
    const epoch = policy ? policy.epoch : 0;
    return Number.isSafeInteger(epoch) && epoch >= 1 && epoch <= SB_RESTORE_EPOCH_MAX ? epoch : 0;
}

function sbRestoreProblem(row) {
    const policy = sbRestorePolicyOf(row.id);
    if (!policy) return 'មិនទាន់កំណត់';
    if (!Object.prototype.hasOwnProperty.call(SB_RESTORE_MODES, policy.mode)) return 'ខូច';
    if (policy.mode !== 'local' && policy.branch !== row.branch_code) return 'សាខាមិនត្រូវ';
    if (policy.valid !== true) return 'ខូច';
    if (policy.scope !== sbRestoreScopeBase(sbAdminSession) + '#' + row.id) return 'URL មិនត្រូវ';
    return '';
}

function sbRestoreChangedText(policy) {
    const at = policy ? policy.changedAt : 0;
    if (!Number.isSafeInteger(at) || at <= 0) return '';
    const by = seatMetaText(policy.changedBy, 80);
    return 'កែចុងក្រោយ ' + new Date(at).toLocaleString('km-KH', { timeZone: 'Asia/Phnom_Penh' }) + (by ? ' · ' + by : '');
}

function sbRestoreHtml(row) {
    if (sbPolicyReadFailed) return '<span class="badge badge-expired">⚠️ អានមិនបាន</span>';
    const changed = sbRestoreChangedText(sbRestorePolicyOf(row.id));
    const problem = sbRestoreProblem(row);
    if (problem) return '<span class="badge badge-revoked" title="' + escapeHtml(changed) + '">⚠️ ' + escapeHtml(problem) + '</span>';
    return '<span class="badge badge-active" title="' + escapeHtml(changed) + '">' + escapeHtml(SB_RESTORE_MODES[sbRestorePolicyOf(row.id).mode]) + '</span>';
}

function sbDeviceLabel(d, now) {
    const at = Number.isFinite(now) ? now : sbActivityNow();
    const parts = [];
    const model = seatMetaText(d.model, 80);
    const platform = seatMetaText(d.platform, 40);
    if (model) parts.push(model);
    if (platform) parts.push(platform);
    parts.push('Serial ' + (seatMetaText(d.serial, 64) || '-'));
    const member = sbMemberCache.find((m) => m.user_id && m.user_id === d.user_id);
    if (member) parts.push(member.username);
    const seen = Date.parse(String(d.last_seen || ''));
    const age = sbDeviceAge(d, at);
    parts.push('ប្រើចុងក្រោយ ' + (isFinite(seen) ? kgAgoText(age) + (age >= SB_DEVICE_RECENT_MS ? ' (' + kgDateText(seen) + ')' : '') : '-'));
    return parts.join(' · ');
}

function sbDevicesHtml(tenantId, now) {
    if (sbDeviceReadFailed) return '<div class="seat-device-list"><div class="seat-device-line">⚠️ អានបញ្ជីឧបករណ៍មិនបាន</div></div>';
    const list = sbDeviceCache.filter((d) => d && d.tenant_id === tenantId);
    if (!list.length) return '';
    const at = Number.isFinite(now) ? now : sbActivityNow();
    return '<div class="seat-device-list">' + list.map((d) => '<div class="seat-device-line" data-live="' + escapeHtml(sbLiveOf(sbDeviceAge(d, at))) + '">'
        + escapeHtml(sbDeviceLabel(d, at)) + '</div>').join('') + '</div>';
}

function renderSbLookupTargets() {
    const select = document.getElementById('setupLookupTenantSelect');
    if (!select) return;
    const previous = select.value;
    const rows = sbAdminIsCurrent(sbAdminSession) && !sbTenantReadFailed ? sbTenantCache.filter((row) => sbTenantState(row) === 'active') : [];
    select.innerHTML = '<option value="">ចងទៅហាងដែលភ្ជាប់លើឧបករណ៍អតិថិជន</option>' + rows.map((row) =>
        '<option value="' + escapeHtml(row.id) + '">' + escapeHtml(row.name) + ' · ' + escapeHtml(row.branch_code) + '</option>').join('');
    select.value = rows.some((row) => row.id === previous) ? previous : '';
}

function prepareSbLookupSetup(session, tenant) {
    if (!sbAdminIsCurrent(session) || !tenant || sbTenantState(tenant) !== 'active') return;
    const config = document.getElementById('setupLinkConfigInput');
    const include = document.getElementById('setupLookupIncludeCheckbox');
    const select = document.getElementById('setupLookupTenantSelect');
    if (!config || !include || !select) return;
    lookupSetupGeneration++;
    lastGeneratedSetupLink = '';
    ['setupLinkResultText', 'setupLookupCodeOutput'].forEach((id) => { const el = document.getElementById(id); if (el) el.textContent = ''; });
    const qr = document.getElementById('setupLinkQrContainer');
    if (qr) qr.innerHTML = '';
    config.value = JSON.stringify({ supabaseUrl: session.url, supabaseKey: session.key }, null, 2);
    include.checked = true;
    renderSbLookupTargets();
    select.value = tenant.id;
    switchKgTab('link');
    showToast('ℹ️ បំពេញ URL API និង Header សម្រាប់ «' + tenant.name + '» រួចបង្កើត Link។');
}

function sbTenantCategory(row, now) {
    const state = sbTenantState(row);
    if (state !== 'active') return 'off';
    const until = Date.parse(String(row.expires_at || ''));
    return isFinite(until) && until - now <= KG_SOON_MS ? 'soon' : 'active';
}

function setSbTenantFilter(filter) {
    sbTenantFilter = ['all', 'live', 'active', 'soon', 'off'].indexOf(filter) === -1 ? 'all' : filter;
    renderSbTenantList();
}

function sbTenantMatches(row, query) {
    if (!query) return true;
    if (String(row.name || '').toLowerCase().indexOf(query) !== -1 || String(row.branch_code || '').toLowerCase().indexOf(query) !== -1) return true;
    return sbMemberCache.some((m) => m.tenant_id === row.id && String(m.username || '').toLowerCase().indexOf(query) !== -1);
}

function sbListFocusKey(body) {
    const el = typeof document !== 'undefined' ? document.activeElement : null;
    if (!el || el === body || typeof body.contains !== 'function' || !body.contains(el) || !el.dataset || !el.dataset.action) return null;
    return { tag: el.tagName, action: el.dataset.action, tenant: el.dataset.tenantId || el.dataset.keyId || '', user: el.dataset.username || '' };
}

function sbListRestoreFocus(body, key) {
    if (!key || typeof body.querySelectorAll !== 'function') return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected !== false) return;
    const match = Array.prototype.find.call(body.querySelectorAll('[data-action]'), (el) => el.tagName === key.tag
        && el.dataset.action === key.action && (el.dataset.tenantId || el.dataset.keyId || '') === key.tenant && (el.dataset.username || '') === key.user);
    if (match && typeof match.focus === 'function') match.focus({ preventScroll: true });
}

function sbListPress(event) {
    const body = document.getElementById('sbTenantListBody');
    if (body && event && event.target && typeof body.contains === 'function' && body.contains(event.target)) sbListPressed = true;
}

function sbListRelease() {
    if (!sbListPressed) return;
    sbListPressed = false;
    if (!sbListRenderHeld) return;
    sbListRenderHeld = false;
    setTimeout(renderSbTenantList, 0);
}

function renderSbTenantListQuiet() {
    if (sbListPressed) {
        sbListRenderHeld = true;
        return;
    }
    renderSbTenantList();
}

function renderSbTenantList() {
    const body = document.getElementById('sbTenantListBody');
    const focusKey = body ? sbListFocusKey(body) : null;
    paintSbTenantList();
    if (body) sbListRestoreFocus(body, focusKey);
}

function paintSbTenantList() {
    renderSbLookupTargets();
    const body = document.getElementById('sbTenantListBody');
    if (!body) return;
    const now = getServerNow();
    const liveNow = sbActivityNow();
    const counts = { all: sbTenantCache.length, live: 0, active: 0, soon: 0, off: 0 };
    sbTenantCache.forEach((row) => {
        const category = sbTenantCategory(row, now);
        counts[category]++;
        if (category === 'soon') counts.active++;
        if (sbShopActivity(row.id, liveNow).state === 'on') counts.live++;
    });
    kgSetFilterChips('sbTenantFilterBar', sbTenantFilter, counts);
    renderSbLiveLegend();
    refreshKgStatus();
    if (sbTenantReadFailed) {
        body.innerHTML = '<div class="kg-empty">⚠️ អានបញ្ជីហាងមិនបាន — សូមពិនិត្យអ៊ីនធឺណិត ហើយចុច 🔄 Refresh</div>';
        return;
    }
    if (!sbTenantCache.length) {
        body.innerHTML = '<div class="kg-empty">មិនទាន់មានហាង</div>';
        return;
    }
    const query = kgSearchText('sbTenantSearchInput');
    const shown = sbTenantCache.filter((row) => {
        const category = sbTenantCategory(row, now);
        if (sbTenantFilter === 'live' && sbShopActivity(row.id, liveNow).state !== 'on') return false;
        if (sbTenantFilter === 'active' && category === 'off') return false;
        if (sbTenantFilter === 'soon' && category !== 'soon') return false;
        if (sbTenantFilter === 'off' && category !== 'off') return false;
        return sbTenantMatches(row, query);
    });
    if (!shown.length) {
        body.innerHTML = '<div class="kg-empty">គ្មានហាងត្រូវនឹងការស្វែងរក ឬតម្រងនេះ</div>';
        setSbAdminBusy(sbAdminBusy);
        return;
    }
    const badges = {
        active: '<span class="badge badge-active">សកម្ម</span>',
        expired: '<span class="badge badge-expired">ផុតកំណត់</span>',
        revoked: '<span class="badge badge-revoked">បិទ</span>'
    };
    body.innerHTML = shown.map((row) => {
        const until = Date.parse(String(row.expires_at || ''));
        const untilText = isFinite(until) ? kgDateText(until) : '-';
        const soon = sbTenantCategory(row, now) === 'soon' && isFinite(until);
        const sbStatusHtml = badges[sbTenantState(row)];
        const sbDevicesCell = sbDevicesHtml(row.id, liveNow);
        const act = sbShopActivity(row.id, liveNow);
        const members = sbMemberCache.filter((m) => m.tenant_id === row.id);
        const memberSummary = sbMemberReadFailed ? '⚠️ អានបញ្ជីគណនីមិនបាន'
            : members.length ? members.map((m) => m.username).join(' · ') : 'មិនទាន់មានគណនី';
        const deviceCount = sbDeviceReadFailed ? '' : ' · 📱 ' + khmerNumber(sbDeviceCache.filter((d) => d && d.tenant_id === row.id).length) + ' ឧបករណ៍';
        const summary = 'គណនី ៖ ' + memberSummary + deviceCount;
        const sbMembersHtml = sbMemberReadFailed ? '<span class="sb-member">⚠️ អានបញ្ជីគណនីមិនបាន</span>' : (members
            .map((m) => '<div class="kg-member">' + (m.role === 'owner' ? '<span class="sb-member sb-owner" title="ម្ចាស់ហាង">' : '<span class="sb-member">') + escapeHtml(m.username) + '</span>'
                + '<span class="kg-member-acts"><button class="btn-mini" data-tenant-id="' + escapeHtml(row.id) + '" data-username="' + escapeHtml(m.username) + '" data-action="sb-reset-member">🔑 ពាក្យសម្ងាត់</button>'
                + '<button class="btn-mini" data-tenant-id="' + escapeHtml(row.id) + '" data-username="' + escapeHtml(m.username) + '" data-action="sb-remove-member">ដកចេញពីហាង</button></span></div>').join('')
            || '<div class="kg-member">-</div>');
        const changed = sbPolicyReadFailed ? '' : sbRestoreChangedText(sbRestorePolicyOf(row.id));
        const open = kgOpenItems.shop.has(row.id);
        return `<div class="kg-item" data-open="${open ? 'true' : 'false'}" data-tenant-card="${escapeHtml(row.id)}">
            <div class="kg-item-head">
                <div class="kg-item-main">
                    <div class="kg-item-top">${sbLiveDotHtml(act.state)}<b>${escapeHtml(row.name)}</b> ${sbStatusHtml}${soon ? ' <span class="badge badge-expired">' + escapeHtml(kgDaysLeftText(until, now)) + '</span>' : ''}</div>
                    <div class="kg-item-meta"><span class="kg-live-text" data-live="${escapeHtml(act.state)}">${escapeHtml(sbActivityText(act))}</span></div>
                    <div class="kg-item-meta">សាខា ${escapeHtml(row.branch_code)} · ផុត ${escapeHtml(untilText)} · ${sbRestoreHtml(row)}</div>
                    <div class="kg-item-meta">${escapeHtml(summary)}</div>
                </div>
                <button type="button" class="kg-more" data-tenant-id="${escapeHtml(row.id)}" data-action="sb-toggle" aria-expanded="${open ? 'true' : 'false'}" aria-label="គ្រប់គ្រងហាង">•••</button>
            </div>
            <div class="kg-item-panel">
                <div class="btn-row">
                    <button class="btn-mini" data-tenant-id="${escapeHtml(row.id)}" data-action="sb-invite">🎟️ កូដអញ្ជើញ</button>
                    <button class="btn-mini" data-tenant-id="${escapeHtml(row.id)}" data-action="sb-extend">⏳ ពន្យារ</button>
                    <button class="btn-mini" data-tenant-id="${escapeHtml(row.id)}" data-action="sb-restore">🔄 ការស្តារ</button>
                    <button class="btn-mini" data-tenant-id="${escapeHtml(row.id)}" data-action="sb-lookup">🔗 API ស្វែងរក</button>
                    <button class="btn-mini" data-tenant-id="${escapeHtml(row.id)}" data-action="sb-revoke">${row.revoked ? '✅ បើកវិញ' : '⛔ បិទ'}</button>
                </div>
                ${changed ? '<div class="kg-item-note">🔄 ' + escapeHtml(changed) + '</div>' : ''}
                <div class="kg-panel-label">👥 គណនី</div>
                ${sbMembersHtml}
                ${sbDevicesCell ? '<div class="kg-panel-label">📱 ឧបករណ៍</div>' + sbDevicesCell : ''}
            </div>
        </div>`;
    }).join('');
    setSbAdminBusy(sbAdminBusy);
}

function sbTenantRowAction(btn) {
    const act = btn.dataset.action;
    if (act === 'sb-toggle') toggleKgItem('shop', btn.dataset.tenantId);
    else if (act === 'sb-reset-member') sbResetMember(btn.dataset.username);
    else if (act === 'sb-remove-member') sbRemoveMember(btn.dataset.tenantId, btn.dataset.username);
    else return false;
    return true;
}

function sbResetMember(username) {
    const input = document.getElementById('sbResetUsernameInput');
    if (!input || !sbAdminSession || sbAdminBusy) return;
    input.value = String(username || '');
    const card = document.getElementById('sbResetCard');
    if (card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'center' });
    return sbIssueResetCode();
}

function sbInviteSetupLink(session, code) {
    const payload = { supabaseUrl: session.url, supabaseKey: session.key, invite: code };
    try {
        const base = lookupSetupBaseUrl(safeStoreGet(appLocalStore, SETUP_LINK_URL_KEY) || sbInputValue('setupLinkUrlInput'));
        base.hash = 'setup=' + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(payload)))));
        return base.href;
    } catch (e) {
        return '';
    }
}

function renderSbInviteResult() {
    const box = document.getElementById('sbInviteResultBox');
    const label = document.getElementById('sbInviteResultLabel');
    const codeText = document.getElementById('sbInviteCodeText');
    const linkText = document.getElementById('sbInviteLinkText');
    const qr = document.getElementById('sbInviteQrContainer');
    if (!box || !sbLastInvite) return;
    if (label) label.textContent = 'កូដអញ្ជើញ ' + (sbLastInvite.role === 'owner' ? 'ម្ចាស់ហាង' : 'បុគ្គលិក') + ' សម្រាប់ «' + sbLastInvite.tenantName + '» (បង្ហាញតែម្តង · ប្រើបាន ១ ដង · ផុត ' + sbLastInvite.untilText + ')';
    if (codeText) codeText.textContent = sbLastInvite.code;
    if (linkText) linkText.textContent = sbLastInvite.link || '⚠️ មិនទាន់មាន Base URL របស់ ZoeW — សូមកំណត់វាក្នុង ⚙️ ការកំណត់ រួចចេញកូដម្តងទៀត (ឬផ្ញើតែកូដ)';
    const ztoText = document.getElementById('sbInviteZtoCodeText');
    if (ztoText) ztoText.textContent = sbLastInvite.ztoCode
        ? '🔐 កូដ ១៦ តួ ៖ ' + sbLastInvite.ztoCode + ' — Link ខាងលើមាន ZTO ' + (sbLastInvite.ztoMode === 'cookie' ? 'Cookie' : 'Palm') + ' រួច។ ប្រាប់កូដនេះដាច់ពី Link/QR (ឧ. តាមទូរស័ព្ទ) ហើយកត់ទុកឥឡូវនេះ។'
        : '';
    if (qr) {
        try {
            renderQrInto(qr, sbLastInvite.link);
        } catch (e) {
            qr.innerHTML = '';
        }
    }
    const qrSave = document.getElementById('sbInviteQrSaveBtn');
    if (qrSave) qrSave.classList.toggle('hidden', !sbLastInvite.link);
    const steps = document.getElementById('sbInviteSteps');
    if (steps) steps.classList.toggle('hidden', sbLastInvite.role !== 'owner');
    box.classList.remove('hidden');
    openModalHelper('sbInviteModal');
}

async function sbIssueInvite(session, tenant, role) {
    if (!sbAdminIsCurrent(session)) return false;
    closeModal('sbInviteModal');
    sbLastInvite = null;
    ['sbInviteResultLabel', 'sbInviteCodeText', 'sbInviteLinkText', 'sbInviteZtoCodeText'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = '';
    });
    const qr = document.getElementById('sbInviteQrContainer');
    if (qr) qr.innerHTML = '';
    ['sbInviteResultBox', 'sbInviteQrSaveBtn'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });
    const out = await sbAdminRpc(session, 'admin_issue_invite', { p_tenant_id: tenant.id, p_role: role, p_max_uses: 1, p_valid_hours: SB_INVITE_VALID_HOURS });
    if (!sbAdminIsCurrent(session)) return false;
    const row = out.ok && Array.isArray(out.body) ? out.body[0] : null;
    if (!row || typeof row.code !== 'string') { alert('ចេញកូដអញ្ជើញមិនបាន ៖ ' + sbAdminErrorText(out)); return false; }
    const until = Date.parse(String(row.expires_at || ''));
    sbLastInvite = {
        code: row.code,
        link: sbInviteSetupLink(session, row.code),
        role: role,
        tenantId: String(tenant.id || ''),
        tenantName: String(tenant.name || ''),
        session: session,
        ztoCode: '',
        ztoMode: '',
        untilText: isFinite(until) ? new Date(until).toLocaleString('km-KH', { timeZone: 'Asia/Phnom_Penh' }) : '-'
    };
    const policy = sbRestorePolicyOf(tenant.id);
    const modeSelect = document.getElementById('sbInviteZtoModeSelect');
    if (modeSelect) modeSelect.value = policy && policy.mode === 'cookie' ? 'cookie' : 'palm';
    renderSbInviteResult();
    return true;
}

const SB_INVITE_ZTO_PATH = '/.netlify/functions/zto-order-detail';

async function sbInviteAddZto() {
    const session = sbAdminSession;
    const invite = sbLastInvite;
    const keyInput = document.getElementById('sbInviteZtoKeyInput');
    let key = keyInput ? keyInput.value.trim() : '';
    let code = '';
    if (keyInput) keyInput.value = '';
    if (!session || !invite || invite.session !== session || !sbAdminIsCurrent(session)) return;
    if (!invite.link) { alert('⚠️ មិនទាន់មាន Base URL របស់ ZoeW — សូមកំណត់វាក្នុង ⚙️ ការកំណត់ រួចចេញកូដអញ្ជើញម្តងទៀត!'); return; }
    if (!key) { alert('សូមបិទភ្ជាប់ «សោភ្ជាប់ ZoeW» របស់ហាងនេះ (តម្លៃក្នុង ZTO_PROXY_KEYS នៅ Netlify)!'); return; }
    if (key.length > 512 || /[^\x21-\x7e]/.test(key)) { alert('សោភ្ជាប់ ZoeW មានដកឃ្លា ឬតួអក្សរមើលមិនឃើញ — សូមចម្លងពី Netlify ម្តងទៀត!'); return; }
    const mode = sbInputValue('sbInviteZtoModeSelect') === 'cookie' ? 'cookie' : 'palm';
    try {
        const base = lookupSetupBaseUrl(invite.link);
        const lookup = lookupSetupMetadata({
            url: base.origin + SB_INVITE_ZTO_PATH + '?' + (mode === 'palm' ? 'palm=1&' : '') + 'barcode={barcode}',
            enabled: mode !== 'palm', fastMode: true, headerName: 'X-Zoe-Proxy-Key',
            phoneField: 'phone', codField: 'cod', dodField: 'dod', shop: session.url + '#' + invite.tenantId
        });
        code = lookupSetupCode();
        lookup.keyEnc = await encryptSetupLookup(lookup, key, code);
        key = '';
        if (!sbAdminIsCurrent(session) || sbLastInvite !== invite) return;
        const payload = { supabaseUrl: session.url, supabaseKey: session.key, invite: invite.code, lookup: lookup };
        base.hash = 'setup=' + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(payload)))));
        invite.link = base.href;
        invite.ztoCode = code;
        invite.ztoMode = mode;
        renderSbInviteResult();
        showToast('✅ Link រួម (ហាង + ZTO) រួចរាល់ — ផ្ញើ Link/QR ហើយប្រាប់កូដ ១៦ តួដាច់ដោយឡែក');
    } catch (e) {
        if (sbAdminIsCurrent(session) && sbLastInvite === invite) alert('បង្កើត Link រួមមិនបាន — សូមពិនិត្យ Base URL របស់ ZoeW និងសោ ហើយសាកម្តងទៀត!');
    } finally {
        key = '';
        code = '';
    }
}

async function sbCreateTenant() {
    const session = sbAdminSession;
    if (!session || sbAdminBusy || !sbAdminIsCurrent(session)) return;
    const name = sbInputValue('sbTenantNameInput');
    const branch = sbInputValue('sbTenantBranchInput');
    const days = Number(sbInputValue('sbTenantDaysInput'));
    const mode = sbInputValue('sbTenantRestoreModeSelect');
    const scope = sbRestoreScopeBase(session);
    if (!name || name.length > 120) { alert('សូមបញ្ចូលឈ្មោះហាង (១–១២០ តួ)!'); return; }
    if (!SB_BRANCH_CODE_RE.test(branch)) { alert(SB_ADMIN_ERROR_TEXT['tenant-invalid']); return; }
    if (!Number.isInteger(days) || days < 1 || days > SB_TENANT_DAYS_MAX) { alert('សុពលភាពត្រូវជាចំនួនថ្ងៃ 1–' + SB_TENANT_DAYS_MAX + '!'); return; }
    if (!Object.prototype.hasOwnProperty.call(SB_RESTORE_MODES, mode)) { alert(SB_ADMIN_ERROR_TEXT['restore-mode-invalid']); return; }
    if (!scope) { alert(SB_ADMIN_ERROR_TEXT['restore-scope-invalid']); return; }
    if (!confirm('បង្កើតហាង «' + name + '» សាខា ' + branch + ' សុពលភាព ' + days + ' ថ្ងៃ · ការស្តារ ' + SB_RESTORE_MODES[mode] + '?')) return;
    if (!sbAdminIsCurrent(session)) return;
    sbAdminBusy = true;
    setSbAdminBusy(true);
    const generation = sbAdminGeneration;
    try {
        const timeSynced = await waitForServerTimeSync(15000);
        if (!sbAdminIsCurrent(session)) return;
        const clock = captureKeygenClock();
        if (!timeSynced || !clock) {
            alert('មិនអាចផ្ទៀងផ្ទាត់ម៉ោង Server បានទេ! សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត ហើយសាកល្បងម្តងទៀត។');
            return;
        }
        const created = await sbAdminRpc(session, 'admin_create_tenant_v2', {
            p_name: name, p_branch_code: branch, p_expires_at: new Date(clock.now + days * 86400000).toISOString(),
            p_restore_mode: mode, p_restore_scope: scope
        });
        if (!sbAdminIsCurrent(session)) return;
        if (!created.ok || !created.body || typeof created.body.id !== 'string') { alert('បង្កើតហាងមិនបាន ៖ ' + sbAdminErrorText(created)); return; }
        ['sbTenantNameInput', 'sbTenantBranchInput', 'sbTenantRestoreModeSelect'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        const newShopBox = document.getElementById('sbNewShopBox');
        if (newShopBox) newShopBox.classList.add('hidden');
        showToast('✅ បានបង្កើតហាង «' + name + '»');
        await sbIssueInvite(session, created.body, 'owner');
        await sbAdminRefresh();
    } catch (e) {
        if (!sbAdminIsCurrent(session)) return;
        console.error(e);
        alert('បង្កើតហាងមិនបាន — សូមពិនិត្យអ៊ីនធឺណិត ហើយចុច 🔄 Refresh មុនសាកម្តងទៀត (ហាងអាចបានបង្កើតរួច)!');
    } finally {
        if (generation === sbAdminGeneration) {
            sbAdminBusy = false;
            setSbAdminBusy(false);
        }
    }
}

async function sbTenantAction(tenantId, action) {
    const session = sbAdminSession;
    if (!session || sbAdminBusy || !sbAdminIsCurrent(session)) return;
    const tenant = sbTenantCache.find((t) => t.id === tenantId);
    if (!tenant) return;
    if (action === 'sb-lookup') { prepareSbLookupSetup(session, tenant); return; }
    let args = null;
    let rpc = 'admin_update_tenant';
    if (action === 'sb-invite') {
        if (sbMemberReadFailed) { alert('អានបញ្ជីគណនីមិនបាន — សូមចុច 🔄 Refresh មុនចេញកូដអញ្ជើញ!'); return; }
        const hasOwner = sbMemberCache.some((m) => m.tenant_id === tenant.id && m.role === 'owner');
        const role = hasOwner ? 'member' : 'owner';
        if (!confirm('ចេញកូដអញ្ជើញ' + (role === 'owner' ? 'ម្ចាស់ហាង' : 'បុគ្គលិក') + 'សម្រាប់ «' + tenant.name + '»?')) return;
        if (!sbAdminIsCurrent(session)) return;
        return sbAdminWrite(session, async () => {
            try {
                await sbIssueInvite(session, tenant, role);
            } catch (e) {
                if (sbAdminIsCurrent(session)) alert('ចេញកូដអញ្ជើញមិនបាន — សូមពិនិត្យអ៊ីនធឺណិត!');
            }
        });
    }
    if (action === 'sb-extend') {
        const until = Date.parse(String(tenant.expires_at || ''));
        const raw = await kgAsk({
            kind: 'days', title: '⏳ ពន្យារ «' + tenant.name + '»', value: 30, max: SB_TENANT_DAYS_MAX, base: isFinite(until) ? until : null, okText: '⏳ ពន្យារ',
            text: 'ផុតបច្ចុប្បន្ន ' + (isFinite(until) ? kgDateText(until) : '-') + ' · ថ្ងៃថ្មីគិតពីថ្ងៃផុត (ហាងផុតកំណត់រួច ➜ គិតពីថ្ងៃនេះ)។'
        });
        if (raw === null || !sbAdminIsCurrent(session) || sbAdminBusy) return;
        const days = Number(String(raw).trim());
        if (!Number.isInteger(days) || days < 1 || days > SB_TENANT_DAYS_MAX) { alert('ចំនួនថ្ងៃមិនត្រឹមត្រូវ!'); return; }
        rpc = 'admin_extend_tenant';
        args = { p_tenant_id: tenant.id, p_days: days, p_expected_expires_at: tenant.expires_at };
    } else if (action === 'sb-revoke') {
        if (!confirm((tenant.revoked ? 'បើកហាង «' : 'បិទហាង «') + tenant.name + '» វិញ?' + (tenant.revoked ? '' : '\n\nគណនីទាំងអស់របស់ហាងនេះនឹងចាកចេញ ហើយចូលមិនបានទៀត។'))) return;
        args = { p_tenant_id: tenant.id, p_revoked: !tenant.revoked };
    } else if (action === 'sb-restore') {
        if (sbPolicyReadFailed) { alert(sbPolicyRpcMissing ? SB_ADMIN_MISSING_RPC_TEXT : 'អានការកំណត់ស្តារមិនបាន — សូមចុច 🔄 Refresh មុនកែ!'); return; }
        const scope = sbRestoreScopeBase(session);
        if (!scope) { alert(SB_ADMIN_ERROR_TEXT['restore-scope-invalid']); return; }
        const current = sbRestorePolicyOf(tenant.id);
        const modes = Object.keys(SB_RESTORE_MODES);
        const currentMode = current && modes.indexOf(current.mode) !== -1 ? current.mode : '';
        const mode = await kgAsk({
            kind: 'choice', title: '🔄 ការស្តារ «' + tenant.name + '»', value: currentMode, okText: 'រក្សាទុក',
            text: 'សាខា ' + tenant.branch_code + ' · បច្ចុប្បន្ន ៖ ' + (currentMode ? SB_RESTORE_MODES[currentMode] : '⚠️ ' + sbRestoreProblem(tenant))
                + (sbRestoreChangedText(current) ? ' · ' + sbRestoreChangedText(current) : '')
                + '។ ជ្រើសរបៀប ZTO ដែលហាងនេះប្រើ ៖ វាសម្រេចថាកញ្ចប់ក្នុងធុងសំរាមស្តារបានឬអត់។ ការស្តារដែលកំពុងធ្វើពេលនេះ ត្រូវចុច 🔄 ស្តារ ម្តងទៀត។',
            options: modes.map((m) => ({ value: m, label: SB_RESTORE_MODES[m], hint: SB_RESTORE_MODE_HINTS[m] || '' }))
        });
        if (mode === null || !sbAdminIsCurrent(session) || sbAdminBusy) return;
        if (modes.indexOf(mode) === -1) { alert(SB_ADMIN_ERROR_TEXT['restore-mode-invalid']); return; }
        rpc = 'admin_set_restore_policy';
        args = { p_tenant_id: tenant.id, p_restore_mode: mode, p_restore_scope: scope, p_expected_epoch: sbRestoreEpoch(current) };
    } else {
        return;
    }
    if (!sbAdminIsCurrent(session)) return;
    return sbAdminWrite(session, async () => {
        try {
            const out = await sbAdminRpc(session, rpc, args);
            if (!sbAdminIsCurrent(session)) return;
            if (!out.ok) {
                alert('កែហាងមិនបាន ៖ ' + sbAdminErrorText(out));
                if (out.body && (out.body.message === 'tenant-changed' || out.body.message === 'policy-changed')) await sbAdminRefresh();
                return;
            }
            showToast('✅ បានកែហាង «' + tenant.name + '»');
            await sbAdminRefresh();
        } catch (e) {
            if (sbAdminIsCurrent(session)) alert('កែហាងមិនបាន — សូមពិនិត្យអ៊ីនធឺណិត ហើយចុច 🔄 Refresh!');
        }
    });
}

async function sbIssueResetCode() {
    const session = sbAdminSession;
    if (!session || sbAdminBusy || !sbAdminIsCurrent(session)) return;
    const username = sbInputValue('sbResetUsernameInput').toLowerCase();
    if (!/^[a-z0-9_.]{3,32}$/.test(username)) { alert('ឈ្មោះគណនីមិនត្រឹមត្រូវ!'); return; }
    if (!confirm('ចេញកូដប្តូរពាក្យសម្ងាត់សម្រាប់ «' + username + '»? (ប្រើបាន ១ ដង · ' + SB_RESET_VALID_HOURS + ' ម៉ោង)')) return;
    if (!sbAdminIsCurrent(session)) return;
    return sbAdminWrite(session, async () => {
        sbLastResetCode = '';
        const text = document.getElementById('sbResetCodeText');
        if (text) text.textContent = '';
        const box = document.getElementById('sbResetResultBox');
        if (box) box.classList.add('hidden');
        try {
            const out = await sbAdminRpc(session, 'admin_issue_reset_code', { p_username: username, p_valid_hours: SB_RESET_VALID_HOURS });
            if (!sbAdminIsCurrent(session)) return;
            const row = out.ok && Array.isArray(out.body) ? out.body[0] : null;
            if (!row || typeof row.code !== 'string') { alert('ចេញកូដមិនបាន ៖ ' + sbAdminErrorText(out)); return; }
            sbLastResetCode = row.code;
            if (text) text.textContent = username + ' ➜ ' + row.code;
            if (box) box.classList.remove('hidden');
        } catch (e) {
            if (sbAdminIsCurrent(session)) alert('ចេញកូដមិនបាន — សូមពិនិត្យអ៊ីនធឺណិត!');
        }
    });
}

async function sbRemoveMember(tenantId, username) {
    const session = sbAdminSession;
    if (!session || sbAdminBusy || !sbAdminIsCurrent(session) || sbMemberReadFailed) return;
    const member = sbMemberCache.find((m) => m.tenant_id === tenantId && m.username === username);
    const tenant = sbTenantCache.find((t) => t.id === tenantId);
    if (!member || !tenant) return;
    if (!confirm('ដក «' + username + '» ចេញពីហាង «' + tenant.name + '»?\nគណនីនេះនឹងចាកចេញ ហើយអានទិន្នន័យហាងមិនបានទៀត។')) return;
    if (!sbAdminIsCurrent(session)) return;
    return sbAdminWrite(session, async () => {
        try {
            const out = await sbAdminRpc(session, 'admin_remove_member', { p_tenant_id: tenantId, p_username: username });
            if (!sbAdminIsCurrent(session)) return;
            if (!out.ok) { alert('ដកគណនីមិនបាន ៖ ' + sbAdminErrorText(out)); return; }
            showToast('✅ បានដក «' + username + '» ចេញពីហាង!');
            await sbAdminRefresh();
            if (!sbAdminIsCurrent(session)) return;
        } catch (e) {
            if (sbAdminIsCurrent(session)) alert('ដកគណនីមិនបាន — សូមពិនិត្យអ៊ីនធឺណិត ហើយ Refresh បញ្ជីមុនសាកម្តងទៀត!');
        }
    });
}

function copySbInviteLink() {
    const invite = sbLastInvite;
    if (!invite || !invite.link) return;
    return copySensitiveText(invite.link, () => sbLastInvite === invite, () => showToast('✅ បានចម្លង Setup Link!'));
}

function saveSbInviteQr() {
    const invite = sbLastInvite;
    return saveQrImage(invite && invite.link, 'zoew-invite-qr.png');
}

function copySbInviteCode() {
    const invite = sbLastInvite;
    if (!invite) return;
    return copySensitiveText(invite.code, () => sbLastInvite === invite, () => showToast('✅ បានចម្លងកូដអញ្ជើញ!'));
}

function copySbResetCode() {
    const code = sbLastResetCode;
    return copySensitiveText(code, () => sbLastResetCode === code, () => showToast('✅ បានចម្លងកូដ!'));
}

function setupIOSPullToRefresh() {
    if (window.navigator.standalone !== true) return;

    const indicator = document.createElement('div');
    indicator.className = 'ptr-indicator';
    indicator.innerHTML = '<div class="ptr-spinner"></div>';
    document.body.appendChild(indicator);

    const threshold = 100;
    const maxPull = 160;
    let startY = 0;
    let lastPull = 0;
    let pulling = false;
    let refreshing = false;

    function atTop() {
        if (refreshing || isGeneratingKey || signingPrivateKeyJwk) return false;
        if (document.querySelector('.modal.active')) return false;
        return (document.scrollingElement || document.documentElement).scrollTop <= 0;
    }

    function reset() {
        pulling = false;
        lastPull = 0;
        indicator.classList.add('snapping');
        indicator.classList.remove('visible');
        indicator.style.transform = 'translateY(-50px)';
    }

    document.addEventListener('touchstart', (e) => {
        if (!atTop()) { pulling = false; return; }
        startY = e.touches[0].clientY;
        lastPull = 0;
        pulling = true;
        indicator.classList.remove('snapping');
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
        if (!pulling) return;
        if (!atTop()) { reset(); return; }
        const diffY = e.touches[0].clientY - startY;
        if (diffY <= 0) { reset(); return; }
        e.preventDefault();
        lastPull = Math.min(diffY, maxPull);
        indicator.classList.add('visible');
        indicator.style.transform = 'translateY(' + (lastPull - 50) + 'px)';
    }, { passive: false });

    document.addEventListener('touchend', () => {
        if (!pulling) return;
        pulling = false;
        if (lastPull >= threshold) {
            refreshing = true;
            indicator.classList.add('snapping');
            indicator.style.transform = 'translateY(16px)';
            setTimeout(() => window.location.reload(), 200);
        } else {
            reset();
        }
    }, { passive: true });
}

const KG_TAB_CLASS = { home: 'kg-tab-home', shop: 'kg-tab-shop', key: 'kg-tab-key', link: 'kg-tab-link', notice: 'kg-tab-notice', settings: 'kg-tab-settings' };
const KG_TABS = Object.keys(KG_TAB_CLASS);
const KG_TAB_KEY = 'zoekeygen_tab_v2';

const KEYGEN_IDLE_LOGOUT_MS = 30 * 60 * 1000;
let keygenLastActivityAt = 0;
let kgNextTarget = null;

function noteKeygenActivity() {
    if (!authButtonIsLoggedIn || expireIdleKeygenSession()) return;
    keygenLastActivityAt = keygenIdleStamp();
}

function expireIdleKeygenSession() {
    if (!authButtonIsLoggedIn || isGeneratingKey || hasUncopiedKeypair()) return false;
    if (keygenIdleElapsed(keygenLastActivityAt) < KEYGEN_IDLE_LOGOUT_MS) return false;
    keygenLastActivityAt = 0;
    lockKeygenSession(true);
    logoutApp(true);
    showToast('🔒 ចាកចេញដោយស្វ័យប្រវត្តិ ក្រោយមិនប្រើ ' + khmerMinutes(KEYGEN_IDLE_LOGOUT_MS) + ' នាទី — សូមចូលម្តងទៀត។');
    return true;
}

function khmerMinutes(ms) {
    return String(Math.round(ms / 60000)).replace(/\d/g, (d) => '០១២៣៤៥៦៧៨៩'[Number(d)]);
}

function lockKeygenSession(silent) {
    clearSigningKey(true);
    sbAdminLogout();
    invalidateSensitiveSession();
    refreshKgStatus();
    if (!silent) showToast('🔒 វគ្គត្រូវបានចាក់សោ ៖ Signing Key និង Supabase Admin ដកចេញពីសតិរួច។');
}

function setKgText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

function kgBaseUrlText() {
    const input = document.getElementById('setupLinkUrlInput');
    const raw = safeStoreGet(appLocalStore, SETUP_LINK_URL_KEY) || (input && typeof input.value === 'string' ? input.value.trim() : '');
    try { return lookupSetupBaseUrl(raw).href; } catch (e) { return ''; }
}

function refreshKgStatus() {
    const loggedIn = !!authButtonIsLoggedIn;
    const keyLoaded = !!signingPrivateKeyJwk;
    const shopIn = !!sbAdminSession;
    const baseUrl = kgBaseUrlText();
    const chip = (id, on, text) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = text;
        el.classList.toggle('on', on);
    };
    chip('kgChipLogin', loggedIn, loggedIn ? '🔐 ចូលរួច' : '🔐 មិនទាន់ចូល');
    chip('kgChipShop', shopIn, shopIn ? '🏪 Supabase Admin ចូលរួច' : '🏪 Supabase មិនទាន់ចូល');
    chip('kgChipKey', keyLoaded, keyLoaded ? '🔑 Signing Key Load រួច' : '🔑 Signing Key · ពេលធ្វើ Key Firebase');
    const user = auth && auth.currentUser && auth.currentUser.email ? auth.currentUser.email : '';
    setKgText('kgSessionUser', loggedIn && user ? user : '—');
    setKgText('kgSessionKey', keyLoaded ? 'Load រួច · ដកចេញក្រោយមិនប្រើ ' + khmerMinutes(SIGNING_KEY_IDLE_MS) + ' នាទី' : 'មិនទាន់ Load');
    setKgText('kgSessionShop', shopIn ? 'ចូលរួច · ដកចេញក្រោយមិនប្រើ ' + khmerMinutes(SB_ADMIN_IDLE_MS) + ' នាទី' : 'មិនទាន់ចូល');
    setKgText('kgSessionNote', 'ចាកចេញពី ZoeKeyGen ដោយស្វ័យប្រវត្តិក្រោយមិនប្រើ ' + khmerMinutes(KEYGEN_IDLE_LOGOUT_MS)
        + ' នាទី · PIN ការពារ Config · ការចងចាំ និងស្ដារ Signing Key · ការចូលដោយក្រយៅដៃ · «ចាក់សោវគ្គឥឡូវ» ដក Signing Key និង Supabase Admin ចេញពីសតិភ្លាម។');
    let host = '';
    try { host = shopIn ? new URL(sbAdminSession.url).host : ''; } catch (e) {}
    const email = document.getElementById('sbAdminEmailInput');
    setKgText('sbAdminLineText', 'Supabase Admin ចូលរួច' + (email && email.value ? ' · ' + email.value : '') + (host ? ' · ' + host : ''));
    setKgText('setupLinkBaseShow', baseUrl || 'មិនទាន់កំណត់');
    if (!loggedIn) kgNextTarget = { text: 'ចូលប្រព័ន្ធ', login: true };
    else if (!shopIn) kgNextTarget = { text: 'ចូល Supabase Admin ដើម្បីគ្រប់គ្រងហាង', tab: 'shop', id: 'sbAdminUrlInput' };
    else if (!baseUrl) kgNextTarget = { text: 'កំណត់ Base URL របស់ ZoeW (សម្រាប់ Link អញ្ជើញ)', tab: 'settings', id: 'setupLinkUrlInput' };
    else kgNextTarget = { text: 'រួចរាល់ — បង្កើត ឬគ្រប់គ្រងហាងបាន', tab: 'shop', id: 'sbNewShopBtn', done: true };
    const btn = document.getElementById('kgNextBtn');
    if (btn) {
        btn.textContent = (kgNextTarget.done ? '✅ ' : '➡️ ជំហានបន្ទាប់ ៖ ') + kgNextTarget.text;
        btn.classList.toggle('done', !!kgNextTarget.done);
    }
    renderKgHome();
}

function kgAttentionItems() {
    if (!authButtonIsLoggedIn) return [];
    const now = getServerNow();
    const items = [];
    if (sbAdminIsCurrent(sbAdminSession) && !sbTenantReadFailed) {
        sbTenantCache.forEach((row) => {
            const state = sbTenantState(row);
            const until = Date.parse(String(row.expires_at || ''));
            if (state === 'revoked' || !isFinite(until)) return;
            if (state === 'expired' || until - now <= KG_SOON_MS) {
                items.push({ rank: until, kind: 'shop', id: row.id, action: 'sb-extend', title: row.name, text: kgDaysLeftText(until, now) + ' (' + kgDateText(until) + ')', button: '⏳ ពន្យារ' });
                return;
            }
            const problem = sbPolicyReadFailed ? '' : sbRestoreProblem(row);
            if (problem) items.push({ rank: Infinity, kind: 'shop', id: row.id, action: 'sb-restore', title: row.name, text: 'ការស្តារ ៖ ⚠️ ' + problem, button: '🔄 កំណត់' });
        });
    }
    const store = secureKeyStoreNow();
    keyListCache.forEach((row) => {
        const truth = keyRowTruth(row, store);
        if (keyRowCategory(row, now, truth) !== 'soon') return;
        items.push({ rank: truth.expiresAt, kind: 'key', id: row.id, action: 'extend', title: 'Key · ' + (row.note || row.id), text: kgDaysLeftText(truth.expiresAt, now) + ' (' + kgDateText(truth.expiresAt) + ')', button: '⏳ បន្ថែម' });
    });
    return items.sort((x, y) => x.rank - y.rank).slice(0, 8);
}

function kgLiveShops() {
    if (!authButtonIsLoggedIn || !sbAdminIsCurrent(sbAdminSession) || sbTenantReadFailed || sbDeviceReadFailed) return [];
    const liveNow = sbActivityNow();
    return sbTenantCache.map((row) => ({ row, act: sbShopActivity(row.id, liveNow), now: liveNow })).filter((x) => x.act.state === 'on');
}

function kgLiveDevicesText(item) {
    const live = item.act.devices.filter((d) => sbDeviceAge(d, item.now) <= SB_DEVICE_LIVE_MS);
    const names = live.slice(0, 3).map((d) => {
        const member = sbMemberCache.find((m) => m.user_id && m.user_id === d.user_id);
        const model = seatMetaText(d.model, 80);
        return (member ? member.username : 'គណនីមិនស្គាល់') + (model ? ' (' + model + ')' : '');
    });
    return khmerNumber(live.length) + ' ឧបករណ៍ · ' + names.join(' · ') + (live.length > 3 ? ' · …' : '');
}

function renderKgLive(live) {
    const card = document.getElementById('kgLiveCard');
    const list = document.getElementById('kgLiveList');
    const homeLive = document.getElementById('kgHomeLiveText');
    const shown = authButtonIsLoggedIn && sbAdminIsCurrent(sbAdminSession) && !sbTenantReadFailed;
    if (card) card.classList.toggle('hidden', !shown);
    if (homeLive) {
        homeLive.textContent = shown && live.length ? khmerNumber(live.length) + ' ហាងកំពុងប្រើឥឡូវ' : '';
        homeLive.classList.toggle('hidden', !(shown && live.length));
    }
    if (!list) return;
    if (!shown) { list.textContent = ''; return; }
    if (sbDeviceReadFailed) { list.innerHTML = '<div class="kg-empty">⚠️ អានបញ្ជីឧបករណ៍មិនបាន — មិនដឹងថាហាងណាកំពុងប្រើ</div>'; return; }
    list.innerHTML = live.length ? live.map((item) => '<div class="kg-attn"><div class="kg-attn-text"><b>' + sbLiveDotHtml('on') + escapeHtml(item.row.name) + '</b><span>'
        + escapeHtml(kgLiveDevicesText(item)) + '</span></div>'
        + '<button type="button" class="btn-mini seat-action-info" data-kg-kind="shop" data-kg-id="' + escapeHtml(item.row.id) + '" data-kg-do="sb-open">មើល</button></div>').join('')
        : '<div class="kg-empty">' + escapeHtml('មិនទាន់មានហាងកំពុងប្រើក្នុង ' + khmerNumber(SB_DEVICE_LIVE_MS / 60000) + ' នាទីចុងក្រោយ') + '</div>';
}

function renderKgHome() {
    const now = getServerNow();
    const shopText = document.getElementById('kgHomeShopText');
    if (shopText) {
        if (!authButtonIsLoggedIn || !sbAdminIsCurrent(sbAdminSession)) shopText.textContent = 'ចូល Supabase Admin ដើម្បីមើលហាង';
        else if (sbTenantReadFailed) shopText.textContent = '⚠️ អានបញ្ជីហាងមិនបាន';
        else shopText.textContent = khmerNumber(sbTenantCache.length) + ' ហាង · ' + khmerNumber(sbTenantCache.filter((row) => sbTenantCategory(row, now) !== 'off').length) + ' សកម្ម';
    }
    renderKgLive(kgLiveShops());
    const keyText = document.getElementById('kgHomeKeyText');
    const store = secureKeyStoreNow();
    const unverified = authButtonIsLoggedIn ? keyListCache.map((row) => keyRowTruth(row, store)).filter((truth) => !truth.known) : [];
    if (keyText) keyText.textContent = authButtonIsLoggedIn ? khmerNumber(keyListCache.length) + ' Key · អតិថិជន Firebase' + (unverified.length ? ' · ' + khmerNumber(unverified.length) + ' មិនទាន់ផ្ទៀង' : '') : '—';
    const list = document.getElementById('kgAttentionList');
    if (!list) return;
    const items = kgAttentionItems();
    const waiting = unverified.length ? '<div class="kg-empty">' + escapeHtml('🔐 ' + khmerNumber(unverified.length) + ' Key មិនទាន់ផ្ទៀងថ្ងៃផុត · ' + unverified[0].why) + '</div>' : '';
    list.innerHTML = items.map((item) => '<div class="kg-attn"><div class="kg-attn-text"><b>' + escapeHtml(item.title) + '</b><span>' + escapeHtml(item.text) + '</span></div>'
        + '<button type="button" class="btn-mini seat-action-info" data-kg-kind="' + escapeHtml(item.kind) + '" data-kg-id="' + escapeHtml(item.id) + '" data-kg-do="' + escapeHtml(item.action) + '">' + escapeHtml(item.button) + '</button></div>').join('')
        + (waiting || (items.length ? '' : '<div class="kg-empty">✅ មិនទាន់មានអ្វីត្រូវធ្វើ</div>'));
}

function sbTenantCardOf(id) {
    const body = document.getElementById('sbTenantListBody');
    if (!body || typeof body.querySelectorAll !== 'function') return null;
    return Array.from(body.querySelectorAll('[data-tenant-card]')).find((el) => el.getAttribute('data-tenant-card') === id) || null;
}

function runKgAttention(kind, id, action) {
    if (kind === 'shop') {
        switchKgTab('shop');
        kgOpenItems.shop.add(id);
        renderSbTenantList();
        if (action === 'sb-open') {
            if (!sbTenantCardOf(id)) {
                sbTenantFilter = 'all';
                const search = document.getElementById('sbTenantSearchInput');
                if (search) search.value = '';
                renderSbTenantList();
            }
            const card = sbTenantCardOf(id);
            if (card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'center' });
            return;
        }
        sbTenantAction(id, action);
    } else if (kind === 'key') {
        switchKgTab('key');
        kgOpenItems.key.add(id);
        renderKeyList();
        openExtendModal(id);
    }
}

function goToKgNext() {
    const target = kgNextTarget;
    if (!target) return;
    if (target.login) { showLoginModalWithPrefill(); return; }
    switchKgTab(target.tab);
    const el = document.getElementById(target.id);
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center' });
    if (el && typeof el.focus === 'function') el.focus({ preventScroll: true });
}

function openKgSettings() {
    if (authButtonIsLoggedIn) switchKgTab('settings');
    else openConfigFlow();
}

function kgToggleNewShop(force) {
    const box = document.getElementById('sbNewShopBox');
    if (!box) return;
    const show = typeof force === 'boolean' ? force : box.classList.contains('hidden');
    box.classList.toggle('hidden', !show);
    if (!show) return;
    const name = document.getElementById('sbTenantNameInput');
    if (typeof box.scrollIntoView === 'function') box.scrollIntoView({ block: 'start' });
    if (name) name.focus({ preventScroll: true });
}

function kgStartNewShop() {
    switchKgTab('shop');
    if (sbAdminIsCurrent(sbAdminSession)) { kgToggleNewShop(true); return; }
    const field = document.getElementById('sbAdminUrlInput');
    const target = field && !field.value ? field : document.getElementById('sbAdminPasswordInput');
    if (target) target.focus({ preventScroll: true });
    showToast('ℹ️ សូមចូល Supabase Admin មុន ទើបបង្កើតហាងបាន');
}

function saveSetupLinkBaseUrl() {
    const input = document.getElementById('setupLinkUrlInput');
    if (!input) return;
    const raw = input.value.trim();
    if (!raw) {
        safeStoreRemove(appLocalStore, SETUP_LINK_URL_KEY);
        refreshKgStatus();
        return;
    }
    let base;
    try { base = lookupSetupBaseUrl(raw); } catch (e) { alert('សូមបញ្ចូល Base URL ត្រឹមត្រូវ (ចាប់ផ្តើមដោយ https://)!'); return; }
    input.value = base.origin + base.pathname;
    safeStoreSet(appLocalStore, SETUP_LINK_URL_KEY, input.value);
    refreshKgStatus();
    showToast('✅ រក្សាទុក Base URL ៖ ' + input.value);
}

let kgAskPending = null;

function kgAskDaysValue() {
    const input = document.getElementById('kgAskDaysInput');
    const raw = input ? String(input.value).trim() : '';
    const days = Number(raw);
    return /^\d+$/.test(raw) ? days : NaN;
}

function refreshKgAskPreview() {
    const pending = kgAskPending;
    const preview = document.getElementById('kgAskPreview');
    const ok = document.getElementById('kgAskOkBtn');
    if (!pending || !preview || !ok) return;
    const spec = pending.spec;
    let text = '';
    let valid = false;
    if (spec.kind === 'days') {
        const days = kgAskDaysValue();
        valid = Number.isInteger(days) && days >= 1 && days <= spec.max;
        if (!valid) text = '⚠️ ចំនួនថ្ងៃត្រូវជាលេខគត់ ១ ដល់ ' + khmerNumber(spec.max);
        else if (spec.base !== null && spec.base !== undefined) text = 'ផុតថ្មីប្រមាណ ៖ ' + kgDateText(Math.max(spec.base, getServerNow()) + days * 86400000);
        document.querySelectorAll('#kgAskQuick [data-act="setKgAskDays"]').forEach((chip) => {
            chip.classList.toggle('on', chip.getAttribute('data-args') === '[' + days + ']');
        });
    } else {
        const picked = document.querySelector('#kgAskChoiceBox input[name="kgAskChoice"]:checked');
        valid = !!picked;
        document.querySelectorAll('#kgAskChoiceBox .kg-choice').forEach((el) => {
            const radio = el.querySelector('input');
            el.classList.toggle('on', !!radio && radio.checked);
        });
    }
    preview.textContent = text;
    preview.classList.toggle('hidden', !text);
    preview.classList.toggle('bad', !valid);
    ok.disabled = !valid;
}

function setKgAskDays(days) {
    const input = document.getElementById('kgAskDaysInput');
    if (!input || !kgAskPending) return;
    input.value = String(days);
    refreshKgAskPreview();
}

function kgAsk(spec) {
    if (kgAskPending) closeModal('kgAskModal');
    return new Promise((resolve) => {
        kgAskPending = { resolve: resolve, spec: spec };
        setKgText('kgAskTitle', spec.title || '');
        setKgText('kgAskText', spec.text || '');
        const ok = document.getElementById('kgAskOkBtn');
        if (ok) ok.textContent = spec.okText || 'យល់ព្រម';
        const daysBox = document.getElementById('kgAskDaysBox');
        const choiceBox = document.getElementById('kgAskChoiceBox');
        if (daysBox) daysBox.classList.toggle('hidden', spec.kind !== 'days');
        if (choiceBox) {
            choiceBox.classList.toggle('hidden', spec.kind !== 'choice');
            choiceBox.innerHTML = spec.kind === 'choice' ? spec.options.map((option) => '<label class="kg-choice"><input type="radio" name="kgAskChoice" value="'
                + escapeHtml(option.value) + '" data-act="refreshKgAskPreview" data-on="change"' + (option.value === spec.value ? ' checked' : '') + '><span><b>'
                + escapeHtml(option.label) + '</b>' + (option.hint ? '<span>' + escapeHtml(option.hint) + '</span>' : '') + '</span></label>').join('') : '';
        }
        const input = document.getElementById('kgAskDaysInput');
        if (input) {
            input.max = String(spec.max || '');
            input.value = spec.kind === 'days' ? String(spec.value || '') : '';
        }
        openModalHelper('kgAskModal');
        refreshKgAskPreview();
        const first = spec.kind === 'days' ? input : document.querySelector('#kgAskChoiceBox input:checked, #kgAskChoiceBox input');
        if (first) first.focus({ preventScroll: true });
    });
}

function confirmKgAsk() {
    const pending = kgAskPending;
    if (!pending) return;
    let value;
    if (pending.spec.kind === 'days') {
        const days = kgAskDaysValue();
        if (!Number.isInteger(days) || days < 1 || days > pending.spec.max) { refreshKgAskPreview(); return; }
        value = String(days);
    } else {
        const picked = document.querySelector('#kgAskChoiceBox input[name="kgAskChoice"]:checked');
        if (!picked) { refreshKgAskPreview(); return; }
        value = picked.value;
    }
    kgAskPending = null;
    closeModal('kgAskModal');
    pending.resolve(value);
}

function cancelKgAsk() {
    closeModal('kgAskModal');
}

function setExtendDays(days) {
    const input = document.getElementById('extendDaysInput');
    if (!input) return;
    input.value = String(days);
    refreshExtendPreview();
}

function refreshExtendPreview() {
    const preview = document.getElementById('extendPreview');
    const input = document.getElementById('extendDaysInput');
    if (!preview || !input) return;
    const row = keyListCache.find((r) => r.id === extendTargetId);
    const days = Number(input.value);
    const truth = row ? keyRowTruth(row) : null;
    let text = '';
    if (truth && truth.secure && !truth.expiresAt) text = 'ℹ️ ថ្ងៃផុតពិតរបស់ Key សុវត្ថិភាពនៅលើ Server សុវត្ថិភាព';
    else if (truth && truth.expiresAt && Number.isFinite(days) && days > 0) text = 'ផុតថ្មីប្រមាណ ៖ ' + kgDateText(Math.max(truth.expiresAt, getServerNow()) + days * 86400000);
    preview.textContent = text;
    preview.classList.toggle('hidden', !text);
    document.querySelectorAll('#extendModal [data-act="setExtendDays"]').forEach((chip) => {
        chip.classList.toggle('on', chip.getAttribute('data-args') === '[' + days + ']');
    });
}

function switchKgTab(name) {
    const tab = KG_TABS.indexOf(name) === -1 ? 'home' : name;
    const box = document.getElementById('appContainer');
    if (!box) return;
    KG_TABS.forEach((t) => box.classList.toggle(KG_TAB_CLASS[t], t === tab));
    document.querySelectorAll('#kgTabBar .kg-tab').forEach((b) => {
        const on = b.getAttribute('data-tab') === tab;
        b.classList.toggle('active', on);
        b.setAttribute('aria-current', on ? 'page' : 'false');
    });
    safeStoreSet(appLocalStore, KG_TAB_KEY, tab);
    try { window.scrollTo(0, 0); } catch (e) {}
}

document.addEventListener('DOMContentLoaded', () => {
    if (window.ZoeErrors) ZoeErrors.init('zoekeygen', 'zoekeygen@' + APP_VERSION);
    if (window.ZoeLicense) window.ZoeLicense.syncServerTime().catch(() => {});
    initFirebase();
    updateSigningKeyBadge();
    restoreSetupLinkBaseUrl();
    restoreSbAdminConfig();
    switchKgTab(safeStoreGet(appLocalStore, KG_TAB_KEY) || 'home');
    refreshKgStatus();
    refreshBiometricUi();
    setupIOSPullToRefresh();

    setupActionDelegation();
    setupModalFocusTrap();
    setupConnectionRecovery();

    document.addEventListener('pointerdown', noteSigningKeyActivity, { capture: true, passive: true });
    document.addEventListener('keydown', noteSigningKeyActivity, { capture: true, passive: true });
    document.addEventListener('pointerdown', sbAdminActivity, { capture: true, passive: true });
    document.addEventListener('keydown', sbAdminActivity, { capture: true, passive: true });
    ['pointerdown', 'keydown'].forEach((evt) => document.addEventListener(evt, noteKeygenActivity, { capture: true, passive: true }));
    setInterval(expireIdleSigningKey, 30000);
    setInterval(expireIdleSbAdmin, 30000);
    setInterval(expireIdleKeygenSession, 30000);
    setInterval(() => { sbActivityRefresh(false); }, SB_ACTIVITY_REFRESH_MS);
    ['pointerdown', 'keydown'].forEach((evt) => document.addEventListener(evt, sbListPress, { capture: true, passive: true }));
    ['pointerup', 'pointercancel', 'keyup'].forEach((evt) => document.addEventListener(evt, sbListRelease, { capture: true, passive: true }));
    window.addEventListener('blur', sbListRelease);
    ['pointerdown', 'keydown'].forEach((evt) => document.addEventListener(evt, keyListPress, { capture: true, passive: true }));
    ['pointerup', 'pointercancel', 'keyup'].forEach((evt) => document.addEventListener(evt, keyListRelease, { capture: true, passive: true }));
    window.addEventListener('blur', keyListRelease);

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) return;
        expireIdleSigningKey();
        expireIdleSbAdmin();
        expireIdleKeygenSession();
        renderConnectionStatus();
        retryFirebaseSdkNow();
        nudgeDatabaseConnection();
        retryPendingRoleCheck();
        sbActivityRefresh(false);
    });

    requestSessionSigningKeyRestoreIfEligible();

    document.querySelectorAll('.modal').forEach((modal) => {
        modal.addEventListener('mousedown', (e) => {
            if (e.target !== modal || modal.dataset.nodismiss === 'true') return;
            const fnName = modal.getAttribute('data-close');
            if (fnName && typeof window[fnName] === 'function') window[fnName]();
            else closeModal(modal.id);
        });
    });

    const keyListBody = document.getElementById('keyListBody');
    if (keyListBody) {
        keyListBody.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-key-id]');
            if (!btn) return;
            const id = btn.dataset.keyId;
            if (btn.dataset.action === 'key-toggle') toggleKgItem('key', id);
            else if (btn.dataset.action === 'revoke') toggleRevokeKey(id);
            else if (btn.dataset.action === 'extend') openExtendModal(id);
            else if (btn.dataset.action === 'devices') setKeySeatLimit(id);
            else if (btn.dataset.action === 'release') releaseKeySeat(id);
            else if (btn.dataset.action === 'secure-inventory') openSecureSeatInventory(id);
            else if (btn.dataset.action === 'secure-seats') manageSecureSeats(id);
            else if (btn.dataset.action === 'secure-setup') openSecureKeySetup(id);
        });
    }

    const sbTenantListBody = document.getElementById('sbTenantListBody');
    if (sbTenantListBody) {
        sbTenantListBody.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-tenant-id]');
            if (btn && !sbTenantRowAction(btn)) sbTenantAction(btn.dataset.tenantId, btn.dataset.action);
        });
    }

    ['kgAttentionList', 'kgLiveList'].forEach((listId) => {
        const list = document.getElementById(listId);
        if (!list) return;
        list.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-kg-kind]');
            if (btn) runKgAttention(btn.dataset.kgKind, btn.dataset.kgId, btn.dataset.kgDo);
        });
    });

    const noticeListBody = document.getElementById('noticeListBody');
    if (noticeListBody) {
        noticeListBody.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-notice-id]');
            if (!btn || btn.dataset.action !== 'delete-notice') return;
            deleteNotice(btn.dataset.noticeId);
        });
    }

    revealAppAfterBoot();
});
