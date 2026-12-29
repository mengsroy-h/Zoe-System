import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canonicalBarcodeRegistryKey } from '../../../../ZoeW/src/domain/barcode-key';
import { scanPendingMatches } from '../../../../ZoeW/src/domain/scan-protocol';
import { DB_OP_TIMEOUT_MS } from '../../../../ZoeW/src/services/network';
import { liveShopScope } from '../../../../ZoeW/src/core/shop-scope';
import { monthlyRootMutation, scanCommitItem, scanPayloadHash, stagedScanRow } from '../../../../ZoeW/src/services/scan-operation';

/**
 * ផ្នែកនីមួយៗនៃការរក្សាទុកការស្កេន ៖ ជួរដែលត្រូវសរសេរ (`stagedScanRow()`) · ជួររង់ចាំរបស់ ledger ខែ (`monthlyRootMutation()`) ·
 * សំណើទៅ Supabase (`scanCommitItem()`)។ លក្ខខណ្ឌម្តងមួយ ៖ លែងពិនិត្យ ➜ ករណីមួយក្នុងនេះធ្លាក់។
 */
const HEX = 'fedcba9876543210fedcba9876543210', BIRTH = Date.UTC(2026, 11, 24, 3), DAY = '2026-12-24', CODE = 'PARTS0001', PHONE = '012345678';
const operation = (change: any = {}): any => ({
    v: 2, id: 'scan_' + HEX, actorUid: 'owner', scope: 'shop', code: CODE, registryKey: canonicalBarcodeRegistryKey(CODE), birth: BIRTH, scanDate: DAY, month: DAY.slice(0, 7),
    cod: 5.5, dod: 1.25, count: 1, monthToken: 'op_m' + HEX, phase: 'prepared', targetId: 'row_1', payloadHash: 'a'.repeat(64), phone: PHONE, locker: 'A', closedAt: 0, ...change
});
const old = (change: any = {}) => ({ code: 'OLD0001', cod: 3, dod: 2, createdAt: BIRTH - 1000, isClosed: false, isDeducted: false, isFromDeletion: false, ...change });
const row = (change: any = {}): any => ({ id: 'row_1', phone: PHONE, scanDate: DAY, createdAt: BIRTH - 1000, isCalled: true, isClosed: false, barcodes: [old()], count: 1, ...change });

describe('stagedScanRow ៖ ជួរថ្មី', () => {
    it('ជួរបើក ៖ កញ្ចប់មួយ ប្រាក់ត្រូវ សញ្ញាត្រូវគ្នានឹង operation', () => {
        const made = stagedScanRow(null, operation(), PHONE, 'A', 0);
        expect(made).toMatchObject({ id: 'row_1', createdAt: BIRTH, phone: PHONE, scanDate: DAY, count: 1, barcode: CODE, isCalled: false, isClosed: false, cod: 5.5, dod: 1.25 });
        expect(made.barcodes).toEqual([{ code: CODE, scanIntent: 'scan_' + HEX, time: made.time, cod: 5.5, dod: 1.25, locker: 'A', isClosed: false, isDeducted: false,
            isFromDeletion: false, createdAt: BIRTH }]);
        expect(made.time).toMatch(/^\d{2}:\d{2}:\d{2}.* \(2026-12-24\)$/);
        expect(made.scanPending).toEqual({ intent: 'scan_' + HEX, actorUid: 'owner', code: CODE, birth: BIRTH, slot: '0', payloadHash: 'a'.repeat(64) });
        expect(made).not.toHaveProperty('closedAt');
        expect(scanPendingMatches(made, operation())).toBe(true);
    });

    it('ជួរបិទពីដើម ៖ ម៉ោងបិទនៅលើកញ្ចប់ និងជួរ', () => {
        const made = stagedScanRow(null, operation({ closedAt: BIRTH + 7 }), PHONE, 'A', BIRTH + 7);
        expect(made).toMatchObject({ isClosed: true, closedAt: BIRTH + 7 });
        expect(made.barcodes[0]).toMatchObject({ isClosed: true, closedAt: BIRTH + 7 });
        expect(scanPendingMatches(made, operation({ closedAt: BIRTH + 7 }))).toBe(true);
    });

    it.each([['zto', 'zto'], ['sheet', 'sheet'], ['manual', undefined], [undefined, undefined]])('ប្រភព %s ➜ %s', (src, kept) => {
        const barcode = stagedScanRow(null, operation(), PHONE, 'A', 0, src).barcodes[0];
        expect(barcode.src).toBe(kept);
        expect('src' in barcode).toBe(kept !== undefined);
    });
});

