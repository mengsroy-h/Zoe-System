/**
 * ⛔ «🔒 ចាក់សោពេលបើក App» ត្រូវចាំថាអ្នកប្រើបានចេញពី App **ទោះទំព័រស្លាប់នៅពីក្រោយ** ៖ ទូរស័ព្ទដែលខ្វះ memory បិទទំព័ររបស់ PWA
 *    ដោយគ្មានព្រឹត្តិការណ៍ណាមួយ ហើយ `sessionStorage` នៅដដែល ➜ ពេលបើកវិញ ទង់ `zoew_app_unlocked` ធ្វើឲ្យ App បើកដោយមិនសុំ PIN (A943)។
 *    ការលើកលែង (ខល · រើសឯកសារ · Print) គ្របតែការចាកចេញខ្លី ៖ ទុកទូរស័ព្ទចោល ៤០ នាទីក្រោយការខល ➜ ត្រូវសុំ PIN (A944)។
 *    ទិសផ្ទុយ ៖ ទាញចុះដើម្បី Refresh · App គាំងខណៈកំពុងប្រើ · ការខលធម្មតា ➜ មិនសុំ PIN។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { scan } = vi.hoisted(() => ({ scan: vi.fn(async () => null) }));
vi.mock('../../../../ZoeW/src/features/biometric', async (orig) => ({ ...(await orig<any>()), biometricUnlockPin: scan }));

import { securityState } from '../../../../ZoeW/src/core/state';
import { appLocalStore, appSessionStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { hideAppLockScreen, initAppLock } from '../../../../ZoeW/src/features/app-lock';
import { clearSensitiveModalFields } from '../../../../ZoeW/src/features/session';
import { noteAppLockExcuse } from '../../../../ZoeW/src/services/app-lock-state';

const MINUTE = 60000;
let now = 0;
let away = false;
let listeners: Array<[EventTarget, string, any, any]> = [];

const memoryIsFresh = () => Object.assign(securityState, { appIsLocked: false, appLockVeiled: false, appLockAwayNoted: false, appLockExcuseAt: 0, appLockBusy: false, biometricUnlockInFlight: false });
const forgetListeners = () => { listeners.forEach(([target, type, fn, options]) => target.removeEventListener(type, fn, options)); listeners = []; };
const locked = () => securityState.appIsLocked;
const flag = () => appSessionStore!.getItem('zoew_app_unlocked');
const later = (ms: number) => { now += ms; };

/** ទំព័រថ្មី ៖ memory ទទេ · `sessionStorage` នៅដដែល */
function boot() {
    forgetListeners();
    memoryIsFresh();
    viewState.appLockOpen = false;
    initAppLock();
}
function hide() { away = true; document.dispatchEvent(new Event('visibilitychange')); }
function show() { away = false; document.dispatchEvent(new Event('visibilitychange')); }
/** ទំព័រត្រូវដោះចេញ (Refresh · បិទ tab) ៖ `pagehide` មុន `visibilitychange` ដូច browser ពិត */
function unload() { window.dispatchEvent(new Event('pagehide')); hide(); away = false; }
/** ទូរស័ព្ទសម្លាប់ទំព័រ ៖ គ្មានព្រឹត្តិការណ៍ណាបន្ថែមទេ */
function killed() { away = false; }

beforeEach(() => {
    now = 1_800_000_000_000;
    away = false;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => away);
    for (const target of [document, window] as EventTarget[]) {
        const listen = target.addEventListener.bind(target);
        vi.spyOn(target, 'addEventListener').mockImplementation((type: any, fn: any, options: any) => { listeners.push([target, type, fn, options]); listen(type, fn, options); });
    }
    window.localStorage.clear();
    window.sessionStorage.clear();
    appLocalStore!.setItem('zoew_security_pin_hash', 'test-hash');
    appLocalStore!.setItem('zoew_app_lock_v1', '1');
    appSessionStore!.setItem('zoew_app_unlocked', '1');
    scan.mockClear();
    boot();
});

afterEach(() => {
    forgetListeners();
    memoryIsFresh();
    viewState.appLockOpen = false;
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
});

