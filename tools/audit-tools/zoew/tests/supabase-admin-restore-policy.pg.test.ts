import { afterAll, beforeAll, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
const BASE = 'https://shop-policy.supabase.co';
let c: any, c2: any, dbName = '', admin: any, adminId = '', member: any, branchSeq = 400000;

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    const fresh = await PG.freshDb('no-default-grants');
    c = fresh.c;
    dbName = fresh.name;
    for (const file of fs.readdirSync(ROOT + '/supabase/migrations').filter(n => n.endsWith('.sql')).sort()) {
        await c.query(fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'));
    }
    adminId = await PG.makeAuthUser(c, 'policy-admin@admin.zoe.invalid');
    await c.query('insert into public.platform_admins(user_id) values($1)', [adminId]);
    admin = await PG.sessionClaims(c, { role: 'authenticated', sub: adminId });
    member = await PG.sessionClaims(c, { role: 'authenticated', sub: await PG.makeAuthUser(c, 'policy-member@users.zoew.invalid') });
    c2 = await PG.connect('postgres', dbName);
}, 60000);

afterAll(async () => {
    if (c2) await c2.end();
    if (c) await c.end();
    PG.stop();
});

const nextBranch = () => String(++branchSeq);
const policyOf = async (tenant: string) => (await c.query(
    "select value from public.zoe_docs where tenant_id = $1 and root = 'zoew_restore_policy' and key = 'shop'", [tenant])).rows[0]?.value ?? null;
const create = (who: any, branch: string, mode: any, scope: any) => PG.as(c, who,
    "select * from public.admin_create_tenant_v2($1, $2, now() + interval '30 days', $3, $4)", ['shop ' + branch, branch, mode, scope]);
const setPolicy = (who: any, tenant: any, mode: any, scope: any, epoch: any) => PG.as(c, who,
    'select public.admin_set_restore_policy($1, $2, $3, $4) as r', [tenant, mode, scope, epoch]);
const tenantCount = async (branch: string) => (await c.query('select count(*)::int as n from public.tenants where branch_code = $1', [branch])).rows[0].n;

it('បង្កើតហាង ➜ ហាង និង policy ស្តារ (epoch 1) ក្នុង transaction តែមួយ ដែល validator ស្តាររបស់ server ទទួល', async () => {
    for (const [mode, branchOf] of [['palm', (b: string) => b], ['cookie', (b: string) => b], ['local', () => '']] as const) {
        const branch = nextBranch();
        const created = await create(admin, branch, mode, BASE);
        expect(created.error).toBeUndefined();
        const id = created.rows[0].id;
        expect(await policyOf(id)).toEqual({ v: 1, mode, scope: BASE + '#' + id, branch: branchOf(branch), epoch: 1 });
        expect((await c.query('select private.zoe_restore_policy_ok_v1($1::jsonb) as ok', [JSON.stringify(await policyOf(id))])).rows[0].ok).toBe(true);
    }
});

it('របៀប ឬ URL មិនត្រឹមត្រូវ ➜ បដិសេធមុនបង្កើត ៖ គ្មានហាង គ្មាន policy', async () => {
    const branch = nextBranch();
    for (const mode of ['', 'PALM', 'manual', null]) {
        expect((await create(admin, branch, mode, BASE)).error?.message).toBe('restore-mode-invalid');
    }
    for (const scope of [BASE + '/', 'https://Shop-Policy.supabase.co', 'http://shop-policy.supabase.co', BASE + '/rest', BASE + '#x', BASE + '?a=1',
        'https://user@shop-policy.supabase.co', 'https://localhost', 'http://10.0.0.1', '', null]) {
        expect((await create(admin, branch, 'palm', scope)).error?.message, String(scope)).toBe('restore-scope-invalid');
    }
    expect(await tenantCount(branch)).toBe(0);
    const local = await create(admin, branch, 'palm', 'http://127.0.0.1:54321');
    expect(local.error).toBeUndefined();
    expect((await policyOf(local.rows[0].id)).scope).toBe('http://127.0.0.1:54321#' + local.rows[0].id);
});

