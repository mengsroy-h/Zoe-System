import { captureClockOperation, getServerNow, serverClockIsTrustworthy } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { dataState, firebaseState, uiState } from '../core/state';
import { viewState } from '../core/view-state';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { isMobileDevice } from '../core/timezone';
import { sameShop, shopScope } from '../core/shop-scope';
import { DB_LISTENER_KEY_HISTORY, LICENSE_APP_CODE } from '../core/text';
import { isNativeAndroid } from '../platform/native';
import { installedDisplay } from '../platform/orientation';
import { fetchWithTimeout, withTimeout } from '../services/network';
import { dismissNotifyFeed, expiryScheduleTimes, fetchNotifyFeed, openNotifyDrawer } from './notifications';
import { shopExpiryScheduleTag } from './shop-expiry';
import { phoneShowsNotifications } from './device-info';
import { endAppLockExcuse, noteAppLockExcuse } from '../services/app-lock-state';
import { dbListenerViewIsStale } from '../services/listener-health';
import { quietFailure, quietly } from '../core/quiet';
import { fieldsOf } from '../core/check';

type StandaloneNavigator = Navigator & { standalone?: boolean };
type PushNotificationsPlugin = import('@capacitor/push-notifications').PushNotificationsPlugin;
type PluginListenerHandle = import('@capacitor/core').PluginListenerHandle;
type NativePush = { PN: PushNotificationsPlugin };
type PushReply = { status: number; body: unknown };
type PushReplyBody = { ok?: unknown; reason?: unknown } | null | undefined;
type NativePermission = { receive: string };

export type PushStatus = 'unknown' | 'unsupported' | 'needs-install' | 'native-unconfigured' | 'no-license'
    | 'no-account' | 'shop-inactive' | 'off' | 'off-pending' | 'busy' | 'on' | 'denied' | 'server-off' | 'error';

export const PUSH_FUNCTION_PATH = '/.netlify/functions/push';
export const PUSH_STATE_KEY = 'zoew_push_v1';
export const PUSH_TIMEOUT_MS = 12000;
export const PUSH_NATIVE_REGISTER_TIMEOUT_MS = 20000;
export const PUSH_RESYNC_MS = 6 * 60 * 60 * 1000;
export const PUSH_RESYNC_RETRY_MS = 15 * 60 * 1000;
export const PUSH_SCHEDULE_MIN_GAP_MS = 10 * 60 * 1000;
export const PUSH_SCHEDULE_REFRESH_MS = 6 * 60 * 60 * 1000;
export const FCM_CHANNEL_ID = 'zoew_notify';
export const PUSH_OPEN_PARAM = 'notify';
export const pushNativeBuild = { fcm: typeof __FCM_CONFIGURED__ !== 'undefined' && __FCM_CONFIGURED__ === true };

export const PUSH_STATUS_TEXT: Record<PushStatus, string> = {
    unknown: '⏳ កំពុងពិនិត្យ…',
    unsupported: '⚠️ Browser នេះមិនគាំទ្រការជូនដំណឹងលើទូរស័ព្ទ',
    'needs-install': 'iPhone ៖ ចុច Share ➜ «Add to Home Screen» រួចបើក ZoeW ពីរូបនៅលើអេក្រង់ ទើបបើកការជូនដំណឹងបាន',
    'native-unconfigured': '⚠️ APK នេះមិនទាន់ភ្ជាប់ FCM (google-services.json) — សូមដំឡើង APK ថ្មី',
    'no-license': '⚠️ ឧបករណ៍នេះមិនទាន់ Activate — ការជូនដំណឹងត្រូវការ Activation Key',
    'no-account': '⚠️ សូមចូលប្រព័ន្ធម្តងទៀត រួចបើកការជូនដំណឹង — ការជូនដំណឹងចងនឹងគណនីហាង',
    'shop-inactive': '⛔ ហាងនេះផុតកំណត់ ឬត្រូវបានបិទ — សូមទាក់ទងអ្នកលក់',
    off: 'ការជូនដំណឹងលើទូរស័ព្ទបិទ — បើកវាដើម្បីទទួលដំណឹងពីអ្នកលក់ និងកញ្ចប់ជិតដល់ពេលត្រឡប់ ទោះ App បិទ',
    'off-pending': '⏳ បិទលើទូរស័ព្ទនេះរួច តែ Server មិនទាន់បញ្ជាក់ — ដំណឹងអាចនៅលោតមក រហូតដល់មានអ៊ីនធឺណិត ហើយ App ប្រាប់ Server ម្តងទៀតដោយខ្លួនឯង',
    busy: '⏳ កំពុងភ្ជាប់…',
    on: '✅ បើករួច — ដំណឹងពីអ្នកលក់ និងការរំលឹកកញ្ចប់ជិតដល់ពេលត្រឡប់ (ម៉ោង ៨ ព្រឹក) លោតលើទូរស័ព្ទ ទោះ App បិទ',
    denied: '⛔ ទូរស័ព្ទបដិសេធការជូនដំណឹង — បើកវិញក្នុង Settings របស់ទូរស័ព្ទ ➜ ZoeW ➜ Notifications',
    'server-off': '⚠️ Server មិនទាន់កំណត់ការជូនដំណឹង (VAPID/FCM) — សូមទាក់ទងអ្នកលក់',
    error: '⚠️ បើកការជូនដំណឹងមិនបាន — ពិនិត្យអ៊ីនធឺណិត រួចសាកម្តងទៀត'
};
export const PUSH_DENIED_BROWSER_TEXT = '⛔ Browser បដិសេធការជូនដំណឹង — បើក Settings របស់ Browser ➜ Notifications ➜ អនុញ្ញាត ZoeW';

