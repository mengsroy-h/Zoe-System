import { cleanupServerRead } from './helpers/cleanup-server-read';
import { acceptFixtureSession } from './helpers/accepted-session';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { getServerNow, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { clearHistory, claimHistoryItemForClear, requestPinBeforeClearHistory, resetClearHistoryOperationState } from '../../../../ZoeW/src/features/clear-history';
import { getZtoTrashMode } from '../../../../ZoeW/src/features/lookup-config';
import { activeClearHistoryClaims } from '../../../../ZoeW/src/ui/history-render';

// ⛔ «លុបទាំងអស់» ធាតុដែល id របស់វាត្រូវបានបង្កើតឡើងវិញ ខណៈ trash/<id> នៅកាន់ច្បាប់ចម្លងនៃជីវិតមុន ៖ ច្បាប់ RTDB ពិត
//    (`zoew_clear_history_finalizations/$itemId` ទាមទារ `!root.child('zoew_recently_deleted_cod_dod').child($itemId).exists()`) បដិសេធការ finalize
//    គ្រប់ដង ➜ កូដមុនកែ ៖ សរសេរបរាជ័យ ៣ ដង · «លុបមិនបានជោគជ័យ» · `clearClaim` នៅជាប់ (cleanup · ដក · លុប រំលងធាតុនោះ)។
//    ឥឡូវ ៖ ដោះ `clearClaim` ខ្លួនឯង ហើយលុបតាមផ្លូវ «លុប» ធម្មតា (slot ផ្លាស់) ➜ ច្បាប់ចម្លងចាស់នៅដដែល · ធាតុថ្មីចូលធុងសំរាម «លុប»។
const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const FINAL = 'zoew_clear_history_finalizations';
const DAILY = 'zoew_daily_revenue_cod_dod';
const DAY = '2026-09-20';
const ID = 'id_1758000000000_old0x';
const ID2 = 'id_1758000000001_free0';
const HOST = 'https://shop.firebaseio.com';

const lab = { store: {} as Record<string, any>, rejects: [] as string[] };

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
function setAt(path: string, value: any) {
    const parts = split(path);
    let cur: any = lab.store;
    for (let i = 0; i < parts.length - 1; i++) {
        if (cur[parts[i]] === null || cur[parts[i]] === undefined || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
        cur = cur[parts[i]];
    }
    if (value === null || value === undefined) delete cur[parts[parts.length - 1]]; else cur[parts[parts.length - 1]] = clone(value);
}
function makeRef(path = '') {
    const p = split(path).join('/');
    return { path: p, key: split(p).pop() || null, toString: () => HOST + '/' + p };
}
function snap(ref: any, value: any) {
    return { key: ref && ref.key, ref, val: () => clone(value), exists: () => value !== null && value !== undefined };
}
function denied(where: string) {
    lab.rejects.push(where);
    return Promise.reject(Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' }));
}
function historyDeleteAllowed(id: string, next: Record<string, any>) {
    const prior = getAt(HISTORY + '/' + id);
    if (!prior || !prior.clearClaim) return true;
    const witness = next[FINAL + '/' + id] !== undefined ? next[FINAL + '/' + id] : getAt(FINAL + '/' + id);
    return !!(witness && witness.token === prior.clearClaim.token);
}
function makeFb() {
    return {
        ref: (_db: any, path = '') => makeRef(path),
        get: async (ref: any) => snap(ref, getAt(ref.path)),
        update: async (ref: any, updates: any) => {
            const next: Record<string, any> = {};
            for (const key of Object.keys(updates)) next[[ref.path, key].filter(Boolean).join('/')] = updates[key];
            for (const path of Object.keys(next)) {
                const m = new RegExp('^' + FINAL + '/([^/]+)$').exec(path);
                if (m && next[path] !== null) {
                    const id = m[1];
                    const history = getAt(HISTORY + '/' + id);
                    const nextTrash = next[TRASH + '/' + id];
                    if (!history || !history.clearClaim || history.clearClaim.token !== next[path].token || getAt(TRASH + '/' + id)
                        || next[HISTORY + '/' + id] !== null || !nextTrash || nextTrash.id !== id || nextTrash.isFromDeletion !== true) return denied('finalize ' + id);
                }
                const h = new RegExp('^' + HISTORY + '/([^/]+)$').exec(path);
                if (h && next[path] === null && !historyDeleteAllowed(h[1], next)) return denied('history delete ' + h[1]);
            }
            for (const path of Object.keys(next)) setAt(path, next[path]);
        },
        runTransaction: async (ref: any, updater: any) => {
            const prior = getAt(ref.path);
            const proposed = updater(clone(prior));
            if (proposed === undefined) return { committed: false, snapshot: snap(ref, prior) };
            const h = new RegExp('^' + HISTORY + '/([^/]+)$').exec(ref.path);
            if (h && proposed === null && !historyDeleteAllowed(h[1], {})) return denied('history tx delete ' + h[1]);
            setAt(ref.path, proposed);
            return { committed: true, snapshot: snap(ref, getAt(ref.path)) };
        },
        onValue: () => () => {},
        off: () => {}
    };
}

function barcodeOf(code: string, cod: number, createdAt: number, deducted = false) {
    return { code, time: '08:00:00 (' + DAY + ')', cod, dod: 0, locker: 'N/A', isClosed: false, isDeducted: deducted, isFromDeletion: false, createdAt };
}
function itemOf(id: string, code: string, cod: number) {
    const now = getServerNow();
    const b = barcodeOf(code, cod, now - 3600000);
    return { id, phone: '012', scanDate: DAY, time: b.time, createdAt: b.createdAt, count: 1, cod, dod: 0, price: cod, isClosed: false, isCalled: false, barcode: code, barcodes: [b] };
}
function oldReturnedCopy() {
    const at = getServerNow() - 3 * 3600000;
    const a = barcodeOf('A', 10, at - 3600000, true);
    return { id: ID, phone: '012', scanDate: DAY, time: a.time, createdAt: a.createdAt, count: 1, cod: 10, dod: 0, price: 10, barcode: 'A', barcodes: [a],
        isClosed: false, deletedAt: at, isFromDeletion: false, trashReason: 'returned' };
}
function install(items: any[], trash: Record<string, any>) {
    lab.store = {
        [HISTORY]: Object.fromEntries(items.map((it) => [it.id, clone(it)])),
        [TRASH]: clone(trash),
        [DAILY]: { [DAY]: { codDollar: 100, dodDollar: 0, totalCount: 10 } }
    };
    const options = { databaseURL: HOST };
    firebaseState.db = { name: 'test-db', app: { options } } as any;
    localStorage.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.auth = { currentUser: { uid: 'clear-owner', getIdToken: async () => 'fixture' }, app: { options } } as any;
    firebaseState.fb = makeFb() as any;
    firebaseState.firebaseConfig = { databaseURL: HOST } as any;
    firebaseState.isDatabaseInitialized = true;
    firebaseState.isDatabaseConnected = true;
    firebaseState.serverClockTrusted = true;
    firebaseState.dbRefHistory = makeRef(HISTORY) as any;
    firebaseState.dbRefDeleted = makeRef(TRASH) as any;
    acceptFixtureSession();
    dataState.scanHistory = items.map((it) => clone(it));
    dataState.deletedItems = Object.values(clone(trash));
    uiState.currentFilterMode = 'all';
}
const trashCopiesOf = (code: string): any[] => Object.values(getAt(TRASH) || {}).filter((t: any) => t && Array.isArray(t.barcodes) && t.barcodes.some((b: any) => b && b.code === code));
const claimsLeft = () => Object.values(getAt(HISTORY) || {}).filter((it: any) => it && it.clearClaim).length;
const toastTexts = () => (uiState.toasts || []).map((t: any) => String(t && t.msg || t));

beforeEach(() => {
    localStorage.clear();
    lab.rejects = [];
    uiState.toasts = [];
    dataState.clearHistoryInFlight = false;
    activeClearHistoryClaims.clear();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    (window as any).ZoeErrors = { capture: vi.fn() };
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('fetch', cleanupServerRead(getAt));
    firebaseState.authGeneration++;
});

afterEach(() => {
    firebaseState.authGeneration++;
    vi.unstubAllGlobals();
    delete (window as any).ZoeErrors;
});

describe('«លុបទាំងអស់» ៖ slot ធុងសំរាមរបស់ id កាន់ជីវិតមុន', () => {
    it.each([false, true])('Palm → Cookie កណ្តាល clear batch · taken slot=%s ➜ គ្រប់ធាតុថ្មីរក្សា Palm policy ដើម', async (taken) => {
        const old = oldReturnedCopy();
        install([itemOf(ID, 'C', 7), itemOf(ID2, 'E', 4)], taken ? { [ID]: old } : {});
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: HOST }));
        const setMode = (mode: string) => {
            localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, shop: HOST,
                url: 'https://zoew.example/.netlify/functions/zto-order-detail' + (mode === 'palm' ? '?palm=1' : '') }));
            expect(getZtoTrashMode()).toBe(mode);
        };
        setMode('palm');
        const sdk = firebaseState.fb as any;
        const run = sdk.runTransaction;
        const update = sdk.update;
        let switched = false;
        sdk.runTransaction = async (ref: any, updater: any) => {
            const result = await run(ref, updater);
            if (!taken && !switched && ref.path === HISTORY + '/' + ID && result.snapshot.val()?.clearClaim) {
                switched = true; setMode('cookie');
            }
            return result;
        };
        sdk.update = async (ref: any, updates: any) => {
            if (taken && !switched && updates[FINAL + '/' + ID]) { switched = true; setMode('cookie'); }
            return update(ref, updates);
        };
        const money = getAt(DAILY);
        await clearHistory();
        expect(switched).toBe(true);
        expect(Object.keys(getAt(HISTORY) || {})).toEqual([]);
        for (const code of ['C', 'E']) {
            const copies = trashCopiesOf(code);
            expect(copies).toHaveLength(1);
            expect(copies[0]).toMatchObject({ trashMode: 'palm', trashReason: 'delete' });
            expect(copies[0].restoreBlocked).toBeUndefined();
            expect(copies[0].clearClaim).toBeUndefined();
        }
        if (taken) expect(getAt(TRASH + '/' + ID)).toEqual(old);
        expect(getAt(DAILY)).toEqual(money);
        expect(claimsLeft()).toBe(0);
        expect(activeClearHistoryClaims.size).toBe(0);
        expect(Object.keys(getAt(FINAL) || {})).toEqual([]);
        expect(lab.rejects).toHaveLength(taken ? 1 : 0);
    });

    it('១. trash/<id> = ច្បាប់ចម្លង «ត្រឡប់» ចាស់ ➜ ធាតុថ្មីចូលធុងសំរាម «លុប» ក្បែរវា · ច្បាប់ចម្លងចាស់នៅដដែល · គ្មាន clearClaim · ✅', async () => {
        const old = oldReturnedCopy();
        install([itemOf(ID, 'C', 7)], { [ID]: old });
        await clearHistory();
        expect(getAt(HISTORY + '/' + ID)).toBeNull();
        expect(getAt(TRASH + '/' + ID)).toEqual(old);
        const copies = trashCopiesOf('C');
        expect(copies.length).toBe(1);
        expect(copies[0].id).not.toBe(ID);
        expect(copies[0].trashReason).toBe('delete');
        expect(copies[0].isFromDeletion).toBe(true);
        expect(copies[0].barcodes[0].isFromDeletion).toBe(true);
        expect(copies[0].clearClaim).toBeUndefined();
        expect(claimsLeft()).toBe(0);
        expect(activeClearHistoryClaims.size).toBe(0);
        expect(getAt(FINAL)).toBeNull();
        expect(getAt(DAILY + '/' + DAY).codDollar).toBe(100);
        expect(toastTexts().some((t) => t.startsWith('✅ បានលុបទិន្នន័យ'))).toBe(true);
        expect(toastTexts().some((t) => t.startsWith('✅ បានលុបទៅធុងសំរាម'))).toBe(false);
    }, 30000);

    it('២. ធាតុពីរ ៖ មួយ slot ជាប់ · មួយ slot ទំនេរ ➜ លុបទាំងពីរ · slot ទំនេរនៅតាមផ្លូវ finalize (trash/<id> ផ្ទាល់)', async () => {
        const old = oldReturnedCopy();
        install([itemOf(ID, 'C', 7), itemOf(ID2, 'E', 4)], { [ID]: old });
        await clearHistory();
        expect(Object.keys(getAt(HISTORY) || {})).toEqual([]);
        expect(getAt(TRASH + '/' + ID)).toEqual(old);
        expect(getAt(TRASH + '/' + ID2).trashReason).toBe('delete');
        expect(trashCopiesOf('C').length).toBe(1);
        expect(claimsLeft()).toBe(0);
        expect(toastTexts().some((t) => t.indexOf('ចំនួន 2 ធាតុ') !== -1)).toBe(true);
    }, 30000);

    // id ដែលមានតួអក្សរផ្លូវ (`/` `.` `#` …) ➜ ref ទៅកន្លែងផ្សេង ➜ ត្រូវឈប់មុនសរសេរអ្វីទាំងអស់ សូម្បីជួរដេកដែល id ត្រឹមត្រូវ
    it('ជួរដេកមួយមាន id មិនត្រឹមត្រូវ ➜ «លុបទាំងអស់» មិនសរសេរអ្វីសោះ · ប្រាប់អ្នកប្រើ', async () => {
        install([itemOf(ID, 'C', 7), itemOf('id/../' + ID2, 'E', 4)], {});
        const before = clone(lab.store);
        const writes = [vi.spyOn(firebaseState.fb as any, 'update'), vi.spyOn(firebaseState.fb as any, 'runTransaction')];
        await clearHistory();
        expect(writes.map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
        expect(lab.store).toEqual(before);
        expect(toastTexts().filter((t) => t.startsWith('⚠️ មិនអាចលុបប្រវត្តិបានទេ'))).toHaveLength(1);
        expect(dataState.clearHistoryInFlight).toBe(false);
    });

    it('៣. ទិសផ្ទុយ ៖ slot ទំនេរ ➜ ផ្លូវ finalize ដើម (គ្មានការបដិសេធ · trash/<id>)', async () => {
        install([itemOf(ID, 'C', 7)], {});
        await clearHistory();
        expect(lab.rejects).toEqual([]);
        expect(getAt(HISTORY + '/' + ID)).toBeNull();
        expect(getAt(TRASH + '/' + ID).trashReason).toBe('delete');
        expect(trashCopiesOf('C').length).toBe(1);
    }, 30000);
});

