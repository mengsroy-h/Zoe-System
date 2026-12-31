import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as clock from '../../../../ZoeW/src/core/clock';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { scanRegistryOwner } from '../../../../ZoeW/src/domain/scan-protocol';
import { SCAN_QUEUE_MODE, scanQueueState, settleLateScanAnswer } from '../../../../ZoeW/src/features/scan-queue';
import { SCAN_COMMIT_NOT_STARTED, scanVerdictAt } from '../../../../ZoeW/src/features/scan-action';
import { EVIDENCE_RETENTION_MS } from '../../../../ZoeW/src/services/evidence-retention';
import { DB_OP_TIMEOUT_MS } from '../../../../ZoeW/src/services/network';
import {
    SCAN_EVIDENCE_DROP_CODES_MAX, SCAN_RECOVERY_AFTER_FAILURE_MS, claimScanOperation, commitScanBatchOnServer, resolveRetainedScanEvidence, resumePendingScanOperations
} from '../../../../ZoeW/src/services/scan-operation';
import { SCAN_EVIDENCE_LOCK_PREFIX, finishPendingScan, pendingScanScope, preparePendingScan, releasePendingScan, warnPendingScans } from '../../../../ZoeW/src/services/scan-pending';
import { BIRTH, CODE, DAY, H, M, MONTH, OPS, PENDING, PHONE, R, ROW, closeBench, createBench, type Bench } from './helpers/scan-operation-bench';

/**
 * ការស្តារការស្កេនដែលជាប់ ៖ ស្វ័យប្រវត្តិ (`resumePendingScanOperations()`) និងផ្លូវចេញរបស់ម្ចាស់ (`resolveRetainedScanEvidence()`)។
 * ប្រាក់បូកតែពេល Server បញ្ជាក់ ហើយភស្តុតាងបាត់តែពេលផ្ទៀងចប់ ឬម្ចាស់បញ្ជា។
 */
let bench: Bench;
const opPath = (id: string) => OPS + '/' + id;
const SEEDED = [[10, 4, 2], [10, 4, 2]], ADDED = [[15.5, 5.25, 3], [15.5, 5.25, 3]];
beforeEach(() => { bench = createBench(); (window as any).ZoeErrors = { capture: vi.fn() }; });
afterEach(closeBench);
const phase = (id: string) => bench.evidence(id)?.phase;
/** ការស្កេនដែល App បិទមុនចប់ */
const orphan = (change: any = {}) => { const handle = bench.start(change); releasePendingScan(handle); return handle; };
const gate = () => { let open!: () => void; const wait = new Promise<void>(resolve => { open = resolve; }); return { wait, open }; };
const captured = () => (window as any).ZoeErrors.capture.mock.calls.filter((call: any[]) => call[1]?.context === 'resolveRetainedScanEvidence').map((call: any[]) => call[1]);
const done = (finished: number, dropped: number, kept: number) => ({ status: 'done', finished, dropped, kept });

describe('resumePendingScanOperations ៖ តាមស្ថានភាពលើ Server', () => {
    it('គ្មាន operation (Firebase) ➜ HOLD មិនសរសេរ', async () => {
        const { record } = orphan(); await resumePendingScanOperations();
        expect([phase(record.id), bench.writes]).toEqual(['hold', []]);
    });

    it.each([['operation តម្លៃខុស', { cod: 9 }], ['operation របស់គណនីផ្សេង', { actorUid: 'other' }]])('%s ➜ HOLD', async (_name, change) => {
        const handle = orphan(); bench.memory.put(opPath(handle.record.id), bench.operation(handle, change)); await resumePendingScanOperations();
        expect([phase(handle.record.id), bench.writes]).toEqual(['hold', []]);
    });

    it.each([['admitted', {}], ['cancelled', { phase: 'cancelled' }]])('%s ➜ បោះបង់ ហើយប្រាប់', async (_name, change) => {
        const handle = orphan(); bench.memory.put(opPath(handle.record.id), bench.operation(handle, change)); await resumePendingScanOperations();
        expect([phase(handle.record.id), bench.memory.get(opPath(handle.record.id)).phase]).toEqual([undefined, 'cancelled']);
        expect(bench.toasts.filter(text => text.includes('មិនបានរក្សាទុក'))).toHaveLength(1);
    });

    it('committed ➜ បិទភស្តុតាង មិនប៉ះប្រាក់', async () => {
        const handle = orphan(), { wanted } = await bench.staged(handle); bench.memory.put(opPath(wanted.id), { ...wanted, phase: 'committed' }); await resumePendingScanOperations();
        expect([phase(wanted.id), bench.money(), bench.writes, bench.toasts]).toEqual([undefined, SEEDED, [], []]);
    });

    it('prepared ៖ ជួរដាក់រួច ➜ បូកប្រាក់ម្តង', async () => {
        const handle = orphan(), { wanted } = await bench.staged(handle); await resumePendingScanOperations(); await resumePendingScanOperations();
        expect([phase(wanted.id), bench.money(), bench.memory.get(opPath(wanted.id)).phase]).toEqual([undefined, ADDED, 'committed']);
        expect(bench.count(H + '/' + ROW)).toBe(1);
    });

    it.each([['គ្មានជួរ', null], ['ជួរគ្មានសញ្ញា', { id: ROW, barcodes: [] }]])('prepared ៖ %s ➜ បោះបង់', async (_name, row) => {
        const handle = orphan(), { wanted } = await bench.staged(handle); bench.memory.put(H + '/' + ROW, row); await resumePendingScanOperations();
        expect([phase(wanted.id), bench.money(), bench.memory.get(opPath(wanted.id)).phase, bench.memory.get(R + '/' + CODE)]).toEqual([undefined, SEEDED, 'cancelled', null]);
    });

    describe('prepared មិនទាន់ដាក់ជួរ ហើយជួរភ្ញៀវនោះកំពុងរង់ចាំការស្កេនផ្សេង (A846)', () => {
        const theirs = (): any => ({ id: ROW, phone: PHONE, scanDate: DAY, isClosed: false, count: 1, cod: 1, dod: 0, barcodes: [{ code: 'THEIRS001', cod: 1, dod: 0, scanIntent: 'scan_' + '1'.repeat(32) }],
            scanPending: { intent: 'scan_' + '1'.repeat(32), actorUid: 'other', code: 'THEIRS001', birth: BIRTH, slot: '0', payloadHash: 'a'.repeat(64) } });
        const seed = async () => { const handle = orphan({ mode: SCAN_QUEUE_MODE }), { wanted } = await bench.staged(handle), row = theirs(); bench.memory.put(H + '/' + ROW, row); return { wanted, row }; };
        const freed = (id: string, row: any) => expect([phase(id), bench.memory.get(opPath(id)).phase, bench.memory.get(PENDING + '/' + id), bench.memory.get(R + '/' + CODE), bench.memory.get(H + '/' + ROW), bench.money(), scanQueueState.rows.map((item: any) => item.code)])
            .toEqual([undefined, 'cancelled', null, null, row, SEEDED, [CODE]]);

        it('ការស្តារ ➜ បោះបង់ ដោះសោ Barcode កញ្ចប់ត្រឡប់មកជួរ «📥» មិនប៉ះជួរភ្ញៀវ', async () => { const { wanted, row } = await seed(); await resumePendingScanOperations(); freed(wanted.id, row); });
        it('ម្ចាស់ចេញ ➜ បញ្ចប់ដូចគ្នា មិនលុបភស្តុតាងទុក Barcode ជាប់សោ', async () => { const { wanted, row } = await seed(); expect([await resolveRetainedScanEvidence(), captured()]).toEqual([done(1, 0, 0), []]); freed(wanted.id, row); });
    });

    it('prepared ៖ កញ្ចប់នេះក្នុងជួរ តែជួរកាន់សញ្ញាផ្សេង ➜ HOLD មិនបោះបង់', async () => {
        const handle = orphan(), { wanted, row } = await bench.staged(handle);
        bench.memory.put(H + '/' + ROW, { ...row, scanPending: { ...row.scanPending, intent: 'scan_' + '1'.repeat(32) } }); await resumePendingScanOperations();
        expect([phase(wanted.id), bench.money(), bench.memory.get(opPath(wanted.id)).phase]).toEqual(['hold', SEEDED, 'prepared']);
    });

    it('អានដាច់ ➜ ភស្តុតាងនៅ ហើយការស្កេនបន្ទាប់នៅតែស្តារ', async () => {
        const first = orphan(), second = orphan({ code: 'BENCH0002' });
        bench.memory.put(opPath(second.record.id), bench.operation(second));
        bench.hooks.read = path => { if (path === opPath(first.record.id)) throw new Error('offline'); };
        await resumePendingScanOperations();
        expect([phase(first.record.id), phase(second.record.id)]).toEqual(['hold', undefined]);
    });
});

