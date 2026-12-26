import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountKeygenPage } from './helpers/keygen-page';

// ZoeKeyGen ៖ ដាច់អ៊ីនធឺណិត ➜ ភ្ជាប់ឡើងវិញដោយខ្លួនឯង · SDK មិនមក ➜ ផ្ទុកទំព័រឡើងវិញដោយប្រុងប្រយ័ត្ន · កំណែថ្មី ➜ ប្រាប់
let ctx: any, run: (code: string) => any, start: () => () => void;
let stop: (() => void) | null = null;
let calls: string[];
let reload: ReturnType<typeof vi.spyOn>;
const nav: any = {};
const status = () => document.getElementById('firebaseStatusText')!.textContent;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(Date.UTC(2026, 8, 20, 5));
    calls = [];
    reload = vi.spyOn(window.location, 'reload').mockImplementation(() => { calls.push('reload'); });
    (window as any).ZoeLicense = { getServerNow: () => Date.now(), getTrustedServerNow: () => Date.now(), getServerTimeOffset: () => 0, syncServerTime: vi.fn(async () => true) };
    for (const name of Object.keys(nav)) delete nav[name];
    Object.assign(nav, { onLine: true, userAgent: 'Windows' });
    ({ ctx, run, start } = mountKeygenPage({ Date, navigator: nav, setTimeout, clearTimeout, setInterval, clearInterval, fetch: vi.fn(async () => { throw new TypeError('offline'); }) }));
});
afterEach(() => {
    stop?.();
    stop = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (window as any).ZoeLicense;
    delete (window as any).firebaseSDK;
    delete (window as any).firebaseSDKFailed;
    document.body.innerHTML = '';
});

