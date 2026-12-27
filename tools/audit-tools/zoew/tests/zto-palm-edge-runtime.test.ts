// @vitest-environment node
/**
 * Runtime ពិតរបស់ Singapore ៖ Supabase Edge រត់លើ Deno 2.1.4 មិនមែន Node។ bundle ដែលជាប់គ្រប់តេស្តក្នុង Node អាចខូចនៅទីនោះ
 * (`createCipheriv('aes-128-ecb', key, null)` ➜ Deno throw ➜ Login ដោយវាយពាក្យសម្ងាត់ 502 មុនហៅ ZTO · លេខទូរស័ព្ទ AES ➜ ទទេ)។
 * តេស្តនេះរត់ bundle ក្នុង repo ដោយ driver តែមួយ លើ Node និង Deno ដែល Supabase ប្រើ ➜ ចម្លើយ និងសំណើទៅ ZTO ត្រូវស្មើគ្នាទាំងស្រុង
 * លើគ្រប់ផ្លូវ Palm ៖ Login · refresh · ស្ថានភាព · 🩺 · ស្កេន · បញ្ជី · Sign។ Deno គ្មានសិទ្ធិបណ្តាញ ➜ មិនអាចដល់ ZTO ពិត។
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const ROOT = path.resolve(__dirname, '../../../..');
const BUNDLE = pathToFileURL(path.join(ROOT, 'supabase/functions/zto-order-detail/zto-palm-edge.js')).href;
const DRIVER = path.join(ROOT, 'tools/audit-tools/zoew/scripts/zto-edge-runtime-driver.mjs');
const DENO = process.env.ZOE_EDGE_DENO_BIN || path.join(ROOT, 'supabase/node_modules/@deno/linux-x64-glibc/deno');
const DENO_ARGS = ['run', '--no-config', '--no-lock', '--no-npm', '--no-remote', '--no-prompt', '--allow-env', '--allow-read', '--allow-sys'];
// Oracle ៖ `printf %s <អត្ថបទ> | openssl enc -aes-128-ecb -K <hex នៃ zoew-test-aes-16> -nosalt -base64`។
const PHONE = 'BmhbP/Cn4387fL0qAljyew==';
const PHONE_16 = 'jfiT6wsMpEdywsP/pRX2Isq/narXlQ/WaVkstzetnXo=';
const PASSWORDS = ['LvF1N1qUsDnXs5MpUIAjbg==', 'AHmfq4W/i9bDokylQMhVt8q/narXlQ/WaVkstzetnXo=', 'N47Z+wtdMs96ixv5fziXOAtiaL2r3pvLq/S7j1VJa18=',
    'FmQmKZvdLRkGrjcigzm1uMc42L1UnJ9P7ngUV5kH/f3Kv52q15UP1mlZLLc3rZ16', 'd93TxIE2o9hXxie+18c00Q=='];
const LOGIN = '/zto/system/v1/doLogin';
let node: any, deno: any;

async function drive(command: string, args: string[]) {
    const { stdout } = await run(command, [...args, DRIVER, BUNDLE, PHONE, PHONE_16], { timeout: 45000, maxBuffer: 4 * 1024 * 1024, env: { PATH: process.env.PATH, HOME: process.env.HOME, NO_COLOR: '1', DENO_NO_UPDATE_CHECK: '1' } });
    return JSON.parse(stdout.trim().split('\n').at(-1)!);
}

beforeAll(async () => {
    if (!existsSync(DENO)) throw new Error('គ្មាន Deno របស់ Supabase ៖ ' + DENO + ' ➜ npm ci --prefix supabase (linux x64) ឬកំណត់ ZOE_EDGE_DENO_BIN');
    [node, deno] = await Promise.all([drive(process.execPath, []), drive(DENO, DENO_ARGS)]);
}, 60000);

describe('bundle Singapore លើ Deno របស់ Supabase', () => {
    it('Deno ដែលតេស្តប្រើ ស្មើកំណែ pin ក្នុង supabase/package.json', async () => {
        const pinned = JSON.parse(readFileSync(path.join(ROOT, 'supabase/package.json'), 'utf8')).optionalDependencies['@deno/linux-x64-glibc'];
        expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
        expect((await run(DENO, ['--version'])).stdout).toContain('deno ' + pinned + ' ');
    });

    it.each(['8', '16', '20', '32', 'khmer'])('Login ដោយវាយពាក្យសម្ងាត់ (%s) ➜ 200 · session ហាង · ZTO ត្រូវបានហៅម្តង', (name) => {
        expect(deno['login:' + name]).toEqual({ status: 200, body: { success: true, shared: true, account: { siteCode: 'KH001', siteName: 'Test branch' } }, zto: [LOGIN] });
    });

    it('ពាក្យសម្ងាត់ទៅ ZTO ស្មើ AES/ECB/PKCS5 របស់ OpenSSL រួមទាំងប្រវែងពហុគុណ ១៦', () => {
        expect(deno.passwords).toEqual(PASSWORDS);
        expect(node.passwords).toEqual(PASSWORDS);
    });

    it('លេខទូរស័ព្ទ AES ស្រាយបានក្នុងស្កេន · បញ្ជី · ការទទួល', () => {
        expect(deno['lookup:plain'].body.phone).toBe('012345678');
        expect(deno['lookup:sealed'].body.phone).toBe('012345678');
        expect(deno['lookup:sealed16'].body.phone).toBe('+855 12 345 6789');
        expect(deno['lookup:broken'].body).toMatchObject({ found: true, phone: '', cod: 6.55 });
        expect(deno.track.body.phone).toBe('012345678');
        expect(deno.list.body.signedRows[0].phone).toBe('012345678');
        expect(deno.candidates.body.candidates[0].phone).toBe('012345678');
    });

    it.each([['html', 502, 'ZTO_INVALID_RESPONSE', 'palm:login-json'], ['redirect', 502, 'ZTO_INVALID_RESPONSE', 'palm:login-http'],
        ['no-token', 502, 'ZTO_INVALID_RESPONSE', 'palm:login-token'], ['refused', 401, 'ZTO_PALM_LOGIN_REJECTED', 'palm:password_error'],
        ['captcha', 401, 'ZTO_PALM_VERIFICATION_REQUIRED', undefined], ['down', 502, 'ZTO_UNAVAILABLE', undefined]])('Login ពេល ZTO ឆ្លើយ %s ➜ %i %s (%s)', (name, status, code, reason) => {
        expect(deno['login-answer:' + name]).toEqual({ status, body: reason ? { code, reason } : { code }, zto: [LOGIN] });
    });

    it('គ្រប់ផ្លូវ Palm លើ Deno ស្មើ Node (ចម្លើយ · សំណើទៅ ZTO · key ក្នុងឃ្លាំង)', () => {
        expect(Object.keys(deno).length).toBeGreaterThanOrEqual(28);
        expect(deno.signed).toBe(true);
        expect(deno.stored).toEqual(['palm-session/default/KH001', 'palm-sign-v1/<sha256>', 'palm-sites/default']);
        expect(deno).toEqual(node);
    });
});

describe('កំហុសខាង Server របស់យើង មិនត្រូវរាយការណ៍ថាជាចម្លើយរបស់ ZTO', () => {
    afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

    it('ការបំប្លែងពាក្យសម្ងាត់ throw ➜ 502 មាន palm:server-error · មិនហៅ ZTO · គ្មានពាក្យសម្ងាត់ ឬសារ runtime ក្នុងចម្លើយ', async () => {
        const core = require('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
        const key = 'edge-runtime-proxy-key-0123456789';
        for (const [name, value] of Object.entries({ ZTO_PROXY_KEY: key, ZTO_PROXY_KEYS: '', ZTO_PALM_SESSION_SECRET: 's'.repeat(40), ZTO_PALM_SIGN_KEY: 'sign',
            ZTO_PALM_PASSWORD_KEY: 'zoew-test-aes-16', ZTO_DETAIL_IDENTITY: 'off' })) vi.stubEnv(name, value);
        vi.stubGlobal('fetch', vi.fn());
        const crypto = require('node:crypto');
        const real = crypto.createCipheriv;
        vi.spyOn(crypto, 'createCipheriv').mockImplementation((...args: any[]) => {
            if (args[0] === 'aes-128-ecb') throw new TypeError('expected typed ArrayBufferView');
            return real(...args);
        });
        const answer = await core.handler({ httpMethod: 'POST', headers: { 'x-zoe-proxy-key': key }, queryStringParameters: { palm: 'login' },
            body: JSON.stringify({ username: 'edge-operator', password: 'abc12345', deviceSn: 'zoew-edge-runtime' }) });
        expect(answer.statusCode).toBe(502);
        expect(JSON.parse(answer.body)).toEqual({ code: 'ZTO_INVALID_RESPONSE', reason: 'palm:server-error' });
        expect(fetch).not.toHaveBeenCalled();
    });
});
