/**
 * ⛔ «យក» (មួយ Barcode ឬទាំងជួរ) ៖ server មិនឆ្លើយទាន់ពេល ហើយក្រោយមកឆ្លើយ ៖
 *    «មិនបានចុះ» ➜ ជួរក្នុង App ត្រឡប់ដូចដើមគ្រប់វាល (ម៉ោងបិទ · ទូរស័ព្ទដែលបិទ · សម្គាល់ហៅ) · «យករួច» មិនរាប់ · journal បិទ ៖
 *    ការស្តារ ⛔ មិនបិទកញ្ចប់ដោយខ្លួនឯងក្រោយ App ប្រាប់ថាត្រឡប់ដើមវិញ (A832)។
 *    ចម្លើយមិនច្បាស់ ➜ journal អាន server ហើយបញ្ចប់បំណងដើម។ «ចុះហើយ» យឺត ➜ បញ្ចប់ដូចធម្មតា។
 *    ចម្លើយទាន់ពេល និងចម្លើយយឺត ត្រូវបញ្ចប់ដូចគ្នាបេះបិទ។ «បើកវិញ» ដែលត្រូវបដិសេធ ក៏ដូចគ្នា ៖
 *    កញ្ចប់នៅបិទ ហើយ «យករួច» នៅដដែល។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession } from './helpers/accepted-session';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { pickupBarcodeKey, readPickupJournal, resumePickupIntents } from '../../../../ZoeW/src/domain/pickup';
import { registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { openViewListModal, toggleIndividualBarcodeClose } from '../../../../ZoeW/src/features/barcode-ops';
import { toggleCloseStatus } from '../../../../ZoeW/src/features/entry-ops';
import { DB_OP_TIMEOUT_MS } from '../../../../ZoeW/src/services/network';

const device = vi.hoisted(() => ({ key: 'a1b2c3d4' }));
vi.mock('../../../../ZoeW/src/features/device-info', async (original) => ({ ...await original<any>(), deviceCloserKey: () => device.key }));

const HISTORY = 'zoew_scan_history_cod_dod';
const PICKUP = 'zoew_daily_pickup_cod_dod';
const COLLECTED = 'zoew_daily_collected_cod_dod';
const HOST = 'https://late-close.firebaseio.com';
const ID = 'id_lateclose';
const OTHER = '9f8e7d6c';
type Answer = 'refused' | 'not-applied' | 'unknown' | 'landed' | 'landed-unknown' | 'ran';

let memory: ReturnType<typeof createScanMemorySdk>;
let held: null | { settle: (answer: Answer) => Promise<void> };
let hold: boolean;
let day: string;
let closedBefore: number;

const row = () => memory.get(HISTORY + '/' + ID);
const local = () => JSON.parse(JSON.stringify(dataState.scanHistory.find((item: any) => item.id === ID)));
const collectedCodes = () => Object.values(memory.get(COLLECTED) || {}).flatMap((entry: any) => Object.keys(entry || {}));
const pickedUp = () => Object.values(memory.get(PICKUP) || {}).flatMap((entry: any) => Object.keys(entry?.pickedUpBarcodes || {})).sort();
const toasts = () => uiState.toasts.map((toast: any) => toast.msg).join(' | ');
async function turns(count = 80) { for (let i = 0; i < count; i++) await vi.advanceTimersByTimeAsync(0); }

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    localStorage.clear();
    uiState.toasts = [];
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    (window as any).ZoeErrors = { capture: vi.fn() };
    vi.stubGlobal('confirm', () => true);
    held = null;
    hold = false;
    memory = createScanMemorySdk();
    const created = getServerNow() - 3 * 3600000;
    closedBefore = created + 3600000;
    day = getZoneDateKey(created, 0);
    const barcode = (code: string, extra = {}) => ({ code, time: '08:00:00', cod: 10, dod: 0, locker: 'N/A', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: created, ...extra });
    const item = { id: ID, phone: '012345678', scanDate: day, time: '08:00:00', createdAt: created, count: 2, cod: 20, dod: 0, price: 20, isClosed: false, isCalled: false, barcode: 'LATEA',
        callMark: 'no-answer', callMarkTime: created + 60000,
        barcodes: [barcode('LATEA', { isClosed: true, closedAt: closedBefore, closedBy: OTHER }), barcode('LATEB')] };
    memory.put(HISTORY + '/' + ID, item);
    memory.put('zoew_restore_policy/shop', { v: 1, mode: 'local', scope: HOST, branch: '', epoch: 1 });
    const commit = memory.sdk.runTransaction;
    memory.sdk.runTransaction = ((ref: any, update: any) => {
        if (!hold || held || ref.path !== HISTORY + '/' + ID) return commit(ref, update);
        return new Promise((resolve, reject) => {
            held = { settle: async (answer) => {
                if (answer === 'landed-unknown') await commit(ref, update);
                if (answer === 'landed' || answer === 'ran') resolve(await commit(ref, update) as any);
                else if (answer === 'refused') resolve({ committed: false, snapshot: { val: () => row(), exists: () => true } } as any);
                else reject(Object.assign(new Error('late ' + answer), answer === 'not-applied' ? { txOutcome: 'not-applied' } : {}));
                await turns();
            } };
        });
    }) as any;
    const db = { name: 'late-close', app: { options: { databaseURL: HOST } } };
    firebaseState.db = db as any;
    firebaseState.fb = memory.sdk as any;
    firebaseState.firebaseConfig = { databaseURL: HOST } as any;
    firebaseState.auth = { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } } as any;
    localStorage.setItem('zoew_firebase_config', JSON.stringify(firebaseState.firebaseConfig));
    firebaseState.authGeneration++;
    acceptFixtureSession();
    Object.assign(firebaseState, { isDatabaseInitialized: true, isDatabaseConnected: true, sessionExpiryCheck: 'live', serverClockTrusted: true,
        hasEverConnectedToDatabase: true, dbListenersFailed: false, serverTimeOffsetMs: 0 });
    for (const [name, path] of Object.entries({ dbRefHistory: HISTORY, dbRefDeleted: 'zoew_recently_deleted_cod_dod', dbRefDailyRevenue: 'zoew_daily_revenue_cod_dod',
        dbRefMonthlyRevenue: 'zoew_monthly_revenue_cod_dod', dbRefDailyPickup: PICKUP, dbRefDailyCollected: COLLECTED })) (firebaseState as any)[name] = memory.sdk.ref(db, path);
    dataState.scanHistory = [JSON.parse(JSON.stringify(item))];
    dataState.deletedItems = [];
    dataState.dailyRevenueData = {};
    dataState.monthlyRevenueData = {};
    dataState.dailyPickupData = {};
    dataState.dailyCollectedData = {};
});

afterEach(() => {
    firebaseState.authGeneration++;
    firebaseState.isDatabaseConnected = false;
    firebaseState.db = null;
    localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (window as any).ZoeErrors;
});

const actions = [
    ['មួយ Barcode', () => toggleIndividualBarcodeClose(ID, 'LATEB')],
    ['ទាំងជួរ', () => toggleCloseStatus(ID)]
] as const;

async function begin(run: () => Promise<any>) {
    hold = true;
    const working = run();
    await turns();
    expect(held, 'server ទទួលសំណើ តែមិនទាន់ឆ្លើយ').not.toBeNull();
    expect(local().isClosed, 'App បង្ហាញថាបិទភ្លាម').toBe(true);
    return working;
}

async function stall(run: () => Promise<any>) {
    const working = begin(run);
    await turns();
    await vi.advanceTimersByTimeAsync(DB_OP_TIMEOUT_MS + 1);
    await turns();
    expect(await working).toBeUndefined();
    expect(toasts()).toContain('⏳ បណ្តាញឆ្លើយមិនចេញ');
    expect(local().isClosed, 'មិនទាន់ដឹង ➜ មិនត្រឡប់').toBe(true);
    uiState.toasts = [];
}

async function recover() {
    for (let i = 0; i < 3; i++) {
        await resumePickupIntents();
        await turns();
        await vi.advanceTimersByTimeAsync(60000);
        await turns();
    }
}

const serverChanges: Array<[string, () => void]> = [
    ['SDK បោះបង់ (គ្មានអ្វីប្តូរលើ server)', () => {}],
    ['ទូរស័ព្ទផ្សេងកំពុងកែតម្លៃ', () => memory.put(HISTORY + '/' + ID, { ...row(), pricePending: { v: 1, token: 'op_price_pending_1', at: getServerNow() } })],
    ['ទូរស័ព្ទផ្សេងដក Barcode នោះ', () => memory.put(HISTORY + '/' + ID, { ...row(), barcodes: [row().barcodes[0]], count: 1, cod: 10, price: 10, isClosed: true, closedAt: closedBefore })],
    ['ទូរស័ព្ទផ្សេងលុបជួរ', () => memory.put(HISTORY + '/' + ID, null)]
];

describe.each(actions)('បិទ «យក» %s ៖ server ឆ្លើយក្រោយ App ឈប់រង់ចាំ', (_name, run) => {
    it.each(['refused', 'not-applied'] as const)('ឆ្លើយ %s ➜ ជួរត្រឡប់ដូចដើមគ្រប់វាល · «យករួច» មិនរាប់ · ការស្តារមិនបិទវា', async (answer) => {
        const before = local();
        await stall(run);
        await held!.settle(answer);
        expect(local()).toEqual(before);
        expect(toasts()).toContain('⚠️');
        await recover();
        expect(row()).toEqual(before);
        expect([pickedUp(), collectedCodes(), readPickupJournal()]).toEqual([[], [], []]);
    });

    it.each(serverChanges.flatMap(([name, change]) => [[name, 'ទាន់ពេល', change], [name, 'យឺត', change]] as const))('%s · server បដិសេធ%s ➜ ប្រាប់ថាមិនបានរក្សាទុក ហើយការស្តារមិនបិទវា', async (name, when, change) => {
        const before = local();
        const working = when === 'យឺត' ? stall(run) : begin(run);
        await turns();
        if (when === 'យឺត') await working;
        change();
        const truth = row();
        await held!.settle(name.startsWith('SDK') ? 'refused' : 'ran');
        if (when === 'ទាន់ពេល') expect(await working).toBe(false);
        expect(toasts()).toContain('ស្ថានភាពថ្មីមិនត្រូវបានរក្សាទុក');
        expect(local()).toEqual(before);
        expect(readPickupJournal()).toEqual([]);
        if (truth?.pricePending) { delete truth.pricePending; memory.put(HISTORY + '/' + ID, truth); }
        await recover();
        expect(row()).toEqual(truth);
        expect([pickedUp(), collectedCodes()]).toEqual([[], []]);
    });

    it.each([['unknown', false], ['landed-unknown', true]] as const)('ចម្លើយមិនច្បាស់ (%s) ➜ ការស្តារអាន server ហើយបញ្ចប់ការបិទតែម្ដង', async (answer, landed) => {
        await stall(run);
        await held!.settle(answer);
        expect([row().isClosed, readPickupJournal()]).toEqual([landed, [expect.objectContaining({ item: ID })]]);
        await recover();
        expect(row().barcodes.map((barcode: any) => barcode.isClosed)).toEqual([true, true]);
        expect(pickedUp()).toContain(pickupBarcodeKey('LATEB'));
        expect(collectedCodes()).toContain(pickupBarcodeKey('LATEB'));
        expect(readPickupJournal()).toEqual([]);
    });

    it('ចុះហើយ តែចម្លើយយឺត ➜ ប្រាប់ថារួច · ទូរស័ព្ទដែលបិទមុននៅដដែល · «យករួច» និងប្រាក់យកគ្រប់', async () => {
        await stall(run);
        await held!.settle('landed');
        expect(toasts()).toContain('✅ បណ្តាញត្រឡប់មកវិញ — បានបិទ');
        expect(row().barcodes.map((barcode: any) => [barcode.isClosed, barcode.closedBy])).toEqual([[true, OTHER], [true, device.key]]);
        expect(pickedUp()).toContain(pickupBarcodeKey('LATEB'));
        expect(collectedCodes()).toContain(pickupBarcodeKey('LATEB'));
        expect(readPickupJournal()).toEqual([]);
    });
});

describe('បញ្ជី Barcode បើក ពេល server បដិសេធយឺត', () => {
    const other = { id: 'id_lateother', phone: '012345679', createdAt: 1, count: 1, isClosed: false, barcodes: [{ code: 'OTHERA', cod: 1, dod: 0, isClosed: false, createdAt: 1 }] };
    const listed = () => ({ row: uiState.activeParentItemId, codes: (uiState.viewListView || []).map((entry: any) => [entry.code, entry.closed]) });

    beforeEach(() => {
        registerModalMeta('viewListModal', {} as any);
        uiState.modalDisplay = {};
        dataState.scanHistory.push(JSON.parse(JSON.stringify(other)) as any);
        openViewListModal(ID);
    });
    afterEach(() => { unregisterModalMeta('viewListModal'); uiState.modalDisplay = {}; uiState.modalStack = []; uiState.isModalOpen = false; });

    it('បញ្ជីរបស់ជួរនោះ ➜ Barcode បង្ហាញថាមិនទាន់យកវិញភ្លាម', async () => {
        expect(listed()).toEqual({ row: ID, codes: [['LATEA', true], ['LATEB', false]] });
        await stall(() => toggleIndividualBarcodeClose(ID, 'LATEB'));
        expect(listed()).toEqual({ row: ID, codes: [['LATEA', true], ['LATEB', true]] });
        await held!.settle('refused');
        expect(listed()).toEqual({ row: ID, codes: [['LATEA', true], ['LATEB', false]] });
    });

    it('បុគ្គលិកបើកបញ្ជីរបស់ជួរផ្សេងហើយ ➜ បញ្ជីនោះមិនត្រូវប្តូរ', async () => {
        await stall(() => toggleIndividualBarcodeClose(ID, 'LATEB'));
        openViewListModal(other.id);
        await held!.settle('refused');
        expect(listed()).toEqual({ row: other.id, codes: [['OTHERA', false]] });
        expect(local().barcodes.map((barcode: any) => barcode.isClosed)).toEqual([true, false]);
    });
});

describe.each([
    ['មួយ Barcode', () => toggleIndividualBarcodeClose(ID, 'LATEA'), ['LATEA']],
    ['ទាំងជួរ', () => toggleCloseStatus(ID), ['LATEA', 'LATEB']]
] as const)('បើកវិញ %s ៖ server បដិសេធ', (_name, run, reopened) => {
    const changes: Array<[string, () => void]> = [
        serverChanges[0],
        serverChanges[1],
        ['ទូរស័ព្ទផ្សេងដក Barcode នោះ', () => memory.put(HISTORY + '/' + ID, { ...row(), barcodes: row().barcodes.filter((barcode: any) => barcode.code !== reopened[0]), count: 1, cod: 10, price: 10 })],
        serverChanges[3]
    ];

    it.each(changes.flatMap(([name, change]) => [[name, 'ទាន់ពេល', change], [name, 'យឺត', change]] as const))('%s · %s ➜ កញ្ចប់នៅបិទ · «យករួច» នៅដដែល · ការស្តារមិនបើកវា', async (name, when, change) => {
        const closedAt = closedBefore + 1000;
        const { callMark: _mark, callMarkTime: _markTime, ...open } = row();
        const closed = { ...open, isClosed: true, closedAt, barcodes: open.barcodes.map((barcode: any) => ({ ...barcode, isClosed: true, closedAt: barcode.closedAt || closedAt, closedBy: OTHER })) };
        const counted = { packagesPickedUp: 2, pickedUpPhones: { '012345678': 2 }, pickedUpBarcodes: { [pickupBarcodeKey('LATEA')]: '012345678', [pickupBarcodeKey('LATEB')]: '012345678' }, pickupRevision: 4, pickupResetEpoch: 0 };
        memory.put(HISTORY + '/' + ID, closed);
        memory.put(PICKUP + '/' + day, counted);
        dataState.scanHistory = [JSON.parse(JSON.stringify(closed))];
        dataState.dailyPickupData = { [day]: JSON.parse(JSON.stringify(counted)) };
        const before = local();
        hold = true;
        const working = run();
        await turns();
        expect(held, 'server ទទួលសំណើ តែមិនទាន់ឆ្លើយ').not.toBeNull();
        expect(local().barcodes.filter((barcode: any) => !barcode.isClosed).map((barcode: any) => barcode.code), 'App បង្ហាញថាបើកភ្លាម').toEqual(reopened);
        if (when === 'យឺត') {
            await vi.advanceTimersByTimeAsync(DB_OP_TIMEOUT_MS + 1);
            await turns();
            expect(await working).toBeUndefined();
            uiState.toasts = [];
        }
        change();
        const truth = row();
        await held!.settle(name.startsWith('SDK') ? 'refused' : 'ran');
        if (when === 'ទាន់ពេល') expect(await working).toBe(false);
        expect(toasts()).toContain('ស្ថានភាពថ្មីមិនត្រូវបានរក្សាទុក');
        expect(local()).toEqual(before);
        if (truth?.pricePending) { delete truth.pricePending; memory.put(HISTORY + '/' + ID, truth); }
        await recover();
        expect(row()).toEqual(truth);
        expect(memory.get(PICKUP + '/' + day)).toMatchObject({ packagesPickedUp: 2, pickedUpBarcodes: counted.pickedUpBarcodes });
        expect(readPickupJournal()).toEqual([]);
    });
});
