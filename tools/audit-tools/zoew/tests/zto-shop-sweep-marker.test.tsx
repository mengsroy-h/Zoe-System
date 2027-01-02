import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
/**
 * ⛔ ZTO-M2 (លុយ) ៖ ការរង់ចាំបញ្ជី «ចុះហត្ថលេខា» មុនសម្អាត ៧ ថ្ងៃ ត្រូវជាច្បាប់ **ទូទាំងហាង** មិនមែនតែឧបករណ៍ដែលបើក ZTO។
 *
 * មុនកែ ៖ ការកំណត់ ZTO (Lookup · Fast Mode · កុងតាក់បិទស្វ័យប្រវត្តិ) នៅក្នុង localStorage របស់ឧបករណ៍នីមួយៗ ➜ ឧបករណ៍ A (ZTO) រង់ចាំ
 * ប៉ុន្តែឧបករណ៍ B (ទូរស័ព្ទបុគ្គលិក គ្មាន ZTO) រត់ `runAutomaticCleanupRules()` លើទិន្នន័យរួមដដែល ➜ ដកលុយកញ្ចប់ដែលអតិថិជនយករួច
 * (ចុះហត្ថលេខាក្នុង ZTO Palm) មុន A អានបញ្ជី។
 *
 * ច្បាប់ ៖ ឧបករណ៍ ZTO សរសេរសញ្ញាហាង `zoew_settings/zto_signed_sweep` = `{ activeAt, completeAt }` (ម៉ោង Server · រៀងរាល់
 * `ZTO_SHOP_SWEEP_MARK_GAP_MS` យ៉ាងច្រើនម្តង) ក្រោយការអានដែលវាស់បាន · `completeAt` = ពេលចាប់ផ្តើមការអានពេញលេញ។ ឧបករណ៍គ្មាន ZTO
 * រង់ចាំ ពេលសញ្ញាសកម្ម (`activeAt` ក្នុង `ZTO_SHOP_SWEEP_ACTIVE_MS`) ហើយ `completeAt` មុនពេលកញ្ចប់ផុតកំណត់ ➜ ≤ `ZTO_ABANDON_HOLD_MAX_MS`
 * ក្នុងមួយវគ្គ (មិនជាប់រហូត)។ សញ្ញាចាស់ជាងនេះ តែក្នុង `ZTO_SHOP_SWEEP_KEPT_MS` (ហាងបើកព្រឹក ៖ ទូរស័ព្ទ ZTO មិនទាន់បើក) ➜ រង់ចាំ 30 នាទីម្តង
 * ការបិទបើក App ខ្លីៗមិនចាប់ផ្តើមរាប់ឡើងវិញ។ គ្មានសញ្ញា · សញ្ញាចាស់ជាង `ZTO_SHOP_SWEEP_KEPT_MS` · rules មិនទាន់ Publish (`permission_denied`) ➜ សម្អាតធម្មតា។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const { assertBooleanGroupingEquivalent } = createRequire(import.meta.url)('./helpers/rules-boolean-grouping.cjs');
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { cleanupInFlight, runAutomaticCleanupRules } from '../../../../ZoeW/src/domain/cleanup';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import * as zto from '../../../../ZoeW/src/features/zto-status';
import { detachDatabaseListeners, initDatabaseListeners } from '../../../../ZoeW/src/services/db-listeners';
import * as shop from '../../../../ZoeW/src/services/zto-shop-sweep';

const h = vi.hoisted(() => ({ ok: true as any }));
vi.mock('../../../../ZoeW/src/features/barcode-ops', () => ({
    toggleIndividualBarcodeClose: async () => false,
    openEditBarcodePriceModal: () => {},
    closeEditBarcodeModal: () => {},
    saveEditedBarcodePrice: () => {},
    applyBarcodeCloseChange: async (itemId: string, code: string, closed: boolean) => {
        if (h.ok !== true) return h.ok;
        const item = dataState.scanHistory.find((i: any) => i && i.id === itemId);
        const b = item && item.barcodes.find((x: any) => x.code === code);
        if (b) {
            b.isClosed = closed;
            b.closedAt = Date.now();
            item.isClosed = item.barcodes.every((x: any) => x.isClosed);
            if (item.isClosed) item.closedAt = Date.now();
        }
        return true;
    }
}));
vi.mock('../../../../ZoeW/src/features/barcode-remove', async (original) => ({ ...(await original<any>()), openViewListModal: () => {}, removeSingleBarcode: async () => 'failed' }));

const NOW = Date.UTC(2026, 9, 6, 3, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;
const PATH = 'zoew_settings/zto_signed_sweep';
const ZTO_CFG = JSON.stringify({ enabled: true, fastMode: true, url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const M = shop as any;
const HOLD_MAX = zto.ZTO_ABANDON_HOLD_MAX_MS;

let tx: string[] = [];
let shared: any = null;
let updates: any[] = [];
let listeners: Record<string, { ok: (s: any) => void; fail: (e: any) => void }[]> = {};
let denyMarker = false;
let queueDelivery = false;

function openItem(id: string, code: string, ageMs: number) {
    return { id, phone: '0960007345', scanDate: getZoneDateKey(NOW - ageMs, 0), isClosed: false, createdAt: NOW - ageMs,
        cod: 1, dod: 0, count: 1, barcode: code, barcodes: [{ code, isClosed: false, cod: 1, dod: 0 }] };
}

function signedPage(codes: string[], extra: any = {}) {
    return json(Object.assign({ success: true, list: true, enabled: true, kind: 'signed', page: 1, pages: 1, total: codes.length,
        rows: [], otherScans: 0, signedScans: codes.length, signed: codes, signedOk: true }, extra));
}

const abandoned = (id: string) => tx.includes('zoew_scan_history_cod_dod/' + id);
const advance = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

async function cleanupNow() {
    cleanupInFlight.clear();
    runAutomaticCleanupRules();
    // Claim start and release are asynchronous; settle the rejected transaction before observing or resetting tx.
    for (let turn = 0; cleanupInFlight.size && turn < 40; turn++) await Promise.resolve();
    expect(cleanupInFlight.size, 'cleanup transaction must settle without advancing the fake clock').toBe(0);
}

function deliver(path: string) {
    (listeners[path] || []).forEach((l) => l.ok({ val: () => (shared ? JSON.parse(JSON.stringify(shared)) : null) }));
}

function asDeviceA() {
    appLocalStore.setItem('zoew_lookup_api_config', ZTO_CFG);
    clearCustomerDataTableCache();
    zto.clearZtoPickupStatusStore();
}

function asDeviceB() {
    appLocalStore.removeItem('zoew_lookup_api_config');
    clearCustomerDataTableCache();
    zto.clearZtoPickupStatusStore();
}

async function sweepA(codes: string[], readMs = 0, extra: any = {}) {
    asDeviceA();
    vi.stubGlobal('fetch', vi.fn(async () => { if (readMs) advance(readMs); return signedPage(codes, extra); }));
    ztoState.ztoStatusInFlight = false;
    await zto.runZtoStatusSweep(false);
    await flush();
}

function attach() {
    firebaseState.dbRefZtoSignedSweep = firebaseState.fb.ref(firebaseState.db, PATH);
    initDatabaseListeners();
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    appLocalStore.clear();
    clearCustomerDataTableCache();
    zto.clearZtoPickupStatusStore();
    tx = [];
    shared = null;
    updates = [];
    listeners = {};
    denyMarker = false;
    queueDelivery = false;
    h.ok = true;
    cleanupInFlight.clear();
    ztoState.ztoStatusInFlight = false;
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    uiState.isModalOpen = false;
    uiState.toasts = [];
    firebaseState.authGeneration++;
    firebaseState.serverTimeOffsetMs = 0;
    firebaseState.serverClockTrusted = true;
    firebaseState.isDatabaseConnected = true;
    firebaseState.auth = { currentUser: { uid: 'audit-user' } } as any;
    firebaseState.db = { name: 'audit-db' } as any;
    configureFixtureBackend('zto-shop-sweep-marker');
    acceptFixtureSession();
    ['dbRefDailyRevenue', 'dbRefMonthlyRevenue', 'dbRefDailyPickup', 'dbRefDailyCollected', 'dbRefHistory', 'dbRefDeleted', 'dbRefExchangeRate']
        .forEach((k) => { (firebaseState as any)[k] = null; });
    firebaseState.fb = {
        ref: (_db: unknown, path: string) => ({ path }),
        onValue: (ref: { path: string }, ok: (s: any) => void, fail: (e: any) => void) => {
            (listeners[ref.path] = listeners[ref.path] || []).push({ ok, fail });
            if (ref.path === PATH && denyMarker) {
                listeners[ref.path] = listeners[ref.path].filter((l) => l.ok !== ok);
                fail(Object.assign(new Error('permission_denied at /' + PATH), { code: 'PERMISSION_DENIED' }));
            }
        },
        off: (ref: { path: string }) => { delete listeners[ref.path]; },
        update: async (ref: { path: string }, patch: any) => {
            updates.push({ path: ref.path, patch: Object.assign({}, patch) });
            if (ref.path === PATH && denyMarker) throw Object.assign(new Error('permission_denied at /' + PATH), { code: 'PERMISSION_DENIED' });
            if (ref.path === PATH) {
                shared = Object.assign({}, shared || {}, patch);
                if (!queueDelivery) deliver(PATH);
            }
        },
        runTransaction: (ref: { path: string }) => {
            tx.push(ref.path);
            return Promise.reject(Object.assign(new Error('audit: not applied'), { txOutcome: 'not-applied' }));
        },
        getIdTokenResult: async () => ({ token: 'audit-token' })
    } as any;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    try { detachDatabaseListeners(); } catch { }
    vi.useRealTimers();
    vi.unstubAllGlobals();
    appLocalStore.clear();
    firebaseState.dbRefZtoSignedSweep = null;
    firebaseState.db = null as any;
    firebaseState.fb = null as any;
    firebaseState.serverClockTrusted = false;
    firebaseState.isDatabaseConnected = false;
});

describe('ZTO-M2 ៖ ឧបករណ៍គ្មាន ZTO រង់ចាំការអានបញ្ជីចុះហត្ថលេខារបស់ឧបករណ៍ ZTO ក្នុងហាងដដែល', () => {
    it('A (ZTO) អានពេញលេញមុនកញ្ចប់ផុតកំណត់ ➜ B (គ្មាន ZTO) មិនដកលុយ · A អានម្តងទៀតក្រោយផុតកំណត់ ➜ B រង់ចាំពិដានដដែល', async () => {
        dataState.scanHistory = [openItem('x', 'ZTM2000001', 7 * DAY - 10 * MIN)];
        attach();
        deliver(PATH);
        await sweepA([]);
        expect(shared && shared.completeAt, 'A សរសេរ completeAt = ពេលចាប់ផ្តើមការអាន (ម៉ោង Server)').toBe(NOW);
        expect(shared.activeAt).toBe(NOW);
        asDeviceB();
        advance(20 * MIN);
        await cleanupNow();
        expect(abandoned('x'), '⛔ B មិនត្រូវដកលុយ ខណៈ A សកម្ម ហើយមិនទាន់អានក្រោយពេលកញ្ចប់ផុតកំណត់').toBe(false);
        await sweepA([]);
        expect(shared.completeAt, 'ការអានក្រោយផុតកំណត់ ➜ completeAt ថ្មី').toBe(NOW + 20 * MIN);
        asDeviceB();
        await cleanupNow();
        expect(abandoned('x'), 'ត្រារួមមិនបញ្ជាក់ព្រំពេល ➜ B នៅរង់ចាំ').toBe(false);
        for (let i = 0; i <= HOLD_MAX / MIN; i++) { advance(MIN); await cleanupNow(); }
        expect(abandoned('x'), 'ហួសពិដានដដែល ➜ B ដកធម្មតា').toBe(true);
    });

    it('A រកឃើញក្នុងបញ្ជីចុះហត្ថលេខា ➜ បិទ «យករួច» ➜ B មិនដែលដកលុយ', async () => {
        dataState.scanHistory = [openItem('s', 'ZTM2000002', 7 * DAY - 10 * MIN)];
        attach();
        deliver(PATH);
        await sweepA([]);
        asDeviceB();
        advance(20 * MIN);
        await cleanupNow();
        expect(abandoned('s')).toBe(false);
        await sweepA(['ZTM2000002']);
        expect(dataState.scanHistory[0].isClosed, 'A បិទ «យករួច»').toBe(true);
        asDeviceB();
        for (let i = 0; i < 40; i++) { advance(MIN); await cleanupNow(); }
        expect(abandoned('s'), '⛔ កញ្ចប់ដែលយករួចមិនដែលដកលុយ').toBe(false);
    });

    it('A មិនត្រឡប់មកវិញ ➜ B រង់ចាំ ≤ ZTO_ABANDON_HOLD_MAX_MS ហើយដកធម្មតា (មិនជាប់រហូត)', async () => {
        dataState.scanHistory = [openItem('y', 'ZTM2000003', 7 * DAY - 10 * MIN)];
        attach();
        deliver(PATH);
        await sweepA([]);
        asDeviceB();
        advance(20 * MIN);
        await cleanupNow();
        expect(abandoned('y')).toBe(false);
        for (let left = HOLD_MAX - MIN; left > 0; left -= MIN) { advance(MIN); await cleanupNow(); }
        expect(abandoned('y'), 'នៅក្នុងពិដាន ➜ នៅរង់ចាំ').toBe(false);
        advance(2 * MIN);
        await cleanupNow();
        expect(abandoned('y'), 'ហួសពិដាន ➜ ដកធម្មតា').toBe(true);
    });

    it('A បិទតាមបញ្ជីបរាជ័យ (ជុំមិនពេញលេញ) ➜ សញ្ញាសកម្ម តែ completeAt មិនឡើង ➜ B នៅរង់ចាំ', async () => {
        dataState.scanHistory = [openItem('f', 'ZTM2000012', 7 * DAY - 10 * MIN)];
        attach();
        deliver(PATH);
        await sweepA([]);
        advance(20 * MIN);
        h.ok = false;
        await sweepA(['ZTM2000012']);
        expect(dataState.scanHistory[0].isClosed, 'លក្ខខណ្ឌចាំបាច់ ៖ ការបិទបរាជ័យ').toBe(false);
        expect(shared.activeAt, 'ការអានវាស់បាន ➜ activeAt ឡើង').toBe(NOW + 20 * MIN);
        expect(shared.completeAt, '⛔ ជុំមិនពេញលេញ ➜ completeAt មិនឡើង').toBe(NOW);
        asDeviceB();
        await cleanupNow();
        expect(abandoned('f'), '⛔ B មិនដកលុយកញ្ចប់ដែល ZTO ចុះហត្ថលេខា ខណៈ A សាកបិទម្តងទៀត').toBe(false);
    });

    it('completeAt រួមកើនមិនបន្តវគ្គរង់ចាំ ៖ រក្សាពិដានដើម', async () => {
        dataState.scanHistory = [openItem('x', 'ZTM2000013', 7 * DAY - 10 * MIN), openItem('y', 'ZTM2000014', 7 * DAY - 32 * MIN)];
        attach();
        deliver(PATH);
        await sweepA([]);
        asDeviceB();
        advance(11 * MIN);
        for (let i = 0; i < 18; i++) { advance(MIN); await cleanupNow(); }
        expect(abandoned('x'), 'លក្ខខណ្ឌចាំបាច់ ៖ x រង់ចាំ ១៨ នាទី').toBe(false);
        const since = ztoState.ztoAbandonHoldSince;
        const checked = ztoState.ztoAbandonCheckedAt;
        expect(since > 0, 'លក្ខខណ្ឌចាំបាច់ ៖ B មានវគ្គរង់ចាំ').toBe(true);
        queueDelivery = true;
        await sweepA([]);
        appLocalStore.removeItem('zoew_lookup_api_config');
        clearCustomerDataTableCache();
        ztoState.ztoAbandonHoldSince = since;
        ztoState.ztoAbandonCheckedAt = checked;
        queueDelivery = false;
        deliver(PATH);
        await cleanupNow();
        expect(abandoned('x'), 'ត្រារួមមិនបញ្ចប់វគ្គមុនពិដាន').toBe(false);
        expect(ztoState.ztoAbandonHoldSince).toBe(since);
        for (let i = 0; i < 16; i++) { advance(MIN); await cleanupNow(); }
        expect(abandoned('x'), 'ហួសពិដានដើម ➜ x ដក').toBe(true);
        expect(abandoned('y'), '⛔ y ទើបទុំ ត្រូវរង់ចាំពេញពិដានផ្ទាល់ខ្លួន').toBe(false);
        for (let i = 0; i <= HOLD_MAX / MIN; i++) { advance(MIN); await cleanupNow(); }
        expect(abandoned('y'), 'y ហួសពិដានផ្ទាល់ខ្លួន ➜ ដកធម្មតា').toBe(true);
    });

    it('ទិសផ្ទុយ ៖ ហាងគ្មានឧបករណ៍ ZTO (គ្មានសញ្ញា) ➜ B ដកភ្លាម', async () => {
        dataState.scanHistory = [openItem('n', 'ZTM2000004', 8 * DAY)];
        attach();
        deliver(PATH);
        asDeviceB();
        await cleanupNow();
        expect(abandoned('n')).toBe(true);
    });

    it('ទិសផ្ទុយ ៖ សញ្ញាចាស់ជាង ZTO_SHOP_SWEEP_KEPT_MS ➜ B ដកភ្លាម · ក្នុងពិដាន ➜ រង់ចាំ', async () => {
        const active = M.ZTO_SHOP_SWEEP_KEPT_MS;
        expect(typeof active === 'number' && active > 0, 'ZTO_SHOP_SWEEP_KEPT_MS ត្រូវមាន').toBe(true);
        dataState.scanHistory = [openItem('o', 'ZTM2000005', 8 * DAY)];
        attach();
        shared = { activeAt: NOW - active - MIN, completeAt: NOW - active - MIN };
        deliver(PATH);
        asDeviceB();
        await cleanupNow();
        expect(abandoned('o'), 'សញ្ញាចាស់ ➜ ដកភ្លាម').toBe(true);
        dataState.scanHistory = [openItem('p', 'ZTM2000006', 8 * DAY)];
        shared = { activeAt: NOW - active + MIN, completeAt: NOW - 8 * DAY };
        deliver(PATH);
        asDeviceB();
        await cleanupNow();
        expect(abandoned('p'), 'សញ្ញាក្នុងពិដាន ➜ រង់ចាំ').toBe(false);
    });

    it('ព្រឹកបើកហាង (ទូរស័ព្ទ ZTO អានចុងក្រោយ 12 ម៉ោងមុន) ➜ B រង់ចាំ 30 នាទីម្តង ទោះបិទបើក App ខ្លីៗ · យប់ថ្មី ➜ រង់ចាំម្តងទៀត', async () => {
        const marker = (ago: number) => { shared = { activeAt: NOW - ago, completeAt: NOW - ago }; deliver(PATH); };
        dataState.scanHistory = [openItem('m', 'ZTM2000011', 8 * DAY)];
        attach();
        marker(12 * 60 * MIN);
        asDeviceB();
        for (const gap of [0, 10, 10, 9]) { advance(gap * MIN); await cleanupNow(); expect(abandoned('m'), 'មុន 30 នាទី').toBe(false); }
        advance(2 * MIN);
        await cleanupNow();
        expect(abandoned('m'), 'ក្រោយ 30 នាទី').toBe(true);
        expect(zto.ztoAbandonCleanupIsHeld(NOW - DAY), 'កញ្ចប់បន្ទាប់ថ្ងៃដដែល ➜ មិនរង់ចាំម្តងទៀត').toBe(false);
        expect(zto.ztoAbandonCleanupIsHeld(Date.now() - 29 * MIN), 'ទើបហួសពេលទុក ➜ រង់ចាំដល់ 30 នាទី').toBe(true);
        advance(12 * 60 * MIN);
        expect(zto.ztoAbandonCleanupIsHeld(NOW - DAY), 'ព្រឹកថ្មី ➜ រង់ចាំ').toBe(true);
        zto.clearZtoPickupStatusStore();
        advance(8 * DAY);
        expect(zto.ztoAbandonCleanupIsHeld(NOW - DAY), 'ហាងឈប់សម្រាកលើសមួយសប្តាហ៍ ➜ រង់ចាំទូរស័ព្ទ ZTO').toBe(true);
        zto.clearZtoPickupStatusStore();
        advance(22 * DAY);
        expect(zto.ztoAbandonCleanupIsHeld(NOW - DAY), 'ហាងឈប់ប្រើ ZTO លើស 30 ថ្ងៃ ➜ មិនរង់ចាំ').toBe(false);
    });

    it('rules មិនទាន់ Publish (`permission_denied`) ➜ B ដកធម្មតា (គ្មាន toast ដាច់ · គ្មានការរង់ចាំ)', async () => {
        dataState.scanHistory = [openItem('d', 'ZTM2000007', 8 * DAY)];
        denyMarker = true;
        attach();
        asDeviceB();
        await cleanupNow();
        expect(abandoned('d')).toBe(true);
        expect(firebaseState.dbListenersFailed, 'សញ្ញាហាងមិនមែន listener ទិន្នន័យ ➜ មិនប្រកាសដាច់').toBe(false);
    });

    it('សញ្ញាមិនទាន់មកដល់ (listener រង់ចាំ) ➜ រង់ចាំ · មកដល់ទទេ ➜ ដក', async () => {
        dataState.scanHistory = [openItem('w', 'ZTM2000008', 8 * DAY)];
        attach();
        asDeviceB();
        await cleanupNow();
        expect(abandoned('w'), 'មិនទាន់ដឹងថាហាងប្រើ ZTO ➜ រង់ចាំ').toBe(false);
        deliver(PATH);
        advance(MIN);
        await cleanupNow();
        expect(abandoned('w')).toBe(true);
    });

    it('callback ចាស់ក្រោយ detach (ចាកចេញ · ប្តូរ database) មិនសរសេរស្ថានភាព', async () => {
        dataState.scanHistory = [openItem('g', 'ZTM2000009', 8 * DAY)];
        attach();
        const old = listeners[PATH][0];
        detachDatabaseListeners();
        expect(listeners[PATH], '⛔ detach ដក listener សញ្ញាហាង (fb.off · គ្មាន listener កើនរាល់ការភ្ជាប់វិញ)').toBeUndefined();
        firebaseState.dbRefZtoSignedSweep = null;
        old.ok({ val: () => ({ activeAt: NOW, completeAt: NOW - 8 * DAY }) });
        asDeviceB();
        await cleanupNow();
        expect(abandoned('g'), 'គ្មាន listener (ចាកចេញ) ➜ snapshot ចាស់មិនបង្កើតការរង់ចាំ').toBe(true);
    });
});

describe('ការពិនិត្យប្រឆាំង ៖ សញ្ញាហាងមិនពន្យារការផុតកំណត់យូរ', () => {
    it('ZTO_SHOP_SWEEP_ACTIVE_MS ៖ ការរង់ចាំតែពេលឧបករណ៍ ZTO អានថ្មីៗ (≥ ពិដានវគ្គ + ចន្លោះសរសេរ · ≤ ២ ម៉ោង ➜ ឧបករណ៍ ZTO បាត់ មិនពន្យាររាប់ថ្ងៃ)', () => {
        expect(M.ZTO_SHOP_SWEEP_ACTIVE_MS).toBeGreaterThanOrEqual(HOLD_MAX + M.ZTO_SHOP_SWEEP_MARK_GAP_MS);
        expect(M.ZTO_SHOP_SWEEP_ACTIVE_MS).toBeLessThanOrEqual(2 * 60 * MIN);
        expect(M.ZTO_SHOP_SWEEP_KEPT_MS, 'ហាងឈប់សម្រាក (ទូរស័ព្ទ ZTO បិទ) នៅរង់ចាំ · ហាងឈប់ប្រើ ZTO ➜ សញ្ញាចាស់លែងមានន័យក្នុង 30 ថ្ងៃ').toBe(30 * DAY);
    });

    it('ឧបករណ៍ ZTO មិនអានជាង ២ ម៉ោង ហើយ B បើក App ខ្លីៗរៀងរាល់ម៉ោង ➜ ដក (មិនរង់ចាំរាប់ថ្ងៃ)', async () => {
        dataState.scanHistory = [openItem('s', 'ZTM2000020', 7 * DAY - 10 * MIN)];
        attach();
        deliver(PATH);
        await sweepA([]);
        asDeviceB();
        let hours = 0;
        while (!abandoned('s') && hours < 4) {
            advance(40 * MIN);
            for (let i = 0; i < 20; i++) { advance(MIN); await cleanupNow(); }
            hours++;
        }
        expect(abandoned('s'), '⛔ ដកក្នុង ≤ ៤ ម៉ោង').toBe(true);
    });

    it('listener ភ្ជាប់ឡើងវិញ (initDatabaseListeners) មិនចាប់វគ្គរង់ចាំថ្មី', async () => {
        dataState.scanHistory = [openItem('r', 'ZTM2000021', 7 * DAY - 10 * MIN)];
        attach();
        deliver(PATH);
        await sweepA([]);
        asDeviceB();
        advance(11 * MIN);
        for (let i = 0; i < 20; i++) { advance(MIN); await cleanupNow(); }
        expect(abandoned('r'), 'លក្ខខណ្ឌចាំបាច់ ៖ កំពុងរង់ចាំ').toBe(false);
        initDatabaseListeners();
        deliver(PATH);
        for (let i = 0; i < 12; i++) { advance(MIN); await cleanupNow(); }
        expect(abandoned('r'), '⛔ ការភ្ជាប់ឡើងវិញមិនបន្តពិដានវគ្គ').toBe(true);
    });
});

describe('ការពិនិត្យប្រឆាំង (backend) ៖ rules បោះពុម្ពក្រោយ · ត្រាពេលអនាគត', () => {
    it('listener ត្រូវ permission_denied (rules មិនទាន់ Publish) ➜ ក្រោយ Publish ការភ្ជាប់ឡើងវិញ (ជុំ ៦០ វិ.) ធ្វើឲ្យ B រង់ចាំវិញ ដោយមិនបាច់ reload · ≤ ១ ដងក្នុង ZTO_SHOP_SWEEP_MARK_GAP_MS', async () => {
        const retry = (shop as any).retryZtoShopSweepListener;
        expect(typeof retry, 'retryZtoShopSweepListener ត្រូវមាន').toBe('function');
        dataState.scanHistory = [openItem('d2', 'ZTM2000030', 7 * DAY - 10 * MIN)];
        denyMarker = true;
        attach();
        expect(ztoState.ztoShopSweep.state).toBe('denied');
        expect((listeners[PATH] || []).length, 'លក្ខខណ្ឌចាំបាច់ ៖ SDK ពិតដក listener ដែលត្រូវបដិសេធ').toBe(0);
        denyMarker = false;
        shared = { activeAt: NOW, completeAt: NOW };
        retry();
        expect((listeners[PATH] || []).length, '⛔ មិនភ្ជាប់ភ្លាមៗរាល់ជុំ (≤ ១ ដងក្នុងចន្លោះ)').toBe(0);
        advance(M.ZTO_SHOP_SWEEP_MARK_GAP_MS);
        retry();
        expect((listeners[PATH] || []).length, 'ភ្ជាប់ឡើងវិញក្រោយចន្លោះ').toBe(1);
        expect(ztoState.ztoShopSweep.state, 'មុន snapshot មកដល់ ៖ នៅ denied (មិនរង់ចាំ)').toBe('denied');
        deliver(PATH);
        asDeviceB();
        advance(10 * MIN);
        await cleanupNow();
        expect(abandoned('d2'), '⛔ ក្រោយ Publish ៖ B រង់ចាំការអានរបស់ A').toBe(false);
    });

    it('ត្រាពេលអនាគត (ម៉ោង Server ខុស) មិនធ្វើឲ្យសញ្ញាហាងកក ៖ ឧបករណ៍ ZTO ម៉ោងត្រូវសរសេរជាន់ · B រង់ចាំត្រឹមត្រូវ', async () => {
        dataState.scanHistory = [openItem('f2', 'ZTM2000031', 7 * DAY + 10 * MIN)];
        attach();
        shared = { activeAt: NOW + 30 * DAY, completeAt: NOW + 30 * DAY };
        deliver(PATH);
        const before = updates.filter((u) => u.path === PATH).length;
        await sweepA([]);
        const writes = updates.filter((u) => u.path === PATH).slice(before);
        expect(writes.length, '⛔ ឧបករណ៍ ZTO សរសេរជាន់ត្រាអនាគត').toBeGreaterThanOrEqual(1);
        expect(shared.completeAt, 'completeAt ត្រឹមត្រូវ (ម៉ោង Server ពិត)').toBe(NOW);
        expect(shared.activeAt).toBe(NOW);
        dataState.scanHistory = [openItem('f3', 'ZTM2000032', 7 * DAY - 10 * MIN)];
        asDeviceB();
        advance(20 * MIN);
        await cleanupNow();
        expect(abandoned('f3'), 'B រង់ចាំ (ការអានចុងក្រោយមុនកញ្ចប់ទុំ)').toBe(false);
    });

    it('rules ៖ ត្រាពេល activeAt/completeAt មិនលើស now + ១០ នាទី', () => {
        const rules = JSON.parse(readFileSync(path.resolve(__dirname, '../../../../firebase-database.rules.json'), 'utf8'));
        const node = rules.rules.zoew_settings.zto_signed_sweep;
        expect(() => assertBooleanGroupingEquivalent(node.activeAt['.validate'], 'newData.isNumber() && newData.val() >= 0 && newData.val() <= now + 600000', [])).not.toThrow();
        expect(() => assertBooleanGroupingEquivalent(node.completeAt['.validate'], 'newData.isNumber() && newData.val() >= 0 && newData.val() <= now + 600000', [])).not.toThrow();
    });
});

describe('ការពិនិត្យប្រឆាំង (អ្នកយាម) ៖ mutant ដែលរស់', () => {
    it('ជុំដែលមានជួរ «ចុះហត្ថលេខា» ផ្ទុយ មិនរុញ completeAt របស់ហាង ➜ B នៅរង់ចាំ', async () => {
        dataState.scanHistory = [openItem('m1', 'ZTM2000040', 7 * DAY - 10 * MIN)];
        attach();
        deliver(PATH);
        await sweepA([]);
        expect(shared.completeAt).toBe(NOW);
        advance(20 * MIN);
        await sweepA([], 0, { signedMismatch: 1 });
        expect(shared.completeAt, '⛔ ជួរផ្ទុយ ➜ មិនពេញលេញ ➜ completeAt មិនឡើង').toBe(NOW);
        asDeviceB();
        await cleanupNow();
        expect(abandoned('m1'), '⛔ B មិនដកលុយ').toBe(false);
    });

    it('rules មិនទាន់ Publish (update ត្រូវបដិសេធ) ➜ ការសរសេរនៅតែ ≤ ១ ដងក្នុង ZTO_SHOP_SWEEP_MARK_GAP_MS', async () => {
        denyMarker = true;
        dataState.scanHistory = [openItem('m2', 'ZTM2000041', 2 * DAY)];
        attach();
        for (let i = 0; i < 15; i++) {
            await sweepA([]);
            advance(zto.ZTO_SIGNED_SWEEP_GAP_MS);
        }
        const tries = updates.filter((u) => u.path === PATH).length;
        expect(tries, 'លក្ខខណ្ឌចាំបាច់ ៖ សាកសរសេរ').toBeGreaterThanOrEqual(1);
        expect(tries).toBeLessThanOrEqual(Math.floor(30 * MIN / M.ZTO_SHOP_SWEEP_MARK_GAP_MS) + 1);
    });

    it('A សរសេរតែ activeAt (ជុំមិនពេញលេញ) រៀងរាល់ ៥ នាទី ➜ វគ្គរបស់ B មិនចាប់ថ្មី ➜ ដកក្នុង ≤ ZTO_ABANDON_HOLD_MAX_MS + ២ នាទី', async () => {
        dataState.scanHistory = [openItem('m3', 'ZTM2000042', 7 * DAY + MIN)];
        attach();
        shared = { activeAt: NOW, completeAt: NOW - DAY };
        deliver(PATH);
        asDeviceB();
        let at = -1;
        for (let m = 0; m <= 40 && at === -1; m++) {
            if (m % 5 === 0) { shared = Object.assign({}, shared, { activeAt: Date.now() }); deliver(PATH); }
            await cleanupNow();
            if (abandoned('m3')) at = m;
            advance(MIN);
        }
        expect(at, '⛔ ដក').toBeGreaterThan(0);
        expect(at).toBeLessThanOrEqual(HOLD_MAX / MIN + 2);
    });

    it('Server បិទបញ្ជី (`signedOk: false` ➜ measured: false) ➜ មិនសរសេរសញ្ញាហាង', async () => {
        dataState.scanHistory = [openItem('m4', 'ZTM2000043', 2 * DAY)];
        attach();
        deliver(PATH);
        await sweepA([], 0, { signedOk: false, signed: null });
        expect(updates.filter((u) => u.path === PATH).length).toBe(0);
    });
});

describe('ZTO-M2 ៖ ឧបករណ៍ ZTO សរសេរសញ្ញាហាង', () => {
    it('សរសេរ ≤ ១ ដងក្នុង ZTO_SHOP_SWEEP_MARK_GAP_MS ទោះជុំអានរៀងរាល់ ២ នាទី · completeAt ជាម៉ោង Server ពេលចាប់ផ្តើមអាន', async () => {
        const gap = M.ZTO_SHOP_SWEEP_MARK_GAP_MS;
        expect(typeof gap === 'number' && gap >= 2 * MIN, 'ZTO_SHOP_SWEEP_MARK_GAP_MS ត្រូវមាន').toBe(true);
        firebaseState.serverTimeOffsetMs = 3 * 60 * MIN;
        dataState.scanHistory = [openItem('a', 'ZTM2000010', 2 * DAY)];
        attach();
        deliver(PATH);
        for (let i = 0; i < 15; i++) {
            await sweepA([], 4000);
            advance(zto.ZTO_SIGNED_SWEEP_GAP_MS);
        }
        const marks = updates.filter((u) => u.path === PATH);
        expect(marks.length, 'ជុំ ១៥ ក្នុង ៣០ នាទី ➜ សរសេរ ≤ ៣០/gap + ១').toBeLessThanOrEqual(Math.floor(30 * MIN / gap) + 1);
        expect(marks.length).toBeGreaterThanOrEqual(2);
        expect(marks[0].patch.completeAt, 'ម៉ោង Server (offset +៣ ម៉ោង) ពេលចាប់ផ្តើមអាន (មិនមែនពេលអានចប់)').toBe(NOW + 3 * 60 * MIN);
        expect(Object.keys(shared).sort()).toEqual(['activeAt', 'completeAt']);
    });

    it('ការអានបរាជ័យ ➜ មិនសរសេរ · គ្មាន ZTO ➜ មិនសរសេរ', async () => {
        dataState.scanHistory = [openItem('f', 'ZTM2000011', 2 * DAY)];
        attach();
        deliver(PATH);
        asDeviceA();
        vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'busy' }, 503)));
        await zto.runZtoStatusSweep(false);
        await flush();
        asDeviceB();
        await zto.runZtoStatusSweep(false);
        await flush();
        expect(updates.filter((u) => u.path === PATH).length).toBe(0);
    });
});

beforeEach(() => { firebaseState.serverClockTrusted = true; firebaseState.sessionExpiryCheck = 'live'; });
