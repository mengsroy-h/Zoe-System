import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { canonicalBarcodeRegistryKey } from '../../../../ZoeW/src/domain/barcode-key';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';

// ⛔ ឧបករណ៍ A · B · C នៃហាងមួយ (connection PostgreSQL ដាច់ៗ · session ដាច់ៗ) ហៅ RPC ក្រុមក្នុងពេលតែមួយ ៖
//   ១. ស្កេន barcode ដដែលស្របគ្នា ➜ ការបញ្ចូលតែមួយ (applied ១ · ផ្សេង taken/busy) · ប្រាក់ថ្ងៃ/ខែបូកតែម្តង · registry ម្ចាស់មួយ · barcode លេចម្តង
//   ២. សម្អាត «យករួច» ជួរមួយស្របគ្នានឹងការស្កេន born-closed ដែល merge ចូលជួរដដែល ➜ គ្មាន barcode បាត់ ឬស្ទួនរវាង history · trash ·
//      ការសម្អាតមិនប៉ះប្រាក់ · ការស្កេនបូកតែម្តង (លំដាប់ទាំង ២ តាមការចាក់សោ tenant)
//   ៣. សម្អាត «យករួច» ជួរដដែលពីឧបករណ៍ ៣ ស្របគ្នា ➜ ធុងសំរាមមួយ · history ទទេ · ប្រាក់មិនប្រែ
// ឥរិយាបថ DB ពិត (tenant lock · subtransaction · rules តាម zoe_apply) មិនមែន mock ទេ។ JWT/Realtime ជា shim local។
const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const H = 'zoew_scan_history_cod_dod', T = 'zoew_recently_deleted_cod_dod', R = 'zoew_barcode_registry';
const D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod';
const HOUR = 3600000;
const evidence: any[] = [];
vi.setConfig({ testTimeout: 120000 });
let c: any, dbName = '', serial = 0;
const extra: any[] = [];

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    const fresh = await PG.freshDb('no-default-grants');
    c = fresh.c;
    dbName = fresh.name;
    for (const file of fs.readdirSync(ROOT + '/supabase/migrations').filter(n => n.endsWith('.sql')).sort()) {
        await c.query(fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'));
    }
    await c.query('alter table auth.sessions add column if not exists not_after timestamptz');
}, 120000);

afterAll(async () => {
    if (process.env.SB_BATCH_CONCURRENCY_EVIDENCE_FILE) fs.writeFileSync(process.env.SB_BATCH_CONCURRENCY_EVIDENCE_FILE, JSON.stringify({ postgres: PG.pgBin?.version, evidence,
        limits: ['Local actual PostgreSQL 17, separate connections and sessions per device; JWT claims and Realtime are local shims.', 'No hosted Supabase, ZTO or customer data used.'] }, null, 2) + '\n');
    for (const conn of extra) await conn.end().catch(() => {});
    if (c) await c.end();
    PG.stop();
});

const payloadHash = (phone: string, locker: string, closedAt: number) =>
    createHash('sha256').update(JSON.stringify({ phone, locker, closedAt })).digest('hex');

async function shop(devices = 3) {
    const name = 'batch_conc_' + (++serial);
    const tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values($1,$2,now()+interval '1 day') returning id", [name, 'BC' + serial])).rows[0].id;
    const list = [];
    for (let i = 0; i < devices; i++) {
        const uid = await PG.makeAuthUser(c, name + '_' + i + '@users.zoew.invalid');
        await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, name + '_' + i]);
        const who = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
        const conn = await PG.connect('postgres', dbName);
        extra.push(conn);
        list.push({ uid, who, conn });
    }
    const now = Date.now();
    const scope = 'https://batch-concurrency.supabase.co#' + tenant;
    const scanItem = (code: string, over: any = {}) => {
        const birth = over.birth ?? now;
        const closedAt = over.closedAt ?? 0;
        const phone = over.phone ?? '012000' + String(serial).padStart(3, '0');
        return { opId: 'scan_' + randomBytes(16).toString('hex'), scope, code, registryKey: canonicalBarcodeRegistryKey(code), birth, cod: 3, dod: 1,
            closed: closedAt > 0, closedAt, scanDate: getZoneDateKey(birth, 0), phone, locker: 'N/A', newTargetId: 'row_' + randomBytes(6).toString('hex'),
            payloadHash: payloadHash(phone, 'N/A', closedAt), ...(closedAt > 0 ? { pickupEpoch: 0 } : {}), ...over };
    };
    const rpc = async (device: any, fn: string, items: any[]) => {
        const res = await PG.as(device.conn, device.who, 'select public.' + fn + '($1,$2::jsonb) as r', [tenant, JSON.stringify(items)]);
        expect(res.error).toBeUndefined();
        return res.rows[0].r;
    };
    const admin = async (updates: Record<string, any>) => {
        const ops = Object.entries(updates).map(([p, v]) => ({ k: 'set', p: p.split('/'), v }));
        const res = await PG.as(c, { role: 'service_role' }, 'select public.zoe_admin_write($1,$2,$3::jsonb) as r', [tenant, 'seed_conc_' + randomBytes(8).toString('hex'), JSON.stringify(ops)]);
        expect(res.error).toBeUndefined();
    };
    const docs = async (root: string) =>
        Object.fromEntries((await c.query('select key, value from public.zoe_docs where tenant_id=$1 and root=$2 and value is not null', [tenant, root])).rows.map((r: any) => [r.key, r.value]));
    const doc = async (root: string, key: string) =>
        (await c.query('select value from public.zoe_docs where tenant_id=$1 and root=$2 and key=$3', [tenant, root, key])).rows[0]?.value ?? null;
    const holders = async (code: string) => {
        const out: string[] = [];
        for (const [root, rows] of [[H, await docs(H)], [T, await docs(T)]] as const) {
            for (const [key, row] of Object.entries(rows as Record<string, any>)) {
                for (const b of Object.values((row as any).barcodes || {}) as any[]) if (b && b.code === code) out.push(root + '/' + key);
            }
        }
        return out;
    };
    return { tenant, now, devices: list, scanItem, rpc, admin, docs, doc, holders };
}

