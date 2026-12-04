/**
 * ⛔ តំបន់ ZTO ចាក់សោ ៖ «Share only pending reads … keep each waiter's deadline» ។ វិញ្ញាបនបត្រ Firebase (ផ្ទៀង ID token) ចែកការទាញតែមួយ
 *    (`firebaseCerts()`) ៖ សំណើដែលចូលរួមការទាញរបស់សំណើមុន ធ្លាប់រង់ចាំដល់ពិដានរបស់ **សំណើមុន** (រហូត 3000ms) ទោះពិដានខ្លួនឯងខ្លីជាង
 *    (1500ms ពេលថវិកាសល់តិច — Palm អាន session មុនផ្ទៀងអត្តសញ្ញាណ) ➜ ពេលវេលាដែលនៅសល់សម្រាប់ ZTO ខ្លីទៅៗ។
 *    Function ពិត (`handler` · `?list=1`) + token ចុះហត្ថលេខាពិត · Google certs ក្លែង (ព្យួរ ឬយឺត)។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const fn = req('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
const fx = req('../../idtoken-fixture.js');
const KEY = 'certs-waiter-proxy-key';
const DAY = new Date(Date.UTC(2026, 9, 20)).toISOString().slice(0, 10);
const savedEnv = { ...process.env };
let certCalls = 0;
let certsReply: (() => Promise<Response>) | null = null;

function request(budgetMs?: number) {
    if (budgetMs) process.env.ZTO_REQUEST_BUDGET_MS = String(budgetMs);
    else delete process.env.ZTO_REQUEST_BUDGET_MS;
    let settled = false;
    const run = fn.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY, 'x-zoe-id-token': fx.tokenForSite('777001') },
        queryStringParameters: { list: '1', from: DAY, to: DAY } }).then((r: any) => { settled = true; return r; });
    return { run, settled: () => settled };
}

beforeEach(() => {
    process.env.ZTO_PROXY_KEY = KEY;
    process.env.ZTO_AUTHORIZATION = 'Bearer t';
    process.env.FIREBASE_PROJECT_IDS = fx.TEST_PROJECT;
    fn.resetCachesForTests();
    certCalls = 0;
    certsReply = null;
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 9, 20, 3, 0, 0));
    vi.stubGlobal('fetch', vi.fn(async (u: any) => {
        if (String(u).includes(fx.CERTS_HOST)) {
            certCalls++;
            return certsReply ? certsReply() : new Promise(() => {});
        }
        return new Response(JSON.stringify({ success: true, data: { pageNum: 1, result: [] } }), { status: 200 });
    }));
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    fn.resetCachesForTests();
    for (const k of Object.keys(process.env)) if (!(k in savedEnv)) delete process.env[k];
    Object.assign(process.env, savedEnv);
});

describe('វិញ្ញាបនបត្រ Firebase ៖ អ្នករង់ចាំម្នាក់ៗរក្សាពិដានខ្លួនឯង', () => {
    it('សំណើទី ២ (ពិដាន 1500ms · ថវិកា 6000ms) ចូលរួមការទាញព្យួររបស់សំណើទី ១ (ពិដាន 3000ms) ➜ ចប់តាមពិដានខ្លួនឯង · ទាញតែម្តង', async () => {
        const a = request();
        await vi.advanceTimersByTimeAsync(100);
        expect(certCalls).toBe(1);
        const b = request(6000);
        await vi.advanceTimersByTimeAsync(1550);
        expect(b.settled()).toBe(true);
        expect(a.settled()).toBe(false);
        expect(certCalls).toBe(1);
        await vi.advanceTimersByTimeAsync(3000);
        expect(a.settled()).toBe(true);
        const bodyB = JSON.parse((await b.run).body);
        expect(String(bodyB.reason || bodyB.code || '')).toMatch(/idtoken:certs|IDENTITY|NOT_CONFIGURED/);
    });

    it('certs មកដល់ក្រោយពិដានអ្នករង់ចាំខ្លី តែមុនពិដានរួម ➜ cache ពេញ · សំណើក្រោយមិនទាញម្តងទៀត', async () => {
        certsReply = () => new Promise((resolve) => setTimeout(() => resolve(new Response(JSON.stringify({ [fx.TEST_KID]: fx.TEST_CERT_PEM }), { status: 200 })), 2000));
        const b = request(6000);
        await vi.advanceTimersByTimeAsync(1550);
        expect(b.settled()).toBe(true);
        await vi.advanceTimersByTimeAsync(800);
        const c = request();
        await vi.advanceTimersByTimeAsync(50);
        expect(certCalls).toBe(1);
        await vi.advanceTimersByTimeAsync(9000);
        const bodyC = JSON.parse((await c.run).body);
        expect(String(bodyC.reason || '')).not.toBe('idtoken:certs');
    });
});
