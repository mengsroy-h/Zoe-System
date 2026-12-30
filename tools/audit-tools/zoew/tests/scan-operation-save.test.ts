import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { scanRegistryOwner } from '../../../../ZoeW/src/domain/scan-protocol';
import { cancelScanOperation, claimScanOperation, finalizeScanOperation, resolveRetainedScanEvidence, resumePendingScanOperations, saveScanOperation } from '../../../../ZoeW/src/services/scan-operation';
import { notePendingScan, releasePendingScan } from '../../../../ZoeW/src/services/scan-pending';
import * as historyRefresh from '../../../../ZoeW/src/ui/history-refresh';
import { BIRTH, CLAIMS, CODE, D, DAY, H, M, MONTH, OPS, PENDING, PHONE, R, ROW, closeBench, createBench, type Bench } from './helpers/scan-operation-bench';

/**
 * ផ្លូវរក្សាទុកការស្កេន Firebase v2 ម្តងមួយជំហាន ៖ ដាក់សោ (`claimScanOperation()`) · បោះបង់ (`cancelScanOperation()`) · រក្សាទុក (`saveScanOperation()`) ·
 * បូកប្រាក់ (`finalizeScanOperation()`)។ លក្ខខណ្ឌនីមួយៗមានករណីផ្ទុយ ៖ ប្រាក់បូកម្តងគត់ ឬមិនបូក ហើយភស្តុតាងនៅរហូតផ្ទៀងបាន។
 */
let bench: Bench;
const opPath = (id: string) => OPS + '/' + id;
const NONE = [[0, 0, 0], [0, 0, 0]], SEEDED = [[10, 4, 2], [10, 4, 2]], ADDED = [[15.5, 5.25, 3], [15.5, 5.25, 3]], ONE = [[5.5, 1.25, 1], [5.5, 1.25, 1]];
beforeEach(() => { bench = createBench(); });
afterEach(closeBench);
const lifecycle = (handle: any) => ({ phase: bench.evidence(handle.record.id)?.phase, unsaved: handle.unsaved === true });
const kept = (phase: string) => ({ phase, unsaved: false }), CLOSED_UNSAVED = { phase: undefined, unsaved: true }, CLOSED_SAVED = { phase: undefined, unsaved: false };

