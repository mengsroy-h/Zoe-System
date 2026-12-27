import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { acceptServerClockOffset } from '../../../../ZoeW/src/core/clock';
import { unprovenWriteOwner } from '../../../../ZoeW/src/domain/unproven-write';
import { initFirebase, loadSupabaseFb } from '../../../../ZoeW/src/services/firebase-init';
import { createLocalWriteJournal } from '../../../../ZoeW/src/services/write-journal';
import { acceptFixtureSession } from './helpers/accepted-session';
import { HOST, UID, journaled, realWrites, until, type RealWrite } from './helpers/unproven-writes';

/**
 * A965 ៖ អត្រាប្រាក់ប៉ះលុយគ្រប់កញ្ចប់ (Sign · កាតស្ថិតិ · របាយការណ៍) ហើយគ្មាន journal ផ្សេងចាំវាទេ ➜ ការកែដែលបាត់ពេលទូរស័ព្ទរលត់
 * ត្រូវប្រាប់មនុស្ស។ តេស្តរត់ពីការបើក App ពិត (`initFirebase()`) ដល់សារលើអេក្រង់ ទើបខ្សែណាដាច់ក៏ឃើញ។
 */
const app = vi.hoisted(() => ({ env: null as any }));
vi.mock('../../../../ZoeW/src/services/supabase-backend', () => ({ createZoeSupabaseSdk: (env: any) => { app.env = env; return { __supabase: true }; } }));

