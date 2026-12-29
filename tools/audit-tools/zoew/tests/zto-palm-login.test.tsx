import { acceptFixtureSession } from './helpers/accepted-session';
import { act } from 'react';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from './native/react-harness';
import { LookupApiConfigModal } from '../../../../ZoeW/src/app/components/modals/LookupApiConfigModal';
import { PhoneModal } from '../../../../ZoeW/src/app/components/modals/PhoneModal';
import { fieldValue, setFieldChecked, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { firebaseState, scanState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { openLookupApiConfigModal, saveLookupApiConfig, selectLookupMode, testLookupApiConfig } from '../../../../ZoeW/src/features/lookup-config';
import { cancelZtoPalmLogin, connectSharedZtoPalm, disconnectZtoPalm, submitZtoPalmLogin } from '../../../../ZoeW/src/features/zto-palm-login';
import { buildLookupRequestHeaders } from '../../../../ZoeW/src/features/lookup-api';
import { encryptLookupSecret, decryptLookupSecret, deriveLookupSecretKey, hashPin, restoreLookupSecretKey } from '../../../../ZoeW/src/services/crypto';
import { clearAppUnlockedForSession, completeAppUnlock, hideAppLockScreen, showAppLockScreen } from '../../../../ZoeW/src/features/app-lock';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { attemptAutoLookup } from '../../../../ZoeW/src/features/auto-lookup';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { ztoFastModeIsOn, ztoStatusFeatureConfig } from '../../../../ZoeW/src/features/zto-status';
import { buildZtoListApiUrl } from '../../../../ZoeW/src/features/zto-list-sync';
import { clearSensitiveModalFields } from '../../../../ZoeW/src/features/session';
import { healthLookupRow, ztoUpstreamTimingText } from '../../../../ZoeW/src/features/health-check';
import { buildHealthAdvice } from '../../../../ZoeW/src/features/health-advice';
import { getLookupApiConfig } from '../../../../ZoeW/src/services/lookup-mode';

const PROXY_KEY = 'synthetic-client-proxy-0123456789abcdef';
const SESSION = 'synthetic-opaque-server-palm-session';
const PASSWORD = 'synthetic-login-password';
let initialConfig = '';

function response(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function success() {
    return response({ success: true, sessionToken: SESSION, expiresAt: Date.now() + 8 * 3600000, account: { userName: 'palm-user', siteCode: 'KH001', siteName: 'Test branch' } });
}

function credentials() {
    setFieldValue('ztoPalmUsernameInput', 'palm-user');
    setFieldValue('ztoPalmPasswordInput', PASSWORD);
}

async function signIn() {
    credentials();
    vi.stubGlobal('fetch', vi.fn(async () => success()));
    await act(async () => { await submitZtoPalmLogin(); });
    expect(viewState.palmLoginConnected).toBe(true);
    return getLookupApiConfig();
}

beforeEach(async () => {
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('alert', vi.fn());
    appLocalStore.clear();
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://palm-shop.firebaseio.com' }));
    firebaseState.authGeneration++;
    firebaseState.auth = null;
    firebaseState.firebaseConfig = { databaseURL: 'https://palm-shop.firebaseio.com' } as any;
    firebaseState.fb = null;
    securityState.lookupSecretKey = await webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']) as any;
    initialConfig = JSON.stringify({ enabled: true, url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}',
        headerName: 'X-Zoe-Proxy-Key', headerValueEnc: await encryptLookupSecret(PROXY_KEY), shop: 'https://palm-shop.firebaseio.com' });
    appLocalStore.setItem('zoew_lookup_api_config', initialConfig);
    clearCustomerDataTableCache();
    mount(<><LookupApiConfigModal /><PhoneModal /></>);
    act(() => openLookupApiConfigModal());
});

afterEach(() => {
    act(() => { cancelZtoPalmLogin(); clearCustomerDataTableCache(); });
    act(() => hideAppLockScreen());
    unmount();
    securityState.lookupSecretKey = null;
    uiState.isModalOpen = false;
    uiState.modalDisplay = {};
    scanState.pendingBarcode = '';
    vi.unstubAllGlobals(); vi.unstubAllEnvs();
    delete (window as any).Capacitor;
    appLocalStore.clear();
    vi.restoreAllMocks();
});

it.each(['login', 'shared'])('Palm %s រៀបចំសោភ្ជាប់ និង ID token ព្រមគ្នា មិនផ្ញើមុនទាំងពីររួច', async (mode) => {
    credentials();
    const original = webcrypto.subtle.decrypt.bind(webcrypto.subtle);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const decrypt = vi.spyOn(webcrypto.subtle, 'decrypt').mockImplementation(async (...args) => {
        await gate;
        return original(...args);
    });
    const identity = vi.fn(async () => ({ token: 'synthetic-shop-identity' }));
    firebaseState.auth = { currentUser: { uid: 'audit-user' } } as any;
    firebaseState.fb = { getIdTokenResult: identity } as any;
    acceptFixtureSession();
    vi.stubGlobal('fetch', vi.fn(async () => mode === 'login' ? success() : response({ success: true, shared: true, account: { siteCode: 'KH001' } })));
    const work = mode === 'login' ? submitZtoPalmLogin() : connectSharedZtoPalm();
    try {
        await vi.waitFor(() => expect(decrypt).toHaveBeenCalledOnce());
        expect(identity).toHaveBeenCalledOnce();
        expect(fetch).not.toHaveBeenCalled();
        expect(appLocalStore.getItem('zoew_lookup_api_config')).toBe(initialConfig);
    } finally {
        await act(async () => { release(); await work; });
    }
    expect(fetch).toHaveBeenCalledOnce();
    expect(vi.mocked(fetch).mock.calls[0][1]?.headers).toMatchObject({ 'X-Zoe-Proxy-Key': PROXY_KEY, 'X-Zoe-Id-Token': 'synthetic-shop-identity' });
    expect(viewState.palmLoginConnected).toBe(true);
});

it.each(['device', 'shared'])('🩺 Palm %s ដែល Server ពិនិត្យ ZTO ជោគជ័យ បង្ហាញ ✅', async (source) => {
    await signIn();
    const config = getLookupApiConfig();
    if (source === 'shared') {
        delete config.palmTokenEnc;
        config.palmShared = true;
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify(config));
    }
    firebaseState.auth = { currentUser: { uid: 'audit-user' } } as any;
    firebaseState.fb = { getIdTokenResult: async () => ({ token: 'synthetic-health-identity' }) } as any;
    acceptFixtureSession();
    vi.stubGlobal('fetch', vi.fn(async () => response({ success: true, provider: 'zto-palm', configured: true, verified: true,
        session: { source, shared: source === 'shared', rejected: false, site: 'KH001' } })));
    const row = await healthLookupRow();
    expect(row.state).toBe('ok');
    expect(row.icon).toBe('✅');
    expect(row.detail).toContain('ZTO ទទួលយក');
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(new URL(String(url)).searchParams.get('verify')).toBe('1');
    expect(init?.headers).toMatchObject({ 'X-Zoe-Id-Token': 'synthetic-health-identity' });
    if (source === 'shared') expect(init?.headers).not.toHaveProperty('X-Zoe-Palm-Token');
    else expect(init?.headers).toMatchObject({ 'X-Zoe-Palm-Token': SESSION });
});
it.each([{ verified: 'true' }, { session: { source: 'unknown' } }, { success: false }, { configured: false }])('🩺 ចម្លើយមិនច្បាស់មិនបង្ហាញ ✅ (%j)', async (override) => {
    await signIn();
    vi.stubGlobal('fetch', vi.fn(async () => response({ success: true, provider: 'zto-palm', configured: true, verified: true,
        session: { source: 'shared', rejected: false }, ...override })));
    const row = await healthLookupRow();
    expect(row.state).toBe('warn');
    expect(buildHealthAdvice([row]).level).toBe('warn');
});
it('🩺 host មិនទុកចិត្តមិនទទួល session ឬ ID token', async () => {
    await signIn();
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ ...getLookupApiConfig(),
        url: 'https://untrusted.example/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}' }));
    vi.stubGlobal('fetch', vi.fn());
    expect((await healthLookupRow()).state).not.toBe('ok');
    expect(fetch).not.toHaveBeenCalled();
});

