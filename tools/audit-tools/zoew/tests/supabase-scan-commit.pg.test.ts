import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { stagedScanRow } from '../../../../ZoeW/src/services/scan-operation';
import { ledgerOpRing } from '../../../../ZoeW/src/domain/ledger';
import { buildPickupRecordFromSet, getPickupPhoneKey } from '../../../../ZoeW/src/domain/pickup';
import { canonicalBarcodeRegistryKey } from '../../../../ZoeW/src/domain/barcode-key';
import { scanOperationValid } from '../../../../ZoeW/src/domain/scan-protocol';
import { collectedMarkValueOf } from '../../../../ZoeW/src/domain/collected';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';

const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const H = 'zoew_scan_history_cod_dod', T = 'zoew_recently_deleted_cod_dod', O = 'zoew_scan_operations', P = 'zoew_scan_pending';
const R = 'zoew_barcode_registry', D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod', C = 'zoew_daily_collected_cod_dod', K = 'zoew_daily_pickup_cod_dod';
const NO_PHONE = 'គ្មានលេខ';
const evidence: any[] = [];
vi.setConfig({ testTimeout: 60000 });
let c: any, serial = 0;

const canon = (value: any): any => {
    if (Array.isArray(value)) value = Object.fromEntries(value.map((entry, index) => [String(index), entry]));
    if (value && typeof value === 'object') {
        const out: any = {};
        for (const key of Object.keys(value)) {
            const child = canon(value[key]);
            if (child !== null && child !== undefined) out[key] = child;
        }
        return Object.keys(out).length ? out : null;
    }
    return value;
};
const payloadHash = (phone: string, locker: string, closedAt: number) =>
    createHash('sha256').update(JSON.stringify({ phone, locker, closedAt })).digest('hex');
const newOp = () => 'scan_' + randomBytes(16).toString('hex');
const newTarget = () => 'row_' + randomBytes(6).toString('hex');

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    c = (await PG.freshDb('no-default-grants')).c;
    for (const file of fs.readdirSync(ROOT + '/supabase/migrations').filter(n => n.endsWith('.sql')).sort()) {
        await c.query(fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'));
    }
    await c.query('alter table auth.sessions add column if not exists not_after timestamptz');
}, 60000);

afterAll(async () => {
    if (process.env.SB_SCAN_COMMIT_EVIDENCE_FILE) fs.writeFileSync(process.env.SB_SCAN_COMMIT_EVIDENCE_FILE, JSON.stringify({ postgres: PG.pgBin?.version, evidence,
        limits: ['Local actual PostgreSQL 17 with the repository migrations; JWT claims and Realtime are local shims.', 'No hosted Supabase, ZTO or customer data used.'] }, null, 2) + '\n');
    if (c) await c.end();
    PG.stop();
});

