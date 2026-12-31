import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { canonicalBarcodeRegistryKey } from '../../../../ZoeW/src/domain/barcode-key';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { Shop } from './helpers/shop-lab';

// ⛔ A1093 ៖ លុយ ប្រភព និងថ្ងៃរបស់កញ្ចប់ដែលលេចឡើងថ្មី (ប្តូរកូដ · លុបហើយបង្កើតឡើងវិញ · ជួរផ្សេង) ត្រូវស្មើកំណត់ត្រាស្កេនដើមលើ Server
const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const H = 'zoew_scan_history_cod_dod', T = 'zoew_recently_deleted_cod_dod', O = 'zoew_scan_operations', R = 'zoew_barcode_registry';
const D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod';
type Json = any;
const DENIED = { error: 'permission_denied', code: '42501' }, OK = { ok: true };
let c: Json, tenant = '', who: Json, other: Json, serial = 0, uid = '';
vi.setConfig({ testTimeout: 60000 });

async function member(name: string, branch: string) {
    const id = (await c.query("insert into public.tenants(name,branch_code,expires_at) values($1,$2,now()+interval '1 day') returning id", [name, branch])).rows[0].id;
    const uid = await PG.makeAuthUser(c, name + '@users.zoew.invalid');
    await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, id, name]);
    return { id, uid, claims: await PG.sessionClaims(c, { role: 'authenticated', sub: uid }) };
}

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    c = (await PG.freshDb('no-default-grants')).c;
    for (const file of fs.readdirSync(ROOT + '/supabase/migrations').filter(n => n.endsWith('.sql')).sort()) await c.query(fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'));
    await c.query('alter table auth.sessions add column if not exists not_after timestamptz');
    const mine = await member('evidence_a', 'EV1');
    tenant = mine.id; who = mine.claims; uid = mine.uid; other = (await member('evidence_b', 'EV2')).claims;
}, 60000);
afterAll(async () => { if (c) await c.end(); PG.stop(); });

const set = (at: string, v: Json) => ({ k: 'set', p: at.split('/'), v });
/** ហាងសាកល្បង (`helpers/shop-lab.ts`) ត្រូវសម្រេចដូច Server ពិតលើទិន្នន័យដដែល ➜ ថ្ងៃចៃដន្យវាស់សោពិត */
async function labSays(ops: Json[]) {
    const lab = new Shop('mirror', () => Date.now(), () => true);
    for (const row of (await c.query('select root, key, value from public.zoe_docs where tenant_id=$1 and value is not null', [tenant])).rows) lab.seed(row.root + '/' + row.key, row.value);
    lab.sheetScans = new Set((await c.query('select op_id from private.zoe_sheet_scans where tenant_id=$1', [tenant])).rows.map((row: Json) => row.op_id));
    try { lab.write(uid, ops.map((op) => [op.p, op.v])); return OK; } catch (error) { if (!String((error as Error).message).startsWith('permission_denied')) throw error; return DENIED; }
}
const send = async (ops: Json[], actor = who, mirrored = true) => {
    const expected = mirrored && actor === who ? await labSays(ops) : null;
    const r = await PG.as(c, actor, 'select public.zoe_write_v2($1,$2,$3::jsonb) as r', [tenant, 'evid_' + String(++serial).padStart(16, '0'), JSON.stringify(ops)]);
    const said = r.error ? { error: r.error.message, code: r.error.code } : { ok: r.rows[0].r.ok };
    if (expected) expect(expected, 'ហាងសាកល្បងសម្រេចខុសពី Server').toEqual(said);
    return said;
};
const admin = async (ops: Json[]) => {
    const r = await PG.as(c, { role: 'service_role' }, 'select public.zoe_admin_write($1,$2,$3::jsonb) as r', [tenant, 'evid_admin_' + String(++serial).padStart(12, '0'), JSON.stringify(ops)]);
    expect(r.error).toBeUndefined();
};
const doc = async (at: string) => { const [root, key] = at.split('/'); return (await c.query('select value from public.zoe_docs where tenant_id=$1 and root=$2 and key=$3', [tenant, root, key])).rows[0]?.value ?? null; };

