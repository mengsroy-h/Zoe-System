import { setPartialBackendFixtureValue } from './helpers/backend-fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appLocalStore, appSessionStore } from '../../../../ZoeW/src/core/storage';
import { firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { logoutApp, setupAuthListener } from '../../../../ZoeW/src/features/auth';
import { armSessionExpiryCheck, forceExpireSession } from '../../../../ZoeW/src/features/session';
import { loadSupabaseFb } from '../../../../ZoeW/src/services/firebase-init';
import { createLocalLogoutIntentStore, LOCAL_LOGOUT_INTENT_PREFIX } from '../../../../ZoeW/src/core/local-logout-intent';
import { SB_ACCOUNT_BLOCKED_TEXT, SB_SESSION_ENDED_TEXT } from '../../../../ZoeW/src/services/supabase-sdk';
import { showLiveToast } from '../../../../ZoeW/src/ui/toast';
import { SESSION_EXPIRED_TOAST } from '../../../../ZoeW/src/core/text';

/**
 * A959 ៖ វគ្គដែលបញ្ចប់ដោយបុគ្គលិកមិនបានចុច (ផ្ទាំង browser ផ្សេងចាកចេញ · Server លែងទទួលគណនី) ត្រូវប្រាប់មូលហេតុម្ដង លើ backend ទាំងពីរ។
 * ហាង Firebase បើកផ្ទាំងចូលប្រព័ន្ធដោយស្ងាត់ · ហាង Supabase ដែលផុតកំណត់ប្រាប់ ២ សារដែលផ្ទុយគ្នា («ទាក់ទងអ្នកលក់» និង «សូមចូលប្រព័ន្ធម្ដងទៀត»)។
 */
const app = vi.hoisted(() => ({ env: null as any }));
vi.mock('../../../../ZoeW/src/services/supabase-backend', () => ({ createZoeSupabaseSdk: (env: any) => { app.env = env; return { __supabase: true }; } }));
vi.mock('../../../../ZoeW/src/features/license', async (original) => ({ ...await original<any>(), proceedAfterLogin: vi.fn(async () => false) }));

const config = { databaseURL: 'https://end-reason.firebaseio.com' };
const scope = 'fb:' + config.databaseURL;
const ENDED = '⚠️ ' + SB_SESSION_ENDED_TEXT;
let uid = '', scenario = 0, publish: (user: any) => void;
const said = () => uiState.toasts.map((toast: any) => toast.msg);
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const ownSession = () => { const values = new Map<string, string>(); return { get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } }; };
const intentKey = () => LOCAL_LOGOUT_INTENT_PREFIX + JSON.stringify(scope) + ':' + JSON.stringify(uid);
function otherTabSignsOut() {
    expect(createLocalLogoutIntentStore(appLocalStore, ownSession()).note(scope, uid)).toBe(true);
    window.dispatchEvent(new StorageEvent('storage', { key: intentKey(), oldValue: null, newValue: appLocalStore.getItem(intentKey()), storageArea: appLocalStore }));
}
const event = (user: any) => { setPartialBackendFixtureValue(firebaseState.auth, 'currentUser', user); publish(user); };
async function signedIn() {
    const user = { uid };
    event(user);
    await settle();
    expect(firebaseState.sessionExpiryCheck).toBe('live');
    uiState.toasts = [];
    return user;
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    uid = 'end-reason-' + (++scenario);
    appLocalStore.clear(); appSessionStore.clear(); resetServerClock();
    registerModalMeta('loginModal', { noDismiss: true });
    Object.assign(uiState, { modalDisplay: {}, modalStack: [], isModalOpen: false, toasts: [] });
    viewState.backendKind = 'firebase';
    Object.assign(firebaseState, { firebaseConfig: config, db: {}, auth: { currentUser: null }, sessionExpiryCheck: 'live', authLoginOperation: null, isInitializingFirebase: false,
        firebaseSdkUnavailable: false, isDatabaseConnected: true, isDatabaseInitialized: true, dbListenersFailed: false });
    setPartialBackendFixtureValue(firebaseState, 'fb', { onAuthStateChanged: (_auth: any, listener: any) => { publish = listener; return () => {}; },
        getIdTokenResult: async () => ({ authTime: new Date().toISOString() }), signOut: async () => { event(null); } });
    acceptServerClockOffset(0, Object.freeze({ source: 'nonce', generation: 1, monotonicMs: performance.now(), wallMs: Date.now(), epochMs: Date.now(), uncertaintyMs: 0 }) as any, true);
    setupAuthListener();
});
afterEach(() => { firebaseState.authUnsubscribe?.(); firebaseState.authUnsubscribe = null; unregisterModalMeta('loginModal'); vi.clearAllTimers(); vi.useRealTimers(); });

