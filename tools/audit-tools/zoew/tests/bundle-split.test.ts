// @vitest-environment node
/**
 * ឯកសារ JS ដែលទូរស័ព្ទផ្ទុកពេលបើក App ៖ build ផលិតកម្មពិត ➜
 *   ១. ឯកសារចម្បង និងផលបូកពេលបើក មិនធំជាងកម្រិត (ថយក្រោយ = App បើកយឺត) ·
 *   ២. ផ្ទាំងផ្ទុកពេលក្រោយមិនត្រូវបានទាញពេលបើក ហើយស្ថិតក្នុង `CORE_SHELL` របស់ Service Worker ➜ បើកបានពេលគ្មានបណ្តាញ ·
 *   ៣. «engine» (លុយ និងទិន្នន័យ) មិន import អេក្រង់ ➜ update អេក្រង់មិនទាញវាឡើងវិញ។
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { engineChunkOf } from '../../../../ZoeW/vite.config.mts';

const APP = path.resolve(__dirname, '../../../../ZoeW');
const ENTRY_MAX_KB = 960, START_MAX_KB = 1680;
let dir = '', files: string[] = [];
const text = (name: string) => readFileSync(path.join(dir, 'assets', name), 'utf8');
const one = (prefix: string) => {
    const found = files.filter((name) => new RegExp('^' + prefix + '-[\\w-]{8}\\.js$').test(name));
    expect(found, prefix).toHaveLength(1);
    return found[0];
};
const importsOf = (name: string) => [...text(name).matchAll(/(?:^|[;}])\s*import\s*(?:[^'"();]*?from\s*)?["']\.\/([\w.-]+\.js)["']/g)].map((hit) => hit[1]);
const kb = (names: string[]) => names.reduce((sum, name) => sum + statSync(path.join(dir, 'assets', name)).size, 0) / 1000;

beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'zoew-split-'));
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const name of ['VITE_EXPOSE_GLOBALS', 'NETLIFY', 'VITEST', 'NODE_ENV', 'SENTRY_AUTH_TOKEN']) delete env[name];
    const run = spawnSync(process.execPath, [path.join(APP, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', dir, '--emptyOutDir', '--logLevel', 'warn'], { cwd: APP, env, encoding: 'utf8' });
    expect(run.status, run.stdout + run.stderr).toBe(0);
    files = readdirSync(path.join(dir, 'assets')).filter((name) => name.endsWith('.js'));
}, 120_000);
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

it('ឯកសារចម្បង និងផលបូកពេលបើក App ស្ថិតក្រោមកម្រិត · ផ្ទាំងពេលក្រោយមិនចូល', () => {
    const start = new Set([one('index')]);
    for (const name of start) importsOf(name).forEach((next) => start.add(next));
    expect(start.size).toBeGreaterThanOrEqual(4);
    expect([...start]).toEqual(expect.arrayContaining([one('engine'), one('react')]));
    expect([one('health-check'), one('sheet-import'), one('lookup-settings'), one('supabase-backend')].filter((name) => start.has(name))).toEqual([]);
    expect(kb([one('index')])).toBeLessThan(ENTRY_MAX_KB);
    expect(kb([...start])).toBeLessThan(START_MAX_KB);
});

it('ផ្ទាំងពេលក្រោយស្ថិតក្នុងសំបក offline ហើយយោងទៅឯកសារដែលមានពិត', () => {
    const shell = readFileSync(path.join(dir, 'sw.js'), 'utf8');
    const core = [...shell.matchAll(/\[(?:["'`][^"'`]*["'`],?)+\]/g)].map((hit) => hit[0]).find((list) => list.includes('./index.html')) || '';
    for (const name of [one('health-check'), one('sheet-import'), one('lookup-settings')]) {
        expect(core).toContain('./assets/' + name);
        importsOf(name).forEach((next) => expect(files).toContain(next));
    }
    expect(core).not.toContain('supabase-backend-');
});

it('engine មិន import អេក្រង់ · ក្រាហ្វសម្រេចសមាជិក ៖ module ហៅឡើងលើ ឬប្រើតែពេលក្រោយ មិនចូល', () => {
    expect(importsOf(one('engine')).filter((name) => !/^(react|preload-helper|rolldown-runtime)-/.test(name))).toEqual([]);
    const graph: Record<string, string[]> = {
        '/src/main.tsx': ['/src/app/App.tsx', '/src/domain/money.ts'], '/src/app/App.tsx': ['/src/services/up.ts'], '/src/domain/money.ts': ['/src/core/state.ts'],
        '/src/core/state.ts': [], '/src/services/up.ts': ['/src/services/middle.ts'], '/src/services/middle.ts': ['/src/features/screen.ts'],
        '/src/features/screen.ts': [], '/src/services/later.ts': []
    };
    const chunkOf = engineChunkOf('/src/main.tsx');
    const member = (id: string) => chunkOf(id, { getModuleInfo: (name) => (graph[name] ? { importedIds: graph[name] } : null) });
    expect(Object.keys(graph).filter(member)).toEqual(['/src/domain/money.ts', '/src/core/state.ts']);
});
