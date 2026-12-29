import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as purgeProof from '../../../../ZoeW/src/domain/registry-purge-proof';
import { createSupabaseDatabase, SbNetworkError } from '../../../../ZoeW/src/services/supabase-rtdb';
import { createLocalWriteJournal } from '../../../../ZoeW/src/services/write-journal';

/**
 * A938 · server ឆ្លើយការលុបអចិន្ត្រៃយ៍ថា «បានធ្វើ» ដោយ `docs: []` (`zoe_purge_execute_v1`) ➜ adapter ដកការសរសេររង់ចាំ
 *        មុនការទាញបន្ទាប់ ➜ ជួរដែលលុបរួចលេចមកវិញ 70–250ms លើអេក្រង់ (៣៩ លើ ៤០ ជួរ · Firebase ០)។
 *        លេខ seq ក្នុងចម្លើយ = seq ដែល server បោះលើការលុបនោះ ➜ adapter កត់ការលុបភ្លាម
 *        ⛔ តែចម្លើយដំបូងនៃប្រតិបត្តិការ ៖ ចម្លើយ `replayed` ដាក់ seq ចុងក្រោយរបស់ហាង ➜ អាចបិទបាំងជួរដែលកើតក្រោយ។
 */
const url = 'https://purged-row.supabase.co';
const scope = url + '|user';
const topic = 'zoe:A';
const TRASH = 'zoew_recently_deleted_cod_dod';
const REGISTRY = 'zoew_barcode_registry';
const helpers = { intent: (ops: any) => (purgeProof as any).boundedRegistryPurgeIntent(ops),
    hash: (ops: any) => (purgeProof as any).registryPurgeBindingHash(ops) };
const operations = (count = 2) => {
    const entries: any[] = [{ k: 'set', p: [TRASH, 'trash1'], v: null },
        { k: 'set', p: ['zoew_trash_consumptions', 'trash1'], v: { v: 1, sourceId: 'trash1', generation: 2,
            kind: 'purge', actorUid: 'user', scope: url + '#A', deletedAt: 2000, rowBirth: 900 } }];
    for (let i = 0; i < count; i++) {
        const code = 'PURGED' + i, id = 'scan_' + (i + 1).toString(16).padStart(32, '0');
        entries.push({ k: 'set', p: ['zoew_registry_releases', id], v: { v: 2, id, kind: 'scan', actorUid: 'scanner',
            releasedBy: 'user', scope: url + '#A', code, registryKey: code, birth: 1000 + i, trashId: 'trash1',
            slot: String(i), deletedAt: 2000, rowBirth: 900, rowCount: count, generation: 2 } },
        { k: 'set', p: [REGISTRY, code], v: null });
    }
    return entries;
};
const patch = (ops: any[]) => Object.fromEntries(ops.map((op) => [op.p.join('/'), JSON.parse(JSON.stringify(op.v))]));
const binding = async (ops: any[], opId: string, outcome: string, proof: string) => {
    const intent = helpers.intent(ops), first = intent.receipts[0];
    return { v: 1, outcome, tenant: 'A', actorUid: 'user', opId, hash: await helpers.hash(ops), sourceId: intent.sourceId,
        generation: first.generation, deletedAt: first.deletedAt, rowBirth: first.rowBirth, rowCount: first.rowCount, proof };
};
const rowsAtStart = () => [
    { r: TRASH, k: 'trash1', v: { id: 'trash1', phone: '011' }, s: 1 }, { r: TRASH, k: 'trash2', v: { id: 'trash2', phone: '012' }, s: 2 },
    { r: REGISTRY, k: 'PURGED0', v: { birth: 1000 }, s: 3 }, { r: REGISTRY, k: 'PURGED1', v: { birth: 1001 }, s: 4 }, { r: REGISTRY, k: 'KEPT', v: { birth: 7 }, s: 5 }];

