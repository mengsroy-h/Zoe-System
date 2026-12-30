import { afterAll, beforeAll, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { bundleApp, type Device, LAB_NOW, ROOTS, type ShopLab } from './helpers/shop-lab';
import { ROW, TASKS, fromScene, prepareScene } from './helpers/shop-scenes';
import { adjustStats } from './helpers/shop-lone-phone';

// ⛔ A1072 ៖ Server ទទួល `cas` ពីរកន្លែងក្នុងការសរសេរតែមួយ (ប្រវត្តិ + ធុងសំរាម · ថ្ងៃ + ខែ) ៖ ចូលទាំងពីរ ឬមិនចូលទាល់តែសោះ
const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
type Json = any;
let admin: Json, dbName = '', tenant = '', who: Json, phone: Json, serial = 0;

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    const fresh = await PG.freshDb('no-default-grants');
    admin = fresh.c; dbName = fresh.name;
    for (const file of fs.readdirSync(ROOT + '/supabase/migrations').filter(n => n.endsWith('.sql')).sort()) await admin.query(fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'));
    await admin.query('alter table auth.sessions add column if not exists not_after timestamptz');
    phone = await PG.connect('postgres', dbName);
    await shop('pairs');
}, 120000);
afterAll(async () => { await phone?.end().catch(() => {}); await admin?.end(); PG.stop(); });

async function shop(name: string) {
    tenant = (await admin.query("insert into public.tenants(name,branch_code,expires_at) values($1,$2,now()+interval '1 day') returning id", [name, String(1072 + serial).padStart(6, '0')])).rows[0].id;
    const uid = await PG.makeAuthUser(admin, name + '@users.zoew.invalid');
    await admin.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, name]);
    who = await PG.sessionClaims(admin, { role: 'authenticated', sub: uid });
    return uid as string;
}
const nextId = () => 'pair_' + String(++serial).padStart(16, '0');
const send = (ops: Json[], id = nextId()) => PG.as(phone, who, 'select public.zoe_write_v2($1,$2,$3::jsonb) as r', [tenant, id, JSON.stringify(ops)]).then((res: Json) => (res.error ? { error: res.error.message, code: res.error.code, detail: res.error.detail } : res.rows[0].r));
const cas = (p: string, x: Json, v: Json) => ({ k: 'cas', p: p.split('/'), x, v });
const held = async (p: string) => { const [root, key, ...rest] = p.split('/'); const row = (await admin.query('select value from public.zoe_docs where tenant_id=$1 and root=$2 and key=$3', [tenant, root, key])).rows[0]; return rest.reduce((value: Json, name) => value?.[name], row?.value) ?? null; };
const head = async () => Number((await admin.query('select seq from public.zoe_tenant_state where tenant_id=$1', [tenant])).rows[0]?.seq ?? 0);
const DAY = 'zoew_daily_revenue_cod_dod/2026-12-30', MONTHS = 'zoew_monthly_revenue_cod_dod';
const money = (codDollar: number) => ({ codDollar, dodDollar: 0, totalCount: 1, op: 'op_pair_test01', ops: { op_pair_test01: 1 } });

it('A1072 ៖ cas ពីរកន្លែងចូលព្រមគ្នា ក្រោម seq តែមួយ ហើយ replay ឆ្លើយដដែល', async () => {
    const id = nextId(), ops = [cas(DAY, null, money(5)), cas(MONTHS, null, { '2026-12': money(5) })], before = await head();
    const reply = await send(ops, id);
    expect(reply).toMatchObject({ ok: true, seq: before + 1, startSeq: before });
    expect(reply.docs.map((doc: Json) => doc.r + '/' + doc.k).sort()).toEqual([DAY, MONTHS + '/2026-12']);
    expect([(await held(DAY)).codDollar, (await held(MONTHS + '/2026-12')).codDollar]).toEqual([5, 5]);
    expect(await send(ops, id)).toMatchObject({ ok: true, replayed: true, seq: before + 1 });
    expect(await head()).toBe(before + 1);
    const marks = (await admin.query('select root, record_key from public.zoe_business_audit where tenant_id=$1 and operation_id=$2 order by root', [tenant, id])).rows;
    expect(marks.map((row: Json) => row.root)).toEqual(['zoew_daily_revenue_cod_dod', 'zoew_monthly_revenue_cod_dod']);
});

