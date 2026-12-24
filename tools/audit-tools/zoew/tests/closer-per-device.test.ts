/**
 * 📱 សរុបកញ្ចប់ និងតម្លៃតាមទូរស័ព្ទ (សំណើម្ចាស់គម្រោង ៖ «បង្ហាញចំនួនសរុបកញ្ចប់នឹងតម្លៃ បិទបញ្ជីដោយទូរស័ព្ទនីមួយៗ» · ជម្រើស ក ក្នុង 💵 ចំណូលប្រចាំថ្ងៃ ·
 *    «បិទបញ្ជី គឺចុច យក ឬ Sign»)។ ច្បាប់ ៖ ការចុច «យក» (មួយ Barcode ឬទាំងជួរ) និង Sign តាម ZTO Palm កត់ `closedBy` = លេខកូដ ៨ hex
 *    របស់ទូរស័ព្ទ (`deviceCloserKey()` = SHA-256('zoew-closer:' + serial) ៤ byte ដូច RPC `list_my_shop_devices`) លើ Barcode ដែលប្តូរពីបើកទៅបិទ
 *    តែប៉ុណ្ណោះ · Barcode ដែល server បិទរួច ➜ មិនប្តូរអ្នកបិទ · បើកវិញ ➜ លុប `closedBy` · ZTO បិទស្វ័យប្រវត្តិ ➜ គ្មាន `closedBy`។
 *    Sign ពីទូរស័ព្ទពីរ (A771) ៖ ទូរស័ព្ទដែលគ្រាន់តែអានស្ថានភាពឃើញ ZTO Sign រួច ➜ បិទគ្មាន `closedBy` · ទូរស័ព្ទដែល Sign ពិត (`ownSign`) ➜
 *    `claimCloser` បំពេញអ្នកបិទដែលខ្វះលើ Barcode បិទរួច · ⛔ មិនសរសេរជាន់អ្នកបិទដែលមាន។
 *    ⛔ ថត `zoew_daily_collected_cod_dod` មិនប្តូររាង (`{ c, d }` ២ key ដដែល ➜ Palm cleanup នៅ ripe) · ផលបូកតាមទូរស័ព្ទ = សរុបថ្ងៃនោះជានិច្ច។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/registry';
import { applyBarcodeCloseState, barcodeSignIdentity, claimBarcodeCloser, stampBarcodeCloser } from '../../../../ZoeW/src/domain/barcode';
import { COLLECTED_CLOSER_UNKNOWN, COLLECTED_CLOSER_ZTO, collectedClosersOfDay, collectedTotalsOfDay } from '../../../../ZoeW/src/domain/collected';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { clearZtoPickupStatusStore } from '../../../../ZoeW/src/features/zto-status';
import { applyBarcodeCloseChange, toggleIndividualBarcodeClose } from '../../../../ZoeW/src/features/barcode-ops';
import { toggleCloseStatus } from '../../../../ZoeW/src/features/entry-ops';
import { closerKeyOf } from '../../../../ZoeW/src/features/device-info';
import { recordSigned } from '../../../../ZoeW/src/services/palm-sign-transport';
import { pickupBarcodeKey } from '../../../../ZoeW/src/domain/pickup';

const device = vi.hoisted(() => ({ key: 'a1b2c3d4' }));
vi.mock('../../../../ZoeW/src/features/device-info', async () => {
    const actual: any = await vi.importActual('../../../../ZoeW/src/features/device-info');
    return { ...actual, deviceCloserKey: () => device.key };
});

const HISTORY = 'zoew_scan_history_cod_dod';
const H = 60 * 60 * 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lab = { latMs: 5, store: {} as Record<string, any> };

function getPath(path: string) {
    const parts = path.split('/').filter(Boolean);
    let cur: any = lab.store;
    for (const p of parts) {
        if (!cur || typeof cur !== 'object' || !(p in cur)) return null;
        cur = cur[p];
    }
    return cur === undefined ? null : JSON.parse(JSON.stringify(cur));
}
function setPath(path: string, value: any) {
    const parts = path.split('/').filter(Boolean);
    let cur: any = lab.store;
    if (value === null || value === undefined) {
        for (let i = 0; i < parts.length - 1; i++) {
            if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') return;
            cur = cur[parts[i]];
        }
        delete cur[parts[parts.length - 1]];
        return;
    }
    for (let i = 0; i < parts.length - 1; i++) {
        if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
        cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = JSON.parse(JSON.stringify(value));
}
function makeFb() {
    return {
        getIdTokenResult: async () => ({ token: 't' }),
        ref: (_db: unknown, path: string) => ({ path }),
        get: async (ref: any) => {
            await sleep(lab.latMs);
            const v = getPath(ref.path);
            return { val: () => v, exists: () => v !== null };
        },
        update: async (ref: any, payload: any) => {
            await sleep(lab.latMs);
            for (const k of Object.keys(payload)) setPath(ref.path + '/' + k, payload[k]);
            return true;
        },
        set: async (ref: any, value: any) => {
            await sleep(lab.latMs);
            setPath(ref.path, value);
            return true;
        },
        runTransaction: async (ref: any, fn: any) => {
            await sleep(lab.latMs);
            const cur = getPath(ref.path);
            const next = fn(cur);
            if (next === undefined) return { committed: false, snapshot: { val: () => cur }, txOutcome: 'not-applied' };
            setPath(ref.path, next);
            const v = getPath(ref.path);
            return { committed: true, snapshot: { val: () => v }, txOutcome: 'committed' };
        },
        onValue: () => () => {},
        off: () => {},
        increment: (n: number) => n
    };
}
const NOW = Date.UTC(2026, 9, 5, 17, 30, 0);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    lab.store = {};
    appLocalStore.clear();
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://closer-default-rtdb.firebaseio.com' }));
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true,
        url: 'https://example.invalid/.netlify/functions/zto-order-detail?barcode={barcode}' }));
    appLocalStore.setItem('zoew_zto_listsync_v1', '1');
    clearCustomerDataTableCache();
    clearZtoPickupStatusStore();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    ztoState.ztoListSyncInFlight = false;
    ztoState.ztoListSyncResult = null;
    ztoState.ztoStatusInFlight = false;
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    dataState.dailyRevenueData = {};
    dataState.monthlyRevenueData = {};
    dataState.dailyCollectedData = {};
    dataState.dailyPickupData = {};
    uiState.isModalOpen = false;
    uiState.toasts = [];
    viewState.ztoListSyncNote = '';
    firebaseState.authGeneration++;
    firebaseState.auth = { currentUser: { uid: 'closer-user' } } as any;
    firebaseState.db = { closer: true } as any;
    firebaseState.isDatabaseConnected = true;
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = 0;
    firebaseState.fb = makeFb() as any;
    for (const [name, path] of [['dbRefHistory', HISTORY], ['dbRefDeleted', 'zoew_recently_deleted_cod_dod'],
        ['dbRefDailyRevenue', 'zoew_daily_revenue_cod_dod'], ['dbRefMonthlyRevenue', 'zoew_monthly_revenue_cod_dod'],
        ['dbRefDailyCollected', 'zoew_daily_collected_cod_dod'], ['dbRefDailyPickup', 'zoew_daily_pickup_cod_dod'],
        ['dbRefRegistry', 'zoew_barcode_registry']] as const) {
        (firebaseState as any)[name] = { path };
    }
    firebaseState.dbLivenessProbe = Promise.resolve(null) as any;
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('alert', () => undefined);
    (window as any).ZoeErrors = { capture: () => {} };
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete (window as any).ZoeErrors;
    firebaseState.dbLivenessProbe = null as any;
    firebaseState.serverClockTrusted = false;
    firebaseState.isDatabaseConnected = false;
    appLocalStore.clear();
});

const T0 = NOW - 1 * H;
function seed(codes: string[], closedCodes: string[]) {
    const day = getZoneDateKey(T0, 0);
    const barcodes = codes.map((code) => {
        const closed = closedCodes.includes(code);
        const b: any = { code, isClosed: closed, cod: 5, dod: 0, isDeducted: false, isFromDeletion: false, createdAt: T0 - 2 * H, time: '21:30:00' };
        if (closed) b.closedAt = T0;
        return b;
    });
    const allClosed = barcodes.every((b: any) => b.isClosed);
    const item: any = { id: 'it1', phone: '0961234567', scanDate: day, isClosed: allClosed, createdAt: T0 - 2 * H,
        cod: 5 * codes.length, dod: 0, price: 5 * codes.length, count: codes.length, barcode: codes[0], time: '21:30:00 (' + day + ')', barcodes };
    if (allClosed) item.closedAt = T0;
    setPath(HISTORY + '/it1', item);
    codes.forEach((code) => setPath('zoew_barcode_registry/' + barcodeRegistryKey(code), true));
    const stale = JSON.parse(JSON.stringify(item));
    stale.isClosed = false;
    delete stale.closedAt;
    stale.barcodes.forEach((b: any) => { b.isClosed = false; delete b.closedAt; });
    dataState.scanHistory = [stale];
    return item;
}
const server = () => getPath(HISTORY + '/it1');
const barcodeOf = (code: string) => server().barcodes.find((b: any) => b.code === code);


const OTHER = '9f8e7d6c';

describe('closedBy ៖ ទូរស័ព្ទដែលចុច «យក» ឬ Sign', () => {
    beforeEach(() => { device.key = 'a1b2c3d4'; appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: false })); });

    it('1. ចុច «យក» មួយ Barcode ➜ server កត់ closedBy = ទូរស័ព្ទនេះ · ថត collected នៅ { c, d } ២ key', async () => {
        const code = 'ZCL0000001';
        seed([code], []);
        await toggleIndividualBarcodeClose('it1', code);
        await sleep(200);
        expect(barcodeOf(code).isClosed).toBe(true);
        expect(barcodeOf(code).closedBy).toBe('a1b2c3d4');
        const leaf = getPath('zoew_daily_collected_cod_dod/' + getZoneDateKey(NOW, 0) + '/' + pickupBarcodeKey(code));
        expect(leaf).toEqual({ c: 5, d: 0 });
    });

    it('2. បើកវិញ ➜ closedBy ត្រូវលុប (server និងទិដ្ឋភាព)', async () => {
        const code = 'ZCL0000002';
        seed([code], []);
        await toggleIndividualBarcodeClose('it1', code);
        await sleep(100);
        await toggleIndividualBarcodeClose('it1', code);
        await sleep(100);
        expect(barcodeOf(code).isClosed).toBe(false);
        expect(barcodeOf(code).closedBy).toBeUndefined();
        expect(dataState.scanHistory[0].barcodes[0].closedBy).toBeUndefined();
    });

    it('3. ZTO បិទស្វ័យប្រវត្តិ (គ្មាន closedBy ក្នុង options) ➜ គ្មាន closedBy', async () => {
        const code = 'ZCL0000003';
        seed([code], []);
        await applyBarcodeCloseChange('it1', code, true, { silent: true, showModal: false });
        await sleep(100);
        expect(barcodeOf(code).isClosed).toBe(true);
        expect(barcodeOf(code).closedBy).toBeUndefined();
    });

    it('4. server បិទរួចដោយទូរស័ព្ទផ្សេង · ទិដ្ឋភាពចាស់ ➜ អ្នកបិទដើមនៅដដែល', async () => {
        const code = 'ZCL0000004';
        seed([code], [code]);
        const item = server();
        item.barcodes[0].closedBy = OTHER;
        setPath(HISTORY + '/it1', item);
        await applyBarcodeCloseChange('it1', code, true, { silent: true, showModal: false, closedBy: 'a1b2c3d4' });
        await sleep(100);
        expect(barcodeOf(code).closedBy).toBe(OTHER);
        expect(barcodeOf(code).closedAt).toBe(T0);
    });

    it('5. បិទទាំងជួរ ➜ Barcode ថ្មីទទួលទូរស័ព្ទនេះ · Barcode បិទរួចរក្សាអ្នកបិទដើម', async () => {
        seed(['ZCLA', 'ZCLB'], ['ZCLA']);
        const item = server();
        item.barcodes[0].closedBy = OTHER;
        setPath(HISTORY + '/it1', item);
        dataState.scanHistory = [JSON.parse(JSON.stringify(item))];
        await toggleCloseStatus('it1');
        await sleep(200);
        expect(server().isClosed).toBe(true);
        expect(barcodeOf('ZCLA').closedBy).toBe(OTHER);
        expect(barcodeOf('ZCLB').closedBy).toBe('a1b2c3d4');
    });

    it('6. ទូរស័ព្ទគ្មានលេខកូដ (គ្មាន serial) ➜ មិនកត់ closedBy', async () => {
        device.key = '';
        const code = 'ZCL0000006';
        seed([code], []);
        await toggleIndividualBarcodeClose('it1', code);
        await sleep(100);
        expect(barcodeOf(code).isClosed).toBe(true);
        expect(barcodeOf(code).closedBy).toBeUndefined();
    });

    it('7. Sign តាម ZTO Palm ពីទូរស័ព្ទនេះ ➜ closedBy = ទូរស័ព្ទនេះ', async () => {
        const code = 'ZCL0000007';
        seed([code], []);
        const ok = await recordSigned('it1', code, () => true, undefined, undefined, true);
        await sleep(100);
        expect(ok).toBe(true);
        expect(barcodeOf(code).isClosed).toBe(true);
        expect(barcodeOf(code).closedBy).toBe('a1b2c3d4');
    });
});

describe('Sign ពីទូរស័ព្ទពីរ ៖ ទូរស័ព្ទដែលគ្រាន់តែឃើញ ZTO Sign រួច មិនមែនជាអ្នក Sign', () => {
    beforeEach(() => { appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: false })); });
    const identityOf = (code: string) => {
        const item = dataState.scanHistory.find((row) => row.id === 'it1');
        return barcodeSignIdentity(item, item.barcodes.find((b: any) => b.code === code));
    };
    const collectedLeaf = (code: string) => getPath('zoew_daily_collected_cod_dod/' + getZoneDateKey(NOW, 0) + '/' + pickupBarcodeKey(code));

    it('11. ទូរស័ព្ទ B ពិនិត្យឃើញ ZTO Sign រួច (មិនមែន Sign ខ្លួនឯង) ➜ បិទ តែគ្មាន closedBy', async () => {
        device.key = OTHER;
        const code = 'ZCL0000011';
        seed([code], []);
        expect(await recordSigned('it1', code, () => true, identityOf(code))).toBe(true);
        await sleep(100);
        expect(barcodeOf(code).isClosed).toBe(true);
        expect(barcodeOf(code).closedBy).toBeUndefined();
    });

    it('12. B បិទមុន · A ដែល Sign ពិតមានទិដ្ឋភាពចាស់ ➜ មិនសរសេរ (Sign queue សាកម្តងទៀត) · ក្រោយ Sync A បិទ ➜ closedBy = A · ម៉ោងបិទ និង collected មិនប្តូរ', async () => {
        const code = 'ZCL0000012';
        seed([code], []);
        const identity = identityOf(code);
        device.key = OTHER;
        expect(await recordSigned('it1', code, () => true, identity)).toBe(true);
        await sleep(100);
        const closedAt = barcodeOf(code).closedAt;
        const leaf = collectedLeaf(code);
        expect(leaf).toEqual({ c: 5, d: 0 });
        const stale = JSON.parse(JSON.stringify(server()));
        stale.isClosed = false;
        delete stale.closedAt;
        stale.barcodes.forEach((b: any) => { b.isClosed = false; delete b.closedAt; delete b.closedBy; });
        dataState.scanHistory = [stale];
        device.key = 'a1b2c3d4';
        expect(await recordSigned('it1', code, () => true, identity, undefined, true)).toBe(false);
        await sleep(100);
        expect(barcodeOf(code).closedBy).toBeUndefined();
        expect(dataState.scanHistory[0].barcodes[0].closedBy).toBeUndefined();
        dataState.scanHistory = [JSON.parse(JSON.stringify(server()))];
        expect(await recordSigned('it1', code, () => true, identity, undefined, true)).toBe(true);
        await sleep(100);
        expect(barcodeOf(code).isClosed).toBe(true);
        expect(barcodeOf(code).closedBy).toBe('a1b2c3d4');
        expect(barcodeOf(code).closedAt).toBe(closedAt);
        expect(collectedLeaf(code)).toEqual(leaf);
        expect(dataState.scanHistory[0].barcodes[0].closedBy).toBe('a1b2c3d4');
    });

    it('13. B បិទមុន (ទិដ្ឋភាព A ឃើញបិទរួច) រួច A ដែល Sign ពិតបិទក្រោយ ➜ closedBy = A', async () => {
        const code = 'ZCL0000013';
        seed([code], []);
        const identity = identityOf(code);
        device.key = OTHER;
        await recordSigned('it1', code, () => true, identity);
        await sleep(100);
        dataState.scanHistory = [JSON.parse(JSON.stringify(server()))];
        device.key = 'a1b2c3d4';
        expect(await recordSigned('it1', code, () => true, identity, undefined, true)).toBe(true);
        await sleep(100);
        expect(barcodeOf(code).closedBy).toBe('a1b2c3d4');
        const tallies = collectedClosersOfDay(getZoneDateKey(NOW, 0), getPath('zoew_daily_collected_cod_dod/' + getZoneDateKey(NOW, 0)), [server()]);
        expect(tallies).toEqual([expect.objectContaining({ closer: 'a1b2c3d4', count: 1 })]);
    });

    it('14. Barcode មានអ្នកបិទរួច ➜ Sign ពិតក្រោយមិនសរសេរជាន់ · ទូរស័ព្ទគ្មានលេខកូដ មិនដាក់អ្វី', async () => {
        const code = 'ZCL0000014';
        seed([code], [code]);
        const item = server();
        item.barcodes[0].closedBy = OTHER;
        setPath(HISTORY + '/it1', item);
        dataState.scanHistory = [JSON.parse(JSON.stringify(item))];
        device.key = 'a1b2c3d4';
        await recordSigned('it1', code, () => true, identityOf(code), undefined, true);
        await sleep(100);
        expect(barcodeOf(code).closedBy).toBe(OTHER);
        const bare = server();
        delete bare.barcodes[0].closedBy;
        setPath(HISTORY + '/it1', bare);
        dataState.scanHistory = [JSON.parse(JSON.stringify(bare))];
        device.key = '';
        await recordSigned('it1', code, () => true, identityOf(code), undefined, true);
        await sleep(100);
        expect(barcodeOf(code).closedBy).toBeUndefined();
    });

    it('16. ទិដ្ឋភាពគ្មានអ្នកបិទ តែ server មានអ្នកបិទផ្សេងរួច ➜ server និងទិដ្ឋភាពនៅអ្នកបិទដើម', async () => {
        const code = 'ZCL0000016';
        seed([code], [code]);
        const item = server();
        item.barcodes[0].closedBy = OTHER;
        setPath(HISTORY + '/it1', item);
        const view = JSON.parse(JSON.stringify(item));
        delete view.barcodes[0].closedBy;
        dataState.scanHistory = [view];
        device.key = 'a1b2c3d4';
        expect(await recordSigned('it1', code, () => true, identityOf(code), undefined, true)).toBe(true);
        await sleep(100);
        expect(barcodeOf(code).closedBy).toBe(OTHER);
        expect(dataState.scanHistory[0].barcodes[0].closedBy).toBe(OTHER);
    });

    it('17. ផ្លូវ transaction ផ្ទាល់ (គ្មានផែនការ journal) ៖ B បិទមុន រួច A ដែល Sign ពិតបិទក្រោយ ➜ closedBy = A', async () => {
        const code = 'ZCL0000017';
        seed([code], []);
        const identity = identityOf(code);
        device.key = OTHER;
        await recordSigned('it1', code, () => true, identity);
        await sleep(100);
        expect(barcodeOf(code).closedBy).toBeUndefined();
        const closedAt = barcodeOf(code).closedAt;
        const view = JSON.parse(JSON.stringify(server()));
        dataState.scanHistory = [view];
        const journal = await import('../../../../ZoeW/src/domain/pickup');
        const plain = journal.pickupIntentTracker;
        const spy = vi.spyOn(journal, 'pickupIntentTracker').mockImplementation((...args: any[]) => {
            const tracker: any = (plain as any)(...args);
            return { ...tracker, applyClose: () => null, startClose: (item: any, desired: boolean, whole?: boolean, at?: number) => tracker.startClose(item, desired, whole, at) };
        });
        device.key = 'a1b2c3d4';
        const ok = await recordSigned('it1', code, () => true, identity, undefined, true);
        spy.mockRestore();
        await sleep(100);
        expect(ok).toBe(true);
        expect(barcodeOf(code).closedBy).toBe('a1b2c3d4');
        expect(barcodeOf(code).closedAt).toBe(closedAt);
    });

    it('15. claimBarcodeCloser ៖ តែ Barcode បិទ និងគ្មានអ្នកបិទត្រឹមត្រូវ', () => {
        const open: any = { code: 'X', isClosed: false };
        claimBarcodeCloser(open, 'a1b2c3d4');
        expect(open.closedBy).toBeUndefined();
        const bare: any = { code: 'X', isClosed: true, closedAt: 1 };
        claimBarcodeCloser(bare, 'ZZZZZZZZ');
        expect(bare.closedBy).toBeUndefined();
        claimBarcodeCloser(bare, 'a1b2c3d4');
        expect(bare.closedBy).toBe('a1b2c3d4');
        claimBarcodeCloser(bare, OTHER);
        expect(bare.closedBy).toBe('a1b2c3d4');
        const junk: any = { code: 'X', isClosed: true, closedAt: 1, closedBy: 'nope' };
        claimBarcodeCloser(junk, OTHER);
        expect(junk.closedBy).toBe(OTHER);
    });
});

describe('stampBarcodeCloser · applyBarcodeCloseState', () => {
    it('8. លេខកូដមិនមែន ៨ hex ➜ មិនកត់ · Barcode បើក ➜ លុប · បិទរួច ➜ មិនប្តូរ', () => {
        const b: any = { code: 'X', isClosed: true, closedAt: 1 };
        stampBarcodeCloser(b, false, 'ZZZZZZZZ');
        expect(b.closedBy).toBeUndefined();
        stampBarcodeCloser(b, false, 'a1b2c3d4');
        expect(b.closedBy).toBe('a1b2c3d4');
        stampBarcodeCloser(b, true, OTHER);
        expect(b.closedBy).toBe('a1b2c3d4');
        applyBarcodeCloseState(b, false);
        expect(b.closedBy).toBeUndefined();
        expect(b.closedAt).toBeUndefined();
    });

    it('9. closerKeyOf ស្មើរូបមន្ត SQL (sha256 · hex · ៨ តួដំបូង)', async () => {
        const serial = '0123456789abcdef';
        const expected = createHash('sha256').update('zoew-closer:' + serial, 'utf8').digest('hex').slice(0, 8);
        expect(await closerKeyOf(serial)).toBe(expected);
        expect(await closerKeyOf('')).toBe('');
    });
});

describe('collectedClosersOfDay ៖ ផលបូកតាមទូរស័ព្ទ = សរុបថ្ងៃនោះ', () => {
    it('10. ទូរស័ព្ទ · ZTO · មិនដឹង · ធុងសំរាម · ថ្ងៃផ្សេងមិនរាប់', () => {
        const day = '2026-12-20';
        const at = Date.UTC(2026, 11, 20, 3, 0, 0);
        const other = Date.UTC(2026, 11, 18, 3, 0, 0);
        const bc = (code: string, extra: any = {}) => ({ code, isClosed: true, closedAt: at, cod: 1, dod: 0, ...extra });
        const rows = [
            { id: 'h1', barcodes: [bc('A1', { closedBy: 'a1b2c3d4' }), bc('A2', { closedBy: 'a1b2c3d4' }), bc('Z1', { ztoSignedAt: at })] },
            { id: 't1', barcodes: [bc('B1', { closedBy: OTHER }), bc('U1'), { code: 'O1', isClosed: true, closedAt: other, closedBy: OTHER, cod: 1, dod: 0 }] }
        ];
        const record: any = {};
        for (const [code, c, d] of [['U1', 1, 0], ['O1', 9, 0], ['Z1', 3, 0], ['B1', 4, 1], ['A1', 2.5, 0], ['N1', 2, 0], ['A2', 1.25, 0.5]] as const) {
            record[pickupBarcodeKey(code)] = { c, d };
        }
        const tallies = collectedClosersOfDay(day, record, rows);
        const totals = collectedTotalsOfDay(record);
        expect(tallies.reduce((n, t) => n + t.count, 0)).toBe(totals.count);
        expect(Math.round(tallies.reduce((n, t) => n + t.total, 0) * 100) / 100).toBe(totals.total);
        const by = Object.fromEntries(tallies.map((t) => [t.closer, t]));
        expect(by['a1b2c3d4']).toMatchObject({ count: 2, cod: 3.75, dod: 0.5, total: 4.25 });
        expect(by[OTHER]).toMatchObject({ count: 1, cod: 4, dod: 1, total: 5 });
        expect(by[COLLECTED_CLOSER_ZTO]).toMatchObject({ count: 1, total: 3 });
        expect(by[COLLECTED_CLOSER_UNKNOWN]).toMatchObject({ count: 3, total: 12 });
        expect(tallies.map((t) => t.closer), 'ទូរស័ព្ទដែលបិទច្រើនមុន ➜ ZTO ➜ មិនដឹង').toEqual(['a1b2c3d4', OTHER, COLLECTED_CLOSER_ZTO, COLLECTED_CLOSER_UNKNOWN]);
    });
});
