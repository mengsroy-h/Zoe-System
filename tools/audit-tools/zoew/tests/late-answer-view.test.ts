/**
 * ⛔ ចម្លើយយឺត (A875–A878) ៖ រវាងពេលចុច និងពេល Server ឆ្លើយ ទិន្នន័យអាចប្តូរពីឧបករណ៍ផ្សេង ហើយអ្នកប្រើអាចចាកចេញពីផ្ទាំង។
 *    A875 ៖ ការបដិសេធយឺតមិនសរសេរស្ថានភាពចាស់លើទិដ្ឋភាពថ្មីពី Server។
 *    A876 ៖ ចម្លើយយឺតមិនបើក ឬបិទផ្ទាំងដោយខ្លួនឯង · ការស្តារបើកធុងសំរាមភ្លាម ហើយជួរនោះបង្ហាញថាកំពុងស្តារ។
 *    A877 ៖ បញ្ជីកញ្ចប់ និងផ្ទាំងផ្ទៀងមុនដកដែលបើកនៅ ប្តូរតាម Server។
 *    A878 ៖ ចុចរក្សាទុក ២ ដង = រក្សាទុកម្តង ហើយសារមិនផ្ទុយពីការពិត · កញ្ចប់ដែលលែងមានត្រូវប្រាប់។
 */
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fields = vi.hoisted(() => ({} as Record<string, string>));
vi.mock('../../../../ZoeW/src/app/refs', async (original) => {
    const real: any = await original();
    return { ...real, fieldValue: (name: string) => fields[name] || '', setFieldValue: (name: string, value: string) => { fields[name] = value; }, focusField: () => {}, fieldHasBadInput: () => false };
});

import { acceptFixtureSession } from './helpers/accepted-session';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { MODAL_IDS, modalIsOpen, registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { dbListenerFailedPaths, dbListenerPendingPaths, DB_LISTENER_KEY_HISTORY } from '../../../../ZoeW/src/core/text';
import { cleanupInFlight, cleanupJournalLive, releaseCleanupJournalLive } from '../../../../ZoeW/src/domain/cleanup';
import { pickupBarcodeKey } from '../../../../ZoeW/src/domain/pickup';
import { applyBarcodeCloseChange, closeEditBarcodeModal, openEditBarcodePriceModal, openViewListModal, removeSingleBarcode, saveEditedBarcodePrice } from '../../../../ZoeW/src/features/barcode-ops';
import { deleteSingleItem, openCallMarkModal, openEditModal, saveEditedPhone, setCallMark, toggleCloseStatus } from '../../../../ZoeW/src/features/entry-ops';
import { assignLockerToEntry } from '../../../../ZoeW/src/features/locker-assign';
import { executePermanentDelete, executeRestoreItem, promptPermanentDelete, restoreInFlight } from '../../../../ZoeW/src/features/restore';
import { showScannedRemovalPreview } from '../../../../ZoeW/src/features/scan-remove';
import { openRecentlyDeletedModal, promptRestoreDeletedItem } from '../../../../ZoeW/src/features/trash';
import { debouncedRenderAfterHistorySync } from '../../../../ZoeW/src/services/network';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import { activeRestoreClaims } from '../../../../ZoeW/src/domain/restore-claim';
import { buildLockerBarcodeIndex } from '../../../../ZoeW/src/domain/locker-index';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const PICKUP = 'zoew_daily_pickup_cod_dod';
const DAY = '2026-11-20';
const MONTH = DAY.slice(0, 7);
const NOW = Date.UTC(2026, 10, 20, 5);
const HOST = 'https://late-answer.firebaseio.com';
const lab = { store: {} as Record<string, any> };
const clone = <T,>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
const split = (path: string) => String(path || '').split('/').filter(Boolean);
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
        if (value === null) continue;
        out[key] = value;
        keys++;
    }
    return keys ? out : null;
}
function setAt(path: string, value: any) {
    const parts = split(path);
    let cur: any = lab.store;
    for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]] && typeof cur[parts[i]] === 'object' ? cur[parts[i]] : (cur[parts[i]] = {});
    const next = prune(clone(value));
    if (next === null) delete cur[parts[parts.length - 1]]; else cur[parts[parts.length - 1]] = next;
    lab.store = prune(lab.store) || {};
}

