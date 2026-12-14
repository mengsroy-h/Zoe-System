/**
 * ⛔ PostgreSQL ពិត + migration ទាំងអស់ ៖ ច្បាប់ SQL (zoe_write) សម្រាប់ node ចំណូល `zoew_daily_revenue_cod_dod` · `zoew_monthly_revenue_cod_dod`
 *    ត្រូវស្មើ firebase-database.rules.json ៖ សោ ded (≤ ៦៤ តួ · at > 0 · cod/dod/count ជាលេខមិនអវិជ្ជមាន · back មានតែ true) · ring ops · op ·
 *    គ្មានសោផ្សេង។ ការសរសេរតាមផ្លូវជ្រៅ (ded/<id>/back · លុប at · លុប ded) និងការសរសេរ root ត្រូវទទួល/បដិសេធដូច RTDB។
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';

const ROOT = path.resolve(__dirname, '../../../..');
const require = createRequire(import.meta.url);
const { createPgHarness } = require(ROOT + '/tools/audit-tools/supabase-pg.js');
const PG = createPgHarness({ depsDirs: [ROOT + '/supabase/node_modules'], shimDir: ROOT + '/tools/audit-tools/supabase-shim', wantMajor: 17 });
vi.setConfig({ testTimeout: 60000 });
let c: any, serial = 0;

beforeAll(async () => {
    if (PG.unavailableReason()) throw new Error(PG.unavailableReason());
    await PG.start();
    c = (await PG.freshDb('no-default-grants')).c;
    for (const file of fs.readdirSync(ROOT + '/supabase/migrations').filter(n => n.endsWith('.sql')).sort()) {
        await c.query(fs.readFileSync(ROOT + '/supabase/migrations/' + file, 'utf8'));
    }
    await c.query('alter table auth.sessions add column if not exists not_after timestamptz');
}, 60000);
afterAll(async () => { if (c) await c.end(); PG.stop(); });

async function fixture() {
    const name = 'revenue_rules_' + (++serial);
    const tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values($1,$2,now()+interval '1 day') returning id", [name, 'RR' + serial])).rows[0].id;
    const uid = await PG.makeAuthUser(c, name + '@users.zoew.invalid');
    await c.query('insert into public.tenant_members(user_id,tenant_id,username) values($1,$2,$3)', [uid, tenant, name]);
    const who = await PG.sessionClaims(c, { role: 'authenticated', sub: uid });
    const write = async (ops: any[]) => {
        const r = await PG.as(c, who, 'select public.zoe_write($1,$2::jsonb) as r', ['op' + randomBytes(12).toString('hex'), JSON.stringify(ops)]);
        return r.error ? 'denied:' + (r.error.code || r.error.message) : (r.rows[0].r.ok ? 'ok' : JSON.stringify(r.rows[0].r));
    };
    const doc = async (root: string, key: string) =>
        (await c.query('select value from public.zoe_docs where tenant_id=$1 and root=$2 and key=$3', [tenant, root, key])).rows[0]?.value ?? null;
    return { write, doc };
}
const D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod';
const base = { codDollar: 5, dodDollar: 1, totalCount: 2, op: 'op_abcdefgh', ops: { op_abcdefgh: 2 } };
const ded = { at: 1765000000000, cod: 2.5, dod: 0.5, count: 1 };

it('⛔ ច្បាប់ ledger ថ្ងៃ/ខែ (ded · ops · op · លុយ) លើ SQL ស្មើ RTDB', async () => {
    const f = await fixture();
    const cases: [string, any, string][] = [
        ['ត្រឹមត្រូវ', { ...base, ded: { t1: ded } }, 'ok'],
        ['back ជា false', { ...base, ded: { t1: { ...ded, back: false } } }, 'denied'],
        ['ded ខ្វះ count', { ...base, ded: { t1: { at: 1, cod: 0, dod: 0 } } }, 'denied'],
        ['ded at ជា 0', { ...base, ded: { t1: { ...ded, at: 0 } } }, 'denied'],
        ['ded មាន field លើស', { ...base, ded: { t1: { ...ded, x: 1 } } }, 'denied'],
        ['សោ ded ៦៥ តួ', { ...base, ded: { ['t'.repeat(65)]: ded } }, 'denied'],
        ['សោ ded ៦៤ តួ', { ...base, ded: { ['t'.repeat(64)]: ded } }, 'ok'],
        ['ops តម្លៃ 0', { ...base, ops: { op_abcdefgh: 0 } }, 'denied'],
        ['សោ ops ៧ តួ', { ...base, ops: { op_abcd: 1 } }, 'denied'],
        ['op ៤១ តួ', { ...base, op: 'op_' + 'a'.repeat(38) }, 'denied'],
        ['cod អវិជ្ជមាន', { ...base, codDollar: -0.01 }, 'denied'],
        ['cod ជា string', { ...base, codDollar: '5' }, 'denied'],
        ['មានសោផ្សេង', { ...base, extra: 1 }, 'denied'],
        ['ded cod អវិជ្ជមាន', { ...base, ded: { t1: { ...ded, cod: -1 } } }, 'denied'],
        ['ded count ជា string', { ...base, ded: { t1: { ...ded, count: '1' } } }, 'denied'],
        ['ធាតុ ded មិនមែន object', { ...base, ded: { t1: 5 } }, 'denied'],
        ['ded ជា scalar', { ...base, ded: 5 }, 'denied'],
        ['ops ជា scalar', { ...base, ops: 5 }, 'denied'],
    ];
    const out: any = {};
    for (const [label, value] of cases) {
        out[label + ' ថ្ងៃ'] = (await f.write([{ k: 'set', p: [D, '2026-12-01'], v: value }])).split(':')[0];
        out[label + ' ខែ'] = (await f.write([{ k: 'set', p: [M, '2026-12'], v: value }])).split(':')[0];
    }
    const want: any = {};
    for (const [label, , verdict] of cases) { want[label + ' ថ្ងៃ'] = verdict; want[label + ' ខែ'] = verdict; }
    expect(out).toEqual(want);
});

it('⛔ ការសរសេរ ded តាមផ្លូវជ្រៅ និងការសរសេរ root ស្មើការផ្ទៀងផ្ទាត់បញ្ចូលគ្នារបស់ RTDB', async () => {
    const f = await fixture();
    expect(await f.write([{ k: 'set', p: [D, '2026-12-02'], v: { ...base, ded: { t1: ded } } }])).toBe('ok');
    const out: any = {};
    out.backOnly = await f.write([{ k: 'set', p: [D, '2026-12-02', 'ded', 't1', 'back'], v: true }]);
    out.newBackOnly = await f.write([{ k: 'set', p: [D, '2026-12-02', 'ded', 't2', 'back'], v: true }]);
    out.delAt = await f.write([{ k: 'set', p: [D, '2026-12-02', 'ded', 't1', 'at'], v: null }]);
    out.delDed = await f.write([{ k: 'set', p: [D, '2026-12-02', 'ded', 't1'], v: null }]);
    out.dailyRootSet = await f.write([{ k: 'set', p: [D], v: { '2026-12-03': base } }]);
    out.monthlyRootSet = await f.write([{ k: 'set', p: [M], v: { '2026-12': base } }]);
    expect(Object.fromEntries(Object.entries(out).map(([k, v]: any) => [k, v.split(':')[0]]))).toEqual({
        backOnly: 'ok', newBackOnly: 'denied', delAt: 'denied', delDed: 'ok', dailyRootSet: 'denied', monthlyRootSet: 'ok' });
});
