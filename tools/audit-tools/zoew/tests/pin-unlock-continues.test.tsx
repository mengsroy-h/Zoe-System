import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const seen = vi.hoisted(() => ({ biometric: false, scan: '' }));
vi.mock('../../../../ZoeW/src/services/crypto', async (original) => ({ ...(await original<any>()), rememberLookupSecretKey: async () => true }));
vi.mock('../../../../ZoeW/src/features/biometric', async (original) => ({ ...(await original<any>()), runBiometricUnlock: vi.fn() }));
vi.mock('../../../../ZoeW/src/features/biometric-state', async (original) => ({ ...(await original<any>()), isBiometricEnabled: () => seen.biometric, refreshBiometricUi: vi.fn() }));
vi.mock('../../../../ZoeW/src/features/zto-status', async (original) => ({ ...(await original<any>()), scheduleZtoStatusSweep: vi.fn() }));
vi.mock('../../../../ZoeW/src/services/palm-sign-camera', () => ({ palmSignLocation: { status: 'ready' }, subscribePalmSignLocation: () => () => {},
    capturePalmSignPhoto: vi.fn(), palmSignPhotoFromFile: vi.fn(), startPalmSignCamera: () => () => {}, startPalmSignLocation: () => () => {} }));

import { acceptFixtureSession } from './helpers/accepted-session';
import { setPartialBackendFixtureValue } from './helpers/backend-fixture';
import { refTo, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { BarcodeListContainer } from '../../../../ZoeW/src/app/components/barcode/BarcodeListContainer';
import { HistoryRow } from '../../../../ZoeW/src/app/components/history/HistoryRow';
import { CustomerDataTableModal } from '../../../../ZoeW/src/app/components/modals/CustomerDataTableModal';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { lookupAction } from '../../../../ZoeW/src/app/action-registry';
import { modalIsOpen, registerModalMeta, setModalDisplay, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { palmSignState } from '../../../../ZoeW/src/core/palm-sign-state';
import { dataState, firebaseState, lookupState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { cancelPinEntryFlow } from '../../../../ZoeW/src/features/config';
import { refreshShopBoundUi } from '../../../../ZoeW/src/features/lookup-config';
import { fetchCustomerDataTableRows } from '../../../../ZoeW/src/features/customer-table';
import { runCustomerTableRetry } from '../../../../ZoeW/src/features/customer-table-prefetch';
import { requestPinBeforeConfig, verifySecurityPin } from '../../../../ZoeW/src/features/pin';
import { hideAppLockScreen, noteAppLockAway, relockAppAfterAway, verifyAppLockPin } from '../../../../ZoeW/src/features/app-lock';
import { attemptAutoLookup } from '../../../../ZoeW/src/features/auto-lookup';
import { cancelZtoPalmSign, palmSignProof } from '../../../../ZoeW/src/features/zto-palm-sign';
import { decryptLookupSecret, deriveLookupSecretKey, encryptLookupSecret, hashPin } from '../../../../ZoeW/src/services/crypto';
import { buildHistoryRowModel } from '../../../../ZoeW/src/app/components/history/rowModel';
import { mount, step, unmount } from './native/react-harness';
import { getLookupApiConfig } from '../../../../ZoeW/src/services/lookup-mode';
import { drawerCustomerTableFlow } from '../../../../ZoeW/src/features/drawer-flows';

const PIN = '482915', CODE = '77130500000012', SECOND = '77130500000013', SHOP = 'https://unlock-shop.firebaseio.com';
const MODALS = ['pinModal', 'pinSetupModal', 'ztoPalmSignModal', 'viewListModal', 'scanQueueModal'] as const;
const SHEET_URL = 'https://script.google.com/macros/s/TEST/exec?code={barcode}';
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const toasts = () => (uiState.toasts || []).map((t: any) => JSON.stringify(t)).join('\n');
const store = (cfg: any) => { appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, shop: SHOP, ...cfg })); step(() => refreshShopBoundUi()); };
const palm = async (extra: any = {}) => store({ url: window.location.origin + '/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}',
    headerName: 'X-Zoe-Proxy-Key', headerValueEnc: await encryptLookupSecret('synthetic-proxy'), palmTokenEnc: await encryptLookupSecret('synthetic-session'), ...extra });