type Gate = { kind: string; prefix: string; wait: Promise<void>; hits: number; skip: number };
const gates: Gate[] = [];
// ទប់សំណើ (tx · read · update) មុនវាទៅដល់ Server ឬចម្លើយ (reply) ក្រោយ Server សរសេររួច រហូតដល់ release() · `skip` = ចំនួនដំបូងដែលឲ្យឆ្លង
function hold(kind: 'tx' | 'read' | 'update' | 'reply', prefix: string, skip = 0) {
    let open: () => void = () => {};
    const gate: Gate = { kind, prefix, wait: new Promise<void>((resolve) => { open = resolve; }), hits: 0, skip };
    gates.push(gate);
    return { hits: () => gate.hits, release: async () => { gates.splice(gates.indexOf(gate), 1); open(); await settle(); } };
}
async function pass(kind: string, path: string) {
    for (const gate of [...gates]) if (gate.kind === kind && path.startsWith(gate.prefix)) {
        if (gate.skip-- > 0) continue;
        gate.hits++;
        await gate.wait;
    }
}
const settle = async (n = 80) => { for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const makeRef = (path = '') => ({ path: split(path).join('/'), key: split(path).pop() || null, toString: () => HOST + '/' + split(path).join('/') });
const snap = (ref: any, value: any) => ({ key: ref.key, ref, val: () => clone(value), exists: () => value !== null && value !== undefined });
const sent: string[] = [];
function makeFb() {
    return {
        ref: (_db: any, path = '') => makeRef(path),
        increment: (n: number) => ({ __inc: n }),
        get: async (ref: any) => { await pass('read', ref.path); return snap(ref, getAt(ref.path)); },
        update: async (ref: any, updates: any) => {
            await pass('update', ref.path || Object.keys(updates)[0]);
            for (const key of Object.keys(updates)) {
                const path = [ref.path, key].filter(Boolean).join('/');
                const value = updates[key];
                setAt(path, value && typeof value === 'object' && value.__inc !== undefined ? (Number(getAt(path)) || 0) + value.__inc : value);
            }
        },
        set: async (ref: any, value: any) => { setAt(ref.path, value); },
        runTransaction: async (ref: any, updater: any) => {
            sent.push(ref.path);
            await pass('tx', ref.path);
            const prior = getAt(ref.path);
            const proposed = updater(clone(prior));
            if (proposed === undefined) return { committed: false, snapshot: snap(ref, prior) };
            setAt(ref.path, proposed);
            const committed = getAt(ref.path);
            await pass('reply', ref.path);
            return { committed: true, snapshot: snap(ref, committed) };
        },
        onValue: () => () => {},
        off: () => {}
    };
}
const barcode = (code: string, cod: number, extra: any = {}) => ({ code, time: '08:00:00 (' + DAY + ')', cod, dod: 0, locker: 'N/A', isClosed: false, isDeducted: false, isFromDeletion: false, src: 'sheet', createdAt: NOW - 600000, ...extra });
function parcel(id: string, phone: string, codes: string[], extra: any = {}) {
    const barcodes = codes.map((code, i) => barcode(code, 10 + i));
    const cod = barcodes.reduce((sum, b) => sum + b.cod, 0);
    return { id, phone, scanDate: DAY, time: barcodes[0].time, createdAt: NOW - 600000, count: codes.length, cod, dod: 0, price: cod, isClosed: false, isCalled: false, barcode: codes[0], barcodes, ...extra };
}
const closedParcel = (id: string, phone: string, codes: string[]) => {
    const row = parcel(id, phone, codes, { isClosed: true, closedAt: NOW - 60000 });
    row.barcodes = row.barcodes.map((b) => ({ ...b, isClosed: true, closedAt: NOW - 60000 }));
    return row;
};
// រូបភាពពេញពី Server ៖ listener ជំនួស object គ្រប់ជួរ
function serverSnapshot() {
    dataState.scanHistory = Object.entries(getAt(HISTORY) || {}).map(([id, row]: any) => ({ ...clone(row), id }));
    dataState.deletedItems = Object.entries(getAt(TRASH) || {}).map(([id, row]: any) => ({ ...clone(row), id }));
}
function seed(rows: any[]) {
    const count = rows.reduce((sum, row) => sum + row.count, 0), cod = rows.reduce((sum, row) => sum + row.cod, 0);
    lab.store = {
        zoew_restore_policy: { shop: { v: 1, mode: 'local', scope: HOST, branch: '', epoch: 1 } },
        [HISTORY]: Object.fromEntries(rows.map((row) => [row.id, clone(row)])),
        [DAILY]: { [DAY]: { codDollar: cod, dodDollar: 0, totalCount: count } },
        [MONTHLY]: { [MONTH]: { codDollar: cod, dodDollar: 0, totalCount: count } }
    };
    const closed = rows.flatMap((row) => row.barcodes.filter((b: any) => b.isClosed).map((b: any) => [pickupBarcodeKey(b.code), row.phone]));
    if (closed.length) lab.store[PICKUP] = { [DAY]: { packagesPickedUp: closed.length, pickedUpBarcodes: Object.fromEntries(closed), pickedUpPhones: { [rows[0].phone]: closed.length } } };
    dataState.dailyRevenueData = clone(lab.store[DAILY]);
    dataState.monthlyRevenueData = clone(lab.store[MONTHLY]);
    dataState.dailyPickupData = clone(lab.store[PICKUP] || {});
    dataState.dailyCollectedData = {};
    serverSnapshot();
}
const row = (id: string): any => dataState.scanHistory.find((item: any) => item.id === id);
const texts = () => uiState.toasts.map((toast: any) => toast.msg);
const listed = () => (uiState.viewListView || []).map((b: any) => b.code + (b.closed ? ' closed' : ' open'));
const syncTick = async () => { debouncedRenderAfterHistorySync(); await new Promise((resolve) => setTimeout(resolve, 160)); await settle(5); };

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.stubGlobal('crypto', webcrypto);
    localStorage.clear();
    localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: HOST }));
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/TEST/exec?code={barcode}' }));
    gates.length = 0;
    sent.length = 0;
    Object.keys(fields).forEach((key) => { delete fields[key]; });
    cleanupInFlight.clear();
    cleanupJournalLive.clear();
    activeRestoreClaims.clear();
    restoreInFlight.clear();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    dataState.cleanupResumeInFlight = false;
    uiState.toasts = [];
    uiState.modalStack = [];
    uiState.modalDisplay = {};
    uiState.activeParentItemId = null;
    uiState.viewListView = null;
    uiState.pendingScannedRemoval = null;
    uiState.scanRemoveInFlight = null;
    uiState.deletedSearchQuery = '';
    MODAL_IDS.filter((id) => id !== 'askModal').forEach((id) => registerModalMeta(id, {}));
    firebaseState.authGeneration++;
    firebaseState.db = { name: 'late-answer', app: { options: { databaseURL: HOST } } } as any;
    firebaseState.fb = makeFb() as any;
    firebaseState.firebaseConfig = { databaseURL: HOST } as any;
    firebaseState.auth = { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } } as any;
    acceptFixtureSession();
    Object.assign(firebaseState, { isDatabaseInitialized: true, isDatabaseConnected: true, sessionExpiryCheck: 'live', serverClockTrusted: true, hasEverConnectedToDatabase: true, dbListenersFailed: false, serverTimeOffsetMs: 0 });
    firebaseState.dbRefHistory = makeRef(HISTORY) as any;
    firebaseState.dbRefDeleted = makeRef(TRASH) as any;
    firebaseState.dbRefDailyRevenue = makeRef(DAILY) as any;
    firebaseState.dbRefMonthlyRevenue = makeRef(MONTHLY) as any;
    firebaseState.dbRefDailyPickup = makeRef(PICKUP) as any;
    firebaseState.dbRefDailyCollected = makeRef('zoew_daily_collected_cod_dod') as any;
    firebaseState.dbLivenessProbe = Promise.resolve(null) as any;
    (window as any).ZoeErrors = { capture: vi.fn() };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('alert', vi.fn());
    vi.stubGlobal('fetch', async (url: string) => {
        const path = decodeURIComponent(new URL(String(url)).pathname).replace(/^\//, '').replace(/\.json$/, '');
        await pass('read', path);
        return new Response(JSON.stringify(getAt(path)), { status: 200 });
    });
});

afterEach(() => {
    firebaseState.authGeneration++;
    firebaseState.isDatabaseConnected = false;
    firebaseState.db = null;
    firebaseState.dbLivenessProbe = null as any;
    clearTimeout(dataState.cleanupSweepTimer as any);
    dataState.cleanupSweepTimer = null;
    dataState.cleanupSweepVisited.clear();
    for (const id of cleanupJournalLive.keys()) releaseCleanupJournalLive(id);
    MODAL_IDS.forEach((id) => unregisterModalMeta(id));
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete (window as any).ZoeErrors;
});

