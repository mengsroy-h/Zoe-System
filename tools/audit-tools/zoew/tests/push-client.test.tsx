import { setPartialBackendFixtureValue } from './helpers/backend-fixture';
/**
 * ⛔ Push ខាង App ៖ `src/features/push.ts` · SW `push`/`notificationclick` · ផ្ទាំង 🔔។
 * ⛔ iPhone ទាមទារ `Notification.requestPermission()` ក្នុង **gesture ដដែល** ➜ វាត្រូវហៅ **មុន** `await` ណាមួយ (មុនទាញ config)។
 * ⛔ ស្ថានភាពត្រូវនិយាយការពិត ៖ Server គ្មាន VAPID = «server-off» (មិនមែន «បើករួច») · Key ត្រូវ Revoke = «no-license» ·
 *    APK គ្មាន google-services.json = «native-unconfigured» ហើយ **មិនផ្ទុក plugin** (FirebaseMessaging នឹងគាំង App)។
 * ⛔ កាលវិភាគដល់ពេលត្រឡប់ ៖ ពេលដែល `barcodeAbandonIsRipe()` ពិតប្រែជា `true` (± ១ នាទី) — គ្មានរូបមន្តព្រំដែនទី ២ ·
 *    ផ្ញើតែម៉ោង (គ្មានលេខទូរស័ព្ទ/barcode) · ទិដ្ឋភាពមិនស្រស់ ➜ មិនផ្ញើ (កុំអះអាង «០ កញ្ចប់»)។
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pn = vi.hoisted(() => {
    const listeners: Record<string, (x: any) => void> = {};
    const phonePermission = async () => ({ receive: JSON.parse(localStorage.getItem('zoew_push_v1') || '{}').on === true ? 'granted' : 'prompt' });
    const api = {
        listeners,
        phonePermission,
        checkPermissions: vi.fn(phonePermission),
        requestPermissions: vi.fn(async () => ({ receive: 'granted' })),
        createChannel: vi.fn(async () => {}),
        register: vi.fn(async () => {}),
        unregister: vi.fn(async () => {}),
        removeAllDeliveredNotifications: vi.fn(async () => {}),
        addListener: vi.fn(async (name: string, fn: (x: any) => void) => { listeners[name] = fn; return { remove: async () => {} }; })
    };
    return api;
});
/**
 * ⛔ plugin របស់ Capacitor ពិតជា **Proxy** ៖ property ណាក៏ដោយ (រួម `then`) ត្រឡប់ function ➜ plugin ជា **thenable**។
 *    promise ដែល resolve ទៅ plugin ផ្ទាល់ ហៅ `plugin.then(resolve, reject)` ➜ Capacitor បដិសេធ «then() is not implemented»
 *    ដោយមិនហៅ callback ណាមួយ ➜ promise នោះ **មិនដែល settle** ➜ APK ជាប់ «⏳ កំពុងភ្ជាប់…» ជារៀងរហូត គ្មានប្រអប់សុំសិទ្ធិ។
 *    mock ជា object ធម្មតា (គ្មាន `then`) បាំងថ្នាក់នេះទាំងស្រុង ➜ mock ត្រូវចម្លងឥរិយាបថនោះ ហើយតេស្ត
 *    «Capacitor ពិតជា thenable» ផ្ទៀងថា mock នៅស្មោះនឹង `@capacitor/core` ដែលដំឡើង។
 */
const pluginLoad = vi.hoisted(() => ({ fails: false }));
vi.mock('@capacitor/push-notifications', () => {
    const plugin = new Proxy(pn, {
        get(target, prop) {
            if (prop === '$$typeof') return undefined;
            if (prop === 'toJSON') return () => ({});
            if (typeof prop === 'string' && prop in target) return (target as any)[prop];
            return () => Promise.reject(new Error('"PushNotifications.' + String(prop) + '()" is not implemented on android'));
        }
    });
    return { get PushNotifications() { if (pluginLoad.fails) throw new Error('plugin chunk did not load'); return plugin; } };
});

/** ការជូនដំណឹងរបស់ App ក្នុង Settings ទូរស័ព្ទ ៖ plugin ក្នុង App `ZoeDevice.notifications()` (Proxy thenable ដូច plugin ពិត) */
const phone = vi.hoisted(() => {
    const api = { shown: async (): Promise<any> => ({ shown: true }), asked: [] as any[] };
    return api;
});
vi.mock('@capacitor/core', async (orig) => ({
    ...(await orig<any>()),
    registerPlugin: (name: string) => new Proxy({ notifications: async (options: any) => { phone.asked.push(options); return phone.shown(); } } as any, {
        get(target, prop) {
            if (prop === '$$typeof') return undefined;
            if (prop === 'toJSON') return () => ({});
            if (name === 'ZoeDevice' && typeof prop === 'string' && prop in target) return target[prop];
            return () => Promise.reject(new Error('"' + name + '.' + String(prop) + '()" is not implemented on android'));
        }
    })
}));

/** ⛔ ផ្ទុកមុនគេ ៖ `@capacitor/core` ពិតសរសេរ `window.Capacitor` ឡើងវិញពេលផ្ទុកលើកដំបូង (គ្មាន bridge ➜ web) ➜ ផ្ទុកកណ្តាល test នឹងលុប Capacitor ក្លែងក្លាយ */
import '@capacitor/core';
import { dataState, firebaseState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { DEVICE_INFO_TIMEOUT_MS } from '../../../../ZoeW/src/features/device-info';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { noteAppLockAway, relockAppAfterAway } from '../../../../ZoeW/src/features/app-lock';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { dbListenerPendingPaths, DB_LISTENER_KEY_HISTORY } from '../../../../ZoeW/src/core/text';
import { barcodeAbandonIsRipe } from '../../../../ZoeW/src/domain/barcode';
import { ABANDON_AGE_MS } from '../../../../ZoeW/src/domain/time-limits';
import { abandonAtOf, expiryScheduleTimes, loadNotifyDismissed, NOTIFY_DISMISSED_KEY, NOTIFY_DISMISSED_MAX, NOTIFY_SCHEDULE_HORIZON_MS, sanitizeSellerNotices } from '../../../../ZoeW/src/features/notifications';
import {
    FCM_CHANNEL_ID, PUSH_DENIED_BROWSER_TEXT, PUSH_STATE_KEY, PUSH_STATUS_TEXT, clearNotifications, consumePushOpenRequest, disablePush, enablePush, handleServiceWorkerMessage,
    pushNativeBuild, pushRuntime, pushSupport, refreshPushStatus, syncExpirySchedule, ensureNativePushListeners,
    togglePush, PUSH_TIMEOUT_MS, PUSH_NATIVE_REGISTER_TIMEOUT_MS, watchPushIdentity, resyncPush, b64urlToBytes,
    PUSH_RESYNC_MS, PUSH_RESYNC_RETRY_MS, resetPushScheduleSession
} from '../../../../ZoeW/src/features/push';
import { closeSideDrawer } from '../../../../ZoeW/src/ui/page-nav';
import { NotifyDrawer } from '../../../../ZoeW/src/app/components/NotifyDrawer';
import { AppNavbar } from '../../../../ZoeW/src/app/components/AppNavbar';
import { DrawerBackdrop } from '../../../../ZoeW/src/app/components/DrawerBackdrop';
import { mount, step, unmount } from './native/react-harness';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';

const LICENSE = 'ZOEKEY-payload.signature';
const VAPID = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
const order: string[] = [];
const posts: { op: string; body: any }[] = [];

function jsonResponse(data: unknown, status = 200) {
    return new Response(JSON.stringify(data), { status });
}

function stubServer(opts: { config?: any; subscribe?: any; unsubscribe?: any; configStatus?: number } = {}) {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
        const op = new URL(url, 'https://x.invalid/').searchParams.get('op') || '';
        order.push('fetch:' + op);
        if (op === 'config') return jsonResponse(opts.config || { vapidPublicKey: VAPID, web: true, fcm: true }, opts.configStatus || 200);
        const body = init.body ? JSON.parse(init.body) : null;
        posts.push({ op, body });
        if (op === 'subscribe' && opts.subscribe) return jsonResponse(opts.subscribe.body, opts.subscribe.status);
        if (op === 'unsubscribe' && opts.unsubscribe) return jsonResponse(opts.unsubscribe.body, opts.unsubscribe.status);
        return jsonResponse({ ok: true });
    }));
}

function stubWebPush(permission: string = 'granted', existing: any = null) {
    const sub = existing || {
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
        options: { applicationServerKey: null },
        toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'p256', auth: 'auth' } }; },
        unsubscribe: vi.fn(async () => true)
    };
    const pushManager = {
        current: existing,
        getSubscription: vi.fn(async () => pushManager.current),
        subscribe: vi.fn(async () => { pushManager.current = sub; return sub; })
    };
    const Notification: any = function () {};
    Notification.permission = 'default';
    Notification.requestPermission = vi.fn(() => { order.push('requestPermission'); Notification.permission = permission; return Promise.resolve(permission); });
    vi.stubGlobal('Notification', Notification);
    vi.stubGlobal('PushManager', function () {});
    Object.defineProperty(window.navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve({ pushManager }) } });
    return { sub, pushManager, Notification };
}

function setLicense(key: string | null) {
    (window as any).ZoeLicense = { activationKeyString: () => key || '' };
}

beforeEach(() => {
    order.length = 0;
    posts.length = 0;
    try { localStorage.clear(); } catch {}
    configureFixtureBackend('push-client');
    firebaseState.auth = { currentUser: { uid: 'push-client-user' } } as any;
    setPartialBackendFixtureValue(firebaseState, "fb", {}); setPartialBackendFixtureValue(firebaseState, "db", {}); firebaseState.sessionExpiryCheck = 'live';
    acceptFixtureSession();
    uiState.pushStatus = 'unknown';
    Object.assign(pushRuntime, { nativeListeners: false, nativeEnabling: false, nativeWanted: false, nativePermission: '', scheduleAttemptAt: 0, scheduleInFlight: false, nativePendingToken: '', webKeyChecked: false, offSends: new Set() });
    pushNativeBuild.fcm = true;
    phone.shown = async () => ({ shown: true }); phone.asked.length = 0;
    setLicense(LICENSE);
    delete (window as any).Capacitor;
    Object.keys(pn.listeners).forEach((k) => delete pn.listeners[k]);
    firebaseState.isDatabaseInitialized = true;
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = 0;
    dbListenerPendingPaths.clear();
    dataState.scanHistory = [];
    uiState.notifyFeed = [];
    uiState.notifySellerFeed = [];
    uiState.notifySeenIds = [];
    uiState.notifyDismissedIds = [];
    uiState.notifyView = null;
    uiState.updateReady = false;
});

afterEach(() => {
    unmount();
    closeSideDrawer();
    viewState.backendKind = 'firebase';
    firebaseState.auth = null;
    delete (window as any).ZoeLicense;
    delete (window as any).Capacitor;
    delete (window.navigator as any).serviceWorker;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('ការគាំទ្រ', () => {
    it('web ៖ មាន PushManager ➜ web · iPhone ក្នុង Safari (standalone=false · គ្មាន PushManager) ➜ ត្រូវដំឡើង · APK គ្មាន FCM ➜ native-unconfigured', () => {
        stubWebPush();
        expect(pushSupport()).toBe('web');
        vi.unstubAllGlobals();
        Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: false });
        delete (window as any).PushManager;
        expect(pushSupport()).toBe('needs-install');
        delete (window.navigator as any).standalone;
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        expect(pushSupport()).toBe('native');
        pushNativeBuild.fcm = false;
        expect(pushSupport()).toBe('native-unconfigured');
    });
});

describe('បើក/បិទ លើ web', () => {
    it('⛔ requestPermission មុន await ណាមួយ · subscribe ជាមួយ VAPID ពិត · ផ្ញើ license + endpoint + keys · ស្ថានភាព on', async () => {
        const w = stubWebPush('granted');
        stubServer();
        const p = enablePush();
        expect(order[0]).toBe('requestPermission');
        expect(await p).toBe(true);
        expect(uiState.pushStatus).toBe('on');
        const key = ((w.pushManager.subscribe.mock.calls[0] as any[])[0] as any).applicationServerKey as Uint8Array;
        expect(key.length).toBe(65);
        expect(key[0]).toBe(4);
        const sub = posts.find((x) => x.op === 'subscribe')!;
        expect(sub.body).toMatchObject({ license: LICENSE, sub: { kind: 'web', endpoint: w.sub.endpoint, keys: { p256dh: 'p256', auth: 'auth' } } });
        expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEY)!).on).toBe(true);
    });

    it('គ្មាន Activation Key ➜ no-license មុនសុំសិទ្ធិ · បដិសេធ ➜ denied · server គ្មាន VAPID ➜ server-off', async () => {
        const w = stubWebPush('denied');
        stubServer();
        setLicense(null);
        expect(await enablePush()).toBe(false);
        expect(uiState.pushStatus).toBe('no-license');
        expect(w.Notification.requestPermission).not.toHaveBeenCalled();
        setLicense(LICENSE);
        expect(await enablePush()).toBe(false);
        expect(uiState.pushStatus).toBe('denied');
        stubWebPush('granted');
        for (const config of [{ vapidPublicKey: '', web: false, fcm: false }, { vapidPublicKey: VAPID, web: false }, { vapidPublicKey: '', web: true }]) {
            uiState.pushStatus = 'off';
            stubServer({ config });
            expect(await enablePush()).toBe(false);
            expect(uiState.pushStatus, JSON.stringify(config)).toBe('server-off');
        }
    });

    it('server បដិសេធ Key (Revoke) ➜ no-license · VAPID មិនទាន់កំណត់ពេល subscribe ➜ server-off · បណ្តាញដាច់ ➜ error', async () => {
        stubWebPush('granted');
        stubServer({ subscribe: { status: 403, body: { ok: false, reason: 'license:revoked' } } });
        await enablePush();
        expect(uiState.pushStatus).toBe('no-license');
        stubWebPush('granted');
        stubServer({ subscribe: { status: 503, body: { ok: false, reason: 'vapid:unset' } } });
        await enablePush();
        expect(uiState.pushStatus).toBe('server-off');
        stubWebPush('granted');
        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
        await enablePush();
        expect(uiState.pushStatus).toBe('error');
        expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEY) || '{"on":false}').on).toBe(false);
        stubWebPush('granted');
        stubServer();
        const answered = globalThis.fetch as any;
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
            if (String(url).includes('op=subscribe')) throw new TypeError('Failed to fetch');
            return answered(url, init);
        }));
        await enablePush();
        expect(uiState.pushStatus, 'ដាច់ត្រង់ការចុះឈ្មោះ').toBe('error');
        expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEY) || '{"on":false}').on).toBe(false);
    });

    it('⛔ អានការកំណត់ Push មិនបាន (អ៊ីនធឺណិតដាច់ · Server ឆ្លើយ 502) ➜ ប្រាប់ឲ្យពិនិត្យអ៊ីនធឺណិត ⛔ មិនប្រាប់ឲ្យទាក់ទងអ្នកលក់ (A901)', async () => {
        for (const failed of [async () => { throw new TypeError('Failed to fetch'); }, async () => jsonResponse({}, 502)]) {
            const w = stubWebPush('granted');
            vi.stubGlobal('fetch', vi.fn(failed));
            expect(await enablePush()).toBe(false);
            expect(PUSH_STATUS_TEXT[uiState.pushStatus]).toContain('ពិនិត្យអ៊ីនធឺណិត');
            expect(w.pushManager.subscribe).not.toHaveBeenCalled();
        }
        stubWebPush('granted');
        stubServer();
        expect(await enablePush()).toBe(true);
    });

    it('បិទ ➜ unsubscribe ទាំង browser និង server · ស្ថានភាព off', async () => {
        const w = stubWebPush('granted');
        stubServer();
        await enablePush();
        await disablePush();
        expect(w.sub.unsubscribe).toHaveBeenCalled();
        expect(posts.some((x) => x.op === 'unsubscribe' && x.body.sub.endpoint === w.sub.endpoint)).toBe(true);
        expect(uiState.pushStatus).toBe('off');
        expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEY)!).on).toBe(false);
    });

    it('refreshPushStatus ៖ សិទ្ធិ denied ➜ denied · បើកពីមុន + granted ➜ on', () => {
        const w = stubWebPush('granted');
        w.Notification.permission = 'denied';
        refreshPushStatus();
        expect(uiState.pushStatus).toBe('denied');
        w.Notification.permission = 'granted';
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true }));
        refreshPushStatus();
        expect(uiState.pushStatus).toBe('on');
    });
});

