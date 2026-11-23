import { expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SbNetworkError } from '../../../../ZoeW/src/services/supabase-rtdb';

// ⛔ ការសរសេរ Supabase ដែលបរាជ័យដោយបណ្តាញ/ម៉ាស៊ីនមេ (HTTP 500 57014 statement_timeout · gateway 5xx) ផ្ញើ op_id ដដែលម្តងទៀតរហូតចប់ ៖
//    backoff ត្រូវកើនតាមការសរសេរនីមួយៗ (ដូច transaction ៖ lostAttempts) ⛔ មិនមែន retryAttempt រួមដែល zoe_pull ជោគជ័យ reset វិញទេ —
//    វាស់មុនកែ ៖ ៤៣ ដងក្នុង ១២ វិ. (ជំហាន ១០០–៣០០០ms) ➜ DB ដែលលើសចំណុះទទួល retry storm ពីគ្រប់ tab។
const STEPS = [20, 40, 80, 160, 300, 600];
const WINDOW_MS = 2400;

function world(fail: () => boolean) {
    const ops: string[] = [];
    const transport = {
        ping: async () => true,
        subscribe: () => () => {},
        rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_now') return Date.now();
            if (fn === 'zoe_pull' || fn === 'zoe_pull_delta') return { seq: 1, more: false, reset: args.p_since === 0, head: 1, tenant: 'tenant-retry', now: Date.now(), rows: [] };
            if (fn === 'zoe_write_v2') {
                ops.push(args.p_op_id);
                await new Promise((resolve) => setTimeout(resolve, 5));
                if (fail()) throw new SbNetworkError('HTTP 500 57014');
                return { ok: true, seq: 2, now: Date.now(), docs: [{ r: 'zoew_settings', k: 'k1', v: 7, s: 2 }] };
            }
            throw new Error('unexpected rpc ' + fn);
        }
    };
    const hooks = { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() };
    const db: any = createSupabaseDatabase(transport as any, hooks as any, { retryStepsMs: STEPS, pollFallbackMs: 600000, rpcTimeoutMs: 5000 });
    db.setTenantTopic('zoe:tenant-retry');
    db.setAuthed(true, 'https://retry.supabase.co|retry-user');
    return { db, ops };
}

async function ready(db: any) {
    for (let i = 0; i < 300 && !db.isReady(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(db.isReady()).toBe(true);
}

it('ម៉ាស៊ីនមេ timeout ជានិច្ច ➜ ការសរសេរមួយ retry តាម backoff កើន (≤ ១២ ដងក្នុង ' + WINDOW_MS + 'ms) · op_id ដដែលគ្រប់ដង', async () => {
    const { db, ops } = world(() => true);
    try {
        await ready(db);
        db.set(db.ref('zoew_settings/k1'), 7).catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, WINDOW_MS));
        expect(ops.length).toBeGreaterThanOrEqual(4);
        expect(ops.length).toBeLessThanOrEqual(12);
        expect(new Set(ops).size).toBe(1);
    } finally {
        db.close('test');
    }
}, 20000);

it('ទិសផ្ទុយ ៖ ម៉ាស៊ីនមេជាសះស្បើយក្រោយ ៣ ដង ➜ ការសរសេរបញ្ចប់ដោយ op_id ដដែល ហើយការសរសេរបន្ទាប់ចាប់ពីជំហានដំបូង', async () => {
    let failures = 3;
    const { db, ops } = world(() => failures-- > 0);
    try {
        await ready(db);
        await db.set(db.ref('zoew_settings/k1'), 7);
        expect(ops).toHaveLength(4);
        expect(new Set(ops).size).toBe(1);
        const started = Date.now();
        await db.set(db.ref('zoew_settings/k2'), 8);
        expect(Date.now() - started).toBeLessThan(STEPS[STEPS.length - 1]);
        expect(ops).toHaveLength(5);
    } finally {
        db.close('test');
    }
}, 20000);
