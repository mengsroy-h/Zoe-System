/** ត្រារបស់អ្នកលក់ ៖ បង្កើត បន្ត បិទហាង · អញ្ជើញ · ដកសមាជិក · កូដប្តូរពាក្យសម្ងាត់ ➜ `private.zoe_admin_events` ប្រាប់អ្នកណា ពេលណា ពីអ្វីទៅអ្វី។ */
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const BASE = 'https://shop-events.supabase.co';
let c: any, admin: any, adminId = '', branch = 500000, last = 0;

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    c = (await PG.freshDb('no-default-grants')).c;
    for (const file of fs.readdirSync(ROOT + '/supabase/migrations').filter((n) => n.endsWith('.sql')).sort()) await c.query(fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'));
    adminId = await PG.makeAuthUser(c, 'events-admin@admin.zoe.invalid');
    await c.query('insert into public.platform_admins(user_id) values($1)', [adminId]);
    admin = await PG.sessionClaims(c, { role: 'authenticated', sub: adminId });
}, 60000);
afterAll(async () => { if (c) await c.end(); PG.stop(); });

const events = async () => {
    const rows = (await c.query('select * from private.zoe_admin_events where id > $1 order by id', [last])).rows;
    if (rows.length) last = Number(rows.at(-1).id);
    return rows as any[];
};
const act = async (sql: string, args: unknown[] = []) => { const out = await PG.as(c, admin, sql, args); expect(out.error).toBeUndefined(); return out.rows; };
async function shop() {
    const row = (await act("select * from public.admin_create_tenant_v2($1, $2, now() + interval '30 days', 'palm', $3)", ['Shop ' + ++branch, String(branch), BASE]))[0];
    return row as any;
}
async function join(tenant: string, username: string, role = 'member') {
    const code = (await act('select * from public.admin_issue_invite($1, $2, 1, 24)', [tenant, role]))[0].code;
    const user = await PG.makeAuthUser(c, username + '@users.zoew.invalid');
    await c.query('select * from public.finish_registration($1, private.invite_code_hash($2), $3)', [user, code, username]);
    return { user, code };
}
beforeEach(async () => { await events(); });

it('បង្កើត បន្តសុពលភាព និងបិទហាង ➜ អ្នកធ្វើ ពេលវេលា តម្លៃមុន និងក្រោយ', async () => {
    const made = await shop();
    expect(await events()).toMatchObject([{ tenant_id: made.id, actor_uid: adminId, actor_role: 'authenticated', subject: 'tenants', action: 'insert', before_value: null, after_value: { branch_code: String(branch), revoked: false } }]);
    await act('select * from public.admin_extend_tenant($1, 30, (select expires_at from public.tenants where id = $1))', [made.id]);
    await act('select * from public.admin_update_tenant($1, null, null, null, true)', [made.id]);
    const [extended, closed, ...more] = await events();
    expect(more).toEqual([]);
    expect(Date.parse(extended.after_value.expires_at) - Date.parse(extended.before_value.expires_at)).toBe(30 * 86400000);
    expect(closed).toMatchObject({ tenant_id: made.id, actor_uid: adminId, action: 'update', before_value: { revoked: false }, after_value: { revoked: true } });
    expect(Math.abs(Date.now() - Date.parse(closed.committed_at))).toBeLessThan(60000);
    await act('select * from public.admin_update_tenant($1, null, null, null, true)', [made.id]);
    expect(await events(), 'គ្មានអ្វីប្តូរ ➜ គ្មានកំណត់ត្រា').toEqual([]);
});

it('អញ្ជើញ ចូលហាង ប្តូរពាក្យសម្ងាត់ និងដកសមាជិក ➜ នៅមានដានក្រោយជួរត្រូវលុប · គ្មានលេខកូដ ឬ hash ក្នុងកំណត់ត្រា', async () => {
    const made = await shop();
    await join(made.id, 'owner.' + branch, 'owner');
    const { user, code } = await join(made.id, 'staff.' + branch);
    const reset = (await act('select * from public.admin_issue_reset_code($1, 24)', ['staff.' + branch]))[0].code;
    await act('select public.admin_remove_member($1, $2)', [made.id, 'staff.' + branch]);
    const rows = await events(), text = JSON.stringify(rows);
    expect(rows.every((row) => row.tenant_id === made.id)).toBe(true);
    expect(rows.filter((row) => row.subject === 'tenant_members' && row.after_value?.user_id === user)).toMatchObject([{ action: 'insert', after_value: { username: 'staff.' + branch, role: 'member' } }]);
    expect(rows.at(-1)).toMatchObject({ subject: 'tenant_members', action: 'delete', actor_uid: adminId, before_value: { user_id: user, username: 'staff.' + branch }, after_value: null });
    expect(rows.filter((row) => row.subject === 'tenant_invites' && row.action === 'update')).toMatchObject([{ before_value: { used_count: 0 }, after_value: { used_count: 1 } }, { after_value: { used_count: 1 } }]);
    expect(rows.some((row) => row.subject === 'member_reset_codes' && row.action === 'insert')).toBe(true);
    for (const secret of [code, reset]) {
        const hashes = (await c.query('select private.invite_code_hash($1) a, private.reset_code_hash($1) b', [secret])).rows[0];
        for (const hidden of [secret, hashes.a, hashes.b]) expect(text.includes(hidden)).toBe(false);
    }
});

it('គ្មានគណនី App ណាអាន ឬកែកំណត់ត្រា · ការងារប្រចាំថ្ងៃរបស់ហាងមិនសរសេរចូលវា', async () => {
    for (const who of [admin, { role: 'service_role' }, { role: 'anon' }]) {
        for (const sql of ['select * from private.zoe_admin_events', 'delete from private.zoe_admin_events', "insert into private.zoe_admin_events(actor_role, subject, action) values('x','x','x')"]) {
            expect((await PG.as(c, who, sql)).error?.code, JSON.stringify(who) + sql).toBe('42501');
        }
    }
    const made = await shop();
    await events();
    await c.query('select public.zoe_admin_write($1, $2, $3::jsonb)', [made.id, 'events_probe_0000000001', JSON.stringify([{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: 4100 }])]);
    expect(await events()).toEqual([]);
});