describe('ដាច់ ➜ ភ្ជាប់ Firebase ឡើងវិញ', () => {
    const listeners: Record<string, { next: (snap: any) => void; fail: (error: Error) => void }> = {};
    const send = (path: string, value: unknown) => listeners[path].next({ val: () => value });
    let attached: string[];
    beforeEach(() => {
        attached = [];
        ctx.sdk = { goOnline: () => { calls.push('online'); }, goOffline: () => { calls.push('offline'); }, off: () => {},
            onValue: (ref: any, next: any, fail: any) => { attached.push(ref.path); listeners[ref.path] = { next, fail }; return () => {}; } };
        run("db = {}; fb = sdk; auth = null; dbRefConnected = { path: 'connected' }; dbRefServerTimeOffset = { path: 'offset' };");
    });
    const recovery = () => {
        const added: Array<[string, any]> = [];
        const add = window.addEventListener;
        window.addEventListener = ((type: string, fn: any) => { added.push([type, fn]); add.call(window, type as any, fn); }) as any;
        run('setupConnectionRecovery()');
        window.addEventListener = add;
        stop = () => added.forEach(([type, fn]) => window.removeEventListener(type, fn));
    };

    it('អ៊ីនធឺណិតត្រឡប់មក ➜ បិទបើកការតភ្ជាប់ម្តង · ហៅម៉ោង Server ឡើងវិញ · សញ្ញាច្រើនជាប់គ្នា ➜ ធ្វើតែម្តង', async () => {
        recovery();
        for (let i = 0; i < 10; i++) window.dispatchEvent(new Event('online'));
        expect(calls).toEqual(['offline', 'online']);
        expect((window as any).ZoeLicense.syncServerTime).toHaveBeenCalled();
        expect(status()).toBe('កំពុងភ្ជាប់...');
        await pass(run('RECONNECT_FORCE_MIN_GAP_MS'));
        calls.length = 0;
        run('nudgeDatabaseConnection()');
        expect(calls).toEqual(['offline', 'online']);
    });

    it('មិនដែលភ្ជាប់ ហើយបណ្តាញមិនដែលដាច់ ➜ កុំបិទការតភ្ជាប់ដែលកំពុងចាប់ផ្តើម', async () => {
        run('nudgeDatabaseConnection()');
        expect(calls).toEqual(['online']);
        await pass(run('RECONNECT_FORCE_MIN_GAP_MS'));
        run('hasEverConnectedToDatabase = true; nudgeDatabaseConnection();');
        expect(calls).toEqual(['online', 'offline', 'online']);
    });

    it('នៅតែដាច់ ➜ ព្យាយាមម្តងទៀតតាមជណ្តើរ · ភ្ជាប់បាន ➜ ឈប់ · ភ្ជាប់រួច ➜ មិនបិទការតភ្ជាប់ល្អ', async () => {
        const steps = run('RECONNECT_WATCHDOG_STEPS_MS') as number[];
        run('hasEverConnectedToDatabase = true; attachInfoListeners();');
        send('connected', false);
        expect(calls).toEqual([]);
        for (const [i, step] of steps.concat(steps.slice(-1)).entries()) {
            await pass(step - 1);
            expect(calls, 'step ' + i).toHaveLength(i * 2);
            await pass(1);
            expect(calls.slice(-2), 'step ' + i).toEqual(['offline', 'online']);
        }
        expect(status()).toBe('ក្រៅបណ្ដាញ');
        calls.length = 0;
        send('connected', true);
        expect(status()).toBe('ភ្ជាប់បណ្ដាញ');
        await pass(600000);
        expect(calls).toEqual([]);
        run('nudgeDatabaseConnection()');
        expect(calls).toEqual(['online']);
        calls.length = 0;
        send('connected', false);
        await pass(steps[0]);
        expect(calls).toEqual(['offline', 'online']);
    });

    it('ម៉ាស៊ីនក្រៅបណ្តាញ ➜ ឈប់ព្យាយាម ហើយប្រាប់ · បណ្តាញត្រឡប់ ➜ បន្ត', async () => {
        recovery();
        run('attachInfoListeners()');
        send('connected', false);
        nav.onLine = false;
        window.dispatchEvent(new Event('offline'));
        expect(status()).toBe('ក្រៅបណ្ដាញ');
        await pass(600000);
        run('nudgeDatabaseConnection()');
        expect(calls).toEqual([]);
        nav.onLine = true;
        window.dispatchEvent(new Event('online'));
        expect(calls).toEqual(['offline', 'online']);
    });

    it('អ្នកស្តាប់ត្រូវបានផ្តាច់ដោយកំហុស ➜ ភ្ជាប់អ្នកស្តាប់ឡើងវិញរហូតទាល់តែទាំងពីររស់ · ចម្លើយរបស់អ្នកស្តាប់ចាស់មិនរាប់', async () => {
        const steps = run('INFO_LISTENER_RECOVERY_STEPS_MS') as number[];
        run('attachInfoListeners()');
        send('connected', true);
        send('offset', 5);
        expect([attached, run('isDatabaseConnected')]).toEqual([['connected', 'offset'], true]);
        const old = { ...listeners };
        listeners.connected.fail(new Error('permission_denied'));
        expect(run('isDatabaseConnected')).toBe(false);
        await pass(steps[0]);
        expect(attached).toEqual(['connected', 'offset', 'connected', 'offset']);
        old.connected.next({ val: () => true });
        expect(run('isDatabaseConnected')).toBe(false);
        send('connected', true);
        await pass(steps[1]);
        expect(attached).toHaveLength(6);
        send('connected', true);
        send('offset', 5);
        await pass(600000);
        expect(attached).toHaveLength(6);
        listeners.offset.fail(new Error('permission_denied'));
        expect(run('isDatabaseConnected')).toBe(true);
        await pass(steps[0]);
        expect(attached).toHaveLength(8);
        old.offset.fail(new Error('late'));
        send('connected', true);
        send('offset', 5);
        await pass(600000);
        expect(attached).toHaveLength(8);
    });

    it('អ្នករង់ចាំម៉ោង Server ៖ Firebase ប្រាប់ម៉ោង ➜ បន្តភ្លាម មិនរង់ដល់អស់ពេល', async () => {
        const license = (window as any).ZoeLicense;
        let trusted: number | null = null;
        license.getTrustedServerNow = () => trusted;
        license.syncServerTime = vi.fn(async () => false);
        const done = vi.fn();
        void run('waitForServerTimeSync(15000)').then(done);
        run('attachInfoListeners()');
        send('connected', true);
        await pass(1000);
        expect(done).not.toHaveBeenCalled();
        license.syncServerTime = vi.fn(async () => { trusted = 1_800_000_000_000; return true; });
        send('offset', 5);
        await pass(0);
        expect(done).toHaveBeenCalledWith(true);
        trusted = null;
        license.syncServerTime = vi.fn(async () => false);
        const late = vi.fn();
        void run('waitForServerTimeSync(15000)').then(late);
        await pass(15000);
        expect(late).toHaveBeenCalledWith(false);
    });
});

