import { describe, expect, it } from 'vitest';
import { canonicalBarcodeRegistryKey } from '../../../../ZoeW/src/domain/barcode-key';
import {
    SCAN_LEDGER_MAX_MONEY, SCAN_PROTOCOL_MAX_INTEGER, SCAN_STORED_MONEY_TOLERANCE, scanConfirmedBarcodes, scanLedgerIncrementSafe, scanOperationSame, scanOperationValid,
    scanPendingMatches, scanPendingSlot, scanProtocolInteger, scanProtocolMoney, scanProtocolText, scanRegistryOwned, scanRegistryOwner, scanStoredMoney
} from '../../../../ZoeW/src/domain/scan-protocol';

/**
 * ច្បាប់រូបរាងរបស់ operation ស្កេន និងសញ្ញា `scanPending` ៖ វាលនីមួយៗខុសតែឯង ➜ បដិសេធ។
 * ការស្តារ (`recoverScanRecord()`) និងការបិទ (`finalizeScanOperation()`) បូកប្រាក់តែពេលមុខងារទាំងនេះឆ្លើយ true
 * ➜ វាលមួយដែលលែងពិនិត្យ = ប្រាក់អាចបូកឲ្យកញ្ចប់ផ្សេង។
 */
const HEX = '0123456789abcdef0123456789abcdef', HASH = 'a'.repeat(64), BIRTH = 1798077600000, CODE = 'SHAPE0001';
const admitted: any = {
    v: 2, id: 'scan_' + HEX, actorUid: 'owner', scope: 'shop', code: CODE, registryKey: canonicalBarcodeRegistryKey(CODE), birth: BIRTH,
    scanDate: '2026-12-24', month: '2026-12', cod: 5.5, dod: 1.25, count: 1, monthToken: 'op_m' + HEX, phase: 'admitted'
};
const prepared: any = { ...admitted, phase: 'prepared', targetId: 'row_1', payloadHash: HASH, phone: '012345678', locker: 'A', closedAt: 0 };
const without = (value: any, key: string) => { const next = { ...value }; delete next[key]; return next; };