async function fixture() {
    const name = 'scan_commit_' + (++serial);
    const tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values($1,$2,now()+interval '1 day') returning id", [name, 'SC' + serial])).rows[0].id;
    const uid = await PG.makeAuthUser(c, name + '@users.zoew.invalid');
    await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, name]);
    const who = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
    const scope = 'https://scan-commit.supabase.co#' + tenant;
    const now = Date.now();
    const item = (over: any = {}) => {
        const birth = over.birth ?? now;
        const closedAt = over.closedAt ?? 0;
        const phone = over.phone ?? '012000' + String(serial).padStart(3, '0');
        const locker = over.locker ?? 'N/A';
        const code = over.code ?? 'SC' + serial + '_' + randomBytes(4).toString('hex').toUpperCase();
        return { opId: newOp(), scope, code, registryKey: canonicalBarcodeRegistryKey(code), birth, cod: 3, dod: 1, closed: closedAt > 0, closedAt,
            scanDate: getZoneDateKey(birth, 0), phone, locker, newTargetId: newTarget(), payloadHash: payloadHash(phone, locker, closedAt), ...over };
    };
    const call = async (items: any[], actor: any = who, expected: string = tenant) =>
        PG.as(c, actor, 'select public.zoe_scan_commit_v3($1,$2::jsonb) as r', [expected, JSON.stringify(items)]);
    const commit = async (items: any[]) => {
        const result = await call(items);
        expect(result.error).toBeUndefined();
        return result.rows[0].r;
    };
    const admin = async (updates: Record<string, any>) => {
        const ops = Object.entries(updates).map(([p, v]) => ({ k: 'set', p: p.split('/'), v }));
        const result = await PG.as(c, { role: 'service_role' }, 'select public.zoe_admin_write($1,$2,$3::jsonb) as r', [tenant, 'seed_scan_commit_' + randomBytes(8).toString('hex'), JSON.stringify(ops)]);
        expect(result.error).toBeUndefined();
    };
    const doc = async (root: string, key: string) =>
        (await c.query('select value from public.zoe_docs where tenant_id=$1 and root=$2 and key=$3', [tenant, root, key])).rows[0]?.value ?? null;
    const rows = async (root: string) =>
        (await c.query('select key, value from public.zoe_docs where tenant_id=$1 and root=$2 and value is not null order by key', [tenant, root])).rows;
    const seq = async () => Number((await c.query('select seq from public.zoe_tenant_state where tenant_id=$1', [tenant])).rows[0]?.seq ?? 0);
    const receipts = async (op: string) =>
        (await c.query("select op_id from public.zoe_ops where tenant_id=$1 and op_id like $2 order by op_id", [tenant, op + '%'])).rows.map((r: any) => r.op_id);
    const operation = (it: any, targetId: string) => ({ id: it.opId, actorUid: uid, code: it.code, birth: it.birth, scanDate: it.scanDate,
        cod: it.cod, dod: it.dod, targetId, payloadHash: it.payloadHash });
    const expectedRow = (previous: any, it: any, targetId: string) => {
        const row = stagedScanRow(previous ? JSON.parse(JSON.stringify(previous)) : null, operation(it, targetId) as any, it.phone, it.locker ?? 'N/A', it.closedAt);
        expect(row).not.toBeNull();
        delete row.scanPending;
        return canon(row);
    };
    return { tenant, uid, who, scope, now, item, call, commit, admin, doc, rows, seq, receipts, expectedRow };
}

it('open scan commits the v2 protocol across operations, pending, registry, history, daily and monthly with audit rows and tombstones', async () => {
    const f = await fixture();
    const it1 = f.item({ cod: 5.25, dod: 1.5, locker: 'A-12' });
    const before = await f.seq();
    const out = await f.commit([it1]);
    const result = out.results[0];
    expect(result).toMatchObject({ opId: it1.opId, status: 'applied', replayed: false, holderVerified: true, collectedSaved: true, pickupSaved: true,
        pickupResetCancelled: false, merged: false, targetId: it1.newTargetId, itemId: it1.newTargetId, scanDate: it1.scanDate });
    const op = await f.doc(O, it1.opId);
    expect(scanOperationValid(op)).toBe(true);
    expect(op).toEqual({ v: 2, id: it1.opId, actorUid: f.uid, scope: f.scope, code: it1.code, registryKey: it1.registryKey, birth: it1.birth,
        scanDate: it1.scanDate, month: it1.scanDate.slice(0, 7), cod: 5.25, dod: 1.5, count: 1, monthToken: 'op_m' + it1.opId.slice(5), phase: 'committed',
        targetId: it1.newTargetId, payloadHash: it1.payloadHash, phone: it1.phone, locker: 'A-12', closedAt: 0 });
    expect(Object.keys(op)).toHaveLength(19);
    expect(await f.doc(P, it1.opId)).toBeNull();
    expect(await f.doc(R, it1.registryKey)).toEqual({ v: 2, intent: it1.opId, actorUid: f.uid, birth: it1.birth });
    expect(await f.doc(H, it1.newTargetId)).toEqual(f.expectedRow(null, it1, it1.newTargetId));
    expect(await f.doc(D, it1.scanDate)).toEqual({ codDollar: 5.25, dodDollar: 1.5, totalCount: 1 });
    const token = 'op_m' + it1.opId.slice(5);
    expect(await f.doc(M, it1.scanDate.slice(0, 7))).toEqual({ codDollar: 5.25, dodDollar: 1.5, totalCount: 1, op: token,
        ops: ledgerOpRing({ codDollar: 0, dodDollar: 0, totalCount: 0 }, token) });
    expect(await f.doc(C, it1.scanDate)).toBeNull();
    expect(await f.doc(K, it1.scanDate)).toBeNull();
    expect(await f.receipts(it1.opId)).toEqual(['_1', '_2', '_3', '_4', '_5', '_6'].map(step => it1.opId + step));
    expect(out.startSeq).toBe(before);
    expect(out.seq).toBe(await f.seq());
    expect(out.seq - out.startSeq).toBe(6);
    expect(out.docs.every((d: any) => 'v' in d && d.s > out.startSeq && d.s <= out.seq)).toBe(true);
    expect(out.docs).toContainEqual({ r: P, k: it1.opId, v: null, s: expect.any(Number) });
    expect(new Set(out.docs.map((d: any) => d.r + '/' + d.k)).size).toBe(out.docs.length);
    const audit = (await c.query("select distinct root, actor_uid, origin from public.zoe_business_audit where tenant_id=$1 and operation_id like $2 order by root", [f.tenant, it1.opId + '_%'])).rows;
    expect(audit.map((row: any) => row.root)).toEqual(expect.arrayContaining([H, O, D, M]));
    expect(audit.every((row: any) => row.actor_uid === f.uid && row.origin === 'app_engine')).toBe(true);
});