export function pushStatusText(status: PushStatus): string {
    if (status === 'denied' && !isNativeAndroid() && navigator.standalone !== true && !(isMobileDevice() && installedDisplay())) return PUSH_DENIED_BROWSER_TEXT;
    return PUSH_STATUS_TEXT[status] || PUSH_STATUS_TEXT.unknown;
}

interface PushSaved {
    on: boolean;
    kind: string;
    token: string;
    syncedAt: number;
    failedAt: number;
    failedShop: string;
    schedSig: string;
    schedAt: number;
    shop: string;
    offToken: string;
    offOp: number;
    offFailedAt: number;
}

interface PushRuntime {
    nativeListeners: boolean;
    nativeEnabling: boolean;
    nativeWanted: boolean;
    nativeWatchdogSeq: number;
    nativeModule: Promise<NativePush> | null;
    nativePermission: string;
    nativePermissionSeq: number;
    scheduleAttemptAt: number;
    scheduleInFlight: boolean;
    nativePendingToken: string;
    webKeyChecked: boolean;
    offSends: Set<Promise<boolean>>;
}

export const pushRuntime: PushRuntime = {
    nativeListeners: false,
    nativeEnabling: false,
    nativeWanted: false,
    nativeWatchdogSeq: 0,
    nativeModule: null,
    nativePermission: '',
    nativePermissionSeq: 0,
    scheduleAttemptAt: 0,
    scheduleInFlight: false,
    nativePendingToken: '',
    webKeyChecked: false,
    offSends: new Set()
};

let pushSessionGeneration = 0;
let pushScheduleRun: { current: () => boolean } | null = null;

export function resetPushScheduleSession() {
    pushSessionGeneration++;
    pushScheduleRun = null;
    pushRuntime.scheduleInFlight = false;
    pushRuntime.scheduleAttemptAt = 0;
    pushRuntime.nativeWatchdogSeq++;
    pushRuntime.nativeEnabling = false;
    if (uiState.pushStatus === 'busy') {
        setStatus('off');
        refreshPushStatus();
    }
}

function readSaved(): PushSaved {
    let raw: Partial<Record<keyof PushSaved, unknown>> | null = null;
    try { raw = JSON.parse(safeStoreGet(appLocalStore, PUSH_STATE_KEY) || 'null'); } catch (e) { raw = null; }
    return {
        on: !!(raw && raw.on === true),
        kind: raw && typeof raw.kind === 'string' ? raw.kind : '',
        token: raw && typeof raw.token === 'string' ? raw.token : '',
        syncedAt: raw && typeof raw.syncedAt === 'number' ? raw.syncedAt : 0,
        failedAt: raw && typeof raw.failedAt === 'number' ? raw.failedAt : 0,
        failedShop: raw && typeof raw.failedShop === 'string' ? raw.failedShop : '',
        schedSig: raw && typeof raw.schedSig === 'string' ? raw.schedSig : '',
        schedAt: raw && typeof raw.schedAt === 'number' ? raw.schedAt : 0,
        shop: raw && typeof raw.shop === 'string' ? raw.shop : '',
        offToken: raw && typeof raw.offToken === 'string' ? raw.offToken : '',
        offOp: raw && typeof raw.offOp === 'number' && Number.isSafeInteger(raw.offOp) && raw.offOp > 0 ? raw.offOp : 0,
        offFailedAt: raw && typeof raw.offFailedAt === 'number' ? raw.offFailedAt : 0
    };
}

function writeSaved(patch: Partial<PushSaved>) {
    const next = Object.assign(readSaved(), patch);
    safeStoreSet(appLocalStore, PUSH_STATE_KEY, JSON.stringify(next));
    return next;
}

function setStatus(status: PushStatus) {
    uiState.pushStatus = status;
}

let pushBusyOwner = 0;