describe('⛔ web ៖ Server ប្តូរកូនសោ VAPID (លុប env ហើយដាក់ថ្មី) ➜ subscription ចាស់ត្រូវជំនួស មិនមែន «បើក» ស្ងាត់', () => {
    const OLD_VAPID = 'BOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldKeyOldK';
    function oldSub() {
        return {
            endpoint: 'https://fcm.googleapis.com/fcm/send/old',
            options: { applicationServerKey: b64urlToBytes(OLD_VAPID).buffer },
            toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'oldp', auth: 'olda' } }; },
            unsubscribe: vi.fn(async () => true)
        };
    }
    function savedOn() {
        appLocalStore.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true, kind: 'web', syncedAt: Date.now(), shop: firebaseState.firebaseConfig.databaseURL }));
    }

    it('កូនសោ subscription ≠ កូនសោ server ➜ resyncPush() ជាវគ្គដំបូងក្នុងទំព័រ (ទោះ sync ក្នុង ២៤ ម៉ោង) ជាវ subscription ថ្មីដោយកូនសោថ្មី ➜ ផ្ញើ endpoint ថ្មី', async () => {
        stubServer();
        const existing = oldSub();
        const w = stubWebPush('granted', existing);
        w.Notification.permission = 'granted';
        const fresh = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', options: { applicationServerKey: b64urlToBytes(VAPID).buffer },
            toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'p256', auth: 'auth' } }; }, unsubscribe: vi.fn(async () => true) };
        w.pushManager.subscribe.mockImplementation(async () => { w.pushManager.current = fresh; return fresh; });
        savedOn();
        expect(await resyncPush()).toBe(true);
        expect(existing.unsubscribe).toHaveBeenCalledTimes(1);
        expect(w.pushManager.subscribe).toHaveBeenCalledTimes(1);
        const key = ((w.pushManager.subscribe.mock.calls[0] as any[])[0] as any).applicationServerKey as Uint8Array;
        expect(Buffer.from(key).equals(Buffer.from(b64urlToBytes(VAPID)))).toBe(true);
        const sent = posts.filter((p) => p.op === 'subscribe');
        expect(sent.length).toBe(1);
        expect(sent[0].body.sub.endpoint).toBe('https://fcm.googleapis.com/fcm/send/abc');
        expect(uiState.pushStatus).toBe('on');
        expect(JSON.parse(appLocalStore.getItem(PUSH_STATE_KEY) || '{}').on).toBe(true);
    });

    it('ជាវថ្មីមិនបាន (Safari ទាមទារ gesture) ➜ ស្ថានភាព «បិទ» ដោយស្មោះ (អ្នកប្រើចុចបើកម្តងទៀត) · ⛔ មិនផ្ញើ subscription ចាស់', async () => {
        stubServer();
        const existing = oldSub();
        const w = stubWebPush('granted', existing);
        w.Notification.permission = 'granted';
        w.pushManager.subscribe.mockImplementation(async () => { throw new DOMException('gesture required', 'NotAllowedError'); });
        savedOn();
        expect(await resyncPush()).toBe(false);
        expect(posts.filter((p) => p.op === 'subscribe').length).toBe(0);
        expect(uiState.pushStatus).toBe('off');
        expect(JSON.parse(appLocalStore.getItem(PUSH_STATE_KEY) || '{}').on).toBe(false);
    });

    it('ទិសផ្ទុយ ៖ កូនសោដូចគ្នា · sync ក្នុង ២៤ ម៉ោង ➜ គ្មាន POST · ពិនិត្យកូនសោតែម្តងក្នុងមួយទំព័រ (config មិនទាញរាល់ visibilitychange)', async () => {
        stubServer();
        const same = oldSub();
        same.options.applicationServerKey = b64urlToBytes(VAPID).buffer;
        const w = stubWebPush('granted', same);
        w.Notification.permission = 'granted';
        savedOn();
        expect(await resyncPush()).toBe(false);
        expect(await resyncPush()).toBe(false);
        expect(same.unsubscribe).not.toHaveBeenCalled();
        expect(w.pushManager.subscribe).not.toHaveBeenCalled();
        expect(posts.filter((p) => p.op === 'subscribe').length).toBe(0);
        expect(order.filter((o) => o === 'fetch:config').length).toBe(1);
        expect(uiState.pushStatus).toBe('on');
    });
});

describe('⛔ ការចុះឈ្មោះ push ធ្លាក់ ឬបាត់ពី server ➜ ឧបករណ៍ចុះឈ្មោះឡើងវិញដោយខ្លួនឯង (មិនបាច់បិទ/បើកដោយដៃ)', () => {
    const TOKEN = 'fcmToken:' + 'r'.repeat(40);
    function asApk() {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
    }
    function saved() {
        return JSON.parse(localStorage.getItem(PUSH_STATE_KEY) || '{}');
    }

    it('A750 APK ៖ ភ្ជាប់ listener បរាជ័យពាក់កណ្ដាល ➜ សាកម្ដងទៀតមិនភ្ជាប់ស្ទួន (token មួយ = ចុះឈ្មោះម្ដង · ចុច 🔔 មួយ = បើកម្ដង)', async () => {
        asApk();
        const live: Record<string, number> = {};
        let failOnce = true;
        const plugin = {
            addListener: async (name: string) => {
                if (name === 'pushNotificationReceived' && failOnce) { failOnce = false; throw new Error('bridge busy'); }
                live[name] = (live[name] || 0) + 1;
                return { remove: async () => { live[name]--; } };
            }
        };
        await ensureNativePushListeners(plugin as any);
        expect(pushRuntime.nativeListeners, 'លក្ខខណ្ឌចាំបាច់ ៖ លើកទីមួយបរាជ័យ').toBe(false);
        await ensureNativePushListeners(plugin as any);
        expect(pushRuntime.nativeListeners).toBe(true);
        expect(live).toEqual({ registration: 1, registrationError: 1, pushNotificationActionPerformed: 1, pushNotificationReceived: 1 });
    });

    it('ពិដាន resync ខ្លីជាង ១ ថ្ងៃ ៖ server អាចបាត់ការចុះឈ្មោះ (ពិដាន ១០/Key · token ប្តូរ) ➜ ការបើក App បន្ទាប់ចុះឈ្មោះឡើងវិញក្នុងពីរបីម៉ោង', () => {
        expect(PUSH_RESYNC_MS).toBeLessThanOrEqual(6 * 60 * 60 * 1000);
        expect(PUSH_RESYNC_RETRY_MS).toBeGreaterThanOrEqual(5 * 60 * 1000);
        expect(PUSH_RESYNC_RETRY_MS).toBeLessThan(PUSH_RESYNC_MS);
    });

    it('APK ៖ sync ចុងក្រោយ ៧ ម៉ោងមុន ➜ resyncPush() ចុះឈ្មោះ token ឡើងវិញ (PN.register)', async () => {
        asApk();
        stubServer();
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true, kind: 'fcm', token: TOKEN, syncedAt: Date.now() - 7 * 60 * 60 * 1000 }));
        const before = pn.register.mock.calls.length;
        expect(await resyncPush()).toBe(true);
        expect(pn.register.mock.calls.length).toBe(before + 1);
    });

    it('APK ៖ server បដិសេធការចុះឈ្មោះ (503 env បាត់) ➜ កត់ failedAt · ស្ថានភាពនៅ «បើក» · ១៥ នាទីក្រោយ resync សាកម្តងទៀត ទោះ sync ជោគជ័យចុងក្រោយទើបតែ ១ ម៉ោង', async () => {
        asApk();
        stubServer({ subscribe: { status: 503, body: { ok: false, reason: 'fcm:unset' } } });
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true, kind: 'fcm', token: TOKEN, syncedAt: Date.now() - 60 * 60 * 1000 }));
        refreshPushStatus();
        expect(uiState.pushStatus).toBe('on');
        await ensureNativePushListeners();
        await pn.listeners.registration({ value: TOKEN });
        await vi.waitFor(() => expect(posts.filter((p) => p.op === 'subscribe').length).toBe(1));
        await vi.waitFor(() => expect(saved().failedAt).toBeGreaterThan(saved().syncedAt));
        expect(uiState.pushStatus).toBe('on');
        const before = pn.register.mock.calls.length;
        expect(await resyncPush()).toBe(false);
        expect(pn.register.mock.calls.length).toBe(before);
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify(Object.assign(saved(), { failedAt: Date.now() - PUSH_RESYNC_RETRY_MS - 1000 })));
        expect(await resyncPush()).toBe(true);
        expect(pn.register.mock.calls.length).toBe(before + 1);
    });

    it('web ៖ ការផ្ញើ subscription ធ្លាក់ ➜ មិនសាករាល់ visibilitychange (រង់ចាំ PUSH_RESYNC_RETRY_MS) ➜ ក្រោយនោះសាកម្តងទៀត · ជោគជ័យ ➜ syncedAt ថ្មី', async () => {
        stubServer({ subscribe: { status: 503, body: { ok: false, reason: 'vapid:unset' } } });
        const sub = {
            endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
            options: { applicationServerKey: b64urlToBytes(VAPID).buffer },
            toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'p256', auth: 'auth' } }; },
            unsubscribe: vi.fn(async () => true)
        };
        const w = stubWebPush('granted', sub);
        w.Notification.permission = 'granted';
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true, kind: 'web', syncedAt: Date.now() - PUSH_RESYNC_MS - 1000 }));
        expect(await resyncPush()).toBe(false);
        expect(posts.filter((p) => p.op === 'subscribe').length).toBe(1);
        expect(saved().failedAt).toBeGreaterThan(0);
        expect(await resyncPush()).toBe(false);
        expect(posts.filter((p) => p.op === 'subscribe').length).toBe(1);
        stubServer();
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify(Object.assign(saved(), { failedAt: Date.now() - PUSH_RESYNC_RETRY_MS - 1000 })));
        expect(await resyncPush()).toBe(true);
        expect(posts.filter((p) => p.op === 'subscribe').length).toBe(2);
        expect(saved().syncedAt).toBeGreaterThan(saved().failedAt);
        expect(uiState.pushStatus).toBe('on');
    });
});

