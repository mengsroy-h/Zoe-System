// A754 · `forceExpireSession()` detaches the data listeners, but a listener recovery that was already scheduled (listeners had
// failed before the 4-hour expiry) or the reconnect door `retryFailedDbListenersNow()` attached every data listener again for the
// expired session while its sign-out was still pending or had failed (offline): `auth.currentUser` is still set until the SDK signs
// out. The login screen is showing, nothing is written, but the expired session pulled shop data again. Recovery must wait for a new
// sign-in; a live session still recovers its failed listeners.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { attemptDbListenerRecovery, retryFailedDbListenersNow, scheduleDbListenerRecovery } from '../../../../ZoeW/src/services/db-listeners';

let attaches = 0;
function fakeSdk() {
    return {
        ref: (_db: any, path: string) => ({ path: path || '', toString: () => 'https://expiry.firebaseio.com/' + (path || '') }),
        onValue: () => { attaches++; return () => {}; },
        off: () => {}, query: (ref: any) => ref, orderByKey: () => ({}), startAt: () => ({}), endAt: () => ({}), limitToLast: () => ({})
    } as any;
}

beforeEach(() => {
    vi.useFakeTimers();
    attaches = 0;
    firebaseState.authGeneration++;
    Object.assign(firebaseState, {
        fb: fakeSdk(), db: { app: { options: { databaseURL: 'https://expiry.firebaseio.com' } } },
        auth: { currentUser: { uid: 'u-expired' } }, dbListenersFailed: true, dbListenerRecoveryTimer: null,
        dbListenerRecoveryAttempt: 0, lastDbListenerAttemptAt: 0, authLoginOperation: null
    });
});
afterEach(() => {
    if (firebaseState.dbListenerRecoveryTimer) clearTimeout(firebaseState.dbListenerRecoveryTimer);
    firebaseState.dbListenerRecoveryTimer = null;
    firebaseState.dbListenersFailed = false;
    vi.useRealTimers();
});

describe('A754 ៖ វគ្គផុតកំណត់ ➜ listener មិនភ្ជាប់ឡើងវិញមុនការចូលប្រព័ន្ធថ្មី', () => {
    for (const state of ['expired', 'signed-out'] as const) {
        it(state + ' ៖ recovery ដែលកំណត់ពេលរួច និងទ្វារ reconnect មិនភ្ជាប់ listener', () => {
            firebaseState.sessionExpiryCheck = state;
            const generation = firebaseState.dbListenerGeneration;
            attemptDbListenerRecovery();
            retryFailedDbListenersNow();
            vi.advanceTimersByTime(120000);
            expect({ attaches, rebuilt: firebaseState.dbListenerGeneration - generation }).toEqual({ attaches: 0, rebuilt: 0 });
        });
    }
    it('control ៖ វគ្គ live ➜ recovery ភ្ជាប់ listener ឡើងវិញ', () => {
        firebaseState.sessionExpiryCheck = 'live';
        const generation = firebaseState.dbListenerGeneration;
        attemptDbListenerRecovery();
        expect(firebaseState.dbListenerGeneration - generation, 'a live session rebuilds its failed listeners').toBeGreaterThan(0);
    });
    it('control ៖ បណ្តាញត្រឡប់មកវិញ ➜ ភ្ជាប់ឡើងវិញភ្លាម មិនរង់ចាំ backoff · គ្មាន listener ខូច ➜ មិនប៉ះ', () => {
        firebaseState.sessionExpiryCheck = 'live';
        scheduleDbListenerRecovery();
        const generation = firebaseState.dbListenerGeneration;
        retryFailedDbListenersNow();
        expect(firebaseState.dbListenerGeneration - generation, 'no timer has run yet').toBeGreaterThan(0);
        firebaseState.dbListenersFailed = false;
        const healthy = firebaseState.dbListenerGeneration;
        retryFailedDbListenersNow();
        expect(firebaseState.dbListenerGeneration).toBe(healthy);
    });
});