describe('Firebase SDK មិនមក', () => {
    const KEY = 'zoe_firebase_sdk_reload_count';
    const reachable = () => { ctx.fetch.mockImplementation(async () => new Response(null, { status: 200 })); };
    beforeEach(() => { run('firebaseSdkUnavailable = true; initFirebase = () => { called.push("init"); };'.replace('called', 'calls_')); });
    beforeEach(() => { ctx.calls_ = calls; });

    it('បណ្តាញទៅដល់ Server របស់ SDK ➜ ផ្ទុកទំព័រឡើងវិញ · យ៉ាងច្រើន ៣ ដង រួចប្រាប់ឲ្យ Refresh', async () => {
        reachable();
        for (let i = 1; i <= 3; i++) {
            run('retryFirebaseSdkNow()');
            await pass(0);
            expect([calls.length, sessionStorage.getItem(KEY)], 'reload ' + i).toEqual([i, String(i)]);
            await pass(run('FIREBASE_SDK_RELOAD_MIN_GAP_MS'));
        }
        run('retryFirebaseSdkNow(); scheduleFirebaseSdkRetry(); renderConnectionStatus();');
        await pass(600000);
        expect(calls).toEqual(['reload', 'reload', 'reload']);
        expect(status()).toBe('សូម Refresh ទំព័រ');
        run('resetFirebaseSdkRetryHealth()');
        expect([sessionStorage.getItem(KEY), run('firebaseSdkNeedsRefresh()')]).toEqual([null, false]);
        run('retryFirebaseSdkNow()');
        await pass(0);
        expect(calls).toHaveLength(4);
    });

    it('ទៅមិនដល់ ➜ មិនផ្ទុកទំព័រឡើងវិញ · សាកម្តងទៀតតាមជណ្តើរ', async () => {
        run('retryFirebaseSdkNow()');
        await pass(0);
        expect([calls, ctx.fetch.mock.calls.length]).toEqual([[], 1]);
        await pass((run('FIREBASE_SDK_RETRY_STEPS_MS') as number[])[0]);
        expect([calls, ctx.fetch.mock.calls.length]).toEqual([[], 2]);
        reachable();
        await pass((run('FIREBASE_SDK_RETRY_STEPS_MS') as number[])[1]);
        expect(calls).toEqual(['reload']);
    });

    it('អ្នកប្រើកំពុងបំពេញប្រអប់ ➜ មិនផ្ទុកទំព័រឡើងវិញពីក្រោមដៃ តែសាកផ្ទុក SDK ម្តងទៀត', async () => {
        reachable();
        for (const open of ["openModalHelper('configModal')", "closeModal('configModal'); document.getElementById('configModal').style.display = 'flex'"]) {
            calls.length = 0;
            run('lastFirebaseSdkAttemptAt = 0; ' + open + '; retryFirebaseSdkNow();');
            await pass(0);
            expect(calls, open).toEqual(['init']);
        }
    });

    it('អ៊ីនធឺណិតត្រឡប់មកវិញខណៈកំពុងរង់ចាំ SDK ➜ ផ្ទុកទំព័រឡើងវិញភ្លាម មិនរង់ចាំជណ្តើរ (A973)', async () => {
        reachable();
        run('isInitializingFirebase = true; firebaseSdkRetryAttempt = FIREBASE_SDK_RETRY_STEPS_MS.length; retryFirebaseSdkNow();');
        await pass(0);
        expect([calls, run('firebaseSdkRetryAttempt')]).toEqual([['reload'], 0]);
    });

    it.each(['មុន', 'ខណៈ'])('ការទាញ SDK បរាជ័យ%sរង់ចាំលើកដំបូង ➜ អ៊ីនធឺណិតត្រឡប់មកវិញ ផ្ទុកទំព័រឡើងវិញភ្លាម (A973)', async (when) => {
        reachable();
        const fail = () => { (window as any).firebaseSDKFailed = true; window.dispatchEvent(new Event('firebasesdkfailed')); };
        run('firebaseSdkUnavailable = false; isInitializingFirebase = true;');
        if (when === 'មុន') fail();
        const waiting = run('waitForFirebaseSDK(15000)').catch((error: any) => error.code);
        if (when === 'ខណៈ') { run('retryFirebaseSdkNow()'); await pass(0); expect(calls).toEqual([]); fail(); }
        run('retryFirebaseSdkNow()');
        await pass(0);
        expect(calls).toEqual(['reload']);
        await pass(15000);
        await expect(waiting).resolves.toBe('SDK_UNAVAILABLE');
        run('firebaseSdkUnavailable = false');
        window.dispatchEvent(new Event('firebasesdkfailed'));
        expect(run('firebaseSdkUnavailable')).toBe(false);
    });

    it('សាកជាប់គ្នាញាប់ពេក ➜ ពន្យារដល់ពេលសមរម្យ មិនបោះចោល', async () => {
        reachable();
        run('lastFirebaseSdkAttemptAt = Date.now(); retryFirebaseSdkNow(); retryFirebaseSdkNow();');
        await pass(run('FIREBASE_SDK_RETRY_MIN_GAP_MS') - 1);
        expect(calls).toEqual([]);
        await pass(1);
        expect(calls).toEqual(['reload']);
    });

    it('SDK មកដល់ក្រោយ ➜ អ្នករង់ចាំទទួលវាភ្លាម · មិនមកសោះ ➜ កូដ SDK_UNAVAILABLE', async () => {
        const waiting = run('waitForFirebaseSDK(15000)');
        const sdk = { name: 'sdk' };
        (window as any).firebaseSDK = sdk;
        window.dispatchEvent(new Event('firebasesdkready'));
        await expect(Promise.race([waiting, Promise.resolve().then(() => Promise.resolve()).then(() => 'late')])).resolves.toBe(sdk);
        delete (window as any).firebaseSDK;
        const failed = expect(run('waitForFirebaseSDK(15000)')).rejects.toMatchObject({ code: 'SDK_UNAVAILABLE' });
        await pass(15000);
        await failed;
    });
});

