import { evidenceSweep, runEvidenceRetentionSweep } from '../../../../ZoeW/src/services/evidence-retention';
import { createHash, webcrypto } from 'node:crypto';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { getFormattedDate } from '../../../../ZoeW/src/core/timezone';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { PRICE_RESUME_GRACE_MS, priceOperationSeen, resumePriceOperations } from '../../../../ZoeW/src/services/price-operation';
import { PRICE_PROTOCOL_V2_TAG } from '../../../../ZoeW/src/services/row-operation-lock';
import { claimAndCleanupItem, cleanupInFlight, cleanupJournalLive, clearCleanupJournalEntry, readCleanupJournal, noteCleanupJournalEntry, resumeCleanupJournalEntry, runAutomaticCleanupRules, runAutomaticDeletedCleanup } from '../../../../ZoeW/src/domain/cleanup';
import { claimBarcodeInRegistry, releaseBarcodesInRegistry } from '../../../../ZoeW/src/domain/registry';
import { preparePendingScan } from '../../../../ZoeW/src/services/scan-pending';
import { ledgerEventToken } from '../../../../ZoeW/src/domain/ledger';
import { trashConsumptionOf } from '../../../../ZoeW/src/domain/trash-generation';
import { pickupResetBoundReceipt, pickupResetCasOf, pickupResetReceiptMatches } from '../../../../ZoeW/src/domain/pickup-reset-proof';
import { applyBarcodeCloseChange, removeSingleBarcode, saveEditedBarcodePrice } from '../../../../ZoeW/src/features/barcode-ops';
import { saveExchangeRate } from '../../../../ZoeW/src/features/exchange-rate';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { saveBarcodeOrigins } from '../../../../ZoeW/src/features/barcode-origin';
import { resetZtoFinalMarks, syncZtoFinalMarks } from '../../../../ZoeW/src/features/zto-final-marks';
import { setZtoPickupVerdict } from '../../../../ZoeW/src/features/zto-status';
import { clearHistory } from '../../../../ZoeW/src/features/clear-history';
import { deleteSingleItem, saveEditedPhone, setCallMark, toggleCloseStatus } from '../../../../ZoeW/src/features/entry-ops';
import { assignLockerToEntry } from '../../../../ZoeW/src/features/locker-assign';
import { cancelBlockedRestore, executePermanentDelete, executeRestoreItem } from '../../../../ZoeW/src/features/restore';
import { addOrUpdateEntry } from '../../../../ZoeW/src/features/scan-action';
import { enqueueScannedBarcodes, importScanQueue, resetScanQueue, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { lookupFastCache } from '../../../../ZoeW/src/features/auto-lookup';
import { ABANDON_AGE_MS, TWO_HOURS_MS } from '../../../../ZoeW/src/domain/time-limits';
import { ZTO_TRASH_MODE_ACTIVE_MS, ZTO_TRASH_MODE_PATH, markZtoTrashMode, noteZtoTrashMode, pruneZtoTrashMode, resetZtoTrashMode, withdrawLeftZtoTrashModes, withdrawZtoTrashMode, ztoTrashModeDeviceKey } from '../../../../ZoeW/src/services/zto-trash-mode';
import { ZTO_SWEEP_LANE_PATH, claimZtoSweepLane, noteZtoSweepLane, resetZtoSweepLane, ztoSweepLaneTurn } from '../../../../ZoeW/src/services/zto-sweep-lane';
import { acceptFixtureSession } from './helpers/accepted-session';
import { expectedPickupCleanup } from './helpers/pickup-cleanup-expected';
import { runServerPickupCleanup } from '../../../../ZoeW/src/domain/pickup-cleanup-batch';
import { activeRestoreClaims } from '../../../../ZoeW/src/domain/restore-claim';
import { activeClearHistoryClaims, releaseStaleClearHistoryClaim } from '../../../../ZoeW/src/domain/clear-claim';
import { resetPickupStats } from '../../../../ZoeW/src/features/pickup-reset-flow';
import { buildLockerBarcodeIndex } from '../../../../ZoeW/src/domain/locker-index';
import { PICKUP_HEAL_CONFIRM_MS, healPickupMismatches } from '../../../../ZoeW/src/features/pickup-self-heal';

// ⛔ fuzz ប្តូរ session ៖ ប្រតិបត្តិការសរសេរពិតនីមួយៗចាប់ផ្តើមក្នុងហាង A ➜ ចម្លើយនៃការហៅ Firebase ទី k មកដល់ក្រោយ macrotask ដែលប្តូរទៅហាង B
//    (Database ថ្មី + authGeneration ថ្មី · k = ១ … N ៖ គ្រប់ចំណុច await · ការប្តូរកើតតែពេល event loop ទំនេរ ដូចសកម្មភាពអ្នកប្រើពិត) ➜ ដំណើរការ timer រហូត retry · ពិដាន dbOp · late commit អស់ ➜ **គ្មានការសរសេរណាមួយចេញក្រោយការប្តូរ**
//    (Supabase ៖ ការសរសេរដែលចេញក្រោយការប្តូរ = គណនីថ្មីក្នុង Project ដដែល = ហាងផ្សេង មិនថា ref ចាប់មុនឬអត់)។
const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const PICKUP = 'zoew_daily_pickup_cod_dod';
const COLLECTED = 'zoew_daily_collected_cod_dod';
const REGISTRY = 'zoew_barcode_registry';
let DB_A = { name: 'shop-a' };
const DB_B = { name: 'shop-b' };
const URL_A = 'https://shop-a.firebaseio.com';
const URL_B = 'https://shop-b.firebaseio.com';
const RESET_PROJECT = 'session-fuzz-native-project';
const ID1 = 'id_1758000000001_aaaa1';
const ID2 = 'id_1758000000002_aaaa2';
const ID3 = 'id_1758000000003_aaaa3';
const TID = 'id_1758000000004_tttt1';

const WRITE_METHODS = new Set(['update', 'set', 'runTransaction', 'remove', 'push', 'executePickupReset', 'commitScanOperations', 'cleanupPickupBatch']);
const lab = {
    store: {} as Record<string, any>,
    calls: 0,
    writes: 0,
    switchAt: Infinity,
    switched: false,
    switchKind: 'project' as 'project' | 'account',
    late: [] as string[],
    day: '',
    rejectWrite: 0,
    writesSeen: 0,
    rejectPending: false
};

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
    if (!parts.length) return;
    let cur: any = lab.store;
    for (let i = 0; i < parts.length - 1; i++) {
        if (cur[parts[i]] === null || cur[parts[i]] === undefined || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
        cur = cur[parts[i]];
    }
    if (value === null || value === undefined) delete cur[parts[parts.length - 1]]; else cur[parts[parts.length - 1]] = clone(value);
}
function makeRef(db: any, path = '') {
    const p = split(path).join('/');
    return { db, path: p, key: split(p).pop() || null, toString: () => URL_A + '/' + p };
}
function snap(ref: any, value: any) {
    return { key: ref && ref.key, ref, val: () => clone(value), exists: () => value !== null && value !== undefined, forEach: () => false };
}
function noteCall(method: string, path: string): Promise<void> | null {
    lab.calls++;
    if (WRITE_METHODS.has(method)) {
        lab.writes++;
        lab.writesSeen++;
        if (lab.rejectWrite && lab.writesSeen === lab.rejectWrite) lab.rejectPending = true;
    }
    if (lab.switched && WRITE_METHODS.has(method)) lab.late.push(method + ' ' + path);
    if (lab.calls !== lab.switchAt || lab.switched) return null;
    return new Promise((resolve) => setTimeout(() => { if (lab.switchKind === 'project') switchToShopB(); else switchAccountInPlace(); resolve(); }, 0));
}
function failIfRejected() {
    if (!lab.rejectPending) return;
    lab.rejectPending = false;
    throw new Error('Network error');
}
function makeFb() {
    return {
        ref: (db: any, path = '') => makeRef(db, path),
        increment: (n: number) => ({ __inc__: n }),
        serverTimestamp: () => getServerNow(),
        get: async (ref: any) => {
            { const gate = noteCall('get', ref.path); if (gate) await gate; }
            return snap(ref, getAt(ref.path));
        },
        update: async (ref: any, updates: any) => {
            { const gate = noteCall('update', ref.path); if (gate) await gate; }
            failIfRejected();
            for (const key of Object.keys(updates)) {
                const path = [ref.path, key].filter(Boolean).join('/');
                let value = updates[key];
                if (value && typeof value === 'object' && value.__inc__ !== undefined) value = (Number(getAt(path)) || 0) + value.__inc__;
                setAt(path, value);
            }
        },
        set: async (ref: any, value: any) => {
            { const gate = noteCall('set', ref.path); if (gate) await gate; }
            failIfRejected();
            setAt(ref.path, value);
        },
        remove: async (ref: any) => {
            { const gate = noteCall('remove', ref.path); if (gate) await gate; }
            failIfRejected();
            setAt(ref.path, null);
        },
        runTransaction: async (ref: any, updater: any) => {
            { const gate = noteCall('runTransaction', ref.path); if (gate) await gate; }
            failIfRejected();
            const prior = getAt(ref.path);
            const proposed = updater(clone(prior));
            if (proposed === undefined) return { committed: false, snapshot: snap(ref, prior) };
            setAt(ref.path, proposed);
            return { committed: true, snapshot: snap(ref, getAt(ref.path)) };
        },
        executePickupReset: async (ref: any, request: any, current = () => true) => {
            const bound = clone(request);
            { const gate = noteCall('executePickupReset', ref.path); if (gate) await gate; }
            const proof = await pickupResetBoundReceipt(bound.tenant, bound.actorUid, bound.context, bound.attemptId, bound.casText, 'native-day');
            const cas = pickupResetCasOf(bound.casText);
            if (!current() || !proof || !cas || bound.tenant !== RESET_PROJECT || bound.actorUid !== 'u1'
                || ref.db !== DB_A || ref.path !== PICKUP + '/' + cas.day) throw Object.assign(new Error('Reset binding unavailable'), { txOutcome: 'unknown' });
            if (!current()) throw Object.assign(new Error('Reset owner changed'), { txOutcome: 'unknown' });
            failIfRejected();
            const prior = getAt(ref.path);
            if (JSON.stringify(prior) !== JSON.stringify(cas.operation.x)) return { committed: false, snapshot: snap(ref, prior) };
            setAt(ref.path, Object.fromEntries(Object.entries({ ...cas.operation.v, pickupResetApplied: proof }).filter(([, value]) => value !== null)));
            return { committed: true, pickupReset: proof, snapshot: snap(ref, getAt(ref.path)) };
        },
        pickupResetStatus: async (ref: any, request: any, current = () => true) => {
            const bound = clone(request);
            { const gate = noteCall('pickupResetStatus', ref.path); if (gate) await gate; }
            const expected = await pickupResetBoundReceipt(bound.tenant, bound.actorUid, bound.context, bound.attemptId, bound.casText, 'native-day');
            if (!current() || !expected || bound.tenant !== RESET_PROJECT || bound.actorUid !== 'u1'
                || ref.db !== DB_A || ref.path !== PICKUP + '/' + expected.day) return { outcome: 'unknown', pickupReset: null };
            const proof = getAt(ref.path)?.pickupResetApplied;
            return current() && pickupResetReceiptMatches(proof, expected)
                ? { outcome: 'applied', pickupReset: clone(expected) } : { outcome: 'unknown', pickupReset: null };
        },
        commitScanOperations: async (db: any, items: any[], current = () => true) => {
            const bound = clone(items);
            { const gate = noteCall('commitScanOperations', 'zoew_scan_operations'); if (gate) await gate; }
            if (!current() || db !== DB_A) throw Object.assign(new Error('Scan commit owner changed'), { txOutcome: 'not-applied' });
            failIfRejected();
            const results = bound.map((item: any) => {
                if (getAt(REGISTRY + '/' + item.registryKey)) return { opId: item.opId, status: 'taken' };
                setAt(REGISTRY + '/' + item.registryKey, { v: 2, intent: item.opId, actorUid: 'u1', birth: item.birth });
                setAt(HISTORY + '/' + item.newTargetId, { id: item.newTargetId, phone: item.phone, scanDate: item.scanDate, createdAt: item.birth, count: 1,
                    cod: item.cod, dod: item.dod, price: item.cod + item.dod, isClosed: false, barcode: item.code,
                    barcodes: [barcodeOf(item.code, item.cod, item.birth, { scanIntent: item.opId })] });
                return { opId: item.opId, status: 'applied', replayed: false, targetId: item.newTargetId, itemId: item.newTargetId, scanDate: item.scanDate,
                    holderVerified: true, collectedSaved: true, pickupSaved: true, pickupResetCancelled: false };
            });
            return { ok: true, seq: 1, startSeq: 0, now: getServerNow(), docs: [], results };
        },
        cleanupPickupBatch: async (db: any, items: any[], current = () => true) => {
            const bound = clone(items);
            { const gate = noteCall('cleanupPickupBatch', HISTORY); if (gate) await gate; }
            if (!current() || db !== DB_A) throw Object.assign(new Error('Pickup cleanup owner changed'), { txOutcome: 'not-applied' });
            failIfRejected();
            const results = bound.map((item: any) => {
                const row = getAt(HISTORY + '/' + item.itemId);
                if (!row) return { opId: item.opId, itemId: item.itemId, status: 'gone' };
                const moved = expectedPickupCleanup(row, item.codes, item.trashId, getServerNow(), item.mode);
                setAt(HISTORY + '/' + item.itemId, moved.history);
                setAt(TRASH + '/' + item.trashId, moved.trash);
                return { opId: item.opId, itemId: item.itemId, status: 'applied', trashId: item.trashId, whole: !moved.history };
            });
            return { ok: true, seq: 1, startSeq: 0, now: getServerNow(), docs: [], results };
        },
        onValue: () => () => {},
        off: () => {}
    };
}
function attachShop(db: any, url: string) {
    firebaseState.db = db as any;
    const config = { apiKey: 'synthetic-session-key', databaseURL: url };
    try { localStorage.setItem('zoew_firebase_config', JSON.stringify(config)); } catch {}
    firebaseState.firebaseConfig = config as any;
    if (firebaseState.auth) (firebaseState.auth as any).app = { options: config };
    firebaseState.dbRefHistory = makeRef(db, HISTORY) as any;
    firebaseState.dbRefDeleted = makeRef(db, TRASH) as any;
    firebaseState.dbRefDailyRevenue = makeRef(db, DAILY) as any;
    firebaseState.dbRefMonthlyRevenue = makeRef(db, MONTHLY) as any;
    firebaseState.dbRefDailyPickup = makeRef(db, PICKUP) as any;
    firebaseState.dbRefDailyCollected = makeRef(db, COLLECTED) as any;
    (firebaseState as any).dbRefExchangeRate = makeRef(db, 'zoew_settings/exchange_rate') as any;
    firebaseState.dbRefZtoTrashMode = makeRef(db, ZTO_TRASH_MODE_PATH) as any;
}
function seedTrashMode(palm: Record<string, number>) {
    lab.store.zoew_settings = { zto_trash_mode: { palm } };
    resetZtoTrashMode();
    noteZtoTrashMode(getAt(ZTO_TRASH_MODE_PATH));
}
function seedSweepLane(lanes: Record<string, { device: string; at: number }>) {
    lab.store.zoew_settings = { zto_sweep_lead: lanes };
    resetZtoSweepLane();
    noteZtoSweepLane(getAt(ZTO_SWEEP_LANE_PATH));
}
function afterSwitchProbe(op: () => any) {
    const probe = firebaseState.fb.get(firebaseState.dbRefZtoTrashMode);
    const out = op();
    return probe.then(() => out);
}
function switchToShopB() {
    lab.switched = true;
    firebaseState.authGeneration++;
    attachShop(DB_B, URL_B);
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    dataState.dailyRevenueData = {};
    dataState.monthlyRevenueData = {};
    dataState.dailyPickupData = {};
    dataState.dailyCollectedData = {};
}
// ⛔ ចាកចេញ ➜ ចូលគណនីផ្សេងក្នុង Project ដដែល ៖ `initFirebase()` មិនរត់ម្តងទៀត ➜ `db` · `fb` · ref ទាំងអស់ដដែល ប្តូរតែ `authGeneration` និង `currentUser`
//    (Supabase ៖ គណនីផ្សេង = ហាងផ្សេង) ➜ ការពារដែលប្រៀបតែ `db` មិនឃើញការប្តូរនេះទេ។
function switchAccountInPlace() {
    lab.switched = true;
    firebaseState.authGeneration++;
    (firebaseState.auth as any).currentUser = { uid: 'u2', email: 'b@zoew2.com', getIdToken: async () => 'tok-b', getIdTokenResult: async () => ({ claims: { aud: RESET_PROJECT } }) };
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    dataState.dailyRevenueData = {};
    dataState.monthlyRevenueData = {};
    dataState.dailyPickupData = {};
    dataState.dailyCollectedData = {};
}
function barcodeOf(code: string, cod: number, createdAt: number, extra: any = {}) {
    return { code, time: '08:00:00 (' + lab.day + ')', cod, dod: 0, locker: 'N/A', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt, ...extra };
}
function seedShopA() {
    const now = getServerNow();
    lab.day = getFormattedDate(now as any);
    const month = lab.day.substring(0, 7);
    const recent = now - 3600000;
    const old = now - ABANDON_AGE_MS - 3600000;
    const closedAt = now - TWO_HOURS_MS - 60000;
    const item1 = { id: ID1, phone: '0960001111', scanDate: lab.day, time: '08:00:00 (' + lab.day + ')', createdAt: recent, count: 2, cod: 10, dod: 0, price: 10,
        isClosed: false, isCalled: false, barcode: 'C', barcodes: [barcodeOf('C', 7, recent), barcodeOf('D', 3, recent)] };
    const item2 = { id: ID2, phone: '0960002222', scanDate: lab.day, time: '08:00:00 (' + lab.day + ')', createdAt: old, count: 1, cod: 5, dod: 0, price: 5,
        isClosed: false, isCalled: false, barcode: 'E', barcodes: [barcodeOf('E', 5, old)] };
    const item3 = { id: ID3, phone: '0960003333', scanDate: lab.day, time: '08:00:00 (' + lab.day + ')', createdAt: recent, count: 1, cod: 4, dod: 0, price: 4,
        isClosed: true, closedAt, isCalled: false, barcode: 'F', barcodes: [barcodeOf('F', 4, recent, { isClosed: true, closedAt })] };
    const trash = { id: TID, phone: '0960004444', scanDate: lab.day, time: '08:00:00 (' + lab.day + ')', createdAt: recent, count: 1, cod: 6, dod: 0, price: 6,
        isClosed: false, barcode: 'G', barcodes: [barcodeOf('G', 6, recent, { isDeducted: true })], deletedAt: now - 60000, isFromDeletion: false, trashReason: 'remove' };
    lab.store = {
        zoew_restore_policy: { shop: { v: 1, mode: 'local', scope: URL_A, branch: '', epoch: 1 } },
        [HISTORY]: { [ID1]: clone(item1), [ID2]: clone(item2), [ID3]: clone(item3) },
        [TRASH]: { [TID]: clone(trash) },
        [DAILY]: { [lab.day]: { codDollar: 100, dodDollar: 0, totalCount: 10 } },
        [MONTHLY]: { [month]: { codDollar: 100, dodDollar: 0, totalCount: 10 } },
        [PICKUP]: { [lab.day]: { packagesPickedUp: 1, pickedUpBarcodes: { F: '0960003333' } } },
        [REGISTRY]: { C: true, D: true, E: true, F: true, G: true }
    };
    for (const path of [`${DAILY}/${lab.day}`, `${MONTHLY}/${month}`]) {
        setAt(path + '/ded/' + TID, { at: trash.deletedAt, cod: 6, dod: 0, count: 1 });
    }
    firebaseState.fb = makeFb() as any;
    firebaseState.auth = { currentUser: { uid: 'u1', email: 'a@zoew1.com', getIdToken: async () => 'tok', getIdTokenResult: async () => {
        const gate = noteCall('getIdTokenResult', 'native-token-audience'); if (gate) await gate;
        return { claims: { aud: RESET_PROJECT } };
    } } } as any;
    firebaseState.isDatabaseInitialized = true;
    firebaseState.isDatabaseConnected = true;
    firebaseState.sessionExpiryCheck = 'live';
    firebaseState.serverClockTrusted = true;
    firebaseState.hasEverConnectedToDatabase = true;
    attachShop(DB_A, URL_A);
    acceptFixtureSession();
    dataState.scanHistory = [clone(item1), clone(item2), clone(item3)];
    dataState.deletedItems = [clone(trash)];
    dataState.dailyRevenueData = clone(lab.store[DAILY]);
    dataState.monthlyRevenueData = clone(lab.store[MONTHLY]);
    dataState.dailyPickupData = clone(lab.store[PICKUP]);
    dataState.dailyCollectedData = {};
    buildLockerBarcodeIndex();
}
function inputValue(id: string, value: string) {
    let el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) {
        el = document.createElement('input');
        el.id = id;
        document.body.appendChild(el);
    }
    el.value = value;
}

