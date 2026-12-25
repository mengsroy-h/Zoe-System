/**
 * ⛔ A967 ៖ ការដកប្រាក់ដែលដាច់កណ្តាល ត្រូវបញ្ចប់ **តែម្តង** ទោះ token មុនការដករុញចេញពី ring `ops` (១២ token) អស់។
 *    ring ខែទទួល token ពីរាល់ការស្កេន (`op_m…`) លើ backend ទាំងពីរ ➜ ស្កេន ១២ ដងប៉ុណ្ណោះ ភស្តុតាង «មុនការដក» បាត់
 *    ➜ ការដកជាប់ «មិនអាចផ្ទៀងផ្ទាត់» ហើយប្រាក់ថ្ងៃ/ខែនៅខ្ពស់ជាងកញ្ចប់រហូតដល់ពេលលុបចេញពីធុងសំរាម។
 *    ភស្តុតាងដែលនៅ ៖ `ded/<trashId>` ចុះក្នុងការសរសេរតែមួយជាមួយការដក ហើយគ្រប់អ្នកសរសេរយកវាតាម ➜ ring ពេញ · គ្រប់ token
 *    ការដក/បូកវិញក្នុង ring មានបង្កាន់ដៃក្នុង `ded` · គ្មានបង្កាន់ដៃរបស់យើង ➜ ការដកមិនដែលចុះ។
 *    ⛔ គ្មានបង្កាន់ដៃ `ded` ហើយ token មិនស្គាល់ · token ការដកគ្មានបង្កាន់ដៃ · ring មិនពេញ · `prior` ទទេ · record បាត់ ➜ HOLD ដដែល។
 */
import { describe, expect, it } from 'vitest';
import {
    LEDGER_OP_RING_MAX, ledgerDedOf, ledgerEventDecision, ledgerEventToken, ledgerJournalUpdate, ledgerOpRing, ledgerOpRingOf, ledgerPriorSeen, ledgerRecordTokens
} from '../../../../ZoeW/src/domain/ledger';

const DAY = '2026-09-20';
const MONTH = '2026-09';
const MINE = 'id_mine';
const AT = 1790000000000;
const hex = (n: number) => n.toString(16).padStart(32, '0');
const copy = <T,>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)));

type Bucket = 'daily' | 'monthly';
const fresh = () => ({ codDollar: 500, dodDollar: 0, totalCount: 60, op: 'op_seedtoken01', ops: { op_seedtoken01: 1 } });
const write = (bucket: Bucket, record: any, intent: any) => {
    const key = bucket === 'daily' ? DAY : MONTH;
    const next: any = ledgerJournalUpdate(bucket === 'daily' ? copy(record) : { [key]: copy(record) }, { bucket, key, ...intent });
    return next === undefined ? record : bucket === 'daily' ? next : next[key];
};
const keyed = (bucket: Bucket, record: any, trashId: string, at: number, mode: 'deduct' | 'undo') => write(bucket, record, {
    kind: 'ledger-event', keyed: true, trashId, at, mode, token: ledgerEventToken(trashId, at, mode === 'undo' ? 'u' : 'd'), amounts: { cod: 5, dod: 0, count: 1 }, prior: null
});
const scan = (record: any, n: number) => ({ ...record, codDollar: record.codDollar + 5, totalCount: record.totalCount + 1, op: 'op_m' + hex(n), ops: ledgerOpRing(record, 'op_m' + hex(n)) });
const adjust = (bucket: Bucket, record: any, n: number) => write(bucket, record, { kind: 'revenue-delta', token: 'op_' + String(n).padStart(12, 'x'), cod: 1, dod: 0, count: 0 });
const deduct = (bucket: Bucket, record: any, prior: any) => ledgerEventDecision(bucket === 'daily', 'deduct', record, MINE, AT, prior, undefined);
const times = (n: number, run: (i: number) => void) => { for (let i = 0; i < n; i++) run(i); };

