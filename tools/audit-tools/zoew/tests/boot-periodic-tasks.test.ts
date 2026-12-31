/**
 * ⛔ កិច្ចការដែល App រត់ខ្លួនឯង (រៀងរាល់នាទី · ពេលត្រឡប់មក App) ៖ សម្អាតតាមម៉ោង · បន្តការសរសេរដែលដាច់ · ពិនិត្យវគ្គ និងអាជ្ញាប័ណ្ណ។
 *    មុខងារនីមួយៗមានតេស្តខ្លួនវា តែដកការហៅមួយចេញពី boot ➜ គ្មានអ្វីក្រហម ហើយកិច្ចការនោះឈប់រត់ស្ងាត់ៗ។
 *    ⛔ វាស់ឈ្មោះ (set) មិនមែនចំនួន · នាឡិការត់ពេល App លាក់ដែរ · ត្រឡប់មក App ➜ រត់ភ្លាម មិនរង់ចាំនាទីបន្ទាប់។
 *    ព្រឹត្តិការណ៍ដែលមកតែម្តង ៖ អ៊ីនធឺណិតមកវិញ · តំណអញ្ជើញថ្មី · ម៉ាស៊ីនស្កេនដែលផ្ទុកយឺត (រង់ចាំ ១៥ វិ. ហើយប្រាប់) · សោ Lookup ដែលស្តារបាន។
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bootApplication } from '../../../../ZoeW/src/app/lifecycle/boot';
import { createLifecycleScope } from '../../../../ZoeW/src/platform/lifecycle-scope';
import { scanState, uiState } from '../../../../ZoeW/src/core/state';
import { CUSTOMER_TABLE_CACHE_MS } from '../../../../ZoeW/src/features/customer-table-timing';
import { LICENSE_RECHECK_INTERVAL_MS } from '../../../../ZoeW/src/features/license';
import { NOTIFY_FEED_INTERVAL_MS } from '../../../../ZoeW/src/features/notifications';
import { NATIVE_SCAN_FORMAT_NAMES } from '../../../../ZoeW/src/services/scan-engine';
import * as toast from '../../../../ZoeW/src/ui/toast';

const ran = vi.hoisted(() => ({ names: [] as string[], once: '', engineReady: false, lookupKey: Promise.resolve(false) as Promise<boolean> }));
const spied = vi.hoisted(() => (names: string) => async (load: () => Promise<any>) => ({ ...(await load()),
    ...Object.fromEntries(names.split(' ').map((name) => [name, () => { ran.names.push(name); }])) }));
vi.mock('../../../../ZoeW/src/platform/lifecycle-scope', async (load) => ({ ...(await load<any>()), oncePerPage: (key: string, run: () => void) => { if (key === ran.once) run(); } }));
vi.mock('../../../../ZoeW/src/app/lifecycle/native-shell', () => ({ setupNativeShell: () => {} }));
vi.mock('../../../../ZoeW/src/features/palm-sign-outbox', spied('setupPalmSignOutbox'));
vi.mock('../../../../ZoeW/src/services/crypto', async (load) => ({ ...(await load<any>()), restoreLookupSecretKey: () => ran.lookupKey }));
vi.mock('../../../../ZoeW/src/services/connection', async (load) => ({ ...(await spied('probeDatabaseLivenessIfIdle')(load)), setupConnectionRecovery: () => () => {} }));
vi.mock('../../../../ZoeW/src/services/scan-engine', async (load) => ({ ...(await spied('initScanEngine upgradeNativeDetectorForQr')(load)), scanEngineReady: () => ran.engineReady }));
vi.mock('../../../../ZoeW/src/features/license-invitations', spied('routeLicenseInvitation resumeLicenseInvitation cancelLicenseInvitation'));
vi.mock('../../../../ZoeW/src/domain/cleanup', spied('runScheduledCleanup'));
vi.mock('../../../../ZoeW/src/domain/cleanup-recovery', spied('resumeInterruptedCleanups'));
vi.mock('../../../../ZoeW/src/services/scan-operation', spied('resumePendingScanOperations'));
vi.mock('../../../../ZoeW/src/services/price-operation', spied('resumePriceOperations'));
vi.mock('../../../../ZoeW/src/features/restore', spied('warnUnfinishedRestores'));
vi.mock('../../../../ZoeW/src/features/landed-receipts', spied('settleLandedReceipts'));
vi.mock('../../../../ZoeW/src/services/zto-shop-sweep', spied('retryZtoShopSweepListener'));
vi.mock('../../../../ZoeW/src/services/zto-trash-mode', spied('retryZtoTrashModeListener'));
vi.mock('../../../../ZoeW/src/services/zto-sweep-lane', spied('retryZtoSweepLaneListener'));
vi.mock('../../../../ZoeW/src/features/customer-table', spied('prefetchCustomerDataTableRowsIfConfigured'));
vi.mock('../../../../ZoeW/src/features/session', spied('runSessionExpiryCheck'));
vi.mock('../../../../ZoeW/src/features/license', spied('runPeriodicLicenseCheck runShopExpiryLicenseCheck'));
vi.mock('../../../../ZoeW/src/features/notifications', spied('notifyPeriodicTick'));
vi.mock('../../../../ZoeW/src/features/push', spied('syncExpirySchedule resyncPush'));
vi.mock('../../../../ZoeW/src/features/shop-device', spied('noteShopDevice'));
vi.mock('../../../../ZoeW/src/features/shop-bound-ui', spied('refreshZtoTrashModeMark refreshShopBoundUi'));
vi.mock('../../../../ZoeW/src/features/zto-status', spied('scheduleZtoStatusSweep'));
vi.mock('../../../../ZoeW/src/features/zto-sync-bar', spied('renderZtoSyncViews'));
vi.mock('../../../../ZoeW/src/features/zto-final-marks', spied('scheduleZtoFinalMarks'));
vi.mock('../../../../ZoeW/src/features/zto-palm-session', spied('refreshZtoPalmSession'));
vi.mock('../../../../ZoeW/src/features/package-count-guard', spied('checkPackageCountGuard'));
vi.mock('../../../../ZoeW/src/features/pickup-self-heal', spied('healPickupMismatches'));
vi.mock('../../../../ZoeW/src/features/lookup-api', spied('warmZtoLookupProxyNow'));
vi.mock('../../../../ZoeW/src/ui/history-refresh', spied('refreshViewsOnNewDay sweepRecallHighlights'));

const BOTH = ['runSessionExpiryCheck', 'sweepRecallHighlights', 'refreshViewsOnNewDay', 'noteShopDevice', 'retryZtoShopSweepListener', 'retryZtoTrashModeListener',
    'retryZtoSweepLaneListener', 'refreshZtoTrashModeMark', 'runScheduledCleanup', 'resumeInterruptedCleanups', 'resumePendingScanOperations', 'resumePriceOperations',
    'scheduleZtoStatusSweep', 'scheduleZtoFinalMarks', 'refreshZtoPalmSession', 'runShopExpiryLicenseCheck'];
const EVERY_MINUTE = [...BOTH, 'probeDatabaseLivenessIfIdle', 'healPickupMismatches', 'checkPackageCountGuard', 'warnUnfinishedRestores', 'settleLandedReceipts'];
const ON_RETURN = [...BOTH, 'notifyPeriodicTick', 'resyncPush', 'syncExpirySchedule'];
const LONGER: Array<[number, string]> = [[CUSTOMER_TABLE_CACHE_MS, 'prefetchCustomerDataTableRowsIfConfigured'], [LICENSE_RECHECK_INTERVAL_MS, 'runPeriodicLicenseCheck'],
    [NOTIFY_FEED_INTERVAL_MS, 'notifyPeriodicTick'], [NOTIFY_FEED_INTERVAL_MS, 'syncExpirySchedule']];
let scope: ReturnType<typeof createLifecycleScope>;
const during = (act: () => void) => { ran.names = []; act(); return [...new Set(ran.names)].sort(); };
const hide = (hidden: boolean) => Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    uiState.currentAppPage = 'data';
    scope = createLifecycleScope();
    bootApplication(scope);
});
afterEach(() => { scope.dispose(); delete (document as any).hidden; delete (window as any).BarcodeDetector; scanState.nativeDetector = null; ran.once = ''; ran.engineReady = false; ran.lookupKey = Promise.resolve(false); vi.useRealTimers(); });

it('រៀងរាល់នាទី ➜ កិច្ចការទាំងអស់រត់ម្តង ទោះ App លាក់ក៏ដោយ · បិទ App ➜ ឈប់', () => {
    hide(true);
    expect(during(() => vi.advanceTimersByTime(59999)), 'មុនដល់មួយនាទី').toEqual([]);
    expect(during(() => vi.advanceTimersByTime(1))).toEqual([...EVERY_MINUTE].sort());
    scope.dispose();
    expect(during(() => vi.advanceTimersByTime(3 * 86400000))).toEqual([]);
});

it('កិច្ចការដែលយឺតជាងនាទី រត់តាមចន្លោះខ្លួនវា', () => {
    for (const [every, name] of LONGER) {
        expect(every, name).toBeGreaterThan(60000);
        let count = 0;
        during(() => { vi.advanceTimersByTime(every); count = ran.names.filter((one) => one === name).length; });
        expect(count, name).toBeGreaterThan(0);
        expect(count, name).toBeLessThanOrEqual(2);
    }
});

it('ត្រឡប់មក App ➜ រត់ភ្លាម · លាក់ App ➜ គ្មាន · នៅទំព័រស្កេន ➜ ត្រៀម Lookup មុន', () => {
    const change = () => during(() => document.dispatchEvent(new Event('visibilitychange')));
    hide(true);
    expect(change()).toEqual([]);
    hide(false);
    expect(change()).toEqual([...ON_RETURN].sort());
    uiState.currentAppPage = 'entry';
    expect(change()).toEqual([...ON_RETURN, 'warmZtoLookupProxyNow'].sort());
});

it('អ៊ីនធឺណិតមកវិញ ➜ បន្តការអញ្ជើញ និងការជូនដំណឹង · តំណថ្មី ➜ បើកការអញ្ជើញ · បិទ App ➜ បោះបង់ការអញ្ជើញ', () => {
    expect(during(() => window.dispatchEvent(new Event('online')))).toEqual(['resumeLicenseInvitation', 'resyncPush']);
    expect(during(() => window.dispatchEvent(new Event('hashchange')))).toEqual(['routeLicenseInvitation']);
    expect(during(() => scope.dispose())).toEqual(['cancelLicenseInvitation']);
    expect(during(() => { window.dispatchEvent(new Event('online')); window.dispatchEvent(new Event('hashchange')); })).toEqual([]);
});

it('ស្តារសោ Lookup បាន ➜ បង្ហាញស្ថានភាព ZTO ហើយពិនិត្យភ្លាម · គ្មានសោ · អានសោមិនបាន · App បិទមុន ➜ មិនធ្វើអ្វី', async () => {
    const after = async (key: Promise<boolean>, close = false) => {
        scope.dispose();
        ran.lookupKey = key;
        ran.names = [];
        scope = createLifecycleScope();
        bootApplication(scope);
        if (close) scope.dispose();
        await new Promise((resolve) => setTimeout(resolve, 0));
        return ran.names.filter((name) => /Zto/.test(name)).sort();
    };
    expect(await after(Promise.resolve(true))).toEqual(['refreshZtoPalmSession', 'renderZtoSyncViews', 'scheduleZtoStatusSweep']);
    expect(await after(Promise.resolve(false))).toEqual([]);
    expect(await after(Promise.reject(new Error('blocked')))).toEqual([]);
    expect(await after(Promise.resolve(true), true)).toEqual([]);
});

function bootScanEngine(detector?: unknown) {
    scope.dispose();
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    if (detector) (window as any).BarcodeDetector = detector;
    const said = vi.spyOn(toast, 'showToast').mockImplementation(() => 0);
    ran.once = 'scan-engine';
    ran.names = [];
    scope = createLifecycleScope();
    bootApplication(scope);
    return { said: () => said.mock.calls.map(([text]) => String(text)), started: () => ran.names.filter((name) => name === 'initScanEngine').length };
}

it('ម៉ាស៊ីនស្កេនផ្ទុកយឺត ➜ រង់ចាំ ហើយចាប់ផ្តើមម្តងគត់ · គ្មានសារខុស', () => {
    const engine = bootScanEngine();
    vi.advanceTimersByTime(9000);
    expect([engine.started(), engine.said()]).toEqual([0, []]);
    ran.engineReady = true;
    vi.advanceTimersByTime(300);
    expect([engine.started(), engine.said()]).toEqual([1, []]);
    vi.advanceTimersByTime(60000);
    expect([engine.started(), engine.said()]).toEqual([1, []]);
});

it('ម៉ាស៊ីនស្កេនមិនមកក្នុង ១៥ វិ. ➜ ប្រាប់ម្តង ហើយឈប់រង់ចាំ', () => {
    const engine = bootScanEngine();
    vi.advanceTimersByTime(14700);
    expect(engine.said()).toEqual([]);
    vi.advanceTimersByTime(600);
    expect(engine.said()).toEqual([expect.stringMatching(/^⚠️ .*ម៉ាស៊ីនស្កេន/)]);
    ran.engineReady = true;
    vi.advanceTimersByTime(60000);
    expect([engine.started(), engine.said().length]).toEqual([0, 1]);
});

it('browser មានម៉ាស៊ីនអាន Barcode ផ្ទាល់ ➜ ប្រើវា · បង្កើតមិនបាន ➜ ប្រើ ZXing ដោយមិនគាំង', () => {
    const made: unknown[] = [];
    bootScanEngine(class { constructor(options: unknown) { made.push(options); } });
    expect(made).toEqual([{ formats: NATIVE_SCAN_FORMAT_NAMES }]);
    expect(scanState.nativeDetector).toBeInstanceOf((window as any).BarcodeDetector);
    expect(ran.names).toContain('upgradeNativeDetectorForQr');
    ran.engineReady = true;
    const engine = bootScanEngine(class { constructor() { throw new Error('refused'); } });
    expect(scanState.nativeDetector).toBeNull();
    expect(engine.started()).toBe(1);
});
