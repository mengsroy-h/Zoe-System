/**
 * ⛔ កែតម្លៃ barcode (saveEditedBarcodePrice) ត្រូវបដិសេធមុនសរសេរអ្វីទាំងអស់ ដូចប្រអប់ស្កេន និងការកែលុយដោយដៃ ៖
 *    ១. ប្រអប់ COD/DOD មានលេខខុសទម្រង់ (`<input type="number">` ៖ value '' + validity.badInput ពេលវាយ "1e" · "5-" · "2..5") ➜ មិនរក្សាទុក $0
 *    ២. COD/DOD អវិជ្ជមាន (ឧ. "-5") ➜ មិនរក្សាទុក (មិនប្តូរជា 0 ស្ងាត់ៗ)
 *    ៣. ចំនួនលើស SCAN_MONEY_MAX (ឧ. លេខ Barcode ចូលខុសប្រអប់ COD) ➜ មិនរក្សាទុក
 *    ក្នុងករណីទាំងពីរ តម្លៃ barcode និង ledger ថ្ងៃ/ខែនៅដដែល ហើយគ្មានការសរសេរទៅ server។
 */
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { getFormattedDate } from '../../../../ZoeW/src/core/timezone';
import { saveEditedBarcodePrice } from '../../../../ZoeW/src/features/barcode-ops';
import { SCAN_MONEY_MAX } from '../../../../ZoeW/src/features/scan-action';
import { acceptFixtureSession } from './helpers/accepted-session';

const H = 'zoew_scan_history_cod_dod', D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod';
const HOST = 'https://price-edit-guard.firebaseio.com';
const NOW = Date.UTC(2026, 9, 24, 2);
type Field = 'editBcCodInput' | 'editBcDodInput';
const lab = { store: {} as any, writes: 0 };
const clone = <V,>(v: V): V => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const parts = (p: string) => p.split('/').filter(Boolean);
const getAt = (p: string) => clone(parts(p).reduce((n: any, k) => n?.[k], lab.store) ?? null);
function setAt(p: string, v: any) {
    const segs = parts(p); const leaf = segs.pop()!; let node = lab.store;
    for (const s of segs) node = node[s] ||= {};
    if (v === null || v === undefined) delete node[leaf]; else node[leaf] = clone(v);
}
const ref = (p = '') => ({ path: p, key: parts(p).at(-1) || null, toString: () => HOST + '/' + p });
const snap = (r: any, v: any) => ({ ref: r, key: r.key, val: () => clone(v), exists: () => v !== null && v !== undefined });
const DAY = () => getFormattedDate(new Date(NOW));
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0)); };
const money = () => [getAt(D + '/' + DAY()), getAt(M + '/' + DAY().slice(0, 7))].map((r) => [r.codDollar, r.totalCount]);
function input(id: Field, value: string) {
    const el = document.createElement('input');
    el.value = value;
    refTo(id)(el);
}
/** អ្វីដែល `<input type="number">` ពិតរាយការណ៍ពេលអ្នកប្រើវាយ "1e" · "5-" · "2..5" ៖ value '' + validity.badInput */
function badInput(id: Field) {
    const el = document.createElement('input');
    el.type = 'number';
    el.value = '';
    Object.defineProperty(el, 'validity', { value: { badInput: true, valid: false } });
    refTo(id)(el);
}