describe('A967 ៖ ring រុញ token មុនការដកចេញ ➜ បង្កាន់ដៃ `ded` ជាអ្នកសម្រេច', () => {
    it('ស្កេន ១២ ក្រោយការដាច់ · ខែគ្មានការដកផ្សេង ➜ ការដកមិនដែលចុះ ➜ ដកតែម្តង', () => {
        let month: any = fresh();
        const prior = ledgerRecordTokens(month);
        times(LEDGER_OP_RING_MAX, (i) => { month = scan(month, i + 1); });
        expect(ledgerPriorSeen(month, prior)).toBe(false);
        expect(deduct('monthly', month, prior)).toEqual({ state: 'apply', sign: -1 });
        const landed = keyed('monthly', month, MINE, AT, 'deduct');
        expect(deduct('monthly', landed, prior).state).toBe('already');
    });

    it('ការដក ១២ របស់អ្នកដទៃនៅថ្ងៃដដែល ➜ បង្កាន់ដៃគ្រប់គ្នានៅ · របស់យើងគ្មាន ➜ ដកតែម្តង', () => {
        let day: any = fresh();
        const prior = ledgerRecordTokens(day);
        times(LEDGER_OP_RING_MAX, (i) => { day = keyed('daily', day, 'id_other' + i, AT + i + 1, 'deduct'); });
        expect(ledgerPriorSeen(day, prior)).toBe(false);
        expect(deduct('daily', day, prior)).toEqual({ state: 'apply', sign: -1 });
    });

    it('ការដករបស់យើងចុះរួច (ចម្លើយបាត់) ហើយ ring រុញ token ចេញ ➜ «រួចហើយ» មិនដកលើកទី ២', () => {
        for (const bucket of ['daily', 'monthly'] as const) {
            let record: any = fresh();
            const prior = ledgerRecordTokens(record);
            record = keyed(bucket, record, MINE, AT, 'deduct');
            times(LEDGER_OP_RING_MAX + 3, (i) => { record = bucket === 'daily' ? keyed(bucket, record, 'id_other' + i, AT + i + 1, 'deduct') : scan(record, i + 1); });
            expect(Object.keys(ledgerOpRingOf(record))).not.toContain(ledgerEventToken(MINE, AT, 'd'));
            expect(deduct(bucket, record, prior).state, bucket).toBe('already');
        }
    });

    it('កញ្ចប់ត្រឡប់មកវិញ ៖ ការដកមិនដែលចុះ ➜ ការបូកវិញជា «គ្មានអ្វីត្រូវបូក» ទាំងថ្ងៃ ទាំងខែ', () => {
        let day: any = fresh(); let month: any = fresh();
        const prior = { d: ledgerRecordTokens(day), m: ledgerRecordTokens(month) };
        times(LEDGER_OP_RING_MAX, (i) => { day = keyed('daily', day, 'id_other' + i, AT + i + 1, 'deduct'); month = scan(month, i + 1); });
        const uprior = { d: ledgerRecordTokens(day), m: ledgerRecordTokens(month) };
        expect(ledgerEventDecision(true, 'undo', day, MINE, AT, prior.d, undefined).state).toBe('absent');
        expect(ledgerEventDecision(false, 'undo', month, MINE, AT, null, prior.m).state).toBe('absent');
        times(LEDGER_OP_RING_MAX, (i) => { month = scan(month, i + 100); });
        expect(ledgerPriorSeen(month, uprior.m)).toBe(false);
        expect(ledgerEventDecision(false, 'undo', month, MINE, AT, uprior.m, prior.m).state).toBe('absent');
        expect(ledgerEventDecision(false, 'undo', month, MINE, AT, uprior.m, undefined).state, 'ខែគ្មានបង្កាន់ដៃ តែថ្ងៃមិនមែន «absent» ➜ មិនសន្មត').toBe('unknown');
    });
});

describe('⛔ អ្វីដែលនៅ HOLD ៖ គ្មានបង្កាន់ដៃដែលទុកចិត្តបាន ➜ មិនប៉ះលុយ', () => {
    const rolled = (build: (i: number, record: any) => any, start: any = fresh()) => {
        let record = start;
        times(LEDGER_OP_RING_MAX, (i) => { record = build(i, record); });
        return record;
    };
    const prior = ['op_seedtoken01'];

    it('token មិនស្គាល់ ១២ ដោយគ្មាន `ded` (អ្នកសរសេរដែលមិនយក `ded` តាម)', () => {
        const record = rolled((i, r) => ({ codDollar: r.codDollar, dodDollar: 0, totalCount: r.totalCount, op: 'op_other' + String(i).padStart(4, '0'), ops: ledgerOpRing(r, 'op_other' + String(i).padStart(4, '0')) }));
        expect(deduct('daily', record, prior).state).toBe('unknown');
        expect(deduct('monthly', record, prior).state).toBe('unknown');
        expect(ledgerEventDecision(true, 'undo', record, MINE, AT, prior, undefined).state).toBe('unknown');
        expect(ledgerEventDecision(false, 'undo', record, MINE, AT, null, prior).state).toBe('unknown');
    });

    it('ស្កេន ១១ + token មិនស្គាល់ ១ ដោយគ្មាន `ded`', () => {
        const record = rolled((i, r) => (i === 4 ? { ...r, op: 'op_unknown00001', ops: ledgerOpRing(r, 'op_unknown00001') } : scan(r, i + 1)));
        expect(ledgerDedOf(record, MINE)).toBeNull();
        expect(deduct('monthly', record, prior).state).toBe('unknown');
    });

    it('token ការដកក្នុង ring គ្មានបង្កាន់ដៃ ➜ មាននរណាម្នាក់ធ្វើឱ្យ `ded` បាត់', () => {
        const record: any = rolled((i, r) => keyed('daily', r, 'id_other' + i, AT + i + 1, 'deduct'));
        expect(deduct('daily', record, prior).state).toBe('apply');
        for (const gone of ['id_other0', 'id_other11']) {
            const dropped = copy(record);
            delete dropped.ded[gone];
            expect(deduct('daily', dropped, prior).state, gone).toBe('unknown');
        }
        const undone: any = keyed('daily', record, 'id_other0', AT + 1, 'undo');
        expect([ledgerEventToken('id_other0', AT + 1, 'd'), ledgerEventToken('id_other0', AT + 1, 'u')].map((token) => Object.keys(ledgerOpRingOf(undone)).includes(token))).toEqual([false, true]);
        expect(deduct('daily', undone, prior).state, 'token បូកវិញដែលមានបង្កាន់ដៃ').toBe('apply');
        delete undone.ded.id_other0;
        expect(deduct('daily', undone, prior).state, 'token បូកវិញគ្មានបង្កាន់ដៃ').toBe('unknown');
    });

    it('ring មិនពេញ · `prior` ទទេ · record បាត់', () => {
        let short: any = { codDollar: 500, dodDollar: 0, totalCount: 60 };
        times(LEDGER_OP_RING_MAX - 1, (i) => { short = scan(short, i + 1); });
        expect(Object.keys(ledgerOpRingOf(short))).toHaveLength(LEDGER_OP_RING_MAX - 1);
        expect(deduct('monthly', short, prior).state, 'ring មិនពេញ = ring ត្រូវបានលុប មិនមែនរុញ').toBe('unknown');
        const full = scan(short, 77);
        expect(deduct('monthly', full, prior).state).toBe('apply');
        expect(deduct('monthly', full, []).state, '`prior` ទទេ ➜ HOLD (ជម្រើសម្ចាស់ហាង)').toBe('unknown');
        expect(ledgerEventDecision(true, 'undo', full, MINE, AT, [], undefined).state).toBe('unknown');
        for (const missing of [null, undefined, {}, 'x', []]) expect(deduct('daily', missing, prior).state).toBe('unknown');
    });

    it('ព្រឹត្តិការណ៍ថ្មីជាងរបស់កញ្ចប់ដដែល ➜ បង្កាន់ដៃចាស់អាចត្រូវបានជំនួស ➜ មិនសន្មត · ព្រឹត្តិការណ៍ចាស់ជាង ➜ របស់យើងមិនដែលចុះ', () => {
        const later: any = rolled((i, r) => scan(r, i + 1), keyed('monthly', fresh(), MINE, AT + 1, 'deduct'));
        expect(deduct('monthly', later, prior).state).toBe('unknown');
        const older: any = rolled((i, r) => scan(r, i + 1), keyed('monthly', keyed('monthly', fresh(), MINE, AT - 1, 'deduct'), MINE, AT - 1, 'undo'));
        expect(ledgerDedOf(older, MINE)).toMatchObject({ at: AT - 1, back: true });
        expect(deduct('monthly', older, prior).state).toBe('apply');
    });
});

