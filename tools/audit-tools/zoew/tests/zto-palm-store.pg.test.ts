// @vitest-environment node
/**
 * ឃ្លាំង Palm លើ SQL ពិត (embedded Postgres + migration ទាំងអស់) ៖ សិទ្ធិ (service_role តែមួយហៅ RPC ឃ្លាំងបាន) · សោឃ្លាំងជា hash
 * · pin (Singapore ត្រូវតែមាន config ដូច Netlify ពេលប្តូរ) · probe ចាស់ជាង ២ នាទីមិនរាប់ · កុងតាក់ Admin ជាមួយ p_expected
 * · CAS និង race ច្រើន connection · differential ៖ adapter ពិត (Function zto-palm-store + PostgREST ផ្ទាល់) ស្មើ PostgREST ក្លែង។
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import * as W from './helpers/palm-cross-route';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { FUNCTION_URL, REST_PREFIX, SERVICE_KEY, STORE_URL, createFakePalmStore } from './helpers/palm-store-fake';

const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const ps = require(ROOT + '/ZoeW/netlify/functions/_shared/zto-palm-store.cjs');
const storeFn = require(ROOT + '/ZoeW/netlify/functions/_shared/zto-palm-store-fn.cjs');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const SECRET = 'palm_store_secret_for_tests_only_0123456789';
const hashOf = (secret: string) => createHash('sha256').update('zoe-zto-palm-store:' + secret, 'utf8').digest('hex');
const ANON = { role: 'anon' };
const SERVICE = { role: 'service_role' };
const SESSION_KEY = 'palm-session/shop-a/855001';
const SIGN_KEY = 'palm-sign-v1/' + 'ab'.repeat(32);
const FP_A = 'a1'.repeat(32);
const FP_B = 'b2'.repeat(32);
const NETLIFY_ENV = { ZTO_PALM_STORE_SECRET: SECRET, SUPABASE_URL: STORE_URL };
const EDGE_ENV = { ...NETLIFY_ENV, ZOE_SECRET_KEY: SERVICE_KEY };
let c: any, c2: any, dbName = '', admin: any, member: any;
const pool: any[] = [];

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    const fresh = await PG.freshDb('no-default-grants');
    c = fresh.c;
    dbName = fresh.name;
    for (const file of fs.readdirSync(ROOT + '/supabase/migrations').filter(n => n.endsWith('.sql')).sort()) {
        await c.query(fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'));
    }
    const adminId = await PG.makeAuthUser(c, 'palm-route-admin@admin.zoe.invalid');
    await c.query('insert into public.platform_admins(user_id) values($1)', [adminId]);
    admin = await PG.sessionClaims(c, { role: 'authenticated', sub: adminId });
    member = await PG.sessionClaims(c, { role: 'authenticated', sub: await PG.makeAuthUser(c, 'palm-route-member@users.zoew.invalid') });
    c2 = await PG.connect('postgres', dbName);
}, 60000);

afterAll(async () => {
    for (const p of pool.splice(0)) await p.end();
    if (c2) await c2.end();
    if (c) await c.end();
    PG.stop();
});

function callSql(conn: any, who: any, name: string, args: Record<string, any>) {
    const names = Object.keys(args);
    const list = names.map((n, i) => n + ' => $' + (i + 1) + (n === 'p_metadata' ? '::jsonb' : '')).join(', ');
    const values = names.map((n) => n === 'p_metadata' && args[n] !== null && args[n] !== undefined ? JSON.stringify(args[n]) : args[n]);
    return PG.as(conn, who, 'select public.' + name + '(' + list + ') as r', values);
}

const get = (who: any, secret: any, key: string, side: any = 'netlify', fp: any = FP_A) =>
    callSql(c, who, 'zto_palm_blob_get_v1', { p_secret: secret, p_key: key, p_side: side, p_fingerprint: fp });
const set = (who: any, secret: string, key: string, value: string | null, mode: any, etag: string | null = null, metadata: any = { at: 1 }, side: any = 'netlify', fp: any = FP_A) =>
    callSql(c, who, 'zto_palm_blob_set_v1', { p_secret: secret, p_key: key, p_value: value, p_metadata: metadata, p_mode: mode, p_etag: etag, p_side: side, p_fingerprint: fp });
const probe = (who: any, secret: string, side: any, fp: any, copied: any = true) => callSql(c, who, 'zto_palm_probe_v1', { p_secret: secret, p_side: side, p_fingerprint: fp, p_copied: copied });
const keysOf = (who: any, secret: any, keys: any, side: any = 'netlify', fp: any = FP_A) => callSql(c, who, 'zto_palm_blob_keys_v1', { p_secret: secret, p_keys: keys, p_side: side, p_fingerprint: fp });
const route = (who: any) => PG.as(c, who, 'select public.zto_palm_route_v1() as r');
const switchTo = (who: any, to: any, expected: any) => PG.as(c, who, 'select public.admin_set_zto_palm_route($1, $2) as r', [to, expected]);
const routeInfo = () => PG.as(c, admin, 'select public.admin_zto_palm_route() as r');
const setSecret = (secret: string) => c.query('select private.set_zto_palm_store_secret_hash($1) as r', [hashOf(secret)]);
const pinned = async () => (await c.query('select pinned_fingerprint from private.zto_palm_route')).rows[0].pinned_fingerprint;

function restOver(run: (work: (conn: any) => Promise<any>) => Promise<any>) {
    return async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const headers = new Headers(init.headers);
        if (!url.startsWith(REST_PREFIX)) return Response.json({ code: 'PGRST125' }, { status: 404 });
        if (headers.get('apikey') !== SERVICE_KEY || headers.get('authorization') !== 'Bearer ' + SERVICE_KEY) {
            return Response.json({ code: 'PGRST301', message: 'Invalid API key' }, { status: 401 });
        }
        const out: any = await run((conn) => callSql(conn, SERVICE, url.slice(REST_PREFIX.length), JSON.parse(String(init.body || '{}'))));
        if (out.error) return Response.json({ code: out.error.code, message: out.error.message }, { status: out.error.code === '42501' ? 403 : 400 });
        return Response.json(out.rows[0].r);
    };
}

function storeOver(run: (work: (conn: any) => Promise<any>) => Promise<any>) {
    const rest = restOver(run);
    const fn = storeFn.createStoreFunctionHandler({ env: { SUPABASE_URL: STORE_URL, ZOE_SECRET_KEY: SERVICE_KEY }, fetch: rest });
    return async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        if (url === FUNCTION_URL) return fn(new Request(url, { method: init.method, headers: init.headers, body: init.body as BodyInit }));
        return rest(url, init);
    };
}

const direct = (work: (conn: any) => Promise<any>) => work(c);

async function resetStore() {
    await c.query('delete from private.zto_palm_blobs');
    await c.query('delete from private.zto_palm_probe');
    await c.query("update private.zto_palm_route set route = 'netlify', pinned_fingerprint = null");
    await setSecret(SECRET);
}

const emptyBlobs = { getStore: () => ({ list: async () => ({ blobs: [], directories: [] }), getWithMetadata: async () => null }) };

async function pinBoth(netlifyEnv: any, edgeEnv: any, fetchImpl: any) {
    ps.resetProbesForTests();
    const n = await ps.probePalmStore(ps.palmStoreConfig(netlifyEnv, 'netlify'), 'netlify', { fetch: fetchImpl, blobs: emptyBlobs });
    const e = await ps.probePalmStore(ps.palmStoreConfig(edgeEnv, 'edge'), 'edge', { fetch: fetchImpl });
    ps.resetProbesForTests();
    return [n, e];
}

async function adminTxn(conn: any, to: string, expected: string) {
    const claims = { role: 'authenticated', sub: admin.sub, aud: 'authenticated', ...admin.extra };
    await conn.query('begin');
    await conn.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    await conn.query('set local role authenticated');
    try {
        return { r: (await conn.query('select public.admin_set_zto_palm_route($1, $2) as r', [to, expected])).rows[0].r };
    } catch (error: any) {
        await conn.query('rollback');
        return { error: error.message as string };
    }
}

it('មិនទាន់មានសោឃ្លាំង ៖ service_role ទទួល forbidden · anon និង authenticated គ្មានសិទ្ធិហៅ RPC ឃ្លាំងទាល់តែសោះ', async () => {
    const out = await get(SERVICE, SECRET, SESSION_KEY);
    expect(out.error?.code).toBe('42501');
    expect(out.error?.message).toBe('forbidden');
    expect((await probe(SERVICE, SECRET, 'netlify', FP_A)).error?.message).toBe('forbidden');
    for (const who of [ANON, member, admin]) {
        expect(PG.denied(await get(who, SECRET, SESSION_KEY))).toBe(true);
        expect(PG.denied(await set(who, SECRET, SESSION_KEY, 'v', 'any'))).toBe(true);
        expect(PG.denied(await probe(who, SECRET, 'netlify', FP_A))).toBe(true);
        expect(PG.denied(await route(who))).toBe(true);
        expect(PG.denied(await keysOf(who, SECRET, [SESSION_KEY]))).toBe(true);
    }
});

it('សោឃ្លាំងដាក់ជា hash ប៉ុណ្ណោះ ៖ មានតែ postgres (SQL Editor) ដាក់បាន · hash ខុសទម្រង់ត្រូវបដិសេធ · function ដាក់សោជាអក្សរមិនមានទៀតទេ', async () => {
    for (const who of [ANON, SERVICE, member, admin]) {
        const out = await PG.as(c, who, 'select private.set_zto_palm_store_secret_hash($1)', [hashOf(SECRET)]);
        expect(out.error?.code).toBe('42501');
    }
    for (const bad of [null, 'short', hashOf(SECRET).toUpperCase(), hashOf(SECRET) + '0', 'g'.repeat(64), ' ' + hashOf(SECRET).slice(1)]) {
        await expect(c.query('select private.set_zto_palm_store_secret_hash($1)', [bad])).rejects.toMatchObject({ code: '22023' });
    }
    await expect(c.query('select private.set_zto_palm_store_secret($1)', [SECRET])).rejects.toMatchObject({ code: '42883' });
    expect((await setSecret(SECRET)).rows[0].r).toBe('ok');
    expect((await c.query('select secret_hash from private.zto_palm_store_secret')).rows).toEqual([{ secret_hash: hashOf(SECRET) }]);
});

it('សោខុស ខ្លី ឬទទេ ៖ forbidden ទោះ hash ក្នុងតារាងត្រូវនឹងសោខ្លីក៏ដោយ', async () => {
    expect((await get(SERVICE, SECRET + 'x', SESSION_KEY)).error?.message).toBe('forbidden');
    expect((await get(SERVICE, 'x'.repeat(31), SESSION_KEY)).error?.message).toBe('forbidden');
    expect((await get(SERVICE, '', SESSION_KEY)).error?.message).toBe('forbidden');
    expect((await get(SERVICE, null, SESSION_KEY)).error?.message).toBe('forbidden');
    expect((await set(SERVICE, SECRET.slice(0, -1), SESSION_KEY, 'v', 'any')).error?.message).toBe('forbidden');
    expect((await probe(SERVICE, SECRET + 'x', 'netlify', FP_A)).error?.message).toBe('forbidden');
    await setSecret('short');
    expect((await get(SERVICE, 'short', SESSION_KEY)).error?.message).toBe('forbidden');
    await setSecret(SECRET);
    expect((await get(SERVICE, SECRET, SESSION_KEY)).rows?.[0].r).toEqual({ v: 1, found: false });
});

it('តារាងផ្ទាល់ ៖ គ្មាន role របស់ API ណាអាន ឬសរសេរបាន', async () => {
    for (const who of [ANON, SERVICE, member, admin]) {
        for (const table of ['private.zto_palm_blobs', 'private.zto_palm_store_secret', 'private.zto_palm_route', 'private.zto_palm_probe']) {
            expect((await PG.as(c, who, 'select * from ' + table)).error?.code).toBe('42501');
        }
    }
});

it('pin មុនប្តូរលើកដំបូង ៖ Netlify (ផ្លូវ = netlify) ប្រើបាន · Singapore បដិសេធ config-differs · side/fingerprint ខុសទម្រង់ក៏បដិសេធ', async () => {
    await resetStore();
    expect((await get(SERVICE, SECRET, SESSION_KEY, 'netlify', FP_A)).rows?.[0].r).toEqual({ v: 1, found: false });
    expect((await get(SERVICE, SECRET, SESSION_KEY, 'netlify', FP_B)).rows?.[0].r).toEqual({ v: 1, found: false });
    for (const [side, fp] of [['edge', FP_A], ['ohio', FP_A], [null, FP_A], ['netlify', 'A1'.repeat(32)], ['netlify', 'a1'], ['netlify', null]]) {
        expect((await get(SERVICE, SECRET, SESSION_KEY, side, fp)).error?.message, String(side) + '/' + String(fp)).toBe('zto-palm-store:config-differs');
        expect((await set(SERVICE, SECRET, SESSION_KEY, 'v', 'any', null, {}, side, fp)).error?.message).toBe('zto-palm-store:config-differs');
    }
    expect((await c.query('select count(*)::int as n from private.zto_palm_blobs')).rows[0].n).toBe(0);
    expect((await probe(SERVICE, SECRET, 'edge', FP_A)).rows?.[0].r).toEqual({ v: 1, ok: true });
});

it('zto_palm_blob_keys_v1 ៖ ឆ្លើយតែ key ដែលមាន តម្រៀប · សោ/pin ខុសបដិសេធ · លើស ២០០ ឬ null ➜ 22023 (A707)', async () => {
    await resetStore();
    await set(SERVICE, SECRET, SESSION_KEY, 's', 'new');
    await set(SERVICE, SECRET, 'palm-sites/keys-shop', 'x', 'new');
    expect((await keysOf(SERVICE, SECRET, ['palm-sites/keys-shop', 'palm-sign-v1/' + '0'.repeat(64), SESSION_KEY, SESSION_KEY])).rows?.[0].r)
        .toEqual({ v: 1, keys: ['palm-sites/keys-shop', SESSION_KEY].sort() });
    expect((await keysOf(SERVICE, SECRET, [])).rows?.[0].r).toEqual({ v: 1, keys: [] });
    expect((await keysOf(SERVICE, SECRET, Array.from({ length: 200 }, (_, i) => 'palm-sites/k' + i))).rows?.[0].r).toEqual({ v: 1, keys: [] });
    expect((await keysOf(SERVICE, SECRET, Array.from({ length: 201 }, (_, i) => 'palm-sites/k' + i))).error?.code).toBe('22023');
    expect((await keysOf(SERVICE, SECRET, null)).error?.code).toBe('22023');
    expect((await keysOf(SERVICE, SECRET + 'x', [SESSION_KEY])).error?.message).toBe('forbidden');
    expect((await keysOf(SERVICE, SECRET, [SESSION_KEY], 'edge', FP_A)).error?.message).toBe('zto-palm-store:config-differs');    await resetStore();
});

it('CAS ៖ new · match · any ធ្វើដូច Netlify Blobs (onlyIfNew · onlyIfMatch · set)', async () => {
    expect((await get(SERVICE, SECRET, SESSION_KEY)).rows?.[0].r).toEqual({ v: 1, found: false });
    const first = (await set(SERVICE, SECRET, SESSION_KEY, 'sealed-1', 'new')).rows?.[0].r;
    expect(first.modified).toBe(true);
    expect(first.etag).toMatch(/^[0-9a-f-]{36}$/);
    expect((await set(SERVICE, SECRET, SESSION_KEY, 'sealed-x', 'new')).rows?.[0].r).toEqual({ v: 1, modified: false });
    expect((await get(SERVICE, SECRET, SESSION_KEY)).rows?.[0].r).toEqual({ v: 1, found: true, value: 'sealed-1', etag: first.etag, metadata: { at: 1 } });
    const second = (await set(SERVICE, SECRET, SESSION_KEY, 'sealed-2', 'match', first.etag, { at: 2 })).rows?.[0].r;
    expect(second.modified).toBe(true);
    expect(second.etag).not.toBe(first.etag);
    expect((await set(SERVICE, SECRET, SESSION_KEY, 'sealed-stale', 'match', first.etag)).rows?.[0].r).toEqual({ v: 1, modified: false });
    expect((await set(SERVICE, SECRET, 'palm-sites/shop-a', '{"v":1}', 'match', first.etag)).rows?.[0].r).toEqual({ v: 1, modified: false });
    const third = (await set(SERVICE, SECRET, SESSION_KEY, 'sealed-3', 'any', null, { at: 3 })).rows?.[0].r;
    expect(third.modified).toBe(true);
    expect((await get(SERVICE, SECRET, SESSION_KEY)).rows?.[0].r).toEqual({ v: 1, found: true, value: 'sealed-3', etag: third.etag, metadata: { at: 3 } });
});

it('អាយុ journal Sign ៖ set ដែលឆ្លងច្រកលុប journal palm-sign-v1 ដែលមិនបានសរសេរលើស ៩០ ថ្ងៃ ≤ ៥០ ចាស់មុនគេ · key ដែលកំពុងសរសេរ · journal ក្មេងជាង · session · sites នៅ · ការហៅដែលត្រូវបដិសេធមិនលុបអ្វី', async () => {
    await resetStore();
    const journal = (i: number) => 'palm-sign-v1/' + i.toString(16).padStart(64, '0');
    const aged = (key: string, days: number) => c.query(
        "insert into private.zto_palm_blobs(key, value, etag, metadata, updated_at) values ($1, 'old', gen_random_uuid()::text, '{}', now() - make_interval(days => $2))",
        [key, days]);
    const expired = async () => (await c.query(
        "select key from private.zto_palm_blobs where key like 'palm-sign-v1/%' and updated_at < now() - interval '90 days'")).rows.map((r: any) => r.key).sort();
    for (let n = 0; n < 60; n++) { const i = (n * 37) % 60 + 1; await aged(journal(i), 91 + i); }
    await aged(journal(100), 89);
    await aged(SESSION_KEY, 400);
    await aged('palm-sites/shop-a', 400);
    expect((await set(SERVICE, SECRET + 'x', SIGN_KEY, 'v', 'new')).error?.message).toBe('forbidden');
    expect((await set(SERVICE, SECRET, SIGN_KEY, null, 'new')).error?.code).toBe('22023');
    expect((await set(SERVICE, SECRET, SIGN_KEY, 'v', 'match')).error?.code).toBe('22023');
    expect((await expired()).length).toBe(60);
    // ជួរបញ្ចូលតាមលំដាប់ច្របល់ (មិនតាមអាយុ) ➜ បិទការអានតាម index ➜ seq scan មិនឆ្លើយតាមអាយុ ➜ មានតែ `order by updated_at` ទើបលុប ៥០ ចាស់មុនគេ
    // ⛔ connection ថ្មី ៖ plpgsql ទុកផែនការរបស់ `delete` ក្នុង session (`c` ហៅ set ច្រើនដងរួច ➜ ផែនការ index ចាស់មិនប្តូរតាម GUC)
    const fresh = await PG.connect('postgres', dbName);
    try {
        await fresh.query('set enable_indexscan = off');
        await fresh.query('set enable_bitmapscan = off');
        const pruned = await callSql(fresh, SERVICE, 'zto_palm_blob_set_v1', { p_secret: SECRET, p_key: SIGN_KEY, p_value: 'fresh', p_metadata: { at: 1 },
            p_mode: 'new', p_etag: null, p_side: 'netlify', p_fingerprint: FP_A });
        expect(pruned.rows?.[0].r).toMatchObject({ modified: true });
    } finally {
        await fresh.end();
    }
    expect(await expired()).toEqual(Array.from({ length: 10 }, (_, k) => journal(k + 1)).sort());
    const etag = (await c.query('select etag from private.zto_palm_blobs where key = $1', [journal(1)])).rows[0].etag;
    expect((await set(SERVICE, SECRET, journal(1), 'advanced', 'match', etag)).rows?.[0].r).toMatchObject({ modified: true });
    expect(await expired()).toEqual([]);
    const rows = (await c.query('select key, value from private.zto_palm_blobs')).rows;
    expect(rows.map((r: any) => r.key).sort()).toEqual([SESSION_KEY, 'palm-sites/shop-a', journal(1), journal(100), SIGN_KEY].sort());
    expect(rows.find((r: any) => r.key === journal(1)).value).toBe('advanced');
    await aged(journal(200), 120);
    expect((await set(SERVICE, SECRET, SIGN_KEY, 'again', 'match', 'not-the-etag-0000-0000-000000000000')).rows?.[0].r).toEqual({ v: 1, modified: false });
    expect(await expired()).toEqual([]);
    const idx = (await c.query("select indexdef from pg_indexes where schemaname = 'private' and indexname = 'zto_palm_blobs_journal_age_idx'")).rows;
    expect(idx.length).toBe(1);
    expect(idx[0].indexdef).toContain("'palm-sign-v1/%'");
});

it('ពាក្យបញ្ជាខុស ៖ mode មិនស្គាល់ · match គ្មាន etag · តម្លៃ null ត្រូវបដិសេធ', async () => {
    expect((await set(SERVICE, SECRET, SIGN_KEY, 'v', 'replace')).error?.code).toBe('22023');
    expect((await set(SERVICE, SECRET, SIGN_KEY, 'v', 'match', null)).error?.code).toBe('22023');
    expect((await set(SERVICE, SECRET, SIGN_KEY, 'v', 'match', '')).error?.code).toBe('22023');
    expect((await set(SERVICE, SECRET, SIGN_KEY, null, 'new')).error?.code).toBe('22023');
    expect((await set(SERVICE, SECRET, SIGN_KEY, 'v', null)).error?.code).toBe('22023');
});

it('Key ត្រូវតែជា Palm ៖ session · sites · sign-v1 ប៉ុណ្ណោះ ហើយ Cookie ឬ key ចម្លែកមិនចូល', async () => {
    for (const key of ['palm-sites/shop-a', SIGN_KEY, 'palm-session/default/ABC_1-2']) {
        expect((await set(SERVICE, SECRET, key, 'v', 'any')).rows?.[0].r.modified).toBe(true);
    }
    for (const key of ['cookie', 'cookie-life', 'palm-session/shop-a', 'palm-session/Shop-A/855001', 'palm-session/shop-a/855001/x',
        'palm-sign-v1/' + 'AB'.repeat(32), 'palm-sign-v1/' + 'ab'.repeat(31), 'palm-sites/', 'palm-other/x', '../palm-sites/x', '']) {
        expect((await set(SERVICE, SECRET, key, 'v', 'any')).error?.code, key).toBe('23514');
    }
});

it('ទំហំ ៖ តម្លៃលើស 64 KB ឬ metadata មិនមែន object/ធំពេកត្រូវបដិសេធ', async () => {
    expect((await set(SERVICE, SECRET, SIGN_KEY, 'x'.repeat(65536), 'any')).rows?.[0].r.modified).toBe(true);
    expect((await set(SERVICE, SECRET, SIGN_KEY, 'x'.repeat(65537), 'any')).error?.code).toBe('23514');
    expect((await set(SERVICE, SECRET, SIGN_KEY, 'v', 'any', null, [1])).error?.code).toBe('23514');
    expect((await set(SERVICE, SECRET, SIGN_KEY, 'v', 'any', null, { pad: 'x'.repeat(2100) })).error?.code).toBe('23514');
});

it('race ពីរ connection ៖ match ដោយ etag ដដែល ➜ ឈ្នះតែម្នាក់ · new ដដែល ➜ បង្កើតតែម្នាក់', async () => {
    const key = 'palm-sign-v1/' + 'cd'.repeat(32);
    const sql = 'select public.zto_palm_blob_set_v1($1, $2, $3, $4::jsonb, $5, $6, $7, $8) as r';
    const args = (k: string, value: string, mode: string, etag: string | null) => [SECRET, k, value, '{}', mode, etag, 'netlify', FP_A];
    const race = async (k: string, a: string, b: string, mode: string, etag: string | null) => {
        await c.query('begin');
        await c.query('set local role service_role');
        const first = (await c.query(sql, args(k, a, mode, etag))).rows[0].r;
        await c2.query('begin');
        await c2.query('set local role service_role');
        const pending = c2.query(sql, args(k, b, mode, etag));
        await new Promise((resolve) => setTimeout(resolve, 50));
        await c.query('commit');
        const second = (await pending).rows[0].r;
        await c2.query('commit');
        return [first, second];
    };
    expect((await set(SERVICE, SECRET, key, 'start', 'new')).rows?.[0].r.modified).toBe(true);
    for (let round = 0; round < 5; round++) {
        const etag = (await get(SERVICE, SECRET, key)).rows?.[0].r.etag;
        const [a, b] = await race(key, 'a' + round, 'b' + round, 'match', etag);
        expect([a.modified, b.modified]).toEqual([true, false]);
        expect((await get(SERVICE, SECRET, key)).rows?.[0].r.value).toBe('a' + round);
    }
    const fresh = 'palm-sign-v1/' + 'ef'.repeat(32);
    const [one, two] = await race(fresh, 'one', 'two', 'new', null);
    expect([one.modified, two.modified]).toEqual([true, false]);
    expect((await get(SERVICE, SECRET, fresh)).rows?.[0].r.value).toBe('one');
});

it('កុងតាក់ ៖ ចាប់ផ្តើម netlify · service_role អានបាន · Platform Admin តែម្នាក់ប្តូរបាន · ទាល់តែ probe ទាំងពីរថ្មី និងដូចគ្នា', async () => {
    await resetStore();
    expect((await route(SERVICE)).rows?.[0].r).toEqual({ v: 1, route: 'netlify' });
    expect((await switchTo(member, 'edge', 'netlify')).error?.message).toBe('forbidden');
    expect((await PG.as(c, member, 'select public.admin_zto_palm_route() as r')).error?.message).toBe('forbidden');
    for (const who of [ANON, SERVICE]) {
        expect(PG.denied(await switchTo(who, 'edge', 'netlify'))).toBe(true);
        expect(PG.denied(await PG.as(c, who, 'select public.admin_zto_palm_route() as r'))).toBe(true);
    }
    for (const [to, expected] of [['singapore', 'netlify'], [null, 'netlify'], ['edge', null], ['edge', 'ohio']]) {
        expect((await switchTo(admin, to, expected)).error?.code).toBe('22023');
    }
    expect((await switchTo(admin, 'netlify', 'edge')).error?.message).toBe('zto-palm-route:changed');
    expect((await switchTo(admin, 'edge', 'netlify')).error?.message).toBe('zto-palm-route:netlify-not-ready');
    expect((await probe(SERVICE, SECRET, 'netlify', FP_A)).rows?.[0].r).toEqual({ v: 1, ok: true });
    expect((await switchTo(admin, 'edge', 'netlify')).error?.message).toBe('zto-palm-route:edge-not-ready');
    for (const [side, fp] of [['ohio', FP_A], [null, FP_A], ['netlify', 'A1'.repeat(32)], ['netlify', 'a1'], ['edge', null]]) {
        expect((await probe(SERVICE, SECRET, side, fp)).error?.code).toBe('22023');
    }
    expect((await probe(SERVICE, SECRET, 'netlify', FP_A, null)).error?.code, 'p_copied null').toBe('22023');
    expect((await probe(SERVICE, SECRET, 'edge', FP_B)).rows?.[0].r).toEqual({ v: 1, ok: true });
    expect((await switchTo(admin, 'edge', 'netlify')).error?.message).toBe('zto-palm-route:secrets-differ');
    expect((await routeInfo()).rows?.[0].r).toMatchObject({ route: 'netlify', pinned: false, storeReady: true, netlifyCurrent: true, edgeCurrent: true, probesMatch: false });
    await probe(SERVICE, SECRET, 'edge', FP_A);
    await c.query("update private.zto_palm_probe set seen_at = now() - interval '121 seconds' where side = 'netlify'");
    expect((await switchTo(admin, 'edge', 'netlify')).error?.message).toBe('zto-palm-route:netlify-not-ready');
    await probe(SERVICE, SECRET, 'netlify', FP_A);
    await c.query("update private.zto_palm_probe set seen_at = now() - interval '121 seconds' where side = 'edge'");
    expect((await switchTo(admin, 'edge', 'netlify')).error?.message).toBe('zto-palm-route:edge-not-ready');
    await probe(SERVICE, SECRET, 'edge', FP_A);
    await c.query("update private.zto_palm_store_secret set changed_at = now() + interval '1 second'");
    expect((await switchTo(admin, 'edge', 'netlify')).error?.message, 'probe មុនប្តូរសោឃ្លាំងមិនរាប់').toBe('zto-palm-route:netlify-not-ready');
    await c.query('delete from private.zto_palm_store_secret');
    expect((await switchTo(admin, 'edge', 'netlify')).error?.message).toBe('zto-palm-route:store-missing');
    expect((await route(SERVICE)).rows?.[0].r).toEqual({ v: 1, route: 'netlify' });
    await setSecret(SECRET);
    await c.query("update private.zto_palm_probe set seen_at = now() + interval '1 second'");
    await probe(SERVICE, SECRET, 'netlify', FP_A, false);
    await c.query("update private.zto_palm_probe set seen_at = now() + interval '1 second'");
    expect((await routeInfo()).rows?.[0].r).toMatchObject({ netlifyCopied: false, probesMatch: true });
    expect((await switchTo(admin, 'edge', 'netlify')).error?.message, 'Netlify មិនទាន់ចម្លង Login ពី Blobs').toBe('zto-palm-route:netlify-not-copied');
    expect((await route(SERVICE)).rows?.[0].r).toEqual({ v: 1, route: 'netlify' });
    await probe(SERVICE, SECRET, 'netlify', FP_A, true);
    await c.query("update private.zto_palm_probe set seen_at = now() + interval '1 second'");
    const flipped = (await switchTo(admin, 'edge', 'netlify')).rows?.[0].r;
    expect(flipped).toMatchObject({ v: 1, route: 'edge', pinned: true, changedBy: 'palm-route-admin@admin.zoe.invalid', storeReady: true, probesMatch: true, netlifyCopied: true });
    expect(flipped.changedAt).toBeGreaterThan(Date.now() - 60000);
    expect(await pinned()).toBe(FP_A);
    expect((await route(SERVICE)).rows?.[0].r).toEqual({ v: 1, route: 'edge' });
    expect((await switchTo(admin, 'edge', 'netlify')).error?.message).toBe('zto-palm-route:changed');
    expect((await c.query('select count(*)::int as n from private.zto_palm_route')).rows[0].n).toBe(1);
});

it('pin ពេលផ្លូវ = edge ៖ fingerprint ស្មើ pin ទើបប្រើបាន · ត្រឡប់ netlify ទាល់តែ Netlify ស្មើ pin (A710) · Singapore ប្រើបានតែ ៥ នាទីក្រោយត្រឡប់ · ប្តូរទៅ edge ម្តងទៀតចាក់ pin ថ្មី', async () => {
    expect((await route(SERVICE)).rows?.[0].r.route).toBe('edge');
    for (const side of ['netlify', 'edge']) {
        expect((await set(SERVICE, SECRET, SIGN_KEY, side, 'any', null, {}, side, FP_A)).rows?.[0].r.modified).toBe(true);
        expect((await get(SERVICE, SECRET, SIGN_KEY, side, FP_A)).rows?.[0].r.value).toBe(side);
        expect((await get(SERVICE, SECRET, SIGN_KEY, side, FP_B)).error?.message).toBe('zto-palm-store:config-differs');
        expect((await set(SERVICE, SECRET, SIGN_KEY, 'x', 'any', null, {}, side, FP_B)).error?.message).toBe('zto-palm-store:config-differs');
    }
    await probe(SERVICE, SECRET, 'netlify', FP_B);
    expect((await get(SERVICE, SECRET, SIGN_KEY, 'netlify', FP_B)).error?.message, 'probe ថ្មីមិនប្តូរ pin').toBe('zto-palm-store:config-differs');
    expect((await switchTo(admin, 'netlify', 'edge')).error?.message, 'Netlify ខុស pin ➜ App លើ Singapore និង Netlify នឹងបិទកំណត់ត្រាដោយ secret ខុសគ្នា').toBe('zto-palm-route:secrets-differ');
    expect((await route(SERVICE)).rows?.[0].r).toEqual({ v: 1, route: 'edge' });
    await probe(SERVICE, SECRET, 'netlify', FP_A);
    expect((await switchTo(admin, 'netlify', 'edge')).rows?.[0].r).toMatchObject({ route: 'netlify', pinned: true });
    expect(await pinned()).toBe(FP_A);
    expect((await get(SERVICE, SECRET, SIGN_KEY, 'netlify', FP_B)).rows?.[0].r.found).toBe(true);
    expect((await get(SERVICE, SECRET, SIGN_KEY, 'edge', FP_A)).rows?.[0].r.found, 'Sign ដែលកំពុងរត់នៅ Singapore បញ្ចប់បាន').toBe(true);
    expect((await get(SERVICE, SECRET, SIGN_KEY, 'edge', FP_B)).error?.message).toBe('zto-palm-store:config-differs');
    await c.query("update private.zto_palm_route set changed_at = now() - interval '299 seconds'");
    expect((await get(SERVICE, SECRET, SIGN_KEY, 'edge', FP_A)).rows?.[0].r.found, 'App ដែលនៅ Singapore ក្នុង ៥ នាទី').toBe(true);
    await c.query("update private.zto_palm_route set changed_at = now() - interval '301 seconds'");
    expect((await get(SERVICE, SECRET, SIGN_KEY, 'edge', FP_A)).error?.message, 'ក្រោយ ៥ នាទី Singapore លែងប្រើឃ្លាំងពេលផ្លូវ = netlify').toBe('zto-palm-store:config-differs');
    expect((await set(SERVICE, SECRET, SIGN_KEY, 'late', 'any', null, {}, 'edge', FP_A)).error?.message).toBe('zto-palm-store:config-differs');
    await probe(SERVICE, SECRET, 'netlify', FP_B);
    expect((await switchTo(admin, 'edge', 'netlify')).error?.message).toBe('zto-palm-route:secrets-differ');
    await probe(SERVICE, SECRET, 'edge', FP_B);
    expect((await switchTo(admin, 'edge', 'netlify')).rows?.[0].r.route).toBe('edge');
    expect(await pinned()).toBe(FP_B);
    expect((await get(SERVICE, SECRET, SIGN_KEY, 'edge', FP_A)).error?.message).toBe('zto-palm-store:config-differs');
    expect((await get(SERVICE, SECRET, SIGN_KEY, 'edge', FP_B)).rows?.[0].r.found).toBe(true);
    expect((await switchTo(admin, 'netlify', 'edge')).rows?.[0].r.route).toBe('netlify');
});

it('ត្រឡប់ទៅ Netlify ៖ ទាល់តែ Netlify ភ្ជាប់ឃ្លាំង (probe Netlify ថ្មីក្នុង ២ នាទី និងក្រោយសោឃ្លាំង) ➜ Netlify គ្មានសោមិនបើក Netlify Blobs ចាស់ · មិនត្រូវការ Singapore ឬ copied (A709)', async () => {
    await probe(SERVICE, SECRET, 'netlify', FP_B);
    await probe(SERVICE, SECRET, 'edge', FP_B);
    expect((await switchTo(admin, 'edge', 'netlify')).rows?.[0].r.route).toBe('edge');
    await c.query("update private.zto_palm_probe set seen_at = now() - interval '121 seconds' where side = 'netlify'");
    expect((await switchTo(admin, 'netlify', 'edge')).error?.message).toBe('zto-palm-route:netlify-not-ready');
    expect((await route(SERVICE)).rows?.[0].r).toEqual({ v: 1, route: 'edge' });
    await probe(SERVICE, SECRET, 'netlify', FP_B);
    await c.query("update private.zto_palm_store_secret set changed_at = now() + interval '1 second'");
    expect((await switchTo(admin, 'netlify', 'edge')).error?.message, 'probe មុនប្តូរសោឃ្លាំងមិនរាប់').toBe('zto-palm-route:netlify-not-ready');
    await c.query('delete from private.zto_palm_store_secret');
    expect((await switchTo(admin, 'netlify', 'edge')).error?.message).toBe('zto-palm-route:store-missing');
    expect((await route(SERVICE)).rows?.[0].r).toEqual({ v: 1, route: 'edge' });
    await setSecret(SECRET);
    await probe(SERVICE, SECRET, 'netlify', FP_A, false);
    await c.query("update private.zto_palm_probe set seen_at = now() + interval '1 second' where side = 'netlify'");
    expect((await switchTo(admin, 'netlify', 'edge')).error?.message, 'Netlify ខុស pin (A710)').toBe('zto-palm-route:secrets-differ');
    await probe(SERVICE, SECRET, 'netlify', FP_B, false);
    await c.query("update private.zto_palm_probe set seen_at = now() + interval '1 second' where side = 'netlify'");
    await c.query("update private.zto_palm_probe set seen_at = now() - interval '1 hour' where side = 'edge'");
    expect((await switchTo(admin, 'netlify', 'edge')).rows?.[0].r).toMatchObject({ route: 'netlify', pinned: true, netlifyCurrent: true, edgeCurrent: false, netlifyCopied: false });
    expect(await pinned()).toBe(FP_B);
});

it('race probe Netlify (fingerprint ថ្មី មិនទាន់ commit) ព្រមនឹង Admin ប្តូរទៅ edge ៖ Admin រង់ចាំ probe ហើយឃើញ fingerprint ថ្មី ➜ secrets-differ មិន pin fingerprint ចាស់', async () => {
    await resetStore();
    await probe(SERVICE, SECRET, 'netlify', FP_A);
    await probe(SERVICE, SECRET, 'edge', FP_A);
    await c2.query('begin');
    await c2.query('set local role service_role');
    await c2.query('select public.zto_palm_probe_v1($1, $2, $3, $4)', [SECRET, 'netlify', FP_B, true]);
    const pendingAdmin = adminTxn(c, 'edge', 'netlify');
    await new Promise((resolve) => setTimeout(resolve, 80));
    await c2.query('commit');
    const out = await pendingAdmin;
    if (!out.error) await c.query('commit');
    expect(out.error).toBe('zto-palm-route:secrets-differ');
    expect((await route(SERVICE)).rows?.[0].r.route).toBe('netlify');
    expect(await pinned()).not.toBe(FP_A);
});

it('race Admin ពីរនាក់ចុចប្តូរព្រមគ្នា (p_expected ដដែល) ៖ មួយជោគជ័យ មួយទទួល zto-palm-route:changed', async () => {
    await resetStore();
    await probe(SERVICE, SECRET, 'netlify', FP_A);
    await probe(SERVICE, SECRET, 'edge', FP_A);
    for (const [to, from] of [['edge', 'netlify'], ['netlify', 'edge']]) {
        const a = await adminTxn(c, to, from);
        expect(a.r?.route).toBe(to);
        const pendingB = adminTxn(c2, to, from);
        await new Promise((resolve) => setTimeout(resolve, 50));
        await c.query('commit');
        const b = await pendingB;
        if (!b.error) await c2.query('commit');
        expect(b.error).toBe('zto-palm-route:changed');
        expect((await route(SERVICE)).rows?.[0].r.route).toBe(to);
    }
});

it('differential ៖ adapter ពិត (Netlify តាម Function · Singapore តាម PostgREST) លើ SQL ពិត ស្មើ PostgREST ក្លែង រាល់ជំហាន', async () => {
    await resetStore();
    const fake = createFakePalmStore(SECRET);
    const real = storeOver(direct);
    await pinBoth(NETLIFY_ENV, EDGE_ENV, real);
    await pinBoth(NETLIFY_ENV, EDGE_ENV, fake.fetch);
    expect((await switchTo(admin, 'edge', 'netlify')).rows?.[0].r.route).toBe('edge');
    fake.setRoute('edge');
    const key = 'palm-sign-v1/' + 'e7'.repeat(32);
    const sites = 'palm-sites/diff-shop';
    const script = (n: any, e: any, etags: string[]) => [
        () => n.getWithMetadata(key, { type: 'text', consistency: 'strong' }),
        () => e.set(key, 'a', { onlyIfMatch: 'nope' }),
        () => n.set(key, 'a', { onlyIfNew: true, metadata: { at: 1 } }),
        () => e.set(key, 'b', { onlyIfNew: true }),
        () => e.getWithMetadata(key, { type: 'text' }),
        () => e.set(key, 'c', { onlyIfMatch: etags[0], metadata: { at: 2 } }),
        () => n.set(key, 'd', { onlyIfMatch: etags[0] }),
        () => n.get(key),
        () => n.set(sites, '{"v":1}', {}),
        () => e.set(sites, '{"v":2}', {}),
        () => n.get(sites),
        () => e.set(key, 'x'.repeat(65537), {}),
        () => n.set(key, 'x', { metadata: { pad: 'y'.repeat(2100) } }),
        () => n.set(key, 'x', { metadata: { pad: 'y'.repeat(2018) } }),
        () => n.set(sites, 'x', { metadata: { a: 1, bb: [1, 2], pad: 'y'.repeat(2018) } }),
        async () => [...await n.existing([key, sites, 'palm-session/none/X1'])].sort(),
        async () => [...await e.existing([])],
        () => n.existing(Array.from({ length: 201 }, (_, i) => 'palm-sites/k' + i)),
        () => n.probe(true),
        () => e.probe(true)
    ];
    const run = async (fetchImpl: any) => {
        const n = ps.createPalmStore(ps.palmStoreConfig(NETLIFY_ENV, 'netlify'), { fetch: fetchImpl });
        const e = ps.createPalmStore(ps.palmStoreConfig(EDGE_ENV, 'edge'), { fetch: fetchImpl });
        const etags: string[] = [];
        const results: any[] = [];
        for (const step of script(n, e, etags)) {
            try {
                const out = await step();
                if (out && typeof out.etag === 'string') {
                    if (!etags.includes(out.etag)) etags.push(out.etag);
                    results.push({ ...out, etag: 'E' + etags.indexOf(out.etag) });
                } else results.push(out);
            } catch (error: any) {
                results.push({ error: error.code });
            }
        }
        return results;
    };
    const fromReal = await run(real);
    const fromMock = await run(fake.fetch);
    expect(fromReal).toEqual(fromMock);
    expect(fromReal.slice(0, 11)).toEqual([
        null, { modified: false }, { modified: true, etag: 'E0' }, { modified: false },
        { data: 'a', etag: 'E0', metadata: { at: 1 } }, { modified: true, etag: 'E1' }, { modified: false }, 'c',
        { modified: true, etag: 'E2' }, { modified: true, etag: 'E3' }, '{"v":2}'
    ]);
    const wrongSecret = { ZTO_PALM_STORE_SECRET: SECRET + 'X' };
    for (const [env, side] of [[{ ...NETLIFY_ENV, ...wrongSecret }, 'netlify'], [{ ...EDGE_ENV, ...wrongSecret }, 'edge']] as const) {
        await expect(ps.createPalmStore(ps.palmStoreConfig(env, side), { fetch: real }).get(key)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_REFUSED' });
        await expect(ps.createPalmStore(ps.palmStoreConfig(env, side), { fetch: fake.fetch }).get(key)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_REFUSED' });
    }
    for (const [env, side] of [[{ ...EDGE_ENV, ZTO_LIST_PAGE_SIZE: '77' }, 'edge'], [{ ...NETLIFY_ENV, ZTO_LIST_PAGE_SIZE: '77' }, 'netlify']] as const) {
        await expect(ps.createPalmStore(ps.palmStoreConfig(env, side), { fetch: real }).get(key)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_CONFIG' });
        await expect(ps.createPalmStore(ps.palmStoreConfig(env, side), { fetch: fake.fetch }).get(key)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_CONFIG' });
    }
    const wrongKey = ps.createPalmStore(ps.palmStoreConfig({ ...EDGE_ENV, ZOE_SECRET_KEY: 'another-secret-key-0123456789' }, 'edge'), { fetch: real });
    await expect(wrongKey.get(key)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_REFUSED' });
    await switchTo(admin, 'netlify', 'edge');
});

async function openPool(size: number) {
    while (pool.length < size) pool.push(await PG.connect('postgres', dbName));
    const free = [...pool];
    const waiting: ((conn: any) => void)[] = [];
    const take = () => new Promise<any>((resolve) => { const conn = free.pop(); if (conn) resolve(conn); else waiting.push(resolve); });
    const give = (conn: any) => { const next = waiting.shift(); if (next) next(conn); else free.push(conn); };
    return async <T>(work: (conn: any) => Promise<T>) => { const conn = await take(); try { return await work(conn); } finally { give(conn); } };
}

it('race ក្នុង SQL ពិត ៖ connection 12 សរសេរ new/match ព្រមគ្នាលើ key ដដែល ➜ ឈ្នះតែម្នាក់ រាល់ជុំ', async () => {
    await resetStore();
    const run = await openPool(12);
    const write = (conn: any, key: string, value: string, mode: string, etag: string | null) =>
        callSql(conn, SERVICE, 'zto_palm_blob_set_v1', { p_secret: SECRET, p_key: key, p_value: value, p_metadata: { at: 1 }, p_mode: mode, p_etag: etag, p_side: 'netlify', p_fingerprint: FP_A });
    for (let round = 0; round < 5; round++) {
        const key = 'palm-sign-v1/' + (round + 10).toString(16).padStart(2, '0').repeat(32);
        const created = await Promise.all(Array.from({ length: 12 }, (_, i) => run((conn) => write(conn, key, 'new-' + i, 'new', null))));
        expect(created.every((r: any) => !r.error)).toBe(true);
        const winners: any[] = created.filter((r: any) => r.rows[0].r.modified === true);
        expect(winners).toHaveLength(1);
        const etag = winners[0].rows[0].r.etag;
        const matched = await Promise.all(Array.from({ length: 12 }, (_, i) => run((conn) => write(conn, key, 'match-' + i, 'match', etag))));
        const next: any[] = matched.filter((r: any) => r.rows[0].r.modified === true);
        expect(next).toHaveLength(1);
        const stored = (await get(SERVICE, SECRET, key)).rows[0].r;
        expect(stored.etag).toBe(next[0].rows[0].r.etag);
        expect(stored.value).toBe('match-' + matched.indexOf(next[0]));
    }
}, 60000);

it('race ឆ្លងផ្លូវលើ SQL ពិត (ផ្លូវ = edge · pin) ៖ Sign ចុចបីដងលើ Netlify និង Singapore ព្រមគ្នា ➜ 05 តែម្តង · Login ច្រើនឧបករណ៍ ➜ បញ្ជីសាខាមិនបាត់', async () => {
    await resetStore();
    const run = await openPool(12);
    await W.loadBundle();
    W.setupWorld(storeOver(run), { ZTO_PALM_STORE_SECRET: SECRET, SUPABASE_URL: STORE_URL, ZOE_SECRET_KEY: SERVICE_KEY });
    try {
        expect(await W.probeBoth()).toMatchObject({ netlify: { probed: true }, edge: { probed: true } });
        expect((await switchTo(admin, 'edge', 'netlify')).rows?.[0].r).toMatchObject({ route: 'edge', pinned: true });
        const session = (await W.login('netlify')).sessionToken;
        for (let round = 0; round < 3; round++) {
            Object.assign(W.zto, { signed: false, dispatched: false });
            const input = await W.dispatch(round % 2 ? 'netlify' : 'edge', session);
            const { body } = await W.reserve('edge', session, input);
            const before = W.scans();
            const outs = await Promise.all([W.send('netlify', 'palm=sign', body, session), W.send('edge', 'palm=sign', body, session), W.send('edge', 'palm=sign', body, session)]);
            expect(W.scans() - before).toBe(1);
            expect(outs.some((o) => o.body.success === true)).toBe(true);
            const status = await W.send('netlify', 'palm=sign', { ...body, stage: 'receipt-status', photo: undefined, signMan: undefined }, session);
            expect(status.body).toMatchObject({ success: true, ztoClosed: true });
            expect(W.scans() - before).toBe(1);
            await c.query("delete from private.zto_palm_blobs where key like 'palm-sign-v1/%'");
        }
        const users = ['first-p', 'second-p', 'first-q', 'second-q', 'first-r', 'second-r', 'first-s', 'second-s'];
        const outs = await Promise.all(users.map((user, i) => W.send(i % 2 ? 'edge' : 'netlify', 'palm=login', { username: user, password: 'test', deviceSn: 'zoew-cross-route' })));
        expect(outs.every((o) => o.status === 200 && o.body.shared === true)).toBe(true);
        const sites = (await c.query("select value from private.zto_palm_blobs where key = 'palm-sites/default'")).rows;
        expect(sites).toHaveLength(1);
        expect(JSON.parse(sites[0].value).sites.sort()).toEqual(['KH001', 'KH002']);
        for (const o of outs) for (const r of ['netlify', 'edge'] as const)
            expect((await W.send(r, 'palm=status', undefined, o.body.sessionToken)).body).toMatchObject({ success: true });
    } finally {
        W.teardownWorld();
        await switchTo(admin, 'netlify', 'edge');
    }
}, 120000);

it('probe ពិតពី Netlify និង Singapore លើ SQL ពិត ៖ secret ZTO ដូចគ្នាទើបប្តូរបាន · ខុសមួយ (រួមទាំងដកឃ្លា) ➜ secrets-differ · ZOE_SECRET_KEY ឬសោឃ្លាំងខុស ➜ probe បរាជ័យ', async () => {
    await resetStore();
    const real = storeOver(direct);
    const base: Record<string, string> = { ...EDGE_ENV, ZTO_PALM_SESSION_SECRET: 's'.repeat(40), ZTO_PALM_SIGN_KEY: 'k'.repeat(40), ZTO_PALM_PASSWORD_KEY: 'zoew-test-aes-16',
        ZTO_PROXY_KEYS: 'shop=' + 'x'.repeat(32), ZTO_DETAIL_IDENTITY: 'require', FIREBASE_PROJECT_IDS: 'zoe-a', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_' + 'p'.repeat(24) };
    const toEdge = () => switchTo(admin, 'edge', 'netlify');
    for (const name of ['ZTO_PALM_SESSION_SECRET', 'ZTO_PALM_SIGN_KEY', 'ZTO_PALM_PASSWORD_KEY', 'ZTO_PROXY_KEYS', 'ZTO_DETAIL_IDENTITY', 'FIREBASE_PROJECT_IDS']) {
        const [n, e] = await pinBoth(base, { ...base, [name]: base[name] + 'z' }, real);
        expect([n.probed, e.probed]).toEqual([true, true]);
        expect((await toEdge()).error?.message, name).toBe('zto-palm-route:secrets-differ');
    }
    const [n0, e0] = await pinBoth(base, { ...base, ZTO_PALM_STORE_SECRET: SECRET + 'q' }, real);
    expect(n0.probed).toBe(true);
    expect(e0).toEqual({ v: 1, side: 'edge', probed: false, copied: false, reason: 'refused' });
    const [, ek] = await pinBoth(base, { ...base, ZOE_SECRET_KEY: 'another-secret-key-0123456789' }, real);
    expect(ek).toEqual({ v: 1, side: 'edge', probed: false, copied: false, reason: 'refused' });
    const [, eu] = await pinBoth(base, { ...base, ZOE_SECRET_KEY: '' }, real);
    expect(eu).toEqual({ v: 1, side: 'edge', probed: false, copied: false, reason: 'unconfigured' });
    const [nw, ew] = await pinBoth(base, { ...base, ZTO_PALM_SIGN_KEY: base.ZTO_PALM_SIGN_KEY + ' ' }, real);
    expect([nw.probed, ew.probed]).toEqual([true, true]);
    expect((await toEdge()).error?.message).toBe('zto-palm-route:secrets-differ');
    const [n1, e1] = await pinBoth(base, { ...base, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_' + 'q'.repeat(24) }, real);
    expect([n1, e1]).toEqual([{ v: 1, side: 'netlify', probed: true, copied: true, reason: '' }, { v: 1, side: 'edge', probed: true, copied: true, reason: '' }]);
    expect((await toEdge()).rows?.[0].r).toMatchObject({ route: 'edge', pinned: true, probesMatch: true });
    const fps = (await c.query('select side, fingerprint from private.zto_palm_probe order by side')).rows;
    expect(fps.map((r: any) => r.side)).toEqual(['edge', 'netlify']);
    expect(fps[0].fingerprint).toBe(fps[1].fingerprint);
    expect(await pinned()).toBe(fps[1].fingerprint);
    expect(JSON.stringify(fps)).not.toContain('k'.repeat(40));
    await switchTo(admin, 'netlify', 'edge');
});
