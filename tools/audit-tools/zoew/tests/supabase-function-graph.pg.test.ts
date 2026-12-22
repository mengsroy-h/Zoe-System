import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

// A778 ៖ plpgsql ចង function យឺត ➜ migration ដែល `drop` function ដែលនៅមានអ្នកហៅ ជោគជ័យ ហើយធ្លាក់តែពេលអតិថិជនប្រើ។ ផ្ទុយមកវិញ
// function private ដែលគ្មានអ្នកហៅ (`zoe_set_path` · `zoe_is_snap` · `zoe_audit_entries_v1`) មិនមានអ្នកយាមណាឃើញ (`supabase-rpc-callers`
// មើលតែ `public.*`)។ តេស្តនេះអាន catalog ពិតក្រោយ migration ទាំងអស់។
const ROOT = path.resolve(__dirname, '../../../..');
const MIGRATIONS = ROOT + '/supabase/migrations';
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const SQL_EDITOR_ONLY: Record<string, string> = { set_zto_palm_store_secret_hash: 'docs/zoew/ZTO-PALM.md' };
type Fn = { s: string; n: string; a: number; d: number; src: string; sig: string };
let c: any, fns: Fn[], names: Set<string>, roots: string;
vi.setConfig({ testTimeout: 60000 });

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    ({ c } = await PG.freshDb('no-default-grants'));
    for (const file of fs.readdirSync(MIGRATIONS).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort()) await c.query(fs.readFileSync(path.join(MIGRATIONS, file), 'utf8'));
    fns = (await c.query(`select n.nspname s, p.proname n, p.pronargs a, p.pronargdefaults d, p.oid::regprocedure::text sig,
        coalesce(pg_get_function_sqlbody(p.oid), p.prosrc) src from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')`)).rows;
    names = new Set((await c.query(`select n.nspname || '.' || r.relname k from pg_class r join pg_namespace n on n.oid = r.relnamespace where n.nspname in ('public','private')
        union select n.nspname || '.' || t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace where n.nspname in ('public','private')`)).rows.map((r: any) => r.k));
    // ចំណុចចូលក្រៅពី function ៖ trigger · policy · default/generated · check · index
    roots = (await c.query(`select concat_ws(' ',
        (select string_agg(pg_get_triggerdef(oid), ' ') from pg_trigger where not tgisinternal),
        (select string_agg(concat_ws(' ', pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)), ' ') from pg_policy),
        (select string_agg(pg_get_expr(adbin, adrelid), ' ') from pg_attrdef),
        (select string_agg(pg_get_constraintdef(oid), ' ') from pg_constraint where contype = 'c'),
        (select string_agg(indexdef, ' ') from pg_indexes where schemaname in ('public','private'))) t`)).rows[0].t;
}, 60000);
afterAll(async () => { if (c) await c.end(); PG.stop(); });