describe('APK (FCM)', () => {
    beforeEach(() => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        pn.checkPermissions.mockClear();
        pn.requestPermissions.mockClear();
        pn.createChannel.mockClear();
        pn.register.mockClear();
    });

    it('សុំសិទ្ធិ ➜ channel (importance ខ្ពស់ = លោតលើអេក្រង់) ➜ register ➜ token ➜ subscribe fcm ➜ on', async () => {
        stubServer();
        expect(await enablePush()).toBe(true);
        expect(pn.requestPermissions).toHaveBeenCalled();
        expect((pn.createChannel.mock.calls[0] as any[])[0]).toMatchObject({ id: FCM_CHANNEL_ID, importance: 5 });
        expect(pn.register).toHaveBeenCalled();
        expect(uiState.pushStatus).toBe('busy');
        await pn.listeners.registration({ value: 'fcmToken:' + 'x'.repeat(40) });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
        expect(posts.find((x) => x.op === 'subscribe')!.body).toMatchObject({ platform: 'android', sub: { kind: 'fcm', token: 'fcmToken:' + 'x'.repeat(40) } });
    });

    it('ចុចលើការជូនដំណឹង ➜ បើកផ្ទាំង 🔔 · push ពេល App បើក ➜ ទាញដំណឹងភ្លាម', async () => {
        stubServer();
        (window as any).ZoeLicense.announcementsUrl = () => 'https://zoew-z1-default-rtdb.firebaseio.com/license_announcements/ZOE.json';
        await ensureNativePushListeners();
        pn.listeners.pushNotificationActionPerformed({});
        expect(uiState.notifyDrawerOpen).toBe(true);
        const before = (globalThis.fetch as any).mock.calls.length;
        uiState.notifyFeedInFlight = false;
        pn.listeners.pushNotificationReceived({});
        expect((globalThis.fetch as any).mock.calls.length).toBeGreaterThan(before);
    });

    it('⛔ APK គ្មាន google-services.json ➜ មិនផ្ទុក/មិន register plugin (បើអត់ App គាំង)', async () => {
        pushNativeBuild.fcm = false;
        stubServer();
        expect(await enablePush()).toBe(false);
        expect(uiState.pushStatus).toBe('native-unconfigured');
        expect(pn.register).not.toHaveBeenCalled();
        await ensureNativePushListeners();
        expect(pn.addListener).not.toHaveBeenCalledWith('registration', expect.anything());
    });

    it('⛔ បិទ ➜ ប្រាប់ server ឲ្យលុប token (មិនត្រឹម unregister ដែលធ្លាក់ស្ងាត់ពេលក្រៅបណ្តាញ) · token យឺត/ថ្មីក្រោយបិទ មិនបើកវិញដោយស្ងាត់', async () => {
        stubServer();
        const token = 'fcmToken:' + 'y'.repeat(40);
        expect(await enablePush()).toBe(true);
        await pn.listeners.registration({ value: token });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
        pn.unregister.mockClear();
        expect(await disablePush()).toBe(true);
        expect(uiState.pushStatus).toBe('off');
        expect(posts.find((x) => x.op === 'unsubscribe')?.body).toMatchObject({ sub: { kind: 'fcm', token } });
        expect(pn.unregister).toHaveBeenCalled();
        const subscribes = posts.filter((x) => x.op === 'subscribe').length;
        await pn.listeners.registration({ value: 'fcmToken:' + 'z'.repeat(40) });
        await new Promise((r) => setTimeout(r, 0));
        expect(posts.filter((x) => x.op === 'subscribe').length).toBe(subscribes);
        expect(uiState.pushStatus).toBe('off');
        expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEY)!).on).toBe(false);
    });

    it('⛔ បិទខណៈ token កំពុងចុះឈ្មោះ (resync) ➜ server ឆ្លើយក្រោយ ➜ មិនបើកវិញ ហើយលុបការចុះឈ្មោះនោះចេញវិញ', async () => {
        const token = 'fcmToken:' + 'w'.repeat(40);
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true, kind: 'fcm', token: token, syncedAt: 1, schedSig: '', schedAt: 0 }));
        uiState.pushStatus = 'on';
        let release: (v: Response) => void = () => {};
        vi.stubGlobal('fetch', vi.fn((url: string, init: any = {}) => {
            const op = new URL(url, 'https://x.invalid/').searchParams.get('op') || '';
            posts.push({ op, body: init.body ? JSON.parse(init.body) : null });
            if (op === 'subscribe') return new Promise<Response>((r) => { release = r; });
            return Promise.resolve(jsonResponse({ ok: true }));
        }));
        await ensureNativePushListeners();
        const late = pn.listeners.registration({ value: token });
        await vi.waitFor(() => expect(posts.some((x) => x.op === 'subscribe')).toBe(true));
        expect(await disablePush()).toBe(true);
        release(jsonResponse({ ok: true }));
        await late;
        await new Promise((r) => setTimeout(r, 0));
        expect(uiState.pushStatus).toBe('off');
        expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEY)!).on).toBe(false);
        expect(posts.filter((x) => x.op === 'unsubscribe').length).toBeGreaterThanOrEqual(2);
    });

    it('⛔ ការជូនដំណឹងត្រូវបានបិទក្នុង Settings របស់ទូរស័ព្ទ ➜ មិនបន្តប្រកាស «បើករួច» · អនុញ្ញាតវិញ ➜ on វិញដោយខ្លួនឯង', async () => {
        stubServer();
        const saved = { on: true, kind: 'fcm', token: 'fcmToken:' + 'n'.repeat(40), syncedAt: Date.now(), shop: '' };
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify(saved));
        const phone = { receive: 'granted' };
        const settled = async (times: number) => {
            await vi.waitFor(() => expect(pn.checkPermissions).toHaveBeenCalledTimes(times));
            await new Promise((r) => setTimeout(r, 0));
        };
        pn.checkPermissions.mockImplementation(async () => ({ receive: phone.receive }));
        try {
            refreshPushStatus();
            expect(uiState.pushStatus, 'មិនទាន់ដឹងចម្លើយ').toBe('on');
            await settled(1);
            expect(uiState.pushStatus).toBe('on');
            let asked = 1;
            for (const [receive, status] of [['denied', 'denied'], ['granted', 'on'], ['prompt', 'off'], ['granted', 'on'], ['prompt-with-rationale', 'off'], ['denied', 'denied']]) {
                phone.receive = receive;
                refreshPushStatus();
                await settled(++asked);
                expect(uiState.pushStatus, receive).toBe(status);
            }
            const seen: string[] = [];
            const stop = uiState.subscribe(() => { seen.push(uiState.pushStatus); });
            refreshPushStatus();
            await settled(++asked);
            stop();
            expect(seen, 'មិនលោត «✅» រវាងការពិនិត្យពីរ').not.toContain('on');
            await ensureNativePushListeners();
            await pn.listeners.registration({ value: saved.token });
            await vi.waitFor(() => expect(posts.some((x) => x.op === 'subscribe')).toBe(true));
            await new Promise((r) => setTimeout(r, 0));
            expect(uiState.pushStatus, 'token ថ្មីមិនប្រែស្ថានភាពទៅ on ពេលទូរស័ព្ទនៅបិទ').toBe('denied');
            expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEY)!)).toMatchObject({ on: true, token: saved.token });
        } finally {
            pn.checkPermissions.mockImplementation(pn.phonePermission);
        }
    });

    it('⛔ ចម្លើយសិទ្ធិដែលមកយឺត មិនជាន់លើចម្លើយថ្មី ឬការបិទដែលកើតក្រោយ · សួរមិនបាន ➜ ស្ថានភាពនៅដដែល', async () => {
        stubServer();
        const on = JSON.stringify({ on: true, kind: 'fcm', token: 'fcmToken:' + 'n'.repeat(40), syncedAt: Date.now(), shop: '' });
        const tick = () => new Promise((r) => setTimeout(r, 0));
        const answers: ((x: any) => void)[] = [];
        localStorage.setItem(PUSH_STATE_KEY, on);
        pn.checkPermissions.mockImplementation(() => new Promise((r) => { answers.push(r); }));
        try {
            refreshPushStatus();
            await vi.waitFor(() => expect(answers.length).toBe(1));
            refreshPushStatus();
            await vi.waitFor(() => expect(answers.length).toBe(2));
            answers[1]({ receive: 'granted' });
            await tick();
            answers[0]({ receive: 'denied' });
            await tick();
            expect(uiState.pushStatus, 'ចម្លើយចាស់').toBe('on');
            refreshPushStatus();
            await vi.waitFor(() => expect(answers.length).toBe(3));
            expect(await disablePush()).toBe(true);
            answers[2]({ receive: 'denied' });
            await tick();
            expect(uiState.pushStatus, 'បិទរួច').toBe('off');
            localStorage.setItem(PUSH_STATE_KEY, on);
            refreshPushStatus();
            await vi.waitFor(() => expect(answers.length).toBe(4));
            uiState.pushStatus = 'busy';
            answers[3]({ receive: 'denied' });
            await tick();
            expect(uiState.pushStatus, 'អ្នកប្រើកំពុងបើក ឬបិទ').toBe('busy');
            uiState.pushStatus = 'on';
            pushRuntime.nativePermission = '';
            pn.checkPermissions.mockImplementation(() => Promise.reject(new Error('plugin')));
            refreshPushStatus();
            await tick();
            await tick();
            expect(uiState.pushStatus, 'សួរមិនបាន').toBe('on');
        } finally {
            pn.checkPermissions.mockImplementation(pn.phonePermission);
        }
    });

    describe('A961 ៖ Android 12 ចុះឆ្លើយ «granted» ជានិច្ច · channel ត្រូវបិទ ➜ សួរ Settings របស់ទូរស័ព្ទពិត', () => {
        const saved = () => localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true, kind: 'fcm', token: 'fcmToken:' + 'n'.repeat(40), syncedAt: Date.now(), shop: '' }));
        const tick = () => new Promise((r) => setTimeout(r, 0));
        const answered = async (times: number) => { await vi.waitFor(() => expect(phone.asked).toHaveLength(times)); await tick(); };

        it('⛔ ការជូនដំណឹងបិទក្នុង Settings ➜ មិនមែន «បើករួច» · បើកវិញ ➜ on · សួរ channel របស់ App', async () => {
            stubServer(); saved();
            let shown = true, times = 0;
            phone.shown = async () => ({ shown });
            for (const [now, status] of [[true, 'on'], [false, 'denied'], [false, 'denied'], [true, 'on']] as const) {
                shown = now;
                refreshPushStatus();
                await answered(++times);
                expect(uiState.pushStatus, String(now)).toBe(status);
            }
            expect(phone.asked.every((x) => x.channel === FCM_CHANNEL_ID)).toBe(true);
            expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEY)!).on, 'អ្នកប្រើនៅចង់បើក').toBe(true);
        });

        it('⛔ ចុច «បើក» ពេល Settings បិទ ➜ ប្រាប់ឲ្យបើកក្នុង Settings មិន register · បើកក្នុង Settings រួចចុចម្តងទៀត ➜ register', async () => {
            stubServer();
            phone.shown = async () => ({ shown: false });
            for (const receive of ['granted', 'prompt']) {
                pn.checkPermissions.mockResolvedValueOnce({ receive });
                expect(await enablePush(), receive).toBe(false);
                expect(uiState.pushStatus, receive).toBe('denied');
            }
            expect(pn.requestPermissions).toHaveBeenCalledTimes(1);
            expect(pn.register).not.toHaveBeenCalled();
            expect(posts.filter((x) => x.op === 'subscribe')).toHaveLength(0);
            phone.shown = async () => ({ shown: true });
            pn.checkPermissions.mockResolvedValueOnce({ receive: 'granted' });
            expect(await enablePush()).toBe(true);
            expect(pn.register).toHaveBeenCalledTimes(1);
        });

        it('ទូរស័ព្ទបដិសេធរួច ឬមិនទាន់អនុញ្ញាត ➜ មិនបាច់សួរ Settings', async () => {
            stubServer(); saved();
            for (const [receive, status] of [['denied', 'denied'], ['prompt', 'off']]) {
                pn.checkPermissions.mockClear();
                pn.checkPermissions.mockResolvedValueOnce({ receive });
                refreshPushStatus();
                await vi.waitFor(() => expect(pn.checkPermissions).toHaveBeenCalledTimes(1));
                await tick();
                expect(uiState.pushStatus, receive).toBe(status);
            }
            expect(phone.asked).toHaveLength(0);
        });

        it('⛔ សួរ Settings មិនបាន (កំហុស · ចម្លើយទទេ · ព្យួរ) ➜ មិនចោទថាបិទ', async () => {
            stubServer(); saved();
            const failures = [() => Promise.reject(new Error('"ZoeDevice.notifications()" is not implemented on android')), async () => null, async () => ({})];
            let times = 0;
            for (const fail of failures) {
                phone.shown = fail as any;
                pushRuntime.nativePermission = '';
                refreshPushStatus();
                await answered(++times);
                await vi.waitFor(() => expect(pushRuntime.nativePermission).toBe('granted'));
                expect(uiState.pushStatus).toBe('on');
            }
            phone.shown = () => new Promise(() => {});
            pushRuntime.nativePermission = 'denied';
            uiState.pushStatus = 'denied';
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            try {
                refreshPushStatus();
                await vi.waitFor(() => expect(phone.asked).toHaveLength(times + 1));
                await vi.advanceTimersByTimeAsync(DEVICE_INFO_TIMEOUT_MS + 50);
            } finally { vi.useRealTimers(); }
            await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
        });

        it('⛔ ចម្លើយ Settings ដែលមកយឺត មិនជាន់លើចម្លើយថ្មី', async () => {
            stubServer(); saved();
            const answers: ((x: any) => void)[] = [];
            phone.shown = () => new Promise((r) => { answers.push(r); });
            refreshPushStatus();
            await answered(1);
            refreshPushStatus();
            await answered(2);
            answers[1]({ shown: true });
            await tick(); await tick();
            answers[0]({ shown: false });
            await tick(); await tick();
            expect(uiState.pushStatus).toBe('on');
            expect(pushRuntime.nativePermission).toBe('granted');
        });
    });

    it('⛔ មិនដែលបើក ➜ token ពី FCM auto-init ពេល boot មិនចុះឈ្មោះ server ហើយមិនប្រកាស «បើករួច»', async () => {
        stubServer();
        refreshPushStatus();
        expect(uiState.pushStatus).toBe('off');
        await ensureNativePushListeners();
        await pn.listeners.registration({ value: 'fcmToken:' + 'a'.repeat(40) });
        await new Promise((r) => setTimeout(r, 0));
        expect(posts.filter((x) => x.op === 'subscribe').length).toBe(0);
        expect(uiState.pushStatus).toBe('off');
    });

    it('⛔ plugin របស់ Capacitor ពិតជា thenable ➜ mock ក្នុងឯកសារនេះត្រូវដូចគ្នា', async () => {
        const core: any = await vi.importActual('@capacitor/core');
        const probe = core.registerPlugin('ZoeThenableProbe');
        expect(typeof probe.then).toBe('function');
        const mod: any = await import('@capacitor/push-notifications');
        expect(typeof mod.PushNotifications.then).toBe('function');
    });

    it('⛔ plugin thenable ➜ ចុច «បើក» ទៅដល់ប្រអប់សុំសិទ្ធិ · register ➜ on (មិនជាប់ «កំពុងភ្ជាប់…»)', async () => {
        stubServer();
        const outcome = await Promise.race([
            enablePush().then(() => 'settled'),
            new Promise((r) => setTimeout(() => r('hang'), 1000))
        ]);
        expect(outcome).toBe('settled');
        expect(pn.requestPermissions).toHaveBeenCalled();
        expect(pn.register).toHaveBeenCalled();
        await pn.listeners.registration({ value: 'fcmToken:' + 't'.repeat(40) });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
        const off = await Promise.race([disablePush().then(() => 'settled'), new Promise((r) => setTimeout(() => r('hang'), 1000))]);
        expect(off).toBe('settled');
        expect(pn.unregister).toHaveBeenCalled();
        expect(uiState.pushStatus).toBe('off');
        const cleared = await Promise.race([clearNotifications().then(() => 'settled'), new Promise((r) => setTimeout(() => r('hang'), 1000))]);
        expect(cleared).toBe('settled');
        expect(pn.removeAllDeliveredNotifications).toHaveBeenCalled();
    });

    it('⛔ ផ្ទុក plugin មិនបានម្តង ➜ ប្រាប់ថាមានកំហុស · ចុច «បើក» ម្តងទៀត ➜ បើកបាន (មិនជាប់កំហុសចាស់រហូតបិទ App)', async () => {
        stubServer();
        pushRuntime.nativeModule = null;
        pluginLoad.fails = true;
        try {
            expect(await enablePush()).toBe(false);
            expect([uiState.pushStatus, pn.requestPermissions.mock.calls.length, pn.register.mock.calls.length]).toEqual(['error', 0, 0]);
        } finally {
            pluginLoad.fails = false;
        }
        expect(await enablePush()).toBe(true);
        expect(pn.register).toHaveBeenCalledTimes(1);
        await pn.listeners.registration({ value: 'fcmToken:' + 'r'.repeat(40) });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
    });

    it('⛔ NATIVE-1 ៖ ប្រអប់សុំសិទ្ធិ Android (Activity pause ➜ resume) មិនចាក់សោ App · សិទ្ធិមានរួច (គ្មានប្រអប់) ➜ មិនបើកការលើកលែង', async () => {
        stubServer();
        appLocalStore.setItem('zoew_security_pin_hash', 'test-hash');
        try {
            Object.assign(securityState, { appIsLocked: false, appLockVeiled: false, appLockAwayNoted: false, appLockExcuseAt: 0 });
            pn.requestPermissions.mockImplementationOnce(async () => {
                noteAppLockAway();
                relockAppAfterAway();
                return { receive: 'granted' };
            });
            expect(await enablePush()).toBe(true);
            expect(securityState.appIsLocked).toBe(false);
            await disablePush();
            Object.assign(securityState, { appIsLocked: false, appLockVeiled: false, appLockAwayNoted: false, appLockExcuseAt: 0 });
            pn.checkPermissions.mockResolvedValueOnce({ receive: 'granted' });
            expect(await enablePush()).toBe(true);
            expect(securityState.appLockExcuseAt).toBe(0);
            // A910 ៖ សំណើឆ្លើយដោយគ្មានប្រអប់ (App មិនផ្អាក) ➜ ការលើកលែងចប់ជាមួយសំណើ
            for (const receive of ['granted', 'denied']) {
                await disablePush();
                Object.assign(securityState, { appIsLocked: false, appLockVeiled: false, appLockAwayNoted: false, appLockExcuseAt: 0 });
                pn.checkPermissions.mockResolvedValueOnce({ receive: 'prompt' });
                pn.requestPermissions.mockResolvedValueOnce({ receive });
                expect(await enablePush()).toBe(receive === 'granted');
                expect(securityState.appLockExcuseAt).toBe(0);
            }
        } finally {
            appLocalStore.removeItem('zoew_security_pin_hash');
            Object.assign(securityState, { appIsLocked: false, appLockVeiled: false, appLockAwayNoted: false, appLockExcuseAt: 0 });
        }
    });

    it('បដិសេធសិទ្ធិ ➜ denied មិន register', async () => {
        pn.requestPermissions.mockResolvedValueOnce({ receive: 'denied' });
        stubServer();
        expect(await enablePush()).toBe(false);
        expect(uiState.pushStatus).toBe('denied');
        expect(pn.register).not.toHaveBeenCalled();
    });
});

