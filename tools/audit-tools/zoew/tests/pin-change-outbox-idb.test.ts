// @vitest-environment node
/**
 * ⛔ ការប្តូរ PIN (សំណើម្ចាស់) ៖ ការងារ Sign ក្នុង IndexedDB អ៊ិនគ្រីបក្រោមកូនសោ PIN ➜ ប្តូរ PIN ត្រូវអ៊ិនគ្រីបឡើងវិញគ្រប់ជួរ
 *    ដែលកូនសោចាស់អានបាន (គ្រប់ហាង · គ្រប់គណនី) ក្នុងប្រតិបត្តិការតែមួយ ៖ ជួរមួយប្រែពេលរៀបចំ ➜ គ្មានជួរណាប្រែ · ជួរដែលកូនសោចាស់
 *    អានមិនបាន នៅដដែលទាំងបៃ · ជួរមាន lease រស់ (ឧបករណ៍ / tab កំពុងផ្ញើ) ➜ «busy» គ្មានអ្វីប្រែ · ត្រឡប់ក្រោយ (revert) អានបានដោយ
 *    កូនសោចាស់វិញ ហើយ revision កើនឡើងជានិច្ច។ វាស់លើ IndexedDB ពិតក្នុង Chromium។
 */
import { beforeAll, afterAll, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright-core';
import { build } from 'esbuild';
import path from 'node:path';

let browser: Browser;
let bundle = '';
beforeAll(async () => {
    const built = await build({ entryPoints: [path.resolve('src/services/palm-sign-outbox-store.ts')], bundle: true, write: false, format: 'iife', globalName: 'outbox' });
    bundle = built.outputFiles[0].text;
    browser = await chromium.launch({ executablePath: process.env.ZOEW_TEST_BROWSER || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
}, 30000);
afterAll(async () => { await browser?.close(); });

async function load(page: Page) {
    await page.route('http://127.0.0.1:38133/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>PIN change</title>' }));
    await page.goto('http://127.0.0.1:38133/');
    await page.addScriptTag({ content: bundle });
}

it('IndexedDB ពិត ៖ ប្តូរ PIN អ៊ិនគ្រីបការងារ Sign ឡើងវិញគ្រប់ហាង · lease រស់ ➜ busy · CAS ប្រែ ➜ គ្មានអ្វីប្រែ · revert', async () => {
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    try {
        await load(page);
        const out = await page.evaluate(async () => {
            const api = (window as any).outbox;
            const gen = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
            const oldKey = await gen(); const newKey = await gen(); const otherKey = await gen();
            const hex = 'a'.repeat(64);
            const job = (n: number) => ({ code: '77130500000' + n, itemId: 'item-' + n, requestId: crypto.randomUUID(), signMan: 'សុខា', photo: 'photo-' + n,
                reservationProtocol: 'original-reservation-v1', originalFingerprint: hex, originalSHA256: hex, dispatchProof: 'proof', signature: '', parcelIdentity: '', message: '', phase: 'queued', attempts: 0 });
            const add = async (owner: string, key: CryptoKey, n: number) => api.addSignJob(await api.sealSignJob(owner, key, job(n)), () => true);
            await add('["shop-a","u1"]', oldKey, 1); await add('["shop-a","u1"]', oldKey, 2);
            await add('["shop-b","u2"]', oldKey, 3); await add('["shop-a","u1"]', otherKey, 4);
            const all = async () => [...await api.listSignJobs('["shop-a","u1"]'), ...await api.listSignJobs('["shop-b","u2"]')];
            const opens = async (key: CryptoKey) => {
                const result: Record<string, boolean> = {};
                for (const row of await all()) { try { const j = await api.openSignJob(row, key); result[j.code] = true; } catch { } }
                return Object.keys(result).sort();
            };
            const bytes = (row: any) => Array.from(new Uint8Array(row.cipher)).join(',');
            const before = await all();
            const leased = before.find((r: any) => r.owner === '["shop-b","u2"]');
            await api.replaceSignJob(leased, { ...leased, leaseUntil: Date.now() + 60000 }, () => true);
            const busy = await api.prepareSignJobReseal(oldKey, newKey, Date.now());
            const afterBusy = await opens(oldKey);
            const live = (await all()).find((r: any) => r.id === leased.id);
            await api.replaceSignJob(live, { ...live, leaseUntil: 0 }, () => true);
            const farLease = (await all()).find((r: any) => r.id === leased.id);
            await api.replaceSignJob(farLease, { ...farLease, leaseUntil: Date.now() + 10 * 86400000 }, () => true);
            const stalePairs = await api.prepareSignJobReseal(oldKey, newKey, Date.now());
            const settled = (await all()).find((r: any) => r.id === leased.id);
            await api.replaceSignJob(settled, { ...settled, leaseUntil: 0 }, () => true);
            const pairs = await api.prepareSignJobReseal(oldKey, newKey, Date.now());
            const unreadableRow = (await all()).find((r: any) => !pairs.some((p: any) => p.before.id === r.id));
            const unreadableBytes = bytes(unreadableRow);
            const target = pairs[1].before;
            await api.replaceSignJob(target, { ...target, due: Date.now() + 1000 }, () => true);
            const casLost = await api.commitSignJobReseal(pairs, true);
            const afterCas = { old: await opens(oldKey), fresh: await opens(newKey) };
            const pairs2 = await api.prepareSignJobReseal(oldKey, newKey, Date.now());
            const committed = await api.commitSignJobReseal(pairs2, true);
            const afterCommit = { old: await opens(oldKey), fresh: await opens(newKey), other: await opens(otherKey) };
            const revisions = (await all()).filter((r: any) => pairs2.some((p: any) => p.before.id === r.id)).map((r: any) => r.revision - pairs2.find((p: any) => p.before.id === r.id).before.revision);
            const unreadableAfter = bytes((await all()).find((r: any) => r.id === unreadableRow.id));
            const again = await api.prepareSignJobReseal(oldKey, newKey, Date.now());
            const reverted = await api.commitSignJobReseal(pairs2, false);
            const afterRevert = { old: await opens(oldKey), fresh: await opens(newKey) };
            const revertRevisions = (await all()).filter((r: any) => pairs2.some((p: any) => p.before.id === r.id)).map((r: any) => r.revision - pairs2.find((p: any) => p.before.id === r.id).after.revision);
            const plaintext = JSON.stringify((await all()).map((r: any) => Array.from(new Uint8Array(r.cipher)))).includes('photo-');
            return { busy, afterBusy, stale: Array.isArray(stalePairs) ? stalePairs.length : stalePairs, pairs: pairs.length, casLost, afterCas, committed, afterCommit,
                revisions, unreadableKept: unreadableAfter === unreadableBytes, again: again.length, reverted, afterRevert, revertRevisions, plaintext };
        });
        expect(out.busy).toBe('busy');
        expect(out.afterBusy).toEqual(['771305000001', '771305000002', '771305000003']);
        expect(out.stale).toBe(3);
        expect(out.pairs).toBe(3);
        expect(out.casLost).toBe(false);
        expect(out.afterCas).toEqual({ old: ['771305000001', '771305000002', '771305000003'], fresh: [] });
        expect(out.committed).toBe(true);
        expect(out.afterCommit).toEqual({ old: [], fresh: ['771305000001', '771305000002', '771305000003'], other: ['771305000004'] });
        expect(out.revisions).toEqual([1, 1, 1]);
        expect(out.unreadableKept).toBe(true);
        expect(out.again).toBe(0);
        expect(out.reverted).toBe(true);
        expect(out.afterRevert).toEqual({ old: ['771305000001', '771305000002', '771305000003'], fresh: [] });
        expect(out.revertRevisions).toEqual([1, 1, 1]);
        expect(out.plaintext).toBe(false);
    } finally { await ctx.close(); }
}, 60000);
