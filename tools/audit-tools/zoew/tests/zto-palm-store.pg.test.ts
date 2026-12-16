// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import * as W from './helpers/palm-cross-route';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const SECRET = 'palm_store_secret_for_tests_only_0123456789';
const ANON = { role: 'anon' };
const SERVICE = { role: 'service_role' };
const SESSION_KEY = 'palm-session/shop-a/855001';
const SIGN_KEY = 'palm-sign-v1/' + 'ab'.repeat(32);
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

const get = (who: any, secret: string, key: string) => PG.as(c, who, 'select public.zto_palm_blob_get_v1($1, $2) as r', [secret, key]);
const set = (who: any, secret: string, key: string, value: string, mode: string, etag: string | null = null, metadata: any = { at: 1 }) =>
    PG.as(c, who, 'select public.zto_palm_blob_set_v1($1, $2, $3, $4::jsonb, $5, $6) as r', [secret, key, value, JSON.stringify(metadata), mode, etag]);
const route = (who: any) => PG.as(c, who, 'select public.zto_palm_route_v1() as r');

it('ហាងគ្មានសោ store ៖ RPC បដិសេធ ទោះអ្នកហៅជា anon ឬ service_role', async () => {
    for (const who of [ANON, SERVICE]) {
        const out = await get(who, SECRET, SESSION_KEY);
        expect(out.error?.code).toBe('42501');
        expect(out.error?.message).toBe('forbidden');
    }
});

it('មានតែ postgres (SQL Editor) ទេដែលដាក់សោបាន ហើយសោខ្លី ឬមានតួអក្សរចម្លែកត្រូវបដិសេធ', async () => {
    for (const who of [ANON, SERVICE, member, admin]) {
        const out = await PG.as(c, who, 'select private.set_zto_palm_store_secret($1)', [SECRET]);
        expect(out.error?.code).toBe('42501');
    }
    await expect(c.query('select private.set_zto_palm_store_secret($1)', ['short'])).rejects.toMatchObject({ code: '22023' });
    await expect(c.query('select private.set_zto_palm_store_secret($1)', ['x'.repeat(31) + ' '])).rejects.toMatchObject({ code: '22023' });
    expect((await c.query('select private.set_zto_palm_store_secret($1) as r', [SECRET])).rows[0].r).toBe('ok');
    const stored = (await c.query('select secret_hash from private.zto_palm_store_secret')).rows;
    expect(stored).toHaveLength(1);
    expect(stored[0].secret_hash).not.toContain(SECRET);
});

it('សោខុស ឬខ្លី ៖ បដិសេធ ហើយ authenticated ហៅ RPC store មិនបានទាល់តែសោះ', async () => {
    expect((await get(ANON, SECRET + 'x', SESSION_KEY)).error?.message).toBe('forbidden');
    expect((await get(ANON, 'x'.repeat(31), SESSION_KEY)).error?.message).toBe('forbidden');
    expect((await get(ANON, '', SESSION_KEY)).error?.message).toBe('forbidden');
    expect((await set(ANON, SECRET.slice(0, -1), SESSION_KEY, 'v', 'any')).error?.message).toBe('forbidden');
    const saved = (await c.query('select secret_hash from private.zto_palm_store_secret')).rows[0].secret_hash;
    await c.query("update private.zto_palm_store_secret set secret_hash = encode(sha256(convert_to('zoe-zto-palm-store:short', 'UTF8')), 'hex')");
    expect((await get(ANON, 'short', SESSION_KEY)).error?.message).toBe('forbidden');
    await c.query('update private.zto_palm_store_secret set secret_hash = $1', [saved]);
    expect((await get(ANON, SECRET, SESSION_KEY)).rows?.[0].r).toEqual({ v: 1, found: false });
    for (const who of [member, admin]) {
        expect(PG.denied(await get(who, SECRET, SESSION_KEY))).toBe(true);
        expect(PG.denied(await set(who, SECRET, SESSION_KEY, 'v', 'any'))).toBe(true);
    }
});