describe('scanOperationValid', () => {
    it('ទទួល admitted · cancelled គ្មានគោលដៅ · prepared · committed', () => {
        expect([admitted, { ...admitted, phase: 'cancelled' }, prepared, { ...prepared, phase: 'committed' }, { ...prepared, phase: 'cancelled' },
            { ...prepared, closedAt: BIRTH }, { ...admitted, cod: 0, dod: 0 }].map(scanOperationValid)).toEqual(Array(7).fill(true));
    });

    it.each([undefined, null, 0, '', 'scan', 7, true])('តម្លៃមិនមែន object (%s) ➜ បដិសេធ ដោយមិនបោះកំហុស', value => {
        expect(scanOperationValid(value)).toBe(false);
    });

    it('បញ្ជី (Array) ដែលមានវាលគ្រប់ ➜ បដិសេធ', () => {
        expect(scanOperationValid(Object.assign([], admitted))).toBe(false);
    });

    it('អក្សរដែលមានវាលគ្រប់ (មិនមែន object) ➜ បដិសេធ', () => {
        expect(scanOperationValid(Object.assign(() => {}, admitted))).toBe(false);
    });

    it('id ជាបញ្ជីមួយធាតុ ➜ បដិសេធ (regex បំប្លែងបញ្ជីទៅអក្សរ ហើយ slice របស់បញ្ជីឲ្យ monthToken «op_m»)', () => {
        expect(scanOperationValid({ ...admitted, id: [admitted.id], monthToken: 'op_m' })).toBe(false);
        expect(scanOperationValid({ ...admitted, scanDate: [admitted.scanDate] })).toBe(false);
        expect(scanOperationValid({ ...admitted, phase: [admitted.phase] })).toBe(false);
    });

    const wrong: [string, any][] = [
        ['v', 1], ['v', '2'], ['id', 'scan_' + HEX.slice(1)], ['id', 'x' + admitted.id], ['id', admitted.id + '0'], ['actorUid', ''], ['actorUid', 'u'.repeat(2049)],
        ['scope', ''], ['scope', 's'.repeat(2049)], ['code', ''], ['registryKey', 'OTHER0001'], ['birth', 0], ['birth', 1.5], ['scanDate', '2026-12-4'],
        ['scanDate', 'x2026-12-24'], ['scanDate', '2026-12-24x'], ['month', '2026-11'], ['cod', -1], ['cod', 0.001], ['cod', '5'], ['dod', -1], ['dod', 0.001], ['count', 2],
        ['monthToken', 'op_m' + HEX.slice(1) + 'f'], ['phase', 'ready'], ['phase', undefined], ['extra', 1]
    ];
    it.each(wrong)('admitted ៖ %s = %s ➜ បដិសេធ', (key, value) => {
        const row = { ...admitted, [key]: value };
        if (key === 'id') row.monthToken = 'op_m' + String(value).slice(5);
        expect(scanOperationValid(row)).toBe(false);
    });

    it('លេខកូដវែងលើស 256 និង registry key វែងលើស 768 ➜ បដិសេធ ទោះគូត្រូវគ្នា', () => {
        const long = 'A'.repeat(257);
        expect(scanOperationValid({ ...admitted, code: long, registryKey: canonicalBarcodeRegistryKey(long) })).toBe(false);
        const edge = 'A'.repeat(256);
        expect(scanOperationValid({ ...admitted, code: edge, registryKey: canonicalBarcodeRegistryKey(edge) })).toBe(true);
        const wide = '%'.repeat(256);
        expect(canonicalBarcodeRegistryKey(wide)).toHaveLength(768);
        expect(scanOperationValid({ ...admitted, code: wide, registryKey: canonicalBarcodeRegistryKey(wide) })).toBe(true);
    });

    it('លេខកូដមានតែដកឃ្លា ➜ registry key ទទេ ➜ បដិសេធ', () => {
        expect(canonicalBarcodeRegistryKey(' ')).toBe('');
        expect(scanOperationValid({ ...admitted, code: ' ', registryKey: '' })).toBe(false);
    });

    it.each(['targetId', 'payloadHash', 'phone', 'locker', 'closedAt'])('prepared និង committed ខ្វះ %s ➜ បដិសេធ', key => {
        expect(scanOperationValid(without(prepared, key))).toBe(false);
        expect(scanOperationValid(without({ ...prepared, phase: 'committed' }, key))).toBe(false);
    });

    it.each(['targetId', 'payloadHash', 'phone', 'locker', 'closedAt'])('cancelled ដែលមានតែ %s ➜ បដិសេធ (គ្រប់ ឬគ្មាន)', key => {
        expect(scanOperationValid({ ...admitted, phase: 'cancelled', [key]: prepared[key] })).toBe(false);
    });

    it.each([['prepared'], ['committed']])('%s គ្មានវាលគោលដៅសោះ ➜ បដិសេធ', phase => {
        expect(scanOperationValid({ ...admitted, phase })).toBe(false);
    });

    it('admitted ដែលមានគោលដៅរួច ➜ បដិសេធ', () => {
        expect(scanOperationValid({ ...prepared, phase: 'admitted' })).toBe(false);
    });

    const target: [string, any][] = [
        ['targetId', ''], ['targetId', 't'.repeat(129)], ['targetId', 'row/1'], ['targetId', 'row 1'], ['payloadHash', HASH.slice(1)], ['payloadHash', 'A'.repeat(64)],
        ['payloadHash', HASH + '0'], ['payloadHash', [HASH]], ['phone', ''], ['phone', 'p'.repeat(2049)], ['locker', ''], ['locker', 'l'.repeat(2049)],
        ['closedAt', -1], ['closedAt', 1.5], ['extra', 1]
    ];
    it.each(target)('prepared ៖ %s = %s ➜ បដិសេធ', (key, value) => {
        expect(scanOperationValid({ ...prepared, [key]: value })).toBe(false);
    });
});