function beginBusy(): number {
    setStatus('busy');
    return ++pushBusyOwner;
}

function endAbandonedBusy(owner: number) {
    if (owner !== pushBusyOwner || uiState.pushStatus !== 'busy' || pushRuntime.nativeEnabling) return;
    setStatus('off');
    refreshPushStatus();
}

function pushStep<T>(value: T | Promise<T>, label: string): Promise<T> {
    return withTimeout(Promise.resolve(value), PUSH_TIMEOUT_MS, label);
}

function armNativeRegisterWatchdog() {
    const seq = ++pushRuntime.nativeWatchdogSeq;
    setTimeout(() => {
        if (seq !== pushRuntime.nativeWatchdogSeq || !pushRuntime.nativeEnabling || uiState.pushStatus !== 'busy') return;
        pushRuntime.nativeEnabling = false;
        setStatus('error');
    }, PUSH_NATIVE_REGISTER_TIMEOUT_MS);
}

export function pushSupport(): 'native' | 'web' | 'needs-install' | 'native-unconfigured' | 'unsupported' {
    if (isNativeAndroid()) return pushNativeBuild.fcm ? 'native' : 'native-unconfigured';
    try {
        const nav = navigator;
        const hasWorker = !!nav && 'serviceWorker' in nav;
        const hasPush = typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window;
        if (hasWorker && hasPush) return 'web';
        if (nav && nav.standalone === false) return 'needs-install';
        return 'unsupported';
    } catch (e) {
        return 'unsupported';
    }
}

export function activationKey(): string {
    try {
        const lic = typeof window !== 'undefined' ? window.ZoeLicense : null;
        if (!lic || typeof lic.activationKeyString !== 'function') return '';
        return String(lic.activationKeyString(LICENSE_APP_CODE) || '');
    } catch (e) {
        return '';
    }
}

export function pushUsesShopAccount(): boolean {
    return viewState.backendKind === 'supabase';
}

export function pushIdentityMissing(): PushStatus | '' {
    if (pushUsesShopAccount()) {
        const user = firebaseState.auth && firebaseState.auth.currentUser;
        return user && typeof user.getIdToken === 'function' ? '' : 'no-account';
    }
    return activationKey() ? '' : 'no-license';
}

function capturePushIdentity() {
    const session = pushSessionGeneration;
    const requestAuth = firebaseState.auth;
    const requestDb = firebaseState.db;
    const requestSdk = firebaseState.fb;
    const generation = firebaseState.authGeneration;
    const user = requestAuth?.currentUser;
    const backend = viewState.backendKind;
    const shop = shopScope();
    const license = pushUsesShopAccount() ? '' : activationKey();
    return () => pushSessionGeneration === session
        && firebaseState.auth === requestAuth && firebaseState.db === requestDb && firebaseState.fb === requestSdk
        && firebaseState.authGeneration === generation && requestAuth?.currentUser === user
        && viewState.backendKind === backend && shopScope() === shop
        && (backend === 'supabase' || activationKey() === license);
}

export async function pushCredential(current = capturePushIdentity()): Promise<{ license: string } | { supabase: string } | null> {
    if (!current()) return null;
    if (pushUsesShopAccount()) {
        const user = firebaseState.auth && firebaseState.auth.currentUser;
        if (!user || typeof user.getIdToken !== 'function') return null;
        try {
            const token = String(await pushStep(user.getIdToken(), 'Push identity timed out') || '');
            return token && current() ? { supabase: token } : null;
        } catch (e) {
            return null;
        }
    }
    const license = activationKey();
    return license ? { license: license } : null;
}

export function pushShopMoved(saved: PushSaved): boolean {
    const here = shopScope();
    return !!here && !sameShop(saved.shop, here);
}

function missingIdentityStatus(): PushStatus {
    return pushUsesShopAccount() ? 'no-account' : 'no-license';
}

