import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { canonicalBarcodeRegistryKey } from '../../../../ZoeW/src/domain/barcode-key';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { pickupBarcodeKey } from '../../../../ZoeW/src/domain/pickup';
import { collectedMarkValueOf } from '../../../../ZoeW/src/domain/collected';
import { ztoListRowOf } from '../../../../ZoeW/src/features/zto-list-sync';

// ⛔ A557 លើ PostgreSQL ពិត ៖ COD/DOD ក្រោមសេនពី ZTO ឆ្លង `ztoListRowOf()` ➜ `zoe_scan_commit_v2` ទទួល (applied) · ប្រាក់ថ្ងៃ/ខែ = តម្លៃជួរ ·
// `round(cod, 2)` របស់ SQL លើតម្លៃដែលរក្សាទុក = leaf collected របស់ JS (`zoe_pickup_cleanup_v1` Palm ប្រៀបធៀបពីរនេះ)។
// ទិសផ្ទុយ ៖ តម្លៃដើមពី ZTO (មិនបង្គត់) ➜ RPC ដដែលបដិសេធ ➜ តេស្តវាស់ច្បាប់ server ពិត មិនមែនការសន្មត។
const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const H = 'zoew_scan_history_cod_dod', D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod';
const SUBCENT: Array<[number, number]> = [[1.005, 2.675], [0.285, 1.115], [8.345, 0.001], [99999.995, 12.3449999]];
vi.setConfig({ testTimeout: 120000 });
let c: any, tenant = '', who: any, now = 0;

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    const fresh = await PG.freshDb('no-default-grants');
    c = fresh.c;
    for (const file of fs.readdirSync(ROOT + '/supabase/migrations').filter(n => n.endsWith('.sql')).sort()) {
        await c.query(fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'));
    }
    await c.query('alter table auth.sessions add column if not exists not_after timestamptz');
    tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values('cents','BC1',now()+interval '1 day') returning id")).rows[0].id;
    const uid = await PG.makeAuthUser(c, 'cents_0@users.zoew.invalid');
    await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, 'cents_0']);
    who = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
    now = Date.now();
}, 120000);

afterAll(async () => {
    if (c) await c.end();
    PG.stop();
});

const payloadHash = (phone: string, locker: string, closedAt: number) =>
    createHash('sha256').update(JSON.stringify({ phone, locker, closedAt })).digest('hex');

function scanItem(code: string, cod: unknown, dod: unknown) {
    const phone = '012000001';
    return { opId: 'scan_' + randomBytes(16).toString('hex'), scope: 'https://cents.supabase.co#' + tenant, code, registryKey: canonicalBarcodeRegistryKey(code),
        birth: now, cod, dod, closed: false, closedAt: 0, scanDate: getZoneDateKey(now, 0), phone, locker: 'N/A',
        newTargetId: 'row_' + randomBytes(6).toString('hex'), payloadHash: payloadHash(phone, 'N/A', 0) };
}

async function commit(item: any) {
    const res = await PG.as(c, who, 'select public.zoe_scan_commit_v2($1,$2::jsonb) as r', [tenant, JSON.stringify([item])]);
    return res;
}

const doc = async (root: string, key: string) =>
    (await c.query('select value from public.zoe_docs where tenant_id=$1 and root=$2 and key=$3', [tenant, root, key])).rows[0]?.value ?? null;

it('ទិសផ្ទុយ ៖ COD/DOD ដើមពី ZTO (ក្រោមសេន) ➜ `zoe_scan_commit_v2` បដិសេធ · គ្មានអ្វីសរសេរ', async () => {
    for (const [cod, dod] of SUBCENT) {
        const res = await commit(scanItem('ZTMRAW' + randomBytes(3).toString('hex'), cod, dod));
        const refused = !!res.error || res.rows?.[0]?.r?.results?.[0]?.status !== 'applied';
        expect(refused, 'តម្លៃដើម ' + cod + ' · ' + dod + ' ត្រូវបដិសេធ').toBe(true);
    }
    expect(await doc(D, getZoneDateKey(now, 0))).toBeNull();
});

it('A557 ៖ ជួរពី `ztoListRowOf()` ➜ applied · ប្រាក់ថ្ងៃ/ខែ = តម្លៃជួរ · SQL round(cod, 2) = leaf collected JS', async () => {
    let codSum = 0, dodSum = 0;
    for (const [cod, dod] of SUBCENT) {
        const code = 'ZTMCENT' + randomBytes(3).toString('hex').toUpperCase();
        const row = ztoListRowOf({ barcode: code, phone: '012000001', cod, dod, at: getZoneDateKey(now, 0) + ' 08:00:00' }, pickupBarcodeKey(code));
        const res = await commit(scanItem(code, row.cod, row.dod));
        expect(res.error).toBeUndefined();
        const result = res.rows[0].r.results[0];
        expect(result.status, 'ZTO ' + cod + ' · ' + dod + ' ➜ ' + row.cod + ' · ' + row.dod).toBe('applied');
        codSum = Math.round((codSum + row.cod) * 100) / 100;
        dodSum = Math.round((dodSum + row.dod) * 100) / 100;
        const stored = (Object.values((await doc(H, result.targetId)).barcodes) as any[]).find((b) => b && b.code === code);
        expect([stored.cod, stored.dod]).toEqual([row.cod, row.dod]);
        const sqlRound = (await c.query('select round($1::numeric, 2)::float8 as c, round($2::numeric, 2)::float8 as d',
            [JSON.stringify(stored.cod), JSON.stringify(stored.dod)])).rows[0];
        expect(collectedMarkValueOf(stored), 'leaf collected JS = round() SQL លើតម្លៃដែលរក្សាទុក').toEqual({ c: sqlRound.c, d: sqlRound.d });
    }
    const day = getZoneDateKey(now, 0);
    expect(await doc(D, day)).toEqual({ codDollar: codSum, dodDollar: dodSum, totalCount: SUBCENT.length });
    expect(await doc(M, day.slice(0, 7))).toMatchObject({ codDollar: codSum, dodDollar: dodSum, totalCount: SUBCENT.length });
});