it('តារាងផ្ទាល់ ៖ គ្មាន role របស់ API ណាអាន ឬសរសេរបាន', async () => {
    for (const who of [ANON, SERVICE, member, admin]) {
        for (const table of ['private.zto_palm_blobs', 'private.zto_palm_store_secret', 'private.zto_palm_route', 'private.zto_palm_probe']) {
            const out = await PG.as(c, who, 'select * from ' + table);
            expect(out.error?.code).toBe('42501');
        }
    }
});

it('CAS ៖ new · match · any ធ្វើដូច Netlify Blobs (onlyIfNew · onlyIfMatch · set)', async () => {
    expect((await get(ANON, SECRET, SESSION_KEY)).rows?.[0].r).toEqual({ v: 1, found: false });
    const first = (await set(ANON, SECRET, SESSION_KEY, 'sealed-1', 'new')).rows?.[0].r;
    expect(first.modified).toBe(true);
    expect(first.etag).toMatch(/^[0-9a-f-]{36}$/);
    expect((await set(ANON, SECRET, SESSION_KEY, 'sealed-x', 'new')).rows?.[0].r).toEqual({ v: 1, modified: false });
    const read = (await get(SERVICE, SECRET, SESSION_KEY)).rows?.[0].r;
    expect(read).toEqual({ v: 1, found: true, value: 'sealed-1', etag: first.etag, metadata: { at: 1 } });
    const second = (await set(ANON, SECRET, SESSION_KEY, 'sealed-2', 'match', first.etag, { at: 2 })).rows?.[0].r;
    expect(second.modified).toBe(true);
    expect(second.etag).not.toBe(first.etag);
    expect((await set(ANON, SECRET, SESSION_KEY, 'sealed-stale', 'match', first.etag)).rows?.[0].r).toEqual({ v: 1, modified: false });
    expect((await set(ANON, SECRET, 'palm-sites/shop-a', '{"v":1}', 'match', first.etag)).rows?.[0].r).toEqual({ v: 1, modified: false });
    const third = (await set(ANON, SECRET, SESSION_KEY, 'sealed-3', 'any', null, { at: 3 })).rows?.[0].r;
    expect(third.modified).toBe(true);
    const last = (await get(ANON, SECRET, SESSION_KEY)).rows?.[0].r;
    expect(last).toEqual({ v: 1, found: true, value: 'sealed-3', etag: third.etag, metadata: { at: 3 } });
});

it('ពាក្យបញ្ជាខុស ៖ mode មិនស្គាល់ · match គ្មាន etag · តម្លៃ null ត្រូវបដិសេធ', async () => {
    expect((await set(ANON, SECRET, SIGN_KEY, 'v', 'replace')).error?.code).toBe('22023');
    expect((await set(ANON, SECRET, SIGN_KEY, 'v', 'match', null)).error?.code).toBe('22023');
    expect((await set(ANON, SECRET, SIGN_KEY, 'v', 'match', '')).error?.code).toBe('22023');
    expect((await PG.as(c, ANON, 'select public.zto_palm_blob_set_v1($1, $2, null, $3::jsonb, $4, null) as r', [SECRET, SIGN_KEY, '{}', 'new'])).error?.code).toBe('22023');
});

it('Key ត្រូវតែជា Palm ៖ session · sites · sign-v1 ប៉ុណ្ណោះ ហើយ Cookie ឬ key ចម្លែកមិនចូល', async () => {
    for (const key of ['palm-sites/shop-a', SIGN_KEY, 'palm-session/default/ABC_1-2']) {
        expect((await set(ANON, SECRET, key, 'v', 'any')).rows?.[0].r.modified).toBe(true);
    }
    for (const key of ['cookie', 'cookie-life', 'palm-session/shop-a', 'palm-session/Shop-A/855001', 'palm-session/shop-a/855001/x',
        'palm-sign-v1/' + 'AB'.repeat(32), 'palm-sign-v1/' + 'ab'.repeat(31), 'palm-sites/', 'palm-other/x', '../palm-sites/x', '']) {
        expect((await set(ANON, SECRET, key, 'v', 'any')).error?.code).toBe('23514');
    }
});

