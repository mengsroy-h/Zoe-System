import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { firebaseState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import * as clock from '../../../../ZoeW/src/core/clock';
import { acceptServerClockOffset, captureClockOperation, getServerNow, resetServerClock, serverClockIsTrustworthy, setServerClockRefresh } from '../../../../ZoeW/src/core/clock';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { sessionUserActionAllowed, sessionVerificationRequired } from '../../../../ZoeW/src/core/session-verification';
import { retrySessionVerification, runSessionExpiryCheck } from '../../../../ZoeW/src/features/session';
import { AppLockScreen } from '../../../../ZoeW/src/app/components/AppLockScreen';
import { mount, step, unmount } from './native/react-harness';
import { acceptLocalAuthSession } from '../../../../ZoeW/src/services/local-logout-intent';
import { loginBackendScope } from '../../../../ZoeW/src/services/backend-scope';

const START = Date.UTC(2026, 11, 11, 2);
const HOUR = 3600000;
const NAP = 10 * 60000;
let elapsed = 0;
let skew = 0;
let slept = 0;
let fixtureUser = 0;
const turn = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const setProbe = (probe: (() => Promise<number>) | null) => (clock as any).setServerClockSuspensionProbe(probe);
const nap = (ms: number) => { skew += ms; slept += ms; };
const card = () => document.querySelector('[data-session-verification]');

function sample() {
    firebaseState.isDatabaseConnected = true;
    expect(acceptServerClockOffset(-skew, { epochMs: START + elapsed, monotonicMs: 100 + elapsed, wallMs: START + elapsed + skew } as any, false)).toBe(true);
}

beforeEach(() => {
    elapsed = 0; skew = 0; slept = 5000;
    vi.spyOn(Date, 'now').mockImplementation(() => START + elapsed + skew);
    vi.spyOn(performance, 'now').mockImplementation(() => 100 + elapsed);
    appLocalStore.clear();
    resetServerClock();
    Object.assign(firebaseState, {
        auth: { currentUser: { uid: 'wake-clock-' + (++fixtureUser) } },
        fb: { getIdTokenResult: vi.fn(async () => ({ authTime: new Date(START - HOUR).toISOString() })), signOut: vi.fn(() => new Promise<void>(() => {})) },
        db: {}, firebaseConfig: { databaseURL: 'https://wake-clock.invalid' }, authGeneration: firebaseState.authGeneration + 1,
        authLoginOperation: null, sessionExpiryCheck: 'live', sessionExpiryCheckInFlight: false,
        hasEverConnectedToDatabase: false, isDatabaseConnected: false
    });
    expect(acceptLocalAuthSession(firebaseState.auth, loginBackendScope(), firebaseState.auth.currentUser)).toBe(true);
    Object.assign(securityState, { appIsLocked: false, appLockVeiled: false });
    Object.assign(viewState, { appLockOpen: false, appLockMessage: '' });
    Object.assign(uiState, { isModalOpen: false, modalStack: [], currentAppPage: 'entry' });
});

afterEach(() => {
    unmount();
    setProbe(null);
    setServerClockRefresh(null);
    firebaseState.auth = null;
    resetServerClock();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it('web គ្មាននាឡិកា boot ៖ ទូរស័ព្ទដេក ១០ នាទី នៅតែទាមទារម៉ោង Server ថ្មី', async () => {
    sample();
    nap(NAP);
    expect(serverClockIsTrustworthy()).toBe(false);
    expect(sessionVerificationRequired()).toBe(true);
});

it('Android ៖ ដេក ១០ នាទី ➜ នាឡិកា boot ភ្ជាប់ពេលដេក ផ្ទាំងផ្ទៀងផ្ទាត់មិនលោត ហើយស្វែងរកបានភ្លាម', async () => {
    const probe = vi.fn(async () => slept);
    setProbe(probe);
    sample();
    await turn();
    await runSessionExpiryCheck();
    expect(firebaseState.sessionExpiryCheck).toBe('live');
    mount(<AppLockScreen />);
    const lease = captureClockOperation();
    expect(lease.current()).toBe(true);
    nap(NAP);
    step(() => { expect(serverClockIsTrustworthy()).toBe(false); });
    expect(sessionVerificationRequired()).toBe(false);
    expect(sessionUserActionAllowed('openSearchModal')).toBe(false);
    expect(card()).toBeNull();
    const check = runSessionExpiryCheck();
    await turn();
    step(() => {});
    expect(serverClockIsTrustworthy()).toBe(true);
    expect(await check).toBe(false);
    expect(firebaseState.sessionExpiryCheck).toBe('live');
    expect(sessionVerificationRequired()).toBe(false);
    expect(sessionUserActionAllowed('openSearchModal')).toBe(true);
    expect(card()).toBeNull();
    expect(getServerNow()).toBe(START + NAP);
    expect(lease.current()).toBe(false);
    expect(captureClockOperation().current()).toBe(true);
    nap(2 * NAP);
    expect(serverClockIsTrustworthy()).toBe(false);
    await turn();
    expect(serverClockIsTrustworthy()).toBe(true);
    expect(getServerNow()).toBe(START + 3 * NAP);
});

it('Android ៖ ម៉ោងទូរស័ព្ទលោតទៅមុខលើសពេលដេកពិត ➜ មិនទុកចិត្ត ហើយទាមទារ Server', async () => {
    const refresh = vi.fn();
    setServerClockRefresh(refresh);
    setProbe(async () => slept);
    sample();
    await turn();
    nap(NAP);
    skew += 5 * 60000;
    expect(serverClockIsTrustworthy()).toBe(false);
    await turn();
    expect(firebaseState.serverClockTrusted).toBe(false);
    expect(sessionVerificationRequired()).toBe(true);
    expect(refresh).toHaveBeenCalled();
});

it('Android ៖ ម៉ោងទូរស័ព្ទត្រូវបានថយក្រោយ (គ្មានការដេក) ➜ មិនទុកចិត្ត', async () => {
    setProbe(async () => slept);
    sample();
    await turn();
    skew -= NAP;
    expect(serverClockIsTrustworthy()).toBe(false);
    await turn();
    expect(firebaseState.serverClockTrusted).toBe(false);
    expect(sessionVerificationRequired()).toBe(true);
});

it('Android ៖ plugin បរាជ័យ ឬមិនឆ្លើយ ➜ មិនទុកចិត្តក្រោយពេលកំណត់ ហើយមិនជាប់គាំង', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let calls = 0;
    setProbe(() => (++calls === 1 ? Promise.resolve(slept) : new Promise<number>(() => {})));
    sample();
    await turn();
    nap(NAP);
    expect(serverClockIsTrustworthy()).toBe(false);
    const check = runSessionExpiryCheck();
    await turn();
    expect(firebaseState.serverClockTrusted).toBe(true);
    vi.advanceTimersByTime(5000);
    await turn();
    expect(firebaseState.serverClockTrusted).toBe(false);
    await check;
    expect(firebaseState.sessionExpiryCheck).toBe('unverified');
    expect(sessionVerificationRequired()).toBe(true);

    resetServerClock();
    setProbe(async () => { throw new Error('UNIMPLEMENTED'); });
    sample();
    await turn();
    nap(NAP);
    expect(serverClockIsTrustworthy()).toBe(false);
    expect(firebaseState.serverClockTrusted).toBe(false);
});

it('Android ៖ ដេកមុនអានមូលដ្ឋាននាឡិកា boot ➜ មិនរាប់ពេលដេកនោះ ហើយមិនទុកចិត្ត', async () => {
    let release: (() => void) | null = null;
    setProbe(() => new Promise<number>((resolve) => { release = () => resolve(slept); }));
    sample();
    await vi.waitFor(() => expect(release).not.toBeNull());
    nap(NAP);
    release!();
    await turn();
    expect(serverClockIsTrustworthy()).toBe(false);
    await turn();
    expect(firebaseState.serverClockTrusted).toBe(false);
});

it('អ៊ីនធឺណិតត្រឡប់មក ឬចុចផ្ទៀងផ្ទាត់ម្ដងទៀត ➜ សុំម៉ោង Server ភ្លាម មិនរង់ចាំ ៣០ វិនាទី', async () => {
    const refresh = vi.fn();
    setServerClockRefresh(refresh);
    sample();
    nap(NAP);
    expect(serverClockIsTrustworthy()).toBe(false);
    await turn();
    expect(refresh).toHaveBeenCalledTimes(1);
    serverClockIsTrustworthy();
    await turn();
    expect(refresh).toHaveBeenCalledTimes(1);
    (clock as any).requestServerClockRefresh();
    await turn();
    expect(refresh).toHaveBeenCalledTimes(2);
    vi.stubGlobal('navigator', { ...navigator, onLine: false });
    firebaseState.sessionExpiryCheck = 'unverified';
    await retrySessionVerification();
    await turn();
    expect(refresh).toHaveBeenCalledTimes(3);
});

it('ផ្ទាំងផ្ទៀងផ្ទាត់ ៖ ពេលកំពុងផ្ទៀងផ្ទាត់បង្ហាញសារស្ងប់ មុនបង្ហាញប៊ូតុង ឬសុំភ្ជាប់អ៊ីនធឺណិត', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    firebaseState.sessionExpiryCheck = 'unverified';
    mount(<AppLockScreen />);
    expect(card()).not.toBeNull();
    expect(card()?.textContent).toContain('កំពុងផ្ទៀងផ្ទាត់វគ្គ');
    expect(card()?.textContent).not.toContain('សូមភ្ជាប់អ៊ីនធឺណិត');
    expect(card()?.querySelector('.app-lock-submit')).toBeNull();
    step(() => { vi.advanceTimersByTime(5000); });
    expect(card()?.textContent).toContain('សូមភ្ជាប់អ៊ីនធឺណិត');
    expect(card()?.querySelector('.app-lock-submit')).not.toBeNull();
    unmount();

    vi.stubGlobal('navigator', { ...navigator, onLine: false });
    mount(<AppLockScreen />);
    expect(card()?.textContent).toContain('សូមភ្ជាប់អ៊ីនធឺណិត');
    expect(card()?.querySelector('.app-lock-submit')).not.toBeNull();
});
