import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { boundedRegistryPurgeIntent } from '../../../../ZoeW/src/domain/registry-purge-proof';
import { NATIVE_RECEIPT_RETENTION_MS } from '../../../../ZoeW/src/services/native-write-recovery';
import { SB_OP_REPLAY_SAFE_MS, SbNetworkError, SbRpcError } from '../../../../ZoeW/src/services/supabase-rtdb';
import { createLocalWriteJournal } from '../../../../ZoeW/src/services/write-journal';
import { docsOf, firebaseLife, journaled, realWrites, SCOPE, supabaseLife, UID, until, type Life, type RealWrite } from './helpers/unproven-writes';
import { BIRTH } from './helpers/scan-operation-bench';

/**
 * A965 ៖ ទូរស័ព្ទរលត់ (ឬកម្មវិធីបិទ) កណ្ដាលការសរសេរ ➜ ជួរ journal នៅសល់ដោយគ្មានភស្តុតាង ➜ ពេលបើកវិញ
 * ទូរស័ព្ទទាំងមូលបដិសេធរាល់ការសរសេរ រហូតម្ចាស់ហាងប្រើ PIN។ ឥឡូវ ៖ ជួរដែលមានអ្នកសម្រេចផ្សេង
 * (journal របស់មុខងារ · ដំណាក់លើ Server · ជុំសម្អាតបន្ទាប់) ត្រូវដកចេញ **ដោយមិនផ្ញើម្ដងទៀតឡើយ**។
 * ជួរដែលគ្មាននរណាសម្រេច (ជួរប្រវត្តិទាំងមូល · ការកែស្ថិតិដោយដៃ) នៅតែរក្សាការចាក់សោ។
 */