it('ទំហំ ៖ តម្លៃលើស 64 KB ឬ metadata មិនមែន object ត្រូវបដិសេធ', async () => {
    expect((await set(ANON, SECRET, SIGN_KEY, 'x'.repeat(65536), 'any')).rows?.[0].r.modified).toBe(true);
    expect((await set(ANON, SECRET, SIGN_KEY, 'x'.repeat(65537), 'any')).error?.code).toBe('23514');
    expect((await set(ANON, SECRET, SIGN_KEY, 'v', 'any', null, [1])).error?.code).toBe('23514');
    expect((await set(ANON, SECRET, SIGN_KEY, 'v', 'any', null, { pad: 'x'.repeat(2100) })).error?.code).toBe('23514');
});

it('ការប្រណាំង ៖ ពីរ connection សរសេរ match ដោយ etag ដដែល មានតែម្នាក់ឈ្នះ ហើយ new ដដែលមានតែម្នាក់បង្កើត', async () => {
    const key = 'palm-sign-v1/' + 'cd'.repeat(32);
    const base = (await set(ANON, SECRET, key, 'start', 'new')).rows?.[0].r;
    for (let round = 0; round < 5; round++) {
        const etag = (await get(ANON, SECRET, key)).rows?.[0].r.etag;
        await c.query('begin');
        await c.query("set local role anon");
        const a = (await c.query('select public.zto_palm_blob_set_v1($1, $2, $3, $4::jsonb, $5, $6) as r', [SECRET, key, 'a' + round, '{}', 'match', etag])).rows[0].r;
        const pending = c2.query('select public.zto_palm_blob_set_v1($1, $2, $3, $4::jsonb, $5, $6) as r', [SECRET, key, 'b' + round, '{}', 'match', etag]);
        await new Promise((resolve) => setTimeout(resolve, 50));
        await c.query('commit');
        const b = (await pending).rows[0].r;
        expect([a.modified, b.modified].sort()).toEqual([false, true]);
        expect((await get(ANON, SECRET, key)).rows?.[0].r.value).toBe('a' + round);
    }
    expect(base.modified).toBe(true);
    const fresh = 'palm-sign-v1/' + 'ef'.repeat(32);
    await c.query('begin');
    const one = (await c.query('select public.zto_palm_blob_set_v1($1, $2, $3, $4::jsonb, $5, null) as r', [SECRET, fresh, 'one', '{}', 'new'])).rows[0].r;
    const pendingNew = c2.query('select public.zto_palm_blob_set_v1($1, $2, $3, $4::jsonb, $5, null) as r', [SECRET, fresh, 'two', '{}', 'new']);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await c.query('commit');
    const two = (await pendingNew).rows[0].r;
    expect(one.modified).toBe(true);
    expect(two.modified).toBe(false);
    expect((await get(ANON, SECRET, fresh)).rows?.[0].r.value).toBe('one');
});