describe('A943 ៖ ទំព័រស្លាប់នៅពីក្រោយ ➜ ត្រឡប់មកវិញត្រូវវាយ PIN', () => {
    it.each([['១ វិនាទី', 1000], ['៣០ នាទី', 30 * MINUTE]])('⛔ ចេញពី App · ទូរស័ព្ទបិទទំព័រ · បើកវិញក្រោយ %s ➜ PIN', (_name, ms) => {
        expect(locked()).toBe(false);
        hide(); later(ms); killed(); boot();
        expect([locked(), viewState.appLockOpen, flag()]).toEqual([true, true, null]);
    });

    it('⛔ ដោះសោរួច ចេញម្តងទៀត ហើយទំព័រស្លាប់ម្តងទៀត ➜ PIN ម្តងទៀត', () => {
        hide(); killed(); boot();
        expect(locked()).toBe(true);
        memoryIsFresh(); appSessionStore!.setItem('zoew_app_unlocked', '1');
        hide(); killed(); boot();
        expect(locked()).toBe(true);
    });

    it('ទាញចុះដើម្បី Refresh (ទោះបណ្តាញយឺត) ➜ មិនសុំ PIN', () => {
        for (const ms of [0, 900, 20000, 59000]) { unload(); later(ms); boot(); expect([ms, locked(), flag()]).toEqual([ms, false, '1']); }
    });

    it('⛔ បិទ tab ហើយបើក tab ដែលបិទនោះវិញក្រោយ ១០ នាទី ➜ PIN', () => {
        unload(); later(10 * MINUTE); boot();
        expect([locked(), flag()]).toEqual([true, null]);
    });

    it('App ផ្ទុកឡើងវិញដោយខ្លួនឯងខណៈអ្នកប្រើនៅក្រៅ ➜ នៅតែសុំ PIN', () => {
        hide(); later(5000); window.dispatchEvent(new Event('pagehide')); later(1000); boot();
        expect(locked()).toBe(true);
    });

    it('ទំព័រគាំងខណៈកំពុងប្រើ (មិនបានចេញ) ➜ មិនសុំ PIN ៖ សញ្ញានៃការចេញមុនៗ ឬ Refresh មុនៗ មិនរាប់', () => {
        later(3 * 60 * MINUTE); boot();
        expect(locked()).toBe(false);
        unload(); later(1000); boot(); later(3 * 60 * MINUTE); boot();
        expect(locked()).toBe(false);
        noteAppLockExcuse(); hide(); later(MINUTE); show(); later(3 * 60 * MINUTE); boot();
        expect(locked()).toBe(false);
    });

    it('កុងតាក់សោបិទ ឬគ្មាន PIN ➜ ចេញ ហើយទំព័រស្លាប់ ➜ App បើកធម្មតា', () => {
        appLocalStore!.setItem('zoew_app_lock_v1', '0');
        hide(); later(40 * MINUTE); killed(); boot();
        expect([locked(), flag()]).toEqual([false, '1']);
        appLocalStore!.setItem('zoew_app_lock_v1', '1');
        hide(); killed(); appLocalStore!.removeItem('zoew_security_pin_hash'); boot();
        expect([locked(), flag()]).toEqual([false, '1']);
    });

    it('ទំព័រចាស់ត្រឡប់មកពី Back/Forward cache ➜ សុំ PIN ម្តង ហើយការចេញបន្ទាប់នៅតែបាំង', () => {
        window.dispatchEvent(new Event('pagehide')); hide(); away = false;
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        expect([locked(), securityState.appLockVeiled]).toEqual([true, false]);
        memoryIsFresh();
        hide();
        expect(securityState.appLockVeiled).toBe(true);
    });
});

