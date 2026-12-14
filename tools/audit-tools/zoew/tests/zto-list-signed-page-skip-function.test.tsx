import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
/**
 * Guard (list, failed before the fix) — same gap as zto-list-signed-page-skip, through the real Function:
 * ZTO answers the arrival list (03) with `meta.pages` but the sign list (05) without it (ZTO-E13 shape on one
 * list only). Arrival pages 2 and 3 go out in the first round (page 3 without `withSigned`); the companion on
 * page 2 then reveals sign page 3, which the client never asks for ➜ 50 sign rows lost, `signedState: 'ok'`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { dataState, firebaseState, securityState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { sealLookupHeader } from './helpers/sealed-lookup';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { fetchZtoListAllPages } from '../../../../ZoeW/src/features/zto-list-sync';

const req = createRequire(import.meta.url);
const fn = req('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
const fx = req('../../idtoken-fixture.js');
const KEY = 'e10-proxy-key';
const DAY = 86400000;
const dk = (back: number) => new Date(Date.now() + 7 * 3600000 - back * DAY).toISOString().slice(0, 10);
const BASE_CFG = { enabled: true, fastMode: true, headerName: 'X-Zoe-Proxy-Key',
    url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' };
let CFG: any = BASE_CFG;
let rowsUp: any[] = [];
let withMeta = false;
const upstream: string[] = [];

beforeEach(async () => {
    process.env.ZTO_PROXY_KEY = KEY;
    process.env.ZTO_AUTHORIZATION = 'Bearer t';
    process.env.FIREBASE_PROJECT_IDS = fx.TEST_PROJECT;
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
    configureFixtureBackend('zto-pages-unknown');
    acceptFixtureSession();
    upstream.length = 0;
    withMeta = false;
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
        upstream.push([c.scanTypeCode, b.pageNum].join(' '));
        const all = rowsUp.filter((r) => r.type === c.scanTypeCode && r.at >= c.scanStartTime && r.at <= c.scanEndTime);
        const res = all.slice((b.pageNum - 1) * b.pageSize, b.pageNum * b.pageSize).map((r) => ({ scanBillCode: r.code,
            consigneeMobile: '855977000111', scanTypeCode: r.type, scanTypeDesc: r.desc, agentAmount: 2, fcAmount: 0, scanTime: r.at, scanSite: 'S' }));
        const data: any = { pageNum: b.pageNum, result: res };
        if (withMeta || c.scanTypeCode === '03') { data.pages = Math.ceil(all.length / b.pageSize); data.total = all.length; }
        return new Response(JSON.stringify({ success: true, error: null, data }), { status: 200 });
    }));
});

afterEach(() => { vi.unstubAllGlobals(); securityState.lookupSecretKey = null; });

const arrival = (code: string, back: number) => ({ code, type: '03', desc: 'អីវ៉ាន់មកដល់', at: dk(back) + ' 08:00:00' });
const sign = (code: string, back: number) => ({ code, type: '05', desc: 'ចុះហត្ថលេខា', at: dk(back) + ' 18:00:00' });

describe('guard ៖ arrival list with meta · sign list without meta', () => {
    it('all 250 sign rows are seen, or the sign read is not reported complete', async () => {
        rowsUp = [];
        for (let i = 0; i < 250; i++) rowsUp.push(arrival('ZTA' + String(1000000 + i), 2));
        for (let i = 0; i < 250; i++) rowsUp.push(sign('ZTD' + String(1000000 + i), 1));
        const out: any = await fetchZtoListAllPages(CFG, dk(3), dk(1));
        expect(out.rows.length, 'precondition: all arrival rows').toBe(250);
        const seen = new Set(out.signed).size;
        expect({ signedState: out.signedState, signSeen: seen, upstream05: upstream.filter((c) => c.startsWith('05 ')).sort() },
            'a sign read that missed rows must never be `ok`')
            .toEqual(out.signedState === 'ok' ? { signedState: 'ok', signSeen: 250, upstream05: expect.anything() } : expect.anything());
    });
});
