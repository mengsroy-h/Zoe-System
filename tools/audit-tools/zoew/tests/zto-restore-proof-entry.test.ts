// @vitest-environment node
/**
 * ច្រក Netlify `zto-restore-proof.mjs` ៖ lookup ត្រូវបញ្ជូនអត្តសញ្ញាណដែលបានផ្ទៀងរួច (identity) ទៅ createTrustedRestoreHandler។
 * បើបាត់ identity រាល់ការស្តារត្រូវបដិសេធ (A ថ្មី ៖ wrapper ឃ្លាំងរួមធ្លាប់ទម្លាក់ arg ទីពីរ)។
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const ENTRY = require.resolve('../../../../ZoeW/netlify/functions/zto-restore-proof.mjs');
const hooks = vi.hoisted(() => ({ captured: null as any, requests: [] as any[], seen: [] as any[], seenBlobs: null as any }));

vi.mock('../../../../ZoeW/netlify/functions/_shared/zto-restore-proof.cjs', () => ({ default: {
    createRestoreProofHandler: (opts: any) => { hooks.captured = opts; return async (request: any) => { hooks.requests.push(request); return { statusCode: 204 }; }; }
} }));
vi.mock('../../../../ZoeW/netlify/functions/_shared/zto-restore-firebase.cjs', () => ({ default: { createFirebaseBackend: () => ({}) } }));
vi.mock('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs', () => ({ default: {
    verifyRestoreFirebaseActor: () => null,
    createTrustedRestoreHandler: (blobs: any) => { hooks.seenBlobs = blobs; return async (...args: any[]) => { hooks.seen.push(args); return { statusCode: 200, body: '{}' }; }; }
} }));
vi.mock('@netlify/blobs', () => ({ getStore: () => ({ get: async () => 'netlify-blob' }) }));

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('zto-restore-proof.mjs', () => {
    it('សំណើពិតដែល Netlify ប្រគល់ ទៅដល់ handler ស្តារ ហើយចម្លើយត្រឡប់ទៅអ្នកហៅ', async () => {
        const entry = await import(pathToFileURL(ENTRY).href);
        const request = new Request('https://zoew.netlify.app/.netlify/functions/zto-restore-proof', { method: 'POST' });
        expect(await entry.default(request)).toEqual({ statusCode: 204 });
        expect(hooks.requests).toEqual([request]);
    });
    it('lookup បញ្ជូន event និង identity ទាំងពីរទៅ handler ស្តារ ហើយប្រើឃ្លាំងរួមពេលមាន secret', async () => {
        await import(pathToFileURL(ENTRY).href);
        const { captured, seen } = hooks;
        expect(typeof captured?.lookup).toBe('function');
        const event = { httpMethod: 'POST' };
        const identity = { uid: 'u1', scope: 'fb:p', branch: 'KH001', expiresAt: Date.now() + 60000 };
        vi.stubEnv('ZTO_PALM_STORE_SECRET', '');
        await captured.lookup(event, identity);
        expect(seen).toEqual([[event, identity]]);
        expect(await hooks.seenBlobs.getStore('zto-auth').get('palm-session/x/KH001')).toBe('netlify-blob');
        vi.stubEnv('ZTO_PALM_STORE_SECRET', 's'.repeat(40));
        vi.stubEnv('ZTO_PALM_STORE_URL', 'https://palmstore.supabase.co');
        vi.stubEnv('ZTO_PALM_STORE_KEY', 'sb_publishable_' + 'k'.repeat(24));
        await captured.lookup(event, identity);
        expect(seen[1]).toEqual([event, identity]);
        await expect(hooks.seenBlobs.getStore('zto-auth').get('palm-session/x/KH001')).rejects.toBeTruthy();
    });
});
