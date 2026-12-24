// ការកែតម្លៃ barcode ៖ ប្រាក់ចូលតែតាម update atomic មួយ (ជួរ admitted ➜ history + increment ថ្ងៃ/ខែ) ដែល rules ទទួលតែពេលជួរនៅ admitted
// ➜ ការផ្ទុកឡើងវិញ · ចម្លើយបាត់ · ឧបករណ៍ផ្សេងនៃគណនីដដែល បញ្ចប់វាម្តងគត់ · marker ចាស់ (protocol មុន) មានផ្លូវចេញម្ចាស់ដោយមិនកែប្រាក់។
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { AskModal } from '../../../../ZoeW/src/app/components/modals/AskModal';
import { modalIsOpen } from '../../../../ZoeW/src/core/modals';
import { ASK_CHANGED_TEXT } from '../../../../ZoeW/src/ui/ask';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { getFormattedDate } from '../../../../ZoeW/src/core/timezone';
import { saveEditedBarcodePrice } from '../../../../ZoeW/src/features/barcode-ops';
import { collectedValueIsMeasurable } from '../../../../ZoeW/src/features/export';
import { resolvePriceOperations } from '../../../../ZoeW/src/features/pending-writes';
import { PRICE_PROTOCOL_V2_TAG, rowOperationActive } from '../../../../ZoeW/src/services/row-operation-lock';
import * as priceOperation from '../../../../ZoeW/src/services/price-operation';
import { withConnectionOwnership } from '../../../../ZoeW/src/services/connection-flow';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { acceptFixtureSession } from './helpers/accepted-session';
import { mount, step, unmount } from './native/react-harness';

const H = 'zoew_scan_history_cod_dod', D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod';
const HOST = 'https://price-resume.firebaseio.com';
const NOW = Date.UTC(2026, 10, 4, 2);
const GRACE = (priceOperation as any).PRICE_RESUME_GRACE_MS ?? 60000;
const resume = () => (priceOperation as any).resumePriceOperations?.();
const lab = { store: {} as any, commitFault: '' as '' | 'lost-landed' | 'lost-not-landed', updates: 0, refusals: 0 };
const clone = <V,>(v: V): V => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const parts = (p: string) => p.split('/').filter(Boolean);
const getAt = (p: string, root = lab.store) => clone(parts(p).reduce((n: any, k) => n?.[k], root) ?? null);
function setAt(p: string, v: any, root = lab.store) {
    const segs = parts(p); const leaf = segs.pop()!; let node = root;
    for (const s of segs) node = node[s] ||= {};
    if (v === null || v === undefined) delete node[leaf]; else node[leaf] = clone(v);
}
const ref = (p = '') => ({ path: p, key: parts(p).at(-1) || null, toString: () => HOST + '/' + p });
const snap = (r: any, v: any) => ({ ref: r, key: r.key, val: () => clone(v), exists: () => v !== null && v !== undefined });
const DAY = () => getFormattedDate(new Date(NOW));
const settle = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setTimeout(r, 0)); };
const money = () => [getAt(D + '/' + DAY()), getAt(M + '/' + DAY().slice(0, 7))].map((r) => [r.codDollar, r.dodDollar, r.totalCount]);
const denied = () => Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' });
const v2Token = 'price_' + PRICE_PROTOCOL_V2_TAG + '0011223344556677';
const legacyToken = 'price_' + '9'.repeat(32);
function input(id: 'editBcCodInput' | 'editBcDodInput', value: string) {
    const el = document.createElement('input');
    el.value = value;
    refTo(id)(el);
}
const marker = (token: string, phase: string, extra: any = {}) => ({ token, actorUid: 'u', code: 'A100000001', slot: '0', birth: NOW - 3600000,
    rowBirth: NOW - 3600000, scanDate: DAY(), priorCod: 10, priorDod: 0, wantCod: 20, wantDod: 0, phase, ...extra });
