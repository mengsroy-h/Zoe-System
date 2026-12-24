// ⛔ `exchangeRateSaveInFlight` រស់រានឆ្លង logout ដោយចេតនា (state-hygiene ៖ «settles in finally or its late handlers») ៖ ការសរសេរដែលព្យួរ
//    (offline ➜ RTDB ដាក់ក្នុងជួរ) ចុះពេលបណ្តាញមកវិញ ហើយ late handler ដោះសោ។ តែការប្តូរ Config/backend (`initFirebase()` ➜ `deleteApp()`)
//    សម្លាប់ជួរនោះ ៖ វាស់លើ Firebase SDK ពិត (emulator) ➜ `set()` ដែលរង់ចាំ **មិន settle ទាល់តែសោះ** ក្រោយ `deleteApp()` ➜ late handler មិនដែលរត់
//    ➜ សោជាប់ `true` ➜ ប៊ូតុង «រក្សាទុកអត្រាប្រាក់» return 'pending' ស្ងាត់រហូតដល់ reload។ teardown ត្រូវដោះសោនេះ (ការសរសេរចាស់ស្លាប់ ➜ គ្មានការប្រណាំង)។
//    ទិសផ្ទុយ ៖ គ្មាន teardown ➜ សោនៅ (ការសរសេរចាស់នៅរស់ ➜ ការចុចលើកទី ២ នៅ 'pending')។
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { captureAuthDatabaseGuard, saveExchangeRate } from '../../../../ZoeW/src/features/exchange-rate';
import { initFirebase } from '../../../../ZoeW/src/services/firebase-init';
import { DB_OP_TIMEOUT_MS } from '../../../../ZoeW/src/services/network';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';

vi.mock('../../../../ZoeW/src/services/supabase-backend', () => ({ createZoeSupabaseSdk: () => null }));

const rateField = document.createElement('input');
rateField.value = '4100';
refTo('exchangeRateInput')(rateField);

function fakeSdk(name: string, setImpl: () => Promise<void>) {
    let apps: any[] = [{ name }];
    const sets: any[] = [];
    const box = { setImpl };
    const sdk: any = {
        getApps: () => apps,
        deleteApp: async () => { apps = []; },
        initializeApp: (options: any) => { const a = { name, options }; apps.push(a); return a; },
        getAuth: (app: any) => ({ app, currentUser: { uid: 'rate-user' }, owner: name }),
        getDatabase: (app: any) => ({ app, name }),
        goOnline() {},
        off() {},
        ref: (db: any, path = '') => ({ owner: name, db, path, toString: () => String(db.app?.options?.databaseURL || 'https://old.firebaseio.com') + '/' + path }),
        onValue: () => () => {},
        onAuthStateChanged: () => () => {},
        set: (ref: any, value: any) => { sets.push({ ref, value }); return box.setImpl(); },
        update: (ref: any, value: any) => { sets.push({ ref, value }); return box.setImpl(); }
    };
    return { sdk, sets, box };
}

beforeEach(() => {
    vi.useFakeTimers();
    firebaseState.authGeneration++;
    firebaseState.isInitializingFirebase = false;
    firebaseState.sessionExpiryCheck = 'live';
    dataState.exchangeRateSaveInFlight = false;
});
afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    delete (window as any).firebaseSDK;
    appLocalStore.clear();
    dataState.exchangeRateSaveInFlight = false;
});

async function stallFirstSave(old: ReturnType<typeof fakeSdk>) {
    const app = { name: 'old', options: configureFixtureBackend('exchange-rate-old') };
    firebaseState.fb = old.sdk;
    firebaseState.auth = old.sdk.getAuth(app);
    firebaseState.db = old.sdk.getDatabase(app);
    firebaseState.dbRefExchangeRate = old.sdk.ref(firebaseState.db, 'zoew_exchange_rate');
    acceptFixtureSession();
    const first = saveExchangeRate();
    await vi.advanceTimersByTimeAsync(DB_OP_TIMEOUT_MS + 50);
    expect(await first).toBe('pending');
    expect(dataState.exchangeRateSaveInFlight).toBe(true);
}

describe('exchange-rate mutex ↔ backend teardown', () => {
    it('⛔ a stalled rate save, then Config change (deleteApp) ➜ the next save is sent through the new app (not a silent pending)', async () => {
        const old = fakeSdk('fb-old', () => new Promise<void>(() => {}));
        await stallFirstSave(old);
        old.box.setImpl = () => Promise.resolve();
        (window as any).firebaseSDK = old.sdk;
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ apiKey: 'test', databaseURL: 'https://next.firebaseio.com' }));
        const generationBefore = firebaseState.authGeneration;
        expect(await initFirebase()).toBe(true);
        expect(firebaseState.authGeneration).toBeGreaterThan(generationBefore);
        acceptFixtureSession();
        firebaseState.dbRefExchangeRate = firebaseState.fb.ref(firebaseState.db, 'zoew_exchange_rate');
        const second = saveExchangeRate();
        await vi.advanceTimersByTimeAsync(10);
        expect(await second).toBe('done');
        expect(old.sets.length).toBe(2);
        expect(dataState.exchangeRateSaveInFlight).toBe(false);
    });

    it('reverse ៖ no teardown ➜ the stalled write is still alive ➜ a second save stays pending (no overlapping rate writes)', async () => {
        const old = fakeSdk('fb-old', () => new Promise<void>(() => {}));
        await stallFirstSave(old);
        expect(await saveExchangeRate()).toBe('pending');
        expect(old.sets.length).toBe(1);
    });
});

it('គ្មានអ្នកចូលប្រព័ន្ធ ➜ ការងារដែលមិនត្រូវការគណនីនៅតែបន្ត · ប្តូរ database ឬ session ➜ ឈប់', () => {
    const app = { name: 'signed-out', options: configureFixtureBackend('exchange-rate-signed-out') };
    Object.assign(firebaseState, { auth: { app, currentUser: null }, db: { app } });
    const current = captureAuthDatabaseGuard();
    expect(current()).toBe(true);
    const db = firebaseState.db;
    firebaseState.db = { app } as any;
    expect(current()).toBe(false);
    firebaseState.db = db;
    expect(current()).toBe(true);
    firebaseState.authGeneration++;
    expect(current()).toBe(false);
});