describe('Palm login UI and existing lookup flow', () => {
    it('🧪 Palm អាន queryTrackInfo និងបង្ហាញ JSON ពេញដែលអាចចម្លងបាន', async () => {
        await signIn();
        act(() => openLookupApiConfigModal());
        vi.stubGlobal('prompt', () => '77130500000012');
        const body = { success: true, queryTrackInfo: { status: true, result: [{ tracks: [{ message: 'ក'.repeat(4000), action: '03', tail: 'ចុងចម្លើយ' }] }] } };
        vi.stubGlobal('fetch', vi.fn(async () => response(body)));
        await act(async () => { await testLookupApiConfig(); });
        const [url, init] = vi.mocked(fetch).mock.calls[0];
        const query = new URL(String(url)).searchParams;
        expect(query.get('palm')).toBe('1');
        expect(query.get('track')).toBe('1');
        expect(query.has('arrivalProbe')).toBe(false);
        expect(query.get('barcode')).toBe('77130500000012');
        expect(init?.headers).toMatchObject({ 'X-Zoe-Proxy-Key': PROXY_KEY, 'X-Zoe-Palm-Token': SESSION });
        expect(document.querySelectorAll('#lookupApiTestResult')).toHaveLength(1);
        const result = document.querySelector<HTMLTextAreaElement>('#lookupApiTestResult');
        expect(result?.readOnly).toBe(true);
        expect(result?.value).toContain(JSON.stringify(body, null, 2));
        expect(result?.value).toContain('ចុងចម្លើយ');
        expect(getLookupApiConfig().url).not.toContain('track=');
        expect(getLookupApiConfig().url).not.toContain('arrivalProbe=');
        act(() => clearSensitiveModalFields());
        expect(viewState.lookupTestResult).toBe('');
    });

    it('renders the login fields and stores only PIN-encrypted secrets', async () => {
        const cfg = await signIn();
        expect(fieldValue('ztoPalmPasswordInput')).toBe('');
        const stored = appLocalStore.getItem('zoew_lookup_api_config')!;
        for (const secret of [PASSWORD, SESSION, PROXY_KEY, 'palm-user']) expect(stored).not.toContain(secret);
        expect(await decryptLookupSecret(cfg.palmTokenEnc)).toBe(SESSION);
        expect(await decryptLookupSecret(cfg.headerValueEnc)).toBe(PROXY_KEY);
        expect(cfg).toMatchObject({ enabled: true, fastMode: true, phoneField: 'phone', codField: 'cod', dodField: 'dod' });
        expect((cfg as any).provider).toBeUndefined();
        expect(cfg.palmAccount).toEqual({ siteCode: 'KH001', siteName: 'Test branch' });
        act(() => openLookupApiConfigModal());
        expect(fieldValue('ztoPalmUsernameInput')).toBe('');
        expect(viewState.palmLoginStatus).toContain('Test branch');
        expect(cfg.url).toContain('palm=1&barcode={barcode}');
        expect(viewState.palmLoginStatus).toContain('Test branch');
    });

    it('Login ដោយដៃរក្សា refreshToken (Server បិទ) ដែលអ៊ិនគ្រីបដោយសោ PIN សម្រាប់ Login ឡើងវិញនៅ background · រក្សាពេលរក្សាការកំណត់ · ផ្តាច់ ➜ លុប', async () => {
        const REFRESH = 'synthetic-sealed-refresh-token-from-server';
        credentials();
        vi.stubGlobal('fetch', vi.fn(async () => response({ success: true, sessionToken: SESSION, refreshToken: REFRESH, expiresAt: Date.now() + 8 * 3600000,
            account: { siteCode: 'KH001', siteName: 'Test branch' } })));
        const before = Date.now();
        await act(async () => { await submitZtoPalmLogin(); });
        const cfg = getLookupApiConfig();
        const stored = appLocalStore.getItem('zoew_lookup_api_config')!;
        for (const secret of [PASSWORD, REFRESH, 'palm-user']) expect(stored).not.toContain(secret);
        expect(await decryptLookupSecret(cfg.palmRefreshTokenEnc)).toBe(REFRESH);
        expect(cfg.palmLoginAt).toBeGreaterThanOrEqual(before);
        act(() => { setFieldChecked('lookupApiFastModeCheckbox', false); });
        await act(async () => { await saveLookupApiConfig(); });
        expect(getLookupApiConfig().palmRefreshTokenEnc).toEqual(cfg.palmRefreshTokenEnc);
        expect(getLookupApiConfig().palmLoginAt).toBe(cfg.palmLoginAt);
        act(() => disconnectZtoPalm());
        expect(getLookupApiConfig().palmRefreshTokenEnc).toBeUndefined();
        expect(getLookupApiConfig().palmLoginAt).toBeUndefined();
    });

    it('wires form submission to login and sends credentials only to its own Function', async () => {
        credentials();
        vi.stubGlobal('fetch', vi.fn(async () => success()));
        const form = document.getElementById('ztoPalmUsernameInput')!.closest('form')!;
        await act(async () => {
            form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            await vi.waitFor(() => expect(viewState.palmLoginConnected).toBe(true));
        });
        expect(vi.mocked(fetch).mock.calls[0][0]).toBe(window.location.origin + '/.netlify/functions/zto-order-detail?palm=login');
    });

    it('fills the existing phone/COD/DOD scan form using the encrypted Palm session', async () => {
        await signIn();
        scanState.pendingBarcode = '77130500000012';
        scanState.phoneModalTyped = false;
        uiState.isModalOpen = true;
        viewState.phoneModalBusy = false;
        vi.stubGlobal('fetch', vi.fn(async () => response({ success: true, found: true, phone: '012345678', cod: 6.55, dod: 1.25 })));
        await act(async () => { await attemptAutoLookup('77130500000012'); });
        expect(fieldValue('modalPhoneInput')).toBe('012345678');
        expect(fieldValue('modalCodInput')).toBe('6.55');
        expect(fieldValue('modalDodInput')).toBe('1.25');
        expect(vi.mocked(fetch).mock.calls[0][1]?.headers).toMatchObject({ 'X-Zoe-Proxy-Key': PROXY_KEY, 'X-Zoe-Palm-Token': SESSION });
        expect(viewState.lookupStatus.kind).toBe('lookup-status-success');
    });

    it.each(['close', 'shop', 'config', 'pin'])('ignores a late login response after %s changes', async (change) => {
        let complete!: (res: Response) => void;
        vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { complete = resolve; })));
        credentials();
        const task = submitZtoPalmLogin();
        await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
        if (change === 'close') closeModal('lookupApiConfigModal');
        if (change === 'shop') { appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://other-shop.firebaseio.com' })); firebaseState.authGeneration++; }
        if (change === 'config') appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: false }));
        if (change === 'pin') securityState.lookupSecretKey = null;
        const before = appLocalStore.getItem('zoew_lookup_api_config');
        complete(success());
        await act(async () => { await task; });
        expect(appLocalStore.getItem('zoew_lookup_api_config')).toBe(before);
        expect(fieldValue('ztoPalmPasswordInput')).toBe('');
        if (change !== 'close') expect(viewState.palmLoginStatus).toContain('ការកំណត់បានប្តូរ');
    });

    it('បិទប្រអប់ពេល Login កំពុងរត់ រួចបើកវិញ ➜ ប៊ូតុងប្រើបាន · លេខសម្ងាត់មិននៅសល់ · ចម្លើយចាស់មិនភ្ជាប់ដោយស្ងាត់', async () => {
        let complete!: (res: Response) => void;
        vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { complete = resolve; })));
        credentials();
        setFieldValue('ztoPalmProxyKeyInput', PROXY_KEY);
        const task = submitZtoPalmLogin();
        await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
        expect(viewState.palmLoginBusy).toBe(true);
        act(() => { closeModal('lookupApiConfigModal'); });
        expect([fieldValue('ztoPalmPasswordInput'), fieldValue('ztoPalmProxyKeyInput')]).toEqual(['', '']);
        act(() => openLookupApiConfigModal());
        expect(viewState.palmLoginBusy).toBe(false);
        const before = appLocalStore.getItem('zoew_lookup_api_config');
        const status = viewState.palmLoginStatus;
        setFieldValue('ztoPalmPasswordInput', 'typed-after-reopening');
        complete(success());
        await act(async () => { await task; });
        expect(appLocalStore.getItem('zoew_lookup_api_config')).toBe(before);
        expect(viewState.palmLoginConnected).toBe(false);
        expect(viewState.palmLoginStatus).toBe(status);
    });

    it('keeps the old configuration after login failure', async () => {
        credentials();
        vi.stubGlobal('fetch', vi.fn(async () => response({ code: 'ZTO_PALM_LOGIN_REJECTED' }, 401)));
        await act(async () => { await submitZtoPalmLogin(); });
        expect(appLocalStore.getItem('zoew_lookup_api_config')).toBe(initialConfig);
        expect(viewState.palmLoginStatus).toContain('មិនត្រឹមត្រូវ');
    });

    it('refuses login when PIN encryption is locked', async () => {
        securityState.lookupSecretKey = null;
        credentials();
        vi.stubGlobal('fetch', vi.fn());
        await act(async () => { await submitZtoPalmLogin(); });
        expect(fetch).not.toHaveBeenCalled();
        expect(fieldValue('ztoPalmPasswordInput')).toBe('');
    });

    it('clears Palm credentials and account details on logout', () => {
        credentials();
        viewState.palmLoginConnected = true;
        viewState.palmLoginStatus = 'Test branch';
        act(() => clearSensitiveModalFields());
        expect(fieldValue('ztoPalmPasswordInput')).toBe('');
        expect(fieldValue('ztoPalmUsernameInput')).toBe('');
        expect(viewState.palmLoginConnected).toBe(false);
        expect(viewState.palmLoginStatus).toBe('');
    });

    it('does not send the Palm session to an untrusted lookup host', async () => {
        const cfg = await signIn();
        const hostile = { ...cfg, url: 'https://evil.example/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}' };
        await expect(buildLookupRequestHeaders(hostile)).rejects.toThrow('not trusted');
    });

    it('preserves the session when saving lookup preferences', async () => {
        const cfg = await signIn();
        act(() => { setFieldChecked('lookupApiFastModeCheckbox', false); });
        await act(async () => { await saveLookupApiConfig(); });
        expect(getLookupApiConfig().palmTokenEnc).toEqual(cfg.palmTokenEnc);
        expect(getLookupApiConfig().fastMode).toBe(false);
    });

    it('disconnects Palm and clears its lookup cache and session', async () => {
        await signIn();
        expect(ztoFastModeIsOn()).toBe(true);
        expect(ztoStatusFeatureConfig()).toMatchObject({ enabled: true });
        act(() => disconnectZtoPalm());
        expect(ztoStatusFeatureConfig()).toBeNull();
        expect(getLookupApiConfig()).toMatchObject({ enabled: false });
        expect(getLookupApiConfig().palmTokenEnc).toBeUndefined();
        expect(viewState.palmLoginConnected).toBe(false);
        expect(getLookupApiConfig().url).not.toContain('palm=1');
    });

    it('uses the configured web origin for Android login', async () => {
        vi.stubEnv('VITE_NATIVE_WEB_ORIGIN', 'https://palm-zoew.netlify.app');
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        await signIn();
        expect(vi.mocked(fetch).mock.calls[0][0]).toBe('https://palm-zoew.netlify.app/.netlify/functions/zto-order-detail?palm=login');
    });

    it('sends the signed-in ZoeW account with the login so ZTO_DETAIL_IDENTITY can gate it', async () => {
        firebaseState.auth = { currentUser: { uid: 'palm-shop-user' } } as any;
        firebaseState.fb = { getIdTokenResult: async () => ({ token: 'synthetic-id-token' }) } as any;
        acceptFixtureSession();
        const cfg = await signIn();
        expect(cfg.palmTokenEnc).toBeTruthy();
        expect(vi.mocked(fetch).mock.calls[0][1]?.headers).toMatchObject({ 'X-Zoe-Proxy-Key': PROXY_KEY, 'X-Zoe-Id-Token': 'synthetic-id-token' });
    });

    it('shows the reason ZTO gave when it refuses the login', async () => {
        credentials();
        vi.stubGlobal('fetch', vi.fn(async () => response({ code: 'ZTO_PALM_LOGIN_REJECTED', reason: 'palm:VERSION_TOO_LOW' }, 401)));
        await act(async () => { await submitZtoPalmLogin(); });
        expect(viewState.palmLoginStatus).toContain('palm:VERSION_TOO_LOW');
        vi.stubGlobal('fetch', vi.fn(async () => response({ code: 'ZTO_PALM_NOT_CONFIGURED', reason: 'palm:sign-key' }, 503)));
        credentials();
        await act(async () => { await submitZtoPalmLogin(); });
        expect(viewState.palmLoginStatus).toContain('palm:sign-key');
    });

    it('decides Palm mode from the lookup URL alone (a config without provider still reads ZTO lists through Palm, never the Argus Cookie)', async () => {
        const cfg = { enabled: true, fastMode: true, headerName: 'X-Zoe-Proxy-Key',
            url: window.location.origin + '/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}', shop: 'https://palm-shop.firebaseio.com' };
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify(cfg));
        expect(new URL(buildZtoListApiUrl(cfg, '2026-10-01', '2026-10-02', 1, 'signedExact')).searchParams.get('palm')).toBe('1');
        const headers = await buildLookupRequestHeaders(cfg);
        expect(headers, 'គ្មាន session ក្នុងទូរស័ព្ទ ➜ Server ប្រើ Login ZTO របស់ហាង ឬឆ្លើយ 401').not.toHaveProperty('X-Zoe-Palm-Token');
    });

    it('names the Palm problem in the auto-lookup message (ZTO rejected with a reason · session expired)', async () => {
        await signIn();
        scanState.pendingBarcode = '77130500000012';
        uiState.isModalOpen = true;
        vi.stubGlobal('fetch', vi.fn(async () => response({ code: 'ZTO_UPSTREAM_REJECTED', reason: 'palm:TOKEN_EXPIRE' }, 502)));
        await act(async () => { await attemptAutoLookup('77130500000012'); });
        expect(viewState.lookupStatus.text).toContain('palm:TOKEN_EXPIRE');
        expect(viewState.lookupStatus.text).toContain('Login ZTO');
    });

    it('🩺 tells the owner what to do for a Palm session that is missing, expired or not configured on the server', async () => {
        await signIn();
        vi.stubGlobal('fetch', vi.fn(async () => response({ code: 'ZTO_AUTH_EXPIRED', provider: 'zto-palm' }, 401)));
        const expired: any = await healthLookupRow();
        expect(expired.state).toBe('warn');
        expect(JSON.stringify(expired)).toContain('Login ZTO');
        vi.stubGlobal('fetch', vi.fn(async () => response({ code: 'ZTO_PALM_NOT_CONFIGURED', reason: 'palm:password-key' }, 503)));
        const server: any = await healthLookupRow();
        expect(server.state).toBe('bad');
        expect(JSON.stringify(server)).toContain('palm:password-key');
        expect(JSON.stringify(buildHealthAdvice([server]))).toContain('ZTO_PALM_PASSWORD_KEY');
        vi.stubGlobal('fetch', vi.fn(async () => response({ success: true, provider: 'zto-palm', configured: true, upstreamTiming: {
            detail: { count: 3, timeouts: 0, lastMs: 610, avgMs: 640, maxMs: 700, ageMs: 5 },
            palm: { detail: { count: 2, timeouts: 1, lastMs: 1250, avgMs: 1310, maxMs: 1400, ageMs: 5 } },
            connections: { argus: { count: 0, errors: 0, lastMs: null, avgMs: null, maxMs: null, ageMs: null },
                palm: { count: 2, errors: 0, lastMs: 420, avgMs: 455, maxMs: 490, ageMs: 5 } } } })));
        const timed: any = await healthLookupRow();
        expect(timed.state).toBe('info');
        const timedText = JSON.stringify(timed);
        expect(timedText).toContain('មធ្យម 1.31 វិនាទី');
        expect(timedText).toContain('ចុងក្រោយ 1.25 វិនាទី (2 ដង)');
        expect(timedText).toContain('ហួសពេល 1 ដង');
        expect(timedText).toContain('ភ្ជាប់ថ្មីទៅ ZTO 2 ដង (មធ្យម 0.46 វិនាទី)');
        expect(timedText).not.toContain('0.64');
        vi.stubGlobal('fetch', vi.fn(async () => response({ success: true, provider: 'zto-palm', configured: true })));
        expect(((await healthLookupRow()) as any).state).toBe('info');
        const cfg = getLookupApiConfig();
        delete cfg.palmTokenEnc;
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify(cfg));
        vi.stubGlobal('fetch', vi.fn(async () => response({ success: true, provider: 'zto-palm', configured: true,
            session: { source: 'none', shared: false, rejected: false, site: '', loginAgeMs: null } })));
        const missing: any = await healthLookupRow();
        expect(missing.state, 'ទូរស័ព្ទគ្មាន session ផ្ទាល់ ➜ Server ជាអ្នកប្រាប់ថាហាងមាន Login ZTO ឬអត់').toBe('warn');
        expect(JSON.stringify(missing)).toContain('មិនទាន់មាន session ZTO');
        expect(vi.mocked(fetch).mock.calls[0][1]?.headers).not.toHaveProperty('X-Zoe-Palm-Token');
        vi.stubGlobal('fetch', vi.fn(async () => response({ success: true, provider: 'zto-palm', configured: true,
            session: { source: 'none', shared: false, rejected: true, site: 'KH001', loginAgeMs: null } })));
        expect(JSON.stringify(await healthLookupRow())).toContain('ZTO បដិសេធ Login ZTO របស់ហាង');
        vi.stubGlobal('fetch', vi.fn(async () => response({ success: true, provider: 'zto-palm', configured: true,
            session: { source: 'shared', shared: true, rejected: false, site: 'KH001', loginAgeMs: 60000 } })));
        const shared: any = await healthLookupRow();
        expect(shared.state).toBe('info');
        expect(JSON.stringify(shared)).toContain('session ZTO របស់ហាងលើ Server');
    });

    it('ផ្ទាំង Palm ប្រាប់ការទាញបញ្ជីមកដល់ បិទតាម ZTO និងរបាររំលឹក', () => {
        const note = document.getElementById('ztoPalmModeNote');
        expect(note && note.textContent).not.toContain('«បញ្ជូន»');
        expect(note && note.textContent).toContain('«ចុះហត្ថលេខា»');
        expect(note && note.textContent).toContain('ទាញបញ្ជីកញ្ចប់មកដល់');
        expect(note && note.textContent).toContain('ZTO មិនទាន់បិទ');
    });
});