it('born-closed scan writes all eight roots: collected leaf, pickup set with revision and epoch, and verified flags', async () => {
    const f = await fixture();
    const closedAt = f.now - 1000;
    const it1 = f.item({ closedAt, cod: 7, dod: 0.75, pickupEpoch: 0 });
    const out = await f.commit([it1]);
    expect(out.results[0]).toMatchObject({ status: 'applied', holderVerified: true, collectedSaved: true, pickupSaved: true, pickupResetCancelled: false });
    const row = await f.doc(H, it1.newTargetId);
    expect(row).toEqual(f.expectedRow(null, it1, it1.newTargetId));
    expect(row.isClosed).toBe(true);
    expect(row.closedAt).toBe(closedAt);
    const barcode = row.barcodes['0'];
    expect(await f.doc(C, getZoneDateKey(closedAt, 0))).toEqual({ [it1.registryKey]: collectedMarkValueOf(barcode) });
    expect(await f.doc(K, it1.scanDate)).toEqual(canon(buildPickupRecordFromSet({ [it1.registryKey]: getPickupPhoneKey(row) }, { revision: 1, epoch: 0 })));
    expect(await f.receipts(it1.opId)).toEqual(['_1', '_2', '_3', '_4', '_5', '_6', '_7', '_8'].map(step => it1.opId + step));

    const old = f.now - 10 * 86400000;
    const it2 = f.item({ birth: old, closedAt: old, pickupEpoch: 0 });
    const outOld = await f.commit([it2]);
    expect(outOld.results[0]).toMatchObject({ status: 'applied', collectedSaved: true, pickupSaved: true });
    expect(await f.doc(C, getZoneDateKey(old, 0))).toBeNull();
    expect((await f.doc(K, it2.scanDate)).pickedUpBarcodes).toEqual({ [it2.registryKey]: getPickupPhoneKey(await f.doc(H, it2.newTargetId)) });
    expect(await f.receipts(it2.opId)).not.toContain(it2.opId + '_7');
});

it('one RPC commits a 100-parcel mixed batch with exactly one coalesced Realtime broadcast', async () => {
    const f = await fixture();
    const items = Array.from({ length: 100 }, (_, index) => f.item({
        phone: '012000' + String(100 + index % 40).padStart(3, '0'), cod: 1 + (index % 5), dod: index % 2 ? 0.5 : 0, birth: f.now - 3600000 + index,
        ...(index % 2 ? { closedAt: f.now - 60000, pickupEpoch: 0 } : {})
    }));
    await c.query('delete from realtime.messages');
    const started = performance.now();
    const out = await f.commit(items);
    const elapsedMs = Math.round(performance.now() - started);
    evidence.push({ scenario: '100-parcel batch', elapsedMs, seqAdvance: out.seq - out.startSeq, docs: out.docs.length });
    expect(out.results.map((r: any) => r.status)).toEqual(Array(100).fill('applied'));
    expect(out.results.filter((r: any) => r.merged).length).toBeGreaterThan(0);
    const messages = (await c.query("select topic, payload from realtime.messages where extension='broadcast'")).rows;
    expect(messages).toEqual([{ topic: 'zoe:' + f.tenant, payload: { seq: out.seq } }]);
    const day = items[0].scanDate;
    const daily = await f.doc(D, day);
    expect(daily.totalCount).toBe(100);
    expect(daily.codDollar).toBeCloseTo(items.reduce((sum, it) => sum + it.cod, 0), 6);
    expect(daily.dodDollar).toBeCloseTo(items.reduce((sum, it) => sum + it.dod, 0), 6);
    expect((await f.doc(K, day)).packagesPickedUp).toBe(50);
    expect(Object.keys(await f.doc(C, getZoneDateKey(f.now - 60000, 0)))).toHaveLength(50);
    const holders = await f.rows(H);
    expect(holders.reduce((sum: number, row: any) => sum + Object.keys(row.value.barcodes).length, 0)).toBe(100);
    expect(out.docs.find((d: any) => d.r === P && d.v !== null)).toBeUndefined();
}, 120000);