describe('«លុបទាំងអស់» ជាច្រើនធាតុ ៖ អ្នកប្រើឃើញថាការងារកំពុងដើរ', () => {
    const slow = (ms: number) => {
        const sdk = firebaseState.fb as any;
        for (const name of ['runTransaction', 'update']) { const run = sdk[name]; sdk[name] = async (...args: any[]) => { await new Promise((resolve) => setTimeout(resolve, ms)); return run(...args); }; }
    };
    beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
    afterEach(() => { vi.useRealTimers(); });
    const wait = async (ms: number) => { for (let i = 0; i < ms; i += 50) { await vi.advanceTimersByTimeAsync(50); await new Promise((resolve) => setImmediate(resolve)); } };
    const running = () => toastTexts().filter((t) => t.startsWith('⏳ កំពុងលុប'));

    it('រាប់ធាតុដែលរួច · ចុចម្តងទៀត ➜ ប្រាប់ថាកំពុងដើរ មិនសួរ PIN ឡើងវិញ · ចប់ ➜ សល់តែលទ្ធផល', async () => {
        install([itemOf(ID, 'C', 7), itemOf(ID2, 'E', 4)], {}); slow(900);
        const run = clearHistory();
        await wait(1000);
        expect(dataState.clearHistoryInFlight).toBe(true);
        expect(running()).toEqual(['⏳ កំពុងលុប 0/2 ធាតុ...']);
        requestPinBeforeClearHistory();
        expect(uiState.modalStack).toEqual([]);
        expect(toastTexts().filter((t) => t.startsWith('⏳ ការលុបមុនកំពុងដំណើរការ'))).toHaveLength(1);
        await clearHistory();
        expect(toastTexts().filter((t) => t.startsWith('⏳ ការលុបមុនកំពុងដំណើរការ'))).toHaveLength(2);
        for (let i = 0; i < 40 && !running().includes('⏳ កំពុងលុប 1/2 ធាតុ...'); i++) await wait(100);
        expect(running()).toEqual(['⏳ កំពុងលុប 1/2 ធាតុ...']);
        await wait(9000); await run;
        expect(Object.keys(getAt(HISTORY) || {})).toEqual([]);
        await wait(300);
        expect(running()).toEqual([]);
    });

    it('គណនីប្តូរកណ្តាលការងារ ➜ សញ្ញាមិនជាប់លើគណនីថ្មី', async () => {
        install([itemOf(ID, 'C', 7), itemOf(ID2, 'E', 4)], {}); slow(900);
        const run = clearHistory(); await wait(1000);
        expect(running()).toHaveLength(1);
        firebaseState.authGeneration++; resetClearHistoryOperationState();
        await wait(6000); await run; await wait(300);
        expect(running()).toEqual([]);
    });
});

it('clear claim ថ្មីមិនសរសេរក្រោយនាឡិកា Sync ឡើងវិញក្នុង updater', async () => {
    install([itemOf(ID, 'C', 7)], {});
    const execute = firebaseState.fb.runTransaction;
    firebaseState.fb.runTransaction = ((ref: any, update: any) => {
        if (ref.path === HISTORY + '/' + ID) { resetServerClock(); firebaseState.serverClockTrusted = true; }
        return execute(ref, update);
    }) as any;
    await expect(claimHistoryItemForClear(ID, 'clear_clock_test')).rejects.toThrow();
    expect(getAt(HISTORY + '/' + ID).clearClaim).toBeUndefined();
});

it('clear claim បានរក្សាទុកលើ server អាចបន្តដោយ timestamp ដើមពេលនាឡិកាមិនទុកចិត្ត', async () => {
    install([itemOf(ID, 'C', 7)], {});
    const admitted = await claimHistoryItemForClear(ID, 'clear_clock_resume');
    resetServerClock();
    const resumed = await claimHistoryItemForClear(ID, 'clear_clock_resume');
    expect(resumed.clearClaim).toEqual(admitted.clearClaim);
});
