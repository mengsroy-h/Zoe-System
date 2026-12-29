import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { NATIVE_RECOVERY_RETRY_GAP_MS, nativeWriteRecoveryState } from '../../../../ZoeW/src/services/native-write-recovery';
import { dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { createLocalWriteJournal } from '../../../../ZoeW/src/services/write-journal';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { acceptFixtureSession } from './helpers/accepted-session';

const host = 'https://shop.firebaseio.com';
const turn = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
const records = () => Object.keys(localStorage).filter(k => k.startsWith('zoew_connection_writes_v1:')).map(k => JSON.parse(localStorage.getItem(k)!));
beforeEach(() => { localStorage.clear(); dbListenerPendingPaths.clear(); firebaseState.authGeneration++; });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function lab(update: any, transaction?: any) {
  const app = { options: { databaseURL: host } }; const auth = { app, currentUser: { uid: 'A', getIdToken: async () => 'fake-token' } }; const db = { app };
  const raw = { getAuth: () => auth, getDatabase: () => db, ref: (_db: any, path = '') => ({ toString: () => host + '/' + path }),
    update, set: update, runTransaction: transaction || vi.fn(), deleteApp: async () => {},
    onAuthStateChanged: (a: any, cb: any) => { cb(a.currentUser); return () => {}; } };
  const sdk = withTransactionOutcomeResolution(raw as any); sdk.getAuth(app as any); sdk.getDatabase(app as any);
  Object.assign(firebaseState, { firebaseConfig: app.options, fb: sdk, auth, db, isDatabaseInitialized: true,
    isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true, sessionExpiryCheck: 'live', authLoginOperation: null });
  appLocalStore.setItem('zoew_firebase_config', JSON.stringify(app.options));
  acceptFixtureSession();
  resetServerClock(); acceptServerClockOffset(0, null, false);
  return { sdk, db, app, auth };
}
const verdictOf = (p: Promise<any>) => p.then(() => 'sent', (e: any) => e.code || e.message);

for (const serverAfter of ['unchanged', 'foreign']) {
  it('an interrupted plain history transaction (' + serverAfter + ' server value) is dropped and never blocks later writes', async () => {
    const prior = { id: 'item1', phone: '012000111', barcodes: [{ code: 'B1', isClosed: false }] };
    let resolve!: (v: any) => void;
    const first = lab(vi.fn(), (_ref: any, updater: any) => { updater(structuredClone(prior)); return new Promise(r => { resolve = r; }); });
    const write = first.sdk.runTransaction(first.sdk.ref(first.db as any, 'zoew_scan_history_cod_dod/item1'), (item: any) => { item.barcodes[0].isClosed = true; return item; });
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function')); await turn();
    expect(records()).toHaveLength(1);
    await first.sdk.deleteApp(first.app as any);
    const server = serverAfter === 'unchanged' ? prior : { ...prior, phone: '012000222' };
    vi.stubGlobal('fetch', async () => Response.json(server));
    const dispatched = vi.fn(async () => {}); const second = lab(dispatched);
    const verdict = await verdictOf(second.sdk.set(second.sdk.ref(second.db as any, 'zoew_settings/exchange_rate'), 4300));
    const left = records(); resolve({ committed: false, snapshot: { val: () => prior } }); await write.catch(() => {});
    expect({ verdict, dispatched: dispatched.mock.calls.length, journalRows: left.length, blocked: nativeWriteRecoveryState(second.db as any).blocked })
      .toEqual({ verdict: 'sent', dispatched: 1, journalRows: 0, blocked: 0 });
  });
}

it('control: an interrupted ledger transaction whose witness cannot decide still blocks', async () => {
  const prior = { codDollar: 24, dodDollar: 0, totalCount: 1, op: 'op_prior_token', ops: { op_prior_token: 1 } };
  let resolve!: (v: any) => void;
  const first = lab(vi.fn(), (_ref: any, updater: any) => { updater(structuredClone(prior)); return new Promise(r => { resolve = r; }); });
  const write = first.sdk.runTransaction(first.sdk.ref(first.db as any, 'zoew_daily_revenue_cod_dod/day'), (v: any) => ({ ...v, codDollar: 14, op: 'op_mine_token', ops: { op_mine_token: 2 } }));
  await vi.waitFor(() => expect(resolve).toBeTypeOf('function')); await turn();
  await first.sdk.deleteApp(first.app as any);
  vi.stubGlobal('fetch', async () => Response.json({ codDollar: 30, dodDollar: 0, totalCount: 2, op: 'op_other_token', ops: { op_other_token: 7 } }));
  const dispatched = vi.fn(async () => {}); const second = lab(dispatched);
  const verdict = await verdictOf(second.sdk.set(second.sdk.ref(second.db as any, 'zoew_settings/exchange_rate'), 4300));
  const left = records(); resolve({ committed: false, snapshot: { val: () => prior } }); await write.catch(() => {});
  expect({ verdict, dispatched: dispatched.mock.calls.length, journalRows: left.length }).toEqual({ verdict: 'write_recovery_pending', dispatched: 0, journalRows: 1 });
});

it('a receipt read that fails on the network defers verification instead of blocking; the write proceeds once the read answers', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const realTick = () => new Promise(r => setImmediate(r));
  let resolve!: (v: any) => void; const first = lab(() => new Promise(r => { resolve = r; }));
  const write = first.sdk.set(first.sdk.ref(first.db as any, 'zoew_settings/exchange_rate'), 4200);
  await vi.waitFor(() => expect(resolve).toBeTypeOf('function')); const saved = records();
  await first.sdk.deleteApp(first.app as any);
  let network = false;
  vi.stubGlobal('fetch', async () => { if (!network) throw new TypeError('Failed to fetch'); return Response.json(null); });
  const dispatched = vi.fn(async () => {}); const second = lab(dispatched);
  let settled: string | null = null;
  const pending = verdictOf(second.sdk.set(second.sdk.ref(second.db as any, 'zoew_settings/exchange_rate'), 4300)).then(v => { settled = v; return v; });
  let deferred = false;
  for (let i = 0; i < 2000 && !deferred; i++) { await realTick(); await vi.advanceTimersByTimeAsync(1); deferred = nativeWriteRecoveryState(second.db as any).deferred; }
  for (let i = 0; i < 3; i++) { await vi.advanceTimersByTimeAsync(NATIVE_RECOVERY_RETRY_GAP_MS); for (let k = 0; k < 20; k++) await realTick(); }
  const whileDown = { settled, blocked: nativeWriteRecoveryState(second.db as any).blocked, deferred };
  network = true;
  for (let i = 0; i < 2000 && settled === null; i++) { await vi.advanceTimersByTimeAsync(NATIVE_RECOVERY_RETRY_GAP_MS); for (let k = 0; k < 20; k++) await realTick(); }
  const verdict = await pending;
  resolve(undefined); await write;
  expect(whileDown).toEqual({ settled: null, blocked: 0, deferred: true });
  expect({ verdict, dispatched: dispatched.mock.calls.length, saved: saved.length, left: records().length }).toEqual({ verdict: 'sent', dispatched: 2, saved: 1, left: 0 });
});