describe('⛔ APK ៖ បិទការជូនដំណឹង ខណៈ Server មិនទាន់ទទួល ➜ ស្ថានភាពនិយាយការពិត · App ផ្ញើការបិទម្តងទៀតរហូត Server បញ្ជាក់', () => {
    // plugin Capacitor `unregister()` ហៅ `deleteToken()` ដោយមិនរង់ចាំ ហើយ resolve ភ្លាម ➜ ក្រៅបណ្តាញ token FCM នៅមានសុពលភាព។
    // មុនកែ App មិនមើលចម្លើយ `unsubscribe` លុប token ចេញ ហើយប្រកាស «បិទ» ➜ ការរំលឹក ៨ ព្រឹក និងដំណឹងអ្នកលក់នៅលោតមក ខណៈ 🔔 ថា «បិទ»
    // ហើយគ្មានផ្លូវណាសាកម្តងទៀត (resync ឈប់ពេល `on` = false · token ថ្មីមិនទទួលពេលមិនចង់បាន)។
    const TOKEN = 'fcmToken:' + 'o'.repeat(40);
    let online = true;
    function saved() {
        return JSON.parse(localStorage.getItem(PUSH_STATE_KEY) || '{}');
    }
    function unsubscribes() {
        return posts.filter((p) => p.op === 'unsubscribe' && p.body && p.body.sub && p.body.sub.token === TOKEN).length;
    }
    function failNetwork() {
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
            const op = new URL(url, 'https://x.invalid/').searchParams.get('op') || '';
            posts.push({ op, body: init.body ? JSON.parse(init.body) : null });
            throw new TypeError('Failed to fetch');
        }));
    }
    async function pushOn() {
        stubServer();
        expect(await enablePush()).toBe(true);
        await pn.listeners.registration({ value: TOKEN });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
        posts.length = 0;
    }
    beforeEach(() => {
        online = true;
        Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        pn.register.mockClear();
        pn.unregister.mockClear();
        pn.createChannel.mockClear();
    });
    afterEach(() => {
        delete (window.navigator as any).onLine;
    });

    it('បិទក្រៅបណ្តាញ ➜ មិនប្រកាស «បិទ» ធម្មតា · token នៅរង់ចាំ · ក្រៅបណ្តាញ resync មិនផ្ញើ · អ៊ីនធឺណិតមកវិញ ➜ unsubscribe token នោះ ➜ «បិទ»', async () => {
        await pushOn();
        online = false;
        failNetwork();
        expect(await disablePush()).toBe(true);
        expect(pn.unregister).toHaveBeenCalled();
        expect(uiState.pushStatus).not.toBe('off');
        expect(uiState.pushStatus).toBe('off-pending');
        expect(saved()).toMatchObject({ on: false, offToken: TOKEN });
        refreshPushStatus();
        expect(uiState.pushStatus).toBe('off-pending');
        const tried = posts.length;
        expect(await resyncPush()).toBe(false);
        expect(posts.length).toBe(tried);
        online = true;
        stubServer();
        posts.length = 0;
        expect(await resyncPush()).toBe(true);
        expect(unsubscribes()).toBe(1);
        expect(uiState.pushStatus).toBe('off');
        expect(saved().offToken).toBe('');
        expect(await resyncPush()).toBe(false);
        expect(unsubscribes()).toBe(1);
        await pn.listeners.registration({ value: TOKEN });
        await new Promise((r) => setTimeout(r, 0));
        expect(posts.filter((p) => p.op === 'subscribe').length).toBe(0);
        expect(uiState.pushStatus).toBe('off');
    });

    it('Server ឆ្លើយបដិសេធ ➜ រង់ចាំ PUSH_RESYNC_RETRY_MS (មិនសាករាល់ visibilitychange) · បណ្តាញស្លាប់ (គ្មានចម្លើយ) ➜ សាកនៅដំណើរបន្ទាប់ភ្លាម', async () => {
        await pushOn();
        failNetwork();
        expect(await disablePush()).toBe(true);
        expect(uiState.pushStatus).toBe('off-pending');
        posts.length = 0;
        expect(await resyncPush()).toBe(false);
        expect(unsubscribes()).toBe(1);
        stubServer({ unsubscribe: { status: 500, body: { ok: false, reason: 'error' } } });
        expect(await resyncPush()).toBe(false);
        expect(unsubscribes()).toBe(2);
        expect(await resyncPush()).toBe(false);
        expect(unsubscribes()).toBe(2);
        expect(uiState.pushStatus).toBe('off-pending');
        stubServer();
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify(Object.assign(saved(), { offFailedAt: Date.now() - PUSH_RESYNC_RETRY_MS - 1000 })));
        expect(await resyncPush()).toBe(true);
        expect(unsubscribes()).toBe(3);
        expect(uiState.pushStatus).toBe('off');
        expect(saved().offToken).toBe('');
    });

    it('Server ខូចឆ្លើយជា HTML (502) ពេលបិទ ➜ ក៏រាប់ជា «ឆ្លើយបដិសេធ» ៖ រង់ចាំមុនសាកម្តងទៀត', async () => {
        await pushOn();
        failNetwork();
        expect(await disablePush()).toBe(true);
        posts.length = 0;
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
            posts.push({ op: new URL(url, 'https://x.invalid/').searchParams.get('op') || '', body: JSON.parse(init.body) });
            return new Response('<html>502 Bad Gateway</html>', { status: 502 });
        }));
        expect([saved().offFailedAt, await resyncPush(), unsubscribes()]).toEqual([0, false, 1]);
        expect(saved().offFailedAt).toBeGreaterThan(Date.now() - 60000);
        expect([await resyncPush(), unsubscribes(), uiState.pushStatus, saved().offToken]).toEqual([false, 1, 'off-pending', TOKEN]);
    });

    it('⛔ ចុចបើកវិញ (token ដដែល) ខណៈ unsubscribe ដែលរង់ចាំកំពុងផ្ញើ ➜ register រង់ចាំវាចប់សិន · subscribe ជោគជ័យលុបការរង់ចាំ ➜ resync ក្រោយមិន unsubscribe ការចុះឈ្មោះដែលទើបបើក', async () => {
        await pushOn();
        failNetwork();
        expect(await disablePush()).toBe(true);
        expect(saved().offToken).toBe(TOKEN);
        let release: (r: Response) => void = () => {};
        vi.stubGlobal('fetch', vi.fn((url: string, init: any = {}) => {
            const op = new URL(url, 'https://x.invalid/').searchParams.get('op') || '';
            posts.push({ op, body: init.body ? JSON.parse(init.body) : null });
            if (op === 'unsubscribe') return new Promise<Response>((r) => { release = r; });
            return Promise.resolve(jsonResponse({ ok: true }));
        }));
        posts.length = 0;
        const retry = resyncPush();
        await vi.waitFor(() => expect(unsubscribes()).toBe(1));
        expect(await resyncPush()).toBe(false);
        expect(unsubscribes()).toBe(1);
        pn.register.mockClear();
        const enabling = togglePush();
        await vi.waitFor(() => expect(pn.createChannel).toHaveBeenCalled());
        for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
        expect(pn.register).not.toHaveBeenCalled();
        release(jsonResponse({ ok: true }));
        expect(await retry).toBe(true);
        expect(await enabling).toBe(true);
        expect(pn.register).toHaveBeenCalledTimes(1);
        await pn.listeners.registration({ value: TOKEN });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
        expect(saved()).toMatchObject({ on: true, token: TOKEN, offToken: '' });
        posts.length = 0;
        expect(await resyncPush()).toBe(false);
        expect(posts.filter((p) => p.op === 'unsubscribe').length).toBe(0);
    });

    it('⛔ ចុចបើកវិញខណៈការបិទរង់ចាំ តែ subscribe ធ្លាក់ ➜ App នៅចង់បើក (token យឺតអាចមក) ➜ resync មិនផ្ញើ unsubscribe ប្រជែង · token យឺតជោគជ័យ ➜ «បើក» ហើយលុបការរង់ចាំ', async () => {
        await pushOn();
        failNetwork();
        expect(await disablePush()).toBe(true);
        expect(saved().offToken).toBe(TOKEN);
        stubServer({ subscribe: { status: 503, body: { ok: false, reason: 'fcm:unset' } } });
        expect(await togglePush()).toBe(true);
        await pn.listeners.registration({ value: TOKEN });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('server-off'));
        posts.length = 0;
        expect(await resyncPush()).toBe(false);
        expect(unsubscribes()).toBe(0);
        stubServer();
        await pn.listeners.registration({ value: TOKEN });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
        expect(saved()).toMatchObject({ on: true, token: TOKEN, offToken: '' });
        expect(unsubscribes()).toBe(0);
    });

    it('⛔ បិទខណៈ token កំពុងចុះឈ្មោះ ➜ subscribe យឺតជោគជ័យ ➜ unsubscribe សងវិញធ្លាក់ ➜ token នៅរង់ចាំ · ស្ថានភាពនិយាយការពិត ➜ សាកម្តងទៀតរហូត Server បញ្ជាក់', async () => {
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true, kind: 'fcm', token: TOKEN, syncedAt: 1, schedSig: '', schedAt: 0 }));
        uiState.pushStatus = 'on';
        let release: (v: Response) => void = () => {};
        let net = true;
        vi.stubGlobal('fetch', vi.fn((url: string, init: any = {}) => {
            const op = new URL(url, 'https://x.invalid/').searchParams.get('op') || '';
            posts.push({ op, body: init.body ? JSON.parse(init.body) : null });
            if (op === 'subscribe') return new Promise<Response>((r) => { release = r; });
            if (!net) return Promise.reject(new TypeError('Failed to fetch'));
            return Promise.resolve(jsonResponse({ ok: true }));
        }));
        await ensureNativePushListeners();
        pn.listeners.registration({ value: TOKEN });
        await vi.waitFor(() => expect(posts.some((x) => x.op === 'subscribe')).toBe(true));
        expect(await disablePush()).toBe(true);
        expect(uiState.pushStatus).toBe('off');
        net = false;
        release(jsonResponse({ ok: true }));
        await vi.waitFor(() => expect(unsubscribes()).toBe(2));
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('off-pending'));
        expect(saved()).toMatchObject({ on: false, offToken: TOKEN });
        net = true;
        expect(await resyncPush()).toBe(true);
        expect(unsubscribes()).toBe(3);
        expect(uiState.pushStatus).toBe('off');
        expect(saved().offToken).toBe('');
    });

    it('⛔ ចម្លើយ ok របស់ unsubscribe ដែលផ្ញើមុន subscribe យឺតជោគជ័យ មិនលុបការរង់ចាំថ្មី (server អាចដំណើរការវាមុន subscribe) ➜ នៅរង់ចាំ ➜ សាកម្តងទៀត', async () => {
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true, kind: 'fcm', token: TOKEN, syncedAt: 1, schedSig: '', schedAt: 0 }));
        uiState.pushStatus = 'on';
        let releaseSub: (v: Response) => void = () => {};
        let releaseFirstOff: (v: Response) => void = () => {};
        let net = true;
        vi.stubGlobal('fetch', vi.fn((url: string, init: any = {}) => {
            const op = new URL(url, 'https://x.invalid/').searchParams.get('op') || '';
            posts.push({ op, body: init.body ? JSON.parse(init.body) : null });
            if (op === 'subscribe') return new Promise<Response>((r) => { releaseSub = r; });
            if (op === 'unsubscribe' && unsubscribes() === 1) return new Promise<Response>((r) => { releaseFirstOff = r; });
            if (!net) return Promise.reject(new TypeError('Failed to fetch'));
            return Promise.resolve(jsonResponse({ ok: true }));
        }));
        await ensureNativePushListeners();
        pn.listeners.registration({ value: TOKEN });
        await vi.waitFor(() => expect(posts.some((x) => x.op === 'subscribe')).toBe(true));
        const off = disablePush();
        await vi.waitFor(() => expect(unsubscribes()).toBe(1));
        net = false;
        releaseSub(jsonResponse({ ok: true }));
        await vi.waitFor(() => expect(unsubscribes()).toBe(2));
        await new Promise((r) => setTimeout(r, 0));
        releaseFirstOff(jsonResponse({ ok: true }));
        expect(await off).toBe(true);
        expect(uiState.pushStatus).toBe('off-pending');
        expect(saved()).toMatchObject({ on: false, offToken: TOKEN });
        net = true;
        expect(await resyncPush()).toBe(true);
        expect(unsubscribes()).toBe(3);
        expect(uiState.pushStatus).toBe('off');
    });
});