beforeEach(() => {
    localStorage.clear(); localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: HOST }));
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
    vi.stubGlobal('crypto', webcrypto);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    lab.writes = 0;
    lab.store = {
        [H]: { itemI: { id: 'itemI', phone: '012000111', scanDate: DAY(), time: '08:00:00 (' + DAY() + ')', createdAt: NOW - 3600000, count: 1, cod: 10, dod: 0, price: 10,
            isClosed: false, isCalled: false, barcode: 'A100000001', barcodes: [{ code: 'A100000001', cod: 10, dod: 0, isClosed: false, isDeducted: false, isFromDeletion: false }] } },
        [D]: { [DAY()]: { codDollar: 10, dodDollar: 0, totalCount: 1 } },
        [M]: { [DAY().slice(0, 7)]: { codDollar: 10, dodDollar: 0, totalCount: 1 } }
    };
    dataState.scanHistory = Object.values(clone(lab.store[H]));
    dataState.dailyRevenueData = clone(lab.store[D]); dataState.monthlyRevenueData = clone(lab.store[M]);
    firebaseState.authGeneration++; firebaseState.db = { name: 'price-edit-guard' } as any;
    firebaseState.auth = { currentUser: { uid: 'u', getIdToken: async () => 'tok' } } as any;
    firebaseState.firebaseConfig = { databaseURL: HOST } as any;
    firebaseState.dbRefDailyCollected = ref('zoew_daily_collected_cod_dod') as any;
    dataState.dailyCollectedData = {};
    firebaseState.dbRefHistory = ref(H) as any; firebaseState.dbRefDailyRevenue = ref(D) as any; firebaseState.dbRefMonthlyRevenue = ref(M) as any;
    firebaseState.fb = {
        ref: (_db: any, p = '') => ref(p),
        increment: (n: number) => ({ __inc: n }),
        get: async (r: any) => snap(r, getAt(r.path)),
        update: async (r: any, ups: any) => {
            lab.writes++;
            for (const [k, v] of Object.entries(ups) as any[]) {
                const p = [r.path, k].filter(Boolean).join('/');
                setAt(p, v && typeof v === 'object' && '__inc' in v ? Math.round(((getAt(p) || 0) + v.__inc) * 100) / 100 : v);
            }
        },
        set: async (r: any, v: any) => { lab.writes++; setAt(r.path, v); },
        runTransaction: async (r: any, fn: any) => {
            const prior = getAt(r.path); const next = fn(clone(prior));
            if (next === undefined) return { committed: false, snapshot: snap(r, prior) };
            lab.writes++;
            setAt(r.path, next);
            return { committed: true, snapshot: snap(r, getAt(r.path)) };
        },
        onValue: () => () => {}, off: () => {}
    } as any;
    acceptFixtureSession();
    vi.stubGlobal('fetch', vi.fn(async (inputUrl: any) => {
        const path = decodeURIComponent(new URL(String(inputUrl)).pathname).replace(/^\//, '').replace(/\.json$/, '');
        return new Response(JSON.stringify(getAt(path)), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    (window as any).ZoeErrors = { capture: vi.fn() };
    uiState.activeParentItemId = 'itemI'; uiState.activeEditingBarcode = 'A100000001';
    input('editBcCodInput', '20'); input('editBcDodInput', '0');
});
afterEach(() => {
    firebaseState.authGeneration++;
    vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); delete (window as any).ZoeErrors;
});

async function expectRefused() {
    await saveEditedBarcodePrice();
    await settle();
    expect(lab.writes, 'មិនត្រូវសរសេរទៅ server ទេ').toBe(0);
    expect(getAt(H + '/itemI').barcodes[0].cod).toBe(10);
    expect(money()).toEqual([[10, 1], [10, 1]]);
}

describe('⛔ កែតម្លៃ barcode ៖ ប្រអប់មានលេខខុសទម្រង់ (badInput) មិនត្រូវរក្សាទុកតម្លៃ 0', () => {
    it.each(['editBcCodInput', 'editBcDodInput'] as const)('%s មានលេខខុសទម្រង់ ➜ តម្លៃ barcode និង ledger នៅ 10', async (field) => {
        badInput(field);
        await expectRefused();
    });
});

describe('⛔ កែតម្លៃ barcode ៖ COD/DOD អវិជ្ជមានត្រូវបដិសេធ មិនប្តូរជា 0 ស្ងាត់ៗ (ម្ចាស់យល់ព្រម ២០២៦-១២-១៤)', () => {
    it.each([['editBcCodInput', '-5'], ['editBcDodInput', '-0.5']] as const)('%s = %s ➜ តម្លៃ barcode និង ledger នៅ 10', async (field, value) => {
        input(field, value);
        await expectRefused();
    });
});

describe('⛔ កែតម្លៃ barcode ៖ ការពារ SCAN_MONEY_MAX ដូចប្រអប់ស្កេន និងជួរស្កេន', () => {
    it('លេខ Barcode (885012345678) ចូលប្រអប់ COD ➜ បដិសេធ', async () => {
        input('editBcCodInput', '885012345678');
        await expectRefused();
    });
    it('DOD លើស SCAN_MONEY_MAX ➜ បដិសេធ', async () => {
        input('editBcDodInput', String(SCAN_MONEY_MAX + 1));
        await expectRefused();
    });
    it('ទិសផ្ទុយ ៖ COD 20 ត្រឹមត្រូវ ➜ រក្សាទុក ហើយ ledger ប្រែតាម', async () => {
        await saveEditedBarcodePrice();
        await settle();
        expect(getAt(H + '/itemI').barcodes[0].cod).toBe(20);
        expect(money()).toEqual([[20, 1], [20, 1]]);
    });
});