const realSleep = (ms: number) => new Promise(r => { const t = setInterval(() => { clearInterval(t); r(undefined); }, ms); });
async function advance(ms: number) {
  for (let spent = 0; spent < ms; spent += 50) { await vi.advanceTimersByTimeAsync(50); await realSleep(2); }
}
async function settle(until: () => boolean, realMs = 15000) {
  const startedAt = performance.now();
  while (!until() && performance.now() - startedAt < realMs) { await vi.advanceTimersByTimeAsync(50); await realSleep(2); }
  return until();
}

it('a deferred recovery with no write waiting retries by itself every gap while online and settles once the read answers (no write needed)', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('navigator', { onLine: true });
  let resolve!: (v: any) => void; const first = lab(() => new Promise(r => { resolve = r; }));
  const write = first.sdk.set(first.sdk.ref(first.db as any, 'zoew_settings/exchange_rate'), 4200);
  await vi.waitFor(() => expect(resolve).toBeTypeOf('function'));
  await first.sdk.deleteApp(first.app as any);
  let network = false; let reads = 0;
  vi.stubGlobal('fetch', async () => { reads++; if (!network) throw new TypeError('Failed to fetch'); return Response.json(null); });
  const dispatched = vi.fn(async () => {}); const second = lab(dispatched);
  second.sdk.onAuthStateChanged(second.auth as any, () => {});
  const deferred = await settle(() => nativeWriteRecoveryState(second.db as any).deferred);
  const readsWhenDeferred = reads;
  const retried = await settle(() => reads > readsWhenDeferred);
  const down = nativeWriteRecoveryState(second.db as any);
  const whileDown = { deferred, waiting: down.deferred || down.recovering, blocked: down.blocked, retried, rows: records().length };
  network = true;
  const settled = await settle(() => records().length === 0 && !nativeWriteRecoveryState(second.db as any).recovering);
  const state = nativeWriteRecoveryState(second.db as any);
  resolve(undefined); await write;
  expect(whileDown).toEqual({ deferred: true, waiting: true, blocked: 0, retried: true, rows: 1 });
  expect({ settled, deferred: state.deferred, recovering: state.recovering, blocked: state.blocked, rows: records().length, resent: dispatched.mock.calls.length })
    .toEqual({ settled: true, deferred: false, recovering: false, blocked: 0, rows: 0, resent: 1 });
}, 40000);