describe('resumePendingScanOperations ៖ អ្វីដែលមិនត្រូវប៉ះ', () => {
    it('ការស្កេនដែលកំពុងរត់ក្នុងផ្ទាំងនេះ', async () => {
        const live = bench.start(); await resumePendingScanOperations();
        expect([phase(live.record.id), bench.reads]).toEqual(['claim-pending', []]);
    });

    it('ការស្កេនដែលកំពុងរត់ក្នុងផ្ទាំងផ្សេង (Web Lock) ➜ មិនអាន', async () => {
        const { record } = orphan();
        Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: async (_name: string, _options: any, run: any) => run(null) } });
        await resumePendingScanOperations();
        expect([phase(record.id), bench.reads]).toEqual(['claim-pending', []]);
    });

    it('ភស្តុតាងខូច ➜ រំលង តែការស្កេនបន្ទាប់នៅតែស្តារ', async () => {
        const broken = orphan(), good = orphan({ code: 'BENCH0002' });
        const key = Object.keys(localStorage).find(name => name.includes(broken.record.id) && name.endsWith(':prepared'))!; localStorage.setItem(key, '{}');
        bench.memory.put(opPath(good.record.id), bench.operation(good)); await resumePendingScanOperations();
        expect([bench.count(opPath(broken.record.id)), phase(good.record.id)]).toEqual([0, undefined]);
    });

    it('ភស្តុតាងដែលមិនអាចក្លាយជា operation (COD មិនមែនសេន) ➜ រំលង តែបន្ទាប់នៅតែស្តារ', async () => {
        const odd = preparePendingScan('ODD000001', 0.001, 0, BIRTH, 'direct', 2); releasePendingScan(odd);
        const good = orphan({ code: 'BENCH0002' }); bench.memory.put(opPath(good.record.id), bench.operation(good)); await resumePendingScanOperations();
        expect([bench.count(opPath(odd.record.id)), phase(odd.record.id), phase(good.record.id)]).toEqual([0, 'prepared', undefined]);
    });

    it.each([
        ['គ្មានគណនី', () => { (firebaseState.auth as any).currentUser = null; }], ['គ្មាន database', () => { firebaseState.db = null as any; }], ['គ្មាន SDK', () => { firebaseState.fb = null as any; }],
        ['កំពុងប្តូរហាង', () => { appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://other-shop.firebaseio.com' })); }]
    ])('%s ➜ មិនអាន', async (_name, change) => {
        const auth = firebaseState.auth as any, user = auth.currentUser; orphan(); change(); await resumePendingScanOperations();
        auth.currentUser = user;
        expect([bench.reads, bench.writes]).toEqual([[], []]);
    });
});