describe('stagedScanRow ៖ ជួរដែលមានស្រាប់', () => {
    it('បន្ថែមមួយ ៖ កញ្ចប់ចាស់នៅដដែល ប្រាក់បូកទាំងពីរ ឯកសារដើមមិនប្តូរ', () => {
        const before = row(), copy = JSON.parse(JSON.stringify(before));
        const made = stagedScanRow(before, operation(), PHONE, 'A', 0);
        expect(before).toEqual(copy);
        expect(made).toMatchObject({ id: 'row_1', createdAt: BIRTH - 1000, count: 2, barcode: CODE, isCalled: false, isClosed: false, cod: 8.5, dod: 3.25 });
        expect(made.barcodes[0]).toEqual(old());
        expect(made.scanPending.slot).toBe('1');
        expect(scanPendingMatches(made, operation())).toBe(true);
    });

    it('ជួរបិទ ៖ ម៉ោងបិទជួរ = ម៉ោងចុងក្រោយ ទោះកញ្ចប់ចាស់គ្មានម៉ោង', () => {
        const shut = (at: any) => row({ isClosed: true, closedAt: 1, barcodes: [old({ isClosed: true, ...(at === undefined ? {} : { closedAt: at }) })] });
        const make = (at: any) => stagedScanRow(shut(at), operation({ closedAt: BIRTH + 7 }), PHONE, 'A', BIRTH + 7);
        expect(make(BIRTH + 99).closedAt).toBe(BIRTH + 99);
        expect(make(BIRTH - 99).closedAt).toBe(BIRTH + 7);
        expect(make(undefined).closedAt).toBe(BIRTH + 7);
        expect(make(BIRTH).isClosed).toBe(true);
    });

    it('ជួរបិទដែលនៅមានកញ្ចប់បើក ➜ ជួរក្លាយជាបើក គ្មានម៉ោងបិទ', () => {
        const made = stagedScanRow(row({ isClosed: true, closedAt: BIRTH, barcodes: [old({ isClosed: false })] }), operation({ closedAt: BIRTH + 7 }), PHONE, 'A', BIRTH + 7);
        expect(made.isClosed).toBe(false);
        expect(made).not.toHaveProperty('closedAt');
    });

    it('បញ្ជីកញ្ចប់ជា map (Firebase) ➜ ទីតាំងបន្ទាប់', () => {
        const made = stagedScanRow(row({ barcodes: { 0: old(), 2: old({ code: 'OLD0002' }) } }), operation(), PHONE, 'A', 0);
        expect(made.barcodes.map((barcode: any) => barcode.code)).toEqual(['OLD0001', 'OLD0002', CODE]);
        expect(made.scanPending.slot).toBe('2');
    });

    it('ជួរលើ Server ខ្វះ id ➜ ដាក់ id គោលដៅវិញ', () => {
        const bare = row(); delete bare.id;
        expect(stagedScanRow(bare, operation(), PHONE, 'A', 0).id).toBe('row_1');
    });

    const marker = { intent: 'scan_' + '1'.repeat(32), actorUid: 'other', code: 'OLD0001', birth: 1, slot: '0', payloadHash: 'b'.repeat(64) };
    it.each([
        ['កំពុងស្កេនដោយឧបករណ៍ផ្សេង', { scanPending: marker }], ['កំពុងសម្អាត', { clearClaim: 'device' }], ['កំពុងស្តារ (id)', { restoreClaimId: 'r' }],
        ['កំពុងស្តារ (token)', { restoreClaimToken: 't' }], ['កញ្ចប់កំពុងលុប', { barcodes: [old({ trashClaim: 'device' })] }],
        ['កញ្ចប់កំពុងលុប (ម៉ោង)', { barcodes: [old({ trashClaimAt: 5 })] }], ['ថ្ងៃផ្សេង', { scanDate: '2026-12-23' }], ['លេខផ្សេង', { phone: '099999999' }],
        ['ជួរបិទ តែស្កេនបើក', { isClosed: true }], ['កញ្ចប់នេះមានរួច', { barcodes: [old({ code: CODE })] }], ['គ្មានបញ្ជីកញ្ចប់', { barcodes: 'x' }],
        ['គ្មានបញ្ជីកញ្ចប់ (null)', { barcodes: null }]
    ])('មិនបន្ថែម ៖ %s ➜ null', (_name, change) => {
        expect(stagedScanRow(row(change), operation(), PHONE, 'A', 0)).toBeNull();
    });

    it('ជួរបើក តែស្កេនបិទ ➜ null', () => {
        expect(stagedScanRow(row(), operation({ closedAt: BIRTH + 7 }), PHONE, 'A', BIRTH + 7)).toBeNull();
    });
});

