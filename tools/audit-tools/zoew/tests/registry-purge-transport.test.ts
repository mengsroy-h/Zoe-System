import { TRASH_CONSUMPTIONS_ROOT } from '../../../../ZoeW/src/domain/trash-generation';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { REGISTRY_RELEASES_ROOT, registryPurgeIntent, registryPurgeReceiptMatches } from '../../../../ZoeW/src/domain/registry-purge-proof';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { createLocalWriteJournal } from '../../../../ZoeW/src/services/write-journal';
import { nativeWriteRecoveryState } from '../../../../ZoeW/src/services/native-write-recovery';
import { createSupabaseDatabase } from '../../../../ZoeW/src/services/supabase-rtdb';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { acceptFixtureSession } from './helpers/accepted-session';

const host = 'https://purge-proof.firebaseio.com';
const ids = ['scan_' + 'a'.repeat(32), 'release_' + 'b'.repeat(32)];
const receipts = ids.map((id, index) => ({ v: 1, id, kind: index === 0 ? 'scan' : 'legacy', actorUid: index === 0 ? 'scanner' : 'user',
    releasedBy: 'user', scope: host, code: 'PURGE' + index, registryKey: 'PURGE' + index, birth: index === 0 ? 1000 : 0,
    trashId: 'trash1', slot: String(index), deletedAt: 2000, rowBirth: 900, rowCount: 2 }));
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const set = (path: string, value: any) => ({ k: 'set', p: path.split('/'), v: value });
const turn = async () => { for (let i = 0; i < 100; i++) await Promise.resolve(); };
const operations = (version = 1) => [set('zoew_recently_deleted_cod_dod/trash1', null), ...receipts.flatMap(receipt => [
    set(REGISTRY_RELEASES_ROOT + '/' + receipt.id, { ...copy(receipt), v: version, ...(version === 2 ? { generation: 1 } : {}) }), set('zoew_barcode_registry/' + receipt.registryKey, null)]),
    ...(version === 2 ? [set(TRASH_CONSUMPTIONS_ROOT + '/trash1', { v: 1, sourceId: 'trash1', generation: 1, kind: 'purge', actorUid: 'user', scope: host, deletedAt: 2000, rowBirth: 900 })] : [])];
