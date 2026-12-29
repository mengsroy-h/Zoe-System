import { vi } from 'vitest';
import { dataState, firebaseState, ztoState } from '../../../../../ZoeW/src/core/state';
import { liveShopScope } from '../../../../../ZoeW/src/core/shop-scope';
import { acceptServerClockOffset } from '../../../../../ZoeW/src/core/clock';
import { refTo } from '../../../../../ZoeW/src/app/refs';
import { commitCollectedMarks, runAutomaticCollectedCleanup } from '../../../../../ZoeW/src/domain/collected';
import { commitDailyRevenueDelta, commitLedgerEventStep } from '../../../../../ZoeW/src/domain/ledger';
import { boundedRegistryPurgeIntent, registryPurgeBindingHash } from '../../../../../ZoeW/src/domain/registry-purge-proof';
import { trashConsumptionOf } from '../../../../../ZoeW/src/domain/trash-generation';
import * as unprovenWrite from '../../../../../ZoeW/src/domain/unproven-write';
import { finalizeClaimedHistoryClear } from '../../../../../ZoeW/src/features/clear-history';
import { saveExchangeRate } from '../../../../../ZoeW/src/features/exchange-rate';
import { finalizeClaimedRestore } from '../../../../../ZoeW/src/features/restore';
import { runEvidenceRetentionSweep, evidenceSweep } from '../../../../../ZoeW/src/services/evidence-retention';
import { saveSingleDeletedItemToFirebase, saveSingleHistoryItemToFirebase } from '../../../../../ZoeW/src/services/history-write';
import { commitManualAdjustment } from '../../../../../ZoeW/src/services/manual-adjust';
import { createNativeWriteRecovery, nativeWriteRecoveryState } from '../../../../../ZoeW/src/services/native-write-recovery';
import { commitPriceOperation } from '../../../../../ZoeW/src/services/price-operation';
import { PRICE_PROTOCOL_V2_TAG, priceOperationFromRow } from '../../../../../ZoeW/src/services/row-operation-lock';
import { purgeTrashWithRegistry } from '../../../../../ZoeW/src/services/registry-purge';
import { cancelScanOperation, claimScanOperation, finalizeScanOperation } from '../../../../../ZoeW/src/services/scan-operation';
import { sweepScanRowClaims } from '../../../../../ZoeW/src/services/scan-row-claim';
import { captureTrashGenerationOwner } from '../../../../../ZoeW/src/services/trash-generation';
import { SbIncrement, createSupabaseDatabase } from '../../../../../ZoeW/src/services/supabase-rtdb';
import { createLocalWriteJournal } from '../../../../../ZoeW/src/services/write-journal';
import { markZtoShopSweep } from '../../../../../ZoeW/src/services/zto-shop-sweep';
import { acceptFixtureSession } from './accepted-session';
import { BIRTH, CLAIMS, CODE, D, DAY, H, M, MONTH, OPS, R, T, closeBench, createBench } from './scan-operation-bench';

/** ការសរសេរពិតមួយរបស់កម្មវិធី ដែលមុខងារពិតបានផ្ញើទៅ SDK */
export type RealWrite = { method: 'update' | 'set' | 'runTransaction'; path: string; value: any; prior?: any };
export const UID = 'bench-owner', HOST = 'https://unproven-write.firebaseio.com', TOPIC = 'zoe:shop', SCOPE = 'project|' + UID;
export const unprovenWriteOwner: (ops: any, intent?: any) => string = (unprovenWrite as any).unprovenWriteOwner;
const copy = <V,>(value: V): V => value === undefined ? value : JSON.parse(JSON.stringify(value));

const barcode = (code: string, extra: any = {}) => ({ code, cod: 5, dod: 1, createdAt: BIRTH - 9000, isClosed: false, isDeducted: false, isFromDeletion: false, ...extra });
const parcel = (id: string, extra: any = {}) => ({ id, phone: '012345678', locker: 'A', scanDate: DAY, time: '10:00:00 (' + DAY + ')', createdAt: BIRTH - 9000, count: 1, cod: 5, dod: 1, price: 6,
    barcode: 'C1', isClosed: false, isCalled: false, barcodes: [barcode('C1')], ...extra });
