/**
 * `core/app-calls.ts` ៖ ច្បាប់លុយ និងសេវាកម្មហៅស្រទាប់ App (សារ · ការគូរ · សាលក្រម ZTO …) តាមតារាងដែល `main.tsx` ចុះឈ្មោះមុន render។
 *
 * ⛔ ភ្លេចចុះឈ្មោះ ឬចុះខុស function ➜ ការសម្អាត និងលុយដើរតាមចម្លើយខុស ដោយ TypeScript មិនឃើញ (រូបរាង function ដូចគ្នា)។
 *    ១. ឈ្មោះនីមួយៗទៅដល់ function ពិតឈ្មោះដដែល ជាមួយ argument និងចម្លើយដដែល។
 *    ២. `main.tsx` ចុះឈ្មោះមុន render · គ្មានម៉ូឌុលណាហៅពេលកំពុងផ្ទុក (ពេលនោះមិនទាន់ចុះឈ្មោះ)។
 *    ៣. មិនទាន់ចុះឈ្មោះ ➜ Database មិនបើក · ការសម្អាតឈប់មុនសរសេរ · កំហុសត្រូវបានរាយការណ៍។
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppCalls } from '../../../../ZoeW/src/core/app-calls';

const SRC = path.resolve(__dirname, '../../../../ZoeW/src');
const parse = (rel: string) => ts.createSourceFile(rel, readFileSync(path.join(SRC, rel), 'utf8'), ts.ScriptTarget.Latest, true, rel.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const CORE = parse('core/app-calls.ts'), WIRING = parse('app/lifecycle/app-calls.ts'), MAIN = parse('main.tsx');

const declared = CORE.statements.flatMap((one) => (ts.isInterfaceDeclaration(one) && one.name.text === 'AppCalls' ? one.members.map((member) => member.name!.getText()) : []));
const forwarders = CORE.statements.flatMap((one) => (ts.isVariableStatement(one)
    ? one.declarationList.declarations.filter((item) => item.initializer && ts.isArrowFunction(item.initializer)).map((item) => [item.name.getText(), item.getText()] as const) : []));
const sources = new Map(WIRING.statements.flatMap((one) => (ts.isImportDeclaration(one) && one.importClause?.namedBindings && ts.isNamedImports(one.importClause.namedBindings)
    ? one.importClause.namedBindings.elements.map((item) => [item.name.text, { from: (one.moduleSpecifier as ts.StringLiteral).text, original: (item.propertyName || item.name).text }] as const) : [])));
sources.delete('registerAppCalls');

const real = import.meta.glob(['../../../../ZoeW/src/**/*.{ts,tsx}', '!../../../../ZoeW/src/**/*.d.ts', '!../../../../ZoeW/src/main.tsx', '!../../../../ZoeW/src/sw/**']);
const load = (rel: string) => Object.entries(real).find(([file]) => file.replace(/\.tsx?$/, '').endsWith('/src/' + rel))![1]() as Promise<Record<string, (...args: unknown[]) => unknown>>;
const missing = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map(([error]) => (error instanceof Error ? error.message : String(error))).filter((text) => text.startsWith('APP_CALL_NOT_REGISTERED'));

let shown: ReturnType<typeof vi.spyOn>;
const captured = vi.fn();

beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    captured.mockClear();
    vi.stubGlobal('ZoeErrors', { capture: captured });
    shown = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    vi.doUnmock('../../../../ZoeW/src/app/App');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    localStorage.clear();
});

describe('ឈ្មោះនីមួយៗទៅដល់ function ពិតឈ្មោះដដែល', () => {
    it('ជាន់អប្បបរមា ៖ តារាង · ជួរបញ្ជូនបន្ត · import មានឈ្មោះដូចគ្នាទាំងអស់', () => {
        expect(declared.length).toBeGreaterThan(30);
        expect(forwarders.map(([name]) => name).sort()).toEqual([...declared].sort());
        for (const [name, text] of forwarders) expect(text).toBe(`${name}: AppCalls['${name}'] = (...args) => appCall('${name}')(...args)`);
        expect([...sources.keys()].sort()).toEqual([...declared].sort());
        expect([...sources].filter(([name, { original }]) => name !== original)).toEqual([]);
    });

    it('⛔ ហៅតាម `core/app-calls` ➜ function ពិតទទួល argument ដដែល · ចម្លើយ និង error ត្រឡប់មកដដែល', async () => {
        const core = await load('core/app-calls') as unknown as Record<string, (...args: unknown[]) => unknown>;
        const spies = new Map<string, ReturnType<typeof vi.fn>>();
        for (const [name, { from }] of sources) {
            const owner = await load(path.posix.join('app/lifecycle', from));
            spies.set(name, vi.spyOn(owner, name).mockImplementation(() => 'ចម្លើយ ' + name) as never);
        }
        (await load('app/lifecycle/app-calls')).connectAppCalls!();
        for (const name of declared) {
            const args = [Symbol(name), { name }, undefined, 4];
            expect(core[name]!(...args), name).toBe('ចម្លើយ ' + name);
            expect([...spies].filter(([, spy]) => spy.mock.calls.length).map(([hit]) => hit), name).toEqual([name]);
            expect(spies.get(name)!.mock.calls, name).toEqual([args]);
            const failure = new Error(name);
            spies.get(name)!.mockReset().mockImplementation(() => { throw failure; });
            expect(() => core[name]!(), name).toThrow(failure);
            spies.get(name)!.mockReset();
        }
        expect(missing(shown)).toEqual([]);
    });
});

describe('លំដាប់បើក App', () => {
    it('`main.tsx` ចុះឈ្មោះមុន render និងមុន bridge វាស់', () => {
        const at = (text: string) => MAIN.statements.findIndex((one) => one.getText().includes(text) && !ts.isImportDeclaration(one));
        const connect = MAIN.statements.findIndex((one) => one.getText() === 'connectAppCalls();');
        expect(connect).toBeGreaterThan(-1);
        expect(connect).toBeLessThan(at('.render('));
        expect(connect).toBeLessThan(at('expose-globals'));
    });

    it('⛔ រត់ `main.tsx` ពិត ➜ ពេល App គូរលើកដំបូង function ចុះឈ្មោះរួច', async () => {
        const seen: boolean[] = [];
        const { appCallsRegistered } = await import('../../../../ZoeW/src/core/app-calls');
        vi.doMock('../../../../ZoeW/src/app/App', () => ({ App: () => { seen.push(appCallsRegistered('App')); return null; } }));
        (await import('../../../../ZoeW/src/core/terms')).recordTermsAccepted();
        document.body.innerHTML = '<div id="root"></div>';
        await act(async () => { await import('../../../../ZoeW/src/main'); });
        expect(seen.length).toBeGreaterThan(0);
        expect(seen).not.toContain(false);
    });

    it('⛔ ផ្ទុកម៉ូឌុលទាំងអស់មុនចុះឈ្មោះ ➜ គ្មានម៉ូឌុលណាហៅ App ពេលកំពុងផ្ទុក', async () => {
        expect(Object.keys(real).length).toBeGreaterThan(300);
        for (const open of Object.values(real)) await open();
        expect(missing(shown)).toEqual([]);
        expect((await import('../../../../ZoeW/src/core/app-calls')).appCallsRegistered('ពិនិត្យ')).toBe(false);
    }, 60_000);
});

describe('មិនទាន់ចុះឈ្មោះ ➜ ឈប់ដោយសុវត្ថិភាព និងរាយការណ៍', () => {
    it.each(declared)('%s ➜ throw និងរាយការណ៍ · មិនត្រឡប់ចម្លើយក្លែង', async (name) => {
        const core = await import('../../../../ZoeW/src/core/app-calls') as unknown as Record<keyof AppCalls, () => unknown>;
        expect(() => core[name as keyof AppCalls]()).toThrow('APP_CALL_NOT_REGISTERED: ' + name);
        expect(missing(shown)).toEqual(['APP_CALL_NOT_REGISTERED: ' + name]);
        expect(captured).toHaveBeenCalledWith(expect.any(Error), { zone: 'data', context: 'appCalls', call: name });
    });

    it('⛔ `initFirebase()` ➜ false · មិនអាន Config · មិនបើក Database · រាយការណ៍ម្តង', async () => {
        const { initFirebase } = await import('../../../../ZoeW/src/services/firebase-init');
        const { firebaseState } = await import('../../../../ZoeW/src/core/state');
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ apiKey: 'A', databaseURL: 'https://shop.example' }));
        const read = vi.spyOn(Storage.prototype, 'getItem');
        const sdk = { getApps: vi.fn(() => []), initializeApp: vi.fn(() => ({})), getAuth: vi.fn(), getDatabase: vi.fn(), ref: vi.fn() };
        vi.stubGlobal('firebase', sdk); vi.stubGlobal('ZoeFirebase', sdk);
        expect(await initFirebase()).toBe(false);
        expect(read).not.toHaveBeenCalled();
        expect([firebaseState.fb, firebaseState.db, firebaseState.auth, firebaseState.isInitializingFirebase]).toEqual([null, null, null, false]);
        expect(Object.values(sdk).filter((one) => one.mock.calls.length)).toEqual([]);
        expect(missing(shown)).toEqual(['APP_CALL_NOT_REGISTERED: initFirebase']);
        expect(captured).toHaveBeenCalledTimes(1);
    });

    it('⛔ ការសម្អាត ៖ ទោះ Database បើក ក៏ឈប់មុនសរសេរ ហើយមិនបំបាត់ជួរណា', async () => {
        const { configureFixtureBackend, acceptFixtureSession } = await import('./helpers/accepted-session');
        const { dataState, firebaseState } = await import('../../../../ZoeW/src/core/state');
        const { acceptServerClockOffset, resetServerClock } = await import('../../../../ZoeW/src/core/clock');
        const { runAutomaticCleanupRules, claimAndCleanupItem } = await import('../../../../ZoeW/src/domain/cleanup');
        const { CLEANUP_JOURNAL_KEY } = await import('../../../../ZoeW/src/core/storage-keys');
        configureFixtureBackend('app-calls-fixture');
        const calls: string[] = [];
        const tool = (name: string) => vi.fn(async () => { calls.push(name); return { committed: false, val: () => null, snapshot: { val: () => null, exists: () => false } }; });
        firebaseState.db = {} as never;
        firebaseState.fb = { ref: vi.fn(() => ({})), get: tool('get'), set: tool('set'), update: tool('update'), remove: tool('remove'), runTransaction: tool('runTransaction') } as never;
        firebaseState.auth = { currentUser: { uid: 'u' } } as never;
        firebaseState.serverClockTrusted = true; firebaseState.isDatabaseConnected = true; firebaseState.isDatabaseInitialized = true;
        acceptFixtureSession(); firebaseState.sessionExpiryCheck = 'live';
        resetServerClock();
        acceptServerClockOffset(0, Object.freeze({ epochMs: Date.now(), estimateEpochMs: Date.now(), uncertaintyMs: 0, wallMs: Date.now(), monotonicMs: performance.now() }) as never, false);
        firebaseState.serverClockTrusted = true;
        const old = Date.now() - 30 * 24 * 3600 * 1000;
        const row = () => ({ id: 'r1', timestamp: old, createdAt: old, barcodes: [{ code: 'A1', cod: 5, dod: 1, scannedAt: old, closedAt: old }, { code: 'A2', cod: 7, dod: 0, scannedAt: old }] });
        dataState.scanHistory = [row()] as never;
        expect(() => runAutomaticCleanupRules()).toThrow('APP_CALL_NOT_REGISTERED: originProbeAvailable');
        await claimAndCleanupItem('r1', 'abandon').catch((error: Error) => expect(error.message).toContain('APP_CALL_NOT_REGISTERED'));
        expect(calls.filter((name) => name !== 'get')).toEqual([]);
        expect(dataState.scanHistory).toEqual([row()]);
        expect(missing(shown).length).toBeGreaterThan(0);
        expect(Object.keys(localStorage).filter((key) => key.startsWith(CLEANUP_JOURNAL_KEY))).toEqual([]);
    });
});