const sheet = async () => store({ url: SHEET_URL, urlKeyEnc: await encryptLookupSecret('synthetic-key') });
const endSession = () => { securityState.lookupSecretKey = null; };
const enterPin = async (pin = PIN) => { setFieldValue('securityPinInput', pin); await verifySecurityPin(); };
const tapRow = () => {
    mount(<table><tbody><tr><HistoryRow row={buildHistoryRowModel(dataState.scanHistory[0], 1, false, false)} /></tr></tbody></table>);
    step(() => document.querySelector<HTMLButtonElement>('.close-btn')!.click());
};

beforeEach(async () => {
    seen.biometric = false;
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('alert', vi.fn());
    vi.stubGlobal('confirm', vi.fn(() => true));
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => json({ success: true, stage: 'status', dispatched: false, ztoClosed: false,
        barcode: init?.body ? JSON.parse(String(init.body)).barcode : '' })));
    appLocalStore.clear();
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: SHOP }));
    appLocalStore.setItem('zoew_security_pin_hash', await hashPin(PIN));
    firebaseState.authGeneration++;
    setPartialBackendFixtureValue(firebaseState, 'db', {});
    setPartialBackendFixtureValue(firebaseState, 'fb', { getIdTokenResult: async () => ({ token: 'synthetic-identity' }) });
    setPartialBackendFixtureValue(firebaseState, 'auth', { currentUser: { uid: 'owner' } });
    firebaseState.firebaseConfig = { databaseURL: SHOP };
    acceptFixtureSession();
    resetServerClock(); firebaseState.isDatabaseConnected = true;
    expect(acceptServerClockOffset(0, { epochMs: Date.now(), wallMs: Date.now(), monotonicMs: performance.now() } as any, false)).toBe(true);
    firebaseState.sessionExpiryCheck = 'live';
    Object.assign(securityState, { appIsLocked: false, appLockVeiled: false, isVerifyingPin: false, pinTargetAction: null });
    securityState.lookupSecretKey = await deriveLookupSecretKey(PIN) as any;
    uiState.toasts = []; uiState.modalDisplay = {}; uiState.modalStack = [];
    lookupState.customerDataTableRows = null; lookupState.customerDataTableFetchPromise = null; lookupState.customerDataTableLastFailedAt = 0;
    dataState.scanHistory = [{ id: 'item1', phone: '012345678', isClosed: false, barcodes: [{ code: CODE, isClosed: false }, { code: SECOND, isClosed: false }] }] as any;
    for (const id of MODALS) { registerModalMeta(id, {}); setModalDisplay(id, 'none'); }
    refTo('securityPinInput')(document.createElement('input'));
    palmSignState.busy = false; palmSignState.checking = false; palmSignState.confirmation = null; palmSignState.dispatching = {};
});
afterEach(async () => {
    await vi.waitFor(() => expect(palmSignState.checking).toBe(false));
    cancelZtoPalmSign(); resetServerClock();
    firebaseState.authGeneration++; securityState.lookupSecretKey = null;
    unmount();
    for (const id of MODALS) unregisterModalMeta(id);
    vi.unstubAllGlobals(); vi.restoreAllMocks();
});

