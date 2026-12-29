import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DB_LIVENESS_RESUME_HIDDEN_MS, setupConnectionRecovery, renderConnectionStatus, probeDatabaseLiveness } from '../../../../ZoeW/src/services/connection';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { noteDbListenerAlive } from '../../../../ZoeW/src/services/db-listeners';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';

const online = vi.fn();
beforeEach(() => { vi.useFakeTimers(); online.mockClear(); dbListenerPendingPaths.clear();
  configureFixtureBackend('connection-flow-fixture');
  Object.assign(firebaseState, { db: {}, fb: { goOnline: online }, isDatabaseConnected: true, dbListenersFailed: false, firebaseSdkUnavailable: false }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('repeated lifecycle setup keeps one online handler and cleanup removes it', () => {
  const first = setupConnectionRecovery(); const second = setupConnectionRecovery();
  window.dispatchEvent(new Event('online'));
  const calls = online.mock.calls.length;
  if (typeof first === 'function') first(); if (typeof second === 'function') second();
  window.dispatchEvent(new Event('online'));
  expect(calls).toBe(1); expect(online).toHaveBeenCalledTimes(1);
});

it('coming back to the App wakes the link at once and probes it after a long absence', async () => {
  let hidden = false; vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  const get = vi.fn(async () => ({})); const leave = (value: boolean) => { hidden = value; document.dispatchEvent(new Event('visibilitychange')); };
  Object.assign(firebaseState, { fb: { goOnline: online, ref: () => ({}), get }, dbLivenessProbe: null, documentHiddenAt: 0 });
  const cleanup = setupConnectionRecovery();
  try {
    leave(true); expect(online).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000); leave(false);
    expect([online.mock.calls.length, get.mock.calls.length]).toEqual([1, 0]);
    leave(true); await vi.advanceTimersByTimeAsync(DB_LIVENESS_RESUME_HIDDEN_MS + 1000); leave(false);
    expect([online.mock.calls.length, get.mock.calls.length]).toEqual([2, 1]);
    await vi.advanceTimersByTimeAsync(0);
  } finally { cleanup(); }
  leave(true); leave(false); expect(online).toHaveBeenCalledTimes(2);
});

it('connected transport with pending data is syncing; only fresh data becomes ready', () => {
  Object.assign(firebaseState, { auth: { currentUser: { uid: 'A' } }, db: {}, fb: {}, isInitializingFirebase: false,
    isDatabaseConnected: true, isDatabaseInitialized: true, dbListenersFailed: false, sessionExpiryCheck: 'live' });
  acceptFixtureSession();
  dbListenerPendingPaths.add('history'); renderConnectionStatus();
  const pendingPhase = (viewState as any).connectionPhase;
  const pendingStatus = viewState.connectionStatus;
  dbListenerPendingPaths.clear(); renderConnectionStatus();
  expect(pendingPhase).toBe('syncing'); expect((viewState as any).connectionPhase).toBe('ready');
  expect(pendingStatus).toBe('connecting'); expect(viewState.connectionStatus).toBe('online');
});

it('the last initial listener snapshot publishes ready without another transport event', () => {
  Object.assign(firebaseState, { auth: { currentUser: { uid: 'A' } }, db: {}, fb: {}, isInitializingFirebase: false,
    isDatabaseConnected: true, isDatabaseInitialized: true, dbListenersFailed: false, sessionExpiryCheck: 'live', authLoginOperation: null });
  acceptFixtureSession();
  dbListenerPendingPaths.add('history'); renderConnectionStatus();
  noteDbListenerAlive('history');
  expect(viewState.connectionPhase).toBe('ready'); expect(viewState.connectionStatus).toBe('online');
});

function sdkLab() {
  const app = { options: { databaseURL: 'https://shop.firebaseio.com' } };
  const auth = { app, currentUser: { uid: 'A' } }; const db = { app };
  const listeners: Array<{ cb: (value: any) => void; fail: (error: any) => void; off: boolean }> = [];
  const batch = vi.fn((_db: any, items: any, current: () => boolean) => Promise.resolve({ items, current }));
  let answer!: (value: any) => void;
  const sdk = withTransactionOutcomeResolution({ getAuth: () => auth, getDatabase: () => db,
    ref: (_db: any, path: string) => ({ database: db, toString: () => path }),
    onValue: (_ref: any, cb: any, fail: any) => { const row = { cb, fail, off: false }; listeners.push(row); return () => { row.off = true; }; },
    commitScanOperations: batch, cleanupPickupBatch: batch,
    off: () => {}, get: () => new Promise(resolve => { answer = resolve; }), runTransaction: vi.fn() } as any);
  sdk.getAuth(app as any); sdk.getDatabase(app as any); return { sdk, auth, db, listeners, batch, answer: (v: any) => answer(v) };
}
it('the shared SDK facade owns duplicate subscriptions and blocks callbacks after unsubscribe', () => {
  const l = sdkLab(); const ref = l.sdk.ref(l.db as any, 'zoew_scan_history_cod_dod'); const seen: any[] = [];
  const callback = (value: any) => seen.push(value);
  const old = l.sdk.onValue(ref, callback); const current = l.sdk.onValue(ref, callback);
  const count = l.listeners.filter(x => !x.off).length;
  old(); l.listeners[0].cb('late-old'); l.listeners.at(-1)!.cb('current'); current(); l.listeners.at(-1)!.cb('late-current');
  expect(count).toBe(1); expect(seen).toEqual(['current']);
});
it('a refused listener reports its error once and never again after unsubscribe', () => {
  const l = sdkLab(); const errors: any[] = [];
  const first = l.sdk.onValue(l.sdk.ref(l.db as any, 'zoew_scan_history_cod_dod'), () => {}, (e: any) => errors.push(e.code));
  l.listeners[0].fail({ code: 'PERMISSION_DENIED' }); l.listeners[0].fail({ code: 'late-duplicate' });
  first();
  const second = l.sdk.onValue(l.sdk.ref(l.db as any, 'zoew_recently_deleted_cod_dod'), () => {}, (e: any) => errors.push(e.code));
  second(); l.listeners[1].fail({ code: 'after-unsubscribe' });
  expect(errors).toEqual(['PERMISSION_DENIED']);
});
it.each(['commitScanOperations', 'cleanupPickupBatch'])('%s carries the live-session check and is refused once the account changed', async (method) => {
  const l = sdkLab(); const items = [{ id: 'one' }]; let asked = true;
  const sent = await l.sdk[method](l.db, items, () => asked);
  expect([sent.items, sent.current()]).toEqual([items, true]);
  asked = false; expect(sent.current()).toBe(false);
  asked = true; expect(sent.current()).toBe(true);
  const plain = await l.sdk[method](l.db, items);
  expect(plain.current()).toBe(true);
  l.auth.currentUser = { uid: 'B' };
  expect([sent.current(), plain.current()]).toEqual([false, false]);
  l.auth.currentUser = null as any;
  await expect(l.sdk[method](l.db, items)).rejects.toMatchObject({ code: 'CONNECTION_SCOPE_CHANGED' });
  expect(l.batch).toHaveBeenCalledTimes(2);
});
it('a pending SDK read cannot return the old account snapshot after account replacement', async () => {
  const l = sdkLab(); const read = l.sdk.get(l.sdk.ref(l.db as any, 'zoew_scan_history_cod_dod')).then(() => 'published', () => 'ended');
  l.auth.currentUser = { uid: 'B' }; l.answer({ private: 'A' });
  expect(await read).toBe('ended');
});
it('an old liveness probe cannot mark a new session healthy', async () => {
  let resolve!: (value: any) => void;
  Object.assign(firebaseState, { dbLivenessProbe: null, lastDbLivenessOkAt: 0, fb: { ref: () => ({}), get: () => new Promise(r => { resolve = r; }) } });
  const probe = probeDatabaseLiveness('test'); firebaseState.authGeneration++; resolve({});
  expect(await probe).toBeNull(); expect(firebaseState.lastDbLivenessOkAt).toBe(0);
});
