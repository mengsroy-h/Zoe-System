import { afterAll, beforeAll, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

// ⛔ A747 ៖ ការសរសេរដែលគ្មានអ្វីប្រែ (CAS ត្រឡប់តម្លៃដដែល · set តម្លៃស្មើ) ឆ្លើយ seq = head របស់ហាង។ បើឧបករណ៍ផ្សេង commit
//    មួយជំហានមុន (head = cursor + 1) client អាចយល់ខុសថា seq នោះជារបស់ខ្លួន ហើយរំលង doc របស់ឧបករណ៍នោះជារៀងរហូត។
//    Server ត្រូវប្រាប់ startSeq (head មុនការសរសេរ ក្រោម tenant lock) ដើម្បី client បង្កើន cursor តែពេល startSeq = cursor។
const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
let c: any, dbName = '', tenant = '', a: any, b: any, counter = 0;
const extra: any[] = [];

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    const fresh = await PG.freshDb('no-default-grants');
    c = fresh.c;
    dbName = fresh.name;
    for (const file of fs.readdirSync(ROOT + '/supabase/migrations').filter(n => n.endsWith('.sql')).sort()) {
        await c.query(fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'));
    }
    await c.query('alter table auth.sessions add column if not exists not_after timestamptz');
    tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values('noop-seq','000747',now()+interval '1 day') returning id")).rows[0].id;
    const device = async (name: string) => {
        const uid = await PG.makeAuthUser(c, name + '@users.zoew.invalid');
        await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, name]);
        const who = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
        const conn = await PG.connect('postgres', dbName);
        extra.push(conn);
        return { who, conn };
    };
    a = await device('noop_a');
    b = await device('noop_b');
}, 120000);

afterAll(async () => {
    for (const conn of extra) await conn.end().catch(() => {});
    if (c) await c.end();
    PG.stop();
});

const write = async (dev: any, ops: any[]) => {
    const res = await PG.as(dev.conn, dev.who, 'select public.zoe_write_v2($1,$2,$3::jsonb) as r', [tenant, 'noop_seq_' + String(++counter).padStart(12, '0'), JSON.stringify(ops)]);
    expect(res.error).toBeUndefined();
    return res.rows[0].r;
};
const head = async () => Number((await c.query('select seq from public.zoe_tenant_state where tenant_id=$1', [tenant])).rows[0]?.seq ?? 0);

it('A747 ៖ ការសរសេរដែលប្រែ ឆ្លើយ startSeq = head មុនការសរសេរ និង seq = startSeq + 1', async () => {
    const before = await head();
    const res = await write(a, [{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: 4100 }]);
    expect(res.seq).toBe(before + 1);
    expect(res.startSeq).toBe(before);
});

it('A747 ៖ ឧបករណ៍ B commit មុន ➜ ការសរសេរគ្មានអ្វីប្រែរបស់ A ឆ្លើយ startSeq = seq (A មិនបាន allocate seq ណាទេ)', async () => {
    await write(a, [{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: 4100 }]);
    const cursorOfA = await head();
    const fromB = await write(b, [{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: 4200 }]);
    expect(fromB.seq).toBe(cursorOfA + 1);
    const noop = await write(a, [{ k: 'set', p: ['zoew_settings', 'zto_sweep_lead'], v: null }]);
    expect(noop.seq, 'no-op replies the current head').toBe(cursorOfA + 1);
    expect((noop.docs || []).map((d: any) => d.k)).not.toContain('exchange_rate');
    expect(noop.startSeq, 'client must be able to tell that this write allocated nothing').toBe(noop.seq);
    expect(await head()).toBe(cursorOfA + 1);
});

it('A747 ៖ replay op ដដែលមិនបង្ហាញ startSeq ថ្មី (client មិនបង្កើន cursor លើ replay)', async () => {
    const opId = 'noop_seq_replay_000001';
    const ops = [{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: 4300 }];
    const first = (await PG.as(a.conn, a.who, 'select public.zoe_write_v2($1,$2,$3::jsonb) as r', [tenant, opId, JSON.stringify(ops)])).rows[0].r;
    const again = (await PG.as(a.conn, a.who, 'select public.zoe_write_v2($1,$2,$3::jsonb) as r', [tenant, opId, JSON.stringify(ops)])).rows[0].r;
    expect(first.replayed).toBeUndefined();
    expect(again.replayed).toBe(true);
    expect(again.seq).toBe(first.seq);
});
