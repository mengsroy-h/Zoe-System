/**
 * សំណើម្ចាស់គម្រោង ៖ «កញ្ចប់ Shopee ពី ZTO គ្មានលេខទូរស័ព្ទ ➜ ស្កេនមើលលេខ ហើយសរសេរដោយដៃ» (ជំនួសការបោះពុម្ពស្លាក ដែលយឺតជាងសរសេរ) ៖
 * របៀបស្កេនទី ៤ «🔎 មើលលេខ» បង្ហាញលេខធំ (៤ ខ្ទង់ចុងដាច់) + Locker + COD/DOD ពី ប្រវត្តិ ➜ ធុងសំរាម ➜ ជួរ «📥» ➜ API Lookup (ZTO) ·
 * ⛔ មិនសរសេរទិន្នន័យ (ប្រវត្តិ · ជួរ · registry · ledger) · ចម្លើយ Lookup យឺតរបស់ session ចាស់ ➜ ទម្លាក់ · PIN ចាក់សោ ➜ សួរ PIN ហើយរកម្តងទៀត ·
 * `triggerScanAction()` ក្នុងរបៀបនេះមិនបើកប្រអប់ស្កេន មិនចូលជួរ មិនរាប់ «មានក្នុងប្រព័ន្ធរួចហើយ»។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const lookups: Array<{ code: string; sink: any; resolve: () => void }> = [];
const pinRequests: Array<{ target: () => void; key: string }> = [];
const beeps = vi.fn();
const enqueued = vi.fn();
let lookupActive = false;

vi.mock('../../../../ZoeW/src/features/auto-lookup', async (orig) => ({
    ...(await orig<typeof import('../../../../ZoeW/src/features/auto-lookup')>()),
    attemptAutoLookup: (code: string, sink: any) => new Promise<void>((resolve) => { lookups.push({ code, sink, resolve }); })
}));
vi.mock('../../../../ZoeW/src/features/pin', async (orig) => ({
    ...(await orig<typeof import('../../../../ZoeW/src/features/pin')>()),
    requestPinBeforeConfig: (target: () => void, key: string) => { pinRequests.push({ target, key }); }
}));
vi.mock('../../../../ZoeW/src/services/history-write', async (orig) => ({
    ...(await orig<typeof import('../../../../ZoeW/src/services/history-write')>()),
    playBeep: () => beeps()
}));
vi.mock('../../../../ZoeW/src/features/scan-queue', async (orig) => ({
    ...(await orig<typeof import('../../../../ZoeW/src/features/scan-queue')>()),
    scanQueueActive: () => lookupActive,
    enqueueScannedBarcode: (code: string) => enqueued(code)
}));
vi.mock('../../../../ZoeW/src/core/session-verification', async (orig) => ({
    ...(await orig<typeof import('../../../../ZoeW/src/core/session-verification')>()),
    sessionUserActionAllowed: () => true
}));

// ⛔ នាំចូល phone-view មុនគេ ៖ factory នៃ mock `auto-lookup` នាំចូលម៉ូឌុលដើម (`orig()`) ដែលវិលជុំត្រឡប់មក phone-view វិញ ➜ បើ scan-action
//    នាំចូលមុន phone-view នឹងចងនឹង `attemptAutoLookup` ពិត (តេស្ត Lookup ខាងក្រោមធ្លាក់ភ្លាម មិនមែនស្ងាត់)។
import {
    PHONE_VIEW_NOT_SAVED_TEXT, PHONE_VIEW_RECENT_MAX, phoneViewMoneyText, phoneViewParts, resetPhoneView, showScannedPhone
} from '../../../../ZoeW/src/features/phone-view';
import { dataState, firebaseState, scanState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import { scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { clearSensitiveModalFields } from '../../../../ZoeW/src/features/session';
import { openModalIds } from '../../../../ZoeW/src/core/modals';

const fbCalls: string[] = [];
const fakeFb = new Proxy({}, { get: (_t, name) => (...args: unknown[]) => { fbCalls.push(String(name)); void args; return Promise.resolve(null); } });
const flush = () => new Promise((r) => setTimeout(r, 0));
const entries = () => viewState.phoneViewRecent;
const historyItem = (id: string, phone: string, code: string, extra: Record<string, unknown> = {}) => ({
    id, phone, scanDate: '2026-12-03', locker: 'A12', createdAt: Date.now(),
    barcodes: [{ code, locker: 'B7', cod: 6.934, dod: 0, isClosed: false, isDeducted: false, createdAt: Date.now(), ...extra }]
});

beforeEach(() => {
    lookups.length = 0;
    pinRequests.length = 0;
    fbCalls.length = 0;
    beeps.mockClear();
    enqueued.mockClear();
    lookupActive = false;
    resetPhoneView();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    scanQueueState.rows = [];
    firebaseState.fb = fakeFb as any;
    firebaseState.db = { name: 'db-A' } as any;
    firebaseState.authGeneration = 7;
    firebaseState.isDatabaseInitialized = true;
    uiState.entryScanMode = 'phone';
    uiState.isModalOpen = false;
});
afterEach(() => {
    resetPhoneView();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    scanQueueState.rows = [];
    uiState.entryScanMode = 'parcel';
    firebaseState.fb = null as any;
    firebaseState.db = null as any;
});

describe('ទម្រង់លេខ', () => {
    it('៤ ខ្ទង់ចុងដាច់ពីលេខដើម តែលេខទូរស័ព្ទវែងជាង ៤ ខ្ទង់', () => {
        expect(phoneViewParts('0961234567')).toEqual({ head: '096123', tail: '4567' });
        expect(phoneViewParts('+85512345678')).toEqual({ head: '+8551234', tail: '5678' });
        expect(phoneViewParts('4567')).toEqual({ head: '4567', tail: '' });
        expect(phoneViewParts('012-34ab')).toEqual({ head: '012-34ab', tail: '' });
        expect(phoneViewParts('')).toEqual({ head: '', tail: '' });
    });
    it('COD/DOD តែតម្លៃ > 0 · ២ ខ្ទង់ទសភាគ', () => {
        expect(phoneViewMoneyText({ cod: 6.93, dod: 0 })).toBe('COD $6.93');
        expect(phoneViewMoneyText({ cod: 0, dod: 2 })).toBe('DOD $2.00');
        expect(phoneViewMoneyText({ cod: 0, dod: 0 })).toBe('');
    });
});

describe('លំដាប់ប្រភព ៖ ប្រវត្តិ ➜ ធុងសំរាម ➜ ជួរ «📥» ➜ Lookup', () => {
    it('ប្រវត្តិ ៖ លេខ · Locker របស់ barcode · លុយគិតត្រឹមសេន · beep · គ្មាន Lookup ទោះ Lookup បើក', () => {
        lookupActive = true;
        dataState.scanHistory = [historyItem('h1', '0961234567', '77100000308751')] as any;
        scanQueueState.rows = [{ code: '77100000308751', state: 'found', phone: '0880000000', cod: 1, dod: 0, from: '', note: '' }] as any;
        expect(showScannedPhone('77100000308751')).toBe(true);
        expect(entries()[0]).toMatchObject({ code: '77100000308751', phone: '0961234567', locker: 'B7', cod: 6.93, dod: 0, state: 'ok', source: 'history', note: '' });
        expect(beeps).toHaveBeenCalledTimes(1);
        expect(lookups.length).toBe(0);
    });
    it('ប្រវត្តិ ៖ កញ្ចប់យករួច ➜ សារ ✅ · Barcode មិនប្រកាន់អក្សរធំតូច', () => {
        dataState.scanHistory = [historyItem('h1', '012345678', 'ZT771AB', { isClosed: true, locker: 'N/A' })] as any;
        showScannedPhone('zt771ab');
        expect(entries()[0]).toMatchObject({ phone: '012345678', locker: 'A12', state: 'ok', note: '✅ កញ្ចប់នេះយករួចហើយ' });
    });
    it('ធុងសំរាម ៖ ⚠️ បង្ហាញលេខ · គ្មាន beep · គ្មាន Lookup', () => {
        lookupActive = true;
        dataState.deletedItems = [historyItem('t1', '0970002345', '790012345601')] as any;
        expect(showScannedPhone('790012345601')).toBe(false);
        expect(entries()[0]).toMatchObject({ phone: '0970002345', state: 'warn', source: 'trash' });
        expect(entries()[0].note).toContain('ធុងសំរាម');
        expect(beeps).not.toHaveBeenCalled();
        expect(lookups.length).toBe(0);
    });
    it('ជួរ «📥» ៖ លេខពីជួរ + «មិនទាន់បញ្ចូលប្រវត្តិ» · គ្មាន Lookup', () => {
        lookupActive = true;
        scanQueueState.rows = [{ code: '790012345601', state: 'found', phone: '0970002345', cod: 25.75, dod: 2, from: 'Guangzhou', note: '' }] as any;
        expect(showScannedPhone('790012345601')).toBe(true);
        expect(entries()[0]).toMatchObject({ phone: '0970002345', cod: 25.75, dod: 2, state: 'ok', source: 'queue' });
        expect(entries()[0].note).toContain(PHONE_VIEW_NOT_SAVED_TEXT);
        expect(lookups.length).toBe(0);
    });
    it('រកមិនឃើញ + Lookup បិទ ➜ ⚠️ ប្រាប់ឲ្យភ្ជាប់ API Lookup', () => {
        expect(showScannedPhone('7710NOTFOUND99')).toBe(false);
        expect(entries()[0]).toMatchObject({ phone: '', state: 'warn' });
        expect(entries()[0].note).toContain('API Lookup');
        expect(lookups.length).toBe(0);
    });
    it('រកមិនឃើញ + Lookup បើក ➜ 🔎 រង់ចាំ ➜ លេខពី ZTO + «មិនទាន់បញ្ចូលប្រវត្តិ» · ស្កេនដដែលពេលរង់ចាំមិនសួរម្តងទៀត', async () => {
        lookupActive = true;
        expect(showScannedPhone('7710ZTO0001')).toBe(false);
        expect(entries()[0]).toMatchObject({ code: '7710ZTO0001', state: 'wait', source: 'lookup' });
        await flush();
        expect(showScannedPhone('7710ZTO0001')).toBe(false);
        await flush();
        expect(lookups.length).toBe(1);
        lookups[0].sink.status('ok', '✅ រកឃើញពី ZTO (0.8 វិ.)');
        lookups[0].sink.fill('0961112222', '12.505', '1', 'Guangzhou');
        lookups[0].resolve();
        await flush();
        expect(entries()[0]).toMatchObject({ phone: '0961112222', cod: 12.51, dod: 1, state: 'ok', source: 'lookup' });
        expect(entries()[0].note).toContain(PHONE_VIEW_NOT_SAVED_TEXT);
        expect(entries()[0].note, 'ប្រាប់ប្រភព និងរយៈពេលពី Lookup').toContain('✅ រកឃើញពី ZTO (0.8 វិ.)');
        expect(beeps).toHaveBeenCalledTimes(1);
    });
    it('ប្រវត្តិមិនទាន់មកដល់ + លេខពី ZTO ➜ មិនអះអាងថា «មិនទាន់បញ្ចូលប្រវត្តិ»', async () => {
        lookupActive = true;
        firebaseState.isDatabaseInitialized = false;
        showScannedPhone('7710ZTO0002');
        await flush();
        lookups[0].sink.fill('0961112222', 1, 0, '');
        lookups[0].resolve();
        await flush();
        expect(entries()[0]).toMatchObject({ phone: '0961112222', state: 'ok' });
        expect(entries()[0].note).not.toContain(PHONE_VIEW_NOT_SAVED_TEXT);
    });
    it('Lookup បិទ ៖ កញ្ចប់មានក្នុងប្រវត្តិតែគ្មានលេខ ➜ សារខុសពី «រកមិនឃើញ»', () => {
        dataState.scanHistory = [historyItem('h1', 'គ្មានលេខ', '7710NOPHONE2')] as any;
        showScannedPhone('7710NOPHONE2');
        showScannedPhone('7710NOTFOUND98');
        expect(entries().map((e) => e.note)).toEqual([expect.stringMatching(/^⚠️ រកមិនឃើញក្នុងប្រវត្តិ/), expect.stringMatching(/^⚠️ កញ្ចប់នេះគ្មានលេខទូរស័ព្ទក្នុងប្រវត្តិ/)]);
    });
    it('ប្រវត្តិគ្មានលេខ + Lookup បើក ➜ Lookup · រក្សា Locker ពីប្រវត្តិ · គ្មាន «មិនទាន់បញ្ចូល»', async () => {
        lookupActive = true;
        dataState.scanHistory = [historyItem('h1', 'គ្មានលេខ', '7710NOPHONE1')] as any;
        showScannedPhone('7710NOPHONE1');
        await flush();
        lookups[0].sink.fill('0880000199', 0, 0, '');
        lookups[0].resolve();
        await flush();
        expect(entries()[0]).toMatchObject({ phone: '0880000199', locker: 'B7', state: 'ok', source: 'lookup' });
        expect(entries()[0].note).not.toContain(PHONE_VIEW_NOT_SAVED_TEXT);
    });
    it('Lookup ឆ្លើយគ្មានលេខ · រកមិនឃើញ ➜ ⚠️ គ្មាន beep', async () => {
        lookupActive = true;
        showScannedPhone('7710MISS0001');
        showScannedPhone('7710FILL0002');
        await flush();
        lookups[0].sink.miss('❌ រកមិនឃើញក្នុង ZTO');
        lookups[0].resolve();
        lookups[1].sink.fill('', 3, 0, '');
        lookups[1].resolve();
        await flush();
        showScannedPhone('7710DOWN0003');
        await flush();
        lookups[2].sink.status('warn', '⚠️ ZTO មិនឆ្លើយ (អស់ពេល)');
        lookups[2].resolve();
        await flush();
        const byCode = Object.fromEntries(entries().map((e) => [e.code, e]));
        expect(byCode['7710DOWN0003']).toMatchObject({ state: 'warn', note: '⚠️ ZTO មិនឆ្លើយ (អស់ពេល)' });
        expect(byCode['7710MISS0001']).toMatchObject({ state: 'warn', note: '❌ រកមិនឃើញក្នុង ZTO' });
        expect(byCode['7710FILL0002']).toMatchObject({ state: 'warn', phone: '' });
        expect(beeps).not.toHaveBeenCalled();
    });

    it('Lookup កំពុងរវល់ ➜ ប្រាប់ឲ្យស្កេនម្ដងទៀត · ការព្រមានធ្វើឲ្យទូរស័ព្ទញ័រ · រកឃើញ ➜ beep មិនញ័រព្រមាន', async () => {
        const vibrate = vi.fn();
        vi.stubGlobal('navigator', { ...navigator, onLine: true, vibrate });
        try {
            lookupActive = true;
            showScannedPhone('7710BUSY0004');
            await flush();
            lookups[0].sink.busy();
            lookups[0].resolve();
            await flush();
            expect(entries()[0]).toMatchObject({ code: '7710BUSY0004', state: 'warn', note: '⏳ Lookup កំពុងរវល់ — សូមស្កេនម្ដងទៀតបន្តិចទៀត' });
            expect(vibrate.mock.calls).toEqual([[[100, 60, 100]]]);
            vibrate.mockClear();
            dataState.scanHistory = [historyItem('h1', '012345678', '7710HIST0005')];
            showScannedPhone('7710HIST0005');
            expect([beeps.mock.calls.length, vibrate.mock.calls.some(([pattern]) => Array.isArray(pattern))]).toEqual([1, false]);
        } finally { vi.unstubAllGlobals(); }
    });
});

describe('Session · PIN · បញ្ជី', () => {
    it('ចម្លើយ Lookup មកក្រោយប្តូរ session (auth ឬ database) ➜ ទម្លាក់ធាតុ · គ្មាន beep', async () => {
        lookupActive = true;
        showScannedPhone('7710LATE0001');
        showScannedPhone('7710LATE0002');
        await flush();
        firebaseState.authGeneration = 8;
        lookups[0].sink.fill('0961112222', 1, 0, '');
        lookups[0].resolve();
        await flush();
        expect(entries().some((e) => e.code === '7710LATE0001')).toBe(false);
        firebaseState.authGeneration = 7;
        firebaseState.db = { name: 'db-B' } as any;
        lookups[1].sink.fill('0961113333', 1, 0, '');
        lookups[1].resolve();
        await flush();
        expect(entries().some((e) => e.code === '7710LATE0002')).toBe(false);
        expect(beeps).not.toHaveBeenCalled();
    });
    it('Lookup ជាប់សោ PIN ➜ សួរ PIN (`phoneViewUnlock`) ➜ ដោះសោហើយរកម្តងទៀតដោយស្វ័យប្រវត្តិ · session ផ្សេង ➜ មិនរក', async () => {
        lookupActive = true;
        showScannedPhone('7710LOCK0001');
        await flush();
        lookups[0].sink.locked();
        lookups[0].resolve();
        await flush();
        expect(entries()[0]).toMatchObject({ code: '7710LOCK0001', state: 'warn' });
        expect(pinRequests.map((p) => p.key)).toEqual(['phoneViewUnlock']);
        pinRequests[0].target();
        await flush();
        expect(lookups.length).toBe(2);
        expect(lookups[1].code).toBe('7710LOCK0001');
        lookups[1].sink.locked();
        lookups[1].resolve();
        await flush();
        firebaseState.authGeneration = 9;
        pinRequests[1].target();
        await flush();
        expect(lookups.length).toBe(2);
    });
    it('ចម្លើយ Lookup យឺតរបស់កញ្ចប់មុន ➜ បំពេញជួររបស់វា ⛔ មិនយកកន្លែងលេខធំពីកញ្ចប់ដែលស្កេនចុងក្រោយ', async () => {
        lookupActive = true;
        dataState.scanHistory = [historyItem('h1', '0960000011', 'CODE0001')] as any;
        showScannedPhone('7710SLOW0001');
        showScannedPhone('7710SLOW0002');
        await flush();
        showScannedPhone('CODE0001');
        expect(entries().map((e) => e.code)).toEqual(['CODE0001', '7710SLOW0002', '7710SLOW0001']);
        lookups[0].sink.fill('0961112222', 1, 0, '');
        lookups[0].resolve();
        await flush();
        expect(entries().map((e) => [e.code, e.phone, e.state])).toEqual([
            ['CODE0001', '0960000011', 'ok'], ['7710SLOW0002', '', 'wait'], ['7710SLOW0001', '0961112222', 'ok']
        ]);
        lookups[1].sink.miss('❌ រកមិនឃើញក្នុង ZTO');
        lookups[1].resolve();
        await flush();
        expect(entries().map((e) => [e.code, e.phone, e.state])).toEqual([
            ['CODE0001', '0960000011', 'ok'], ['7710SLOW0002', '', 'warn'], ['7710SLOW0001', '0961112222', 'ok']
        ]);
        expect(beeps).toHaveBeenCalledTimes(2);
    });
    it(`បញ្ជីថ្មីៗ ≤ ${PHONE_VIEW_RECENT_MAX} · ថ្មីនៅលើ · ស្កេនដដែលឡើងលើ មិនស្ទួន · ចាកចេញ ➜ សម្អាត`, () => {
        dataState.scanHistory = ['1', '2', '3', '4', '5'].map((n) => historyItem('h' + n, '09600000' + n + n, 'CODE000' + n)) as any;
        for (const n of ['1', '2', '3', '4', '5']) showScannedPhone('CODE000' + n);
        expect(entries().map((e) => e.code)).toEqual(['CODE0005', 'CODE0004', 'CODE0003']);
        showScannedPhone('CODE0004');
        expect(entries().map((e) => e.code)).toEqual(['CODE0004', 'CODE0005', 'CODE0003']);
        clearSensitiveModalFields();
        expect(entries()).toEqual([]);
    });
});

it('ជុំ Lookup ចាស់ចប់ក្រោយប្តូរ session ឬដោះសោ PIN ➜ ប៉ះតែធាតុរបស់វា មិនលុបលេខផ្សេងក្នុងបញ្ជី', async () => {
    lookupActive = true;
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://lookup.invalid/?code={barcode}' }));
    showScannedPhone('ZTOLD0001');
    await flush();
    firebaseState.authGeneration++;
    dataState.scanHistory = [historyItem('id_n', '0961234567', 'ZTNEW0001')] as any;
    showScannedPhone('ZTNEW0001');
    lookups[0].resolve(); await flush();
    expect(entries().map((entry: any) => entry.code)).toEqual(['ZTNEW0001']);
    showScannedPhone('ZTLOCK0001');
    await flush();
    lookups[1].sink.locked(); lookups[1].resolve(); await flush();
    expect(pinRequests).toHaveLength(1);
    pinRequests[0].target(); await flush();
    expect(entries().map((entry: any) => entry.code).sort()).toEqual(['ZTLOCK0001', 'ZTNEW0001']);
});

describe('`triggerScanAction()` ក្នុងរបៀប «🔎 មើលលេខ»', () => {
    it('Barcode មានក្នុងប្រវត្តិ ➜ បង្ហាញលេខ ⛔ មិន «មានរួចហើយ» · មិនបើកប្រអប់ · មិនចូលជួរ · មិនសរសេរ', () => {
        lookupActive = true;
        dataState.scanHistory = [historyItem('h1', '0961234567', '77100000308751')] as any;
        const before = JSON.stringify(dataState.scanHistory);
        triggerScanAction('77100000308751');
        triggerScanAction('7710ZTO0009');
        expect(entries().map((e) => e.code)).toEqual(['7710ZTO0009', '77100000308751']);
        expect(entries()[1]).toMatchObject({ phone: '0961234567', state: 'ok' });
        expect(enqueued).not.toHaveBeenCalled();
        expect(openModalIds()).toEqual([]);
        expect(scanState.pendingBarcode || '').toBe('');
        expect(JSON.stringify(dataState.scanHistory)).toBe(before);
        expect(fbCalls).toEqual([]);
    });
    it('ទិសផ្ទុយ ៖ របៀបបញ្ចូលកញ្ចប់ + Lookup បើក ➜ ចូលជួរ (មិនបង្ហាញលេខ)', () => {
        lookupActive = true;
        uiState.entryScanMode = 'parcel';
        triggerScanAction('7710PARCEL01');
        expect(enqueued).toHaveBeenCalledWith('7710PARCEL01');
        expect(entries()).toEqual([]);
    });
    it('លេខខ្មែរ ០–៩ ➜ លេខឡាតាំង មុនស្វែងរក', () => {
        dataState.scanHistory = [historyItem('h1', '0961234567', '7710123')] as any;
        triggerScanAction('៧៧១០១២៣');
        expect(entries()[0]).toMatchObject({ code: '7710123', phone: '0961234567' });
    });
});