export function b64urlToBytes(text: string): Uint8Array<ArrayBuffer> {
    const raw = String(text || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = raw.length % 4 ? '===='.slice(raw.length % 4) : '';
    const bin = atob(raw + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

function bytesToB64url(buf: ArrayBuffer | null): string {
    if (!buf) return '';
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function readReply(res: Response) {
    return res.json().then((body) => ({ status: res.status, body: body }), () => ({ status: res.status, body: null }));
}

export function postPush(op: string, payload: unknown): Promise<PushReply> {
    return fetchWithTimeout(PUSH_FUNCTION_PATH + '?op=' + op, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
    }, PUSH_TIMEOUT_MS, 'Push ' + op + ' timed out', readReply).then((out) => out.body, () => ({ status: 0, body: null }));
}

export function fetchPushConfig(): Promise<{ vapidPublicKey: string; web: boolean; fcm: boolean } | null> {
    return fetchWithTimeout(PUSH_FUNCTION_PATH + '?op=config', { method: 'GET', cache: 'no-store' }, PUSH_TIMEOUT_MS,
        'Push config timed out', readReply).then((out) => {
        const b = out && out.body && out.body.body;
        if (!out || !out.body || out.body.status !== 200 || !b || typeof b !== 'object') return null;
        return { vapidPublicKey: typeof b.vapidPublicKey === 'string' ? b.vapidPublicKey : '', web: b.web === true, fcm: b.fcm === true };
    }, () => null);
}

function replyOk(reply: PushReply | null) {
    return !!(reply && reply.status === 200 && reply.body && fieldsOf(reply.body).ok === true);
}

function statusFromReply(reply: PushReply): PushStatus {
    const reason = reply && reply.body && typeof (reply.body as NonNullable<PushReplyBody>).reason === 'string' ? (reply.body as { reason: string }).reason : '';
    if (/^(vapid|fcm):unset$/.test(reason)) return 'server-off';
    if (/^license:(format|signature|app|unknown|revoked|expired)$/.test(reason)) return 'no-license';
    if (reason === 'supabase:unset') return 'server-off';
    if (reason === 'supabase:session' || reason === 'supabase:account') return 'no-account';
    if (reason === 'supabase:inactive') return 'shop-inactive';
    return 'error';
}

export function refreshPushStatus() {
    const support = pushSupport();
    if (support === 'unsupported' || support === 'needs-install' || support === 'native-unconfigured') {
        setStatus(support);
        return;
    }
    if (uiState.pushStatus === 'busy') return;
    const saved = readSaved();
    if (support === 'web') {
        let permission = 'default';
        try { permission = Notification.permission; } catch (e) { permission = 'default'; }
        if (permission === 'denied') { setStatus('denied'); return; }
        setStatus(saved.on && permission === 'granted' ? 'on' : offStatus(saved));
        return;
    }
    setStatus(saved.on ? nativeOnStatus(saved) : offStatus(saved));
    if (saved.on) checkNativePermission();
}

function offStatus(saved: PushSaved): PushStatus {
    return saved.offToken ? 'off-pending' : 'off';
}

function nativeOnStatus(saved: PushSaved): PushStatus {
    const receive = pushRuntime.nativePermission;
    if (!receive || receive === 'granted') return 'on';
    return receive === 'denied' ? 'denied' : offStatus(saved);
}

function noteNativePermission(perm: NativePermission | null | undefined) {
    pushRuntime.nativePermissionSeq++;
    pushRuntime.nativePermission = perm && typeof perm.receive === 'string' ? perm.receive : '';
}

async function withPhoneSetting<T extends NativePermission>(perm: T): Promise<T | { receive: 'denied' }> {
    if (!perm || perm.receive !== 'granted') return perm;
    return await phoneShowsNotifications(FCM_CHANNEL_ID) ? perm : { receive: 'denied' };
}

function checkNativePermission() {
    const seq = ++pushRuntime.nativePermissionSeq;
    loadNativePush().then(({ PN }) => pushStep(PN.checkPermissions(), 'Push checkPermissions timed out')).then(withPhoneSetting).then((perm) => {
        if (seq !== pushRuntime.nativePermissionSeq) return;
        noteNativePermission(perm);
        const saved = readSaved();
        if (saved.on && uiState.pushStatus !== 'busy') setStatus(nativeOnStatus(saved));
    }).catch(quietly('push'));
}

function settlePushUnsubscribe(token: string, op: number, reply: PushReply | null): boolean {
    const confirmed = replyOk(reply);
    const saved = readSaved();
    if (saved.offToken === token && saved.offOp === op) {
        if (confirmed) writeSaved({ offToken: '', offFailedAt: 0 });
        else if (reply && reply.status) writeSaved({ offFailedAt: Date.now() });
    }
    if (uiState.pushStatus === 'off' || uiState.pushStatus === 'off-pending') refreshPushStatus();
    return confirmed;
}

function sendPushUnsubscribe(token: string, op: number): Promise<boolean> {
    const run = unsubscribeNativeToken(token).then((reply) => settlePushUnsubscribe(token, op, reply), () => false);
    pushRuntime.offSends.add(run);
    run.then(() => { pushRuntime.offSends.delete(run); });
    return run;
}

function notePushUnsubscribeNeeded(token: string, patch: Partial<PushSaved> = {}): number {
    const op = readSaved().offOp + 1;
    writeSaved(Object.assign({}, patch, { offToken: token, offOp: op, offFailedAt: 0 }));
    return op;
}

function retryPushUnsubscribe(saved: PushSaved): Promise<boolean> {
    if (!saved.offToken || saved.on || pushRuntime.nativeWanted || pushRuntime.nativeEnabling || pushRuntime.offSends.size) return Promise.resolve(false);
    if (uiState.pushStatus === 'busy' || elapsedSince(saved.offFailedAt) < PUSH_RESYNC_RETRY_MS) return Promise.resolve(false);
    if (navigator.onLine === false) return Promise.resolve(false);
    return sendPushUnsubscribe(saved.offToken, saved.offOp);
}

async function subscribeWeb(current: () => boolean): Promise<PushStatus | null> {
    const cfg = await fetchPushConfig();
    if (!current()) return null;
    if (!cfg) return 'error';
    if (!cfg.web || !cfg.vapidPublicKey) return 'server-off';
    const reg = await withTimeout(navigator.serviceWorker.ready, PUSH_TIMEOUT_MS, 'Service worker not ready');
    if (!current()) return null;
    let sub = await pushStep(reg.pushManager.getSubscription(), 'Push getSubscription timed out');
    if (!current()) return null;
    const wantKey = cfg.vapidPublicKey;
    if (sub && sub.options && sub.options.applicationServerKey && bytesToB64url(sub.options.applicationServerKey) !== wantKey) {
        try { await pushStep(sub.unsubscribe(), 'Push unsubscribe timed out'); } catch (e) { quietFailure('push', e); }
        if (!current()) return null;
        sub = null;
    }
    if (!sub) {
        sub = await pushStep(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(wantKey) }),
            'Push subscribe timed out');
        if (!current()) return null;
    }
    const json = sub && typeof sub.toJSON === 'function' ? sub.toJSON() : null;
    if (!json || !json.endpoint || !json.keys) return 'error';
    const shop = shopScope();
    const credential = await pushCredential(current);
    if (!current()) return null;
    if (!credential) return missingIdentityStatus();
    const nav = navigator;
    const reply = await postPush('subscribe', Object.assign({}, credential, {
        platform: nav.standalone === true ? 'ios' : 'web',
        sub: { kind: 'web', endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } }
    }));
    if (!current()) return null;
    if (!replyOk(reply)) return statusFromReply(reply);
    writeSaved({ on: true, kind: 'web', syncedAt: Date.now(), shop: shop });
    return 'on';
}

