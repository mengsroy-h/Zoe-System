import { afterAll, beforeAll, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const HIST = 'zoew_scan_history_cod_dod';
let c: any, tenant: string, who: any;

const item = (id: string) => ({ id, phone: '012000111', createdAt: 1790000000000, scanDate: '2026-12-19', cod: 2, dod: 0, price: 2, count: 1,
    isClosed: false, barcodes: [{ code: 'ORDER_' + id, cod: 2, dod: 0, createdAt: 1790000000000, isClosed: false }] });
const appWrite = (peer: any, id: string) => PG.as(peer, who, 'select public.zoe_write_v2($1,$2,$3::jsonb) as r',
    [tenant, 'archive_order_' + id.padEnd(16, '0'), JSON.stringify([{ k: 'set', p: [HIST, id], v: item(id) }])]);
const ROLE = "set local role authenticated";
const exportFromZero = async () => {
    const seen: string[] = [];
    let after = '0', through: any = null;
    for (;;) {
        const r = await PG.as(c, { role: 'service_role' }, 'select public.zoe_admin_audit_export($1,$2,$3,200,1048576) as r', [tenant, after, through]);
        expect(r.error).toBeUndefined();
        const page = r.rows[0].r;
        if (through !== null) expect(page.through).toBe(through);
        through = page.through;
        for (const row of page.rows) seen.push(row.record_key);
        if (!page.more) return { seen, through };
        after = page.next;
    }
};

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start(); c = (await PG.freshDb('no-default-grants')).c;
    for (const file of fs.readdirSync(ROOT + '/supabase/migrations').filter(n => n.endsWith('.sql')).sort())
        await c.query(fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'));
    tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values('order-one','ORDER01',now()+interval '1 day') returning id")).rows[0].id;
    await c.query('alter table auth.sessions add column if not exists not_after timestamptz');
    const uid = await PG.makeAuthUser(c, 'archive-order@users.zoew.invalid');
    await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, 'archive_order']);
    who = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
}, 60000);
afterAll(async () => { await c?.end?.(); });

it('an app write still open on one device holds the next device until it commits, so an export never passes over its audit row', async () => {
    const seed = await appWrite(c, 'seed');
    expect(seed.error).toBeUndefined(); expect(seed.rows[0].r.ok).toBe(true);
    const dbName = c.connectionParameters.database;
    const [first, second] = await Promise.all([PG.connect('postgres', dbName), PG.connect('postgres', dbName)]);
    try {
        await first.query('begin');
        await first.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: 'authenticated', sub: who.sub, aud: 'authenticated', ...(who.extra || {}) })]);
        await first.query(ROLE);
        if (process.env.SB_ARCHIVE_ORDER_MUTATION === 'unlocked_writer') {
            await first.query('reset role');
            const columns = (await first.query("select string_agg(quote_ident(column_name), ',' order by ordinal_position) as list from information_schema.columns where table_schema='public' and table_name='zoe_business_audit' and column_name not in ('archive_seq','event_id','record_key')")).rows[0].list;
            await first.query(`insert into public.zoe_business_audit(event_id,record_key,${columns}) select gen_random_uuid(),'first_open',${columns} from public.zoe_business_audit where tenant_id=$1 and record_key='seed' limit 1`, [tenant]);
        } else {
            const open = await first.query('select public.zoe_write_v2($1,$2,$3::jsonb) as r', [tenant, 'archive_order_first_open_0000', JSON.stringify([{ k: 'set', p: [HIST, 'first_open'], v: item('first_open') }])]);
            expect(open.rows[0].r.ok).toBe(true);
        }
        let settled = false;
        const pending = appWrite(second, 'second_after').then(result => { settled = true; return result; });
        await new Promise(resolve => setTimeout(resolve, 800));
        expect(settled).toBe(false);
        const during = await exportFromZero();
        expect(during.seen).toContain('seed');
        expect(during.seen).not.toContain('first_open');
        expect(during.seen).not.toContain('second_after');
        await first.query('commit');
        const written = await pending;
        expect(written.error).toBeUndefined(); expect(written.rows[0].r.ok).toBe(true);
        const order = (await c.query('select record_key from public.zoe_business_audit where tenant_id=$1 and record_key in ($2,$3) order by archive_seq', [tenant, 'first_open', 'second_after'])).rows.map((row: any) => row.record_key);
        expect(order).toEqual(['first_open', 'second_after']);
        const after = await exportFromZero();
        expect(after.seen.filter(key => key === 'first_open')).toHaveLength(1);
        expect(after.seen.filter(key => key === 'second_after')).toHaveLength(1);
    } finally { await Promise.all([first.end(), second.end()]); }
}, 60000);