async function scan(src: string | null, over: Json = {}) {
    const now = Date.now(), n = ++serial, phone = '0977' + String(n).padStart(6, '0'), code = 'EV' + randomBytes(5).toString('hex').toUpperCase();
    const item = { opId: 'scan_' + randomBytes(16).toString('hex'), scope: 'https://evidence.supabase.co#' + tenant, code, registryKey: canonicalBarcodeRegistryKey(code), birth: now, cod: 20, dod: 1, closed: false, closedAt: 0,
        scanDate: getZoneDateKey(now, 0), phone, locker: 'N/A', newTargetId: 'row_' + randomBytes(6).toString('hex'),
        payloadHash: createHash('sha256').update(JSON.stringify({ phone, locker: 'N/A', closedAt: 0 })).digest('hex'), ...(src ? { src } : {}), ...over };
    const r = await PG.as(c, who, 'select public.zoe_scan_commit_v3($1,$2::jsonb) as r', [tenant, JSON.stringify([item])]);
    expect(r.error).toBeUndefined();
    expect(r.rows[0].r.results[0].status).toBe('applied');
    const id = r.rows[0].r.results[0].targetId, at = H + '/' + id, row = await doc(at), barcode = (Object.values(row.barcodes) as Json[])[0];
    return { code, item, id, at, row, barcode, key: item.registryKey };
}
const priced = (row: Json, barcode: Json, over: Json = {}, rowOver: Json = {}) => {
    const next = { ...barcode, ...over };
    return { ...row, barcode: next.code, cod: next.cod, dod: next.dod, price: next.cod + next.dod, barcodes: { 0: next }, ...rowOver };
};
const trashed = (row: Json, over: Json = {}) => ({ ...row, deletedAt: Date.now(), trashReason: 'delete', trashMode: 'local', trashGeneration: 0, isFromDeletion: true, ...over });

describe('A1093 ៖ សោលុយផ្ទៀងកំណត់ត្រាស្កេនដើម', () => {
    it.each(['zto', null])('ប្រភព %s ៖ ប្តូរកូដទៅ ហើយប្តូរមកវិញជាមួយលុយផ្សេង ➜ បដិសេធ', async (src) => {
        const s = await scan(src);
        expect(await send([set(s.at, priced(s.row, s.barcode, { cod: 5 }))])).toEqual(DENIED);
        expect(await send([set(s.at, priced(s.row, s.barcode, { code: 'FAKE' + serial, cod: 5 }))])).toEqual(OK);
        expect(await send([set(s.at, priced(s.row, s.barcode, { cod: 5 }))])).toEqual(DENIED);
        const { scanIntent: _intent, ...bare } = s.barcode;
        expect(await send([set(s.at, priced(s.row, bare, { cod: 5 }))])).toEqual(DENIED);
        expect(await send([set(s.at, priced(s.row, bare, { code: s.code.toLowerCase(), cod: 5 }))])).toEqual(DENIED);
        expect(await send([set(s.at, s.row)])).toEqual(OK);
    });

    it('លុបជួរ ហើយបង្កើតឡើងវិញ ឬបន្ថែមជួរទីពីរ ៖ លុយផ្សេង ឬថ្ងៃផ្សេង ➜ បដិសេធ · ដូចដើម ➜ ចូល', async () => {
        const s = await scan('zto'), twin = H + '/row_twin' + serial;
        for (const wrong of [priced(s.row, s.barcode, { cod: 5 }), priced(s.row, s.barcode, { dod: 0 }), { ...s.row, scanDate: '2026-01-02' }]) expect(await send([set(twin, { ...wrong, id: twin.split('/')[1] })])).toEqual(DENIED);
        expect(await send([set(s.at, null)])).toEqual(OK);
        for (const wrong of [priced(s.row, s.barcode, { cod: 5 }), { ...s.row, scanDate: '2099-01-01' }]) expect(await send([set(s.at, wrong)])).toEqual(DENIED);
        expect(await send([set(T + '/' + s.id, trashed(priced(s.row, s.barcode, { cod: 5 })))])).toEqual(DENIED);
        expect(await send([set(s.at, s.row)])).toEqual(OK);
    });

    it('ប្រភព ZTO មិនអាចក្លាយជា Sheet ដើម្បីបើកសោលុយ', async () => {
        const s = await scan('zto');
        expect(await send([set(s.at, priced(s.row, s.barcode, { code: 'FAKE' + serial, src: 'sheet' }))])).toEqual(OK);
        expect(await send([set(s.at, priced(s.row, s.barcode, { src: 'sheet', cod: 5 }))])).toEqual(DENIED);
        expect(await send([set(s.at, priced(s.row, s.barcode, { src: 'sheet' }))])).toEqual(DENIED);
        expect(await send([set(s.at, null)])).toEqual(OK);
        expect(await send([set(s.at, priced(s.row, s.barcode, { src: 'sheet', cod: 5 }, { scanPending: { intent: s.barcode.scanIntent } }))])).toEqual(DENIED);
        expect(await send([set(s.at, s.row)])).toEqual(OK);
    });

    it('ថ្ងៃស្កេនរបស់ជួរមិនអាចប្តូរ ឬលុប', async () => {
        const s = await scan('zto');
        for (const day of ['2099-01-01', 'hello', '2026-01-02', null]) expect(await send([set(s.at + '/scanDate', day)]), String(day)).toEqual(DENIED);
        expect((await doc(s.at)).scanDate).toBe(s.item.scanDate);
    });

    it('ខែ ឬថ្ងៃអនាគត ឬទម្រង់ខុស មិនអាចបង្កើត ➜ ខែពិតមិនបាត់ ហើយការស្កេននៅដើរ', async () => {
        const money = { codDollar: 9, dodDollar: 0, totalCount: 1 };
        for (const key of ['9999-99', '9998-01', '2099-01', '2026-13', 'abc']) expect(await send([set(M + '/' + key, money)]), key).toEqual(DENIED);
        for (const key of ['9999-99-99', '2099-01-01', 'abc']) expect(await send([set(D + '/' + key, money)]), key).toEqual(DENIED);
        expect(await send([set(M + '/2026-01', money)])).toEqual(OK);
        expect(await send([set(M + '/2026-01', null)])).toEqual(OK);
        expect(await send([set(M + '/2026-01', money)])).toEqual(OK);
        await scan('zto');
    });
});

