import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { stagedScanRow } from '../../../../ZoeW/src/services/scan-operation';
import { canonicalBarcodeRegistryKey } from '../../../../ZoeW/src/domain/barcode-key';
import { collectedMarkValueOf } from '../../../../ZoeW/src/domain/collected';
import { cleanupPartialTrashId } from '../../../../ZoeW/src/domain/cleanup';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { expectedPickupCleanup } from './helpers/pickup-cleanup-expected';

// ⛔ PostgreSQL 17 ពិត + migration ទាំងអស់របស់ repo ៖
//   ១. zoe_scan_commit_v2 សរសេរម៉ោង Sign ZTO (ztoSignedAt · ztoSignedExact) លើ barcode born-closed ក្នុងការហៅតែមួយ (ជំហាន _9 តាម zoe_apply)
//      ដូច្នេះការសម្អាត Palm ២ ម៉ោងមិនរង់ចាំ syncZtoFinalMarks() ម្តង ២០ ធាតុ · v1 នៅបដិសេធ field ថ្មី (client ដកវាចេញពេល fallback)។
//   ២. zoe_pickup_cleanup_v1 ផ្លាស់កញ្ចប់ «យករួច» ទៅធុងសំរាមក្នុងការហៅតែមួយ ៖ លទ្ធផលស្មើ expectedPickupCleanup() (helper ផ្ទៀងជាមួយ
//      claimAndCleanupItem ពិតក្នុង pickup-cleanup-batch.test.ts) · ជ្រើស barcode ដោយនាឡិកា server · កញ្ចប់ដែលមិនត្រូវ ➜ មិនសរសេរអ្វីទាំងអស់។
const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const H = 'zoew_scan_history_cod_dod', T = 'zoew_recently_deleted_cod_dod', C = 'zoew_daily_collected_cod_dod', X = 'zoew_trash_consumptions';
const HOUR = 3600000;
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
const newScanOp = () => 'scan_' + randomBytes(16).toString('hex');
const newPickupOp = () => 'pc_' + randomBytes(16).toString('hex');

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
    if (process.env.SB_PICKUP_CLEANUP_EVIDENCE_FILE) fs.writeFileSync(process.env.SB_PICKUP_CLEANUP_EVIDENCE_FILE, JSON.stringify({ postgres: PG.pgBin?.version, evidence,
        limits: ['Local actual PostgreSQL 17 with the repository migrations; JWT claims and Realtime are local shims.', 'No hosted Supabase, ZTO or customer data used.'] }, null, 2) + '\n');
    if (c) await c.end();
    PG.stop();
});

