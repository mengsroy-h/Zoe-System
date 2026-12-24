import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountKeygenPage } from './helpers/keygen-page';

// ZoeKeyGen ផ្ទាំង «ហាង Supabase» លើទំព័រពិត ៖ ការអានដែលខ្វះមួយផ្នែក ត្រូវប្រាប់ មិនមែនបង្ហាញថា «គ្មាន» · ផ្លូវ ZTO Palm ប្តូរតែពេលផ្ទៀងជាប់
const ORIGIN = 'https://synthetic-shops.supabase.co', KEY = 'sb_publishable_synthetic';
const FIREBASE = 'https://synthetic-zkg.firebaseio.com';
const NETLIFY = 'https://zoew.netlify.app/.netlify/functions/zto-order-detail?zoe-probe=1', EDGE = ORIGIN + '/functions/v1/zto-order-detail?zoe-probe=1';
const DAY = 86400000;
let ctx: any, run: (code: string) => any, copied: string[];
let server: Record<string, (sent: any, url: string) => any>;
let requests: Array<{ path: string; body: any; token: string | undefined; key: string | undefined }>;
const el = (id: string) => document.getElementById(id) as any;
const text = (id: string) => el(id).textContent.replace(/\s+/g, ' ').trim();
const toasts = () => [...document.querySelectorAll('#toastContainer .toast')].map((toast) => toast.textContent);
const alerts = () => ctx.alert.mock.calls.splice(0).map(([message]: [string]) => message);
const asked = (name: string) => requests.filter((request) => request.path.includes(name));
const shop = (id: string, over = {}) => ({ id, name: 'ហាង ' + id, branch_code: 'B-' + id, expires_at: new Date(Date.now() + 90 * DAY).toISOString(), revoked: false, ...over });
const probe = (over = {}) => ({ v: 1, probed: true, copied: true, ...over });
const palm = (over = {}) => ({ v: 1, route: 'netlify', storeReady: true, netlifyCurrent: true, edgeCurrent: true, probesMatch: true, netlifyCopied: true, netlifySeenAt: Date.UTC(2026, 8, 20, 5), edgeSeenAt: 0, changedAt: 0, ...over });
const refuse = (status: number, body: unknown = null) => () => ({ status, body });
const lost = () => { throw new TypeError('network'); };

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    requests = [];
    const rows: Record<string, unknown[]> = {
        tenants: [shop('one'), shop('two')],
        tenant_members: [{ user_id: 'u1', tenant_id: 'one', username: 'dara', role: 'owner' }, { user_id: 'u2', tenant_id: 'one', username: 'sok', role: 'member' }],
        devices: [{ tenant_id: 'one', user_id: 'u1', model: 'Pixel', platform: 'Android', serial: 'S1', last_seen: new Date().toISOString() }]
    };
    const list = (name: string) => (_sent: any, url: string) => {
        const query = new URL(url).searchParams, from = Number(query.get('offset'));
        return rows[name].slice(from, from + Math.min(Number(query.get('limit')), 1));
    };
    server = {
        '/auth/v1/token': () => ({ access_token: 'synthetic-token' }), '/auth/v1/logout': () => null,
        '/rest/v1/platform_admins': () => [{ user_id: 'boss' }],
        '/rest/v1/tenants': list('tenants'), '/rest/v1/tenant_members': list('tenant_members'), '/rest/v1/member_devices': list('devices'),
        '/rpc/admin_restore_policies': () => ({ one: { mode: 'palm', epoch: 1 } }), '/rpc/zoe_now': () => Date.now(), '/rpc/admin_zto_palm_route': () => palm(),
        [NETLIFY]: () => probe(), [EDGE]: () => probe()
    };
    (window as any).ZoeLicense = { getServerNow: () => Date.now(), getTrustedServerNow: () => Date.now(), getServerTimeOffset: () => 0, syncServerTime: async () => true };
    ({ ctx, run, copied } = mountKeygenPage({
        fetch: vi.fn(async (url: string, init: any = {}) => {
            const sent = init.body ? JSON.parse(init.body) : undefined;
            requests.push({ path: url, body: sent, token: init.headers?.Authorization, key: init.headers?.apikey });
            const route = Object.keys(server).filter((name) => url === name || url.startsWith(ORIGIN) && url.slice(ORIGIN.length).split('?')[0].endsWith(name)).pop();
            if (!route) throw new Error('unexpected request ' + url);
            const out = await server[route](sent, url);
            const refused = out && typeof out === 'object' && 'status' in out && 'body' in out;
            return new Response(JSON.stringify(refused ? out.body : out), { status: refused ? out.status : 200 });
        })
    }));
    run(`isSignedInUiActive = true; authButtonIsLoggedIn = true; auth = { currentUser: { uid: 'seller' }, app: { options: { databaseURL: '${FIREBASE}' } } };`);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); delete (window as any).ZoeLicense; document.body.innerHTML = ''; });

