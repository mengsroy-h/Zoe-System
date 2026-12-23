/**
 * ⛔ គម្រោងដែលចងសាខាច្រើន (`FIREBASE_PROJECT_IDS=…:101|102`) ៖ បញ្ជីចុះហត្ថលេខា `signed=1&exact=1` គ្របហាងទាំងមូលលុះត្រាតែអានគ្រប់សាខា។
 *    Cookie ផុតកំណត់កណ្តាលការអាន ➜ Function យក Cookie ថ្មី ហើយត្រូវអាន **គ្រប់សាខា** ម្តងទៀត ⛔ មិនមែនតែសាខាគណនី ➜ បើមិនដូច្នេះ
 *    បញ្ជីបដិសេធជារៀងរហូត ហើយការបិទតាម ZTO ឈប់ធ្វើការ។ អក្សរស្កេនដែលមិនស្គាល់របស់សាខាទី ២ ក៏ត្រូវឡើងដល់អ្នកប្រើ។
 * ⛔ `ZTO_REQUEST_BODY_JSON` ដែលមាន array ➜ barcode ចូលក្នុងធាតុ array ផង។ កូដ ZTO ចាក់សោ ៖ តេស្តនេះហៅវា មិនកែវា។
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const fn = req('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
const fx = req('../../idtoken-fixture.js');
const KEY = 'branch-retry-proxy-0123456789', OLD = 'BOS-MAN-SESSION=old-session-value-1234', FRESH = 'BOS-MAN-SESSION=fresh-session-value-5678';
const NAMES = ['ZTO_PROXY_KEY', 'ZTO_COOKIE', 'ZTO_TOKEN', 'ZTO_AUTHORIZATION', 'ZTO_CACHE_TTL_MS', 'ZTO_UPSTREAM_RETRIES', 'ZTO_DETAIL_IDENTITY',
    'ZTO_DETAIL_BRANCH_PATHS', 'FIREBASE_PROJECT_IDS', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'ZTO_REQUEST_BODY_JSON'];
const saved: Record<string, string | undefined> = {};
const reply = (data: unknown, status = 200) => {
    const out = new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
    Object.defineProperty(out.headers, 'getSetCookie', { value: () => [] });
    return out;
};
const signedRow = (code: string, text = 'ចុះហត្ថលេខា') => ({ scanBillCode: code, scanTypeCode: '05', scanTypeDesc: text, scanTime: '2026-10-24 10:00:00' });
const listOf = (rows: unknown[]) => reply({ success: true, data: { pageNum: 1, pages: 1, total: rows.length, result: rows } });
let stored: string;
let asked: string[];

function upstream(answer: (site: string, cookie: string) => Response) {
    asked = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
        if (String(url).includes(fx.CERTS_HOST)) return reply({ [fx.TEST_KID]: fx.TEST_CERT_PEM });
        const site = JSON.parse(init.body).condition.scanSiteCode, cookie = init.headers.Cookie;
        asked.push(site + (cookie === FRESH ? ':ថ្មី' : ':ចាស់'));
        return answer(site, cookie);
    }));
}

const readSigned = async () => {
    const res = await fn.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY, 'x-zoe-id-token': fx.tokenForSite('101') },
        queryStringParameters: { list: '1', signed: '1', exact: '1', from: '2026-10-24', to: '2026-10-24', page: '1' }, blobs: 'ctx' });
    return { status: res.statusCode, body: JSON.parse(res.body) };
};

beforeEach(() => {
    NAMES.forEach((name) => { saved[name] = process.env[name]; delete process.env[name]; });
    Object.assign(process.env, { ZTO_PROXY_KEY: KEY, ZTO_CACHE_TTL_MS: '0', ZTO_UPSTREAM_RETRIES: '0', ZTO_DETAIL_IDENTITY: 'require',
        ZTO_DETAIL_BRANCH_PATHS: 'siteCode', FIREBASE_PROJECT_IDS: fx.TEST_PROJECT + ':101|102' });
    stored = OLD;
    fn.resetCachesForTests();
    fn.setBlobsModuleForTests({ connectLambda() {}, getStore: () => ({
        getWithMetadata: async (key: string) => (key === 'cookie' ? { data: stored, etag: '"' + stored.length + '"', metadata: {} } : null), set: async () => ({ modified: true, etag: '"n"' })
    }) });
});

afterEach(() => {
    fn.resetCachesForTests(); fn.setBlobsModuleForTests(null); vi.unstubAllGlobals();
    NAMES.forEach((name) => { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]; });
});

it('⛔ Cookie ផុតកំណត់កណ្តាលការអាន ➜ Cookie ថ្មី ហើយអានឡើងវិញ **ទាំង ២ សាខា** · សាខាដែលឆ្លើយរួចមិនសួរម្តងទៀត', async () => {
    const answer = (rejectSites: string[]) => (site: string, cookie: string) => {
        if (cookie === OLD && rejectSites.includes(site)) { stored = FRESH; return reply({}, 401); }
        return listOf([signedRow('ZTMB' + site + '0000')]);
    };
    upstream(answer(['101', '102']));
    const both = await readSigned();
    expect(both.status).toBe(200);
    expect(both.body.signed.sort()).toEqual(['ZTMB1010000', 'ZTMB1020000']);
    expect(both.body.signedBranches).toBe(2);
    expect(asked.sort()).toEqual(['101:ចាស់', '101:ថ្មី', '102:ចាស់', '102:ថ្មី'].sort());

    fn.resetCachesForTests();
    stored = OLD;
    upstream(answer(['101']));
    const own = await readSigned();
    expect(own.body.signed.sort()).toEqual(['ZTMB1010000', 'ZTMB1020000']);
    expect(asked.sort()).toEqual(['101:ចាស់', '101:ថ្មី', '102:ចាស់'].sort());
});

it('អក្សរស្កេនដែលមិនមែន «ចុះហត្ថលេខា» របស់សាខាទី ២ ➜ ឡើងដល់ចម្លើយរួម · មិនស្ទួន · មិនលើស ៥', async () => {
    upstream((site) => listOf(site === '101' ? [signedRow('ZTMB1010000'), signedRow('ZTMB1010001', 'អក្សរ ក')]
        : ['អក្សរ ក', 'អក្សរ ខ', 'អក្សរ គ', 'អក្សរ ឃ', 'អក្សរ ង', 'អក្សរ ច'].map((text, i) => signedRow('ZTMB102000' + i, text))));
    const { body } = await readSigned();
    expect(body.signed).toEqual(['ZTMB1010000']);
    expect(body.signedMismatch).toBe(7);
    expect(body.signedMismatchTexts).toEqual(['អក្សរ ក', 'អក្សរ ខ', 'អក្សរ គ', 'អក្សរ ឃ', 'អក្សរ ង']);
});

it('ZTO_REQUEST_BODY_JSON មាន array ➜ barcode ចូលគ្រប់កន្លែង រួមទាំងក្នុង array', async () => {
    process.env.ZTO_REQUEST_BODY_JSON = JSON.stringify({ billCodes: ['{barcode}', { code: 'x-{barcode}' }], flag: 1 });
    delete process.env.ZTO_DETAIL_IDENTITY; delete process.env.ZTO_DETAIL_BRANCH_PATHS; delete process.env.FIREBASE_PROJECT_IDS;
    const sent: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => { sent.push(JSON.parse(init.body)); return reply({ code: '0', data: { billCode: 'ZTMB0000001', consigneePhone: '012345678', agentAmount: 5 } }); }));
    await fn.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY }, queryStringParameters: { barcode: 'ZTMB0000001' }, blobs: 'ctx' });
    expect(sent).toEqual([{ billCodes: ['ZTMB0000001', { code: 'x-ZTMB0000001' }], flag: 1 }]);
});