async function fixture() {
    const name = 'pickup_cleanup_' + (++serial);
    const tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values($1,$2,now()+interval '1 day') returning id", [name, 'PC' + serial])).rows[0].id;
    const uid = await PG.makeAuthUser(c, name + '@users.zoew.invalid');
    await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, name]);
    const who = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
    const scope = 'https://pickup-cleanup.supabase.co#' + tenant;
    const now = Date.now();
    const rpc = async (fn: string, items: any[], actor: any = who, expected: string = tenant) =>
        PG.as(c, actor, 'select public.' + fn + '($1,$2::jsonb) as r', [expected, JSON.stringify(items)]);
    const ok = async (fn: string, items: any[]) => {
        const result = await rpc(fn, items);
        expect(result.error).toBeUndefined();
        return result.rows[0].r;
    };
    const admin = async (updates: Record<string, any>) => {
        const ops = Object.entries(updates).map(([p, v]) => ({ k: 'set', p: p.split('/'), v }));
        const result = await PG.as(c, { role: 'service_role' }, 'select public.zoe_admin_write($1,$2,$3::jsonb) as r', [tenant, 'seed_pickup_' + randomBytes(8).toString('hex'), JSON.stringify(ops)]);
        expect(result.error).toBeUndefined();
    };
    const doc = async (root: string, key: string) =>
        (await c.query('select value from public.zoe_docs where tenant_id=$1 and root=$2 and key=$3', [tenant, root, key])).rows[0]?.value ?? null;
    const seq = async () => Number((await c.query('select seq from public.zoe_tenant_state where tenant_id=$1', [tenant])).rows[0]?.seq ?? 0);
    const scanItem = (over: any = {}) => {
        const birth = over.birth ?? now - 3 * 86400000;
        const closedAt = over.closedAt ?? 0;
        const phone = over.phone ?? '012000' + String(serial).padStart(3, '0');
        const code = over.code ?? 'PS' + serial + '_' + randomBytes(4).toString('hex').toUpperCase();
        return { opId: newScanOp(), scope, code, registryKey: canonicalBarcodeRegistryKey(code), birth, cod: 3, dod: 1, closed: closedAt > 0, closedAt,
            scanDate: getZoneDateKey(birth, 0), phone, locker: 'N/A', newTargetId: 'row_' + randomBytes(6).toString('hex'),
            payloadHash: payloadHash(phone, 'N/A', closedAt), pickupEpoch: closedAt > 0 ? 0 : undefined, ...over };
    };
    const barcode = (code: string, over: any = {}) => ({ code, cod: 2.5, dod: 0.5, locker: 'N/A', isClosed: true, isDeducted: false, isFromDeletion: false,
        createdAt: now - 2 * 86400000, time: '09:00:00 (' + getZoneDateKey(now - 2 * 86400000, 0) + ')', closedAt: now - 3 * HOUR, ...over });
    const row = (id: string, barcodes: any[], over: any = {}) => {
        const cod = Math.round(barcodes.reduce((s, b) => s + b.cod, 0) * 100) / 100;
        const dod = Math.round(barcodes.reduce((s, b) => s + b.dod, 0) * 100) / 100;
        const closed = barcodes.every((b) => b.isClosed);
        return { id, phone: '012000' + String(serial).padStart(3, '0'), scanDate: getZoneDateKey(now - 2 * 86400000, 0), createdAt: now - 2 * 86400000,
            time: '09:00:00 (' + getZoneDateKey(now - 2 * 86400000, 0) + ')', locker: 'N/A', isCalled: false, count: barcodes.length, cod, dod,
            price: Math.round((cod + dod) * 100) / 100, barcode: barcodes[0].code, isClosed: closed,
            ...(closed ? { closedAt: Math.max(...barcodes.map((b) => b.closedAt || 0)) } : {}), barcodes, ...over };
    };
    const collect = async (codes: any[]) => {
        const byDay: Record<string, any> = {};
        for (const b of codes) {
            const day = getZoneDateKey(b.closedAt, 0);
            byDay[day] = { ...(byDay[day] || (await doc(C, day)) || {}), [canonicalBarcodeRegistryKey(b.code)]: collectedMarkValueOf(b) };
        }
        await admin(Object.fromEntries(Object.entries(byDay).map(([day, value]) => [C + '/' + day, value])));
    };
    const pickup = (itemId: string, mode: string, codes: string[], trashId = itemId, over: any = {}) => ({ opId: newPickupOp(), itemId, mode, codes, trashId, ...over });
    return { tenant, uid, who, scope, now, rpc, ok, admin, doc, seq, scanItem, barcode, row, collect, pickup };
}

it('v2 stamps the exact ZTO Sign time on a born-closed import in the same call, an observed time without the exact flag, and v1 still refuses the sign fields', async () => {
    const f = await fixture();
    const closedAt = f.now - 60000;
    const exactAt = f.now - 5 * HOUR;
    const exact = f.scanItem({ closedAt, signedAt: exactAt, signedExact: true });
    const observed = f.scanItem({ closedAt, signedAt: f.now - 1000, signedExact: false, phone: '012000777' });
    const out = await f.ok('zoe_scan_commit_v2', [exact, observed]);
    expect(out.results.map((r: any) => [r.status, r.signSaved])).toEqual([['applied', true], ['applied', true]]);
    const exactRow = await f.doc(H, exact.newTargetId);
    const expected = stagedScanRow(null, { id: exact.opId, actorUid: f.uid, code: exact.code, birth: exact.birth, scanDate: exact.scanDate,
        cod: exact.cod, dod: exact.dod, targetId: exact.newTargetId, payloadHash: exact.payloadHash } as any, exact.phone, 'N/A', closedAt);
    delete expected.scanPending;
    expected.barcodes[0].ztoSignedAt = exactAt;
    expected.barcodes[0].ztoSignedExact = true;
    expect(exactRow).toEqual(canon(expected));
    const observedBarcode = (await f.doc(H, observed.newTargetId)).barcodes['0'];
    expect(observedBarcode.ztoSignedAt).toBe(observed.signedAt);
    expect(observedBarcode).not.toHaveProperty('ztoSignedExact');
    const receipts = (await c.query("select op_id from public.zoe_ops where tenant_id=$1 and op_id like $2 order by op_id", [f.tenant, exact.opId + '%'])).rows.map((r: any) => r.op_id);
    expect(receipts).toEqual(['_1', '_2', '_3', '_4', '_5', '_6', '_7', '_8', '_9'].map((step) => exact.opId + step));
    const plain = f.scanItem({ closedAt, phone: '012000778' });
    delete plain.pickupEpoch;
    const plainOut = await f.ok('zoe_scan_commit_v2', [plain]);
    expect(plainOut.results[0].status).toBe('applied');
    expect(plainOut.results[0]).not.toHaveProperty('signSaved');
    expect((await f.doc(H, plain.newTargetId)).barcodes['0']).not.toHaveProperty('ztoSignedAt');
    const legacy = await f.ok('zoe_scan_commit_v1', [f.scanItem({ closedAt, signedAt: exactAt, signedExact: true, phone: '012000779' })]);
    expect(legacy.results[0]).toMatchObject({ status: 'bad_request', reason: 'shape' });
    evidence.push({ scenario: 'sign at import', receipts: receipts.length });
});

