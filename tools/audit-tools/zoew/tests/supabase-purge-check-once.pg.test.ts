import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';

// A1107 ៖ លុបអចិន្ត្រៃយ៍ជួរមួយដែលមាន 500 កញ្ចប់ ពិនិត្យច្បាប់ដដែល (43 KB + 57 KB) ឡើងវិញម្តងក្នុងមួយកញ្ចប់ ➜ 7.6–8.0 វិនាទី ជិតពិដាន 8។
// zoe_check_purge_v1 រំលងតែលក្ខខណ្ឌដែលបង្កាន់ដៃមុនបានឆ្លង ហើយ field ដែលវាអានមិនប្រែ។ តេស្តនេះធៀបសាលក្រមជាមួយការពិនិត្យពេញម្តងមួយៗ។
const ROOT = path.resolve(__dirname, '../../../..');
const MIGRATIONS = ROOT + '/supabase/migrations';
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
vi.setConfig({ testTimeout: 60000 });
const TRASH = 'zoew_recently_deleted_cod_dod', REGISTRY = 'zoew_barcode_registry', RELEASES = 'zoew_registry_releases', CONSUMED = 'zoew_trash_consumptions', SCANS = 'zoew_scan_operations';
type Json = any;
type Packet = { name: string; ops: Json[]; docs: [string, string, Json][]; releases: string[] };
let c: Json, who: Json, uid: string, tenant: string;

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    ({ c } = await PG.freshDb('no-default-grants'));
    for (const file of fs.readdirSync(MIGRATIONS).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort()) await c.query(fs.readFileSync(path.join(MIGRATIONS, file), 'utf8'));
    tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values('purge_once','PO',now()+interval '1 day') returning id")).rows[0].id;
    uid = await PG.makeAuthUser(c, 'purge_once@users.zoew.invalid');
    await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, 'purge_once']);
    who = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
    await c.query(`create function private.test_full_check(p_locs jsonb[], p_ctx jsonb) returns text language plpgsql as $$
        declare loc jsonb; p text[]; top jsonb := private.zoe_rule_node_v1(''); root text; rules jsonb; begin
            for loc in select l.v from unnest(p_locs) with ordinality as l(v, n) order by l.v ->> 0, l.n loop
                p := array(select jsonb_array_elements_text(loc));
                if root is distinct from p[1] then root := p[1]; rules := private.zoe_rule_node_v1(root); end if;
                if not private.zoe_check_location(top, rules, p, p_ctx) then return array_to_string(p, '/'); end if;
            end loop;
            return 'allowed';
        end $$`);
    await c.query(`create function private.test_once_check(p_locs jsonb[], p_ctx jsonb) returns text language plpgsql as $$
        declare place text; begin
            perform private.zoe_check_purge_v1(private.zoe_rule_node_v1(''), p_locs, p_ctx);
            return 'allowed';
        exception when insufficient_privilege then get stacked diagnostics place = pg_exception_detail; return place;
        end $$`);
}, 60000);
afterAll(async () => { if (c) await c.end(); PG.stop(); });

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
function packet(name: string, kinds: ('scan' | 'legacy')[]): Packet {
    const createdAt = 1700000000000, deletedAt = 1790000000000, scope = 'https://purge.invalid/database#' + tenant;
    const common = { releasedBy: uid, actorUid: uid, scope, generation: 1, deletedAt, rowBirth: createdAt };
    const barcodes: Json = {}, docs: Packet['docs'] = [], ops: Json[] = [], releases: string[] = [];
    kinds.forEach((kind, i) => {
        const code = name.toUpperCase() + '_' + i, birth = createdAt + 1 + i;
        const id = (kind === 'scan' ? 'scan_' : 'release_') + sha(name + i).slice(0, 32);
        barcodes[i] = { code, cod: 1, dod: 0, isClosed: false, createdAt: birth, ...(kind === 'scan' ? { scanIntent: id } : {}) };
        docs.push([REGISTRY, code, kind === 'scan' ? { v: 2, intent: id, actorUid: uid, birth } : true]);
        if (kind === 'scan') docs.push([SCANS, id, { v: 1, id, phase: 'committed', actorUid: uid, scope, code, registryKey: code, birth, scanDate: '2026-10-01', cod: 1, dod: 0 }]);
        ops.push({ k: 'set', p: [REGISTRY, code], v: null }, { k: 'set', p: [RELEASES, id], v: { v: 2, id, kind, code, registryKey: code, birth, trashId: name, slot: String(i), rowCount: kinds.length, ...common } });
        releases.push(id);
    });
    const { releasedBy: _releasedBy, ...consumed } = common;
    docs.push([TRASH, name, { id: name, phone: '012345678', cod: kinds.length, dod: 0, price: kinds.length, count: kinds.length, isClosed: false, createdAt, scanDate: '2026-10-01', time: '09:00:00 (2026-10-01)', barcodes, deletedAt, trashReason: 'remove', trashGeneration: 1 }]);
    return { name, docs, releases, ops: [{ k: 'set', p: [TRASH, name], v: null }, { k: 'set', p: [CONSUMED, name], v: { v: 1, sourceId: name, kind: 'purge', ...consumed } }, ...ops] };
}
const seed = (one: Packet) => c.query('insert into public.zoe_docs(tenant_id,root,key,value,seq) select $1,e->>0,e->>1,e->2,1 from jsonb_array_elements($2::jsonb) e', [tenant, JSON.stringify(one.docs)]);
const purge = (one: Packet) => PG.as(c, who, 'select public.zoe_purge_execute_v1($1,$2,$3::jsonb) r', [tenant, 'op_' + randomBytes(12).toString('hex'), JSON.stringify(one.ops)]);

