/**
 * ⛔ ទិន្នន័យពី Server ជាព្រំដែនខាងក្រៅ ៖ RTDB ប្រែ array ជា object ពេលមានរន្ធ ហើយជួរចាស់អាចខ្វះ field ណាក៏បាន។
 *    helper នៃជួរ និង barcode ត្រូវ ៖ មិនគាំង · មិនទាយថា «បិទ» ឬ «ទុំ» ពេលគ្មានភស្តុតាង · មិនបាត់ barcode ណាមួយ។
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as rows from '../../../../ZoeW/src/domain/barcode';
import { ABANDON_AGE_MS, TWO_HOURS_MS } from '../../../../ZoeW/src/domain/time-limits';
import { collectedClosersOfDay, collectedDayHoldingKey, collectedMarksFor, collectedRetentionCutoffKey, collectedSetFromRecord, collectedTotalsOfDay, commitCollectedMarks, markCollectedRevenue, staleCollectedDays } from '../../../../ZoeW/src/domain/collected';
import { pickupBarcodeKey } from '../../../../ZoeW/src/domain/pickup';
import { pickupCleanupPlan } from '../../../../ZoeW/src/domain/pickup-cleanup-batch';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';

const NOW = 1800000000000, JUNK: any[] = [null, undefined, 'x', 5, true];
const any = (value: unknown) => value as any;

describe('ជួរខូចទម្រង់ ➜ មិនគាំង ហើយប្រគល់វាដដែល', () => {
    it.each<[string, (value: any) => unknown, (value: any) => unknown]>([
        ['normalizeBarcodesOf', rows.normalizeBarcodesOf, (value) => value],
        ['ensureBarcodeArrayForItem', rows.ensureBarcodeArrayForItem, () => []],
        ['stripTrashClaim', rows.stripTrashClaim, (value) => value],
        ['stripHistoryOnlyMarkers', rows.stripHistoryOnlyMarkers, (value) => value],
        ['cloneRestoreItem', rows.cloneRestoreItem, () => null],
        ['applyBarcodeCloseState', (value) => rows.applyBarcodeCloseState(value, true, NOW), (value) => value],
        ['stampBarcodeCloser', (value) => rows.stampBarcodeCloser(value, false, 'abcdef01'), (value) => value],
        ['claimBarcodeCloser', (value) => rows.claimBarcodeCloser(value, 'abcdef01'), (value) => value],
        ['stampTrashPolicy', (value) => rows.stampTrashPolicy(value), (value) => value],
        ['restoreAddedCodesOf', rows.restoreAddedCodesOf, () => null],
        ['barcodeEntriesOf', rows.barcodeEntriesOf, () => []]
    ])('%s', (_name, run, want) => { for (const value of JUNK) expect(run(value), String(value)).toEqual(want(value)); });

    it('barcodes ជា object ដែលមានរន្ធ ➜ array តាមលំដាប់ · ធាតុខូច ➜ ចេញ · គ្មានអ្វីសល់ ➜ លុប field', () => {
        expect(rows.normalizeBarcodesOf(any({ barcodes: { 2: { code: 'B' }, 0: { code: 'A' }, x: { code: 'no' }, 3: null } })).barcodes).toEqual([{ code: 'A' }, { code: 'B' }]);
        expect(rows.normalizeBarcodesOf(any({ id: 'r', barcodes: { x: 1 } }))).toEqual({ id: 'r' });
        expect(rows.normalizeBarcodesOf(any({ barcodes: ['s', null, { code: 'A' }] })).barcodes).toEqual([{ code: 'A' }]);
        expect(rows.normalizeBarcodesOf(any({ id: 'r', barcodes: null }))).toEqual({ id: 'r', barcodes: null });
        expect(rows.ensureBarcodeArrayForItem(any({ id: 'r' }))).toEqual([]);
        expect(rows.rowCodes(any({ barcodes: { 1: { code: 7 } } }))).toEqual(['7']);
    });

    it('ច្បាប់ចម្លងសម្រាប់ស្តារ មិនចែក object ជាមួយដើម', () => {
        const source = any({ id: 'r', barcodes: [{ code: 'A' }, null] }), cloned = any(rows.cloneRestoreItem(source));
        cloned.barcodes[0].code = 'Z';
        expect([source.barcodes[0].code, cloned.barcodes.length]).toEqual(['A', 1]);
        expect(rows.cloneRestoreItem(any({ id: 'r', barcodes: { 0: { code: 'A' } } }))).toEqual({ id: 'r', barcodes: [{ code: 'A' }] });
    });

    it('លេខដែលការស្តារបន្ថែម ៖ JSON ខូច · ស្ទួន · ទទេ ➜ null (មិនទាយ)', () => {
        const codes = (value: unknown) => rows.restoreAddedCodesOf(any({ restoreAddedCodes: value }));
        expect(codes('["A","B"]')).toEqual(['A', 'B']);
        for (const bad of ['{', '["A","A"]', '[""]', '[1]', '{"a":1}', 5]) expect(codes(bad), String(bad)).toBeNull();
        const pending = (more: object, code = 'A') => rows.restorePendingCode(any({ restoreClaimId: 's', restoreClaimToken: 't', ...more }), code);
        expect([pending({ restoreAddedCodes: '["A"]' }), pending({ restoreAddedCodes: '["B"]' }), pending({}), pending({ restoreClaimToken: 5, restoreAddedCodes: '["B"]' }), rows.restorePendingCode(null, 'A'), rows.restorePendingCode(any({}), 'A')]).toEqual([true, false, true, true, false, false]);
    });

    it('លុយជួរពី barcode ៖ អត្ថបទ ឬតម្លៃខូច ➜ 0 តែ barcodes បាត់ ➜ បោះកំហុស (មិនសរសេរ 0 លើលុយពិត)', () => {
        const row = any({ barcodes: [{ cod: '0.1', dod: 'x' }, { cod: 0.2 }] });
        rows.recalcItemMoneyFromBarcodes(row);
        expect([row.cod, row.dod, row.price]).toEqual([0.3, 0, 0.3]);
        expect(() => rows.recalcItemMoneyFromBarcodes(any({ cod: 5 }))).toThrow('ROW_BARCODES_MISSING');
    });
});

describe('ម៉ោង និងការបិទ', () => {
    it('ជួរដែលដក ៖ យកព័ត៌មានពី barcode · គ្មាន barcode ➜ ទុកដដែល', () => {
        expect(rows.settleRemovedRow(any({ id: 'r', time: '1', barcodes: [] }))).toEqual({ id: 'r', time: '1', barcodes: [] });
        expect(rows.settleRemovedRow(any({ time: '1', closedAt: 9, barcodes: [{ code: 'A' }] }))).toEqual({ time: '1', locker: 'N/A', isClosed: false, barcodes: [{ code: 'A' }] });
        const closed = (more: object, barcode: object = {}) => any(rows.settleRemovedRow(any({ barcodes: [{ code: 'A', isClosed: true, locker: 'L', time: '2', ...barcode }], ...more }))).closedAt;
        expect([closed({ closedAt: 5, deletedAt: 6 }, { closedAt: 7 }), closed({ closedAt: 5, deletedAt: 6 }), closed({ deletedAt: 6 })]).toEqual([7, 5, 6]);
    });

    it('ជួរបិទលុះត្រាតែ barcode ទាំងអស់បិទ · ម៉ោង = ម៉ោងបិទចុងក្រោយ', () => {
        const settle = (barcodes: object[], more: object = {}) => any(rows.settleRowCloseState(any({ barcodes, ...more }), () => 99));
        expect(settle([{ isClosed: true, closedAt: 3 }, { isClosed: true, closedAt: 8 }]).closedAt).toBe(8);
        expect(settle([{ isClosed: true }], { closedAt: 4 }).closedAt).toBe(4);
        expect(settle([{ isClosed: true }]).closedAt).toBe(99);
        expect(settle([{ isClosed: true, closedAt: 3 }, {}], { closedAt: 4 })).toMatchObject({ isClosed: false });
        expect(settle([], { closedAt: 4 }).isClosed).toBe(false);
    });

    it('អ្នកបិទ ៖ មិនប្តូរម្ចាស់ដើម · id ខុសទម្រង់ ➜ គ្មានម្ចាស់ · បើកវិញ ➜ លុប', () => {
        const stamp = (barcode: object, was: unknown, by: unknown) => any(rows.stampBarcodeCloser(any(barcode), was, by)).closedBy;
        expect([stamp({ isClosed: true }, false, 'abcdef01'), stamp({ isClosed: true, closedBy: 'abcdef02' }, true, 'abcdef01'), stamp({ isClosed: true, closedBy: 'abcdef02' }, false, 'bad'), stamp({ closedBy: 'abcdef02' }, false, 'abcdef01')]).toEqual(['abcdef01', 'abcdef02', undefined, undefined]);
        const claim = (barcode: object, by: unknown) => any(rows.claimBarcodeCloser(any(barcode), by)).closedBy;
        expect([claim({ isClosed: true }, 'abcdef01'), claim({ isClosed: true, closedBy: 'abcdef02' }, 'abcdef01'), claim({ isClosed: true }, 'bad'), claim({ isClosed: false }, 'abcdef01')]).toEqual(['abcdef01', 'abcdef02', undefined, undefined]);
    });

    it('ការបិទទុំ ៖ គ្មានម៉ោង ឬម៉ោងខុស ➜ មិនទុំ គ្រប់របៀប', () => {
        const old = NOW - TWO_HOURS_MS;
        for (const mode of ['local', 'cookie', 'palm']) {
            for (const barcode of [null, undefined, {}, { isClosed: true }, { isClosed: true, closedAt: 'x' }, { isClosed: true, closedAt: Infinity }, { isClosed: true, closedAt: 0 }, { closedAt: 1 }]) expect(rows.barcodeCloseIsRipe(any(barcode), NOW, mode), mode).toBe(false);
            for (const now of [null, 'x', NaN, Infinity]) expect(rows.barcodeCloseIsRipe({ isClosed: true, closedAt: 1, ztoSignedAt: 1 }, now, mode)).toBe(false);
        }
        const at = (closedAt: number, mode?: string) => rows.barcodeCloseIsRipe({ isClosed: true, closedAt }, NOW, mode);
        expect([at(old), at(old - 1), at(old, 'cookie'), at(old + 1, 'cookie')]).toEqual([false, true, true, false]);
        const signed = (ztoSignedAt: number) => rows.barcodeCloseIsRipe({ isClosed: true, ztoSignedAt }, NOW, 'palm');
        expect([signed(old), signed(old + 1), signed(NOW + 1)]).toEqual([true, false, false]);
    });

    it('អាយុទុក ៖ ម៉ោងស្តារខូច ➜ ប្រើម៉ោងជួរ · គ្មាន barcode ទុំ ➜ ម៉ោងជួរ + កំណត់', () => {
        for (const restoredAt of ['x', NaN, -5, undefined]) expect(rows.barcodeAbandonBasis(any({ restoredAt }), 100)).toBe(100);
        expect(rows.barcodeAbandonBasis(any({ restoredAt: 200 }), 100)).toBe(200);
        expect(rows.itemAbandonRipeAt(null, 100, NOW)).toBe(100 + ABANDON_AGE_MS);
        expect(rows.itemAbandonRipeAt(any({ barcodes: { 0: {} } }), 100, NOW)).toBe(100 + ABANDON_AGE_MS);
        expect(rows.itemAbandonRipeAt(any({ barcodes: [{ code: 'A' }, { code: 'B', restoredAt: 500 }, { code: 'C', isClosed: true, restoredAt: 900 }] }), 100, NOW)).toBe(500 + ABANDON_AGE_MS);
    });

    it('ម៉ោងក្នុង id · ការរារាំង HTML', () => {
        expect([null, '', 'plain', 'id_x', 'id_1758337200000_a'].map(rows.parseTimestampFromId)).toEqual([null, null, null, null, 1758337200000]);
        expect([rows.sanitizeInput(null), rows.sanitizeInput('<b a="1">\'&'), rows.sanitizeInput(5)]).toEqual(['', '&lt;b a=&quot;1&quot;&gt;&#039;&amp;', '5']);
    });
});

describe('«យករួច» តាមថ្ងៃ (collected)', () => {
    const DAY = getZoneDateKey(NOW, 0), key = pickupBarcodeKey('A') as string, before = any(dataState.dailyCollectedData), backend = { db: firebaseState.db, fb: firebaseState.fb, ref: firebaseState.dbRefDailyCollected };
    beforeEach(() => { dataState.dailyCollectedData = {}; });
    afterEach(() => { dataState.dailyCollectedData = before; Object.assign(firebaseState, { db: backend.db, fb: backend.fb, dbRefDailyCollected: backend.ref }); });

    it('កំណត់ត្រាខូច ➜ រំលង · ផលបូកជាសេន', () => {
        for (const bad of JUNK) expect(collectedSetFromRecord(bad)).toEqual({});
        expect(collectedTotalsOfDay({ a: { c: 0.1, d: 0 }, b: { c: 0.2, d: '1.005' }, c: null, d: 5 })).toEqual({ cod: 0.3, dod: 1.01, total: 1.31, count: 2 });
    });

    it('ថ្ងៃដែលកាន់ key ៖ ថ្ងៃថ្មីបំផុត · ថ្ងៃមុនម៉ោងស្កេន ➜ មិនមែនជីវិតនេះ', () => {
        dataState.dailyCollectedData = any({ '2020-01-01': { [key]: { c: 1, d: 0 } }, '2020-01-02': null, bad: 5 });
        expect(collectedDayHoldingKey(key)).toBe('2020-01-01');
        expect(collectedDayHoldingKey(key, NOW)).toBe('');
        expect(collectedDayHoldingKey('')).toBe('');
        dataState.dailyCollectedData = any(null);
        expect(collectedDayHoldingKey(key)).toBe('');
    });

    it('សញ្ញាដែលត្រូវសរសេរ ៖ បិទ ➜ ថ្ងៃថ្មី និងលុបថ្ងៃចាស់ · បើក ➜ លុប · គ្មានម៉ោង ➜ មិនទាយ', () => {
        const barcode = any({ code: 'A', cod: 2.675, dod: 0, closedAt: NOW });
        expect(collectedMarksFor(barcode, true)).toEqual([{ key, day: DAY, value: { c: 2.68, d: 0 } }]);
        expect(collectedMarksFor(barcode, true, NOW - 5 * 86400000).map((mark) => mark.value === null)).toEqual([true, false]);
        expect(collectedMarksFor(barcode, false)).toEqual([]);
        expect(collectedMarksFor(barcode, false, NOW)).toEqual([{ key, day: DAY, value: null }]);
        expect([collectedMarksFor(null, true), collectedMarksFor(any({ code: 'A' }), true)]).toEqual([[], []]);
    });

    it('គ្មានអ្វីត្រូវសរសេរ ឬមិនទាន់ភ្ជាប់ ➜ null មិនផ្ញើអ្វី', async () => {
        const sent: unknown[] = [];
        Object.assign(firebaseState, { db: {}, dbRefDailyCollected: {}, fb: { update: async (_ref: unknown, value: unknown) => { sent.push(value); } } });
        for (const marks of [null, undefined, [], [null], [{ key: '', day: DAY, value: null }]]) expect(await commitCollectedMarks(any(marks))).toBeNull();
        expect(markCollectedRevenue(null)).toBeNull();
        expect(sent).toEqual([]);
        expect(await commitCollectedMarks([{ key, day: DAY, value: { c: 1, d: 2 } }, { key: 'B', day: DAY, value: null }])).toBe(true);
        expect(sent).toEqual([{ [`${DAY}/${key}`]: { c: 1, d: 2 }, [`${DAY}/B`]: null }]);
        firebaseState.dbRefDailyCollected = any(null);
        expect(await commitCollectedMarks([{ key, day: DAY, value: null }])).toBeNull();
    });

    it('អ្នកបិទតាមថ្ងៃ ៖ បុគ្គលិក ➜ ZTO ➜ មិនស្គាល់ · លុយបូកជាសេន', () => {
        const keyOf = (code: string) => pickupBarcodeKey(code) as string, amount = (c: number) => ({ c, d: 0 });
        const barcode = (code: string, more: object = {}) => ({ code, isClosed: true, closedAt: NOW, ...more });
        const record = { [keyOf('A')]: amount(0.1), [keyOf('B')]: amount(0.2), [keyOf('C')]: amount(1), [keyOf('D')]: amount(2), [keyOf('E')]: amount(4), [keyOf('F')]: amount(8) };
        const list = any([null, { barcodes: [barcode('A', { closedBy: 'aaaaaaaa' }), barcode('B', { closedBy: 'aaaaaaaa' }), barcode('C', { ztoSignedAt: 5 }), barcode('D', { closedAt: 5 }), barcode('Z')] }, { barcodes: [barcode('E', { closedBy: 'cccccccc' }), barcode('F', { closedBy: 'bbbbbbbb' }), barcode('C')] }]);
        expect(collectedClosersOfDay(DAY, record, list).map(({ closer, count, cod }) => [closer, count, cod])).toEqual([['aaaaaaaa', 2, 0.3], ['bbbbbbbb', 1, 8], ['cccccccc', 1, 4], ['zto', 1, 1], ['', 1, 2]]);
        expect([collectedClosersOfDay(DAY, null, list), collectedClosersOfDay(DAY, { [key]: amount(1) }, null)]).toEqual([[], [{ closer: '', count: 1, cod: 1, dod: 0, total: 1 }]]);
    });

    it('ថ្ងៃចាស់ត្រូវសម្អាត ៖ តែ key ជាថ្ងៃ និងចាស់ជាងកំណត់', () => {
        const cutoff = collectedRetentionCutoffKey(NOW);
        expect(staleCollectedDays({ [cutoff]: {}, '2020-01-02': {}, '2020-01-01': {}, note: {} }, NOW)).toEqual(['2020-01-01', '2020-01-02']);
        for (const bad of JUNK) expect(staleCollectedDays(bad, NOW)).toEqual([]);
    });

    it('ផែនការសម្អាត «យករួច» លើ Supabase ៖ ជួរដែលកំពុងប្រើ ឬលុយមិនទាន់កត់ ➜ មិនផ្ញើ', () => {
        const old = NOW - 3 * TWO_HOURS_MS, day = getZoneDateKey(old, 0);
        const row = (more: object = {}, barcode: object = {}) => any({ id: 'r1', barcodes: [{ code: 'A', cod: 5, dod: 0, isClosed: true, closedAt: old, ztoSignedAt: old, ...barcode }], ...more });
        expect(pickupCleanupPlan(row(), NOW, 'local')).toEqual({ codes: ['A'], trashId: 'r1' });
        for (const bad of [null, { id: 5 }, { id: 'a/b' }, row({ clearClaim: {} }), row({ restoreClaimId: 's' }), row({ scanPending: { token: 'x' } }), row({ barcodes: [] }), row({ barcodes: null }), row({}, { code: '' }), row({}, { closedAt: NOW })]) expect(pickupCleanupPlan(any(bad), NOW, 'local'), JSON.stringify(bad)).toBeNull();
        const palm = (record: unknown) => { dataState.dailyCollectedData = any(record); return pickupCleanupPlan(row(), NOW, 'palm'); };
        for (const missing of [null, {}, { [day]: null }, { [day]: { [key]: 5 } }, { [day]: { [key]: { c: 4, d: 0 } } }, { [day]: { [key]: { c: 5, d: 0, x: 1 } } }]) expect(palm(missing), JSON.stringify(missing)).toBeNull();
        expect(palm({ [day]: { [key]: { c: 5, d: 0 } } })).toEqual({ codes: ['A'], trashId: 'r1' });
        const part = pickupCleanupPlan(row({ barcodes: [{ code: 'A', isClosed: true, closedAt: old }, { code: 'B' }] }), NOW, 'local');
        expect([part?.codes, part?.trashId === 'r1']).toEqual([['A'], false]);
    });
});
