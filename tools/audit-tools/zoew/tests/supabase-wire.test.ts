import { describe, expect, it } from 'vitest';
import {
    isBatchReply, isReplyDoc, isResetReply, isWriteReply, readAccountRow, readDocValue, readPullReply, readPurgeReply, readReplyDocs, readServerTime, readWriteReply
} from '../../../../ZoeW/src/services/supabase-wire';
import { isNode } from '../../../../ZoeW/src/services/supabase-node';
import { failureOf, failureText, isRecord, must } from '../../../../ZoeW/src/core/check';
import { deferred } from '../../../../ZoeW/src/core/deferred';

// ⛔ ចម្លើយពី Supabase ជា `unknown` រហូតដល់ឆ្លងមុខអានទាំងនេះ ៖ រូបរាងខុស ➜ កំហុស `bad_response` (App ចាត់ទុកជា «មិនដឹង» ហើយសាកម្តងទៀត)
//    មិនមែនជាទិន្នន័យទទេទេ។ ទិន្នន័យលុយដែលអានមិនយល់ មិនត្រូវបោះចោលស្ងាត់ៗ។
const code = (run: () => unknown) => {
    try { run(); } catch (error) { return failureOf(error).code; }
    return 'accepted';
};
const doc = { r: 'zoew_history', k: 'row1', v: { cod: 5 }, s: 3 };

describe('មុខអានចម្លើយ Supabase', () => {
    it.each([
        ['null', null], ['អត្ថបទ', 'x'], ['array', []], ['គ្មាន rows', { seq: 1 }], ['rows មិនមែន array', { seq: 1, rows: {} }],
        ['seq ជាអក្សរ', { seq: '1', rows: [] }], ['seq អវិជ្ជមាន', { seq: -1, rows: [] }], ['seq លើសចំនួនគត់សុវត្ថិភាព', { seq: 2 ** 53, rows: [] }],
        ['ជួរគ្មាន key', { seq: 1, rows: [{ r: 'a', v: 1, s: 1 }] }], ['ជួរគ្មាន seq', { seq: 1, rows: [{ r: 'a', k: 'b', v: 1 }] }],
        ['ជួរ null', { seq: 1, rows: [null] }],
        ['ជួរជា array', { rows: [['zoew_history', 'a', 1]], seq: 1 }],
        ['s អវិជ្ជមាន', { rows: [{ r: 'zoew_history', k: 'a', v: {}, s: -1 }], seq: 1 }],
        ['s មានក្បៀស', { rows: [{ r: 'zoew_history', k: 'a', v: {}, s: 1.5 }], seq: 1 }],
        ['s លើសចំនួនគត់', { rows: [{ r: 'zoew_history', k: 'a', v: {}, s: JSON.parse('1e999') }], seq: 1 }],
        ['ជួរទី 2 ខូច', { rows: [{ r: 'zoew_history', k: 'a', v: {}, s: 1 }, { r: 'zoew_history', k: 'b', v: {}, s: '2' }], seq: 2 }]
    ])('pull ៖ %s ➜ bad_response', (_name, value) => {
        expect(code(() => readPullReply(value))).toBe('bad_response');
    });

    it('pull ត្រឹមត្រូវ ➜ object ដដែល (មិនចម្លង) រួមទាំងជួរលុបដែលគ្មាន v', () => {
        const reply = { seq: 9, rows: [doc, { r: 'zoew_trash', k: 'gone', s: 9 }, { r: 'zoew_settings', k: 'x', v: null, s: 9 }] };
        expect(readPullReply(reply)).toBe(reply);
    });

    it.each([
        ['null', null], ['គ្មាន docs', {}], ['docs ជា object', { docs: {} }], ['doc គ្មាន root', { docs: [{ k: 'a', v: 1 }] }], ['doc មាន seq ជាអក្សរ', { docs: [{ ...doc, s: '3' }] }]
    ])('read ៖ %s ➜ bad_response មិនមែន «គ្មានទិន្នន័យ»', (_name, value) => {
        expect(code(() => readReplyDocs(value))).toBe('bad_response');
    });

    it('read ទទេពិត ➜ [] · doc ដែលគ្មាន s ឬ s ជា null នៅអានបាន', () => {
        expect(readReplyDocs({ docs: [], now: 1 })).toEqual([]);
        expect(readReplyDocs({ docs: [{ r: 'a', k: 'b', v: null, s: null }, { r: 'a', k: 'c' }] })).toHaveLength(2);
        expect(isReplyDoc(undefined)).toBe(false);
    });

    it('write ៖ ត្រូវប្រាប់ ok ឬ conflict ច្បាស់ ➜ ក្រៅពីនេះ «មិនដឹង»', () => {
        expect(isWriteReply({ ok: true, seq: 1 })).toBe(true);
        expect(isWriteReply({ conflict: true, value: null })).toBe(true);
        for (const value of [null, {}, { ok: 1 }, { ok: false }, { ok: 'true' }, [], 'ok']) expect(code(() => readWriteReply(value))).toBe('bad_response');
    });

    it('ម៉ោង server ៖ មានតែលេខ · ក្រៅពីនេះ NaN (មិនមែន 0)', () => {
        expect(readServerTime(1793358000000)).toBe(1793358000000);
        for (const value of [null, undefined, '1793358000000', {}, []]) expect(readServerTime(value)).toBeNaN();
    });

    it('គណនី ៖ [] = គ្មានសមាជិកភាព · ចម្លើយអានមិនយល់ = កំហុស (មិនមែន «គ្មានគណនី»)', () => {
        const row = { tenant_id: 't', status: 'active' };
        expect(readAccountRow([row])).toBe(row);
        expect(readAccountRow([])).toBeNull();
        for (const value of [null, undefined, {}, row, [null], [{}], [{ tenant_id: 't' }], [{ tenant_id: 1, status: 'active' }]]) expect(code(() => readAccountRow(value))).toBe('bad_response');
    });

    it('purge ៖ គ្រប់ field ដែលសម្រេចលុយត្រូវមាន', () => {
        const good = { ok: true, seq: 4, now: 5, docs: [doc], purge: { outcome: 'applied' } };
        expect(readPurgeReply(good)).toBe(good);
        for (const change of [{ ok: false }, { seq: '4' }, { now: 0 }, { now: Infinity }, { docs: null }, { purge: null }, { purge: [] }]) expect(code(() => readPurgeReply({ ...good, ...change }))).toBe('bad_response');
    });

    it('batch ៖ ចំនួន លំដាប់ op និងជួរ seq ត្រូវត្រូវគ្នា', () => {
        const good = { ok: true, startSeq: 2, seq: 3, docs: [doc], results: [{ opId: 'a', status: 'applied' }] };
        expect(isBatchReply(good, ['a'])).toBe(true);
        for (const change of [{ ok: false }, { seq: 1 }, { results: [] }, { results: [{ opId: 'b', status: 'applied' }] }, { results: [{ opId: 'a' }] },
            { docs: [{ ...doc, s: 2 }] }, { docs: [{ ...doc, s: 4 }] }, { docs: [{ r: 'a', k: 'b', s: 3 }] }]) {
            expect(isBatchReply({ ...good, ...change }, ['a']), JSON.stringify(change)).toBe(false);
        }
    });

    it('កំណត់បញ្ជីយកឡើងវិញ ៖ seq · now · docs · replayed ត្រូវមានប្រភេទត្រឹមត្រូវ', () => {
        const good = { seq: 1, now: 2, docs: [] };
        expect(isResetReply(good) && isResetReply({ ...good, replayed: true })).toBe(true);
        for (const change of [{ seq: null }, { now: 0 }, { docs: undefined }, { replayed: 'yes' }]) expect(isResetReply({ ...good, ...change })).toBe(false);
    });

    it('អានតម្លៃមួយតាម key ៖ គ្មាន doc ➜ undefined · ចម្លើយខូច ➜ null', () => {
        expect(readDocValue({ docs: [doc] }, 'row1')).toEqual({ cod: 5 });
        expect(readDocValue({ docs: [doc] }, 'other')).toBeUndefined();
        expect(readDocValue('x', 'row1')).toBeNull();
    });
});

