import { acceptFixtureSession } from './helpers/accepted-session';
/**
 * ⛔ A994 ៖ «កែលេខទូរស័ព្ទ» សរសេរ ២ ដងដាច់ពីគ្នា — ជួរ (`zoew_scan_history_cod_dod/<id>`) និងម្ចាស់ «យករួច» (`zoew_daily_pickup_cod_dod/<ថ្ងៃ>/pickedUpBarcodes`)។
 *    បណ្តាញដាច់ ឬ App បិទចន្លោះនោះ ➜ កំណត់ត្រាបម្រុងនៃការកែលេខគ្មានផ្លូវចេញ ៖ «⏳ ការផ្ទៀងទិន្នន័យ» នៅជាប់រហូត ហើយ «យករួច» អាចនៅក្រោមលេខចាស់។
 *    វាស់លើ App ពិត (lab `storm` Firefox · Firebase · និង `tooktwo` «phone») ទាំង Firebase និង Supabase។ លុយមិនប៉ះទេ។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const form = vi.hoisted(() => ({ phone: '' }));
vi.mock('../../../../ZoeW/src/app/refs', async (original) => {
    const real: any = await original();
    return { ...real, fieldValue: (name: string) => name === 'editPhoneInput' ? form.phone : '', setFieldValue: () => {}, focusField: () => {} };
});

import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import * as cleanup from '../../../../ZoeW/src/domain/cleanup';
import * as pickup from '../../../../ZoeW/src/domain/pickup';
import { saveEditedPhone } from '../../../../ZoeW/src/features/entry-ops';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const PICKUP = 'zoew_daily_pickup_cod_dod';
const COLLECTED = 'zoew_daily_collected_cod_dod';
const H = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 9, 5, 9, 30, 0);
const DAY = getZoneDateKey(NOW - H, 0);
const OLD = '0960007345';
const NEW = '0971112223';
const CODE = '77160000000012';
const OTHER = '77160000000029';
const CONFIG = JSON.stringify({ apiKey: 'k', databaseURL: 'https://phone-a994-default-rtdb.firebaseio.com', projectId: 'p' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const copy = (value: any) => value === undefined || value === null ? null : JSON.parse(JSON.stringify(value));
type Line = 'ok' | 'never' | 'lost' | 'refused';
const lab = { store: {} as Record<string, any>, history: 'ok' as Line, pickup: 'ok' as Line, writes: [] as string[], recovery: { blocked: 0, recovering: false, pending: 0 } as any };

const at = (path: string) => copy(path.split('/').filter(Boolean).reduce((node: any, part) => node && typeof node === 'object' ? node[part] : undefined, lab.store));
function put(path: string, value: any) {
    const parts = path.split('/').filter(Boolean), last = parts.pop()!;
    let node: any = lab.store;
    for (const part of parts) node = node[part] && typeof node[part] === 'object' ? node[part] : node[part] = {};
    if (value === null || value === undefined) delete node[last];
    else node[last] = copy(value);
}
const lineOf = (path: string): Line => path.startsWith(HISTORY) ? lab.history : path.startsWith(PICKUP) ? lab.pickup : 'ok';
function makeFb() {
    return {
        getIdTokenResult: async () => ({ token: 't' }),
        ref: (_db: unknown, path: string) => ({ path }),
        get: async (ref: any) => { await sleep(1); const value = at(ref.path); return { val: () => value, exists: () => value !== null }; },
        update: async (ref: any, payload: any) => { await sleep(1); for (const key of Object.keys(payload)) put(ref.path + '/' + key, payload[key]); },
        set: async (ref: any, value: any) => { await sleep(1); put(ref.path, value); },
        runTransaction: async (ref: any, updater: any) => {
            const line = lineOf(ref.path);
            if (line === 'never') return new Promise(() => {});
            await sleep(1);
            const before = at(ref.path), next = line === 'refused' ? undefined : updater(copy(before));
            if (next !== undefined) { put(ref.path, next); lab.writes.push(ref.path); }
            if (line === 'lost') return new Promise(() => {});
            const value = at(ref.path);
            return { committed: next !== undefined, snapshot: { val: () => value } };
        },
        recoveryState: () => lab.recovery,
        onValue: () => () => {},
        off: () => {},
        increment: (n: number) => n
    };
}
function seed(closed: boolean) {
    const barcodes = [CODE, OTHER].map((code) => ({ code, isClosed: closed, cod: 4, dod: 0, isDeducted: false, isFromDeletion: false, createdAt: NOW - 2 * H, time: '15:30:00', ...(closed ? { closedAt: NOW - H } : {}) }));
    put(HISTORY + '/row1', { id: 'row1', phone: OLD, scanDate: DAY, isClosed: closed, createdAt: NOW - 2 * H, cod: 8, dod: 0, price: 8, count: 2, barcode: CODE, time: '15:30:00 (' + DAY + ')', barcodes, ...(closed ? { closedAt: NOW - H } : {}) });
    put('zoew_barcode_registry', { [CODE]: true, [OTHER]: true });
    put(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: 3, pickupResetEpoch: 1 });
    if (!closed) return;
    put(PICKUP + '/' + DAY, { pickupRevision: 3, pickupResetEpoch: 1, packagesPickedUp: 2, pickedUpPhones: { [OLD]: 2 }, pickedUpBarcodes: { [CODE]: OLD, [OTHER]: OLD } });
    put(COLLECTED + '/' + DAY, { [CODE]: { c: 4, d: 0 }, [OTHER]: { c: 4, d: 0 } });
}
const rowsOf = (root: string) => Object.entries(at(root) || {}).map(([id, value]: any) => ({ ...value, id }));
function look() {
    dataState.scanHistory = rowsOf(HISTORY) as any;
    dataState.deletedItems = rowsOf(TRASH) as any;
    dataState.dailyPickupData = at(PICKUP) || {};
    dataState.dailyCollectedData = at(COLLECTED) || {};
}
function newPage() {
    firebaseState.authGeneration++;
    pickup.pickupIntentsLive.clear();
    cleanup.cleanupJournalLive.clear();
    lab.history = lab.pickup = 'ok';
    look();
}
async function tick() {
    look();
    await pickup.resumePickupIntents();
    await sleep(15);
    expect(dataState.pickupResumeInFlight).toBe(false);
}
const later = (ms: number) => { vi.setSystemTime(new Date(NOW + ms)); };
const owners = () => at(PICKUP + '/' + DAY + '/pickedUpBarcodes');
const waiting = () => pickup.pickupPendingSummary();
const money = () => at(COLLECTED + '/' + DAY);
async function edit(phone = NEW) {
    form.phone = phone;
    uiState.editingItemId = 'row1';
    const saving = saveEditedPhone();
    await sleep(60);
    return saving;
}
/** ទំព័រដែលស្លាប់មិនដែលឮចម្លើយ ៖ promise នៃការរក្សាទុកមិនចប់ */
async function editAndDie(phone = NEW) {
    form.phone = phone;
    uiState.editingItemId = 'row1';
    void saveEditedPhone();
    await sleep(60);
    expect(pickup.readPickupJournal(), 'លក្ខខណ្ឌមុន ៖ កំណត់ត្រាបម្រុងនៅពេលទំព័រស្លាប់').toHaveLength(1);
    newPage();
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    Object.assign(lab, { store: {}, history: 'ok', pickup: 'ok', writes: [], recovery: { blocked: 0, recovering: false, pending: 0 } });
    appLocalStore.clear();
    appLocalStore.setItem('zoew_firebase_config', CONFIG);
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    uiState.toasts = [];
    uiState.editingPhoneShown = null;
    viewState.editPhoneBusy = null;
    pickup.pickupIntentsLive.clear();
    cleanup.cleanupJournalLive.clear();
    firebaseState.authGeneration++;
    firebaseState.auth = { currentUser: { uid: 'phone-a994' } } as any;
    firebaseState.firebaseConfig = JSON.parse(CONFIG);
    acceptFixtureSession();
    Object.assign(firebaseState, { db: { a994: true }, isDatabaseInitialized: true, dbListenersFailed: false, isDatabaseConnected: true, serverClockTrusted: true, serverTimeOffsetMs: 0,
        fb: makeFb(), dbRefHistory: { path: HISTORY }, dbRefDeleted: { path: TRASH }, dbRefDailyPickup: { path: PICKUP }, dbRefDailyCollected: { path: COLLECTED },
        dbRefDailyRevenue: { path: 'zoew_daily_revenue_cod_dod' }, dbRefMonthlyRevenue: { path: 'zoew_monthly_revenue_cod_dod' }, dbRefRegistry: { path: 'zoew_barcode_registry' }, dbLivenessProbe: Promise.resolve(null) });
    (window as any).ZoeErrors = { capture: () => {} };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (window as any).ZoeErrors;
    Object.assign(firebaseState, { dbLivenessProbe: null, serverClockTrusted: false, isDatabaseConnected: false, isDatabaseInitialized: false });
    appLocalStore.clear();
});