describe('resumePendingScanOperations ៖ ម្តងមួយ', () => {
    it('ហៅស្ទួនពេលកំពុងរត់ ➜ មិនអានស្របគ្នា តែរត់ម្តងទៀតក្រោយចប់', async () => {
        vi.useRealTimers(); vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(BIRTH + 1000);
        const handle = orphan(), hold = gate(); bench.hooks.read = async (_path, turn) => { if (turn === 1) await hold.wait; };
        const first = resumePendingScanOperations(); await vi.advanceTimersByTimeAsync(1);
        await resumePendingScanOperations();
        expect(bench.reads).toHaveLength(1);
        hold.open(); await first;
        expect([phase(handle.record.id), bench.reads.length]).toEqual(['hold', 1]);
        bench.memory.put(opPath(handle.record.id), bench.operation(handle));
        await vi.advanceTimersByTimeAsync(SCAN_RECOVERY_AFTER_FAILURE_MS - 1); expect(bench.reads).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(5); expect(phase(handle.record.id)).toBeUndefined();
        const total = bench.reads.length; await vi.advanceTimersByTimeAsync(5 * SCAN_RECOVERY_AFTER_FAILURE_MS);
        expect(bench.reads).toHaveLength(total);
    });

    it('ចូលគណនីវិញកណ្តាលការស្តារ ➜ វេនថ្មីចាប់ផ្តើមបាន ហើយវេនចាស់ឈប់', async () => {
        const first = orphan(), second = orphan({ code: 'BENCH0002' }), hold = gate();
        for (const handle of [first, second]) bench.memory.put(opPath(handle.record.id), bench.operation(handle));
        bench.hooks.read = async (_path, turn) => { if (turn === 1) await hold.wait; };
        const old = resumePendingScanOperations(); await bench.flush(3);
        bench.signIn(); bench.hooks.read = undefined;
        await resumePendingScanOperations();
        expect([phase(first.record.id), phase(second.record.id)]).toEqual([undefined, undefined]);
        const reads = bench.reads.length; hold.open(); await old;
        expect(bench.reads).toHaveLength(reads);
    });

    it.each([['ការស្តារ', () => resumePendingScanOperations()], ['ផ្លូវចេញម្ចាស់', () => resolveRetainedScanEvidence()]])('%s ចាស់ចប់ក្រោយចូលគណនីវិញ ➜ មិនបើកផ្លូវឲ្យការស្តារពីររត់ស្របគ្នា', async (_name, run) => {
        orphan(); orphan({ code: 'BENCH0002' }); const old = gate(), fresh = gate(); bench.hooks.read = () => old.wait as any; const first = run(); await bench.flush(3);
        bench.signIn(); bench.hooks.read = () => fresh.wait as any; const second = resumePendingScanOperations(); await bench.flush(3); const reads = bench.reads.length;
        old.open(); await first; void resumePendingScanOperations(); await bench.flush(5); expect(bench.reads).toHaveLength(reads);
        fresh.open(); await second;
    });

    it('ចប់ហើយ ➜ ចំនួនភស្តុតាងនៅសល់លើអេក្រង់ត្រូវធ្វើបច្ចុប្បន្នភាព', async () => {
        const handle = orphan(); bench.memory.put(opPath(handle.record.id), bench.operation(handle)); warnPendingScans(); expect(viewState.scanEvidenceRetained).toBe(1);
        await resumePendingScanOperations(); expect(viewState.scanEvidenceRetained).toBe(0);
    });

    it('ការស្កេនដំបូងយឺតជានិច្ច ➜ លើកក្រោយចាប់ពីការស្កេនបន្ទាប់ មិនឲ្យវារង់ចាំរហូត', async () => {
        vi.useRealTimers(); vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(BIRTH + 1000);
        orphan(); orphan({ code: 'BENCH0002' }); const [first, second] = bench.journal().list(pendingScanScope()).map(row => row.id);
        const later = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); }), step = DB_OP_TIMEOUT_MS * 0.7; bench.memory.put(opPath(first), bench.operation({ record: bench.evidence(first) } as any));
        bench.hooks.read = async path => { if (path !== opPath(first)) return; const last = bench.count(path) % 2 === 0; await later(step); if (last) throw new Error('offline'); };
        const slow = resumePendingScanOperations(); await vi.advanceTimersByTimeAsync(3 * DB_OP_TIMEOUT_MS); await slow;
        expect([bench.count(opPath(first)), bench.count(opPath(second))]).toEqual([2, 0]);
        void resumePendingScanOperations(); await vi.advanceTimersByTimeAsync(0); expect(bench.count(opPath(second))).toBe(1); await vi.advanceTimersByTimeAsync(3 * DB_OP_TIMEOUT_MS);
    });

    it.each([['Supabase', true], ['Firebase', false]])('%s ៖ ការស្កេនដែលបិទភស្តុតាងរួច ពេលវេនស្តាររង់ចាំការស្កេនមុន ➜ មិនសរសេរ ឬអានអ្វីឲ្យវាលើ Server', async (_name, supabase) => {
        if (supabase) (bench.sdk as any).commitScanOperations = async () => null;
        orphan(); const live = bench.start({ code: 'BENCH0002' }), path = opPath(live.record.id);
        bench.hooks.read = () => { finishPendingScan(live, 'not-started'); }; bench.hooks.update = (_path, patch) => patch[path]?.phase === 'cancelled' ? 'lost' : undefined;
        await resumePendingScanOperations();
        expect([bench.count(path), bench.memory.get(path), bench.memory.get(PENDING + '/' + live.record.id), phase(live.record.id)]).toEqual([0, null, null, undefined]);
    });

    it('ចូលគណនីវិញ ➜ វេនចាស់មិនស្តារការស្កេនបន្ទាប់', async () => {
        const first = orphan(), second = orphan({ code: 'BENCH0002' }), hold = gate(), ids = [first.record.id, second.record.id];
        bench.hooks.read = async (_path, turn) => { if (turn === 1) await hold.wait; };
        const old = resumePendingScanOperations(); await bench.flush(3); expect(bench.reads).toHaveLength(1);
        bench.signIn(); hold.open(); await old;
        expect(bench.reads).toHaveLength(1);
        expect(ids.map(phase)).toEqual(['claim-pending', 'claim-pending']);
    });

    it('ផុតម៉ោងកណ្តាលជួរ ➜ វេនបន្ទាប់ចាប់ពីការស្កេនបន្ទាប់ មិនមែនការស្កេនដែលជាប់', async () => {
        vi.useRealTimers(); vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(BIRTH + 1000);
        const all = ['BENCH0001', 'BENCH0002', 'BENCH0003'].map(code => orphan({ code })), order = bench.journal().list(pendingScanScope()).map(row => row.id);
        for (const handle of all) bench.memory.put(opPath(handle.record.id), bench.operation(handle));
        bench.hooks.update = (_path, patch) => Object.keys(patch)[0] === opPath(order[0]) ? new Promise(() => {}) : undefined;
        const first = resumePendingScanOperations(); await vi.advanceTimersByTimeAsync(20000); await first;
        expect(order.map(phase)).toEqual(['claim-pending', 'claim-pending', 'claim-pending']);
        const second = resumePendingScanOperations(); await vi.advanceTimersByTimeAsync(100); await second;
        expect(order.map(phase)).toEqual(['claim-pending', undefined, undefined]);
    });

    it('Supabase ៖ ផ្ញើដាច់ ➜ ការស្តាររត់ក្រោយ 1 វិនាទី លើ session ដដែលប៉ុណ្ណោះ', async () => {
        vi.useRealTimers(); vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(BIRTH + 1000);
        let made = 0; const change = (run?: () => void) => async () => { orphan({ code: 'SENT' + ++made }); (bench.sdk as any).commitScanOperations = async () => { throw new Error('offline'); };
            await expect(commitScanBatchOnServer(firebaseState.db, [])).rejects.toThrow('offline'); run?.(); await vi.advanceTimersByTimeAsync(SCAN_RECOVERY_AFTER_FAILURE_MS + 5); return bench.reads.splice(0).length; };
        expect(await change()()).toBeGreaterThan(0);
        expect(await change(() => { firebaseState.authGeneration++; })()).toBe(0);
        expect(await change(() => { firebaseState.db = { ...(firebaseState.db as any) }; })()).toBe(0);
        expect(await change(() => { firebaseState.fb = { ...(firebaseState.fb as any) }; })()).toBe(0);
        await resumePendingScanOperations(); expect(bench.reads.length).toBeGreaterThan(0);
    });
});