it('ការសរសេរ policy បរាជ័យ ➜ ការបង្កើតហាងត្រូវ rollback (គ្មានហាងដែលខ្វះ policy)', async () => {
    const original = (await c.query("select pg_get_functiondef('public.zoe_admin_write(uuid,text,jsonb,boolean)'::regprocedure) as d")).rows[0].d;
    await c.query(`create or replace function public.zoe_admin_write(p_tenant uuid, p_op_id text, p_ops jsonb, p_replace boolean default false)
        returns jsonb language plpgsql volatile security definer set search_path = '' as $$ begin raise exception 'quota_exceeded' using errcode = 'P0001'; end $$`);
    const branch = nextBranch();
    try {
        expect((await create(admin, branch, 'palm', BASE)).error?.message).toBe('quota_exceeded');
    } finally {
        await c.query(original);
    }
    expect(await tenantCount(branch)).toBe(0);
    expect((await create(admin, branch, 'palm', BASE)).error).toBeUndefined();
});

it('សាខាស្ទួន ➜ branch-taken ហើយ policy របស់ហាងដើមមិនប្រែ', async () => {
    const branch = nextBranch();
    const first = await create(admin, branch, 'palm', BASE);
    const before = await policyOf(first.rows[0].id);
    expect((await create(admin, branch, 'cookie', BASE)).error?.message).toBe('branch-taken');
    expect(await tenantCount(branch)).toBe(1);
    expect(await policyOf(first.rows[0].id)).toEqual(before);
});

it('ប្ដូរ mode ➜ CAS លើ epoch ៖ ត្រូវ ➜ epoch + 1 · ចាស់ ➜ policy-changed ដោយមិនសរសេរជាន់', async () => {
    const id = (await create(admin, nextBranch(), 'palm', BASE)).rows[0].id;
    const moved = await setPolicy(admin, id, 'local', BASE, 1);
    expect(moved.rows[0].r).toEqual({ v: 1, mode: 'local', scope: BASE + '#' + id, branch: '', epoch: 2 });
    expect(await policyOf(id)).toEqual(moved.rows[0].r);
    for (const stale of [1, 0, 3, null]) {
        expect((await setPolicy(admin, id, 'cookie', BASE, stale)).error?.message).toBe('policy-changed');
    }
    expect((await policyOf(id)).epoch).toBe(2);
    expect((await setPolicy(admin, id, 'cookie', BASE, 2)).rows[0].r.epoch).toBe(3);
    expect((await setPolicy(admin, id, 'nope', BASE, 3)).error?.message).toBe('restore-mode-invalid');
    expect((await setPolicy(admin, id, 'palm', BASE + '/', 3)).error?.message).toBe('restore-scope-invalid');
    expect((await setPolicy(admin, '00000000-0000-4000-8000-000000000000', 'palm', BASE, 0)).error?.message).toBe('tenant-not-found');
    expect((await policyOf(id)).epoch).toBe(3);
});

it('ហាងគ្មាន policy ឬ policy ខូច ➜ epoch ដែលរំពឹងគឺ 0 ហើយការកំណត់ថ្មីចាប់ពី epoch 1', async () => {
    const legacy = await PG.as(c, admin, "select * from public.admin_create_tenant($1, $2, now() + interval '30 days')", ['legacy', nextBranch()]);
    const id = legacy.rows[0].id;
    expect(await policyOf(id)).toBeNull();
    expect((await setPolicy(admin, id, 'palm', BASE, 1)).error?.message).toBe('policy-changed');
    expect((await setPolicy(admin, id, 'palm', BASE, 0)).rows[0].r.epoch).toBe(1);
    const broken = await PG.as(c, { role: 'service_role' }, 'select public.zoe_admin_write($1, $2, $3::jsonb) as r', [id, 'restore_policy_broken_000001',
        JSON.stringify([{ k: 'set', p: ['zoew_restore_policy', 'shop'], v: { v: 1, mode: 'palm', scope: BASE + '#' + id, branch: 'x', epoch: 1.5 } }])]);
    expect(broken.error).toBeUndefined();
    expect((await setPolicy(admin, id, 'cookie', BASE, 1)).error?.message).toBe('policy-changed');
    expect((await setPolicy(admin, id, 'cookie', BASE, 0)).rows[0].r).toMatchObject({ mode: 'cookie', epoch: 1 });
});

