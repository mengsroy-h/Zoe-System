import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { canonicalBarcodeRegistryKey } from '../../../../ZoeW/src/domain/barcode-key';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';

// ⛔ ច្បាប់ CLAUDE «Supabase rules in Postgres» (A157) ៖ ⛔ គ្មាន jsonb_agg / jsonb_object_agg លើតម្លៃឯកសារ zoe_docs ទេ —
//    PostgreSQL 17 ចំណាយការ៉េតាមទំហំតម្លៃនីមួយៗ (វាស់ ៖ ឯកសារ ៨០០០ key ➜ ~៣០០ms ធៀបនឹង string_agg ~៣០ms) ➜ ហាងធំជាប់ statement_timeout 8s។
//    RPC ក្រុម zoe_batch_commit_v1 (zoe_scan_commit_v3 · zoe_pickup_cleanup_v1) និង zoe_find_barcode_holders
//    ឆ្លើយ docs ដែលបានសរសេរ (ឯកសារ collected/pickup ប្រចាំថ្ងៃរាប់ពាន់ key) ➜ ត្រូវសាងពី text (string_agg) ដូច zoe_pull។
// ១. រចនាសម្ព័ន្ធ ៖ definition ចុងក្រោយ (live) នៃគ្រប់ function ក្នុង migrations គ្មាន aggregate jsonb លើ `.value` អានពី public.zoe_docs ·
//    អ្នកចាប់ត្រូវចាប់ definition ចាស់ (ពិសោធបញ្ច្រាស) ហើយមិនចាប់ zoe_pull (string_agg)។
// ២. ឥរិយាបថលើ PostgreSQL 17 ពិត ៖ docs ក្នុងចម្លើយស្មើជួរ zoe_docs ពិត (seq > startSeq) ទាំងលំដាប់ និងតម្លៃ ·
//    ការហៅលើឯកសារធំ ៨ ដងមិនចំណាយលើស ~លីនេអ៊ែរ (ការ៉េ ➜ ~៦៤ ដង)។
const ROOT = path.resolve(__dirname, '../../../..');
const MIGRATIONS = ROOT + '/supabase/migrations';
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const H = 'zoew_scan_history_cod_dod', C = 'zoew_daily_collected_cod_dod', P = 'zoew_daily_pickup_cod_dod';
const evidence: any[] = [];
vi.setConfig({ testTimeout: 180000 });
let c: any, serial = 0;

const migrationFiles = () => fs.readdirSync(MIGRATIONS).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort();

function functionDefinitions(sql: string, file: string) {
    const out: { name: string, file: string, body: string }[] = [];
    const re = /create\s+(?:or\s+replace\s+)?function\s+([a-z_]+\.[a-z0-9_]+)\s*\(/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(sql))) {
        const open = sql.indexOf('$$', m.index);
        const close = open < 0 ? -1 : sql.indexOf('$$', open + 2);
        if (open < 0 || close < 0) continue;
        out.push({ name: m[1].toLowerCase(), file, body: sql.slice(open + 2, close) });
        re.lastIndex = close + 2;
    }
    return out;
}

