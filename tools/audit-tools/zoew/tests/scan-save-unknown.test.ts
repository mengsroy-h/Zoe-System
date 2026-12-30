// ការស្កេនដែលចម្លើយបាត់ ៖ ការសរសេរប្រវត្តិអាចចុះដល់ server តែចម្លើយមិនមក (`txOutcome: 'unknown'`)។ ផ្លូវ v2 (`saveScanOperation()`)
// ទុកលុយនៅ HOLD រហូតដល់ server បញ្ជាក់ ➜ ការនាំចូល ZTO ដែលយឺតមិនបិទ barcode ជំនាន់ថ្មី · ការបិទបន្តប្រៀបពេលកើត barcode ·
// ម៉ោងមិនទុកចិត្ត ➜ គ្មានភស្តុតាង និងគ្មានការសរសេរ។ ផ្លូវ v1 (ledger មុន រួចសង) ត្រូវបានដកចេញនៅ 2.50.331 ព្រោះគ្មានអ្នកហៅ។
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { acceptFixtureSession } from './helpers/accepted-session';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { getFormattedDate } from '../../../../ZoeW/src/core/timezone';
import { addOrUpdateEntry } from '../../../../ZoeW/src/features/scan-action';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { notePendingScan, pendingScanScope, preparePendingScan } from '../../../../ZoeW/src/services/scan-pending';
import { importZtoListRows, markZtoListRowPickedUp } from '../../../../ZoeW/src/features/zto-list-sync';
import { pendingRegistryReleases } from '../../../../ZoeW/src/core/clock';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';

const scanStorageFault = vi.hoisted(() => ({ importTimeout: false, phase: '', hits: 0 }));
vi.mock('../../../../ZoeW/src/core/storage', async (importOriginal) => {
    const actual: any = await importOriginal();
    return { ...actual, appLocalStore: new Proxy(actual.appLocalStore, { get(target, property) {
        const value = Reflect.get(target, property, target);
        if (property !== 'setItem') return typeof value === 'function' ? value.bind(target) : value;
        return (key: string, text: string) => {
            if (scanStorageFault.phase && key.startsWith('zoew_scan_evidence_v2:') && key.endsWith(':' + scanStorageFault.phase)) {
                scanStorageFault.hits++; throw new DOMException('quota', 'QuotaExceededError');
            }
            return target.setItem(key, text);
        };
    } }) };
});
vi.mock('../../../../ZoeW/src/services/network', async (importOriginal) => {
    const actual: any = await importOriginal();
    return { ...actual, withTimeout: (promise: Promise<unknown>, ms: number, message: string) =>
        scanStorageFault.importTimeout && message === 'Save timed out'
            ? Promise.reject(new Error(message)) : actual.withTimeout(promise, ms, message) };
});

const H = 'zoew_scan_history_cod_dod', D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod';
const HOST = 'https://m1-unknown.firebaseio.com';
const NOW = Date.UTC(2026, 9, 24, 2);
const lab = { store: {} as any };
const clone = <V,>(v: V): V => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const parts = (p: string) => p.split('/').filter(Boolean);
const getAt = (p: string) => clone(parts(p).reduce((n: any, k) => n?.[k], lab.store) ?? null);
function setAt(p: string, v: any) {
    const segs = parts(p); const leaf = segs.pop()!; let node = lab.store;
    for (const s of segs) node = node[s] ||= {};
    if (v === null || v === undefined) delete node[leaf];
    else if (v && typeof v === 'object' && '__inc' in v) node[leaf] = Number(node[leaf] || 0) + v.__inc;
    else node[leaf] = clone(v);
}
const ref = (p = '') => ({ path: p, key: parts(p).at(-1) || null, toString: () => HOST + '/' + p });
const snap = (r: any, v: any) => ({ ref: r, key: r.key, val: () => clone(v), exists: () => v !== null && v !== undefined });
const unknown = () => Object.assign(new Error('disconnect'), { txOutcome: 'unknown' });
const DAY = () => getFormattedDate(new Date(NOW));
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
const money = () => [getAt(D + '/' + DAY()), getAt(M + '/' + DAY().slice(0, 7))].map((r) => [r.codDollar, r.totalCount]);