describe('✍️ Sign ពេល PIN ជាប់សោ', () => {
    it('ចុចក្នុងជួរកញ្ចប់ ➜ ផ្ទាំង PIN · PIN ត្រូវ ➜ ផ្ទាំង Sign នៃកញ្ចប់ដដែលបើកឯង', async () => {
        await palm(); endSession(); tapRow();
        expect(modalIsOpen('pinModal')).toBe(true);
        expect(viewState.pinPromptVerifyText).toContain('Sign');
        expect(modalIsOpen('ztoPalmSignModal')).toBe(false);
        expect(fetch).not.toHaveBeenCalled();
        await enterPin();
        expect(modalIsOpen('pinModal')).toBe(false);
        expect(modalIsOpen('ztoPalmSignModal')).toBe(true);
        expect(palmSignState.itemId).toBe('item1');
        expect(palmSignState.codes).toEqual([CODE, SECOND]);
    });
    it('ចុចលើ Barcode មួយ ➜ ក្រោយដោះសោ Sign បើកតែ Barcode នោះ', async () => {
        await palm(); endSession();
        uiState.viewListView = [{ itemId: 'item1', code: SECOND, index: 2, locker: '', time: null, origin: '', moneyClass: '', money: [], sum: null, closed: false, signed: false }];
        mount(<BarcodeListContainer />);
        step(() => document.querySelector<HTMLButtonElement>('.btn-toggle-bc-close')!.click());
        await enterPin();
        expect(palmSignState.codes).toEqual([SECOND]);
    });
    it('PIN ខុស ឬបោះបង់ ➜ Sign មិនបើក · ចុចពីរដង ➜ ផ្ទាំង PIN តែមួយ', async () => {
        await palm(); endSession(); tapRow();
        const flow = securityState.pinFlowGeneration;
        step(() => document.querySelector<HTMLButtonElement>('.close-btn')!.click());
        expect(securityState.pinFlowGeneration).toBe(flow);
        await enterPin('111111');
        expect(modalIsOpen('ztoPalmSignModal')).toBe(false);
        expect(modalIsOpen('pinModal')).toBe(true);
        cancelPinEntryFlow();
        await enterPin();
        expect(modalIsOpen('ztoPalmSignModal')).toBe(false);
        expect(fetch).not.toHaveBeenCalled();
    });
    it('ឧបករណ៍ផ្សេងបិទ ឬដកកញ្ចប់ខណៈវាយ PIN ➜ មិនបើក Sign ហើយប្រាប់', async () => {
        await palm(); endSession(); tapRow();
        dataState.scanHistory = [{ id: 'item1', phone: '012345678', isClosed: true, barcodes: [{ code: CODE, isClosed: true }, { code: SECOND, isClosed: true }] }] as any;
        await enterPin();
        expect(modalIsOpen('ztoPalmSignModal')).toBe(false);
        expect(toasts()).toContain('រកមិនឃើញកញ្ចប់បើក');
    });
    it.each(['គណនី', 'ហាង'])('ប្តូរ%sខណៈវាយ PIN ➜ មិនបន្ត Sign ហើយប្រាប់ឱ្យចុចម្តងទៀត', async (kind) => {
        await palm(); endSession(); tapRow();
        if (kind === 'គណនី') firebaseState.authGeneration++;
        else { const other = 'https://other-shop.firebaseio.com'; firebaseState.firebaseConfig = { databaseURL: other }; appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: other })); }
        await enterPin();
        expect(modalIsOpen('ztoPalmSignModal')).toBe(false);
        expect(toasts()).toContain('ចុចម្តងទៀត');
        expect(fetch).not.toHaveBeenCalled();
    });
    it('មិនទាន់ Login ZTO ➜ ប្រាប់ឱ្យ Login ZTO · មិនសុំ PIN ទោះជាប់សោ', async () => {
        await palm({ palmTokenEnc: undefined }); endSession(); tapRow();
        expect(modalIsOpen('pinModal')).toBe(false);
        expect(toasts()).toContain('Login ZTO');
        expect(toasts()).not.toContain('PIN');
    });
    it('PIN ដោះសោរួច ➜ Sign បើកភ្លាម គ្មានផ្ទាំង PIN', async () => {
        await palm(); tapRow();
        expect(modalIsOpen('pinModal')).toBe(false);
        expect(modalIsOpen('ztoPalmSignModal')).toBe(true);
    });
});