describe('កែលេខទូរស័ព្ទ ហើយ App បិទ ឬបណ្តាញដាច់ពាក់កណ្តាល', () => {
    it('គ្មានអ្វីដាច់ ៖ ម្ចាស់ «យករួច» ទៅលេខថ្មី ហើយគ្មានអ្វីរង់ចាំ', async () => {
        seed(true); look();
        await edit();
        expect(at(HISTORY + '/row1').phone).toBe(NEW);
        expect(owners()).toEqual({ [CODE]: NEW, [OTHER]: NEW });
        expect(pickup.readPickupJournal()).toEqual([]);
    });

    it('ជួរទៅដល់ Server ហើយ App បិទមុន «យករួច» ចេញ ៖ បើក App ➜ លេខថ្មី ហើយ «⏳» បាត់ភ្លាម', async () => {
        seed(true); look();
        const before = money();
        lab.history = 'lost'; lab.pickup = 'never';
        await editAndDie();
        expect(at(HISTORY + '/row1').phone).toBe(NEW);
        expect(owners(), 'លក្ខខណ្ឌមុន ៖ «យករួច» នៅលេខចាស់').toEqual({ [CODE]: OLD, [OTHER]: OLD });
        await tick();
        expect(owners()).toEqual({ [CODE]: NEW, [OTHER]: NEW });
        expect(at(PICKUP + '/' + DAY)).toMatchObject({ packagesPickedUp: 2, pickedUpPhones: { [NEW]: 2 } });
        expect(waiting()).toMatchObject({ total: 0, held: 0 });
        expect(money(), 'លុយមិនប៉ះ').toEqual(before);
    });

    it('កញ្ចប់មិនទាន់យក ៖ ជួរទៅដល់ Server ហើយ App បិទ ➜ «⏳» បាត់ភ្លាម ហើយគ្មាន «យករួច» កើត', async () => {
        seed(false); look();
        lab.history = 'lost';
        await editAndDie();
        await tick();
        expect(at(HISTORY + '/row1').phone).toBe(NEW);
        expect(owners()).toBeNull();
        expect(waiting()).toMatchObject({ total: 0, held: 0 });
    });

    it.each([true, false])('ការកែមិនដែលចេញពីទូរស័ព្ទ (កញ្ចប់យករួច %s) ៖ រង់ចាំក្នុងពេលខ្លី រួច «⏳» បាត់ ហើយ «យករួច» នៅលេខរបស់ជួរ', async (closed) => {
        seed(closed); look();
        lab.history = lab.pickup = 'never';
        await editAndDie();
        await tick();
        expect(waiting().total, 'ការសរសេរចាស់អាចនៅតាមផ្លូវ').toBe(1);
        later(pickup.PICKUP_PHONE_HOLD_MS + 1000);
        await tick();
        expect(at(HISTORY + '/row1').phone).toBe(OLD);
        expect(owners()).toEqual(closed ? { [CODE]: OLD, [OTHER]: OLD } : null);
        expect(waiting()).toMatchObject({ total: 0, held: 0 });
        expect(pickup.PICKUP_PHONE_HOLD_MS).toBeLessThanOrEqual(2 * 60 * 1000);
    });

    it('«យករួច» ទៅលេខថ្មីមុន តែជួរមិនដែលទៅដល់ ៖ «យករួច» ត្រឡប់ទៅលេខរបស់ជួរ', async () => {
        seed(true); look();
        lab.history = 'never'; lab.pickup = 'lost';
        await editAndDie();
        expect(owners(), 'លក្ខខណ្ឌមុន ៖ «យករួច» នៅលេខថ្មី').toEqual({ [CODE]: NEW, [OTHER]: NEW });
        later(pickup.PICKUP_PHONE_HOLD_MS + 1000);
        await tick();
        expect(owners()).toEqual({ [CODE]: OLD, [OTHER]: OLD });
        expect(waiting().total).toBe(0);
    });

    it('ជួរទៅដល់យឺត ក្រោយ App បើកវិញ ៖ «យករួច» តាមទៅលេខថ្មី', async () => {
        seed(true); look();
        lab.history = lab.pickup = 'never';
        await editAndDie();
        await tick();
        expect(waiting().total).toBe(1);
        put(HISTORY + '/row1/phone', NEW);
        later(20000);
        await tick();
        expect(owners()).toEqual({ [CODE]: NEW, [OTHER]: NEW });
        expect(waiting().total).toBe(0);
    });

    it('ឧបករណ៍ផ្សេងកែទៅលេខទីបី ៖ «យករួច» តាមលេខរបស់ជួរ មិនមែនលេខចាស់របស់ទូរស័ព្ទនេះ', async () => {
        seed(true); look();
        lab.history = lab.pickup = 'never';
        await editAndDie();
        put(HISTORY + '/row1/phone', '0990009999');
        later(pickup.PICKUP_PHONE_HOLD_MS + 1000);
        await tick();
        expect(owners()).toEqual({ [CODE]: '0990009999', [OTHER]: '0990009999' });
        expect(waiting().total).toBe(0);
    });

    it('ការសរសេររបស់ទូរស័ព្ទនេះនៅកំពុងផ្ទៀង ៖ រង់ចាំ ទោះហួសពេល', async () => {
        seed(true); look();
        lab.history = lab.pickup = 'never';
        await editAndDie();
        later(pickup.PICKUP_PHONE_HOLD_MS + 1000);
        for (const state of [{ recovering: true }, { blocked: 1 }, { pending: 1 }, { deferred: true }, { external: 1 }]) {
            lab.recovery = { blocked: 0, recovering: false, pending: 0, ...state };
            await tick();
            expect(waiting().total, JSON.stringify(state)).toBe(1);
        }
        lab.recovery = { blocked: 0, recovering: false, pending: 0 };
        await tick();
        expect(waiting().total).toBe(0);
    });

    it('នាឡិកា Server មិនទាន់ទុកចិត្ត ៖ មិនបញ្ចប់ការដែលមិនទាន់ដឹងលទ្ធផល', async () => {
        seed(true); look();
        lab.history = lab.pickup = 'never';
        await editAndDie();
        later(pickup.PICKUP_PHONE_HOLD_MS + 1000);
        firebaseState.serverClockTrusted = false;
        await tick();
        expect(waiting().total).toBe(1);
    });

    it('កំណត់ត្រាចាស់ដែលជាប់តាំងពីកំណែមុន (គ្មានលេខដែលចង់បាន) ៖ បាត់ដោយខ្លួនឯង', async () => {
        seed(true); look();
        lab.history = 'lost'; lab.pickup = 'never';
        await editAndDie();
        const { phoneKey: _phoneKey, ...old } = pickup.readPickupJournal()[0];
        expect(pickup.writePickupJournal([{ ...old, hold: 'recovery-pending' }])).toBe(true);
        later(24 * H);
        await tick();
        expect(owners()).toEqual({ [CODE]: NEW, [OTHER]: NEW });
        expect(waiting().total).toBe(0);
    });

    it('Reset «យករួច» ក្រោយការកែ ៖ Reset នៅ ហើយគ្មានអ្វីរង់ចាំ', async () => {
        seed(true); look();
        lab.history = 'lost'; lab.pickup = 'never';
        await editAndDie();
        put(PICKUP + '/' + DAY, pickup.pickupResetRecord(at(PICKUP + '/' + DAY)));
        await tick();
        expect(at(PICKUP + '/' + DAY)).toMatchObject({ packagesPickedUp: 0 });
        expect(owners()).toBeNull();
        expect(waiting().total).toBe(0);
    });
});