async function open(execute: (args: any, tries: number) => Promise<any>, status?: (args: any) => Promise<any>) {
    let pulls = 0, tries = 0, releasePull: null | (() => void) = null, hold = false;
    const later: any[] = [];
    const transport = { ping: async () => {}, subscribe: () => () => {}, rpc: async (fn: string, args: any) => {
        if (fn === 'zoe_now') return Date.now();
        if (fn === 'zoe_write_v2') return { ok: true, seq: 50, docs: args.p_ops.map((op: any) => ({ r: op.p[0], k: op.p[1], v: op.v, s: 50 })), now: Date.now() };
        if (fn === 'zoe_purge_status_v1') return status ? status(args) : { ok: true, seq: 5, docs: [], now: Date.now(), purge: await binding(args.p_ops, args.p_op_id, 'unknown', 'none') };
        if (fn === 'zoe_purge_execute_v1') return execute(args, ++tries);
        if (fn === 'zoe_read') return { docs: [], now: Date.now() };
        pulls++;
        if (hold) await new Promise<void>((done) => { releasePull = done; });
        if (!args.p_since) return { seq: 5, head: 5, more: false, reset: true, tenant: 'A', now: Date.now(), rows: rowsAtStart() };
        const rows = later.splice(0);
        return { seq: Math.max(args.p_since, ...rows.map((row) => row.s)), more: false, reset: false, tenant: 'A', now: Date.now(), rows };
    } };
    const hooks = { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn(), onWriteRecovery: vi.fn() };
    const db: any = createSupabaseDatabase(transport as any, hooks as any, { writeJournal: createLocalWriteJournal(), registryPurge: helpers, retryStepsMs: [1], pollFallbackMs: 600000 });
    db.setTenantTopic(topic); db.setAuthed(true, scope);
    const bin: string[][] = [], registry: string[][] = [];
    db.onValue(db.ref(TRASH), (snap: any) => bin.push(Object.keys(snap.val() || {})));
    db.onValue(db.ref(REGISTRY), (snap: any) => registry.push(Object.keys(snap.val() || {})));
    await vi.waitFor(() => expect([bin.length, registry.length]).toEqual([1, 1]), { timeout: 3000, interval: 5 });
    return { db, hooks, bin, registry, later, pulls: () => pulls, holdPulls: () => { hold = true; },
        letPull: async () => { hold = false; const before = pulls; releasePull?.(); await vi.waitFor(() => expect(db.recoveryState().pending).toBe(0)); await new Promise((done) => setTimeout(done, 20)); return pulls - before; } };
}
const applied = async (args: any, extra: any = {}) => ({ ok: true, seq: 9, docs: [], now: Date.now(), purge: await binding(args.p_ops, args.p_op_id, 'applied', 'operation'), ...extra });