describe('commitScanBatchOnServer', () => {
    it('SDK គ្មានមុខងារ ឬគ្មានចម្លើយ ➜ null · មានចម្លើយ ➜ ប្រគល់តាម', async () => {
        expect(await commitScanBatchOnServer(firebaseState.db, [])).toBeNull();
        const answer = { ok: true }, send = vi.fn(async () => answer as any); (bench.sdk as any).commitScanOperations = send; const current = () => true, items: any[] = [{ opId: 'x' }];
        expect(await commitScanBatchOnServer(firebaseState.db, items, current)).toBe(answer);
        expect(send.mock.calls).toEqual([[firebaseState.db, items, current]]);
        send.mockResolvedValueOnce(undefined); expect(await commitScanBatchOnServer(firebaseState.db, items)).toBeNull();
        firebaseState.fb = null as any; expect(await commitScanBatchOnServer(firebaseState.db, items)).toBeNull();
    });

    /** ⛔ ចម្លើយដែលខ្វះជួរ មិនមែន «មិនបានធ្វើ» ៖ ដោះសោវា ➜ កញ្ចប់ដែល Server រក្សាទុករួច អាចបូកលុយម្តងទៀត។ */
    it('ចម្លើយមួយបាច់ខ្វះជួរ ➜ កញ្ចប់នោះ «មិនទាន់ដឹង» · ភស្តុតាងនៅ · កញ្ចប់ដែលមានចម្លើយបញ្ចប់ធម្មតា', () => {
        const refused = bench.start({ code: 'SENT1' }), unanswered = bench.start({ code: 'SENT2' });
        const before = phase(unanswered.record.id), answer = { results: [{ opId: refused.record.id, status: 'failed' }] } as any;
        const missing = scanVerdictAt(answer, 1).status;
        expect([['applied', 'replayed', 'taken', 'bad_request'].includes(missing), SCAN_COMMIT_NOT_STARTED.has(missing)]).toEqual([false, false]);
        settleLateScanAnswer([refused, unanswered], answer);
        expect([phase(refused.record.id), phase(unanswered.record.id)]).toEqual([undefined, before]);
        expect(before).toBeTruthy();
    });
});

describe('operation ដែល Server គ្មាន', () => {
    const supabase = () => { (bench.sdk as any).commitScanOperations = async () => null; };

    it('Supabase ៖ ថ្មី ➜ កត់ហើយបោះបង់ (ការពារសំណើយឺត)', async () => {
        supabase(); const { record } = orphan(); await resumePendingScanOperations();
        expect([phase(record.id), bench.memory.get(opPath(record.id)).phase, bench.memory.get(PENDING + '/' + record.id)]).toEqual([undefined, 'cancelled', null]);
    });

    it.each([['ចាស់ជាងរយៈរក្សាទុក', () => { vi.setSystemTime(BIRTH + EVIDENCE_RETENTION_MS); }], ['នាឡិកាមិនទាន់ផ្ទៀង', () => { clock.resetServerClock(); }]])('Supabase ៖ %s ➜ HOLD មិនសរសេរ', async (_name, change) => {
        supabase(); const { record } = orphan(); change(); await resumePendingScanOperations();
        expect([phase(record.id), bench.writes]).toEqual(['hold', []]);
    });

    it('Supabase ៖ នៅសល់ 1ms មុនផុតរយៈ ➜ នៅបោះបង់បាន', async () => {
        supabase(); const { record } = orphan(); vi.setSystemTime(BIRTH + EVIDENCE_RETENTION_MS - 1); await resumePendingScanOperations();
        expect(phase(record.id)).toBeUndefined();
    });

    it('មិនទាន់ផ្ញើអ្វី ហើយចូលគណនីវិញ ➜ បិទដោយមិនសរសេរ (ម្តង)', async () => {
        const handle = bench.start(), hold = gate(); bench.hooks.read = async (_path, turn) => { if (turn === 1) { await hold.wait; throw new Error('offline'); } };
        const claiming = claimScanOperation(handle, CODE); await bench.flush(3); bench.signIn(); hold.open();
        expect(await claiming).toBe('unknown'); releasePendingScan(handle);
        expect(phase(handle.record.id)).toBe('claim-pending');
        const full = vi.spyOn(appLocalStore!, 'setItem').mockImplementation(() => { throw new Error('full'); }); await resumePendingScanOperations(); full.mockRestore();
        expect(phase(handle.record.id)).toBe('claim-pending');
        await resumePendingScanOperations();
        expect([phase(handle.record.id), bench.writes]).toEqual([undefined, []]);
    });

    it('Supabase ៖ មិនទាន់ផ្ញើអ្វី ហើយចូលគណនីវិញ · សំណើបោះបង់មើលទៅដាច់ ➜ ភស្តុតាងនៅ រហូត Server បិទ (A847)', async () => {
        supabase(); const handle = bench.start(), hold = gate(), path = opPath(handle.record.id); bench.hooks.read = async (_path, turn) => { if (turn === 1) { await hold.wait; throw new Error('offline'); } };
        const claiming = claimScanOperation(handle, CODE); await bench.flush(3); bench.signIn(); hold.open(); await claiming; releasePendingScan(handle); bench.hooks.read = undefined;
        let slow: any; bench.hooks.update = (_path, patch, turn) => { if (turn === 1) { slow = patch; return 'lost'; } }; await resumePendingScanOperations();
        expect([phase(handle.record.id), bench.memory.get(path)]).toEqual(['hold', null]);
        for (const [key, value] of Object.entries(slow)) bench.memory.put(key, value);
        await resumePendingScanOperations();
        expect([phase(handle.record.id), bench.memory.get(path).phase, bench.memory.get(PENDING + '/' + handle.record.id)]).toEqual([undefined, 'cancelled', null]);
    });

    it('កត់ថាមិនទាន់ផ្ញើ តែ Server មាន operation ➜ Server សម្រេច', async () => {
        const handle = bench.start(), hold = gate(); bench.hooks.read = async (_path, turn) => { if (turn === 1) { await hold.wait; throw new Error('offline'); } };
        const claiming = claimScanOperation(handle, CODE); await bench.flush(3); bench.signIn(); hold.open(); await claiming; releasePendingScan(handle); bench.hooks.read = undefined;
        bench.memory.put(opPath(handle.record.id), bench.operation(handle)); await resumePendingScanOperations();
        expect([phase(handle.record.id), bench.memory.get(opPath(handle.record.id)).phase]).toEqual([undefined, 'cancelled']);
    });
});