it('A · B · C ស្កេន barcode ដដែលក្នុងពេលតែមួយ (connection ដាច់ៗ) ➜ applied តែមួយ · ប្រាក់បូកតែម្តង · registry ម្ចាស់មួយ · ១០ ជុំ', async () => {
    const statuses: Record<string, number> = {};
    for (let round = 0; round < 10; round++) {
        const s = await shop(3);
        const code = 'CONC' + serial + '_' + round;
        const order = round % 2 ? [...s.devices].reverse() : s.devices;
        const outs = await Promise.all(order.map((device, i) => s.rpc(device, 'zoe_scan_commit_v3', [s.scanItem(code, { phone: '01200010' + i })])));
        const results = outs.map((out: any) => out.results[0]);
        for (const r of results) statuses[r.status] = (statuses[r.status] || 0) + 1;
        expect(results.filter((r: any) => r.status === 'applied')).toHaveLength(1);
        expect(results.every((r: any) => ['applied', 'taken', 'busy', 'held'].includes(r.status))).toBe(true);
        const winner = results.find((r: any) => r.status === 'applied');
        const day = getZoneDateKey(s.now, 0);
        expect(await s.doc(D, day)).toEqual({ codDollar: 3, dodDollar: 1, totalCount: 1 });
        expect(await s.doc(M, day.slice(0, 7))).toMatchObject({ codDollar: 3, dodDollar: 1, totalCount: 1 });
        expect((await s.doc(R, canonicalBarcodeRegistryKey(code)))?.intent).toBe(winner.opId);
        expect(await s.holders(code)).toEqual([H + '/' + winner.targetId]);
    }
    evidence.push({ scenario: 'same barcode × 3 devices × 10 rounds', statuses });
});