async function writeOf(one: Packet) {
    const ops: Json[] = (await c.query('select private.zoe_purge_expand_v1($1, private.zoe_purge_packet_v1($2::jsonb), $2::jsonb) r', [tenant, JSON.stringify(one.ops)])).rows[0].r;
    const pre: Json = {}, post: Json = {};
    for (const op of ops) { const doc = op.p[0] + '/' + op.p[1]; pre[doc] = one.docs.find((d) => d[0] + '/' + d[1] === doc)?.[2] ?? null; post[doc] = op.p.length === 2 ? op.v : null; }
    return { locs: ops.map((op) => op.p), ctx: { t: tenant, now: 1790000001000, pre, post, touched: Object.fromEntries(Object.keys(pre).map((key) => [key, true])) } };
}
const verdicts = async (list: { locs: Json[]; ctx: Json }[]) => (await c.query(`select private.test_full_check(l.locs, x -> 'ctx') full_check, private.test_once_check(l.locs, x -> 'ctx') once
    from jsonb_array_elements($1::jsonb) with ordinality e(x, n) cross join lateral (select array(select jsonb_array_elements(x -> 'locs')) locs) l order by e.n`, [JSON.stringify(list)])).rows as { full_check: string; once: string }[];
const asUser = async <T>(run: () => Promise<T>): Promise<T> => {
    await c.query('begin');
    try { await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: 'authenticated', ...who.extra })]); return await run(); }
    finally { await c.query('rollback'); }
};