describe('⛔ ការព្យួរ ≠ ការធ្លាក់ ៖ ស្ថានភាព «កំពុងភ្ជាប់» មិនត្រូវជាប់ជារៀងរហូត', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
    afterEach(() => { vi.useRealTimers(); });

    it('web ៖ pushManager.subscribe() ព្យួរ ➜ error ក្នុងពិដាន (មិនមែន busy) · ចុចម្តងទៀតបាន', async () => {
        const w = stubWebPush('granted');
        stubServer();
        w.pushManager.subscribe.mockImplementationOnce(() => new Promise(() => {}));
        let done: boolean | null = null;
        enablePush().then((v) => { done = v; });
        await vi.advanceTimersByTimeAsync(PUSH_TIMEOUT_MS + 50);
        expect(done).toBe(false);
        expect(uiState.pushStatus).toBe('error');
        expect(await togglePush()).toBe(true);
        expect(uiState.pushStatus).toBe('on');
    });

    it('web ៖ pushManager.getSubscription() ព្យួរ ➜ error ក្នុងពិដាន · បិទ ➜ off ក្នុងពិដាន', async () => {
        const w = stubWebPush('granted');
        stubServer();
        w.pushManager.getSubscription.mockImplementation(() => new Promise(() => {}));
        let done: boolean | null = null;
        enablePush().then((v) => { done = v; });
        await vi.advanceTimersByTimeAsync(PUSH_TIMEOUT_MS + 50);
        expect(done).toBe(false);
        expect(uiState.pushStatus).toBe('error');
        let off: boolean | null = null;
        disablePush().then((v) => { off = v; });
        await vi.advanceTimersByTimeAsync(PUSH_TIMEOUT_MS + 50);
        expect(off).toBe(true);
        expect(uiState.pushStatus).toBe('off');
    });

    it('web ៖ sub.unsubscribe() ព្យួរ ➜ បិទនៅតែចប់ (off) ក្នុងពិដាន', async () => {
        const w = stubWebPush('granted');
        stubServer();
        expect(await enablePush()).toBe(true);
        w.sub.unsubscribe.mockImplementationOnce(() => new Promise(() => {}));
        let off: boolean | null = null;
        disablePush().then((v) => { off = v; });
        await vi.advanceTimersByTimeAsync(PUSH_TIMEOUT_MS + 50);
        expect(off).toBe(true);
        expect(uiState.pushStatus).toBe('off');
        expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEY)!).on).toBe(false);
    });

    it('APK ៖ register() ចប់ តែ token មិនដែលមក ➜ error ក្នុងពិដាន · token មកយឺត ➜ on (ការងារបញ្ចប់)', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        stubServer();
        expect(await enablePush()).toBe(true);
        expect(uiState.pushStatus).toBe('busy');
        await vi.advanceTimersByTimeAsync(PUSH_NATIVE_REGISTER_TIMEOUT_MS + 50);
        expect(uiState.pushStatus).toBe('error');
        expect(pushRuntime.nativeEnabling).toBe(false);
        await pn.listeners.registration({ value: 'fcmToken:' + 'y'.repeat(40) });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
        expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEY)!).on).toBe(true);
    });

    it('APK ៖ token មកមុនពិដាន តែ server ឆ្លើយយឺត ➜ watchdog មិនកាត់ការងារដែលកំពុងដើរ (នៅ busy រហូតដល់សាលក្រម)', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        const pending: ((r: Response) => void)[] = [];
        vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { pending.push(resolve); })));
        expect(await enablePush()).toBe(true);
        await vi.advanceTimersByTimeAsync(PUSH_NATIVE_REGISTER_TIMEOUT_MS - 1000);
        pn.listeners.registration({ value: 'fcmToken:' + 'w'.repeat(40) });
        await vi.advanceTimersByTimeAsync(2000);
        expect(pending.length).toBe(1);
        expect(uiState.pushStatus).toBe('busy');
        expect(pushRuntime.nativeEnabling).toBe(true);
        pending[0](jsonResponse({ ok: true }));
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
    });

    it('APK ៖ Google បដិសេធការចុះឈ្មោះ ➜ ប្រាប់ថាបើកមិនបានភ្លាម (មិនរង់ចាំពិដាន) ហើយចុចម្តងទៀតបាន · ពេលមិនកំពុងបើក ➜ ស្ថានភាពនៅដដែល', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        stubServer();
        expect(await enablePush()).toBe(true);
        expect(uiState.pushStatus).toBe('busy');
        pn.listeners.registrationError({ error: 'SERVICE_NOT_AVAILABLE' });
        expect([uiState.pushStatus, pushRuntime.nativeEnabling]).toEqual(['error', false]);
        expect(await togglePush()).toBe(true);
        await pn.listeners.registration({ value: 'fcmToken:' + 'e'.repeat(40) });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
        pn.listeners.registrationError({ error: 'SERVICE_NOT_AVAILABLE' });
        expect(uiState.pushStatus).toBe('on');
    });

    it('APK ៖ token មកទាន់ពេល ➜ watchdog មិនសរសេរជាន់ on', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        stubServer();
        expect(await enablePush()).toBe(true);
        await pn.listeners.registration({ value: 'fcmToken:' + 'z'.repeat(40) });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
        await vi.advanceTimersByTimeAsync(PUSH_NATIVE_REGISTER_TIMEOUT_MS + 50);
        expect(uiState.pushStatus).toBe('on');
    });

    it('⛔ APK ៖ ជំហានមុន register() ដែលមិនសួរអ្នកប្រើ (checkPermissions · createChannel · listener) ព្យួរ ➜ error ក្នុងពិដាន · ចុចម្តងទៀតបាន', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        stubServer();
        for (const hang of ['addListener', 'checkPermissions', 'createChannel'] as const) {
            uiState.pushStatus = 'off';
            Object.assign(pushRuntime, { nativeListeners: false, nativeEnabling: false, nativeWanted: false });
            pn.register.mockClear();
            (pn[hang] as any).mockImplementationOnce(() => new Promise(() => {}));
            let done: boolean | null = null;
            enablePush().then((v) => { done = v; });
            await vi.advanceTimersByTimeAsync(PUSH_TIMEOUT_MS + 50);
            expect([hang, done]).toEqual([hang, false]);
            expect([hang, uiState.pushStatus]).toEqual([hang, 'error']);
            expect(pn.register).not.toHaveBeenCalled();
        }
        expect(await togglePush()).toBe(true);
        expect(uiState.pushStatus).toBe('busy');
        await pn.listeners.registration({ value: 'fcmToken:' + 'r'.repeat(40) });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
    });
});

describe('កាលវិភាគដល់ពេលត្រឡប់ (ផ្ញើទៅ server)', () => {
    const NOW = Date.UTC(2026, 8, 29, 1, 0, 0);

    it('⛔ abandonAtOf = នាទីដំបូងដែល barcodeAbandonIsRipe() ពិត (± ១ នាទី) · barcode បិទ/ហួស/ឆ្ងាយ ➜ -1', () => {
        const b = { code: 'B', isClosed: false };
        const parentAt = NOW - ABANDON_AGE_MS + 5 * 3600e3 + 123;
        const at = abandonAtOf(b, parentAt, NOW, NOTIFY_SCHEDULE_HORIZON_MS);
        expect(barcodeAbandonIsRipe(b, parentAt, at)).toBe(true);
        expect(barcodeAbandonIsRipe(b, parentAt, at - 60000)).toBe(false);
        const restored = { code: 'R', isClosed: false, restoredAt: NOW - 3600e3 };
        const rAt = abandonAtOf(restored, NOW - ABANDON_AGE_MS * 2, NOW, NOTIFY_SCHEDULE_HORIZON_MS);
        expect(barcodeAbandonIsRipe(restored, NOW - ABANDON_AGE_MS * 2, rAt)).toBe(true);
        expect(barcodeAbandonIsRipe(restored, NOW - ABANDON_AGE_MS * 2, rAt - 60000)).toBe(false);
        expect(abandonAtOf({ code: 'C', isClosed: true }, parentAt, NOW, NOTIFY_SCHEDULE_HORIZON_MS)).toBe(-1);
        expect(abandonAtOf(b, NOW - ABANDON_AGE_MS - 1, NOW, NOTIFY_SCHEDULE_HORIZON_MS)).toBe(-1);
        expect(abandonAtOf(b, NOW + NOTIFY_SCHEDULE_HORIZON_MS, NOW, NOTIFY_SCHEDULE_HORIZON_MS)).toBe(-1);
        expect(abandonAtOf(b, parentAt, NOW, Infinity)).toBe(-1);
        expect(abandonAtOf(b, parentAt, NaN, NOTIFY_SCHEDULE_HORIZON_MS)).toBe(-1);
        expect(abandonAtOf(b, parentAt, NOW, -1)).toBe(-1);
    });

    it('ផ្ញើតែម៉ោង (គ្មានលេខទូរស័ព្ទ/barcode) · រំលងជួរដេកបិទ/កំពុង Clear · ទិដ្ឋភាពមិនស្រស់ ➜ មិនផ្ញើ · មិនប្រែ ➜ មិនផ្ញើម្តងទៀត', async () => {
        const now = Date.now();
        dataState.scanHistory = [
            { id: 'A', phone: '012345678', createdAt: now - ABANDON_AGE_MS + 3600e3, barcodes: [{ code: 'SECRETCODE1', isClosed: false }, { code: 'X', isClosed: true }] },
            { id: 'B', phone: '099', createdAt: now - ABANDON_AGE_MS + 7200e3, barcodes: [{ code: 'Y', isClosed: false }], clearClaim: { token: 't' } },
            { id: 'C', phone: '088', createdAt: now - ABANDON_AGE_MS + 7200e3, isClosed: true, barcodes: [{ code: 'Z', isClosed: false }] }
        ] as any;
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true }));
        stubServer();
        dbListenerPendingPaths.add(DB_LISTENER_KEY_HISTORY);
        expect(await syncExpirySchedule(true)).toBe(false);
        dbListenerPendingPaths.clear();
        expect(await syncExpirySchedule(true)).toBe(true);
        const sent = posts.find((x) => x.op === 'schedule')!;
        expect(sent.body.times).toHaveLength(1);
        const t = sent.body.times[0];
        const parentA = (dataState.scanHistory[0] as any).createdAt;
        expect(barcodeAbandonIsRipe({ code: 'x', isClosed: false }, parentA, t)).toBe(true);
        expect(barcodeAbandonIsRipe({ code: 'x', isClosed: false }, parentA, t - 60000)).toBe(false);
        expect(Math.abs(expiryScheduleTimes(dataState.scanHistory, now)[0] - t)).toBeLessThanOrEqual(60000);
        const raw = JSON.stringify(sent.body);
        expect(raw).not.toContain('012345678');
        expect(raw).not.toContain('SECRETCODE1');
        expect(await syncExpirySchedule(true)).toBe(true);
        posts.length = 0;
        expect(await syncExpirySchedule()).toBe(false);
        expect(posts).toHaveLength(0);
    });

    it('push បិទ ➜ មិនផ្ញើកាលវិភាគ', async () => {
        stubServer();
        expect(await syncExpirySchedule(true)).toBe(false);
        expect(posts).toHaveLength(0);
    });
});