describe('scanCommitItem ៖ សំណើទៅ Supabase', () => {
    beforeEach(() => { vi.stubGlobal('crypto', webcrypto); });
    afterEach(() => { vi.unstubAllGlobals(); });
    const identity = JSON.stringify([DAY, BIRTH, '10:00:00 (' + DAY + ')', null]);
    const proof = { v: 1, provider: 'cookie', observedAt: BIRTH + 1, signedAt: BIRTH + 2, signedAtExact: true, identity };
    const handle = (change: any = {}): any => ({ record: { id: 'scan_' + HEX, barcode: CODE, createdAt: BIRTH, cod: 5, dod: 1, scanDate: DAY, ...change } });

    it('ការស្កេនធម្មតា ៖ វាលគ្រប់ គ្មានវាលលើស', async () => {
        const item = await scanCommitItem(handle(), PHONE, 'A', 0, 'row_9');
        expect(item).toEqual({ opId: 'scan_' + HEX, scope: liveShopScope(), code: CODE, registryKey: canonicalBarcodeRegistryKey(CODE), birth: BIRTH, cod: 5, dod: 1, closed: false, closedAt: 0,
            scanDate: DAY, phone: PHONE, locker: 'A', newTargetId: 'row_9', payloadHash: await scanPayloadHash(PHONE, 'A', 0) });
    });

    it.each([[0, 0], [-5, 0], [undefined, 0], [null, 0], ['x', 0], [BIRTH, BIRTH], [String(BIRTH), BIRTH]])('ម៉ោងបិទ %s ➜ %s', async (given, kept) => {
        const item = await scanCommitItem(handle(), PHONE, 'A', given, 'row_9');
        expect([item.closed, item.closedAt, item.payloadHash]).toEqual([kept > 0, kept, await scanPayloadHash(PHONE, 'A', kept)]);
    });

    it('លេខ epoch «យករួច» និងប្រភព ផ្ញើតែពេលមាន', async () => {
        expect(await scanCommitItem(handle({ pickupEpoch: 0 }), PHONE, 'A', 0, 'r')).toMatchObject({ pickupEpoch: 0 });
        expect(await scanCommitItem(handle({ src: 'zto' }), PHONE, 'A', 0, 'r')).toMatchObject({ src: 'zto' });
        expect(await scanCommitItem(handle({ src: 'sheet' }), PHONE, 'A', 0, 'r')).toMatchObject({ src: 'sheet' });
        expect(await scanCommitItem(handle({ src: 'other' }), PHONE, 'A', 0, 'r')).not.toHaveProperty('src');
        expect(await scanCommitItem(handle(), PHONE, 'A', 0, 'r')).not.toHaveProperty('pickupEpoch');
    });

    it('ភស្តុតាង Sign ផ្ញើតែពេលកញ្ចប់បិទ និងភស្តុតាងត្រឹមត្រូវ', async () => {
        expect(await scanCommitItem(handle({ importProof: proof }), PHONE, 'A', BIRTH + 2, 'r')).toMatchObject({ signedAt: BIRTH + 2, signedExact: true });
        expect(await scanCommitItem(handle({ importProof: { ...proof, signedAtExact: false } }), PHONE, 'A', BIRTH + 2, 'r')).toMatchObject({ signedExact: false });
        for (const [record, closedAt] of [[{ importProof: proof }, 0], [{ importProof: { ...proof, v: 2 } }, BIRTH + 2], [{}, BIRTH + 2]] as [any, number][]) {
            const item = await scanCommitItem(handle(record), PHONE, 'A', closedAt, 'r');
            expect(item).not.toHaveProperty('signedAt');
            expect(item).not.toHaveProperty('signedExact');
        }
    });
});

