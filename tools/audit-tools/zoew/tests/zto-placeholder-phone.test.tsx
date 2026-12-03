import { acceptFixtureSession } from './helpers/accepted-session';
import { webcrypto } from 'node:crypto';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
/**
 * ⛔ E7 k10 ៖ ZTO ឆ្លើយលេខដាក់កន្លែង (`0` · `000` …) លើផ្លូវស្កេន (`/detail`) ➜ មុនកែ ៖ App បំពេញ `0` ក្នុងប្រអប់ ➜ រក្សាទុកស្វ័យប្រវត្តិ
 *    ➜ `addOrUpdateEntry()` បញ្ចូលកញ្ចប់អ្នកដទៃចូលជួរតែមួយ (phone `0` + ថ្ងៃដូចគ្នា) ➜ ប្រាក់ COD របស់អតិថិជន ២ នាក់ក្នុងជួរតែមួយ។
 *    ឥឡូវ Function ពិតទម្លាក់លេខដាក់កន្លែង (ដូចផ្លូវបញ្ជី) ➜ ជួរ «📥» (scan-queue.ts) ទុកកញ្ចប់ក្នុងផ្នែក «⚠️ រកមិនឃើញ» ជាមួយ COD/DOD ·
 *    «📥 បញ្ចូល» មិនបញ្ចូលវា · «✏️ បំពេញ» បើកផ្ទាំងជាមួយ COD · «រំលង» រក្សាទុក «គ្មានលេខ» ដែលមិនដែលបញ្ចូលគ្នា។
 *    ទិសផ្ទុយ ៖ លេខពិតដូចគ្នា ២ ដងក្នុងថ្ងៃតែមួយ ➜ «📥 បញ្ចូល» បញ្ចូលគ្នាជាជួរតែមួយ (ច្បាប់ phone + scanDate)។
 *
 *    តេស្តនេះដើរ **Function ពិត** (`handler`) តាម fetch ក្លែងរបស់ App ➜ `triggerScanAction()` · `attemptAutoLookup()` · ជួរ «📥» ·
 *    `confirmPhone()` · `addOrUpdateEntry()` ពិត។ ក្លែងតែ Firebase SDK (ឃ្លាំងក្នុងអង្គចងចាំ)។
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, scanState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { autoLookupFailureAt, lookupFastCache } from '../../../../ZoeW/src/features/auto-lookup';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { confirmPhone, triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import { fillScanQueueRow, importScanQueue, resetScanQueue, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';


const nodeRequire = createRequire(import.meta.url);
const FUNCTION_JS = path.resolve(__dirname, '../../../../ZoeW', 'netlify', 'functions', '_shared', 'zto-order-detail-core.cjs');
const fn = nodeRequire(FUNCTION_JS);
const KEY = 'placeholder-phone-key-0123456789';
const CLIENT_URL = 'https://example.invalid/.netlify/functions/zto-order-detail?barcode={barcode}';
const SKIP_PHONE = 'គ្មានលេខ';

let upstream: Record<string, any> = {};
let lastInputs: Record<string, HTMLInputElement> = {};
function refsValue(name: string): string {
    return lastInputs[name] ? lastInputs[name].value : '';
}
const savedEnv = { ZTO_PROXY_KEY: process.env.ZTO_PROXY_KEY, ZTO_AUTHORIZATION: process.env.ZTO_AUTHORIZATION };

function input(name: any): HTMLInputElement {
    const el = document.createElement('input');
    refTo(name)(el);
    return el;
}

async function functionResponse(href: string): Promise<Response> {
    const url = new URL(href);
    const query: Record<string, string> = {};
    url.searchParams.forEach((value, name) => { query[name] = value; });
    const out = await fn.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY }, queryStringParameters: query });
    return new Response(out.body, { status: out.statusCode, headers: { 'content-type': 'application/json' } });
}

function upstreamResponse(href: string, init: any) {
    const sent = href + ' ' + String(init && init.body || '');
    const code = Object.keys(upstream).find((c) => sent.includes(c)) || '';
    const data = upstream[code] || null;
    return {
        ok: true, status: 200,
        headers: { get: () => 'application/json' },
        json: async () => (data ? { success: true, data } : { success: true, data: null })
    };
}

beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
    process.env.ZTO_PROXY_KEY = KEY;
    process.env.ZTO_AUTHORIZATION = 'Bearer placeholder-test';
    fn.resetCachesForTests();
    upstream = {};
    appLocalStore.clear();
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({
        enabled: true, fastMode: true, url: CLIENT_URL,
        phoneField: 'phone', codField: 'cod', dodField: 'dod'
    }));
    clearCustomerDataTableCache();
    lookupFastCache.clear();
    autoLookupFailureAt.clear();
    resetScanQueue();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    uiState.isModalOpen = false;
    uiState.entryScanMode = 'parcel';
    scanState.pendingBarcode = '';
    const options = { databaseURL: 'https://placeholder-fixture.firebaseio.com' };
    firebaseState.db = { name: 'placeholder-test', app: { options } } as any;
    firebaseState.auth = { currentUser: { uid: 'placeholder-owner' }, app: { options } } as any;
    firebaseState.isInitializingFirebase = false;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.firebaseConfig = options;
    acceptFixtureSession();
    firebaseState.fb = createScanMemorySdk().sdk as any;
    firebaseState.dbRefHistory = { path: 'zoew_scan_history_cod_dod' } as any;
    firebaseState.authGeneration++;
    lastInputs = {};
    for (const name of ['modalPhoneInput', 'modalCodInput', 'modalDodInput', 'modalLockerInput']) lastInputs[name] = input(name);
    vi.stubGlobal('fetch', vi.fn(async (href: any, init: any) => {
        const text = String(href);
        if (text.startsWith('https://example.invalid/')) return functionResponse(text);
        return upstreamResponse(text, init);
    }));
});

afterEach(() => {
    vi.unstubAllGlobals();
    appLocalStore.clear();
    for (const name of ['modalPhoneInput', 'modalCodInput', 'modalDodInput', 'modalLockerInput']) refTo(name as any)(null);
    if (savedEnv.ZTO_PROXY_KEY === undefined) delete process.env.ZTO_PROXY_KEY; else process.env.ZTO_PROXY_KEY = savedEnv.ZTO_PROXY_KEY;
    if (savedEnv.ZTO_AUTHORIZATION === undefined) delete process.env.ZTO_AUTHORIZATION; else process.env.ZTO_AUTHORIZATION = savedEnv.ZTO_AUTHORIZATION;
    uiState.isModalOpen = false;
});

async function settle() {
    for (let i = 0; i < 40; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

function queued(barcode: string) {
    return scanQueueState.rows.find((row) => row.code === barcode);
}

async function fillAndSkip(barcode: string) {
    fillScanQueueRow(barcode);
    await settle();
    const phoneShown = refsValue('modalPhoneInput');
    const codShown = refsValue('modalCodInput');
    expect(uiState.isModalOpen).toBe(true);
    await confirmPhone(true);
    await settle();
    return { phoneShown, codShown };
}


describe('E7 k10 ៖ លេខដាក់កន្លែងពី ZTO មិនបញ្ចូលកញ្ចប់អ្នកដទៃចូលជួរតែមួយ', () => {
    for (const placeholder of ['0', '000', '0-0']) {
        it('⛔ ZTO ឆ្លើយ phone ' + JSON.stringify(placeholder) + ' សម្រាប់ ២ កញ្ចប់ ➜ ២ ជួរ «គ្មានលេខ» មិនបញ្ចូលគ្នា', async () => {
            upstream = {
                '77130500000021': { billCode: '77130500000021', consigneeMobile: placeholder, agentAmount: 1.5 },
                '77130500000022': { billCode: '77130500000022', consigneeMobile: placeholder, agentAmount: 2.25 }
            };
            triggerScanAction('77130500000021');
            triggerScanAction('77130500000022');
            await settle();
            expect(uiState.isModalOpen, 'Lookup បើក ➜ ការស្កេនចូលជួរ មិនបើកផ្ទាំង').toBe(false);
            for (const [code, cod] of [['77130500000021', 1.5], ['77130500000022', 2.25]] as const) {
                expect(queued(code), 'លេខដាក់កន្លែង ➜ ផ្នែក «⚠️ រកមិនឃើញ» មិនមែន «✅ រកឃើញ»').toMatchObject({ state: 'missing', phone: '', cod });
            }
            await importScanQueue();
            await settle();
            expect(dataState.scanHistory.length, '«📥 បញ្ចូល» មិនបញ្ចូលកញ្ចប់គ្មានលេខទូរស័ព្ទ').toBe(0);
            const first = await fillAndSkip('77130500000021');
            const second = await fillAndSkip('77130500000022');
            expect(scanQueueState.rows).toEqual([]);

            const rows = dataState.scanHistory;
            expect(rows.length, 'កញ្ចប់ ២ របស់អតិថិជនផ្សេងគ្នា ➜ ២ ជួរ (មិនបញ្ចូលគ្នាក្រោម phone ' + JSON.stringify(placeholder) + ')').toBe(2);
            expect(rows.map((r: any) => r.phone)).toEqual([SKIP_PHONE, SKIP_PHONE]);
            expect(rows.map((r: any) => r.count)).toEqual([1, 1]);
            expect(rows.map((r: any) => r.cod)).toEqual([1.5, 2.25]);

            expect(first.phoneShown).toBe('');
            expect(second.phoneShown).toBe('');
            expect(first.codShown).toBe('1.5');
            expect(second.codShown).toBe('2.25');
            expect(rows.some((r: any) => /^[0\s-]+$/.test(String(r.phone)))).toBe(false);
        });
    }

    it('⛔ ZTO ឆ្លើយ phone "0" គ្មាន COD/DOD ➜ «⚠️ រកមិនឃើញ» ក្នុងជួរ · «📥 បញ្ចូល» មិនរក្សាទុក', async () => {
        upstream = { '77130500000023': { billCode: '77130500000023', consigneeMobile: '0' } };
        triggerScanAction('77130500000023');
        await settle();
        expect(uiState.isModalOpen).toBe(false);
        expect(queued('77130500000023')).toMatchObject({ state: 'missing', phone: '', cod: 0, dod: 0 });
        expect(String(queued('77130500000023')!.note)).toContain('មិនឃើញទិន្នន័យ');
        await importScanQueue();
        await settle();
        expect(dataState.scanHistory.length).toBe(0);
        expect(queued('77130500000023')!.state).toBe('missing');
    });

    it('ទិសផ្ទុយ ៖ លេខពិតដូចគ្នា ២ កញ្ចប់ក្នុងថ្ងៃតែមួយ ➜ «📥 បញ្ចូល» ហើយបញ្ចូលគ្នាជាជួរតែមួយ', async () => {
        upstream = {
            '77130500000024': { billCode: '77130500000024', consigneeMobile: '081000403', agentAmount: 0 },
            '77130500000025': { billCode: '77130500000025', consigneeMobile: '081000403', agentAmount: 3 }
        };
        triggerScanAction('77130500000024');
        triggerScanAction('77130500000025');
        await settle();
        expect(uiState.isModalOpen).toBe(false);
        expect(scanQueueState.rows.map((row) => [row.code, row.state, row.phone])).toEqual([
            ['77130500000024', 'found', '081000403'], ['77130500000025', 'found', '081000403']]);
        await importScanQueue();
        await settle();
        expect(scanQueueState.rows).toEqual([]);
        const rows = dataState.scanHistory;
        expect(rows.length).toBe(1);
        expect(rows[0].phone).toBe('081000403');
        expect(rows[0].count).toBe(2);
        expect(rows[0].cod).toBe(3);
    });
});

beforeEach(() => { firebaseState.serverClockTrusted = true; firebaseState.sessionExpiryCheck = 'live'; });