it('v2 refuses a sign stamp on an open parcel or a non-integer stamp before any write, and never writes a stamp from the future', async () => {
    const f = await fixture();
    const seqBefore = await f.seq();
    const open = await f.ok('zoe_scan_commit_v2', [f.scanItem({ signedAt: f.now - HOUR })]);
    expect(open.results[0]).toMatchObject({ status: 'bad_request', reason: 'signedAt' });
    const fraction = await f.ok('zoe_scan_commit_v2', [f.scanItem({ closedAt: f.now - 1000, signedAt: 1.5 })]);
    expect(fraction.results[0]).toMatchObject({ status: 'bad_request', reason: 'signedAt' });
    const flag = await f.ok('zoe_scan_commit_v2', [f.scanItem({ closedAt: f.now - 1000, signedAt: f.now - HOUR, signedExact: 'yes' })]);
    expect(flag.results[0]).toMatchObject({ status: 'bad_request', reason: 'signedAt' });
    expect(await f.seq()).toBe(seqBefore);
    const future = f.scanItem({ closedAt: f.now - 1000, signedAt: f.now + 3600000, signedExact: true });
    const out = await f.ok('zoe_scan_commit_v2', [future]);
    expect(out.results[0]).toMatchObject({ status: 'applied', signSaved: false, holderVerified: true, collectedSaved: true, pickupSaved: true });
    expect((await f.doc(H, future.newTargetId)).barcodes['0']).not.toHaveProperty('ztoSignedAt');
});

it('pickup cleanup moves a whole Palm row to trash exactly like the client cleanup, through rules, in one call', async () => {
    const f = await fixture();
    const signedAt = f.now - 3 * HOUR;
    const barcodes = [f.barcode('PW_A', { ztoSignedAt: signedAt, ztoSignedExact: true }), f.barcode('PW_B', { ztoSignedAt: signedAt - 1000 })];
    const source = f.row('palm_whole', barcodes);
    await f.admin({ [H + '/palm_whole']: source });
    await f.collect(barcodes);
    const before = await f.doc(H, 'palm_whole');
    const out = await f.ok('zoe_pickup_cleanup_v1', [f.pickup('palm_whole', 'palm', ['PW_A', 'PW_B'])]);
    const result = out.results[0];
    expect(result).toMatchObject({ status: 'applied', itemId: 'palm_whole', trashId: 'palm_whole', whole: true, codes: ['PW_A', 'PW_B'], trashGeneration: 1 });
    const expected = expectedPickupCleanup(before, ['PW_A', 'PW_B'], 'palm_whole', result.deletedAt, 'palm');
    expect(await f.doc(H, 'palm_whole')).toBeNull();
    expect(await f.doc(T, 'palm_whole')).toEqual(canon(expected.trash));
    expect((await f.doc(T, 'palm_whole')).restoreBlocked).toBe(true);
    expect(out.docs.map((d: any) => d.r + '/' + d.k).sort()).toEqual([H + '/palm_whole', T + '/palm_whole'].sort());
    expect(result.deletedAt).toBeGreaterThanOrEqual(f.now);
});

