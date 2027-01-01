import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { compileRules, compileRulesTree, rulesSql } from '../../../../supabase/scripts/rtdb-rules.mjs';

// A772 ៖ connection ថ្មីរបស់ PostgREST ត្រូវ parse rules ទាំងមូល (~1.6 MB) និងគណនា sha256 រាល់ transaction ➜ ការសរសេរតូចមួយ ~130 ms ជំនួស ~5 ms។
// ឥឡូវ zoe_rule_node_v1 អានតែ root ដែលប៉ះពី private.zoe_rule_nodes ហើយសញ្ញា (oid · ctid · xmin) របស់ zoe_rules() ការពារការប្រើ rules ចាស់។
const ROOT = path.resolve(__dirname, '../../../..');
const MIGRATIONS = ROOT + '/supabase/migrations';
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const RULES = JSON.parse(fs.readFileSync(ROOT + '/firebase-database.rules.json', 'utf8'));
vi.setConfig({ testTimeout: 60000 });
let c: any, db: string, who: any, tenant: string;

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    ({ c, name: db } = await PG.freshDb('no-default-grants'));
    for (const file of fs.readdirSync(MIGRATIONS).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort()) await c.query(fs.readFileSync(path.join(MIGRATIONS, file), 'utf8'));
    await c.query('alter table auth.sessions add column if not exists not_after timestamptz');
    tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values('rule_nodes','RN',now()+interval '1 day') returning id")).rows[0].id;
    const uid = await PG.makeAuthUser(c, 'rule_nodes@users.zoew.invalid');
    await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, 'rule_nodes']);
    who = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
}, 60000);
afterAll(async () => { if (c) await c.end(); PG.stop(); });

const write = (conn: any, ops: any[]) => PG.as(conn, who, 'select public.zoe_write_v2($1,$2,$3::jsonb) r', [tenant, 'op_' + randomBytes(12).toString('hex'), JSON.stringify(ops)]);
const rate = (v: any) => [{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v }];
const withRate = (validate: string) => { const next = structuredClone(RULES); next.rules.zoew_settings.exchange_rate['.validate'] = validate; return rulesSql(compileRules(next)); };
const node = async (root: string) => (await c.query('select private.zoe_rule_node_v1($1) n', [root])).rows[0].n;

it('រាល់ root ៖ node ដែលវាស់ត្រូវ = rules ដែលចងក្រងពី firebase-database.rules.json · root ដែលគ្មាន ➜ null · ការសរសេរ root នោះត្រូវបដិសេធ', async () => {
    const compiled = compileRules(RULES) as any;
    const { c: roots, ...top } = compiled;
    expect(Object.keys(roots).length).toBeGreaterThanOrEqual(15);
    for (let round = 0; round < 2; round++) {
        expect(await node('')).toEqual(top);
        for (const root of Object.keys(roots)) expect(await node(root), root + ' ជុំ ' + round).toEqual(roots[root]);
    }
    expect(await node('zoew_not_a_root')).toBeNull();
    expect((await c.query('select count(*)::int n from private.zoe_rule_nodes')).rows[0].n).toBe(Object.keys(roots).length + 1);
    expect((await write(c, [{ k: 'set', p: ['zoew_not_a_root', 'x'], v: 1 }])).error?.message).toBe('permission_denied');
});

it('ops ឆ្លង root ៖ root នីមួយៗប្រើច្បាប់របស់ខ្លួន ➜ មួយខុសបដិសេធទាំងមូល', async () => {
    const day = { codDollar: 1, dodDollar: 0, totalCount: 1 };
    expect((await write(c, [...rate(4100), { k: 'set', p: ['zoew_daily_revenue_cod_dod', '2026-12-20'], v: day }])).error).toBeUndefined();
    for (const bad of [
        [...rate(-1), { k: 'set', p: ['zoew_daily_revenue_cod_dod', '2026-12-21'], v: day }],
        [...rate(4200), { k: 'set', p: ['zoew_daily_revenue_cod_dod', '2026-12-21'], v: { ...day, codDollar: -5 } }]
    ]) expect((await write(c, bad)).error?.message).toBe('permission_denied');
    const rows = (await c.query("select key, value from public.zoe_docs where tenant_id=$1 and root in ('zoew_settings','zoew_daily_revenue_cod_dod') order by key", [tenant])).rows;
    expect(rows).toEqual([{ key: '2026-12-20', value: day }, { key: 'exchange_rate', value: 4100 }]);
});

