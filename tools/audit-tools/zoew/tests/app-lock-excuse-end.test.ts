/**
 * ⛔ ការលើកលែងសោ App (`noteAppLockExcuse()`) គ្រប **តែការចាកចេញដែលសកម្មភាពនោះបង្ក** ៖ ប្រអប់សុំសិទ្ធិកាមេរ៉ា ·
 *    ផ្ទាំងស្កេនក្រយៅដៃ · ផ្ទាំងរើសឯកសារ។ សកម្មភាពដែលចប់ដោយគ្មានផ្ទាំងប្រព័ន្ធ (សិទ្ធិមានរួច) មុនកែ ទុកការលើកលែងដដែលដល់
 *    ៦០ វិនាទី ➜ បុគ្គលិកដាក់ App ចុះក្នុងពេលនោះ ហើយត្រឡប់មកវិញប៉ុន្មានម៉ោងក្រោយ App បើកដោយមិនសុំ PIN។
 *    ទិសផ្ទុយ ៖ ការចាកចេញ **ក្នុងពេល** សកម្មភាពកំពុងរង់ចាំ និងការខលដែលចុចខណៈកាមេរ៉ាកំពុងបើក នៅតែមិនចាក់សោ។
 *    អេក្រង់ PIN បញ្ចប់ការលើកលែងទាំងអស់មុនវា (A985) · ការចុចថតរូបតែម្តងអាចចេញ ២ ដង ៖ សំណួរសិទ្ធិ រួច App កាមេរ៉ា (A986)។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { warm, video } = vi.hoisted(() => ({
    warm: vi.fn(),
    video: {
        srcObject: null as any, muted: false, readyState: 4, videoWidth: 640, videoHeight: 480, HAVE_CURRENT_DATA: 2,
        pause: () => {}, play: async () => {}, addEventListener: () => {}, removeEventListener: () => {}
    }
}));
vi.mock('../../../../ZoeW/src/features/lookup-api', async (orig) => ({ ...(await orig<any>()), warmZtoLookupProxyNow: warm }));
vi.mock('../../../../ZoeW/src/platform/native', async (orig) => ({ ...(await orig<any>()), isNativeApp: () => false }));
vi.mock('../../../../ZoeW/src/app/refs', async (orig) => ({ ...(await orig<any>()), videoElement: () => video }));
vi.mock('../../../../ZoeW/src/services/scan-engine', async (orig) => ({ ...(await orig<any>()), scheduleScanFrame: () => {} }));

import { setupAppLockAwayGuard } from '../../../../ZoeW/src/app/behaviors/app-lock-guard';
import { scanState, securityState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { noteAppLockAway, relockAppAfterAway } from '../../../../ZoeW/src/features/app-lock';
import { biometricUnlockPin, isBiometricEnabled, startBiometricEnrollment } from '../../../../ZoeW/src/features/biometric';
import { closeConfigQrScanner, openConfigQrScanner } from '../../../../ZoeW/src/features/config-qr';
import { requestCameraPermission } from '../../../../ZoeW/src/services/camera';
import { stopCurrentStream } from '../../../../ZoeW/src/services/camera-stream';
import { endAppLockExcuse, noteAppLockExcuse } from '../../../../ZoeW/src/services/app-lock-state';

const unlocked = () => Object.assign(securityState, { appIsLocked: false, appLockVeiled: false, appLockAwayNoted: false });
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const tick = () => new Promise((r) => setTimeout(r, 3));

/** ចុច Home រួចបើក App វិញ ➜ `true` = App សុំ PIN */
function leaveAndReturn(): boolean {
    noteAppLockAway();
    relockAppAfterAway();
    const locked = securityState.appIsLocked;
    unlocked();
    return locked;
}

function stream() {
    return { getTracks: () => [{ stop: () => {} }], getVideoTracks: () => [] } as any;
}

function camera(getUserMedia: (...args: any[]) => any) {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
}

function webAuthn(ask: () => void = () => {}) {
    const key = new Uint8Array(32).fill(7);
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    (window as any).PublicKeyCredential = { isUserVerifyingPlatformAuthenticatorAvailable: async () => true };
    Object.defineProperty(navigator, 'credentials', { configurable: true, value: {
        create: async () => { ask(); return { rawId: new Uint8Array([1, 2, 3, 4]).buffer, getClientExtensionResults: () => ({ prf: { enabled: true } }) }; },
        get: async () => { ask(); return { getClientExtensionResults: () => ({ prf: { results: { first: key.buffer } } }) }; }
    } });
}