describe('🩺 ZTO response time text (owner report: Palm lookup slower than Cookie)', () => {
    const timing = {
        detail: { count: 4, timeouts: 0, lastMs: 820, avgMs: 760, maxMs: 900, ageMs: 1 },
        palm: { detail: { count: 0, timeouts: 0, lastMs: null, avgMs: null, maxMs: null, ageMs: null } },
        connections: { argus: { count: 1, errors: 0, lastMs: 300, avgMs: 300, maxMs: 300, ageMs: 1 },
            palm: { count: 0, errors: 0, lastMs: null, avgMs: null, maxMs: null, ageMs: null } }
    };

    it('Cookie (Argus) mode reads the /detail meter and the Argus connections; Palm reads its own', () => {
        expect(ztoUpstreamTimingText({ upstreamTiming: timing }, false))
            .toBe(' · ZTO ឆ្លើយពេលស្កេន ៖ មធ្យម 0.76 វិនាទី · ចុងក្រោយ 0.82 វិនាទី (4 ដង) · ភ្ជាប់ថ្មីទៅ ZTO 1 ដង (មធ្យម 0.30 វិនាទី)');
        expect(ztoUpstreamTimingText({ upstreamTiming: timing }, true)).toContain('ស្កេនកញ្ចប់ ១ រួចពិនិត្យម្តងទៀតដើម្បីឃើញ');
    });

    it('splits the scan time by new or reused connection, says how long ZTO keeps it, and where the Function runs', () => {
        const body = { runtime: { region: 'us-east-2' }, upstreamTiming: { ...timing, palm: { detail: { count: 3, timeouts: 0, lastMs: 620, avgMs: 580 } },
            scans: { argus: { fresh: { count: 1, avgMs: 560, lastMs: 560 }, reused: { count: 3, avgMs: 240, lastMs: 230 }, keepAliveSec: 60, closes: 0 },
                palm: { fresh: { count: 3, avgMs: 900, lastMs: 880 }, reused: { count: 0, avgMs: null, lastMs: null }, keepAliveSec: 0, closes: 2 } } } };
        const palm = ztoUpstreamTimingText(body, true);
        expect(palm).toContain('ស្កេនលើការភ្ជាប់ថ្មី មធ្យម 0.90 វិនាទី (3 ដង)');
        expect(palm).not.toContain('ការភ្ជាប់ដែលបើករួច');
        expect(palm).toContain('ZTO បិទការភ្ជាប់ក្រោយឆ្លើយ');
        expect(palm).toContain('Function នៅ us-east-2');
        const argus = ztoUpstreamTimingText(body, false);
        expect(argus).toContain('ស្កេនលើការភ្ជាប់ថ្មី មធ្យម 0.56 វិនាទី (1 ដង)');
        expect(argus).toContain('ស្កេនលើការភ្ជាប់ដែលបើករួច មធ្យម 0.24 វិនាទី (3 ដង)');
        expect(argus).toContain('ZTO ទុកការភ្ជាប់ 60 វិនាទី');
        expect(argus).not.toContain('បិទការភ្ជាប់');
        const silent = ztoUpstreamTimingText({ upstreamTiming: { ...timing, scans: { argus: { fresh: { count: 1, avgMs: 500, lastMs: 500 },
            reused: { count: 0 }, keepAliveSec: 0, closes: 0 } } } }, false);
        expect(silent).toContain('ZTO មិនប្រាប់រយៈទុកការភ្ជាប់');
        expect(silent).not.toContain('Function នៅ');
        expect(ztoUpstreamTimingText({ runtime: { region: '<b>x</b>' }, upstreamTiming: timing }, false)).not.toContain('<b>');
    });

    it('an older Function without the meter, or unreadable values, never print a number', () => {
        expect(ztoUpstreamTimingText({}, true)).toBe('');
        expect(ztoUpstreamTimingText(null, false)).toBe('');
        expect(ztoUpstreamTimingText({ upstreamTiming: { detail: { count: 2, avgMs: 'x', lastMs: -1 } } }, false)).toContain('ស្កេនកញ្ចប់ ១ រួចពិនិត្យម្តងទៀតដើម្បីឃើញ');
        expect(ztoUpstreamTimingText({ upstreamTiming: { palm: null, connections: 'x' } } as any, true)).toContain('ស្កេនកញ្ចប់ ១ រួចពិនិត្យម្តងទៀតដើម្បីឃើញ');
        expect(ztoUpstreamTimingText({ upstreamTiming: { detail: { count: 1, avgMs: 500, lastMs: 500 }, connections: { argus: { count: 'x' } } } }, false))
            .not.toContain('ភ្ជាប់ថ្មី');
    });
});