describe('⛔ ហាង Supabase ៖ អត្តសញ្ញាណ = គណនីហាង (គ្មាន Activation Key)', () => {
    // ម្ចាស់គម្រោងរាយការណ៍ ៖ ហាង Supabase ចុចបើក ➜ «ឧបករណ៍នេះមិនទាន់ Activate — ការជូនដំណឹងត្រូវការ Activation Key» ខណៈហាង Supabase
    // គ្មាន Key ដោយការរចនា (`ensureAppActivated()`) ➜ App ផ្ញើ session token របស់គណនីហាងជំនួស Key (server ផ្ទៀងតាម `my_account()`)
    const SB_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.sig';
    const signIn = (token: string | null = SB_TOKEN) => {
        firebaseState.firebaseConfig = { supabaseUrl: 'https://push-client.supabase.co' };
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify(firebaseState.firebaseConfig));
        firebaseState.auth = token === null ? { currentUser: null } : { currentUser: { uid: 'u1', getIdToken: async () => { order.push('getIdToken'); return token; } } } as any;
        if (token !== null) acceptFixtureSession();
    };
    beforeEach(() => {
        viewState.backendKind = 'supabase';
        setLicense(null);
        signIn();
    });

    it('web ៖ requestPermission មុន await ណាមួយ · subscribe ផ្ញើ `supabase` (មិនមែន license) · ស្ថានភាព on', async () => {
        const w = stubWebPush('granted');
        stubServer();
        const p = enablePush();
        expect(order[0]).toBe('requestPermission');
        expect(await p).toBe(true);
        expect(uiState.pushStatus).toBe('on');
        const sub = posts.find((x) => x.op === 'subscribe')!;
        expect(sub.body).toMatchObject({ supabase: SB_TOKEN, sub: { kind: 'web', endpoint: w.sub.endpoint } });
        expect('license' in sub.body).toBe(false);
        expect(order.indexOf('getIdToken')).toBeGreaterThan(order.indexOf('requestPermission'));
    });

    it('មិនទាន់ចូលប្រព័ន្ធ ➜ no-account មុនសុំសិទ្ធិ (មិនមែន «ត្រូវការ Activation Key») · ប៊ូតុងនៅចុចសាកម្តងទៀតបាន', async () => {
        const w = stubWebPush('granted');
        stubServer();
        signIn(null);
        expect(await enablePush()).toBe(false);
        expect(uiState.pushStatus).toBe('no-account');
        expect(w.Notification.requestPermission).not.toHaveBeenCalled();
        expect(PUSH_STATUS_TEXT['no-account']).not.toMatch(/Activation|Activate/);
        mount(<NotifyDrawer />);
        expect(document.getElementById('notifyPushStatus')!.textContent).toBe(PUSH_STATUS_TEXT['no-account']);
        expect(document.getElementById('notifyPushBtn')).not.toBeNull();
    });

    it('សាលក្រម server ៖ ហាងផុត/បិទ ➜ shop-inactive · session ខុស ➜ no-account · env Supabase មិនកំណត់ ➜ server-off', async () => {
        for (const [reason, status] of [['supabase:inactive', 'shop-inactive'], ['supabase:session', 'no-account'], ['supabase:account', 'no-account'], ['supabase:unset', 'server-off']]) {
            stubWebPush('granted');
            stubServer({ subscribe: { status: 403, body: { ok: false, reason } } });
            await enablePush();
            expect(uiState.pushStatus).toBe(status);
        }
        expect(PUSH_STATUS_TEXT['shop-inactive']).toMatch(/ផុតកំណត់|បិទ/);
    });

    it('APK ៖ token FCM ➜ subscribe ផ្ញើ `supabase` + platform android ➜ on', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        pn.requestPermissions.mockClear();
        stubServer();
        expect(await enablePush()).toBe(true);
        await pn.listeners.registration({ value: 'fcmToken:' + 'y'.repeat(40) });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
        const sub = posts.find((x) => x.op === 'subscribe')!;
        expect(sub.body).toMatchObject({ supabase: SB_TOKEN, platform: 'android', sub: { kind: 'fcm' } });
        expect('license' in sub.body).toBe(false);
    });

    it('⛔ APK ៖ ផុត ៤ ម៉ោង (ចាកចេញ) ពេល token FCM មកដល់ ➜ មិនប្រកាស «សូមចូលប្រព័ន្ធម្តងទៀត» · ចូលវិញ ➜ on + ចុះឈ្មោះ token ដោយគណនីថ្មី', async () => {
        // ម្ចាស់គម្រោងរាយការណ៍ (រូបថត APK 2.49.4) ៖ ក្រោយសម័យចូល ៤ ម៉ោង ហើយចូលវិញ ផ្ទាំង 🔔 (ទិន្នន័យស្រស់) នៅតែបង្ហាញ
        // «⚠️ សូមចូលប្រព័ន្ធម្តងទៀត រួចបើកការជូនដំណឹង» + ប៊ូតុង «បើក» ខណៈការជូនដំណឹងបើករួច
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true, kind: 'fcm', token: 'fcmToken:old', syncedAt: 1 }));
        stubServer();
        const stopWatch = typeof watchPushIdentity === 'function' ? watchPushIdentity() : () => {};
        try {
            firebaseState.authButtonIsLoggedIn = true;
            refreshPushStatus();
            expect(uiState.pushStatus).toBe('on');
            await ensureNativePushListeners();
            signIn(null);
            firebaseState.authButtonIsLoggedIn = false;
            await pn.listeners.registration({ value: 'fcmToken:' + 'z'.repeat(40) });
            await new Promise((r) => setTimeout(r, 0));
            expect(uiState.pushStatus).toBe('on');
            expect(posts.filter((x) => x.op === 'subscribe')).toHaveLength(0);
            signIn('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.new');
            firebaseState.authButtonIsLoggedIn = true;
            await vi.waitFor(() => expect(posts.filter((x) => x.op === 'subscribe')).toHaveLength(1));
            const sub = posts.find((x) => x.op === 'subscribe')!;
            expect(sub.body).toMatchObject({ supabase: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.new', sub: { kind: 'fcm', token: 'fcmToken:' + 'z'.repeat(40) } });
            await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
            expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEY)!).token).toBe('fcmToken:' + 'z'.repeat(40));
        } finally {
            stopWatch();
            firebaseState.authButtonIsLoggedIn = false;
        }
    });

    it('ទិសផ្ទុយ ៖ APK កំពុងបើក (អ្នកប្រើចុច) ហើយសម័យចូលបាត់មុន token មក ➜ no-account (មិនរង់ចាំស្ងាត់ · មិនជាប់ busy)', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        stubServer();
        expect(await enablePush()).toBe(true);
        expect(uiState.pushStatus).toBe('busy');
        signIn(null);
        await pn.listeners.registration({ value: 'fcmToken:' + 'w'.repeat(40) });
        await vi.waitFor(() => expect(uiState.pushStatus).toBe('no-account'));
        expect(pushRuntime.nativePendingToken).toBe('');
        expect(posts.filter((x) => x.op === 'subscribe')).toHaveLength(0);
    });

    it('⛔ ស្ថានភាពជាប់ «សូមចូលប្រព័ន្ធម្តងទៀត» ពីមុន ➜ ចូលវិញ ➜ ផ្ទៀងឡើងវិញ (on) · ទិសផ្ទុយ ៖ ចុច «បើក» ពេលមិនទាន់ចូល ➜ no-account ដដែល', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        stubServer();
        signIn(null);
        expect(await enablePush()).toBe(false);
        expect(uiState.pushStatus).toBe('no-account');
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true, kind: 'fcm', token: 'fcmToken:old', syncedAt: Date.now() }));
        const stopWatch = typeof watchPushIdentity === 'function' ? watchPushIdentity() : () => {};
        try {
            signIn();
            firebaseState.authButtonIsLoggedIn = true;
            await vi.waitFor(() => expect(uiState.pushStatus).toBe('on'));
        } finally {
            stopWatch();
            firebaseState.authButtonIsLoggedIn = false;
        }
    });

    it('កាលវិភាគដល់ពេលត្រឡប់ ៖ ផ្ញើ `supabase` + times · មិនទាន់ចូល ➜ មិនផ្ញើ', async () => {
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true }));
        stubServer();
        expect(await syncExpirySchedule(true)).toBe(true);
        const sent = posts.find((x) => x.op === 'schedule')!;
        expect(sent.body).toMatchObject({ supabase: SB_TOKEN, times: [] });
        posts.length = 0;
        signIn(null);
        expect(await syncExpirySchedule(true)).toBe(false);
        expect(posts).toHaveLength(0);
    });
});

describe('ការបើកពីការជូនដំណឹង', () => {
    it('?notify=1 ➜ បើកផ្ទាំង 🔔 ហើយលុប param តែមួយនោះ (param ផ្សេងនៅដដែល)', () => {
        vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ items: [] })));
        history.replaceState(null, '', '/app/?notify=1&keep=1#h');
        expect(consumePushOpenRequest()).toBe(true);
        expect(uiState.notifyDrawerOpen).toBe(true);
        expect(window.location.search).toBe('?keep=1');
        expect(window.location.hash).toBe('#h');
        closeSideDrawer();
        expect(consumePushOpenRequest()).toBe(false);
        expect(uiState.notifyDrawerOpen).toBe(false);
    });

    it('សារពី SW ៖ zoew-open-notify ➜ បើកផ្ទាំង · zoew-push ➜ ទាញដំណឹង · សារផ្សេង ➜ មិនធ្វើអ្វី', () => {
        const fetch = vi.fn(async () => jsonResponse({ items: [] }));
        vi.stubGlobal('fetch', fetch);
        handleServiceWorkerMessage({ type: 'nope' });
        handleServiceWorkerMessage(null);
        expect(uiState.notifyDrawerOpen).toBe(false);
        handleServiceWorkerMessage({ type: 'zoew-open-notify' });
        expect(uiState.notifyDrawerOpen).toBe(true);
        closeSideDrawer();
        uiState.notifyFeedInFlight = false;
        const before = fetch.mock.calls.length;
        handleServiceWorkerMessage({ type: 'zoew-push' });
        expect(fetch.mock.calls.length).toBeGreaterThan(before);
    });
});

describe('ផ្ទាំង 🔔 ៖ ផ្នែក «ជូនដំណឹងលើទូរស័ព្ទ»', () => {
    it('off ➜ ប៊ូតុងបើក · on ➜ ប៊ូតុងបិទ · needs-install ➜ ការណែនាំ iPhone គ្មានប៊ូតុង', () => {
        vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ items: [] })));
        uiState.pushStatus = 'off';
        mount(<><DrawerBackdrop /><NotifyDrawer /></>);
        expect(document.getElementById('notifyPushBtn')!.textContent).toContain('បើក');
        step(() => { uiState.pushStatus = 'on'; });
        expect(document.getElementById('notifyPushBtn')!.textContent).toContain('បិទ');
        expect(document.getElementById('notifyPushStatus')!.textContent).toBe(PUSH_STATUS_TEXT.on);
        step(() => { uiState.pushStatus = 'needs-install'; });
        expect(document.getElementById('notifyPushBtn')).toBeNull();
        expect(document.getElementById('notifyPushStatus')!.textContent).toContain('Add to Home Screen');
        const icon = (document.querySelector('#notifyPushSection .notify-section-title')!.textContent || '').trim().split(' ')[0];
        for (const text of Object.values(PUSH_STATUS_TEXT)) expect(text.startsWith(icon), text).toBe(false);
    });

    it.each([
        ['កុំព្យូទ័រ (Chrome)', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36', undefined, false, false],
        ['កុំព្យូទ័រ ៖ App ដំឡើងពី Chrome', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36', undefined, true, false],
        ['Chrome លើ Android (មិនទាន់ដំឡើង)', 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/140.0 Mobile Safari/537.36', undefined, false, false],
        ['ZoeW ដំឡើងលើអេក្រង់ Android', 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/140.0 Mobile Safari/537.36', undefined, true, true],
        ['ZoeW លើអេក្រង់ iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1', true, true, true]
    ] as const)('A989 ៖ បដិសេធលើ %s ➜ ប្រាប់កន្លែងបើកវិញត្រូវ', (_name, ua, standalone, installed, phone) => {
        vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ items: [] })));
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
        vi.stubGlobal('matchMedia', (q: string) => ({ matches: installed && q === '(display-mode: standalone)', media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
        const before = Object.getOwnPropertyDescriptor(navigator, 'standalone');
        Object.defineProperty(navigator, 'standalone', { configurable: true, value: standalone });
        try {
            uiState.pushStatus = 'denied';
            mount(<NotifyDrawer />);
            const text = document.getElementById('notifyPushStatus')!.textContent;
            expect(text).toBe(phone ? PUSH_STATUS_TEXT.denied : PUSH_DENIED_BROWSER_TEXT);
            expect(/ទូរស័ព្ទ/.test(text!)).toBe(phone);
        } finally {
            if (before) Object.defineProperty(navigator, 'standalone', before); else delete (navigator as any).standalone;
        }
    });

    it('off-pending ➜ ការព្រមានថា Server មិនទាន់បញ្ជាក់ការបិទ (មិនមែនសារ «បិទ») · ប៊ូតុងបើកនៅចុចបាន', () => {
        vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ items: [] })));
        uiState.pushStatus = 'off-pending';
        mount(<NotifyDrawer />);
        const status = document.getElementById('notifyPushStatus')!;
        expect(PUSH_STATUS_TEXT['off-pending']).toMatch(/Server/);
        expect(status.textContent).toBe(PUSH_STATUS_TEXT['off-pending']);
        expect(status.textContent).not.toBe(PUSH_STATUS_TEXT.off);
        expect(status.className).toContain('is-warn');
        expect(document.getElementById('notifyPushBtn')!.textContent).toContain('បើក');
    });
});