it('a deferred recovery waits while offline and retries once the device is back online; a session change stops the retries', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const nav = { onLine: true }; vi.stubGlobal('navigator', nav);
  let resolve!: (v: any) => void; const first = lab(() => new Promise(r => { resolve = r; }));
  const write = first.sdk.set(first.sdk.ref(first.db as any, 'zoew_settings/exchange_rate'), 4200);
  await vi.waitFor(() => expect(resolve).toBeTypeOf('function'));
  await first.sdk.deleteApp(first.app as any);
  let reads = 0;
  vi.stubGlobal('fetch', async () => { reads++; throw new TypeError('Failed to fetch'); });
  nav.onLine = false;
  const second = lab(vi.fn(async () => {}));
  second.sdk.onAuthStateChanged(second.auth as any, () => {});
  const deferred = await settle(() => nativeWriteRecoveryState(second.db as any).deferred);
  const readsOffline = reads;
  await advance(3 * NATIVE_RECOVERY_RETRY_GAP_MS);
  const offline = reads - readsOffline;
  nav.onLine = true;
  const retriedOnline = await settle(() => reads > readsOffline);
  await settle(() => !nativeWriteRecoveryState(second.db as any).recovering);
  firebaseState.authGeneration++;
  const afterSwitch = reads;
  await advance(3 * NATIVE_RECOVERY_RETRY_GAP_MS);
  const rows = records().length;
  resolve(undefined); await write;
  expect({ deferred, offline, retriedOnline, afterSwitch: reads - afterSwitch, rows }).toEqual({ deferred: true, offline: 0, retriedOnline: true, afterSwitch: 0, rows: 1 });
}, 40000);

