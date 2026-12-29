// @vitest-environment node
/**
 * ⛔ source map ទៅ Sentry (`ZoeW/scripts/sentry-source-maps.ts`) វាស់ដោយ `vite build` ពិតទល់ server Sentry ក្លែងលើ 127.0.0.1 ៖
 *   ១. គ្មាន token ➜ គ្មានសំណើ · គ្មាន `.map`។
 *   ២. Sentry ទទួល ➜ bundle ដែលផ្ញើមាន `.js` + `.map` ដែលមាន debug ID ដូចក្នុង `dist` ➜ stack បកជាកូដពិតបាន។
 *   ៣. Sentry បដិសេធ (token ខុស/ផុតកំណត់) ➜ build នៅជោគជ័យ (deploy មិនជាប់ដោយសារ Sentry)។
 *   ករណីទាំងអស់ ៖ `dist` គ្មាន `.map` · គ្មាន `sourceMappingURL` · គ្មាន token · `sw.js` មិនស្នើ `.map`។
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { gunzipSync, inflateRawSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { removeSourceMaps, sentrySourceMapPlugins, sentryUploadForBuild } from '../../../../ZoeW/scripts/sentry-source-maps';

const APP = path.resolve(__dirname, '../../../../ZoeW');
const VITE = path.join(APP, 'node_modules/vite/bin/vite.js');
const TOKEN = 'fake-sentry-token-for-this-test-only';
const dirs: string[] = [];
const temp = () => { const dir = mkdtempSync(path.join(tmpdir(), 'zoew-sentry-')); dirs.push(dir); return dir; };
afterAll(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

type Call = { method: string; url: string; auth: string; body: Buffer };

async function fakeSentry(accept: boolean) {
    const calls: Call[] = [];
    const server = http.createServer((request, response) => {
        const parts: Buffer[] = [];
        request.on('data', (part) => parts.push(part));
        request.on('end', () => {
            const body = Buffer.concat(parts), url = request.url || '';
            calls.push({ method: request.method || '', url, auth: String(request.headers.authorization || ''), body });
            const send = (status: number, value: unknown) => {
                response.writeHead(status, { 'content-type': 'application/json' });
                response.end(JSON.stringify(value));
            };
            if (!accept) return send(401, { detail: 'Invalid token' });
            if (/chunk-upload/.test(url) && request.method === 'GET') {
                return send(200, {
                    url: base() + '/api/0/organizations/zoew/chunk-upload/', chunkSize: 32 << 20, chunksPerRequest: 64, maxFileSize: 2 ** 31,
                    maxRequestSize: 64 << 20, concurrency: 4, hashAlgorithm: 'sha1', compression: ['gzip'],
                    accept: ['release_files', 'sources', 'artifact_bundles', 'artifact_bundles_v2']
                });
            }
            if (/assemble/.test(url)) {
                const stored = calls.some((one) => /chunk-upload/.test(one.url) && one.method === 'POST');
                return send(200, stored ? { state: 'ok', missingChunks: [] } : { state: 'not_found', missingChunks: JSON.parse(body.toString()).chunks });
            }
            return send(200, {});
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = () => 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    return { calls, base, close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }) };
}

function build(out: string, extra: Record<string, string>) {
    const env: NodeJS.ProcessEnv = { ...process.env, ...extra, SENTRY_CLI_NO_TELEMETRY: '1' };
    for (const name of ['VITE_EXPOSE_GLOBALS', 'NETLIFY', 'VITEST', 'NODE_ENV', 'HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy',
        ...(extra.SENTRY_AUTH_TOKEN ? [] : ['SENTRY_AUTH_TOKEN'])]) delete env[name];
    return new Promise<{ status: number | null; log: string }>((resolve) => {
        const child = spawn(process.execPath, [VITE, 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'], { cwd: APP, env });
        let log = '';
        child.stdout.on('data', (part) => { log += part; });
        child.stderr.on('data', (part) => { log += part; });
        child.on('close', (status) => resolve({ status, log }));
    });
}

const shipped = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));
const debugIdOf = (code: string) => /sentry-dbid-([0-9a-f-]{36})/.exec(code)?.[1] || '';

function expectCleanDist(dir: string) {
    const files = shipped(dir), texts = files.filter((file) => /\.(js|css|html|json)$/.test(file)).map((file) => readFileSync(file, 'utf8'));
    expect(files.length).toBeGreaterThan(15);
    expect(files.filter((file) => file.endsWith('.map'))).toEqual([]);
    expect(texts.filter((text) => /[#@]\s*sourceMappingURL=/.test(text)).length).toBe(0);
    expect(texts.filter((text) => text.includes(TOKEN)).length).toBe(0);
    const shell = readFileSync(path.join(dir, 'sw.js'), 'utf8');
    expect(shell).not.toContain('.map"');
    for (const [, url] of shell.matchAll(/"\.\/(assets\/[^"]+)"/g)) expect(existsSync(path.join(dir, url!)), url).toBe(true);
}

function zipEntries(zip: Buffer) {
    const entries = new Map<string, Buffer>();
    let at = zip.lastIndexOf(Buffer.from('504b0506', 'hex'));
    const count = zip.readUInt16LE(at + 10);
    at = zip.readUInt32LE(at + 16);
    for (let i = 0; i < count; i++) {
        const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20), name = zip.readUInt16LE(at + 28);
        const local = zip.readUInt32LE(at + 42), start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
        const data = zip.subarray(start, start + size);
        entries.set(zip.toString('utf8', at + 46, at + 46 + name), method ? inflateRawSync(data) : data);
        at += 46 + name + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    }
    return entries;
}

function uploadedChunks(calls: Call[]) {
    const chunks = new Map<string, Buffer>();
    for (const { url, method, body } of calls) {
        if (!/chunk-upload/.test(url) || method !== 'POST') continue;
        const text = body.toString('latin1'), boundary = text.slice(0, text.indexOf('\r\n'));
        for (const part of text.split(boundary).slice(1, -1)) {
            const split = part.indexOf('\r\n\r\n'), raw = Buffer.from(part.slice(split + 4, -2), 'latin1');
            chunks.set(/filename="([0-9a-f]{40})"/.exec(part)?.[1] || '', raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw);
        }
    }
    return chunks;
}

describe('source map ទៅ Sentry', () => {
    it('ការកំណត់ ៖ តម្រូវតែ `SENTRY_AUTH_TOKEN` · build វាស់មិនផ្ញើ', () => {
        expect(sentryUploadForBuild({}, '1.2.3')).toBeNull();
        expect(sentryUploadForBuild({ SENTRY_AUTH_TOKEN: '  ' }, '1.2.3')).toBeNull();
        expect(sentryUploadForBuild({ SENTRY_AUTH_TOKEN: 'x', VITE_EXPOSE_GLOBALS: '1' }, '1.2.3')).toBeNull();
        expect(sentryUploadForBuild({ SENTRY_AUTH_TOKEN: ' x\n' }, '1.2.3')).toEqual({ authToken: 'x', org: 'zoew', project: 'javascript-react', release: 'zoew@1.2.3' });
        expect(sentryUploadForBuild({ SENTRY_AUTH_TOKEN: 'x', SENTRY_ORG: 'o', SENTRY_PROJECT: 'p' }, '1.2.3')).toMatchObject({ org: 'o', project: 'p' });
        expect(sentrySourceMapPlugins(null)).toEqual([]);
    });

    it('ការបោសចុងក្រោយលុប `.map` គ្រប់ថត ហើយទុកឯកសារផ្សេង', () => {
        const dir = temp();
        mkdirSync(path.join(dir, 'assets/deep'), { recursive: true });
        for (const name of ['a.js', 'a.js.map', 'assets/b.css.map', 'assets/deep/c.js.map', 'assets/map.js']) writeFileSync(path.join(dir, name), '{}');
        expect(removeSourceMaps(dir)).toHaveLength(3);
        expect(shipped(dir).map((file) => path.relative(dir, file).replace(/\\/g, '/')).sort()).toEqual(['a.js', 'assets/map.js']);
        expect(removeSourceMaps(path.join(dir, 'missing'))).toEqual([]);
    });

    it('គ្មាន token ➜ build ដូចធម្មតា ហើយមិនហៅ Sentry', async () => {
        const sentry = await fakeSentry(true), out = temp();
        const { status, log } = await build(out, { SENTRY_URL: sentry.base() });
        await sentry.close();
        expect(status, log).toBe(0);
        expect(sentry.calls).toEqual([]);
        expectCleanDist(out);
        expect(shipped(out).filter((file) => file.endsWith('.js')).some((file) => debugIdOf(readFileSync(file, 'utf8')))).toBe(false);
    }, 90_000);

    it('Sentry ទទួល ➜ គ្រប់ chunk មាន source map ដែលមាន debug ID ដូច `dist` និងកូដពិតនៃ `src/`', async () => {
        const sentry = await fakeSentry(true), out = temp();
        const { status, log } = await build(out, { SENTRY_URL: sentry.base(), SENTRY_AUTH_TOKEN: TOKEN });
        await sentry.close();
        expect(status, log).toBe(0);
        expectCleanDist(out);
        expect(sentry.calls.every((one) => one.auth === 'Bearer ' + TOKEN)).toBe(true);
        const assembled = JSON.parse(sentry.calls.find((one) => /assemble/.test(one.url))!.body.toString());
        expect(assembled.projects).toEqual(['javascript-react']);
        const stored = uploadedChunks(sentry.calls), bundle = Buffer.concat((assembled.chunks as string[]).map((id) => stored.get(id)!));
        const entries = zipEntries(bundle);
        const maps = [...entries].filter(([name]) => name.endsWith('.map')).map(([, data]) => JSON.parse(data.toString()));
        const chunks = new Map(shipped(out).filter((file) => /assets[\\/][^\\/]+\.js$/.test(file)).map((file) => [path.basename(file), debugIdOf(readFileSync(file, 'utf8'))]));
        const mapped = new Set(maps.map((map) => map.debug_id || map.debugId));
        expect(chunks.size).toBeGreaterThanOrEqual(6);
        expect([...chunks].filter(([, id]) => !id)).toEqual([]);
        expect([...mapped].filter((id) => ![...chunks.values()].includes(id))).toEqual([]);
        // chunk ដែលគ្មានប្រភព (កូដជំនួយរបស់ bundler) គ្មាន source map
        expect([...chunks].filter(([name, id]) => !mapped.has(id) && !/^(rolldown-runtime|preload-helper)-/.test(name))).toEqual([]);
        const main = maps.find((map) => (map.sources as string[]).some((source) => source.endsWith('src/domain/ledger.ts')));
        expect(main.sourcesContent[main.sources.findIndex((source: string) => source.endsWith('src/domain/ledger.ts'))]).toContain('export ');
    }, 90_000);

    it('⛔ Sentry បដិសេធ token ➜ build នៅជោគជ័យ ហើយ `dist` ស្អាត', async () => {
        const sentry = await fakeSentry(false), out = temp();
        const { status, log } = await build(out, { SENTRY_URL: sentry.base(), SENTRY_AUTH_TOKEN: TOKEN });
        await sentry.close();
        const kept = /kept in (\S+?)\. /.exec(log)?.[1];
        if (kept) dirs.push(kept);
        expect(status, log).toBe(0);
        expect(log).toContain('build បន្ត');
        expect(log).not.toContain(TOKEN);
        expectCleanDist(out);
    }, 90_000);

    it('ការលាក់ secret មុនផ្ញើ event ទុក debug ID និងឈ្មោះឯកសារដដែល (Sentry ត្រូវការវាដើម្បីបកកូដ)', () => {
        const window: any = {};
        vm.runInNewContext(readFileSync(path.join(APP, 'public/error-reporting.js'), 'utf8'), { window, console, URL, setTimeout, clearTimeout });
        const event = () => ({
            debug_meta: { images: [{ type: 'sourcemap', code_file: 'https://zoew.netlify.app/assets/index-B1gUyh.js', debug_id: '0b1c2d3e-4f50-4617-8899-aabbccddeeff' }] },
            exception: { values: [{ stacktrace: { frames: [{ filename: 'https://localhost/assets/index-B1gUyh.js', function: 'Ab', lineno: 9, colno: 1234 }] } }] }
        });
        expect(JSON.parse(JSON.stringify(window.ZoeErrors.redactEvent(event())))).toEqual(event());
    });
});