it('កុងតាក់ ៖ ចាប់ផ្តើមជា netlify · App អានបានដោយ anon · មានតែ Platform Admin ប្តូរបាន', async () => {
    expect((await route(ANON)).rows?.[0].r).toEqual({ v: 1, route: 'netlify' });
    expect((await route(member)).rows?.[0].r).toEqual({ v: 1, route: 'netlify' });
    expect((await PG.as(c, member, 'select public.admin_set_zto_palm_route($1) as r', ['edge'])).error?.message).toBe('forbidden');
    expect((await PG.as(c, member, 'select public.admin_zto_palm_route() as r')).error?.message).toBe('forbidden');
    for (const who of [ANON, SERVICE]) {
        expect(PG.denied(await PG.as(c, who, 'select public.admin_set_zto_palm_route($1) as r', ['edge']))).toBe(true);
    }
    expect(PG.denied(await route(SERVICE))).toBe(true);
    expect((await PG.as(c, admin, 'select public.admin_set_zto_palm_route($1) as r', ['singapore'])).error?.code).toBe('22023');
    expect((await PG.as(c, admin, 'select public.admin_set_zto_palm_route($1) as r', [null])).error?.code).toBe('22023');
    const toEdge = () => PG.as(c, admin, 'select public.admin_set_zto_palm_route($1) as r', ['edge']);
    const probe = (who: any, secret: string, side: any, fp: any) => PG.as(c, who, 'select public.zto_palm_probe_v1($1, $2, $3) as r', [secret, side, fp]);
    const FP_A = 'a1'.repeat(32), FP_B = 'b2'.repeat(32);
    await c.query('delete from private.zto_palm_probe');
    expect((await toEdge()).error?.message).toBe('zto-palm-route:netlify-not-ready');
    for (const who of [member, admin]) expect(PG.denied(await probe(who, SECRET, 'netlify', FP_A))).toBe(true);
    expect((await probe(ANON, SECRET + 'x', 'netlify', FP_A)).error?.message).toBe('forbidden');
    for (const [side, fp] of [['ohio', FP_A], [null, FP_A], ['netlify', 'A1'.repeat(32)], ['netlify', 'a1'], ['edge', null]]) {
        expect((await probe(ANON, SECRET, side, fp)).error?.code).toBe('22023');
    }
    expect((await c.query('select count(*)::int as n from private.zto_palm_probe')).rows[0].n).toBe(0);
    expect((await probe(ANON, SECRET, 'netlify', FP_A)).rows?.[0].r).toEqual({ v: 1, ok: true });
    expect((await toEdge()).error?.message).toBe('zto-palm-route:edge-not-ready');
    expect((await probe(SERVICE, SECRET, 'edge', FP_B)).rows?.[0].r).toEqual({ v: 1, ok: true });
    expect((await toEdge()).error?.message).toBe('zto-palm-route:secrets-differ');
    const notReady = (await PG.as(c, admin, 'select public.admin_zto_palm_route() as r')).rows?.[0].r;
    expect(notReady).toMatchObject({ route: 'netlify', storeReady: true, netlifyCurrent: true, edgeCurrent: true, probesMatch: false });
    expect((await route(ANON)).rows?.[0].r).toEqual({ v: 1, route: 'netlify' });
    expect((await probe(ANON, SECRET, 'edge', FP_A)).rows?.[0].r).toEqual({ v: 1, ok: true });
    await c.query("update private.zto_palm_store_secret set changed_at = now() + interval '1 second'");
    expect((await toEdge()).error?.message).toBe('zto-palm-route:netlify-not-ready');
    await c.query("update private.zto_palm_probe set seen_at = now() + interval '2 seconds' where side = 'netlify'");
    expect((await toEdge()).error?.message).toBe('zto-palm-route:edge-not-ready');
    await c.query("update private.zto_palm_probe set seen_at = now() + interval '2 seconds'");
    await c.query('delete from private.zto_palm_store_secret');
    expect((await toEdge()).error?.message).toBe('zto-palm-route:store-missing');
    await c.query('select private.set_zto_palm_store_secret($1)', [SECRET]);
    await c.query("update private.zto_palm_probe set seen_at = now() + interval '2 seconds'");
    expect((await c.query('select count(*)::int as n from private.zto_palm_probe')).rows[0].n).toBe(2);
    expect((await route(ANON)).rows?.[0].r).toEqual({ v: 1, route: 'netlify' });
    const flipped = (await toEdge()).rows?.[0].r;
    expect(flipped).toMatchObject({ v: 1, route: 'edge', changedBy: 'palm-route-admin@admin.zoe.invalid', storeReady: true,
        netlifyCurrent: true, edgeCurrent: true, probesMatch: true });
    expect(flipped.netlifySeenAt).toBeGreaterThan(Date.now() - 60000);
    expect(flipped.edgeSeenAt).toBeGreaterThan(Date.now() - 60000);
    await probe(ANON, SECRET, 'netlify', FP_B);
    expect((await route(ANON)).rows?.[0].r).toEqual({ v: 1, route: 'edge' });
    expect((await PG.as(c, admin, 'select public.admin_zto_palm_route() as r')).rows?.[0].r).toMatchObject({ route: 'edge', probesMatch: false });
    expect((await PG.as(c, admin, 'select public.admin_set_zto_palm_route($1) as r', ['netlify'])).rows?.[0].r.route).toBe('netlify');
    expect((await toEdge()).error?.message).toBe('zto-palm-route:secrets-differ');
    await probe(ANON, SECRET, 'netlify', FP_A);
    expect((await toEdge()).rows?.[0].r.route).toBe('edge');
    expect(flipped.changedAt).toBeGreaterThan(Date.now() - 60000);
    expect((await route(ANON)).rows?.[0].r).toEqual({ v: 1, route: 'edge' });
    expect((await PG.as(c, admin, 'select public.admin_set_zto_palm_route($1) as r', ['netlify'])).rows?.[0].r.route).toBe('netlify');
    expect((await route(ANON)).rows?.[0].r).toEqual({ v: 1, route: 'netlify' });
    expect((await c.query('select count(*)::int as n from private.zto_palm_route')).rows[0].n).toBe(1);
});