describe('ប្រាប់បុគ្គលិកពេលបោះបង់', () => {
    const held = (scanIntent: string | undefined, code = CODE) => [{ id: 'row', barcodes: [{ code, scanIntent }] }] as any;
    const run = async () => { const handle = orphan({ mode: SCAN_QUEUE_MODE }); bench.memory.put(opPath(handle.record.id), bench.operation(handle)); return handle; };
    const told = () => bench.toasts.filter(text => text.includes('មិនបានរក្សាទុក')).length;

    it('គ្មានការស្កេនផ្សេង ➜ ប្រាប់ ហើយដាក់ត្រឡប់មកជួរ «📥»', async () => {
        await run(); await resumePendingScanOperations();
        expect([told(), scanQueueState.rows.map((row: any) => row.code)]).toEqual([1, [CODE]]);
    });

    it.each(['scanHistory', 'deletedItems'] as const)('កញ្ចប់មានក្នុង %s ដោយការស្កេនផ្សេង ➜ មិនប្រាប់ មិនចូលជួរ', async list => {
        await run(); dataState[list] = held('scan_' + '1'.repeat(32), CODE.toLowerCase()); await resumePendingScanOperations();
        expect([told(), scanQueueState.rows]).toEqual([0, []]);
    });

    it('កញ្ចប់ក្នុងបញ្ជីជារបស់ការស្កេននេះ ឬលេខផ្សេង ➜ នៅតែប្រាប់', async () => {
        const handle = await run(); dataState.scanHistory = held(handle.record.id); dataState.deletedItems = held('x', 'OTHER0001'); await resumePendingScanOperations();
        expect(told()).toBe(1);
    });

    it('បិទភស្តុតាងមិនបាន (ចូលគណនីវិញ) ➜ មិនប្រាប់', async () => {
        const handle = await run(); bench.memory.put(opPath(handle.record.id), bench.operation(handle, { phase: 'cancelled' }));
        const full = vi.spyOn(appLocalStore!, 'setItem').mockImplementation(() => { throw new Error('full'); }); await resumePendingScanOperations(); full.mockRestore();
        expect([told(), scanQueueState.rows]).toEqual([0, []]);
    });
});

