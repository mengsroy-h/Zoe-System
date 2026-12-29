import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SB_WRITE_SLOT_AGING_MS } from '../../../../ZoeW/src/services/supabase-rtdb';

// ជួររង់ចាំសរសេររបស់អាដាប់ទ័រ Supabase ៖ ឧបករណ៍មួយផ្ញើការសរសេរម្តងមួយ។ វាស់តាម RPC ដែលចេញពិត (លំដាប់ និងចំនួនក្នុងពេលតែមួយ)
// មិនអានឈ្មោះខាងក្នុងទេ ➜ តេស្តដដែលរត់បានទាំងមុន និងក្រោយពេលជួរផ្លាស់ទៅឯកសារផ្ទាល់ខ្លួន។
const TENANT = 'tenant-slot';
const TOPIC = 'zoe:' + TENANT;
const SCOPE = 'https://write-slot.supabase.co|slot-user';
const OPS = 'zoew_scan_operations/';

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 20));
async function until(fn: () => boolean, label: string) {
    for (let i = 0; i < 400 && !fn(); i++) await new Promise<void>((resolve) => setTimeout(resolve, 5));
    expect(fn(), label).toBe(true);
}
const hooks = () => ({ onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() });

type Sent = { key: string; answer: () => void };

function shop() {
    let seq = 1;
    const sent: Sent[] = [];
    const waiting = new Set<string>();
    const transport = {
        ping: async () => true,
        subscribe: () => () => {},
        rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_now') return Date.now();
            if (fn === 'zoe_pull' || fn === 'zoe_pull_delta') {
                return { seq, more: false, reset: args.p_since === 0, head: seq, tenant: TENANT, now: Date.now(), rows: [] };
            }
            if (fn !== 'zoe_write_v2') throw new Error('Unexpected RPC ' + fn);
            const key = args.p_ops.map((op: any) => op.p[1]).join('+');
            waiting.add(key);
            await new Promise<void>((resolve) => { sent.push({ key, answer: resolve }); });
            waiting.delete(key);
            seq++;
            return { ok: true, seq, startSeq: seq - 1, now: Date.now(), docs: args.p_ops.map((op: any) => ({ r: op.p[0], k: op.p[1], v: op.v, s: seq })) };
        }
    };
    const db: any = createSupabaseDatabase(transport as any, hooks() as any, { pollFallbackMs: 600000, rpcTimeoutMs: 600000, retryStepsMs: [5, 10] });
    const signIn = async () => {
        db.setTenantTopic(TOPIC);
        db.setAuthed(true, SCOPE);
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
    };
    const put = (path: string, value: unknown) => {
        const done = db.set(db.ref(path), value);
        done.catch(() => {});
        return done;
    };
    const keys = () => sent.map((call) => call.key);
    const drain = async (count: number) => {
        for (let i = 0; i < count; i++) {
            await until(() => sent.length > i, 'ការសរសេរទី ' + (i + 1) + ' ចេញ');
            await settle();
            expect(sent.length, 'ក្នុងពេលតែមួយមានការសរសេរមួយ').toBe(i + 1);
            sent[i].answer();
        }
    };
    return { db, sent, waiting, signIn, put, keys, drain };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('ជួររង់ចាំសរសេររបស់ Supabase', () => {
    it('ចេញតាមអាទិភាពនៃជំហានស្កេន ហើយអាទិភាពស្មើគ្នាចេញតាមលំដាប់មកដល់', async () => {
        const { db, put, signIn, keys, drain } = shop();
        try {
            await signIn();
            put('zoew_settings/first', 1);
            await settle();
            const queued: Array<[string, unknown]> = [
                [OPS + 'admitted', { phase: 'admitted' }],
                ['zoew_barcode_registry/registry', { holder: 'x' }],
                [OPS + 'prepared', { phase: 'prepared' }],
                ['zoew_monthly_revenue_cod_dod/month', { codDollar: 1 }],
                ['zoew_scan_history_cod_dod/history', { phone: '012' }],
                [OPS + 'committed', { phase: 'committed' }],
                ['zoew_settings/other', 2],
                [OPS + 'cancelled', { phase: 'cancelled' }]
            ];
            for (const [path, value] of queued) put(path, value);
            const pair = db.update(db.ref(), { 'zoew_barcode_registry/pair1': { holder: 'y' }, 'zoew_barcode_registry/pair2': { holder: 'y' } });
            pair.catch(() => {});
            await settle();
            await drain(10);
            expect(keys()).toEqual(['first', 'committed', 'other', 'cancelled', 'pair1+pair2', 'history', 'month', 'prepared', 'registry', 'admitted']);
        } finally { db.close('test'); }
    });

    it('ការសរសេរដែលរង់ចាំគ្រប់ពិដាន ចេញមុនការសរសេរថ្មីដែលមានអាទិភាពខ្ពស់ជាង · មុនពិដាន ➜ អាទិភាពនៅសម្រេច', async () => {
        for (const [waited, expected] of [
            [SB_WRITE_SLOT_AGING_MS - 1, ['first', 'late', 'registry', 'admitted']],
            [SB_WRITE_SLOT_AGING_MS, ['first', 'admitted', 'registry', 'late']]
        ] as Array<[number, string[]]>) {
            let now = Date.now();
            vi.spyOn(Date, 'now').mockImplementation(() => now);
            const { db, put, signIn, keys, drain } = shop();
            try {
                await signIn();
                put('zoew_settings/first', 1);
                await settle();
                put(OPS + 'admitted', { phase: 'admitted' });
                put('zoew_barcode_registry/registry', { holder: 'x' });
                await settle();
                now += waited;
                put(OPS + 'late', { phase: 'committed' });
                await settle();
                await drain(4);
                expect(keys(), 'រង់ចាំ ' + waited + ' ms').toEqual(expected);
            } finally {
                db.close('test');
                vi.restoreAllMocks();
            }
        }
    });

    it('នាឡិកាទូរស័ព្ទថយក្រោយ ➜ ការសរសេរដែលគ្រប់ពិដាននៅតែចេញមុន ទោះវាមកដល់ក្រោយក៏ដោយ', async () => {
        const start = Date.now();
        let now = start;
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        const { db, put, signIn, keys, drain } = shop();
        try {
            await signIn();
            put('zoew_settings/first', 1);
            await settle();
            now = start + 1000;
            put(OPS + 'committed', { phase: 'committed' });
            await settle();
            now = start;
            put(OPS + 'admitted', { phase: 'admitted' });
            await settle();
            now = start + SB_WRITE_SLOT_AGING_MS;
            await drain(3);
            expect(keys()).toEqual(['first', 'admitted', 'committed']);
        } finally { db.close('test'); }
    });

    it('ចម្លើយយឺតរបស់វគ្គចាស់មិនដោះជួររបស់វគ្គថ្មីទេ', async () => {
        const { db, put, sent, waiting, signIn, keys } = shop();
        try {
            await signIn();
            put('zoew_settings/old', 1);
            await settle();
            expect(keys()).toEqual(['old']);
            db.resetForSignOut();
            await signIn();
            put('zoew_settings/holder', 2);
            await until(() => sent.length === 2, 'វគ្គថ្មីមិនរង់ចាំចម្លើយវគ្គចាស់');
            put('zoew_settings/next', 3);
            await settle();
            sent[0].answer();
            await settle();
            expect(keys()).toEqual(['old', 'holder']);
            expect([...waiting]).toEqual(['holder']);
            sent[1].answer();
            await until(() => sent.length === 3, 'ម្ចាស់ជួរពិតដោះ ➜ ការសរសេរបន្ទាប់ចេញ');
            expect(keys()).toEqual(['old', 'holder', 'next']);
        } finally { db.close('test'); }
    });

    it('ចាកចេញពេលមានការសរសេររង់ចាំ ➜ វាមិនចេញក្នុងវគ្គដែលបិទ · គណនីដដែលចូលវិញ ➜ ចេញម្តងគត់', async () => {
        const { db, put, sent, signIn, keys } = shop();
        try {
            await signIn();
            put('zoew_settings/old', 1);
            const queued = put('zoew_settings/queued', 2);
            await settle();
            db.resetForSignOut();
            sent[0].answer();
            await settle();
            expect(keys()).toEqual(['old']);
            await signIn();
            await until(() => sent.length === 2, 'ការសរសេរដែលរង់ចាំចេញក្រោយចូលវិញ');
            sent[1].answer();
            await queued;
            await settle();
            expect(keys()).toEqual(['old', 'queued']);
        } finally { db.close('test'); }
    });

    it('បិទអាដាប់ទ័រពេលមានការសរសេររង់ចាំ ➜ វាឈប់ភ្លាម ហើយមិនចេញ', async () => {
        const { db, put, sent, signIn, keys } = shop();
        await signIn();
        put('zoew_settings/old', 1);
        const queued = put('zoew_settings/queued', 2);
        await settle();
        db.close('test');
        await expect(queued).rejects.toThrow(/disconnect/);
        sent[0].answer();
        await settle();
        expect(keys()).toEqual(['old']);
    });
});