describe('claimScanOperation', () => {
    it('ធម្មតា ៖ កត់ operation និងសញ្ញារង់ចាំ រួចយកសោ Barcode', async () => {
        const handle = bench.start();
        expect(await claimScanOperation(handle, CODE)).toBe('claimed');
        expect(bench.memory.get(opPath(handle.record.id))).toEqual(bench.operation(handle));
        expect(bench.memory.get(PENDING + '/' + handle.record.id)).toBe('bench-owner');
        expect(bench.memory.get(R + '/' + CODE)).toEqual(scanRegistryOwner(bench.operation(handle)));
        const witness = bench.updaters[R + '/' + CODE].txOutcomeWitness;
        expect([witness(scanRegistryOwner(bench.operation(handle))), witness(null), witness(true)]).toEqual(['applied', null, null]);
        expect([lifecycle(handle), bench.money()]).toEqual([kept('claim-pending'), NONE]);
    });

    it.each([
        ['កូដផ្សេងពីភស្តុតាង', (handle: any) => claimScanOperation(handle, 'OTHER0001')],
        ['ភស្តុតាងកំណែចាស់ (v1)', (handle: any) => claimScanOperation({ ...handle, record: { ...handle.record, v: undefined } }, CODE)],
        ['ចូលគណនីវិញមុនចាប់ផ្តើម', (handle: any) => { firebaseState.authGeneration++; return claimScanOperation(handle, CODE); }],
        ['ភស្តុតាងដែលតម្លៃខុស', (handle: any) => claimScanOperation({ ...handle, record: { ...handle.record, cod: 0.001 } }, CODE)],
        ['គ្មាន handle', () => claimScanOperation(null as any, CODE)]
    ])('%s ➜ unknown ដោយមិនអាន និងមិនសរសេរ', async (_name, run) => {
        expect(await run(bench.start())).toBe('unknown');
        expect([bench.reads, bench.writes]).toEqual([[], []]);
    });

    it('operation ដដែលមានលើ Server រួច (admitted) ➜ បន្តដោយមិនសរសេរម្តងទៀត', async () => {
        const handle = bench.start(); bench.memory.put(opPath(handle.record.id), bench.operation(handle));
        expect(await claimScanOperation(handle, CODE)).toBe('claimed');
        expect(bench.writes.map(write => write.path)).toEqual([R + '/' + CODE]);
    });

    it('operation លើ Server ៖ cancelled ➜ unknown · committed ➜ claimed · ទាំងពីរមិនប៉ះសោ Barcode', async () => {
        const a = bench.start(), b = bench.start({ code: 'BENCH0002' });
        bench.memory.put(opPath(a.record.id), bench.operation(a, { phase: 'cancelled' }));
        bench.memory.put(opPath(b.record.id), await bench.prepared(b, { phase: 'committed' }));
        expect([await claimScanOperation(a, CODE), await claimScanOperation(b, 'BENCH0002')]).toEqual(['unknown', 'claimed']);
        expect(bench.writes).toEqual([]);
        expect([lifecycle(a), lifecycle(b)]).toEqual([kept('claim-pending'), kept('claim-pending')]);
    });

    it('operation លើ Server តម្លៃខុសពីភស្តុតាង ➜ unknown មិនយកសោ', async () => {
        const handle = bench.start(); bench.memory.put(opPath(handle.record.id), bench.operation(handle, { cod: 9 }));
        expect(await claimScanOperation(handle, CODE)).toBe('unknown');
        expect(bench.writes).toEqual([]);
    });

    it.each([['silent', 'claimed'], ['lost', 'unknown'], ['ignored', 'unknown']] as const)('ការកត់ operation ៖ %s ➜ %s (អានផ្ទៀងវិញ)', async (verdict, answer) => {
        bench.hooks.update = () => verdict;
        const handle = bench.start();
        expect(await claimScanOperation(handle, CODE)).toBe(answer);
        expect(bench.memory.get(R + '/' + CODE) === null).toBe(answer === 'unknown');
        expect(lifecycle(handle)).toEqual(kept('claim-pending'));
    });

    it('នាឡិកាប្តូរក្រោយអាន ➜ មិនកត់ operation', async () => {
        const handle = bench.start(); let steady = true; handle.clock = { current: () => steady };
        bench.hooks.read = path => { if (path.startsWith(OPS)) steady = false; };
        expect(await claimScanOperation(handle, CODE)).toBe('unknown');
        expect([bench.writes, lifecycle(handle)]).toEqual([[], kept('claim-pending')]);
    });

    it('នាឡិកាប្តូរក្រោយកត់ operation ➜ មិនយកសោ Barcode', async () => {
        const handle = bench.start(); let steady = true; handle.clock = { current: () => steady };
        bench.hooks.update = () => { steady = false; };
        expect(await claimScanOperation(handle, CODE)).toBe('unknown');
        expect(bench.writes.map(write => write.kind)).toEqual(['update']);
        expect(bench.updaters).toEqual({});
    });

    it('នាឡិកាប្តូរក្នុង transaction ➜ មិនយកសោ', async () => {
        const handle = bench.start(); let steady = true; handle.clock = { current: () => steady };
        bench.hooks.tx = () => { steady = false; };
        expect(await claimScanOperation(handle, CODE)).toBe('unknown');
        expect(bench.memory.get(R + '/' + CODE)).toBeNull();
    });

    it('Barcode មានម្ចាស់ផ្សេង ➜ taken ៖ បោះបង់ operation ដោះសញ្ញា សោម្ចាស់ចាស់នៅ', async () => {
        const owner = { v: 2, intent: 'scan_' + '1'.repeat(32), actorUid: 'other', birth: 5 }; bench.memory.put(R + '/' + CODE, owner);
        const handle = bench.start();
        expect(await claimScanOperation(handle, CODE)).toBe('taken');
        expect([bench.memory.get(R + '/' + CODE), bench.memory.get(opPath(handle.record.id)).phase, bench.memory.get(PENDING + '/' + handle.record.id)]).toEqual([owner, 'cancelled', null]);
        expect(lifecycle(handle)).toEqual(CLOSED_UNSAVED);
    });

    it('សោជារបស់ operation នេះរួច ➜ claimed', async () => {
        const handle = bench.start(); bench.memory.put(R + '/' + CODE, scanRegistryOwner(bench.operation(handle)));
        expect(await claimScanOperation(handle, CODE)).toBe('claimed');
    });

    it('transaction មិន commit តែសោទទេពេលអានវិញ ➜ unknown មិនបោះបង់', async () => {
        const handle = bench.start(); bench.memory.put(R + '/' + CODE, true);
        bench.hooks.read = path => path === R + '/' + CODE ? { value: null } : undefined;
        expect(await claimScanOperation(handle, CODE)).toBe('unknown');
        expect([bench.memory.get(opPath(handle.record.id)).phase, lifecycle(handle)]).toEqual(['admitted', kept('claim-pending')]);
    });

    it('transaction commit តែអានវិញឃើញម្ចាស់ផ្សេង ➜ unknown មិនបោះបង់', async () => {
        const handle = bench.start(); bench.hooks.read = path => path === R + '/' + CODE ? { value: true } : undefined;
        expect(await claimScanOperation(handle, CODE)).toBe('unknown');
        expect([bench.memory.get(opPath(handle.record.id)).phase, lifecycle(handle)]).toEqual(['admitted', kept('claim-pending')]);
    });

    it('ចូលគណនីវិញកណ្តាល transaction ➜ unknown មិនអានបន្ត', async () => {
        const handle = bench.start(); bench.hooks.tx = () => { firebaseState.authGeneration++; };
        expect(await claimScanOperation(handle, CODE)).toBe('unknown');
        expect(bench.count(R + '/' + CODE)).toBe(0);
    });

    it('ការអានដំបូងដាច់ ➜ មិនទាន់ផ្ញើអ្វី ៖ បិទភស្តុតាង · ការអានក្រោយដាច់ ➜ ទុកភស្តុតាង', async () => {
        const first = bench.start(); bench.hooks.read = () => { throw new Error('offline'); };
        expect([await claimScanOperation(first, CODE), lifecycle(first)]).toEqual(['unknown', CLOSED_UNSAVED]);
        const second = bench.start(); bench.hooks.read = (_path, turn) => { if (turn > 1) throw new Error('offline'); };
        expect([await claimScanOperation(second, CODE), lifecycle(second)]).toEqual(['unknown', kept('claim-pending')]);
    });

    it('handle ដែលបាន claim ម្តងហើយ ➜ ការអានដំបូងដាច់លើកទី ២ មិនបិទភស្តុតាង', async () => {
        const handle = bench.start();
        expect(await claimScanOperation(handle, CODE)).toBe('claimed');
        bench.hooks.read = () => { throw new Error('offline'); };
        expect([await claimScanOperation(handle, CODE), lifecycle(handle)]).toEqual(['unknown', kept('claim-pending')]);
    });

    it('កំពុង claim ទោះផ្ទាំងបានលែង handle ➜ ការស្តារមិនប៉ះ · ចប់ហើយ ➜ ការស្តារធ្វើបាន', async () => {
        const handle = bench.start(); let open!: () => void; const gate = new Promise<void>(resolve => { open = resolve; });
        bench.hooks.read = async (path, turn) => { if (path.startsWith(OPS) && turn === 1) await gate; };
        const claiming = claimScanOperation(handle, CODE); await bench.flush(3);
        releasePendingScan(handle);
        await resumePendingScanOperations();
        expect(bench.count(opPath(handle.record.id))).toBe(1);
        open(); expect(await claiming).toBe('claimed');
        await resumePendingScanOperations();
        expect([bench.memory.get(opPath(handle.record.id)).phase, lifecycle(handle).phase]).toEqual(['cancelled', undefined]);
    });
});

