import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { canonicalBarcodeRegistryKey } from '../../../../ZoeW/src/domain/barcode-key';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';

// ល្បឿន Supabase ៖ zoe_check_location ត្រូវដឹងថា rules ដែល flatten រួច (zoe_rules_flat_v1) នៅតែត្រូវនឹង private.zoe_rules() ឬទេ។
// មុនកែ ៖ រាល់ការហៅ (~១៦ ដងក្នុងមួយ scan) គណនា sha256 លើ rules ទាំងមូល (~១ms)។ ឥឡូវ zoe_rules_flat_ok_v1 គណនាម្ដងក្នុងមួយ transaction
// ហើយចាំក្នុង GUC local ដែលភ្ជាប់នឹងសញ្ញា (oid · ctid · xmin) នៃ function ទាំងពីរ ➜ ពេល rules ត្រូវជំនួស (សូម្បីក្នុង transaction ដដែល)
// សញ្ញាប្ដូរ ហើយគណនាឡើងវិញ ➜ ការពារ drift នៅដដែល (rules ខុស hash ➜ ផ្លូវយឺតដើម)។
const ROOT = path.resolve(__dirname, '../../../..');
const MIGRATIONS = ROOT + '/supabase/migrations';
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
vi.setConfig({ testTimeout: 180000 });
let c: any;

const migrationFiles = () => fs.readdirSync(MIGRATIONS).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort();

function liveDefinition(name: string) {
    let found: { file: string, body: string } | null = null;
    const re = new RegExp('create\\s+(?:or\\s+replace\\s+)?function\\s+' + name.replace('.', '\\.') + '\\s*\\(', 'gi');
    for (const file of migrationFiles()) {
        const sql = fs.readFileSync(path.join(MIGRATIONS, file), 'utf8');
        let m: RegExpExecArray | null;
        while ((m = re.exec(sql))) {
            const open = sql.indexOf('$$', m.index);
            const close = sql.indexOf('$$', open + 2);
            found = { file, body: sql.slice(open + 2, close) };
        }
        re.lastIndex = 0;
    }
    return found;
}

const flatOk = async () => (await c.query('select private.zoe_rules_flat_ok_v1() ok')).rows[0].ok;
const cached = async () => (await c.query("select current_setting('zoe.rules_flat_ok_v1', true) v")).rows[0].v;
const direct = async () => (await c.query("select sha256(convert_to(private.zoe_rules()::text, 'UTF8')) = private.zoe_rules_orig_hash_v1() ok")).rows[0].ok;

async function replaceRules(sql: string) {
    await c.query("do $r$ begin execute format('create or replace function private.zoe_rules() returns jsonb language sql immutable parallel safe set search_path = '''' as %L', "
        + "format('select %L::jsonb', (" + sql + ")::text)); end $r$");
}

it('រចនាសម្ព័ន្ធ ៖ zoe_check_location live ហៅ zoe_rules_flat_ok_v1 មិនគណនា sha256 ផ្ទាល់ · helper នៅតែប្រៀប hash rules ពិត · revoke គ្រប់ role', () => {
    const check = liveDefinition('private.zoe_check_location');
    const helper = liveDefinition('private.zoe_rules_flat_ok_v1');
    expect(check && helper, 'definition ទាំងពីរមាន').toBeTruthy();
    expect(check!.body).toContain('use_flat boolean := use_fast and private.zoe_rules_flat_ok_v1();');
    expect(check!.body).not.toMatch(/sha256\s*\(/i);
    expect(helper!.body).toContain("pg_catalog.sha256(pg_catalog.convert_to(private.zoe_rules()::text, 'UTF8')) = private.zoe_rules_orig_hash_v1()");
    expect(helper!.body).toContain("p.proname in ('zoe_rules', 'zoe_rules_orig_hash_v1')");
    expect(helper!.body).toContain("pg_catalog.set_config('zoe.rules_flat_ok_v1', stamp || case when ok then '=t' else '=f' end, true)");
    const sql = fs.readFileSync(path.join(MIGRATIONS, helper!.file), 'utf8');
    expect(sql).toMatch(/revoke all on function private\.zoe_rules_flat_ok_v1\(\),\s+private\.zoe_check_location\(jsonb, text\[\], jsonb\)\s+from public, anon, authenticated, service_role;/);
    expect(sql, 'migration គ្មាន comment').not.toMatch(/--|\/\*/);
    expect(sql, 'មិនជំនួស private.zoe_rules()').not.toMatch(/function\s+private\.zoe_rules\s*\(/i);
    expect(sql, 'គ្មាន do block ៖ supabase-rls អនុវត្ត migration ទាំងអស់ ~១២៥ ដង ក្រោមពិដាន 300s').not.toMatch(/^\s*do\s/im);
});

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    c = (await PG.freshDb('no-default-grants')).c;
    for (const file of migrationFiles()) await c.query(fs.readFileSync(path.join(MIGRATIONS, file), 'utf8'));
    await c.query('alter table auth.sessions add column if not exists not_after timestamptz');
}, 120000);

afterAll(async () => {
    if (c) await c.end();
    PG.stop();
});