// ឧបករណ៍ផ្សេងបិទកញ្ចប់លើ Server
function otherDeviceCloses(id: string, codes: string[]) {
    const current = getAt(HISTORY + '/' + id);
    current.barcodes = Object.values(current.barcodes).map((b: any) => (codes.includes(b.code) ? { ...b, isClosed: true, closedAt: NOW + 5, closedBy: 'other' } : b));
    current.isClosed = current.barcodes.every((b: any) => b.isClosed);
    if (current.isClosed) current.closedAt = NOW + 5;
    setAt(HISTORY + '/' + id, current);
}

describe('A875 · ការបដិសេធយឺត មិនសរសេរស្ថានភាពចាស់លើទិដ្ឋភាពថ្មីពី Server', () => {
    it('បិទទាំងបញ្ជី ៖ ឧបករណ៍ផ្សេងបិទមុន ➜ រូបភាពថ្មីនៅដដែល', async () => {
        seed([parcel('p1', '0961000001', ['A1', 'A2'])]);
        const tx = hold('tx', HISTORY + '/p1');
        const closing = toggleCloseStatus('p1');
        await settle();
        expect(tx.hits()).toBe(1);
        otherDeviceCloses('p1', ['A1', 'A2']);
        serverSnapshot();
        await tx.release();
        await closing;
        expect(texts().some((t) => /មិនត្រូវបានរក្សាទុក/.test(t))).toBe(true);
        expect(row('p1').isClosed).toBe(true);
        expect(row('p1').barcodes.map((b: any) => [b.isClosed, b.closedBy])).toEqual([[true, 'other'], [true, 'other']]);
    });

    it('បិទមួយ Barcode ៖ ឧបករណ៍ផ្សេងបិទ Barcode ដដែលមុន ➜ រូបភាពថ្មីនៅដដែល', async () => {
        seed([parcel('p1', '0961000001', ['A1', 'A2'])]);
        openViewListModal('p1');
        const tx = hold('tx', HISTORY + '/p1');
        const closing = applyBarcodeCloseChange('p1', 'A1', true, {});
        await settle();
        expect(tx.hits()).toBe(1);
        otherDeviceCloses('p1', ['A1']);
        serverSnapshot();
        await tx.release();
        await closing;
        expect(row('p1').barcodes.map((b: any) => [b.code, b.isClosed, b.closedBy])).toEqual([['A1', true, 'other'], ['A2', false, undefined]]);
        expect(row('p1').isClosed).toBe(false);
    });

    it('control ៖ គ្មានរូបភាពថ្មី ➜ ការបដិសេធត្រឡប់ស្ថានភាពដើម (បញ្ជី និង Barcode)', async () => {
        for (const whole of [true, false]) {
            seed([parcel('p1', '0961000001', ['A1', 'A2'])]);
            const tx = hold('tx', HISTORY + '/p1');
            const closing = whole ? toggleCloseStatus('p1') : applyBarcodeCloseChange('p1', 'A1', true, {});
            await settle();
            expect(row('p1').barcodes[0].isClosed).toBe(true);
            otherDeviceCloses('p1', ['A1', 'A2']);
            await tx.release();
            await closing;
            expect(row('p1').isClosed).toBe(false);
            expect(row('p1').barcodes.map((b: any) => b.isClosed)).toEqual([false, false]);
        }
    });

    it('សម្គាល់ការហៅ ៖ ជួរជាប់សោតម្លៃ ហើយឧបករណ៍ផ្សេងសម្គាល់ថ្មី ➜ ការសម្គាល់ថ្មីនៅដដែល', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        openCallMarkModal('p1');
        const tx = hold('tx', HISTORY + '/p1');
        const marking = setCallMark('no-answer');
        await settle();
        setAt(HISTORY + '/p1', { ...getAt(HISTORY + '/p1'), callMark: 'wrong-number', callMarkTime: NOW + 9, clearClaim: { token: 'x' } });
        serverSnapshot();
        await tx.release();
        await marking;
        expect([row('p1').callMark, row('p1').callMarkTime]).toEqual(['wrong-number', NOW + 9]);
    });

    it('control ៖ សម្គាល់ការហៅត្រូវបដិសេធ គ្មានរូបភាពថ្មី ➜ ត្រឡប់ការសម្គាល់ដើម', async () => {
        seed([parcel('p1', '0961000001', ['A1'], { callMark: 'no-connect', callMarkTime: NOW - 500 })]);
        openCallMarkModal('p1');
        const tx = hold('tx', HISTORY + '/p1');
        const marking = setCallMark('no-answer');
        await settle();
        expect(row('p1').callMark).toBe('no-answer');
        setAt(HISTORY + '/p1', { ...getAt(HISTORY + '/p1'), clearClaim: { token: 'x' } });
        await tx.release();
        await marking;
        expect([row('p1').callMark, row('p1').callMarkTime]).toEqual(['no-connect', NOW - 500]);
    });

    it('ដក ១ Barcode ៖ ចម្លើយមកក្រោយឧបករណ៍ផ្សេងបិទ Barcode ដែលនៅសល់ ➜ រូបភាពថ្មីនៅដដែល', async () => {
        seed([parcel('p1', '0961000001', ['A1', 'A2'])]);
        const reply = hold('reply', HISTORY + '/p1', 1);
        const removing = removeSingleBarcode('p1', 'A1');
        await settle();
        expect(reply.hits()).toBe(1);
        otherDeviceCloses('p1', ['A2']);
        serverSnapshot();
        await reply.release();
        expect(await removing).toBe('done');
        expect(row('p1').barcodes.map((b: any) => [b.code, b.isClosed])).toEqual([['A2', true]]);
    });

    it('លុបបញ្ជី ៖ ចម្លើយមកក្រោយឧបករណ៍ផ្សេងស្កេនអតិថិជនដដែលចូល id ដដែល ➜ ជួរថ្មីមិនបាត់ពីអេក្រង់', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        const reply = hold('reply', HISTORY + '/p1', 1);
        const deleting = deleteSingleItem('p1', { confirmed: true });
        await settle();
        expect(reply.hits()).toBe(1);
        setAt(HISTORY + '/p1', parcel('p1', '0961000001', ['B9']));
        serverSnapshot();
        await reply.release();
        expect(await deleting).toBe('deleted');
        expect(row('p1')?.barcodes.map((b: any) => b.code)).toEqual(['B9']);
    });

    it('កំណត់ Locker ៖ ចម្លើយមកក្រោយឧបករណ៍ផ្សេងប្តូរទីតាំង ➜ ទីតាំងថ្មីនៅដដែល · គ្មានរូបភាពថ្មី ➜ បង្ហាញភ្លាម', async () => {
        seed([parcel('p1', '0961000001', ['A1']), parcel('p2', '0961000002', ['C1'])]);
        buildLockerBarcodeIndex();
        uiState.activeLocker = 'L-01';
        const reply = hold('reply', HISTORY + '/p1');
        const assigning = assignLockerToEntry('A1');
        await settle();
        expect(reply.hits()).toBe(1);
        const moved = getAt(HISTORY + '/p1');
        expect(moved.barcodes[0].locker).toBe('L-01');
        moved.barcodes[0].locker = 'L-09';
        setAt(HISTORY + '/p1', moved);
        serverSnapshot();
        buildLockerBarcodeIndex();
        await reply.release();
        await assigning;
        expect(row('p1').barcodes[0].locker).toBe('L-09');

        await assignLockerToEntry('C1');
        expect(row('p2').barcodes[0].locker).toBe('L-01');
    });

    it('control ៖ ដក ឬលុប គ្មានរូបភាពថ្មី ➜ ទិដ្ឋភាពប្តូរភ្លាមតាមចម្លើយ', async () => {
        seed([parcel('p1', '0961000001', ['A1', 'A2']), parcel('p2', '0961000002', ['C1'])]);
        expect(await removeSingleBarcode('p1', 'A1')).toBe('done');
        expect(row('p1').barcodes.map((b: any) => b.code)).toEqual(['A2']);
        expect(await deleteSingleItem('p2', { confirmed: true })).toBe('deleted');
        expect(row('p2')).toBeUndefined();
    });
});