function documentValueAggregates(body: string) {
    const found: string[] = [];
    for (const statement of body.split(';')) {
        if (!/from\s+public\.zoe_docs\b/i.test(statement)) continue;
        const re = /\bjsonb(?:_object)?_agg\s*\(/gi;
        let m: RegExpExecArray | null;
        while ((m = re.exec(statement))) {
            let depth = 1, i = m.index + m[0].length;
            for (; i < statement.length && depth; i++) {
                if (statement[i] === '(') depth++;
                else if (statement[i] === ')') depth--;
            }
            const argument = statement.slice(m.index + m[0].length, i - 1);
            if (/\b[a-z_]+\.value\b/i.test(argument)) found.push(argument.replace(/\s+/g, ' ').trim().slice(0, 120));
        }
    }
    return found;
}

function liveDefinitions() {
    const live = new Map<string, { name: string, file: string, body: string }>();
    for (const file of migrationFiles()) {
        const sql = fs.readFileSync(path.join(MIGRATIONS, file), 'utf8');
        for (const [, name] of sql.matchAll(/^drop function (?:if exists )?((?:public|private)\.\w+)\(/gm)) live.delete(name);
        for (const def of functionDefinitions(sql, file)) live.set(def.name, def);
    }
    return live;
}

it('រចនាសម្ព័ន្ធ ៖ definition live គ្មាន jsonb_agg/jsonb_object_agg លើតម្លៃ zoe_docs · អ្នកចាប់ចាប់ definition ចាស់ និងមិនចាប់ string_agg', () => {
    const live = liveDefinitions();
    expect(live.size).toBeGreaterThan(100);
    for (const name of ['private.zoe_batch_commit_v1', 'public.zoe_find_barcode_holders', 'public.zoe_pull']) {
        expect(live.has(name), name + ' មាន definition').toBe(true);
    }
    const offenders = [...live.values()].map((def) => ({ name: def.name, file: def.file, aggregates: documentValueAggregates(def.body) }))
        .filter((row) => row.aggregates.length);
    expect(offenders).toEqual([]);
    const dead = migrationFiles().flatMap((file) => functionDefinitions(fs.readFileSync(path.join(MIGRATIONS, file), 'utf8'), file))
        .filter((def) => def.file === '20261123080000_zoe_scan_commit.sql' && def.name === 'private.zoe_scan_commit_v1');
    expect(dead).toHaveLength(1);
    expect(documentValueAggregates(dead[0].body)).toHaveLength(1);
    expect(documentValueAggregates(live.get('public.zoe_pull')!.body)).toEqual([]);
    expect(documentValueAggregates("select string_agg(jsonb_build_object('v', d.value)::text, ',') from public.zoe_docs d")).toEqual([]);
    expect(documentValueAggregates("select jsonb_agg(d.key) from public.zoe_docs d")).toEqual([]);
    expect(documentValueAggregates("select jsonb_object_agg(d.key, d.value) from public.zoe_docs d")).toHaveLength(1);
});

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    c = (await PG.freshDb('no-default-grants')).c;
    for (const file of migrationFiles()) await c.query(fs.readFileSync(path.join(MIGRATIONS, file), 'utf8'));
    await c.query('alter table auth.sessions add column if not exists not_after timestamptz');
}, 120000);

afterAll(async () => {
    if (process.env.SB_BATCH_REPLY_EVIDENCE_FILE) fs.writeFileSync(process.env.SB_BATCH_REPLY_EVIDENCE_FILE, JSON.stringify({ postgres: PG.pgBin?.version, evidence,
        limits: ['Local actual PostgreSQL 17 with the repository migrations; JWT claims and Realtime are local shims.', 'Timing is a ratio on one machine, not hosted Supabase capacity.'] }, null, 2) + '\n');
    if (c) await c.end();
    PG.stop();
});

async function bigShop(keys: number) {
    const name = 'batch_reply_' + (++serial);
    const tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values($1,$2,now()+interval '1 day') returning id", [name, 'BR' + serial])).rows[0].id;
    const uid = await PG.makeAuthUser(c, name + '@users.zoew.invalid');
    await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, name]);
    const who = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
    const now = Date.now();
    const closedAt = now - 60000;
    const day = getZoneDateKey(closedAt, 0);
    const collected: Record<string, any> = {};
    const picked: Record<string, string> = {};
    for (let i = 0; i < keys; i++) {
        collected['K' + i] = { c: 1.25, d: 0.5 };
        picked['K' + i] = '012' + String(100000 + (i % 900000)).padStart(6, '0');
    }
    const seed = [{ k: 'set', p: [C, day], v: collected }, { k: 'set', p: [P, day], v: { packagesPickedUp: keys, pickedUpBarcodes: picked } }];
    const seeded = await PG.as(c, { role: 'service_role' }, 'select public.zoe_admin_write($1,$2,$3::jsonb) as r', [tenant, 'seed_reply_' + randomBytes(8).toString('hex'), JSON.stringify(seed)]);
    expect(seeded.error).toBeUndefined();
    const item = (phone: string) => {
        const code = 'BR' + serial + '_' + randomBytes(4).toString('hex').toUpperCase();
        const birth = now - 3 * 86400000;
        return { opId: 'scan_' + randomBytes(16).toString('hex'), scope: 'https://batch-reply.supabase.co#' + tenant, code, registryKey: canonicalBarcodeRegistryKey(code),
            birth, cod: 3, dod: 1, closed: true, closedAt, scanDate: getZoneDateKey(birth, 0), phone, locker: 'N/A', newTargetId: 'row_' + randomBytes(6).toString('hex'),
            payloadHash: createHash('sha256').update(JSON.stringify({ phone, locker: 'N/A', closedAt })).digest('hex'), pickupEpoch: 0 };
    };
    return { tenant, who, day, item };
}