beforeEach(() => {
    firebaseState.serverClockTrusted = true; firebaseState.sessionExpiryCheck = 'live';
    Object.assign(scanStorageFault, { importTimeout: false, phase: '', hits: 0 });
    pendingRegistryReleases.clear(); dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear();
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
    vi.stubGlobal('crypto', webcrypto);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    lab.store = {
        [H]: { itemI: { id: 'itemI', phone: '012000111', scanDate: DAY(), time: '08:00:00 (' + DAY() + ')', createdAt: NOW - 3600000, count: 1, cod: 10, dod: 0, price: 10,
            isClosed: false, isCalled: false, barcode: 'A100000001', barcodes: [{ code: 'A100000001', cod: 10, dod: 0, isClosed: false, isDeducted: false, isFromDeletion: false }] } },
        [D]: { [DAY()]: { codDollar: 10, dodDollar: 0, totalCount: 1 } },
        [M]: { [DAY().slice(0, 7)]: { codDollar: 10, dodDollar: 0, totalCount: 1 } }
    };
    dataState.scanHistory = Object.values(clone(lab.store[H]));
    dataState.dailyRevenueData = clone(lab.store[D]); dataState.monthlyRevenueData = clone(lab.store[M]);
    firebaseState.authGeneration++; firebaseState.db = { name: 'm1', app: { options: { databaseURL: HOST } } } as any;
    firebaseState.serverClockTrusted = true;
    firebaseState.auth = { currentUser: { uid: 'u', getIdToken: async () => 'tok' } } as any;
    firebaseState.firebaseConfig = { databaseURL: HOST } as any;
    firebaseState.dbRefHistory = ref(H) as any; firebaseState.dbRefDailyRevenue = ref(D) as any; firebaseState.dbRefMonthlyRevenue = ref(M) as any;
    firebaseState.fb = {
        ref: (_db: any, p = '') => ref(p),
        increment: (n: number) => ({ __inc: n }),
        get: async (r: any) => snap(r, getAt(r.path)),
        update: async (r: any, ups: any) => {
            for (const [k, v] of Object.entries(ups)) setAt([r.path, k].filter(Boolean).join('/'), v);
        },
        set: async (r: any, v: any) => setAt(r.path, v),
        runTransaction: async (r: any, fn: any) => {
            const prior = getAt(r.path); const next = fn(clone(prior));
            if (next === undefined) return { committed: false, snapshot: snap(r, prior) };
            setAt(r.path, next);
            return { committed: true, snapshot: snap(r, getAt(r.path)) };
        },
        onValue: () => () => {}, off: () => {}
    } as any;
    acceptFixtureSession();
    vi.stubGlobal('fetch', vi.fn(async (input: any) => {
        const path = decodeURIComponent(new URL(String(input)).pathname).replace(/^\//, '').replace(/\.json$/, '');
        return new Response(JSON.stringify(getAt(path)), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    (window as any).ZoeErrors = { capture: vi.fn() };
});
afterEach(() => {
    firebaseState.authGeneration++;
    vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); delete (window as any).ZoeErrors;
});

it('public v2 late import UNKNOWN never closes the replacement barcode after the save deadline', async () => {
    scanStorageFault.importTimeout = true;
    const closedParent = getAt(H + '/itemI'); closedParent.isClosed = true; closedParent.closedAt = NOW - 1;
    closedParent.barcodes[0].isClosed = true; closedParent.barcodes[0].closedAt = NOW - 1;
    setAt(H + '/itemI', closedParent); dataState.scanHistory = [clone(closedParent)];
    ztoState.ztoListSyncInFlight = false;
    ztoState.ztoListSyncResult = { verifiedAt: NOW, verifiedServerAt: NOW, from: DAY(), to: DAY(), signedRows: [],
        rows: [{ barcode: 'X200000002', phone: '012000111', cod: 5, dod: 0, at: DAY() + ' 09:00:00', ztoClosed: true }] } as any;
    vi.stubGlobal('confirm', () => true);
    const run = firebaseState.fb.runTransaction;
    let replacementInstalled = false; let closeAttempts = 0;
    (firebaseState.fb as any).runTransaction = async (r: any, fn: any) => {
        if (r.path === H + '/itemI') {
            const current = getAt(r.path); const next = fn(clone(current));
            if (!replacementInstalled && next?.barcodes.some((b: any) => b.code === 'X200000002')) {
                replacementInstalled = true;
                const replacement = next.barcodes.find((b: any) => b.code === 'X200000002');
                replacement.createdAt++; replacement.isClosed = false; delete replacement.closedAt;
                setAt(r.path, next);
                throw unknown();
            }
            if (replacementInstalled && next?.barcodes.find((b: any) => b.code === 'X200000002')?.isClosed) closeAttempts++;
        }
        return run(r, fn);
    };
    dataState.deletedItems = []; dataState.dailyPickupData = {};
    await importZtoListRows();
    await vi.waitFor(() => expect(replacementInstalled, JSON.stringify(uiState.toasts.map((t: any) => t.msg))).toBe(true), { timeout: 5000 });
    await vi.waitFor(() => expect(createScanEvidenceJournal(localStorage).list(pendingScanScope())[0]?.phase).toBe('hold'), { timeout: 5000 });
    await settle();
    expect(replacementInstalled, 'real scan save reached the injected lost-ack replacement').toBe(true);
    expect(closeAttempts, 'actual late import callback cannot write a close after UNKNOWN').toBe(0);
    expect(getAt(H + '/itemI').barcodes.find((b: any) => b.code === 'X200000002').isClosed).toBe(false);
    expect(money(), 'v2 holds the mismatched provisional row before any financial finalization').toEqual([[10, 1], [10, 1]]);
    expect(getAt('zoew_barcode_registry/X200000002')).toMatchObject({ v: 2, actorUid: 'u', birth: NOW });
    expect(Object.values(getAt('zoew_scan_operations'))).toEqual([expect.objectContaining({ phase: 'prepared' })]);
    expect(createScanEvidenceJournal(localStorage).list(pendingScanScope())).toHaveLength(1);
}, 10000);


it.each(['same', 'local-replacement', 'server-replacement'])('import pickup follow-up fences barcode birth at view and transaction (%s)', async (scenario) => {
    const parent = getAt(H + '/itemI'); parent.barcodes[0].createdAt = NOW;
    setAt(H + '/itemI', parent); dataState.scanHistory = [clone(parent)];
    if (scenario === 'local-replacement') dataState.scanHistory[0].barcodes[0].createdAt++;
    if (scenario === 'server-replacement') { parent.barcodes[0].createdAt++; setAt(H + '/itemI', parent); }
    const result = await markZtoListRowPickedUp('A100000001', undefined, NOW);
    expect(result).toBe(scenario === 'same');
    expect(getAt(H + '/itemI').barcodes[0].isClosed).toBe(scenario === 'same');
    expect(money()).toEqual([[10, 1], [10, 1]]);
});

it('ការរក្សាទុក v2 ទប់ clock មិនទុកចិត្ត មុន evidence និង effects ហើយបន្តក្រោយផ្ទៀង', async () => {
    const before = clone(lab.store);
    const tx = vi.spyOn(firebaseState.fb, 'runTransaction');
    const update = vi.spyOn(firebaseState.fb, 'update');
    firebaseState.serverClockTrusted = false;
    await expect(addOrUpdateEntry('X200000002', '012000111', 5, 0)).rejects.toMatchObject({ code: 'clock_uncertain' });
    expect(lab.store).toEqual(before);
    expect(tx).not.toHaveBeenCalled(); expect(update).not.toHaveBeenCalled();
    expect(createScanEvidenceJournal(localStorage).list(pendingScanScope())).toEqual([]);
    firebaseState.serverClockTrusted = true;
    expect(await addOrUpdateEntry('X200000002', '012000111', 5, 0)).toBe(true);
    expect(getAt(H + '/itemI').barcodes.map((barcode: any) => barcode.code)).toEqual(['A100000001', 'X200000002']);
    expect(money()).toEqual([[15, 2], [15, 2]]);
});

const evidence = (scope = pendingScanScope()) => createScanEvidenceJournal(localStorage).list(scope);
/** ការស្កេនដែលបានយកសោ Barcode រួច ៖ នៅសល់តែរក្សាទុក */
const claimedHandle = () => {
    const handle = preparePendingScan('X200000002', 5, 0, NOW);
    for (const phase of ['claim-pending', 'claimed'] as const) notePendingScan(handle, phase);
    return handle;
};

it.each([['barcode', 'Y200000003', 5, NOW], ['ប្រាក់', 'X200000002', 6, NOW], ['ម៉ោងកំណើត', 'X200000002', 5, NOW + 1]] as const)(
    'ភស្តុតាងស្កេនដែល%sខុសពីអ្វីដែលកំពុងរក្សាទុក ➜ បដិសេធ ដោយមិនប៉ះ Server ហើយភស្តុតាងនៅ', async (_what, code, cod, birth) => {
        const handle = claimedHandle(), before = clone(lab.store);
        const tx = vi.spyOn(firebaseState.fb, 'runTransaction'), update = vi.spyOn(firebaseState.fb, 'update');
        await expect(addOrUpdateEntry(code, '012000111', cod, 0, 'N/A', birth, 0, handle)).rejects.toThrow('identity changed');
        expect([tx.mock.calls.length, update.mock.calls.length, lab.store]).toEqual([0, 0, before]);
        expect(evidence()).toEqual([expect.objectContaining({ barcode: 'X200000002', cod: 5, phase: 'claimed' })]);
    });

it('ភស្តុតាងស្កេនរបស់ហាងមុន ➜ មិនសរសេរក្នុងហាងថ្មី ហើយភស្តុតាងនៅក្រោមហាងដើម', async () => {
    const handle = claimedHandle(), scope = handle.record.scope;
    const options = { databaseURL: 'https://other-shop.firebaseio.com' };
    firebaseState.authGeneration++; firebaseState.db = { name: 'other', app: { options } } as any;
    firebaseState.auth = { currentUser: { uid: 'other', getIdToken: async () => 'tok' } } as any; firebaseState.firebaseConfig = options as any;
    acceptFixtureSession();
    const before = clone(lab.store), tx = vi.spyOn(firebaseState.fb, 'runTransaction'), update = vi.spyOn(firebaseState.fb, 'update');
    expect(await addOrUpdateEntry('X200000002', '012000111', 5, 0, 'N/A', NOW, 0, handle)).toBe('unknown');
    expect([tx.mock.calls.length, update.mock.calls.length, lab.store]).toEqual([0, 0, before]);
    expect([evidence(scope).length, evidence().length]).toEqual([1, 0]);
});

// ភស្តុតាងចុះក្នុងទូរស័ព្ទ **មុន** ជំហាននីមួយៗ ៖ កត់មិនបាន ➜ ជំហាននោះមិនរត់ ➜ គ្មានប្រាក់ដែលគ្មានអ្វីតាមដាន
it.each(['prepared', 'claim-pending', 'claimed', 'save-pending'])('ទូរស័ព្ទកត់ភស្តុតាង «%s» មិនបាន ➜ គ្មានកញ្ចប់ គ្មានប្រាក់', async (phase) => {
    scanStorageFault.phase = phase;
    const answer = await addOrUpdateEntry('X200000002', '012000111', 5, 0).then(value => value, () => 'refused');
    expect([scanStorageFault.hits > 0, answer === true]).toEqual([true, false]);
    expect(getAt(H + '/itemI').barcodes.map((barcode: any) => barcode.code)).toEqual(['A100000001']);
    expect(money()).toEqual([[10, 1], [10, 1]]);
});