const login = async () => {
    for (const [id, value] of [['sbAdminUrlInput', ORIGIN + '/'], ['sbAdminKeyInput', KEY], ['sbAdminEmailInput', 'Boss@Example.com'], ['sbAdminPasswordInput', 'synthetic-password']]) el(id).value = value;
    await run('sbAdminLogin()');
};
const settled = () => vi.waitFor(() => expect(run('!!sbPalmLive && !sbPalmLive.checking')).toBe(true));

describe('ចូល Supabase Admin', () => {
    it('ចូលបាន ➜ បញ្ជីហាងពេញគ្រប់ទំព័រ ជាមួយ token របស់ Admin · ពាក្យសម្ងាត់មិនត្រូវរក្សា · បើកលើកក្រោយ បំពេញ URL/Key/អ៊ីមែលវិញ', async () => {
        await login();
        expect([asked('/auth/v1/token')[0].body, asked('/auth/v1/token')[0].token, el('sbAdminPasswordInput').value]).toEqual([{ email: 'boss@example.com', password: 'synthetic-password' }, undefined, '']);
        expect(new Set(asked('/rest/v1/').map((request) => request.token + ' ' + request.key))).toEqual(new Set(['Bearer synthetic-token ' + KEY]));
        expect([...document.querySelectorAll('[data-tenant-card]')].map((card: any) => card.dataset.tenantCard)).toEqual(['one', 'two']);
        expect(['sbAdminPanel', 'sbAdminLogoutBtn', 'sbAdminLoginBtn', 'sbAdminForm'].map((id) => el(id).classList.contains('hidden'))).toEqual([false, false, true, true]);
        expect(text('sbTenantListBody')).toContain('dara · sok');
        expect(text('sbTenantListBody')).toContain('📱 ១ ឧបករណ៍');
        const kept = JSON.stringify({ ...localStorage });
        expect(kept).not.toMatch(/synthetic-password|synthetic-token/);
        for (const id of ['sbAdminUrlInput', 'sbAdminKeyInput', 'sbAdminEmailInput']) el(id).value = '';
        el('sbAdminEmailInput').value = 'typed@example.com';
        run('restoreSbAdminConfig()');
        expect(['sbAdminUrlInput', 'sbAdminKeyInput', 'sbAdminEmailInput'].map((id) => el(id).value)).toEqual([ORIGIN, KEY, 'typed@example.com']);
    });

    it('ពាក្យសម្ងាត់ខុស · មិនមែន Admin · Secret key · ដាច់បណ្តាញ ➜ មូលហេតុត្រឹមត្រូវ ហើយមិនបើកផ្ទាំង', async () => {
        const good = { ...server };
        for (const [change, message] of [[{ '/auth/v1/token': refuse(400) }, 'អ៊ីមែល ឬពាក្យសម្ងាត់ Admin មិនត្រឹមត្រូវ!'], [{ '/auth/v1/token': refuse(503) }, '(503)'], [{ '/rest/v1/platform_admins': () => [] }, 'មិនមែន Admin'], [{ '/auth/v1/token': lost }, 'ភ្ជាប់ Supabase មិនបាន']] as Array<[any, string]>) {
            server = { ...good, ...change };
            await login();
            expect([alerts().join(), run('sbAdminSession'), el('sbAdminPanel').classList.contains('hidden'), el('sbAdminPasswordInput').value, el('sbAdminLoginBtn').disabled], message).toEqual([expect.stringContaining(message), null, true, '', false]);
        }
        requests.length = 0;
        for (const key of ['sb_secret_synthetic', ['a', btoa('{"role":"service_role"}'), 'c'].join('.')]) {
            el('sbAdminKeyInput').value = key;
            el('sbAdminPasswordInput').value = 'x';
            await run('sbAdminLogin()');
            expect(alerts().join()).toContain('ហាមដាក់ Secret key');
        }
        expect(requests).toEqual([]);
    });

    it('អានមិនបានមួយផ្នែក ➜ ផ្នែកនោះប្រាប់ថា «អានមិនបាន» · ហាងនៅបង្ហាញ', async () => {
        const good = { ...server };
        for (const fail of [lost, refuse(503)]) {
            for (const [route, id, message] of [['/rest/v1/member_devices', 'sbLiveLegend', 'អានបញ្ជីឧបករណ៍មិនបាន'], ['/rpc/admin_restore_policies', 'sbTenantListBody', 'អានមិនបាន'], ['/rpc/admin_zto_palm_route', 'sbPalmRouteText', 'អានផ្លូវ ZTO Palm មិនបាន'], ['/rest/v1/tenants', 'sbTenantListBody', 'អានបញ្ជីហាងមិនបាន']] as Array<[string, string, string]>) {
                server = { ...good, [route]: fail };
                await login();
                expect(text(id), route).toContain(message);
                expect(['sbLiveLegend', 'sbTenantListBody', 'sbPalmRouteText'].filter((other) => /មិនបាន/.test(text(other))), route).toEqual(route === '/rest/v1/member_devices' ? ['sbLiveLegend', 'sbTenantListBody'] : route === '/rest/v1/tenants' && fail === lost ? [id, 'sbPalmRouteText'] : [id]);
                expect(document.querySelectorAll('[data-tenant-card]').length, route).toBe(route === '/rest/v1/tenants' ? 0 : 2);
                run('sbAdminReset(false)');
            }
            server = { ...good, '/rpc/zoe_now': fail };
            await login();
            expect(run('sbServerClockOffset')).toBeNull();
            expect(text('sbLiveLegend')).toContain('កំពុងប្រើ');
            run('sbAdminReset(false)');
        }
        server = { ...good, '/rpc/admin_zto_palm_route': refuse(404, { code: 'PGRST202' }) };
        await login();
        expect(text('sbPalmRouteText')).toContain('migration');
    });

    it('session ផុត (401) ➜ ចាកចេញ ហើយសម្អាតបញ្ជី · ចាកចេញដោយដៃ ➜ Supabase ត្រូវបានប្រាប់ឲ្យបិទ session', async () => {
        await login();
        run('sbAdminLogout()');
        expect([asked('/auth/v1/logout').map((request) => request.token), text('sbTenantListBody'), run('sbAdminSession')]).toEqual([['Bearer synthetic-token'], '', null]);
        await login();
        server['/rest/v1/tenants'] = refuse(401);
        await run('sbAdminRefresh()');
        expect([alerts(), run('sbAdminSession'), el('sbAdminForm').classList.contains('hidden')]).toEqual([['Session Supabase ផុតកំណត់ — សូមចូល Supabase ម្តងទៀត!'], null, false]);
        await login();
        server['/rest/v1/member_devices'] = refuse(401);
        await run('sbActivityRefresh(true)');
        expect(run('sbAdminSession')).toBeNull();
    });
});