describe('ការកែលេខដែល Server មិនទទួល ៖ App នៅបើក', () => {
    it.each([true, false])('ឧបករណ៍ផ្សេងលុបជួរ (កញ្ចប់យករួច %s) ៖ គ្មាន «⏳» នៅសល់ ហើយម្ចាស់ «យករួច» ដដែល', async (closed) => {
        seed(closed); look();
        put(TRASH + '/row1', { ...at(HISTORY + '/row1'), deletedAt: NOW, trashReason: 'delete' });
        put(HISTORY + '/row1', null);
        expect(await edit()).toBe(false);
        await sleep(30);
        expect(pickup.readPickupJournal()).toEqual([]);
        expect(owners()).toEqual(closed ? { [CODE]: OLD, [OTHER]: OLD } : null);
    });

    it('Server បដិសេធ (ជួរកំពុងរវល់) ៖ គ្មាន «⏳» នៅសល់', async () => {
        seed(true); look();
        lab.history = 'refused';
        expect(await edit()).toBe(false);
        await sleep(30);
        expect(pickup.readPickupJournal()).toEqual([]);
        expect(owners()).toEqual({ [CODE]: OLD, [OTHER]: OLD });
    });

    it('បរាជ័យដោយមិនដឹងលទ្ធផល ៖ កំណត់ត្រានៅ ហើយបញ្ចប់តាមជួរពិត', async () => {
        seed(true); look();
        const fb: any = firebaseState.fb, send = fb.runTransaction;
        fb.runTransaction = (ref: any, updater: any) => ref.path.startsWith(HISTORY)
            ? send(ref, updater).then(() => { throw Object.assign(new Error('Write outcome unknown'), { txOutcome: 'unknown' }); }) : send(ref, updater);
        expect(await edit()).toBe(false);
        await sleep(30);
        expect(pickup.readPickupJournal(), 'លទ្ធផលមិនដឹង ➜ មិនសន្មត').toHaveLength(1);
        fb.runTransaction = send;
        await tick();
        expect(at(HISTORY + '/row1').phone).toBe(NEW);
        expect(owners()).toEqual({ [CODE]: NEW, [OTHER]: NEW });
        expect(pickup.readPickupJournal()).toEqual([]);
    });
});