describe('🔐 Login ZTO ចាស់ពេលដោះ PIN ➜ បន្ត session មុន ឬពេល ZTO បដិសេធ គ្មានការចុចទី ២', () => {
    const HOUR = 3600000;
    const tokenOf = (init: any) => String(new Headers(init?.headers).get('X-Zoe-Palm-Token'));
    const asked: string[] = [];
    const login = (hours: number, refresh = true) => async () => palm({ palmLoginAt: Date.now() - hours * HOUR, palmExpiresAt: Date.now() + (8 - hours) * HOUR,
        palmAccount: { siteCode: '95501' }, ...(refresh ? { palmRefreshTokenEnc: await encryptLookupSecret('synthetic-refresh') } : {}) });
    const server = (renew: () => Promise<Response>) => { asked.length = 0; vi.stubGlobal('fetch', vi.fn(async (url, init) => {
        if (String(url).includes('palm=refresh')) return renew();
        const body = JSON.parse(String(init.body)); asked.push(body.barcode + ' ' + tokenOf(init));
        return tokenOf(init) === 'renewed-session' ? json({ success: true, stage: 'status', dispatched: true, dispatchProof: 'proof-' + body.barcode, ztoClosed: false, barcode: body.barcode })
            : new Response(JSON.stringify({ code: 'ZTO_AUTH_EXPIRED' }), { status: 401 });
    })); };
    const renewed = () => json({ success: true, sessionToken: 'renewed-session', refreshToken: 'renewed-refresh', expiresAt: Date.now() + 8 * HOUR, account: { siteCode: '95501' } });
    const settled = () => vi.waitFor(() => { expect(palmSignState.codes.length).toBe(2); expect(palmSignState.checking).toBe(false); });

    it('ផុត ៨ ម៉ោង ➜ ផ្ទាំង Sign បើកភ្លាម · រង់ចាំ session ថ្មី ហើយមិនសួរ ZTO ដោយ session ចាស់', async () => {
        await login(9)(); endSession();
        let release = (_: Response) => {};
        server(() => new Promise((resolve) => { release = resolve; }));
        tapRow(); await enterPin();
        expect(modalIsOpen('ztoPalmSignModal')).toBe(true);
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
        expect(palmSignState.message).toContain('Login ZTO');
        expect(asked).toEqual([]);
        release(renewed());
        await settled();
        expect(asked.sort()).toEqual([CODE + ' renewed-session', SECOND + ' renewed-session']);
        expect(palmSignProof(CODE)).toBe('proof-' + CODE);
        expect(palmSignState.message).toBe('');
    });
    it('ZTO បដិសេធ session ចាស់ខណៈកំពុងបន្ត ➜ សួរម្តងទៀតឯងដោយ session ថ្មី', async () => {
        await login(5)(); endSession();
        server(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); return renewed(); });
        tapRow(); await enterPin();
        await settled();
        expect(asked.filter((row) => row.endsWith('synthetic-session'))).toHaveLength(2);
        expect(asked.filter((row) => row.endsWith('renewed-session'))).toHaveLength(2);
        expect(palmSignState.checked).toEqual({ [CODE]: true, [SECOND]: true });
        expect(palmSignState.message).toBe('');
        expect(await decryptLookupSecret(getLookupApiConfig()!.palmTokenEnc)).toBe('renewed-session');
    });
    it('បិទផ្ទាំង Sign ខណៈរង់ចាំ session ➜ មិនសួរ ZTO ទៀត', async () => {
        await login(9)(); endSession();
        let release = (_: Response) => {};
        server(() => new Promise((resolve) => { release = resolve; }));
        tapRow(); await enterPin();
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
        cancelZtoPalmSign(); setModalDisplay('ztoPalmSignModal', 'none');
        palmSignState.message = 'សារផ្ទាំងថ្មី';
        release(renewed());
        await vi.waitFor(async () => expect(await decryptLookupSecret(getLookupApiConfig()!.palmTokenEnc)).toBe('renewed-session'));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(asked).toEqual([]);
        expect(palmSignState.checking).toBe(false);
        expect(palmSignState.message).toBe('សារផ្ទាំងថ្មី');
    });
    it('session នៅថ្មី (១ ម៉ោង) តែ ZTO បដិសេធ ➜ App បន្ត session ហើយសួរម្តងទៀតឯង', async () => {
        await login(1)(); endSession();
        server(async () => renewed());
        tapRow(); await enterPin();
        await settled();
        expect(palmSignState.checked).toEqual({ [CODE]: true, [SECOND]: true });
        expect(palmSignState.message).toBe('');
    });
    it('កញ្ចប់ត្រូវដកខណៈបន្ត session ➜ មិនប្រាប់ថា session ផុត ទាំង session ថ្មីមានហើយ', async () => {
        await login(5)(); endSession();
        server(async () => { await vi.waitFor(() => expect(asked).toHaveLength(2)); await new Promise((resolve) => setTimeout(resolve, 20)); dataState.scanHistory = []; return renewed(); });
        tapRow(); await enterPin();
        await settled();
        expect(asked).toHaveLength(2);
        expect(palmSignState.message).not.toContain('Session ZTO');
    });
    it.each([['គ្មានសោបន្ត', false], ['ការបន្តបរាជ័យ', true]])('%s ➜ ប្រាប់ session ផុត ហើយសួរម្តងប៉ុណ្ណោះ មិនវិលជុំ', async (_name, refresh) => {
        await login(9, refresh as boolean)(); endSession();
        server(async () => new Response('{}', { status: 502 }));
        tapRow(); await enterPin();
        await settled();
        expect(asked).toHaveLength(2);
        expect(palmSignState.message).toContain('Session ZTO');
        expect(modalIsOpen('ztoPalmSignModal')).toBe(true);
    });
});