describe('Service Worker ៖ push · notificationclick', () => {
    function sw() {
        const source = fs.readFileSync(path.resolve(__dirname, '../../../../ZoeW', 'src', 'sw', 'sw.ts'), 'utf8');
        const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None } }).outputText;
        const handlers: Record<string, (e: any) => void> = {};
        const shown: any[] = [];
        const clients: any[] = [];
        const opened: string[] = [];
        let badge = 0;
        const worker: any = {
            location: new URL('https://zoew.netlify.app/sw.js'),
            registration: { scope: 'https://zoew.netlify.app/', showNotification: async (t: string, o: any) => { shown.push({ title: t, options: o }); } },
            clients: { matchAll: async () => clients, openWindow: async (u: string) => { opened.push(u); return null; } },
            navigator: { setAppBadge: async () => { badge++; } },
            addEventListener: (name: string, fn: (e: any) => void) => { handlers[name] = fn; }
        };
        const context = vm.createContext({
            __CACHE_VERSION__: 'zoew-probe-v1', __CORE_SHELL__: ['./index.html'], __OPTIONAL_SHELL__: [], __BACKEND_SHELL__: [],
            self: worker, navigator: { onLine: true }, URL, Request, Response, AbortController, fetch: () => Promise.reject(new Error('x')), setTimeout, clearTimeout, Date, Promise
        });
        vm.runInContext(js, context);
        return { handlers, shown, clients, opened, worker, badge: () => badge };
    }

    async function fire(h: any, name: string, event: any) {
        let waited: Promise<unknown> = Promise.resolve();
        h.handlers[name](Object.assign({ waitUntil: (p: Promise<unknown>) => { waited = p; } }, event));
        await waited;
    }

    it('push ➜ បង្ហាញជានិច្ច (userVisibleOnly) ជាមួយ icon · tag · URL ក្នុង origin · badge · ប្រាប់ App ដែលបើក', async () => {
        const h = sw();
        const client = { url: 'https://zoew.netlify.app/', postMessage: vi.fn(), focus: vi.fn(async () => client) };
        h.clients.push(client);
        await fire(h, 'push', { data: { json: () => ({ title: '📢 សួស្តី', body: 'ខ្លឹមសារ', tag: 'notice-n1', url: './?notify=1' }) } });
        expect(h.shown[0].title).toBe('📢 សួស្តី');
        expect(h.shown[0].options).toMatchObject({ body: 'ខ្លឹមសារ', tag: 'notice-n1', icon: './icon-192.png', renotify: true });
        expect(h.shown[0].options.data.url).toBe('https://zoew.netlify.app/?notify=1');
        expect(h.badge()).toBe(1);
        expect(client.postMessage).toHaveBeenCalledWith({ type: 'zoew-push' });
        await fire(h, 'push', { data: { json: () => { throw new Error('bad'); } } });
        expect(h.shown[1].title).toBe('ZoeW');
        await fire(h, 'push', { data: { json: () => ({ title: 'x', url: 'https://evil.com/phish' }) } });
        expect(h.shown[2].options.data.url).toBe('https://zoew.netlify.app/?notify=1');
    });

    it('notificationclick ➜ មាន App បើក ➜ focus + បើកផ្ទាំង · គ្មាន ➜ openWindow ?notify=1', async () => {
        const h = sw();
        const close = vi.fn();
        await fire(h, 'notificationclick', { notification: { close, data: { url: 'https://zoew.netlify.app/?notify=1' } } });
        expect(close).toHaveBeenCalled();
        expect(h.opened).toEqual(['https://zoew.netlify.app/?notify=1']);
        const client = { url: 'https://zoew.netlify.app/index.html', postMessage: vi.fn(), focus: vi.fn(async () => client) };
        h.clients.push(client);
        await fire(h, 'notificationclick', { notification: { close, data: {} } });
        expect(client.postMessage).toHaveBeenCalledWith({ type: 'zoew-open-notify' });
        expect(client.focus).toHaveBeenCalled();
        expect(h.opened).toHaveLength(1);
    });

    it('⛔ ចុចការជូនដំណឹង ៖ លោតទៅផ្ទាំងដែលបើកមិនបាន ឬអានបញ្ជីផ្ទាំងមិនបាន ➜ បើកផ្ទាំងថ្មី មិនស្ងាត់', async () => {
        const h = sw();
        const click = () => fire(h, 'notificationclick', { notification: { close() {}, data: {} } });
        const client = { url: 'https://zoew.netlify.app/index.html', postMessage: vi.fn(), focus: vi.fn(async () => { throw new Error('InvalidAccessError'); }) };
        h.clients.push(client);
        await click();
        expect(client.focus).toHaveBeenCalledOnce();
        expect(h.opened).toEqual(['https://zoew.netlify.app/?notify=1']);
        h.worker.clients.matchAll = async () => { throw new Error('InvalidStateError'); };
        await click();
        expect(client.focus).toHaveBeenCalledOnce();
        expect(h.opened).toEqual(['https://zoew.netlify.app/?notify=1', 'https://zoew.netlify.app/?notify=1']);
    });
});

describe('🧹 សម្អាតការជូនដំណឹង', () => {
    const FILE_ITEM = { id: '2.45.0', kind: 'update', title: 'កំណែ 2.45.0', body: '', points: [], version: '2.45.0', date: '2026-09-29' };
    function seller(title: string, at: number) {
        return sanitizeSellerNotices({ ['n' + String(at) + 'aaaaaa']: { kind: 'notice', title, at } })!;
    }

    it('លាក់ដំណឹងទាំង ២ ប្រភព · badge ០ · រក្សាទុកពេលបើក App ឡើងវិញ · ដំណឹងថ្មីនៅលេច · បញ្ជីកញ្ចប់ និងកំណែ App មិនប៉ះ', async () => {
        const w = stubWebPush('granted');
        const shown = [{ close: vi.fn() }, { close: vi.fn() }];
        Object.defineProperty(window.navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve({ pushManager: w.pushManager, getNotifications: async () => shown }) } });
        vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ items: [] })));
        uiState.notifyFeed = [FILE_ITEM];
        uiState.notifySellerFeed = seller('ដំណឹងចាស់', 1790000000000);
        uiState.notifyView = { measurable: true, emptyText: '', packages: 2, customers: 1, rows: [{ key: 'r', phone: '012', locker: '', count: 2, hoursLeft: 3, flag: '' }] };
        mount(<><AppNavbar /><DrawerBackdrop /><NotifyDrawer /></>);
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('4');
        expect(document.getElementById('notifyFeedList')!.children).toHaveLength(2);
        let cleared: Promise<number> = Promise.resolve(0);
        step(() => { cleared = clearNotifications(); });
        expect(await cleared).toBe(2);
        expect(document.getElementById('notifyFeedList')).toBeNull();
        expect(document.getElementById('notifyFeedSection')!.textContent).toContain('គ្មានសេចក្តីប្រកាស');
        expect(document.getElementById('notifyClearBtn')).toBeNull();
        expect(shown.every((n) => n.close.mock.calls.length === 1)).toBe(true);
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('2');
        expect(document.querySelector('#notifyExpiryHead .notify-group-count')!.textContent).toBe('2');
        expect(uiState.notifyView!.rows).toHaveLength(1);
        expect(document.getElementById('notifyVersionSection')!.textContent).toContain('✅');
        uiState.notifyDismissedIds = [];
        loadNotifyDismissed();
        expect(uiState.notifyDismissedIds.sort()).toEqual([FILE_ITEM.id, uiState.notifySellerFeed[0].id].sort());
        step(() => { uiState.notifySellerFeed = seller('ដំណឹងថ្មី', 1790000100000).concat(uiState.notifySellerFeed); });
        expect(document.getElementById('notifyFeedList')!.textContent).toContain('ដំណឹងថ្មី');
        expect(document.getElementById('notifyFeedList')!.textContent).not.toContain('ដំណឹងចាស់');
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('3');
    });

    it('ប៊ូតុង 🧹 ក្នុង UI ពិត ➜ សម្អាត · APK ➜ លុបការជូនដំណឹងលើរបាទូរស័ព្ទ · ពិដានបញ្ជីលាក់', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ items: [] })));
        uiState.notifySellerFeed = seller('សួស្តី', 1790000000000);
        mount(<><DrawerBackdrop /><NotifyDrawer /></>);
        const btn = document.getElementById('notifyClearBtn') as HTMLButtonElement;
        expect(btn.textContent).toContain('សម្អាត');
        step(() => { btn.click(); });
        await vi.waitFor(() => expect(pn.removeAllDeliveredNotifications).toHaveBeenCalled());
        expect(document.getElementById('notifyFeedList')).toBeNull();
        uiState.notifyDismissedIds = Array.from({ length: NOTIFY_DISMISSED_MAX }, (_, i) => 'old' + i);
        uiState.notifySellerFeed = seller('ថ្មី', 1790000200000);
        await clearNotifications();
        expect(uiState.notifyDismissedIds).toHaveLength(NOTIFY_DISMISSED_MAX);
        expect(uiState.notifyDismissedIds[NOTIFY_DISMISSED_MAX - 1]).toBe(uiState.notifySellerFeed[0].id);
        expect(JSON.parse(localStorage.getItem(NOTIFY_DISMISSED_KEY)!)).toHaveLength(NOTIFY_DISMISSED_MAX);
    });
});