const priceOf = (id: string, code: string) => row(id).barcodes.find((b: any) => b.code === code).cod;
const typePrice = (id: string, code: string, cod: string) => {
    openEditBarcodePriceModal(id, code);
    expect(modalIsOpen('editBarcodePriceModal'), 'ផ្ទាំងកែតម្លៃត្រូវបើក').toBe(true);
    fields.editBcCodInput = cod;
    fields.editBcDodInput = '0';
};

describe('A876 · ចម្លើយយឺតមិនបើក ឬបិទផ្ទាំងដោយខ្លួនឯង', () => {
    it('បិទមួយ Barcode ៖ អ្នកប្រើបិទបញ្ជីពេលរង់ចាំ ➜ បញ្ជីមិនលោតមកវិញ', async () => {
        seed([parcel('p1', '0961000001', ['A1', 'A2'])]);
        openViewListModal('p1');
        const read = hold('read', PICKUP);
        const closing = applyBarcodeCloseChange('p1', 'A1', true, {});
        await settle();
        expect(read.hits()).toBeGreaterThan(0);
        closeModal('viewListModal');
        await read.release();
        expect(await closing).toBe(true);
        expect(modalIsOpen('viewListModal')).toBe(false);
        expect(row('p1').barcodes[0].isClosed).toBe(true);
    });

    it('ចម្លើយយឺតមកពេលផ្ទាំងសួររបស់ Barcode ផ្សេងបើក ➜ បញ្ជីប្តូរ តែមិនលោតមកបាំងផ្ទាំងសួរ', async () => {
        seed([parcel('p1', '0961000001', ['A1', 'A2'])]);
        openViewListModal('p1');
        const read = hold('read', PICKUP);
        const closing = applyBarcodeCloseChange('p1', 'A1', true, {});
        await settle();
        openModalHelper('nextStepModal');
        await read.release();
        await closing;
        expect(uiState.modalStack).toEqual(['viewListModal', 'nextStepModal']);
        expect(listed()).toEqual(['A1 closed', 'A2 open']);
    });

    it('control ៖ បញ្ជីនៅបើក ➜ ប៊ូតុងប្តូរភ្លាម', async () => {
        seed([parcel('p1', '0961000001', ['A1', 'A2'])]);
        openViewListModal('p1');
        expect(await applyBarcodeCloseChange('p1', 'A1', true, {})).toBe(true);
        expect(modalIsOpen('viewListModal')).toBe(true);
        expect(listed()).toEqual(['A1 closed', 'A2 open']);
    });

    it('កែតម្លៃ ៖ អ្នកប្រើចាកចេញ ហើយបើកបញ្ជីកញ្ចប់ផ្សេង ➜ បញ្ជីនោះមិនត្រូវជំនួស', async () => {
        seed([parcel('p1', '0961000001', ['A1']), parcel('p2', '0961000002', ['C1'])]);
        openViewListModal('p1');
        typePrice('p1', 'A1', '25');
        const tx = hold('tx', HISTORY + '/p1');
        const saving = saveEditedBarcodePrice();
        await settle();
        expect(tx.hits()).toBe(1);
        closeEditBarcodeModal();
        closeModal('viewListModal');
        openViewListModal('p2');
        await tx.release();
        await saving;
        serverSnapshot();
        expect(priceOf('p1', 'A1')).toBe(25);
        expect([modalIsOpen('viewListModal'), uiState.activeParentItemId, listed()]).toEqual([true, 'p2', ['C1 open']]);
    });

    it('កែតម្លៃ ៖ អ្នកប្រើបិទផ្ទាំងទាំងអស់ពេលរង់ចាំ ➜ គ្មានផ្ទាំងលោតមកវិញ', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        openViewListModal('p1');
        typePrice('p1', 'A1', '25');
        const tx = hold('tx', HISTORY + '/p1');
        const saving = saveEditedBarcodePrice();
        await settle();
        closeEditBarcodeModal();
        closeModal('viewListModal');
        await tx.release();
        await saving;
        expect([modalIsOpen('viewListModal'), modalIsOpen('editBarcodePriceModal')]).toEqual([false, false]);
        expect(texts().filter((t) => /^✅/.test(t))).toHaveLength(1);
    });

    it('កែតម្លៃ ៖ ពេលរង់ចាំអ្នកប្រើបើកកែ Barcode ផ្សេង ➜ ផ្ទាំងថ្មី និងលេខដែលវាយមិនបាត់', async () => {
        seed([parcel('p1', '0961000001', ['A1']), parcel('p2', '0961000002', ['C1'])]);
        typePrice('p1', 'A1', '25');
        const tx = hold('tx', HISTORY + '/p1');
        const saving = saveEditedBarcodePrice();
        await settle();
        closeEditBarcodeModal();
        closeModal('viewListModal');
        typePrice('p2', 'C1', '77');
        await tx.release();
        await saving;
        expect([modalIsOpen('editBarcodePriceModal'), uiState.activeEditingBarcode, fields.editBcCodInput]).toEqual([true, 'C1', '77']);
    });

    it('control ៖ ផ្ទាំងកែតម្លៃនៅបើក ➜ ត្រឡប់ទៅបញ្ជីកញ្ចប់ដែលមានតម្លៃថ្មី', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        openViewListModal('p1');
        typePrice('p1', 'A1', '25');
        await saveEditedBarcodePrice();
        expect([modalIsOpen('editBarcodePriceModal'), modalIsOpen('viewListModal'), uiState.activeParentItemId]).toEqual([false, true, 'p1']);
        expect(JSON.stringify((uiState.viewListView as any)[0].money)).toContain('25.00');
    });

    it('ដក Barcode ចុងក្រោយតាមស្កេន ៖ បញ្ជីកញ្ចប់ផ្សេងដែលបើកនៅមិនត្រូវបិទ', async () => {
        seed([parcel('p1', '0961000001', ['A1']), parcel('p2', '0961000002', ['C1'])]);
        openViewListModal('p2');
        expect(await removeSingleBarcode('p1', 'A1')).toBe('done');
        expect([modalIsOpen('viewListModal'), uiState.activeParentItemId]).toEqual([true, 'p2']);
    });

    it('កែលេខកញ្ចប់បិទ ៖ អ្នកប្រើចាកចេញ ហើយវាយស្វែងរក ➜ ប្រអប់ស្វែងរកមិនត្រូវលុប · លេខថ្មីរក្សាទុក', async () => {
        seed([closedParcel('p1', '0961000001', ['A1'])]);
        openEditModal('p1');
        fields.editPhoneInput = '0977777777';
        const read = hold('read', PICKUP);
        const saving = saveEditedPhone();
        await settle();
        expect(read.hits()).toBeGreaterThan(0);
        closeModal('editPhoneModal');
        fields.searchPhoneInput = '0123';
        await read.release();
        await saving;
        expect(fields.searchPhoneInput).toBe('0123');
        expect(getAt(HISTORY + '/p1').phone).toBe('0977777777');
    });

    describe('ស្តារពីធុងសំរាម', () => {
        const intoBin = async () => {
            seed([parcel('p1', '0961000001', ['A1'])]);
            expect(await deleteSingleItem('p1', { confirmed: true })).toBe('deleted');
            serverSnapshot();
            uiState.toasts = [];
            const id = dataState.deletedItems[0].id;
            openRecentlyDeletedModal();
            promptRestoreDeletedItem(id);
            expect([modalIsOpen('recentlyDeletedModal'), modalIsOpen('restoreWarningModal')]).toEqual([false, true]);
            return id;
        };

        it('បញ្ជាក់ ➜ ធុងសំរាមបើកភ្លាម ហើយជួរនោះបង្ហាញកំពុងស្តារ · ចប់ ➜ ជួរបាត់ និង ✅', async () => {
            const id = await intoBin();
            const tx = hold('tx', TRASH + '/' + id);
            const restoring = executeRestoreItem();
            expect([modalIsOpen('recentlyDeletedModal'), modalIsOpen('restoreWarningModal')]).toEqual([true, false]);
            expect((uiState.trashView as any).rows.map((r: any) => [r.singleId, r.singleBusy])).toEqual([[id, true]]);
            await settle();
            await tx.release();
            await restoring;
            expect(modalIsOpen('recentlyDeletedModal')).toBe(true);
            serverSnapshot();
            expect(row('p1')?.barcodes.map((b: any) => b.code)).toEqual(['A1']);
            expect(texts().filter((t) => /^✅/.test(t))).toHaveLength(1);
        });

        it('អ្នកប្រើចាកចេញទៅស្កេនពេលកំពុងស្តារ ➜ ធុងសំរាមមិនលោតមកបាំង', async () => {
            const id = await intoBin();
            const tx = hold('tx', TRASH + '/' + id);
            const restoring = executeRestoreItem();
            await settle();
            closeModal('recentlyDeletedModal');
            await tx.release();
            await restoring;
            expect(MODAL_IDS.filter((name) => modalIsOpen(name))).toEqual([]);
            expect(texts().filter((t) => /^✅/.test(t))).toHaveLength(1);
        });

        it('លុបអចិន្ត្រៃយ៍ ៖ ជួរនោះបង្ហាញកំពុងដំណើរការរហូតចប់ · ចុចម្តងទៀតមិនចាប់ផ្តើមការលុបទី ២', async () => {
            const id = await intoBin();
            closeModal('restoreWarningModal');
            const busy = () => (uiState.trashView as any).rows.map((r: any) => [r.singleId, r.singleBusy]);
            const read = hold('read', TRASH + '/' + id);
            promptPermanentDelete(id);
            const deleting = executePermanentDelete();
            expect([modalIsOpen('recentlyDeletedModal'), modalIsOpen('permanentDeleteWarningModal')]).toEqual([true, false]);
            expect(busy()).toEqual([[id, true]]);
            await settle();
            promptPermanentDelete(id);
            await executePermanentDelete();
            expect(modalIsOpen('recentlyDeletedModal')).toBe(true);
            expect(read.hits()).toBe(1);
            expect(busy()).toEqual([[id, true]]);
            await read.release();
            await deleting;
            expect(busy().filter(([, still]: any) => still)).toEqual([]);
        });

        it('លុបអចិន្ត្រៃយ៍មិនទាន់បាន (ឧបករណ៍ផ្សេងកំពុងស្តារជួរនោះ) ➜ ប្រាប់ ហើយជួរនោះចុចបានវិញ', async () => {
            const id = await intoBin();
            closeModal('restoreWarningModal');
            setAt(TRASH + '/' + id, { ...getAt(TRASH + '/' + id), restoreClaim: { token: 'other_phone', targetId: 'p1', claimedAt: Date.now() } });
            promptPermanentDelete(id);
            const deleting = executePermanentDelete();
            expect((uiState.trashView as any).rows.map((r: any) => [r.singleId, r.singleBusy])).toEqual([[id, true]]);
            await deleting;
            expect(getAt(TRASH + '/' + id)).not.toBeNull();
            expect((uiState.trashView as any).rows.map((r: any) => [r.singleId, r.singleBusy])).toEqual([[id, false]]);
            expect(texts().filter((t) => t.startsWith('⏳ ការលុបមិនទាន់បានផ្ទៀងបញ្ចប់'))).toHaveLength(1);
        });

        it('លុបអចិន្ត្រៃយ៍ ៖ ជួរនោះបាត់ពីធុងសំរាមរួចពេលសំណួរបើក ➜ បញ្ជីបើកវិញ គ្មានកំហុស', async () => {
            const id = await intoBin();
            closeModal('restoreWarningModal');
            promptPermanentDelete(id);
            setAt(TRASH + '/' + id, null);
            serverSnapshot();
            await expect(executePermanentDelete()).resolves.toBeUndefined();
            expect([modalIsOpen('recentlyDeletedModal'), modalIsOpen('permanentDeleteWarningModal')]).toEqual([true, false]);
            expect(texts().filter((t) => /^(❌|⚠️)/.test(t))).toEqual([]);
        });

        it('ស្តារមិនបាន ➜ ធុងសំរាមនៅបើក ជួរនោះចុចបានវិញ · គ្មាន alert ដែលស្កេនបិទដោយមិនឃើញ', async () => {
            const id = await intoBin();
            setAt(HISTORY, null);
            const update = (firebaseState.fb as any).update;
            (firebaseState.fb as any).update = async () => { throw new Error('PERMISSION_DENIED: blocked'); };
            await executeRestoreItem();
            (firebaseState.fb as any).update = update;
            expect(modalIsOpen('recentlyDeletedModal')).toBe(true);
            expect((uiState.trashView as any).rows.map((r: any) => [r.singleId, r.singleBusy])).toEqual([[id, false]]);
            expect(window.alert).not.toHaveBeenCalled();
            expect(texts().some((t) => /^(❌|⚠️|⏳)/.test(t))).toBe(true);
        }, 20000);
    });
});

