import { afterEach, describe, expect, it, vi } from 'vitest';
import { elementOf, refWithNative } from '../../../../ZoeW/src/app/refs';
import { useStore, useStoreValue } from '../../../../ZoeW/src/app/hooks/useStore';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { ENTRY_SCAN_MODE_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { createStore, setImmediateCommit } from '../../../../ZoeW/src/core/store';
import { sessionUserActionAllowed } from '../../../../ZoeW/src/core/session-verification';
import { commitNow } from '../../../../ZoeW/src/app/flush';
import { byId, mount, step, unmount } from './native/react-harness';

// ខ្សែភ្ជាប់រវាង store និងអេក្រង់ ៖ ផ្ទាំងដែលបិទលែងស្តាប់ · តម្លៃដដែលមិនគូរ · វាលបន្ទាន់ចុះ DOM ភ្លាម។
afterEach(() => { unmount(); setImmediateCommit(commitNow); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('ការស្តាប់ store', () => {
    it('ផ្ទាំងបិទ ➜ ឈប់ស្តាប់គ្រប់ store ដែលវាប្រើ', () => {
        const live = new Set<string>();
        const watched = (name: string) => {
            const store = createStore(name, { count: 0 }), subscribe = store.subscribe;
            return Object.assign(Object.create(null), { ...store, subscribe: (fn: () => void) => { const off = subscribe(fn); live.add(name); return () => { live.delete(name); off(); }; } });
        };
        const one = watched('one'), two = watched('two');
        const Both = () => { useStore(one, two); return null; };
        mount(<Both />);
        expect([...live]).toEqual(['one', 'two']);
        unmount();
        expect([...live]).toEqual([]);
    });

    it('តម្លៃសាមញ្ញដដែល ➜ មិនគូរឡើងវិញ · បញ្ជីដែលកែនៅនឹងកន្លែង ➜ គូរ', () => {
        const store = createStore('draws', { open: false, noise: 0, rows: ['ក'] as string[] });
        const drawn = { flag: 0, rows: 0 };
        const Flag = () => { drawn.flag++; return <i id="flag">{String(useStoreValue(store, (s) => s.open))}</i>; };
        const Rows = () => { drawn.rows++; return <i id="rows">{useStoreValue(store, (s) => s.rows).join()}</i>; };
        mount(<><Flag /><Rows /></>);
        const first = { ...drawn };
        step(() => { store.noise = 1; store.flush(); });
        expect(drawn.flag).toBe(first.flag);
        step(() => { store.rows.push('ខ'); store.touch(); store.flush(); });
        expect([byId('rows').textContent, drawn.flag]).toEqual(['ក,ខ', first.flag]);
        step(() => { store.open = true; store.flush(); });
        expect([byId('flag').textContent, drawn.flag]).toEqual(['true', first.flag + 1]);
    });

    it('វាលបន្ទាន់ ➜ ចុះអេក្រង់ក្នុង tick ដដែល · វាលស្ងាត់ ➜ មិនដាស់អ្នកស្តាប់ · វាលធម្មតា ➜ រង់ចាំ', async () => {
        const store = createStore('timing', { now: 0, shift: 0, later: 0 });
        const said: string[] = [];
        store.subscribe(() => said.push('ស្តាប់'));
        store.markImmediate(['now']);
        store.markQuiet(['shift'], () => said.push('ស្ងាត់ ' + store.shift));
        setImmediateCommit(() => said.push('ចុះ ' + store.now));
        store.now = 1;
        expect(said).toEqual(['ចុះ 1']);
        store.shift = 7;
        expect(said).toEqual(['ចុះ 1', 'ស្ងាត់ 7']);
        store.later = 1;
        expect(said).toHaveLength(2);
        await Promise.resolve();
        expect(said).toEqual(['ចុះ 1', 'ស្ងាត់ 7', 'ស្តាប់']);
        store.shift = 8;
        await Promise.resolve();
        expect(said.at(-1)).toBe('ស្ងាត់ 8');
    });
});

it('ប្រអប់ដែលស្តាប់ event ដើម ៖ ប្រអប់ថ្មីជំនួស ➜ មួយចុច មួយសកម្មភាព · បិទហើយ ➜ លែងស្តាប់', () => {
    const fired = vi.fn();
    const bind = refWithNative('customLockerInput', 'cancel', fired);
    expect(refWithNative('customLockerInput', 'cancel', vi.fn())).toBe(bind);
    const cancel = (el: HTMLElement) => el.dispatchEvent(new Event('cancel'));
    const old = document.createElement('input'), next = document.createElement('input');
    bind(old); bind(old);
    expect(elementOf('customLockerInput')).toBe(old);
    cancel(old);
    expect(fired).toHaveBeenCalledTimes(1);
    bind(next);
    cancel(old); cancel(next);
    expect(fired).toHaveBeenCalledTimes(2);
    bind(null);
    cancel(next);
    expect([fired.mock.calls.length, elementOf('customLockerInput')]).toEqual([2, null]);
});

it('បើក App ៖ របៀបស្កេនចុងក្រោយនៅដដែល · តម្លៃមិនស្គាល់ ➜ របៀបកញ្ចប់', async () => {
    for (const [saved, mode] of [['locker', 'locker'], ['phone', 'phone'], ['parcel', 'parcel'], ['គ្មាន', 'parcel'], [null, 'parcel']] as const) {
        appLocalStore.clear();
        if (saved) appLocalStore.setItem(ENTRY_SCAN_MODE_KEY, saved);
        vi.resetModules();
        expect((await import('../../../../ZoeW/src/core/state')).uiState.entryScanMode, String(saved)).toBe(mode);
    }
    appLocalStore.clear();
});

it('ចាកចេញរួចលើឧបករណ៍នេះ ទោះ server មិនទាន់ដឹង ➜ អនុញ្ញាតតែការចូល · ចុះឈ្មោះ · ចាកចេញ', () => {
    const saved = [firebaseState.auth, firebaseState.sessionExpiryCheck, firebaseState.serverClockTrusted] as const;
    Object.assign(firebaseState, { auth: { currentUser: { uid: 'left' } }, sessionExpiryCheck: 'signed-out', serverClockTrusted: true });
    const allowed = ['submitLoginForm', 'openRegisterForm', 'openResetPasswordForm', 'backToLoginForm', 'confirmLogout', 'forgetAppLockPin', 'promptManualAdjust', 'drawerTrashFlow', 'submitAppLockForm'].filter((name) => sessionUserActionAllowed(name));
    [firebaseState.auth, firebaseState.sessionExpiryCheck, firebaseState.serverClockTrusted] = saved as any;
    expect(allowed).toEqual(['submitLoginForm', 'openRegisterForm', 'openResetPasswordForm', 'backToLoginForm', 'confirmLogout', 'forgetAppLockPin']);
});

describe('ញ័រទូរស័ព្ទ', () => {
    it('web ៖ ចុចញ័រខ្លី ស្កេនញ័រវែង · ឧបករណ៍គ្មានញ័រ ➜ ស្ងាត់ មិនគាំង', async () => {
        const { hapticScan, hapticTick } = await import('../../../../ZoeW/src/platform/haptics');
        const vibrate = vi.fn(() => true);
        vi.stubGlobal('navigator', { ...navigator, vibrate });
        hapticTick(); hapticScan();
        expect(vibrate.mock.calls).toEqual([[10], [60]]);
        vi.stubGlobal('navigator', { ...navigator, vibrate: () => { throw new Error('blocked'); } });
        expect(() => hapticTick()).not.toThrow();
        vi.stubGlobal('navigator', { ...navigator, vibrate: undefined });
        expect(() => hapticScan()).not.toThrow();
    });

    it('Android ៖ ប្រើម៉ូទ័រញ័ររបស់ទូរស័ព្ទ ខ្សោយពេលចុច ខ្លាំងពេលស្កេន', async () => {
        const impact = vi.fn(async () => {});
        vi.doMock('@capacitor/haptics', () => ({ Haptics: { impact }, ImpactStyle: { Heavy: 'HEAVY', Light: 'LIGHT' } }));
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        try {
            const { hapticScan, hapticTick } = await import('../../../../ZoeW/src/platform/haptics');
            hapticTick();
            await vi.waitFor(() => expect(impact).toHaveBeenCalledWith({ style: 'LIGHT' }));
            hapticScan();
            await vi.waitFor(() => expect(impact).toHaveBeenLastCalledWith({ style: 'HEAVY' }));
        } finally { delete (window as any).Capacitor; vi.doUnmock('@capacitor/haptics'); }
    });
});