it('សាលក្រម និងកន្លែងបដិសេធ ដូចការពិនិត្យពេញម្តងមួយៗ គ្រប់ការបង្ខូចលើបង្កាន់ដៃ ភស្តុតាង និងជួរដើម · អ្នកយាមចាប់កំណែដែលរំលងហួស', async () => {
    const one = packet('verdict', ['scan', 'legacy', 'scan']);
    await seed(one);
    const base = await writeOf(one);
    const list: { locs: Json[]; ctx: Json }[] = [base];
    const change = (edit: (ctx: Json) => void) => { const ctx = structuredClone(base.ctx); edit(ctx); list.push({ locs: base.locs, ctx }); };
    const fields = Object.keys(base.ctx.post[RELEASES + '/' + one.releases[0]]);
    const bad: Json[] = [undefined, 'x', 0, 7, one.releases[1], { a: 1 }];
    one.releases.forEach((id, at) => {
        const doc = RELEASES + '/' + id;
        for (const field of fields) for (const value of bad.filter((_, i) => i % 2 === at % 2)) change((ctx) => { if (value === undefined) delete ctx.post[doc][field]; else ctx.post[doc][field] = value; });
        change((ctx) => { ctx.post[doc].extra = true; });
        change((ctx) => { ctx.pre[doc] = ctx.post[doc]; });
        change((ctx) => { ctx.post[doc] = null; });
    });
    for (const field of ['generation', 'scope', 'deletedAt', 'rowBirth', 'trashId', 'releasedBy']) for (const value of ['x', 0, 2]) change((ctx) => {
        for (const id of one.releases) ctx.post[RELEASES + '/' + id][field] = value;
        ctx.post[CONSUMED + '/verdict'][field] = value;
    });
    for (const field of Object.keys(base.ctx.post[CONSUMED + '/verdict'])) for (const value of [undefined, 'x', 9]) change((ctx) => { if (value === undefined) delete ctx.post[CONSUMED + '/verdict'][field]; else ctx.post[CONSUMED + '/verdict'][field] = value; });
    for (const field of Object.keys(base.ctx.pre[TRASH + '/verdict'])) for (const value of [undefined, 'x', 9]) change((ctx) => { if (value === undefined) delete ctx.pre[TRASH + '/verdict'][field]; else ctx.pre[TRASH + '/verdict'][field] = value; });
    for (const mark of ['restoreClaim', 'scanPending', 'pricePending']) change((ctx) => { ctx.pre[TRASH + '/verdict'][mark] = { token: 'x', targetId: 'y' }; });
    for (const slot of ['0', '1', '2']) for (const edit of [(b: Json) => { b.code = 'OTHER'; }, (b: Json) => { b.createdAt = 5; }, (b: Json) => { delete b.scanIntent; }, (b: Json) => { b.scanIntent = 'scan_x'; }]) change((ctx) => edit(ctx.pre[TRASH + '/verdict'].barcodes[slot]));
    for (const at of [0, 1, 2]) for (const value of [null, true, { v: 2, intent: 'x', actorUid: uid, birth: 1 }]) change((ctx) => { ctx.pre[REGISTRY + '/VERDICT_' + at] = value; });
    change((ctx) => { ctx.post[TRASH + '/verdict'] = ctx.pre[TRASH + '/verdict']; });
    change((ctx) => { ctx.post[REGISTRY + '/VERDICT_2'] = true; });

    // ច្បាប់ key និងជួរធុងសំរាមបដិសេធករណីភាគច្រើនមុន ➜ ធៀបច្បាប់បង្កាន់ដៃតែម្នាក់ឯងផង
    const receiptsOnly = list.map(({ locs, ctx }) => ({ locs: locs.filter((loc: Json) => loc[0] === RELEASES), ctx }));
    await asUser(async () => {
        const alone = await verdicts(receiptsOnly);
        expect(alone.flatMap((row, i) => (row.full_check === row.once ? [] : [{ i, ...row }]))).toEqual([]);
        expect(alone.filter((row) => row.full_check !== 'allowed').length).toBeGreaterThan(150);
        const rows = await verdicts(list);
        expect(rows[0]).toEqual({ full_check: 'allowed', once: 'allowed' });
        expect(rows.flatMap((row, i) => (row.full_check === row.once ? [] : [{ i, ...row }]))).toEqual([]);
        const denied = rows.filter((row) => row.full_check !== 'allowed');
        expect(denied.length).toBeGreaterThan(150);
        expect(rows.length - denied.length).toBeGreaterThan(5);
        for (const id of one.releases) expect(denied.some((row) => row.full_check === RELEASES + '/' + id), 'បដិសេធនៅបង្កាន់ដៃ ' + id).toBe(true);
        await c.query(`create or replace function private.zoe_sibling_rules_v1(p_root jsonb, p_changed text[]) returns jsonb language sql immutable parallel safe set search_path = ''
            as $$ select jsonb_set(p_root, '{x,r,v,a}', jsonb_build_array(p_root #> '{x,r,v,a,0}')) $$`);
        const wrong = await verdicts(receiptsOnly);
        expect(wrong.filter((row) => row.full_check !== row.once).length, 'ករណីផ្ទុយ ៖ រំលងលក្ខខណ្ឌដែលប្រែ').toBeGreaterThan(20);
    });
});

it('zoe_rule_fields_v1 ៖ ប្រាប់ field ដែលលក្ខខណ្ឌអាន · អ្វីដែលវាមិនដឹងច្បាស់ ➜ null (មិនរំលង)', async () => {
    const own = (field: string) => ({ t: 'mf', n: 'val', h: { b: 'n', l: [field] } });
    const absolute = { t: 'mf', n: 'child', h: { b: 'r', l: ['zoew_x'] }, a: [own('trashId')] };
    const fields = async (expr: Json) => (await c.query('select private.zoe_rule_fields_v1($1::jsonb) r', [JSON.stringify(expr)])).rows[0].r;
    expect(await fields({ t: 'l', v: 1 })).toEqual([]);
    expect(await fields({ t: 'b', o: '===', l: { t: 'm', n: 'val', o: absolute, a: [] }, r: own('code') })).toEqual(['trashId', 'code']);
    expect(await fields({ t: 'u', o: '!', e: { t: 'mf', n: 'exists', h: { b: 'n', u: 2, l: ['zoew_x'] } } })).toEqual([]);
    for (const unsure of [
        { t: 'v', n: '$releaseId' }, { t: 'newData' }, { t: 'data' }, { t: 'f03_registry_key' }, { t: 'អ្វីថ្មី' }, {},
        { t: 'm', n: 'hasChildren', o: { t: 'newData' }, a: [] },
        { t: 'mf', n: 'val', h: { b: 'n' } }, { t: 'mf', n: 'val', h: { b: 'd', l: ['code'] } }, { t: 'mf', n: 'val', h: { b: 'n', s: [{ v: '$releaseId' }] } },
        { t: 'mf', n: 'parent', h: { b: 'n', l: ['code'] } }, { t: 'm', n: 'parent', o: { t: 'f', f: { b: 'n', l: ['code'] } }, a: [] },
        { t: 'b', o: '===', l: own('code'), r: { t: 'v', n: '$releaseId' } }
    ]) expect(await fields(unsure), JSON.stringify(unsure)).toBeNull();
});