let rate: RealWrite;
beforeAll(async () => { rate = (await realWrites()).rate; });
beforeEach(() => { localStorage.clear(); uiState.toasts = []; firebaseState.isInitializingFirebase = false; });
afterEach(() => { firebaseState.authGeneration++; delete (window as any).firebaseSDK; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const said = () => uiState.toasts.map((toast: any) => toast.msg).filter((text: string) => text.includes('អត្រាប្រាក់'));
const lost = (saved: string) => '⚠️ អត្រាប្រាក់ 1$ = 4,200 ៛ ដែលបានកែលើកមុន មិនបានរក្សាទុកទេ — អត្រាបច្ចុប្បន្ន 1$ = ' + saved + ' ៛។ សូមកែម្ដងទៀតបើនៅត្រូវការ។';

/** ទូរស័ព្ទបើកវិញក្រោយសម្រាក ៣ ថ្ងៃ ៖ SDK ក្លែង តែខ្សែ initFirebase ➜ ផ្ទៀងផ្ទាត់ ➜ សារ ជាកូដពិត */
async function openedAgain(saved: () => unknown) {
    const rows = await journaled('firebase', rate);
    localStorage.clear();
    for (const row of rows) createLocalWriteJournal().put({ ...row, queuedAt: Date.now() - 3 * 86400000 });
    const config = { apiKey: 'fixture', databaseURL: HOST }, apps: any[] = [], sent: any[] = [];
    const read = (path: string) => path === rate.path ? saved() : null;
    localStorage.setItem('zoew_firebase_config', JSON.stringify(config));
    vi.stubGlobal('fetch', async (url: any) => Response.json(read(decodeURIComponent(new URL(String(url)).pathname).slice(1).replace(/\.json$/, '')) ?? null));
    (window as any).firebaseSDK = {
        getApps: () => apps, deleteApp: async () => {}, initializeApp: (options: any) => { apps.push({ options }); return apps[0]; },
        getAuth: (owner: any) => ({ app: owner, currentUser: { uid: UID, getIdToken: async () => 'fixture' } }), getDatabase: (owner: any) => ({ app: owner }),
        goOnline() {}, off() {}, onValue: () => () => {}, onAuthStateChanged: () => () => {},
        ref: (db: any, path = '') => ({ db, path, toString: () => HOST + '/' + path }),
        get: async (at: any) => { const value = read(at.path); if (value instanceof Error) throw value; return { val: () => value ?? null }; },
        set: async (at: any, value: any) => { sent.push([at.path, value]); }, update: async (at: any, value: any) => { sent.push([at.path, value]); }
    };
    expect(await initFirebase()).toBe(true);
    acceptFixtureSession();
    Object.assign(firebaseState, { serverClockTrusted: true, serverTimeOffsetMs: 0 });
    acceptServerClockOffset(0, null, false);
    await firebaseState.fb!.retryWriteRecovery!(firebaseState.db!);
    await until(() => !(firebaseState.fb as any).recoveryState(firebaseState.db).recovering);
    for (let i = 0; i < 20; i++) await new Promise(resolve => setTimeout(resolve, 0));
    return { sent, left: Object.keys(localStorage).filter(key => key.startsWith('zoew_connection_writes_v1:')) };
}

describe('A965 ៖ អត្រាប្រាក់ដែលមិនបានរក្សាទុក', () => {
    it('Firebase ៖ ទូរស័ព្ទរលត់កណ្ដាលការរក្សាទុក ➜ បើកវិញ ឧបករណ៍ធ្វើការបាន ហើយសារប្រាប់អត្រាចាស់ និងអត្រាពិត', async () => {
        const { sent, left } = await openedAgain(() => 4100);
        expect(said()).toEqual([lost('4,100')]);
        expect([sent, left, (firebaseState.fb as any).recoveryState(firebaseState.db).blocked]).toEqual([[], [], 0]);
    });

    it('Firebase ៖ អត្រានោះបានចុះលើ Server រួច ➜ ស្ងាត់', async () => {
        const { left } = await openedAgain(() => 4200);
        expect([said(), left]).toEqual([[], []]);
    });

    describe('Supabase ៖ adapter រាយការណ៍តាម env ពិតរបស់ App', () => {
        let answer: () => Promise<any>;
        const report = async (row: any) => { app.env.onWriteRecovery({ blocked: 0, retired: [row] }); for (let i = 0; i < 20; i++) await Promise.resolve(); };
        const ops = [{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: 4200 }];
        beforeEach(async () => {
            await loadSupabaseFb();
            answer = async () => ({ val: () => 4100 });
            const auth: any = { currentUser: { uid: UID } };
            localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: HOST }));
            Object.assign(firebaseState, { auth, db: { fixture: true }, firebaseConfig: { databaseURL: HOST }, dbRefExchangeRate: { path: rate.path }, fb: { get: (ref: any) => ref.path === rate.path ? answer() : Promise.reject(new Error('wrong place')) } });
            acceptFixtureSession();
            dataState.exchangeRateRiel = 4150;
        });

        it('App ផ្ដល់ការចាត់ថ្នាក់ពិតឲ្យ adapter ហើយជួរអត្រាដែលដកចេញ ➜ សារ', async () => {
            expect(app.env.unprovenWrite).toBe(unprovenWriteOwner);
            await report({ owner: app.env.unprovenWrite(ops), ops });
            expect(said()).toEqual([lost('4,100')]);
        });

        it('Server គ្មានអត្រា ➜ 4100 លំនាំដើម · អានមិនបាន ➜ អត្រាដែលអេក្រង់បង្ហាញ', async () => {
            answer = async () => ({ val: () => null });
            await report({ owner: 'rate', ops });
            answer = async () => { throw new Error('network'); };
            await report({ owner: 'rate', ops });
            expect(said()).toEqual([lost('4,100'), lost('4,150')]);
        });

        it('ជួររបស់ការងារផ្សេង · របាយការណ៍គ្មានជួរ ➜ គ្មានសារអត្រា', async () => {
            for (const owner of ['cleanup', 'purge', 'scan', 'price', 'restore', 'clear', 'collected', 'evidence', 'sweep']) await report({ owner, ops });
            app.env.onWriteRecovery({ blocked: 1 });
            app.env.onWriteRecovery();
            expect(said()).toEqual([]);
        });

        it('វគ្គប្ដូរខណៈកំពុងអានអត្រា ➜ មិនបង្ហាញសារឲ្យអ្នកផ្សេង', async () => {
            answer = async () => { firebaseState.authGeneration++; return { val: () => 4100 }; };
            await report({ owner: 'rate', ops });
            expect(said()).toEqual([]);
        });
    });
});
