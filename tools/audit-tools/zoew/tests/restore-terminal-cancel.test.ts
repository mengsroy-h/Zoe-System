import { acceptFixtureSession } from './helpers/accepted-session';
import * as pickup from '../../../../ZoeW/src/domain/pickup';
import * as storageApi from '../../../../ZoeW/src/core/storage';
import { cleanupServerRead } from './helpers/cleanup-server-read';
import { createRestoreAttestationFixture } from './helpers/restore-attestation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { appZoneParts } from '../../../../ZoeW/src/core/timezone';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { runAutomaticDeletedCleanup } from '../../../../ZoeW/src/domain/cleanup';
import { applyClaimedRestoreToHistory, cancelBlockedRestore, claimDeletedItemForRestore, executeRestoreItem, releaseStaleRestoreClaimForPurge, restoreCancellationInFlight, restoreInFlight, restoreLostCodesText, restoreRecoveryHolds, resumeBlockedRestoreCancellations, saveRestoreClaim, storedRestoreClaims, RESTORE_RECOVERY_REQUIRED_TEXT } from '../../../../ZoeW/src/features/restore';
import { buildTrashRowModel, trashRestoreHalf } from '../../../../ZoeW/src/features/trash-rows';
import { noteZtoReturnedEvidence, resetZtoFinalMarks, ztoReturnedEvidence } from '../../../../ZoeW/src/features/zto-final-marks';
import { applyBarcodeCloseChange, openEditBarcodePriceModal, removeSingleBarcode } from '../../../../ZoeW/src/features/barcode-ops';
import { deleteSingleItem, toggleCloseStatus } from '../../../../ZoeW/src/features/entry-ops';
import { debouncedRenderAfterHistorySync } from '../../../../ZoeW/src/services/network';
import { modalIsOpen } from '../../../../ZoeW/src/core/modals';
import { RESTORE_IN_PROGRESS_CLOSE_TEXT } from '../../../../ZoeW/src/core/text';
import { setZtoPickupVerdict, ztoPickupStatus } from '../../../../ZoeW/src/features/zto-status';
import { activeRestoreClaims } from '../../../../ZoeW/src/domain/restore-claim';
import { clearStaleRestoreMarkers } from '../../../../ZoeW/src/domain/restore-markers';