describe('📊 តារាងអតិថិជន និង «📥 ទាញបញ្ជី» ពី Sheet ពេល PIN ជាប់សោ', () => {
    const rows = () => vi.stubGlobal('fetch', vi.fn(async () => json([{ barcode: 'N1', phone: '012345678', cod: 1, dod: 0 }])));
    const calls = () => vi.mocked(fetch).mock.calls.map(([url]) => String(url));
    it('បើកតារាងពីរបា Slide ➜ ផ្ទាំង PIN · PIN ត្រូវ ➜ ទាញតារាងភ្លាម', async () => {
        await sheet(); endSession(); rows(); mount(<CustomerDataTableModal />);
        step(() => drawerCustomerTableFlow());
        expect(modalIsOpen('customerDataTableModal')).toBe(true);
        expect(modalIsOpen('pinModal')).toBe(true);
        expect(viewState.pinPromptVerifyText).toContain('តារាងអតិថិជន');
        expect(fetch).not.toHaveBeenCalled();
        await enterPin();
        await vi.waitFor(() => expect(calls().some((url) => url.includes('list=1') && url.includes('synthetic-key'))).toBe(true));
        expect(modalIsOpen('customerDataTableModal')).toBe(true);
    });
    it('🔄 ពេលជាប់សោ ➜ ផ្ទាំង PIN · បោះបង់ ➜ សារក្នុងតារាងនៅប្រាប់ពី PIN', async () => {
        await sheet(); endSession(); rows(); mount(<CustomerDataTableModal />);
        const reload = [...document.querySelectorAll('button')].find((b) => b.textContent!.includes('🔄'))!;
        step(() => reload.click());
        expect(modalIsOpen('pinModal')).toBe(true);
        cancelPinEntryFlow();
        expect(viewState.customerTableStatus).toContain('PIN');
        expect(fetch).not.toHaveBeenCalled();
    });
    it('«📥 ទាញបញ្ជី» ➜ ផ្ទាំង PIN · PIN ត្រូវ ➜ ការទាញបន្តឯង', async () => {
        await sheet(); endSession(); rows();
        void lookupAction('pullSheetListToScanQueue')!();
        expect(modalIsOpen('pinModal')).toBe(true);
        expect(viewState.pinPromptVerifyText).toContain('Sheet');
        await enterPin();
        await vi.waitFor(() => expect(calls().some((url) => url.includes('list=1') && url.includes('fresh=1'))).toBe(true));
    });
    it('ចុចពីរដង ➜ ផ្ទាំង PIN តែមួយ', async () => {
        await sheet(); endSession(); rows();
        for (const name of ['reloadCustomerDataTable', 'pullSheetListToScanQueue']) {
            void lookupAction(name)!();
            const flow = securityState.pinFlowGeneration;
            void lookupAction(name)!();
            expect(securityState.pinFlowGeneration).toBe(flow);
            cancelPinEntryFlow();
        }
    });
    it.each(['reloadCustomerDataTable', 'pullSheetListToScanQueue'])('ប្តូរគណនីខណៈវាយ PIN ➜ %s មិនបន្ត ហើយប្រាប់', async (name) => {
        await sheet(); endSession(); rows();
        void lookupAction(name)!();
        firebaseState.authGeneration++;
        await enterPin();
        expect(toasts()).toContain('ចុចម្តងទៀត');
        expect(fetch).not.toHaveBeenCalled();
    });
    it('តារាងមិនបើក (ភ្ជាប់ ZTO) ➜ មិនសុំ PIN', async () => {
        await palm(); endSession(); mount(<CustomerDataTableModal />);
        step(() => drawerCustomerTableFlow());
        expect(alert).toHaveBeenCalledOnce();
        expect(modalIsOpen('pinModal')).toBe(false);
    });
    it('⛔ ការងារផ្ទៃក្រោយ (ទាញតារាង · សាកម្តងទៀត) មិនលោតផ្ទាំង PIN', async () => {
        await sheet(); endSession(); rows(); mount(<CustomerDataTableModal />);
        setModalDisplay('customerDataTableModal', 'flex');
        await fetchCustomerDataTableRows(false);
        await fetchCustomerDataTableRows(true, true);
        runCustomerTableRetry();
        expect(modalIsOpen('pinModal')).toBe(false);
        expect(fetch).not.toHaveBeenCalled();
    });
});

