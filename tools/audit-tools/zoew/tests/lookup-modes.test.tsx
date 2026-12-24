/**
 * ប្រអប់ «🔌 API ស្វែងរកអតិថិជន» ៣ ផ្ទាំង (សំណើម្ចាស់គម្រោង ៖ ការដាក់ API Lookup ងាយ សូម្បីអ្នកមិនសូវយល់បច្ចេកវិទ្យា)៖
 *   🔐 ZTO (Login គណនី ZTO · សោភ្ជាប់ ZoeW ពីអ្នកលក់) · 📗 Google Sheet (URL Web App + API_KEY ដាច់ពីគ្នា) · ⚙️ API ផ្សេង (ប្រអប់ពេញ)។
 * ⛔ ផ្ទាំង Sheet ៖ API_KEY មិនដែលនៅក្នុង URL ដែលបង្ហាញ ឬរក្សាទុក (អ៊ិនគ្រីបក្រោម PIN ជា `urlKeyEnc`) · URL មិនមែន Apps Script ➜ បដិសេធ ·
 *    គ្មាន API_KEY (វាយ ឬរក្សាទុក) ➜ បដិសេធ · ផ្ទាំង ZTO មិនទាន់ Login ➜ គ្មានប៊ូតុងរក្សាទុក · ⚙️ API ផ្សេង ៖ ឥរិយាបថដើមដដែល។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { fieldChecked, fieldValue, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { securityState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { lookupModeOf, openLookupApiConfigModal, saveLookupApiConfig, selectLookupMode, testLookupApiConfig } from '../../../../ZoeW/src/features/lookup-config';
import { decryptLookupSecret, deriveLookupSecretKey, encryptLookupSecret } from '../../../../ZoeW/src/services/crypto';
import { LookupApiConfigModal } from '../../../../ZoeW/src/app/components/modals/LookupApiConfigModal';
import { byId, mount, step, unmount } from './native/react-harness';

const EXEC = 'https://script.google.com/macros/s/AKfyLookupModes/exec';
const SCRIPT = EXEC + '?code={barcode}';
const KEY = 'SHEET+MODES/7';
const PALM = 'https://zoew.example/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}';
const stored = () => JSON.parse(appLocalStore.getItem('zoew_lookup_api_config') || 'null');
const lastAlert = () => String((globalThis.alert as any).mock.calls.at(-1)?.[0] || '');
const shown = (id: string) => byId(id).closest('[hidden]') === null;

function stubFetch() {
    const fetch = vi.fn(async (_url: string) => new Response(JSON.stringify({ found: true, phone: '012000111', cod: 1, dod: 0 }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    return () => fetch.mock.calls.map((call) => String(call[0]));
}

beforeEach(async () => {
    appLocalStore.clear();
    clearCustomerDataTableCache();
    securityState.lookupSecretKey = await deriveLookupSecretKey('482915');
    vi.stubGlobal('alert', vi.fn());
    mount(<LookupApiConfigModal />);
});

afterEach(() => {
    unmount();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearCustomerDataTableCache();
    securityState.lookupSecretKey = null;
    viewState.lookupMode = 'zto';
    appLocalStore.clear();
});

describe('ផ្ទាំងតាមការកំណត់ដែលមានស្រាប់', () => {
    it('lookupModeOf ៖ គ្មាន · Palm ➜ ZTO · Apps Script ➜ Sheet · ផ្សេង (ZTO Cookie រួមទាំង) ➜ API ផ្សេង', () => {
        expect(lookupModeOf(null)).toBe('zto');
        expect(lookupModeOf({})).toBe('zto');
        expect(lookupModeOf({ url: PALM })).toBe('zto');
        expect(lookupModeOf({ url: SCRIPT })).toBe('sheet');
        expect(lookupModeOf({ url: 'https://zoew.example/.netlify/functions/zto-order-detail?barcode={barcode}' })).toBe('custom');
        expect(lookupModeOf({ url: 'https://api.example.test/lookup?code={barcode}' })).toBe('custom');
    });

    it('គ្មាន Config ➜ ផ្ទាំង ZTO ៖ Login បង្ហាញ · URL/Header លាក់ · គ្មាន «រក្សាទុក» · សោភ្ជាប់ ZoeW បើក (សុំពីអ្នកលក់)', () => {
        step(() => openLookupApiConfigModal());
        expect(viewState.lookupMode).toBe('zto');
        expect(byId('lookupMode_zto').getAttribute('aria-selected')).toBe('true');
        expect(shown('ztoPalmUsernameInput')).toBe(true);
        expect(shown('lookupApiUrlInput')).toBe(false);
        expect(shown('lookupApiHeaderNameInput')).toBe(false);
        expect(shown('lookupApiEnabledCheckbox')).toBe(false);
        expect(viewState.palmProxyKeyOpen).toBe(true);
        expect((byId('ztoPalmProxyKeyInput').closest('details') as HTMLDetailsElement).open).toBe(true);
        expect([...document.querySelectorAll('#lookupApiConfigModal button')].some((b) => /រក្សាទុក/.test(b.textContent || ''))).toBe(false);
    });

    it('Link ពីអ្នកលក់ផ្ទុកសោភ្ជាប់រួច (Palm មិនទាន់ Login) ➜ ប្រអប់សោបិទ «មានរួច» · ទូរស័ព្ទនេះត្រូវការតែ Login ឬ «ប្រើ Login ZTO របស់ហាង»', async () => {
        const headerValueEnc = await encryptLookupSecret('seller-proxy-key');
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: false, fastMode: true, url: PALM, headerName: 'X-Zoe-Proxy-Key', headerValueEnc, phoneField: 'phone', codField: 'cod', dodField: 'dod' }));
        step(() => openLookupApiConfigModal());
        expect(viewState.lookupMode).toBe('zto');
        expect(viewState.palmProxyKeyOpen).toBe(false);
        expect(byId('ztoPalmProxyKeyInput').closest('details')!.querySelector('summary')!.textContent).toContain('មានរួច');
        expect([...document.querySelectorAll('#lookupApiConfigModal button')].some((b) => /ប្រើ Login ZTO របស់ហាង/.test(b.textContent || ''))).toBe(true);
    });

    it('ចុចផ្ទាំង (ប៊ូតុងពិត) ➜ ប្តូរផ្នែកដែលបង្ហាញ · Sheet ៖ URL + API_KEY · API ផ្សេង ៖ Header និង Field', () => {
        step(() => openLookupApiConfigModal());
        step(() => byId('lookupMode_sheet').click());
        expect(viewState.lookupMode).toBe('sheet');
        expect(shown('lookupApiUrlInput')).toBe(true);
        expect(shown('sheetApiKeyInput')).toBe(true);
        expect(shown('lookupApiHeaderNameInput')).toBe(false);
        expect(shown('ztoPalmUsernameInput')).toBe(false);
        expect(fieldChecked('lookupApiEnabledCheckbox')).toBe(true);
        expect(fieldChecked('lookupApiFastModeCheckbox')).toBe(false);
        step(() => byId('lookupMode_custom').click());
        expect(viewState.lookupMode).toBe('custom');
        expect(shown('lookupApiHeaderNameInput')).toBe(true);
        expect(shown('lookupApiPhoneFieldInput')).toBe(true);
        expect(shown('sheetApiKeyInput')).toBe(false);
    });
});

describe('📗 Google Sheet ៖ URL និង API_KEY ដាច់ពីគ្នា', () => {
    it('URL …/exec + API_KEY ➜ បន្ថែម ?code={barcode} · key អ៊ិនគ្រីប · storage និង URL គ្មាន key · ប្រអប់ key ទទេវិញ', async () => {
        stubFetch();
        step(() => openLookupApiConfigModal());
        step(() => selectLookupMode('sheet'));
        step(() => { setFieldValue('lookupApiUrlInput', EXEC); setFieldValue('sheetApiKeyInput', KEY); });
        await act(async () => { await saveLookupApiConfig(); });
        const cfg = stored();
        expect(cfg.url).toBe(SCRIPT);
        expect(cfg.enabled).toBe(true);
        expect(await decryptLookupSecret(cfg.urlKeyEnc)).toBe(KEY);
        expect(appLocalStore.getItem('zoew_lookup_api_config')).not.toMatch(/MODES|SHEET%2B/);
        expect(fieldValue('sheetApiKeyInput')).toBe('');
        expect(fieldValue('lookupApiUrlInput')).toBe(SCRIPT);
    });

    it('URL ពេញមាន &key=… (ចម្លងពីឯកសារចាស់) ក្នុងផ្ទាំង Sheet ➜ key នៅតែអ៊ិនគ្រីប មិននៅក្នុង URL', async () => {
        stubFetch();
        step(() => openLookupApiConfigModal());
        step(() => selectLookupMode('sheet'));
        step(() => setFieldValue('lookupApiUrlInput', SCRIPT + '&key=' + encodeURIComponent(KEY)));
        await act(async () => { await saveLookupApiConfig(); });
        expect(stored().url).toBe(SCRIPT);
        expect(await decryptLookupSecret(stored().urlKeyEnc)).toBe(KEY);
    });

    it.each([['?code=', '?code='], ['?code=123', '?code=123'], ['?code=&x=1', '?code=&x=1']])('URL …/exec%s (គ្មាន {barcode}) ➜ តម្លៃ code ក្លាយជា {barcode} · មិនបន្ថែម code ទី ២', async (_label, query) => {
        stubFetch();
        step(() => openLookupApiConfigModal());
        step(() => selectLookupMode('sheet'));
        step(() => { setFieldValue('lookupApiUrlInput', EXEC + query); setFieldValue('sheetApiKeyInput', KEY); });
        await act(async () => { await saveLookupApiConfig(); });
        const url = stored().url;
        expect(url.match(/[?&]code=/g)).toHaveLength(1);
        expect(url).toContain('code={barcode}');
        expect(url.startsWith(EXEC + '?code={barcode}')).toBe(true);
        expect(await decryptLookupSecret(stored().urlKeyEnc)).toBe(KEY);
    });

    it('⛔ គ្មាន API_KEY (មិនវាយ មិនមានរក្សាទុក) ➜ មិនរក្សាទុក ហើយប្រាប់ឲ្យវាយ API_KEY', async () => {
        step(() => openLookupApiConfigModal());
        step(() => selectLookupMode('sheet'));
        step(() => setFieldValue('lookupApiUrlInput', EXEC));
        await act(async () => { await saveLookupApiConfig(); });
        expect(stored()).toBe(null);
        expect(lastAlert()).toContain('API_KEY');
    });

    it('⛔ URL មិនមែន Apps Script ក្នុងផ្ទាំង Sheet ➜ មិនរក្សាទុក ហើយណែនាំ «⚙️ API ផ្សេង»', async () => {
        step(() => openLookupApiConfigModal());
        step(() => selectLookupMode('sheet'));
        step(() => { setFieldValue('lookupApiUrlInput', 'https://api.example.test/lookup?code={barcode}'); setFieldValue('sheetApiKeyInput', KEY); });
        await act(async () => { await saveLookupApiConfig(); });
        expect(stored()).toBe(null);
        expect(lastAlert()).toContain('API ផ្សេង');
    });

    it('API_KEY រក្សាទុករួច ➜ រក្សាទុកម្តងទៀតដោយទុកប្រអប់ key ទទេ ➜ key ចាស់នៅ', async () => {
        stubFetch();
        const urlKeyEnc = await encryptLookupSecret(KEY);
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: SCRIPT, urlKeyEnc, phoneField: 'phone', codField: 'cod', dodField: 'dod' }));
        step(() => openLookupApiConfigModal());
        expect(viewState.lookupMode).toBe('sheet');
        await act(async () => { await saveLookupApiConfig(); });
        expect(await decryptLookupSecret(stored().urlKeyEnc)).toBe(KEY);
        expect(stored().url).toBe(SCRIPT);
    });

    it('🧪 សាកល្បង ៖ API_KEY ដែលទើបវាយភ្ជាប់ក្នុងសំណើ · មិនរក្សាទុកអ្វី', async () => {
        const urls = stubFetch();
        vi.stubGlobal('prompt', vi.fn(() => 'B4'));
        step(() => openLookupApiConfigModal());
        step(() => selectLookupMode('sheet'));
        step(() => { setFieldValue('lookupApiUrlInput', EXEC); setFieldValue('sheetApiKeyInput', KEY); });
        await act(async () => { await testLookupApiConfig(); });
        expect(urls()).toContain(EXEC + '?code=B4&key=' + encodeURIComponent(KEY));
        expect(stored()).toBe(null);
    });

    it('🧪 សាកល្បង ZTO ៖ ឆ្លើយរួច ➜ គ្មានសារ «នៅរង់ចាំ ZTO» លោតក្រោយ · នៅយឺត ➜ ប្រាប់ម្តង', async () => {
        const waiting = () => uiState.toasts.filter((toast: any) => String(toast.msg).includes('នៅរង់ចាំ ZTO')).length;
        stubFetch();
        vi.stubGlobal('prompt', vi.fn(() => 'B4'));
        step(() => openLookupApiConfigModal());
        step(() => selectLookupMode('custom'));
        step(() => setFieldValue('lookupApiUrlInput', 'https://zoew.example/.netlify/functions/zto-order-detail?barcode={barcode}'));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            uiState.toasts = [];
            await act(async () => { await testLookupApiConfig(); });
            expect(viewState.lookupTestResult).toContain('HTTP៖ 200');
            await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
            expect(waiting()).toBe(0);
            vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
            await act(async () => { void testLookupApiConfig(); await vi.advanceTimersByTimeAsync(6000); });
            expect(waiting()).toBe(1);
        } finally { vi.clearAllTimers(); vi.useRealTimers(); uiState.toasts = []; }
    });
});