function row(cod: number, pricePending?: any) {
    return { phone: '012000111', scanDate: DAY(), time: '08:00:00 (' + DAY() + ')', createdAt: NOW - 3600000, count: 1, cod, dod: 0, price: cod,
        isClosed: false, isCalled: false, barcode: 'A100000001', barcodes: [{ code: 'A100000001', cod, dod: 0, createdAt: NOW - 3600000, isClosed: false, isDeducted: false, isFromDeletion: false }],
        ...(pricePending ? { pricePending } : {}) };
}
function seed(itemRow: any, ledger = 10) {
    lab.store = { [H]: { itemI: itemRow }, [D]: { [DAY()]: { codDollar: ledger, dodDollar: 0, totalCount: 1 } },
        [M]: { [DAY().slice(0, 7)]: { codDollar: ledger, dodDollar: 0, totalCount: 1 } } };
    dataState.scanHistory = Object.entries(clone(lab.store[H])).map(([id, value]: any) => ({ ...value, id }));
}
function priceRule(next: any, prior: any) {
    const before = prior?.pricePending, after = next?.pricePending;
    if (before && before.phase !== 'settled' && (!after || after.phase === before.phase)) throw denied();
    if (!after || JSON.stringify(before) === JSON.stringify(after)) return;
    if (after.actorUid !== 'u') throw denied();
    const moves: Record<string, string[]> = { admitted: ['history', 'cancelling'], history: ['settled'], cancelling: ['settled'] };
    if (before && !(moves[before.phase] || []).includes(after.phase)) throw denied();
    if (before && after.phase === 'history' && (next.barcodes[after.slot].cod !== after.wantCod || next.barcodes[after.slot].dod !== after.wantDod)) throw denied();
}
function ledgerRule(store: any) {
    for (const root of [D, M]) for (const record of Object.values(store[root] || {}) as any[]) {
        if (record.codDollar < 0 || record.dodDollar < 0) throw denied();
    }
}

beforeEach(() => {
    localStorage.clear(); localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: HOST }));
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
    vi.stubGlobal('crypto', webcrypto);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    lab.commitFault = ''; lab.updates = 0; lab.refusals = 0;
    seed(row(10));
    dataState.dailyRevenueData = clone(lab.store[D]); dataState.monthlyRevenueData = clone(lab.store[M]);
    dataState.dailyCollectedData = {}; dataState.deletedItems = [];
    firebaseState.authGeneration++; firebaseState.db = { name: 'price-resume' } as any;
    firebaseState.auth = { currentUser: { uid: 'u', getIdToken: async () => 'tok' } } as any;
    firebaseState.firebaseConfig = { databaseURL: HOST } as any;
    firebaseState.isDatabaseConnected = true;
    firebaseState.dbRefDailyCollected = ref('zoew_daily_collected_cod_dod') as any;
    firebaseState.dbRefHistory = ref(H) as any; firebaseState.dbRefDailyRevenue = ref(D) as any; firebaseState.dbRefMonthlyRevenue = ref(M) as any;
    firebaseState.fb = {
        ref: (_db: any, p = '') => ref(p),
        increment: (n: number) => ({ __inc: n }),
        get: async (r: any) => snap(r, getAt(r.path)),
        update: async (r: any, ups: any) => {
            lab.updates++;
            const next = clone(lab.store);
            for (const [k, v] of Object.entries(ups) as any[]) {
                const p = [r.path, k].filter(Boolean).join('/');
                setAt(p, v && typeof v === 'object' && '__inc' in v ? (getAt(p, next) || 0) + v.__inc : v, next);
            }
            try {
                const touched = new Set(Object.keys(ups).map((k: string) => parts([r.path, k].filter(Boolean).join('/'))).filter((p: string[]) => p[0] === H && p[1]).map((p: string[]) => p[1]));
                for (const id of touched) priceRule(next[H]?.[id], lab.store[H]?.[id]);
                ledgerRule(next);
            } catch (error) { lab.refusals++; throw error; }
            if (lab.commitFault === 'lost-not-landed') throw Object.assign(new Error('disconnect'), { txOutcome: 'unknown' });
            lab.store = next;
            if (lab.commitFault === 'lost-landed') throw Object.assign(new Error('disconnect'), { txOutcome: 'unknown' });
        },
        set: async (r: any, v: any) => setAt(r.path, v),
        runTransaction: async (r: any, fn: any) => {
            const prior = getAt(r.path); const next = fn(clone(prior));
            if (next === undefined) return { committed: false, snapshot: snap(r, prior) };
            if (r.path.startsWith(H + '/')) priceRule(next, prior);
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
    vi.stubGlobal('confirm', () => true);
    (window as any).ZoeErrors = { capture: vi.fn() };
    uiState.toasts = [];
    uiState.activeParentItemId = 'itemI'; uiState.activeEditingBarcode = 'A100000001';
    input('editBcCodInput', '20'); input('editBcDodInput', '0');
    (priceOperation as any).priceOperationSeen?.clear?.();
});
afterEach(() => {
    firebaseState.authGeneration++;
    vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); delete (window as any).ZoeErrors;
});