describe('A959 ៖ វគ្គដែលបញ្ចប់ដោយបុគ្គលិកមិនបានចុច ➜ ប្រាប់មូលហេតុម្ដង', () => {
    it('Server លែងទទួលគណនី (SDK ចាកចេញខ្លួនឯង) ➜ ប្រាប់ថាវគ្គបានបញ្ចប់', async () => {
        await signedIn();
        event(null);
        expect(uiState.modalStack).toEqual(['loginModal']);
        expect(said()).toEqual([ENDED]);
    });

    it('ផ្ទាំងផ្សេងចាកចេញ ➜ ប្រាប់ភ្លាម ហើយការជូនដំណឹងរបស់ SDK ដែលមកក្រោយមិនប្រាប់ម្ដងទៀត', async () => {
        await signedIn();
        otherTabSignsOut();
        expect(uiState.modalStack).toEqual(['loginModal']);
        expect(said()).toEqual([ENDED]);
        event(null);
        expect(said()).toEqual([ENDED]);
    });

    it.each([['គណនីផ្សេង', '-again'], ['គណនីដដែល', '']])('ការចូលថ្មី (%s) រួចបញ្ចប់ម្ដងទៀត ➜ ប្រាប់ម្ដងទៀត', async (_label, suffix) => {
        await signedIn();
        event(null);
        uid += suffix;
        await signedIn();
        event(null);
        expect(said()).toEqual([ENDED]);
    });

    it('App ភ្ជាប់ហាងដដែលម្ដងទៀត (auth ថ្មី គណនីដដែល) ➜ វគ្គថ្មីនោះបញ្ចប់ ក៏ប្រាប់', async () => {
        await signedIn();
        firebaseState.authUnsubscribe?.();
        setPartialBackendFixtureValue(firebaseState, 'auth', { currentUser: null });
        setupAuthListener();
        await signedIn();
        event(null);
        expect(said()).toEqual([ENDED]);
    });

    it('សារចូលប្រព័ន្ធដែលកំពុងរត់ ក្លាយជាមូលហេតុ មិនបន្ថែមសារទី ២', async () => {
        const user = { uid };
        event(user);
        await settle();
        uiState.toasts = [];
        firebaseState.isDatabaseConnected = false;
        showLiveToast('signin');
        expect(said()).toEqual(['🔄 កំពុងតភ្ជាប់ទៅ Server...']);
        event(null);
        expect(said()).toEqual([ENDED]);
        expect(uiState.toasts[0]).toMatchObject({ kind: 'warn', live: null });
    });
});