function loadNativePush(): Promise<NativePush> {
    if (!pushRuntime.nativeModule) {
        pushRuntime.nativeModule = import('@capacitor/push-notifications').then((m) => ({ PN: m.PushNotifications }));
        pushRuntime.nativeModule.catch(() => { pushRuntime.nativeModule = null; });
    }
    return pushRuntime.nativeModule;
}

function unsubscribeNativeToken(token: string) {
    return token ? postPush('unsubscribe', { sub: { kind: 'fcm', token: token } }) : Promise.resolve(null);
}

async function onNativeToken(token: string) {
    pushRuntime.nativeWatchdogSeq++;
    if (!pushRuntime.nativeEnabling && !pushRuntime.nativeWanted && !readSaved().on) return;
    const current = capturePushIdentity();
    const shop = shopScope();
    const credential = await pushCredential(current);
    if (!current()) return;
    if (!credential) {
        if (pushRuntime.nativeEnabling) setStatus(missingIdentityStatus());
        else pushRuntime.nativePendingToken = token;
        pushRuntime.nativeEnabling = false;
        return;
    }
    if (pushRuntime.nativePendingToken === token) pushRuntime.nativePendingToken = '';
    const reply = await postPush('subscribe', Object.assign({}, credential, { platform: 'android', sub: { kind: 'fcm', token: token } }));
    if (!current()) return;
    const enabling = pushRuntime.nativeEnabling;
    pushRuntime.nativeEnabling = false;
    if (!enabling && !pushRuntime.nativeWanted && !readSaved().on) {
        if (replyOk(reply)) sendPushUnsubscribe(token, notePushUnsubscribeNeeded(token));
        return;
    }
    if (replyOk(reply)) {
        setStatus(nativeOnStatus(writeSaved({ on: true, kind: 'fcm', token: token, syncedAt: Date.now(), shop: shop, offToken: '', offFailedAt: 0 })));
        syncExpirySchedule(true);
        return;
    }
    writeSaved({ failedAt: Date.now(), failedShop: shop });
    if (enabling || uiState.pushStatus !== 'on') setStatus(statusFromReply(reply));
}