it('រូប flat ដែល compiler បង្កើត (zoe_eval_fast) ឱ្យសាលក្រមដូចដើមឈើដើម (zoe_eval) គ្រប់កន្សោមពិត · រូបខុសត្រូវរកឃើញ', async () => {
    const plain = (compileRulesTree(RULES) as any).c, flat = (compileRules(RULES) as any).c;
    const values = [null, 5, 'x', true, {}, { a: 1 }, { cod: 1, dod: 2, code: 'k2', barcodes: { 0: { code: 'k3', cod: 1, dod: 2, isClosed: true, closedAt: 5, createdAt: 4 } }, count: 1, op: 'op_1', at: 9 }];
    const cases: any[] = [];
    const walk = (a: any, b: any, loc: string[], vars: Record<string, string>) => {
        for (const part of ['w', 'v']) if (a[part]) values.forEach((post, i) => {
            const pre = values[(i * 3 + loc.length) % values.length], doc = loc.slice(0, 2).join('/'), deep = (v: any) => loc.slice(2).reduceRight((inner, seg) => ({ [seg]: inner }), v);
            const ctx = { t: tenant, now: 1000, touched: { [doc]: true }, pre: { [doc]: deep(pre) }, post: { [doc]: deep(post) } };
            cases.push({ a: a[part], b: b[part], ctx, s: { vars, loc, ...(part === 'v' ? { nv: post } : {}) } });
        });
        for (const key of Object.keys(a.c || {})) walk(a.c[key], b.c[key], loc.concat(key), vars);
        if (a.x) { const seg = 'k' + loc.length; walk(a.x.r, b.x.r, loc.concat(seg), { ...vars, [a.x.n]: seg }); }
    };
    for (const root of Object.keys(plain).filter((name) => name.startsWith('zoew_'))) walk(plain[root], flat[root], [root], {});
    const compare = async (list: any[]) => (await c.query(`select count(*) filter (where p is distinct from f)::int bad, count(*) filter (where p)::int yes, count(*) filter (where not p)::int no
        from (select coalesce(private.zoe_eval(x->'a', x->'ctx', x->'s') = 'true', false) p, coalesce(private.zoe_eval_fast(x->'b', x->'ctx', x->'s') = 'true', false) f from jsonb_array_elements($1::jsonb) x) t`, [JSON.stringify(list)])).rows[0];
    const total = { bad: 0, yes: 0, no: 0 } as any;
    for (let i = 0; i < cases.length; i += 400) { const part = await compare(cases.slice(i, i + 400)); for (const k of Object.keys(total)) total[k] += part[k]; }
    expect(cases.length).toBeGreaterThan(1500);
    expect(total.bad).toBe(0);
    expect(Math.min(total.yes, total.no)).toBeGreaterThan(200);
    const and = cases.find((one) => one.b.t === 'and' && one.b.a.length > 5);
    expect((await compare(cases.filter((one) => one.b === and.b).map((one) => ({ ...one, b: { ...one.b, t: 'or' } })))).bad).toBeGreaterThan(0);
});