describe('កែហាង', () => {
    it('កំពុងកែ ➜ ប៊ូតុងទាំងអស់ត្រូវបិទ រួចបើកវិញ · ការបដិសេធ ➜ សារខ្មែរតាមកូដ', async () => {
        ctx.confirm = () => true;
        await login();
        let reply!: (value: unknown) => void;
        const buttons = () => [...document.querySelectorAll('#sbTenantListBody button'), el('sbAdminRefreshBtn'), el('sbCreateTenantBtn')].map((button: any) => button.disabled);
        for (const [body, message] of [[{ message: 'tenant-changed' }, 'ត្រូវបានកែពីឧបករណ៍ផ្សេង'], [{ code: 'PGRST202' }, 'migration'], [{ message: 'odd-code' }, 'Supabase បដិសេធ (odd-code)'], [null, 'Supabase បដិសេធ (409)']] as Array<[any, string]>) {
            server['/rpc/admin_update_tenant'] = () => new Promise((done) => { reply = done; });
            const saving = run("sbTenantAction('one', 'sb-revoke')");
            await vi.waitFor(() => expect(reply).toBeTypeOf('function'));
            expect(new Set(buttons())).toEqual(new Set([true]));
            reply({ status: 409, body });
            reply = undefined as any;
            await saving;
            expect(new Set(buttons())).toEqual(new Set([false]));
            expect(alerts().join(), message).toContain(message);
        }
        expect(asked('/rpc/admin_update_tenant').map((request) => request.body)).toEqual(Array(4).fill({ p_tenant_id: 'one', p_revoked: true }));
    });

    it('កូដអញ្ជើញ ៖ ហាងគ្មានម្ចាស់ ➜ ម្ចាស់ · មានម្ចាស់ ➜ បុគ្គលិក · ចម្លង Link និងកូដ', async () => {
        ctx.confirm = () => true;
        localStorage.setItem(run('SETUP_LINK_URL_KEY'), 'https://shop.example/');
        await login();
        server['/rpc/admin_issue_invite'] = (sent) => [{ code: 'CODE-' + sent.p_role, expires_at: new Date(Date.now() + DAY).toISOString() }];
        for (const [id, role, label] of [['one', 'member', 'បុគ្គលិក'], ['two', 'owner', 'ម្ចាស់ហាង']]) {
            await run(`sbTenantAction('${id}', 'sb-invite')`);
            expect(asked('/rpc/admin_issue_invite').pop()!.body).toMatchObject({ p_tenant_id: id, p_role: role, p_max_uses: 1 });
            expect([text('sbInviteResultLabel'), text('sbInviteCodeText')]).toEqual([expect.stringContaining(label), 'CODE-' + role]);
        }
        copied.length = 0;
        await run('copySbInviteCode()');
        await run('copySbInviteLink()');
        expect(copied).toEqual(['CODE-owner', text('sbInviteLinkText')]);
        const link = new URL(copied[1]);
        expect([link.origin, JSON.parse(atob(decodeURIComponent(link.hash.slice('#setup='.length))))]).toEqual(['https://shop.example', { supabaseUrl: ORIGIN, supabaseKey: KEY, invite: 'CODE-owner' }]);
        expect(toasts().slice(-2)).toEqual(['✅ បានចម្លងកូដអញ្ជើញ!', '✅ បានចម្លង Setup Link!']);
        server['/rpc/admin_issue_reset_code'] = () => [{ code: 'RESET-1' }];
        el('sbResetUsernameInput').value = 'Dara';
        await run('sbIssueResetCode()');
        await run('copySbResetCode()');
        expect([text('sbResetCodeText'), copied.pop(), toasts().pop()]).toEqual(['dara ➜ RESET-1', 'RESET-1', '✅ បានចម្លងកូដ!']);
    });
});

