import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { appLocalStore, appSessionStore } from '../../../../ZoeW/src/core/storage';
import { FIREBASE_SDK_RELOAD_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { FIREBASE_SDK_RELOAD_MAX } from '../../../../ZoeW/src/services/firebase-sdk';
import { initFirebase } from '../../../../ZoeW/src/services/firebase-init';

const sb = vi.hoisted(() => ({ sdk: null as any }));
vi.mock('../../../../ZoeW/src/services/supabase-backend', () => ({ createZoeSupabaseSdk: () => sb.sdk }));

const REF_FIELDS = ['dbRefDailyRevenue', 'dbRefMonthlyRevenue', 'dbRefDailyPickup', 'dbRefDailyCollected', 'dbRefHistory', 'dbRefDeleted', 'dbRefExchangeRate', 'dbRefConnected', 'dbRefServerTimeOffset'] as const;

function fakeSdk(name: string, supabase: boolean) {
    let apps: any[] = [];
    const off: any[] = [];
    const sdk: any = {
        getApps: () => apps,
        deleteApp: async () => { apps = []; },
        initializeApp: () => { const a = { name }; apps.push(a); return a; },
        getAuth: () => ({ currentUser: null, owner: name }),
        getDatabase: () => ({ name }),
        goOnline() {},
        off: (ref: any) => { off.push(ref); },
        ref: (db: any, path: string) => ({ owner: name, db, path }),
        onValue: () => () => {},
        onAuthStateChanged: () => () => {}
    };
    if (supabase) sdk.__supabase = true;
    return { sdk, off, seedApp: () => { apps = [{ name }]; } };
}

function installOld(old: ReturnType<typeof fakeSdk>) {
    old.seedApp();
    firebaseState.fb = old.sdk;
    firebaseState.db = { name: 'old' } as any;
    for (const field of REF_FIELDS) (firebaseState as any)[field] = { owner: 'old', path: field };
}
const oldRefs = (list: any[]) => list.filter((r) => r && r.owner === 'old').map((r) => r.path).sort();

beforeEach(() => {
    vi.useFakeTimers();
    firebaseState.authGeneration++;
    firebaseState.isInitializingFirebase = false;
});
afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    delete (window as any).firebaseSDK;
    appLocalStore.clear();
});

describe('backend switch (NETWORK-2) ៖ the old listeners are detached through the SDK that attached them', () => {
    it('1. Firebase ➜ Supabase ៖ every old ref is detached by the old Firebase SDK · the new SDK never receives an old ref', async () => {
        const old = fakeSdk('fb-old', false);
        installOld(old);
        const next = fakeSdk('sb-new', true);
        sb.sdk = next.sdk;
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co', supabaseKey: 'sb_publishable_test' }));
        expect(await initFirebase()).toBe(true);
        expect(firebaseState.fb.initializeApp).toBe(next.sdk.initializeApp);
        expect(firebaseState.fb.__connectionOwned).toBe(true);
        expect(oldRefs(old.off)).toEqual([...REF_FIELDS].sort());
        expect(oldRefs(next.off)).toEqual([]);
    });

    it('2. Supabase ➜ Firebase ៖ every old ref is detached by the old Supabase SDK · the new SDK never receives an old ref', async () => {
        const old = fakeSdk('sb-old', true);
        installOld(old);
        const next = fakeSdk('fb-new', false);
        (window as any).firebaseSDK = next.sdk;
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ apiKey: 'test', databaseURL: 'https://next.firebaseio.com' }));
        expect(await initFirebase()).toBe(true);
        expect(oldRefs(old.off)).toEqual([...REF_FIELDS].sort());
        expect(oldRefs(next.off)).toEqual([]);
    });

    it('3. reverse ៖ Firebase project ➜ Firebase project (one SDK) ៖ the old refs are still detached', async () => {
        const one = fakeSdk('fb', false);
        installOld(one);
        (window as any).firebaseSDK = one.sdk;
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ apiKey: 'test', databaseURL: 'https://next.firebaseio.com' }));
        expect(await initFirebase()).toBe(true);
        expect(oldRefs(one.off)).toEqual([...REF_FIELDS].sort());
    });
});

describe('a backend that opened', () => {
    it.each([['Firebase', 'https://next.firebaseio.com'], ['Supabase', '']])('%s ៖ the whole retry budget comes back (no late retry, no reload count of the earlier failures) · the database host is warmed up', async (kind, host) => {
        const next = fakeSdk('next', kind === 'Supabase');
        installOld(fakeSdk('old', false));
        sb.sdk = next.sdk;
        (window as any).firebaseSDK = next.sdk;
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify(host ? { apiKey: 'test', databaseURL: host + '/' }
            : { supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co', supabaseKey: 'sb_publishable_test' }));
        const late = vi.fn();
        document.head.querySelectorAll('link[rel="preconnect"]').forEach((link) => link.remove());
        appSessionStore.setItem(FIREBASE_SDK_RELOAD_KEY, String(FIREBASE_SDK_RELOAD_MAX));
        Object.assign(firebaseState, { firebaseSdkRetryTimer: setTimeout(late, 5000), firebaseSdkRetryAttempt: 4,
            lastFirebaseSdkAttemptAt: Date.now(), lastFirebaseSdkReloadAt: Date.now() });
        expect(await initFirebase()).toBe(true);
        expect({ timer: firebaseState.firebaseSdkRetryTimer, attempt: firebaseState.firebaseSdkRetryAttempt, tried: firebaseState.lastFirebaseSdkAttemptAt,
            reloaded: firebaseState.lastFirebaseSdkReloadAt, stored: appSessionStore.getItem(FIREBASE_SDK_RELOAD_KEY) })
            .toEqual({ timer: null, attempt: 0, tried: 0, reloaded: 0, stored: null });
        await vi.advanceTimersByTimeAsync(5000);
        expect(late).not.toHaveBeenCalled();
        expect(Array.from(document.head.querySelectorAll('link[rel="preconnect"]'), (link: any) => link.getAttribute('href'))).toEqual(host ? [host] : []);
    });
});

describe('N4 ៖ the server clock of the old backend never vouches for the new one', () => {
    it('a backend switch resets clock trust and offset · a pre-handshake 0 from the new backend is not taken as server time', async () => {
        const one = fakeSdk('fb', false);
        installOld(one);
        firebaseState.serverClockTrusted = true;
        firebaseState.serverTimeOffsetMs = 5000;
        const offsetCallbacks: any[] = [];
        one.sdk.onValue = (ref: any, cb: any) => { if (ref && ref.path === '.info/serverTimeOffset') offsetCallbacks.push(cb); return () => {}; };
        (window as any).firebaseSDK = one.sdk;
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ apiKey: 'test', databaseURL: 'https://next.firebaseio.com' }));
        expect(await initFirebase()).toBe(true);
        expect({ trusted: firebaseState.serverClockTrusted, offset: firebaseState.serverTimeOffsetMs }).toEqual({ trusted: false, offset: 0 });
        firebaseState.serverTimeOffsetMs = 1234;
        offsetCallbacks.forEach((cb) => cb({ val: () => 0 }));
        expect({ trusted: firebaseState.serverClockTrusted, offset: firebaseState.serverTimeOffsetMs }, 'a local 0 before the handshake is not server time').toEqual({ trusted: false, offset: 1234 });
    });
});