export async function ensureNativePushListeners(PN?: PushNotificationsPlugin) {
    if (pushRuntime.nativeListeners || !isNativeAndroid() || !pushNativeBuild.fcm) return;
    pushRuntime.nativeListeners = true;
    const added: PluginListenerHandle[] = [];
    try {
        const plugin = PN || (await loadNativePush()).PN;
        added.push(await plugin.addListener('registration', (t) => { if (t && typeof t.value === 'string') onNativeToken(t.value); }));
        added.push(await plugin.addListener('registrationError', () => {
            if (pushRuntime.nativeEnabling) { pushRuntime.nativeEnabling = false; setStatus('error'); }
        }));
        added.push(await plugin.addListener('pushNotificationActionPerformed', () => { openNotifyDrawer(); }));
        added.push(await plugin.addListener('pushNotificationReceived', () => { fetchNotifyFeed(true); }));
    } catch (e) {
        pushRuntime.nativeListeners = false;
        for (const handle of added) Promise.resolve().then(() => handle?.remove?.()).catch(quietly('push'));
    }
}

async function enableNative(): Promise<boolean> {
    const missing = pushIdentityMissing();
    if (missing) { setStatus(missing); return false; }
    const current = capturePushIdentity();
    pushRuntime.nativeWanted = true;
    const owner = beginBusy();
    try {
        const { PN } = await pushStep(loadNativePush(), 'Push plugin load timed out');
        if (!current()) return false;
        let perm = await pushStep(PN.checkPermissions(), 'Push checkPermissions timed out');
        if (!current()) return false;
        if (perm.receive !== 'granted' && perm.receive !== 'denied') {
            const excuse = noteAppLockExcuse();
            try { perm = await PN.requestPermissions(); } finally { endAppLockExcuse(excuse); }
            if (!current()) return false;
        }
        perm = await withPhoneSetting(perm);
        if (!current()) return false;
        noteNativePermission(perm);
        if (perm.receive !== 'granted') { setStatus('denied'); return false; }
        await pushStep(PN.createChannel({
            id: FCM_CHANNEL_ID,
            name: 'ការជូនដំណឹង ZoeW',
            description: 'ដំណឹងពីអ្នកលក់ និងកញ្ចប់ជិតដល់ពេលត្រឡប់',
            importance: 5,
            visibility: 1,
            vibration: true
        }), 'Push createChannel timed out');
        if (!current()) return false;
        await pushStep(ensureNativePushListeners(PN), 'Push listeners timed out');
        if (!current()) return false;
        await Promise.all(Array.from(pushRuntime.offSends));
        if (!current()) return false;
        pushRuntime.nativeEnabling = true;
        armNativeRegisterWatchdog();
        await PN.register();
        return current();
    } catch (e) {
        if (!current()) return false;
        pushRuntime.nativeEnabling = false;
        setStatus('error');
        return false;
    } finally {
        endAbandonedBusy(owner);
    }
}

export function enablePush(): Promise<boolean> {
    const support = pushSupport();
    if (support === 'native') return enableNative();
    if (support !== 'web') { setStatus(support); return Promise.resolve(false); }
    const missing = pushIdentityMissing();
    if (missing) { setStatus(missing); return Promise.resolve(false); }
    const current = capturePushIdentity();
    let permission: Promise<string>;
    try {
        permission = Promise.resolve(Notification.requestPermission());
    } catch (e) {
        permission = Promise.resolve('default');
    }
    const owner = beginBusy();
    return permission.then((perm) => {
        if (!current()) return false;
        if (perm !== 'granted') {
            setStatus(perm === 'denied' ? 'denied' : 'off');
            return false;
        }
        return subscribeWeb(current).then((status) => {
            if (!current() || !status) return false;
            setStatus(status);
            if (status === 'on') syncExpirySchedule(true);
            return status === 'on';
        });
    }).catch(() => {
        if (!current()) return false;
        setStatus('error');
        return false;
    }).finally(() => endAbandonedBusy(owner));
}

export async function disablePush(): Promise<boolean> {
    const owner = beginBusy();
    try {
        return await disablePushFlow();
    } finally {
        endAbandonedBusy(owner);
    }
}

async function disablePushFlow(): Promise<boolean> {
    const support = pushSupport();
    const current = capturePushIdentity();
    try {
        if (support === 'web') {
            const reg = await withTimeout(navigator.serviceWorker.ready, PUSH_TIMEOUT_MS, 'Service worker not ready');
            if (!current()) return false;
            const sub = await pushStep(reg.pushManager.getSubscription(), 'Push getSubscription timed out');
            if (!current()) return false;
            if (sub) {
                const json = typeof sub.toJSON === 'function' ? sub.toJSON() : null;
                if (json && json.endpoint && json.keys) {
                    await postPush('unsubscribe', { sub: { kind: 'web', endpoint: json.endpoint, keys: json.keys } });
                    if (!current()) return false;
                }
                try { await pushStep(sub.unsubscribe(), 'Push unsubscribe timed out'); } catch (e) { quietFailure('push', e); }
            }
        } else if (support === 'native') {
            pushRuntime.nativeEnabling = false;
            pushRuntime.nativeWanted = false;
            const token = readSaved().token;
            if (token) await sendPushUnsubscribe(token, notePushUnsubscribeNeeded(token, { on: false }));
            else writeSaved({ on: false });
            if (!current()) return false;
            const { PN } = await pushStep(loadNativePush(), 'Push plugin load timed out');
            if (!current()) return false;
            try { await pushStep(PN.unregister(), 'Push unregister timed out'); } catch (e) { quietFailure('push', e); }
        }
    } catch (e) { quietFailure('push', e); }
    if (!current()) return false;
    writeSaved({ on: false, kind: '', token: '', syncedAt: 0, schedSig: '', schedAt: 0, shop: '' });
    setStatus(offStatus(readSaved()));
    return true;
}