type Scenario = { name: string; prepare?: () => void; run: () => Promise<any> | any };
const SCENARIOS: Scenario[] = [
    { name: 'ដក barcode (removeSingleBarcode)', run: () => removeSingleBarcode(ID1, 'C') },
    { name: 'លុប (deleteSingleItem)', run: () => deleteSingleItem(ID1) },
    { name: 'បិទកញ្ចប់ទាំងមូល (toggleCloseStatus)', run: () => toggleCloseStatus(ID1) },
    { name: 'បិទ barcode មួយ (applyBarcodeCloseChange)', run: () => applyBarcodeCloseChange(ID1, 'C', true, {}) },
    { name: 'បើក barcode ឡើងវិញ (applyBarcodeCloseChange)', run: () => applyBarcodeCloseChange(ID3, 'F', false, {}) },
    { name: 'Locker (assignLockerToEntry)', prepare: () => { uiState.activeLocker = 'L-01'; }, run: () => assignLockerToEntry('C') },
    { name: 'សម្អាត ៨ ថ្ងៃ (claimAndCleanupItem abandon)', run: () => claimAndCleanupItem(ID2, 'abandon') },
    { name: 'សម្អាត ២ ម៉ោង (claimAndCleanupItem close)', run: () => claimAndCleanupItem(ID3, 'close') },
    {
        name: 'resume journal (stage moved)',
        prepare: () => {
            // New lifecycle with no trash row yet must carry its allocated first generation.
            const trashItem = { ...clone(lab.store[HISTORY][ID2]), trashGeneration: 1, deletedAt: getServerNow() - 60000, isFromDeletion: false, trashReason: 'returned' };
            delete lab.store[HISTORY][ID2];
            dataState.scanHistory = dataState.scanHistory.filter((i: any) => i.id !== ID2);
            for (const { code } of trashItem.barcodes) setAt(REGISTRY + '/' + code, true);
            noteCleanupJournalEntry({ id: ID2, reason: 'abandon', journalAt: trashItem.deletedAt, stage: 'moved', trashItem, revenue: { scanDate: lab.day, cod: 5, dod: 0, count: 1 },
                nowhere: { since: getServerNow() - 11 * 60000, seen: getServerNow() } });
        },
        run: () => resumeCleanupJournalEntry(ID2)
    },
    { name: 'ស្តារ (executeRestoreItem)', prepare: () => { uiState.pendingRestoreId = TID; }, run: () => executeRestoreItem() },
    { name: 'លុបអចិន្ត្រៃយ៍ (executePermanentDelete)', prepare: () => { uiState.pendingPermanentDeleteId = TID; }, run: () => executePermanentDelete() },
    {
        name: 'បោះបង់ការស្តារដែលជាប់ (cancelBlockedRestore)',
        prepare: () => {
            const token = 'held_token';
            Object.assign(lab.store[TRASH][TID], { restoreBlocked: true, trashMode: 'cookie', restoreClaim: { token, targetId: ID1, claimedAt: getServerNow() - 10 * 60000 } });
            const row = lab.store[HISTORY][ID1];
            const restored = clone({ ...lab.store[TRASH][TID].barcodes[0], isDeducted: false, restoredAt: getServerNow() });
            row.barcodes.push(restored);
            Object.assign(row, { count: 3, cod: 16, price: 16, restoreClaimId: TID, restoreClaimToken: token, restoreAddedCodes: JSON.stringify([restored.code]) });
            dataState.deletedItems = [clone(lab.store[TRASH][TID])];
            dataState.scanHistory = Object.values(lab.store[HISTORY]).map((item: any) => clone(item));
        },
        run: () => cancelBlockedRestore(TID, 'held_token')
    },
    { name: 'លុបទាំងអស់ (clearHistory)', prepare: () => { uiState.currentFilterMode = 'all'; }, run: () => clearHistory() },
    { name: 'Reset ចំនួនយករួច (resetPickupStats)', prepare: () => { uiState.currentFilterMode = 'today'; }, run: () => resetPickupStats() },
    { name: 'កែចំនួន «យករួច» ដែលខុស (healPickupMismatches)', prepare: () => { firebaseState.isDatabaseConnected = true; lab.store[PICKUP] = {}; dataState.dailyPickupData = {}; },
        run: async () => { await healPickupMismatches(getServerNow() - PICKUP_HEAL_CONFIRM_MS); await healPickupMismatches(); } },
    { name: 'ស្កេនរក្សាទុក (addOrUpdateEntry)', run: () => addOrUpdateEntry('N1', '0960001111', 2, 0) },
    { name: 'ស្កេនរក្សាទុកតាម RPC Supabase (addOrUpdateEntry ➜ zoe_scan_commit_v3)', prepare: () => { (firebaseState.fb as any).__supabase = true; },
        run: () => addOrUpdateEntry('N4', '0960001111', 2, 0) },
    { name: 'ជួរ «📥» បញ្ចូល (importScanQueue)', prepare: () => seedScanQueue(false), run: () => runScanQueueImport(['Q1', 'Q2']) },
    { name: 'ជួរ «📥» បញ្ចូលតាម RPC Supabase (importScanQueue ➜ zoe_scan_commit_v3)', prepare: () => seedScanQueue(true), run: () => runScanQueueImport(['Q3', 'Q4']) },
    { name: 'សម្អាត «យករួច» ជាក្រុមតាម RPC Supabase (runServerPickupCleanup ➜ zoe_pickup_cleanup_v1)', prepare: () => { (firebaseState.fb as any).__supabase = true; },
        run: () => runServerPickupCleanup(dataState.scanHistory.filter((item: any) => item.id === ID3)) },
    { name: 'claim registry (claimBarcodeInRegistry)', run: () => claimBarcodeInRegistry('N2', preparePendingScan('N2', 1, 0)) },
    { name: 'ដោះ registry (releaseBarcodesInRegistry)', run: () => releaseBarcodesInRegistry(['C']) },
    { name: 'ភស្តុតាង ZTO (syncZtoFinalMarks)', prepare: () => { resetZtoFinalMarks(); ztoState.ztoFinalInFlight = false; setZtoPickupVerdict('F', true); }, run: () => syncZtoFinalMarks() },
    { name: 'ប្រភពកញ្ចប់ (saveBarcodeOrigins)', run: () => saveBarcodeOrigins([{ itemId: ID1, code: 'C', from: 'Shenzhen' }]) },
    { name: 'កែលេខទូរស័ព្ទ (saveEditedPhone)', prepare: () => { uiState.editingItemId = ID1; inputValue('editPhoneInput', '0960009999'); }, run: () => saveEditedPhone() },
    { name: 'សម្គាល់ការហៅ (setCallMark)', prepare: () => { uiState.markingItemId = ID1; }, run: () => setCallMark('no-answer') },
    { name: 'purge ធុងសំរាម (runAutomaticDeletedCleanup)', prepare: () => { lab.store[TRASH][TID].deletedAt = getServerNow() - 40 * 86400000; dataState.deletedItems[0].deletedAt = lab.store[TRASH][TID].deletedAt; }, run: () => runAutomaticDeletedCleanup() },
    { name: 'purge ធុងសំរាមដែលការដកមិនទាន់ដល់ ➜ ផ្លូវចេញដក keyed event (settlePurgeDeduction · A522)', prepare: () => {
        const item = lab.store[TRASH][TID];
        item.deletedAt = getServerNow() - 40 * 86400000;
        item.barcodes = item.barcodes.map((barcode: any) => ({ ...barcode, isDeducted: false }));
        dataState.deletedItems = [clone(item)];
    }, run: () => runAutomaticDeletedCleanup() },
    { name: 'បញ្ចប់ការកែតម្លៃដែលនៅរង់ចាំ (resumePriceOperations · A526)', prepare: () => {
        const row = lab.store[HISTORY][ID1];
        row.pricePending = { token: 'price_' + PRICE_PROTOCOL_V2_TAG + '00aa11bb22cc33dd', actorUid: 'u1', code: 'C', slot: '0', birth: row.barcodes[0].createdAt,
            rowBirth: row.createdAt, scanDate: row.scanDate, priorCod: 7, priorDod: 0, wantCod: 9, wantDod: 0, phase: 'admitted' };
        dataState.scanHistory = Object.values(lab.store[HISTORY]).map((item: any) => clone(item));
        priceOperationSeen.set(row.pricePending.token, Date.now() - PRICE_RESUME_GRACE_MS - 1);
    }, run: () => resumePriceOperations() },
    { name: 'កែតម្លៃ barcode (saveEditedBarcodePrice)', prepare: () => { uiState.activeParentItemId = ID1; uiState.activeEditingBarcode = 'C'; inputValue('editBcCodInput', '9'); inputValue('editBcDodInput', '0'); }, run: () => saveEditedBarcodePrice() },
    { name: 'អត្រាប្រាក់ (saveExchangeRate)', prepare: () => { dataState.exchangeRateSaveInFlight = false; inputValue('exchangeRateInput', '4050'); refTo('exchangeRateInput')(document.getElementById('exchangeRateInput')); }, run: () => saveExchangeRate() },
    { name: 'សម្អាតស្វ័យប្រវត្តិទាំងអស់ (runAutomaticCleanupRules)', run: () => runAutomaticCleanupRules() },
    { name: 'បោសភស្តុតាងចាស់ (runEvidenceRetentionSweep)', prepare: () => {
        evidenceSweep.at = 0; evidenceSweep.running = false;
        const id = 'scan_' + 'e'.repeat(32);
        lab.store.zoew_scan_operations = { [id]: { v: 2, id, actorUid: 'u', phase: 'committed', birth: getServerNow() - 70 * 86400000, registryKey: 'ZEVID', code: 'ZEVID' } };
    }, run: () => runEvidenceRetentionSweep() },
    {
        name: 'resume journal (stage ledger keyed)',
        prepare: () => {
            const trashItem = { ...clone(lab.store[HISTORY][ID2]), deletedAt: getServerNow() - 60000, isFromDeletion: false, trashReason: 'returned' };
            delete lab.store[HISTORY][ID2];
            lab.store[TRASH][ID2] = clone(trashItem);
            dataState.scanHistory = dataState.scanHistory.filter((i: any) => i.id !== ID2);
            const month = lab.day.substring(0, 7);
            lab.store[DAILY][lab.day].ops = { p1: 1 };
            lab.store[MONTHLY][month].ops = { p2: 1 };
            noteCleanupJournalEntry({ id: ID2, reason: 'abandon', journalAt: trashItem.deletedAt, stage: 'ledger', ledger: 'keyed', prior: { d: ['p1'], m: ['p2'] }, trashItem,
                revenue: { scanDate: lab.day, cod: 5, dod: 0, count: 1 } });
        },
        run: () => resumeCleanupJournalEntry(ID2)
    },
    {
        name: 'resume journal (stage flip)',
        prepare: () => {
            // FLIP បន្តពីការដកដែល commit រួច និង source ត្រូវគ្នាដែលមិនទាន់ដាក់ flag។
            const trashItem = { ...clone(lab.store[HISTORY][ID2]), trashGeneration: 1, deletedAt: getServerNow() - 60000, isFromDeletion: false, trashReason: 'returned' };
            delete lab.store[HISTORY][ID2];
            lab.store[TRASH][ID2] = clone(trashItem);
            dataState.scanHistory = dataState.scanHistory.filter((i: any) => i.id !== ID2);
            dataState.deletedItems.push(clone(trashItem));
            const token = ledgerEventToken(ID2, trashItem.deletedAt, 'd');
            for (const bucket of [lab.store[DAILY][lab.day], lab.store[MONTHLY][lab.day.substring(0, 7)]]) {
                bucket.codDollar -= 5; bucket.totalCount--;
                bucket.op = token; bucket.ops = { [token]: 1 };
                bucket.ded[ID2] = { at: trashItem.deletedAt, cod: 5, dod: 0, count: 1 };
            }
            dataState.dailyRevenueData = clone(lab.store[DAILY]);
            dataState.monthlyRevenueData = clone(lab.store[MONTHLY]);
            noteCleanupJournalEntry({ id: ID2, reason: 'abandon', journalAt: trashItem.deletedAt, stage: 'flip', ledger: 'keyed', prior: { d: [], m: [] }, trashItem,
                revenue: { scanDate: lab.day, cod: 5, dod: 0, count: 1 } });
        },
        run: () => resumeCleanupJournalEntry(ID2)
    },
    {
        name: 'ដោះ clearClaim ចាស់ (releaseStaleClearHistoryClaim)',
        prepare: () => { lab.store[HISTORY][ID1].clearClaim = { token: 't', claimedAt: getServerNow() - 10 * 60000, deletedAt: getServerNow() - 10 * 60000, trashGeneration: 1 }; dataState.scanHistory[0].clearClaim = clone(lab.store[HISTORY][ID1].clearClaim); },
        run: () => releaseStaleClearHistoryClaim(dataState.scanHistory[0])
    },
    // ⛔ ការហៅទី ១ ជា probe ៖ k = ១ ដាក់ macrotask ប្តូរហាងមុនការងារណាមួយដែលប្រតិបត្តិការនេះពន្យារ ➜ ការសរសេរដែលពន្យារមួយ macrotask ទៅលើ firebaseState.db រស់ ត្រូវចាប់បាន។
    { name: 'ត្រារបៀបធុងសំរាម (markZtoTrashMode)', prepare: () => seedTrashMode({ otherdv01: getServerNow() - 3600000 }), run: () => afterSwitchProbe(() => markZtoTrashMode('palm')) },
    {
        name: 'ដកត្រារបៀបធុងសំរាម (withdrawZtoTrashMode)',
        prepare: () => seedTrashMode({ [ztoTrashModeDeviceKey()]: getServerNow() - 3600000, otherdv01: getServerNow() - 3600000 }),
        run: () => afterSwitchProbe(() => withdrawZtoTrashMode('palm'))
    },
    {
        name: 'ដកត្រារបៀបដែលចាកចេញម្តងទៀត (withdrawLeftZtoTrashModes)',
        prepare: () => {
            seedTrashMode({ [ztoTrashModeDeviceKey()]: getServerNow() - 3600000, otherdv01: getServerNow() - 3600000 });
            localStorage.setItem('zoew_trash_mode_withdraw_v1', JSON.stringify([{ shop: URL_A, path: 'palm/' + ztoTrashModeDeviceKey() }]));
        },
        run: () => afterSwitchProbe(() => withdrawLeftZtoTrashModes('cookie'))
    },
    {
        name: 'សម្អាតត្រាចាស់ (pruneZtoTrashMode)',
        prepare: () => {
            const old = getServerNow() - ZTO_TRASH_MODE_ACTIVE_MS - 3600000;
            seedTrashMode({ stale0001: old, stale0002: old - 1, stale0003: old - 2, stale0004: old - 3, stale0005: old - 4, fresh0001: getServerNow() - 3600000 });
        },
        run: () => afterSwitchProbe(() => pruneZtoTrashMode())
    },
    {
        name: 'កក់វេនអានសាខា (claimZtoSweepLane)',
        prepare: () => seedSweepLane({ cookie_shop_a_com: { device: 'otherdv01', at: getServerNow() - 3600000 } }),
        run: () => afterSwitchProbe(() => claimZtoSweepLane(ztoSweepLaneTurn('cookie_shop_a_com', 20000)))
    }
];

