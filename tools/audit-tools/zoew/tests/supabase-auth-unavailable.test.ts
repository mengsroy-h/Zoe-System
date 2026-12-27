/**
 * ⛔ «ចូលប្រព័ន្ធមិនបានបណ្តោះអាសន្ន ≠ គ្មានសិទ្ធិ» លើ transport Supabase ៖ token ផុត (ទូរស័ព្ទដេកលើស ១ ម៉ោង) + GoTrue ដាច់/5xx លើសរយៈ
 *    ដែល supabase-js សាកឡើងវិញ (~២៥-៣០ វិ.) ➜ `getSession()` ឲ្យ `session: null` ខណៈ session នៅក្នុង storage ➜ `rpc()` មុនកែផ្ញើ **ដោយគ្មាន
 *    Authorization** ➜ 401 ➜ adapter ចាត់ជា permission_denied ចុងក្រោយ ៖ ការបិទកញ្ចប់ពេលក្រៅបណ្តាញត្រូវបោះចោល · listener ទាំងអស់ធ្លាក់ ·
 *    transaction ដែលចម្លើយបាត់ក្លាយជា `unknown`។ ឥឡូវ ៖ session នៅ ➜ `SbNetworkError('auth-unavailable')` (បណ្តោះអាសន្ន ➜ សាកឡើងវិញ)។
 *    session ត្រូវ supabase-js លុប (refresh token មិនត្រឹមត្រូវ) ➜ ឥរិយាបថដើម (គ្មាន token ➜ 401 ➜ ចាកចេញ)។
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SbNetworkError } from '../../../../ZoeW/src/services/supabase-rtdb';
import { SB_AUTH_STORAGE_KEY, createSupabaseTransport } from '../../../../ZoeW/src/services/supabase-transport';

const URL = 'https://abcdefghijklmnopqrst.supabase.co';

afterEach(() => { vi.useRealTimers(); });

function memStore() {
    const m = new Map<string, string>();
    return {
        getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
        setItem: (k: string, v: string) => { m.set(k, String(v)); },
        removeItem: (k: string) => { m.delete(k); },
        key: (i: number) => Array.from(m.keys())[i] ?? null,
        get length() { return m.size; }
    };
}

function session(expiresAt: number, token: string) {
    return { access_token: token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: expiresAt, user: { id: 'u1', email: 'a@users.zoew.invalid', aud: 'authenticated' } };
}

type AuthMode = 'down' | 'invalid' | 'ok' | 'answer';

const PAGE = '<html><head><title>Attention Required!</title></head><body>blocked</body></html>';

function fakeNetwork(auth: AuthMode, restStatus = 200, answer: [number, string] = [503, '{}']) {
    const state = { auth, restStatus, refreshes: 0, rpcAuth: [] as string[] };
    const json = (body: any, status: number) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
    const fetch = (input: any, init: any) => {
        const u = String(input && input.url ? input.url : input);
        if (u.includes('/auth/v1/token')) {
            state.refreshes++;
            if (state.auth === 'down') return json({ message: 'upstream unavailable' }, 503);
            if (state.auth === 'answer') return Promise.resolve(new Response(answer[1], { status: answer[0], headers: { 'content-type': answer[1].startsWith('<') ? 'text/html' : 'application/json' } }));
            if (state.auth === 'invalid') return json({ code: 'refresh_token_not_found', error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 400);
            return json(session(Math.floor(Date.now() / 1000) + 3600, 'fresh.token.x'), 200);
        }
        const headers = (init && init.headers) || {};
        const authz = String(headers.Authorization || '');
        state.rpcAuth.push(authz);
        if (!authz) return json({ code: 'PGRST301', message: 'JWT required' }, 401);
        return json({ ok: 1 }, state.restStatus);
    };
    return { state, fetch };
}

function transportWith(net: ReturnType<typeof fakeNetwork>, withSession = true) {
    const local = memStore();
    const t = createSupabaseTransport({ supabaseUrl: URL, supabaseKey: 'sb_publishable_test' }, { fetch: net.fetch, localStorage: local, sessionStorage: memStore(), fetchTimeoutMs: 2000 });
    if (withSession) local.setItem(SB_AUTH_STORAGE_KEY, JSON.stringify(session(Math.floor(Date.now() / 1000) - 3600, 'old.token.x')));
    return { t, local };
}

async function drive(p: Promise<any>, totalMs: number) {
    let out: any = { state: 'pending' };
    p.then((value) => { out = { state: 'resolved', value }; }, (error) => { out = { state: 'rejected', error }; });
    for (let t = 0; t < totalMs && out.state === 'pending'; t += 500) await vi.advanceTimersByTimeAsync(500);
    return out;
}

describe('transport Supabase ៖ token ផុត + GoTrue មិនឆ្លើយ ➜ បណ្តោះអាសន្ន មិនមែនគ្មានសិទ្ធិ', () => {
    it('ការអាន token ដែល refresh មិនទាន់បាន ➜ រក្សាសម័យដែលនៅក្នុង storage', async () => {
        vi.useFakeTimers();
        const net = fakeNetwork('down');
        const { t, local } = transportWith(net);
        const ended: unknown[] = [];
        t.onForeignSession((next) => ended.push(next));
        try {
            const restored = await drive(t.restoreSession(), 4000);
            expect(restored.state).toBe('resolved');
            expect(restored.value.user.id).toBe('u1');
            const out = await drive(t.accessToken(), 90000);
            expect(out).toEqual({ state: 'resolved', value: null });
            expect(local.getItem(SB_AUTH_STORAGE_KEY)).not.toBeNull();
            expect(ended).toEqual([]);
        } finally {
            t.close();
        }
    });

    it('⛔ GoTrue 503 លើសរយៈសាកឡើងវិញ ➜ rpc បដិសេធជា SbNetworkError ហើយមិនផ្ញើដោយគ្មាន token', async () => {
        vi.useFakeTimers();
        const net = fakeNetwork('down');
        const { t, local } = transportWith(net);
        const out = await drive(t.rpc('zoe_write_v2', { p_expected_tenant: 't1', p_op_id: 'x', p_ops: [{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: 4100 }] }, 60000), 90000);
        expect(net.state.refreshes).toBeGreaterThan(1);
        expect(local.getItem(SB_AUTH_STORAGE_KEY)).not.toBeNull();
        expect(out.state).toBe('rejected');
        expect(out.error).toBeInstanceOf(SbNetworkError);
        expect(net.state.rpcAuth.filter((a) => !a)).toEqual([]);
    });

    it('⛔ ក្នុងរយៈ cooldown ក្រោយ refresh បរាជ័យ ➜ rpc បន្ទាប់ក៏ជា SbNetworkError ដែរ ➜ GoTrue មកវិញ ➜ rpc ជោគជ័យដោយ token ថ្មី', async () => {
        vi.useFakeTimers();
        const net = fakeNetwork('down');
        const { t } = transportWith(net);
        await drive(t.rpc('zoe_pull', {}, 20000), 25000);
        await vi.advanceTimersByTimeAsync(10000);
        const again = await drive(t.rpc('zoe_pull', {}, 20000), 5000);
        expect(again.state).toBe('rejected');
        expect(again.error).toBeInstanceOf(SbNetworkError);
        net.state.auth = 'ok';
        await vi.advanceTimersByTimeAsync(65000);
        const later = await drive(t.rpc('zoe_pull', {}, 20000), 120000);
        expect(later.state).toBe('resolved');
        expect(net.state.rpcAuth.filter((a) => !a)).toEqual([]);
        expect(net.state.rpcAuth[net.state.rpcAuth.length - 1]).toBe('Bearer fresh.token.x');
    });

    it('ទិសផ្ទុយ ៖ refresh token មិនត្រឹមត្រូវ (400) ➜ supabase-js លុប session ➜ មិនផ្ញើ RPC អនាមិក (A774 ៖ ការចាកចេញមកពី SIGNED_OUT)', async () => {
        vi.useFakeTimers();
        const net = fakeNetwork('invalid');
        const { t, local } = transportWith(net);
        const out = await drive(t.rpc('zoe_pull', {}, 20000), 30000);
        expect(local.getItem(SB_AUTH_STORAGE_KEY)).toBeNull();
        expect(out.state).toBe('rejected');
        expect(out.error).toBeInstanceOf(SbNetworkError);
        expect(out.error.unsent).toBe(true);
        expect(net.state.rpcAuth).toEqual([]);
    });

    it('A774 ៖ គ្មាន session (មិនទាន់ចូល ឬចាកចេញរួច) ➜ គ្មាន RPC អនាមិកចេញពីឧបករណ៍', async () => {
        const net = fakeNetwork('ok');
        const { t } = transportWith(net, false);
        const out = await t.rpc('zoe_pull', {}, 5000).then((v: any) => ({ state: 'resolved', v }), (e: any) => ({ state: 'rejected', error: e }));
        expect(out.state).toBe('rejected');
        expect((out as any).error).toBeInstanceOf(SbNetworkError);
        expect((out as any).error.unsent).toBe(true);
        expect(net.state.rpcAuth).toEqual([]);
    });

    const front = (message: string) => JSON.stringify({ message });
    const PASSING: Array<[string, number, string]> = [
        ['402 សេវាត្រូវដាក់កម្រិត (ហួស quota)', 402, front('Service for this project is restricted')],
        ['402 ដែលមានកូដអក្សរ', 402, JSON.stringify({ code: 'exceed_egress_quota', message: 'restricted' })],
        ['403 ទំព័រ HTML របស់ជញ្ជាំងភ្លើង', 403, PAGE],
        ['403 `{message}`', 403, front('Forbidden')],
        ['403 ដែលមានតែលេខ `{code: 403}` (មិនមែនកូដរបស់ GoTrue)', 403, JSON.stringify({ code: 403, message: 'Forbidden' })],
        ['403 `{error: {…}}`', 403, JSON.stringify({ error: { code: 403, message: 'Forbidden' } })],
        ['400 ទំព័រ HTML', 400, PAGE],
        ['404 `{message}` ពេល route មិនទាន់រួច', 404, front('no Route matched with those values')],
        ['408', 408, front('Request timed out')],
        ['408 `request_timeout`', 408, JSON.stringify({ code: 'request_timeout', message: 'Processing this request timed out' })],
        ['409 `conflict` (ផ្ទាំងផ្សេងកំពុងបន្តវគ្គ)', 409, JSON.stringify({ code: 'conflict', message: 'Too many concurrent token refresh requests on the same session or refresh token' })],
        ['425', 425, PAGE],
        ['425 `{error}`', 425, JSON.stringify({ error: 'Too Early' })],
        ['429', 429, front('API rate limit exceeded')],
        ['429 `over_request_rate_limit`', 429, JSON.stringify({ code: 'over_request_rate_limit', message: 'Request rate limit reached' })],
        ['500 ទំព័រ HTML', 500, PAGE],
        ['500 `unexpected_failure`', 500, JSON.stringify({ code: 'unexpected_failure', message: 'x' })],
        ['540 គម្រោងផ្អាក', 540, PAGE],
        ['540 `{error}`', 540, JSON.stringify({ error: 'project_paused', message: 'Project paused' })],
        ['544 gateway ហួសពេល', 544, front('Request timed out')]
    ];

    for (const [name, status, body] of PASSING) {
        it('⛔ ការបន្តវគ្គត្រូវច្រកមុខឆ្លើយ ' + name + ' ➜ នៅចូលប្រព័ន្ធដដែល ➜ សេវាមកវិញ ដំណើរការដោយខ្លួនឯង', async () => {
            vi.useFakeTimers();
            const net = fakeNetwork('answer', 200, [status, body]);
            const { t, local } = transportWith(net);
            const events: string[] = [];
            t.onSession((event: string) => { events.push(event); });
            const out = await drive(t.rpc('zoe_pull', {}, 20000), 40000);
            expect(out.state).toBe('rejected');
            expect(out.error).toBeInstanceOf(SbNetworkError);
            expect(out.error.unsent).toBe(true);
            expect(local.getItem(SB_AUTH_STORAGE_KEY)).not.toBeNull();
            expect(events).not.toContain('SIGNED_OUT');
            expect(net.state.rpcAuth).toEqual([]);
            net.state.auth = 'ok';
            await vi.advanceTimersByTimeAsync(65000);
            const later = await drive(t.rpc('zoe_pull', {}, 20000), 120000);
            expect(later.state).toBe('resolved');
            expect(net.state.rpcAuth.at(-1)).toBe('Bearer fresh.token.x');
        });
    }

    const FINAL: Array<[string, number, string]> = [
        ['400 refresh_token_not_found', 400, JSON.stringify({ code: 'refresh_token_not_found', message: 'Invalid Refresh Token: Refresh Token Not Found' })],
        ['400 refresh_token_already_used (ទម្រង់ចាស់ `error_code`)', 400, JSON.stringify({ code: 400, error_code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' })],
        ['400 `{code, msg}` គ្មានកូដអក្សរ', 400, JSON.stringify({ code: 400, msg: 'Invalid Refresh Token' })],
        ['400 invalid_grant (ទម្រង់ OAuth)', 400, JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid Refresh Token' })],
        ['403 user_banned', 403, JSON.stringify({ code: 'user_banned', message: 'User is banned' })],
        ['403 user_banned (តែ `error_code`)', 403, JSON.stringify({ code: 403, error_code: 'user_banned' })],
        ['404 user_not_found', 404, JSON.stringify({ code: 'user_not_found', message: 'User not found' })],
        ['422 validation_failed', 422, JSON.stringify({ code: 'validation_failed', message: 'x' })],
        ['401 key របស់ Config ខុស', 401, front('Invalid API key')]
    ];

    for (const [name, status, body] of FINAL) {
        it('ទិសផ្ទុយ ៖ server ចូលប្រព័ន្ធបដិសេធពិត ' + name + ' ➜ ចាកចេញ (session ត្រូវលុប)', async () => {
            vi.useFakeTimers();
            const net = fakeNetwork('answer', 200, [status, body]);
            const { t, local } = transportWith(net);
            const events: string[] = [];
            t.onSession((event: string) => { events.push(event); });
            const out = await drive(t.rpc('zoe_pull', {}, 20000), 40000);
            expect(out.state).toBe('rejected');
            expect(local.getItem(SB_AUTH_STORAGE_KEY)).toBeNull();
            expect(events).toContain('SIGNED_OUT');
            expect(net.state.rpcAuth).toEqual([]);
        });
    }

    it('ការចូលដោយពាក្យសម្ងាត់មិនត្រូវប្តូរ ៖ លេខរបស់ server ទៅដល់អ្នកហៅ (402 · 429 · 403) ➜ សារត្រឹមត្រូវ', async () => {
        for (const status of [402, 429, 403]) {
            const net = fakeNetwork('answer', 200, [status, JSON.stringify({ code: 'x_' + status, message: 'm' + status })]);
            const { t } = transportWith(net, false);
            const out: any = await t.signIn('a@users.zoew.invalid', 'p').then((v: any) => ({ v }), (e: any) => ({ e }));
            expect(JSON.stringify([out.e && out.e.status, out.v && out.v.error && out.v.error.status]), String(status)).toContain(String(status));
        }
    });
});
