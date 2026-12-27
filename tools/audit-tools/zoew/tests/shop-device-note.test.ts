/**
 * ⛔ ហាង Supabase គ្មាន Activation Key ➜ គ្មានកៅអី License ដែលកត់ model · serial ឧបករណ៍ ➜ អ្នកលក់មិនដឹងថាហាងប្រើទូរស័ព្ទណាខ្លះ
 *    (សំណើម្ចាស់គម្រោង ៖ «ចង់អោយ Supabase រក្សា model និង serial id ដូច activate key ដែល»)។
 *    ច្បាប់ ៖ គណនីស្គាល់ហាង (`onTenantChanged` ➜ `noteShopDevice()`) ➜ RPC `note_my_device` (serial · model · ប្រព័ន្ធ ពី `loadDeviceInfo()`)
 *    ម្តងក្នុងមួយទំព័រ/គណនី/ព័ត៌មាន · ធ្លាក់ ➜ សាកម្តងទៀតក្រោយ `SHOP_DEVICE_RETRY_MS` (វដ្ត ៦០ វិ.) · ហាងនិងគណនីមកពី server (`auth.uid()`) ·
 *    ហាង Firebase ➜ គ្មានការហៅ (កៅអី License កត់រួច)។ ⛔ ការបង្ហាញតែប៉ុណ្ណោះ — មិនសម្រេចសិទ្ធិចូល។
 *    សញ្ញា «នៅប្រើ» (សំណើម្ចាស់គម្រោង ៖ ZoeKeyGen បង្ហាញ 🟢 ហាងដែលកំពុងប្រើ) ៖ ផ្ញើម្តងទៀតរៀងរាល់ `SHOP_DEVICE_HEARTBEAT_MS`
 *    តែពេល App នៅលើអេក្រង់ និងមានអ៊ីនធឺណិត · ត្រឡប់មកអេក្រង់ ➜ ផ្ញើភ្លាម (`visibilitychange`) · លាក់/គ្មានអ៊ីនធឺណិត ➜ មិនផ្ញើ មិនកត់ថាធ្លាក់។
 *    ⛔ Serial = SHA-256 ពិត (`crypto.subtle` ➜ thread pool) ក្រោម fake timers ➜ រង់ចាំដោយ tick ពិត (`settle()`) រហូតដល់ note មកដល់
 *    (ពិដាន) — មិនមែនចំនួន fake ms ថេរ (CI ដែលរវល់ ➜ digest យឺត ➜ `[]`)។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession } from './helpers/accepted-session';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { SHOP_DEVICE_HEARTBEAT_MS, SHOP_DEVICE_RETRY_MS, noteShopDevice } from '../../../../ZoeW/src/features/shop-device';
import { performLogin } from '../../../../ZoeW/src/features/auth';
import { appSerialOf, loadDeviceInfo } from '../../../../ZoeW/src/features/device-info';
import { loadSupabaseFb } from '../../../../ZoeW/src/services/firebase-init';
import { SB_ACCOUNT_STORAGE_KEY, SB_AUTH_STORAGE_KEY } from '../../../../ZoeW/src/services/supabase-transport';

const harness: { fetch: any; local: any } = { fetch: null, local: null };

vi.mock('../../../../ZoeW/src/features/license', async (original) => ({ ...await original<any>(), proceedAfterLogin: vi.fn(async () => false) }));

vi.mock('../../../../ZoeW/src/services/supabase-backend', async () => {
    const sdkMod: any = await vi.importActual('../../../../ZoeW/src/services/supabase-sdk');
    const transportMod: any = await vi.importActual('../../../../ZoeW/src/services/supabase-transport');
    return {
        createZoeSupabaseSdk: (env: any) => sdkMod.createSupabaseSdk(
            (cfg: any) => transportMod.createSupabaseTransport(cfg, { fetch: harness.fetch, localStorage: harness.local, sessionStorage: memStore(), fetchTimeoutMs: 2000 }),
            Object.assign({}, env, { docsCache: null })
        )
    };
});

const SB_URL = 'https://abcdefghijklmnopqrst.supabase.co';
const DEVICE_ID = 'zoe-device-0000-test';
const UA = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';

function memStore() {
    const m = new Map<string, string>();
    return {
        getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
        setItem: (k: string, v: string) => { m.set(k, String(v)); },
        removeItem: (k: string) => { m.delete(k); },
        key: (i: number) => Array.from(m.keys())[i] ?? null,
        get length() { return m.size; }
    };
}

const nowSec = () => Math.floor(Date.now() / 1000);

function row(tenant: string) {
    return { tenant_id: tenant, tenant_name: 'ហាង', branch_code: 'B1', username: 'a', role: 'owner', status: 'active', expires_at: null };
}

function fakeNetwork(tenant: string) {
    const state = { notes: [] as any[], fail: false, auth: [] as string[], hold: null as null | Promise<void>, mode: '' as '' | 'network' | 'hang' | 'revoked',
        logouts: 0, evidence: 0, password: false };
    const json = (body: any, status: number) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const fetch = async (input: any, init: any) => {
        const u = String(input && input.url ? input.url : input);
        if (u.includes('/auth/v1/logout')) { state.logouts += 1; return new Response(null, { status: 204 }); }
        if (u.includes('/auth/v1/token') && state.password) return json(savedSession('u1'), 200);
        if (u.includes('/auth/v1/token')) return json({ error: 'invalid_grant', error_description: 'refused' }, 400);
        if (u.includes('/rest/v1/rpc/my_account')) return json([row(tenant)], 200);
        if (u.includes('/rest/v1/rpc/zoe_evidence_candidates_page')) { state.evidence += 1; return json({ docs: [] }, 200); }
        if (u.includes('/rest/v1/rpc/note_my_device')) {
            state.auth.push(String(((init && init.headers) || {}).Authorization || ''));
            if (state.hold) await state.hold;
            if (state.mode === 'network') throw new TypeError('Failed to fetch');
            if (state.mode === 'hang') return new Promise<Response>(() => {});
            if (state.mode === 'revoked') return json({ code: 'PT401', message: 'session-revoked' }, 401);
            if (state.fail) return json({ code: 'XX000', message: 'boom' }, 500);
            state.notes.push(JSON.parse(String(init && init.body)));
            return json(true, 200);
        }
        return json({ code: 'PGRST202', message: 'not found' }, 404);
    };
    return { state, fetch };
}

function gate() {
    let open: () => void = () => {};
    const promise = new Promise<void>((resolve) => { open = resolve; });
    return { promise, open };
}

const realSetTimeout = globalThis.setTimeout;
const realWait = (ms: number) => new Promise<void>((resolve) => realSetTimeout(resolve, ms));
const realDateNow = Date.now;
const realNowMs = () => realDateNow();

async function advance(ms: number) {
    for (let t = 0; t < ms; t += 250) await vi.advanceTimersByTimeAsync(250);
}

async function settle(done: () => boolean, maxFakeMs = 3000, maxRealMs = 2000) {
    const started = realNowMs();
    for (let fake = 0; !done() && realNowMs() - started < maxRealMs;) {
        await realWait(5);
        if (done()) return;
        if (fake < maxFakeMs) { await vi.advanceTimersByTimeAsync(250); fake += 250; }
    }
}

let apps: { sdk: any; app: any }[] = [];

const savedSession = (uid: string) => ({ access_token: 'live.token.' + uid, refresh_token: 'r', token_type: 'bearer', expires_in: 3600,
    expires_at: nowSec() + 3600, user: { id: uid, email: 'a@users.zoew.invalid', aud: 'authenticated' } });

async function bootShop(tenant: string, uid = 'u1', signedIn = true) {
    const net = fakeNetwork(tenant);
    const local = memStore();
    if (signedIn) {
        local.setItem(SB_AUTH_STORAGE_KEY, JSON.stringify(savedSession(uid)));
        local.setItem(SB_ACCOUNT_STORAGE_KEY, JSON.stringify({ uid, row: row(tenant) }));
    }
    harness.fetch = net.fetch;
    harness.local = local;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ supabaseUrl: SB_URL, supabaseKey: 'sb_publishable_test' }));
    const sdk: any = await loadSupabaseFb();
    const app = sdk.initializeApp({ supabaseUrl: SB_URL, supabaseKey: 'sb_publishable_test' });
    firebaseState.firebaseConfig = app.options;
    firebaseState.fb = sdk;
    firebaseState.auth = sdk.getAuth(app);
    if (signedIn) sdk.onAuthStateChanged(firebaseState.auth, (user: any) => { if (user) { acceptFixtureSession(); sdk.resumeAcceptedSession(firebaseState.auth); } });
    apps.push({ sdk, app });
    return { sdk, app, net };
}

beforeEach(() => {
    vi.stubGlobal('BroadcastChannel', undefined);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    Object.defineProperty(window.navigator, 'userAgent', { value: UA, configurable: true });
    (window as any).ZoeLicense = { getDeviceId: () => DEVICE_ID, setDeviceMeta: () => null };
    appLocalStore.clear();
    firebaseState.fb = null as any;
    firebaseState.auth = null as any;
    apps = [];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
    for (const a of apps) await a.sdk.deleteApp(a.app).catch(() => {});
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (window as any).ZoeLicense;
    appLocalStore.clear();
    firebaseState.fb = null as any;
    firebaseState.auth = null as any;
});

describe('Supabase ៖ កត់ឧបករណ៍តាមហាង (`note_my_device`)', () => {
    it('⛔ បើក App ៖ គណនីស្គាល់ហាង ➜ ផ្ញើ serial · model · ប្រព័ន្ធ ម្តង (token គណនីនោះ) · ការហៅម្តងទៀតមិនផ្ញើស្ទួន', async () => {
        vi.useFakeTimers();
        const b = await bootShop('tenant-a');
        await settle(() => b.net.state.notes.length >= 1);
        const serial = await appSerialOf(DEVICE_ID);
        const info = await loadDeviceInfo();
        expect(serial).toMatch(/^[0-9a-f]{16}$/);
        expect(b.net.state.notes, 'ផ្ញើម្តងដោយ onTenantChanged').toEqual([{ p_serial: serial, p_model: info.model, p_platform: info.platform }]);
        expect(info.platform).toBe('Android 14');
        expect(b.net.state.auth[0]).toBe('Bearer live.token.u1');
        expect(await noteShopDevice()).toBe(true);
        expect(await noteShopDevice()).toBe(true);
        expect(b.net.state.notes.length, 'វដ្ត ៦០ វិ. មិនផ្ញើស្ទួន').toBe(1);
    });

    it('⛔ វាយពាក្យសម្ងាត់ចូល (លេខទូរស័ព្ទដឹងរួច) ➜ ទូរស័ព្ទចូលបញ្ជីហាងភ្លាម មិនរង់ចាំវដ្ត ៦០ វិ.', async () => {
        vi.useFakeTimers();
        await loadDeviceInfo();
        const b = await bootShop('tenant-login', 'u1', false);
        b.net.state.password = true;
        await performLogin('a', 'synthetic-password', false, false);
        expect(firebaseState.auth.currentUser?.uid, 'ចូលបាន').toBe('u1');
        await settle(() => b.net.state.notes.length >= 1);
        expect(b.net.state.notes.length).toBe(1);
    });

    it('⛔ ធ្លាក់ (server 500) ➜ មិនសាករាល់វដ្ត · សាកម្តងទៀតក្រោយ SHOP_DEVICE_RETRY_MS ➜ ជោគជ័យ', async () => {
        vi.useFakeTimers();
        const b = await bootShop('tenant-b', 'u2');
        b.net.state.fail = true;
        await settle(() => b.net.state.auth.length >= 1);
        const tries = b.net.state.auth.length;
        expect(tries, 'សាកម្តង').toBeGreaterThanOrEqual(1);
        expect(await noteShopDevice()).toBe(false);
        expect(b.net.state.auth.length, 'ក្នុងគម្លាត ➜ មិនហៅ').toBe(tries);
        b.net.state.fail = false;
        await advance(SHOP_DEVICE_RETRY_MS + 1000);
        expect(await noteShopDevice()).toBe(true);
        expect(b.net.state.notes.length).toBe(1);
    });

    it('គណនីហាងផ្សេង (គណនីថ្មី) ➜ ផ្ញើម្តងទៀតសម្រាប់ហាងនោះ', async () => {
        vi.useFakeTimers();
        const first = await bootShop('tenant-c', 'u3');
        await settle(() => first.net.state.notes.length >= 1);
        expect(first.net.state.notes.length).toBe(1);
        const second = await bootShop('tenant-d', 'u4');
        await settle(() => second.net.state.notes.length >= 1);
        expect(second.net.state.notes.length, 'ហាង D ទទួលឧបករណ៍ដដែល').toBe(1);
        expect(second.net.state.auth[0]).toBe('Bearer live.token.u4');
    });

    it('⛔ សញ្ញា «នៅប្រើ» ៖ ក្នុង SHOP_DEVICE_HEARTBEAT_MS មិនផ្ញើស្ទួន · ផុតគម្លាត ➜ ផ្ញើម្តងទៀត (token គណនីនោះ)', async () => {
        vi.useFakeTimers();
        const b = await bootShop('tenant-e', 'u5');
        await settle(() => b.net.state.notes.length >= 1);
        expect(b.net.state.notes.length).toBe(1);
        expect(SHOP_DEVICE_HEARTBEAT_MS, 'គម្លាត ≤ ៥ នាទី (ZoeKeyGen ៖ កំពុងប្រើ = ១០ នាទីចុងក្រោយ)').toBeLessThanOrEqual(5 * 60 * 1000);
        await advance(SHOP_DEVICE_HEARTBEAT_MS - 30000);
        expect(await noteShopDevice()).toBe(true);
        expect(b.net.state.notes.length, 'មុនគម្លាត ➜ មិនផ្ញើ').toBe(1);
        await advance(31000);
        expect(await noteShopDevice()).toBe(true);
        expect(b.net.state.notes.length, 'ផុតគម្លាត ➜ ផ្ញើម្តងទៀត').toBe(2);
        expect(b.net.state.notes[1]).toEqual(b.net.state.notes[0]);
        expect(b.net.state.auth[1]).toBe('Bearer live.token.u5');
        expect(await noteShopDevice()).toBe(true);
        expect(b.net.state.notes.length, 'ទើបផ្ញើ ➜ មិនស្ទួន').toBe(2);
    });

    it('⛔ App លាក់ (ផ្ទៃក្រោយ) · គ្មានអ៊ីនធឺណិត ➜ មិនផ្ញើសញ្ញា «នៅប្រើ» · មិនកត់ថាធ្លាក់ ➜ ត្រឡប់មកវិញ ➜ ផ្ញើភ្លាម', async () => {
        vi.useFakeTimers();
        const b = await bootShop('tenant-f', 'u6');
        await settle(() => b.net.state.notes.length >= 1);
        expect(b.net.state.notes.length).toBe(1);
        await advance(SHOP_DEVICE_HEARTBEAT_MS + 1000);
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        expect(await noteShopDevice(), 'លាក់ ➜ មិនផ្ញើ').toBe(false);
        expect(b.net.state.notes.length).toBe(1);
        hidden.mockRestore();
        const offline = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
        expect(await noteShopDevice(), 'គ្មានអ៊ីនធឺណិត ➜ មិនផ្ញើ').toBe(false);
        expect(b.net.state.auth.length, 'គ្មានការហៅ RPC').toBe(1);
        offline.mockRestore();
        expect(await noteShopDevice(), 'នៅលើអេក្រង់ + អ៊ីនធឺណិត ➜ ផ្ញើភ្លាម (មិនរង់ចាំ SHOP_DEVICE_RETRY_MS)').toBe(true);
        expect(b.net.state.notes.length).toBe(2);
    });

    it('⛔ boot ពិត ៖ វដ្ត ៦០ វិ. និង App ត្រឡប់មកអេក្រង់ ហៅ noteShopDevice() · App លាក់ ➜ មិនហៅ', () => {
        const source = readFileSync('src/app/lifecycle/boot.ts', 'utf8');
        const parsed = ts.createSourceFile('boot.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
        const node = parsed.statements.find((st) => ts.isFunctionDeclaration(st) && st.name?.text === 'startPeriodicTasks');
        expect(node, 'startPeriodicTasks ពិតក្នុង boot.ts').toBeTruthy();
        const code = ts.transpileModule(node!.getText(parsed), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
        const calls: string[] = [];
        const names = new Set<string>();
        const walk = (n: ts.Node) => {
            if (ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !ts.isParameter(n.parent)
                && !(ts.isFunctionDeclaration(n.parent) && n.parent.name === n) && !ts.isTypeReferenceNode(n.parent)) names.add(n.text);
            ts.forEachChild(n, walk);
        };
        walk(node!);
        const context: any = { document: { hidden: false }, uiState: { currentAppPage: 'data' } };
        for (const name of names) {
            if (name in context || name === 'scope') continue;
            context[name] = /^[A-Z][A-Z0-9_]*$/.test(name) ? 1 : () => { calls.push(name); };
        }
        const every: Array<{ ms: number; fn: () => void }> = [];
        const events = new Map<string, () => void>();
        const start = vm.runInNewContext(code + '; startPeriodicTasks;', context);
        start({ every: (ms: number, fn: () => void) => every.push({ ms, fn }), listen: (_t: any, ev: string, fn: () => void) => events.set(ev, fn) });
        every.filter((row) => row.ms === 60000).forEach((row) => row.fn());
        expect(calls.filter((n) => n === 'noteShopDevice').length, 'វដ្ត ៦០ វិ.').toBe(1);
        calls.length = 0;
        context.document.hidden = true;
        events.get('visibilitychange')!();
        expect(calls, 'App លាក់ ➜ គ្មានការហៅ').toEqual([]);
        context.document.hidden = false;
        events.get('visibilitychange')!();
        expect(calls.includes('noteShopDevice'), 'App ត្រឡប់មកអេក្រង់ ➜ ផ្ញើសញ្ញា «នៅប្រើ»').toBe(true);
    });

    it('⛔ ដំណាលគ្នា ៖ ការហៅ ៥ ដងខណៈការផ្ញើមុននៅរង់ចាំ ➜ RPC តែ ១ · ទាំងអស់ទទួល true', async () => {
        vi.useFakeTimers();
        const net = gate();
        const b = await bootShop('tenant-g', 'u7');
        b.net.state.hold = net.promise;
        await settle(() => b.net.state.auth.length >= 1);
        expect(b.net.state.auth.length, 'boot ផ្ញើម្តង ហើយរង់ចាំ').toBe(1);
        const calls = [0, 1, 2, 3, 4].map(() => noteShopDevice());
        await settle(() => b.net.state.auth.length > 1, 0, 400);
        expect(b.net.state.auth.length, 'ការហៅដំណាលគ្នាប្រើការផ្ញើដដែល').toBe(1);
        net.open();
        expect(await Promise.all(calls)).toEqual([true, true, true, true, true]);
        expect(b.net.state.notes.length).toBe(1);
        expect(await noteShopDevice()).toBe(true);
        expect(b.net.state.auth.length, 'ក្រោយជោគជ័យ ➜ មិនស្ទួន').toBe(1);
    });

    it('⛔ ចេញពីគណនី ហើយចូលគណនីហាងផ្សេង ខណៈការផ្ញើចាស់នៅរង់ចាំ ➜ ចម្លើយចាស់ = false · គណនីថ្មីផ្ញើម្តង · គ្មានការផ្ញើបន្ថែម', async () => {
        vi.useFakeTimers();
        const net = gate();
        const a = await bootShop('tenant-h', 'u8');
        a.net.state.hold = net.promise;
        await settle(() => a.net.state.auth.length >= 1);
        const old = noteShopDevice();
        let outDone = false;
        a.sdk.signOut(firebaseState.auth).then(() => { outDone = true; }, () => { outDone = true; });
        await settle(() => outDone, 1500);
        expect(outDone, 'ចេញពីគណនីរួច (មុនកំណត់ពេល fetch)').toBe(true);
        const b = await bootShop('tenant-i', 'u9');
        await settle(() => b.net.state.notes.length >= 1);
        expect(b.net.state.notes.length, 'គណនីថ្មីផ្ញើម្តង').toBe(1);
        expect(b.net.state.auth[0]).toBe('Bearer live.token.u9');
        net.open();
        expect(await old, 'ចម្លើយរបស់គណនីចាស់មិនរាប់ថាជោគជ័យ').toBe(false);
        expect(await noteShopDevice()).toBe(true);
        await settle(() => false, 1000, 200);
        expect(a.net.state.auth.length, 'គណនីចាស់ ៖ គ្មានការផ្ញើបន្ថែម').toBe(1);
        expect(b.net.state.auth.length, 'គណនីថ្មី ៖ គ្មានការផ្ញើស្ទួន').toBe(1);
    });

    it('⛔ ចេញពីគណនីពាក់កណ្តាលការផ្ញើ ➜ false · ផុតគម្លាតក៏គ្មាន RPC ទៀត', async () => {
        vi.useFakeTimers();
        const net = gate();
        const a = await bootShop('tenant-j', 'u10');
        a.net.state.hold = net.promise;
        await settle(() => a.net.state.auth.length >= 1);
        const pending = noteShopDevice();
        let outDone = false;
        a.sdk.signOut(firebaseState.auth).then(() => { outDone = true; }, () => { outDone = true; });
        await settle(() => outDone, 1500);
        expect(outDone).toBe(true);
        net.open();
        expect(await pending).toBe(false);
        await vi.advanceTimersByTimeAsync(SHOP_DEVICE_RETRY_MS + SHOP_DEVICE_HEARTBEAT_MS + 1000);
        expect(await noteShopDevice(), 'គ្មានគណនី ➜ មិនផ្ញើ').toBe(false);
        expect(a.net.state.auth.length, 'គ្មាន RPC បន្ថែម').toBe(1);
    });

    it('⛔ ការផ្ញើធ្លាក់ (អ៊ីនធឺណិតដាច់ · 500 · គាំង) មិនប៉ះការងារផ្សេង ៖ គណនីនៅ · គ្មាន logout · evidence នៅដើរ · session ត្រូវដក (PT401) ➜ ចេញពិត', async () => {
        vi.useFakeTimers();
        const cases: Array<['network' | 'hang' | '' | 'revoked', string, string]> = [['network', 'tenant-k', 'u11'], ['', 'tenant-l', 'u12'], ['hang', 'tenant-m', 'u13'], ['revoked', 'tenant-n', 'u14']];
        for (const [mode, tenant, uid] of cases) {
            const net = gate();
            const b = await bootShop(tenant, uid);
            b.net.state.hold = net.promise;
            await settle(() => b.net.state.auth.length >= 1);
            const auth: any = firebaseState.auth;
            const first = noteShopDevice();
            b.net.state.mode = mode;
            if (!mode) b.net.state.fail = true;
            net.open();
            if (mode === 'hang') await vi.advanceTimersByTimeAsync(21000);
            else await settle(() => false, 1000, 200);
            expect(await first, 'ធ្លាក់ ➜ false (' + (mode || '500') + ')').toBe(false);
            if (mode === 'revoked') {
                await settle(() => !auth.currentUser && !harness.local.getItem(SB_AUTH_STORAGE_KEY), 3000);
                expect(auth.currentUser, 'session ត្រូវដក ➜ ចេញពិត').toBeFalsy();
                expect(harness.local.getItem(SB_AUTH_STORAGE_KEY)).toBeNull();
                continue;
            }
            expect(auth.currentUser && auth.currentUser.uid, 'គណនីនៅ (' + (mode || '500') + ')').toBe(uid);
            expect(b.net.state.logouts, 'គ្មាន logout').toBe(0);
            expect(harness.local.getItem(SB_AUTH_STORAGE_KEY), 'session នៅក្នុងឧបករណ៍').not.toBeNull();
            const docs = await b.sdk.evidenceCandidates(auth, 'zoew_scans', Date.now(), 10);
            expect(docs, 'evidence មិនជាប់គាំងដោយ note_my_device').toEqual([]);
            expect(b.net.state.evidence).toBe(1);
            const tries = b.net.state.auth.length;
            expect(await noteShopDevice(), 'ក្នុងគម្លាត ➜ មិនសាកម្តងទៀត').toBe(false);
            expect(b.net.state.auth.length).toBe(tries);
        }
    }, 60000);

    it('ទិសផ្ទុយ ៖ ហាង Firebase · ហាងមិនទាន់ស្គាល់ · គ្មាន serial ➜ មិនហៅ', async () => {
        const calls: any[] = [];
        firebaseState.fb = { tenantScope: () => '', noteDevice: async (...a: any[]) => { calls.push(a); return true; } } as any;
        firebaseState.auth = { currentUser: { uid: 'u9' } } as any;
        expect(await noteShopDevice(), 'SDK Firebase (គ្មាន __supabase)').toBe(false);
        firebaseState.fb = { __supabase: true, tenantScope: () => '', noteDevice: async (...a: any[]) => { calls.push(a); return true; } } as any;
        expect(await noteShopDevice(), 'ហាងមិនទាន់ស្គាល់').toBe(false);
        expect(calls).toEqual([]);
    });
});