describe('A1093 ៖ ផ្លូវធម្មតារបស់ App (រួមទាំងកំណែចាស់) នៅដើរ', () => {
    it('លុប ដក ស្តារ និងកែ Locker របស់កញ្ចប់ ZTO', async () => {
        const s = await scan('zto');
        expect(await send([set(s.at + '/barcodes/0/locker', 'B-2')])).toEqual(OK);
        expect(await send([set(T + '/' + s.id, trashed(s.row)), set(s.at, null)])).toEqual(OK);
        expect(await send([set(s.at, s.row)])).toEqual(OK);
    });

    it('កញ្ចប់ Sheet ៖ កែលុយ រួចលុប រួចស្តារ ➜ ចូលទាំងអស់ ទោះលុយខុសពីពេលស្កេន', async () => {
        const s = await scan('sheet'), edited = priced(s.row, s.barcode, { cod: 7.5, dod: 2 });
        expect(await send([set(s.at, edited)])).toEqual(OK);
        expect(await send([set(T + '/' + s.id, trashed(edited)), set(s.at, null)])).toEqual(OK);
        expect(await send([set(s.at, edited)])).toEqual(OK);
    });

    it.each<[string, Json]>([['គ្មានកំណត់ត្រា', null], ['កំណត់ត្រាចាស់ true', true]])('កញ្ចប់ចាស់ %s ៖ ផ្លាស់ទីបាន', async (_name, claim) => {
        const s = await scan('zto'), code = 'OLD' + serial, old = priced(s.row, s.barcode, { code, cod: 3, src: undefined, scanIntent: undefined }, { id: 'old_' + serial, scanDate: '2026-11-02' }), at = H + '/' + old.id;
        if (claim) await admin([set(R + '/' + code, claim)]);
        expect(await send([set(at, old)])).toEqual(OK);
        expect(await send([set(T + '/' + old.id, trashed(old)), set(at, null)])).toEqual(OK);
        expect(await send([set(at, old)])).toEqual(OK);
    });

    it('កញ្ចប់ស្កេនមុនមានសោ (កែលុយបានពេលនោះ) ៖ ផ្លាស់ទីបាន', async () => {
        const s = await scan(null), op = await doc(O + '/' + s.barcode.scanIntent), birth = Date.UTC(2026, 10, 2);
        await admin([set(O + '/' + op.id, { ...op, birth }), set(R + '/' + s.key, { v: 2, intent: op.id, actorUid: op.actorUid, birth }), set(s.at, priced(s.row, s.barcode, { cod: 4, createdAt: birth }))]);
        const row = await doc(s.at);
        expect(await send([set(T + '/' + s.id, trashed(row)), set(s.at, null)], who, false)).toEqual(OK);
        expect(await send([set(s.at, row)], who, false)).toEqual(OK);
    });

    it('Admin ស្តារ Backup ៖ សរសេរបាន ហើយកញ្ចប់ Sheet ដែលស្តារមក ហាងលុប និងស្តារបានធម្មតា', async () => {
        const s = await scan('zto'), sheet = priced(s.row, s.barcode, { src: 'sheet', cod: 11 });
        await admin([set(s.at, null), set(M + '/2099-01', { codDollar: 0, dodDollar: 0, totalCount: 0 })]);
        await admin([set(s.at, sheet), set(M + '/2099-01', null)]);
        expect(await send([set(T + '/' + s.id, trashed(sheet)), set(s.at, null)])).toEqual(OK);
        expect(await send([set(s.at, sheet)])).toEqual(OK);
    });

    it('ហាងផ្សេងនៅតែចូលមិនបាន ហើយតារាងថ្មីគ្មាននរណាអាន', async () => {
        const s = await scan('sheet');
        expect(await send([set(s.at, null)], other)).toMatchObject({ code: 'PT409' });
        const peek = await PG.as(c, who, 'select * from private.zoe_sheet_scans');
        expect(peek.error?.code).toBe('42501');
        expect((await c.query('select count(*)::int n from private.zoe_sheet_scans where tenant_id=$1 and op_id=$2', [tenant, s.barcode.scanIntent])).rows[0].n).toBe(1);
    });
});