// A1107 ៖ zoe_eval_fast អានខ្សែ .child(<field>).child() ក្នុងជំហានមួយ និងអានឯកសារត្រង់កន្លែង ➜ ត្រូវឱ្យតម្លៃដូចកំណែមុនគ្រប់កន្សោមរង
it('ការអានឆ្លងឯកសារក្នុងជំហានមួយ = កំណែមុន ៖ គ្រប់កន្សោមរងពិត លើបរិបទចៃដន្យ (ឯកសារដែលប៉ះ · ក្នុង table · key មិនត្រឹមត្រូវ) · រូបខុសត្រូវរកឃើញ', async () => {
    const before = fs.readFileSync(MIGRATIONS + '/20261122210000_zoe_eval_flat_perf.sql', 'utf8');
    const from = before.indexOf('create or replace function private.zoe_eval_fast('), body = before.slice(from, before.indexOf('$$;\n', from) + 4);
    let state = 20270101;
    const next = (n: number) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return (state >>> 8) % n; };
    const pick = <T>(list: T[]): T => list[next(list.length)];
    const roots = Object.entries((compileRules(RULES) as any).c).filter(([name]) => name.startsWith('zoew_')) as [string, any][];
    const seen = new Set<string>(), exprs: { e: any; loc: string[]; vars: Record<string, string> }[] = [], words = new Set<string>(['committed', 'prepared']);
    const inside = (e: any, loc: string[], vars: Record<string, string>) => {
        if (!e || typeof e !== 'object') return;
        if (['b', 'm', 'mf', 'u'].includes(e.t)) { const key = loc.length + loc[0] + JSON.stringify(e); if (!seen.has(key)) { seen.add(key); exprs.push({ e, loc, vars }); } }
        if (e.t === 'l' && typeof e.v === 'string' && /^[a-zA-Z_0-9]{1,24}$/.test(e.v)) words.add(e.v);
        for (const name of ['l', 'f', 'h']) for (const word of (Array.isArray(e[name]?.l) ? e[name].l : [])) if (typeof word === 'string') words.add(word);
        for (const part of ['o', 'l', 'r', 'e']) inside(e[part], loc, vars);
        for (const part of ['a', 'items']) if (Array.isArray(e[part])) for (const one of e[part]) inside(one, loc, vars);
    };
    const walk = (node: any, loc: string[], vars: Record<string, string>) => {
        if (loc.length > 1) for (const part of ['w', 'v']) inside(node[part], loc, vars);
        for (const key of Object.keys(node.c || {})) walk(node.c[key], [...loc, key], vars);
        if (node.x) walk(node.x.r, [...loc, 'k1'], { ...vars, [node.x.n]: 'k1' });
    };
    for (const [root, node] of roots) walk(node, [root], {});
    const names = [...words].filter((word) => !word.startsWith('zoew_')), keys = ['k1', 'k2'];
    const leaf = () => pick<any>(['k1', 'k1', 'k2', 1, 2, true, 'committed', pick(names), pick(roots)[0], '', 'k1/k2', 'ខុស.key', null, 1.5]);
    const value = (used: string[], deep = 0): any => (next(9) === 0 ? leaf() : Object.fromEntries([...used.filter(() => next(5) > 0), ...keys].map((name) => [name, deep < 2 && next(4) === 0 ? value(used, deep + 1) : leaf()])));
    const list = exprs.flatMap(({ e, loc, vars }) => {
        const text = JSON.stringify(e), used = names.filter((name) => text.includes('"' + name + '"')), others = roots.map(([name]) => name).filter((name) => text.includes('"' + name + '"'));
        return [0, 1, 2].map(() => {
            const pre: any = {}, post: any = {}, touched: any = {}, stored: any = {};
            for (const root of new Set([loc[0], ...others])) for (const key of keys) {
                const doc = root + '/' + key;
                if (doc !== loc[0] + '/' + loc[1] && next(3) === 0) { stored[doc] = value(used); continue; }
                touched[doc] = true; pre[doc] = next(6) ? value(used) : null; post[doc] = next(6) ? value(used) : null;
            }
            if (loc.length > 2) for (const side of [pre, post]) { const doc = loc[0] + '/' + loc[1]; side[doc] = loc.slice(2).reduceRight((inner: any, seg) => ({ ...value(used, 2), [seg]: inner }), value(used)); }
            return { e, stored, ctx: { t: tenant, now: 1790000000000, touched, pre, post }, s: { vars, loc } };
        });
    });
    const admin = await PG.connect('supabase_admin', db);
    await admin.query('begin');
    try {
        await admin.query("set local session_replication_role = 'replica'");
        await admin.query(body.replace('private.zoe_eval_fast(', 'private.test_eval_before('));
        await admin.query('create table private.test_cases(n int, x jsonb)');
        for (let i = 0; i < list.length; i += 500) await admin.query('insert into private.test_cases select $2 + n, x from jsonb_array_elements($1::jsonb) with ordinality e(x, n)', [JSON.stringify(list.slice(i, i + 500)), i]);
        await admin.query(`create function private.test_compare(p_every int) returns table(bad int, known int, truthy int) language plpgsql as $$
            declare one record; a jsonb; b jsonb; begin
                bad := 0; known := 0; truthy := 0;
                for one in select x from private.test_cases where n % p_every = 0 order by n loop
                    delete from public.zoe_docs where tenant_id = '${tenant}';
                    insert into public.zoe_docs(tenant_id, root, key, value, seq) select '${tenant}', split_part(d.key, '/', 1), split_part(d.key, '/', 2), d.value, 1 from jsonb_each(one.x -> 'stored') d where d.value <> 'null'::jsonb;
                    a := private.test_eval_before(one.x -> 'e', one.x -> 'ctx', one.x -> 's');
                    b := private.zoe_eval_fast(one.x -> 'e', one.x -> 'ctx', one.x -> 's');
                    if a is distinct from b then bad := bad + 1; end if;
                    if a is not null then known := known + 1; end if;
                    if a = 'true'::jsonb then truthy := truthy + 1; end if;
                end loop;
                return next;
            end $$`);
        const compare = async (every = 1) => (await admin.query('select * from private.test_compare($1)', [every])).rows[0];
        const same = await compare();
        expect(list.length).toBeGreaterThan(3000);
        expect(same.bad).toBe(0);
        expect(same.known).toBeGreaterThan(list.length / 2);
        expect(same.truthy).toBeGreaterThan(300);
        for (const [name, right, wrong] of [['zoe_chain_path_v1', "= 'n' then '1' else '0'", "= 'n' then '0' else '1'"], ['zoe_local_value_v1', "then 'post' else 'pre'", "then 'pre' else 'post'"], ['zoe_eval_fast', "case when side_i = 1 then 'post' else 'pre' end, doc_key", "case when side_i = 1 then 'pre' else 'post' end, doc_key"]]) {
            const source = (await admin.query("select pg_get_functiondef(oid) d from pg_proc where proname=$1 and pronamespace='private'::regnamespace", [name])).rows[0].d;
            expect(source.split(right).length, name).toBe(2);
            await admin.query('savepoint wrong');
            await admin.query(source.replace(right, wrong));
            expect((await compare(5)).bad, 'រូបខុស ' + name).toBeGreaterThan(5);
            await admin.query('rollback to savepoint wrong');
        }
    } finally { await admin.query('rollback'); await admin.end(); }
});