it.each([[0, 9, 5], [1, 5, 9]])('A1072 ៖ កន្លែងទី %i ចាស់ ➜ គ្មានកន្លែងណាប្រែ ហើយ Server ប្រាប់កន្លែង និងតម្លៃពិត', async (at, dayBase, monthBase) => {
    const day = await held(DAY), month = await held(MONTHS + '/2026-12'), before = await head();
    const reply = await send([cas(DAY, { ...day, codDollar: dayBase }, money(7)), cas(MONTHS, { '2026-12': { ...month, codDollar: monthBase } }, { '2026-12': money(7) })]);
    expect(reply).toMatchObject({ ok: false, conflict: true, at, value: at ? { '2026-12': month } : day });
    expect([await held(DAY), await held(MONTHS + '/2026-12'), await head()]).toEqual([day, month, before]);
});

it('A1072 ៖ ច្បាប់បដិសេធកន្លែងមួយ ➜ កន្លែងមួយទៀតក៏មិនចូល', async () => {
    const day = await held(DAY), months = { '2026-12': await held(MONTHS + '/2026-12') }, before = await head();
    for (const ops of [[cas(DAY, day, { ...day, codDollar: -1 }), cas(MONTHS, months, { '2026-12': money(8) })], [cas(DAY, day, money(8)), cas(MONTHS, months, { '2026-12': { ...money(8), codDollar: -1 } })]])
        expect(await send(ops)).toMatchObject({ error: 'permission_denied', code: '42501' });
    expect([await held(DAY), { '2026-12': await held(MONTHS + '/2026-12') }, await head()]).toEqual([day, months, before]);
});

it('A1072 ៖ មានតែ cas ពីរគត់ទេដែលទទួល ៖ បី · លាយ set · ជាន់គ្នា នៅតែបដិសេធ ហើយ cas តែមួយមិនមាន `at`', async () => {
    const day = await held(DAY), free = (n: number) => cas('zoew_daily_revenue_cod_dod/2026-12-0' + n, null, money(1));
    expect(await send([free(1), free(2), free(3)])).toMatchObject({ error: 'invalid_op', code: '22023' });
    expect(await send([free(1), { k: 'set', p: ['zoew_settings', 'exchange_rate'], v: 4100 }])).toMatchObject({ error: 'invalid_op', code: '22023' });
    expect(await send([cas(DAY, day, money(1)), cas(DAY + '/codDollar', 5, 6)])).toMatchObject({ error: 'invalid_op', detail: 'overlap' });
    const lone = await send([cas(DAY, null, money(1))]);
    expect(lone).toMatchObject({ ok: false, conflict: true });
    expect('at' in lone).toBe(false);
    expect(await held(DAY)).toEqual(day);
});

it('A1072 ៖ ទូរស័ព្ទពីរផ្ញើព្រមគ្នា ➜ មួយចូល មួយទទួលបដិសេធ គ្មានលុយបូកពីរដង', async () => {
    const day = await held(DAY), months = { '2026-12': await held(MONTHS + '/2026-12') };
    const second = await PG.connect('postgres', dbName);
    const add = (amount: number) => [cas(DAY, day, { ...day, codDollar: day.codDollar + amount }), cas(MONTHS, months, { '2026-12': { ...months['2026-12'], codDollar: months['2026-12'].codDollar + amount } })];
    const both = await Promise.all([phone, second].map((conn, i) => PG.as(conn, who, 'select public.zoe_write_v2($1,$2,$3::jsonb) as r', [tenant, nextId(), JSON.stringify(add(3 + i))]).then((res: Json) => res.rows[0].r)));
    await second.end();
    expect(both.map((reply) => reply.ok).sort()).toEqual([false, true]);
    const won = both[0].ok ? 3 : 4;
    expect([(await held(DAY)).codDollar, (await held(MONTHS + '/2026-12')).codDollar]).toEqual([day.codDollar + won, months['2026-12'].codDollar + won]);
});

