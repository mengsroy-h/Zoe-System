// @vitest-environment node
/**
 * Guard (failed before the fix): the Palm sign list (`?palm=1&list=1&signed=1&exact=1`, the sweep that gates the 8-day
 * abandon hold) accepts a page that holds fewer rows than its own `total` promises for that page and answers it as a normal,
 * fully-paged result (no failure, no `pagesUnknown`). The arrival list rejects the same shape (`palm:list-3-truncated`);
 * CLAUDE.md: "expose truncation and never present incomplete results as complete". The App's `fetchZtoSignedPages()` sums
 * only the pages, so the missing rows read as a complete signed round.
 * Upstream trigger (ZTO serving a short page) is synthetic here.
 */
import { createRequire } from 'node:module';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const fn = require('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
const KEY = 'shop-a-proxy-key-0123456789abcdef';
const PAGE_SIZE = 100;
const TOTAL = 200;
const codes = Array.from({ length: TOTAL }, (_, i) => '7713050' + String(i).padStart(7, '0'));
const SHORT = 60; // page 1 serves 60 of the 100 rows its total promises

const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
    vi.stubEnv('ZTO_PROXY_KEY', KEY);
    vi.stubEnv('ZTO_PROXY_KEYS', '');
    vi.stubEnv('ZTO_PALM_SESSION_SECRET', 'synthetic-server-session-secret-at-least-32-characters');
    vi.stubEnv('ZTO_PALM_SIGN_KEY', 'synthetic-palm-sign-key');
    vi.stubEnv('ZTO_PALM_PASSWORD_KEY', 'zoew-test-aes-16');
    vi.stubEnv('ZTO_DETAIL_IDENTITY', '');
    vi.stubEnv('ZTO_DETAIL_BRANCH_PATHS', '');
    vi.stubEnv('FIREBASE_PROJECT_IDS', '');
    vi.stubEnv('ZTO_LIST_PAGE_SIZE', String(PAGE_SIZE));
    fn.resetCachesForTests();
    vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
        const path = new URL(String(url)).pathname;
        const body = JSON.parse(String(init.body));
        if (path === '/zto/system/v1/doLogin') return respond({ status: true, result: { token: 'zto-token-1', countryCode: 'KH', siteCode: 'KH001', siteName: 'B' } });
        if (path === '/zto/dispatch/v1/queryDispatchList') {
            const page = Number(body.pageNum);
            const slice = codes.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).slice(0, page === 1 ? SHORT : PAGE_SIZE);
            return respond({ status: true, result: { list: slice.map((billCode) => ({ billCode, billStatus: '5' })),
                pageNum: page, pageSize: PAGE_SIZE, pages: TOTAL / PAGE_SIZE, total: TOTAL } });
        }
        return respond({}, 500);
    }));
});

afterEach(() => {
    fn.resetCachesForTests();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

it('a short page inside the reported total is never answered as a complete page', async () => {
    const loginRes = await fn.handler({ httpMethod: 'POST', headers: { 'x-zoe-proxy-key': KEY }, queryStringParameters: { palm: 'login' },
        body: JSON.stringify({ username: 'u', password: 'p', deviceSn: 'zoew-owner-device' }) });
    expect(loginRes.statusCode).toBe(200);
    const session = JSON.parse(loginRes.body).sessionToken;
    const read = (page: number) => fn.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY, 'x-zoe-palm-token': session },
        queryStringParameters: { palm: '1', list: '1', signed: '1', exact: '1', from: '2026-10-21', to: '2026-10-21', page: String(page) } });
    const first = await read(1);
    const body = JSON.parse(first.body);
    const collected = new Set<string>(first.statusCode === 200 ? body.signed : []);
    let pages = first.statusCode === 200 ? body.pages : 0;
    for (let page = 2; page <= pages; page++) {
        const next = await read(page);
        if (next.statusCode !== 200) { pages = -1; break; }
        JSON.parse(next.body).signed.forEach((code: string) => collected.add(code));
    }
    const claimedComplete = first.statusCode === 200 && body.pagesUnknown !== true && pages > 0;
    const verdict = !claimedComplete ? 'failed-or-flagged' : collected.size === body.total ? 'complete' : 'complete with ' + collected.size + ' of ' + body.total + ' rows';
    expect(verdict, 'a page short of its own total must fail (like palm:list-3-truncated) or be flagged, never read as complete')
        .not.toMatch(/^complete with/);
});

it('a short signed-tab candidate page inside the reported total is never answered as a complete page', async () => {
    const loginRes = await fn.handler({ httpMethod: 'POST', headers: { 'x-zoe-proxy-key': KEY }, queryStringParameters: { palm: 'login' },
        body: JSON.stringify({ username: 'u', password: 'p', deviceSn: 'zoew-owner-device' }) });
    expect(loginRes.statusCode).toBe(200);
    const session = JSON.parse(loginRes.body).sessionToken;
    const res = await fn.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY, 'x-zoe-palm-token': session },
        queryStringParameters: { palm: '1', list: '1', candidates: '1', tabs: '5', from: '2026-10-21', to: '2026-10-21', page: '1' } });
    const body = JSON.parse(res.body);
    expect(res.statusCode, 'a tab-5 page short of its own total must fail like palm:list-5-truncated').not.toBe(200);
    expect(String(body.reason || '')).toContain('truncated');
});