describe('ឯកតាតម្លៃ', () => {
    it('អក្សរ ៖ ទទេ · វែងលើស · មិនមែនអក្សរ', () => {
        expect(['a', 'abc', '', 'abcd', 5, null, ['a']].map(value => scanProtocolText(value, 3))).toEqual([true, true, false, false, false, false, false]);
    });

    it('លេខគត់ ៖ ព្រំដែនក្រោម និងលើ', () => {
        expect([0, 1, -1, 1.5, '1', NaN, SCAN_PROTOCOL_MAX_INTEGER, SCAN_PROTOCOL_MAX_INTEGER + 1].map(value => scanProtocolInteger(value)))
            .toEqual([true, true, false, false, false, false, true, false]);
        expect([0, 1].map(value => scanProtocolInteger(value, 1))).toEqual([false, true]);
    });

    it('ប្រាក់បញ្ចូល ៖ សេនពិតប្រាកដ', () => {
        expect([0, 0.01, 5.25, -0.01, 0.001, '5', NaN, Infinity, -Infinity, 2 ** 50].map(scanProtocolMoney))
            .toEqual([true, true, true, false, false, false, false, false, false, false]);
    });

    it('ប្រាក់ក្នុង ledger ៖ គម្លាតត្រឹមកម្រិតអនុញ្ញាត', () => {
        expect(scanStoredMoney(0)).toBe(true);
        expect(scanStoredMoney(1 + SCAN_STORED_MONEY_TOLERANCE / 2)).toBe(true);
        expect(scanStoredMoney(1 - SCAN_STORED_MONEY_TOLERANCE / 2)).toBe(true);
        expect(scanStoredMoney(1 + 3 * SCAN_STORED_MONEY_TOLERANCE)).toBe(false);
        expect(scanStoredMoney(1 - 3 * SCAN_STORED_MONEY_TOLERANCE)).toBe(false);
        expect(scanStoredMoney(SCAN_STORED_MONEY_TOLERANCE)).toBe(true);
        expect(scanStoredMoney(-SCAN_STORED_MONEY_TOLERANCE / 2)).toBe(false);
        expect(scanStoredMoney(undefined)).toBe(false);
        expect(scanStoredMoney([5])).toBe(false);
    });

    it('ការបូក ៖ ledger ខុស · ចំនួនខុស · លើសកម្រិត ➜ បដិសេធ', () => {
        expect(scanLedgerIncrementSafe(10, 5)).toBe(true);
        expect(scanLedgerIncrementSafe(0, 0)).toBe(true);
        expect(scanLedgerIncrementSafe(-1, 5)).toBe(false);
        expect(scanLedgerIncrementSafe(10.005, 0.005)).toBe(false);
        expect(scanLedgerIncrementSafe(10, -1)).toBe(false);
        expect(scanLedgerIncrementSafe(10, 0.001)).toBe(false);
        expect(scanLedgerIncrementSafe(SCAN_LEDGER_MAX_MONEY, 0)).toBe(true);
        expect(scanLedgerIncrementSafe(SCAN_LEDGER_MAX_MONEY + 1, 0)).toBe(false);
        expect(scanLedgerIncrementSafe(0, SCAN_LEDGER_MAX_MONEY + 1)).toBe(false);
        expect(scanLedgerIncrementSafe(1, SCAN_LEDGER_MAX_MONEY)).toBe(false);
    });
});

describe('scanOperationSame', () => {
    it('operation ខុសរូបរាង ➜ មិនដូច ទោះទាំងសងខាងដូចគ្នា', () => {
        const broken = { ...admitted, count: 2 };
        expect(scanOperationSame(broken, broken)).toBe(false);
        expect(scanOperationSame(null, null)).toBe(false);
        expect(scanOperationSame(admitted, null)).toBe(false);
        expect(scanOperationSame(null, admitted)).toBe(false);
    });

    it('phase មិនរាប់ · គោលដៅរាប់តែពេល prepared', () => {
        expect(scanOperationSame(prepared, { ...prepared, phase: 'committed' })).toBe(true);
        expect(scanOperationSame(prepared, admitted)).toBe(false);
        expect(scanOperationSame(prepared, admitted, false)).toBe(true);
    });

    it.each([['actorUid', 'other'], ['scope', 'other'], ['birth', BIRTH + 1], ['cod', 6], ['dod', 2]])('%s ខុស ➜ មិនដូច', (key, value) => {
        expect(scanOperationSame(prepared, { ...prepared, [key]: value })).toBe(false);
        expect(scanOperationSame(admitted, { ...admitted, [key]: value }, false)).toBe(false);
    });

    it.each([['targetId', 'row_2'], ['payloadHash', 'b'.repeat(64)], ['phone', '099'], ['locker', 'B'], ['closedAt', 1]])('គោលដៅ %s ខុស ➜ មិនដូច', (key, value) => {
        expect(scanOperationSame(prepared, { ...prepared, [key]: value })).toBe(false);
        expect(scanOperationSame(prepared, { ...prepared, [key]: value }, false)).toBe(true);
    });
});