describe('សារ toast', () => {
    const shown = () => [...document.querySelectorAll('#toastContainer .toast')].map((toast) => [toast.textContent, ['info', 'success', 'warn', 'error'].filter((kind) => toast.classList.contains('toast-' + kind)).join(), toast.classList.contains('show')]);
    beforeEach(() => { ctx.requestAnimationFrame = (draw: () => void) => setTimeout(draw, 16); });

    it('ពណ៌តាមសញ្ញាដើមសារ · បាត់ក្រោយ ៣ វិនាទី · យ៉ាងច្រើន ៤ ដោយដកសារចាស់', async () => {
        for (const message of ['✅ រួច', '⚠️ ប្រយ័ត្ន', '❌ ខុស']) run(`showToast('${message}')`);
        run('showToast(null)');
        expect(shown()).toEqual([['✅ រួច', 'success', false], ['⚠️ ប្រយ័ត្ន', 'warn', false], ['❌ ខុស', 'error', false], ['', 'info', false]]);
        await pass(16);
        expect(shown().every(([, , visible]) => visible)).toBe(true);
        run("showToast('ℹ️ ថ្មី')");
        expect(shown().map(([message]) => message)).toEqual(['⚠️ ប្រយ័ត្ន', '❌ ខុស', '', 'ℹ️ ថ្មី']);
        await pass(run('TOAST_LIFETIME_MS') - 16);
        expect(shown().map(([, , visible]) => visible)).toEqual([false, false, false, true]);
        await pass(300);
        expect(shown()).toHaveLength(1);
        await pass(300);
        expect(shown()).toEqual([]);
    });

    it('«កំពុងតភ្ជាប់» ➜ ក្លាយជាលទ្ធផលពិត ពេលភ្ជាប់បាន ហើយទើបបាត់', async () => {
        run("isSignedInUiActive = true; auth = { currentUser: {} }; showLiveToast('signin');");
        await pass(run('TOAST_LIFETIME_MS') * 2);
        expect(shown()).toEqual([['🔄 កំពុងតភ្ជាប់ទៅ Server...', 'info', true]]);
        run('isDatabaseConnected = true; renderConnectionStatus();');
        expect(shown()).toEqual([['✅ ចូលប្រព័ន្ធជោគជ័យ — ភ្ជាប់ Server រួចរាល់', 'success', true]]);
        await pass(run('TOAST_LIFETIME_MS') + 300);
        expect(shown()).toEqual([]);
    });
});