function seedScanQueue(supabase: boolean) {
    resetScanQueue();
    if (supabase) (firebaseState.fb as any).__supabase = true;
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true, url: 'https://lookup.example/api?barcode={barcode}',
        phoneField: 'phone', codField: 'cod', dodField: 'dod' }));
    lookupFastCache.clear();
    for (const code of ['Q1', 'Q2', 'Q3', 'Q4']) lookupFastCache.set(code, { storedAt: Date.now(), row: { phone: '0960005555', cod: 3, dod: 1 } });
}
async function runScanQueueImport(codes: string[]) {
    expect(enqueueScannedBarcodes(codes).added).toBe(codes.length);
    for (let i = 0; i < 50 && scanQueueState.rows.some((row) => row.state !== 'found'); i++) await Promise.resolve();
    expect(scanQueueState.rows.map((row) => row.state)).toEqual(codes.map(() => 'found'));
    return importScanQueue();
}

async function drain() {
    for (let i = 0; i < 45; i++) await vi.advanceTimersByTimeAsync(2000);
}
async function runScenario(s: Scenario, switchAt: number, rejectWrite = 0) {
    lab.calls = 0;
    lab.writes = 0;
    lab.writesSeen = 0;
    lab.rejectPending = false;
    lab.rejectWrite = rejectWrite;
    lab.switchAt = switchAt;
    lab.switched = false;
    lab.late = [];
    seedShopA();
    if (s.prepare) s.prepare();
    const running = Promise.resolve().then(() => s.run()).catch(() => {});
    await drain();
    await running;
    return { calls: lab.calls, writes: lab.writes, late: lab.late.slice(), switched: lab.switched };
}