it('merges by phone, scan date and closed state, never merges open into closed and never merges the no-phone placeholder', async () => {
    const f = await fixture();
    const phone = '012000211';
    const a = f.item({ phone, code: 'MERGE_A' });
    const outA = await f.commit([a]);
    const rowA = await f.doc(H, a.newTargetId);
    const b = f.item({ phone, code: 'MERGE_B', birth: a.birth + 5 });
    const outB = await f.commit([b]);
    expect(outB.results[0]).toMatchObject({ status: 'applied', merged: true, targetId: a.newTargetId });
    expect(await f.doc(H, a.newTargetId)).toEqual(f.expectedRow(rowA, b, a.newTargetId));
    expect(await f.doc(H, b.newTargetId)).toBeNull();
    const closedAt = f.now - 500;
    const cItem = f.item({ phone, code: 'MERGE_C', closedAt, pickupEpoch: 0 });
    const outC = await f.commit([cItem]);
    expect(outC.results[0]).toMatchObject({ status: 'applied', merged: false, targetId: cItem.newTargetId });
    const rowC = await f.doc(H, cItem.newTargetId);
    const dItem = f.item({ phone, code: 'MERGE_D', closedAt: closedAt + 1, pickupEpoch: 0 });
    expect((await f.commit([dItem])).results[0]).toMatchObject({ merged: true, targetId: cItem.newTargetId });
    expect(await f.doc(H, cItem.newTargetId)).toEqual(f.expectedRow(rowC, dItem, cItem.newTargetId));
    const eItem = f.item({ phone, code: 'MERGE_E' });
    expect((await f.commit([eItem])).results[0]).toMatchObject({ merged: true, targetId: a.newTargetId });
    const n1 = f.item({ phone: NO_PHONE, code: 'MERGE_N1' }), n2 = f.item({ phone: NO_PHONE, code: 'MERGE_N2' });
    const outN = await f.commit([n1, n2]);
    expect(outN.results.map((r: any) => [r.merged, r.targetId])).toEqual([[false, n1.newTargetId], [false, n2.newTargetId]]);
    const closedOnly = f.item({ phone: '012000299', code: 'MERGE_CLOSED_ONLY', closedAt, pickupEpoch: 0 });
    await f.commit([closedOnly]);
    const openAfter = f.item({ phone: '012000299', code: 'MERGE_OPEN_AFTER' });
    expect((await f.commit([openAfter])).results[0]).toMatchObject({ merged: false, targetId: openAfter.newTargetId });
    expect(outA.results[0].merged).toBe(false);
});

it('refuses duplicates from the registry, from history or trash holders, and within one batch without writing', async () => {
    const f = await fixture();
    const first = f.item({ code: 'DUP_ONE' });
    await f.commit([first]);
    const again = f.item({ code: 'DUP_ONE' });
    const seqBefore = await f.seq();
    expect((await f.commit([again])).results[0]).toMatchObject({ opId: again.opId, status: 'taken', reason: 'registry' });
    expect(await f.doc(O, again.opId)).toBeNull();
    await f.admin({ [T + '/trash_dup']: { id: 'trash_dup', phone: '012000311', scanDate: first.scanDate, createdAt: f.now, trashReason: 'delete', count: 1,
        barcodes: [{ code: 'DUP_TRASH', cod: 1, dod: 0, isClosed: false, createdAt: f.now }] } });
    const trashed = f.item({ code: 'DUP_TRASH' });
    expect((await f.commit([trashed])).results[0]).toMatchObject({ status: 'taken', reason: 'holder' });
    expect(await f.doc(R, 'DUP_TRASH')).toBeNull();
    const x1 = f.item({ code: 'DUP_BATCH' }), x2 = f.item({ code: 'DUP_BATCH' });
    const out = await f.commit([x1, x2, { ...f.item({ code: 'DUP_SAME_OP' }), opId: x1.opId }]);
    expect(out.results.map((r: any) => r.status)).toEqual(['applied', 'duplicate_in_batch', 'duplicate_in_batch']);
    expect(await f.doc(O, x2.opId)).toBeNull();
    expect(await f.seq()).toBeGreaterThan(seqBefore);
});