beforeEach(() => {
    window.localStorage.clear();
    appLocalStore.setItem('zoew_security_pin_hash', 'test-hash');
    appLocalStore.setItem('zoew_app_lock_v1', '1');
    unlocked();
    securityState.appLockExcuseAt = 0;
    vi.stubGlobal('alert', vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

/** ចាក់សោវិញ ➜ App បើកផ្ទាំងស្កេនដោយខ្លួនឯង ⛔ វាត្រូវចប់មុនតេស្តបន្ទាប់ ព្រោះការចងដែលចាប់ផ្តើមខណៈនោះត្រូវរំលង */
const biometricIdle = () => vi.waitFor(() => expect(securityState.biometricUnlockInFlight).toBe(false), { timeout: 4000 });

afterEach(async () => {
    await biometricIdle();
    closeConfigQrScanner();
    stopCurrentStream();
    scanState.isCameraStarting = false;
    delete (navigator as any).mediaDevices;
    delete (navigator as any).credentials;
    delete (window as any).PublicKeyCredential;
    window.localStorage.clear();
    unlocked();
    securityState.appLockExcuseAt = 0;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it('គ្មានសកម្មភាពពិសេស ➜ ចាក់សោ · ខល ➜ មិនចាក់សោតែម្តង', () => {
    expect(leaveAndReturn()).toBe(true);
    noteAppLockExcuse();
    expect(leaveAndReturn()).toBe(false);
    expect(leaveAndReturn()).toBe(true);
});

it('⛔ ការលើកលែងដែលកើតខណៈ App នៅពីក្រោយ (ទាញ APK ចប់) ➜ វាយ PIN រួច ចុច Home វិញ ➜ ចាក់សោ', () => {
    noteAppLockAway();
    noteAppLockExcuse();
    relockAppAfterAway();
    expect(securityState.appIsLocked).toBe(true);
    unlocked();
    expect(leaveAndReturn()).toBe(true);
});

it('ការលើកលែងដែលកើតមុនសញ្ញា «ត្រឡប់មក» របស់ការចេញដែលលើកលែងរួច (សិទ្ធិដំឡើង APK ➜ ផ្ទាំងដំឡើង) ➜ នៅដដែល', () => {
    noteAppLockExcuse();
    noteAppLockAway();
    noteAppLockExcuse();
    relockAppAfterAway();
    expect(securityState.appIsLocked).toBe(false);
    expect(leaveAndReturn()).toBe(false);
});

describe('កាមេរ៉ាទំព័រស្កេន', () => {
    it('⛔ បើករួចដោយគ្មានប្រអប់សិទ្ធិ ➜ ចេញក្នុង ១ នាទី ➜ ត្រឡប់មកវិញ App ចាក់សោ', async () => {
        camera(async () => stream());
        requestCameraPermission();
        await flush();
        expect(scanState.isCameraScanning).toBe(true);
        expect(leaveAndReturn()).toBe(true);
    });

    it('⛔ សិទ្ធិត្រូវបានបដិសេធ ➜ ចាក់សោដដែល', async () => {
        camera(async () => { throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); });
        requestCameraPermission();
        await flush();
        expect(alert).toHaveBeenCalled();
        expect(leaveAndReturn()).toBe(true);
    });

    it('ប្រអប់សិទ្ធិផ្អាក App ខណៈកាមេរ៉ាកំពុងបើក ➜ មិនចាក់សោ · ការចាកចេញបន្ទាប់ ➜ ចាក់សោ', async () => {
        const during: boolean[] = [];
        camera(async () => { during.push(leaveAndReturn()); return stream(); });
        requestCameraPermission();
        await flush();
        expect(during).toEqual([false]);
        expect(leaveAndReturn()).toBe(true);
    });

    it('ចុច «📞 ខល» ខណៈកាមេរ៉ាកំពុងបើក ➜ កាមេរ៉ាបើករួចមិនលុបការលើកលែងរបស់ការខល', async () => {
        let open!: (value: any) => void;
        camera(() => new Promise((yes) => { open = yes; }));
        requestCameraPermission();
        await tick();
        noteAppLockExcuse();
        open(stream());
        await flush();
        expect(leaveAndReturn()).toBe(false);
        expect(leaveAndReturn()).toBe(true);
    });

    it('ចុចបើកកាមេរ៉ាស្ទួនខណៈកំពុងបើក ➜ គ្មានការលើកលែងសល់', async () => {
        let open!: (value: any) => void;
        camera(() => new Promise((yes) => { open = yes; }));
        requestCameraPermission();
        await tick();
        requestCameraPermission();
        open(stream());
        await flush();
        expect(leaveAndReturn()).toBe(true);
    });
});

describe('កាមេរ៉ា QR Setup Link', () => {
    beforeEach(() => { (globalThis as any).ZXingWASM = { readBarcodes: async () => [] }; });
    afterEach(() => { delete (globalThis as any).ZXingWASM; });

    for (const refused of [false, true]) {
        it('⛔ ' + (refused ? 'បដិសេធ' : 'បើករួច') + ' ➜ ចាក់សោដដែល', async () => {
            const open = vi.fn(async () => { if (refused) throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); return stream(); });
            camera(open);
            await openConfigQrScanner();
            await flush();
            expect(open).toHaveBeenCalledOnce();
            expect(leaveAndReturn()).toBe(true);
        });
    }
});

describe('ក្រយៅដៃ ឬមុខ', () => {
    it('⛔ ចង និងដោះសោរួច (ផ្ទាំងស្កេនមិនបានផ្អាក App) ➜ ចេញក្នុង ១ នាទី ➜ ចាក់សោ', async () => {
        webAuthn();
        await startBiometricEnrollment('482915');
        expect(isBiometricEnabled()).toBe(true);
        expect(leaveAndReturn()).toBe(true);
        await flush();
        expect(await biometricUnlockPin()).toBe('482915');
        noteAppLockAway();
        expect(securityState.appLockVeiled).toBe(true);
    });

    it('⛔ ឧបករណ៍គ្មានក្រយៅដៃ ឬមុខ ➜ ចាក់សោដដែល', async () => {
        await startBiometricEnrollment('482915');
        expect(isBiometricEnabled()).toBe(false);
        expect(leaveAndReturn()).toBe(true);
    });

    it('ផ្ទាំងស្កេនផ្អាក App ➜ មិនចាក់សោ', async () => {
        const during: boolean[] = [];
        webAuthn(() => { during.push(leaveAndReturn()); });
        await startBiometricEnrollment('482915');
        expect(during[0]).toBe(false);
    });
});

describe('រើសឯកសារ ឬរូប', () => {
    let input: HTMLInputElement;
    beforeEach(() => {
        setupAppLockAwayGuard();
        input = Object.assign(document.createElement('input'), { type: 'file' });
        document.body.appendChild(input);
    });
    afterEach(() => { input.remove(); });

    it('ផ្ទាំងរើសឯកសារបាំង App ➜ មិនចាក់សោ', () => {
        input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(leaveAndReturn()).toBe(false);
    });

    for (const end of ['change', 'cancel']) {
        it('⛔ ' + (end === 'change' ? 'រើសរួច' : 'បោះបង់') + ' (iPhone មិនបាំង App) ➜ ចាក់សោដដែល', () => {
            input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            input.dispatchEvent(new Event(end, { bubbles: true }));
            expect(leaveAndReturn()).toBe(true);
        });
    }

    describe('ថតរូប (`capture`) ៖ សំណួរសិទ្ធិកាមេរ៉ា រួច App កាមេរ៉ា = ចេញ ២ ដងក្នុងការចុចតែម្តង', () => {
        beforeEach(() => { input.setAttribute('capture', 'environment'); });

        it('ទាំង ២ ដង ➜ មិនចាក់សោ · ដងទី ៣ ➜ ចាក់សោ', () => {
            input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            expect([leaveAndReturn(), leaveAndReturn(), leaveAndReturn()]).toEqual([false, false, true]);
        });

        for (const end of ['change', 'cancel']) {
            for (const trips of [1, 2]) {
                it('⛔ ' + (end === 'change' ? 'ថតរួច' : 'បោះបង់') + ' ក្រោយចេញ ' + trips + ' ដង ➜ ការចាកចេញបន្ទាប់ចាក់សោ', () => {
                    input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                    for (let i = 0; i < trips; i++) expect(leaveAndReturn()).toBe(false);
                    input.dispatchEvent(new Event(end, { bubbles: true }));
                    expect(leaveAndReturn()).toBe(true);
                });
            }
        }

        it('⛔ នៅលើសំណួរសិទ្ធិយូរហួស ➜ ចាក់សោ ហើយការចាកចេញក្រោយ PIN ក៏ចាក់សោ', () => {
            const clock = vi.spyOn(Date, 'now');
            const start = 1_800_000_000_000;
            clock.mockReturnValue(start);
            input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            noteAppLockAway();
            clock.mockReturnValue(start + 6 * 60000);
            relockAppAfterAway();
            expect(securityState.appIsLocked).toBe(true);
            unlocked();
            expect(leaveAndReturn()).toBe(true);
        });

        it('ទីតាំងថ្មីមកដល់ខណៈសំណួរសិទ្ធិកំពុងបើក (គ្មានត្រារបស់ខ្លួន) ➜ App កាមេរ៉ានៅតែមិនចាក់សោ', () => {
            input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            noteAppLockAway();
            endAppLockExcuse(0);
            relockAppAfterAway();
            expect(securityState.appIsLocked).toBe(false);
            expect(leaveAndReturn()).toBe(false);
        });

        it('⛔ ការខលក្រោយនោះ ➜ លើកលែងតែម្តងដដែល', () => {
            input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            noteAppLockExcuse();
            expect([leaveAndReturn(), leaveAndReturn()]).toEqual([false, true]);
        });
    });

    it('⛔ រើសពី Gallery (គ្មាន `capture`) ➜ លើកលែងតែម្តង', () => {
        input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect([leaveAndReturn(), leaveAndReturn()]).toEqual([false, true]);
    });

    it('ប្រអប់អក្សរធម្មតាផ្លាស់ប្តូរ ➜ មិនប៉ះការលើកលែងរបស់ការខល', () => {
        const text = document.body.appendChild(document.createElement('input'));
        noteAppLockExcuse();
        text.dispatchEvent(new Event('change', { bubbles: true }));
        text.remove();
        expect(leaveAndReturn()).toBe(false);
    });
});