describe('cancelScanOperation', () => {
    const seed = async (change: any = {}) => { const handle = bench.start(), wanted = await bench.prepared(handle, change);
        bench.memory.put(opPath(wanted.id), wanted); bench.memory.put(PENDING + '/' + wanted.id, 'bench-owner'); bench.memory.put(R + '/' + CODE, scanRegistryOwner(wanted)); return { handle, wanted }; };

    it('prepared គ្មានជួរ ➜ បោះបង់ ដោះសញ្ញា និងសោ គោលដៅនៅកត់', async () => {
        const { handle, wanted } = await seed();
        expect(await cancelScanOperation(handle)).toBe(true);
        expect([bench.memory.get(opPath(wanted.id)), bench.memory.get(PENDING + '/' + wanted.id), bench.memory.get(R + '/' + CODE)]).toEqual([{ ...wanted, phase: 'cancelled' }, null, null]);
        expect(lifecycle(handle)).toEqual(CLOSED_UNSAVED);
        expect(bench.toasts.join()).toContain('(' + CODE + ') មិនបានរក្សាទុក');
    });

    it('សោជារបស់អ្នកផ្សេង ➜ មិនប៉ះសោ', async () => {
        const { handle } = await seed(); bench.memory.put(R + '/' + CODE, true);
        expect(await cancelScanOperation(handle)).toBe(true);
        expect(bench.memory.get(R + '/' + CODE)).toBe(true);
    });

    it.each([['cancelled', CLOSED_UNSAVED], ['committed', CLOSED_SAVED]])('លើ Server %s រួច ➜ បិទភស្តុតាងតាមនោះ មិនសរសេរ', async (phase, end) => {
        const { handle } = await seed({ phase });
        expect([await cancelScanOperation(handle), lifecycle(handle), bench.writes]).toEqual([true, end, []]);
    });

    it('ជួរកំពុងកាន់សញ្ញារបស់ operation នេះ ➜ HOLD មិនបោះបង់', async () => {
        const { handle, wanted } = await seed(); bench.memory.put(H + '/' + ROW, { id: ROW, scanPending: { intent: wanted.id } });
        expect([await cancelScanOperation(handle), lifecycle(handle), bench.writes]).toEqual([false, kept('hold'), []]);
    });

    it('ជួរកាន់សញ្ញារបស់ operation ផ្សេង ➜ បោះបង់បាន', async () => {
        const { handle } = await seed(); bench.memory.put(H + '/' + ROW, { id: ROW, scanPending: { intent: 'scan_' + '1'.repeat(32) } });
        expect([await cancelScanOperation(handle), lifecycle(handle)]).toEqual([true, CLOSED_UNSAVED]);
    });

    it('admitted (គ្មានគោលដៅ) ➜ មិនអានជួរ', async () => {
        const handle = bench.start(); bench.memory.put(opPath(handle.record.id), bench.operation(handle));
        expect([await cancelScanOperation(handle), bench.count(new RegExp('^' + H))]).toEqual([true, 0]);
    });

    it.each([['គ្មាន operation', null], ['operation តម្លៃខុស', { cod: 9 }]])('%s ➜ HOLD', async (_name, change) => {
        const handle = bench.start(); if (change) bench.memory.put(opPath(handle.record.id), bench.operation(handle, change));
        expect([await cancelScanOperation(handle), lifecycle(handle), bench.writes]).toEqual([false, kept('hold'), []]);
    });

    it.each([['silent', true, CLOSED_UNSAVED], ['lost', false, kept('hold')], ['ignored', false, kept('hold')]] as const)('ការសរសេរ ៖ %s ➜ %s', async (verdict, answer, end) => {
        const { handle } = await seed(); bench.hooks.update = () => verdict;
        expect([await cancelScanOperation(handle), lifecycle(handle)]).toEqual([answer, end]);
    });

    it('អានវិញឃើញតម្លៃខុស ទោះ cancelled ➜ HOLD', async () => {
        const { handle, wanted } = await seed(); bench.hooks.read = (path, turn) => path === opPath(wanted.id) && turn === 2 ? { value: { ...wanted, phase: 'cancelled', phone: '099' } } : undefined;
        expect([await cancelScanOperation(handle), lifecycle(handle)]).toEqual([false, kept('hold')]);
    });

    it('ចូលគណនីវិញកណ្តាល ➜ មិនសរសេរ និងមិនអានបន្តលើ session ថ្មី', async () => {
        const first = await seed(); bench.hooks.read = path => { if (path === R + '/' + CODE) firebaseState.authGeneration++; };
        expect([await cancelScanOperation(first.handle), bench.writes, bench.memory.get(opPath(first.wanted.id)).phase]).toEqual([false, [], 'prepared']);
        closeBench(); bench = createBench();
        const second = await seed(); bench.hooks.update = () => { firebaseState.authGeneration++; };
        expect([await cancelScanOperation(second.handle), bench.count(opPath(second.wanted.id))]).toEqual([false, 1]);
    });

    it('អានដាច់ ➜ HOLD · ភស្តុតាងប្រើមិនបាន ➜ false ដោយមិនអាន', async () => {
        const { handle } = await seed(); bench.hooks.read = () => { throw new Error('offline'); };
        expect([await cancelScanOperation(handle), lifecycle(handle)]).toEqual([false, kept('hold')]);
        const before = bench.reads.length; firebaseState.authGeneration++;
        expect([await cancelScanOperation(handle), bench.reads.length - before]).toEqual([false, 0]);
    });
});