describe('A959 ៖ ការបញ្ចប់ដែលមានសារផ្ទាល់ខ្លួន ឬគ្មានវគ្គ ➜ មិនបន្ថែមសារនេះ', () => {
    it('បុគ្គលិកចុចចាកចេញខ្លួនឯង', async () => {
        await signedIn();
        await logoutApp();
        expect(said()).toEqual(['✅ បានចាកចេញពីប្រព័ន្ធ!']);
    });

    it('ផុត ៤ ម៉ោង', async () => {
        await signedIn();
        forceExpireSession();
        await settle();
        expect(said()).toEqual([SESSION_EXPIRED_TOAST]);
    });

    it('App បើកដំបូងដោយគ្មានគណនី', () => {
        event(null);
        expect(uiState.modalStack).toEqual(['loginModal']);
        expect(said()).toEqual([]);
    });

    it('ប្តូរ Config ទៅហាងផ្សេង ➜ ហាងថ្មីមិនទាន់មានគណនី មិនមែនវគ្គបញ្ចប់', async () => {
        await signedIn();
        Object.assign(firebaseState, { firebaseConfig: { databaseURL: 'https://other-shop.firebaseio.com' }, auth: { currentUser: null } });
        setupAuthListener();
        event(null);
        expect(uiState.modalStack).toEqual(['loginModal']);
        expect(said()).toEqual([]);
    });

    it('ផ្ទាំងដែលនៅផ្ទាំងចូលប្រព័ន្ធស្រាប់ ➜ ផ្ទាំងផ្សេងចូលហើយចាកចេញម្ដងទៀត មិនរំខាន', async () => {
        const user = await signedIn();
        otherTabSignsOut();
        event(null);
        uiState.toasts = [];
        event({ ...user });
        otherTabSignsOut();
        event(null);
        expect(said()).toEqual([]);
    });

    it('វគ្គចាស់ដែលផ្ទាំងនេះមិនទទួល (បានចាកចេញរួចហើយ) ទោះ SDK បាត់គណនីនៅពេលក្រោយ', () => {
        createLocalLogoutIntentStore(appLocalStore, ownSession()).note(scope, uid);
        event({ uid });
        expect(uiState.modalStack).toEqual(['loginModal']);
        event(null);
        expect(said()).toEqual([]);
    });
});

describe('A959 ៖ ហាង Supabase ប្រាប់មូលហេតុតែមួយ', () => {
    it.each(['expired', 'revoked', 'none'] as const)('គណនីត្រូវទប់ (%s) ➜ មានតែសារឱ្យទាក់ទងអ្នកលក់ មិនប្រាប់ឱ្យចូលម្ដងទៀត', async (reason) => {
        await loadSupabaseFb();
        await signedIn();
        app.env.onAccountBlocked(SB_ACCOUNT_BLOCKED_TEXT[reason]);
        event(null);
        expect(said()).toEqual(['⚠️ ' + SB_ACCOUNT_BLOCKED_TEXT[reason]]);
    });

    it('គណនីត្រូវទប់ពេល App កំពុងបើក (សារចូលប្រព័ន្ធកំពុងរត់) ➜ សារនោះក្លាយជាមូលហេតុ', async () => {
        await loadSupabaseFb();
        const user = { uid };
        event(user);
        await settle();
        uiState.toasts = [];
        firebaseState.isDatabaseConnected = false;
        showLiveToast('signin');
        app.env.onAccountBlocked(SB_ACCOUNT_BLOCKED_TEXT.expired);
        event(null);
        expect(said()).toEqual(['⚠️ ' + SB_ACCOUNT_BLOCKED_TEXT.expired]);
        expect(uiState.toasts[0]).toMatchObject({ kind: 'warn', live: null });
    });

    it('App ផ្ទៀងវគ្គដដែលម្ដងទៀតមុនការជូនដំណឹងរបស់ SDK ➜ មូលហេតុដែលប្រាប់រួចនៅតែមួយ', async () => {
        await loadSupabaseFb();
        const user = await signedIn();
        app.env.onAccountBlocked(SB_ACCOUNT_BLOCKED_TEXT.expired);
        armSessionExpiryCheck(user as any, firebaseState.authGeneration);
        event(null);
        expect(said()).toEqual(['⚠️ ' + SB_ACCOUNT_BLOCKED_TEXT.expired]);
    });

    it('Server ដកវគ្គ ➜ សារពី App និងពី adapter បង្ហាញតែម្ដង', async () => {
        await loadSupabaseFb();
        await signedIn();
        event(null);
        app.env.onSessionEnded(SB_SESSION_ENDED_TEXT);
        expect(said()).toEqual([ENDED]);
    });
});