const H = 'zoew_scan_history_cod_dod', T = 'zoew_recently_deleted_cod_dod', F = 'zoew_restore_finalizations';
const D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod', DAY = '2026-10-19';
const db = { name: 'terminal-cancel' };
let store: Record<string, any>, hook: ((path: string, after: any) => void) | null;
let upstreamTerminal: 'signed' | 'returned' | null = null;
const clone = <T>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value));
function at(path: string) { return clone(path.split('/').filter(Boolean).reduce((v, k) => v?.[k], store) ?? null); }
function put(path: string, value: any) {
    const keys = path.split('/').filter(Boolean); let node = store;
    for (const key of keys.slice(0, -1)) node = node[key] ||= {};
    if (value == null) delete node[keys.at(-1)!]; else node[keys.at(-1)!] = clone(value);
}
const ref = (_db: any, path = '') => ({ db: _db, path, key: path.split('/').at(-1), toString: () => `https://cancel.firebaseio.com/${path}` });
const snap = (value: any) => ({ val: () => clone(value), exists: () => value != null });
function fb() {
    return {
        ref, increment: (n: number) => ({ inc: n }),
        get: async (r: any) => snap(at(r.path)),
        runTransaction: async (r: any, update: any) => {
            const next = update(at(r.path));
            if (next === undefined) return { committed: false, snapshot: snap(at(r.path)) };
            put(r.path, next); hook?.(r.path, clone(next));
            return { committed: true, snapshot: snap(at(r.path)) };
        },
        update: async (r: any, patch: any) => {
            for (const [key, value] of Object.entries(patch)) {
                const path = [r.path, key].filter(Boolean).join('/');
                put(path, value && typeof value === 'object' && 'inc' in value ? Number(at(path) || 0) + Number(value.inc) : value);
            }
        }, onValue: () => () => {}, off: () => {}
    };
}
function item(id: string, code: string, cod: number) {
    const createdAt = getServerNow() - 1000;
    return { id, phone: '012', scanDate: DAY, time: `08:00:00 (${DAY})`, createdAt, count: 1, cod, dod: 0, price: cod,
        isClosed: false, isCalled: false, barcode: code,
        barcodes: [{ code, cod, dod: 0, time: `08:00:00 (${DAY})`, locker: 'N/A', createdAt, isClosed: false, isFromDeletion: false, isDeducted: false }] };
}
function install() {
    const source = { ...item('source', '77130500000012', 7), deletedAt: getServerNow() - 500, trashReason: 'remove', trashMode: 'local', isFromDeletion: false };
    source.barcodes[0].isDeducted = true;
    store = { [T]: { source }, [H]: { neighbor: item('neighbor', 'D', 3) }, [D]: { [DAY]: { codDollar: 93, dodDollar: 0, totalCount: 9 } }, [M]: { '2026-10': { codDollar: 93, dodDollar: 0, totalCount: 9 } } };
    for (const path of [`${D}/${DAY}`, `${M}/2026-10`]) {
        put(path + '/ded/source', { at: source.deletedAt, cod: 7, dod: 0, count: 1 });
    }
    firebaseState.db = db as any; firebaseState.fb = fb() as any;
    firebaseState.firebaseConfig = { databaseURL: 'https://cancel.firebaseio.com' } as any;
    firebaseState.auth = { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } } as any;
    acceptFixtureSession();
    firebaseState.isDatabaseInitialized = true; firebaseState.isDatabaseConnected = true; firebaseState.serverClockTrusted = true;
    firebaseState.hasEverConnectedToDatabase = true;
    firebaseState.dbRefHistory = ref(db, H) as any; firebaseState.dbRefDeleted = ref(db, T) as any;
    firebaseState.dbRefDailyRevenue = ref(db, D) as any; firebaseState.dbRefMonthlyRevenue = ref(db, M) as any;
    firebaseState.dbRefDailyPickup = ref(db, 'zoew_daily_pickup_cod_dod') as any; firebaseState.dbRefDailyCollected = ref(db, 'zoew_daily_collected_cod_dod') as any;
    dataState.scanHistory = [clone(store[H].neighbor)]; dataState.deletedItems = [clone(source)];
    dataState.dailyRevenueData = clone(store[D]); dataState.monthlyRevenueData = clone(store[M]);
    dataState.dailyPickupData = {}; dataState.dailyCollectedData = {};
}
function signed() { upstreamTerminal = 'signed'; ztoPickupStatus.set('77130500000012', { closed: true, signedAt: getServerNow(), signedAtExact: true, checkedAt: getServerNow() }); }
const money = () => ({ daily: at(D), monthly: at(M) });
const toasts = () => (uiState.toasts || []).map((t: any) => String(t.msg || ''));
async function restore() { uiState.pendingRestoreId = 'source'; await executeRestoreItem(); }
function installRestoreFetch(provider: (url: any, options: any) => Promise<Response>) {
    const mode = store[T].source.trashMode;
    const fixture = createRestoreAttestationFixture({ get: at, set: (path, value) => { put(path, value); hook?.(path, clone(value)); },
        scope: 'https://cancel.firebaseio.com', actorUid: 'u1', policy: { v: 1, mode, scope: 'https://cancel.firebaseio.com', branch: '881859', epoch: 1 },
        lookup: async event => {
            const cfg = JSON.parse(localStorage.getItem('zoew_lookup_api_config')!);
            const url = new URL(cfg.url.replace('{barcode}', event.queryStringParameters.barcode)); url.searchParams.set('restore', '1');
            const response = await provider(url.href, { headers: event.headers });
            const body = await response.json();
            if (upstreamTerminal === 'signed') body.ztoClosed = true;
            if (upstreamTerminal === 'returned') { body.ztoClosed = false; body.ztoReturnedAt = getServerNow(); delete body.ztoSentOutAt; delete body.ztoMisplacedAt; }
            return { statusCode: response.status, body: JSON.stringify(body) };
        } });
    vi.stubGlobal('fetch', vi.fn((url: any, options: any) => String(url).includes('/.netlify/functions/zto-restore-proof')
        ? fixture.route(url, options) : provider(url, options)));
    return fixture;
}
function prepared(provenance: string | undefined = '["77130500000012"]') {
    const token = 'old_token'; const claim = { token, targetId: 'neighbor', claimedAt: getServerNow() - 120001 };
    store[T].source.restoreBlocked = true; store[T].source.restoreClaim = claim;
    const target = store[H].neighbor;
    target.barcodes.push({ ...clone(store[T].source.barcodes[0]), isDeducted: false });
    target.count = 2; target.cod = 10; target.price = 10; target.restoreClaimId = 'source'; target.restoreClaimToken = token;
    if (provenance !== undefined) target.restoreAddedCodes = provenance;
    dataState.deletedItems = [clone(store[T].source)]; dataState.scanHistory = [clone(target)];
    return token;
}
beforeEach(() => {
    localStorage.clear(); localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://cancel.firebaseio.com' })); hook = null; upstreamTerminal = null; uiState.toasts = []; firebaseState.authGeneration++;
    activeRestoreClaims.clear(); restoreInFlight.clear(); restoreCancellationInFlight.clear(); restoreRecoveryHolds.clear();
    ztoPickupStatus.clear(); resetZtoFinalMarks(); ztoState.ztoStatusLoaded = true;
    dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear();
    vi.stubGlobal('fetch', cleanupServerRead(at));
    vi.stubGlobal('alert', vi.fn()); vi.stubGlobal('confirm', () => true);
    (window as any).ZoeErrors = { capture: vi.fn() }; install();
    store.zoew_restore_policy = { shop: { v: 1, mode: 'local', scope: 'https://cancel.firebaseio.com', branch: '', epoch: 1 } };
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('terminal ZTO proof during restore cancels without credit', () => {
    it.each(['remove', 'returned', 'returned-sent'])('Palm ត្រឡប់ថ្មីពេល retry prepare %s ៖ លុបតែការបន្ថែម និងមិនបូកប្រាក់', async reason => {
        const neighbor = at(`${H}/neighbor`), before = money();
        prepared(); delete store[T].source.restoreBlocked;
        Object.assign(store[T].source, { trashMode: 'palm', trashReason: reason === 'remove' ? 'remove' : 'returned' });
        if (reason === 'returned-sent') store[T].source.barcodes[0].ztoSentOutAt = getServerNow() - 2000;
        dataState.deletedItems = [at(`${T}/source`)];
        localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true,
            url: window.location.origin + '/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}' }));
        const p = appZoneParts(getServerNow());
        const returnedAt = `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
        const read = cleanupServerRead(at);
        installRestoreFetch(async (url: any, options: any) => String(url).includes('/.netlify/functions/zto-order-detail')
            ? new Response(JSON.stringify({ success: true, found: true, barcode: '77130500000012', cached: false, verifiedForRestore: true, restoreTransitionsVerified: true,
                ztoClosed: false, ztoReturnedAt: returnedAt })) : read(url, options));
        await restore();
        expect(at('zoew_restore_attestations/source')).toMatchObject({ sourceId: 'source', generation: 0,
            actorUid: 'u1', targetId: 'neighbor', status: 'deny', verdict: 'returned' });
        expect(at(`${T}/source`).restoreBlocked).not.toBe(true);
        expect(at(`${T}/source`).barcodes[0].ztoSignedAt).toBeUndefined();
        expect(at(`${T}/source`).restoreClaim).toBeUndefined();
        expect(at(`${T}/source`).barcodes[0].isDeducted).toBe(true);
        expect(at(`${H}/neighbor`)).toEqual(neighbor);
        expect(money()).toEqual(before); expect(at(F)).toBeNull();
    });

    it.each((['local', 'palm'] as const).flatMap(mode => (['claim', 'prepare'] as const).map(stage => ({ mode, stage }))))(
        '$mode៖ Sign ក្រោយ $stage ACK លុបចោល restore ដោយមិនបូកប្រាក់ ហើយរក្សាបម្រាមសម្រាប់ឧបករណ៍ផ្សេង', async ({ mode, stage }) => {
        const before = money(), neighbor = at(`${H}/neighbor`), consumptions = at('zoew_trash_consumptions'); let observed = false;
        if (mode === 'palm') {
            store[T].source.trashMode = 'palm';
            dataState.deletedItems = [at(`${T}/source`)];
            localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true,
                url: window.location.origin + '/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}' }));
            const read = cleanupServerRead(at);
            installRestoreFetch(async (url: any, options: any) => String(url).includes('/.netlify/functions/zto-order-detail')
                ? new Response(JSON.stringify({ success: true, found: true, barcode: '77130500000012', cached: false, verifiedForRestore: true, restoreTransitionsVerified: true,
                    ztoClosed: observed })) : read(url, options));
        }
        hook = (path, value) => {
            if (observed) return;
            if (stage === 'claim' ? path === `${T}/source` && value?.restoreClaim : path === `${H}/neighbor` && value?.restoreClaimId) {
                if (stage === 'prepare') expect(value.restoreAddedCodes).toBe('["77130500000012"]');
                observed = true; signed();
            }
        };
        await restore(); expect(observed).toBe(true);
        expect(at(`${T}/source`).restoreBlocked).toBe(true);
        expect(at(`${T}/source`).restoreClaim).toBeUndefined();
        expect(at(`${T}/source`).barcodes[0].isDeducted).toBe(true);
        expect(at(`${H}/neighbor`)).toEqual(neighbor); expect(money()).toEqual(before); expect(at(F)).toBeNull();
        expect(storedRestoreClaims().source).toBeUndefined();
        expect(at('zoew_trash_consumptions')).toEqual(consumptions);
        ztoPickupStatus.clear(); activeRestoreClaims.clear(); await restore();
        expect(at(`${H}/neighbor`)).toEqual(neighbor); expect(money()).toEqual(before); expect(at(F)).toBeNull();
        expect(at('zoew_trash_consumptions')).toEqual(consumptions);
    });
    it('preserves an overlapping preexisting code rather than guessing it was inserted', async () => {
        const old = { ...store[H].neighbor.barcodes[0], code: '77130500000012', cod: 23, restoredAt: 5 };
        store[H].neighbor.barcodes.push(old); store[H].neighbor.count = 2; store[H].neighbor.cod = 26; store[H].neighbor.price = 26;
        const neighbor = at(`${H}/neighbor`), before = money();
        hook = (path, value) => { if (path === `${H}/neighbor` && value?.restoreClaimId) { expect(value.restoreAddedCodes).toBe('[]'); signed(); } };
        await restore(); expect(at(`${H}/neighbor`)).toEqual(neighbor); expect(money()).toEqual(before);
        expect(at(`${T}/source`).restoreBlocked).toBe(true); expect(at(`${T}/source`).restoreClaim).toBeUndefined();
    });
    it('preserves the original call status when terminal proof cancels a prepared merge', async () => {
        Object.assign(store[T].source, { isCalled: true, callMark: 'called', callMarkTime: 200 });
        Object.assign(store[H].neighbor, { isCalled: false, callMark: 'retry', callMarkTime: 100 });
        const neighbor = at(`${H}/neighbor`), before = money();
        hook = (path, value) => { if (path === `${H}/neighbor` && value?.restoreClaimId) signed(); };
        await restore(); expect(at(`${H}/neighbor`)).toEqual(neighbor); expect(money()).toEqual(before);
    });
    it('commits the newer call status only with successful restore finalization', async () => {
        Object.assign(store[T].source, { isCalled: true, callMark: 'called', callMarkTime: 200 });
        Object.assign(store[H].neighbor, { isCalled: false, callMark: 'retry', callMarkTime: 100 });
        let observed = false;
        hook = (path, value) => {
            if (path === `${H}/neighbor` && value?.restoreClaimId) {
                observed = true; expect(value.callMark).toBe('retry'); expect(value.callMarkTime).toBe(100);
            }
        };
        await restore(); expect(observed).toBe(true);
        expect(at(`${T}/source`)).toBeNull();
        expect(at(`${H}/neighbor`).callMark).toBe('called'); expect(at(`${H}/neighbor`).callMarkTime).toBe(200);
        expect(at(`${H}/neighbor`).restoreAddedCodes).toBeUndefined();
        expect(at(`${D}/${DAY}/codDollar`)).toBe(100); expect(at(`${D}/${DAY}/totalCount`)).toBe(10);
    });
    it.each([undefined, 'different_row'])('uses the source path when optional row id is %s', async rowId => {
        if (rowId === undefined) delete store[T].source.id; else store[T].source.id = rowId;
        signed(); const before = money(); await restore();
        expect(at(`${T}/source`).restoreBlocked).toBe(true); expect(at(`${T}/source`).restoreClaim).toBeUndefined();
        expect(at(`${T}/different_row`)).toBeNull(); expect(money()).toEqual(before);
    });
    it('skips the retention purge of a source whose expired restore is still prepared (no error toast, nothing deleted)', async () => {
        prepared(); delete store[T].source.restoreBlocked;
        store[T].source.deletedAt = getServerNow() - 31 * 24 * 60 * 60 * 1000;
        dataState.deletedItems = [clone(store[T].source)];
        const before = money(), target = at(`${H}/neighbor`), source = at(`${T}/source`);
        expect(await releaseStaleRestoreClaimForPurge('source')).toBe(false);
        await runAutomaticDeletedCleanup();
        expect(at(`${T}/source`)).toEqual(source); expect(at(`${H}/neighbor`)).toEqual(target); expect(money()).toEqual(before);
        expect((uiState.toasts || []).map((t: any) => String(t.msg || '')).join(' ')).not.toContain('បរាជ័យ');
        store[H].neighbor = item('neighbor', 'D', 3); delete store[T].source.restoreAddedCodes;
        expect(await releaseStaleRestoreClaimForPurge('source'), 'target no longer prepared ➜ the stale claim is released').toBe(true);
        expect(at(`${T}/source`).restoreClaim).toBeUndefined();
    });
    it('releases the stale claim of signed trash missing its block flag by stamping the permanent block the rules require', async () => {
        const claim = { token: 'old_token', targetId: 'neighbor', claimedAt: getServerNow() - 120001 };
        store[T].source.restoreClaim = claim; store[T].source.barcodes[0].ztoSignedAt = getServerNow() - 5000;
        delete store[T].source.trashMode;
        dataState.deletedItems = [clone(store[T].source)];
        const api: any = firebaseState.fb, plain = api.runTransaction;
        api.runTransaction = async (r: any, update: any) => plain(r, (value: any) => {
            const next = update(value);
            if (r.path.startsWith(T + '/') && next && (next.barcodes || []).some((b: any) => b && b.ztoSignedAt > 0) && next.restoreBlocked !== true) throw Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' });
            return next;
        });
        const before = money();
        expect(await releaseStaleRestoreClaimForPurge('source')).toBe(true);
        const after = at(`${T}/source`);
        expect(after.restoreClaim).toBeUndefined(); expect(after.restoreBlocked).toBe(true); expect(after.trashMode).toBeUndefined();
        expect(at(`${H}/neighbor`)).toEqual(store[H].neighbor); expect(money()).toEqual(before);
    });
    it.each([undefined, 'not json'])('holds missing or malformed provenance (%s) even after lease expiry', async provenance => {
        const token = prepared(provenance); if (provenance === undefined) delete store[H].neighbor.restoreAddedCodes;
        const before = money(), target = at(`${H}/neighbor`);
        expect(await cancelBlockedRestore('source', token)).toBe('recovery-required');
        await releaseStaleRestoreClaimForPurge('source');
        await clearStaleRestoreMarkers(clone(target));
        expect(at(`${H}/neighbor`)).toEqual(target); expect(at(`${T}/source`).restoreClaim.token).toBe(token); expect(money()).toEqual(before);
    });
    it('the background pass holds a prepared row without provenance ➜ nothing written · one money event and one toast per row', async () => {
        const token = prepared(undefined); delete store[H].neighbor.restoreAddedCodes;
        const target = at(`${H}/neighbor`), before = money();
        dataState.deletedItems = [{ ...clone(store[T].source), id: 'source' }];
        await resumeBlockedRestoreCancellations(); await resumeBlockedRestoreCancellations();
        expect(at(`${H}/neighbor`)).toEqual(target); expect(at(`${T}/source`).restoreClaim.token).toBe(token); expect(money()).toEqual(before);
        const events = vi.mocked((window as any).ZoeErrors.capture).mock.calls.filter((c: any[]) => c[1]?.context === 'resumeBlockedRestoreCancellations');
        expect(events).toHaveLength(1); expect(events[0][1]).toMatchObject({ zone: 'money', itemId: 'source', targetId: 'neighbor' });
        expect(toasts().filter((text) => text === RESTORE_RECOVERY_REQUIRED_TEXT)).toHaveLength(1);
    });
    it('a source already frozen for recovery is not rewritten on every recovery pass', async () => {
        const token = prepared(undefined); delete store[H].neighbor.restoreAddedCodes;
        const writes: string[] = []; hook = (path) => writes.push(path);
        expect(await cancelBlockedRestore('source', token)).toBe('recovery-required');
        expect(await cancelBlockedRestore('source', token)).toBe('recovery-required');
        expect(writes, 'ការ freeze ដែលមិនប្តូរអ្វី ➜ គ្មានការសរសេរ').toEqual([]);
        expect(at(`${T}/source`).restoreClaim.token).toBe(token); expect(at(`${T}/source`).restoreBlocked).toBe(true);
        delete store[T].source.restoreBlocked; signed();
        expect(await cancelBlockedRestore('source', token)).toBe('recovery-required');
        expect(writes, 'ប្រភពមិនទាន់ freeze ➜ សរសេរ restoreBlocked ១ ដង').toEqual([`${T}/source`]);
        expect(at(`${T}/source`).restoreBlocked).toBe(true);
    });
    it('holds an occupied source-ID target that cannot merge instead of altering its close metadata', async () => {
        const occupied = { ...item('source', 'D', 3), phone: 'different', isClosed: true, closedAt: 42 };
        occupied.barcodes[0].isClosed = true;
        store[H] = { source: occupied };
        const merge = vi.fn((target) => ({ ...target, isClosed: false }));
        const before = clone(store[H]);
        const result = await applyClaimedRestoreToHistory('source', 'source', 'token', clone(store[T].source), merge);
        expect(result.targetChanged).toBe(true); expect(merge).not.toHaveBeenCalled(); expect(store[H]).toEqual(before);
    });
    it('restores a removed barcode into a fresh target when its original sibling closed meanwhile', async () => {
        const sibling = { ...item('source', 'D', 3), isClosed: true, closedAt: 42 };
        sibling.barcodes[0].isClosed = true;
        store[H] = { source: sibling };
        await restore();
        expect(at(`${H}/source`)).toEqual(sibling); expect(at(`${T}/source`)).toBeNull();
        const restored = Object.values(store[H]).filter((row: any) => row.id !== 'source') as any[];
        expect(restored).toHaveLength(1); expect(restored[0].barcodes.map((b: any) => b.code)).toEqual(['77130500000012']);
        expect(restored[0].restoreClaimId).toBeUndefined(); expect(restored[0].restoreAddedCodes).toBeUndefined();
        expect(at(`${D}/${DAY}/codDollar`)).toBe(100); expect(at(`${D}/${DAY}/totalCount`)).toBe(10);
    });
    it('retains expired prepared markers until terminal proof can cancel their exact additions', async () => {
        const token = prepared(); delete store[T].source.restoreBlocked;
        dataState.deletedItems = [clone(store[T].source)];
        clearStaleRestoreMarkers(at(`${H}/neighbor`));
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(at(`${H}/neighbor`).restoreClaimId).toBe('source');
        signed(); expect(await cancelBlockedRestore('source', token)).toBe('cancelled');
        expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D']);
        expect(at(`${D}/${DAY}/codDollar`)).toBe(93); expect(at(`${T}/source`).restoreClaim).toBeUndefined();
    });
    it.each(['same token', 'takeover'])('finishes a prepared restore (%s) with a fresh age clock on the restored barcode', async mode => {
        const token = prepared(); delete store[T].source.restoreBlocked;
        const parentAge = getServerNow() - 9 * 24 * 60 * 60 * 1000;
        store[H].neighbor.createdAt = parentAge;
        store[H].neighbor.barcodes.forEach((b: any) => { b.createdAt = parentAge; delete b.restoredAt; });
        dataState.deletedItems = [clone(store[T].source)]; dataState.scanHistory = [at(`${H}/neighbor`)];
        if (mode === 'same token') activeRestoreClaims.set('source', { token, targetId: 'neighbor' });
        const startedAt = getServerNow();
        await restore();
        expect(at(`${T}/source`)).toBeNull();
        const row = at(`${H}/neighbor`);
        expect(row.barcodes.map((b: any) => b.code)).toEqual(['D', '77130500000012']);
        expect(row.restoreClaimId).toBeUndefined(); expect(row.restoreAddedCodes).toBeUndefined();
        expect(row.barcodes.find((b: any) => b.code === '77130500000012').restoredAt).toBeGreaterThanOrEqual(startedAt);
        expect(row.barcodes.find((b: any) => b.code === 'D').restoredAt).toBeUndefined();
        expect(at(`${D}/${DAY}/codDollar`)).toBe(100); expect(at(`${D}/${DAY}/totalCount`)).toBe(10);
    });
    it.each(['remove', 'pickup'])('A413 ៖ a code that left the prepared row (%s elsewhere) ➜ the retry finishes with the rest · credits the prepared deduction once · never re-inserts it', async (shape) => {
        prepared(); delete store[T].source.restoreBlocked;
        const removed = store[H].neighbor.barcodes.splice(1, 1)[0];
        Object.assign(store[H].neighbor, { count: 1, cod: 3, price: 3, barcode: 'D' });
        const elsewhere = { ...item('t2', '77130500000012', 7), deletedAt: getServerNow() - 100, trashReason: shape, trashMode: 'local', isFromDeletion: shape === 'pickup' };
        elsewhere.barcodes = [shape === 'remove' ? { ...removed, isDeducted: true } : { ...removed, isClosed: true, closedAt: getServerNow() - 7200001 }];
        store[T].t2 = elsewhere;
        if (shape === 'remove') for (const path of [`${D}/${DAY}`, `${M}/2026-10`]) {
            const record = at(path); put(path + '/codDollar', record.codDollar - 7); put(path + '/totalCount', record.totalCount - 1);
        }
        dataState.deletedItems = [clone(store[T].source), clone(store[T].t2)]; dataState.scanHistory = [at(`${H}/neighbor`)];
        await restore();
        expect(at(`${T}/source`)).toBeNull();
        expect(at(`${T}/t2`)).toEqual(elsewhere);
        const row = at(`${H}/neighbor`);
        expect(row.barcodes.map((b: any) => b.code)).toEqual(['D']);
        expect(row.restoreClaimId).toBeUndefined(); expect(row.restoreClaimToken).toBeUndefined(); expect(row.restoreAddedCodes).toBeUndefined();
        expect(at(`${D}/${DAY}/codDollar`)).toBe(shape === 'remove' ? 93 : 100); expect(at(`${D}/${DAY}/totalCount`)).toBe(shape === 'remove' ? 9 : 10);
        expect(at(`${M}/2026-10/codDollar`)).toBe(shape === 'remove' ? 93 : 100);
        expect(toasts()).toContain(restoreLostCodesText(['77130500000012']));
        const event = vi.mocked((window as any).ZoeErrors.capture).mock.calls.find((c: any[]) => c[1]?.context === 'executeRestoreItem lost codes');
        expect(event?.[1]).toMatchObject({ zone: 'money', itemId: 'source', targetId: 'neighbor', lostCount: 1, lostBarcodes: '77130500000012' });
        expect(toasts()).not.toContain(RESTORE_RECOVERY_REQUIRED_TEXT);
    });
    it.each(['held', 'refused'])('🔄 លើជួរដែលត្រូវបោះបង់ការស្តារ (%s) ➜ ប្រាប់ថាជាប់ ឬកំពុងបញ្ចប់ ឲ្យត្រូវនឹងការពិត', async (how) => {
        prepared(how === 'held' ? undefined : '["77130500000012"]');
        if (how === 'held') delete store[H].neighbor.restoreAddedCodes;
        else (firebaseState.fb as any).runTransaction = async () => { throw Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' }); };
        const before = money();
        await restore();
        const stuck = toasts().includes(RESTORE_RECOVERY_REQUIRED_TEXT), wait = toasts().some((text) => text.startsWith('⏳ កំពុងបញ្ចប់ការបោះបង់ស្តារ'));
        expect([stuck, wait], toasts().join(' | ')).toEqual(how === 'held' ? [true, false] : [false, true]);
        expect(money()).toEqual(before);
    });
    it('A413 ៖ a prepared row without provenance finishes normally (provenance is needed only to cancel)', async () => {
        prepared(undefined); delete store[H].neighbor.restoreAddedCodes; delete store[T].source.restoreBlocked;
        dataState.deletedItems = [clone(store[T].source)]; dataState.scanHistory = [at(`${H}/neighbor`)];
        await restore();
        expect(at(`${T}/source`)).toBeNull();
        const row = at(`${H}/neighbor`);
        expect(row.barcodes.map((b: any) => b.code)).toEqual(['D', '77130500000012']);
        expect(row.restoreClaimId).toBeUndefined(); expect(row.restoreAddedCodes).toBeUndefined();
        expect(at(`${D}/${DAY}/codDollar`)).toBe(100); expect(at(`${D}/${DAY}/totalCount`)).toBe(10);
        expect(toasts().some((text) => text.startsWith('✅'))).toBe(true);
    });
    function emptiedRow() {
        const [d, c] = store[H].neighbor.barcodes;
        delete store[H].neighbor.barcodes; Object.assign(store[H].neighbor, { count: 0, cod: 0, price: 0 });
        store[T].t2 = { ...item('t2', '77130500000012', 7), deletedAt: getServerNow() - 100, trashReason: 'remove', trashMode: 'local', isFromDeletion: false, barcodes: [{ ...c, isDeducted: true }] };
        store[T].t3 = { ...item('t3', 'D', 3), deletedAt: getServerNow() - 90, trashReason: 'remove', trashMode: 'local', isFromDeletion: false, barcodes: [{ ...d, isDeducted: true }] };
        for (const path of [`${D}/${DAY}`, `${M}/2026-10`]) { const record = at(path); put(path + '/codDollar', record.codDollar - 10); put(path + '/totalCount', record.totalCount - 2); }
        dataState.deletedItems = [clone(store[T].source), clone(store[T].t2), clone(store[T].t3)]; dataState.scanHistory = [];
    }
    it('A413 ៖ a prepared row that lost every code ➜ the retry finishes · the empty row leaves in the finalize · the deduction is credited once', async () => {
        prepared(); delete store[T].source.restoreBlocked; emptiedRow();
        const t2 = at(`${T}/t2`), t3 = at(`${T}/t3`);
        await restore();
        expect(at(`${T}/source`)).toBeNull();
        expect(at(`${H}/neighbor`)).toBeNull();
        expect(at(`${T}/t2`)).toEqual(t2); expect(at(`${T}/t3`)).toEqual(t3);
        expect(at(`${D}/${DAY}/codDollar`)).toBe(90); expect(at(`${D}/${DAY}/totalCount`)).toBe(8);
        expect(at(`${M}/2026-10/codDollar`)).toBe(90); expect(at(`${M}/2026-10/totalCount`)).toBe(8);
        expect(toasts()).toContain(restoreLostCodesText(['77130500000012']));
        expect(toasts()).not.toContain(RESTORE_RECOVERY_REQUIRED_TEXT);
        expect(storedRestoreClaims().source).toBeUndefined(); expect(activeRestoreClaims.has('source')).toBe(false);
    });
    it.each(['restore', 'background'])('A413 ៖ terminal proof on a prepared row that lost every code (%s) ➜ the cancellation drops the empty row · releases the claim · no credit', async (door) => {
        prepared(); emptiedRow();
        const before = money(), t2 = at(`${T}/t2`), t3 = at(`${T}/t3`);
        if (door === 'restore') await restore(); else await resumeBlockedRestoreCancellations();
        expect(at(`${H}/neighbor`)).toBeNull();
        expect(at(`${T}/source`).restoreBlocked).toBe(true); expect(at(`${T}/source`).restoreClaim).toBeUndefined();
        expect(at(`${T}/source`).barcodes[0].isDeducted).toBe(true);
        expect(at(`${T}/t2`)).toEqual(t2); expect(at(`${T}/t3`)).toEqual(t3);
        expect(money()).toEqual(before); expect(at(F)).toBeNull();
        expect(restoreRecoveryHolds.has('source')).toBe(false);
        expect(toasts()).not.toContain(RESTORE_RECOVERY_REQUIRED_TEXT);
    });
    it('keeps the prepared target address atomically when reclaiming an expired restore token', async () => {
        prepared(); delete store[T].source.restoreBlocked;
        await claimDeletedItemForRestore('source', 'new_token', 'different_target');
        expect(at(`${T}/source`).restoreClaim).toMatchObject({ token: 'new_token', targetId: 'neighbor' });
        expect(at(`${H}/neighbor`).restoreClaimId).toBe('source');
    });
    it('cancels a prepare whose takeover re-token never landed once Sign arrives (no permanent hold)', async () => {
        prepared(); delete store[T].source.restoreBlocked;
        const before = money();
        await claimDeletedItemForRestore('source', 'takeover_token', 'neighbor');
        expect(at(`${T}/source`).restoreClaim.token).toBe('takeover_token');
        expect(at(`${H}/neighbor`).restoreClaimToken).toBe('old_token');
        dataState.deletedItems = [at(`${T}/source`)]; dataState.scanHistory = [at(`${H}/neighbor`)];
        signed();
        await restore();
        expect(toasts().join(' ')).not.toContain('Admin');
        expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D']);
        expect(at(`${H}/neighbor`).restoreClaimId).toBeUndefined();
        expect(at(`${T}/source`)).toMatchObject({ restoreBlocked: true }); expect(at(`${T}/source`).restoreClaim).toBeUndefined();
        expect(money()).toEqual(before); expect(at(F)).toBeNull();
    });
    it('refuses to close or reopen a barcode of a row that is mid-restore, so a later cancellation never strips a closed barcode', async () => {
        const token = prepared(); delete store[T].source.restoreBlocked;
        dataState.scanHistory = [at(`${H}/neighbor`)];
        const before = clone(store);
        expect(await applyBarcodeCloseChange('neighbor', '77130500000012', true, { silent: true, showModal: false })).toBe(false);
        await toggleCloseStatus('neighbor');
        for (let i = 0; i < 10; i++) await new Promise(resolve => setTimeout(resolve, 0));
        expect(toasts()).toContain(RESTORE_IN_PROGRESS_CLOSE_TEXT);
        expect(at(H)).toEqual(before[H]); expect(at(T)).toEqual(before[T]); expect(money()).toEqual({ daily: before[D], monthly: before[M] });
        expect(at('zoew_daily_collected_cod_dod')).toBeNull();
        signed(); expect(await cancelBlockedRestore('source', token)).toBe('cancelled');
        expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D']);
        expect(at(`${H}/neighbor`).barcodes.every((b: any) => b.isClosed === false)).toBe(true);
    });
    it('stops the recovery pass when the account changes during the first cancellation', async () => {
        prepared();
        const other = { ...clone(store[T].source), id: 'other', restoreClaim: { token: 'other_token', targetId: 'other_target', claimedAt: getServerNow() } };
        store[T].other = other; dataState.deletedItems.push(clone(other));
        const writes: string[] = [];
        hook = (path) => {
            writes.push(path);
            if (writes.length === 1) {
                firebaseState.authGeneration++;
                firebaseState.db = { name: 'another-shop' } as any;
            }
        };
        await resumeBlockedRestoreCancellations();
        expect(writes, "ការសរសេរដំបូងប្តូរគណនី ➜ គ្មានការសរសេរបន្ទាប់").toHaveLength(1);
        expect(at(`${T}/other`).restoreClaim.token).toBe('other_token');
    });
    it('recovers a lost history cancellation ACK after restart without crediting', async () => {
        const token = prepared(), before = money(); let lost = false;
        hook = (path, value) => { if (!lost && path === `${H}/neighbor` && !value?.restoreClaimId) { lost = true; throw new Error('lost cancellation ACK'); } };
        expect(await cancelBlockedRestore('source', token)).toBe('pending'); expect(lost).toBe(true);
        expect(at(`${T}/source`).restoreClaim.token).toBe(token); expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D']);
        dataState.deletedItems = [at(`${T}/source`)]; await resumeBlockedRestoreCancellations(); await resumeBlockedRestoreCancellations();
        expect(at(`${T}/source`).restoreClaim).toBeUndefined(); expect(at(`${H}/neighbor`).restoreAddedCodes).toBeUndefined(); expect(money()).toEqual(before); expect(at(F)).toBeNull();
    });
});

describe('RST-2 · a merge row prepared by another source is never taken over', () => {
    it('restoring X while the same customer row holds Y\'s prepared restore binds a fresh row and leaves Y\'s markers intact', async () => {
        const other = { ...item('other', 'E', 4), deletedAt: getServerNow() - 400, trashReason: 'remove', trashMode: 'local', isFromDeletion: false,
            restoreClaim: { token: 'tokY', targetId: 'neighbor', claimedAt: getServerNow() - 1000 } };
        other.barcodes[0].isDeducted = true;
        store[T].other = clone(other);
        const neighbor = store[H].neighbor;
        neighbor.barcodes.push({ ...clone(other.barcodes[0]), isDeducted: false });
        neighbor.count = 2; neighbor.cod = 7; neighbor.price = 7;
        neighbor.restoreClaimId = 'other'; neighbor.restoreClaimToken = 'tokY'; neighbor.restoreAddedCodes = '["E"]';
        dataState.deletedItems = [clone(store[T].source), clone(store[T].other)]; dataState.scanHistory = [clone(neighbor)];
        const before = clone(neighbor);
        await restore();
        expect(at(`${H}/neighbor`), 'Y\'s prepared row untouched').toEqual(before);
        expect(at(`${T}/source`), 'X left the trash').toBeNull();
        const rows = Object.values(at(H) as Record<string, any>);
        const xRow = rows.find((r: any) => r.id !== 'neighbor');
        expect(xRow?.barcodes.map((b: any) => b.code)).toEqual(['77130500000012']);
        expect(xRow?.restoreClaimId).toBeUndefined();
        expect(at(`${D}/${DAY}`)).toMatchObject({ codDollar: 100, totalCount: 10 });
        expect(at(`${T}/other`).restoreClaim.token).toBe('tokY');
    });
});

describe('🗑️ row actions for a restore claim', () => {
    it('a frozen claim keeps 🔒 (never ⏳🔄) · a claim on a restorable item marks the row ⏳🔄', () => {
        prepared(undefined);
        const held = at(`${T}/source`); held.id = 'source';
        const model = buildTrashRowModel({ key: 'k', reason: 'remove', phone: '012', items: [held], codes: ['77130500000012'], count: 1, total: 7, deletedAt: held.deletedAt } as any, new Set());
        expect(model.singleBlock).not.toBe(''); expect(model.singleHalf).toBe(false);
        expect(trashRestoreHalf(held), 'a frozen claim is held, not half-restored').toBe(false);
        const half = { ...held, restoreBlocked: undefined };
        expect(trashRestoreHalf(half), 'MX-2 ៖ a claim on a restorable item marks the row ⏳🔄').toBe(true);
        expect(buildTrashRowModel({ key: 'k', reason: 'remove', phone: '012', items: [half], codes: ['77130500000012'], count: 1, total: 7, deletedAt: held.deletedAt } as any, new Set()).singleHalf).toBe(true);
    });
});

describe('pickup protocol restore admission', () => {
    function closedRemovedAfterReset() {
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://cancel.firebaseio.com' }));
        const source = store[T].source;
        source.isClosed = true; source.closedAt = getServerNow();
        source.barcodes[0].isClosed = true; source.barcodes[0].closedAt = source.closedAt;
        put('zoew_daily_pickup_cod_dod/' + DAY, { packagesPickedUp: 0, pickupRevision: 2, pickupResetEpoch: 1 });
        dataState.deletedItems = [clone(source)];
    }
    it('stopped after restore claim, before finalization: closed trash cannot grant a new pickup after earlier Reset', async () => {
        closedRemovedAfterReset(); const before = money(), neighbor = at(H + '/neighbor'); let claimed = false;
        hook = (path, value) => { if (path === T + '/source' && value?.restoreClaim) { claimed = true; firebaseState.authGeneration++; } };
        await restore(); expect(claimed).toBe(true);
        expect(pickup.readPickupJournal()).toHaveLength(1);
        expect(pickup.readPickupJournal()[0].allowedAddKeys).toEqual([]);
        expect(pickup.readPickupJournal()[0].transitionKnown).not.toBe(true);
        await pickup.resumePickupIntents();
        expect(pickup.readPickupJournal(), 'A951 ៖ it never got as far as its final write ➜ it owes nothing ➜ nothing waits').toEqual([]);
        expect(at('zoew_daily_pickup_cod_dod/' + DAY)).toMatchObject({ packagesPickedUp: 0, pickupResetEpoch: 1 });
        expect(money()).toEqual(before); expect(at(H + '/neighbor')).toEqual(neighbor); expect(at(F)).toBeNull();
    });
    it('unavailable intent storage refuses restore before claim, money or history effects', async () => {
        closedRemovedAfterReset(); const before = clone(store);
        const failure = vi.spyOn(storageApi, 'safeStoreSet').mockReturnValue(false);
        try { await restore(); } finally { failure.mockRestore(); }
        expect(store).toEqual(before); expect(pickup.readPickupJournal()).toEqual([]);
    });
});

describe('final restore write retry respects observed terminal evidence', () => {
    it.each((['local', 'cookie', 'palm'] as const).flatMap(mode => (['signed', 'returned'] as const).map(kind => ({mode, kind}))))('$mode $kind observed after definite precommit failure cancels before retry', async ({mode, kind}) => {
        const before = money(), neighbor = at(`${H}/neighbor`); let failed = false;
        if (mode !== 'local') {
            store[T].source.trashMode = mode; dataState.deletedItems = [at(`${T}/source`)];
            localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' + (mode === 'palm' ? '&palm=1' : '') }));
            const read = cleanupServerRead(at);
            installRestoreFetch(async (url:any, options:any) => String(url).includes('/.netlify/functions/zto-order-detail')
                ? new Response(JSON.stringify({success:true,found:true,barcode:'77130500000012',cached:false,verifiedForRestore:true,restoreTransitionsVerified:true,ztoClosed:false})) : read(url,options));
        }
        const api:any = firebaseState.fb, plain = api.update;
        api.update = async (ref:any, patch:any) => {
            if (!failed && patch[`${T}/source`] === null) {
                failed = true;
                setTimeout(() => { if (kind === 'signed') signed(); else { upstreamTerminal = 'returned'; noteZtoReturnedEvidence('77130500000012', getServerNow()); } }, 50);
                throw Object.assign(new Error('Controlled final update refused before any commit'),{code:'DISCONNECT',txOutcome:'not-applied'});
            }
            return plain(ref,patch);
        };
        await restore();
        expect(failed).toBe(true);
        expect(money(),'terminal observed before retry must never credit money').toEqual(before);
        if (mode !== 'local' && kind === 'returned') {
            expect(at('zoew_restore_attestations/source')).toMatchObject({ sourceId: 'source', generation: 0,
                actorUid: 'u1', targetId: 'neighbor', status: 'deny', verdict: 'returned' });
            expect(at(`${T}/source`)?.restoreBlocked).not.toBe(true);
        } else expect(at(`${T}/source`)?.restoreBlocked).toBe(true);
        expect(at(`${T}/source`)?.restoreClaim).toBeUndefined();
        expect(at(`${H}/neighbor`)).toEqual(neighbor);
        expect(at(F)).toBeNull();
    });
});

describe('final restore retry proof controls', () => {
    it.each((['local', 'cookie', 'palm'] as const).flatMap(mode => (['not-applied', 'applied-lost-ack'] as const).map(outcome => ({ mode, outcome }))))('$mode $outcome retains one financial effect and exact recovery proof', async ({ mode, outcome }) => {
        let attempts = 0;
        if (mode !== 'local') {
            store[T].source.trashMode = mode; dataState.deletedItems = [at(`${T}/source`)];
            localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' + (mode === 'palm' ? '&palm=1' : '') }));
            const read = cleanupServerRead(at);
            installRestoreFetch(async (url: any, options: any) => String(url).includes('/.netlify/functions/zto-order-detail')
                ? new Response(JSON.stringify({ success: true, found: true, barcode: '77130500000012', cached: false, verifiedForRestore: true, restoreTransitionsVerified: true, ztoClosed: false })) : read(url, options));
        }
        const api: any = firebaseState.fb, plain = api.update;
        api.update = async (ref: any, patch: any) => {
            if (patch[`${T}/source`] === null && ++attempts === 1) {
                if (outcome === 'applied-lost-ack') await plain(ref, patch);
                throw Object.assign(new Error('Controlled final response loss'), { code: 'DISCONNECT', txOutcome: outcome === 'not-applied' ? 'not-applied' : 'unknown' });
            }
            return plain(ref, patch);
        };
        await restore();
        expect(attempts).toBe(outcome === 'not-applied' ? 2 : 1);
        expect(at(`${T}/source`)).toBeNull();
        expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D', '77130500000012']);
        expect(at(`${H}/neighbor`).count).toBe(2);
        expect(at(D + '/' + DAY)).toMatchObject({ codDollar: 100, dodDollar: 0, totalCount: 10 });
        expect(at(M + '/2026-10')).toMatchObject({ codDollar: 100, dodDollar: 0, totalCount: 10 });
        expect(at('zoew_trash_consumptions/source')).toMatchObject({ kind: 'restore', sourceId: 'source' });
        const settled = money(); await restore();
        expect(money()).toEqual(settled);
        expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D', '77130500000012']);
    });
});

describe('trusted restore authorization admission', () => {
    it.each(['palm', 'cookie'].flatMap(mode => ['authorize', 'refresh'].flatMap(action => ['signed', 'returned'].map(terminal => ({ mode, action, terminal })))))(
        '$mode $action ALLOW delivery preserves newer runtime $terminal and never credits a restore', async ({ mode, action, terminal }) => {
            store[T].source.trashMode = mode;
            dataState.deletedItems = [at(`${T}/source`)];
            localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true,
                url: window.location.origin + `/.netlify/functions/zto-order-detail?${mode === 'palm' ? 'palm=1&' : ''}barcode={barcode}` }));
            const before = money(), neighbor = at(`${H}/neighbor`), code = '77130500000012', read = cleanupServerRead(at);
            const fixture = installRestoreFetch(async (url, options) => String(url).includes('/.netlify/functions/zto-order-detail')
                ? Response.json({ success: true, found: true, barcode: code,
                    cached: false, verifiedForRestore: true, restoreTransitionsVerified: true, ztoClosed: false }) : read(url, options));
            const transport = globalThis.fetch, api: any = firebaseState.fb, transact = api.runTransaction;
            api.runTransaction = async (ref: any, update: any) => {
                if (ref.path === `${T}/source` && at(ref.path)?.restoreAttestationId) throw new Error('controlled frozen source refuses client terminal stamp');
                return transact(ref, update);
            };
            let injected = false;
            vi.stubGlobal('fetch', async (url: any, options: any) => {
                const response = await transport(url, options);
                if (!injected && String(url).includes('/zto-restore-proof') && JSON.parse(options.body).action === action) {
                    expect(at(`${T}/source`).restoreAttestationId).toBeTruthy();
                    injected = true;
                    if (terminal === 'signed') setZtoPickupVerdict(code, true, getServerNow());
                    else noteZtoReturnedEvidence(code, getServerNow());
                }
                return response;
            });
            await restore();
            expect(injected, `${mode}/${action}/${terminal} reaches the exact delivery window: ${toasts().join(' | ')}`).toBe(true);
            expect(money(), `${mode}/${action}/${terminal} must not credit money`).toEqual(before);
            expect(at('zoew_trash_consumptions/source')).toBeNull();
            expect(at(F)).toBeNull();
            expect(at(`${T}/source`).restoreAttestationId).toBeTruthy();
            expect(at(`${T}/source`).barcodes[0].ztoSignedAt).toBeUndefined();
            expect(at(`${T}/source`).barcodes[0].ztoReturnedAt).toBeUndefined();
            expect(storedRestoreClaims().source.token).toBe(fixture.requests[0].token);
            if (terminal === 'signed') expect(ztoPickupStatus.get(code)?.closed).toBe(true);
            else expect(ztoReturnedEvidence.get(code)?.kind).toBe('returned');
            expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(action === 'authorize' ? neighbor.barcodes.map((b: any) => b.code) : ['D', code]);
            await restore();
            expect(money(), 'a retry cannot discard the observed terminal fact and credit the held operation').toEqual(before);
            expect(at('zoew_trash_consumptions/source')).toBeNull();
            expect(storedRestoreClaims().source.token).toBe(fixture.requests[0].token);
            if (terminal === 'signed') expect(ztoPickupStatus.get(code)?.closed).toBe(true);
            else expect(ztoReturnedEvidence.get(code)?.kind).toBe('returned');
        });

    it.each(['palm', 'cookie'] as const)('%s unsigned grant still supersedes a delayed Sign from a prior lifecycle', async mode => {
        const code = '77130500000012'; store[T].source.trashMode = mode;
        dataState.deletedItems = [at(`${T}/source`)];
        localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true,
            url: window.location.origin + `/.netlify/functions/zto-order-detail?${mode === 'palm' ? 'palm=1&' : ''}barcode={barcode}` }));
        const read = cleanupServerRead(at);
        installRestoreFetch(async (url, options) => String(url).includes('/.netlify/functions/zto-order-detail')
            ? Response.json({ success: true, found: true, barcode: code,
                cached: false, verifiedForRestore: true, restoreTransitionsVerified: true, ztoClosed: false }) : read(url, options));
        const transport = globalThis.fetch;
        let injected = false;
        vi.stubGlobal('fetch', async (url: any, options: any) => {
            const response = await transport(url, options);
            if (!injected && String(url).includes('/zto-restore-proof')) {
                injected = true;
                setZtoPickupVerdict(code, true, store[T].source.barcodes[0].createdAt - 1000);
            }
            return response;
        });
        await restore();
        expect(injected, toasts().join(' | ')).toBe(true);
        expect(at(`${T}/source`)).toBeNull();
        expect(ztoPickupStatus.get(code)?.closed).toBe(false);
        expect(at(D + '/' + DAY)).toMatchObject({ codDollar: 100, dodDollar: 0, totalCount: 10 });
        expect(at('zoew_trash_consumptions/source')).toMatchObject({ kind: 'restore', sourceId: 'source' });
    });

    it.each(['missing', 'foreign-scope', 'zto-local-spoof', 'epoch-zero', 'epoch-overflow'])('%s policy cannot authorize a local-looking restore or credit money', async kind => {
        const before = money(), source = at(`${T}/source`), neighbor = at(`${H}/neighbor`);
        delete store.zoew_restore_policy;
        if (kind !== 'missing') store.zoew_restore_policy = { shop: {
            v: 1, mode: kind === 'zto-local-spoof' ? 'cookie' : 'local',
            scope: kind === 'foreign-scope' ? 'https://foreign.firebaseio.com' : 'https://cancel.firebaseio.com',
            branch: kind === 'zto-local-spoof' ? '881859' : '', epoch: kind === 'epoch-zero' ? 0 : kind === 'epoch-overflow' ? 9007199254740991 : 1
        } };
        await restore();
        expect(money(), 'unverified server policy must never credit a restore').toEqual(before);
        expect(at(`${T}/source`)).toEqual(source);
        expect(at(`${H}/neighbor`)).toEqual(neighbor);
        expect(at('zoew_trash_consumptions/source')).toBeNull();
        expect(at(F)).toBeNull();
    });

    it('trusted local policy with no branch preserves Sheet restore without Netlify or ZTO credentials', async () => {
        localStorage.removeItem('zoew_lookup_api_config');
        const fetch = vi.fn(cleanupServerRead(at)); vi.stubGlobal('fetch', fetch);
        await restore();
        expect(at(`${T}/source`)).toBeNull();
        expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D', '77130500000012']);
        expect(at(D + '/' + DAY)).toMatchObject({ codDollar: 100, dodDollar: 0, totalCount: 10 });
        expect(fetch.mock.calls.some(([url]) => String(url).includes('/.netlify/functions/'))).toBe(false);
    });

    function authority(refresh: 'allow' | 'signed' | 'returned' | 'unknown' | 'response-only' = 'allow') {
        const code = '77130500000012', requests: any[] = [], frozenTransactions: string[] = [];
        store[T].source.trashMode = 'cookie'; store[T].source.barcode = code; store[T].source.barcodes[0].code = code;
        dataState.deletedItems = [at(`${T}/source`)];
        store.zoew_restore_policy.shop = { v: 1, mode: 'cookie', scope: 'https://cancel.firebaseio.com', branch: '881859', epoch: 1 };
        localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true,
            url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' }));
        const api: any = firebaseState.fb, transaction = api.runTransaction, read = cleanupServerRead(at);
        api.runTransaction = async (ref: any, update: any) => {
            if (ref.path === `${T}/source` && at(ref.path)?.restoreAttestationId) {
                frozenTransactions.push(ref.path); throw new Error('controlled server policy: attested source is frozen');
            }
            return transaction(ref, update);
        };
        vi.stubGlobal('fetch', vi.fn(async (url: any, options: any) => {
            if (!String(url).includes('/.netlify/functions/zto-restore-proof')) return read(url, options);
            const input = JSON.parse(options.body); requests.push(input);
            expect(input).toMatchObject({ v: 1, sourceId: 'source', expectedGeneration: 0 });
            const source = store[T].source;
            if (input.action === 'release') {
                delete source.restoreAttestationId; delete source.restoreClaim;
                return new Response(JSON.stringify({ v: 1, success: true, kind: 'released', source: clone(source) }));
            }
            const id = 'server_attestation_1';
            if (refresh !== 'response-only') {
                source.restoreAttestationId = id;
                source.restoreClaim = { token: input.token, targetId: input.targetId, claimedAt: getServerNow() };
            }
            if (input.action === 'refresh' && refresh === 'unknown') {
                return new Response(JSON.stringify({ v: 1, success: false, code: 'ZTO_RESTORE_UNCONFIRMED' }), { status: 503 });
            }
            if (input.action === 'refresh' && (refresh === 'signed' || refresh === 'returned')) {
                if (refresh === 'signed') { source.restoreBlocked = true; source.barcodes[0].ztoSignedAt = getServerNow(); }
                return new Response(JSON.stringify({ v: 1, success: true, kind: 'deny', code: refresh === 'signed' ? 'ZTO_RESTORE_TERMINAL_SIGNED' : 'ZTO_RESTORE_TERMINAL_RETURNED',
                    attestationId: id, source: clone(source) }));
            }
            return new Response(JSON.stringify({ v: 1, success: true, kind: 'allow', attestationId: id,
                expiresAt: getServerNow() + 120000, source: clone(source) }));
        }));
        return { code, requests, frozenTransactions };
    }

    it('server-owned claim skips frozen client source writes and refreshes before one restore credit', async () => {
        const auth = authority(); await restore();
        expect(auth.requests.map(r => r.action)).toEqual(['authorize', 'refresh']);
        expect(new Set(auth.requests.map(r => r.token)).size).toBe(1);
        expect(auth.frozenTransactions).toEqual([]);
        expect(at(`${T}/source`)).toBeNull();
        expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D', auth.code]);
        expect(at(`${H}/neighbor`).restoreAttestationId).toBeUndefined();
        expect(at(D + '/' + DAY)).toMatchObject({ codDollar: 100, dodDollar: 0, totalCount: 10 });
        expect(at(M + '/2026-10')).toMatchObject({ codDollar: 100, dodDollar: 0, totalCount: 10 });
        expect(at('zoew_trash_consumptions/source')).toMatchObject({ kind: 'restore', token: auth.requests[0].token, targetId: 'neighbor' });
    });

    it('response-only proof cannot substitute a missing actual server claim', async () => {
        const before = money(), auth = authority('response-only'); await restore();
        expect(auth.requests.map(r => r.action)).toEqual(['authorize']);
        expect(money()).toEqual(before);
        expect(at(`${T}/source`).restoreAttestationId).toBeUndefined();
        expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D']);
        expect(at('zoew_trash_consumptions/source')).toBeNull();
    });

    it('unknown refresh holds the original prepared row and claim without credit or journal deletion', async () => {
        const before = money(), auth = authority('unknown'); await restore();
        expect(auth.requests.map(r => r.action)).toEqual(['authorize', 'refresh']);
        expect(money()).toEqual(before);
        expect(at(`${T}/source`).restoreAttestationId).toBe('server_attestation_1');
        expect(at(`${H}/neighbor`).restoreClaimToken).toBe(auth.requests[0].token);
        expect(storedRestoreClaims().source.token).toBe(auth.requests[0].token);
        expect(at('zoew_trash_consumptions/source')).toBeNull();
        expect(at(F)).toBeNull();
    });

    it.each(['signed', 'returned'] as const)('server %s at refresh cancels only inserted codes then releases the source through the server', async terminal => {
        const before = money(), neighbor = at(`${H}/neighbor`), auth = authority(terminal); await restore();
        expect(auth.requests.map(r => r.action)).toEqual(['authorize', 'refresh', 'refresh', 'release']);
        expect(auth.frozenTransactions).toEqual([]);
        expect(money()).toEqual(before);
        expect(at(`${H}/neighbor`)).toEqual(neighbor);
        expect(at(`${T}/source`).restoreBlocked === true).toBe(terminal === 'signed');
        if (terminal === 'returned') expect(at(`${T}/source`).barcodes[0].ztoReturnedAt).toBeUndefined();
        expect(at(`${T}/source`).restoreClaim).toBeUndefined();
        expect(at(`${T}/source`).restoreAttestationId).toBeUndefined();
        expect(at('zoew_trash_consumptions/source')).toBeNull();
        expect(at(F)).toBeNull();
    });

    it('committed final response loss resolves original DB witnesses before asking for another proof', async () => {
        const auth = authority(), api: any = firebaseState.fb, update = api.update;
        let finalWrites = 0;
        api.update = async (ref: any, patch: any) => {
            const result = await update(ref, patch);
            if (patch[`${T}/source`] === null && ++finalWrites === 1) throw Object.assign(new Error('controlled lost final ACK'), { code: 'DISCONNECT', txOutcome: 'unknown' });
            return result;
        };
        await restore();
        expect(finalWrites).toBe(1);
        expect(auth.requests.map(r => r.action)).toEqual(['authorize', 'refresh']);
        expect(at(`${T}/source`)).toBeNull();
        expect(at(D + '/' + DAY)).toMatchObject({ codDollar: 100, dodDollar: 0, totalCount: 10 });
        expect(at(M + '/2026-10')).toMatchObject({ codDollar: 100, dodDollar: 0, totalCount: 10 });
        expect(at('zoew_trash_consumptions/source')).toMatchObject({ token: auth.requests[0].token, targetId: 'neighbor' });
        expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D', auth.code]);
    });

    it.each(['expired', 'different-attestation', 'unknown-denial'])('%s wire authorization cannot prepare or credit history', async fault => {
        const before = money(), auth = authority(), transport = globalThis.fetch;
        vi.stubGlobal('fetch', vi.fn(async (url: any, options: any) => {
            const response = await transport(url, options);
            if (!String(url).includes('/.netlify/functions/zto-restore-proof')) return response;
            const body = await response.json();
            if (fault === 'expired') body.expiresAt = getServerNow() - 1;
            if (fault === 'different-attestation') body.attestationId = 'foreign_attestation';
            if (fault === 'unknown-denial') { body.kind = 'deny'; body.code = 'ZTO_RESTORE_UNCONFIRMED'; }
            return Response.json(body);
        }));
        await restore();
        expect(auth.requests.map(r => r.action)).toEqual(['authorize']);
        expect(money()).toEqual(before);
        expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D']);
        expect(at(`${T}/source`).restoreClaim.token).toBe(auth.requests[0].token);
        expect(at('zoew_trash_consumptions/source')).toBeNull();
        expect(at(F)).toBeNull();
    });

    it('logout after the server claim cannot admit a late authorization response', async () => {
        const before = money(), auth = authority(), transport = globalThis.fetch;
        vi.stubGlobal('fetch', vi.fn(async (url: any, options: any) => {
            const response = await transport(url, options);
            if (String(url).includes('/.netlify/functions/zto-restore-proof')) firebaseState.authGeneration++;
            return response;
        }));
        await restore();
        expect(auth.requests.map(r => r.action)).toEqual(['authorize']);
        expect(money()).toEqual(before);
        expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D']);
        expect(at(`${T}/source`).restoreAttestationId).toBe('server_attestation_1');
        expect(at('zoew_trash_consumptions/source')).toBeNull();
        expect(at(F)).toBeNull();
    });

    it('a competing merge target change rebinds through the server before one restore credit', async () => {
        const auth = authority(), transport = globalThis.fetch;
        vi.stubGlobal('fetch', vi.fn(async (url: any, options: any) => {
            const response = await transport(url, options);
            if (String(url).includes('/.netlify/functions/zto-restore-proof') && JSON.parse(options.body).action === 'authorize') {
                store[H].neighbor.phone = '0990000000';
            }
            return response;
        }));
        await restore();
        expect(auth.requests.map(r => r.action)).toEqual(['authorize', 'rebind', 'refresh']);
        expect(new Set(auth.requests.map(r => r.token)).size).toBe(1);
        expect(auth.frozenTransactions).toEqual([]);
        const targetId = auth.requests[1].targetId;
        expect(targetId).not.toBe('neighbor');
        expect(at(`${H}/neighbor`)).toMatchObject({ phone: '0990000000', count: 1, cod: 3 });
        expect(at(`${H}/${targetId}`).barcodes.map((b: any) => b.code)).toEqual([auth.code]);
        expect(at(`${H}/${targetId}`).restoreAttestationId).toBeUndefined();
        expect(at('zoew_trash_consumptions/source')).toMatchObject({ targetId, token: auth.requests[0].token });
        expect(at(D + '/' + DAY)).toMatchObject({ codDollar: 100, dodDollar: 0, totalCount: 10 });
    });
});

// A881 ៖ App ត្រូវបិទ (OS បិទវា ឬទូរស័ព្ទអស់ថ្ម) ពេលកំពុងស្តារ ➜ កញ្ចប់លេចក្នុងបញ្ជីរួច ប៉ុន្តែប្រភពនៅក្នុងធុងសំរាមជាមួយ `restoreClaim`
//    (ប្រាក់ដែលបានដក មិនទាន់បូកវិញ)។ មុនកែ ៖ បើក App វិញ ➜ ស្ងាត់ · ដក ឬលុប ➜ «រង់ចាំឲ្យចប់» ទាំងដែលគ្មាននរណាបញ្ចប់វា។
describe('ការស្តារដែល App ត្រូវបិទពាក់កណ្តាល', () => {
    const CODE = '77130500000012';
    function halfRestored() {
        const token = prepared();
        delete store[T].source.restoreBlocked;
        saveRestoreClaim('source', { token, targetId: 'neighbor' });
        activeRestoreClaims.clear();
        dataState.deletedItems = [clone({ ...store[T].source, id: 'source' })]; dataState.scanHistory = [clone(store[H].neighbor)];
        uiState.toasts = [];
        return token;
    }
    async function sync() { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); try { debouncedRenderAfterHistorySync(); await vi.advanceTimersByTimeAsync(130); } finally { vi.useRealTimers(); } }
    const told = () => toasts().filter(text => text.includes('មិនទាន់ចប់'));

    it('⛔ បើក App វិញ ➜ ប្រាប់ម្តងថាការស្តារណាមិនទាន់ចប់ និងវិធីបញ្ចប់ · ចុច 🔄 ➜ បូកប្រាក់វិញតែម្តង ➜ លែងប្រាប់', async () => {
        halfRestored();
        await sync();
        expect(told()).toHaveLength(1);
        expect(told()[0]).toContain(CODE);
        expect(told()[0]).toContain('⏳🔄');
        expect(told()[0]).toContain('🗑️');
        await sync(); await sync();
        expect(told(), 'មិនប្រាប់ម្តងទៀតរាល់ Sync').toHaveLength(1);
        firebaseState.authGeneration++;
        acceptFixtureSession();
        await sync(); await sync();
        expect(told(), 'អ្នកប្រើចូលគណនីថ្មីលើឧបករណ៍ដដែល ➜ ប្រាប់ម្តងទៀត').toHaveLength(2);
        await restore();
        expect(at(`${T}/source`)).toBeNull();
        expect(at(`${D}/${DAY}`)).toMatchObject({ codDollar: 100, totalCount: 10 });
        expect(at(`${H}/neighbor`).barcodes.map((b: any) => b.code)).toEqual(['D', CODE]);
        dataState.deletedItems = [];
        uiState.toasts = []; await sync();
        expect(told()).toEqual([]);
    });

    it('⛔ មានការស្តារពាក់កណ្តាលថ្មីមួយទៀត ➜ ប្រាប់ម្តងទៀតជាមួយចំនួនថ្មី · បញ្ជីគ្រាន់តែប្តូរលំដាប់ ➜ ស្ងាត់', async () => {
        halfRestored();
        await sync();
        expect(told()).toHaveLength(1);
        const first: any = dataState.deletedItems[0];
        const half = (id: string) => {
            saveRestoreClaim(id, { token: id + '_token', targetId: 'neighbor' });
            return { ...clone(first), id, restoreClaim: { ...first.restoreClaim, token: id + '_token' } };
        };
        const second = half('source2');
        dataState.deletedItems = [second, first];
        await sync();
        expect(told()).toHaveLength(2);
        expect(told()[1]).toContain('ការស្តារ 2 មិនទាន់ចប់');
        expect(told()[1], '២ កញ្ចប់ ➜ បង្ហាញគ្រប់លេខ').not.toContain('…');
        dataState.deletedItems = [first, second];
        await sync();
        expect(told(), 'លំដាប់ប្តូរ មិនមែនជារឿងថ្មី').toHaveLength(2);
        dataState.deletedItems = [first, half('source3')];
        await sync();
        expect(told(), 'មួយចប់ មួយថ្មីមកជំនួស ➜ ចំនួនដដែល តែជារឿងថ្មី').toHaveLength(3);
        dataState.deletedItems = ['a', 'b', 'c', 'd'].map(half);
        await sync();
        expect(told().at(-1), 'លើសពី ៣ លេខ').toContain([CODE, CODE, CODE].join(', ') + ' …');
    });

    it('ស្ងាត់ពេលមិនមែនជារឿងរបស់ឧបករណ៍នេះ ៖ ឧបករណ៍ផ្សេងកំពុងស្តារ · ហាងផ្សេង · កំពុងស្តារនៅទីនេះ · ប្រភពជាប់សោ', async () => {
        halfRestored(); localStorage.removeItem('zoew_restore_intents_v1'); await sync(); expect(told(), 'ឧបករណ៍ផ្សេង').toEqual([]);
        halfRestored(); dataState.deletedItems[0].restoreClaim.token = 'taken_over'; await sync(); expect(told(), 'ឧបករណ៍ផ្សេងបន្តជំនួស').toEqual([]);
        halfRestored(); localStorage.setItem('zoew_restore_intents_v1', localStorage.getItem('zoew_restore_intents_v1')!.replace('cancel.firebaseio', 'other.firebaseio')); await sync(); expect(told(), 'ហាងផ្សេង').toEqual([]);
        halfRestored(); restoreInFlight.add('source'); await sync(); restoreInFlight.clear(); expect(told(), 'កំពុងរត់').toEqual([]);
        halfRestored(); activeRestoreClaims.set('source', { token: 'old_token', targetId: 'neighbor' }); await sync(); activeRestoreClaims.clear(); expect(told(), 'បានប្រាប់លទ្ធផលរួចក្នុង session នេះ').toEqual([]);
        halfRestored(); dataState.deletedItems[0].restoreBlocked = true; await sync(); expect(told(), 'ប្រភពជាប់សោ 🔒 មិនមែន ⏳🔄').toEqual([]);
        halfRestored(); dbListenerPendingPaths.add('deleted'); await sync(); dbListenerPendingPaths.clear(); expect(told(), 'បញ្ជីធុងសំរាមមិនទាន់មកដល់').toEqual([]);
        halfRestored(); await sync(); expect(told()).toHaveLength(1);
    });

    it.each([
        ['អ៊ីនធឺណិតដាច់', new Error('Database operation stalled'), 'មិនទាន់បានចម្លើយថាស្តារចប់ឬនៅ', 'បរាជ័យ'],
        ['Server បដិសេធច្បាស់', Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' }), 'ស្តារទិន្នន័យបរាជ័យ', 'មិនទាន់បានចម្លើយ'],
        ['សំណើមិនបានផ្ញើ', Object.assign(new Error('write_journal_unavailable'), { txOutcome: 'not-applied' }), 'ស្តារទិន្នន័យបរាជ័យ', 'មិនទាន់បានចម្លើយ']
    ])('⛔ ការសរសេរចុងក្រោយ ៖ %s ហើយអានធុងសំរាមមិនបាន ➜ សារប្រាប់តាមអ្វីដែលដឹង', async (_name, failure, says, never) => {
        halfRestored();
        const api: any = firebaseState.fb, read = api.get;
        let sent = false;
        api.update = async () => { sent = true; throw failure; };
        api.get = async (r: any) => { if (sent) throw new Error('Client is offline.'); return read(r); };
        await restore();
        expect(sent).toBe(true);
        expect(toasts().join('\n')).toContain(says);
        expect(toasts().join('\n')).not.toContain(never);
        expect(at(`${T}/source`)?.restoreClaim, 'claim នៅ ➜ ចុច ⏳🔄 បន្តបាន').toBeTruthy();
        expect(at(`${D}/${DAY}`)).toMatchObject({ codDollar: 93, totalCount: 9 });
    });

    it.each([
        ['អានធុងសំរាមមិនបាន ➜ ការព្យាយាមទី 1 អាចចប់រួច', true, 'មិនទាន់បានចម្លើយថាស្តារចប់ឬនៅ', 'បរាជ័យ'],
        ['ធុងសំរាមនៅមាន claim ➜ បដិសេធច្បាស់', false, 'ស្តារទិន្នន័យបរាជ័យ', 'មិនទាន់បានចម្លើយ']
    ])('⛔ ការព្យាយាមទី 1 គ្មានចម្លើយ ហើយទី 2 ត្រូវបដិសេធ ៖ %s', async (_name, blind, says, never) => {
        halfRestored();
        const api: any = firebaseState.fb, read = api.get;
        let sent = 0;
        api.update = async () => { sent++; throw sent === 1 ? new Error('Database operation stalled') : Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' }); };
        api.get = async (r: any) => { if (blind && sent > 1) throw new Error('Client is offline.'); return read(r); };
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try { const done = restore(); await vi.advanceTimersByTimeAsync(5000); await done; } finally { vi.useRealTimers(); }
        expect(sent).toBe(blind ? 2 : 3);
        expect(toasts().join('\n')).toContain(says);
        expect(toasts().join('\n')).not.toContain(never);
    });

    it.each([
        ['ចម្លើយមកដល់ពេល App កំពុងផ្ទៀង ➜ ស្តារចប់ហើយ មិនរំលឹក', false, 0],
        ['ចម្លើយនៃការស្តារលើកមុន មកដល់ពេលការស្តារលើកថ្មីដាច់ ➜ រំលឹកលើកថ្មី', true, 1]
    ])('⛔ ការសរសេរចុងក្រោយឆ្លើយយឺត ៖ %s', async (_name, renewed, reminders) => {
        halfRestored();
        const api: any = firebaseState.fb, read = api.get;
        let land: null | (() => void) = null;
        api.update = () => new Promise<void>((resolve) => { land = resolve; });
        api.get = async (r: any) => { if (!land) return read(r); if (!renewed) land(); throw new Error('Client is offline.'); };
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try { const done = restore(); await vi.advanceTimersByTimeAsync(20000); await done; } finally { vi.useRealTimers(); }
        expect(toasts().join('\n')).toContain('មិនទាន់បានចម្លើយថាស្តារចប់ឬនៅ');
        if (renewed) {
            const claim = { token: 'new_token', targetId: 'neighbor' };
            saveRestoreClaim('source', claim);
            activeRestoreClaims.set('source', { ...claim, interrupted: true });
            Object.assign(dataState.deletedItems[0].restoreClaim, claim);
            land!();
        }
        await sync();
        expect(told()).toHaveLength(reminders);
    });

    it('⛔ ការសរសេរចុងក្រោយគ្មានចម្លើយ 3 ដង ហើយ claim នៅ ➜ មិនប្រាប់ថាបរាជ័យ · រំលឹកតែពេលគ្មានការសរសេររង់ចាំ · ចុចម្តងទៀតចប់ ប្រាក់បូកតែម្តង', async () => {
        halfRestored();
        const api: any = firebaseState.fb, write = api.update;
        let sent = 0, pending = 1;
        api.update = async () => { sent++; throw new Error('Database operation stalled'); };
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try { const done = restore(); await vi.advanceTimersByTimeAsync(5000); await done; } finally { vi.useRealTimers(); }
        expect(sent).toBe(3);
        expect(toasts().join('\n')).toContain('មិនទាន់បានចម្លើយថាស្តារចប់ឬនៅ');
        expect(toasts().join('\n')).not.toContain('បរាជ័យ');
        (firebaseState.db as any).recoveryState = () => ({ blocked: 0, recovering: false, pending, pendingSince: 1 });
        try {
            await sync();
            expect(told(), 'ការសរសេរចុងក្រោយនៅរង់ចាំ ➜ អាចចប់ខ្លួនឯង').toEqual([]);
            pending = 0;
            await sync(); await sync();
            expect(told(), 'គ្មានអ្វីរង់ចាំ ហើយនៅពាក់កណ្តាល ➜ រំលឹកម្តង').toHaveLength(1);
        } finally { delete (firebaseState.db as any).recoveryState; }
        api.update = write;
        await restore();
        expect(at(`${T}/source`)).toBeNull();
        expect(at(`${D}/${DAY}`)).toMatchObject({ codDollar: 100, totalCount: 10 });
    });

    it.each([
        ['ដក', () => removeSingleBarcode('neighbor', CODE)],
        ['លុប', () => deleteSingleItem('neighbor', { confirmed: true })],
        ['កែតម្លៃ', () => openEditBarcodePriceModal('neighbor', CODE)]
    ])('⛔ %s លើជួរដែលស្តារមិនទាន់ចប់ ➜ មិនប៉ះទិន្នន័យ ហើយប្រាប់ថាត្រូវបញ្ចប់ការស្តារ (⏳🔄 ក្នុង 🗑️)', async (_name, act) => {
        localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/AKfycbTEST/exec?code={barcode}' }));
        halfRestored();
        for (const row of [store[H].neighbor, dataState.scanHistory[0]]) row.barcodes.forEach((b: any) => { b.src = 'sheet'; });
        const before = clone(store);
        await act();
        expect(toasts().join(' | ')).toContain('⏳🔄 ក្នុង 🗑️');
        expect(at(`${H}/neighbor`)).toEqual(before[H].neighbor);
        expect(at(`${T}/source`)).toEqual(before[T].source);
        expect(money()).toEqual({ daily: before[D], monthly: before[M] });
        expect(modalIsOpen('editBarcodePriceModal')).toBe(false);
    });
});