describe('A877 · ផ្ទាំងដែលបើកនៅ ប្តូរតាម Server', () => {
    it('បញ្ជីកញ្ចប់ ៖ ឧបករណ៍ផ្សេងបិទ Barcode ➜ ប៊ូតុងប្តូរ · លំដាប់ផ្ទាំងដដែល', async () => {
        seed([parcel('p1', '0961000001', ['A1', 'A2'])]);
        openViewListModal('p1');
        openModalHelper('scanQueueModal');
        otherDeviceCloses('p1', ['A2']);
        serverSnapshot();
        await syncTick();
        expect(listed()).toEqual(['A1 open', 'A2 closed']);
        expect(uiState.modalStack).toEqual(['viewListModal', 'scanQueueModal']);
    });

    it('បញ្ជីកញ្ចប់ ៖ ឧបករណ៍ផ្សេងលុបកញ្ចប់ ➜ បិទ ហើយប្រាប់', async () => {
        seed([parcel('p1', '0961000001', ['A1']), parcel('p2', '0961000002', ['C1'])]);
        openViewListModal('p1');
        setAt(HISTORY + '/p1', null);
        serverSnapshot();
        await syncTick();
        expect(modalIsOpen('viewListModal')).toBe(false);
        expect(texts().filter((t) => /លែងមានក្នុងបញ្ជី/.test(t))).toHaveLength(1);
    });

    it('ឧបករណ៍នេះដក Barcode ចុងក្រោយ ហើយ Sync មកមុនចម្លើយ ➜ បញ្ជីបិទ គ្មានសារថាឧបករណ៍ផ្សេងលុប', async () => {
        seed([parcel('p1', '0961000001', ['A1']), parcel('p2', '0961000002', ['C1'])]);
        openViewListModal('p1');
        const reply = hold('reply', HISTORY + '/p1', 1);
        const removing = removeSingleBarcode('p1', 'A1');
        await settle();
        expect(reply.hits()).toBe(1);
        serverSnapshot();
        await syncTick();
        expect(modalIsOpen('viewListModal')).toBe(false);
        await reply.release();
        expect(await removing).toBe('done');
        expect(texts().filter((t) => /លែងមានក្នុងបញ្ជី/.test(t))).toEqual([]);
    });

    it('control ៖ ប្រវត្តិកំពុង Sync ឡើងវិញ (ទិដ្ឋភាពចាស់) ➜ បញ្ជីមិនបិទ និងមិនអះអាងថាបាត់', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        openViewListModal('p1');
        dataState.scanHistory = [];
        dbListenerPendingPaths.add(DB_LISTENER_KEY_HISTORY);
        await syncTick();
        expect(modalIsOpen('viewListModal')).toBe(true);
        expect(texts()).toEqual([]);
    });

    it('control ៖ ផ្ទាំងកែតម្លៃបាំងបញ្ជី ឬបញ្ជីមិនបើក ➜ Sync មិនបើកវា', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        openViewListModal('p1');
        openEditBarcodePriceModal('p1', 'A1');
        await syncTick();
        expect([modalIsOpen('viewListModal'), modalIsOpen('editBarcodePriceModal')]).toEqual([false, true]);
    });

    it('ផ្ទាំងផ្ទៀងមុនដក ៖ ឧបករណ៍ផ្សេងបិទ និងកែតម្លៃ ➜ ស្ថានភាព និងប្រាក់ថ្មី · គ្មានសំឡេងស្ទួន', async () => {
        seed([parcel('p1', '0961000001', ['A1', 'A2'])]);
        const target = row('p1');
        showScannedRemovalPreview({ itemId: 'p1', barcodeCode: 'A1', item: target, barcode: target.barcodes[0] });
        expect([viewState.scanRemoveTexts.scanRemoveStateText, viewState.scanRemoveTexts.scanRemoveCodText]).toEqual(['មិនទាន់យក / បើក', '$10.00']);
        otherDeviceCloses('p1', ['A1']);
        const current = getAt(HISTORY + '/p1');
        current.barcodes[0].cod = 44;
        setAt(HISTORY + '/p1', current);
        serverSnapshot();
        await syncTick();
        expect([viewState.scanRemoveTexts.scanRemoveStateText, viewState.scanRemoveTexts.scanRemoveCodText]).toEqual(['យករួច / បិទ', '$44.00']);
        expect(modalIsOpen('scanRemoveModal')).toBe(true);
    });

    it.each([['លុបកញ្ចប់នោះ', 'gone'], ['ផ្លាស់ Barcode ទៅអតិថិជនផ្សេង', 'moved']])('ផ្ទាំងផ្ទៀងមុនដក ៖ ឧបករណ៍ផ្សេង%s ➜ មិនគាំង · មិនបង្ហាញព័ត៌មានរបស់អតិថិជនផ្សេង', async (_what, how) => {
        seed([parcel('p1', '0961000001', ['A1']), parcel('p2', '0961000002', ['B1'])]);
        const target = row('p1');
        showScannedRemovalPreview({ itemId: 'p1', barcodeCode: 'A1', item: target, barcode: target.barcodes[0] });
        const shown = { ...viewState.scanRemoveTexts };
        setAt(HISTORY + '/p1', null);
        if (how === 'moved') setAt(HISTORY + '/p2', { ...getAt(HISTORY + '/p2'), barcodes: parcel('p2', '0961000002', ['B1', 'A1']).barcodes, count: 2 });
        serverSnapshot();
        await syncTick();
        expect(shown.scanRemovePhoneText).toBe('0961000001');
        expect({ ...viewState.scanRemoveTexts }).toEqual(shown);
    });
});