it('PostgreSQL ពិត ៖ scan មួយក្នុង transaction ចាំលទ្ធផល hash ក្នុង GUC local (=t) · transaction បន្ទាប់ចាប់ផ្ដើមទទេ', async () => {
    const tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values('hash_once','HO',now()+interval '1 day') returning id")).rows[0].id;
    const uid = await PG.makeAuthUser(c, 'hash_once@users.zoew.invalid');
    await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, 'hash_once']);
    const who = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
    const code = 'HO' + randomBytes(4).toString('hex').toUpperCase();
    const birth = Date.now() - 60000;
    const item = { opId: 'scan_' + randomBytes(16).toString('hex'), scope: 'https://hash-once.supabase.co#' + tenant, code, registryKey: canonicalBarcodeRegistryKey(code),
        birth, cod: 1.5, dod: 0.5, closed: false, closedAt: 0, scanDate: getZoneDateKey(birth, 0), phone: '012000001', locker: 'N/A', newTargetId: 'row_' + randomBytes(6).toString('hex'),
        payloadHash: createHash('sha256').update(JSON.stringify({ phone: '012000001', locker: 'N/A', closedAt: 0 })).digest('hex') };
    const claims = Object.assign({ role: who.role }, who.sub ? { sub: who.sub, aud: 'authenticated' } : {}, who.extra || {});
    expect(await direct()).toBe(true);
    await c.query('begin');
    try {
        await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
        await c.query('set local role authenticated');
        const out = (await c.query('select public.zoe_scan_commit_v2($1,$2::jsonb) r', [tenant, JSON.stringify([item])])).rows[0].r;
        expect(out.results.map((r: any) => r.status)).toEqual(['applied']);
        expect(await cached(), 'zoe_check_location ចាំលទ្ធផល hash ក្នុង transaction').toMatch(/^\d+@\(\d+,\d+\)@\d+,\d+@\(\d+,\d+\)@\d+=t$/);
    } finally { await c.query('commit'); }
    expect(await cached() || '', 'GUC local មិនឆ្លងទៅ transaction ផ្សេង').toBe('');
    const money = (await c.query("select value v from public.zoe_docs where tenant_id=$1 and root='zoew_daily_revenue_cod_dod' and key=$2", [tenant, item.scanDate])).rows[0].v;
    expect([money.codDollar, money.dodDollar, money.totalCount]).toEqual([1.5, 0.5, 1]);
});

it('PostgreSQL ពិត ៖ rules ត្រូវជំនួសក្នុង transaction ដដែលក្រោយចាំ ➜ គណនាឡើងវិញ (drift ➜ false) · ជំនួសត្រឡប់វិញ ➜ true · rollback ➜ ដូចដើម', async () => {
    await c.query('begin');
    try {
        expect(await flatOk()).toBe(true);
        const first = await cached();
        expect(first).toMatch(/=t$/);
        await replaceRules("private.zoe_rules() || '{\"zz_drift\":1}'::jsonb");
        expect(await direct()).toBe(false);
        expect(await flatOk(), 'rules ថ្មីខុស hash ➜ មិនប្រើ cache ចាស់').toBe(false);
        expect(await cached()).toMatch(/=f$/);
        expect(await cached()).not.toBe(first);
        await replaceRules("private.zoe_rules() - 'zz_drift'");
        expect(await direct()).toBe(true);
        expect(await flatOk(), 'ជំនួសម្ដងទៀតក្នុង transaction ដដែល (xmin ដដែល) ➜ ctid ប្ដូរ ➜ គណនាឡើងវិញ').toBe(true);
    } finally { await c.query('rollback'); }
    await c.query('begin');
    try {
        expect(await direct()).toBe(true);
        expect(await flatOk()).toBe(true);
        const stamp = String(await cached()).replace(/=t$/, '');
        await c.query("select set_config('zoe.rules_flat_ok_v1', $1, true)", [stamp + '=f']);
        expect(await flatOk(), 'ស្នាមត្រឹមត្រូវ ➜ ប្រើលទ្ធផលដែលចាំ (មិនគណនា hash ម្ដងទៀត)').toBe(false);
        expect(await direct()).toBe(true);
        await c.query("select set_config('zoe.rules_flat_ok_v1', 'forged@(0,0)@0=f', true)");
        expect(await flatOk(), 'តម្លៃ GUC ដែលសញ្ញាមិនត្រូវ ➜ មិនប្រើ').toBe(true);
    } finally { await c.query('rollback'); }
});

it('PostgreSQL ពិត ៖ savepoint ៖ rollback to ➜ GUC ត្រឡប់ទៅស្នាមមុន (=t ត្រឹមត្រូវ) · release ➜ drift នៅ false', async () => {
    await c.query('begin');
    try {
        expect(await flatOk()).toBe(true);
        const first = await cached();
        await c.query('savepoint drift_a');
        await replaceRules("private.zoe_rules() || '{\"zz_drift\":1}'::jsonb");
        expect(await flatOk()).toBe(false);
        await c.query('rollback to savepoint drift_a');
        expect(await direct()).toBe(true);
        expect(await cached(), 'rollback to savepoint ➜ GUC ត្រឡប់មកស្នាមមុន').toBe(first);
        expect(await flatOk()).toBe(true);
        await c.query('savepoint drift_b');
        await replaceRules("private.zoe_rules() || '{\"zz_drift\":1}'::jsonb");
        expect(await flatOk()).toBe(false);
        await c.query('release savepoint drift_b');
        expect(await direct()).toBe(false);
        expect(await flatOk(), 'release ➜ rules ថ្មីនៅ ➜ false').toBe(false);
    } finally { await c.query('rollback'); }
    expect(await direct()).toBe(true);
    expect(await flatOk()).toBe(true);
});