const pgFetch = (who: any) => async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const name = String(input).replace('https://palmstore.supabase.co/rest/v1/rpc/', '');
    const b = JSON.parse(String(init.body));
    const out = name === 'zto_palm_blob_get_v1'
        ? await PG.as(c, who, 'select public.zto_palm_blob_get_v1($1, $2) as r', [b.p_secret, b.p_key])
        : name === 'zto_palm_probe_v1' ? await PG.as(c, who, 'select public.zto_palm_probe_v1($1, $2, $3) as r', [b.p_secret, b.p_side, b.p_fingerprint])
        : await PG.as(c, who, 'select public.zto_palm_blob_set_v1($1, $2, $3, $4::jsonb, $5, $6) as r', [b.p_secret, b.p_key, b.p_value, JSON.stringify(b.p_metadata), b.p_mode, b.p_etag]);
    if (out.error) return Response.json({ code: out.error.code }, { status: out.error.code === '42501' ? 403 : 400 });
    return Response.json(out.rows[0].r);
};

it('differential ៖ adapter Netlify/Edge ជាមួយ SQL ពិត ផ្តល់លទ្ធផលដូច PostgREST ក្លែងរាល់ជំហាន', async () => {
    const { createFakePalmStore } = await import('./helpers/palm-store-fake');
    const ps = require(ROOT + '/ZoeW/netlify/functions/_shared/zto-palm-store.cjs');
    const env = { ZTO_PALM_STORE_SECRET: SECRET, SUPABASE_URL: 'https://palmstore.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_' + 'p'.repeat(24) };
    const fake = createFakePalmStore(SECRET);
    const real = ps.createPalmStore(ps.palmStoreConfig(env), { fetch: pgFetch(ANON) });
    const mock = ps.createPalmStore(ps.palmStoreConfig(env), { fetch: fake.fetch });
    const key = 'palm-sign-v1/' + 'e7'.repeat(32);
    const sites = 'palm-sites/diff-shop';
    const script = (s: any, etags: string[]) => [
        () => s.getWithMetadata(key, { type: 'text', consistency: 'strong' }),
        () => s.set(key, 'a', { onlyIfMatch: 'nope' }),
        () => s.set(key, 'a', { onlyIfNew: true, metadata: { at: 1 } }),
        () => s.set(key, 'b', { onlyIfNew: true }),
        () => s.getWithMetadata(key, { type: 'text' }),
        () => s.set(key, 'c', { onlyIfMatch: etags[0], metadata: { at: 2 } }),
        () => s.set(key, 'd', { onlyIfMatch: etags[0] }),
        () => s.get(key),
        () => s.set(sites, '{"v":1}', {}),
        () => s.set(sites, '{"v":2}', {}),
        () => s.get(sites),
        () => s.set('palm-sites/Bad_Label', 'x', {}),
        () => s.set(key, 'x'.repeat(65537), {}),
        () => s.set(key, 'x', { metadata: { pad: 'y'.repeat(2100) } })
    ];
    const run = async (s: any) => {
        const etags: string[] = [];
        const results: any[] = [];
        const steps = script(s, etags);
        for (const step of steps) {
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
    const fromMock = await run(mock);
    expect(fromReal).toEqual(fromMock);
    expect(fromReal).toEqual([
        null, { modified: false }, { modified: true, etag: 'E0' }, { modified: false },
        { data: 'a', etag: 'E0', metadata: { at: 1 } }, { modified: true, etag: 'E1' }, { modified: false }, 'c',
        { modified: true, etag: 'E2' }, { modified: true, etag: 'E3' }, '{"v":2}',
        { error: 'ZTO_PALM_STORE_HTTP' }, { error: 'ZTO_PALM_STORE_HTTP' }, { error: 'ZTO_PALM_STORE_HTTP' }
    ]);
    const wrong = ps.createPalmStore(ps.palmStoreConfig({ ...env, ZTO_PALM_STORE_SECRET: SECRET + 'X' }), { fetch: pgFetch(ANON) });
    await expect(wrong.get(key)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_REFUSED' });
    const asMember = ps.createPalmStore(ps.palmStoreConfig(env), { fetch: pgFetch(member) });
    await expect(asMember.get(key)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_REFUSED' });
});

async function openPool(size: number) {
    while (pool.length < size) pool.push(await PG.connect('postgres', dbName));
    const free = [...pool];
    const waiting: ((conn: any) => void)[] = [];
    const take = () => new Promise<any>((resolve) => { const conn = free.pop(); if (conn) resolve(conn); else waiting.push(resolve); });
    const give = (conn: any) => { const next = waiting.shift(); if (next) next(conn); else free.push(conn); };
    return async <T>(work: (conn: any) => Promise<T>) => { const conn = await take(); try { return await work(conn); } finally { give(conn); } };
}

const pooledFetch = (run: Awaited<ReturnType<typeof openPool>>, who: any) => async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const name = String(input).replace('https://palmstore.supabase.co/rest/v1/rpc/', '');
    const b = JSON.parse(String(init.body));
    const out: any = await run((conn) => name === 'zto_palm_blob_get_v1'
        ? PG.as(conn, who, 'select public.zto_palm_blob_get_v1($1, $2) as r', [b.p_secret, b.p_key])
        : PG.as(conn, who, 'select public.zto_palm_blob_set_v1($1, $2, $3, $4::jsonb, $5, $6) as r', [b.p_secret, b.p_key, b.p_value, JSON.stringify(b.p_metadata), b.p_mode, b.p_etag]));
    if (out.error) return Response.json({ code: out.error.code }, { status: out.error.code === '42501' ? 403 : 400 });
    return Response.json(out.rows[0].r);
};

it('race ក្នុង SQL ពិត ៖ connection 12 សរសេរ new/match ព្រមគ្នាលើ key ដដែល ➜ ឈ្នះតែម្នាក់ រាល់ជុំ', async () => {
    await c.query('select private.set_zto_palm_store_secret($1)', [SECRET]);
    const run = await openPool(12);
    for (let round = 0; round < 5; round++) {
        const key = 'palm-sign-v1/' + (round + 10).toString(16).padStart(2, '0').repeat(32);
        const created = await Promise.all(Array.from({ length: 12 }, (_, i) => run((conn) =>
            PG.as(conn, ANON, 'select public.zto_palm_blob_set_v1($1, $2, $3, $4::jsonb, $5, $6) as r', [SECRET, key, 'new-' + i, '{"at":1}', 'new', null]))));
        expect(created.every((r: any) => !r.error)).toBe(true);
        const winners: any[] = created.filter((r: any) => r.rows[0].r.modified === true);
        expect(winners).toHaveLength(1);
        const etag = winners[0].rows[0].r.etag;
        const matched = await Promise.all(Array.from({ length: 12 }, (_, i) => run((conn) =>
            PG.as(conn, ANON, 'select public.zto_palm_blob_set_v1($1, $2, $3, $4::jsonb, $5, $6) as r', [SECRET, key, 'match-' + i, '{"at":2}', 'match', etag]))));
        const next: any[] = matched.filter((r: any) => r.rows[0].r.modified === true);
        expect(next).toHaveLength(1);
        const stored = (await PG.as(c, ANON, 'select public.zto_palm_blob_get_v1($1, $2) as r', [SECRET, key])).rows[0].r;
        expect(stored.etag).toBe(next[0].rows[0].r.etag);
        expect(stored.value).toBe('match-' + matched.indexOf(next[0]));
    }
}, 60000);

it('race ឆ្លងផ្លូវលើ SQL ពិត ៖ Sign ចុចពីរដងលើ Netlify និង Singapore ព្រមគ្នា ➜ 05 តែម្តង · Login ច្រើនឧបករណ៍ ➜ បញ្ជីសាខាមិនបាត់', async () => {
    await c.query('select private.set_zto_palm_store_secret($1)', [SECRET]);
    const run = await openPool(12);
    await W.loadBundle();
    W.setupWorld(pooledFetch(run, ANON), { ZTO_PALM_STORE_SECRET: SECRET });
    try {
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
        for (const o of outs) for (const route of ['netlify', 'edge'] as const)
            expect((await W.send(route, 'palm=status', undefined, o.body.sessionToken)).body).toMatchObject({ success: true });
    } finally { W.teardownWorld(); }
}, 120000);

it('សោការពារ ៖ probe ពិតពី Netlify និង Edge ➜ secret ដូចគ្នាទើបប្តូរទៅ Singapore បាន · ខុសមួយ ➜ បដិសេធ', async () => {
    const ps = require(ROOT + '/ZoeW/netlify/functions/_shared/zto-palm-store.cjs');
    await c.query('select private.set_zto_palm_store_secret($1)', [SECRET]);
    await PG.as(c, admin, 'select public.admin_set_zto_palm_route($1) as r', ['netlify']);
    await c.query('delete from private.zto_palm_probe');
    const base = { ZTO_PALM_STORE_SECRET: SECRET, SUPABASE_URL: 'https://palmstore.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_' + 'p'.repeat(24),
        ZTO_PALM_SESSION_SECRET: 's'.repeat(40), ZTO_PALM_SIGN_KEY: 'k'.repeat(40), ZTO_PALM_PASSWORD_KEY: 'zoew-test-aes-16', ZTO_PROXY_KEYS: 'shop=' + 'x'.repeat(32),
        ZTO_DETAIL_IDENTITY: 'require', FIREBASE_PROJECT_IDS: 'zoe-a' };
    const probeBoth = async (netlifyEnv: any, edgeEnv: any) => {
        ps.resetProbesForTests();
        const n = await ps.probePalmStore(ps.palmStoreConfig(netlifyEnv), (k: string) => netlifyEnv[k], 'netlify', { fetch: pgFetch(ANON) });
        const e = await ps.probePalmStore(ps.palmStoreConfig(edgeEnv), (k: string) => edgeEnv[k], 'edge', { fetch: pgFetch(ANON) });
        return [n, e];
    };
    const toEdge = () => PG.as(c, admin, 'select public.admin_set_zto_palm_route($1) as r', ['edge']);
    for (const name of ['ZTO_PALM_SESSION_SECRET', 'ZTO_PALM_SIGN_KEY', 'ZTO_PALM_PASSWORD_KEY', 'ZTO_PROXY_KEYS', 'ZTO_DETAIL_IDENTITY', 'FIREBASE_PROJECT_IDS']) {
        const [n, e] = await probeBoth(base, { ...base, [name]: base[name as keyof typeof base] + 'z' });
        expect([n.probed, e.probed]).toEqual([true, true]);
        expect((await toEdge()).error?.message, name).toBe('zto-palm-route:secrets-differ');
    }
    const [n0, e0] = await probeBoth(base, { ...base, ZTO_PALM_STORE_SECRET: SECRET + 'q' });
    expect(n0.probed).toBe(true);
    expect(e0).toEqual({ v: 1, side: 'edge', probed: false, reason: 'refused' });
    const [nw, ew] = await probeBoth(base, { ...base, ZTO_PALM_SIGN_KEY: base.ZTO_PALM_SIGN_KEY + ' ' });
    expect([nw.probed, ew.probed]).toEqual([true, true]);
    expect((await toEdge()).error?.message).toBe('zto-palm-route:secrets-differ');
    const sameUse = { ...base, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_' + 'q'.repeat(24) };
    const [n1, e1] = await probeBoth(base, sameUse);
    expect([n1, e1]).toEqual([{ v: 1, side: 'netlify', probed: true, reason: '' }, { v: 1, side: 'edge', probed: true, reason: '' }]);
    expect((await toEdge()).rows?.[0].r).toMatchObject({ route: 'edge', probesMatch: true });
    expect((await route(ANON)).rows?.[0].r).toEqual({ v: 1, route: 'edge' });
    const fps = (await c.query('select side, fingerprint from private.zto_palm_probe order by side')).rows;
    expect(fps.map((r: any) => r.side)).toEqual(['edge', 'netlify']);
    expect(fps[0].fingerprint).toBe(fps[1].fingerprint);
    expect(JSON.stringify(fps)).not.toContain('k'.repeat(40));
    await PG.as(c, admin, 'select public.admin_set_zto_palm_route($1) as r', ['netlify']);
    ps.resetProbesForTests();
});