export function clearDeliveredNotifications(): Promise<number> {
    if (isNativeAndroid()) {
        if (!pushNativeBuild.fcm) return Promise.resolve(0);
        return loadNativePush().then(({ PN }) => PN.removeAllDeliveredNotifications()).then(() => 1, () => 0);
    }
    try {
        const nav = navigator;
        if (!nav || !('serviceWorker' in nav)) return Promise.resolve(0);
        return withTimeout(nav.serviceWorker.ready, PUSH_TIMEOUT_MS, 'Service worker not ready')
            .then((reg) => (reg && typeof reg.getNotifications === 'function' ? reg.getNotifications() : []))
            .then((list) => {
                (Array.isArray(list) ? list : []).forEach((n) => { try { n.close(); } catch (e) { quietFailure('push', e); } });
                return Array.isArray(list) ? list.length : 0;
            }, () => 0);
    } catch (e) {
        return Promise.resolve(0);
    }
}

export function clearNotifications(): Promise<number> {
    const hidden = dismissNotifyFeed();
    return clearDeliveredNotifications().then(() => hidden, () => hidden);
}

export function togglePush(): Promise<boolean> {
    if (uiState.pushStatus === 'busy') return Promise.resolve(false);
    return uiState.pushStatus === 'on' ? disablePush() : enablePush();
}

export function resumePushAfterSignIn(): Promise<boolean> {
    refreshPushStatus();
    resyncPush();
    const token = pushRuntime.nativePendingToken;
    if (!token || pushIdentityMissing()) return Promise.resolve(false);
    return onNativeToken(token).then(() => true, () => false);
}

export function watchPushIdentity(): () => void {
    let signedIn = !!firebaseState.authButtonIsLoggedIn;
    return firebaseState.subscribe(() => {
        const now = !!firebaseState.authButtonIsLoggedIn;
        if (now && !signedIn) resumePushAfterSignIn();
        signedIn = now;
    });
}

async function webSubscriptionForServerKey(reg: ServiceWorkerRegistration, sub: PushSubscription, due: boolean, current: () => boolean): Promise<PushSubscription | 'current' | false | null> {
    const cfg = await fetchPushConfig();
    if (!current()) return null;
    const haveKey = sub.options && sub.options.applicationServerKey ? bytesToB64url(sub.options.applicationServerKey) : '';
    if (!cfg || !cfg.web || !cfg.vapidPublicKey || !haveKey || haveKey === cfg.vapidPublicKey) return due ? sub : 'current';
    try { await pushStep(sub.unsubscribe(), 'Push unsubscribe timed out'); } catch (e) { quietFailure('push', e); }
    if (!current()) return null;
    try {
        return await pushStep(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(cfg.vapidPublicKey) }),
            'Push subscribe timed out');
    } catch (e) {
        return false;
    }
}

function pushResyncDue(saved: PushSaved, moved: boolean): boolean {
    const here = shopScope();
    const failed = saved.failedAt > saved.syncedAt;
    if (failed && (!here || sameShop(saved.failedShop || saved.shop, here))) return elapsedSince(saved.failedAt) >= PUSH_RESYNC_RETRY_MS;
    return failed || moved || elapsedSince(saved.syncedAt) >= PUSH_RESYNC_MS;
}