it('returns busy for active merge targets instead of creating a second row, while a settled price marker still merges', async () => {
    const f = await fixture();
    const day = getZoneDateKey(f.now, 0);
    const base = (id: string, phone: string, extra: any = {}, barcodeExtra: any = {}) => ({ id, phone, scanDate: day, createdAt: f.now - 5000, count: 1, cod: 1, dod: 0,
        price: 1, isClosed: false, isCalled: false, time: '08:00:00 (' + day + ')', barcode: 'SEED_' + id,
        barcodes: [{ code: 'SEED_' + id, cod: 1, dod: 0, isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: f.now - 5000, ...barcodeExtra }], ...extra });
    const price = (phase: string, outcome?: string) => ({ token: 'price_' + 'a'.repeat(32), actorUid: f.uid, code: 'SEED_x', slot: '0', birth: f.now - 5000,
        rowBirth: f.now - 5000, scanDate: day, priorCod: 1, priorDod: 0, wantCod: 2, wantDod: 0, phase, ...(outcome ? { outcome } : {}) });
    const cases: Array<[string, any, any]> = [
        ['scanPending', { scanPending: { intent: newOp(), actorUid: f.uid, code: 'SEED_x', birth: f.now, slot: '0', payloadHash: 'f'.repeat(64) } }, {}],
        ['clearClaim', { clearClaim: { token: 'clear_x', at: f.now } }, {}],
        ['restoreClaimId', { restoreClaimId: 'trash_x', restoreClaimToken: 'tok_x' }, {}],
        ['pricePending admitted', { pricePending: price('admitted') }, {}],
        ['barcode trashClaim', {}, { trashClaim: 'claim_x', trashClaimAt: f.now }]
    ];
    for (const [index, [label, extra, barcodeExtra]] of cases.entries()) {
        const phone = '01200040' + index;
        await f.admin({ [H + '/busy_' + index]: base('busy_' + index, phone, extra, barcodeExtra) });
        const it1 = f.item({ phone, code: 'BUSY_' + index });
        const out = await f.commit([it1]);
        expect(out.results[0], label).toMatchObject({ status: 'busy', reason: 'row_active' });
        expect((await f.rows(H)).filter((row: any) => row.value.phone === phone), label).toHaveLength(1);
        expect(await f.doc(R, it1.registryKey), label).toBeNull();
        expect(await f.doc(O, it1.opId), label).toBeNull();
        expect(out.docs, label).toEqual([]);
    }
    const settledPhone = '012000499';
    await f.admin({ [H + '/settled']: base('settled', settledPhone, { pricePending: price('settled', 'committed') }) });
    const prior = await f.doc(H, 'settled');
    const merge = f.item({ phone: settledPhone, code: 'BUSY_SETTLED' });
    expect((await f.commit([merge])).results[0]).toMatchObject({ status: 'applied', merged: true, targetId: 'settled' });
    expect(await f.doc(H, 'settled')).toEqual(f.expectedRow(prior, merge, 'settled'));
});

it('replays a committed operation from live server state and refuses a changed payload as a conflict', async () => {
    const f = await fixture();
    const closedAt = f.now - 2000;
    const it1 = f.item({ closedAt, pickupEpoch: 0 });
    await f.commit([it1]);
    const seqBefore = await f.seq();
    const replay = await f.commit([it1]);
    expect(replay.results[0]).toMatchObject({ status: 'replayed', replayed: true, targetId: it1.newTargetId, holderVerified: true, collectedSaved: true, pickupSaved: true });
    expect(replay.docs).toEqual([]);
    expect(replay.seq).toBe(seqBefore);
    const day = getZoneDateKey(closedAt, 0);
    await f.admin({ [C + '/' + day]: { OTHER_KEY: { c: 1, d: 0 } } });
    expect((await f.commit([it1])).results[0]).toMatchObject({ status: 'replayed', collectedSaved: false, pickupSaved: true, holderVerified: true });
    expect(await f.doc(C, day)).toEqual({ OTHER_KEY: { c: 1, d: 0 } });
    const phoneChanged = { ...it1, phone: '012000999', payloadHash: payloadHash('012000999', it1.locker, closedAt) };
    expect((await f.commit([phoneChanged])).results[0]).toMatchObject({ status: 'conflict', reason: 'payload' });
    expect((await f.commit([{ ...it1, cod: 4 }])).results[0]).toMatchObject({ status: 'conflict', reason: 'base' });
    expect(await f.seq()).toBe(seqBefore + 1);
});