const binRow = (id: string, extra: any = {}) => parcel(id, { deletedAt: BIRTH - 5000, trashGeneration: 1, trashReason: 'delete', isFromDeletion: true, ...extra });

/**
 * រត់មុខងារសរសេរពិតម្ដងមួយលើ SDK ក្នុងអង្គចងចាំ ហើយប្រមូលអ្វីដែលវាផ្ញើពិត ➜ បើទម្រង់របស់អ្នកសរសេរណាប្ដូរ តេស្តឃើញភ្លាម
 * (គ្មានទម្រង់ចម្លងដោយដៃ)។
 */
export async function realWrites(): Promise<Record<string, RealWrite>> {
    const out: Record<string, RealWrite> = {};
    let calls: RealWrite[] = [];
    const bench = createBench({ set: async (ref: any, value: any) => { calls.push({ method: 'set', path: ref.path, value }); await bench.memory.sdk.set(ref, value); } });
    bench.hooks.update = (path, value) => { calls.push({ method: 'update', path, value: copy(value) }); };
    bench.hooks.tx = (path, updater) => { calls.push({ method: 'runTransaction', path, value: updater, prior: bench.memory.get(path) }); };
    const { memory } = bench;
    const state: any = firebaseState;
    Object.assign(state, { dbRefDeleted: { path: T }, dbRefExchangeRate: { path: 'zoew_settings/exchange_rate' }, dbRefZtoSignedSweep: { path: 'zoew_settings/zto_signed_sweep' },
        isDatabaseInitialized: true, dbListenersFailed: false });
    acceptServerClockOffset(0, null, false);
    const take = async (name: string, action: () => unknown, pick: (call: RealWrite) => boolean = () => true) => {
        calls = [];
        await action();
        await bench.flush(4);
        const found = calls.filter(pick);
        if (found.length !== 1) throw new Error(name + ' ៖ រំពឹងការសរសេរ ១ តែឃើញ ' + found.length + ' ' + JSON.stringify(calls.map(call => [call.method, call.path])));
        out[name] = found[0];
    };
    const updates = (call: RealWrite) => call.method === 'update';
    try {
        await take('collected', () => commitCollectedMarks([{ key: 'C1', day: DAY, value: { c: 5, d: 1 } }, { key: 'C2', day: DAY, value: null }]));
        dataState.dailyCollectedData = { '2026-12-01': { C9: { c: 1, d: 0 } }, [DAY]: { C1: { c: 5, d: 1 } } } as any;
        await take('collectedDays', () => runAutomaticCollectedCleanup());

        const input = document.createElement('input');
        input.value = '4200';
        refTo('exchangeRateInput')(input);
        await take('rate', () => saveExchangeRate());
        refTo('exchangeRateInput')(null);

        ztoState.ztoShopSweep = { ...ztoState.ztoShopSweep, state: 'ok', activeAt: 0, completeAt: 0 } as any;
        ztoState.ztoShopSweepWrote = { activeAt: 0, completeAt: 0 } as any;
        await take('sweep', () => markZtoShopSweep(BIRTH));

        await take('historyRow', () => saveSingleHistoryItemToFirebase(parcel('row_h')));
        await take('binRow', () => saveSingleDeletedItemToFirebase(binRow('row_b')));

        const handle = bench.start();
        await take('scanAdmit', () => claimScanOperation(handle, CODE), updates);
        await take('scanCancel', () => cancelScanOperation(handle), updates);
        const second = bench.start({ code: 'BENCH0002' });
        const { wanted } = await bench.staged(second);
        await take('scanFinal', () => finalizeScanOperation(second, wanted), updates);

        const marker = { token: 'price_' + PRICE_PROTOCOL_V2_TAG + '0011223344556677', actorUid: UID, code: 'C1', slot: '0', birth: BIRTH - 9000, rowBirth: BIRTH - 9000, scanDate: DAY,
            priorCod: 5, priorDod: 1, wantCod: 20, wantDod: 2, phase: 'admitted' };
        memory.put(D + '/' + DAY, { codDollar: 100, dodDollar: 40, totalCount: 9 });
        memory.put(M + '/' + MONTH, { codDollar: 100, dodDollar: 40, totalCount: 9 });
        const { id: _id, ...stored } = parcel('row_p', { pricePending: marker });
        memory.put(H + '/row_p', stored);
        const price = priceOperationFromRow('row_p', memory.get(H + '/row_p'));
        await take('price', () => commitPriceOperation(price!, () => true), updates);

        await take('clear', () => finalizeClaimedHistoryClear('row_c', 'clear-token', binRow('row_c')), updates);

        const receipt = (id: string) => trashConsumptionOf(binRow(id), 'restore', captureTrashGenerationOwner() as any, 'restore-token', id + '_t');
        const deducted = (path: string) => ({ path: path + '/ded/row_r', value: { at: BIRTH - 5000, cod: 5, dod: 1, count: 1, back: true } });
        await take('restore', () => finalizeClaimedRestore('row_r', 'restore-token', 'row_r_t', ['daily', 'monthly'].map(bucket => ({ scanDate: DAY, bucket, cod: 5, dod: 1, count: 1 })),
            [deducted(D + '/' + DAY), deducted(M + '/' + MONTH)] as any, { isCalled: true, callMark: 'called', callMarkTime: '10:00' } as any, false, receipt('row_r')), updates);
        await take('restoreDrop', () => finalizeClaimedRestore('row_e', 'restore-token', 'row_e_t', [], null, null, true, receipt('row_e')), updates);

        const amounts = { cod: 5, dod: 1, count: 1 }, at = BIRTH - 5000;
        await take('cleanupMonth', () => commitLedgerEventStep('monthly', DAY, 'row_l', at, 'deduct', amounts, null));
        await take('cleanupDay', () => commitLedgerEventStep('daily', DAY, 'row_l', at, 'deduct', amounts, null));
        await take('cleanupDayUndo', () => commitLedgerEventStep('daily', DAY, 'row_l', at, 'undo', null, []));
        await take('cleanupMonthUndo', () => commitLedgerEventStep('monthly', DAY, 'row_l', at, 'undo', amounts, null));
        await take('statsAdjust', () => commitDailyRevenueDelta(DAY, 3, 0, 1, null));
        await take('statsBoth', () => commitManualAdjustment(DAY, 3, 0, 1, true));

        const source: any = binRow('row_g', { barcodes: [barcode('G1'), barcode('G2')], count: 2, cod: 10, dod: 2 });
        const { id: _g, ...bin } = source;
        memory.put(T + '/row_g', bin);
        memory.put(R + '/G1', true); memory.put(R + '/G2', true);
        await take('purge', () => purgeTrashWithRegistry(source), updates);

        const many = Array.from({ length: 180 }, (_, index) => 'L' + index);
        const { id: _large, ...largeBin } = binRow('row_large', { barcodes: many.map(code => barcode(code)), count: many.length }) as any;
        memory.put(T + '/row_large', largeBin);
        for (const code of many) memory.put(R + '/' + code, true);
        await take('purgeLarge', () => purgeTrashWithRegistry({ id: 'row_large', ...largeBin }), updates);

        const old = 'scan_' + 'e'.repeat(32), claim = '2026-12-01_o_012345678', rest = { ...bench.sdk, ref: (at: any, path = '') => ({ db: at, path, key: path.split('/').pop(), toString: () => state.firebaseConfig.databaseURL + '/' + path }) };
        memory.put(OPS, { [old]: { v: 2, id: old, phase: 'committed', birth: BIRTH - 70 * 86400000, registryKey: 'E1' } });
        memory.put(CLAIMS, { [claim]: 'row_x' });
        vi.stubGlobal('fetch', async (url: any) => Response.json(memory.get(decodeURIComponent(new URL(String(url)).pathname).replace(/\.json$/, ''))));
        state.fb = rest;
        state.auth.currentUser.getIdToken = async () => 'fixture';
        Object.assign(evidenceSweep, { at: 0, running: false, owner: null, cursors: {} });
        await take('evidence', () => runEvidenceRetentionSweep(), updates);
        await take('rowClaims', () => sweepScanRowClaims(rest as any, state.db, () => true, DAY), updates);
        if (!liveShopScope()) throw new Error('scope');
    } finally { closeBench(); }
    return out;
}