describe('សារ Login Palm ប្រាប់មូលហេតុពិត (សំណើម្ចាស់គម្រោង ៖ «សារច្បាស់» · Preview ៖ «សោមិនត្រឹមត្រូវ» ទាល់តែ clear site data)', () => {
    async function fingerprint(text: string) {
        const bytes = new Uint8Array(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
        return [...bytes].slice(0, 4).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    it('Server បដិសេធសោភ្ជាប់ (401 គ្មាន code) ➜ ប្រាប់ប្រភពសោ ចំនួនតួ ស្នាមម្រាម និងតួមើលមិនឃើញ · ⛔ មិនបង្ហាញសោ', async () => {
        const typed = 'typed-proxy-key-0123456789\u200b';
        vi.stubGlobal('fetch', vi.fn(async () => response({ error: 'Invalid proxy key' }, 401)));
        credentials();
        setFieldValue('ztoPalmProxyKeyInput', typed);
        await act(async () => { await submitZtoPalmLogin(); });
        let text = viewState.palmLoginStatus;
        expect(text).toContain('សោភ្ជាប់ ZoeW មិនត្រឹមត្រូវ');
        expect(text).toContain('សោដែលទើបវាយ');
        expect(text).toContain('ពីអ្នកលក់');
        expect(text).not.toContain('Netlify');
        expect(viewState.palmProxyKeyOpen).toBe(true);
        expect(text).toContain(typed.length + ' តួ');
        expect(text).toContain(await fingerprint(typed));
        expect(text).toContain('មើលមិនឃើញ');
        expect(text).not.toContain('typed-proxy-key');
        setFieldValue('ztoPalmProxyKeyInput', '');
        for (const run of [async () => { credentials(); await submitZtoPalmLogin(); }, () => connectSharedZtoPalm()]) {
            await act(async () => { await run(); });
            text = viewState.palmLoginStatus;
            expect(text).toContain('សោដែលរក្សាទុក');
            expect(text).toContain(PROXY_KEY.length + ' តួ');
            expect(text).toContain(await fingerprint(PROXY_KEY));
            expect(text).not.toContain('មើលមិនឃើញ');
            expect(text).not.toContain(PROXY_KEY);
        }
    });
    it('401 ដែលមាន code ផ្សេង ➜ បង្ហាញ code · ⛔ មិនហៅថាសោខុស · ZTO បដិសេធ ➜ ប្រាប់ថាសោភ្ជាប់ត្រូវ · HTTP គ្មាន code ➜ លេខ HTTP', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => response({ code: 'ZTO_AUTH_EXPIRED', reason: 'palm:no-session' }, 401)));
        credentials();
        await act(async () => { await submitZtoPalmLogin(); });
        expect(viewState.palmLoginStatus).not.toContain('សោភ្ជាប់ ZoeW មិនត្រឹមត្រូវ');
        expect(viewState.palmLoginStatus).toContain('ZTO_AUTH_EXPIRED');
        expect(viewState.palmLoginStatus).toContain('palm:no-session');
        vi.stubGlobal('fetch', vi.fn(async () => response({ code: 'ZTO_PALM_LOGIN_REJECTED', reason: 'palm:USER_LOCKED' }, 401)));
        credentials();
        await act(async () => { await submitZtoPalmLogin(); });
        expect(viewState.palmLoginStatus).toContain('Server ទទួលសោភ្ជាប់ ZoeW រួច');
        expect(viewState.palmLoginStatus).toContain('palm:USER_LOCKED');
        vi.stubGlobal('fetch', vi.fn(async () => new Response('bad gateway', { status: 502 })));
        credentials();
        await act(async () => { await submitZtoPalmLogin(); });
        expect(viewState.palmLoginStatus).toContain('HTTP 502');
    });
});