const serverRow = () => getAt(H + '/itemI');
const syncView = () => { dataState.scanHistory = [{ ...serverRow(), id: 'itemI' }]; };
const afterGrace = async () => { await resume(); await settle(); vi.setSystemTime(NOW + GRACE + 1); await resume(); await settle(); syncView(); };

describe('ការកែតម្លៃដែលត្រូវរំខាន បញ្ចប់ដោយស្វ័យប្រវត្តិ ម្តងគត់ (A526)', () => {
    it('reload ក្រោយ admission (v2 · admitted) ➜ ក្រោយ grace App commit ៖ ប្រាក់ +10 ម្តង · settled · ចំណូលយករួចវាស់បាន', async () => {
        seed(row(10, marker(v2Token, 'admitted')));
        expect(collectedValueIsMeasurable()).toBe(false);
        expect(collectedValueIsMeasurable(DAY()), 'ថ្ងៃដែលការកែតម្លៃនៅជាប់ ➜ —').toBe(false);
        expect(collectedValueIsMeasurable(DAY().slice(0, 7)), 'ខែដែលការកែតម្លៃនៅជាប់ ➜ —').toBe(false);
        expect(collectedValueIsMeasurable('2001-01-01'), 'ថ្ងៃផ្សេងមិនប៉ះពាល់ ➜ វាស់បាន').toBe(true);
        expect(collectedValueIsMeasurable('2001-01'), 'ខែផ្សេងមិនប៉ះពាល់ ➜ វាស់បាន').toBe(true);
        await resume(); await settle();
        expect(serverRow().pricePending.phase, 'ក្នុង grace មិនទាន់ប៉ះ').toBe('admitted');
        await afterGrace();
        expect({ cod: serverRow().barcodes[0].cod, phase: serverRow().pricePending?.phase, outcome: serverRow().pricePending?.outcome, money: money() })
            .toEqual({ cod: 20, phase: 'settled', outcome: 'committed', money: [[20, 0, 1], [20, 0, 1]] });
        expect(rowOperationActive(serverRow())).toBe(false);
        expect(collectedValueIsMeasurable()).toBe(true);
        await afterGrace();
        expect(money(), 'ការ resume ម្តងទៀតមិនបូកទ្វេ').toEqual([[20, 0, 1], [20, 0, 1]]);
        expect(uiState.toasts.map((t: any) => t.msg).join(' | ')).toContain('បានបញ្ចប់ការកែតម្លៃដែលនៅរង់ចាំ');
    });

    it('reload ក្រោយ commit (v2 · history · ប្រាក់ចូលរួច) ➜ App settle ដោយមិនបូកម្តងទៀត', async () => {
        const m = marker(v2Token, 'history');
        seed(row(20, m), 20);
        await afterGrace();
        expect({ phase: serverRow().pricePending?.phase, outcome: serverRow().pricePending?.outcome, money: money() })
            .toEqual({ phase: 'settled', outcome: 'committed', money: [[20, 0, 1], [20, 0, 1]] });
    });

    it('reload ក្រោយ cancelling (v2) ➜ settle compensated · ប្រាក់ និងតម្លៃនៅដដែល', async () => {
        seed(row(10, marker(v2Token, 'cancelling')));
        await afterGrace();
        expect({ cod: serverRow().barcodes[0].cod, phase: serverRow().pricePending?.phase, outcome: serverRow().pricePending?.outcome, money: money() })
            .toEqual({ cod: 10, phase: 'settled', outcome: 'compensated', money: [[10, 0, 1], [10, 0, 1]] });
    });

    it('marker របស់គណនីផ្សេង ➜ មិនប៉ះ', async () => {
        seed(row(10, marker(v2Token, 'admitted', { actorUid: 'other' })));
        await afterGrace();
        expect({ phase: serverRow().pricePending.phase, money: money(), updates: lab.updates }).toEqual({ phase: 'admitted', money: [[10, 0, 1], [10, 0, 1]], updates: 0 });
    });

    it('marker ចាស់ (protocol មុន) ➜ resume មិនប៉ះ · ☰ ផ្លូវចេញម្ចាស់ ៖ admitted ➜ រក្សាតម្លៃចាស់ មិនកែប្រាក់ · Sentry money', async () => {
        seed(row(10, marker(legacyToken, 'admitted')), 20);
        await afterGrace();
        expect(serverRow().pricePending.phase).toBe('admitted');
        expect(viewState.priceOperationsStuck).toBe(1);
        expect(await resolvePriceOperations()).toBe(true);
        expect({ cod: serverRow().barcodes[0].cod, phase: serverRow().pricePending?.phase, outcome: serverRow().pricePending?.outcome, money: money() })
            .toEqual({ cod: 10, phase: 'settled', outcome: 'compensated', money: [[20, 0, 1], [20, 0, 1]] });
        expect((window as any).ZoeErrors.capture.mock.calls.map((call: any[]) => [call[1].zone, call[1].context, call[1].protocol, call[1].choice]))
            .toEqual([['money', 'settleStuckPriceOperations', 'legacy', 'compensated']]);
    });

    it('⛔ ☰ ផ្លូវចេញម្ចាស់ សួរក្នុង App ៖ ត្រឡប់ក្រោយ ➜ មិនប៉ះ · ឧបករណ៍ផ្សេងបញ្ចប់រួចពេលផ្ទាំងសួរបើក ➜ ប្រាប់ថាទិន្នន័យប្តូរ · យល់ព្រម ➜ បញ្ចប់', async () => {
        seed(row(10, marker(legacyToken, 'admitted')), 20);
        await afterGrace();
        resetServerClock(); acceptServerClockOffset(0, null, false);
        firebaseState.sessionExpiryCheck = 'live';
        const native = vi.fn(() => true);
        vi.stubGlobal('confirm', native);
        mount(createElement(AskModal));
        const answer = async (id: string, meanwhile = () => {}) => {
            uiState.toasts = [];
            const run = resolvePriceOperations();
            await vi.waitFor(() => expect(modalIsOpen('askModal')).toBe(true));
            step(() => {});
            expect(uiState.askQuestion?.text).toContain('បញ្ចប់ការកែតម្លៃដែលជាប់ 1?');
            meanwhile();
            step(() => document.getElementById(id)!.click());
            return [await run, serverRow().pricePending.phase];
        };
        try {
            expect(await answer('askCancelBtn')).toEqual([false, 'admitted']);
            expect(await answer('askYesBtn', () => { dataState.scanHistory = [{ ...row(10), id: 'itemI' }] as any; })).toEqual([false, 'admitted']);
            expect(uiState.toasts.map((t: any) => t.msg)).toEqual([ASK_CHANGED_TEXT]);
            syncView();
            expect(await answer('askYesBtn')).toEqual([true, 'settled']);
            expect(native).not.toHaveBeenCalled();
        } finally { unmount(); resetServerClock(); }
    });

    it('marker ចាស់ history ➜ ផ្លូវចេញ settle committed (rules មិនឲ្យត្រឡប់) មិនកែប្រាក់', async () => {
        seed(row(20, marker(legacyToken, 'history')), 10);
        await afterGrace();
        expect(await resolvePriceOperations()).toBe(true);
        expect({ cod: serverRow().barcodes[0].cod, phase: serverRow().pricePending?.phase, outcome: serverRow().pricePending?.outcome, money: money() })
            .toEqual({ cod: 20, phase: 'settled', outcome: 'committed', money: [[10, 0, 1], [10, 0, 1]] });
    });
});