describe('scanRegistryOwned', () => {
    it('ម្ចាស់សោ Barcode ត្រូវដូចគ្រប់វាល គ្មានវាលលើស', () => {
        const owner = scanRegistryOwner(admitted);
        expect(owner).toEqual({ v: 2, intent: admitted.id, actorUid: admitted.actorUid, birth: admitted.birth });
        expect(scanRegistryOwned(owner, admitted)).toBe(true);
        for (const value of [null, true, 'x', { ...owner, extra: 1 }, without(owner, 'birth'), { ...owner, v: 1 }, { ...owner, intent: 'scan_' + 'f'.repeat(32) },
            { ...owner, actorUid: 'other' }, { ...owner, birth: BIRTH + 1 }, Object.assign([], owner)]) expect(scanRegistryOwned(value, admitted)).toBe(false);
    });
});

const marker = { intent: prepared.id, actorUid: 'owner', code: CODE, birth: BIRTH, slot: '1', payloadHash: HASH };
const other = { code: 'OTHER0001', createdAt: BIRTH - 5, cod: 3, dod: 0, isClosed: false };
const mine = { code: CODE, createdAt: BIRTH, scanIntent: prepared.id, cod: 5.5, dod: 1.25, locker: 'A', isClosed: false };
const rowOf = (change: any = {}, barcode: any = {}, mark: any = {}): any => ({
    id: 'row_1', scanDate: '2026-12-24', phone: '012345678', barcodes: [other, { ...mine, ...barcode }], scanPending: { ...marker, ...mark }, ...change
});

describe('scanPendingSlot', () => {
    it('គ្មានសញ្ញា ➜ undefined · សញ្ញាត្រូវ ➜ ទីតាំង', () => {
        expect([undefined, null, {}, rowOf({ scanPending: null })].map(row => scanPendingSlot(row))).toEqual([undefined, undefined, undefined, undefined]);
        expect(scanPendingSlot(rowOf())).toBe('1');
        expect(scanPendingSlot({ barcodes: [{ ...mine }], scanPending: { ...marker, slot: '0' } })).toBe('0');
    });

    it.each([false, 0, '', 'scan', 5, true])('សញ្ញាមិនមែន object (%s) ➜ null', scanPending => {
        expect(scanPendingSlot(rowOf({ scanPending }))).toBeNull();
    });

    it('សញ្ញាជាបញ្ជី ឬ function ដែលមានវាលគ្រប់ ➜ null', () => {
        expect(scanPendingSlot(rowOf({ scanPending: Object.assign([], marker) }))).toBeNull();
        expect(scanPendingSlot(rowOf({ scanPending: Object.assign(() => {}, marker) }))).toBeNull();
    });

    const wrong: [string, any][] = [['intent', 'scan_1'], ['actorUid', ''], ['actorUid', 'u'.repeat(2049)], ['code', ''], ['birth', 0], ['payloadHash', HASH.slice(1)],
        ['payloadHash', [HASH]], ['slot', 1], ['slot', '01'], ['slot', '-1'], ['slot', '1x'], ['extra', 1]];
    it.each(wrong)('សញ្ញា %s = %s ➜ null', (key, value) => {
        const row = rowOf({}, key === 'extra' || key === 'slot' ? {} : { [key === 'birth' ? 'createdAt' : key === 'intent' ? 'scanIntent' : key]: value }, { [key]: value });
        if (key === 'slot') row.barcodes = { [String(value)]: { ...mine } };
        expect(scanPendingSlot(row)).toBeNull();
    });

    it('លេខកូដវែងលើស 256 ➜ null ទោះ Barcode ដូចគ្នា', () => {
        const long = 'A'.repeat(257);
        expect(scanPendingSlot(rowOf({}, { code: long }, { code: long }))).toBeNull();
    });

    it.each([['code', 'OTHER0009'], ['createdAt', BIRTH + 1], ['scanIntent', 'scan_' + 'f'.repeat(32)]])('Barcode ក្នុងទីតាំងនោះ ៖ %s ខុស ➜ null', (key, value) => {
        expect(scanPendingSlot(rowOf({}, { [key]: value }))).toBeNull();
    });

    it('ទីតាំងទទេ ឬគ្មានបញ្ជី ➜ null', () => {
        expect(scanPendingSlot(rowOf({}, {}, { slot: '7' }))).toBeNull();
        expect(scanPendingSlot(rowOf({ barcodes: null }))).toBeNull();
    });
});