it('a newer pickup Reset epoch cancels only the pickup addition and keeps the committed parcel, money and collected leaf', async () => {
    const f = await fixture();
    const closedAt = f.now - 3000;
    const day = getZoneDateKey(f.now, 0);
    const resetDoc = { pickupRevision: 3, pickupResetEpoch: 2, packagesPickedUp: 0 };
    await f.admin({ [K + '/' + day]: resetDoc });
    const stale = f.item({ closedAt, pickupEpoch: 1, cod: 2, dod: 0 });
    const out = await f.commit([stale]);
    expect(out.results[0]).toMatchObject({ status: 'applied', pickupResetCancelled: true, pickupSaved: true, collectedSaved: true, holderVerified: true });
    expect(await f.doc(K, day)).toEqual(resetDoc);
    expect(await f.doc(H, stale.newTargetId)).not.toBeNull();
    expect(await f.doc(D, day)).toEqual({ codDollar: 2, dodDollar: 0, totalCount: 1 });
    expect((await f.doc(C, getZoneDateKey(closedAt, 0)))?.[stale.registryKey]).toEqual({ c: 2, d: 0 });
    expect(await f.receipts(stale.opId)).not.toContain(stale.opId + '_8');
    const current = f.item({ closedAt, pickupEpoch: 2, phone: '012000577' });
    expect((await f.commit([current])).results[0]).toMatchObject({ pickupResetCancelled: false, pickupSaved: true });
    const record = await f.doc(K, day);
    expect(record).toMatchObject({ pickupRevision: 4, pickupResetEpoch: 2, packagesPickedUp: 1, pickedUpBarcodes: { [current.registryKey]: '012000577' } });
});

it('resumes an operation a legacy client admitted and claimed, finishing from the prepare step without a second claim', async () => {
    const f = await fixture();
    const it1 = f.item();
    const base = { v: 2, id: it1.opId, actorUid: f.uid, scope: f.scope, code: it1.code, registryKey: it1.registryKey, birth: it1.birth, scanDate: it1.scanDate,
        month: it1.scanDate.slice(0, 7), cod: it1.cod, dod: it1.dod, count: 1, monthToken: 'op_m' + it1.opId.slice(5), phase: 'admitted' };
    const legacy = async (opIdText: string, ops: any[]) => {
        const result = await PG.as(c, f.who, 'select public.zoe_write_v2($1,$2,$3::jsonb) as r', [f.tenant, opIdText, JSON.stringify(ops)]);
        expect(result.error).toBeUndefined();
        expect(result.rows[0].r.ok).toBe(true);
    };
    await legacy('legacy_admit_' + randomBytes(6).toString('hex'), [{ k: 'set', p: [O, it1.opId], v: base }, { k: 'set', p: [P, it1.opId], v: f.uid }]);
    await legacy('legacy_claim_' + randomBytes(6).toString('hex'), [{ k: 'set', p: [R, it1.registryKey], v: { v: 2, intent: it1.opId, actorUid: f.uid, birth: it1.birth } }]);
    const out = await f.commit([it1]);
    expect(out.results[0]).toMatchObject({ status: 'applied', holderVerified: true });
    expect((await f.doc(O, it1.opId)).phase).toBe('committed');
    expect(await f.doc(P, it1.opId)).toBeNull();
    expect(await f.receipts(it1.opId)).toEqual(['_3', '_4', '_5', '_6'].map(step => it1.opId + step));
    expect((await f.rows(H)).filter((row: any) => Object.values(row.value.barcodes).some((b: any) => b.code === it1.code))).toHaveLength(1);
    const foreign = f.item();
    await legacy('legacy_admit_' + randomBytes(6).toString('hex'), [{ k: 'set', p: [O, foreign.opId], v: { ...base, id: foreign.opId, code: foreign.code,
        registryKey: foreign.registryKey, birth: foreign.birth, monthToken: 'op_m' + foreign.opId.slice(5) } }, { k: 'set', p: [P, foreign.opId], v: f.uid }]);
    await f.admin({ [R + '/' + foreign.registryKey]: true });
    expect((await f.commit([foreign])).results[0]).toMatchObject({ status: 'in_progress' });
});