const body = (f: Fn) => (f.n === 'zoe_rules' ? '' : f.src.replace(/--.*$/gm, ''));
const refs = (text: string) => [...text.matchAll(/\b(public|private)\.([a-z_0-9]+)\s*(\()?/g)].map((m) => ({ key: m[1] + '.' + m[2], open: m[3] ? m.index! + m[0].length - 1 : -1 }));
function arity(text: string, at: number) {
    let depth = 0, commas = 0, any = false, quoted = false;
    for (let i = at; i < text.length; i++) {
        const ch = text[i];
        if (ch === "'") { quoted = !quoted; any = true; continue; }
        if (quoted) continue;
        if ('([{'.includes(ch)) { if (depth) any = true; depth++; } else if (')]}'.includes(ch)) { if (!--depth) return any ? commas + 1 : 0; }
        else if (ch === ',' && depth === 1) commas++; else if (!/\s/.test(ch)) any = true;
    }
    return -1;
}
const missing = (list: Fn[]) => {
    const have = new Map<string, Fn[]>();
    for (const f of list) have.set(f.s + '.' + f.n, [...(have.get(f.s + '.' + f.n) || []), f]);
    const out: string[] = [];
    for (const f of list) for (const { key, open } of refs(body(f))) {
        const targets = have.get(key);
        if (targets && open >= 0) { const n = arity(body(f), open); if (!targets.some((t) => n >= t.a - t.d && n <= t.a)) out.push(f.sig + ' ➜ ' + key + '/' + n); }
        else if (!targets && !names.has(key)) out.push(f.sig + ' ➜ ' + key);
    }
    return out;
};
const unreachable = (list: Fn[], entry: string) => {
    const by = new Map<string, Fn[]>();
    for (const f of list) by.set(f.s + '.' + f.n, [...(by.get(f.s + '.' + f.n) || []), f]);
    const seen = new Set<string>();
    const queue = list.filter((f) => f.s === 'public').map((f) => 'public.' + f.n).concat(refs(entry).map((r) => r.key), Object.keys(SQL_EDITOR_ONLY).map((n) => 'private.' + n));
    while (queue.length) { const k = queue.pop()!; if (seen.has(k) || !by.has(k)) continue; seen.add(k); for (const f of by.get(k)!) queue.push(...refs(body(f)).map((r) => r.key)); }
    return [...by.keys()].filter((k) => !seen.has(k)).sort();
};

it('រាល់ការហៅ public.* · private.* ក្នុង function ចង្អុលទៅវត្ថុដែលមាន ហើយចំនួនប៉ារ៉ាម៉ែត្រត្រូវ', () => {
    expect(fns.length).toBeGreaterThan(120);
    expect(fns.reduce((n, f) => n + refs(body(f)).length, 0)).toBeGreaterThan(400);
    expect(missing(fns)).toEqual([]);
    expect(missing(fns.filter((f) => f.n !== 'zoe_rule_node_v1')).length, 'ករណីផ្ទុយ ៖ function ដែលនៅមានអ្នកហៅត្រូវបានលុប').toBeGreaterThan(0);
});

it('រាល់ function private ទៅដល់បានពី RPC · trigger · policy ឬជាផ្លូវ SQL Editor ដែលមានឯកសារ', () => {
    expect(unreachable(fns, roots)).toEqual([]);
    expect(unreachable([...fns, { s: 'private', n: 'zoe_probe_dead', a: 0, d: 0, src: 'select private.zoe_probe_dead()', sig: 'probe' }], roots), 'ករណីផ្ទុយ ៖ ហៅតែខ្លួនឯង').toEqual(['private.zoe_probe_dead']);
    for (const [name, doc] of Object.entries(SQL_EDITOR_ONLY)) expect(fs.readFileSync(path.join(ROOT, doc), 'utf8'), name).toContain('private.' + name + '(');
});

// A781 ៖ ការសរសេរដែលកំពុងរត់នៅហៅ function ចាស់រហូតវាចប់ ➜ លុប function ក្នុងឯកសារតែវា (ក្រោយអ្នកហៅថ្មី commit រួច) ហើយរង់ចាំអ្នកសរសេរមុនលុប។
// ឯកសារមុន 20261222 អនុវត្តលើ production រួច ➜ កែមិនបាន។ ការលុបរួចបង្កើតឈ្មោះដដែលក្នុងឯកសារតែមួយអនុញ្ញាត (អ្នកហៅរកឃើញឈ្មោះដដែល)។
const unsafeDrops = (sql: string) => {
    const created = new Set([...sql.matchAll(/^create (?:or replace )?function ([a-z_.0-9]+)\s*\(/gim)].map((m) => m[1]));
    const gone = [...sql.matchAll(/^drop function (?:if exists )?([a-z_.0-9]+)\s*\(/gim)].filter((m) => !created.has(m[1]));
    if (!gone.length) return [];
    const lock = sql.search(/^lock table public\.zoe_tenant_state in share row exclusive mode;/im);
    return created.size || lock === -1 || lock > gone[0].index! || !/^begin;/im.test(sql.slice(0, lock)) ? gone.map((m) => m[1]) : [];
};
it('migration ដែលលុប function ៖ ឯកសារដាច់ពីការបង្កើត និងចាក់សោរង់ចាំអ្នកសរសេរមុនលុប', () => {
    const release = fs.readdirSync(MIGRATIONS).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f) && f >= '20261222').sort();
    const read = (f: string) => fs.readFileSync(path.join(MIGRATIONS, f), 'utf8');
    expect(release.filter((f) => /^drop function/im.test(read(f))).length).toBeGreaterThan(0);
    expect(release.flatMap((f) => unsafeDrops(read(f)).map((name) => f + ' ➜ ' + name))).toEqual([]);
    const lock = 'begin;\nlock table public.zoe_tenant_state in share row exclusive mode;\n', drop = 'drop function private.a(uuid);\n';
    const make = (name: string) => 'create function private.' + name + '() returns int language sql as $$select 1$$;\n';
    expect([drop, lock + drop + make('b'), 'begin;\n' + drop + lock, lock.slice(7) + drop].map(unsafeDrops)).toEqual(Array(4).fill(['private.a']));
    expect([lock + drop, drop + make('a'), make('b')].map(unsafeDrops)).toEqual([[], [], []]);
});