const MINUTE = 60000, HOUR = 3600000, PLAIN = ['collected', 'collectedDays', 'rate', 'sweep', 'evidence', 'rowClaims', 'binRow', 'purge', 'scanAdmit', 'scanCancel', 'scanFinal', 'price', 'restore', 'restoreDrop', 'clear'];
const HELD = ['historyRow', 'statsAdjust', 'statsBoth'];
const LEDGER = ['cleanupMonth', 'cleanupDay', 'cleanupDayUndo', 'cleanupMonthUndo'];
const next: RealWrite = { method: 'set', path: 'zoew_settings/zto_trash_mode', value: 'auto' }, REFUSED = 'not-applied:write_recovery_pending';
let writes: Record<string, RealWrite>;
beforeAll(async () => { writes = await realWrites(); });
beforeEach(() => { vi.stubGlobal('crypto', webcrypto); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(BIRTH + 1000); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

/** ទូរស័ព្ទរលត់កណ្ដាលការសរសេរនេះ ហើយជួរដែលនៅសល់ត្រូវកែដូចពេលវេលាបានកន្លងផុត */
async function left(backend: 'firebase' | 'supabase', write: RealWrite, change: (row: any) => any = row => row) {
    const [row] = await journaled(backend, write), kept = change(row);
    vi.setSystemTime(Date.now() + MINUTE);
    localStorage.clear();
    createLocalWriteJournal().put(kept);
    return kept;
}
/** បើកកម្មវិធីវិញ ➜ អ្វីដែលអ្នកប្រើជួប ៖ នៅជាប់សោឬទេ · ជួរនៅសល់ · អ្វីដែលបានផ្ញើ · ការសរសេរបន្ទាប់ */
async function reopened(life: Life) {
    await life.settle();
    const seen = { blocked: life.state().blocked, rows: life.rows().length, sent: life.sent.filter(call => call.fn !== 'zoe_purge_status_v1' && call.fn !== 'zoe_now').length };
    const work = life.attempt(next);
    await life.settle();
    const verdict = await work;
    life.close();
    return { ...seen, next: verdict };
}
const FREE = { blocked: 0, rows: 0, sent: 0, next: 'sent' }, LOCKED = { blocked: 1, rows: 1, sent: 0, next: REFUSED };
const retiredOf = (life: Life) => life.notes.flatMap(note => note.retired || []);

describe('Firebase ៖ បើកវិញក្រោយផុតពេលដែលបង្កាន់ដៃលើ Server នៅមាន', () => {
    const ages: [string, (row: any) => any][] = [['ចាស់ជាងរយៈរក្សាបង្កាន់ដៃ', row => ({ ...row, queuedAt: row.queuedAt - NATIVE_RECEIPT_RETENTION_MS - HOUR })], ['ម៉ោងមិនដឹងពេលសរសេរ', row => ({ ...row, queuedAt: 0 })]];
    describe.each(ages)('%s', (_age, change) => {
        it.each(PLAIN)('%s ➜ ដកចេញ ប្រាប់ម្ចាស់ការងារ មិនផ្ញើម្ដងទៀត ហើយទូរស័ព្ទសរសេរបាន', async (name) => {
            const row = await left('firebase', writes[name], change), life = firebaseLife();
            expect(await reopened(life)).toEqual(FREE);
            expect(retiredOf(life).map(({ ops }) => ops)).toEqual([row.ops]);
        });
        it('historyRow ➜ គ្មាននរណាសម្រេច ➜ នៅចាក់សោ', async () => {
            await left('firebase', writes.historyRow, change);
            const life = firebaseLife();
            expect(await reopened(life)).toEqual(LOCKED);
            expect(retiredOf(life)).toEqual([]);
        });
    });

    it.each([['ខ្លឹមសារខូច (hash មិនត្រូវ)', (row: any) => ({ ...row, ops: [{ ...row.ops[0], v: 9999 }] }), null],
        ['បង្កាន់ដៃផ្ទុយ', (row: any) => row, { uid: UID, hash: 'f'.repeat(64), at: BIRTH }]])('%s ➜ នៅចាក់សោ ទោះជួរនោះមានអ្នកសម្រេច', async (_name, change, receipt) => {
        await left('firebase', writes.rate, row => ({ ...change(row), queuedAt: row.queuedAt - NATIVE_RECEIPT_RETENTION_MS - HOUR }));
        expect(await reopened(firebaseLife({ server: path => path.startsWith('zoew_write_receipts/') ? receipt : null }))).toEqual(LOCKED);
    });

    it('purge ដែលផ្ញើម្ដងទៀតមិនដឹងលទ្ធផល ហើយអានបង្កាន់ដៃមិនបាន ➜ ជុំសម្អាតបន្ទាប់សម្រេច មិនចាក់សោ', async () => {
        const row = await left('firebase', writes.purge);
        let lost = false;
        const life = firebaseLife({ reply: () => { if (!lost) { lost = true; throw new Error('internal'); } }, server: path => lost && path.startsWith('zoew_write_receipts/') ? new Response('{}', { status: 503 }) : null });
        expect(await reopened(life)).toEqual({ ...FREE, sent: 1 });
        expect(retiredOf(life)).toEqual([{ owner: 'purge', ops: row.ops }]);
    });

    it('នៅក្នុងបង្អួច ➜ ផ្ញើម្ដងទៀតដូចធម្មតា (មិនដកចេញ)', async () => {
        await left('firebase', writes.rate);
        const life = firebaseLife();
        expect(await reopened(life)).toEqual({ ...FREE, sent: 1 });
        expect(retiredOf(life)).toEqual([]);
    });
});

describe('Firebase ៖ ប្រតិបត្តិការ ledger ដែលភស្តុតាងបាត់ពីកំណត់ត្រា', () => {
    const churned = { codDollar: 777, dodDollar: 66, totalCount: 55, op: 'op_other00000012', ops: Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['op_other000000' + String(i + 1).padStart(2, '0'), i + 1])) };
    const serverOf = (write: RealWrite) => (path: string) => path === write.path ? write.path.split('/').length > 1 ? churned : { '2026-12': churned } : null;
    it.each(LEDGER)('%s ➜ journal សម្អាតសម្រេច ➜ ដកចេញ មិនកាត់ប្រាក់ម្ដងទៀត', async (name) => {
        const row = await left('firebase', writes[name]), life = firebaseLife({ server: serverOf(writes[name]) });
        expect(await reopened(life)).toEqual(FREE);
        expect(retiredOf(life)).toEqual([{ owner: 'cleanup', ops: row.ops }]);
    });
    it.each(LEDGER)('%s ៖ Server បដិសេធការអាន ➜ ដកចេញដូចគ្នា', async (name) => {
        await left('firebase', writes[name]);
        const life = firebaseLife({ server: path => path === writes[name].path ? new Response('{}', { status: 401 }) : null });
        expect(await reopened(life)).toEqual(FREE);
        expect(retiredOf(life).map(({ owner }) => owner)).toEqual(['cleanup']);
    });
    it('ការកែស្ថិតិដោយដៃ ➜ គ្មាននរណាសម្រេច ➜ នៅចាក់សោ', async () => {
        await left('firebase', writes.statsAdjust);
        expect(await reopened(firebaseLife({ server: serverOf(writes.statsAdjust) }))).toEqual(LOCKED);
        localStorage.clear();
        await left('firebase', writes.statsAdjust);
        expect(await reopened(firebaseLife({ server: path => path === writes.statsAdjust.path ? new Response('{}', { status: 401 }) : null }))).toEqual(LOCKED);
    });
});