it('pickup cleanup moves only the ripe barcodes of a mixed Cookie row under the client partial id and recomputes the remaining row', async () => {
    const f = await fixture();
    const barcodes = [f.barcode('PC_A', { cod: 1.1, dod: 0.2 }), f.barcode('PC_B', { isClosed: false, closedAt: undefined, cod: 4, dod: 0 }),
        f.barcode('PC_C', { cod: 2.2, dod: 0.1, closedAt: f.now - 30 * 60000 })];
    barcodes[1] = Object.fromEntries(Object.entries(barcodes[1]).filter(([, v]) => v !== undefined));
    const source = f.row('cookie_mixed', barcodes);
    await f.admin({ [H + '/cookie_mixed']: source });
    const before = await f.doc(H, 'cookie_mixed');
    const partialId = cleanupPartialTrashId('cookie_mixed', 'close', { ...before, barcodes: [before.barcodes['0']] });
    const out = await f.ok('zoe_pickup_cleanup_v1', [f.pickup('cookie_mixed', 'cookie', ['PC_A'], partialId)]);
    const result = out.results[0];
    expect(result).toMatchObject({ status: 'applied', trashId: partialId, whole: false, codes: ['PC_A'] });
    const expected = expectedPickupCleanup(before, ['PC_A'], partialId, result.deletedAt, 'cookie');
    expect(await f.doc(T, partialId)).toEqual(canon(expected.trash));
    expect(await f.doc(H, 'cookie_mixed')).toEqual(canon(expected.history));
    expect((await f.doc(T, partialId)).restoreBlocked).toBeUndefined();
    const local = f.row('local_closed_left', [f.barcode('PL_A'), f.barcode('PL_B', { closedAt: f.now - 10 * 60000 })]);
    await f.admin({ [H + '/local_closed_left']: local });
    const localBefore = await f.doc(H, 'local_closed_left');
    const localId = cleanupPartialTrashId('local_closed_left', 'close', { ...localBefore, barcodes: [localBefore.barcodes['0']] });
    const localOut = await f.ok('zoe_pickup_cleanup_v1', [f.pickup('local_closed_left', 'local', ['PL_A'], localId)]);
    const localExpected = expectedPickupCleanup(localBefore, ['PL_A'], localId, localOut.results[0].deletedAt, 'local');
    expect(await f.doc(H, 'local_closed_left')).toEqual(canon(localExpected.history));
    expect((await f.doc(H, 'local_closed_left')).closedAt).toBe(localBefore.closedAt);
});

it('pickup cleanup of a closed row whose newest barcode leaves stamps the remaining row with its own latest close, like the client', async () => {
    const f = await fixture();
    const held = f.barcode('PH_A', { closedAt: f.now - 5 * HOUR, trashClaim: 'tc_other_device_live', trashClaimAt: f.now - 60000 });
    const source = f.row('cookie_held', [held, f.barcode('PH_B', { closedAt: f.now - 3 * HOUR })]);
    await f.admin({ [H + '/cookie_held']: source });
    const before = await f.doc(H, 'cookie_held');
    expect(before.closedAt).toBe(f.now - 3 * HOUR);
    const partialId = cleanupPartialTrashId('cookie_held', 'close', { ...before, barcodes: [before.barcodes['1']] });
    const out = await f.ok('zoe_pickup_cleanup_v1', [f.pickup('cookie_held', 'cookie', ['PH_B'], partialId)]);
    const result = out.results[0];
    expect(result).toMatchObject({ status: 'applied', trashId: partialId, whole: false, codes: ['PH_B'] });
    const expected = expectedPickupCleanup(before, ['PH_B'], partialId, result.deletedAt, 'cookie');
    const left = await f.doc(H, 'cookie_held');
    expect(left.closedAt).toBe(f.now - 5 * HOUR);
    expect(left).toEqual(canon(expected.history));
    expect((await f.doc(T, partialId)).closedAt).toBe(f.now - 3 * HOUR);
});