describe('កំណែថ្មីរបស់ ZoeKeyGen', () => {
    let worker: EventTarget & { controller: unknown; register: any };
    const update = vi.fn(async () => {});
    const banner = () => document.getElementById('zoeUpdateBanner');
    const open = async (controller: unknown) => {
        worker = Object.assign(new EventTarget(), { controller, register: vi.fn(async () => ({ update })) }) as any;
        nav.serviceWorker = worker;
        update.mockClear();
        stop = start();
        await pass(0);
    };

    it('កំណែថ្មីចាប់ផ្តើមគ្រប់គ្រង ➜ បដាប្រាប់ម្តង · «Refresh» ផ្ទុកឡើងវិញ · «✕» បិទ · ការដំឡើងលើកដំបូងមិនមែនកំណែថ្មី', async () => {
        await open(null);
        expect(worker.register).toHaveBeenCalledWith('./sw.js');
        worker.dispatchEvent(new Event('controllerchange'));
        expect(banner()).toBeNull();
        worker.dispatchEvent(new Event('controllerchange'));
        worker.dispatchEvent(new Event('controllerchange'));
        expect(document.querySelectorAll('.app-update-banner')).toHaveLength(1);
        banner()!.querySelector<HTMLElement>('.app-update-refresh')!.click();
        expect(reload).toHaveBeenCalledOnce();
        banner()!.querySelector<HTMLElement>('.app-update-dismiss')!.click();
        expect(banner()).toBeNull();
    });

    it('ពិនិត្យកំណែថ្មីពេលត្រឡប់មក · មានបណ្តាញវិញ ឬរាល់កន្លះម៉ោង ៖ យ៉ាងញាប់បំផុត ១៥ នាទីម្តង · ក្រៅបណ្តាញមិនសាក', async () => {
        await open({});
        const wake = [() => document.dispatchEvent(new Event('visibilitychange')), () => window.dispatchEvent(new Event('focus')), () => window.dispatchEvent(new Event('online'))];
        wake.forEach((fire) => fire());
        expect(update).not.toHaveBeenCalled();
        for (const [i, fire] of wake.entries()) {
            await pass(15 * 60 * 1000);
            update.mockClear();
            vi.setSystemTime(Date.now() + 16 * 60 * 1000);
            nav.onLine = false;
            fire();
            expect(update, 'offline ' + i).not.toHaveBeenCalled();
            nav.onLine = true;
            fire();
            fire();
            expect(update, 'wake ' + i).toHaveBeenCalledOnce();
        }
        update.mockClear();
        await pass(60 * 60 * 1000);
        expect(update.mock.calls.length).toBe(2);
    });

    it('keyboard បើកក្នុងប្រអប់ ➜ ទំព័រនៅដដែល (មិនលោតឡើង) · ម៉ឺនុយកណ្តុរស្តាំ និង F12 ត្រូវទប់', async () => {
        const viewport = Object.assign(new EventTarget(), {});
        Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
        const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
        const left = vi.spyOn(window.location, 'replace').mockImplementation(() => {});
        await open({});
        run("closeModal('pinSetupModal')");
        scrolled.mockClear();
        viewport.dispatchEvent(new Event('resize'));
        expect(scrolled).not.toHaveBeenCalled();
        run("openModalHelper('extendModal')");
        viewport.dispatchEvent(new Event('resize'));
        expect(scrolled).toHaveBeenCalledWith(0, 0);
        const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
        document.body.dispatchEvent(menu);
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        expect([menu.defaultPrevented, left.mock.calls]).toEqual([true, []]);
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'F12', bubbles: true, cancelable: true }));
        expect(left).toHaveBeenCalledWith('about:blank');
        delete (window as any).visualViewport;
    });
});