it('a scan recovery fence (admitted, then cancelled) stops the same request that arrives late; one that lands in between is saved once and the cancel is refused', async () => {
    const f = await fixture();
    const write = async (ops: any[]) => PG.as(c, f.who, 'select public.zoe_write_v2($1,$2,$3::jsonb) as r', [f.tenant, 'fence_' + randomBytes(8).toString('hex'), JSON.stringify(ops)]);
    const admitted = (it: any) => ({ v: 2, id: it.opId, actorUid: f.uid, scope: f.scope, code: it.code, registryKey: it.registryKey, birth: it.birth, scanDate: it.scanDate,
        month: it.scanDate.slice(0, 7), cod: it.cod, dod: it.dod, count: 1, monthToken: 'op_m' + it.opId.slice(5), phase: 'admitted' });
    const admit = (it: any) => write([{ k: 'set', p: [O, it.opId], v: admitted(it) }, { k: 'set', p: [P, it.opId], v: f.uid }]);
    const cancel = (it: any) => write([{ k: 'set', p: [O, it.opId], v: { ...admitted(it), phase: 'cancelled' } }, { k: 'set', p: [P, it.opId], v: null }]);
    const late = f.item();
    for (const step of [admit, cancel]) { const out = await step(late); expect(out.error).toBeUndefined(); expect(out.rows[0].r.ok).toBe(true); }
    expect((await f.doc(O, late.opId)).phase).toBe('cancelled');
    expect((await f.commit([late])).results[0]).toMatchObject({ opId: late.opId, status: 'cancelled' });
    for (const root of [H, D, M, R, P]) expect(await f.rows(root)).toEqual([]);
    const again = { ...late, opId: newOp(), newTargetId: newTarget() };
    expect((await f.commit([again])).results[0]).toMatchObject({ status: 'applied' });
    const between = f.item();
    expect((await admit(between)).rows[0].r.ok).toBe(true);
    expect((await f.commit([between])).results[0]).toMatchObject({ opId: between.opId, status: 'applied', holderVerified: true });
    const refused = await cancel(between);
    expect(refused.error || refused.rows[0].r.ok !== true).toBeTruthy();
    expect((await f.doc(O, between.opId)).phase).toBe('committed');
    expect((await admit(between)).error).toBeTruthy();
    expect((await f.commit([between])).results[0]).toMatchObject({ status: 'replayed' });
    expect((await f.doc(D, late.scanDate)).totalCount).toBe(2);
});