describe.each(['firebase', 'supabase'] as const)('%s ៖ ការដកចេញ និងការរាយការណ៍', (backend) => {
    const old = (row: any) => backend === 'firebase' ? { ...row, queuedAt: row.queuedAt - NATIVE_RECEIPT_RETENTION_MS - HOUR } : { ...row, stage: 'unresolved', awaitingRecovery: true, sentAfter: 0 };
    const life = () => backend === 'firebase' ? firebaseLife() : supabaseLife();

    it('ទូរស័ព្ទមិនអនុញ្ញាតឱ្យលុបពី storage ➜ ជួរនៅដដែល ➜ នៅចាក់សោ ហើយមិនប្រាប់ថាដកចេញ', async () => {
        await left(backend, writes.rate, old);
        const refused = vi.spyOn(window.localStorage, 'removeItem').mockImplementation(() => { throw new Error('storage refused'); });
        try {
            const phone = life();
            expect(await reopened(phone)).toEqual(LOCKED);
            expect(retiredOf(phone)).toEqual([]);
            expect(phone.notes[phone.notes.length - 1].blocked).toBe(1);
        } finally { refused.mockRestore(); }
    });

    it('ផ្ទៀងម្ដងទៀត ➜ ប្រាប់តែម្ដង · ចំនួនជាប់សោដែលរាយការណ៍ត្រូវនឹងការពិត', async () => {
        const row = await left(backend, writes.rate, old), kept = { ...old((await journaled(backend, writes.historyRow))[0]), opId: 'operation_history_row_0001' };
        localStorage.clear();
        for (const one of [row, kept]) createLocalWriteJournal().put(one);
        const phone = life();
        await phone.settle();
        expect([phone.notes[phone.notes.length - 1].blocked, phone.state().blocked, phone.rows().map(one => one.opId)]).toEqual([1, 1, [kept.opId]]);
        await phone.again().catch(() => {}); await phone.settle();
        expect(retiredOf(phone)).toEqual([{ owner: 'rate', ops: row.ops, ...(backend === 'supabase' ? { context: expect.anything() } : {}) }]);
        expect(phone.notes[phone.notes.length - 1].blocked).toBe(1);
        phone.close();
    });
});

const purgeAnswer = (row: any, outcome: string) => {
    const [first] = boundedRegistryPurgeIntent(row.ops)!.receipts as any[];
    return { ok: true, seq: 1, now: Date.now(), docs: [], purge: { v: 1, tenant: 'shop', actorUid: UID, opId: row.opId, hash: row.purgeHash, sourceId: boundedRegistryPurgeIntent(row.ops)!.sourceId,
        generation: first.generation, deletedAt: first.deletedAt, rowBirth: first.rowBirth, rowCount: first.rowCount, outcome, proof: outcome === 'applied' ? 'operation' : 'none' } };
};