describe('scanConfirmedBarcodes', () => {
    it('លាក់តែកញ្ចប់ដែលកំពុងរក្សាទុក · សញ្ញាខូច ➜ null · គ្មានសញ្ញា ➜ ទាំងអស់', () => {
        expect(scanConfirmedBarcodes(rowOf())).toEqual([other]);
        expect(scanConfirmedBarcodes(rowOf({ scanPending: undefined }))).toHaveLength(2);
        expect(scanConfirmedBarcodes(rowOf({ scanPending: 'x' }))).toBeNull();
        expect(scanConfirmedBarcodes({})).toEqual([]);
        expect(scanConfirmedBarcodes(null)).toEqual([]);
    });
});

describe('scanPendingMatches', () => {
    const shut = { ...prepared, closedAt: BIRTH + 9 };

    it('ជួរដែលដាក់ដោយ operation នេះ ៖ បើក និងបិទ', () => {
        expect(scanPendingMatches(rowOf(), prepared)).toBe(true);
        expect(scanPendingMatches(rowOf({}, { closedAt: 0 }), prepared)).toBe(true);
        expect(scanPendingMatches(rowOf({}, { isClosed: true, closedAt: BIRTH + 9 }), shut)).toBe(true);
    });

    it('operation គ្មានគោលដៅ ឬខុសរូបរាង ➜ false', () => {
        expect(scanPendingMatches(rowOf(), admitted)).toBe(false);
        expect(scanPendingMatches(rowOf(), { ...admitted, phase: 'cancelled' })).toBe(false);
        expect(scanPendingMatches(rowOf(), { ...prepared, count: 2 })).toBe(false);
    });

    it('គ្មានជួរ · គ្មានសញ្ញា · សញ្ញាខូច ➜ false ដោយមិនបោះកំហុស', () => {
        for (const row of [null, undefined, {}, rowOf({ scanPending: undefined }), rowOf({ scanPending: 'x' })]) expect(scanPendingMatches(row, prepared)).toBe(false);
    });

    it.each([['ម្ចាស់កញ្ចប់ផ្សេង', { scanIntent: 'scan_' + 'f'.repeat(32) }], ['គ្មានម្ចាស់កញ្ចប់', { scanIntent: undefined }]])('សញ្ញាត្រូវ តែកញ្ចប់ក្នុងទីតាំង ៖ %s ➜ false', (_name, barcode) => {
        expect(scanPendingMatches(rowOf({}, barcode), prepared)).toBe(false);
    });

    const OTHER = 'scan_' + 'f'.repeat(32);
    it.each([
        ['intent', rowOf({}, { scanIntent: OTHER }, { intent: OTHER })],
        ['actorUid', rowOf({}, {}, { actorUid: 'other' })],
        ['code', rowOf({}, { code: 'OTHER0009' }, { code: 'OTHER0009' })],
        ['birth', rowOf({}, { createdAt: BIRTH + 1 }, { birth: BIRTH + 1 })],
        ['payloadHash', rowOf({}, {}, { payloadHash: 'b'.repeat(64) })]
    ])('សញ្ញារបស់ operation ផ្សេង (%s) ➜ false', (_name, row) => {
        expect(scanPendingSlot(row)).toBe('1');
        expect(scanPendingMatches(row, prepared)).toBe(false);
    });

    it.each([
        ['COD', rowOf({}, { cod: 6 })], ['DOD', rowOf({}, { dod: 2 })], ['ថ្ងៃស្កេន', rowOf({ scanDate: '2026-12-23' })], ['លេខទូរស័ព្ទ', rowOf({ phone: '099' })],
        ['Locker', rowOf({}, { locker: 'B' })], ['បិទហើយ', rowOf({}, { isClosed: true })], ['មិនមានសញ្ញាបិទ', rowOf({}, { isClosed: undefined })],
        ['មានម៉ោងបិទ', rowOf({}, { closedAt: BIRTH })]
    ])('ជួរបើក ៖ %s ខុស ➜ false', (_name, row) => {
        expect(scanPendingSlot(row)).toBe('1');
        expect(scanPendingMatches(row, prepared)).toBe(false);
    });

    it.each([['នៅបើក', { isClosed: false, closedAt: BIRTH + 9 }], ['ម៉ោងបិទខុស', { isClosed: true, closedAt: BIRTH + 8 }], ['គ្មានម៉ោងបិទ', { isClosed: true }]])(
        'ជួរបិទ ៖ %s ➜ false', (_name, barcode) => {
            expect(scanPendingMatches(rowOf({}, barcode), shut)).toBe(false);
        });
});