it('ឧបករណ៍ Admin ពីរប្ដូរព្រមគ្នាដោយ epoch ដដែល ➜ មួយជោគជ័យ មួយ policy-changed (lock តាមហាង)', async () => {
    const id = (await create(admin, nextBranch(), 'palm', BASE)).rows[0].id;
    const claims = JSON.stringify(Object.assign({ role: 'authenticated', sub: admin.sub, aud: 'authenticated' }, admin.extra));
    await c.query('begin');
    await c.query("select set_config('request.jwt.claims', $1, true)", [claims]);
    await c.query('set local role authenticated');
    const first = (await c.query('select public.admin_set_restore_policy($1, $2, $3, $4) as r', [id, 'cookie', BASE, 1])).rows[0].r;
    await c2.query('begin');
    await c2.query("select set_config('request.jwt.claims', $1, true)", [claims]);
    await c2.query('set local role authenticated');
    const second = c2.query('select public.admin_set_restore_policy($1, $2, $3, $4) as r', [id, 'local', BASE, 1]).then(
        (r: any) => ({ r: r.rows[0].r }), (e: any) => ({ error: e.message }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    await c.query('commit');
    const late = await second;
    await c2.query(late.error ? 'rollback' : 'commit');
    expect(first.epoch).toBe(2);
    expect(late).toEqual({ error: 'policy-changed' });
    expect(await policyOf(id)).toMatchObject({ mode: 'cookie', epoch: 2 });
});

it('សិទ្ធិ ៖ សមាជិកហាង ➜ forbidden · anon ➜ permission denied · session Admin ដែលបានដក ➜ session-revoked', async () => {
    const id = (await create(admin, nextBranch(), 'palm', BASE)).rows[0].id;
    expect((await create(member, nextBranch(), 'palm', BASE)).error?.message).toBe('forbidden');
    expect((await setPolicy(member, id, 'local', BASE, 1)).error?.message).toBe('forbidden');
    expect((await PG.as(c, member, 'select public.admin_restore_policies() as r')).error?.message).toBe('forbidden');
    for (const sql of ["select * from public.admin_create_tenant_v2('x', '1', now(), 'palm', 'https://a.supabase.co')",
        "select public.admin_set_restore_policy('00000000-0000-4000-8000-000000000000', 'palm', 'https://a.supabase.co', 0)",
        'select public.admin_restore_policies()',
        "select private.zoe_admin_restore_policy_write_v1('00000000-0000-4000-8000-000000000000', '1', 'palm', 'https://a.supabase.co', 1)"]) {
        expect(PG.denied(await PG.as(c, { role: 'anon' }, sql)), sql).toBe(true);
    }
    expect(PG.denied(await PG.as(c, admin, "select private.zoe_admin_restore_policy_write_v1($1, '1', 'palm', 'https://a.supabase.co', 9)", [id]))).toBe(true);
    const revoked = await PG.sessionClaims(c, { role: 'authenticated', sub: admin.sub });
    await c.query('delete from auth.sessions where id = $1', [revoked.extra.session_id]);
    expect((await setPolicy(revoked, id, 'local', BASE, 1)).error?.message).toBe('session-revoked');
    expect(await policyOf(id)).toMatchObject({ mode: 'palm', epoch: 1 });
});

it('បញ្ជី policy ៖ valid ពិតតែពេល scope/branch ត្រូវហាង · ប្ដូរលេខសាខា ➜ server ស្តារបដិសេធ រហូតកំណត់ម្តងទៀត', async () => {
    const branch = nextBranch();
    const id = (await create(admin, branch, 'palm', BASE)).rows[0].id;
    const uid = await PG.makeAuthUser(c, 'policy-staff-' + branch + '@users.zoew.invalid');
    await c.query("insert into public.tenant_members(user_id, tenant_id, username) values($1, $2, $3)", [uid, id, 'staff_' + branch]);
    const staff = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
    const context = () => PG.as(c, staff, 'select public.zoe_restore_context_v1($1, $2, $3, $4) as r', ['missing_source', 'token_x', 'target_x', 0]);
    const listed = async () => (await PG.as(c, admin, 'select public.admin_restore_policies() as r')).rows[0].r[id];
    const byAdmin = { changedAt: expect.any(Number), changedBy: 'policy-admin@admin.zoe.invalid' };
    expect(await listed()).toEqual({ mode: 'palm', scope: BASE + '#' + id, branch, epoch: 1, valid: true, ...byAdmin });
    expect((await context()).error?.message).toBe('restore-source-missing');
    const moved = nextBranch();
    await c.query('update public.tenants set branch_code = $2 where id = $1', [id, moved]);
    expect((await listed()).valid).toBe(false);
    expect((await context()).error?.message).toBe('restore-policy-branch-mismatch');
    expect((await setPolicy(admin, id, 'palm', BASE, 1)).rows[0].r).toMatchObject({ branch: moved, epoch: 2 });
    expect(await listed()).toEqual({ mode: 'palm', scope: BASE + '#' + id, branch: moved, epoch: 2, valid: true, ...byAdmin });
    expect((await context()).error?.message).toBe('restore-source-missing');
    const pulled = await PG.as(c, staff, "select value from public.zoe_docs where root = 'zoew_restore_policy' and key = 'shop'");
    expect(pulled.rows).toEqual([{ value: { v: 1, mode: 'palm', scope: BASE + '#' + id, branch: moved, epoch: 2 } }]);
});

it('រាល់ការប្តូរ policy ស្តារត្រូវកត់ (អ្នកណា · ពីអ្វី ➜ អ្វី · ពេលណា) ទាំង ZoeKeyGen · SQL · ការលុប ➜ បញ្ជីបង្ហាញការកែចុងក្រោយ · តម្លៃដដែលមិនកត់', async () => {
    const branch = nextBranch();
    const id = (await create(admin, branch, 'palm', BASE)).rows[0].id;
    const events = async () => (await c.query('select actor_uid, actor_role, previous_policy, policy, committed_at from private.zoe_restore_policy_events'
        + ' where tenant_id = $1 order by id', [id])).rows;
    const listed = async () => (await PG.as(c, admin, 'select public.admin_restore_policies() as r')).rows[0].r[id];
    const sqlWrite = (opId: string, value: any) => c.query('select public.zoe_admin_write($1, $2, $3::jsonb) as r',
        [id, opId, JSON.stringify([{ k: 'set', p: ['zoew_restore_policy', 'shop'], v: value }])]);
    let rows = await events();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_uid: adminId, actor_role: 'authenticated', previous_policy: null, policy: { mode: 'palm', epoch: 1 } });
    expect((await listed()).changedAt).toBe(rows[0].committed_at.getTime());
    await setPolicy(admin, id, 'cookie', BASE, 1);
    rows = await events();
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ actor_uid: adminId, previous_policy: { mode: 'palm', epoch: 1 }, policy: { mode: 'cookie', epoch: 2 } });
    const sqlPolicy = { v: 1, mode: 'local', scope: BASE + '#' + id, branch: '', epoch: 3 };
    await sqlWrite('restore_policy_sqlpath_00001', sqlPolicy);
    rows = await events();
    expect(rows).toHaveLength(3);
    expect(rows[2]).toMatchObject({ actor_uid: null, actor_role: 'postgres', previous_policy: { mode: 'cookie', epoch: 2 }, policy: sqlPolicy });
    expect((await listed()).changedBy).toBe('SQL');
    await sqlWrite('restore_policy_sqlsame_00001', sqlPolicy);
    expect(await events(), 'ការសរសេរតម្លៃដដែល មិនមែនការប្តូរ').toHaveLength(3);
    await PG.as(c, { role: 'service_role' }, 'select public.zoe_admin_write($1, $2, $3::jsonb) as r', [id, 'restore_policy_service_0001',
        JSON.stringify([{ k: 'set', p: ['zoew_restore_policy', 'shop'], v: { ...sqlPolicy, epoch: 4 } }])]);
    expect((await events())[3]).toMatchObject({ actor_uid: null, actor_role: 'service_role', policy: { epoch: 4 } });
    expect((await listed()).changedBy).toBe('service_role');
    await sqlWrite('restore_policy_sqldelete_001', null);
    rows = await events();
    expect(rows).toHaveLength(5);
    expect(rows[4]).toMatchObject({ previous_policy: { epoch: 4 }, policy: null });
    expect(await listed(), 'policy ដែលលុប មិននៅក្នុងបញ្ជី (ZoeKeyGen បង្ហាញ «មិនទាន់កំណត់»)').toBeUndefined();
    for (const who of [member, admin, { role: 'anon' }, { role: 'service_role' }]) {
        expect(PG.denied(await PG.as(c, who, 'select count(*) from private.zoe_restore_policy_events')), JSON.stringify(who.role || 'user')).toBe(true);
    }
    expect((await c.query('select count(*)::int as n from private.zoe_restore_policy_events where tenant_id = $1', [id])).rows[0].n).toBe(5);
});
