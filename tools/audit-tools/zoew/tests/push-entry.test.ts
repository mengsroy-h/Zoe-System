// @vitest-environment node
// ច្រក Netlify ពិត `functions/push.mjs` · `functions/push-cron.mjs` ៖ តេស្ត `push-server.test.ts` វាស់ `lib/push-core.mjs`
// តែប៉ុណ្ណោះ ➜ បើច្រកមិនហៅវា ការជូនដំណឹងឈប់ទាំងអស់ដោយតេស្តនៅបៃតង។
import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import push from '../../../../ZoeW/netlify/functions/push.mjs';
import pushCron, { config as cronConfig } from '../../../../ZoeW/netlify/functions/push-cron.mjs';
import { PUSH_STORE_NAME, resetPushStateForTests } from '../../../../ZoeW/netlify/lib/push-core.mjs';

vi.mock('@netlify/blobs', () => ({ getStore: vi.fn() }));

const ecdh = crypto.createECDH('prime256v1');
const url = (op: string) => 'https://zoew.netlify.app/.netlify/functions/push?op=' + op;
let reads: string[];

beforeEach(() => {
    resetPushStateForTests();
    reads = [];
    ecdh.generateKeys();
    vi.stubEnv('VAPID_PUBLIC_KEY', ecdh.getPublicKey().toString('base64url'));
    vi.stubEnv('VAPID_PRIVATE_KEY', Buffer.concat([Buffer.alloc(32), ecdh.getPrivateKey()]).subarray(-32).toString('base64url'));
    vi.stubEnv('VAPID_SUBJECT', 'https://zoew.netlify.app');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(null)));
    vi.mocked(getStore).mockReset();
    vi.mocked(getStore).mockReturnValue({
        getWithMetadata: async (key: string) => { reads.push(key); return null; },
        setJSON: async () => ({ modified: true, etag: '"1"' }),
        delete: async () => {},
        list: async () => ({ blobs: [], directories: [] })
    } as any);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('push ៖ សំណើពិត ➜ ឆ្លើយពី service ដែលប្រើឃ្លាំង strong', async () => {
    const res = await push(new Request(url('config')));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ web: true, vapidPublicKey: process.env.VAPID_PUBLIC_KEY });
    expect(getStore).toHaveBeenCalledWith({ name: PUSH_STORE_NAME, consistency: 'strong' });
});

it('push ៖ គ្មានឃ្លាំង ➜ 503 · កំហុសមិនបានព្យាករ ➜ 500 (មិនបោះកំហុសទៅ Netlify)', async () => {
    const broken = await push({ method: 'GET', url: 'not a url' });
    expect([broken.status, await broken.json()]).toEqual([500, { ok: false, reason: 'error' }]);
    vi.mocked(getStore).mockImplementation(() => { throw new Error('blobs down'); });
    const down = await push(new Request(url('config')));
    expect([down.status, await down.json()]).toEqual([503, { ok: false, reason: 'store:unavailable' }]);
});

it('push-cron ៖ រត់រាល់ ៥ នាទី ➜ អានដំណឹង និងកត់លទ្ធផលទាំងបីប្រភេទ', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((line) => { lines.push(String(line)); });
    await pushCron();
    expect(cronConfig.schedule).toBe('*/5 * * * *');
    expect(lines).toHaveLength(1);
    const out = JSON.parse(lines[0]);
    expect(Object.keys(out).sort()).toEqual(['expiry', 'notices', 'shopExpiry']);
    expect(out.notices.reason).toBe('baseline');
    expect(reads).toContain('state/notices');
});