it('pickup cleanup writes nothing for a changed selection, an unripe Palm sign, a live foreign claim, a missing collected leaf, busy rows, a taken or consumed slot; takes over a stale claim and replays idempotently', async () => {
    const f = await fixture();
    const signed = f.now - 3 * HOUR;
    await f.admin({
        [H + '/changed']: f.row('changed', [f.barcode('CH_A', { ztoSignedAt: signed }), f.barcode('CH_B', { ztoSignedAt: signed })]),
        [H + '/young']: f.row('young', [f.barcode('YG_A', { ztoSignedAt: f.now - HOUR })]),
        [H + '/claimed']: f.row('claimed', [f.barcode('CL_A', { ztoSignedAt: signed, trashClaim: 'tc_live_claim', trashClaimAt: f.now - 60000 })]),
        [H + '/leafless']: f.row('leafless', [f.barcode('LF_A', { ztoSignedAt: signed })]),
        [H + '/pending']: f.row('pending', [f.barcode('PD_A')], { scanPending: { intent: newScanOp(), actorUid: f.uid, code: 'PD_A', birth: f.now, slot: '0', payloadHash: 'f'.repeat(64) } }),
        [H + '/cleared']: f.row('cleared', [f.barcode('CR_A')], { clearClaim: { token: 'clear_tok_1', claimedAt: f.now } }),
        [H + '/slotted']: f.row('slotted', [f.barcode('SL_A')]),
        [T + '/slotted']: { ...f.row('slotted', [f.barcode('SL_OLD')]), deletedAt: f.now - 86400000, isFromDeletion: true, trashReason: 'pickup', trashMode: 'cookie', trashGeneration: 1 },
        [H + '/consumed']: f.row('consumed', [f.barcode('CS_A')]),
        [X + '/consumed']: { v: 1, sourceId: 'consumed', generation: 1, kind: 'purge', actorUid: f.uid, scope: f.scope, deletedAt: f.now - 86400000, rowBirth: 0 },
        [H + '/stale']: f.row('stale', [f.barcode('ST_A', { trashClaim: 'tc_dead_claim', trashClaimAt: f.now - 30 * HOUR })])
    });
    await f.collect([f.barcode('CH_A'), f.barcode('CH_B'), f.barcode('YG_A'), f.barcode('CL_A')]);
    const seqBefore = await f.seq();
    const out = await f.ok('zoe_pickup_cleanup_v1', [
        f.pickup('changed', 'palm', ['CH_A']), f.pickup('young', 'palm', ['YG_A']), f.pickup('claimed', 'palm', ['CL_A']),
        f.pickup('leafless', 'palm', ['LF_A']), f.pickup('pending', 'cookie', ['PD_A']), f.pickup('cleared', 'cookie', ['CR_A']),
        f.pickup('slotted', 'cookie', ['SL_A']), f.pickup('consumed', 'cookie', ['CS_A']), f.pickup('missing_row', 'cookie', ['NO_A'])
    ]);
    expect(out.results.map((r: any) => r.status)).toEqual(['changed', 'idle', 'idle', 'idle', 'busy', 'busy', 'slot_taken', 'held', 'gone']);
    expect(out.docs).toEqual([]);
    expect(await f.seq()).toBe(seqBefore);
    const stale = f.pickup('stale', 'cookie', ['ST_A']);
    const staleBefore = await f.doc(H, 'stale');
    const staleOut = await f.ok('zoe_pickup_cleanup_v1', [stale]);
    expect(staleOut.results[0]).toMatchObject({ status: 'applied', whole: true });
    const staleTrash = await f.doc(T, 'stale');
    expect(staleTrash).toEqual(canon(expectedPickupCleanup(staleBefore, ['ST_A'], 'stale', staleOut.results[0].deletedAt, 'cookie').trash));
    expect(staleTrash.barcodes['0']).not.toHaveProperty('trashClaim');
    const seqAfter = await f.seq();
    const replay = await f.ok('zoe_pickup_cleanup_v1', [stale]);
    expect(replay.results[0]).toMatchObject({ status: 'replayed', itemId: 'stale' });
    expect(replay.docs).toEqual([]);
    expect(await f.seq()).toBe(seqAfter);
    const duplicate = await f.ok('zoe_pickup_cleanup_v1', [f.pickup('changed', 'palm', ['CH_A', 'CH_B']), f.pickup('changed', 'palm', ['CH_A', 'CH_B'])]);
    expect(duplicate.results.map((r: any) => r.status)).toEqual(['applied', 'duplicate_in_batch']);
});