// A917 ៖ វាយ PIN ដដែលខណៈសោនៅក្នុង memory ➜ សោដដែល (object ដដែល) ដើម្បីកុំឲ្យចម្លើយដែលកំពុងមកត្រូវបោះបង់
describe('🔑 PIN ដដែល ➜ សោដដែល · ចម្លើយ ZTO ដែលកំពុងមកនៅប្រើបាន', () => {
    const lockApp = () => { appLocalStore.setItem('zoew_app_lock_v1', '1'); noteAppLockAway(); relockAppAfterAway(); expect(securityState.appIsLocked).toBe(true); };
    const appPin = async (pin = PIN) => { setFieldValue('appLockPinInput', pin); await verifyAppLockPin(); };
    const configPin = async (pin = PIN) => { requestPinBeforeConfig(() => {}, 'config'); expect(modalIsOpen('pinModal')).toBe(true); await enterPin(pin); expect(modalIsOpen('pinModal')).toBe(false); };
    const DOORS: [string, () => void, (pin?: string) => Promise<void>][] = [['ចាក់សោពេលបើក App', lockApp, appPin], ['ផ្ទាំង PIN មុន Config', () => {}, configPin]];
    const lookup = async () => {
        await palm({ phoneField: 'phone', codField: 'cod', dodField: 'dod' }); let answer = (_: Response) => {}; const said: string[] = []; const filled: unknown[] = [];
        vi.stubGlobal('fetch', vi.fn((url) => String(url).includes(CODE) ? new Promise<Response>((resolve) => { answer = resolve; }) : Promise.resolve(json({}))));
        const run = attemptAutoLookup(CODE, { status: (_kind, text) => said.push(text), miss: (text) => said.push(text), fill: (...row) => filled.push(row.slice(0, 3)), busy: () => said.push('busy'), locked: () => said.push('locked') });
        await vi.waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes(CODE))).toBe(true));
        return { said, filled, finish: async () => { answer(json({ success: true, phone: '0965550001', cod: 5, dod: 1 })); await run; } };
    };
    beforeEach(() => { refTo('appLockPinInput')(document.createElement('input')); });
    afterEach(() => { hideAppLockScreen(); Object.assign(securityState, { appLockAwayNoted: false, appLockVeiled: false }); });

    it.each(DOORS)('%s ➜ សោនៅ object ដដែល ហើយនៅអានអ្វីដែលបានចាក់សោពីមុន', async (_name, before, unlock) => {
        const held = securityState.lookupSecretKey; const sealed = await encryptLookupSecret('synthetic');
        before(); await unlock();
        expect(securityState.appIsLocked).toBe(false); expect(securityState.lookupSecretKey).toBe(held); expect(await decryptLookupSecret(sealed)).toBe('synthetic');
    });
    it.each(DOORS)('%s ខណៈ ZTO កំពុងឆ្លើយ ➜ ចម្លើយនៅប្រើ · មិនថា «ZTO ត្រូវបានកំណត់ឡើងវិញ»', async (_name, before, unlock) => {
        const run = await lookup(); before(); await unlock(); await run.finish();
        expect(run.filled).toEqual([['0965550001', 5, 1]]); expect(run.said.join(' ')).not.toContain('កំណត់ឡើងវិញ');
    });
    it('ទិសផ្ទុយ ៖ PIN ត្រូវបានប្តូរពីផ្ទាំង browser ផ្សេង ➜ សោថ្មី ហើយចម្លើយចាស់មិនយក', async () => {
        const run = await lookup(); const held = securityState.lookupSecretKey; const other = '735190';
        lockApp(); appLocalStore.setItem('zoew_security_pin_hash', await hashPin(other)); await appPin(other); await run.finish();
        expect(securityState.appIsLocked).toBe(false); expect(securityState.lookupSecretKey).not.toBe(held); expect(run.filled).toEqual([]); expect(run.said.join(' ')).toContain('កំណត់ឡើងវិញ');
        const sealed = await encryptLookupSecret('ថ្មី'); securityState.lookupSecretKey = await deriveLookupSecretKey(other) as any; expect(await decryptLookupSecret(sealed)).toBe('ថ្មី');
    });
    it('ទិសផ្ទុយ ៖ សោត្រូវបានដកចេញពេលចេញពី App ចាក់សោ ➜ PIN បង្កើតសោវិញ ហើយចម្លើយចាស់មិនយក', async () => {
        const run = await lookup(); const sealed = await encryptLookupSecret('synthetic');
        lockApp(); noteAppLockAway(); expect(securityState.lookupSecretKey).toBeNull(); relockAppAfterAway(); await appPin(); await run.finish();
        expect(await decryptLookupSecret(sealed)).toBe('synthetic'); expect(run.filled).toEqual([]); expect(run.said.join(' ')).toContain('កំណត់ឡើងវិញ');
    });
    it('PIN ខុស ➜ App នៅចាក់សោ ហើយសោមិនប្រែ', async () => {
        const held = securityState.lookupSecretKey; lockApp(); await appPin('111111');
        expect(securityState.appIsLocked).toBe(true); expect(securityState.lookupSecretKey).toBe(held);
    });
});