describe('App Lock ↔ Login Palm (ម្ចាស់គម្រោង ៖ «សង្ស័យថា applock របស់ ZoeW ធ្វើអោយខូច»)', () => {
    const PIN = '135790';
    const sentKeys = () => vi.mocked(fetch).mock.calls.map(([, init]) => (init?.headers as Record<string, string>)['X-Zoe-Proxy-Key']);
    async function reloadLockedThenUnlock(pin = PIN) {
        securityState.lookupSecretKey = null;
        clearAppUnlockedForSession();
        expect(await restoreLookupSecretKey()).toBe(false);
        act(() => showAppLockScreen());
        expect(securityState.appIsLocked).toBe(true);
        await act(async () => { expect(await completeAppUnlock(pin)).toBe(true); });
        expect(securityState.lookupSecretKey).not.toBeNull();
        act(() => openLookupApiConfigModal());
    }
    async function login(typed = '') {
        credentials();
        setFieldValue('ztoPalmProxyKeyInput', typed);
        await act(async () => { await submitZtoPalmLogin(); });
    }
    beforeEach(async () => {
        appLocalStore.setItem('zoew_security_pin_hash', await hashPin(PIN));
        securityState.lookupSecretKey = await deriveLookupSecretKey(PIN);
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ ...JSON.parse(initialConfig), headerValueEnc: await encryptLookupSecret(PROXY_KEY) }));
        act(() => openLookupApiConfigModal());
    });
    it('ចាក់សោ ➜ បើកដោយ PIN (៣ ដង) ➜ Login Palm ផ្ញើសោដែលរក្សាទុកដដែល · សោវាយផ្ញើដូចវាយ', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => success()));
        await login();
        for (let i = 0; i < 3; i++) {
            await reloadLockedThenUnlock();
            await login();
        }
        await login('typed-proxy-key-abcdef0123456789');
        expect(sentKeys()).toEqual([PROXY_KEY, PROXY_KEY, PROXY_KEY, PROXY_KEY, 'typed-proxy-key-abcdef0123456789']);
        expect(viewState.palmLoginConnected).toBe(true);
    });
    async function lockDuringLogin(leftAgain: boolean) {
        let release!: (value: Response) => void;
        vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { release = resolve; })));
        credentials();
        const work = submitZtoPalmLogin();
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
        act(() => showAppLockScreen());
        if (leftAgain) securityState.lookupSecretKey = null;
        await act(async () => { expect(await completeAppUnlock(PIN)).toBe(true); });
        release(success());
        await act(async () => { await work; });
        expect(sentKeys()).toEqual([PROXY_KEY]);
        expect(viewState.palmLoginStatus).not.toContain('សោភ្ជាប់ ZoeW មិនត្រឹមត្រូវ');
    }
    it('ចាក់សោម្តងទៀតពេល Login កំពុងរត់ · វាយ PIN ដដែល ➜ ចម្លើយ Login ប្រើបាន · មិនបាច់ Login ម្តងទៀត (A917)', async () => {
        await lockDuringLogin(false);
        expect(viewState.palmLoginConnected).toBe(true);
        expect(viewState.palmLoginStatus).toContain('✅'); expect(viewState.palmLoginStatus).not.toContain('Login ZTO ម្តងទៀត');
        expect(JSON.parse(appLocalStore.getItem('zoew_lookup_api_config')!).palmTokenEnc).toBeTruthy();
    });
    it('ចាក់សោម្តងទៀតពេល Login កំពុងរត់ · សោក្នុងអង្គចងចាំត្រូវបោះបង់ (ចេញម្តងទៀតពីអេក្រង់ PIN) ➜ ចម្លើយចាស់បោះចោល ហើយប្រាប់ឲ្យ Login ម្តងទៀត · ⛔ មិនមែនសារសោខុស', async () => {
        await lockDuringLogin(true);
        expect(viewState.palmLoginStatus).toContain('Login ZTO ម្តងទៀត');
        expect(viewState.palmLoginConnected).not.toBe(true);
    });
    it('ភ្លេច PIN ➜ PIN ថ្មី ៖ សោចាស់អានមិនបាន ➜ មិនផ្ញើសោខុស ហើយសុំវាយ · វាយ ➜ ផ្ញើត្រូវ', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => success()));
        appLocalStore.setItem('zoew_security_pin_hash', await hashPin('246802'));
        await reloadLockedThenUnlock('246802');
        await login();
        expect(fetch).not.toHaveBeenCalled();
        expect(viewState.palmLoginStatus).toContain('🔑 សោភ្ជាប់ ZoeW');
        expect(viewState.palmProxyKeyOpen).toBe(true);
        await login(PROXY_KEY);
        expect(sentKeys()).toEqual([PROXY_KEY]);
    });

    it('ភ្លេច PIN ➜ PIN ថ្មី ៖ បើកផ្ទាំង ➜ ប្រាប់ថាសោភ្ជាប់អានមិនបាន ហើយបើកប្រអប់សោ (មិនមែន «✅ … មានរួច») · វាយសោ ➜ ប្រើ Login ហាងបាន (A981)', async () => {
        const palm = window.location.origin + '/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}';
        const config = JSON.stringify({ ...JSON.parse(initialConfig), url: palm, headerValueEnc: await encryptLookupSecret(PROXY_KEY), palmShared: true, palmAccount: { siteCode: 'KH001', siteName: 'Test branch' } });
        appLocalStore.setItem('zoew_lookup_api_config', config);
        const named = (text: string) => [...document.querySelectorAll('#lookupApiConfigModal button')].some((el) => el.textContent!.includes(text));
        const seen = () => ({ ok: !!document.querySelector('.lookup-status-success'), says: document.querySelector('#lookupApiConfigModal .lookup-status')!.textContent!.includes('✅'), again: !!document.querySelector('.lkp-relogin'),
            key: (document.querySelector('.lkp-proxy-key') as HTMLDetailsElement).open, stored: document.querySelector('.lkp-proxy-key summary')!.textContent!.includes('មានរួច'), leave: document.querySelector('.lkp-proxy-key')!.textContent!.includes('ទុកទទេ'), shop: named('ប្រើ Login ZTO របស់ហាង'), save: named('💾') });
        const settle = () => act(async () => { for (let i = 0; i < 20; i++) await new Promise((next) => setTimeout(next, 0)); });
        await reloadLockedThenUnlock();
        await settle();
        expect(seen()).toEqual({ ok: true, says: true, again: true, key: false, stored: true, leave: true, shop: false, save: true });
        appLocalStore.setItem('zoew_security_pin_hash', await hashPin('246802'));
        await reloadLockedThenUnlock('246802');
        await settle();
        expect(seen()).toEqual({ ok: false, says: false, again: false, key: true, stored: false, leave: false, shop: true, save: false });
        expect(viewState.palmLoginStatus).toContain('PIN'); expect(viewState.palmLoginStatus).toContain('🔑 សោភ្ជាប់ ZoeW');
        expect(appLocalStore.getItem('zoew_lookup_api_config'), 'មិនលុបអ្វី ៖ ត្រឡប់ទៅ PIN ចាស់ ➜ អានបានវិញ').toBe(config);
        act(() => selectLookupMode('custom')); act(() => selectLookupMode('zto')); await settle();
        expect(seen()).toMatchObject({ ok: false, says: false, key: true, shop: true });
        vi.stubGlobal('fetch', vi.fn(async () => response({ success: true, provider: 'zto-palm', shared: true, rejected: false, account: { siteCode: 'KH001', siteName: 'Test branch' } })));
        setFieldValue('ztoPalmProxyKeyInput', PROXY_KEY);
        await act(async () => { await connectSharedZtoPalm(); }); await settle();
        expect(seen()).toMatchObject({ ok: true, says: true, key: false, shop: false, save: true });
        expect(await decryptLookupSecret(getLookupApiConfig().headerValueEnc)).toBe(PROXY_KEY);
        for (const mode of ['sheet', 'zto', 'custom'] as const) { act(() => selectLookupMode(mode)); await settle(); }
        expect(viewState.lookupHeaderValuePlaceholder, 'សោថ្មីអានបាន ➜ ផ្ទាំងផ្សេងប្រាប់ថាមានរួច').toContain('មានរួច');
        appLocalStore.setItem('zoew_lookup_api_config', config);
        act(() => { openLookupApiConfigModal(); viewState.palmLoginBusy = true; viewState.palmLoginStatus = '⏳ កំពុង Login'; }); await settle();
        expect(viewState.palmLoginStatus, 'Login កំពុងរត់ ➜ មិនសរសេរជាន់').toBe('⏳ កំពុង Login'); act(() => { viewState.palmLoginBusy = false; });
    });

    it('⚡ Login ZTO និងភ្ជាប់ Login ហាង មិនបង្ខំ cache: no-store (ឲ្យ WebView APK ចងចាំ CORS preflight)', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            if (String(url).includes('palm=status')) {
                return new Response(JSON.stringify({ success: true, provider: 'zto-palm', shared: true, rejected: false, account: { siteCode: 'KH001', siteName: 'Test branch' } }), { status: 200 });
            }
            return success();
        }));
        await login();
        await act(async () => { await connectSharedZtoPalm(); });
        const caches = vi.mocked(fetch).mock.calls.map((c) => (c[1] as RequestInit | undefined)?.cache);
        expect(caches).toEqual([undefined, undefined]);
    });
});