it('ជំនួស zoe_rules() ➜ ការសរសេរបន្ទាប់ប្រើ rules ថ្មីភ្លាម លើ connection ដដែល · connection ផ្សេង · ក្នុង transaction ដដែល · rollback ➜ rules ដើម', async () => {
    const other = await PG.connect('postgres', db);
    try {
        expect((await write(other, rate(4000))).error).toBeUndefined();
        await c.query(withRate('newData.isNumber()&&newData.val()>5000'));
        for (const conn of [c, other]) {
            expect((await write(conn, rate(4000))).error?.message).toBe('permission_denied');
            expect((await write(conn, rate(5001))).error).toBeUndefined();
        }
        await c.query(rulesSql(compileRules(RULES)));
        for (const conn of [other, c]) expect((await write(conn, rate(4000))).error).toBeUndefined();
        await c.query('begin');
        await node('zoew_settings');
        await c.query(withRate('newData.isNumber()&&newData.val()>5000'));
        const inside = await node('zoew_settings');
        await c.query('rollback');
        expect(inside).not.toEqual(await node('zoew_settings'));
        expect(await node('zoew_settings')).toEqual((compileRules(RULES) as any).c.zoew_settings);
    } finally { await other.end(); }
});

it('role របស់ App អានឬសរសេរ private.zoe_rule_nodes មិនបាន · ជួរក្លែងដែលសញ្ញាខុស មិនត្រូវប្រើ', async () => {
    for (const role of ['anon', 'authenticated', 'service_role']) for (const sql of ['select 1 from private.zoe_rule_nodes', "delete from private.zoe_rule_nodes", "select private.zoe_rule_node_v1('zoew_settings')"])
        expect((await PG.as(c, role === 'authenticated' ? who : { role }, sql, [])).error?.code, role + ' ' + sql).toBe('42501');
    await c.query("update private.zoe_rule_nodes set stamp = 'old', node = '{\"w\":{\"t\":\"l\",\"v\":true}}' where root = 'zoew_settings'");
    expect((await write(c, rate(-7))).error?.message).toBe('permission_denied');
    expect((await write(c, rate(4003))).error).toBeUndefined();
    expect((await c.query("select stamp from private.zoe_rule_nodes where root='zoew_settings'")).rows[0].stamp).not.toBe('old');
});

it('ការសរសេរពីរព្រមគ្នាពេល cache ទទេ ➜ អ្នកក្រោយមិនរង់ចាំ transaction អ្នកមុន ហើយ rules ត្រឹមត្រូវដដែល', async () => {
    const [first, second] = await Promise.all([0, 1].map(() => PG.connect('postgres', db)));
    const live = (compileRules(RULES) as any).c.zoew_settings;
    try {
        await c.query('delete from private.zoe_rule_nodes');
        await second.query("set lock_timeout = '1500ms'");
        await first.query('begin');
        expect((await first.query("select private.zoe_rule_node_v1('zoew_settings') n")).rows[0].n).toEqual(live);
        expect((await second.query("select private.zoe_rule_node_v1('zoew_settings') n")).rows[0].n).toEqual(live);
        expect((await write(second, rate(4004))).error).toBeUndefined();
        await first.query('rollback');
        expect((await c.query("select count(*)::int n from private.zoe_rule_nodes")).rows[0].n, 'អ្នកក្រោយមិនទុក node ពេលអ្នកមុនកាន់សោ').toBe(0);
        expect((await write(second, rate(4005))).error).toBeUndefined();
        expect((await c.query("select count(*)::int n from private.zoe_rule_nodes where root in ('', 'zoew_settings')")).rows[0].n).toBe(2);
    } finally { await first.end(); await second.end(); }
});