describe('A877 · តម្លៃ ឬលេខដែលប្តូរពេលផ្ទាំងកែបើក មិនត្រូវសរសេរជាន់ដោយមិនប្រាប់', () => {
    const otherDeviceSets = (id: string, change: (row: any) => void) => {
        const current = getAt(HISTORY + '/' + id);
        change(current);
        setAt(HISTORY + '/' + id, current);
        serverSnapshot();
    };

    it('តម្លៃ ៖ ឧបករណ៍ផ្សេងកែមុន ➜ ប្រាប់តម្លៃថ្មី មិនសរសេរ · ចុចម្ដងទៀត ➜ ជំនួសតាមចិត្ត', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        openViewListModal('p1');
        typePrice('p1', 'A1', '10');
        fields.editBcDodInput = '3';
        otherDeviceSets('p1', (row) => { row.barcodes[0].cod = 44; row.cod = 44; row.price = 44; });
        for (const ledger of [DAILY + '/' + DAY, MONTHLY + '/' + MONTH]) setAt(ledger + '/codDollar', 44);
        await saveEditedBarcodePrice();
        expect(sent).toEqual([]);
        expect(texts()).toHaveLength(1);
        expect(texts()[0]).toMatch(/^⚠️ .*COD \$44\.00 · DOD \$0\.00/);
        expect([modalIsOpen('editBarcodePriceModal'), fields.editBcCodInput, fields.editBcDodInput]).toEqual([true, '10', '3']);
        await saveEditedBarcodePrice();
        serverSnapshot();
        expect([priceOf('p1', 'A1'), row('p1').barcodes[0].dod]).toEqual([10, 3]);
        expect([getAt(DAILY + '/' + DAY).codDollar, getAt(DAILY + '/' + DAY).dodDollar]).toEqual([10, 3]);
    });

    it('តម្លៃ ៖ អ្វីដែលវាយដូចតម្លៃថ្មីពីឧបករណ៍ផ្សេង ➜ គ្មានអ្វីត្រូវជំនួស មិនប្រាប់ទេ', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        typePrice('p1', 'A1', '44');
        otherDeviceSets('p1', (row) => { row.barcodes[0].cod = 44; row.cod = 44; row.price = 44; });
        await saveEditedBarcodePrice();
        expect(texts().filter((t) => /ពេលផ្ទាំងនេះបើក/.test(t))).toEqual([]);
    });

    it.each([['COD', '10', '0'], ['DOD', '44', '3']])('តម្លៃ ៖ ខុសតែ %s ពីតម្លៃថ្មីរបស់ឧបករណ៍ផ្សេង ➜ នៅតែប្រាប់មុន មិនសរសេរ', async (_which, cod, dod) => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        typePrice('p1', 'A1', cod);
        fields.editBcDodInput = dod;
        otherDeviceSets('p1', (row) => { row.barcodes[0].cod = 44; row.cod = 44; row.price = 44; });
        await saveEditedBarcodePrice();
        expect(sent).toEqual([]);
        expect(texts()).toEqual([expect.stringMatching(/^⚠️ .*COD \$44\.00 · DOD \$0\.00/)]);
    });

    it('តម្លៃ ៖ ឧបករណ៍ផ្សេងដក Barcode ដែលកំពុងកែ ➜ មិនប្រាប់តម្លៃ $0.00 ដែលមិនពិត · មិនសរសេរ', async () => {
        seed([parcel('p1', '0961000001', ['A1', 'A2'])]);
        typePrice('p1', 'A1', '25');
        otherDeviceSets('p1', (row) => { row.barcodes = Object.values(row.barcodes).filter((b: any) => b.code !== 'A1'); row.count = 1; row.cod = 11; row.price = 11; });
        await saveEditedBarcodePrice();
        expect(sent).toEqual([]);
        expect(texts()).toHaveLength(1);
        expect(texts()[0]).not.toMatch(/\$0\.00/);
    });

    it('លេខទូរស័ព្ទ ៖ ឧបករណ៍ផ្សេងប្តូរទៅលេខដែលខ្ញុំវាយដដែល ➜ គ្មានអ្វីត្រូវជំនួស មិនប្រាប់ទេ', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        openEditModal('p1');
        fields.editPhoneInput = '0977777777';
        otherDeviceSets('p1', (row) => { row.phone = '0977777777'; });
        await saveEditedPhone();
        expect(texts().filter((t) => /ពេលផ្ទាំងនេះបើក/.test(t))).toEqual([]);
        expect(modalIsOpen('editPhoneModal')).toBe(false);
    });

    it('លេខទូរស័ព្ទ ៖ ឧបករណ៍ផ្សេងប្តូរមុន ➜ ប្រាប់លេខថ្មី មិនសរសេរ · ចុចម្ដងទៀត ➜ ជំនួសតាមចិត្ត', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        openEditModal('p1');
        otherDeviceSets('p1', (row) => { row.phone = '0888888888'; });
        await saveEditedPhone();
        expect(sent).toEqual([]);
        expect(texts()).toHaveLength(1);
        expect(texts()[0]).toMatch(/^⚠️ .*0888888888/);
        expect([modalIsOpen('editPhoneModal'), fields.editPhoneInput, getAt(HISTORY + '/p1').phone]).toEqual([true, '0961000001', '0888888888']);
        fields.editPhoneInput = '0977777777';
        await saveEditedPhone();
        expect(getAt(HISTORY + '/p1').phone).toBe('0977777777');
        expect(modalIsOpen('editPhoneModal')).toBe(false);
    });
});