it('ledger guards hold before admission and a mid-flight rules refusal rolls back every partial step of only that item', async () => {
    const f = await fixture();
    const base = f.item();
    const month = base.scanDate.slice(0, 7);
    const later = (n: number) => { const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
    await f.admin({ [M + '/' + later(1)]: { codDollar: 0, dodDollar: 0, totalCount: 0 }, [M + '/' + later(2)]: { codDollar: 0, dodDollar: 0, totalCount: 0 },
        [M + '/' + later(3)]: { codDollar: 0, dodDollar: 0, totalCount: 0 } });
    const seqHeld = await f.seq();
    const out = await f.commit([base]);
    expect(out.results[0]).toMatchObject({ status: 'held', reason: 'month_not_kept' });
    expect([await f.doc(O, base.opId), await f.doc(P, base.opId), await f.doc(R, base.registryKey)]).toEqual([null, null, null]);
    expect(await f.seq()).toBe(seqHeld);

    const g = await fixture();
    const capped = g.item({ cod: 5 });
    await g.admin({ [D + '/' + capped.scanDate]: { codDollar: 268435455, dodDollar: 0, totalCount: 1 } });
    expect((await g.commit([capped])).results[0]).toMatchObject({ status: 'held', reason: 'daily_bucket_cap' });
    const monthCap = g.item({ cod: 5, birth: g.now + 86400000 * 0, scanDate: capped.scanDate, code: 'MONTH_CAP' });
    await g.admin({ [D + '/' + capped.scanDate]: null, [M + '/' + capped.scanDate.slice(0, 7)]: { codDollar: 268435455, dodDollar: 0, totalCount: 1 } });
    expect((await g.commit([monthCap])).results[0]).toMatchObject({ status: 'held', reason: 'monthly_bucket_cap' });
    expect([await g.doc(O, monthCap.opId), await g.doc(R, monthCap.registryKey)]).toEqual([null, null]);

    const h = await fixture();
    const day = getZoneDateKey(h.now, 0);
    await h.admin({ [H + '/junk']: { id: 'junk', phone: '012000611', scanDate: day, createdAt: h.now - 1000, count: 1, cod: 1, dod: 0, price: 1, isClosed: false,
        legacyJunkField: 1, barcodes: [{ code: 'JUNK_SEED', cod: 1, dod: 0, isClosed: false, createdAt: h.now - 1000 }] } });
    const okA = h.item({ code: 'ROLL_A' }), bad = h.item({ phone: '012000611', code: 'ROLL_BAD' }), okC = h.item({ code: 'ROLL_C', phone: '012000622' });
    await c.query('delete from realtime.messages');
    const mixed = await h.commit([okA, bad, okC]);
    expect(mixed.results.map((r: any) => r.status)).toEqual(['applied', 'failed', 'applied']);
    expect(mixed.results[1].code).toBe('42501');
    expect([await h.doc(O, bad.opId), await h.doc(P, bad.opId), await h.doc(R, bad.registryKey)]).toEqual([null, null, null]);
    expect(await h.receipts(bad.opId)).toEqual([]);
    expect((await h.doc(H, 'junk')).barcodes).toEqual({ 0: { code: 'JUNK_SEED', cod: 1, dod: 0, isClosed: false, createdAt: h.now - 1000 } });
    expect(await h.doc(D, day)).toEqual({ codDollar: 6, dodDollar: 2, totalCount: 2 });
    expect(mixed.docs.some((d: any) => d.k === bad.opId || d.k === bad.registryKey)).toBe(false);
    expect((await c.query("select count(*)::int as n from realtime.messages where topic=$1", ['zoe:' + h.tenant])).rows[0].n).toBe(1);
});

it('authorization: anon, service_role, cross-tenant, revoked sessions and tampered items are refused', async () => {
    const f = await fixture();
    const other = await fixture();
    const it1 = f.item();
    for (const role of ['anon', 'service_role']) {
        const result = await f.call([it1], { role });
        expect(PG.denied(result), role).toBe(true);
    }
    const cross = await f.call([it1], f.who, other.tenant);
    expect(cross.error?.code).toBe('PT409');
    const sid = f.who.extra.session_id;
    const revokedWho = { ...f.who, extra: { session_id: (await c.query('insert into auth.sessions(id,user_id,created_at) values(gen_random_uuid(),$1,now()) returning id', [f.uid])).rows[0].id } };
    await c.query('delete from auth.sessions where id=$1', [revokedWho.extra.session_id]);
    const revoked = await f.call([it1], revokedWho);
    expect(revoked.error?.code).toBe('PT401');
    expect(sid).toBeTruthy();
    const tampered: Array<[string, any]> = [
        ['registryKey', { registryKey: 'OTHER_KEY' }], ['payloadHash', { payloadHash: 'a'.repeat(64) }], ['money', { cod: 1.005 }],
        ['money', { cod: 268435457 }], ['money', { dod: -1 }], ['scanDate', { scanDate: '2026-02-30' }], ['closedAt', { closed: true }],
        ['shape', { extra: 1 }], ['opId', { opId: 'scan_ZZ' }], ['text', { newTargetId: 'bad/target' }], ['birth', { birth: 1.5 }]
    ];
    for (const [reason, change] of tampered) {
        const out = await f.commit([{ ...f.item(), ...change }]);
        expect(out.results[0], reason).toMatchObject({ status: 'bad_request', reason });
        expect(out.docs, reason).toEqual([]);
    }
    expect((await f.call(Array.from({ length: 101 }, () => f.item()))).error?.code).toBe('22023');
    expect((await f.call([])).error?.code).toBe('22023');
    const grants = (await c.query(`select n.nspname || '.' || p.proname as name, p.prosecdef as definer,
        array(select r from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r, p.oid, 'EXECUTE') order by 1)::text[] as exec
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname like 'zoe_scan_%' order by 1`)).rows;
    expect(grants.filter((row: any) => row.exec.length)).toEqual([
        { name: 'public.zoe_scan_commit_v3', definer: false, exec: ['authenticated'] }
    ]);
});