const actualReceipt = (id: string, mode: string, version = 1) => {
    const index = ids.indexOf(id);
    if (index < 0 || mode === 'absent' || mode === 'partial' && index === 1) return null;
    const receipt: any = { ...copy(receipts[index]), v: version, ...(version === 2 ? { generation: 1 } : {}) };
    if (mode === 'foreign') receipt.releasedBy = 'other';
    if (mode === 'source') receipt.trashId = 'other';
    if (mode === 'birth') receipt.birth++;
    if (mode === 'generation') receipt.generation = 2;
    return receipt;
};
/** ជួរដែលគ្មាននរណាអាចអានបានថាជា purge ពិត ➜ នៅចាក់សោ · ផ្សេងពីនេះ ៖ purge ជាអាតូម ហើយបង្កាន់ដៃកែមិនបាន ➜ ខ្វះ ឬខុសមួយ = មិនបានចុះ ➜ ជុំសម្អាតបន្ទាប់សម្រេច (A965) */
const UNREADABLE = ['consumption', 'extra', 'hash'];
const dispatched = (sent: any) => sent.mock.calls.map(([, patch]: any[]) => Object.keys(patch).filter(path => !path.startsWith('zoew_write_receipts/')));
beforeEach(() => { localStorage.clear(); firebaseState.authGeneration++; vi.stubGlobal('crypto', webcrypto); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('purge payload ពេញលេញ mixed legacy/v2 ទើបអាចផ្ទៀង receipt ទាំងអស់', () => {
    const intent = registryPurgeIntent(operations());
    expect(intent?.sourceId).toBe('trash1'); expect(intent?.receipts).toHaveLength(2);
    expect(intent?.receipts.every(expected => registryPurgeReceiptMatches(expected, receipts.find(receipt => receipt.id === expected.id)))).toBe(true);
});

it.each(['extra', 'missing', 'pair', 'duplicate', 'source', 'key', 'field', 'kind', 'birth'])('purge payload %s ខុស ត្រូវ HOLD', fault => {
    const ops = operations();
    if (fault === 'extra') ops.push(set('zoew_settings/exchange_rate', 1));
    if (fault === 'missing') ops.pop();
    if (fault === 'pair') ops.splice(3, 2);
    if (fault === 'duplicate') ops[4] = copy(ops[2]);
    if (fault === 'source') ops[0].p[1] = 'other';
    if (fault === 'key') { (ops[1].v as any).registryKey = 'OTHER'; ops[2].p[1] = 'OTHER'; }
    if (fault === 'field') (ops[1].v as any).extra = true;
    if (fault === 'kind') (ops[2] as any).k = 'cas';
    if (fault === 'birth') (ops[1].v as any).birth = 0;
    expect(registryPurgeIntent(ops)).toBeNull();
});

for (const version of [1, 2]) for (const mode of ['receipt', 'absent', 'partial', 'foreign', 'source', 'birth', 'generation', 'consumption', 'extra', 'hash']) it('native purge restart លើស២ថ្ងៃ v' + version + '/' + mode + ' ផ្ទៀង receipt ដោយមិនលុប claim ថ្មី', async () => {
    const ops = operations(version);
    if (mode === 'consumption') { if (version === 2) ops.at(-1)!.v.generation = 2; else ops.push(set(TRASH_CONSUMPTIONS_ROOT + '/trash1', null)); }
    if (mode === 'extra') ops.push(set('zoew_settings/exchange_rate', 1));
    const hash = Array.from(new Uint8Array(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(ops)))), value => value.toString(16).padStart(2, '0')).join('');
    const journal = createLocalWriteJournal(), scope = host + '/|user';
    journal.put({ v: 1, scope, topic: 'firebase', opId: 'operation_purge_complete', ops, hash: mode === 'hash' ? '0'.repeat(64) : hash,
        stage: 'sent', sentAfter: 1, queuedAt: Date.now() - 3 * 86400000 } as any);
    vi.stubGlobal('fetch', async (url: any) => {
        const path = new URL(String(url)).pathname.replace(/^\//, '').replace(/\.json$/, '').split('/');
        return Response.json(path[0] === REGISTRY_RELEASES_ROOT ? actualReceipt(path[1], mode, version) : null);
    });
    const app = { options: { databaseURL: host } }, db = { app };
    const auth = { app, currentUser: { uid: 'user', getIdToken: async () => 'fixture' } };
    const sent = vi.fn(async (_ref: unknown, _patch: Record<string, unknown>) => {});
    const raw = { getAuth: () => auth, getDatabase: () => db, ref: (_db: any, path = '') => ({ toString: () => host + '/' + path }),
        update: sent, set: sent, runTransaction: vi.fn(), deleteApp: async () => {}, get: async () => ({ val: () => null }) };
    const sdk = withTransactionOutcomeResolution(raw as any); sdk.getAuth(app as any); sdk.getDatabase(app as any);
    Object.assign(firebaseState, { firebaseConfig: app.options, fb: sdk, auth, db, isDatabaseInitialized: true,
        isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true, sessionExpiryCheck: 'live', serverClockTrusted: true, serverTimeOffsetMs: 0, authLoginOperation: null });
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(app.options));
    acceptFixtureSession();
    try {
        const verdict = await sdk.set(sdk.ref(db as any, 'zoew_settings/exchange_rate'), 4200).then(() => 'sent', (error: any) => error.code);
        const held = UNREADABLE.includes(mode);
        expect(verdict).toBe(held ? 'write_recovery_pending' : 'sent');
        expect(journal.list(scope, 'firebase')).toHaveLength(held ? 1 : 0);
        expect(nativeWriteRecoveryState(db as any).blocked).toBe(held ? 1 : 0);
        expect(dispatched(sent), 'purge ចាស់មិនដែលផ្ញើម្ដងទៀត').toEqual(held ? [] : [['zoew_settings/exchange_rate']]);
    } finally { await sdk.deleteApp(app as any); }
});

for (const version of [1, 2]) for (const mode of ['receipt', 'absent', 'partial', 'foreign', 'source', 'birth', 'generation', 'consumption', 'extra', 'tenant', 'legacy']) it('Supabase purge restart លើស២៤ម៉ោង v' + version + '/' + mode + ' មិន replay registry null', async () => {
    const ops = operations(version);
    if (mode === 'consumption') { if (version === 2) ops.at(-1)!.v.generation = 2; else ops.push(set(TRASH_CONSUMPTIONS_ROOT + '/trash1', null)); }
    if (mode === 'extra') ops.push(set('zoew_settings/exchange_rate', 1));
    const journal = createLocalWriteJournal(), topic = mode === 'tenant' ? 'zoe:OLD' : 'zoe:A';
    journal.put({ v: 1, ...(mode === 'legacy' ? {} : { writeProtocol: 2 }), scope: 'project|user', topic, opId: 'operation_purge_complete', ops, stage: 'unresolved',
        sentAfter: Date.now() - 3 * 86400000, queuedAt: Date.now() - 3 * 86400000 } as any);
    const writes: any[] = [];
    const calls: string[] = [];
    const db = createSupabaseDatabase({ subscribe: () => () => {}, rpc: async (fn: string, args: any) => {
        calls.push(fn);
        if (fn === 'zoe_now') return Date.now();
        if (fn === 'zoe_read') { const receipt = actualReceipt(args.p_key, mode, version); return { docs: receipt ? [{ r: args.p_root, k: args.p_key, v: receipt, s: 1 }] : [], now: Date.now() }; }
        if (fn === 'zoe_write_v2') { expect.soft(args.p_expected_tenant).toBe('A'); writes.push(args); return { ok: true, docs: [], now: Date.now() }; }
        return { seq: 1, more: false, reset: true, tenant: 'A', now: Date.now(), rows: [] };
    } } as any, { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() } as any, { writeJournal: journal });
    try {
        db.setTenantTopic('zoe:A'); db.setAuthed(true, 'project|user'); await turn();
        const verdict = await db.set(db.ref('zoew_settings/exchange_rate'), 4200).then(() => 'sent', (error: any) => error.code);
        const proven = mode === 'receipt';
        expect(verdict).toBe(proven || mode === 'tenant' ? 'sent' : 'WRITE_RECOVERY_PENDING');
        expect(writes).toHaveLength(proven || mode === 'tenant' ? 1 : 0);
        expect(calls).not.toContain('zoe_write');
        if (mode === 'legacy') expect(calls.filter(fn => fn.startsWith('zoe_write') || fn === 'zoe_read')).toEqual([]);
        expect(journal.list('project|user', topic)).toHaveLength(proven ? 0 : 1);
        if (writes.length) expect(writes[0].p_ops.some(op => op.p[0] === 'zoew_barcode_registry')).toBe(false);
    } finally { db.close('test'); }
});

