/**
 * Firebase SDK មកពី CDN ៖ បើទាញមិនបាន App ត្រូវសាក host មុន រួចទើប reload · reload មានពិដាន ·
 * SDK មកយឺត ➜ បន្តភ្លាម មិនរង់ចាំពិដាន · ការងារបន្តក្រោយចម្លើយយឺតដែលធ្លាក់ ត្រូវរាយការណ៍។
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { appSessionStore } from '../../../../ZoeW/src/core/storage';
import { FIREBASE_SDK_RELOAD_KEY } from '../../../../ZoeW/src/core/storage-keys';
import {
    FIREBASE_SDK_PROBE_URL, FIREBASE_SDK_RELOAD_MAX, FIREBASE_SDK_RELOAD_MIN_GAP_MS, FIREBASE_SDK_RETRY_MIN_GAP_MS, FIREBASE_SDK_RETRY_STEPS_MS,
    clearFirebaseSdkRetry, firebaseSdkNeedsRefresh, recoverFirebaseSdk, resetFirebaseSdkRetryHealth, retryFirebaseSdkNow, scheduleFirebaseSdkRetry
} from '../../../../ZoeW/src/services/firebase-sdk';
import { armLateCommit, armLateWrite, waitForFirebaseSDK } from '../../../../ZoeW/src/services/network';

vi.mock('../../../../ZoeW/src/services/firebase-init', () => ({ initFirebase: vi.fn() }));

const reload = vi.fn();
let answers: Array<() => Promise<unknown>>;
let probes: any[];

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
    reload.mockReset();
    probes = []; answers = [];
    vi.spyOn(window.location, 'reload').mockImplementation(reload);
    vi.stubGlobal('fetch', vi.fn((url: string, init: any) => {
        probes.push([url, init?.method, init?.credentials]);
        const next = answers.shift();
        return next ? next() : Promise.resolve(new Response(null, { status: 204 }));
    }));
    resetFirebaseSdkRetryHealth();
    delete (window as any).firebaseSDK;
    Object.assign(firebaseState, { firebaseSdkUnavailable: true, firebaseSdkProbeInFlight: false, isDatabaseInitialized: false, isInitializingFirebase: false });
});
afterEach(() => {
    clearFirebaseSdkRetry();
    Object.assign(firebaseState, { firebaseSdkUnavailable: false, firebaseSdkProbeInFlight: false });
    delete (window as any).firebaseSDK;
    vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

it('host ឆ្លើយ ➜ reload ម្តង ហើយរាប់ក្នុង session · reload បន្ទាប់រង់ចាំចន្លោះ · ដល់ពិដាន ➜ ឈប់ reload ហើយសុំឲ្យ Refresh', async () => {
    recoverFirebaseSdk();
    recoverFirebaseSdk();
    expect(probes, 'សាក host ម្តងគត់ពេលកំពុងសាក').toEqual([[FIREBASE_SDK_PROBE_URL, 'HEAD', 'omit']]);
    await vi.advanceTimersByTimeAsync(0);
    expect([reload.mock.calls.length, appSessionStore.getItem(FIREBASE_SDK_RELOAD_KEY)]).toEqual([1, '1']);
    recoverFirebaseSdk();
    await vi.advanceTimersByTimeAsync(0);
    expect(reload, 'មិនទាន់ផុតចន្លោះ').toHaveBeenCalledTimes(1);
    for (let i = 0; i < FIREBASE_SDK_RELOAD_MAX + 2; i++) {
        await vi.advanceTimersByTimeAsync(FIREBASE_SDK_RELOAD_MIN_GAP_MS + 1);
        recoverFirebaseSdk();
        await vi.advanceTimersByTimeAsync(0);
    }
    expect([reload.mock.calls.length, firebaseSdkNeedsRefresh()]).toEqual([FIREBASE_SDK_RELOAD_MAX, true]);
});

it('host មិនឆ្លើយ ➜ មិន reload ទំព័រ · រង់ចាំសាកម្តងទៀត ហើយ reload ពេល host ត្រឡប់មក', async () => {
    answers = [() => Promise.reject(new TypeError('Failed to fetch'))];
    recoverFirebaseSdk();
    await vi.advanceTimersByTimeAsync(0);
    expect([reload.mock.calls.length, firebaseState.firebaseSdkProbeInFlight, !!firebaseState.firebaseSdkRetryTimer]).toEqual([0, false, true]);
    await vi.advanceTimersByTimeAsync(FIREBASE_SDK_RETRY_STEPS_MS[0]);
    expect([probes.length, reload.mock.calls.length]).toEqual([2, 1]);
});

it('អ៊ីនធឺណិតត្រឡប់មកវិញខណៈ App នៅរង់ចាំ SDK ➜ សាក host ហើយ reload ភ្លាម មិនរង់ចាំជណ្ដើរ (A973)', async () => {
    Object.assign(firebaseState, { isInitializingFirebase: true, firebaseSdkRetryAttempt: FIREBASE_SDK_RETRY_STEPS_MS.length });
    retryFirebaseSdkNow();
    await vi.advanceTimersByTimeAsync(0);
    expect([probes.length, reload.mock.calls.length, firebaseState.firebaseSdkRetryAttempt]).toEqual([1, 1, 0]);
});

it.each(['មានផ្ទាំងបើក', 'host មិនទាន់ឆ្លើយ'])('ដូចគ្នា ប៉ុន្តែ%s ➜ មិន reload · ជណ្ដើរចាប់ពីជំហានដំបូង (A973)', async (why) => {
    Object.assign(firebaseState, { isInitializingFirebase: true, firebaseSdkRetryAttempt: FIREBASE_SDK_RETRY_STEPS_MS.length });
    const modal = why === 'មានផ្ទាំងបើក';
    if (modal) uiState.modalDisplay = { configModal: 'flex' };
    else answers = [() => Promise.reject(new TypeError('Failed to fetch'))];
    try {
        retryFirebaseSdkNow();
        await vi.advanceTimersByTimeAsync(0);
        expect([probes.length, reload.mock.calls.length]).toEqual([modal ? 0 : 1, 0]);
        firebaseState.isInitializingFirebase = false; uiState.modalDisplay = {};
        scheduleFirebaseSdkRetry();
        await vi.advanceTimersByTimeAsync(FIREBASE_SDK_RETRY_STEPS_MS[0]);
        expect(reload).toHaveBeenCalledTimes(1);
    } finally { uiState.modalDisplay = {}; }
});

it('ការស្នើ «ឥឡូវនេះ» ញឹកពេក ➜ រង់ចាំចន្លោះអប្បបរមា ហើយសាកដោយខ្លួនឯងម្តង', async () => {
    answers = [() => Promise.reject(new TypeError('Failed to fetch'))];
    retryFirebaseSdkNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(probes).toHaveLength(1);
    clearFirebaseSdkRetry();
    retryFirebaseSdkNow();
    retryFirebaseSdkNow();
    expect(probes, 'មិនសាកភ្លាម').toHaveLength(1);
    await vi.advanceTimersByTimeAsync(FIREBASE_SDK_RETRY_MIN_GAP_MS + 1);
    expect([probes.length, reload.mock.calls.length]).toEqual([2, 1]);
});

it('SDK មកយឺត ➜ បន្តភ្លាមពេល SDK រួចរាល់ · មិនមកសោះ ➜ SDK_UNAVAILABLE នៅពិដាន', async () => {
    const sdk = { ready: true };
    const seen: any[] = [];
    void waitForFirebaseSDK(15000).then((v) => seen.push(v), (e) => seen.push(e.code));
    await vi.advanceTimersByTimeAsync(2000);
    expect(seen).toEqual([]);
    (window as any).firebaseSDK = sdk;
    window.dispatchEvent(new Event('firebasesdkready'));
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual([sdk]);
    delete (window as any).firebaseSDK;
    void waitForFirebaseSDK(15000).then((v) => seen.push(v), (e) => seen.push(e.code));
    await vi.advanceTimersByTimeAsync(15000);
    expect(seen).toEqual([sdk, 'SDK_UNAVAILABLE']);
});

it('ការងារបន្តក្រោយចម្លើយយឺត ធ្លាក់ ➜ រាយការណ៍ពីលុយ/ទិន្នន័យ មិនស្ងាត់', async () => {
    const capture = vi.fn();
    vi.stubGlobal('ZoeErrors', { capture });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const boom = new Error('follow-up failed');
    const fail = () => { throw boom; };
    armLateCommit(Promise.resolve({ committed: true }), fail, null, 'ការដក');
    armLateCommit(Promise.reject(new Error('refused')), vi.fn(), fail, 'ការដក');
    armLateWrite(Promise.resolve(), fail, null, 'ការរក្សាទុក');
    armLateWrite(Promise.reject(new Error('refused')), vi.fn(), fail, 'ការរក្សាទុក');
    await vi.advanceTimersByTimeAsync(0);
    expect(capture.mock.calls).toEqual([
        [boom, { zone: 'money', context: 'armLateCommit ការដក' }], [boom, { zone: 'money', context: 'armLateCommit ការដក' }],
        [boom, { zone: 'data', context: 'armLateWrite ការរក្សាទុក' }], [boom, { zone: 'data', context: 'armLateWrite ការរក្សាទុក' }]
    ]);
});