describe('⛔ Push ជារបស់ហាង (សំណើម្ចាស់គម្រោង ៖ ចងទៅហាង) ៖ ប្តូរហាង ➜ ចុះឈ្មោះឡើងវិញក្រោមហាងថ្មីភ្លាម · កាលវិភាគហាងថ្មីផ្ញើភ្លាម', () => {
    // server រក្សា subscription មួយក្នុងមួយ endpoint/token ជាមួយ `keyId` តែមួយ ៖ `subscribe` ក្រោមហាងថ្មីផ្លាស់វាចេញពីហាងមុន (`bykey/<A>`) ➜ ការរំលឹកហាងមុនលែងមក។
    // មុនកែ ៖ App ចុះឈ្មោះឡើងវិញតែរៀងរាល់ `PUSH_RESYNC_MS` ➜ ក្រោយប្តូរហាង ឧបករណ៍នៅទទួលការរំលឹក ៨ ព្រឹករបស់ហាងមុនរហូតដល់ ៦ ម៉ោង ·
    // កាលវិភាគដែលហត្ថលេខាដូចគ្នា (ឧ. គ្មានកញ្ចប់ជិតផុតកំណត់) មិនផ្ញើ ➜ ហាងថ្មី (Firebase ៖ Key ដដែល) នៅសល់កាលវិភាគហាងមុន។
    // ⛔ session ផុត (៤ ម៉ោង) / ចូលហាងដដែលវិញ ➜ មិនប៉ះ (ការរំលឹក ៨ ព្រឹកត្រូវមកទោះ App មិនទាន់ចូល)។
    const SB = 'https://abcd.supabase.co';
    const FB_A = 'https://shop-a.firebaseio.com';
    const FB_B = 'https://shop-b.firebaseio.com';
    const FCM = 'fcmToken:' + 's'.repeat(40);
    function sbShop(tenant: string) {
        viewState.backendKind = 'supabase';
        setLicense(null);
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ supabaseUrl: SB, supabaseKey: 'sb_publishable_x' }));
        firebaseState.firebaseConfig = { supabaseUrl: SB, supabaseKey: 'sb_publishable_x' };
        firebaseState.fb = { tenantScope: (auth: any) => (auth && auth._account ? String(auth._account.tenant_id) : '') } as any;
        firebaseState.auth = (tenant
            ? { currentUser: { uid: 'u-' + tenant, getIdToken: async () => 'tok-' + tenant }, _account: { tenant_id: tenant } }
            : { currentUser: null, _account: null }) as any;
        if (tenant) acceptFixtureSession();
    }
    function fbShop(url: string) {
        viewState.backendKind = 'firebase';
        setLicense(LICENSE);
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: url, apiKey: 'k', projectId: 'p' }));
        firebaseState.firebaseConfig = { databaseURL: url, apiKey: 'k', projectId: 'p' };
        firebaseState.fb = {} as any;
        firebaseState.auth = { currentUser: { uid: 'u1' } } as any;
        acceptFixtureSession();
    }
    function webSubscribed() {
        const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', options: { applicationServerKey: b64urlToBytes(VAPID).buffer },
            toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'p256', auth: 'auth' } }; }, unsubscribe: vi.fn(async () => true) };
        const w = stubWebPush('granted', sub);
        w.Notification.permission = 'granted';
        pushRuntime.webKeyChecked = true;
        return w;
    }
    function saveOn(extra: any) {
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify(Object.assign({ on: true, kind: 'web', syncedAt: Date.now() - 60000, schedSig: '0:0', schedAt: Date.now() }, extra)));
    }
    function saved() {
        return JSON.parse(localStorage.getItem(PUSH_STATE_KEY) || '{}');
    }
    afterEach(() => {
        firebaseState.fb = null as any;
    });

    it('⛔ web · Supabase ៖ ចុះឈ្មោះក្រោមហាង A ➜ ចូលហាង B ➜ resyncPush() ចុះឈ្មោះដោយ token ហាង B ភ្លាម · កាលវិភាគហាង B ផ្ញើ', async () => {
        stubServer();
        webSubscribed();
        sbShop('tenant-a');
        saveOn({ shop: SB + '#tenant-a' });
        sbShop('tenant-b');
        refreshPushStatus();
        expect(await resyncPush()).toBe(true);
        const sent = posts.filter((p) => p.op === 'subscribe');
        expect(sent.length).toBe(1);
        expect(sent[0].body.supabase).toBe('tok-tenant-b');
        expect(saved().shop).toBe(SB + '#tenant-b');
        await vi.waitFor(() => expect(posts.filter((p) => p.op === 'schedule').length).toBe(1));
        expect(posts.find((p) => p.op === 'schedule')!.body.supabase).toBe('tok-tenant-b');
    });

    it('ទិសផ្ទុយ ៖ ហាងដដែល (session ផុត ហើយចូលវិញ) ➜ គ្មាន POST · មិនរង់ចាំហាងដែលមិនទាន់ស្គាល់', async () => {
        stubServer();
        webSubscribed();
        sbShop('tenant-a');
        saveOn({ shop: SB + '#tenant-a' });
        refreshPushStatus();
        expect(await resyncPush()).toBe(false);
        sbShop('');
        expect(await resyncPush()).toBe(false);
        expect(posts.length).toBe(0);
        expect(saved().shop).toBe(SB + '#tenant-a');
    });

    it('ការកំណត់ចាស់គ្មានហាង ➜ ចុះឈ្មោះម្តង ហើយកត់ហាង · លើកទី ២ គ្មាន POST', async () => {
        stubServer();
        webSubscribed();
        sbShop('tenant-a');
        saveOn({});
        refreshPushStatus();
        expect(await resyncPush()).toBe(true);
        expect(saved().shop).toBe(SB + '#tenant-a');
        const before = posts.filter((p) => p.op === 'subscribe').length;
        expect(await resyncPush()).toBe(false);
        expect(posts.filter((p) => p.op === 'subscribe').length).toBe(before);
    });

    it('⛔ ចុះឈ្មោះហាងថ្មីធ្លាក់ ➜ មិនសាករាល់ visibilitychange (រង់ចាំ PUSH_RESYNC_RETRY_MS)', async () => {
        stubServer({ subscribe: { status: 503, body: { ok: false, reason: 'supabase:unreachable' } } });
        webSubscribed();
        sbShop('tenant-a');
        saveOn({ shop: SB + '#tenant-a' });
        sbShop('tenant-b');
        refreshPushStatus();
        expect(await resyncPush()).toBe(false);
        expect(await resyncPush()).toBe(false);
        expect(posts.filter((p) => p.op === 'subscribe').length).toBe(1);
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify(Object.assign(saved(), { failedAt: Date.now() - PUSH_RESYNC_RETRY_MS - 1000 })));
        await resyncPush();
        expect(posts.filter((p) => p.op === 'subscribe').length).toBe(2);
    });

    // ⛔ ពិដាន PUSH_RESYNC_RETRY_MS ជារបស់ហាងដែលការចុះឈ្មោះធ្លាក់ ៖ មុនកែ `failedAt` របស់ហាង A បិទការចុះឈ្មោះហាង B ១៥ នាទី
    // ➜ server រក្សា `keyId` ហាង A (`subscribe` ទើបផ្លាស់វា) ➜ ការរំលឹក ៨ ព្រឹករបស់ហាង A មកឧបករណ៍ដែលកំពុងប្រើហាង B ហើយរបស់ហាង B មិនមក ·
    // resync រត់តែពេល boot · visibilitychange · ចូលប្រព័ន្ធ ➜ ឧបករណ៍នៅតុដែលបើកជានិច្ចអាចចងខុសហាងរាប់ម៉ោង។
    it('⛔ web · Supabase ៖ resync ហាង A ធ្លាក់ (failedAt) ➜ ចូលហាង B ក្នុងចន្លោះសាកឡើងវិញ ➜ ចុះឈ្មោះក្រោមហាង B ភ្លាម · កាលវិភាគហាង B ផ្ញើ', async () => {
        stubServer({ subscribe: { status: 503, body: { ok: false, reason: 'supabase:unreachable' } } });
        webSubscribed();
        sbShop('tenant-a');
        saveOn({ shop: SB + '#tenant-a', syncedAt: Date.now() - PUSH_RESYNC_MS - 1000 });
        refreshPushStatus();
        expect(await resyncPush()).toBe(false);
        expect(saved().failedAt).toBeGreaterThan(saved().syncedAt);
        stubServer();
        sbShop('tenant-b');
        refreshPushStatus();
        expect(await resyncPush()).toBe(true);
        expect(posts.filter((p) => p.op === 'subscribe').map((p) => p.body.supabase)).toEqual(['tok-tenant-a', 'tok-tenant-b']);
        expect(saved().shop).toBe(SB + '#tenant-b');
        await vi.waitFor(() => expect(posts.filter((p) => p.op === 'schedule').length).toBe(1));
        expect(posts.find((p) => p.op === 'schedule')!.body.supabase).toBe('tok-tenant-b');
    });

    it('⛔ failedAt ដែលមិនកត់ហាងរបស់ការធ្លាក់ (ការកំណត់ពីមុន) ជារបស់ហាងដែលចុះឈ្មោះ ➜ ប្តូរហាង ➜ web ចុះឈ្មោះភ្លាម', async () => {
        stubServer();
        webSubscribed();
        sbShop('tenant-a');
        saveOn({ shop: SB + '#tenant-a', failedAt: Date.now() - 30000 });
        sbShop('tenant-b');
        refreshPushStatus();
        expect(await resyncPush()).toBe(true);
        expect(posts.filter((p) => p.op === 'subscribe').map((p) => p.body.supabase)).toEqual(['tok-tenant-b']);
        expect(saved().shop).toBe(SB + '#tenant-b');
    });

    it('⛔ APK · Supabase ៖ failedAt របស់ហាង A ➜ ចូលហាង B ➜ PN.register ភ្លាម ➜ token ចុះឈ្មោះក្រោមហាង B', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        stubServer();
        sbShop('tenant-a');
        saveOn({ kind: 'fcm', token: FCM, shop: SB + '#tenant-a', failedAt: Date.now() - 30000 });
        sbShop('tenant-b');
        refreshPushStatus();
        const before = pn.register.mock.calls.length;
        expect(await resyncPush()).toBe(true);
        expect(pn.register.mock.calls.length).toBe(before + 1);
        await ensureNativePushListeners();
        await pn.listeners.registration({ value: FCM });
        await vi.waitFor(() => expect(posts.filter((p) => p.op === 'subscribe').length).toBe(1));
        expect(posts.find((p) => p.op === 'subscribe')!.body.supabase).toBe('tok-tenant-b');
        await vi.waitFor(() => expect(saved().shop).toBe(SB + '#tenant-b'));
    });

    it('⛔ APK ៖ token ចុះឈ្មោះក្រោមហាង B ធ្លាក់ ➜ ការធ្លាក់ជារបស់ហាង B ➜ resync មិន register រាល់ visibilitychange (រង់ចាំ PUSH_RESYNC_RETRY_MS)', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        stubServer({ subscribe: { status: 503, body: { ok: false, reason: 'supabase:unreachable' } } });
        sbShop('tenant-a');
        saveOn({ kind: 'fcm', token: FCM, shop: SB + '#tenant-a' });
        sbShop('tenant-b');
        refreshPushStatus();
        const before = pn.register.mock.calls.length;
        expect(await resyncPush()).toBe(true);
        await ensureNativePushListeners();
        await pn.listeners.registration({ value: FCM });
        await vi.waitFor(() => expect(saved().failedAt).toBeGreaterThan(saved().syncedAt));
        expect(saved().failedShop).toBe(SB + '#tenant-b');
        expect(await resyncPush()).toBe(false);
        expect(await resyncPush()).toBe(false);
        expect(pn.register.mock.calls.length).toBe(before + 1);
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify(Object.assign(saved(), { failedAt: Date.now() - PUSH_RESYNC_RETRY_MS - 1000 })));
        expect(await resyncPush()).toBe(true);
        expect(pn.register.mock.calls.length).toBe(before + 2);
    });

    it('⛔ ហាង B ចុះឈ្មោះធ្លាក់ ➜ ត្រឡប់ហាង A ➜ ចុះឈ្មោះក្រោមហាង A ឡើងវិញភ្លាម (សំណើហាង B អាចដល់ server ទោះចម្លើយធ្លាក់) · control ៖ ការធ្លាក់របស់ហាង A ខ្លួនឯង ➜ រង់ចាំ PUSH_RESYNC_RETRY_MS', async () => {
        stubServer({ subscribe: { status: 503, body: { ok: false, reason: 'supabase:unreachable' } } });
        webSubscribed();
        sbShop('tenant-a');
        saveOn({ shop: SB + '#tenant-a' });
        sbShop('tenant-b');
        refreshPushStatus();
        expect(await resyncPush()).toBe(false);
        stubServer();
        sbShop('tenant-a');
        refreshPushStatus();
        expect(await resyncPush()).toBe(true);
        expect(posts.filter((p) => p.op === 'subscribe').map((p) => p.body.supabase)).toEqual(['tok-tenant-b', 'tok-tenant-a']);
        expect(saved().shop).toBe(SB + '#tenant-a');
        stubServer({ subscribe: { status: 503, body: { ok: false, reason: 'supabase:unreachable' } } });
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify(Object.assign(saved(), { syncedAt: Date.now() - PUSH_RESYNC_MS - 1000 })));
        expect(await resyncPush()).toBe(false);
        expect(await resyncPush()).toBe(false);
        expect(posts.filter((p) => p.op === 'subscribe').length).toBe(3);
    });

    it('⛔ APK · Supabase ៖ ហាង A ➜ B ➜ PN.register ➜ token ចុះឈ្មោះដោយ token ហាង B · កត់ហាង B', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        stubServer();
        sbShop('tenant-a');
        saveOn({ kind: 'fcm', token: FCM, shop: SB + '#tenant-a' });
        sbShop('tenant-b');
        refreshPushStatus();
        const before = pn.register.mock.calls.length;
        expect(await resyncPush()).toBe(true);
        expect(pn.register.mock.calls.length).toBe(before + 1);
        await ensureNativePushListeners();
        await pn.listeners.registration({ value: FCM });
        await vi.waitFor(() => expect(posts.filter((p) => p.op === 'subscribe').length).toBe(1));
        expect(posts.find((p) => p.op === 'subscribe')!.body.supabase).toBe('tok-tenant-b');
        await vi.waitFor(() => expect(saved().shop).toBe(SB + '#tenant-b'));
    });

    it('⛔ Firebase ៖ Reconfig ទៅ Project ហាងផ្សេង (Activation Key ដដែល) ➜ កាលវិភាគហាងថ្មីផ្ញើភ្លាម ទោះហត្ថលេខាដូចគ្នា', async () => {
        stubServer();
        webSubscribed();
        fbShop(FB_A);
        saveOn({ shop: FB_A });
        fbShop(FB_B);
        refreshPushStatus();
        expect(await resyncPush()).toBe(true);
        expect(posts.find((p) => p.op === 'subscribe')!.body.license).toBe(LICENSE);
        await vi.waitFor(() => expect(posts.filter((p) => p.op === 'schedule').length).toBe(1));
        expect(saved().shop).toBe(FB_B);
    });
});

describe('busy ជាសោរបស់ flow ៖ identity ប្តូរកណ្តាល flow មិនទុក busy ជារៀងរហូត', () => {
    it('web ៖ សិទ្ធិឆ្លើយក្រោយ identity ប្តូរ ➜ ស្ថានភាពត្រឡប់តាមការពិត ហើយចុចម្តងទៀតបាន', async () => {
        const w = stubWebPush('granted');
        stubServer();
        let grant: (v: string) => void = () => {};
        w.Notification.requestPermission = vi.fn(() => new Promise<string>((resolve) => { grant = resolve; }));
        const first = enablePush();
        expect(uiState.pushStatus).toBe('busy');
        firebaseState.authGeneration++;
        w.Notification.permission = 'granted';
        grant('granted');
        expect(await first).toBe(false);
        expect(uiState.pushStatus).toBe('off');
        w.Notification.requestPermission = vi.fn(() => Promise.resolve('granted'));
        expect(await togglePush()).toBe(true);
        expect(uiState.pushStatus).toBe('on');
    });

    it('web ៖ បិទ ហើយ identity ប្តូរកណ្តាល ➜ មិនជាប់ busy · ស្ថានភាពតាម subscription ដែលនៅ', async () => {
        const w = stubWebPush('granted');
        stubServer();
        expect(await enablePush()).toBe(true);
        let ready: (v: any) => void = () => {};
        Object.defineProperty(window.navigator, 'serviceWorker', { configurable: true, value: { ready: new Promise((resolve) => { ready = resolve; }) } });
        const off = disablePush();
        expect(uiState.pushStatus).toBe('busy');
        firebaseState.authGeneration++;
        ready({ pushManager: w.pushManager });
        expect(await off).toBe(false);
        expect(uiState.pushStatus).toBe('on');
        expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEY)!).on).toBe(true);
    });

    it('APK ៖ identity ប្តូរខណៈ checkPermissions ➜ មិនជាប់ busy · register មិនត្រូវហៅ', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        stubServer();
        pn.register.mockClear();
        let answer: (v: any) => void = () => {};
        pn.checkPermissions.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
        const p = enablePush();
        await vi.waitFor(() => expect(pn.checkPermissions).toHaveBeenCalled());
        expect(uiState.pushStatus).toBe('busy');
        firebaseState.authGeneration++;
        answer({ receive: 'granted' });
        expect(await p).toBe(false);
        expect(uiState.pushStatus).toBe('off');
        expect(pn.register).not.toHaveBeenCalled();
        expect(pushRuntime.nativeEnabling).toBe(false);
    });

    it.each([true, false])('APK ៖ identity ប្តូរខណៈសួរ Settings របស់ទូរស័ព្ទ (បង្ហាញ = %s) ➜ ចម្លើយនោះមិនបង្កើត channel · មិន register · មិនប្រកាស «បដិសេធ» (A961)', async (shown) => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        stubServer();
        pn.register.mockClear();
        pn.createChannel.mockClear();
        pn.checkPermissions.mockResolvedValueOnce({ receive: 'granted' });
        let answer: (v: any) => void = () => {};
        phone.shown = () => new Promise((resolve) => { answer = resolve; });
        const p = enablePush();
        await vi.waitFor(() => expect(phone.asked).toHaveLength(1));
        firebaseState.authGeneration++;
        answer({ shown });
        expect(await p).toBe(false);
        expect(uiState.pushStatus).toBe('off');
        expect(pushRuntime.nativePermission).toBe('');
        expect(pn.createChannel).not.toHaveBeenCalled();
        expect(pn.register).not.toHaveBeenCalled();
    });

    it('control ៖ flow ចាស់ដែលបោះបង់ មិនដោះ busy របស់ flow ថ្មីជាង', async () => {
        const w = stubWebPush('granted');
        stubServer();
        let grantOld: (v: string) => void = () => {};
        w.Notification.requestPermission = vi.fn(() => new Promise<string>((resolve) => { grantOld = resolve; }));
        const old = enablePush();
        resetPushScheduleSession();
        expect(uiState.pushStatus).toBe('off');
        let grantNew: (v: string) => void = () => {};
        w.Notification.requestPermission = vi.fn(() => new Promise<string>((resolve) => { grantNew = resolve; }));
        const fresh = enablePush();
        expect(uiState.pushStatus).toBe('busy');
        grantOld('granted');
        expect(await old).toBe(false);
        expect(uiState.pushStatus).toBe('busy');
        w.Notification.permission = 'granted';
        grantNew('granted');
        expect(await fresh).toBe(true);
        expect(uiState.pushStatus).toBe('on');
    });
});