it('សម្អាត «យករួច» ស្របគ្នានឹងការស្កេន born-closed ដែល merge ជួរដដែល ➜ គ្មាន barcode បាត់ ឬស្ទួន · ប្រាក់តែការស្កេន · ១០ ជុំ ទាំង ២ លំដាប់', async () => {
    const outcomes: Record<string, number> = {};
    for (let round = 0; round < 10; round++) {
        const s = await shop(2);
        // ថ្ងៃត្រង់ម៉ោងខ្មែរ ➜ កញ្ចប់ទី ២ (+១ វិនាទី) នៅថ្ងៃដដែលជានិច្ច ទោះតេស្តរត់ចំពាក់កណ្តាលអធ្រាត្រ
        const day = getZoneDateKey(s.now, -2);
        const createdAt = Date.parse(day + 'T12:00:00+07:00');
        const phone = '012000' + String(500 + round);
        const old = { code: 'OLD' + serial, cod: 2.5, dod: 0.5, locker: 'N/A', isClosed: true, isDeducted: false, isFromDeletion: false,
            createdAt, time: '09:00:00 (' + day + ')', closedAt: s.now - 3 * HOUR };
        const row = { id: 'row_old' + serial, phone, scanDate: day, createdAt, time: old.time, locker: 'N/A', isCalled: false, count: 1, cod: 2.5, dod: 0.5,
            price: 3, barcode: old.code, isClosed: true, closedAt: old.closedAt, barcodes: [old] };
        await s.admin({ [H + '/' + row.id]: row, [D + '/' + day]: { codDollar: 2.5, dodDollar: 0.5, totalCount: 1 } });
        const fresh = s.scanItem('NEW' + serial, { birth: createdAt + 1000, closedAt: s.now - 1000, phone });
        const cleanup = { opId: 'pc_' + randomBytes(16).toString('hex'), itemId: row.id, mode: 'cookie', codes: [old.code], trashId: row.id };
        const [a, b] = s.devices;
        const calls = [() => s.rpc(a, 'zoe_pickup_cleanup_v1', [cleanup]), () => s.rpc(b, 'zoe_scan_commit_v3', [fresh])];
        const [cleaned, scanned] = round % 2
            ? (await Promise.all([calls[1](), calls[0]()])).reverse()
            : await Promise.all([calls[0](), calls[1]()]);
        const cleanStatus = cleaned.results[0].status;
        const scanResult = scanned.results[0];
        outcomes[cleanStatus + '+' + scanResult.status + (scanResult.merged ? ':merged' : '')] = (outcomes[cleanStatus + '+' + scanResult.status + (scanResult.merged ? ':merged' : '')] || 0) + 1;
        expect(scanResult.status).toBe('applied');
        expect(['applied', 'bad_request', 'changed', 'idle']).toContain(cleanStatus);
        const oldHolders = await s.holders(old.code);
        const newHolders = await s.holders(fresh.code);
        expect(oldHolders).toHaveLength(1);
        expect(newHolders).toHaveLength(1);
        expect(newHolders[0].startsWith(H + '/')).toBe(true);
        if (cleanStatus === 'applied') expect(oldHolders[0]).toBe(T + '/' + row.id);
        else expect(oldHolders[0]).toBe(H + '/' + row.id);
        expect(await s.doc(D, day)).toEqual({ codDollar: 5.5, dodDollar: 1.5, totalCount: 2 });
        const trash = await s.docs(T);
        for (const item of Object.values(trash) as any[]) {
            expect(item.trashReason).toBe('pickup');
            expect(Object.values(item.barcodes).every((b: any) => b.isDeducted === false)).toBe(true);
        }
    }
    evidence.push({ scenario: 'pickup cleanup × born-closed merge × 10 rounds', outcomes });
});

it('ឧបករណ៍ ៣ សម្អាត «យករួច» ជួរដដែលស្របគ្នា ➜ ធុងសំរាមមួយ · applied ម្តង · ប្រាក់មិនប្រែ', async () => {
    const s = await shop(3);
    const createdAt = s.now - 2 * 86400000;
    const day = getZoneDateKey(createdAt, 0);
    const barcodes = ['TA', 'TB'].map((code) => ({ code: code + serial, cod: 2, dod: 1, locker: 'N/A', isClosed: true, isDeducted: false, isFromDeletion: false,
        createdAt, time: '09:00:00 (' + day + ')', closedAt: s.now - 3 * HOUR }));
    const row = { id: 'row_triple' + serial, phone: '012000900', scanDate: day, createdAt, time: barcodes[0].time, locker: 'N/A', isCalled: false, count: 2,
        cod: 4, dod: 2, price: 6, barcode: barcodes[0].code, isClosed: true, closedAt: barcodes[0].closedAt, barcodes };
    await s.admin({ [H + '/' + row.id]: row, [D + '/' + day]: { codDollar: 4, dodDollar: 2, totalCount: 2 } });
    const outs = await Promise.all(s.devices.map((device) => s.rpc(device, 'zoe_pickup_cleanup_v1',
        [{ opId: 'pc_' + randomBytes(16).toString('hex'), itemId: row.id, mode: 'cookie', codes: barcodes.map((b) => b.code), trashId: row.id }])));
    const statuses = outs.map((out: any) => out.results[0].status).sort();
    expect(statuses.filter((status) => status === 'applied')).toHaveLength(1);
    expect(statuses.every((status) => ['applied', 'gone', 'slot_taken'].includes(status))).toBe(true);
    expect(await s.doc(H, row.id)).toBeNull();
    const trash = await s.docs(T);
    expect(Object.keys(trash)).toEqual([row.id]);
    expect(Object.values(trash[row.id].barcodes).map((b: any) => b.code).sort()).toEqual(barcodes.map((b) => b.code).sort());
    expect(await s.doc(D, day)).toEqual({ codDollar: 4, dodDollar: 2, totalCount: 2 });
    evidence.push({ scenario: 'pickup cleanup × 3 devices', statuses });
});
