/**
 * ⛔ APK ៖ ព្រឹត្តិការណ៍ពី Android ត្រូវទៅដល់ App ពិត ៖ ចេញពី App (កត់ម៉ោងសម្រាប់សោ) · ត្រឡប់មក (ចាក់សោវិញ · ពិនិត្យវគ្គ) ·
 *    ប៊ូតុងថយក្រោយ (លាក់ App) · ពណ៌រូបតំណាងលើរបារប្រព័ន្ធ (ប្តូរក្រោយការគូរបន្ទាប់ មិនរង់ចាំចលនាចប់ · ផ្ទៃថ្លាមិនរាប់)។
 *    មុខងារនីមួយៗមានតេស្តខ្លួនវា តែដកខ្សែភ្ជាប់ចេញ ➜ `native-check` នៅបៃតង។
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setupNativeShell, STATUS_BAR_SETTLE_MS } from '../../../../../ZoeW/src/app/lifecycle/native-shell';
import { createLifecycleScope } from '../../../../../ZoeW/src/platform/lifecycle-scope';
import { refTo } from '../../../../../ZoeW/src/app/refs';
import * as clock from '../../../../../ZoeW/src/core/clock';
import { securityState, uiState } from '../../../../../ZoeW/src/core/state';
import * as appLock from '../../../../../ZoeW/src/features/app-lock';
import * as appLockScreen from '../../../../../ZoeW/src/features/app-lock-screen';
import * as session from '../../../../../ZoeW/src/features/session';
import { step } from './react-harness';

const native = vi.hoisted(() => ({ events: new Map<string, () => void>(), refuse: false, addListener: vi.fn(), minimizeApp: vi.fn(async () => {}), setStyle: vi.fn(async (_style: { style: string; bar: string }) => {}) }));
vi.mock('@capacitor/app', () => ({ App: native }));
vi.mock('@capacitor/core', () => ({ SystemBars: { setStyle: native.setStyle }, SystemBarsStyle: { Dark: 'DARK', Light: 'LIGHT' }, SystemBarType: { StatusBar: 'status', NavigationBar: 'navigation' } }));

let scope: ReturnType<typeof createLifecycleScope>;
let made: HTMLElement[];
let top: HTMLElement[];
const box = (style: Partial<CSSStyleDeclaration>, parent: HTMLElement = document.body) => {
    const el = document.createElement('div');
    Object.assign(el.style, style);
    parent.append(el);
    made.push(el);
    return el;
};
const styles = (bar: string) => native.setStyle.mock.calls.map(([asked]) => asked).filter((asked) => asked.bar === bar).map((asked) => asked.style);
const start = async () => {
    setupNativeShell(scope);
    await vi.waitFor(() => expect(native.setStyle).toHaveBeenCalledTimes(2));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
};

beforeEach(() => {
    (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
    native.events.clear();
    native.addListener.mockReset().mockImplementation(async (name: string, run: () => void) => {
        if (native.refuse) throw new Error('bridge unavailable');
        native.events.set(name, run);
        return { remove: async () => { native.events.delete(name); } };
    });
    native.minimizeApp.mockClear();
    native.setStyle.mockClear();
    native.refuse = false;
    made = [];
    const page = box({ backgroundColor: 'rgb(255, 255, 255)' });
    top = [page];
    refTo('safeAreaProbe')(box({ paddingTop: '24px', paddingBottom: '48px' }));
    (document as any).elementsFromPoint = (_x: number, y: number) => (y < 100 ? top : [page]);
    securityState.appIsLocked = false;
    step(() => { uiState.currentAppPage = 'data'; uiState.drawerOpen = false; uiState.modalDisplay = {}; });
    scope = createLifecycleScope();
});
afterEach(() => {
    vi.useRealTimers();
    scope.dispose();
    step(() => { uiState.drawerOpen = false; });
    refTo('safeAreaProbe')(null);
    made.forEach((el) => el.remove());
    delete (document as any).elementsFromPoint;
    delete (window as any).Capacitor;
    delete (window as any).ZoeErrors;
    vi.restoreAllMocks();
});

it('ចេញពី App ➜ កត់ម៉ោងសម្រាប់សោ · ត្រឡប់មក ➜ ចាក់សោវិញ និងពិនិត្យវគ្គ · ថយក្រោយនៅទំព័រដើម ➜ លាក់ App', async () => {
    const away = vi.spyOn(appLockScreen, 'noteAppLockAway').mockImplementation(() => {});
    const back = vi.spyOn(appLock, 'relockAppAfterAway').mockImplementation(() => {});
    const expiry = vi.spyOn(session, 'runSessionExpiryCheck').mockImplementation((() => {}) as any);
    const probe = vi.spyOn(clock, 'setServerClockSuspensionProbe');
    await start();
    expect(probe).toHaveBeenLastCalledWith(expect.any(Function));
    native.events.get('pause')!();
    expect([away.mock.calls.length, back.mock.calls.length, expiry.mock.calls.length]).toEqual([1, 0, 0]);
    native.events.get('resume')!();
    expect([away.mock.calls.length, back.mock.calls.length, expiry.mock.calls.length]).toEqual([1, 1, 1]);
    native.events.get('backButton')!();
    expect(native.minimizeApp).toHaveBeenCalledTimes(1);
    const old = [...native.events.values()];
    scope.dispose();
    expect(probe).toHaveBeenLastCalledWith(null);
    old.forEach((run) => run());
    expect([away.mock.calls.length, back.mock.calls.length, expiry.mock.calls.length, native.minimizeApp.mock.calls.length]).toEqual([1, 1, 1, 1]);
});

it('ថយក្រោយ ➜ ត្រឡប់ទៅទំព័រមុន មុនលាក់ App', async () => {
    await start();
    step(() => { uiState.currentAppPage = 'entry'; });
    step(() => native.events.get('backButton')!());
    expect([uiState.currentAppPage, native.minimizeApp.mock.calls.length]).toEqual(['data', 0]);
    step(() => native.events.get('backButton')!());
    expect(native.minimizeApp).toHaveBeenCalledTimes(1);
});

it('ផ្ទាំងងងឹតបើក ➜ រូបតំណាងប្តូរក្រោយការគូរបន្ទាប់ · ចលនាចប់ ➜ វាស់ម្តងទៀត · ស្ថានភាពដដែល ➜ មិនវាស់', async () => {
    await start();
    expect([styles('status'), styles('navigation')]).toEqual([['LIGHT'], ['LIGHT']]);
    const dark = box({ backgroundColor: 'rgb(10, 10, 20)' });
    top = [dark, ...top];
    step(() => { uiState.drawerOpen = true; });
    vi.advanceTimersByTime(40);
    expect(40).toBeLessThan(STATUS_BAR_SETTLE_MS);
    expect([styles('status'), styles('navigation')]).toEqual([['LIGHT', 'DARK'], ['LIGHT']]);
    top = top.slice(1);
    vi.advanceTimersByTime(STATUS_BAR_SETTLE_MS);
    expect(styles('status')).toEqual(['LIGHT', 'DARK', 'LIGHT']);
    top = [dark, ...top];
    step(() => { uiState.currentAppPage = 'entry'; });
    vi.advanceTimersByTime(STATUS_BAR_SETTLE_MS * 3);
    expect(styles('status')).toEqual(['LIGHT', 'DARK', 'LIGHT']);
});

it('ផ្ទៃងងឹតក្នុងផ្ទាំងដែលថ្លាទាំងស្រុង ➜ មិនរាប់ (អ្នកប្រើមិនឃើញវា)', async () => {
    await start();
    const veil = box({ opacity: '0' });
    top = [box({ backgroundColor: 'rgb(0, 0, 0)' }, box({}, veil)), ...top];
    step(() => { uiState.drawerOpen = true; });
    vi.advanceTimersByTime(STATUS_BAR_SETTLE_MS * 2);
    expect(styles('status')).toEqual(['LIGHT']);
    veil.style.opacity = '1';
    step(() => { uiState.drawerOpen = false; });
    vi.advanceTimersByTime(STATUS_BAR_SETTLE_MS * 2);
    expect(styles('status')).toEqual(['LIGHT', 'DARK']);
});

it('App ឈប់ពេលកំពុងរង់ចាំវាស់ ➜ នាឡិកាត្រូវបោះបង់ · គ្មានអ្វីនៅសល់', async () => {
    await start();
    step(() => { uiState.drawerOpen = true; });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    scope.dispose();
    expect(vi.getTimerCount()).toBe(0);
});

it('Android មិនឲ្យចុះឈ្មោះ ➜ រាយការណ៍កំហុស · App នៅដំណើរការ', async () => {
    const capture = vi.fn();
    (window as any).ZoeErrors = { capture };
    native.refuse = true;
    setupNativeShell(scope);
    await vi.waitFor(() => expect(capture).toHaveBeenCalledWith(expect.objectContaining({ message: 'bridge unavailable' }), { context: 'Native shell setup failed' }));
    expect(native.setStyle).not.toHaveBeenCalled();
});
