import { afterAll, beforeAll, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readAccountRow, readPullReply, readReplyDocs, readServerTime, readWriteReply } from '../../../../ZoeW/src/services/supabase-wire';

// ⛔ មុខអានក្នុង `services/supabase-wire.ts` បដិសេធរូបរាងខុស ➜ វាត្រូវទទួលចម្លើយពិតពី SQL គ្រប់ប្រភេទ (បើបដិសេធចម្លើយពិត ហាងឈប់ដំណើរការ)។
//    តេស្តនេះអនុវត្ត migration ទាំងអស់លើ Postgres 17 ពិត រួចឲ្យមុខអានដដែលរបស់ App អានចម្លើយ។
const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
let c: any, dbName = '', tenant = '', a: any, counter = 0;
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
    tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values('wire-shape','000748',now()+interval '1 day') returning id")).rows[0].id;
    const device = async (name: string) => {
        const uid = await PG.makeAuthUser(c, name + '@users.zoew.invalid');
        await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, name]);
        const who = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
        const conn = await PG.connect('postgres', dbName);
        extra.push(conn);
        return { who, conn };
    };
    a = await device('wire_a');
}, 120000);

afterAll(async () => {
    for (const conn of extra) await conn.end().catch(() => {});
    if (c) await c.end();
    PG.stop();
});

const ask = async (sql: string, args: unknown[] = []) => {
    const res = await PG.as(a.conn, a.who, sql, args);
    expect(res.error, sql).toBeUndefined();
    return res.rows;
};
const write = async (ops: unknown[], id = 'wire_shape_' + String(++counter).padStart(12, '0')) => (await ask('select public.zoe_write_v2($1,$2,$3::jsonb) as r', [tenant, id, JSON.stringify(ops)]))[0].r;

it('ចម្លើយពិតនៃការសរសេរ ៖ ជោគជ័យ · replay · ប៉ះទង្គិច (cas) · លុប ឆ្លងមុខអានទាំងអស់', async () => {
    const set = [{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: 4100 }];
    const first = readWriteReply(await write(set, 'wire_shape_replay_0001'));
    expect(first.ok).toBe(true);
    expect(readWriteReply(await write(set, 'wire_shape_replay_0001')).replayed).toBe(true);
    const clash = readWriteReply(await write([{ k: 'cas', p: ['zoew_settings', 'exchange_rate'], e: 1, v: 4200 }]));
    expect(clash.conflict).toBe(true);
    expect(clash.value).toBe(4100);
    expect(readWriteReply(await write([{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: null }])).ok).toBe(true);
});

it('ចម្លើយពិតនៃការទាញ ៖ ពេញ · តាម seq · ជួរលុប ឆ្លងមុខអាន', async () => {
    readWriteReply(await write([{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: 4100 }]));
    const full = readPullReply((await ask('select public.zoe_pull(0) as r'))[0].r);
    expect(full.rows.some((row) => row.k === 'exchange_rate' && row.v === 4100)).toBe(true);
    readWriteReply(await write([{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: null }]));
    const later = readPullReply((await ask('select public.zoe_pull($1) as r', [full.seq]))[0].r);
    expect(later.seq).toBe(full.seq + 1);
    expect(later.rows.map((row) => row.k)).toEqual(['exchange_rate']);
    expect(readPullReply((await ask('select public.zoe_pull($1) as r', [later.seq]))[0].r).rows).toEqual([]);
});

it('ចម្លើយពិតនៃការអាន · ម៉ោង · គណនី · ការរកកូដ ឆ្លងមុខអាន', async () => {
    readWriteReply(await write([{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: 4000 }]));
    const one = readReplyDocs((await ask('select public.zoe_read($1,$2) as r', ['zoew_settings', 'exchange_rate']))[0].r);
    expect(one).toEqual([expect.objectContaining({ r: 'zoew_settings', k: 'exchange_rate', v: 4000 })]);
    expect(readReplyDocs((await ask('select public.zoe_read($1,$2) as r', ['zoew_settings', 'missing']))[0].r)).toEqual([]);
    expect(readReplyDocs((await ask('select public.zoe_read($1) as r', ['zoew_settings']))[0].r).length).toBeGreaterThan(0);
    expect(readReplyDocs((await ask('select public.zoe_find_barcode_holders($1) as r', ['NO-SUCH-CODE']))[0].r)).toEqual([]);
    expect(readServerTime(JSON.parse((await ask('select to_json(public.zoe_now())::text as r'))[0].r))).toBeGreaterThan(1.7e12);
    const rows = JSON.parse((await ask('select json_agg(m)::text as r from public.my_account() m'))[0].r);
    expect(readAccountRow(rows)).toMatchObject({ tenant_id: tenant, status: expect.any(String) });
});