describe('A878 · ចុចរក្សាទុក ២ ដង និងកញ្ចប់ដែលលែងមាន', () => {
    it('កែតម្លៃ ៖ ចុច ២ ដងពេលបណ្តាញយឺត ➜ រក្សាទុកម្តង · ✅ មួយ · គ្មានសារថាមិនបានកែ', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        openViewListModal('p1');
        typePrice('p1', 'A1', '25');
        const tx = hold('tx', HISTORY + '/p1');
        const first = saveEditedBarcodePrice();
        await settle();
        const second = saveEditedBarcodePrice();
        await settle();
        expect(tx.hits()).toBe(1);
        await tx.release();
        await Promise.all([first, second]);
        expect(texts().filter((t) => /^✅/.test(t))).toHaveLength(1);
        expect(texts().filter((t) => /^(⚠️|⏳)/.test(t))).toEqual([]);
        expect(getAt(DAILY + '/' + DAY).codDollar).toBe(25);
    });

    it('កែតម្លៃត្រូវបដិសេធ ➜ បើកកែម្តងទៀតបាន', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        typePrice('p1', 'A1', '25');
        const tx = hold('tx', HISTORY + '/p1');
        const refused = saveEditedBarcodePrice();
        await settle();
        setAt(HISTORY + '/p1', { ...getAt(HISTORY + '/p1'), clearClaim: { token: 'x', at: NOW } });
        await tx.release();
        await refused;
        expect(texts().some((t) => /មិនបានកែតម្លៃទេ/.test(t))).toBe(true);
        setAt(HISTORY + '/p1/clearClaim', null);
        serverSnapshot();
        typePrice('p1', 'A1', '26');
        await saveEditedBarcodePrice();
        expect(getAt(DAILY + '/' + DAY).codDollar).toBe(26);
    });

    it.each([
        ['ផ្ទាំងនៅបើក', () => {}, false, [false, true]],
        ['បុគ្គលិកបិទផ្ទាំងទាំងអស់មុនចម្លើយ', () => { closeModal('editBarcodePriceModal'); closeModal('viewListModal'); }, false, [false, false]],
        ['កញ្ចប់លែងមានលើ Server', () => {}, true, [false, false]]
    ] as const)('កែតម្លៃត្រូវបដិសេធ (%s) ➜ ផ្ទាំងកែបិទ · បញ្ជីបើកតែពេលត្រូវ', async (_name, meanwhile, gone, open) => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        openViewListModal('p1');
        typePrice('p1', 'A1', '25');
        const tx = hold('tx', HISTORY + '/p1');
        const refused = saveEditedBarcodePrice();
        await settle();
        meanwhile();
        setAt(HISTORY + '/p1', gone ? null : { ...getAt(HISTORY + '/p1'), clearClaim: { token: 'x', at: NOW } });
        await tx.release();
        await refused;
        expect([modalIsOpen('editBarcodePriceModal'), modalIsOpen('viewListModal')]).toEqual(open);
        expect(texts().at(-1)).toMatch(gone ? /លែងមាន/ : /មិនបានកែតម្លៃទេ/);
    });

    it('កែលេខកញ្ចប់បិទ ៖ ចុច ២ ដង ➜ សរសេរម្តង · ✅ មួយ', async () => {
        seed([closedParcel('p1', '0961000001', ['A1'])]);
        openEditModal('p1');
        fields.editPhoneInput = '0977777777';
        const read = hold('read', PICKUP);
        const first = saveEditedPhone();
        await settle();
        const second = saveEditedPhone();
        await settle();
        sent.length = 0;
        await read.release();
        await Promise.all([first, second]);
        await settle();
        expect(sent.filter((path) => path === HISTORY + '/p1')).toHaveLength(1);
        expect(texts().filter((t) => /^✅/.test(t))).toHaveLength(1);
        expect(modalIsOpen('editPhoneModal')).toBe(false);
    });

    it('កែលេខ ៖ ការរក្សាទុកចាស់ចប់ ខណៈកញ្ចប់ផ្សេងកំពុងរក្សាទុក ➜ ចុច ២ ដងលើកញ្ចប់ថ្មី នៅតែសរសេរម្តង', async () => {
        const earlier = '2026-11-19';
        seed([closedParcel('p1', '0961000001', ['A1']), { ...closedParcel('p2', '0961000002', ['B1']), scanDate: earlier }]);
        setAt(PICKUP + '/' + earlier, { packagesPickedUp: 1, pickedUpBarcodes: { [pickupBarcodeKey('B1')]: '0961000002' }, pickedUpPhones: { '0961000002': 1 } });
        openEditModal('p1');
        fields.editPhoneInput = '0977777777';
        const first = hold('read', PICKUP + '/' + DAY);
        const older = saveEditedPhone();
        await settle();
        closeModal('editPhoneModal');
        openEditModal('p2');
        fields.editPhoneInput = '0966666666';
        const next = hold('read', PICKUP + '/' + earlier);
        const newer = saveEditedPhone();
        await settle();
        expect([first.hits(), next.hits()]).toEqual([1, 1]);
        await first.release();
        await older;
        const second = saveEditedPhone();
        await settle();
        expect(next.hits()).toBe(1);
        await next.release();
        await Promise.all([newer, second]);
        await settle();
        expect(sent.filter((path) => path === HISTORY + '/p2')).toHaveLength(1);
        expect([getAt(HISTORY + '/p1').phone, getAt(HISTORY + '/p2').phone]).toEqual(['0977777777', '0966666666']);
    });

    it('សម្គាល់ការហៅ ៖ ចុច ២ ដង ➜ សរសេរម្តង · គ្មានសារថាកញ្ចប់លែងមាន', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        openCallMarkModal('p1');
        const first = setCallMark('no-answer');
        const second = setCallMark('no-answer');
        await Promise.all([first, second]);
        await settle();
        expect(texts().filter((t) => /លែងមាន/.test(t))).toEqual([]);
        expect(getAt(HISTORY + '/p1').callMark).toBe('no-answer');
    });

    it('កញ្ចប់លែងមាន ៖ រក្សាទុកតម្លៃ ឬសម្គាល់ការហៅ ➜ ប្រាប់អ្នកប្រើ', async () => {
        seed([parcel('p1', '0961000001', ['A1'])]);
        typePrice('p1', 'A1', '25');
        dataState.scanHistory = [];
        await saveEditedBarcodePrice();
        expect(texts().filter((t) => /លែងមាន/.test(t))).toHaveLength(1);
        expect(modalIsOpen('editBarcodePriceModal')).toBe(false);
        seed([parcel('p1', '0961000001', ['A1'])]);
        uiState.toasts = [];
        openCallMarkModal('p1');
        dataState.scanHistory = [];
        await setCallMark('no-answer');
        expect(texts().filter((t) => /លែងមាន/.test(t))).toHaveLength(1);
        expect(modalIsOpen('callMarkModal')).toBe(false);
    });
});