it('ការវាស់បញ្ច្រាស៖ នាឡិកាមិនទុកចិត្ត រក្សាការស្តាររង់ចាំរហូតមានភស្តុតាងអាយុ', async () => {
    const version = Number(1), mode = String('absent');

    const ops = operations(version);
    if (mode === 'consumption') { if (version === 2) ops.at(-1)!.v.generation = 2; else ops.push(set(TRASH_CONSUMPTIONS_ROOT + '/trash1', null)); }
    if (mode === 'extra') ops.push(set('zoew_settings/exchange_rate', 1));
    const hash = Array.from(new Uint8Array(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(ops)))), value => value.toString(16).padStart(2, '0')).join('');
    const journal = createLocalWriteJournal(), scope = host + '/|user';
    journal.put({ v: 1, scope, topic: 'firebase', opId: 'operation_purge_complete', ops, hash: mode === 'hash' ? '0'.repeat(64) : hash,
        stage: 'sent', sentAfter: 1, queuedAt: Date.now() - 3 * 86400000 } as any);
    vi.stubGlobal('fetch', async (url: any) => {
        const path = new URL(String(url)).pathname.replace(/^\//, '').replace(/\.json$/, '').split('/');
        return Response.json(path[0] === REGISTRY_RELEASES_ROOT ? actualReceipt(path[1], mode, version) : null);
    });
    const app = { options: { databaseURL: host } }, db = { app };
    const auth = { app, currentUser: { uid: 'user', getIdToken: async () => 'fixture' } };
    const sent = vi.fn(async (_ref: unknown, _patch: Record<string, unknown>) => {});
    const raw = { getAuth: () => auth, getDatabase: () => db, ref: (_db: any, path = '') => ({ toString: () => host + '/' + path }),
        update: sent, set: sent, runTransaction: vi.fn(), deleteApp: async () => {}, get: async () => ({ val: () => null }) };
    const sdk = withTransactionOutcomeResolution(raw as any); sdk.getAuth(app as any); sdk.getDatabase(app as any);
    Object.assign(firebaseState, { firebaseConfig: app.options, fb: sdk, auth, db, isDatabaseInitialized: true,
        isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true, sessionExpiryCheck: 'live', serverClockTrusted: false, serverTimeOffsetMs: 0, authLoginOperation: null });
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(app.options));
    acceptFixtureSession();
    try {
        let settled = false;
        const pending = sdk.set(sdk.ref(db as any, 'zoew_settings/exchange_rate'), 4200).then(() => 'sent', (error: any) => error.code).then(value => { settled = true; return value; });
        for (let i = 0; i < 100 && !nativeWriteRecoveryState(db as any).deferred; i++) await new Promise(resolve => setTimeout(resolve, 5));
        expect(nativeWriteRecoveryState(db as any).deferred).toBe(true);
        expect(settled).toBe(false);
        expect(sent).not.toHaveBeenCalled();
        expect(journal.list(scope, 'firebase')).toHaveLength(1);
        firebaseState.serverClockTrusted = true;
        expect(await pending).toBe('sent');
        expect(journal.list(scope, 'firebase')).toEqual([]);
        expect(nativeWriteRecoveryState(db as any).blocked).toBe(0);
        expect(dispatched(sent), 'purge ចាស់មិនដែលផ្ញើម្ដងទៀត').toEqual([['zoew_settings/exchange_rate']]);
    } finally { await sdk.deleteApp(app as any); }
}, 20000);