it('⛔ rules that refuse receipts ➜ the write fails as refused (never resent through the plain SDK without its receipt) and nothing stays blocked (Phase B)', async () => {
  vi.stubGlobal('navigator', { onLine: true });
  const reads = vi.fn(async () => Response.json(null)); vi.stubGlobal('fetch', reads);
  const sent: any[] = [];
  const native = lab(async (_ref: any, value: any) => {
    if (value && typeof value === 'object' && Object.keys(value).some(k => k.startsWith('zoew_write_receipts/'))) throw Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' });
    sent.push(value);
  });
  const verdict = await verdictOf(native.sdk.set(native.sdk.ref(native.db as any, 'zoew_settings/exchange_rate'), 4200));
  expect({ verdict, sent, reads: reads.mock.calls.length, blocked: nativeWriteRecoveryState(native.db as any).blocked, rows: records().length })
    .toEqual({ verdict: 'PERMISSION_DENIED', sent: [], reads: 1, blocked: 0, rows: 0 });
});

it('a journaled write whose receipt cannot be read because rules refuse it is dropped, not kept blocking', async () => {
  let resolve!: (v: any) => void; const first = lab(() => new Promise(r => { resolve = r; }));
  const write = first.sdk.set(first.sdk.ref(first.db as any, 'zoew_settings/exchange_rate'), 4200);
  await vi.waitFor(() => expect(resolve).toBeTypeOf('function')); await first.sdk.deleteApp(first.app as any);
  vi.stubGlobal('fetch', async () => new Response('{"error":"Permission denied"}', { status: 401 }));
  const dispatched = vi.fn(async () => {}); const second = lab(dispatched);
  const verdict = await verdictOf(second.sdk.set(second.sdk.ref(second.db as any, 'zoew_settings/exchange_rate'), 4300));
  resolve(undefined); await write;
  expect({ verdict, dispatched: dispatched.mock.calls.length, rows: records().length, blocked: nativeWriteRecoveryState(second.db as any).blocked }).toEqual({ verdict: 'sent', dispatched: 1, rows: 0, blocked: 0 });
});

it('blocked browser storage keeps writes working without a journal (fail-open like every other journal)', async () => {
  const realStorage = window.localStorage;
  Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  try {
    const dispatched = vi.fn(async () => {}); const native = lab(dispatched);
    const verdict = await verdictOf(native.sdk.set(native.sdk.ref(native.db as any, 'zoew_settings/exchange_rate'), 4200));
    const tx = await native.sdk.runTransaction(native.sdk.ref(native.db as any, 'zoew_scan_history_cod_dod/item1'), (v: any) => v).then(() => 'ran', (e: any) => e.code || e.message);
    expect({ verdict, dispatched: dispatched.mock.calls.length, tx }).toEqual({ verdict: 'sent', dispatched: 1, tx: 'ran' });
  } finally {
    Object.defineProperty(window, 'localStorage', { configurable: true, get() { return realStorage; } });
  }
});

async function interrupted(path: string, updater: any, prior: any) {
  let resolve!: (v: any) => void;
  const first = lab(vi.fn(), (_ref: any, run: any) => { run(structuredClone(prior)); return new Promise(r => { resolve = r; }); });
  const write = first.sdk.runTransaction(first.sdk.ref(first.db as any, path), updater);
  await vi.waitFor(() => expect(resolve).toBeTypeOf('function')); await turn();
  const saved = records().length;
  await first.sdk.deleteApp(first.app as any);
  return { saved, finish: async () => { resolve({ committed: false, snapshot: { val: () => prior } }); await write.catch(() => {}); } };
}

const refusedRead = async () => new Response('{"error":"Permission denied"}', { status: 401 });

it('a plain CAS row whose recovery read the rules refuse is dropped (decided by value alone ➜ dropped either way), never blocking later writes', async () => {
  const row = await interrupted('zoew_settings/zto_trash_mode/palm/abcdefgh12345678', () => 1700000000000, 1690000000000);
  vi.stubGlobal('fetch', refusedRead);
  const dispatched = vi.fn(async () => {}); const second = lab(dispatched);
  const verdict = await verdictOf(second.sdk.set(second.sdk.ref(second.db as any, 'zoew_settings/exchange_rate'), 4300));
  const left = records().length; await row.finish();
  expect({ saved: row.saved, verdict, dispatched: dispatched.mock.calls.length, left, blocked: nativeWriteRecoveryState(second.db as any).blocked })
    .toEqual({ saved: 1, verdict: 'sent', dispatched: 1, left: 0, blocked: 0 });
});