describe('A1093 ៖ មុខងារជំនួយដែលសរសេរឡើងវិញឲ្យលឿន ឆ្លើយដូចច្បាប់ដើមគ្រប់ករណី', () => {
    const original = (file: string, name: string) => {
        const sql = fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'), at = sql.search(new RegExp('create (or replace )?function private\\.' + name + '\\('));
        return sql.slice(at, sql.indexOf('\n$$;', at) + 4).replace(/create (or replace )?function private\.\w+\(/, 'create or replace function private.first_' + name + '(');
    };
    const TEXTS = ['', 'a', 'SC2_49934565', 'កញ្ចប់', '😀', 'a😀ក', 'a.b', 'a[b', ']', 'a#b', 'a$b', 'a/b', 'x\u0001', 'x\u001f', 'x\u007f', ' ', '\u00a0', 'é', 'x'.repeat(768), 'x'.repeat(769), 'ក'.repeat(256), 'ក'.repeat(257), null];
    const b = (code: Json, more: Json = {}) => ({ code, cod: 1, ...more });
    const ROWS = [null, {}, { barcodes: null }, { barcodes: 5 }, { barcodes: 'x' }, { barcodes: [] }, { barcodes: {} }, { barcodes: [b('A')] }, { barcodes: [b(5)] }, { barcodes: [b(null)] }, { barcodes: [{}] }, { barcodes: [7] }, { barcodes: [null] },
        { barcodes: [[b('A')]] }, { barcodes: { 0: b('A') } }, { barcodes: { 0: b(5) } }, { barcodes: { 0: 7 } }, { barcodes: { 0: null } }, { barcodes: { 1: b('B') } }, { barcodes: { 0: b('A'), 1: b('B') } }, { barcodes: { a: b('A') } }, { barcodes: { code: 'A' } },
        { barcodes: [b('B'), b('A'), b('B')] }, { barcodes: [null, b('A')] }, { barcodes: [b(''), b('កញ្ចប់😀')] }];
    const same = async (name: string, type: string, values: Json[]) => {
        for (const value of values) {
            const row = (await c.query(`select private.first_${name}($1::${type}) as was, private.${name}($1::${type}) as now`, [value])).rows[0];
            expect(row.now, name + ' ' + JSON.stringify(value)).toEqual(row.was);
        }
    };
    it('ប្រវែងអក្សរ · កូនសោ · លេខកញ្ចប់ក្នុងជួរ · បញ្ជី JSON · ម៉ោង', async () => {
        for (const [file, name] of [['20261122073500_zoe_write_perf.sql', 'zoe_utf16_length'], ['20261001000200_zoe_datastore.sql', 'zoe_key_ok'], ['20261122073500_zoe_write_perf.sql', 'zoe_doc_barcode_codes'],
            ['20261016120000_zoe_linear_write.sql', 'zoe_json_array'], ['20261001000200_zoe_datastore.sql', 'zoe_now_ms']]) await c.query(original(file, name));
        await same('zoe_utf16_length', 'text', TEXTS);
        await same('zoe_key_ok', 'text', TEXTS);
        await same('zoe_doc_barcode_codes', 'jsonb', ROWS.map((row) => (row === null ? null : JSON.stringify(row))));
        for (const items of ["null", "'{}'", "array[null]", "array['1']", "array['null']", "array['{\"a\":1}','[1,2]',null,'\"x\"']", "array['{\"a\":1}','[1,2]']", "array[array['1'],array['2']]"]) {
            const row = (await c.query(`select private.first_zoe_json_array(${items}::jsonb[]) as was, private.zoe_json_array(${items}::jsonb[]) as now`)).rows[0];
            expect(row.now, items).toEqual(row.was);
        }
        const clock = (await c.query('select private.zoe_now_ms() - private.first_zoe_now_ms() as gap')).rows[0];
        expect(Math.abs(Number(clock.gap))).toBeLessThan(1000);
    });
});