/** ការសរសេរពិតរបស់ App (ពីហាងសាកល្បង) ចាក់ចូល Postgres ពិត ដោយនាឡិកា និងច្បាប់ដដែល។ */
const MOVES: Record<string, { scene: string; run: (app: Device['app']) => unknown }> = {
    'ដកកញ្ចប់មួយ': { scene: 'barcode មួយក្នុងចំណោមពីរ', run: (app) => app.removeSingleBarcode(ROW, 'C1') },
    'ដកកញ្ចប់ដែលយករួច': { scene: 'barcode ដែលយករួច', run: (app) => app.removeSingleBarcode(ROW, 'C1') },
    'លុបអតិថិជន': { scene: 'barcode ដែលយករួច', run: (app) => app.deleteSingleItem(ROW) },
    'ត្រឡប់មួយ': { scene: 'barcode មួយក្នុងចំណោមពីរ', run: (app) => app.claimAndCleanupItem(ROW, 'abandon', { codes: ['C1'] }) },
    'ត្រឡប់ទាំងអស់': { scene: 'barcode មួយក្នុងចំណោមពីរ', run: (app) => app.claimAndCleanupItem(ROW, 'abandon', { codes: ['C1', 'C2'] }) },
    'កែស្ថិតិដោយដៃ': { scene: 'barcode ដែលយករួច', run: adjustStats }
};
it.each(Object.keys(MOVES))('A1072 ៖ %s ៖ ការសរសេរពិតរបស់ App ឆ្លងច្បាប់ពិតលើ Postgres', async (title) => {
    const script = bundleApp(), move = MOVES[title], scene = await prepareScene('supabase', TASKS.remove, move.scene, script);
    const lab: ShopLab = fromScene(scene, script, 1), a = await lab.open('A');
    a.disk.set('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/LAB/exec' }));
    const pairs: { ops: Json[]; tree: Json; now: number; after: Json }[] = [], shopOf = lab.shop(), write = shopOf.write.bind(shopOf);
    shopOf.write = (caller: string, updates: Json) => {
        const tree = JSON.parse(JSON.stringify(shopOf.tree)), done = write(caller, updates);
        if (updates.length === 2) pairs.push({ ops: updates.map(([p, v]: [string[], Json]) => ({ k: 'cas', p, x: p.reduce((value: Json, key) => value?.[key], tree) ?? null, v })), tree, now: LAB_NOW + lab.now, after: JSON.parse(JSON.stringify(shopOf.tree)) });
        return done;
    };
    await lab.finish(a.start(title, move.run)); await lab.run(8000);
    const uid = a.app.firebaseState.auth.currentUser.uid;
    lab.close();
    expect(pairs.length, 'App ផ្ញើការផ្លាស់ក្នុងការសរសេរតែមួយ').toBeGreaterThan(0);
    for (const pair of pairs) {
        const mine = await shop('move' + ++serial);
        const named = (value: Json) => JSON.parse(JSON.stringify(value).split(uid).join(mine));
        await admin.query(`create or replace function private.zoe_now_ms() returns bigint language sql stable set search_path = '' as $$ select ${pair.now}::bigint $$`);
        await admin.query("select set_config('zoe.internal_write','on',false)");
        for (const [root, docs] of Object.entries(named(pair.tree) as Record<string, Json>)) for (const [key, value] of Object.entries(docs && typeof docs === 'object' ? docs : {}))
            await admin.query('insert into public.zoe_docs(tenant_id,root,key,value,seq) values($1,$2,$3,$4::jsonb,1)', [tenant, root, key, JSON.stringify(value)]);
        await admin.query('insert into public.zoe_tenant_state(tenant_id,seq) values($1,1) on conflict (tenant_id) do update set seq=1', [tenant]);
        await admin.query("select set_config('zoe.internal_write','',false)");
        const reply = await send(named(pair.ops));
        expect(reply, JSON.stringify(reply)).toMatchObject({ ok: true });
        for (const op of pair.ops) for (const key of op.p.length > 1 ? [op.p[1]] : Object.keys(op.v)) expect(await held(op.p[0] + '/' + key)).toEqual(named(pair.after)[op.p[0]]?.[key] ?? null);
    }
});
void ROOTS;