export function resyncPush(): Promise<boolean> {
    const current = capturePushIdentity();
    refreshPushStatus();
    const saved = readSaved();
    if (!saved.on) return retryPushUnsubscribe(saved);
    if (uiState.pushStatus !== 'on') return Promise.resolve(false);
    const moved = pushShopMoved(saved);
    const due = pushResyncDue(saved, moved);
    const keyCheck = pushSupport() === 'web' && !pushRuntime.webKeyChecked;
    if (!due && !keyCheck) return Promise.resolve(false);
    if (navigator.onLine === false) return Promise.resolve(false);
    if (pushIdentityMissing()) return Promise.resolve(false);
    if (pushSupport() === 'native') {
        return loadNativePush().then<void | false>(({ PN }) => {
            if (!current()) return false;
            return ensureNativePushListeners(PN).then<void | false>(() => current() ? PN.register() : false);
        }).then(() => current(), () => false);
    }
    pushRuntime.webKeyChecked = true;
    let swReg: ServiceWorkerRegistration | null = null;
    return withTimeout(navigator.serviceWorker.ready, PUSH_TIMEOUT_MS, 'Service worker not ready')
        .then((reg) => { if (!current()) return null; swReg = reg; return pushStep(reg.pushManager.getSubscription(), 'Push getSubscription timed out'); })
        .then((found) => (current() && found ? webSubscriptionForServerKey(swReg as ServiceWorkerRegistration, found, due, current) : null)).then((sub) => {
        if (!current()) return false;
        if (sub === 'current') return false;
        if (!sub) {
            writeSaved({ on: false, syncedAt: 0 });
            setStatus('off');
            return false;
        }
        const json = sub.toJSON();
        const nav = navigator as StandaloneNavigator;
        const shop = shopScope();
        return pushCredential(current).then((credential) => (credential && current() ? postPush('subscribe', Object.assign({}, credential, {
            platform: nav.standalone === true ? 'ios' : 'web',
            sub: { kind: 'web', endpoint: json.endpoint, keys: json.keys }
        })) : null)).then((reply) => {
            if (!current()) return false;
            if (!reply || !replyOk(reply)) {
                writeSaved({ failedAt: Date.now(), failedShop: shop });
                return false;
            }
            writeSaved({ syncedAt: Date.now(), shop: shop });
            if (moved) syncExpirySchedule(true);
            return true;
        });
    }).catch(() => false);
}

export function scheduleSignature(times: number[]): string {
    return 'ms:' + times.map((at) => Math.floor(at)).join(',');
}

export function syncExpirySchedule(force?: boolean): Promise<boolean> {
    if (pushScheduleRun && !pushScheduleRun.current()) {
        resetPushScheduleSession();
    }
    const saved = readSaved();
    if (!saved.on || pushRuntime.scheduleInFlight) return Promise.resolve(false);
    if (!serverClockIsTrustworthy()
        || !firebaseState.isDatabaseInitialized || dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY)) return Promise.resolve(false);
    if (!force && elapsedSince(pushRuntime.scheduleAttemptAt) < PUSH_SCHEDULE_MIN_GAP_MS) return Promise.resolve(false);
    if (pushIdentityMissing()) return Promise.resolve(false);
    const clock = captureClockOperation();
    const times = expiryScheduleTimes(dataState.scanHistory, getServerNow());
    const sig = scheduleSignature(times) + shopExpiryScheduleTag();
    if (!force && sig === saved.schedSig && elapsedSince(saved.schedAt) < PUSH_SCHEDULE_REFRESH_MS) return Promise.resolve(false);
    const scheduleDb = firebaseState.db;
    const generation = firebaseState.authGeneration;
    const user = firebaseState.auth?.currentUser;
    const shop = shopScope();
    const backend = viewState.backendKind;
    const identityCurrent = capturePushIdentity();
    const owner = { current: () => clock.current() && identityCurrent() && firebaseState.db === scheduleDb && firebaseState.authGeneration === generation
        && firebaseState.auth?.currentUser === user && shopScope() === shop && viewState.backendKind === backend
        && readSaved().on && readSaved().shop === saved.shop };
    const current = () => pushScheduleRun === owner && owner.current();
    pushScheduleRun = owner;
    pushRuntime.scheduleAttemptAt = Date.now();
    pushRuntime.scheduleInFlight = true;
    return pushCredential(current).then((credential) => (credential && current() ? postPush('schedule', Object.assign({}, credential, { times: times })) : null)).then((reply) => {
        if (!current() || !reply || !replyOk(reply)) return false;
        writeSaved({ schedSig: sig, schedAt: Date.now() });
        return true;
    }, () => false).finally(() => {
        if (pushScheduleRun === owner) {
            pushScheduleRun = null;
            pushRuntime.scheduleInFlight = false;
        }
    });
}

export function consumePushOpenRequest(): boolean {
    let wants = false;
    try {
        const params = new URLSearchParams(window.location.search || '');
        wants = params.get(PUSH_OPEN_PARAM) === '1';
        if (wants) {
            params.delete(PUSH_OPEN_PARAM);
            const rest = params.toString();
            history.replaceState(null, '', window.location.pathname + (rest ? '?' + rest : '') + window.location.hash);
        }
    } catch (e) { wants = false; }
    if (wants) openNotifyDrawer();
    return wants;
}

export function handleServiceWorkerMessage(data: { type?: unknown } | null | undefined) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'zoew-open-notify') openNotifyDrawer();
    else if (data.type === 'zoew-push') fetchNotifyFeed(true);
}