describe('ការវាស់ដោយសេណារីយ៉ូចៃដន្យ ៖ ការសម្រេចមិនដែលផ្ទុយនឹងការពិត', () => {
    const random = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    it('ការដកដែលចុះរួច ➜ មិនដែល «ដក» ទៀត · ការដកដែលមិនចុះ ➜ មិនដែល «រួចហើយ»', () => {
        let finished = 0; let held = 0; let landedRuns = 0;
        for (let seed = 1; seed <= 1500; seed++) {
            const next = random(seed);
            const bucket: Bucket = next() < 0.5 ? 'daily' : 'monthly';
            let record: any = fresh();
            const others: { id: string; at: number; back: boolean }[] = [];
            let n = 0;
            const step = () => {
                n++;
                const pick = next();
                if (bucket === 'monthly' && pick < 0.6) record = scan(record, seed * 1000 + n);
                else if (pick < 0.75) { const other = { id: 'id_o' + n, at: AT + n, back: false }; record = keyed(bucket, record, other.id, other.at, 'deduct'); others.push(other); }
                else if (pick < 0.85 && others.some((o) => !o.back)) { const other = others.filter((o) => !o.back)[0]; record = keyed(bucket, record, other.id, other.at, 'undo'); other.back = true; }
                else if (pick < 0.93) record = adjust(bucket, record, seed * 1000 + n);
            };
            times(Math.floor(next() * 20), step);
            const prior = ledgerRecordTokens(record);
            const landed = next() < 0.5;
            if (landed) { record = keyed(bucket, record, MINE, AT, 'deduct'); landedRuns++; }
            times(Math.floor(next() * 40), step);
            const verdict = deduct(bucket, record, prior).state;
            const undo = ledgerEventDecision(bucket === 'daily', 'undo', record, MINE, AT, bucket === 'daily' ? prior : null, prior).state;
            const story = JSON.stringify({ seed, bucket, landed, verdict, undo });
            if (landed) {
                expect(verdict, story).toBe('already');
                expect(undo, story).toBe('apply');
            } else {
                expect(['apply', 'unknown'], story).toContain(verdict);
                expect(['absent', 'unknown'], story).toContain(undo);
                expect(verdict === 'apply', story).toBe(undo === 'absent');
                if (verdict === 'apply') finished++; else held++;
            }
        }
        expect(landedRuns).toBeGreaterThan(500);
        expect(finished).toBeGreaterThan(500);
        expect(held / (held + finished), 'HOLD ត្រូវកម្រ ៖ តែពេលកែស្ថិតិដោយដៃនៅ ring ហើយគ្មានបង្កាន់ដៃណាមួយ').toBeLessThan(0.05);
    });
});
