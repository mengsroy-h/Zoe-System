/**
 * ⛔ A1064 — `public.zoe_business_audit` រីកគ្មានព្រំដែន ៖ គ្មានអ្វីលុបព្រឹត្តិការណ៍ចាស់សោះ ➜ ហាងមួយ ~៤៥ កញ្ចប់/ថ្ងៃ
 * ប្រើ ៥៤ MB ក្នុង ៣៦ ថ្ងៃ (~៦៥% នៃ Database ទាំងមូល) ➜ ឃ្លាំងរួមពេញមុនហាងណាមួយដល់ quota ហើយ backup បដិសេធហាងនោះ។
 *
 * ច្បាប់ ៖ ព្រឹត្តិការណ៍រស់ ៦០ ថ្ងៃ (ស្មើភស្តុតាងស្កេន · ការលុប · ការដោះលែង barcode) រួចចេញតាម `zoe_housekeeping` របស់ហាងខ្លួន
 * ម្តងបន្តិចៗ · ប្រវត្តិដែលស្តារពី archive រាប់ពីថ្ងៃស្តារ · សញ្ញាបច្ចេកទេសសុទ្ធ (ការទាមទារមុនចូលធុង · ស្កេនកំពុងរក្សាទុក ·
 * លេខជុំ «យករួច») មិនបង្កើតព្រឹត្តិការណ៍ ⛔ តែលេខទូរស័ព្ទ · ទីតាំង · សញ្ញាហៅ · សញ្ញាកែតម្លៃ នៅតែមាន។
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { EVIDENCE_RETENTION_MS, EVIDENCE_ROOTS } from '../../../../ZoeW/src/services/evidence-retention';

const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const HIST = 'zoew_scan_history_cod_dod', PICKUP = 'zoew_daily_pickup_cod_dod', DAY = 'zoew_daily_revenue_cod_dod/2026-11-14';
const KEEP_DAYS = EVIDENCE_RETENTION_MS / 86400000, BATCH = 1000;
vi.setConfig({ testTimeout: 60000 });

let c: any, serial = 0;
type Shop = { id: string; who: any };
let shop: Shop, neighbour: Shop;

const packet = (updates: Record<string, unknown>) => Object.entries(updates).map(([p, v]) => ({ k: 'set', p: p.split('/'), v }));
async function write(target: Shop, updates: Record<string, unknown>) {
    const operation = 'audit_keep_' + String(++serial).padStart(12, '0');
    const result = await PG.as(c, target.who, 'select public.zoe_write_v2($1,$2,$3::jsonb) as r', [target.id, operation, JSON.stringify(packet(updates))]);
    expect(result.error).toBeUndefined();
    return operation;
}
async function admin(target: Shop, updates: Record<string, unknown>) {
    const operation = 'audit_admin_' + String(++serial).padStart(12, '0');
    const result = await PG.as(c, { role: 'service_role' }, 'select public.zoe_admin_write($1,$2,$3::jsonb) as r', [target.id, operation, JSON.stringify(packet(updates))]);
    expect(result.error).toBeUndefined();
    return operation;
}
const eventsOf = async (operation: string) => (await c.query('select root, record_key, changed_fields, summary_unchanged from public.zoe_business_audit where operation_id=$1 order by root, record_key', [operation])).rows;
const count = async (target: Shop, where = 'true') => (await c.query(`select count(*)::int as n from public.zoe_business_audit where tenant_id=$1 and ${where}`, [target.id])).rows[0].n;
const housekeeping = (target: Shop) => c.query('select private.zoe_housekeeping($1)', [target.id]);
const usedBytes = async (target: Shop) => (await c.query('select bytes::text as b from public.zoe_tenant_state where tenant_id=$1', [target.id])).rows[0].b;

async function newShop(name: string): Promise<Shop> {
    const id = (await c.query("insert into public.tenants(name,branch_code,expires_at) values($1,$2,now()+interval '1 day') returning id", ['keep ' + name, 'KEEP_' + name])).rows[0].id;
    const uid = await PG.makeAuthUser(c, 'audit-keep-' + name + '@users.zoew.invalid');
    await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, id, 'keep_' + name]);
    return { id, who: await PG.sessionClaims(c, { role: 'authenticated', sub: uid }) };
}

const row = (id: string, extra: Record<string, unknown> = {}, barcode: Record<string, unknown> = {}) => ({ id, phone: '012000000', createdAt: 1790000000000, scanDate: '2026-11-14',
    cod: 3, dod: 1, price: 4, count: 1, isClosed: false,
    barcodes: [{ code: 'KEEP_' + id, cod: 3, dod: 1, createdAt: 1790000000000, isClosed: false, ...barcode }], ...extra });

async function oldEvents(target: Shop, days: number, amount: number, imported: number | null = null) {
    await c.query(`insert into public.zoe_business_audit(tenant_id,origin_tenant_id,operation_id,seq,actor_kind,origin,root,record_key,action,reason,previous_status,new_status,before_value,after_value,changed_fields,changed_fields_truncated,summary_unchanged,committed_at,archive_imported_at)
        select $1,$1,'aged_' || $2::int || '_' || n,n,'system','direct_sql',$3,'aged_' || $2::int || '_' || n,'update','stored_fields_changed',s,s,s,s,array['cod'],false,false,
            clock_timestamp() - make_interval(days => $2::int) - make_interval(secs => n * 0.001), case when $4::int is null then null else clock_timestamp() - make_interval(days => $4::int) end
        from generate_series(1,$5::int) n, (values ('{"exists":true,"location":"history"}'::jsonb)) v(s)`, [target.id, days, HIST, imported, amount]);
}

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    c = (await PG.freshDb()).c;
    for (const file of fs.readdirSync(ROOT + '/supabase/migrations').filter(n => n.endsWith('.sql')).sort()) {
        await c.query(fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'));
    }
    await c.query('alter table auth.sessions add column if not exists not_after timestamptz');
    shop = await newShop('one');
    neighbour = await newShop('two');
}, 60000);
afterAll(async () => { if (c) await c.end(); await PG.stop(); });

it('ការងារធម្មតារបស់ហាងលុបព្រឹត្តិការណ៍លើស ៦០ ថ្ងៃដោយខ្លួនឯង · ៥៩ ថ្ងៃ និងហាងផ្សេងមិនប៉ះ', async () => {
    await write(shop, { [HIST + '/live']: row('live') });
    await oldEvents(shop, KEEP_DAYS + 1, 40);
    await oldEvents(shop, KEEP_DAYS - 1, 15);
    await oldEvents(neighbour, KEEP_DAYS + 1, 12);
    for (let n = 0; n < 66; n++) await write(shop, { ['zoew_settings/exchange_rate']: 4100 + (n % 2) });
    expect(await count(shop, "operation_id like 'aged_61_%'")).toBe(0);
    expect(await count(shop, "operation_id like 'aged_59_%'")).toBe(15);
    expect(await count(shop, "record_key = 'live'")).toBe(1);
    expect(await count(neighbour, "operation_id like 'aged_61_%'")).toBe(12);
});

it('មួយជុំលុបយ៉ាងច្រើន ១ ០០០ ព្រឹត្តិការណ៍ (ការសរសេរមិនយឺត) · ចាស់ជាងគេចេញមុន · quota ហាងមិនប្រែ', async () => {
    const target = await newShop('big');
    await write(target, { [HIST + '/live']: row('live') });
    await oldEvents(target, KEEP_DAYS + 5, 2 * BATCH + 300);
    const before = await usedBytes(target), times: number[] = [], left: number[] = [];
    for (let n = 0; n < 4; n++) {
        const at = performance.now();
        await housekeeping(target);
        times.push(performance.now() - at);
        left.push(await count(target, "operation_id like 'aged_%'"));
        if (n === 0) expect(await count(target, `operation_id like 'aged_%' and seq > ${BATCH + 300}`)).toBe(0);
    }
    expect(left).toEqual([BATCH + 300, 300, 0, 0]);
    expect(Math.max(...times)).toBeLessThan(1500);
    expect(await usedBytes(target)).toBe(before);
    expect(await count(target, "record_key = 'live'")).toBe(1);
});

it('ប្រវត្តិដែលស្តារពី archive នៅ ៦០ ថ្ងៃគិតពីថ្ងៃស្តារ មិនមែនពីថ្ងៃដើម', async () => {
    const target = await newShop('restored');
    await write(target, { [HIST + '/live']: row('live') });
    await oldEvents(target, 200, 5, 1);
    await oldEvents(target, 300, 5, KEEP_DAYS + 1);
    await housekeeping(target);
    expect(await count(target, "operation_id like 'aged_200_%'")).toBe(5);
    expect(await count(target, "operation_id like 'aged_300_%'")).toBe(0);
});

it('SQL រង់ចាំ (receipt របស់ Reset) ពេលអនុវត្ត នៅតែលុបព្រឹត្តិការណ៍ចាស់', async () => {
    const target = await newShop('pending');
    await write(target, { [HIST + '/live']: row('live') });
    await oldEvents(target, KEEP_DAYS + 1, 5);
    const dir = ROOT + '/supabase/pending-production-sql/';
    await c.query('begin');
    try {
        for (const file of fs.readdirSync(dir).filter(n => n.endsWith('.sql'))) await c.query(fs.readFileSync(dir + file, 'utf8'));
        await housekeeping(target);
        expect(await count(target, "operation_id like 'aged_%'")).toBe(0);
    } finally { await c.query('rollback'); }
});

it('សញ្ញាបច្ចេកទេសសុទ្ធ មិនបង្កើតព្រឹត្តិការណ៍ · barcodes ជា array ឬ map ដូចគ្នា', async () => {
    const claim = { trashClaim: 'claim_token_0001', trashClaimAt: 1790000001000 };
    const pending = { scanPending: { intent: 'scan_' + 'a'.repeat(32), actorUid: 'u', code: 'KEEP_marks', birth: 1790000000000, slot: '0' } };
    await admin(shop, { [HIST + '/marks']: row('marks') });
    expect(await eventsOf(await admin(shop, { [HIST + '/marks']: row('marks', {}, claim) }))).toEqual([]);
    expect(await eventsOf(await admin(shop, { [HIST + '/marks']: row('marks') }))).toEqual([]);
    expect(await eventsOf(await admin(shop, { [HIST + '/marks']: row('marks', pending) }))).toEqual([]);
    expect(await eventsOf(await admin(shop, { [HIST + '/marks/scanPending']: null }))).toEqual([]);
    const map = (extra: Record<string, unknown> = {}) => { const value: any = row('mapped', {}, extra); value.barcodes = { s5: value.barcodes[0], s9: { ...value.barcodes[0], code: 'KEEP_mapped_2' } }; return value; };
    await admin(shop, { [HIST + '/mapped']: map() });
    expect(await eventsOf(await admin(shop, { [HIST + '/mapped']: map(claim) }))).toEqual([]);
    const day = { packagesPickedUp: 1, pickedUpPhones: { P1: 1 }, pickedUpBarcodes: { K1: 'P1' }, pickupRevision: 3, pickupResetEpoch: 0 };
    await admin(shop, { [PICKUP + '/2026-11-14']: day });
    expect(await eventsOf(await admin(shop, { [PICKUP + '/2026-11-14/pickupRevision']: 4 }))).toEqual([]);
    const money = { codDollar: 3, dodDollar: 1, totalCount: 1 };
    await admin(shop, { [DAY]: { ...money, op: 'op_a1', ops: { op_a1: 1 } } });
    expect(await eventsOf(await admin(shop, { [DAY]: { ...money, op: 'op_a2', ops: { op_a1: 1, op_a2: 2 } } }))).toEqual([]);
    expect((await eventsOf(await admin(shop, { [DAY + '/ded']: { man_a_b: { at: 1, cod: 0, dod: 0, count: 2 } } }))).map((event: any) => event.changed_fields)).toEqual([['dedCount']]);
});

it('ភស្តុតាងដែលហួស ៦០ ថ្ងៃ ចេញដោយការសម្អាតធម្មតា គ្មានព្រឹត្តិការណ៍ · ភស្តុតាងដែលនៅក្មេងត្រូវលុប នៅតែមាន', async () => {
    const now = Date.now(), old = now - EVIDENCE_RETENTION_MS - 60000, young = now - EVIDENCE_RETENTION_MS + 3600000;
    const roots: [string, string][] = EVIDENCE_ROOTS.map(({ root, field }) => [root, field]);
    expect(roots).toHaveLength(3);
    const raw = (root: string, key: string, value: unknown) => c.query('insert into public.zoe_docs(tenant_id,root,key,value,seq) values($1,$2,$3,$4,1)', [shop.id, root, key, JSON.stringify(value)]);
    for (const [root, field] of roots) {
        for (const [key, at] of [['old', old], ['young', young]] as const) {
            await raw(root, 'evidence_' + key, { v: 1, id: 'evidence_' + key, [field]: at });
            const before = await count(shop, `root = '${root}' and record_key = 'evidence_${key}'`);
            expect(before, root).toBe(1);
            await admin(shop, { [root + '/evidence_' + key]: null });
            expect(await count(shop, `root = '${root}' and record_key = 'evidence_${key}'`), root + ' ' + key).toBe(key === 'old' ? 1 : 2);
        }
    }
});

it('⛔ ការប្តូរដែលមនុស្សធ្វើ នៅមានព្រឹត្តិការណ៍ ៖ លេខទូរស័ព្ទ · ទីតាំង · សញ្ញាហៅ · សញ្ញាកែតម្លៃ · «យករួច»', async () => {
    await admin(shop, { [HIST + '/people']: row('people') });
    const claim = { trashClaim: 'claim_token_0002', trashClaimAt: 1790000002000 };
    const changes: [string, Record<string, unknown>][] = [
        ['phone', { [HIST + '/people/phone']: '012000009' }],
        ['locker', { [HIST + '/people/barcodes/0/locker']: 'A-7' }],
        ['callMark', { [HIST + '/people/callMark']: 'no-answer' }],
        ['pricePending', { [HIST + '/people/pricePending']: { token: 'price_x', phase: 'admitted' } }],
        ['claim beside a locker', { [HIST + '/people']: row('people', { phone: '012000009' }, { ...claim, locker: 'B-2' }) }]
    ];
    for (const [label, updates] of changes) {
        const rows = await eventsOf(await admin(shop, updates));
        expect(rows.map((event: any) => [event.root, event.record_key]), label).toEqual([[HIST, 'people']]);
    }
    const day = { packagesPickedUp: 1, pickedUpPhones: { P1: 1 }, pickedUpBarcodes: { K1: 'P1' }, pickupRevision: 3, pickupResetEpoch: 0 };
    await admin(shop, { [PICKUP + '/2026-11-15']: day });
    const moved = await eventsOf(await admin(shop, { [PICKUP + '/2026-11-15']: { ...day, pickedUpPhones: { P2: 1 }, pickedUpBarcodes: { K1: 'P2' }, pickupRevision: 4 } }));
    expect(moved).toHaveLength(1);
});