describe('resolveRetainedScanEvidence ៖ ផ្លូវចេញរបស់ម្ចាស់', () => {
    it.each([
        ['គ្មានគណនី', () => { (firebaseState.auth as any).currentUser = null; }], ['គ្មាន database', () => { firebaseState.db = null as any; }], ['គ្មាន SDK', () => { firebaseState.fb = null as any; }],
        ['ដាច់បណ្តាញ', () => { firebaseState.isDatabaseConnected = false; }],
        ['កំពុងប្តូរហាង', () => { appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://other-shop.firebaseio.com' })); }]
    ])('%s ➜ unavailable មិនលុប', async (_name, change) => {
        const { record } = orphan(), auth = firebaseState.auth as any, user = auth.currentUser; change();
        expect(await resolveRetainedScanEvidence()).toEqual({ status: 'unavailable', finished: 0, dropped: 0, kept: 0 });
        auth.currentUser = user;
        expect([Object.keys(localStorage).some(key => key.includes(record.id)), bench.reads]).toEqual([true, []]);
    });

    it('ការស្តារកំពុងរត់ ➜ busy · ចប់ហើយ ➜ ធ្វើបាន', async () => {
        const { record } = orphan(), hold = gate(); bench.hooks.read = async (_path, turn) => { if (turn === 1) await hold.wait; };
        const running = resumePendingScanOperations(); await bench.flush(3);
        expect(await resolveRetainedScanEvidence()).toEqual({ status: 'busy', finished: 0, dropped: 0, kept: 0 });
        hold.open(); await running;
        expect([await resolveRetainedScanEvidence(), phase(record.id)]).toEqual([done(0, 1, 0), undefined]);
    });

    it('ផ្លូវចេញកំពុងរត់ ➜ ការស្តារមិនអានស្របគ្នា', async () => {
        orphan(); orphan({ code: 'BENCH0002' }); const hold = gate(); bench.hooks.read = async (_path, turn) => { if (turn === 1) await hold.wait; };
        const running = resolveRetainedScanEvidence(); await bench.flush(3); await resumePendingScanOperations();
        expect(bench.reads).toHaveLength(1);
        hold.open(); expect(await running).toEqual(done(0, 2, 0));
        const before = bench.reads.length; orphan({ code: 'BENCH0003' }); await resumePendingScanOperations();
        expect(bench.reads.length).toBeGreaterThan(before);
    });

    it('អានកន្លែងរក្សាទុកមិនបាន ➜ unreadable ហើយលើកក្រោយធ្វើបាន', async () => {
        orphan(); const broken = vi.spyOn(appLocalStore!, 'key').mockImplementation(() => { throw new Error('blocked'); });
        expect(await resolveRetainedScanEvidence()).toEqual({ status: 'unreadable', finished: 0, dropped: 0, kept: 0 });
        broken.mockRestore(); expect(await resolveRetainedScanEvidence()).toEqual(done(0, 1, 0));
    });

    it('គ្មានភស្តុតាង ➜ គ្មានអ្វីត្រូវធ្វើ គ្មានរបាយការណ៍', async () => {
        expect([await resolveRetainedScanEvidence(), captured(), bench.reads]).toEqual([done(0, 0, 0), [], []]);
    });

    it('Server បញ្ចប់បាន ➜ finished មិនលុប គ្មានរបាយការណ៍', async () => {
        const a = orphan(), b = orphan({ code: 'BENCH0002' }), { wanted } = await bench.staged(a); bench.memory.put(opPath(b.record.id), bench.operation(b));
        expect(await resolveRetainedScanEvidence()).toEqual(done(2, 0, 0));
        expect([bench.money(), bench.memory.get(opPath(wanted.id)).phase, phase(wanted.id), phase(b.record.id), captured()]).toEqual([ADDED, 'committed', undefined, undefined, []]);
        expect(viewState.scanEvidenceRetained).toBe(0);
    });

    it('Server គ្មាន · ខុសរូបរាង · ជាប់ prepared ➜ លុប ហើយរាយការណ៍ស្ថានភាព Server ម្តង', async () => {
        const none = orphan(), odd = orphan({ code: 'BENCH0002' }), stuck = orphan({ code: 'BENCH0003' });
        bench.memory.put(opPath(odd.record.id), { bad: 1 });
        const wanted = await bench.prepared(stuck); bench.memory.put(opPath(wanted.id), wanted); bench.memory.put(H + '/' + ROW, { id: ROW, barcodes: [{ code: 'BENCH0003', scanIntent: wanted.id }], scanPending: { intent: 'other' } });
        expect(await resolveRetainedScanEvidence()).toEqual(done(0, 3, 0));
        const [report, ...more] = captured(); expect(more).toEqual([]);
        expect(report).toMatchObject({ zone: 'money', count: 3, kept: 0 });
        expect(report.codes.split(' · ').sort()).toEqual([CODE, 'BENCH0002', 'BENCH0003']);
        expect(report.phases.split(' · ').sort()).toEqual(['claim-pending/invalid', 'claim-pending/none', 'claim-pending/prepared']);
        expect([none, odd, stuck].map(handle => phase(handle.record.id))).toEqual([undefined, undefined, undefined]);
        expect(bench.memory.get(opPath(wanted.id)).phase).toBe('prepared');
    });

    it('របាយការណ៍កាត់ត្រឹមចំនួនកំណត់ តែរាប់គ្រប់', async () => {
        for (let index = 0; index < SCAN_EVIDENCE_DROP_CODES_MAX + 2; index++) orphan({ code: 'MANY' + String(index).padStart(4, '0') });
        expect(await resolveRetainedScanEvidence()).toEqual(done(0, SCAN_EVIDENCE_DROP_CODES_MAX + 2, 0));
        const [report] = captured(); expect([report.count, report.codes.split(' · ').length, report.phases.split(' · ').length]).toEqual([SCAN_EVIDENCE_DROP_CODES_MAX + 2, SCAN_EVIDENCE_DROP_CODES_MAX, SCAN_EVIDENCE_DROP_CODES_MAX]);
    });

    it('ភស្តុតាងខូច ➜ លុប (គ្មានអ្វីអាចស្តារ) រាយការណ៍ដោយលេខភស្តុតាង', async () => {
        const { record } = orphan(); localStorage.setItem(Object.keys(localStorage).find(name => name.includes(record.id) && name.endsWith(':prepared'))!, '{}');
        expect(await resolveRetainedScanEvidence()).toEqual(done(0, 1, 0));
        expect([captured()[0].codes, bench.count(opPath(record.id))]).toEqual([record.id, 1]);
    });

    it('លេខភស្តុតាងខូចរូប ➜ លុប ដោយមិនយកវាទៅធ្វើផ្លូវអានលើ Server', async () => {
        localStorage.setItem('zoew_scan_evidence_v2:' + encodeURIComponent(pendingScanScope()) + ':bad.id#1:prepared', '{}');
        expect([await resolveRetainedScanEvidence(), bench.reads, bench.journal().list(pendingScanScope())]).toEqual([done(0, 1, 0), [opPath('scan_' + '0'.repeat(32))], []]);
    });

    it('ledger ខែខូច ➜ ទុក (ប្រាក់អាចចូលក្រោយកែ ledger) · កែហើយ ➜ បញ្ចប់', async () => {
        const handle = orphan(), { wanted } = await bench.staged(handle); bench.memory.put(M + '/' + MONTH, { codDollar: -1, dodDollar: 0, totalCount: 0 });
        expect([await resolveRetainedScanEvidence(), captured()]).toEqual([done(0, 0, 1), []]);
        bench.memory.put(M + '/' + MONTH, { codDollar: 10, dodDollar: 4, totalCount: 2 }); await resumePendingScanOperations();
        expect([bench.money(), bench.memory.get(opPath(wanted.id)).phase, phase(wanted.id)]).toEqual([ADDED, 'committed', undefined]);
    });

    describe('Supabase ៖ នាឡិកា Server មិនទាន់ប្រាកដ (ទើបភ្ញាក់ពីដេក) ➜ ទុក មិនលុប (A844)', () => {
        beforeEach(() => { (bench.sdk as any).commitScanOperations = async () => null; });
        const settled = async (id: string) => { firebaseState.serverClockTrusted = true; bench.hooks.read = undefined; await resumePendingScanOperations(); expect([phase(id), bench.memory.get(opPath(id)).phase, scanQueueState.rows.map((item: any) => item.code)]).toEqual([undefined, 'cancelled', [CODE]]); };

        it('មុនចាប់ផ្តើម', async () => {
            const { record } = orphan({ mode: SCAN_QUEUE_MODE }); firebaseState.serverClockTrusted = false;
            expect([await resolveRetainedScanEvidence(), bench.writes, captured()]).toEqual([done(0, 0, 1), [], []]); await settled(record.id);
        });

        it('កណ្តាលការអាន', async () => {
            const { record } = orphan({ mode: SCAN_QUEUE_MODE }); let steady = true; vi.spyOn(clock, 'captureClockOperation').mockImplementation(() => ({ current: () => steady })); bench.hooks.read = () => { steady = false; };
            expect([await resolveRetainedScanEvidence(), bench.writes, captured()]).toEqual([done(0, 0, 1), [], []]); steady = true; await settled(record.id);
        });

        it('Firebase ៖ គ្មាន operation ➜ ម្ចាស់នៅលុបបាន ទោះនាឡិកាមិនប្រាកដ', async () => {
            delete (bench.sdk as any).commitScanOperations; orphan(); firebaseState.serverClockTrusted = false; expect(await resolveRetainedScanEvidence()).toEqual(done(0, 1, 0));
        });
    });

    it('ភស្តុតាងជំនាន់ចាស់ (v1) ➜ លុប', async () => {
        releasePendingScan(preparePendingScan('LEGACY001', 5, 0, BIRTH));
        expect([await resolveRetainedScanEvidence(), Object.keys(localStorage).filter(key => key.startsWith('zoew_scan_evidence'))]).toEqual([done(0, 1, 0), []]);
    });

    it('អានដាច់ម្តង ➜ សាកម្តងទៀត ហើយបញ្ចប់ · ដាច់រហូត ➜ ទុក', async () => {
        const handle = orphan(); bench.memory.put(opPath(handle.record.id), bench.operation(handle));
        bench.hooks.read = (path, turn) => { if (path.startsWith(OPS) && turn === 1) throw new Error('offline'); };
        expect([await resolveRetainedScanEvidence(), phase(handle.record.id)]).toEqual([done(1, 0, 0), undefined]);
        const other = orphan({ code: 'BENCH0002' }); bench.hooks.read = () => { throw new Error('offline'); }; const before = bench.reads.length;
        expect([await resolveRetainedScanEvidence(), phase(other.record.id), bench.reads.length - before, captured()]).toEqual([done(0, 0, 1), 'hold', 2, []]);
        expect(viewState.scanEvidenceRetained).toBe(1);
    });

    it('Server ឆ្លើយច្បាស់ថាមិនអាចបញ្ចប់ ➜ មិនសាកម្តងទៀត', async () => {
        const { record } = orphan();
        expect([await resolveRetainedScanEvidence(), bench.count(opPath(record.id))]).toEqual([done(0, 1, 0), 2]);
    });

    it('ការអានបង្កាន់ដៃមុនលុបដាច់ ➜ ទុក', async () => {
        const { record } = orphan(); bench.hooks.read = (_path, turn) => { if (turn === 2) throw new Error('offline'); };
        expect([await resolveRetainedScanEvidence(), phase(record.id)]).toEqual([done(0, 0, 1), 'hold']);
    });

    it('ការស្តារមួយជាប់យូរ ➜ ទុក ហើយបន្តការស្កេនបន្ទាប់', async () => {
        vi.useRealTimers(); vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(BIRTH + 1000);
        const a = orphan(), b = orphan({ code: 'BENCH0002' }); bench.hooks.read = path => path === opPath(a.record.id) ? new Promise(() => {}) : undefined;
        const running = resolveRetainedScanEvidence(); await vi.advanceTimersByTimeAsync(60000);
        expect([await running, !!phase(a.record.id), phase(b.record.id)]).toEqual([done(0, 1, 1), true, undefined]);
    });

    /** ម្តងមួយ ៖ ការអាន ឬការសរសេរទី k ដាច់ម្តង (ឬដាច់ចាប់ពីទី k រហូត) ក្នុងផ្លូវចេញ */
    describe('បណ្តាញដាច់ពាក់កណ្តាល ➜ មិនលុបភស្តុតាងដែល Server អាចបញ្ចប់ (A844)', () => {
        const cases: [string, (handle: any) => Promise<void> | void, any][] = [
            ['admitted', handle => { bench.memory.put(opPath(handle.record.id), bench.operation(handle)); bench.memory.put(R + '/' + CODE, scanRegistryOwner(bench.operation(handle))); }, { phase: 'cancelled', registry: null, money: [[0, 0, 0], [0, 0, 0]] }],
            ['prepared មិនទាន់ដាក់ជួរ', async handle => { await bench.staged(handle); bench.memory.put(H + '/' + ROW, null); }, { phase: 'cancelled', registry: null, money: SEEDED }],
            ['prepared ដាក់ជួររួច', async handle => { await bench.staged(handle); }, { phase: 'committed', registry: 'mine', money: ADDED }],
            ['prepared ដាក់ជួររួច តែសញ្ញាខែបាត់', async handle => { await bench.staged(handle); bench.memory.put(M + '/' + MONTH, { codDollar: 10, dodDollar: 4, totalCount: 2 }); }, { phase: 'committed', registry: 'mine', money: ADDED }],
            ['Supabase គ្មាន operation', () => { (bench.sdk as any).commitScanOperations = async () => null; }, { phase: 'cancelled', registry: null, money: [[0, 0, 0], [0, 0, 0]] }]
        ];
        const cut = (fails: (step: number) => boolean) => { let step = 0; const drop = () => fails(++step);
            bench.hooks.read = () => { if (drop()) throw new TypeError('Failed to fetch'); }; bench.hooks.update = () => drop() ? 'lost' : undefined; bench.hooks.tx = () => drop() ? 'lost' : undefined; return () => step; };
        const state = (id: string) => ({ phase: bench.memory.get(opPath(id))?.phase, registry: bench.memory.get(R + '/' + CODE) === null ? null : 'mine', money: bench.money() });

        it.each(cases)('%s', async (_name, seed, end) => {
            const run = async (fails: (step: number) => boolean) => { closeBench(); bench = createBench(); (window as any).ZoeErrors = { capture: vi.fn() };
                const { record } = orphan(); await seed({ record }); const steps = cut(fails); const result = await resolveRetainedScanEvidence(); return { record, result, steps: steps() }; };
            const clean = await run(() => false);
            expect([clean.result, state(clean.record.id)]).toEqual([done(1, 0, 0), end]);
            for (let bad = 1; bad <= clean.steps; bad++) {
                const once = await run(step => step === bad);
                expect([bad, once.result, state(once.record.id), phase(once.record.id)]).toEqual([bad, done(1, 0, 0), end, undefined]);
                const down = await run(step => step >= bad);
                expect([bad, down.result.dropped, captured()], 'ដាច់រហូត').toEqual([bad, 0, []]);
                bench.hooks.read = bench.hooks.update = bench.hooks.tx = undefined; await resumePendingScanOperations();
                expect([bad, state(down.record.id), phase(down.record.id)], 'បណ្តាញត្រឡប់មកវិញ').toEqual([bad, end, undefined]);
            }
        });

        it.each(cases)('%s ៖ rules បដិសេធការសរសេរ ➜ ម្ចាស់លុបបាន មិនជាប់រហូត', async (_name, seed) => {
            const { record } = orphan(); await seed({ record }); const refuse = () => { throw Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' }); };
            bench.hooks.update = refuse; bench.hooks.tx = refuse;
            expect(await resolveRetainedScanEvidence()).toEqual(done(0, 1, 0));
            expect(captured()).toHaveLength(1);
        });
    });

    it('ការសរសេរជាប់យូរ ➜ ទុក មិនចាប់ផ្តើមលើកទី ២ ស្របគ្នា ហើយការស្តារបន្ទាប់ក៏មិនប៉ះ', async () => {
        vi.useRealTimers(); vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }); vi.setSystemTime(BIRTH + 1000);
        const { record } = orphan(); bench.memory.put(opPath(record.id), bench.operation({ record } as any)); bench.hooks.update = () => new Promise(() => {});
        const running = resolveRetainedScanEvidence(); await vi.advanceTimersByTimeAsync(60000);
        expect([await running, bench.count(opPath(record.id)), captured()]).toEqual([done(0, 0, 1), 2, []]);
        await resumePendingScanOperations(); expect(bench.count(opPath(record.id))).toBe(2);
    });

    it('ភស្តុតាងដែលផ្ទាំងផ្សេងបញ្ចប់មុនដល់វេន ➜ រាប់ជាបញ្ចប់', async () => {
        orphan(); orphan({ code: 'BENCH0002' }); const [, next] = bench.journal().list(pendingScanScope()).map(row => row.id);
        bench.hooks.read = () => { Object.keys(localStorage).filter(key => key.includes(next)).forEach(key => localStorage.removeItem(key)); };
        expect(await resolveRetainedScanEvidence()).toEqual(done(1, 1, 0));
    });

    it('គ្មានឧបករណ៍រាយការណ៍កំហុស ➜ នៅបញ្ចប់', async () => { orphan(); delete (window as any).ZoeErrors; expect(await resolveRetainedScanEvidence()).toEqual(done(0, 1, 0)); });

    it('ចូលគណនីវិញកណ្តាល ➜ ទុកទាំងអស់ មិនលុប', async () => {
        const all = [orphan(), orphan({ code: 'BENCH0002' })]; bench.hooks.read = () => { firebaseState.authGeneration++; };
        expect([await resolveRetainedScanEvidence(), bench.reads.length]).toEqual([done(0, 0, 2), 1]);
        expect(all.map(handle => phase(handle.record.id))).toEqual(['claim-pending', 'claim-pending']);
        expect(captured()).toEqual([]);
    });

    it('ចូលគណនីវិញពេលអានបង្កាន់ដៃ ➜ មិនលុប', async () => {
        const { record } = orphan(); bench.hooks.read = (_path, turn) => { if (turn === 2) firebaseState.authGeneration++; };
        expect([await resolveRetainedScanEvidence(), phase(record.id)]).toEqual([done(0, 0, 1), 'hold']);
    });

    it('ការស្កេនដែលកំពុងរត់ ➜ មិនរាប់ មិនប៉ះ', async () => {
        const live = bench.start(); orphan({ code: 'BENCH0002' });
        expect([await resolveRetainedScanEvidence(), phase(live.record.id)]).toEqual([done(0, 1, 0), 'claim-pending']);
    });

    describe('Web Lock', () => {
        const lock = (request: any) => Object.defineProperty(navigator, 'locks', { configurable: true, value: request === null ? {} : { request } });

        it('ផ្ទាំងផ្សេងយកសោមុនលុប ➜ ទុក', async () => {
            const { record } = orphan(); let turn = 0; lock(async (_name: string, _options: any, run: any) => run(++turn === 1 ? {} : null));
            expect([await resolveRetainedScanEvidence(), phase(record.id)]).toEqual([done(0, 0, 1), 'hold']);
        });

        it('សោបោះកំហុសមុនលុប ➜ ទុក', async () => {
            const { record } = orphan(); let turn = 0; lock(async (_name: string, _options: any, run: any) => { if (++turn > 1) throw new Error('lock'); return run({}); });
            expect([await resolveRetainedScanEvidence(), phase(record.id)]).toEqual([done(0, 0, 1), 'hold']);
        });

        it('សោទំនេរ ➜ លុប ដោយសោឈ្មោះត្រូវ មិនរង់ចាំ', async () => {
            const { record } = orphan(), asked: any[] = []; lock(async (name: string, options: any, run: any) => { asked.push([name, options]); return run({}); });
            expect([await resolveRetainedScanEvidence(), phase(record.id)]).toEqual([done(0, 1, 0), undefined]);
            expect(asked).toEqual(Array(2).fill([SCAN_EVIDENCE_LOCK_PREFIX + record.id, { ifAvailable: true }]));
        });

        it('browser គ្មានមុខងារសោ ➜ លុបបាន', async () => {
            const { record } = orphan(); lock(null);
            expect([await resolveRetainedScanEvidence(), phase(record.id)]).toEqual([done(0, 1, 0), undefined]);
        });
    });

    it('កន្លែងរក្សាទុកលុបមិនបាន ➜ ទុក', async () => {
        const { record } = orphan(); const blocked = vi.spyOn(appLocalStore!, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
        expect(await resolveRetainedScanEvidence()).toEqual(done(0, 0, 1));
        blocked.mockRestore(); expect(phase(record.id)).toBe('hold');
    });
});

it('សញ្ញាខែ និងថ្ងៃ ៖ ទីតាំងត្រូវគ្នានឹងការស្កេន', () => { expect([DAY.slice(0, 7), M]).toEqual([MONTH, 'zoew_monthly_revenue_cod_dod']); });