it('connection ត្រជាក់ ៖ ការសរសេរតូចមិនផ្ទុក rules ទាំងមូល ➜ បណ្តុំដែលអាន តិចជាងទំហំ rules ច្រើន ហើយ zoe_rules() មិនត្រូវហៅ', async () => {
    const admin = await PG.connect('supabase_admin', db);
    try {
        await admin.query("alter role postgres set track_functions = 'all'");
        await write(c, rate(4001));
        await admin.query('select pg_stat_reset()');
        const cold = await PG.connect('postgres', db);
        expect((await write(cold, rate(4002))).error).toBeUndefined();
        await cold.query('select pg_stat_force_next_flush()');
        await cold.query('select 1');
        await cold.end();
        await vi.waitFor(async () => expect((await admin.query("select calls::int from pg_stat_user_functions where funcname='zoe_rule_node_v1'")).rows[0]?.calls).toBe(2), { timeout: 5000 });
        expect((await admin.query("select calls::int from pg_stat_user_functions where funcname='zoe_rules'")).rows).toEqual([]);
    } finally {
        await admin.query('alter role postgres reset track_functions');
        await admin.end();
    }
});

it('migration ចូល live ខណៈការសរសេរកំពុងរត់លើ engine ចាស់ ➜ ការសរសេរនោះចប់ដោយជោគជ័យ (function ចាស់លុបតែក្រោយវាចប់) · A782', async () => {
    const files = fs.readdirSync(MIGRATIONS).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort();
    const release = files.filter((f) => f.startsWith('20261222'));
    const live = await PG.freshDb('no-default-grants');
    const conns = await Promise.all([0, 1, 2].map(() => PG.connect('postgres', live.name)));
    const [holder, writer, migrator] = conns;
    try {
        for (const file of files.filter((f) => f < release[0])) await live.c.query(fs.readFileSync(path.join(MIGRATIONS, file), 'utf8'));
        await live.c.query('alter table auth.sessions add column if not exists not_after timestamptz');
        const shop = (await live.c.query("insert into public.tenants(name,branch_code,expires_at) values('live','LV',now()+interval '1 day') returning id")).rows[0].id;
        const uid = await PG.makeAuthUser(live.c, 'live_mig@users.zoew.invalid');
        await live.c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, shop, 'live_mig']);
        const session = await PG.sessionClaims(live.c, { role: 'authenticated', sub: uid });
        const put = (conn: any, v: number) => PG.as(conn, session, 'select public.zoe_write_v2($1,$2,$3::jsonb) r', [shop, 'op_' + randomBytes(12).toString('hex'), JSON.stringify(rate(v))]);
        const blocked = async (conn: any) => (await live.c.query("select 1 from pg_stat_activity where pid=$1 and state='active' and wait_event_type='Lock'", [conn.processID])).rowCount === 1;
        expect((await put(writer, 4000)).error).toBeUndefined();
        await holder.query('begin');
        await holder.query('select 1 from public.zoe_tenant_state where tenant_id=$1 for update', [shop]);
        const inFlight = put(writer, 4100);
        await vi.waitFor(async () => expect(await blocked(writer)).toBe(true), { timeout: 10000 });
        let done = false;
        const migrating = (async () => { for (const file of release) await migrator.query(fs.readFileSync(path.join(MIGRATIONS, file), 'utf8')); done = true; })();
        await vi.waitFor(async () => expect(done || await blocked(migrator)).toBe(true), { timeout: 20000 });
        await holder.query('commit');
        expect((await inFlight).error).toBeUndefined();
        await migrating;
        expect((await live.c.query("select value from public.zoe_docs where tenant_id=$1 and root='zoew_settings' and key='exchange_rate'", [shop])).rows[0].value).toBe(4100);
        expect((await live.c.query("select to_regprocedure('private.zoe_check_location(jsonb,text[],jsonb)') as gone")).rows[0].gone).toBeNull();
        expect((await put(writer, 4200)).error).toBeUndefined();
    } finally {
        for (const conn of [...conns, live.c]) await conn.end().catch(() => {});
    }
});