describe('finalizeScanOperation', () => {
    it('ធម្មតា ៖ ប្រាក់បូកម្តង សញ្ញាជួរ និងសញ្ញារង់ចាំត្រូវដោះ', async () => {
        const handle = bench.start(), { wanted, row } = await bench.staged(handle);
        dataState.scanHistory = [{ id: 'other', scanPending: row.scanPending }, { ...row }] as any;
        expect(await finalizeScanOperation(handle, wanted)).toBe(true);
        expect([bench.money(), bench.memory.get(opPath(wanted.id)).phase, bench.memory.get(PENDING + '/' + wanted.id), bench.memory.get(H + '/' + ROW).scanPending]).toEqual([ADDED, 'committed', null, undefined]);
        expect(dataState.scanHistory.map((item: any) => !!item.scanPending)).toEqual([true, false]);
        expect(lifecycle(handle)).toEqual(CLOSED_SAVED);
    });

    it('ជួរក្នុងម៉ាស៊ីនកាន់សញ្ញារបស់ operation ផ្សេង ➜ មិនដោះ', async () => {
        const handle = bench.start(), { wanted, row } = await bench.staged(handle);
        dataState.scanHistory = [{ ...row, scanPending: { ...row.scanPending, intent: 'scan_' + '1'.repeat(32) } }] as any;
        expect(await finalizeScanOperation(handle, wanted)).toBe(true);
        expect(!!(dataState.scanHistory[0] as any).scanPending).toBe(true);
    });

    it('ជួរដែលទើបអាន (stagedRow) ➜ មិនអានជួរម្តងទៀត', async () => {
        const handle = bench.start(), { wanted, row } = await bench.staged(handle);
        expect([await finalizeScanOperation(handle, wanted, row), bench.count(H + '/' + ROW), bench.money()]).toEqual([true, 0, ADDED]);
    });

    it.each([['ខុសរូបរាង', { count: 2 }], ['មិនទាន់ prepared', { phase: 'committed' }], ['cancelled', { phase: 'cancelled' }]])('operation %s ➜ HOLD ដោយមិនអាន', async (_name, change) => {
        const handle = bench.start(), { wanted } = await bench.staged(handle);
        expect([await finalizeScanOperation(handle, { ...wanted, ...change }), lifecycle(handle), bench.reads]).toEqual([false, kept('hold'), []]);
    });

    it('operation លើ Server តម្លៃខុស ➜ HOLD គ្មានប្រាក់', async () => {
        const handle = bench.start(), { wanted } = await bench.staged(handle); bench.memory.put(opPath(wanted.id), { ...wanted, phone: '099' });
        expect([await finalizeScanOperation(handle, wanted), lifecycle(handle), bench.money()]).toEqual([false, kept('hold'), SEEDED]);
    });

    it('លើ Server committed រួច ➜ បិទភស្តុតាង មិនបូកម្តងទៀត ទោះការអានផ្សេងដាច់', async () => {
        const handle = bench.start(), { wanted } = await bench.staged(handle); bench.memory.put(opPath(wanted.id), { ...wanted, phase: 'committed' });
        bench.hooks.read = path => { if (!path.startsWith(OPS)) throw new Error('offline'); };
        expect([await finalizeScanOperation(handle, wanted), lifecycle(handle), bench.money(), bench.writes]).toEqual([true, CLOSED_SAVED, SEEDED, []]);
    });

    it('លើ Server cancelled ➜ HOLD គ្មានប្រាក់', async () => {
        const handle = bench.start(), { wanted } = await bench.staged(handle); bench.memory.put(opPath(wanted.id), { ...wanted, phase: 'cancelled' });
        expect([await finalizeScanOperation(handle, wanted), lifecycle(handle), bench.money(), bench.writes]).toEqual([false, kept('hold'), SEEDED, []]);
    });

    it.each([H + '/' + ROW, R + '/' + CODE, M + '/' + MONTH, D + '/' + DAY])('ការអាន %s ដាច់ ➜ HOLD គ្មានប្រាក់', async path => {
        const handle = bench.start(), { wanted } = await bench.staged(handle);
        bench.hooks.read = (read, turn) => { if (read === path && turn === 1) throw new Error('offline'); };
        expect([await finalizeScanOperation(handle, wanted), lifecycle(handle), bench.money(), bench.writes]).toEqual([false, kept('hold'), SEEDED, []]);
    });

    it.each([
        ['ជួរបាត់', H + '/' + ROW, null], ['សោ Barcode មានម្ចាស់ផ្សេង', R + '/' + CODE, true], ['សោ Barcode បាត់', R + '/' + CODE, null],
        ['ledger ថ្ងៃខូច', D + '/' + DAY, { codDollar: 'x', dodDollar: 0, totalCount: 0 }], ['ledger ថ្ងៃអវិជ្ជមាន', D + '/' + DAY, { codDollar: 5, dodDollar: 0, totalCount: -1 }],
        ['ledger ថ្ងៃចំនួនមិនគត់', D + '/' + DAY, { codDollar: 5, dodDollar: 0, totalCount: 1.5 }], ['ledger ថ្ងៃជាអក្សរ', D + '/' + DAY, 'x'],
        ['ledger ថ្ងៃចំនួនដល់កំពូល', D + '/' + DAY, { codDollar: 5, dodDollar: 0, totalCount: 9007199254740990 }],
        ['COD ថ្ងៃលើសកម្រិត', D + '/' + DAY, { codDollar: 2 ** 28, dodDollar: 0, totalCount: 1 }], ['DOD ថ្ងៃលើសកម្រិត', D + '/' + DAY, { codDollar: 0, dodDollar: 2 ** 28, totalCount: 1 }],
        ['COD ថ្ងៃលើសកំពូល', D + '/' + DAY, { codDollar: 2 ** 28 + 1, dodDollar: 0, totalCount: 1 }]
    ])('%s ➜ HOLD គ្មានការសរសេរ', async (_name, path, value) => {
        const handle = bench.start(), { wanted } = await bench.staged(handle); bench.memory.put(path, value);
        expect([await finalizeScanOperation(handle, wanted), lifecycle(handle), bench.writes]).toEqual([false, kept('hold'), []]);
    });

    it.each([['COD', { codDollar: 2 ** 28, dodDollar: 0 }], ['DOD', { codDollar: 0, dodDollar: 2 ** 28 }]])('%s ខែលើសកម្រិត ➜ HOLD គ្មានការសរសេរ', async (_name, amounts) => {
        const handle = bench.start(), { wanted } = await bench.staged(handle); const bucket = bench.memory.get(M + '/' + MONTH); bench.memory.put(M + '/' + MONTH, { ...bucket, ...amounts });
        expect([await finalizeScanOperation(handle, wanted), lifecycle(handle), bench.writes]).toEqual([false, kept('hold'), []]);
    });

    it('ledger ថ្ងៃមិនទាន់មាន ➜ ចាប់ពីសូន្យ', async () => {
        const handle = bench.start(), { wanted } = await bench.staged(handle); bench.memory.put(D + '/' + DAY, null);
        expect([await finalizeScanOperation(handle, wanted), bench.money()]).toEqual([true, [[5.5, 1.25, 1], [15.5, 5.25, 3]]]);
    });

    it('សញ្ញាខែបាត់ពីរង្វង់ ➜ ដាក់វាវិញ រួចបូកម្តង', async () => {
        const handle = bench.start(), { wanted } = await bench.staged(handle); bench.memory.put(M + '/' + MONTH, { codDollar: 10, dodDollar: 4, totalCount: 2, op: 'op_other', ops: { op_other: 3 } });
        expect([await finalizeScanOperation(handle, wanted), bench.money(), bench.memory.get(M + '/' + MONTH).op]).toEqual([true, ADDED, wanted.monthToken]);
        expect(bench.memory.get(M + '/' + MONTH).ops).toEqual({ op_other: 3, [wanted.monthToken]: 4 });
        const witness = bench.updaters[M].txOutcomeWitness;
        expect([witness({ [MONTH]: bench.memory.get(M + '/' + MONTH) }), witness({ [MONTH]: {} }), witness({}), witness(null)]).toEqual(['applied', null, null, null]);
    });

    it.each([-1, 2.5, 'x', null, 9007199254740990])('ledger ខែ ៖ ចំនួនកញ្ចប់ %s ➜ HOLD មិនបូកលើវា', async totalCount => {
        const handle = bench.start(), { wanted } = await bench.staged(handle), broken = { codDollar: 10, dodDollar: 4, totalCount, op: wanted.monthToken }; bench.memory.put(M + '/' + MONTH, broken);
        const before = bench.memory.get(M + '/' + MONTH); expect([await finalizeScanOperation(handle, wanted), lifecycle(handle), bench.writes, bench.memory.get(M + '/' + MONTH)]).toEqual([false, kept('hold'), [], before]);
    });

    it('ledger ខែខូច ➜ HOLD មិនជំនួសវា', async () => {
        const handle = bench.start(), { wanted } = await bench.staged(handle), broken = { codDollar: 'x', dodDollar: 0, totalCount: 0, op: wanted.monthToken }; bench.memory.put(M + '/' + MONTH, broken);
        expect([await finalizeScanOperation(handle, wanted), lifecycle(handle), bench.writes, bench.memory.get(M + '/' + MONTH)]).toEqual([false, kept('hold'), [], broken]);
    });

    it('សញ្ញាខែ ៖ ខែដែលមានសញ្ញារួច ➜ មិនប្តូរ · ខែទទេ ឬ root ខូច ➜ ចាប់ពីសូន្យ · ខែខូច ➜ បដិសេធ', async () => {
        const handle = bench.start(), { wanted } = await bench.staged(handle); bench.memory.put(M + '/' + MONTH, { codDollar: 10, dodDollar: 4, totalCount: 2 }); expect(await finalizeScanOperation(handle, wanted)).toBe(true);
        const update = bench.updaters[M], seen = { [MONTH]: { codDollar: 1, dodDollar: 0, totalCount: 1, op: wanted.monthToken } };
        expect(update(seen)).toBe(seen);
        for (const empty of [null, 'abc', { [MONTH]: null }]) { const made = update(empty); expect([Object.keys(made), made[MONTH].codDollar, made[MONTH].op]).toEqual([[MONTH], 0, wanted.monthToken]); }
        expect(update({ [MONTH]: { codDollar: -1, dodDollar: 0, totalCount: 0 } })).toBeUndefined();
    });

    it('ledger ដល់កំពូលគត់ ៖ កញ្ចប់គ្មានប្រាក់នៅចូលបាន · ខែលើសកំពូល ➜ មិនប៉ះ', async () => {
        const free = bench.start({ money: [0, 0] }), { wanted } = await bench.staged(free), top = { codDollar: 2 ** 28, dodDollar: 2 ** 28, totalCount: 1 }; bench.memory.put(D + '/' + DAY, top); bench.memory.put(M + '/' + MONTH, top);
        expect([await finalizeScanOperation(free, wanted), bench.money()]).toEqual([true, [[2 ** 28, 2 ** 28, 2], [2 ** 28, 2 ** 28, 2]]]);
        closeBench(); bench = createBench();
        const over = bench.start({ money: [0, 0] }), next = await bench.staged(over), broken = { codDollar: 2 ** 28 + 1, dodDollar: 0, totalCount: 1 }; bench.memory.put(M + '/' + MONTH, broken);
        expect([await finalizeScanOperation(over, next.wanted), bench.memory.get(M + '/' + MONTH), bench.writes]).toEqual([false, broken, []]);
    });

    it('សញ្ញាខែដាក់បាន តែបាត់ម្តងទៀតមុនបូក ➜ HOLD គ្មានប្រាក់', async () => {
        const handle = bench.start(), { wanted } = await bench.staged(handle); const plain = { codDollar: 10, dodDollar: 4, totalCount: 2 }; bench.memory.put(M + '/' + MONTH, plain);
        bench.hooks.read = (path, turn) => path === M + '/' + MONTH && turn === 3 ? { value: plain } : undefined;
        expect([await finalizeScanOperation(handle, wanted), lifecycle(handle), bench.money()]).toEqual([false, kept('hold'), SEEDED]);
    });

    it.each([['silent', true, ADDED, CLOSED_SAVED], ['lost', false, SEEDED, kept('hold')], ['ignored', false, SEEDED, kept('hold')]] as const)('ការបូកប្រាក់ ៖ %s ➜ %s', async (verdict, answer, money, end) => {
        const handle = bench.start(), { wanted } = await bench.staged(handle); bench.hooks.update = () => verdict;
        expect([await finalizeScanOperation(handle, wanted), bench.money(), lifecycle(handle)]).toEqual([answer, money, end]);
    });

    it('បង្កាន់ដៃតម្លៃខុស ទោះ committed ➜ HOLD', async () => {
        const handle = bench.start(), { wanted } = await bench.staged(handle);
        bench.hooks.read = (path, turn) => path === opPath(wanted.id) && turn === 2 ? { value: { ...wanted, phase: 'committed', phone: '099' } } : undefined;
        expect([await finalizeScanOperation(handle, wanted), lifecycle(handle)]).toEqual([false, kept('hold')]);
    });

    it('ចូលគណនីវិញ ➜ មិនបូកប្រាក់', async () => {
        const handle = bench.start(), { wanted } = await bench.staged(handle);
        bench.hooks.read = path => { if (path === D + '/' + DAY) firebaseState.authGeneration++; };
        expect([await finalizeScanOperation(handle, wanted), bench.money()]).toEqual([false, SEEDED]);
    });
});