it('a plain CAS row whose recovery read fails on the network stays deferred (never dropped, never blocked)', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const row = await interrupted('zoew_scan_history_cod_dod/item1', (v: any) => ({ ...v, phone: '012000222' }), { id: 'item1', phone: '012000111' });
  vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
  const dispatched = vi.fn(async () => {}); const second = lab(dispatched);
  let settled: string | null = null;
  verdictOf(second.sdk.set(second.sdk.ref(second.db as any, 'zoew_settings/exchange_rate'), 4300)).then(v => { settled = v; });
  let deferred = false;
  for (let i = 0; i < 2000 && !deferred; i++) { await new Promise(r => setImmediate(r)); await vi.advanceTimersByTimeAsync(1); deferred = nativeWriteRecoveryState(second.db as any).deferred; }
  const state = nativeWriteRecoveryState(second.db as any);
  expect({ saved: row.saved, deferred, blocked: state.blocked, settled, rows: records().length }).toEqual({ saved: 1, deferred: true, blocked: 0, settled: null, rows: 1 });
  await row.finish();
});

for (const [name, updater] of [
  ['a CAS row carrying an op token', (v: any) => ({ ...v, codDollar: 14, op: 'op_mine_token' })],
  ['a ledger intent row', Object.assign((v: any) => ({ ...v, codDollar: 14 }), { connectionIntent: { kind: 'ledger-event', bucket: 'daily', key: 'day', token: 'op_abcdefgh123', cod: -10, dod: 0, count: -1 } })]
] as Array<[string, any]>) {
  it('control ៖ ' + name + ' whose recovery read the rules refuse still blocks', async () => {
    const row = await interrupted('zoew_daily_revenue_cod_dod/day', updater, { codDollar: 24, dodDollar: 0, totalCount: 1, op: 'op_prior_token', ops: { op_prior_token: 1 } });
    vi.stubGlobal('fetch', refusedRead);
    const dispatched = vi.fn(async () => {}); const second = lab(dispatched);
    const verdict = await verdictOf(second.sdk.set(second.sdk.ref(second.db as any, 'zoew_settings/exchange_rate'), 4300));
    const left = records().length; await row.finish();
    expect({ saved: row.saved, verdict, dispatched: dispatched.mock.calls.length, left }).toEqual({ saved: 1, verdict: 'write_recovery_pending', dispatched: 0, left: 1 });
  });
}

it('control ៖ a ledger intent row is never dropped on a refused read, whatever its value carries', async () => {
  createLocalWriteJournal().put({ v: 1, scope: host + '/|A', topic: 'firebase', opId: 'native_intentrowwithouttoken01', sentAfter: 0, stage: 'sent', queuedAt: Date.now(),
    intent: { kind: 'revenue-delta', bucket: 'daily', key: 'day', token: 'op_abcdefgh123', cod: -10, dod: 0, count: -1 },
    ops: [{ k: 'cas', p: ['zoew_daily_revenue_cod_dod', 'day'], x: { codDollar: 24, dodDollar: 0, totalCount: 1 }, v: { codDollar: 14, dodDollar: 0, totalCount: 0 } }] } as any);
  expect(records()).toHaveLength(1);
  vi.stubGlobal('fetch', refusedRead);
  const dispatched = vi.fn(async () => {}); const second = lab(dispatched);
  const verdict = await verdictOf(second.sdk.set(second.sdk.ref(second.db as any, 'zoew_settings/exchange_rate'), 4300));
  expect({ verdict, dispatched: dispatched.mock.calls.length, left: records().length }).toEqual({ verdict: 'write_recovery_pending', dispatched: 0, left: 1 });
});