describe('Supabase', () => {
    const answers = (row: any, reply?: (fn: string) => any) => (fn: string) => fn === 'zoe_purge_status_v1' ? purgeAnswer(row, 'unknown') : reply ? reply(fn) : { ok: true, docs: [], now: Date.now(), seq: 5 };
    const states: [string, (row: any) => any][] = [
        ['រង់ចាំវេនពេលកម្មវិធីបិទ (មិនធ្លាប់ផ្ញើ)', row => ({ ...row, stage: row.writeProtocol === 3 ? 'purge-queued' : 'unresolved', awaitingRecovery: true, sentAfter: 0 })],
        ['ផ្ញើហើយ ចាស់ជាងបង្អួចឆ្លើយឡើងវិញ', row => ({ ...row, stage: 'sent', sentAfter: row.sentAfter - SB_OP_REPLAY_SAFE_MS - HOUR })],
        ['ផ្ញើហើយ គ្មានពេលផ្ញើ', row => ({ ...row, stage: 'sent', sentAfter: 0 })],
        ['មិនដឹងលទ្ធផលតាំងពីវគ្គមុន', row => row.writeProtocol === 3 ? { ...row, stage: 'sent', sentAfter: row.sentAfter - SB_OP_REPLAY_SAFE_MS - HOUR } : { ...row, stage: 'unresolved', uncertain: true }]
    ];
    describe.each(states)('%s', (_state, change) => {
        it.each([...PLAIN, ...LEDGER])('%s ➜ ដកចេញ ប្រាប់ម្ចាស់ការងារ មិនផ្ញើម្ដងទៀត ហើយទូរស័ព្ទសរសេរបាន', async (name) => {
            const row = await left('supabase', writes[name], change), life = supabaseLife({ rows: docsOf(writes[name]), write: answers(row) });
            expect(await reopened(life)).toEqual(FREE);
            expect(retiredOf(life).map(({ ops }) => ops)).toEqual([row.ops]);
        });
        it.each(HELD)('%s ➜ គ្មាននរណាសម្រេច ➜ នៅចាក់សោ', async (name) => {
            await left('supabase', writes[name], change);
            const life = supabaseLife({ rows: docsOf(writes[name]) });
            expect(await reopened(life)).toEqual(LOCKED);
            expect(retiredOf(life)).toEqual([]);
        });
    });

    const late = (row: any) => row.writeProtocol === 3 ? purgeAnswer(row, 'unknown') : { conflict: true, docs: [], now: Date.now() + 2 * SB_OP_REPLAY_SAFE_MS, seq: 4 };
    const refusals: [string, (row: any) => any][] = [['បដិសេធដោយមូលហេតុមិនស្គាល់', () => { throw new SbRpcError('statement timeout', '57014', 500, ''); }], ['ឆ្លើយថាប៉ះទង្គិច តែផុតបង្អួច', late]];
    describe.each(refusals)('ផ្ញើម្ដងទៀតក្នុងបង្អួច ➜ Server %s', (_name, refuse) => {
        it.each([...PLAIN, ...LEDGER, 'historyRow', 'statsAdjust'])('%s ➜ សាកម្ដង រួចដកចេញ · គ្មាននរណាសម្រេច ➜ ចាក់សោ', async (name) => {
            const held = HELD.includes(name), row = await left('supabase', writes[name]);
            let first = true;
            const life = supabaseLife({ rows: docsOf(writes[name]), write: answers(row, () => { if (first) { first = false; return refuse(row); } return { ok: true, docs: [], now: Date.now(), seq: 5 }; }) });
            expect(await reopened(life)).toEqual({ ...(held ? LOCKED : FREE), sent: 1 });
            expect(retiredOf(life)).toHaveLength(held ? 0 : 1);
        });
    });
    it('ប៉ះទង្គិចក្នុងបង្អួច = ភស្តុតាងថាមិនបានចុះ ➜ បិទធម្មតា មិនរាប់ជាដកចេញ', async () => {
        await left('supabase', writes.cleanupDay);
        const life = supabaseLife({ rows: docsOf(writes.cleanupDay), write: () => ({ conflict: true, docs: [], now: Date.now(), seq: 4 }) });
        await life.settle();
        expect([life.state().blocked, life.rows().length, retiredOf(life).length]).toEqual([0, 0, 0]);
        life.close();
    });

    it('purge ៖ storage ពេញ ➜ កត់មុនផ្ញើមិនបាន ➜ មិនផ្ញើអ្វី ហើយជុំសម្អាតបន្ទាប់សម្រេច', async () => {
        const row = await left('supabase', writes.purge), life = supabaseLife({ write: answers(row) });
        const full = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
        try { await life.settle(); } finally { full.mockRestore(); }
        expect(await reopened(life)).toEqual(FREE);
        expect(retiredOf(life).map(({ owner }) => owner)).toEqual(['purge']);
    });

    /** ជួរចាស់ (អត្រា) ដកចេញមុន រួចជួរទីពីរកំពុងរង់ចាំចម្លើយ Server */
    async function half(answer: (call: number) => any) {
        const rate = await left('supabase', writes.rate, states[0][1]), sweep = (await journaled('supabase', writes.sweep))[0];
        localStorage.clear();
        for (const row of [{ ...rate, opId: 'operation_a_rate_00001' }, { ...sweep, opId: 'operation_b_sweep_0001' }]) createLocalWriteJournal().put(row);
        let calls = 0;
        return supabaseLife({ write: () => answer(++calls) });
    }
    it('បណ្ដាញដាច់កណ្ដាលការផ្ទៀង ➜ ជុំបន្ទាប់នៅប្រាប់ជួរដែលបានដករួច (ម្ដង)', async () => {
        const life = await half(call => { if (call === 1) throw new SbNetworkError('offline'); return { ok: true, docs: [], now: Date.now(), seq: 5 }; });
        await life.settle();
        expect([life.sent.length, life.rows().length, retiredOf(life).map(({ owner }) => owner)]).toEqual([2, 0, ['rate']]);
        life.close();
    });
    it('គណនីប្ដូរកណ្ដាលការផ្ទៀង ➜ មិនប្រាប់រឿងអ្នកមុនឲ្យអ្នកថ្មី', async () => {
        let reply!: () => void;
        const life = await half(call => call > 1 ? { ok: true, docs: [], now: Date.now(), seq: 5 } : new Promise(resolve => { reply = () => resolve({ ok: true, docs: [], now: Date.now(), seq: 5 }); }));
        await until(() => !!reply);
        expect(life.rows().map(row => row.opId)).toEqual(['operation_b_sweep_0001']);
        life.db.setAuthed(true, SCOPE + '-other'); reply();
        await life.settle();
        expect([life.notes.length, retiredOf(life)]).toEqual([1, []]);
        life.close();
    });

    /** ចម្លើយដំបូងបាត់តាមផ្លូវ ហើយការសាកម្ដងទៀតត្រូវបដិសេធដោយមូលហេតុដែលមិនបញ្ជាក់អ្វី */
    async function unclear(name: string) {
        let calls = 0;
        const life = supabaseLife({ rows: docsOf(writes[name]), write: fn => {
            if (fn === 'zoe_purge_status_v1') throw new SbRpcError('statement timeout', '57014', 500, '');
            if (++calls === 1) throw new SbNetworkError('reply lost');
            if (calls === 2) throw new SbRpcError('statement timeout', '57014', 500, '');
            return { ok: true, docs: [], now: Date.now(), seq: 5 };
        } });
        await life.settle();
        let verdict = '';
        void life.attempt(writes[name]).then(answer => { verdict = answer; });
        await until(() => verdict !== '');
        calls = 2;
        const seen = [verdict, life.state().blocked, life.rows().length], later = life.attempt(next);
        await life.settle();
        return { life, seen: [...seen, await later] };
    }
    it.each([...PLAIN, 'historyRow'])('%s ៖ កំពុងប្រើ · មិនដឹងលទ្ធផល ➜ អ្នកហៅដឹង ហើយមានតែជួរគ្មានអ្នកសម្រេចទេ ដែលចាក់សោ', async (name) => {
        const { life, seen } = await unclear(name);
        expect(seen).toEqual(['unknown:write_recovery_pending', ...(HELD.includes(name) ? [1, 1, REFUSED] : [0, 0, 'sent'])]);
        expect(retiredOf(life)).toEqual([]);
        life.close();
    });
    it.each([...LEDGER, 'statsAdjust'])('%s ៖ កំពុងប្រើ · មិនដឹងលទ្ធផល ➜ អ្នកហៅដឹង ហើយបើកលើកក្រោយ ជួរមានអ្នកសម្រេចមិនចាក់សោ', async (name) => {
        const { life, seen } = await unclear(name);
        expect(seen).toEqual(['unknown:disconnect', 0, 1, 'sent']);
        life.close();
        expect(await reopened(supabaseLife({ rows: docsOf(writes[name]) }))).toEqual(HELD.includes(name) ? LOCKED : FREE);
    });

    it.each([['adapter គ្មានច្បាប់អ្នកសម្រេច', (row: any) => ({ ...row, stage: 'unresolved', awaitingRecovery: true, sentAfter: 0 }), { owned: false }],
        ['ជួរជំនាន់ចាស់ (គ្មាន writeProtocol)', (row: any) => { const { writeProtocol: _old, ...rest } = row; return { ...rest, stage: 'sent' }; }, {}],
        ['ហាងផ្សេងលើ Server', (row: any) => ({ ...row, stage: 'unresolved', awaitingRecovery: true, sentAfter: 0 }), { tenant: 'other' }]])('%s ➜ នៅចាក់សោ', async (_name, change, options) => {
        await left('supabase', writes.rate, change);
        const life = supabaseLife(options);
        await life.settle();
        expect([life.state().blocked, life.rows().length, life.sent.length, retiredOf(life).length]).toEqual([1, 1, 0, 0]);
        life.close();
    });

    it('purge ៖ បរិបទខុស (hash) ➜ នៅចាក់សោ', async () => {
        await left('supabase', writes.purge, row => ({ ...row, purgeHash: 'f'.repeat(64) }));
        expect(await reopened(supabaseLife())).toEqual(LOCKED);
    });
    it('purge ៖ Server បញ្ជាក់ថាចប់ ➜ បិទធម្មតា មិនរាប់ជាដកចេញ', async () => {
        const row = await left('supabase', writes.purge), life = supabaseLife({ write: fn => fn === 'zoe_purge_status_v1' ? purgeAnswer(row, 'applied') : { ok: true, docs: [], now: Date.now(), seq: 5 } });
        expect(await reopened(life)).toEqual(FREE);
        expect(retiredOf(life)).toEqual([]);
    });
});