beforeEach(() => {
    // Keep SHA-256 exact while ensuring fake-timer draining cannot outrun the
    // native crypto worker and leave newly scheduled recovery timers undrained.
    vi.stubGlobal('crypto', { getRandomValues: webcrypto.getRandomValues.bind(webcrypto), randomUUID: webcrypto.randomUUID.bind(webcrypto), subtle: { digest: async (_algorithm: string, bytes: BufferSource) => {
        const hash = createHash('sha256').update(Buffer.from(bytes as ArrayBuffer)).digest();
        return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength);
    } } });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try { localStorage.clear(); } catch {}
    (window as any).ZoeErrors = { capture: vi.fn() };
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('alert', () => undefined);
    vi.stubGlobal('fetch', async (url: string) => {
        const path = decodeURIComponent(new URL(url).pathname.replace(/^\/+/, '').replace(/\.json$/, ''));
        { const gate = noteCall('get', path); if (gate) await gate; }
        return { ok: true, status: 200, json: async () => getAt(path) } as any;
    });
    uiState.toasts = [];
    dataState.clearHistoryInFlight = false;
    cleanupInFlight.clear();
    cleanupJournalLive.clear();
    activeRestoreClaims.clear();
    activeClearHistoryClaims.clear();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    firebaseState.authGeneration++;
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (window as any).ZoeErrors;
});