describe('A944 ៖ ការលើកលែង (ខល · រើសឯកសារ · Print) គ្របតែការចាកចេញខ្លី', () => {
    const leaveForCall = () => { noteAppLockExcuse(); later(700); hide(); };

    it.each([['នៅក្នុង App', false], ['ទំព័រស្លាប់', true]])('ការខល ៤ នាទី ៥៥ វិនាទី ➜ មិនសុំ PIN (%s)', (_name, dies) => {
        leaveForCall();
        expect([locked(), securityState.appLockVeiled]).toEqual([false, false]);
        later(5 * MINUTE - 5000);
        if (dies) { killed(); boot(); } else show();
        expect([locked(), flag()]).toEqual([false, '1']);
        expect(scan).not.toHaveBeenCalled();
    });

    it.each([['នៅក្នុង App', false], ['ទំព័រស្លាប់', true]])('⛔ ខល រួចទុកទូរស័ព្ទចោល ៤០ នាទី ➜ PIN (%s)', (_name, dies) => {
        leaveForCall(); later(40 * MINUTE);
        if (dies) { killed(); boot(); } else show();
        expect([locked(), viewState.appLockOpen, flag()]).toEqual([true, true, null]);
    });

    it('⛔ ព្រំដែន ៥ នាទីរាប់ពីពេលចេញ មិនមែនពីពេលចុចខល ហើយការចេញបន្ទាប់ដោយគ្មានការខល ➜ PIN ដដែល', () => {
        noteAppLockExcuse(); later(50000); hide(); later(4 * MINUTE + 55000); show();
        expect(locked()).toBe(false);
        hide(); show();
        expect(locked()).toBe(true);
    });

    it('⛔ ជីវមាត្របើករួច ➜ ត្រឡប់មកក្រោយ ៤០ នាទី App បើកផ្ទាំងស្កេនឯង ដូចការចេញធម្មតា', () => {
        appLocalStore!.setItem('zoew_biometric_unlock_v1', JSON.stringify({ credentialId: 'abc', mode: 'prf', wrapped: { iv: 'aXY=', data: 'ZGF0YQ==' } }));
        leaveForCall(); later(40 * MINUTE); show();
        expect(locked()).toBe(true);
        expect(scan).toHaveBeenCalledTimes(1);
    });

    it('⛔ នាឡិកាទូរស័ព្ទថយក្រោយខណៈនៅក្រៅ ➜ PIN (មិនដឹងថាបាត់ប៉ុន្មាន)', () => {
        leaveForCall(); later(-3 * 60 * MINUTE); show();
        expect(locked()).toBe(true);
    });

    it('⛔ ទំព័រផ្ទុកឡើងវិញដោយខ្លួនឯងក្នុងពេលខល (នៅពីក្រោយ) ➜ ការចេញនោះនៅតែរាប់ដល់ពេលត្រឡប់មក', () => {
        leaveForCall(); later(MINUTE); boot();
        expect(locked()).toBe(false);
        later(39 * MINUTE); show();
        expect(locked()).toBe(true);
    });

    it('សោត្រូវបិទនៅ tab ផ្សេងខណៈខល ➜ មិនសុំ PIN', () => {
        leaveForCall(); appLocalStore!.setItem('zoew_app_lock_v1', '0'); later(40 * MINUTE); show();
        expect(locked()).toBe(false);
    });

    it.each([['ការចេញធម្មតា', false], ['ការខល', true]])('⛔ វគ្គផុត ឬត្រូវចាកចេញខណៈនៅក្រៅ ➜ ត្រឡប់មកឃើញទំព័រចូល មិនមែនអេក្រង់សោពីលើវា (%s)', (_name, call) => {
        if (call) noteAppLockExcuse();
        hide(); later(40 * MINUTE); hideAppLockScreen(); show();
        expect([locked(), viewState.appLockOpen]).toEqual([false, false]);
        noteAppLockExcuse(); hide(); later(40 * MINUTE); clearSensitiveModalFields(); show();
        expect([locked(), viewState.appLockOpen]).toEqual([false, false]);
    });

    it('App ចាក់សោស្រាប់ ➜ ចេញចូល មិនបើកផ្ទាំងស្កេនក្រយៅដៃម្តងហើយម្តងទៀត', () => {
        hide(); show();
        expect(locked()).toBe(true);
        appLocalStore!.setItem('zoew_biometric_unlock_v1', JSON.stringify({ credentialId: 'abc', mode: 'prf', wrapped: { iv: 'aXY=', data: 'ZGF0YQ==' } }));
        scan.mockClear();
        hide(); later(40 * MINUTE); show();
        noteAppLockExcuse(); hide(); later(40 * MINUTE); show();
        expect(scan).not.toHaveBeenCalled();
        expect(locked()).toBe(true);
    });
});
