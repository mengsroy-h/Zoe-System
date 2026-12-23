import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { loadSupabaseFb } from '../../../../ZoeW/src/services/firebase-init';
import { createSupabaseTransport, SB_AUTH_STORAGE_KEY } from '../../../../ZoeW/src/services/supabase-transport';

/**
 * តេស្ត SDK Supabase ទាំងអស់ដាក់ env និងឃ្លាំងក្លែង ➜ ខ្សែដែល App ពិតប្រើ (env ➜ toast · ឃ្លាំងរបស់ browser) មិនដែលរត់ ៖
 * callback ដែលលែងប្រាប់ ឬវគ្គដែលលែងចងចាំ នៅបៃតងទាំងអស់។
 */
const app = vi.hoisted(() => ({ env: null as any }));
vi.mock('../../../../ZoeW/src/services/supabase-backend', () => ({ createZoeSupabaseSdk: (env: any) => { app.env = env; return { __supabase: true }; } }));

const URL = 'https://abcdefghijklmnopqrst.supabase.co';
const nowSec = () => Math.floor(Date.now() / 1000);
const open: any[] = [];
function reply(input: any) {
    const json = (body: any) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    return String(input && input.url ? input.url : input).includes('/auth/v1/token')
        ? json({ access_token: 'live.token.x', refresh_token: 'refresh', token_type: 'bearer', expires_in: 3600, expires_at: nowSec() + 3600,
            user: { id: 'u1', email: 'a@users.zoew.invalid', aud: 'authenticated' } })
        : json([]);
}
const transport = () => { const t: any = createSupabaseTransport({ supabaseUrl: URL, supabaseKey: 'sb_publishable_test' }, { fetch: vi.fn(async (input: any) => reply(input)) }); open.push(t); return t; };

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); uiState.toasts = []; });
afterEach(() => { open.splice(0).forEach((t) => t.close()); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Supabase ៖ ការជូនដំណឹងរបស់ backend ដល់អ្នកប្រើក្នុង App ពិត', () => {
    it.each(['onSessionEnded', 'onAccountBlocked', 'onClockSkew'])('%s ➜ អ្នកប្រើឃើញសារដដែលពី backend', async (callback) => {
        await loadSupabaseFb();
        app.env[callback]('សារសាកល្បងពី server');
        expect(uiState.toasts.map((toast: any) => toast.msg)).toEqual([expect.stringContaining('សារសាកល្បងពី server')]);
    });

    it('កំហុសក្នុង listener ➜ ទៅ ZoeErrors · ការសរសេរមិនទាន់ផ្ទៀងផ្ទាត់ ➜ សារស្ថានភាពគណនាឡើងវិញភ្លាម', async () => {
        const capture = vi.fn(), error = new Error('listener');
        vi.stubGlobal('ZoeErrors', { capture });
        vi.spyOn(console, 'error').mockImplementation(() => {});
        await loadSupabaseFb();
        app.env.onListenerError(error);
        expect(capture.mock.calls).toEqual([[error, { context: 'Supabase listener callback' }]]);
        viewState.connectionText = 'សារចាស់';
        app.env.onWriteRecovery({ blocked: 1 });
        expect(viewState.connectionText).not.toBe('សារចាស់');
    });

    it('ផ្ទុកកូដ Supabase មិនបាន (បណ្តាញដាច់) ➜ ប្រាប់ថា SDK មិនទាន់មាន ហើយការសាកបន្ទាប់ផ្ទុកឡើងវិញពិត', async () => {
        let offline = true;
        vi.resetModules();
        vi.doMock('../../../../ZoeW/src/services/supabase-backend', () => {
            if (offline) throw new Error('Failed to fetch dynamically imported module');
            return { createZoeSupabaseSdk: () => ({ __supabase: 'ផ្ទុកឡើងវិញ' }) };
        });
        const fresh = await import('../../../../ZoeW/src/services/firebase-init');
        await expect(fresh.loadSupabaseFb()).rejects.toMatchObject({ code: 'SDK_UNAVAILABLE' });
        offline = false;
        expect(await fresh.loadSupabaseFb()).toEqual({ __supabase: 'ផ្ទុកឡើងវិញ' });
    });
});

describe('Supabase ៖ វគ្គចូលប្រព័ន្ធចងចាំក្នុងឃ្លាំងពិតរបស់ browser', () => {
    it.each([['local', 'localStorage', 'sessionStorage'], ['session', 'sessionStorage', 'localStorage']])('ចូលបែប %s ➜ វគ្គនៅតែក្នុង %s ហើយបើក App ម្ដងទៀតនៅចូលដដែល', async (mode, holds, empty) => {
        const first = transport();
        first.setPersistence(mode);
        await first.signIn('a@users.zoew.invalid', 'password');
        expect((window as any)[holds].getItem(SB_AUTH_STORAGE_KEY)).toContain('live.token.x');
        expect((window as any)[empty].getItem(SB_AUTH_STORAGE_KEY)).toBeNull();
        first.close();
        expect((await transport().restoreSession())?.user?.id).toBe('u1');
    });
});
