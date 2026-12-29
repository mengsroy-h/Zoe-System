import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
/**
 * Guard (list, failed before the fix) — the list pull removes open ZoeW parcels on a ZTO send-out (02) but reads the
 * «ទីតាំងមិនត្រឹមត្រូវ» problem list (30) only from the dialog's `from` day. A parcel that entered ZoeW
 * before `from`, got its wrong-location problem scan before `from` and was sent inside the range is
 * classified as a plain send-out («បញ្ជូនចេញ», permanent `ztoSentOutAt` stamp) instead of misplaced —
 * the same gap A240 closed for the background sweep (`ztoOpenSinceDay()`), still open at the pull door.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, securityState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { sealLookupHeader } from './helpers/sealed-lookup';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { runZtoListSyncPreview, ZTO_LIST_RANGE_MAX_DAYS } from '../../../../ZoeW/src/features/zto-list-sync';
import { ztoReturnedKindOf } from '../../../../ZoeW/src/features/zto-returned';

const req = createRequire(import.meta.url);
const fn = req('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
const fx = req('../../idtoken-fixture.js');
const KEY = 'ret-proxy-key';
const DAY = 86400000;
const dk = (back: number) => new Date(Date.now() + 7 * 3600000 - back * DAY).toISOString().slice(0, 10);
const BASE_CFG = { enabled: true, fastMode: true, headerName: 'X-Zoe-Proxy-Key',
    url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' };
let CFG: any = BASE_CFG;
let rowsUp: any[] = [];
let failType = '';
const upstream: string[] = [];

beforeEach(async () => {
    process.env.ZTO_PROXY_KEY = KEY;
    process.env.ZTO_AUTHORIZATION = 'Bearer t';
    process.env.FIREBASE_PROJECT_IDS = fx.TEST_PROJECT;
    delete process.env.ZTO_LIST_RETURN_SCAN_TYPE;
    delete process.env.ZTO_LIST_SEND_SCAN_TYPE;
    delete process.env.ZTO_LIST_PROBLEM_SCAN_TYPE;
    delete process.env.ZTO_LIST_MISPLACED_REASONS;
    if (fn.resetCachesForTests) fn.resetCachesForTests();
    appLocalStore.clear();
    CFG = await sealLookupHeader(BASE_CFG, KEY);
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify(CFG));
    clearCustomerDataTableCache();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    uiState.isModalOpen = false;
    ztoState.ztoStatusInFlight = false;
    firebaseState.authGeneration++;
    firebaseState.auth = { currentUser: { uid: 'u' } } as any;
    const token = fx.tokenForSite('777001');
    firebaseState.fb = { getIdTokenResult: async () => ({ token }) } as any;
    configureFixtureBackend('zto-returned');
    acceptFixtureSession();
    upstream.length = 0;
    failType = '';
    vi.stubGlobal('fetch', vi.fn(async (u: any, init: any) => {
        const href = String(u);
        if (href.includes(fx.CERTS_HOST)) return new Response(JSON.stringify({ [fx.TEST_KID]: fx.TEST_CERT_PEM }), { status: 200 });
        if (href.startsWith(window.location.origin + '/.netlify/functions/zto-order-detail')) {
            const q: any = {};
            new URL(href).searchParams.forEach((v, k) => { q[k] = v; });
            const h: any = {};
            Object.entries((init && init.headers) || {}).forEach(([k, v]) => { h[k.toLowerCase()] = String(v); });
            const r = await fn.handler({ httpMethod: 'GET', headers: h, queryStringParameters: q });
            return new Response(r.body, { status: r.statusCode });
        }
        const b = JSON.parse(String(init.body));
        const c = b.condition;
        upstream.push([c.scanTypeCode, c.scanStartTime.slice(0, 10), c.scanEndTime.slice(0, 10), b.pageNum].join(' '));
        if (failType && c.scanTypeCode === failType) return new Response('{}', { status: 500 });
        const all = rowsUp.filter((r) => (r.listed || r.type) === c.scanTypeCode && r.at >= c.scanStartTime && r.at <= c.scanEndTime);
        const res = all.slice((b.pageNum - 1) * b.pageSize, b.pageNum * b.pageSize).map((r) => ({ scanBillCode: r.code,
            consigneeMobile: '855977000111', scanTypeCode: r.type, scanTypeDesc: r.desc, agentAmount: 2, fcAmount: 0, scanTime: r.at,
            scanSite: 'MerSorChrey', isRefund: r.type === '-710' ? 1 : 0, ...(r.raw || {}) }));
        return new Response(JSON.stringify({ success: true, error: null,
            data: { pageNum: b.pageNum, pages: Math.ceil(all.length / b.pageSize), total: all.length, result: res } }), { status: 200 });
    }));
});

afterEach(() => {
    securityState.lookupSecretKey = null;
    vi.unstubAllGlobals();
    delete process.env.ZTO_LIST_RETURN_SCAN_TYPE;
    delete process.env.ZTO_LIST_SEND_SCAN_TYPE;
    delete process.env.ZTO_LIST_PROBLEM_SCAN_TYPE;
    delete process.env.ZTO_LIST_MISPLACED_REASONS;
});

const arrival = (code: string, back: number, hour = '08') => ({ code, type: '03', desc: 'អីវ៉ាន់មកដល់', at: dk(back) + ' ' + hour + ':00:00' });
const send = (code: string, back: number, hour = '10') => ({ code, type: '02', desc: 'អីវ៉ាន់ផ្ញើរចេញ', at: dk(back) + ' ' + hour + ':00:00' });
const problem = (code: string, back: number, hour = '12', reason = 'ទីតាំងមិនត្រឹមត្រូវ') => ({ code, type: '30', desc: 'ការចុះឈ្មោះបញ្ហា',
    at: dk(back) + ' ' + hour + ':00:00', raw: { problemReason: reason } });



describe('guard ៖ list pull ➜ send-out of a parcel that entered ZoeW before `from`', () => {
    beforeEach(() => {
        appLocalStore.setItem('zoew_zto_autoclose_v1', '0'); // keep removal out of the probe: only the classification is measured
        for (const name of ['ztoListSyncFrom', 'ztoListSyncTo'] as const) {
            const input = document.createElement('input');
            input.value = name === 'ztoListSyncFrom' ? dk(3) : dk(1);
            refTo(name)(input);
        }
        ztoState.ztoListSyncInFlight = false;
        ztoState.ztoListSyncResult = null;
    });
    afterEach(() => { refTo('ztoListSyncFrom')(null); refTo('ztoListSyncTo')(null); });

    it('a wrong-location problem scan between ZoeW entry and the send ➜ misplaced, never «បញ្ជូនចេញ»', async () => {
        const CODE = 'ZTMISOLD0001';
        dataState.scanHistory = [{ id: 'h1', phone: '0977000111', scanDate: dk(6), createdAt: Date.now() - 6 * DAY,
            barcodes: [{ code: CODE, cod: 2, dod: 0, isClosed: false, createdAt: Date.now() - 6 * DAY }] }] as any;
        rowsUp = [arrival(CODE, 6, '08'), problem(CODE, 5, '12'), send(CODE, 1, '13')];
        await runZtoListSyncPreview();
        const result: any = ztoState.ztoListSyncResult;
        expect(result, 'pull answered').toBeTruthy();
        expect(result.sentState, 'precondition: every list read answered').toBe('ok');
        const entry = (result.returned || []).find((r: any) => r.barcode === CODE);
        expect(entry, 'precondition: the send of the open ZoeW parcel is in the pull result (it drives the removal)').toBeTruthy();
        const problemFrom = upstream.filter((c) => c.startsWith('30 ')).map((c) => c.split(' ')[1]);
        expect({ kind: ztoReturnedKindOf(entry), problemListFrom: problemFrom },
            'ZTO recorded «ទីតាំងមិនត្រឹមត្រូវ» after the parcel entered ZoeW and before the send')
            .toEqual({ kind: 'misplaced', problemListFrom: [dk(6)] });
    });

    it('`to` after today with an open parcel older than 30 days ➜ the problem read stays inside the Function range limit', async () => {
        const CODE = 'ZTMISOLD0002';
        const OLD = 'ZTOLDOPEN0002';
        refTo('ztoListSyncFrom')(Object.assign(document.createElement('input'), { value: dk(3) }));
        refTo('ztoListSyncTo')(Object.assign(document.createElement('input'), { value: dk(-1) }));
        dataState.scanHistory = [
            { id: 'h1', phone: '0977000111', scanDate: dk(40), createdAt: Date.now() - 40 * DAY,
                barcodes: [{ code: OLD, cod: 2, dod: 0, isClosed: false, createdAt: Date.now() - 40 * DAY }] },
            { id: 'h2', phone: '0977000112', scanDate: dk(6), createdAt: Date.now() - 6 * DAY,
                barcodes: [{ code: CODE, cod: 2, dod: 0, isClosed: false, createdAt: Date.now() - 6 * DAY }] }] as any;
        rowsUp = [arrival(CODE, 6, '08'), problem(CODE, 5, '12'), send(CODE, 1, '13')];
        await runZtoListSyncPreview();
        const result: any = ztoState.ztoListSyncResult;
        expect(result, 'pull answered').toBeTruthy();
        const sent = (result.returned || []).find((r: any) => r.barcode === CODE);
        expect(sent, 'precondition: the send of the open ZoeW parcel is in the pull result').toBeTruthy();
        const problemReads = (globalThis.fetch as any).mock.calls.map((call: any[]) => new URL(String(call[0]), window.location.origin))
            .filter((u: URL) => u.pathname.endsWith('/zto-order-detail') && u.searchParams.get('problem') === '1')
            .map((u: URL) => [u.searchParams.get('from'), u.searchParams.get('to')]);
        const spanOk = problemReads.every(([a, b]: any) => (Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY <= ZTO_LIST_RANGE_MAX_DAYS - 1);
        expect({ sentState: result.sentState, unverified: sent.sentUnverified === true, kind: ztoReturnedKindOf(sent),
            problemRead: problemReads.length > 0, spanOk },
            'the problem list (30) answered within the range the Function accepts, so the send is classified, never «unverified»')
            .toEqual({ sentState: 'ok', unverified: false, kind: 'misplaced', problemRead: true, spanOk: true });
    });

    it('`to` after today ➜ a wrong-location scan 30 days back stays inside the problem read (its window ends today, not on `to`)', async () => {
        const CODE = 'ZTMISOLD0003';
        const OLD = 'ZTOLDOPEN0003';
        refTo('ztoListSyncFrom')(Object.assign(document.createElement('input'), { value: dk(3) }));
        refTo('ztoListSyncTo')(Object.assign(document.createElement('input'), { value: dk(-1) }));
        dataState.scanHistory = [
            { id: 'h1', phone: '0977000111', scanDate: dk(40), createdAt: Date.now() - 40 * DAY,
                barcodes: [{ code: OLD, cod: 2, dod: 0, isClosed: false, createdAt: Date.now() - 40 * DAY }] },
            { id: 'h2', phone: '0977000112', scanDate: dk(31), createdAt: Date.now() - 31 * DAY,
                barcodes: [{ code: CODE, cod: 2, dod: 0, isClosed: false, createdAt: Date.now() - 31 * DAY }] }] as any;
        rowsUp = [arrival(CODE, 31, '08'), problem(CODE, 30, '12'), send(CODE, 1, '13')];
        await runZtoListSyncPreview();
        const result: any = ztoState.ztoListSyncResult;
        expect(result, 'pull answered').toBeTruthy();
        const sent = (result.returned || []).find((r: any) => r.barcode === CODE);
        expect(sent, 'precondition: the send of the open ZoeW parcel is in the pull result').toBeTruthy();
        const problemReads = (globalThis.fetch as any).mock.calls.map((call: any[]) => new URL(String(call[0]), window.location.origin))
            .filter((u: URL) => u.pathname.endsWith('/zto-order-detail') && u.searchParams.get('problem') === '1')
            .map((u: URL) => [u.searchParams.get('from'), u.searchParams.get('to')]);
        expect({ sentState: result.sentState, unverified: sent.sentUnverified === true, kind: ztoReturnedKindOf(sent), problemReads },
            'ZTO recorded «ទីតាំងមិនត្រឹមត្រូវ» 30 days back, after the parcel entered ZoeW and before the send')
            .toEqual({ sentState: 'ok', unverified: false, kind: 'misplaced', problemReads: [[dk(30), dk(0)]] });
    });

    it('`from` and `to` both after today with an old open parcel ➜ the problem read span stays inside the Function range limit', async () => {
        const CODE = 'ZTMISOLD0004';
        const OLD = 'ZTOLDOPEN0004';
        refTo('ztoListSyncFrom')(Object.assign(document.createElement('input'), { value: dk(-1) }));
        refTo('ztoListSyncTo')(Object.assign(document.createElement('input'), { value: dk(-3) }));
        dataState.scanHistory = [
            { id: 'h1', phone: '0977000111', scanDate: dk(40), createdAt: Date.now() - 40 * DAY,
                barcodes: [{ code: OLD, cod: 2, dod: 0, isClosed: false, createdAt: Date.now() - 40 * DAY }] },
            { id: 'h2', phone: '0977000112', scanDate: dk(6), createdAt: Date.now() - 6 * DAY,
                barcodes: [{ code: CODE, cod: 2, dod: 0, isClosed: false, createdAt: Date.now() - 6 * DAY }] }] as any;
        rowsUp = [arrival(CODE, 6, '08'), problem(CODE, 5, '12'), send(CODE, -2, '13')];
        await runZtoListSyncPreview();
        const problemReads = (globalThis.fetch as any).mock.calls.map((call: any[]) => new URL(String(call[0]), window.location.origin))
            .filter((u: URL) => u.pathname.endsWith('/zto-order-detail') && u.searchParams.get('problem') === '1')
            .map((u: URL) => [u.searchParams.get('from'), u.searchParams.get('to')]);
        const spans = problemReads.map(([a, b]: any) => (Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY + 1);
        expect({ problemRead: problemReads.length > 0, spanOk: spans.every((n: number) => n >= 1 && n <= ZTO_LIST_RANGE_MAX_DAYS) },
            'the problem list (30) is asked over at most ' + ZTO_LIST_RANGE_MAX_DAYS + ' days, inclusive, ending on `to`')
            .toEqual({ problemRead: true, spanOk: true });
    });
});

beforeEach(() => {
    resetServerClock();
    acceptServerClockOffset(1, { epochMs: Date.now(), wallMs: Date.now(), monotonicMs: performance.now() } as any, false);
});
afterEach(() => resetServerClock());