export type Life = { db: any; rows: () => any[]; state: () => { blocked: number }; sent: any[]; notes: any[]; attempt: (write: RealWrite) => Promise<string>; settle: () => Promise<void>; again: () => Promise<void>; close: () => void };
const verdictOf = (work: Promise<unknown>) => work.then(() => 'sent', (error: any) => String(error?.txOutcome || '') + ':' + String(error?.code || error?.message).toLowerCase());
const turns = async (count = 400) => { for (let i = 0; i < count; i++) await Promise.resolve(); };
/** រង់ចាំលក្ខខណ្ឌខ្លួនឯង មិនមែនរាប់វេន ៖ hash ពិត (crypto.subtle) យូរតាមល្បឿនម៉ាស៊ីន */
export const until = async (ready: () => boolean) => {
    for (let i = 0; i < 4000 && !ready(); i++) await new Promise(resolve => setTimeout(resolve, 1));
    if (!ready()) throw new Error('The phone never got there');
    await turns();
};

/** ទូរស័ព្ទ Firebase មួយជាតិ ៖ ផ្លូវសរសេរពិត + journal ពិត · `hang` = Server មិនឆ្លើយសោះ (ទូរស័ព្ទរលត់មុនទទួលចម្លើយ) */
export function firebaseLife({ hang = false, server = () => null as any, clock = true, reply }: { hang?: boolean; server?: (path: string) => any; clock?: boolean; reply?: () => void } = {}): Life {
    const app = { options: { databaseURL: HOST } }, db: any = { app }, auth: any = { app, currentUser: { uid: UID, getIdToken: async () => 'fixture' } };
    const never = () => new Promise<any>(() => {});
    const sent: any[] = [], notes: any[] = [];
    let open = true;
    Object.assign(firebaseState, { db, auth, firebaseConfig: app.options, serverClockTrusted: clock, serverTimeOffsetMs: 0 });
    if (clock) acceptServerClockOffset(0, null, false);
    localStorage.setItem('zoew_firebase_config', JSON.stringify(app.options));
    acceptFixtureSession();
    vi.stubGlobal('fetch', async (url: any) => {
        const answer = server(decodeURIComponent(new URL(String(url)).pathname).replace(/^\//, '').replace(/\.json$/, ''));
        return answer instanceof Response ? answer : Response.json(answer ?? null);
    });
    const ref = (_db: any, path = '') => ({ path, toString: () => HOST + '/' + path });
    const raw: any = { ref, get: async (at: any) => ({ val: () => server(at.path) ?? null }),
        update: async (at: any, value: any) => { sent.push({ path: at.path, value }); if (hang) await never(); reply?.(); },
        runTransaction: async (at: any, updater: any) => {
            const next = updater(copy(server(at.path) ?? null));
            if (next !== undefined) sent.push({ path: at.path, value: next });
            if (hang) await never();
            return { committed: next !== undefined, snapshot: { val: () => next === undefined ? server(at.path) ?? null : next } };
        } };
    raw.set = raw.update;
    const native = createNativeWriteRecovery(raw, auth, db, () => open, (note: any) => { if (note) notes.push(note); }, () => { throw new Error('No Web Locks fixture'); });
    const journal = createLocalWriteJournal(), scope = HOST + '/|' + UID;
    return { db, rows: () => journal.list(scope, 'firebase'), state: () => nativeWriteRecoveryState(db) as any, sent, notes,
        attempt: (write) => verdictOf(native.mutate(write.method, ref(db, write.path) as any, write.value, undefined, write.path)),
        settle: () => until(() => !(nativeWriteRecoveryState(db) as any).recovering), again: () => native.retry(), close: () => { open = false; } };
}

const forSupabase = (value: any): any => typeof value?.['.sv']?.increment === 'number' ? new SbIncrement(value['.sv'].increment)
    : typeof value?.scope === 'string' ? { ...value, scope: 'project#shop' } : value;

/** ទូរស័ព្ទ Supabase មួយជាតិ ៖ adapter ពិត + journal ពិត ដូចកម្មវិធីភ្ជាប់វា (`supabaseEnv()`) */
export function supabaseLife({ hang = false, read = () => [] as any[], write, rows = [], owned = true, tenant = 'shop' }: { hang?: boolean; read?: (root: string, key: string | null) => any[]; write?: (fn: string, args: any) => any; rows?: any[]; owned?: boolean; tenant?: string } = {}): Life {
    const sent: any[] = [], notes: any[] = [], never = () => new Promise<any>(() => {}), now = () => Date.now();
    const journal = createLocalWriteJournal();
    const db: any = createSupabaseDatabase({ subscribe: () => () => {}, ping: async () => true, rpc: async (fn: string, args: any) => {
        if (fn === 'zoe_now') return now();
        if (fn === 'zoe_read') return { docs: read(args.p_root, args.p_key), now: now() };
        if (fn === 'zoe_pull') return { seq: 1, more: false, reset: true, tenant, head: 1, now: now(), rows: copy(rows) };
        sent.push({ fn, ...copy(args) });
        if (hang) await never();
        return write ? write(fn, args) : { ok: true, docs: [], now: now(), seq: 1 + sent.length };
    } } as any, { onListenerError: () => {}, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown: () => {}, onWriteRecovery: (note: any) => { notes.push(note); } } as any,
    { writeJournal: journal, pollFallbackMs: 10 ** 9, retryStepsMs: [1], rpcTimeoutMs: 1000, registryPurge: { intent: boundedRegistryPurgeIntent, hash: registryPurgeBindingHash }, ...(owned ? { unprovenWrite: unprovenWriteOwner } : {}) } as any);
    db.setTenantTopic(TOPIC);
    db.setAuthed(true, SCOPE);
    return { db, rows: () => journal.list(SCOPE, TOPIC), state: () => db.recoveryState(), sent, notes,
        attempt: (one) => verdictOf(one.method === 'runTransaction' ? db.runTransaction(db.ref(one.path), one.value)
            : one.method === 'set' ? db.set(db.ref(one.path), one.value) : db.update(one.path ? db.ref(one.path) : db.ref(), Object.fromEntries(Object.entries(one.value).map(([path, value]) => [path, forSupabase(value)])))),
        settle: () => until(() => notes.length > 0 && !(db.recoveryState() as any).recovering), again: () => db.retryWriteRecovery(), close: () => { db.close('phone off'); } };
}

/** ឯកសារដែល Supabase ផ្ញើមកទូរស័ព្ទ សម្រាប់ប្រតិបត្តិការ ledger (ត្រូវការតម្លៃមុន) */
export function docsOf(write: RealWrite) {
    if (!write.prior || write.method !== 'runTransaction') return [];
    const [root, key] = write.path.split('/');
    return key ? [{ r: root, k: key, v: write.prior, s: 1 }] : Object.entries(write.prior).map(([k, v]) => ({ r: root, k, v, s: 1 }));
}

/** ជួរ journal ដែលទូរស័ព្ទនៅសល់ ពេលវារលត់កណ្ដាលការសរសេរ */
export async function journaled(backend: 'firebase' | 'supabase', write: RealWrite): Promise<any[]> {
    localStorage.clear();
    const life = backend === 'firebase' ? firebaseLife({ hang: true, server: path => path === write.path ? write.prior : null }) : supabaseLife({ hang: true, rows: docsOf(write) });
    await life.settle();
    void life.attempt(write);
    await until(() => life.rows().length > 0 && (backend === 'firebase' || life.sent.length > 0));
    life.close();
    return copy(life.rows());
}