describe('ការកែតម្លៃផ្ទាល់ ៖ ប្រាក់តាម commit atomic តែមួយ (A526)', () => {
    it('ជោគជ័យ ៖ ប្រាក់ +10 ម្តង · settled · update តែមួយដែលមានទាំងជួរ និង increment', async () => {
        await saveEditedBarcodePrice(); await settle();
        expect({ cod: serverRow().barcodes[0].cod, phase: serverRow().pricePending?.phase, money: money(), updates: lab.updates })
            .toEqual({ cod: 20, phase: 'settled', money: [[20, 0, 1], [20, 0, 1]], updates: 1 });
        expect(uiState.toasts.map((t: any) => t.msg).join(' | ')).toContain('ជោគជ័យ');
        const shown: any = dataState.scanHistory[0];
        expect({ id: shown.id, cod: shown.barcodes[0].cod, phase: shown.pricePending?.phase, locked: rowOperationActive(shown) }, 'អេក្រង់បង្ហាញជួរចុងក្រោយ ដោយមិនរង់ចាំ listener')
            .toEqual({ id: 'itemI', cod: 20, phase: 'settled', locked: false });
    });

    it('ចម្លើយបាត់ ប៉ុន្តែ commit ចុះ ➜ អាន server ឃើញ history ➜ បញ្ចប់ · ប្រាក់ម្តង', async () => {
        lab.commitFault = 'lost-landed';
        await saveEditedBarcodePrice(); await settle();
        expect({ phase: serverRow().pricePending?.phase, money: money() }).toEqual({ phase: 'settled', money: [[20, 0, 1], [20, 0, 1]] });
    });

    it('ចម្លើយនៃការដាក់សោបាត់ ➜ សាក្សីទទួលតែសោរបស់ប្រតិបត្តិការនេះ (ជួរមុន · សោអ្នកផ្សេង · ជំហានផ្សេង ➜ មិនមែនភស្តុតាង)', async () => {
        const raw = firebaseState.fb as any, run = raw.runTransaction, seen: any[] = [];
        raw.runTransaction = async (target: any, update: any, options: any) => {
            const prior = getAt(target.path), result = await run(target, update, options);
            if (target.path === H + '/itemI' && !seen.length) {
                const mine = getAt(target.path), change = (patch: any) => ({ ...mine, pricePending: { ...mine.pricePending, ...patch } });
                seen.push(...[mine, prior, null, change({ token: 'price_' + '8'.repeat(32) }), change({ phase: 'history' }), change({ wantCod: 21 })]
                    .map((value) => update.txOutcomeWitness(value)));
            }
            return result;
        };
        await saveEditedBarcodePrice(); await settle();
        expect(seen).toEqual(['applied', null, null, null, null, null]);
        expect(money()).toEqual([[20, 0, 1], [20, 0, 1]]);
    });

    it('ចម្លើយបាត់ ហើយ commit មិនចុះ ➜ សោនៅ (⏳ App បញ្ចប់ខ្លួនឯង) · ប្រាក់មិនប្រែ ➜ resume ក្រោយ grace commit ម្តង', async () => {
        lab.commitFault = 'lost-not-landed';
        await saveEditedBarcodePrice(); await settle();
        expect({ phase: serverRow().pricePending?.phase, money: money() }).toEqual({ phase: 'admitted', money: [[10, 0, 1], [10, 0, 1]] });
        expect(uiState.toasts.map((t: any) => t.msg).join(' | ')).toContain('App នឹងបញ្ចប់ដោយស្វ័យប្រវត្តិ');
        lab.commitFault = '';
        syncView();
        await afterGrace();
        expect({ cod: serverRow().barcodes[0].cod, phase: serverRow().pricePending?.phase, money: money() })
            .toEqual({ cod: 20, phase: 'settled', money: [[20, 0, 1], [20, 0, 1]] });
    });

    it('ការដកលើសចំណូលថ្ងៃ ➜ មិនផ្ញើ commit · បោះបង់ (compensated) · តម្លៃ និងប្រាក់នៅដដែល · សារប្រាប់ថ្ងៃ', async () => {
        seed(row(10), 3);
        input('editBcCodInput', '0');
        await saveEditedBarcodePrice(); await settle();
        expect({ cod: serverRow().barcodes[0].cod, phase: serverRow().pricePending?.phase, outcome: serverRow().pricePending?.outcome, money: money(), refusals: lab.refusals })
            .toEqual({ cod: 10, phase: 'settled', outcome: 'compensated', money: [[3, 0, 1], [3, 0, 1]], refusals: 0 });
        expect(uiState.toasts.map((t: any) => t.msg).join(' | ')).toContain(DAY());
        const shown: any = dataState.scanHistory[0];
        expect({ cod: shown.barcodes[0].cod, locked: rowOperationActive(shown) }, 'ការកែដែលបោះបង់ ➜ ជួរលើអេក្រង់ដោះសោ').toEqual({ cod: 10, locked: false });
    });

    it('commit ដែលជួរបានចេញពី admitted (ឧបករណ៍ផ្សេងនៃគណនីដដែលបញ្ចប់រួច) ត្រូវបដិសេធ ➜ មិនបូកទ្វេ', async () => {
        seed(row(10, marker(v2Token, 'admitted')));
        const handle = (await import('../../../../ZoeW/src/services/row-operation-lock')).priceOperationFromRow('itemI', serverRow())!;
        const [first, second] = await Promise.all([priceOperation.commitPriceOperation(handle, () => true), priceOperation.commitPriceOperation(handle, () => true)]);
        expect({ first, second, money: money(), refusals: lab.refusals, updates: lab.updates })
            .toEqual({ first: 'committed', second: 'committed', money: [[20, 0, 1], [20, 0, 1]], refusals: 1, updates: 2 });
        expect(await priceOperation.commitPriceOperation(handle, () => true), 'ការ commit ក្រោយ history មិនផ្ញើទៀត').toBe('committed');
        expect({ money: money(), updates: lab.updates }).toEqual({ money: [[20, 0, 1], [20, 0, 1]], updates: 2 });
    });

    it('ledger ដែលមាន float noise ពី increment មុន (0.009999999999999787) ➜ កែ 0.01 ➜ 0 ៖ commit ចុះ · ledger = 0 ពិតប្រាកដ · rules (≥ 0) ទទួល', async () => {
        const noisy = 5 + (0.01 - 5);
        expect(noisy).toBeLessThan(0.01);
        seed(row(0.01), noisy);
        input('editBcCodInput', '0');
        await saveEditedBarcodePrice(); await settle();
        expect({ cod: serverRow().barcodes[0].cod, outcome: serverRow().pricePending?.outcome, day: getAt(D + '/' + DAY()).codDollar,
            month: getAt(M + '/' + DAY().slice(0, 7)).codDollar, refusals: lab.refusals })
            .toEqual({ cod: 0, outcome: 'committed', day: 0, month: 0, refusals: 0 });
    });
});