function resetBetweenRuns() {
    resetZtoTrashMode();
    DB_A = { name: 'shop-a' };
    dataState.pickupResetInFlight = false;
    cleanupInFlight.clear();
    cleanupJournalLive.clear();
    activeRestoreClaims.clear();
    activeClearHistoryClaims.clear();
    dataState.clearHistoryInFlight = false;
    try { localStorage.clear(); } catch {}
    firebaseState.authGeneration++;
}
async function leaksOf(s: Scenario, rejectWrite = 0) {
    resetBetweenRuns();
    const baseline = await runScenario(s, Infinity, rejectWrite);
    expect(baseline.writes).toBeGreaterThan(0);
    const leaks: string[] = [];
    for (let k = 1; k <= baseline.calls; k++) {
        resetBetweenRuns();
        const r = await runScenario(s, k, rejectWrite);
        if (r.late.length) leaks.push((rejectWrite ? 'w=' + rejectWrite + ' ' : '') + 'k=' + k + '/' + baseline.calls + ' ➜ ' + r.late.join(' · '));
    }
    return leaks;
}

it('scenario RPC Supabase ពិតជាឆ្លងកាត់ zoe_scan_commit_v3 (មិនមែនផ្លូវចាស់)', async () => {
    resetBetweenRuns();
    const scenario = SCENARIOS.find((entry) => entry.name.includes('zoe_scan_commit_v3'))!;
    const baseline = await runScenario(scenario, Infinity);
    expect(baseline.writes).toBe(1);
    const holder = Object.values(lab.store[HISTORY]).find((row: any) => row.barcodes.some((b: any) => b.code === 'N4')) as any;
    expect(holder.id).not.toBe(ID1);
    expect(getAt(REGISTRY + '/N4')).toMatchObject({ v: 2, actorUid: 'u1' });
}, 60000);