describe('monthlyRootMutation ៖ ledger ខែសរសេរម្តងមួយ', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });
    afterEach(() => { vi.useRealTimers(); });
    const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
    const gate = () => { let open!: (value?: any) => void, fail!: (error: Error) => void; const promise = new Promise<any>((resolve, reject) => { open = resolve; fail = reject; }); return { promise, open, fail }; };
    const watch = (promise: Promise<any>) => { const seen: { value?: any; error?: string } = {}; promise.then(value => { seen.value = value; }, error => { seen.error = error.message; }); return seen; };

    it('ការងារទី ២ រង់ចាំទី ១ ចប់ · លទ្ធផលត្រឡប់ត្រូវម្ចាស់ · ជួរទទេប្រើឡើងវិញបាន', async () => {
        const db = {}, first = gate(), log: string[] = [];
        const a = watch(monthlyRootMutation(db as any, {} as any, () => true, () => { log.push('a'); return first.promise; }));
        const b = watch(monthlyRootMutation(db as any, {} as any, () => true, async () => { log.push('b'); return 'B'; }));
        await flush();
        expect(log).toEqual(['a']);
        first.open('A'); await flush();
        expect(log).toEqual(['a', 'b']);
        expect([a, b]).toEqual([{ value: 'A' }, { value: 'B' }]);
        const c = watch(monthlyRootMutation(db as any, {} as any, () => true, async () => 'C')); await flush();
        expect(c).toEqual({ value: 'C' });
    });

    it('database ផ្សេង ➜ មិនរង់ចាំគ្នា', async () => {
        const first = gate(), a = watch(monthlyRootMutation({} as any, {} as any, () => true, () => first.promise));
        const b = watch(monthlyRootMutation({} as any, {} as any, () => true, async () => 'B')); await flush();
        expect([a, b]).toEqual([{}, { value: 'B' }]);
        first.open(); await flush();
    });

    it('ការងារបរាជ័យ ➜ ម្ចាស់ទទួលកំហុស ហើយបន្ទាប់រត់', async () => {
        const db = {}, a = watch(monthlyRootMutation(db as any, {} as any, () => true, async () => { throw new Error('boom'); }));
        const b = watch(monthlyRootMutation(db as any, {} as any, () => true, async () => 'B')); await flush();
        expect([a, b]).toEqual([{ error: 'boom' }, { value: 'B' }]);
    });

    it('ម្ចាស់ប្តូរមុនវេន ➜ មិនរត់ ហើយបន្ទាប់នៅរត់', async () => {
        const db = {}, first = gate(), ran = vi.fn(async () => 'B'); let mine = true;
        const a = watch(monthlyRootMutation(db as any, {} as any, () => true, () => first.promise));
        const b = watch(monthlyRootMutation(db as any, {} as any, () => mine, ran));
        const c = watch(monthlyRootMutation(db as any, {} as any, () => true, async () => 'C'));
        mine = false; first.open('A'); await flush();
        expect(ran).not.toHaveBeenCalled();
        expect([a, b, c]).toEqual([{ value: 'A' }, { error: 'Monthly mutation wait expired or owner changed' }, { value: 'C' }]);
    });

    it('ម្ចាស់ប្តូរក្រោយដល់វេន តែមុនចាប់ផ្តើម ➜ មិនរត់', async () => {
        const ran = vi.fn(async () => 'A'); let asked = 0;
        const a = watch(monthlyRootMutation({} as any, {} as any, () => ++asked < 2, ran)); await flush();
        expect(ran).not.toHaveBeenCalled();
        expect(a).toEqual({ error: 'Monthly mutation owner changed' });
    });

    it('ម្ចាស់ប្តូរកណ្តាលការសរសេរ ➜ លទ្ធផលមិនរាប់', async () => {
        const first = gate(); let mine = true;
        const a = watch(monthlyRootMutation({} as any, {} as any, () => mine, () => first.promise)); await flush();
        mine = false; first.open('A'); await flush();
        expect(a).toEqual({ error: 'Monthly mutation owner changed' });
    });

    it('ផុតម៉ោងពេលរង់ចាំ ➜ ដកចេញពីជួរ មិនរត់ក្រោយ', async () => {
        const db = {}, first = gate(), ran = vi.fn(async () => 'B');
        const a = watch(monthlyRootMutation(db as any, {} as any, () => true, () => first.promise));
        vi.advanceTimersByTime(10);
        const b = watch(monthlyRootMutation(db as any, {} as any, () => true, ran)); await flush();
        vi.advanceTimersByTime(DB_OP_TIMEOUT_MS - 11); await flush();
        expect([a, b]).toEqual([{}, {}]);
        vi.advanceTimersByTime(11); await flush();
        expect([a, b]).toEqual([{ error: 'Monthly mutation timed out' }, { error: 'Monthly mutation timed out' }]);
        first.open('A'); await flush();
        expect(ran).not.toHaveBeenCalled();
    });

    it('ការងារទី ១ ជាប់យូរ ៖ ផុតម៉ោងមិនបើកផ្លូវឲ្យទី ២ សរសេរស្របគ្នា', async () => {
        const db = {}, first = gate(), log: string[] = [];
        watch(monthlyRootMutation(db as any, {} as any, () => true, () => { log.push('a'); return first.promise; }));
        await flush(); vi.advanceTimersByTime(DB_OP_TIMEOUT_MS); await flush();
        const b = watch(monthlyRootMutation(db as any, {} as any, () => true, async () => { log.push('b'); return 'B'; })); await flush();
        expect(log).toEqual(['a']);
        first.open('A'); await flush();
        expect([log, b]).toEqual([['a', 'b'], { value: 'B' }]);
    });

    it('ការងារទី ១ ផុតម៉ោង ➜ អ្នករង់ចាំដែលមកក្រោយមិនបាត់វេន', async () => {
        const db = {}, first = gate();
        const a = watch(monthlyRootMutation(db as any, {} as any, () => true, () => first.promise)); await flush();
        vi.advanceTimersByTime(DB_OP_TIMEOUT_MS - 100);
        const b = watch(monthlyRootMutation(db as any, {} as any, () => true, async () => 'B'));
        vi.advanceTimersByTime(200); await flush();
        expect([a, b]).toEqual([{ error: 'Monthly mutation timed out' }, {}]);
        first.open('A'); await flush();
        expect(b).toEqual({ value: 'B' });
    });

    it('ជួរទទេ ➜ បញ្ចប់ស្ងាត់ គ្មានកំហុសលេចក្រៅ', async () => {
        const leaked = vi.fn(); process.on('unhandledRejection', leaked);
        try {
            const a = watch(monthlyRootMutation({} as any, {} as any, () => true, async () => 'A')); await flush();
            vi.useRealTimers(); await new Promise(resolve => setTimeout(resolve, 5));
            expect([a, leaked.mock.calls]).toEqual([{ value: 'A' }, []]);
        } finally { process.off('unhandledRejection', leaked); }
    });

    it('រង់ចាំលើសម៉ោងដោយ timer មិនទាន់រត់ ➜ ដល់វេនក៏មិនសរសេរ', async () => {
        const db = {}, first = gate(), ran = vi.fn(async () => 'B'); let now = 1000;
        const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
        watch(monthlyRootMutation(db as any, {} as any, () => true, () => first.promise));
        const b = watch(monthlyRootMutation(db as any, {} as any, () => true, ran)); await flush();
        now += DB_OP_TIMEOUT_MS; first.open('A'); await flush();
        expect(ran).not.toHaveBeenCalled();
        expect(b).toEqual({ error: 'Monthly mutation wait expired or owner changed' });
        clock.mockRestore();
    });

    it('ចប់ហើយ ➜ timer ត្រូវបិទ', async () => {
        watch(monthlyRootMutation({} as any, {} as any, () => true, async () => 'A')); await flush();
        expect(vi.getTimerCount()).toBe(0);
        let mine = true; const db = {}, first = gate();
        watch(monthlyRootMutation(db as any, {} as any, () => true, () => first.promise)); watch(monthlyRootMutation(db as any, {} as any, () => mine, async () => 'B'));
        mine = false; first.open(); await flush();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('Supabase ៖ គ្មានជួរ តែម្ចាស់ប្តូរ ➜ មិនរត់', async () => {
        const sdk = { __supabase: true }, db = {}, first = gate(), ran = vi.fn(async () => 'C');
        const a = watch(monthlyRootMutation(db as any, sdk as any, () => true, () => first.promise));
        const b = watch(monthlyRootMutation(db as any, sdk as any, () => true, async () => 'B'));
        const c = watch(monthlyRootMutation(db as any, sdk as any, () => false, ran)); await flush();
        expect([a, b, c]).toEqual([{}, { value: 'B' }, { error: 'Monthly mutation owner changed' }]);
        expect(ran).not.toHaveBeenCalled();
        first.open(); await flush();
    });
});
