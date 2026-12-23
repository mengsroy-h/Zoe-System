import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SB_ACCOUNT_BLOCKED_TEXT, SB_LOGIN_DOMAIN_DEFAULT, createSupabaseSdk } from '../../../../ZoeW/src/services/supabase-sdk';
import { SB_ACCOUNT_STORAGE_KEY, SB_AUTH_STORAGE_KEY, createModeStorage, createSupabaseTransport } from '../../../../ZoeW/src/services/supabase-transport';
import { createLocalWriteJournal } from '../../../../ZoeW/src/services/write-journal';
import { acceptLocalAuthSession } from '../../../../ZoeW/src/services/local-logout-intent';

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

function boot(rpcs: Record<string, () => any>, config: any = {}) {
    const local = memStore(), temp = memStore(), blocked: string[] = [], logins: string[] = [];
    const fetch = async (input: any, init?: any) => {
        const url = String(input?.url || input);
        if (url.includes('grant_type=password')) logins.push(JSON.parse(init.body).email);
        if (url.includes('/auth/v1/logout')) return new Response(null, { status: 204 });
        if (url.includes('/auth/v1/token')) return json(session());
        const name = url.split('/rest/v1/rpc/')[1];
        if (rpcs[name]) return rpcs[name]();
        if (name === 'my_account') return json([ROW]);
        if (name === 'zoe_now') return json(Date.now());
        return json({ seq: 1, more: false, reset: true, tenant: 't1', now: Date.now(), rows: [] });
    };
    const sdk = createSupabaseSdk((config: any) => createSupabaseTransport(config, { fetch, localStorage: local, sessionStorage: temp, fetchTimeoutMs: 5000 }), {
        onListenerError: () => {}, onAccountBlocked: (text: string) => { blocked.push(text); }, onSessionEnded: () => {}, onTxOutcomeUnknown: () => {}, docsCache: null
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