it('scenario ជួរ «📥» បញ្ចូលពិតជាសរសេរ ៖ Firebase តាម claim + addOrUpdateEntry · Supabase ជាបាច់តែមួយ zoe_scan_commit_v3', async () => {
    for (const [name, codes, batched] of [['ជួរ «📥» បញ្ចូល (importScanQueue)', ['Q1', 'Q2'], false], ['ជួរ «📥» បញ្ចូលតាម RPC Supabase', ['Q3', 'Q4'], true]] as const) {
        resetBetweenRuns();
        const scenario = SCENARIOS.find((entry) => entry.name.startsWith(name))!;
        const baseline = await runScenario(scenario, Infinity);
        if (batched) expect(baseline.writes).toBe(1);
        else expect(baseline.writes).toBeGreaterThan(2);
        for (const code of codes) {
            expect(getAt(REGISTRY + '/' + code)).toMatchObject({ v: 2, actorUid: 'u1' });
            const holder = Object.values(lab.store[HISTORY]).find((row: any) => row.barcodes.some((b: any) => b.code === code)) as any;
            expect(holder).toMatchObject({ phone: '0960005555' });
        }
        expect(scanQueueState.rows).toEqual([]);
    }
}, 60000);

it('scenario សម្អាត «យករួច» ជាក្រុមពិតជាឆ្លងកាត់ zoe_pickup_cleanup_v1 ៖ ការសរសេរ ១ · កញ្ចប់ចេញពីប្រវត្តិទៅធុងសំរាម', async () => {
    resetBetweenRuns();
    const scenario = SCENARIOS.find((entry) => entry.name.includes('zoe_pickup_cleanup_v1'))!;
    const baseline = await runScenario(scenario, Infinity);
    expect(baseline.writes).toBe(1);
    expect(getAt(HISTORY + '/' + ID3)).toBeNull();
    expect(getAt(TRASH + '/' + ID3)).toMatchObject({ id: ID3, trashReason: 'pickup', isFromDeletion: true, trashGeneration: 1 });
}, 60000);