// resume ត្រូវរង់ចាំ recovery របស់ journal សម្រេចការសរសេរចាស់សិន។ `recoveryState` គ្មានអ្នកផ្តល់ក្នុង SDK ផលិតកម្ម ➜ ការរង់ចាំនោះមិនដែលរត់ ៖
// តេស្តនេះប្រើស្រទាប់ផលិតកម្ម (`withConnectionOwnership`) និង journal ពិត ⛔ មិនផ្តល់ `recoveryState` ក្លែងក្លាយ។
describe('ការកែតម្លៃដែលនៅរង់ចាំ មិនប៉ះ server មុន recovery របស់ journal ចប់', () => {
    const RECEIPTS = 'zoew_write_receipts/';
    const plain = () => ({ ...(firebaseState.fb as any) });
    function boot(raw: any) {
        const app = { options: { databaseURL: HOST } }, db = { app } as any;
        const auth = { app, currentUser: { uid: 'u', getIdToken: async () => 'tok' } } as any;
        const fb = withConnectionOwnership({ ...raw, getAuth: () => auth, getDatabase: () => db, deleteApp: async () => {} }) as any;
        fb.getAuth(app); fb.getDatabase(app);
        Object.assign(firebaseState, { fb, auth, db, firebaseConfig: app.options, isDatabaseInitialized: true, isInitializingFirebase: false,
            firebaseSdkUnavailable: false, sessionExpiryCheck: 'live', authLoginOperation: null });
        acceptFixtureSession();
        resetServerClock(); acceptServerClockOffset(0, null, false);
        return { fb, db, app };
    }
    // grace ផុតមុន recovery ចាប់ផ្តើម ៖ ការលោតម៉ោងក្នុង recovery ធ្វើឲ្យ clock operation ពន្យារវា (`vi.waitFor` ក៏រុញ Date ក្លែងក្លាយដែរ)
    // ⛔ មិន `await resume()` ៖ commit ដែលរង់ចាំ recovery មិនចប់ទេ ➜ តេស្តត្រូវឃើញការអាន មិនមែនជាប់គាំង
    const kick = async () => { void Promise.resolve(resume()).catch(() => {}); await settle(); };
    const waited = async (ms: number) => {
        seed(row(10, marker(v2Token, 'admitted')));
        await kick();
        vi.setSystemTime(Date.now() + ms + 1);
    };
    afterEach(() => resetServerClock());
    const journalRows = () => Object.keys(localStorage).filter((name) => name.startsWith('zoew_connection_writes_v1:'));
    async function interruptedWrite() {
        const raw = plain();
        let sent = false;
        const first = boot({ ...raw, update: () => { sent = true; return new Promise(() => {}); } });
        first.fb.set(first.fb.ref(first.db, 'zoew_settings/exchange_rate'), 4200).catch(() => {});
        await vi.waitFor(() => expect(sent).toBe(true));
        await first.fb.deleteApp(first.app);
        expect(journalRows().length, 'ការសរសេរដែលត្រូវកាត់ នៅក្នុង journal').toBe(1);
        return raw;
    }
    function watchReads(receipt: () => Promise<any>) {
        const served = globalThis.fetch as any;
        const reads: string[] = [];
        vi.stubGlobal('fetch', async (url: any, init?: any) => {
            const path = decodeURIComponent(new URL(String(url)).pathname).replace(/^\//, '');
            reads.push(path);
            if (path.startsWith(RECEIPTS)) return new Response(JSON.stringify(await receipt()), { status: 200, headers: { 'content-type': 'application/json' } });
            return served(url, init);
        });
        return () => reads.filter((path) => path.startsWith(H));
    }

    it('recovery កំពុងរត់ ➜ មិនអាន មិនផ្ញើ · recovery ចប់ ➜ commit ម្តងគត់', async () => {
        await waited(GRACE);
        const raw = await interruptedWrite();
        let answer!: (value: any) => void, asked = 0;
        const receipt = new Promise((resolve) => { answer = resolve; });
        const rowReads = watchReads(() => { asked++; return receipt; });
        const second = boot(raw);
        second.fb.set(second.fb.ref(second.db, 'zoew_settings/shop'), 1).catch(() => {});
        await vi.waitFor(() => expect(asked, 'recovery កំពុងសួរ receipt').toBe(1));
        lab.updates = 0;
        await kick();
        expect({ reads: rowReads(), updates: lab.updates, phase: serverRow().pricePending.phase, money: money() })
            .toEqual({ reads: [], updates: 0, phase: 'admitted', money: [[10, 0, 1], [10, 0, 1]] });
        answer(null);
        await vi.waitFor(() => expect(journalRows()).toEqual([]));
        expect(getAt('zoew_settings/exchange_rate'), 'recovery ផ្ញើការសរសេរចាស់ឡើងវិញ').toBe(4200);
        await kick();
        expect({ reads: rowReads().length > 0, phase: serverRow().pricePending?.phase, outcome: serverRow().pricePending?.outcome, money: money() })
            .toEqual({ reads: true, phase: 'settled', outcome: 'committed', money: [[20, 0, 1], [20, 0, 1]] });
    });

    it('Supabase ៖ ស្រទាប់ផលិតកម្មឆ្លើយស្ថានភាព recovery របស់ adapter · គ្មាន journal ➜ មិនរារាំង', () => {
        const state = { blocked: 1, recovering: false, pending: 2 };
        const fb = withConnectionOwnership({ __supabase: true }) as any;
        expect(fb.recoveryState({ recoveryState: () => state })).toBe(state);
        expect(fb.recoveryState({})).toMatchObject({ blocked: 0, recovering: false });
    });

    it('recovery ជាប់ (blocked) ➜ មិនអាន មិនផ្ញើ ប៉ុន្តែផ្លូវចេញម្ចាស់នៅតែបង្ហាញ', async () => {
        await waited((priceOperation as any).PRICE_EXIT_GRACE_MS);
        const raw = await interruptedWrite();
        const rowReads = watchReads(async () => ({ uid: 'u', hash: 'f'.repeat(64), at: NOW }));
        const second = boot(raw);
        await second.fb.set(second.fb.ref(second.db, 'zoew_settings/shop'), 1).catch(() => {});
        lab.updates = 0;
        await kick();
        expect({ reads: rowReads(), updates: lab.updates, phase: serverRow().pricePending.phase, money: money(), stuck: viewState.priceOperationsStuck })
            .toEqual({ reads: [], updates: 0, phase: 'admitted', money: [[10, 0, 1], [10, 0, 1]], stuck: 1 });
    });
});
