/**
 * ⛔ សំណើម្ចាស់គម្រោង (2026-12-15 ៖ «ចំណុចដែលត្រូវការការសម្រេចរបស់ខ្ញុំ ... កែសម្រួលអោយត្រឹមត្រូវបំផុតតាមស្តង់ដារ») ៖
 *    គណនី ZoeW ដែលផ្ទៀងរួច តែគ្មានលេខសាខា ZTO (ហាង Supabase គ្មាន `branch_code` · គណនី Firebase លើគម្រោងដែលចងសាខា តែ email គ្មានសាខា)
 *    ឬលេខសាខាដែលការចង `FIREBASE_PROJECT_IDS` មិនរាប់ ➜ មិនមែន «សាខាផ្សេង» ទេ។
 *    Guard (ធ្លាក់លើកូដមុនកែ) ៖ Server បដិសេធមុន Login ZTO ដោយហេតុផលផ្ទាល់ខ្លួន (`site:missing` · `site:project-branch` ·
 *    `branch:no-account-site` · `branch:project-mismatch`) · App រក្សា refresh token · ប្រាប់អ្វីត្រូវកែ (ម្តងក្នុងមួយវគ្គ) · មិនហៅ Server
 *    រៀងរាល់ ២ នាទី · ជាសះស្បើយដោយខ្លួនឯងពេលអ្នកលក់កំណត់លេខសាខា។ Control ៖ សាខាផ្សេងពិតនៅលុប refresh token ដូចមុន (A672)។
 *    App ពិត + Function ពិត + ZTO Palm ក្លែង (`zto-palm-harness.ts`) លើ backend ទាំង ២។
 */
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from './native/react-harness';
import { setFieldValue } from '../../../../ZoeW/src/app/refs';
import { LookupApiConfigModal } from '../../../../ZoeW/src/app/components/modals/LookupApiConfigModal';
import { scanState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { openLookupApiConfigModal } from '../../../../ZoeW/src/features/lookup-config';
import { attemptAutoLookup } from '../../../../ZoeW/src/features/auto-lookup';
import { healthLookupRow } from '../../../../ZoeW/src/features/health-check';
import { runZtoListSyncPreview } from '../../../../ZoeW/src/features/zto-list-sync';
import {
    PALM_REFRESH_AGE_MS, PALM_REFRESH_CONFIG_RETRY_MS, PALM_REFRESH_REJECTED_GAP_MS, PALM_REFRESH_RETRY_MS, cancelZtoPalmLogin,
    connectSharedZtoPalm, noteZtoPalmSessionRejected, palmRefreshHeld, refreshZtoPalmSession, resetZtoPalmRefresh, submitZtoPalmLogin
} from '../../../../ZoeW/src/features/zto-palm-login';
import { encryptLookupSecret } from '../../../../ZoeW/src/services/crypto';
import { failureMessage } from '../../../../ZoeW/src/services/palm-sign-transport';
import {
    ARRIVED, KEY, NOW, OTHER_SITE, SITE, fn, fx, identityToken, noteText, palmLoginBody, setupWorld, signIn,
    storePalmConfig, supabaseToken, teardownWorld, toastTexts, world, type Backend
} from './zto-palm-harness';
import { getLookupApiConfig } from '../../../../ZoeW/src/services/lookup-mode';

const STORE = 'zoew_lookup_api_config';
const stored = () => JSON.parse(String(appLocalStore.getItem(STORE)));
const UNSET_TEXT = 'មិនទាន់មានលេខសាខា ZTO';

afterEach(() => {
    act(() => cancelZtoPalmLogin());
    unmount();
    uiState.modalDisplay = {};
    uiState.isModalOpen = false;
    resetZtoPalmRefresh();
    teardownWorld();
});

function bindProjectToBranch() {
    process.env.FIREBASE_PROJECT_IDS = fx.TEST_PROJECT + ':' + SITE;
    fn.resetCachesForTests();
}

function unsetToken(backend: Backend) {
    if (backend === 'firebase') return fx.tokenForSite('');
    const token = supabaseToken('user-without-branch');
    world.sbAccounts.set(token, [{ tenant_id: 't-' + SITE, branch_code: '', status: 'active' }]);
    return token;
}

async function serve(query: Record<string, string>, idToken: string, init: { session?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = { 'x-zoe-proxy-key': KEY, 'x-zoe-id-token': idToken };
    if (init.session) headers['x-zoe-palm-token'] = init.session;
    const res = await fn.handler({ httpMethod: init.body === undefined ? 'GET' : 'POST', headers, queryStringParameters: query,
        body: init.body === undefined ? '' : JSON.stringify(init.body) });
    return { status: res.statusCode, body: JSON.parse(res.body) };
}

function countRefreshCalls() {
    const calls: string[] = [];
    const inner = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (u: any, init: any) => {
        if (String(u).includes('palm=refresh')) calls.push(String(u));
        return inner(u, init);
    }));
    return calls;
}