beforeEach(() => { localStorage.clear(); vi.stubGlobal('crypto', webcrypto); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('A938 ៖ ជួរដែលលុបអចិន្ត្រៃយ៍រួច មិនលេចមកវិញមុនការទាញបន្ទាប់', () => {
    it('⛔ server ឆ្លើយ docs ទទេ ហើយការទាញនៅរង់ចាំ ➜ ជួរ និង Barcode នៅបាត់ · listener បាញ់តែម្តង', async () => {
        const lab = await open((args) => applied(args));
        try {
            lab.holdPulls();
            await lab.db.update(lab.db.ref(), patch(operations()));
            await new Promise((done) => setTimeout(done, 30));
            expect(lab.bin).toEqual([['trash1', 'trash2'], ['trash2']]);
            expect(lab.registry).toEqual([['KEPT', 'PURGED0', 'PURGED1'], ['KEPT']]);
            lab.later.push({ r: TRASH, k: 'trash1', v: null, s: 9 }, { r: REGISTRY, k: 'PURGED0', v: null, s: 9 }, { r: REGISTRY, k: 'PURGED1', v: null, s: 9 });
            await lab.letPull();
            expect(lab.bin).toEqual([['trash1', 'trash2'], ['trash2']]);
            expect(lab.registry.length).toBe(2);
        } finally { lab.db.close('test'); }
    });

    it('ការលុបនៅតែទាញពី server ក្រោយបានធ្វើ (បង្កាន់ដៃមិនមានក្នុងចម្លើយ)', async () => {
        const lab = await open((args) => applied(args));
        try {
            const before = lab.pulls();
            await lab.db.update(lab.db.ref(), patch(operations()));
            await vi.waitFor(() => expect(lab.pulls()).toBeGreaterThan(before));
        } finally { lab.db.close('test'); }
    });

    it('⛔ ជួរ ឬ Barcode ដែលកើតថ្មីក្រោយការលុប (seq ធំជាង) ➜ លេចតាមធម្មតា', async () => {
        const lab = await open((args) => applied(args));
        try {
            lab.holdPulls();
            await lab.db.update(lab.db.ref(), patch(operations()));
            lab.later.push({ r: TRASH, k: 'trash1', v: { id: 'trash1', phone: '099' }, s: 10 }, { r: REGISTRY, k: 'PURGED0', v: null, s: 9 }, { r: REGISTRY, k: 'PURGED1', v: { birth: 2000 }, s: 11 });
            await lab.letPull();
            expect(lab.bin.at(-1)).toEqual(['trash1', 'trash2']);
            expect(lab.registry.at(-1)).toEqual(['KEPT', 'PURGED1']);
        } finally { lab.db.close('test'); }
    });

    it.each([
        ['ចម្លើយ replayed', (args: any) => applied(args, { seq: 30, replayed: true }), undefined],
        ['ប្រតិបត្តិការផ្សេងលុបមុន (release-set)', async (args: any) => applied(args, { seq: 30, purge: await binding(args.p_ops, args.p_op_id, 'applied', 'release-set') }), undefined],
        ['ចម្លើយបាត់ ហើយ status ឆ្លើយថាបានធ្វើ', async () => { throw new SbNetworkError('Load failed'); }, (args: any) => applied(args, { seq: 30 })]
    ])('⛔ %s (seq = ចុងក្រោយរបស់ហាង) ➜ មិនកត់ការលុប ៖ ជួរដែលកើតចន្លោះនោះមិនត្រូវបិទបាំង', async (_name, execute, status) => {
        const lab = await open(execute, status);
        try {
            lab.holdPulls();
            await lab.db.update(lab.db.ref(), patch(operations()));
            lab.later.push({ r: TRASH, k: 'trash1', v: { id: 'trash1', phone: '099' }, s: 20 }, { r: REGISTRY, k: 'PURGED0', v: null, s: 9 }, { r: REGISTRY, k: 'PURGED1', v: null, s: 9 });
            await lab.letPull();
            expect(lab.bin.at(-1)).toEqual(['trash1', 'trash2']);
            expect(lab.registry.at(-1)).toEqual(['KEPT']);
        } finally { lab.db.close('test'); }
    });

    it('ចម្លើយបាត់ ➜ status មិនដឹង ➜ ផ្ញើម្តងទៀត ហើយ server ធ្វើលើកដំបូង ➜ ជួរនៅបាត់ដូចគ្នា', async () => {
        const lab = await open(async (args, tries) => { if (tries === 1) throw new SbNetworkError('Load failed'); return applied(args); });
        try {
            const purge = lab.db.update(lab.db.ref(), patch(operations()));
            await purge;
            await new Promise((done) => setTimeout(done, 30));
            expect(lab.bin).toEqual([['trash1', 'trash2'], ['trash2']]);
        } finally { lab.db.close('test'); }
    });

    it('server ដែលឆ្លើយ docs ពេញ (កំណែមុន) ➜ ប្រើ docs នោះដដែល', async () => {
        const lab = await open((args) => applied(args, { docs: args.p_ops.map((op: any) => ({ r: op.p[0], k: op.p[1], v: op.v, s: 9 })) }));
        try {
            lab.holdPulls();
            await lab.db.update(lab.db.ref(), patch(operations()));
            await new Promise((done) => setTimeout(done, 30));
            expect(lab.bin).toEqual([['trash1', 'trash2'], ['trash2']]);
            expect(lab.registry).toEqual([['KEPT', 'PURGED0', 'PURGED1'], ['KEPT']]);
        } finally { lab.db.close('test'); }
    });

    it('server បដិសេធ ➜ ជួរត្រឡប់មកវិញ (គ្មានការលុបក្លែង)', async () => {
        const { SbRpcError } = await import('../../../../ZoeW/src/services/supabase-rtdb');
        const lab = await open(async () => { throw new SbRpcError('forbidden', '42501', 403, ''); });
        try {
            await expect(lab.db.update(lab.db.ref(), patch(operations()))).rejects.toBeTruthy();
            await vi.waitFor(() => expect(lab.bin.at(-1)).toEqual(['trash1', 'trash2']));
        } finally { lab.db.close('test'); }
    });
});
