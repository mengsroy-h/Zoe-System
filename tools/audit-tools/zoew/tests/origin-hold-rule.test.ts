import { acceptFixtureSession } from './helpers/accepted-session';
import { cleanupServerRead } from './helpers/cleanup-server-read';
/**
 * ⛔ ច្បាប់ទុកកញ្ចប់តាមប្រភព (A746 · សំណើម្ចាស់ហាង) ៖ 🇨🇳 ចិន ទុក ១០ ថ្ងៃ · 🇻🇳 វៀតណាម ៧ ថ្ងៃ · 📍 ក្នុងស្រុក/ឃ្លាំងផ្សេង មិនដក ·
 *    មិនស្គាល់ប្រភព ៖ សួរ ZTO សិន (ពេល Lookup ជា ZTO) បើនៅតែមិនដឹង ដកនៅ ៧ ថ្ងៃ។ ការដកស្វ័យប្រវត្តិ (abandon) ការរំលឹក 🔔 និង push
 *    ត្រូវរាប់ពេលទុកតាមប្រភពរបស់ Barcode នីមួយៗ មិនមែន ៧ ថ្ងៃសម្រាប់គ្រប់កញ្ចប់ទេ។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import * as cleanup from '../../../../ZoeW/src/domain/cleanup';
import { cleanupInFlight, cleanupJournalLive, runScheduledCleanup } from '../../../../ZoeW/src/domain/cleanup';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { ABANDON_AGE_MS } from '../../../../ZoeW/src/domain/time-limits';
import { ztoState } from '../../../../ZoeW/src/core/state';
import { expiryScheduleTimes, nearExpiryView, NOTIFY_SCHEDULE_HORIZON_MS } from '../../../../ZoeW/src/features/notifications';
import { PUSH_SCHEDULE_HORIZON_MS } from '../../../../ZoeW/netlify/lib/push-core.mjs';
import { CHINA_HOLD_MS, ORIGIN_COUNTRIES, originHoldMs } from '../../../../ZoeW/src/domain/origin-hold';
import { saveBarcodeOrigins } from '../../../../ZoeW/src/features/barcode-origin';
import { ORIGIN_KNOWN_MAX, originProbeHolds } from '../../../../ZoeW/src/features/origin-probe';
import { clearZtoPickupStatusStore, setZtoPickupVerdict } from '../../../../ZoeW/src/features/zto-status';
import { getZtoTrashMode } from '../../../../ZoeW/src/services/lookup-mode';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const DAY = '2026-09-20';
const MONTH = '2026-09';
const FIREBASE_HOST = 'https://shop.firebaseio.com';

type TxHook = (info: { path: string; prior: any; proposed: any; apply: () => void }) => any;
const lab = { store: {} as Record<string, any>, tx: [] as { path: string; prior: any; proposed: any }[], updates: [] as string[], hook: null as TxHook | null, refScheme: 'firebase' as 'firebase' | 'supabase', hangTrash: false };

function clone<T>(value: T): T {
    return value === undefined ? value : JSON.parse(JSON.stringify(value));
}
function split(path: string) {
    return String(path || '').split('/').filter(Boolean);
}
function getAt(path: string) {
    let cur: any = lab.store;
    for (const key of split(path)) {
        if (cur === null || cur === undefined || typeof cur !== 'object') return null;
        cur = cur[key];
    }
    return cur === undefined ? null : clone(cur);
}
function prune(node: any): any {
    if (node === null || node === undefined) return null;
    if (typeof node !== 'object') return node;
    const out: any = Array.isArray(node) ? [] : {};
    let keys = 0;
    for (const key of Object.keys(node)) {
        const value = prune(node[key]);
        if (value === null || value === undefined) continue;
        out[key] = value;
        keys++;
    }
    return keys ? out : null;
}
function setAt(path: string, value: any) {
    const parts = split(path);
    let cur: any = lab.store;
    for (let i = 0; i < parts.length - 1; i++) {
        if (cur[parts[i]] === null || cur[parts[i]] === undefined || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
        cur = cur[parts[i]];
    }
    const next = prune(clone(value));
    if (next === null) delete cur[parts[parts.length - 1]]; else cur[parts[parts.length - 1]] = next;
    lab.store = prune(lab.store) || {};
}
const INC = '__inc__';
function makeRef(path = '') {
    const p = split(path).join('/');
    return { path: p, key: split(p).pop() || null, toString: () => (lab.refScheme === 'supabase' ? 'supabase:' + p : FIREBASE_HOST + '/' + p) };
}
function snap(ref: any, value: any) {
    return { key: ref && ref.key, ref, val: () => clone(value), exists: () => value !== null && value !== undefined };
}
function makeFb() {
    return {
        ref: (_db: any, path = '') => makeRef(path),
        increment: (n: number) => ({ [INC]: n }),
        get: async (ref: any) => snap(ref, getAt(ref.path)),
        update: async (ref: any, updates: any) => {
            if (lab.hangTrash && ref.path === TRASH) return new Promise(() => {});
            for (const key of Object.keys(updates)) {
                const path = [ref.path, key].filter(Boolean).join('/');
                let value = updates[key];
                if (value && typeof value === 'object' && value[INC] !== undefined) value = (Number(getAt(path)) || 0) + value[INC];
                setAt(path, value);
                lab.updates.push(path);
            }
        },
        runTransaction: async (ref: any, updater: any) => {
            const prior = getAt(ref.path);
            const proposed = updater(clone(prior));
            lab.tx.push({ path: ref.path, prior: clone(prior), proposed: clone(proposed) });
            if (proposed === undefined) return { committed: false, snapshot: snap(ref, prior) };
            const apply = () => setAt(ref.path, proposed);
            if (lab.hook) {
                const out = lab.hook({ path: ref.path, prior, proposed, apply });
                if (out !== undefined) return out;
            }
            apply();
            return { committed: true, snapshot: snap(ref, getAt(ref.path)) };
        },
        onValue: () => () => {},
        off: () => {}
    };
}
const OPENING_COD = 1000;
const HOUR = 3600000;
const DAY_MS = 24 * HOUR;
const CHINA = 'ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ';
const VIETNAM = 'Shopee SHPE';
const DOMESTIC = 'ZTO ភ្នំពេញ PP-01';
type Seed = { id: string; code: string; ageMs: number; from?: string };
function seedItem(s: Seed, i: number) {
    const createdAt = getServerNow() - s.ageMs;
    const time = '08:00:00 (' + DAY + ')';
    const barcode: any = { code: s.code, time, cod: 1, dod: 0, locker: 'A' + i, isClosed: false, isDeducted: false, isFromDeletion: false, createdAt };
    const item: any = { id: s.id, phone: '01' + String(i).padStart(7, '0'), scanDate: DAY, time, createdAt, count: 1, cod: 1, dod: 0, price: 1, isClosed: false, isCalled: false, barcode: s.code, barcodes: [barcode] };
    if (s.from) item.origins = { [s.code.toUpperCase()]: s.from };
    return item;
}
function install(seeds: Seed[]) {
    lab.refScheme = 'firebase';
    const history: Record<string, any> = {};
    seeds.forEach((s, i) => { history[s.id] = seedItem(s, i); });
    lab.store = {
        [HISTORY]: clone(history),
        [TRASH]: {},
        [DAILY]: { [DAY]: { codDollar: OPENING_COD, dodDollar: 0, totalCount: OPENING_COD } },
        [MONTHLY]: { [MONTH]: { codDollar: OPENING_COD, dodDollar: 0, totalCount: OPENING_COD } }
    };
    const options = { databaseURL: FIREBASE_HOST };
    firebaseState.db = { name: 'test-db-' + Math.random(), app: { options } } as any;
    localStorage.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.fb = makeFb() as any;
    firebaseState.firebaseConfig = { databaseURL: FIREBASE_HOST } as any;
    firebaseState.auth = { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } } as any;
    acceptFixtureSession();
    firebaseState.isDatabaseInitialized = true;
    firebaseState.isDatabaseConnected = true;
    firebaseState.sessionExpiryCheck = 'live'; firebaseState.serverClockTrusted = true;
    firebaseState.hasEverConnectedToDatabase = true;
    firebaseState.dbRefHistory = makeRef(HISTORY) as any;
    firebaseState.dbRefDeleted = makeRef(TRASH) as any;
    firebaseState.dbRefDailyRevenue = makeRef(DAILY) as any;
    firebaseState.dbRefMonthlyRevenue = makeRef(MONTHLY) as any;
    firebaseState.dbRefDailyPickup = makeRef('zoew_daily_pickup_cod_dod') as any;
    firebaseState.dbRefDailyCollected = makeRef('zoew_daily_collected_cod_dod') as any;
    dataState.scanHistory = Object.values(clone(history));
    dataState.deletedItems = [];
    dataState.dailyRevenueData = clone(lab.store[DAILY]);
    dataState.monthlyRevenueData = clone(lab.store[MONTHLY]);
    dataState.dailyPickupData = {};
    dataState.dailyCollectedData = {};
    dataState.cleanupResumeInFlight = false;
}
const flush = async (n = 200) => { for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const serverIds = (root: string) => Object.keys(getAt(root) || {}).sort();
const syncViews = () => {
    dataState.scanHistory = Object.values(getAt(HISTORY) || {});
    dataState.deletedItems = Object.values(getAt(TRASH) || {});
    dataState.dailyRevenueData = clone(getAt(DAILY));
    dataState.monthlyRevenueData = clone(getAt(MONTHLY));
};
const drain = async (rounds = 40) => {
    let last = '';
    let stable = 0;
    for (let i = 0; i < rounds && stable < 3; i++) {
        await flush(20);
        await new Promise((r) => setTimeout(r, 40));
        syncViews();
        const now = [serverIds(HISTORY).length, serverIds(TRASH).length, cleanupInFlight.size, (dataState as any).cleanupSweepTimer ? 1 : 0, JSON.stringify(getAt(HISTORY))].join();
        stable = now === last ? stable + 1 : 0;
        last = now;
    }
};
const sweep = async () => { runScheduledCleanup(); await drain(); };

type ProbeAnswer = { from?: string; fail?: boolean; refuse?: string; gate?: Promise<void> };
const probe = { answers: {} as Record<string, ProbeAnswer>, asked: [] as string[] };
function stubFetch() {
    const server = cleanupServerRead(getAt);
    vi.stubGlobal('fetch', vi.fn(async (input: any, init?: any) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith('/zto-order-detail')) {
            const code = decodeURIComponent((url.searchParams.get('barcode') || url.pathname.split('/').pop() || ''));
            const hit = Object.keys(probe.answers).find((c) => String(input).includes(c));
            probe.asked.push(hit || code);
            const answer = hit ? probe.answers[hit] : {};
            if (answer.gate) await answer.gate;
            if (answer.fail) return new Response(JSON.stringify({ error: 'upstream' }), { status: 502, headers: { 'Content-Type': 'application/json' } });
            if (answer.refuse) return new Response(JSON.stringify({ success: false, found: false, barcode: code, code: answer.refuse }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            return new Response(JSON.stringify({ success: true, found: true, ...(answer.from ? { from: answer.from } : {}) }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return server(input, init);
    }));
}
const setZto = () => {
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, shop: FIREBASE_HOST,
        url: 'https://zoew.example/.netlify/functions/zto-order-detail?barcode={barcode}' }));
    (ztoState as any).ztoSignedOff = true;
    expect(getZtoTrashMode()).toBe('cookie');
};

beforeEach(() => {
    lab.tx = [];
    lab.updates = [];
    lab.hook = null;
    lab.hangTrash = false;
    probe.answers = {};
    probe.asked = [];
    uiState.toasts = [];
    try { localStorage.clear(); } catch {}
    (window as any).ZoeErrors = { capture: vi.fn() };
    cleanupInFlight.clear();
    cleanupJournalLive.clear();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    stubFetch();
    vi.stubGlobal('confirm', () => true);
    firebaseState.authGeneration++;
});

afterEach(() => {
    firebaseState.authGeneration++;
    firebaseState.isDatabaseConnected = false;
    firebaseState.db = null;
    (ztoState as any).ztoSignedOff = false;
    (ztoState as any).ztoShopSweep = { state: 'off', activeAt: 0, completeAt: 0, advancedAt: 0, failedAt: 0 };
    (ztoState as any).ztoAbandonHoldSince = 0;
    (ztoState as any).ztoAbandonCheckedAt = 0;
    clearTimeout(dataState.cleanupSweepTimer); dataState.cleanupSweepTimer = null;
    dataState.cleanupSweepVisited.clear();
    for (const id of cleanupJournalLive.keys()) cleanup.releaseCleanupJournalLive(id);
    vi.unstubAllGlobals();
    delete (window as any).ZoeErrors;
});

describe('A746 ៖ ការដកស្វ័យប្រវត្តិ រាប់ពេលទុកតាមប្រភព', () => {
    it('តារាងប្រភព ៖ ចិន ១០ ថ្ងៃ · វៀតណាម = ABANDON_AGE_MS · មិនស្គាល់ = ABANDON_AGE_MS · ក្នុងស្រុក = គ្មានកំណត់ (គ្មានលេខ undefined)', () => {
        expect(CHINA_HOLD_MS).toBe(10 * DAY_MS);
        expect(ORIGIN_COUNTRIES.map((c) => c.holdMs)).toEqual([CHINA_HOLD_MS, ABANDON_AGE_MS]);
        expect(originHoldMs(CHINA)).toBe(CHINA_HOLD_MS);
        expect(originHoldMs(VIETNAM)).toBe(ABANDON_AGE_MS);
        expect(originHoldMs('')).toBe(ABANDON_AGE_MS);
        expect(originHoldMs(DOMESTIC)).toBe(Infinity);
    });

    it('🇨🇳 ចិន ៨ ថ្ងៃ ➜ មិនដក · 🇻🇳 វៀតណាម ៧ ថ្ងៃ+១ម៉ោង ➜ ដក · 📍 ក្នុងស្រុក ៣០ ថ្ងៃ ➜ មិនដក · លុយដកតែវៀតណាម', async () => {
        install([
            { id: 'id_cn', code: 'CN0000000001', ageMs: 8 * DAY_MS, from: CHINA },
            { id: 'id_vn', code: 'VN0000000001', ageMs: ABANDON_AGE_MS + HOUR, from: VIETNAM },
            { id: 'id_pp', code: 'PP0000000001', ageMs: 30 * DAY_MS, from: DOMESTIC }
        ]);
        await sweep();
        expect(serverIds(HISTORY)).toEqual(['id_cn', 'id_pp']);
        expect(serverIds(TRASH)).toEqual(['id_vn']);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD - 1);
    }, 30000);

    it('🇨🇳 ចិន ១០ ថ្ងៃ+១ម៉ោង ➜ ដក «ត្រឡប់» ដកលុយម្តង', async () => {
        install([{ id: 'id_cn', code: 'CN0000000002', ageMs: 10 * DAY_MS + HOUR, from: CHINA }]);
        await sweep();
        expect(serverIds(HISTORY)).toEqual([]);
        expect(serverIds(TRASH)).toEqual(['id_cn']);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD - 1);
    }, 30000);

    it('មិនស្គាល់ប្រភព · Lookup មិនមែន ZTO ➜ ដកនៅ ៧ ថ្ងៃ ដូចមុន (គ្មានការសួរ)', async () => {
        install([{ id: 'id_un', code: 'UN0000000001', ageMs: ABANDON_AGE_MS + HOUR }]);
        await sweep();
        expect(serverIds(TRASH)).toEqual(['id_un']);
        expect(probe.asked).toEqual([]);
    }, 30000);

    it('មិនស្គាល់ប្រភព · ZTO ឆ្លើយ «ក្នុងស្រុក» ➜ មិនដក ហើយរក្សាប្រភពទុកក្នុងកញ្ចប់', async () => {
        install([{ id: 'id_un', code: 'UN0000000002', ageMs: ABANDON_AGE_MS + HOUR }]);
        setZto();
        probe.answers = { UN0000000002: { from: DOMESTIC } };
        await sweep();
        await sweep();
        expect(probe.asked).toContain('UN0000000002');
        expect(serverIds(HISTORY)).toEqual(['id_un']);
        expect(serverIds(TRASH)).toEqual([]);
        expect(getAt(HISTORY + '/id_un/origins/UN0000000002')).toBe(DOMESTIC);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD);
    }, 30000);

    it('មិនស្គាល់ប្រភព · ZTO ឆ្លើយ «ចិន» ➜ មិនដកនៅ ៧ ថ្ងៃ (រង់ចាំ ១០ ថ្ងៃ)', async () => {
        install([{ id: 'id_un', code: 'UN0000000003', ageMs: ABANDON_AGE_MS + HOUR }]);
        setZto();
        probe.answers = { UN0000000003: { from: CHINA } };
        await sweep();
        await sweep();
        expect(serverIds(TRASH)).toEqual([]);
        expect(getAt(HISTORY + '/id_un/origins/UN0000000003')).toBe(CHINA);
    }, 30000);

    it('មិនស្គាល់ប្រភព · ZTO ឆ្លើយគ្មានប្រភព ➜ ដកនៅ ៧ ថ្ងៃ', async () => {
        install([{ id: 'id_un', code: 'UN0000000004', ageMs: ABANDON_AGE_MS + HOUR }]);
        setZto();
        probe.answers = { UN0000000004: {} };
        await sweep();
        await sweep();
        expect(probe.asked).toContain('UN0000000004');
        expect(serverIds(TRASH)).toEqual(['id_un']);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD - 1);
    }, 30000);

    it('មិនស្គាល់ប្រភព · ZTO បរាជ័យ ➜ មិនដកភ្លាម (រង់ចាំសួរម្តងទៀត)', async () => {
        install([{ id: 'id_un', code: 'UN0000000005', ageMs: ABANDON_AGE_MS + HOUR }]);
        setZto();
        probe.answers = { UN0000000005: { fail: true } };
        await sweep();
        expect(probe.asked).toContain('UN0000000005');
        expect(serverIds(TRASH)).toEqual([]);
    }, 30000);
});

describe('A746 ៖ ការសួរ ZTO មានពិដាន (មិនរង់ចាំរហូត)', () => {
    afterEach(() => { vi.useRealTimers(); });
    it('ZTO បរាជ័យ ៣ ដង (ម្តងរៀងរាល់ ១០ នាទី) ➜ ឈប់សួរ ហើយដកនៅ ៧ ថ្ងៃ · លុយដកម្តង', async () => {
        install([{ id: 'id_un', code: 'UN0000000006', ageMs: ABANDON_AGE_MS + HOUR }]);
        setZto();
        probe.answers = { UN0000000006: { fail: true } };
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        for (let round = 0; round < 3; round++) {
            vi.setSystemTime(new Date(t0 + round * 11 * 60000));
            await sweep();
            expect(serverIds(TRASH), 'ការសួរលើកទី ' + (round + 1) + ' បរាជ័យ ➜ នៅរង់ចាំ').toEqual([]);
        }
        expect(probe.asked.filter((c) => c === 'UN0000000006')).toHaveLength(3);
        vi.setSystemTime(new Date(t0 + 3 * 11 * 60000));
        await sweep();
        expect(probe.asked.filter((c) => c === 'UN0000000006')).toHaveLength(3);
        expect(serverIds(TRASH)).toEqual(['id_un']);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD - 1);
    }, 30000);

    it('ZTO បរាជ័យ ១ ដង ➜ មិនសួរម្តងទៀតមុន ១០ នាទី', async () => {
        install([{ id: 'id_un', code: 'UN0000000007', ageMs: ABANDON_AGE_MS + HOUR }]);
        setZto();
        probe.answers = { UN0000000007: { fail: true } };
        await sweep();
        await sweep();
        expect(probe.asked.filter((c) => c === 'UN0000000007')).toHaveLength(1);
        expect(serverIds(TRASH)).toEqual([]);
    }, 30000);
});

describe('A746 ៖ ទូរស័ព្ទគ្មាន ZTO Lookup ក្នុងហាងដែលមានទូរស័ព្ទ ZTO សកម្ម', () => {
    afterEach(() => { vi.useRealTimers(); });
    const shopZtoActive = () => {
        (ztoState as any).ztoShopSweep = { state: 'ok', activeAt: getServerNow(), completeAt: getServerNow(), advancedAt: 0, failedAt: 0 };
    };
    it('មិនស្គាល់ប្រភព ៧ ថ្ងៃ+៤៥ នាទី ➜ រង់ចាំសិន (ទូរស័ព្ទ ZTO សួរ និងរក្សាប្រភពទុក) · ~៣០ នាទីក្រោយ នៅតែគ្មានប្រភព ➜ ដក · លុយដកម្តង', async () => {
        install([{ id: 'id_un', code: 'UN0000000101', ageMs: ABANDON_AGE_MS + 45 * 60000 }]);
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        shopZtoActive();
        await sweep();
        expect(probe.asked).toEqual([]);
        expect(serverIds(TRASH)).toEqual([]);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD);
        for (let m = 4; m <= 36; m += 4) {
            vi.setSystemTime(new Date(t0 + m * 60000));
            shopZtoActive();
            await sweep();
        }
        expect(serverIds(TRASH)).toEqual(['id_un']);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD - 1);
    }, 30000);

    it('មិនស្គាល់ប្រភព · ទូរស័ព្ទ ZTO រក្សាប្រភព «ចិន» ក្នុងពេលរង់ចាំ ➜ ទូរស័ព្ទនេះឈប់ដក (ទុក ១០ ថ្ងៃ)', async () => {
        install([{ id: 'id_un', code: 'UN0000000102', ageMs: ABANDON_AGE_MS + 45 * 60000 }]);
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        shopZtoActive();
        await sweep();
        setAt(HISTORY + '/id_un/origins', { UN0000000102: CHINA });
        syncViews();
        for (let m = 4; m <= 36; m += 4) {
            vi.setSystemTime(new Date(t0 + m * 60000));
            shopZtoActive();
            await sweep();
        }
        expect(serverIds(HISTORY)).toEqual(['id_un']);
        expect(serverIds(TRASH)).toEqual([]);
    }, 30000);

    const busyShop = () => {
        (ztoState as any).ztoAbandonHoldSince = Date.now() - 31 * 60000;
        (ztoState as any).ztoAbandonCheckedAt = Date.now() - 60000;
    };
    it('ហាងមមាញឹក (ការរង់ចាំបញ្ជី «ចុះហត្ថលេខា» ហួសរួច) · កញ្ចប់ចិនទើបបញ្ចូលពី 📥 (ថ្ងៃទី ៩) ប្រភពមកដល់បន្តិចក្រោយ ➜ មិនដក', async () => {
        install([{ id: 'id_cn', code: 'CN0000000104', ageMs: 9 * DAY_MS }]);
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        shopZtoActive();
        busyShop();
        await sweep();
        expect(serverIds(TRASH), 'ប្រភពមិនទាន់មកដល់ ➜ រង់ចាំ').toEqual([]);
        setAt(HISTORY + '/id_cn/origins', { CN0000000104: CHINA });
        syncViews();
        for (let m = 4; m <= 40; m += 4) {
            vi.setSystemTime(new Date(t0 + m * 60000));
            shopZtoActive();
            busyShop();
            await sweep();
        }
        expect(serverIds(HISTORY)).toEqual(['id_cn']);
        expect(serverIds(TRASH)).toEqual([]);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD);
    }, 30000);

    it('ហាងមមាញឹក · មិនស្គាល់ប្រភព ហើយប្រភពមិនដែលមកដល់ ➜ រង់ចាំ ១៥ នាទី រួចដក · លុយដកម្តង', async () => {
        install([{ id: 'id_un', code: 'UN0000000104', ageMs: ABANDON_AGE_MS + 2 * HOUR }]);
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        shopZtoActive();
        busyShop();
        await sweep();
        expect(serverIds(TRASH)).toEqual([]);
        vi.setSystemTime(new Date(t0 + 16 * 60000));
        shopZtoActive();
        busyShop();
        await sweep();
        expect(serverIds(TRASH)).toEqual(['id_un']);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD - 1);
    }, 30000);

    it('ហាងគ្មានទូរស័ព្ទ ZTO សកម្ម ➜ មិនស្គាល់ប្រភព ៧ ថ្ងៃ+៤៥ នាទី ដកដូចមុន', async () => {
        install([{ id: 'id_un', code: 'UN0000000103', ageMs: ABANDON_AGE_MS + 45 * 60000 }]);
        await sweep();
        expect(serverIds(TRASH)).toEqual(['id_un']);
    }, 30000);
});

describe('A746 ៖ ការសួរ ZTO មិនខ្ជះខ្ជាយ', () => {
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
    it('គ្មានអ៊ីនធឺណិត ➜ មិនរាប់ជាការសួរ · ពេលមានវិញ សួរ ហើយ ZTO ឆ្លើយ «ក្នុងស្រុក» ➜ មិនដក', async () => {
        install([{ id: 'id_un', code: 'UN0000000201', ageMs: ABANDON_AGE_MS + HOUR }]);
        setZto();
        probe.answers = { UN0000000201: { from: DOMESTIC } };
        const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        for (let round = 0; round < 4; round++) {
            vi.setSystemTime(new Date(t0 + round * 11 * 60000));
            await sweep();
            expect(serverIds(TRASH), 'គ្មានអ៊ីនធឺណិត ជុំទី ' + (round + 1)).toEqual([]);
        }
        expect(probe.asked).toEqual([]);
        online.mockReturnValue(true);
        vi.setSystemTime(new Date(t0 + 4 * 11 * 60000));
        await sweep();
        await sweep();
        expect(probe.asked).toContain('UN0000000201');
        expect(serverIds(HISTORY)).toEqual(['id_un']);
        expect(getAt(HISTORY + '/id_un/origins/UN0000000201')).toBe(DOMESTIC);
    }, 30000);

    it('សួរមុនដល់ពេល បរាជ័យ ➜ ទុកការសួរចុងក្រោយម្តងសម្រាប់ក្រោយដល់ពេល (មិនដកភ្លាមពេលដល់ ៧ ថ្ងៃ)', async () => {
        install([{ id: 'id_un', code: 'UN0000000202', ageMs: ABANDON_AGE_MS - 2 * HOUR }]);
        setZto();
        probe.answers = { UN0000000202: { fail: true } };
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        for (let round = 0; round < 3; round++) {
            vi.setSystemTime(new Date(t0 + round * 11 * 60000));
            await sweep();
        }
        expect(probe.asked.filter((c) => c === 'UN0000000202')).toHaveLength(2);
        vi.setSystemTime(new Date(t0 + 3 * HOUR));
        await sweep();
        expect(probe.asked.filter((c) => c === 'UN0000000202')).toHaveLength(3);
        expect(serverIds(TRASH), 'ការសួរក្រោយដល់ពេល បរាជ័យ ➜ ដកនៅជុំក្រោយ').toEqual([]);
        vi.setSystemTime(new Date(t0 + 3 * HOUR + 11 * 60000));
        await sweep();
        expect(probe.asked.filter((c) => c === 'UN0000000202')).toHaveLength(3);
        expect(serverIds(TRASH)).toEqual(['id_un']);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD - 1);
    }, 30000);

    it('ការសួរកំពុងរង់ចាំ ZTO ➜ ការសម្អាតជុំបន្ទាប់មិនសួរដដែលម្តងទៀត (បរាជ័យក៏សួរតែ ១ ដង)', async () => {
        install([{ id: 'id_un', code: 'UN0000000203', ageMs: ABANDON_AGE_MS + HOUR }]);
        setZto();
        let release = () => {};
        const gate = new Promise<void>((resolve) => { release = resolve; });
        probe.answers = { UN0000000203: { fail: true, gate } };
        await sweep();
        await sweep();
        await sweep();
        release();
        await drain();
        expect(probe.asked.filter((c) => c === 'UN0000000203')).toHaveLength(1);
        expect(serverIds(TRASH)).toEqual([]);
    }, 30000);
});

describe('A746 ៖ ការត្រួតជុំ ២', () => {
    afterEach(() => { vi.useRealTimers(); clearZtoPickupStatusStore(); });
    const arrive = (s: Seed, i: number) => { setAt(HISTORY + '/' + s.id, seedItem(s, i)); syncViews(); };

    it('ទូរស័ព្ទគ្មាន ZTO Lookup · ហាងមិនមមាញឹក · កញ្ចប់ចាស់ទើបមកដល់ពី 📥 ទូរស័ព្ទផ្សេង ប្រភពមកក្រោយ ➜ រង់ចាំ · ប្រភព «ក្នុងស្រុក» មកដល់ ➜ មិនដក', async () => {
        install([{ id: 'id_new', code: 'VN0000000300', ageMs: HOUR, from: VIETNAM }]);
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        await sweep();
        vi.setSystemTime(new Date(t0 + 5 * 60000));
        arrive({ id: 'id_pp', code: 'PP0000000300', ageMs: 12 * DAY_MS }, 1);
        await sweep();
        expect(serverIds(TRASH), 'ប្រភពមិនទាន់មកដល់ ➜ រង់ចាំ').toEqual([]);
        vi.setSystemTime(new Date(t0 + 8 * 60000));
        setAt(HISTORY + '/id_pp/origins', { PP0000000300: DOMESTIC });
        syncViews();
        vi.setSystemTime(new Date(t0 + 40 * 60000));
        await sweep();
        expect(serverIds(HISTORY)).toEqual(['id_new', 'id_pp']);
        expect(serverIds(TRASH)).toEqual([]);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD);
    }, 30000);

    it('ទូរស័ព្ទគ្មាន ZTO Lookup · កញ្ចប់ចាស់ទើបមកដល់ ប្រភពមិនដែលមក ➜ រង់ចាំ ១៥ នាទី រួចដក · លុយដកម្តង', async () => {
        install([{ id: 'id_new', code: 'VN0000000301', ageMs: HOUR, from: VIETNAM }]);
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        await sweep();
        vi.setSystemTime(new Date(t0 + 5 * 60000));
        arrive({ id: 'id_un', code: 'UN0000000301', ageMs: 9 * DAY_MS }, 1);
        await sweep();
        expect(serverIds(TRASH)).toEqual([]);
        vi.setSystemTime(new Date(t0 + 21 * 60000));
        await sweep();
        expect(serverIds(TRASH)).toEqual(['id_un']);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD - 1);
    }, 30000);

    it('ប្រភពស្គាល់ក្នុង memory តែការរក្សាទុកមិនបានសរសេរ (កញ្ចប់មិនទាន់មកដល់បញ្ជីក្នុងទូរស័ព្ទ) ➜ ការសម្អាតជុំក្រោយរក្សាប្រភពទុកក្នុងកញ្ចប់', async () => {
        install([{ id: 'id_new', code: 'VN0000000302', ageMs: HOUR, from: VIETNAM }]);
        setAt(HISTORY + '/id_cn', seedItem({ id: 'id_cn', code: 'CN0000000302', ageMs: 6 * DAY_MS + 12 * HOUR }, 1));
        await saveBarcodeOrigins([{ code: 'CN0000000302', from: CHINA }]);
        expect(getAt(HISTORY + '/id_cn/origins')).toBeNull();
        syncViews();
        await sweep();
        expect(getAt(HISTORY + '/id_cn/origins/CN0000000302')).toBe(CHINA);
    }, 30000);

    it('A1085 ៖ ប្រភពស្គាល់តែការបញ្ចូលចុះយឺត (កញ្ចប់អាយុ ១ ថ្ងៃ) ➜ ១ នាទីក្រោយ ប្រភពចូលកញ្ចប់ម្ដង (មិនរង់ចាំដល់ថ្ងៃទី ៤) · មុន ១ នាទី គ្មានការសរសេរ', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        install([{ id: 'id_new', code: 'VN0000000305', ageMs: HOUR, from: VIETNAM }]);
        setAt(HISTORY + '/id_cn', seedItem({ id: 'id_cn', code: 'CN0000000305', ageMs: DAY_MS }, 1));
        await saveBarcodeOrigins([{ code: 'CN0000000305', from: CHINA }]);
        syncViews();
        const writes = () => lab.tx.filter((t: any) => t.path === HISTORY + '/id_cn').length;
        lab.tx.length = 0;
        await sweep();
        expect(writes(), 'ការបញ្ចូលទើបចប់ ➜ ការរក្សាប្រភពធម្មតានៅធ្វើការ').toBe(0);
        vi.setSystemTime(new Date(t0 + 61000));
        await sweep();
        expect(getAt(HISTORY + '/id_cn/origins/CN0000000305')).toBe(CHINA);
        syncViews();
        vi.setSystemTime(new Date(t0 + 200000));
        await sweep();
        expect(writes(), 'រក្សាទុករួច ➜ មិនសរសេរម្ដងទៀត').toBe(1);
    }, 30000);

    it('កញ្ចប់ដែល ZTO ចុះហត្ថលេខា (ការរង់ចាំបិទ) មិនធ្វើអោយម៉ោងរង់ចាំបញ្ជី «ចុះហត្ថលេខា» ដើររហូត', async () => {
        install([{ id: 'id_vn', code: 'VN0000000303', ageMs: ABANDON_AGE_MS + HOUR, from: VIETNAM }]);
        localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, shop: FIREBASE_HOST, fastMode: true,
            url: 'https://zoew.example/.netlify/functions/zto-order-detail?barcode={barcode}' }));
        setZtoPickupVerdict('VN0000000303', true, getServerNow() - 60000);
        await sweep();
        expect(serverIds(TRASH)).toEqual([]);
        expect((ztoState as any).ztoAbandonCheckedAt).toBe(0);
    }, 30000);

    it('ការចងចាំ «សួររួច» មានពិដាន ORIGIN_KNOWN_MAX (មិនធំឡើងរហូត)', async () => {
        install([{ id: 'id_new', code: 'VN0000000304', ageMs: HOUR, from: VIETNAM }]);
        setZto();
        const now = getServerNow();
        const createdAt = now - ABANDON_AGE_MS - HOUR;
        const row = (codes: string[]) => ({ id: 'id_cap', isClosed: false, createdAt, barcodes: codes.map((code) => ({ code, isClosed: false, createdAt })) });
        const codes = Array.from({ length: ORIGIN_KNOWN_MAX + 1 }, (_, i) => 'Q' + i);
        originProbeHolds(row(codes), createdAt, now, true);
        for (let i = 0; i < 100 && originProbeHolds(row([codes[ORIGIN_KNOWN_MAX]]), createdAt, now, true).size; i++) await flush(20);
        expect(originProbeHolds(row([codes[ORIGIN_KNOWN_MAX]]), createdAt, now, true).size, 'ចុងក្រោយ ➜ សួររួច').toBe(0);
        expect(originProbeHolds(row([codes[0]]), createdAt, now, true).size, 'ចាស់បំផុត ➜ ចេញពីការចងចាំ').toBe(1);
    }, 30000);
});

describe('A746 ៖ 🔔 ការរំលឹក និង push រាប់ពេលទុកតាមប្រភព', () => {
    const item = (code: string, ageMs: number, from?: string) => {
        const now = getServerNow();
        const createdAt = now - ageMs;
        return { id: 'id_' + code, phone: '012', createdAt, isClosed: false, barcodes: [{ code, isClosed: false, createdAt, locker: 'A3' }], ...(from ? { origins: { [code]: from } } : {}) };
    };
    it('ចិន ៩ ថ្ងៃ+១ម៉ោង ➜ នៅសល់ ~២៣ ម៉ោង ហើយបង្ហាញ 🇨🇳 · វៀតណាម ៦ ថ្ងៃ+១ម៉ោង ➜ ~២៣ ម៉ោង 🇻🇳 · ក្នុងស្រុក មិនចូលបញ្ជី · ចិន ៦ ថ្ងៃ+១ម៉ោង មិនទាន់ចូល', () => {
        firebaseState.db = { name: 'notify-db' } as any;
        const now = getServerNow();
        const view = nearExpiryView([
            item('CN0000000010', 9 * DAY_MS + HOUR, CHINA),
            item('VN0000000010', 6 * DAY_MS + HOUR, VIETNAM),
            item('PP0000000010', 9 * DAY_MS + HOUR, DOMESTIC),
            item('CN0000000011', 6 * DAY_MS + HOUR, CHINA)
        ], now, false);
        const byKey = Object.fromEntries(view.rows.map((r) => [r.key, r]));
        expect(Object.keys(byKey).sort()).toEqual(['id_CN0000000010', 'id_VN0000000010']);
        expect(byKey.id_CN0000000010.flag).toBe('🇨🇳');
        expect(byKey.id_VN0000000010.flag).toBe('🇻🇳');
        expect(byKey.id_CN0000000010.hoursLeft).toBeGreaterThanOrEqual(22);
        expect(byKey.id_CN0000000010.hoursLeft).toBeLessThanOrEqual(24);
    });
    it('ពេលកំណត់ push ៖ ចិនដែលទើបចូល ➜ ក្នុងរង្វង់ ១០ ថ្ងៃ · ក្នុងស្រុក ➜ គ្មាន · ម៉ាស៊ីនមេទទួលបាន', () => {
        firebaseState.db = { name: 'notify-db' } as any;
        const now = getServerNow();
        const times = expiryScheduleTimes([item('CN0000000020', HOUR, CHINA), item('PP0000000020', HOUR, DOMESTIC)], now);
        expect(times).toHaveLength(1);
        expect(times[0] - (now - HOUR)).toBeGreaterThan(10 * DAY_MS - 1000);
        expect(times[0] - (now - HOUR)).toBeLessThan(10 * DAY_MS + 1000);
        expect(NOTIFY_SCHEDULE_HORIZON_MS).toBeGreaterThan(10 * DAY_MS);
        expect(PUSH_SCHEDULE_HORIZON_MS).toBeGreaterThan(NOTIFY_SCHEDULE_HORIZON_MS);
    });
});

describe('A746 ៖ ការត្រួតជុំ ៣', () => {
    afterEach(() => { vi.useRealTimers(); });
    const arrive = (s: Seed, i: number) => { setAt(HISTORY + '/' + s.id, seedItem(s, i)); syncViews(); };

    it('ZTO បដិសេធ (សាខាមិនត្រូវ · HTTP 200 success:false) ➜ មិនរាប់ថាឆ្លើយ ៖ មិនដក សួរម្តងទៀត ១០ នាទីក្រោយ · ZTO ឆ្លើយ «ក្នុងស្រុក» ➜ មិនដក', async () => {
        install([{ id: 'id_un', code: 'UN0000000400', ageMs: ABANDON_AGE_MS + HOUR }]);
        setZto();
        probe.answers = { UN0000000400: { refuse: 'ZTO_OTHER_BRANCH' } };
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        await sweep();
        expect(probe.asked).toContain('UN0000000400');
        expect(serverIds(TRASH), 'ZTO បដិសេធ ➜ មិនទាន់ដឹងប្រភព ➜ មិនដក').toEqual([]);
        probe.answers = { UN0000000400: { from: DOMESTIC } };
        vi.setSystemTime(new Date(t0 + 11 * 60000));
        await sweep();
        await sweep();
        expect(probe.asked.filter((c) => c === 'UN0000000400')).toHaveLength(2);
        expect(serverIds(TRASH)).toEqual([]);
        expect(getAt(HISTORY + '/id_un/origins')).toEqual({ UN0000000400: DOMESTIC });
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD);
    }, 30000);

    it('ZTO រកមិនឃើញ barcode (ZTO_NOT_FOUND) ➜ ចម្លើយពិត គ្មានប្រភព ➜ ដកនៅ ៧ ថ្ងៃ · លុយដកម្តង', async () => {
        install([{ id: 'id_un', code: 'UN0000000401', ageMs: ABANDON_AGE_MS + HOUR }]);
        setZto();
        probe.answers = { UN0000000401: { refuse: 'ZTO_NOT_FOUND' } };
        await sweep();
        await sweep();
        expect(probe.asked.filter((c) => c === 'UN0000000401')).toHaveLength(1);
        expect(serverIds(TRASH)).toEqual(['id_un']);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD - 1);
    }, 30000);

    it('ទូរស័ព្ទគ្មាន ZTO Lookup · ម៉ោងទូរស័ព្ទថយក្រោយពេលរង់ចាំប្រភព ➜ នៅរង់ចាំ (មិនដកភ្លាម) · ម៉ោងទៅមុខវិញហួស ១៥ នាទី ➜ ដក', async () => {
        install([{ id: 'id_new', code: 'VN0000000402', ageMs: HOUR, from: VIETNAM }]);
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        await sweep();
        vi.setSystemTime(new Date(t0 + 5 * 60000));
        arrive({ id: 'id_un', code: 'UN0000000402', ageMs: 9 * DAY_MS }, 1);
        await sweep();
        expect(serverIds(TRASH)).toEqual([]);
        vi.setSystemTime(new Date(t0 + 3 * 60000));
        await sweep();
        expect(serverIds(TRASH), 'ម៉ោងថយក្រោយ ➜ នៅរង់ចាំ').toEqual([]);
        vi.setSystemTime(new Date(t0 + 22 * 60000));
        await sweep();
        expect(serverIds(TRASH)).toEqual(['id_un']);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD - 1);
    }, 30000);
});

describe('A746 ៖ ការត្រួតជុំ ៥', () => {
    afterEach(() => { vi.useRealTimers(); });
    const CHINA_ZW = 'ZTO ឃ្លាំង\u200Bក្វាងចូវ\u200Dអន្តរជាតិ\uFEFF';

    it('ប្រភពចិនមានតួអក្សរមើលមិនឃើញ (zero-width) ➜ នៅតែចិន ១០ ថ្ងៃ · ១០ ថ្ងៃ+១ម៉ោង ➜ ដក មិនរាប់ជា «ឃ្លាំងផ្សេង» រហូត', async () => {
        expect(originHoldMs(CHINA_ZW)).toBe(CHINA_HOLD_MS);
        install([{ id: 'id_cn', code: 'CN0000000501', ageMs: 10 * DAY_MS + HOUR, from: CHINA_ZW }]);
        await sweep();
        expect(serverIds(TRASH)).toEqual(['id_cn']);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD - 1);
    }, 30000);

    it('ZTO ដាច់ (502) ពេលមានកញ្ចប់មិនស្គាល់ប្រភពច្រើនរង់ចាំ ➜ ការសម្អាតមួយជុំរាប់ការសួរបរាជ័យតែ ១ កញ្ចប់ មិនស៊ីការសួររបស់កញ្ចប់ទាំងអស់', async () => {
        install([
            { id: 'id_a', code: 'UN0000000501', ageMs: ABANDON_AGE_MS + HOUR },
            { id: 'id_b', code: 'UN0000000502', ageMs: ABANDON_AGE_MS + HOUR },
            { id: 'id_c', code: 'UN0000000503', ageMs: ABANDON_AGE_MS + HOUR }
        ]);
        setZto();
        probe.answers = { UN0000000501: { fail: true }, UN0000000502: { fail: true }, UN0000000503: { fail: true } };
        await sweep();
        expect(probe.asked, 'ZTO ដាច់ ➜ ឈប់សួរជុំនេះ').toHaveLength(1);
        expect(serverIds(TRASH)).toEqual([]);
        probe.answers = { UN0000000501: { fail: true }, UN0000000502: { from: CHINA }, UN0000000503: { from: DOMESTIC } };
        await sweep();
        await sweep();
        expect(serverIds(TRASH)).toEqual([]);
        expect(getAt(HISTORY + '/id_b/origins/UN0000000502')).toBe(CHINA);
        expect(getAt(HISTORY + '/id_c/origins/UN0000000503')).toBe(DOMESTIC);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD);
    }, 30000);

    it('សួរ ZTO បានតាំងពីកញ្ចប់នៅសល់ ៣ ថ្ងៃ ➜ ប្រភពរក្សាទុកមុន (ទូរស័ព្ទ ZTO មិនចាំបាច់បើកក្នុង ២៤ ម៉ោងចុងក្រោយ) · កញ្ចប់ថ្មីជាងនេះមិនទាន់សួរ', async () => {
        install([
            { id: 'id_old', code: 'UN0000000504', ageMs: ABANDON_AGE_MS - 2 * DAY_MS - HOUR },
            { id: 'id_new', code: 'UN0000000505', ageMs: ABANDON_AGE_MS - 3 * DAY_MS - HOUR }
        ]);
        setZto();
        probe.answers = { UN0000000504: { from: CHINA }, UN0000000505: { from: CHINA } };
        await sweep();
        await sweep();
        expect(probe.asked).toEqual(['UN0000000504']);
        expect(getAt(HISTORY + '/id_old/origins/UN0000000504')).toBe(CHINA);
        expect(getAt(HISTORY + '/id_new/origins')).toBe(null);
    }, 30000);
});

describe('A767 ៖ ឈ្មោះប្រភពចិនស្គាល់តាមពាក្យគន្លឹះ (Taobao · Guangzhou · ក្វាងចូវ · 广州)', () => {
    const TAOBAO_PP = 'Taobao ZTO PP transit warehouse';
    const GUANGZHOU_EN = 'ZTO International Guangzhou Warehouse';
    const DAYU = 'ក្រុមហ៊ុន DAYU ក្វាងចូវ';
    const DOMESTIC_BRANCH = 'សន្ធរមុខ PPG-134';

    it('ឈ្មោះចិនពីទិន្នន័យហាងពិត ➜ ១០ ថ្ងៃ · វៀតណាម ៧ ថ្ងៃដដែល · ក្នុងស្រុក និង Shopee ផ្សេង គ្មានកំណត់', () => {
        for (const name of [TAOBAO_PP, 'Taobao', GUANGZHOU_EN, DAYU, '广州国际仓', 'TAOBAO', 'Guang zhou hub', 'ZTO ឃ្លាំង\u200Bក្វាងចូវ']) {
            expect(originHoldMs(name), name).toBe(CHINA_HOLD_MS);
        }
        expect(originHoldMs(VIETNAM)).toBe(ABANDON_AGE_MS);
        expect(originHoldMs('  shopee   shpe ')).toBe(ABANDON_AGE_MS);
        expect(originHoldMs(DOMESTIC_BRANCH)).toBe(Infinity);
        expect(originHoldMs(DOMESTIC)).toBe(Infinity);
        expect(originHoldMs('Shopee SHPE Thailand')).toBe(Infinity);
        expect(originHoldMs('')).toBe(ABANDON_AGE_MS);
    });

    it('Taobao ៨ ថ្ងៃ ➜ មិនដក · Taobao ១០ ថ្ងៃ+១ម៉ោង ➜ ដក «ត្រឡប់» ដកលុយម្តង · សាខាក្នុងស្រុក ៣០ ថ្ងៃ ➜ មិនដក', async () => {
        install([
            { id: 'id_tb_young', code: 'CN0000000701', ageMs: 8 * DAY_MS, from: TAOBAO_PP },
            { id: 'id_tb_old', code: 'CN0000000702', ageMs: 10 * DAY_MS + HOUR, from: TAOBAO_PP },
            { id: 'id_gz_old', code: 'CN0000000703', ageMs: 10 * DAY_MS + HOUR, from: GUANGZHOU_EN },
            { id: 'id_pp', code: 'PP0000000701', ageMs: 30 * DAY_MS, from: DOMESTIC_BRANCH }
        ]);
        await sweep();
        expect(serverIds(HISTORY)).toEqual(['id_pp', 'id_tb_young']);
        expect(serverIds(TRASH)).toEqual(['id_gz_old', 'id_tb_old']);
        expect(getAt(DAILY + '/' + DAY + '/codDollar')).toBe(OPENING_COD - 2);
    }, 30000);
});