describe.each(['firebase', 'supabase'] as Backend[])('Palm ៖ គណនី ZoeW គ្មានលេខសាខា ZTO (backend %s · identity require)', (backend) => {
    it('Server បដិសេធមុន Login ZTO ដោយហេតុផល «គ្មានសាខា» លើគ្រប់ផ្លូវ (login · refresh · ស្កេន · status · 🩺 · បញ្ជី · ប្រើ Login ហាង)', async () => {
        const { session } = await setupWorld(backend, 'require');
        if (backend === 'firebase') bindProjectToBranch();
        const token = unsetToken(backend);
        world.logins.length = 0;

        const login = await serve({ palm: 'login' }, token, { body: { username: 'palm-user', password: 'palm-pass', deviceSn: 'zoew-harness-device' } });
        expect(login, 'login').toEqual({ status: 403, body: { code: 'ZTO_OTHER_BRANCH', reason: 'site:missing' } });
        expect(world.logins, 'គ្មាន Login ZTO ឥតប្រយោជន៍').toHaveLength(0);

        const lookup = await serve({ palm: '1', barcode: ARRIVED[0] }, token, { session });
        expect(lookup.body, 'ស្កេន').toMatchObject({ found: false, code: 'ZTO_OTHER_BRANCH', reason: 'branch:no-account-site' });
        const status = await serve({ palm: '1', barcode: ARRIVED[0], status: '1' }, token, { session });
        expect(status.body, 'status').toMatchObject({ found: false, code: 'ZTO_OTHER_BRANCH', reason: 'branch:no-account-site' });
        const health = await serve({ palm: '1', health: '1' }, token, { session });
        expect(health, '🩺').toEqual({ status: 403, body: { code: 'ZTO_OTHER_BRANCH', provider: 'zto-palm', reason: 'site:missing' } });
        const list = await serve({ palm: '1', list: '1', signed: '1', from: '2026-10-05', to: '2026-10-06', page: '1' }, token, { session });
        expect(list.body, 'បញ្ជី').toMatchObject({ enabled: false, code: 'ZTO_LIST_NOT_CONFIGURED', reason: 'site:missing' });
        const shared = await serve({ palm: 'status' }, token);
        expect(shared, 'ប្រើ Login ហាង').toEqual({ status: 200, body: { success: true, provider: 'zto-palm', shared: false, rejected: false,
            branchUnset: true, reason: 'site:missing' } });
        const sign = await serve({ palm: 'sign' }, token, { session, body: { barcode: ARRIVED[0], stage: 'status', requestId: '00000000-0000-4000-8000-000000000001' } });
        expect(sign, 'Sign').toEqual({ status: 403, body: { code: 'ZTO_OTHER_BRANCH', reason: 'site:missing' } });
        expect(failureMessage(sign.body.code, sign.body.reason), 'Sign ៖ សារគ្មានលេខសាខា (មិនមែន «មិនត្រូវគ្នា»)').toContain(UNSET_TEXT);
        expect(failureMessage('ZTO_OTHER_BRANCH', 'branch:other'), 'control ៖ សាខាផ្សេងពិត').not.toContain(UNSET_TEXT);
        expect(world.zto, 'គ្មានការអាន ZTO').toEqual([]);
        expect(world.logins).toHaveLength(0);
    });

    it('refresh ផ្ទៃក្រោយ ៖ រក្សា refresh token · សារម្តង · មិនហៅ Server រៀងរាល់ ២ នាទី · ជាសះស្បើយពេលកំណត់លេខសាខា', async () => {
        await setupWorld(backend, 'require');
        if (backend === 'firebase') bindProjectToBranch();
        resetZtoPalmRefresh();
        const body = await palmLoginBody('palm-user', identityToken(backend));
        await storePalmConfig(backend, body.sessionToken, undefined, {
            palmRefreshTokenEnc: await encryptLookupSecret(body.refreshToken), palmLoginAt: NOW - PALM_REFRESH_AGE_MS - 60000, palmExpiresAt: body.expiresAt
        });
        signIn(backend, unsetToken(backend), SITE);
        uiState.toasts = [];
        world.logins.length = 0;
        const calls = countRefreshCalls();

        const first = await refreshZtoPalmSession();
        expect({ first, kept: !!stored().palmRefreshTokenEnc, logins: world.logins.length, calls: calls.length })
            .toEqual({ first: 'held', kept: true, logins: 0, calls: 1 });
        const toasts = toastTexts();
        expect(toasts, 'សារមួយប្រាប់មូលហេតុពិត').toHaveLength(1);
        expect(toasts[0]).toContain(UNSET_TEXT);
        expect(toasts[0]).not.toContain('សាខាផ្សេង');

        for (let i = 1; i <= 5; i++) {
            vi.setSystemTime(new Date(NOW + i * (PALM_REFRESH_RETRY_MS + 1000)));
            expect(await refreshZtoPalmSession()).toBe('skipped');
            vi.setSystemTime(new Date(NOW + i * (PALM_REFRESH_RETRY_MS + 1000) + PALM_REFRESH_REJECTED_GAP_MS + 1000));
            expect(noteZtoPalmSessionRejected(getLookupApiConfig()), 'Palm 401 ពេលរង់ចាំការកំណត់ ➜ មិនមែន «កំពុង Login ឡើងវិញ»').toBe(false);
            expect(await refreshZtoPalmSession()).toBe('skipped');
        }
        expect(calls, 'ក្នុងគម្លាតការកំណត់ ៖ គ្មានការហៅ Server (Palm 401 មិនលុបការរង់ចាំ ១៥ នាទី)').toHaveLength(1);

        const inner = globalThis.fetch;
        vi.stubGlobal('fetch', vi.fn(async (u: any, init: any) => {
            if (String(u).includes('barcode=')) {
                return new Response(JSON.stringify({ code: 'ZTO_AUTH_EXPIRED', reason: 'palm:no-session' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
            }
            return inner(u, init);
        }));
        scanState.pendingBarcode = ARRIVED[1];
        scanState.phoneModalTyped = false;
        uiState.isModalOpen = true;
        await act(async () => { await attemptAutoLookup(ARRIVED[1]); });
        uiState.isModalOpen = false;
        expect(viewState.lookupStatus.text, 'ស្កេនពេលរង់ចាំការកំណត់ ៖ សារដូច toast (មិនប្រាប់ឲ្យ Login ដោយដៃ)').toContain(UNSET_TEXT);
        expect(viewState.lookupStatus.text).not.toContain('សូម Login ZTO ម្តងទៀត');
        vi.stubGlobal('fetch', inner);
        expect(calls).toHaveLength(1);

        vi.setSystemTime(new Date(NOW + PALM_REFRESH_CONFIG_RETRY_MS + 1000));
        expect(await refreshZtoPalmSession()).toBe('held');
        expect(calls).toHaveLength(2);
        expect(toastTexts(), 'សារមិនស្ទួន').toHaveLength(1);
        expect(stored().palmRefreshTokenEnc).toBeTruthy();

        signIn(backend, identityToken(backend, SITE), SITE);
        vi.setSystemTime(new Date(NOW + 2 * PALM_REFRESH_CONFIG_RETRY_MS + 2000));
        expect(await refreshZtoPalmSession(), 'អ្នកលក់កំណត់លេខសាខា ➜ refresh ដំណើរការវិញ').toBe('renewed');
        expect(world.logins).toHaveLength(1);
        expect(stored().palmRefreshTokenEnc).toBeTruthy();
    });

    it('Login ZTO ដោយដៃជោគជ័យ (អ្នកលក់កំណត់លេខសាខារួច) ➜ បញ្ចប់ការរង់ចាំ ➜ 401 ពិតរបស់ស្កេនមិនបង្ហាញ «គ្មានលេខសាខា»', async () => {
        await setupWorld(backend, 'require');
        if (backend === 'firebase') bindProjectToBranch();
        resetZtoPalmRefresh();
        const body = await palmLoginBody('palm-user', identityToken(backend));
        await storePalmConfig(backend, body.sessionToken, undefined, {
            palmRefreshTokenEnc: await encryptLookupSecret(body.refreshToken), palmLoginAt: NOW - PALM_REFRESH_AGE_MS - 60000, palmExpiresAt: body.expiresAt
        });
        signIn(backend, unsetToken(backend), SITE);
        expect(await refreshZtoPalmSession()).toBe('held');

        signIn(backend, identityToken(backend, SITE), SITE);
        mount(<LookupApiConfigModal />);
        act(() => openLookupApiConfigModal());
        setFieldValue('ztoPalmUsernameInput', 'palm-user');
        setFieldValue('ztoPalmPasswordInput', 'palm-pass');
        await act(async () => { await submitZtoPalmLogin(); });
        expect(viewState.palmLoginConnected, 'Login ZTO ដោយដៃបាន').toBe(true);
        act(() => { uiState.modalDisplay = {}; uiState.isModalOpen = false; });

        const inner = globalThis.fetch;
        vi.stubGlobal('fetch', vi.fn(async (u: any, init: any) => {
            if (String(u).includes('barcode=')) {
                return new Response(JSON.stringify({ code: 'ZTO_AUTH_EXPIRED', reason: 'palm:login-rejected' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
            }
            return inner(u, init);
        }));
        scanState.pendingBarcode = ARRIVED[2];
        scanState.phoneModalTyped = false;
        uiState.isModalOpen = true;
        await act(async () => { await attemptAutoLookup(ARRIVED[2]); });
        uiState.isModalOpen = false;
        vi.stubGlobal('fetch', inner);
        expect(viewState.lookupStatus.text, 'ការរង់ចាំចប់ ➜ ប្រាប់មូលហេតុ session ពិត').not.toContain(UNSET_TEXT);
    });

    it('ការរង់ចាំចងនឹង Login ZTO ដែលវាបានរង់ចាំ ៖ ផ្ទាំងផ្សេង Login ថ្មី (refresh token ផ្សេង) ➜ ផ្ទាំងនេះលែងរង់ចាំ', async () => {
        await setupWorld(backend, 'require');
        if (backend === 'firebase') bindProjectToBranch();
        resetZtoPalmRefresh();
        const body = await palmLoginBody('palm-user', identityToken(backend));
        await storePalmConfig(backend, body.sessionToken, undefined, {
            palmRefreshTokenEnc: await encryptLookupSecret(body.refreshToken), palmLoginAt: NOW - PALM_REFRESH_AGE_MS - 60000, palmExpiresAt: body.expiresAt
        });
        signIn(backend, unsetToken(backend), SITE);
        expect(await refreshZtoPalmSession()).toBe('held');
        expect(palmRefreshHeld()).toBe(true);
        const inner = globalThis.fetch;
        vi.stubGlobal('fetch', vi.fn(async (u: any, init: any) => {
            if (String(u).includes('list=1')) {
                return new Response(JSON.stringify({ code: 'ZTO_AUTH_EXPIRED', reason: 'palm:no-session' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
            }
            return inner(u, init);
        }));
        await runZtoListSyncPreview();
        vi.stubGlobal('fetch', inner);
        expect(noteText(), 'ទាញបញ្ជីពេលរង់ចាំការកំណត់ ៖ ប្រាប់មូលហេតុពិត (មិនមែន «កំពុង Login ឡើងវិញ»)').toContain(UNSET_TEXT);
        expect(noteText()).not.toContain('កំពុង Login ឡើងវិញ');
        vi.stubGlobal('fetch', vi.fn(async (u: any, init: any) => {
            if (String(u).includes('verify=1')) {
                return new Response(JSON.stringify({ code: 'ZTO_AUTH_EXPIRED', reason: 'palm:no-session' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
            }
            return inner(u, init);
        }));
        const row = await healthLookupRow();
        vi.stubGlobal('fetch', inner);
        expect(row.detail, '🩺 ពេលរង់ចាំការកំណត់ ៖ មូលហេតុពិត (មិនមែន «Login ម្តងទៀត»)').toContain(UNSET_TEXT);
        const signText = failureMessage('ZTO_AUTH_EXPIRED', 'palm:no-session', getLookupApiConfig());
        expect(signText, 'Sign ពេលរង់ចាំការកំណត់ ៖ មូលហេតុពិត').toContain(UNSET_TEXT);
        expect(failureMessage('ZTO_AUTH_EXPIRED', 'palm:no-session'), 'control ៖ គ្មាន cfg ➜ សារដើម').not.toContain(UNSET_TEXT);
        const next = stored();
        next.palmRefreshTokenEnc = await encryptLookupSecret('refresh-from-another-tab');
        appLocalStore.setItem(STORE, JSON.stringify(next));
        expect(palmRefreshHeld(), 'Login ZTO ផ្សេង ➜ ការរង់ចាំចាស់មិនប៉ះវា').toBe(false);
        const calls = countRefreshCalls();
        await refreshZtoPalmSession();
        expect(calls, 'refresh ដំណើរការវិញភ្លាម').toHaveLength(1);
    });

    it('App ប្រាប់ «គ្មានលេខសាខា» មិនមែន «សាខាផ្សេង» ៖ ប្រើ Login ហាង · ស្កេន · 🩺 · ទាញបញ្ជី', async () => {
        await setupWorld(backend, 'require');
        if (backend === 'firebase') bindProjectToBranch();
        signIn(backend, unsetToken(backend), SITE);
        world.logins.length = 0;

        mount(<LookupApiConfigModal />);
        act(() => openLookupApiConfigModal());
        await act(async () => { await connectSharedZtoPalm(); });
        expect(viewState.palmLoginStatus).toContain(UNSET_TEXT);
        expect(viewState.palmLoginStatus).not.toContain('សាខាផ្សេង');
        act(() => { uiState.modalDisplay = {}; uiState.isModalOpen = false; });

        scanState.pendingBarcode = ARRIVED[0];
        scanState.phoneModalTyped = false;
        uiState.isModalOpen = true;
        await act(async () => { await attemptAutoLookup(ARRIVED[0]); });
        expect(viewState.lookupStatus.text).toContain(UNSET_TEXT);
        expect(viewState.lookupStatus.text).not.toContain('សាខាផ្សេង');
        uiState.isModalOpen = false;

        const row = await healthLookupRow();
        expect(row.detail).toContain(UNSET_TEXT);
        expect(row.detail).not.toContain('សាខាផ្សេង');

        await runZtoListSyncPreview();
        expect(noteText(), 'ទាញបញ្ជី ៖ សារដូចស្កេន · 🩺 · Login').toContain(UNSET_TEXT);
        expect(noteText()).not.toContain('សាខាផ្សេង');
        expect(world.logins).toHaveLength(0);
    });

    it('control ៖ គណនី Palm ជាសាខាផ្សេងពិត ➜ refresh លុប refresh token (A672) · ស្កេនប្រាប់ «សាខាផ្សេង»', async () => {
        await setupWorld(backend, 'require');
        resetZtoPalmRefresh();
        const body = await palmLoginBody('palm-user', identityToken(backend));
        await storePalmConfig(backend, body.sessionToken, undefined, {
            palmRefreshTokenEnc: await encryptLookupSecret(body.refreshToken), palmLoginAt: NOW - PALM_REFRESH_AGE_MS - 60000, palmExpiresAt: body.expiresAt
        });
        world.loginSites.set('palm-user', OTHER_SITE);
        expect(await refreshZtoPalmSession()).toBe('rejected');
        expect(stored().palmRefreshTokenEnc).toBeUndefined();
        expect(toastTexts().join(' ')).toContain('សាខាផ្សេង');

        signIn(backend, identityToken(backend, OTHER_SITE), OTHER_SITE);
        await storePalmConfig(backend, body.sessionToken, OTHER_SITE);
        scanState.pendingBarcode = ARRIVED[0];
        scanState.phoneModalTyped = false;
        uiState.isModalOpen = true;
        await act(async () => { await attemptAutoLookup(ARRIVED[0]); });
        expect(viewState.lookupStatus.text).toContain('សាខាផ្សេង');
        expect(viewState.lookupStatus.text).not.toContain('Netlify');
    });
});

describe('Palm ៖ គណនីគ្មានលេខសាខា លើគម្រោង Firebase ដែលមិនចងសាខា', () => {
    it('Sign · status ៖ មូលហេតុ «គ្មានលេខសាខា» ដូចគ្នា (មិនមែន «សាខាមិនត្រូវគ្នា»)', async () => {
        const { session } = await setupWorld('firebase', 'require');
        const token = fx.tokenForSite('');
        const status = await serve({ palm: '1', barcode: ARRIVED[0], status: '1' }, token, { session });
        const sign = await serve({ palm: 'sign' }, token, { session, body: { barcode: ARRIVED[0], stage: 'status', requestId: '00000000-0000-4000-8000-000000000002' } });
        if (status.body.code === 'ZTO_OTHER_BRANCH') expect(status.body.reason, 'status').toBe('branch:no-account-site');
        if (sign.status === 403) {
            expect(sign.body, 'Sign').toEqual({ code: 'ZTO_OTHER_BRANCH', reason: 'site:missing' });
            expect(failureMessage(sign.body.code, sign.body.reason)).toContain(UNSET_TEXT);
        }
        expect([status.body.code, sign.status], 'ជាន់អប្បបរមា ៖ ផ្លូវទាំងពីរបដិសេធ').toEqual(['ZTO_OTHER_BRANCH', 403]);
        expect(world.zto).toEqual([]);
    });
});

describe('Palm ៖ លេខសាខា email មិនស្ថិតក្នុងការចង FIREBASE_PROJECT_IDS (Firebase · mismatch)', () => {
    it('Server បដិសេធមុន Login ZTO ដោយ site:project-branch · ស្កេន branch:project-mismatch · App ប្រាប់ឲ្យកែការកំណត់', async () => {
        const { session } = await setupWorld('firebase', 'require');
        bindProjectToBranch();
        const token = fx.tokenForSite(OTHER_SITE);
        world.logins.length = 0;
        const login = await serve({ palm: 'login' }, token, { body: { username: 'palm-user', password: 'palm-pass', deviceSn: 'zoew-harness-device' } });
        expect(login).toEqual({ status: 403, body: { code: 'ZTO_OTHER_BRANCH', reason: 'site:project-branch' } });
        expect(world.logins).toHaveLength(0);
        const lookup = await serve({ palm: '1', barcode: ARRIVED[0] }, token, { session });
        expect(lookup.body).toMatchObject({ found: false, code: 'ZTO_OTHER_BRANCH', reason: 'branch:project-mismatch' });

        signIn('firebase', token, SITE);
        scanState.pendingBarcode = ARRIVED[0];
        scanState.phoneModalTyped = false;
        uiState.isModalOpen = true;
        await act(async () => { await attemptAutoLookup(ARRIVED[0]); });
        expect(viewState.lookupStatus.text).toContain(UNSET_TEXT);
        expect(viewState.lookupStatus.text).toContain('branch:project-mismatch');
    });
});