it('zoe_purge_text_v1 ៖ រាប់ប្រវែង UTF-16 ដូចកំណែមុន នៅជុំវិញពិដាន ទាំងអក្សរធម្មតា និង emoji', async () => {
    const old = fs.readFileSync(MIGRATIONS + '/20261101123154_zoe_atomic_registry_purge.sql', 'utf8'), from = old.indexOf('create function private.zoe_purge_text_v1(');
    const values: Json[] = [null, 5, true, [], {}, '', ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((n) => ['a'.repeat(n), '😀'.repeat(n), 'ក'.repeat(n), '😀' + 'a'.repeat(n), 'a'.repeat(n) + '😀😀'])];
    await c.query('begin');
    try {
        await c.query(old.slice(from, old.indexOf('$$;', from) + 3).replace('zoe_purge_text_v1', 'test_text_before'));
        const row = (await c.query(`select count(*)::int n, count(*) filter (where x.a)::int yes, count(*) filter (where x.a is distinct from x.b)::int bad from (select private.test_text_before(v, m) a, private.zoe_purge_text_v1(v, m) b
            from jsonb_array_elements($1::jsonb) v, generate_series(1, 20) m union all select private.test_text_before(null, 5), private.zoe_purge_text_v1(null, 5)) x`, [JSON.stringify(values)])).rows[0];
        expect(row).toEqual({ n: values.length * 20 + 1, yes: expect.any(Number), bad: 0 });
        expect(row.yes).toBeGreaterThan(200);
    } finally { await c.query('rollback'); }
});

// តេស្តចុងក្រោយ ៖ វាជំនួស zoe_eval_fast ដោយកំណែដែលកត់ទំហំ (PG.as commit ខ្លួនឯង ➜ មិនអាច rollback)
it('ការលុបជួរធំ ៖ ច្បាប់ដែលត្រូវអានក្នុងមួយកញ្ចប់ តិចជាង 45 KB (ពិនិត្យពេញ 117–139 KB) ទាំងកញ្ចប់ស្កេន និងកញ្ចប់ចាស់', async () => {
    await c.query('create table private.test_work(size int)');
    await c.query('alter function private.zoe_eval_fast(jsonb, jsonb, jsonb) rename to zoe_eval_fast_real');
    await c.query(`create function private.zoe_eval_fast(p_expr jsonb, p_ctx jsonb, p_scope jsonb) returns jsonb language plpgsql as $$
        begin insert into private.test_work values (length(p_expr::text)); return private.zoe_eval_fast_real(p_expr, p_ctx, p_scope); end $$`);
    for (const kind of ['scan', 'legacy'] as const) {
        const one = packet('work_' + kind, Array(40).fill(kind));
        await seed(one);
        await c.query('truncate private.test_work');
        const done = await purge(one);
        expect(done.error).toBeUndefined();
        expect(done.rows[0].r.purge).toMatchObject({ outcome: 'applied', rowCount: 40 });
        const { perParcel } = (await c.query('select (sum(size) / 40)::int "perParcel" from private.test_work')).rows[0];
        expect(perParcel).toBeGreaterThan(10000);
        expect(perParcel).toBeLessThan(45000);
        expect((await c.query("select count(*)::int n from public.zoe_docs where tenant_id=$1 and root in ($2,$3) and upper(key) like $4 and value is not null", [tenant, TRASH, REGISTRY, one.name.toUpperCase() + '%'])).rows[0].n).toBe(0);
        expect((await c.query("select count(*)::int n from public.zoe_docs where tenant_id=$1 and root=$2 and value->>'trashId'=$3", [tenant, RELEASES, one.name])).rows[0].n).toBe(40);
    }
});