describe('ការពិនិត្យមូលដ្ឋាន', () => {
    it('isNode ៖ តម្លៃ JSON តែប៉ុណ្ណោះ', () => {
        for (const value of [null, 0, '', false, {}, []]) expect(isNode(value)).toBe(true);
        for (const value of [undefined, () => {}, Symbol('x'), 1n]) expect(isNode(value)).toBe(false);
    });

    it('must ៖ 0 · false · "" ជាតម្លៃពិត · null/undefined ➜ TypeError ដែលប្រាប់ឈ្មោះ', () => {
        for (const value of [0, false, '', NaN]) expect(must(value, 'x')).toBe(value);
        for (const value of [null, undefined]) expect(() => must(value, 'claimed row')).toThrow(new TypeError('claimed row is missing'));
    });

    it('failureOf · failureText ៖ អ្វីដែលបោះមិនមែន Error ក៏អានបាន ហើយមិនបោះបន្ត', () => {
        const refused = Object.assign(new Error('refused'), { code: 'PERMISSION_DENIED' });
        expect(failureOf(refused).code).toBe('PERMISSION_DENIED');
        expect(failureText(refused)).toBe('refused');
        for (const value of [null, undefined, 'text', 7, {}, { message: 4 }]) expect(failureText(value)).toBe('');
        expect(isRecord([]) || isRecord(null)).toBe(false);
    });

    it('deferred ៖ ដោះស្រាយ ឬបដិសេធពីខាងក្រៅ', async () => {
        const done = deferred<number>(), refused = deferred();
        done.resolve(4);
        refused.reject(new Error('no'));
        await expect(done.promise).resolves.toBe(4);
        await expect(refused.promise).rejects.toThrow('no');
    });
});