async function timedCommit(shop: any, phone: string) {
    const t0 = process.hrtime.bigint();
    const res = await PG.as(c, shop.who, 'select public.zoe_scan_commit_v3($1,$2::jsonb) as r', [shop.tenant, JSON.stringify([shop.item(phone)])]);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    expect(res.error).toBeUndefined();
    return { ms, out: res.rows[0].r };
}

it('PostgreSQL ពិត ៖ docs ក្នុងចម្លើយ zoe_scan_commit_v3 ស្មើជួរ zoe_docs ពិត · ឯកសារ ៨ ដងធំ មិនចំណាយការ៉េ', async () => {
    const small = await bigShop(2500);
    const large = await bigShop(20000);
    await timedCommit(small, '012000001');
    await timedCommit(large, '012000001');
    const smallRun = await timedCommit(small, '012000002');
    const largeRun = await timedCommit(large, '012000002');
    for (const [shop, run] of [[small, smallRun], [large, largeRun]] as const) {
        expect(run.out.results[0]).toMatchObject({ status: 'applied', collectedSaved: true, pickupSaved: true });
        const rows = (await c.query('select root as r, key as k, value as v, seq as s from public.zoe_docs where tenant_id=$1 and seq>$2 order by seq, root, key',
            [shop.tenant, run.out.startSeq])).rows.map((row: any) => ({ ...row, s: Number(row.s) }));
        expect(run.out.docs).toEqual(rows);
        expect(run.out.docs.map((d: any) => d.r)).toEqual(expect.arrayContaining([H, C, P]));
        const collectedDoc = run.out.docs.find((d: any) => d.r === C && d.k === shop.day);
        expect(Object.keys(collectedDoc.v).length).toBeGreaterThan(shop === small ? 2500 : 20000);
    }
    const ratio = largeRun.ms / smallRun.ms;
    evidence.push({ smallMs: Math.round(smallRun.ms), largeMs: Math.round(largeRun.ms), ratio: Math.round(ratio * 10) / 10 });
    console.log('batch reply timing', JSON.stringify(evidence.at(-1)));
    expect(ratio).toBeLessThan(24);
});

it('PostgreSQL ពិត ៖ zoe_find_barcode_holders ឆ្លើយតែជួរ tenant ខ្លួន តាមលំដាប់ root · key', async () => {
    const shop = await bigShop(10);
    const run = await timedCommit(shop, '012000003');
    const code = run.out.results[0].code;
    const holders = await PG.as(c, shop.who, 'select public.zoe_find_barcode_holders($1) as r', [code]);
    expect(holders.error).toBeUndefined();
    const rows = (await c.query("select root as r, key as k, value as v, seq as s from public.zoe_docs where tenant_id=$1 and root in ($2,'zoew_recently_deleted_cod_dod') and value is not null and private.zoe_doc_barcode_codes(value) @> array[$3] order by root, key",
        [shop.tenant, H, code])).rows.map((row: any) => ({ ...row, s: Number(row.s) }));
    expect(rows).toHaveLength(1);
    expect(holders.rows[0].r.docs).toEqual(rows);
    const other = await bigShop(10);
    const foreign = await PG.as(c, other.who, 'select public.zoe_find_barcode_holders($1) as r', [code]);
    expect(foreign.error).toBeUndefined();
    expect(foreign.rows[0].r.docs).toEqual([]);
});