describe.each([['ប្តូរ Project', 'project'], ['ប្តូរគណនីក្នុង Project ដដែល', 'account']] as const)('fuzz ប្តូរ session (%s) ៖ គ្មានការសរសេរចេញក្រោយការប្តូរហាង', (_name, kind) => {
    beforeEach(() => { lab.switchKind = kind; });
    for (const s of SCENARIOS) {
        it(s.name, async () => {
            expect(await leaksOf(s)).toEqual([]);
        }, 120000);
    }
});

// ⛔ ផ្លូវ retry ៖ ការសរសេរទី w (w = ១ … ចំនួនការសរសេររបស់ប្រតិបត្តិការ) ធ្លាក់ (បណ្តាញ) ➜ រង្វិលសាកឡើងវិញនៃជំហាននោះ (`retryAsync()` · រង្វិលដោយដៃ ·
//    `pendingHistoryPatches`) ត្រូវចូល ➜ ការប្តូរហាងនៅការហៅទី k ណាមួយ ត្រូវឈប់វា ៖ ការសាកបន្ទាប់មិនត្រូវចេញទៅហាងថ្មីទេ។ ⛔ ធ្លាក់តែការសរសេរទី ១ មិនគ្រប់ ៖
//    ប្រតិបត្តិការច្រើនជំហាន (ស្តារ ៖ claim ➜ សរសេរប្រវត្តិ ➜ finalize) ឈប់នៅជំហានទី ១ ហើយរង្វិល retry ក្រោយៗមិនដែលត្រូវវាស់។
describe.each([['ប្តូរ Project', 'project'], ['ប្តូរគណនីក្នុង Project ដដែល', 'account']] as const)('fuzz ប្តូរ session (%s) + ការសរសេរមួយធ្លាក់ ៖ ការសាកឡើងវិញមិនចេញទៅហាងថ្មី', (_name, kind) => {
    beforeEach(() => { lab.switchKind = kind; });
    for (const s of SCENARIOS) {
        it(s.name, async () => {
            resetBetweenRuns();
            const plain = await runScenario(s, Infinity);
            expect(plain.writes).toBeGreaterThan(0);
            const leaks: string[] = [];
            for (let w = 1; w <= plain.writes; w++) leaks.push(...await leaksOf(s, w));
            expect(leaks).toEqual([]);
        }, 600000);
    }
});

// Negative controls: legacy/no-generation journal cannot invent an absent trash
// lifecycle, and malformed clear claims must not be treated as releasable leases.
it.each(['resume journal (stage moved)', 'resume journal (stage flip)'])('%s: missing generation holds absent source without money writes', async name => {
    const original = SCENARIOS.find(row => row.name === name)!;
    const scenario: Scenario = { ...original, prepare: () => {
        original.prepare!();
        // Re-create the old fixture's legacy journal, without changing its amount.
        const entry = readCleanupJournal().find(row => row.id === ID2)!;
        clearCleanupJournalEntry(entry.trashItem.id, entry.trashItem, entry.scope);
        if (name === 'resume journal (stage flip)') {
            delete lab.store[TRASH][ID2];
            dataState.deletedItems = dataState.deletedItems.filter(row => row.id !== ID2);
            for (const bucket of [lab.store[DAILY][lab.day], lab.store[MONTHLY][lab.day.substring(0, 7)]]) {
                bucket.codDollar += 5; bucket.totalCount++;
                delete bucket.op; delete bucket.ops; delete bucket.ded[ID2];
            }
            dataState.dailyRevenueData = clone(lab.store[DAILY]);
            dataState.monthlyRevenueData = clone(lab.store[MONTHLY]);
        }
        delete entry.trashItem.trashGeneration;
        noteCleanupJournalEntry(entry);
    } };
    resetBetweenRuns();
    const result = await runScenario(scenario, Infinity);
    expect(result.writes).toBe(0);
    expect(getAt(DAILY + '/' + lab.day).codDollar).toBe(100);
    expect(getAt(TRASH + '/' + ID2)).toBeNull();
});

it('resume journal (stage flip): source ត្រូវគ្នាបញ្ចប់ flag ដោយមិនកាត់ប្រាក់ដែល commit រួចម្ដងទៀត', async () => {
    const scenario = SCENARIOS.find(row => row.name === 'resume journal (stage flip)')!;
    resetBetweenRuns();
    const result = await runScenario(scenario, Infinity);
    expect(result.writes).toBeGreaterThan(0);
    expect(result.late).toEqual([]);
    expect(getAt(TRASH + '/' + ID2).barcodes.every((barcode: any) => barcode.isDeducted === true)).toBe(true);
    const month = lab.day.substring(0, 7), at = getAt(TRASH + '/' + ID2).deletedAt;
    for (const bucket of [getAt(DAILY + '/' + lab.day), getAt(MONTHLY + '/' + month)]) {
        expect(bucket).toMatchObject({ codDollar: 95, dodDollar: 0, totalCount: 9, ded: { [ID2]: { at, cod: 5, dod: 0, count: 1 } } });
    }
    expect(readCleanupJournal()).toEqual([]);
});