it('30 rows leave history in one call with exactly one coalesced Realtime broadcast', async () => {
    const f = await fixture();
    const updates: Record<string, any> = {};
    for (let i = 0; i < 30; i++) updates[H + '/bulk_' + i] = f.row('bulk_' + i, [f.barcode('BK_' + i, { closedAt: f.now - 5 * HOUR - i })]);
    await f.admin(updates);
    await c.query('delete from realtime.messages');
    const started = performance.now();
    const out = await f.ok('zoe_pickup_cleanup_v1', Array.from({ length: 30 }, (_, i) => f.pickup('bulk_' + i, 'cookie', ['BK_' + i])));
    const elapsedMs = Math.round(performance.now() - started);
    evidence.push({ scenario: '30-row pickup cleanup', elapsedMs, seqAdvance: out.seq - out.startSeq, docs: out.docs.length });
    expect(out.results.map((r: any) => r.status)).toEqual(Array(30).fill('applied'));
    expect(out.seq - out.startSeq).toBe(60);
    const messages = (await c.query("select topic, payload from realtime.messages where extension='broadcast'")).rows;
    expect(messages).toEqual([{ topic: 'zoe:' + f.tenant, payload: { seq: out.seq } }]);
    expect((await c.query('select count(*)::int as n from public.zoe_docs where tenant_id=$1 and root=$2 and value is not null', [f.tenant, H])).rows[0].n).toBe(0);
    expect((await c.query('select count(*)::int as n from public.zoe_docs where tenant_id=$1 and root=$2 and value is not null', [f.tenant, T])).rows[0].n).toBe(30);
}, 120000);

it('authorization, tampered items and grants: anon, service_role, cross-tenant and revoked sessions are refused', async () => {
    const f = await fixture();
    const other = await fixture();
    await f.admin({ [H + '/auth_row']: f.row('auth_row', [f.barcode('AU_A')]) });
    const it1 = f.pickup('auth_row', 'cookie', ['AU_A']);
    for (const fn of ['zoe_pickup_cleanup_v1', 'zoe_scan_commit_v2']) {
        for (const role of ['anon', 'service_role']) expect(PG.denied(await f.rpc(fn, [it1], { role })), fn + ' ' + role).toBe(true);
        expect((await f.rpc(fn, [it1], f.who, other.tenant)).error?.code, fn).toBe('PT409');
        const revokedWho = { ...f.who, extra: { session_id: (await c.query('insert into auth.sessions(id,user_id,created_at) values(gen_random_uuid(),$1,now()) returning id', [f.uid])).rows[0].id } };
        await c.query('delete from auth.sessions where id=$1', [revokedWho.extra.session_id]);
        expect((await f.rpc(fn, [it1], revokedWho)).error?.code, fn).toBe('PT401');
    }
    const tampered: Array<[string, any]> = [
        ['shape', { extra: 1 }], ['opId', { opId: 'pc_ZZ' }], ['text', { mode: 'other' }], ['text', { itemId: 'bad/id' }], ['text', { codes: [] }],
        ['codes', { codes: [1] }], ['trashId', { trashId: 'not_the_row' }]
    ];
    for (const [reason, change] of tampered) {
        const out = await f.ok('zoe_pickup_cleanup_v1', [{ ...f.pickup('auth_row', 'cookie', ['AU_A']), ...change }]);
        expect(out.results[0], reason).toMatchObject({ status: 'bad_request', reason });
        expect(out.docs, reason).toEqual([]);
    }
    expect((await f.rpc('zoe_pickup_cleanup_v1', Array.from({ length: 51 }, () => it1))).error?.code).toBe('22023');
    expect((await f.rpc('zoe_pickup_cleanup_v1', [])).error?.code).toBe('22023');
    const grants = (await c.query(`select n.nspname || '.' || p.proname as name, p.prosecdef as definer,
        array(select r from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r, p.oid, 'EXECUTE') order by 1)::text[] as exec
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where p.proname in ('zoe_scan_sign_v1', 'zoe_scan_commit_signed_v1', 'zoe_pickup_cleanup_item_v1', 'zoe_batch_commit_v1', 'zoe_scan_commit_v2', 'zoe_pickup_cleanup_v1')
        order by 1`)).rows;
    expect(grants).toEqual([
        { name: 'private.zoe_batch_commit_v1', definer: true, exec: ['authenticated'] },
        { name: 'private.zoe_pickup_cleanup_item_v1', definer: false, exec: [] },
        { name: 'private.zoe_scan_commit_signed_v1', definer: false, exec: [] },
        { name: 'private.zoe_scan_sign_v1', definer: false, exec: [] },
        { name: 'public.zoe_pickup_cleanup_v1', definer: false, exec: ['authenticated'] },
        { name: 'public.zoe_scan_commit_v2', definer: false, exec: ['authenticated'] }
    ]);
});
