import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SB_ACCOUNT_BLOCKED_TEXT, SB_LOGIN_DOMAIN_DEFAULT, SB_SESSION_ENDED_TEXT, createSupabaseSdk } from '../../../../ZoeW/src/services/supabase-sdk';
import { SB_ACCOUNT_STORAGE_KEY, SB_AUTH_STORAGE_KEY, createModeStorage, createSupabaseTransport } from '../../../../ZoeW/src/services/supabase-transport';
import { createLocalWriteJournal } from '../../../../ZoeW/src/services/write-journal';
import { createZoeSupabaseSdk } from '../../../../ZoeW/src/services/supabase-backend';
import { acceptLocalAuthSession } from '../../../../ZoeW/src/core/local-logout-intent';
import { unprovenWriteOwner } from '../../../../ZoeW/src/domain/unproven-write';

/** គែមរបស់ SDK Supabase ដែលគ្មានតេស្តណាចាប់ពេលកូដត្រូវដកចេញ ៖ «មិនចងចាំ» · ហាងបិទពេលកំពុងប្រើ · journal ដើមនៅលើឧបករណ៍ · រក token យឺត = មិនបានផ្ញើ។ */
const BASE = 'https://abcdefghijklmnopqrst.supabase.co';
const nowSec = () => Math.floor(Date.now() / 1000);
const session = (expiresAt = nowSec() + 3600) => ({ access_token: 'live.token.x', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: expiresAt, user: { id: 'u1', email: 'a@users.zoew.invalid', aud: 'authenticated' } });
const ROW = { tenant_id: 't1', tenant_name: 'ហាង', branch_code: 'B1', username: 'a', role: 'owner', status: 'active', expires_at: null };
const memStore = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)); }, removeItem: (k: string) => { m.delete(k); }, key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } };
};
const json = (body: any, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const cleanups: Array<() => any> = [];

beforeEach(() => { vi.stubGlobal('BroadcastChannel', undefined); localStorage.clear(); });
afterEach(async () => { for (const off of cleanups.splice(0)) await off(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

function boot(rpcs: Record<string, (body?: any) => any>, config: any = {}, env: any = {}) {
    const local = memStore(), temp = memStore(), blocked: string[] = [], logins: string[] = [];
    const fetch = async (input: any, init?: any) => {
        const url = String(input?.url || input);
        if (url.includes('grant_type=password')) logins.push(JSON.parse(init.body).email);
        if (url.includes('/auth/v1/logout')) return new Response(null, { status: 204 });
        if (url.includes('/auth/v1/token')) return rpcs.token ? rpcs.token() : json(session());
        const name = url.split('/rest/v1/rpc/')[1] || url.split('/functions/v1/')[1] || url.split('/auth/v1/')[1];
        if (rpcs[name]) return rpcs[name](init?.body ? JSON.parse(init.body) : undefined);
        if (name === 'my_account') return json([ROW]);
        if (name === 'zoe_now') return json(Date.now());
        return json({ seq: 1, more: false, reset: true, tenant: 't1', now: Date.now(), rows: [] });
    };
    const sdk = createSupabaseSdk((config: any) => createSupabaseTransport(config, { fetch, localStorage: local, sessionStorage: temp, fetchTimeoutMs: 5000 }), {
        onListenerError: () => {}, onAccountBlocked: (text: string) => { blocked.push(text); }, onSessionEnded: () => {}, onTxOutcomeUnknown: () => {}, docsCache: null, ...env
    });
    const app = sdk.initializeApp({ supabaseUrl: BASE, supabaseKey: 'sb_publishable_test', ...config } as any);
    const auth = sdk.getAuth(app);
    cleanups.push(() => sdk.deleteApp(app));
    return { sdk, app, auth, local, temp, blocked, logins };
}

describe('«ចងចាំគណនី» ពេលចូលប្រព័ន្ធ Supabase', () => {
    it.each([['SESSION', false], ['LOCAL', true]] as const)('%s ➜ token និងគណនីនៅតែកន្លែងដែលបានជ្រើស', async (type, kept) => {
        const { sdk, auth, local, temp } = boot({});
        await sdk.setPersistence(auth, type === 'SESSION' ? sdk.browserSessionPersistence : sdk.browserLocalPersistence);
        await sdk.signInWithEmailAndPassword(auth, 'a', 'pw-123456');
        const at = (key: string) => [local.getItem(key) !== null, temp.getItem(key) !== null];
        expect({ token: at(SB_AUTH_STORAGE_KEY), account: at(SB_ACCOUNT_STORAGE_KEY) }).toEqual({ token: [kept, !kept], account: [kept, !kept] });
    });
});

it('Leaked password protection បើក ➜ បុគ្គលិកចាស់ដែលពាក្យសម្ងាត់ធ្លាប់លេចធ្លាយនៅតែចូលបាន (Supabase ឆ្លើយ 200 + `weak_password`)', async () => {
    const { sdk, auth, blocked } = boot({ token: () => json({ ...session(), weak_password: { reasons: ['pwned'], message: 'Password is known to be weak and easy to guess' } }) });
    await sdk.signInWithEmailAndPassword(auth, 'a', 'pw-123456');
    expect(auth.currentUser?.uid).toBe('u1');
    expect(blocked).toEqual([]);
});

it('ហាងត្រូវបិទពេលកំពុងប្រើ ➜ ការទាញដែលត្រូវបដិសេធពិនិត្យគណនីម្តងទៀត ហើយចាកចេញដោយប្រាប់មូលហេតុ', async () => {
    let status = 'active';
    const { sdk, app, auth, blocked } = boot({ my_account: () => json([{ ...ROW, status }]),
        zoe_pull: () => { status = 'revoked'; return json({ code: '42501', message: 'forbidden' }, 403); } });
    await sdk.signInWithEmailAndPassword(auth, 'a', 'pw-123456');
    expect(auth.currentUser?.uid).toBe('u1');
    sdk.getDatabase(app);
    await vi.waitFor(() => expect(blocked).toEqual([(SB_ACCOUNT_BLOCKED_TEXT as any).revoked]));
    await vi.waitFor(() => expect(auth.currentUser).toBeNull());
});

it.each([['App ប្រាប់ថានរណាសម្រេចជំនួស', unprovenWriteOwner, [0, ['rate']]], ['គ្មានការចាត់ថ្នាក់', undefined, [1, []]]] as const)('ការសរសេរចាស់ដែលលែងផ្ទៀងបាន · %s', async (_name, unprovenWrite, expected) => {
    const told: any[] = [];
    createLocalWriteJournal().put({ v: 1, scope: BASE + '|u1', topic: 'zoe:t1', opId: 'operation_old_rate_00001', stage: 'unresolved', writeProtocol: 2, sentAfter: 0,
        queuedAt: Date.now() - 3 * 86400000, ops: [{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: 4200 }] });
    const { sdk, app, auth } = boot({}, {}, { unprovenWrite, onWriteRecovery: (note: any) => { told.push(note); } });
    await sdk.signInWithEmailAndPassword(auth, 'a', 'pw-123456');
    acceptLocalAuthSession(auth, 'sb:' + BASE, auth.currentUser);
    const db: any = sdk.getDatabase(app);
    await vi.waitFor(() => expect(told).toHaveLength(1));
    expect([db.recoveryState().blocked, told[0].retired.map((row: any) => row.owner)]).toEqual(expected);
});

it('ការសរសេរដែល server មិនទាន់ឆ្លើយ ➜ មានភស្តុតាងក្នុង storage របស់ឧបករណ៍ · ចម្លើយមកដល់ទើបលុប', async () => {
    let answer!: () => void;
    const { sdk, app, auth } = boot({ zoe_write_v2: () => new Promise((resolve) => { answer = () => resolve(json({ ok: true, docs: [], now: Date.now() })); }) });
    await sdk.signInWithEmailAndPassword(auth, 'a', 'pw-123456');
    acceptLocalAuthSession(auth, 'sb:' + BASE, auth.currentUser);
    const db: any = sdk.getDatabase(app);
    const kept = () => createLocalWriteJournal().list(BASE + '|u1', 'zoe:t1').map((row: any) => [row.stage, row.ops[0].p.join('/'), row.ops[0].v]);
    const saved = db.set(db.ref('zoew_settings/exchange_rate'), 4200);
    await vi.waitFor(() => expect(kept()).toEqual([['sent', 'zoew_settings/exchange_rate', 4200]]));
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
    answer();
    await saved;
    expect(kept()).toEqual([]);
});

it('រក token មិនឆ្លើយមុនពិដាន ➜ សំណើមិនបានចេញពីឧបករណ៍ (មិនមែន «មិនដឹង»)', async () => {
    vi.useFakeTimers();
    const local = memStore(), sent: string[] = [];
    local.setItem(SB_AUTH_STORAGE_KEY, JSON.stringify(session(nowSec() - 3600)));
    const transport = createSupabaseTransport({ supabaseUrl: BASE, supabaseKey: 'sb_publishable_test' }, { fetch: (input: any) => { sent.push(String(input?.url || input)); return new Promise(() => {}); }, localStorage: local, sessionStorage: memStore(), fetchTimeoutMs: 60000 });
    cleanups.push(() => transport.close());
    const outcome = transport.rpc('zoe_write_v2', { p_op_id: 'x' }, 5000).then(() => 'sent', (e: any) => [e.name, e.unsent]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(await outcome).toEqual(['SbNetworkError', true]);
    expect(sent.some((url) => url.includes('/auth/v1/token'))).toBe(true);
    expect(sent.some((url) => url.includes('zoe_write'))).toBe(false);
});

it('ឈ្មោះអ្នកប្រើ ➜ អ៊ីមែលរបស់ប្រព័ន្ធ (អក្សរតូច · គ្មានដកឃ្លា · domain របស់ហាង) · អ៊ីមែលពេញ ➜ ដដែល', async () => {
    const plain = boot({}), own = boot({}, { loginDomain: 'shop.example' });
    for (const name of ['  Sokha1 ', 'Owner@Mail.com']) await plain.sdk.signInWithEmailAndPassword(plain.auth, name, 'pw-123456');
    await own.sdk.signInWithEmailAndPassword(own.auth, 'Sokha1', 'pw-123456');
    expect({ plain: plain.logins, own: own.logins }).toEqual({ plain: ['sokha1@' + SB_LOGIN_DOMAIN_DEFAULT, 'owner@mail.com'], own: ['sokha1@shop.example'] });
});

it('ឈប់ស្តាប់ ៖ គណនី · session របស់ហាងផ្សេង · បណ្តាញ ➜ មិនហៅម្តងទៀតក្រោយឈប់ ឬក្រោយបិទហាង', async () => {
    const { sdk, app, auth } = boot({});
    const gone = vi.fn(), kept = vi.fn();
    const stop = sdk.onAuthStateChanged(auth, (user: any) => gone(user?.uid ?? null));
    sdk.onAuthStateChanged(auth, (user: any) => kept(user?.uid ?? null));
    await vi.waitFor(() => expect(gone).toHaveBeenLastCalledWith(null));
    stop();
    const before = gone.mock.calls.length;
    await sdk.signInWithEmailAndPassword(auth, 'a', 'pw-123456');
    await vi.waitFor(() => expect(kept).toHaveBeenLastCalledWith('u1'));
    expect(gone.mock.calls.length).toBe(before);
    const db: any = sdk.getDatabase(app), online = vi.spyOn(db, 'onBrowserOnline'), offline = vi.spyOn(db, 'onBrowserOffline');
    const flip = () => { window.dispatchEvent(new Event('offline')); window.dispatchEvent(new Event('online')); return [offline.mock.calls.length, online.mock.calls.length]; };
    expect(flip()).toEqual([1, 1]);
    await sdk.deleteApp(app);
    expect(flip()).toEqual([1, 1]);
});

it('transport ៖ ឈប់ស្តាប់ session ➜ ការចូល/ចេញរបស់ផ្ទាំងផ្សេងមិនហៅម្តងទៀត', async () => {
    const local = memStore(), events = new EventTarget();
    const transport = createSupabaseTransport({ supabaseUrl: BASE, supabaseKey: 'sb_publishable_test' }, { fetch: async (input: any) => String(input?.url || input).includes('/logout') ? new Response(null, { status: 204 }) : json(session()), localStorage: local, sessionStorage: memStore(), eventTarget: events, fetchTimeoutMs: 5000 });
    cleanups.push(() => transport.close());
    const stopped = { session: vi.fn(), foreign: vi.fn() }, live = { session: vi.fn(), foreign: vi.fn() };
    const offs = [transport.onSession(stopped.session), transport.onForeignSession(stopped.foreign)];
    transport.onSession(live.session); transport.onForeignSession(live.foreign);
    await vi.waitFor(() => expect(stopped.session).toHaveBeenCalled());
    offs.forEach((off) => off());
    const before = stopped.session.mock.calls.length;
    await transport.signIn('a@users.zoew.app', 'pw-123456');
    const other = { ...session(), user: { id: 'u2', email: 'b@users.zoew.app' } };
    events.dispatchEvent(Object.assign(new Event('storage'), { key: SB_AUTH_STORAGE_KEY, newValue: JSON.stringify(other), storageArea: null }));
    expect(live.session.mock.calls.map(([event]) => event)).toContain('SIGNED_IN');
    expect(live.foreign.mock.calls).toEqual([[{ accessToken: other.access_token, user: other.user }]]);
    expect([stopped.session.mock.calls.length - before, stopped.foreign.mock.calls.length]).toEqual([0, 0]);
});

it('ហាងចាស់ដែលបិទហើយ ៖ storage របស់វាអាន/សរសេរ/លុប token របស់ហាងថ្មីមិនបាន · គ្មាន timer នៅសល់', async () => {
    const local = memStore(), temp = memStore();
    const old = createModeStorage(local, temp);
    old.setItem(SB_AUTH_STORAGE_KEY, 'ចាស់');
    old.close();
    local.setItem(SB_AUTH_STORAGE_KEY, 'ថ្មី');
    old.setItem(SB_AUTH_STORAGE_KEY, 'ចាស់');
    old.removeItem(SB_AUTH_STORAGE_KEY);
    expect([local.getItem(SB_AUTH_STORAGE_KEY), temp.getItem(SB_AUTH_STORAGE_KEY), old.getItem(SB_AUTH_STORAGE_KEY)]).toEqual(['ថ្មី', null, null]);
    vi.useFakeTimers();
    const transport = createSupabaseTransport({ supabaseUrl: BASE, supabaseKey: 'sb_publishable_test' }, { fetch: async () => json(session()), localStorage: memStore(), sessionStorage: memStore(), fetchTimeoutMs: 5000 });
    transport.close();
    await vi.advanceTimersByTimeAsync(11000);
    expect(vi.getTimerCount(), 'បិទមុន supabase-js ចាប់ផ្តើមចប់ ➜ គ្មានវដ្តបន្ត token (ពិដានផ្តាច់ realtime 10 វិ. ផុតហើយ)').toBe(0);
});

describe('ចូលមិនបាន ➜ បុគ្គលិកឃើញមូលហេតុពិត', () => {
    const WRONG = 'ឈ្មោះគណនី ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ', OFFLINE = 'ភ្ជាប់ Server មិនបានទេ — សូមពិនិត្យអ៊ីនធឺណិត ហើយសាកម្តងទៀត';
    const refused = (status: number, code: string) => () => json({ code: status, error_code: code, msg: code.replace(/_/g, ' ') }, status);
    it.each([
        ['ពាក្យសម្ងាត់ខុស', refused(400, 'invalid_credentials'), WRONG],
        ['គណនីមិនទាន់បញ្ជាក់', refused(400, 'email_not_confirmed'), 'គណនីនេះមិនទាន់បានបញ្ជាក់ — សូមទាក់ទងអ្នកលក់'],
        ['សាកញឹកពេក', refused(429, 'over_request_rate_limit'), 'ព្យាយាមញឹកពេក — សូមរង់ចាំបន្តិច ហើយសាកម្តងទៀត'],
        ['Server ខូច', refused(500, 'unexpected_failure'), 'ចូលប្រព័ន្ធមិនបានទេ (500)'],
        ['គ្មានបណ្តាញ', () => { throw new TypeError('Failed to fetch'); }, OFFLINE]
    ] as const)('%s', async (_name, token, said) => {
        const { sdk, auth, local } = boot({ token });
        await expect(sdk.signInWithEmailAndPassword(auth, 'a', 'pw-123456')).rejects.toThrow(new Error(said));
        expect([auth.currentUser, local.getItem(SB_AUTH_STORAGE_KEY)]).toEqual([null, null]);
    });

    it('ពាក្យសម្ងាត់ត្រូវ តែអានគណនីហាងមិនបាន ➜ មិនទុកឲ្យចូលពាក់កណ្តាល', async () => {
        const { sdk, auth, local } = boot({ my_account: () => { throw new TypeError('Failed to fetch'); } });
        await expect(sdk.signInWithEmailAndPassword(auth, 'a', 'pw-123456')).rejects.toThrow(new Error(OFFLINE));
        expect([auth.currentUser, sdk.accountOf(auth), local.getItem(SB_AUTH_STORAGE_KEY)]).toEqual([null, null, null]);
    });

    it('ប្តូរហាងពេលការចូលកំពុងរង់ចាំ ➜ ការចូលចាស់ចប់ដោយសារ «សម័យបានបញ្ចប់» មិនចូលហាងចាស់', async () => {
        let answer!: () => void;
        const { sdk, app, auth } = boot({ my_account: () => new Promise((resolve) => { answer = () => resolve(json([ROW])); }) });
        const signing = sdk.signInWithEmailAndPassword(auth, 'a', 'pw-123456').then(() => 'ចូលបាន', (error: any) => error?.message);
        await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
        await sdk.deleteApp(app);
        answer();
        expect([await signing, auth.currentUser]).toEqual([SB_SESSION_ENDED_TEXT, null]);
    });
});

it('ឧបករណ៍ក្នុងហាង ៖ បញ្ជី និងឈ្មោះទៅ Server ត្រឹមត្រូវ · ចម្លើយខុសទម្រង់មិនក្លាយជា «គ្មានឧបករណ៍» · មុនចូល ➜ មិនសួរ', async () => {
    const devices = [{ closer: 'AAAA', label: 'តុមុខ', model: 'Pixel', mine: true }];
    let list: any = devices, saved: any = true;
    const asked: any[] = [];
    const { sdk, app, auth } = boot({ list_my_shop_devices: () => json(list), set_my_shop_device_label: (body) => { asked.push(body); return json(saved); } });
    expect([await sdk.listShopDevices(auth), await sdk.setShopDeviceLabel(auth, 'AAAA', 'x'), sdk.accountOf(auth), sdk.tenantScope(auth), asked]).toEqual([null, false, null, '', []]);
    await sdk.signInWithEmailAndPassword(auth, 'a', 'pw-123456');
    acceptLocalAuthSession(auth, 'sb:' + BASE, auth.currentUser);
    expect(await sdk.listShopDevices(auth)).toEqual(devices);
    list = { message: 'x' };
    expect(await sdk.listShopDevices(auth)).toBeNull();
    expect(await sdk.setShopDeviceLabel(auth, 'AAAA', 'តុមុខ')).toBe(true);
    saved = false;
    expect(await sdk.setShopDeviceLabel(auth, 'AAAA', 'តុក្រោយ')).toBe(false);
    expect(asked).toEqual([{ p_closer: 'AAAA', p_label: 'តុមុខ' }, { p_closer: 'AAAA', p_label: 'តុក្រោយ' }]);
    const account = sdk.accountOf(auth) as any;
    expect(account).toMatchObject({ tenant_id: 't1', username: 'a' });
    account.tenant_id = 'other';
    expect([sdk.tenantScope(auth), (app as any)._auth._account.tenant_id]).toEqual(['t1', 't1']);
});

it('ចុះឈ្មោះ និងប្តូរពាក្យសម្ងាត់ ➜ ទៅ Function ត្រឹមត្រូវជាមួយទិន្នន័យដើម', async () => {
    const asked: any[] = [];
    const reply = (name: string, status: number, code: string) => (body: any) => { asked.push([name, body]); return json({ ok: status === 200, code }, status); };
    const { sdk, app } = boot({ register: reply('register', 200, 'registered'), 'reset-password': reply('reset-password', 403, 'code-used') });
    expect(await sdk.registerAccount(app, { username: 'a' })).toEqual({ status: 200, body: { ok: true, code: 'registered' } });
    expect(await sdk.resetPassword(app, { username: 'b' })).toEqual({ status: 403, body: { ok: false, code: 'code-used' } });
    expect(asked).toEqual([['register', { username: 'a' }], ['reset-password', { username: 'b' }]]);
});

it('ត្រឡប់មកផ្ទាំង App វិញ ➜ ពិនិត្យបណ្តាញភ្លាម · ផ្ទាំងលាក់ ➜ មិនធ្វើអ្វី', async () => {
    const { sdk, app } = boot({});
    const db: any = sdk.getDatabase(app), online = vi.spyOn(db, 'onBrowserOnline');
    const hidden = vi.spyOn(document, 'hidden', 'get');
    const show = (value: boolean) => { hidden.mockReturnValue(value); document.dispatchEvent(new Event('visibilitychange')); return online.mock.calls.length; };
    expect([show(true), show(false)]).toEqual([0, 1]);
    await sdk.deleteApp(app);
    expect(show(false)).toBe(1);
});

it.each([['ឆ្លើយ', 200, true], ['ខូច', 503, false]] as const)('មុនចូលគណនី ៖ Server %s ➜ ស្ថានភាពភ្ជាប់ត្រូវនឹងការពិត', async (_name, status, linked) => {
    const asked = vi.fn(() => json({}, status)), seen: any[] = [];
    const { sdk, app } = boot({ health: asked });
    const db: any = sdk.getDatabase(app);
    db.onValue(db.ref('.info/connected'), (snap: any) => { seen.push(snap.val()); });
    db.goOnline();
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    await new Promise((done) => setTimeout(done, 20));
    expect(seen.at(-1)).toBe(linked);
});

it('SDK ដែល App ពិតប្រើ ៖ ស្តាប់តែថ្ងៃក្នុងជួរ · ឈប់ស្តាប់ ➜ លែងហៅ · សម្អាតជាបាច់ ➜ RPC ម្តងជាមួយកញ្ចប់ដើម', async () => {
    const DAILY = 'zoew_daily_pickup_cod_dod', batches: any[] = [], hosts = new Set<string>();
    const rows = ['2026-12-01', '2026-12-02', '2026-12-03'].map((k, i) => ({ r: DAILY, k, v: { packagesPickedUp: i + 1, pickupRevision: 1, pickupResetEpoch: 0 }, s: 1 }));
    vi.stubGlobal('fetch', vi.fn(async (input: any, init?: any) => {
        const url = String(input?.url || input), name = url.split('/rest/v1/rpc/')[1], body = init?.body ? JSON.parse(init.body) : {};
        hosts.add(new URL(url).origin);
        if (url.includes('/auth/v1/token')) return json(session());
        if (url.includes('/auth/v1/logout')) return new Response(null, { status: 204 });
        if (name === 'my_account') return json([ROW]);
        if (name === 'zoe_now') return json(Date.now());
        if (name === 'zoe_write_v2') return json({ ok: true, docs: [], now: Date.now() });
        if (name === 'zoe_pickup_cleanup_v1') { batches.push(body); return json({ ok: true, seq: 1, startSeq: 1, now: Date.now(), docs: [], results: body.p_items.map((item: any) => ({ opId: item.opId, status: 'moved' })) }); }
        return json({ seq: 1, more: false, reset: true, tenant: 't1', now: Date.now(), rows });
    }));
    const sdk: any = createZoeSupabaseSdk({ onListenerError: () => {}, onAccountBlocked: () => {}, onSessionEnded: () => {}, onTxOutcomeUnknown: () => {}, docsCache: null });
    const app = sdk.initializeApp({ supabaseUrl: BASE, supabaseKey: 'sb_publishable_test' });
    const auth = sdk.getAuth(app);
    cleanups.push(() => sdk.deleteApp(app));
    await sdk.signInWithEmailAndPassword(auth, 'a', 'pw-123456');
    acceptLocalAuthSession(auth, 'sb:' + BASE, auth.currentUser);
    expect([...hosts]).toEqual([BASE]);
    const db = sdk.getDatabase(app), days: any[] = [], all: any[] = [];
    const oneDay = sdk.query(sdk.ref(db, DAILY), sdk.orderByKey(), sdk.startAt('2026-12-02'), sdk.endBefore('2026-12-03'));
    sdk.onValue(oneDay, (snap: any) => { days.push(Object.keys(snap.val() || {})); });
    sdk.onValue(sdk.ref(db, DAILY), (snap: any) => { all.push(snap.val()?.['2026-12-02']?.packagesPickedUp); });
    await vi.waitFor(() => expect([days, all]).toEqual([[['2026-12-02']], [2]]));
    sdk.off(oneDay);
    void sdk.set(sdk.ref(db, DAILY + '/2026-12-02/packagesPickedUp'), 9);
    await vi.waitFor(() => expect(all.at(-1)).toBe(9));
    expect(days, 'ឈប់ស្តាប់ហើយ').toEqual([['2026-12-02']]);
    const items = [{ opId: 'op-1', id: 'row1' }], answer = await sdk.cleanupPickupBatch(db, items);
    expect(batches).toEqual([{ p_expected_tenant: 't1', p_items: items }]);
    expect([answer.rpc, answer.results]).toEqual(['zoe_pickup_cleanup_v1', [{ opId: 'op-1', status: 'moved' }]]);
});