describe('ផ្លូវ ZTO Palm', () => {
    const line = () => text('sbPalmRouteText');
    const buttons = () => [el('sbPalmRouteEdgeBtn').disabled, el('sbPalmRouteNetlifyBtn').disabled];
    beforeEach(() => { ctx.confirm = vi.fn(() => true); });

    it('បង្ហាញផ្លូវពិត និងផ្ទៀងផ្ទាត់ភ្លាមៗទាំងពីរភាគី · ភាគីមិនជាប់ ➜ មូលហេតុ', async () => {
        await login();
        await settled();
        expect(line()).toMatch(/^ឥឡូវ ៖ Netlify \(អាមេរិក\) ឃ្លាំងរួម ✅ · Netlify ✅ [^·]*12:00:00[^·]* · Singapore ✅ · Secret ដូចគ្នា ✅ · ចម្លង Login ✅$/);
        expect(buttons()).toEqual([false, true]);
        expect([asked(NETLIFY), asked(EDGE)].map((sent) => sent.map((request) => request.token))).toEqual([[undefined], [undefined]]);
        for (const [answer, reason] of [[() => probe(), 'DB មិនឃើញ probe'], [() => ({ v: 1, probed: false, reason: 'secret' }), 'secret'], [() => ({ reason: '<b>x</b>' }), 'មិនឆ្លើយ'], [lost, 'មិនឆ្លើយ']] as Array<[any, string]>) {
            server[EDGE] = answer;
            server['/rpc/admin_zto_palm_route'] = () => palm({ route: 'edge', edgeCurrent: false, probesMatch: false, netlifyCopied: false, storeReady: true });
            await run('sbAdminRefresh()');
            expect(line()).toContain('⏳');
            await settled();
            expect([line().split(' · ').slice(-3), buttons()], reason).toEqual([[`Singapore ❌ (${reason})`, 'Secret ដូចគ្នា ❌', 'ចម្លង Login ❌'], [true, false]]);
        }
        expect(line()).toContain('ឥឡូវ ៖ Singapore');
    });

    it('ប្តូរទៅ Singapore ៖ រង់ចាំចម្លង Login រួចទើបប្តូរ · ភាគីណាមិនជាប់ ➜ មិនប្តូរ ហើយប្រាប់', async () => {
        await login();
        await settled();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        ctx.setTimeout = setTimeout;
        ctx.clearTimeout = clearTimeout;
        let copies = 0;
        server[NETLIFY] = () => probe({ copied: ++copies > 1 });
        server['/rpc/admin_set_zto_palm_route'] = (sent) => palm({ route: sent.p_route });
        requests.length = 0;
        const switching = run("sbSetPalmRoute('edge')");
        await vi.advanceTimersByTimeAsync(run('SB_PALM_COPY_GAP_MS') - 1);
        expect([asked(NETLIFY).length, asked('admin_set_zto_palm_route').length]).toEqual([1, 0]);
        await vi.advanceTimersByTimeAsync(1);
        await switching;
        expect([asked(NETLIFY).length, asked('admin_set_zto_palm_route').map((request) => request.body)]).toEqual([2, [{ p_route: 'edge', p_expected: 'netlify' }]]);
        expect([line().split(' ឃ្លាំង')[0], buttons(), toasts().pop()]).toEqual(['ឥឡូវ ៖ Singapore (Supabase Edge)', [true, false], expect.stringContaining('⚡')]);

        for (const [side, answer, message] of [[EDGE, () => probe({ probed: false, reason: 'secret' }), 'Singapore (secret)'], [EDGE, lost, 'Singapore (មិនឆ្លើយ)'], [NETLIFY, () => probe({ copied: false }), 'កំពុងចម្លង Login ZTO']] as Array<[string, any, string]>) {
            run("sbPalmRouteState = { ...sbPalmRouteState, route: 'netlify' }");
            server[NETLIFY] = server[EDGE] = () => probe();
            server[side] = answer;
            requests.length = 0;
            const refused = run("sbSetPalmRoute('edge')");
            await vi.advanceTimersByTimeAsync(run('SB_PALM_COPY_GAP_MS * SB_PALM_COPY_TRIES'));
            await refused;
            expect([alerts().join(), asked('admin_set_zto_palm_route')], message).toEqual([expect.stringContaining(message), []]);
        }
        expect(asked(NETLIFY)).toHaveLength(run('SB_PALM_COPY_TRIES'));
    });

    it('ត្រឡប់ទៅ Netlify ៖ ត្រូវភ្ជាប់ឃ្លាំងរួមសិន · server បដិសេធ ឬដាច់ ➜ អានផ្លូវពិតឡើងវិញ', async () => {
        server['/rpc/admin_zto_palm_route'] = () => palm({ route: 'edge' });
        await login();
        await settled();
        server[NETLIFY] = () => probe({ probed: false, reason: 'nosecret' });
        requests.length = 0;
        await run("sbSetPalmRoute('netlify')");
        expect([alerts().join(), asked('admin_set_zto_palm_route')]).toEqual([expect.stringContaining('(nosecret)'), []]);
        server[NETLIFY] = () => probe();
        for (const [answer, message] of [[refuse(409, { message: 'zto-palm-route:changed' }), 'ត្រូវបានប្តូរពីឧបករណ៍ផ្សេង'], [lost, 'ប្តូរផ្លូវ ZTO Palm មិនបាន']] as Array<[any, string]>) {
            server['/rpc/admin_set_zto_palm_route'] = answer;
            requests.length = 0;
            await run("sbSetPalmRoute('netlify')");
            expect([alerts().join(), asked('/rest/v1/tenants').length > 0], message).toEqual([expect.stringContaining(message), true]);
            expect(line()).toContain('ឥឡូវ ៖ Singapore');
        }
        server['/rpc/admin_set_zto_palm_route'] = (sent) => palm({ route: sent.p_route });
        ctx.confirm.mockReturnValueOnce(false);
        await run("sbSetPalmRoute('netlify')");
        expect(line()).toContain('ឥឡូវ ៖ Singapore');
        await run("sbSetPalmRoute('netlify')");
        expect([line().split(' ឃ្លាំង')[0], buttons()]).toEqual(['ឥឡូវ ៖ Netlify (អាមេរិក)', [false, true]]);
    });
});
