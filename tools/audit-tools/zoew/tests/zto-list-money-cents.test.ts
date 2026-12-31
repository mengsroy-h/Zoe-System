import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
/**
 * ⛔ COD/DOD ពីបញ្ជី ZTO ត្រូវបង្គត់ជាសេនពេលទទួល (A557 · សំណើម្ចាស់គម្រោង «A557កែអោយស្អាតចុះ»)។
 *
 * ZTO (Cookie `pickNumber()` · Palm `cod`/`dod`) អាចផ្ញើតម្លៃលើស ២ ខ្ទង់ (ឧ. `1.005`)។ មុនការកែ `ztoListRowOf()` រក្សាវាដដែល ៖
 *   · Supabase ៖ `zoe_scan_commit_v3` បដិសេធ (`bad_request` · `money`) ➜ កញ្ចប់រាប់ «បរាជ័យ» ហើយមិនបញ្ចូល
 *   · Firebase ៖ rules ទទួល ➜ backend ពីរខុសគ្នា · ប្រអប់បង្ហាញ `toFixed(2)` ខុសពីតម្លៃដែលរក្សាទុក
 *   · leaf collected (`collectedMarkValueOf()` បង្គត់ JS) ≠ `round(cod, 2)` របស់ SQL (`1.005` ➜ `1` ធៀប `1.01`)
 * ក្រោយការកែ ៖ តម្លៃជួរ = ការបង្គត់ជាសេនរបស់ App (`statsMoney()`: ដូចការស្កេនដោយដៃ) ➜ ឆ្លងកិច្ចសន្យាប្រូតូកូលស្កេន (`scanProtocolMoney()`) ·
 * leaf collected ស្មើតម្លៃដែលរក្សាទុក (ការបង្គត់ទាំង ២ ខាងដូចគ្នា) · ផ្លូវមកដល់ និងផ្លូវ Sign-only ដូចគ្នា។ ផ្នែក PostgreSQL ពិត ៖ `zto-list-money-cents.pg.test.ts`។
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { classifyZtoListRows, ztoListRowOf } from '../../../../ZoeW/src/features/zto-list-sync';
import { scanProtocolMoney } from '../../../../ZoeW/src/domain/scan-protocol';
import { collectedMarkValueOf } from '../../../../ZoeW/src/domain/collected';
import { statsMoney } from '../../../../ZoeW/src/domain/ledger';
import { pickupBarcodeKey } from '../../../../ZoeW/src/domain/pickup';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';

const SUBCENT = [1.005, 2.675, 0.285, 1.115, 8.345, 10.004, 3.4567, 0.001, 0.009, 99999.995, 12.3449999];
const today = () => getZoneDateKey(Date.now(), 0);

function raw(barcode: string, cod: unknown, dod: unknown) {
    return { barcode, phone: '081000001', cod, dod, at: today() + ' 08:00:00', ztoClosed: null, skip: '', from: '' };
}

function expectCents(value: number, input: unknown) {
    expect(scanProtocolMoney(value), 'តម្លៃ ' + String(input) + ' ➜ ' + value + ' ឆ្លងកិច្ចសន្យាប្រូតូកូលស្កេន').toBe(true);
    expect(value).toBe(statsMoney(input));
    expect(collectedMarkValueOf({ cod: value, dod: value }), 'leaf collected ស្មើតម្លៃដែលរក្សាទុក').toEqual({ c: value, d: value });
}

describe('A557 ៖ COD/DOD ពីបញ្ជី ZTO បង្គត់ជាសេនពេលទទួល', () => {
    it('`ztoListRowOf()` ៖ តម្លៃក្រោមសេនគ្រប់ទម្រង់ (លេខ · អត្ថបទ) ➜ សេន ដូចការបង្គត់របស់ App', () => {
        for (const value of SUBCENT) {
            for (const input of [value, String(value)]) {
                const row = ztoListRowOf(raw('ZTM0000001', input, input), pickupBarcodeKey('ZTM0000001'));
                expectCents(row.cod, input);
                expectCents(row.dod, input);
                expect(Math.abs(row.cod - value)).toBeLessThanOrEqual(0.005 + 1e-9);
            }
        }
    });

    it('គោលការណ៍បង្គត់តែមួយ (A1097) ៖ ពាក់កណ្តាលសេនឡើង ដូច `round(numeric, 2)` របស់ PostgreSQL', () => {
        for (const [input, cents] of [[1.005, 1.01], [1.015, 1.02], [2.675, 2.68], [10.075, 10.08], ['1.005', 1.01]] as const) {
            const row = ztoListRowOf(raw('ZTM0000004', input, input), pickupBarcodeKey('ZTM0000004'));
            expect([row.cod, row.dod], String(input)).toEqual([cents, cents]);
        }
    });

    it('ទិសផ្ទុយ ៖ តម្លៃជាសេនរួច មិនប្រែ (គ្មានការបង្គត់ទ្វេ · គ្មានកំហុសអណ្តែត)', () => {
        for (const value of [0, 0.01, 0.1, 0.29, 1.01, 1.25, 2.68, 19.99, 100000, 0.3]) {
            const row = ztoListRowOf(raw('ZTM0000002', value, value), pickupBarcodeKey('ZTM0000002'));
            expect(row.cod).toBe(value);
            expect(row.dod).toBe(value);
        }
    });

    it('តម្លៃមិនត្រឹមត្រូវ ឬអវិជ្ជមាន ➜ 0 (ដូចការស្កេនដោយដៃ ៖ `cod < 0` ➜ 0)', () => {
        for (const bad of [-1, -0.005, -12.5, NaN, Infinity, -Infinity, 'abc', '12abc', '', null, undefined, {}]) {
            const row = ztoListRowOf(raw('ZTM0000003', bad, bad), pickupBarcodeKey('ZTM0000003'));
            expect(row.cod, 'COD ' + String(bad)).toBe(0);
            expect(row.dod, 'DOD ' + String(bad)).toBe(0);
        }
    });

    it('`classifyZtoListRows()` ៖ ផ្លូវមកដល់ និងផ្លូវ Sign-only ផ្តល់ជួរជាសេនដូចគ្នា (ផ្លូវតែមួយទៅការនាំចូល)', () => {
        const range = { from: today(), to: today() };
        const signed = [{ barcode: 'ZTM0000005', phone: '081000002', cod: 2.675, dod: 1.005, at: today() + ' 09:00:00', from: '' }];
        const out = classifyZtoListRows([raw('ZTM0000004', 1.005, 0.285)], [], [], signed, range, {});
        const arrival = out.fresh.find((row: any) => row.barcode === 'ZTM0000004');
        const signedOnly = out.fresh.find((row: any) => row.barcode === 'ZTM0000005');
        expect(arrival && signedOnly, 'ជួរទាំង ២ ចូលក្រុម «ថ្មី»').toBeTruthy();
        expect(signedOnly.signedOnly).toBe(true);
        expectCents(arrival.cod, 1.005);
        expectCents(arrival.dod, 0.285);
        expectCents(signedOnly.cod, 2.675);
        expectCents(signedOnly.dod, 1.005);
    });
});

beforeEach(() => {
    resetServerClock();
    acceptServerClockOffset(1, { epochMs: Date.now(), wallMs: Date.now(), monotonicMs: performance.now() } as any, false);
});
afterEach(() => resetServerClock());