describe('saveScanOperation', () => {
    const claimed = async (change: any = {}) => { const handle = bench.start(change); expect(await claimScanOperation(handle, handle.record.barcode!)).toBe('claimed'); return handle; };
    const only = () => { const rows = Object.values(bench.memory.get(H) || {}) as any[]; expect(rows).toHaveLength(1); return rows[0]; };

    it('ធម្មតា ៖ ជួរថ្មី ប្រាក់ម្តង កន្លែងជួរ (row claim) នៅសម្រាប់កញ្ចប់បន្ទាប់', async () => {
        const handle = await claimed();
        expect(await saveScanOperation(handle, PHONE, 'A')).toBe(true);
        expect([bench.money(), lifecycle(handle), dataState.scanHistory.length]).toEqual([ONE, CLOSED_SAVED, 1]);
        expect(only()).toMatchObject({ phone: PHONE, count: 1, isClosed: false });
        expect(bench.memory.get(CLAIMS)).toEqual({ [DAY + '_o_' + PHONE]: only().id });
        expect(bench.options.filter(option => option?.applyLocally !== false)).toEqual([]);
        const stage = bench.updaters[H + '/' + only().id].txOutcomeWitness, prepare = bench.updaters[opPath(handle.record.id)].txOutcomeWitness, saved = bench.memory.get(opPath(handle.record.id));
        expect([stage(null), stage(only()), prepare({ ...saved, phase: 'prepared' }), prepare(saved), prepare(null)]).toEqual([null, null, 'applied', null, null]);
    });

    it('កញ្ចប់ទី ២ លេខដដែល ➜ ចូលជួរដដែល', async () => {
        expect(await saveScanOperation(await claimed(), PHONE, 'A')).toBe(true);
        expect(await saveScanOperation(await claimed({ code: 'BENCH0002' }), PHONE, 'A')).toBe(true);
        expect([only().count, bench.money()]).toEqual([2, [[11, 2.5, 2], [11, 2.5, 2]]]);
        expect(dataState.scanHistory).toHaveLength(1);
    });

    it.each([
        ['គ្មានលេខទូរស័ព្ទ', 'គ្មានលេខ', { phone: 'គ្មានលេខ' }], ['ថ្ងៃផ្សេង', PHONE, { scanDate: '2026-12-23' }], ['ជួរបិទ', PHONE, { isClosed: true }], ['លេខផ្សេង', PHONE, { phone: '099' }]
    ])('ជួរក្នុងម៉ាស៊ីន ៖ %s ➜ មិនចូលរួម បង្កើតជួរថ្មី', async (_name, phone, change) => {
        const old = { id: 'row_old', phone: PHONE, scanDate: DAY, isClosed: false, count: 1, cod: 0, dod: 0, barcodes: [{ code: 'OLD0001', cod: 0, dod: 0, createdAt: BIRTH - 5, isClosed: false }], ...change };
        dataState.scanHistory = [old] as any; bench.memory.put(H + '/row_old', old);
        expect(await saveScanOperation(await claimed(), phone, 'A')).toBe(true);
        expect([bench.memory.get(H + '/row_old').barcodes.length, Object.keys(bench.memory.get(H)).length]).toEqual([1, 2]);
    });

    it('ជួរក្នុងម៉ាស៊ីនដែលត្រូវគ្នា ➜ ចូលរួម ដោយមិនយកកន្លែងជួរ', async () => {
        const old = { id: 'row_old', phone: PHONE, scanDate: DAY, isClosed: false, count: 1, cod: 1, dod: 0, barcodes: [{ code: 'OLD0001', cod: 1, dod: 0, createdAt: BIRTH - 5, isClosed: false }] };
        dataState.scanHistory = [{ id: 'x' }, old] as any; bench.memory.put(H + '/row_old', old);
        expect(await saveScanOperation(await claimed(), PHONE, 'A')).toBe(true);
        expect([only().count, bench.memory.get(CLAIMS), dataState.scanHistory.length, (dataState.scanHistory[1] as any).count]).toEqual([2, null, 2, 2]);
    });

    it('ជួរបិទ ៖ កញ្ចប់បិទពីដើម ចូលជួរបិទ', async () => {
        const at = BIRTH + 5, old = { id: 'row_old', phone: PHONE, scanDate: DAY, isClosed: true, closedAt: at, count: 1, cod: 1, dod: 0, barcodes: [{ code: 'OLD0001', cod: 1, dod: 0, createdAt: BIRTH - 5, isClosed: true, closedAt: at }] };
        dataState.scanHistory = [old] as any; bench.memory.put(H + '/row_old', old);
        expect(await saveScanOperation(await claimed(), PHONE, 'A', at)).toBe(true);
        expect(only()).toMatchObject({ id: 'row_old', count: 2, isClosed: true });
        bench.memory.put(H + '/row_old', null); dataState.scanHistory = [];
        expect(await saveScanOperation(await claimed({ code: 'BENCH0003' }), PHONE, 'A', at)).toBe(true);
        expect(Object.keys(bench.memory.get(CLAIMS))).toEqual([DAY + '_c_' + PHONE]);
    });

    it('ជួរកំពុងមានការងារដែលមិនចប់ (ម៉ាស៊ីន និង Server) ➜ បោះបង់ គ្មានប្រាក់ ជួរនៅដដែល', async () => {
        const busy = { id: 'row_old', phone: PHONE, scanDate: DAY, isClosed: false, barcodes: [{ code: 'OLD0001', createdAt: 1, cod: 0, dod: 0, isClosed: false }], scanPending: { intent: 'x' } };
        dataState.scanHistory = [JSON.parse(JSON.stringify(busy))] as any; bench.memory.put(H + '/row_old', busy);
        const handle = await claimed();
        expect([await saveScanOperation(handle, PHONE, 'A'), lifecycle(handle), bench.money(), bench.memory.get(H)]).toEqual(['unknown', CLOSED_UNSAVED, NONE, { row_old: busy }]);
    }, 10000);

    it('ម៉ាស៊ីនឃើញជួរកំពុងមានការងារ តែ Server គ្មានជួរនោះទៀត ➜ ជួរថ្មី ប្រាក់ម្តង', async () => {
        dataState.scanHistory = [{ id: 'row_old', phone: PHONE, scanDate: DAY, isClosed: false, barcodes: [], scanPending: { intent: 'x' } }] as any;
        const handle = await claimed();
        expect([await saveScanOperation(handle, PHONE, 'A'), bench.money()]).toEqual([true, ONE]);
        const rows = Object.values(bench.memory.get(H)) as any[];
        expect([rows.length, rows[0].id === 'row_old', rows[0].barcodes.map((barcode: any) => barcode.code)]).toEqual([1, false, [handle.record.barcode]]);
    });

    it('ភស្តុតាងប្រើមិនបាន ➜ unknown ដោយមិនអាន', async () => {
        const handle = await claimed(), before = bench.reads.length; firebaseState.authGeneration++;
        expect([await saveScanOperation(handle, PHONE, 'A'), bench.reads.length - before]).toEqual(['unknown', 0]);
    });

    it('operation លើ Server ៖ បាត់ ឬខុស ➜ HOLD · cancelled ➜ unknown · committed ➜ បិទភស្តុតាង', async () => {
        const run = async (value: (handle: any) => any) => { const handle = await claimed(); bench.memory.put(opPath(handle.record.id), await value(handle)); bench.writes.length = 0;
            const answer = await saveScanOperation(handle, PHONE, 'A'); const end = [answer, lifecycle(handle), bench.writes.filter(write => !write.path.startsWith(CLAIMS)).length]; bench.memory.put(R, null); return end; };
        expect(await run(() => null)).toEqual(['unknown', kept('hold'), 0]);
        expect(await run(handle => bench.operation(handle, { cod: 9 }))).toEqual(['unknown', kept('hold'), 0]);
        expect(await run(handle => bench.operation(handle, { phase: 'cancelled' }))).toEqual(['unknown', kept('claim-pending'), 0]);
        expect(await run(handle => bench.prepared(handle, { phase: 'committed' }))).toEqual([true, CLOSED_SAVED, 0]);
        expect(bench.money()).toEqual(NONE);
    });

    it('ការអាន operation ដាច់ ➜ HOLD ហើយកន្លែងជួរត្រូវដោះវិញ', async () => {
        const handle = await claimed(); bench.hooks.read = path => { if (path.startsWith(OPS)) throw new Error('offline'); };
        expect([await saveScanOperation(handle, PHONE, 'A'), lifecycle(handle)]).toEqual(['unknown', kept('hold')]);
        await bench.flush(5);
        expect(bench.memory.get(CLAIMS + '/' + DAY + '_o_' + PHONE)).toBeNull();
    });

    it('prepared រួច (App បើកឡើងវិញ) ៖ បន្តដោយសញ្ញាខែដែលមាន · ទិន្នន័យខុស ➜ HOLD', async () => {
        const handle = bench.start(), wanted = await bench.prepared(handle), month = { codDollar: 0, dodDollar: 0, totalCount: 0, op: wanted.monthToken }; bench.memory.put(opPath(wanted.id), wanted); bench.memory.put(R + '/' + CODE, scanRegistryOwner(wanted));
        expect(await claimScanOperation(handle, CODE)).toBe('claimed'); bench.memory.put(M + '/' + MONTH, month);
        expect([await saveScanOperation(handle, PHONE, 'B'), lifecycle(handle), bench.memory.get(H)]).toEqual(['unknown', kept('hold'), null]);
        bench.memory.put(M + '/' + MONTH, null); expect([await saveScanOperation(handle, PHONE, 'A'), bench.memory.get(H)]).toEqual(['unknown', null]);
        bench.memory.put(M + '/' + MONTH, month); expect([await saveScanOperation(handle, PHONE, 'A'), bench.money(), only().id]).toEqual([true, ONE, ROW]);
        expect(Object.keys(bench.updaters).filter(path => path.startsWith(CLAIMS))).toEqual([]);
    });

    describe('នាឡិកាប្តូរកណ្តាល ➜ មិនសរសេរជំហាននោះ', () => {
        const run = async (when: (path: string) => boolean, kind: 'read' | 'tx') => { const handle = await claimed(); let steady = true; handle.clock = { current: () => steady };
            bench.hooks[kind] = (path: string) => { if (when(path)) steady = false; }; bench.writes.length = 0; const answer = await saveScanOperation(handle, PHONE, 'A'); return { answer, handle, op: bench.memory.get(opPath(handle.record.id)).phase }; };

        it('ពេលអាន operation', async () => { const { answer, handle, op } = await run(path => path.startsWith(OPS), 'read'); expect([answer, lifecycle(handle), op, bench.memory.get(H)]).toEqual(['unknown', kept('hold'), 'admitted', null]); });
        it('ពេលកត់គោលដៅ', async () => { const { answer, op } = await run(path => path.startsWith(OPS), 'tx'); expect([answer, op, bench.memory.get(H)]).toEqual(['unknown', 'admitted', null]); });
        it('ពេលដាក់សញ្ញាខែ', async () => { const { answer, op } = await run(path => path === M, 'tx'); expect([answer, op, bench.memory.get(M), bench.memory.get(H)]).toEqual(['unknown', 'prepared', null, null]); });
        it('ពេលដាក់ជួរ', async () => { const { answer } = await run(path => path.startsWith(H), 'tx'); expect([answer, bench.memory.get(H), bench.money()]).toEqual(['unknown', null, NONE]); });
    });

    it('ការកត់គោលដៅ ៖ cache ទទេ ➜ កត់ · operation ខុស ឬបោះបង់រួច ➜ មិនកត់', async () => {
        const handle = await claimed(); expect(await saveScanOperation(handle, PHONE, 'A')).toBe(true); const update = bench.updaters[opPath(handle.record.id)], admitted = bench.operation(handle);
        expect([update(null)?.phase, update(admitted)?.phase, update({ ...admitted, cod: 9 }), update({ ...admitted, phase: 'cancelled' })]).toEqual(['prepared', 'prepared', undefined, undefined]);
    });

    it('ឧបករណ៍ផ្សេងបោះបង់ក្រោយកត់គោលដៅ ➜ មិនដាក់ជួរ', async () => {
        const handle = await claimed(), path = opPath(handle.record.id); let done = false;
        bench.hooks.read = read => { const op = bench.memory.get(path); if (read === path && op.phase === 'prepared' && !done) { done = true; bench.memory.put(path, { ...op, phase: 'cancelled' }); } };
        expect([await saveScanOperation(handle, PHONE, 'A'), lifecycle(handle), bench.memory.get(H), bench.money()]).toEqual(['unknown', kept('hold'), null, NONE]);
    });

    describe('កន្លែងជួរដែលឧបករណ៍ផ្សេងកាន់', () => {
        const KEY = CLAIMS + '/' + DAY + '_o_' + PHONE, theirs = (change: any = {}) => ({ id: 'row_b', phone: PHONE, scanDate: DAY, isClosed: false, count: 1, cod: 1, dod: 0, barcodes: [{ code: 'OLD0001', cod: 1, dod: 0, createdAt: 5, isClosed: false }], ...change });

        it('ជួរនោះទទួលបាន ➜ ចូលរួមជួរតែមួយ', async () => {
            bench.memory.put(KEY, 'row_b'); bench.memory.put(H + '/row_b', theirs());
            expect([await saveScanOperation(await claimed(), PHONE, 'A'), only().id, only().count, bench.memory.get(KEY)]).toEqual([true, 'row_b', 2, 'row_b']);
        });

        it.each([
            ['ថ្ងៃផ្សេង', { scanDate: '2026-12-23' }], ['លេខផ្សេង', { phone: '099' }], ['បិទ', { isClosed: true }], ['កំពុងសម្អាត', { clearClaim: 'x' }], ['កំពុងស្តារ', { restoreClaimId: 'x' }],
            ['កញ្ចប់កំពុងលុប', { barcodes: [{ code: 'OLD0001', trashClaim: 'x' }] }], ['កញ្ចប់កំពុងលុប (ម៉ោង)', { barcodes: [{ code: 'OLD0001', trashClaimAt: 5 }] }]
        ])('ជួរនោះ %s ➜ ជួរថ្មី ហើយកន្លែងប្តូរទៅជួរថ្មី', async (_name, change) => {
            bench.memory.put(KEY, 'row_b'); bench.memory.put(H + '/row_b', theirs(change)); const handle = await claimed();
            expect(await saveScanOperation(handle, PHONE, 'A')).toBe(true);
            const target = bench.memory.get(opPath(handle.record.id)).targetId;
            expect([target === 'row_b', bench.memory.get(KEY) === target, bench.memory.get(H + '/row_b').barcodes.length]).toEqual([false, true, 1]);
        });

        it('រក្សាទុកមិនបាន ➜ ដោះកន្លែងដែលទើបយក មិនទុកឲ្យជួរដែលគ្មាន', async () => {
            const first = await claimed(); bench.hooks.tx = path => path.startsWith(OPS) ? 'lost' : undefined;
            expect(await saveScanOperation(first, PHONE, 'A')).toBe('unknown'); await bench.flush(5); expect(bench.memory.get(KEY)).toBeNull();
            bench.memory.put(KEY, 'row_gone'); dataState.deletedItems = [{ id: 'row_gone' }] as any;
            expect(await saveScanOperation(await claimed({ code: 'BENCH0002' }), PHONE, 'A')).toBe('unknown'); await bench.flush(5); expect(bench.memory.get(KEY)).toBeNull();
        });

        it('ជួរលេចក្នុងម៉ាស៊ីនពេលកំពុងយកកន្លែង ➜ ចូលជួរនោះ ហើយដោះកន្លែង', async () => {
            const handle = await claimed(); bench.memory.put(H + '/row_b', theirs()); let took = false; bench.hooks.tx = path => { if (path === KEY) { took = true; dataState.scanHistory = [theirs()] as any; } };
            expect([await saveScanOperation(handle, PHONE, 'A'), only().count, took]).toEqual([true, 2, true]); await bench.flush(5); expect(bench.memory.get(KEY)).toBeNull();
        });
    });

    it('អេក្រង់ប្រវត្តិ និងចំនួនភស្តុតាងនៅសល់ ត្រូវបានធ្វើបច្ចុប្បន្នភាព', async () => {
        const refresh = vi.spyOn(historyRefresh, 'refreshCurrentHistoryView').mockImplementation(() => undefined as any); viewState.scanEvidenceRetained = 7;
        expect(await saveScanOperation(await claimed(), PHONE, 'A')).toBe(true); expect([refresh.mock.calls.length, viewState.scanEvidenceRetained]).toEqual([1, 0]);
        const lost = await claimed({ code: 'BENCH0002' }); bench.hooks.update = () => 'lost'; expect(await saveScanOperation(lost, PHONE, 'A')).toBe('unknown'); expect(viewState.scanEvidenceRetained).toBe(1);
    });

    it('ledger ខែខូច ➜ មិនដាក់ជួរ', async () => {
        const handle = await claimed(); bench.memory.put(M + '/' + MONTH, { codDollar: 'x', dodDollar: 0, totalCount: 0 });
        expect([await saveScanOperation(handle, PHONE, 'A'), lifecycle(handle), bench.memory.get(H)]).toEqual(['unknown', kept('hold'), null]);
    });

    it('ខែចាស់ជាងបីខែចុងក្រោយ ➜ មិនដាក់ជួរ', async () => {
        const handle = await claimed(); bench.memory.put(M, Object.fromEntries(['2027-01', '2027-02', '2027-03'].map(month => [month, { codDollar: 0, dodDollar: 0, totalCount: 0 }])));
        expect([await saveScanOperation(handle, PHONE, 'A'), bench.memory.get(H), bench.memory.get(M + '/' + MONTH)]).toEqual(['unknown', null, null]);
    });

    it.each([['silent', true, ONE], ['lost', 'unknown', NONE]] as const)('ការដាក់ជួរ ៖ %s ➜ %s', async (verdict, answer, money) => {
        const handle = await claimed(); bench.hooks.tx = path => path.startsWith(H) ? verdict : undefined;
        expect([await saveScanOperation(handle, PHONE, 'A'), bench.money(), lifecycle(handle)]).toEqual([answer, money, answer === true ? CLOSED_SAVED : kept('hold')]);
        expect(bench.memory.get(opPath(handle.record.id)).phase).toBe(answer === true ? 'committed' : 'prepared');
    });

    it.each([['បដិសេធ (code)', { code: 'PERMISSION_DENIED' }], ['បដិសេធ (message)', { message: 'permission denied' }], ['ផ្ទៀងថាមិនបានសរសេរ', { txOutcome: 'not-applied' }]])(
        'ការដាក់ជួរ ៖ %s ➜ បោះបង់ operation', async (_name, detail) => {
            const handle = await claimed(); bench.hooks.tx = path => { if (path.startsWith(H)) throw Object.assign(new Error((detail as any).message || 'refused'), detail); };
            expect([await saveScanOperation(handle, PHONE, 'A'), bench.memory.get(opPath(handle.record.id)).phase, bench.money(), lifecycle(handle)]).toEqual(['unknown', 'cancelled', NONE, CLOSED_UNSAVED]);
        });

    // ជួរគ្មានបញ្ជី `barcodes` មិនមែនជាបញ្ជីកញ្ចប់ ៖ បំប្លែងវា ➜ កញ្ចប់ក្លែងយកប្រាក់ចាស់របស់ជួរ ហើយប្រាក់ជួរលើស ledger
    it.each([['គ្មានបញ្ជី barcodes', undefined], ['បញ្ជី barcodes គ្មានកញ្ចប់', { 0: 'junk' }]])('ជួរលើ Server %s ➜ មិនប៉ះជួរ បោះបង់ គ្មានប្រាក់', async (_name, barcodes) => {
        const old = { id: 'row_old', phone: PHONE, scanDate: DAY, isClosed: false, barcode: 'OLD0001', cod: 50, dod: 0, price: 50, count: 1 };
        dataState.scanHistory = [{ ...old, barcodes: [{ code: 'OLD0001', createdAt: 1, cod: 50, dod: 0, isClosed: false }] }] as any;
        bench.memory.put(H + '/row_old', { ...old, ...(barcodes ? { barcodes } : {}) }); const before = bench.memory.get(H + '/row_old');
        const handle = await claimed();
        expect([await saveScanOperation(handle, PHONE, 'A'), bench.memory.get(opPath(handle.record.id)).phase, bench.money(), bench.memory.get(R + '/' + CODE)]).toEqual(['unknown', 'cancelled', NONE, null]);
        expect(bench.memory.get(H + '/row_old')).toEqual(before);
    });

    it('ជួរលើ Server ទទួលកញ្ចប់មិនបាន ➜ បោះបង់ · ឆ្លើយថាបាន តែមិនឃើញជួរ ➜ មិនបោះបង់', async () => {
        const busy = { id: 'row_old', phone: PHONE, scanDate: DAY, isClosed: false, barcodes: [{ code: 'OLD0001', createdAt: 1, cod: 0, dod: 0, isClosed: false }] };
        dataState.scanHistory = [busy] as any; bench.memory.put(H + '/row_old', { ...busy, clearClaim: 'device' });
        const first = await claimed();
        expect([await saveScanOperation(first, PHONE, 'A'), bench.memory.get(opPath(first.record.id)).phase, bench.money()]).toEqual(['unknown', 'cancelled', NONE]);
        dataState.scanHistory = []; bench.memory.put(H, null); bench.hooks.tx = path => path.startsWith(H) ? 'ignored' : undefined;
        const second = await claimed({ code: 'BENCH0002' });
        expect([await saveScanOperation(second, PHONE, 'A'), bench.memory.get(opPath(second.record.id)).phase, bench.money(), dataState.scanHistory]).toEqual(['unknown', 'prepared', NONE, []]);
    });

    it('ចប់ហើយ ➜ handle ត្រូវលែង និងការស្តារធ្វើបាន', async () => {
        const handle = await claimed(); bench.hooks.update = () => 'lost';
        expect(await saveScanOperation(handle, PHONE, 'A')).toBe('unknown');
        bench.hooks.update = undefined;
        await resumePendingScanOperations();
        expect([bench.money(), bench.evidence(handle.record.id)]).toEqual([ONE, undefined]);
    });

    it('កំពុងរក្សាទុក ទោះផ្ទាំងបានលែង handle ➜ ការស្តារ និងផ្លូវចេញរបស់ម្ចាស់មិនប៉ះ', async () => {
        const handle = await claimed(); let open!: () => void; const gate = new Promise<void>(resolve => { open = resolve; });
        bench.hooks.tx = async path => { if (path.startsWith(H)) await gate; };
        const saving = saveScanOperation(handle, PHONE, 'A'); await bench.flush(10);
        releasePendingScan(handle); const before = bench.count(opPath(handle.record.id));
        await resumePendingScanOperations();
        expect(await resolveRetainedScanEvidence()).toMatchObject({ status: 'done', finished: 0, dropped: 0, kept: 1 });
        expect(bench.count(opPath(handle.record.id))).toBe(before);
        open(); expect([await saving, bench.money()]).toEqual([true, ONE]);
    });

    it('ភស្តុតាងកត់ជំហាន save-pending ជាមួយជួរគោលដៅ', async () => {
        const handle = await claimed(); bench.hooks.tx = path => { if (path.startsWith(H)) expect(bench.evidence(handle.record.id)).toMatchObject({ phase: 'save-pending', itemId: path.split('/')[1] }); };
        expect(await saveScanOperation(handle, PHONE, 'A')).toBe(true);
        notePendingScan(await claimed({ code: 'BENCH0009' }), 'claimed');
    });
});