it.each(['absent-source', 'changed-source', 'foreign-receipt'])(
    'resume journal (stage flip): %s រក្សាប្រាក់ដែលដករួច និង journal នៅ HOLD ដោយគ្មានការសរសេរ', async fault => {
        const original = SCENARIOS.find(row => row.name === 'resume journal (stage flip)')!;
        let journalBefore: unknown, moneyBefore: unknown;
        const scenario: Scenario = { ...original, prepare: () => {
            original.prepare!();
            const entry = readCleanupJournal()[0];
            if (fault === 'changed-source') lab.store[TRASH][ID2].createdAt++;
            else delete lab.store[TRASH][ID2];
            if (fault === 'foreign-receipt') setAt('zoew_trash_consumptions/' + ID2, trashConsumptionOf(entry.trashItem, 'purge', { uid: 'u1', scope: URL_B }));
            dataState.deletedItems = Object.values(lab.store[TRASH]);
            journalBefore = clone(readCleanupJournal());
            moneyBefore = { daily: clone(lab.store[DAILY]), monthly: clone(lab.store[MONTHLY]) };
        } };
        resetBetweenRuns();
        const result = await runScenario(scenario, Infinity);
        expect(result.writes).toBe(0);
        expect(result.late).toEqual([]);
        // ការរង់ចាំកញ្ចប់ដែលរកមិនឃើញ កត់តែពេលមើលឃើញលើកដំបូង (`nowhere`) ⛔ មិនប៉ះភស្តុតាងដើម
        expect(readCleanupJournal().map(({ nowhere: _nowhere, ...entry }: any) => entry)).toEqual(journalBefore);
        expect({ daily: lab.store[DAILY], monthly: lab.store[MONTHLY] }).toEqual(moneyBefore);
        expect(getAt(DAILY + '/' + lab.day).codDollar).toBe(95);
        expect(getAt(MONTHLY + '/' + lab.day.substring(0, 7)).codDollar).toBe(95);
    }
);
it('malformed legacy clear claim is not released', async () => {
    resetBetweenRuns();
    const result = await runScenario({ name: 'invalid claim', prepare: () => {
        lab.store[HISTORY][ID1].clearClaim = { token: 't', claimedAt: getServerNow() - 10 * 60000 };
        dataState.scanHistory[0].clearClaim = clone(lab.store[HISTORY][ID1].clearClaim);
    }, run: () => releaseStaleClearHistoryClaim(dataState.scanHistory[0]) }, Infinity);
    expect(result.writes).toBe(0);
    expect(getAt(HISTORY + '/' + ID1).clearClaim).toMatchObject({ token: 't' });
});

it('Reset without modern receipt APIs fails closed before any write', async () => {
    const original = SCENARIOS.find(row => row.name === 'Reset ចំនួនយករួច (resetPickupStats)')!;
    const scenario: Scenario = { ...original, prepare: () => {
        original.prepare!();
        delete (firebaseState.fb as any).executePickupReset;
        delete (firebaseState.fb as any).pickupResetStatus;
    } };
    resetBetweenRuns();
    const result = await runScenario(scenario, Infinity);
    expect(result.writes).toBe(0);
    expect(result.late).toEqual([]);
    expect(getAt(PICKUP + '/' + lab.day)).toEqual({ packagesPickedUp: 1, pickedUpBarcodes: { F: '0960003333' } });
    expect(getAt(DAILY + '/' + lab.day).codDollar).toBe(100);
    expect(getAt(MONTHLY + '/' + lab.day.substring(0, 7)).codDollar).toBe(100);
});

it('healthy Reset without projectId binds actual token audience and original durable CAS', async () => {
    const scenario = SCENARIOS.find(row => row.name === 'Reset ចំនួនយករួច (resetPickupStats)')!;
    resetBetweenRuns();
    const written = new Map<string, string>(), store = appLocalStore!, realSetItem = store.setItem.bind(store);
    const recorder = vi.spyOn(store, 'setItem').mockImplementation((name: string, value: string) => { written.set(name, String(value)); return realSetItem(name, value); });
    const result = await runScenario(scenario, Infinity);
    recorder.mockRestore();
    const key = [...written.keys()].find(value => value.startsWith('zoew_pickup_reset_pending_v2:'));
    const journal = key && JSON.parse(written.get(key)!);
    expect(key && store.getItem(key)).toBeNull();
    const attempt = journal?.days[0]?.attempts[0], saved = getAt(PICKUP + '/' + lab.day);
    expect(result.writes).toBeGreaterThan(0);
    expect(result.late).toEqual([]);
    expect(firebaseState.firebaseConfig).not.toHaveProperty('projectId');
    expect(saved.packagesPickedUp).toBe(0);
    expect(saved.pickupResetApplied).toMatchObject({ tenant: RESET_PROJECT, actorUid: 'u1', proof: 'native-day', attemptId: attempt?.attemptId });
    expect(pickupResetCasOf(attempt?.casText)?.operation.x).toEqual({ packagesPickedUp: 1, pickedUpBarcodes: { F: '0960003333' } });
    expect(journal.complete).toBe(true);
    expect(getAt(DAILY + '/' + lab.day).codDollar).toBe(100);
    expect(getAt(MONTHLY + '/' + lab.day.substring(0, 7)).codDollar).toBe(100);
});

const SESSION_ADMISSION_SCENARIOS = SCENARIOS.filter(scenario => [
    claimAndCleanupItem, runAutomaticDeletedCleanup, runAutomaticCleanupRules, runEvidenceRetentionSweep
].some(operation => scenario.name.includes(operation.name)) || scenario.name.includes('settlePurgeDeduction'));
expect(SESSION_ADMISSION_SCENARIOS).toHaveLength(6);
for (const scenario of SESSION_ADMISSION_SCENARIOS) {
    it.each(['pending', 'unverified', 'clock-untrusted'] as const)(
        '[audit-session-admission] ' + scenario.name + ' %s៖ រក្សាទិន្នន័យមុនផ្ទៀង ហើយបន្តក្រោយផ្ទៀងវិញ',
        async state => {
            resetBetweenRuns();
            let before: Record<string, any> = {};
            const blocked: Scenario = { ...scenario, prepare: () => {
                scenario.prepare?.();
                before = clone(lab.store);
                firebaseState.sessionExpiryCheck = state === 'clock-untrusted' ? 'live' : state;
                firebaseState.serverClockTrusted = state !== 'clock-untrusted';
            } };
            const held = await runScenario(blocked, Infinity);
            expect(held.writes).toBe(0);
            expect(lab.store).toEqual(before);
            firebaseState.sessionExpiryCheck = 'live';
            firebaseState.serverClockTrusted = true;
            const resumed = Promise.resolve().then(() => scenario.run());
            await drain(); await resumed;
            expect(lab.writes).toBeGreaterThan(0);
            expect(lab.store).not.toEqual(before);
        }, 120000
    );
}
