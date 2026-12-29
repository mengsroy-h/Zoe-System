import { acceptFixtureSession } from './helpers/accepted-session';
// N2 (deep audit 8): a journaled Firebase transaction (ledger op token or intent) that failed in session added `blocked`
// for every error but a few, so one `maxretry` (the SDK's own «not applied» verdict) refused every later write of the shop
// until a reload or the PIN discard — and the refusal carried `CONNECTION_SCOPE_CHANGED`, the code callers read as a silent
// session switch. The SDK's abort reasons (`maxretry` · `set` · a server status) are definitive: the row is dropped. A
// `disconnect` is undecided: the row is kept and the recovery pass decides it now from the server (applied ➜ dropped), and a
// write refused while recovery is blocked answers `write_recovery_pending`.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { nativeWriteRecoveryState, NATIVE_WRITE_RECEIPTS } from '../../../../ZoeW/src/services/native-write-recovery';
import { withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';

const host = 'https://shop.firebaseio.com';
const DAY = 'zoew_daily_revenue_cod_dod/2026-10-27';
const TOKEN = 'op_livefail00000001';
const records = () => Object.keys(localStorage).filter((k) => k.startsWith('zoew_connection_writes_v1:'));
beforeEach(() => { localStorage.clear(); dbListenerPendingPaths.clear(); firebaseState.authGeneration++; });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function lab(transaction: any, update?: any) {
  const app = { options: { databaseURL: host } }; const auth = { app, currentUser: { uid: 'A', getIdToken: async () => 'fake-token' } }; const db = { app };
  const sets: any[] = [];
  const write = update || (async (_ref: any, v: any) => { sets.push(v); });
  const raw = { getAuth: () => auth, getDatabase: () => db, ref: (_db: any, path = '') => ({ toString: () => host + '/' + path }),
    update: write, set: write, runTransaction: transaction, deleteApp: async () => {} };
  const sdk = withTransactionOutcomeResolution(raw as any); sdk.getAuth(app as any); sdk.getDatabase(app as any);
  Object.assign(firebaseState, { firebaseConfig: app.options, fb: sdk, auth, db, isDatabaseInitialized: true,
    isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true, sessionExpiryCheck: 'live', authLoginOperation: null });
  localStorage.setItem('zoew_firebase_config', JSON.stringify(app.options));
  acceptFixtureSession();
  resetServerClock(); acceptServerClockOffset(0, null, false);
  return { sdk, db, app, sets };
}
const ledgerUpdater = () => Object.assign((value: any) => ({ codDollar: ((value && value.codDollar) || 0) + 5, op: TOKEN, ops: { [TOKEN]: 1 } }),
  { txOutcomeWitness: (server: any) => (server && server.ops && server.ops[TOKEN] ? 'applied' : 'not-applied') });
const verdictOf = (p: Promise<any>) => p.then(() => 'sent', (e: any) => e.code || e.message);

it.each(['maxretry', 'set'])('the SDK aborts a ledger transaction (%s) ➜ its row is dropped and the next write of the shop goes through', async (reason) => {
  const l = lab(async (_ref: any, update: any) => { update({ codDollar: 10 }); throw new Error(reason); });
  vi.stubGlobal('fetch', async () => Response.json({ codDollar: 10 }));
  const failed = await verdictOf(l.sdk.runTransaction(l.sdk.ref(l.db as any, DAY), ledgerUpdater()));
  await vi.waitFor(() => expect(nativeWriteRecoveryState(l.db as any).recovering).toBe(false));
  const later = await verdictOf(l.sdk.set(l.sdk.ref(l.db as any, 'zoew_settings/exchange_rate'), 4300));
  expect({ failed: failed !== 'sent', rows: records().length, blocked: nativeWriteRecoveryState(l.db as any).blocked, later, sets: l.sets.length })
    .toEqual({ failed: true, rows: 0, blocked: 0, later: 'sent', sets: 1 });
});

it('a ledger transaction loses its reply (disconnect) but landed ➜ decided from the server at once · never blocks the shop', async () => {
  const l = lab(async (_ref: any, update: any) => { update({ codDollar: 10 }); throw new Error('disconnect'); });
  vi.stubGlobal('fetch', async () => Response.json({ codDollar: 15, op: TOKEN, ops: { [TOKEN]: 1 } }));
  const outcome = await l.sdk.runTransaction(l.sdk.ref(l.db as any, DAY), ledgerUpdater()).then((r: any) => r.txOutcome || 'committed', (e: any) => e.txOutcome || e.message);
  await vi.waitFor(() => expect(records()).toEqual([]));
  const later = await verdictOf(l.sdk.set(l.sdk.ref(l.db as any, 'zoew_settings/exchange_rate'), 4300));
  expect({ outcome, blocked: nativeWriteRecoveryState(l.db as any).blocked, later }).toEqual({ outcome: 'applied', blocked: 0, later: 'sent' });
});

it('a lost reply whose receipt cannot be read yet ➜ kept as unknown, then decided by itself (no other write, no reload) · nothing stays pending · the connection status hears the end', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  // the hash is real work on another thread: the pretend clock moves on only when none is under way
  const digest = crypto.subtle.digest.bind(crypto.subtle) as (...args: any[]) => Promise<ArrayBuffer>; let hashing = 0;
  vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args: any[]) => { hashing++; try { return await digest(...args); } finally { hashing--; } });
  const second = async () => { for (let i = 0; i < 5 || hashing; i++) await new Promise((resolve) => setImmediate(resolve)); await vi.advanceTimersByTimeAsync(1000); };
  try {
    let receipt: any = null, readable = false;
    const l = lab(vi.fn(), async (_ref: any, updates: any) => {
      receipt = Object.entries(updates).find(([path]) => path.startsWith(NATIVE_WRITE_RECEIPTS + '/'))?.[1];
      throw new Error('disconnect');
    });
    vi.stubGlobal('fetch', async () => { if (!readable) throw new TypeError('Failed to fetch'); return Response.json({ ...receipt, at: Date.now() }); });
    const write = l.sdk.set(l.sdk.ref(l.db as any, 'zoew_settings/exchange_rate'), 4300).then(() => 'sent', (e: any) => e.txOutcome || e.code || e.message);
    let outcome: any = null; void write.then((value: any) => { outcome = value; });
    for (const end = performance.now() + 4000; !receipt && performance.now() < end;) await new Promise((resolve) => setImmediate(resolve));
    expect(receipt).toMatchObject({ uid: 'A' });
    for (let i = 0; i < 60 && outcome === null; i++) await second();
    expect(outcome).not.toBe('sent');
    expect([records().length, nativeWriteRecoveryState(l.db as any).pending]).toEqual([1, 0]);
    const phases: boolean[] = [];
    l.sdk.setConnectionFlowReporter(() => phases.push(nativeWriteRecoveryState(l.db as any).recovering));
    readable = true;
    for (let i = 0; i < 90 && records().length; i++) await second();
    expect(records()).toEqual([]);
    for (let i = 0; i < 5 && phases.at(-1) !== false; i++) await second();
    expect(phases.at(-1)).toBe(false);
    expect(nativeWriteRecoveryState(l.db as any)).toMatchObject({ blocked: 0, pending: 0, recovering: false, deferred: false });
  } finally { vi.useRealTimers(); }
});

it('a write refused while recovery is blocked says so (`write_recovery_pending`) — never the session-switch code', async () => {
  let resolve!: (v: any) => void;
  const first = lab(vi.fn(), () => new Promise((r) => { resolve = r; }));
  const write = first.sdk.set(first.sdk.ref(first.db as any, 'zoew_settings/exchange_rate'), 4200);
  await vi.waitFor(() => expect(resolve).toBeTypeOf('function'));
  await first.sdk.deleteApp(first.app as any);
  vi.stubGlobal('fetch', async () => Response.json({ uid: 'A', hash: 'f'.repeat(64), at: Date.now() }));
  const second = lab(vi.fn());
  const verdict = await verdictOf(second.sdk.set(second.sdk.ref(second.db as any, 'zoew_settings/exchange_rate'), 4300));
  const gated = await verdictOf(second.sdk.set(second.sdk.ref(second.db as any, 'zoew_settings/exchange_rate'), 4400));
  resolve(undefined); await write.catch(() => {});
  expect({ verdict, gated, blocked: nativeWriteRecoveryState(second.db as any).blocked > 0, sets: second.sets.length })
    .toEqual({ verdict: 'write_recovery_pending', gated: 'write_recovery_pending', blocked: true, sets: 0 });
});

it('A968 ៖ ការសរសេរចាស់ដែលបាត់ចម្លើយពេលជុំផ្ទៀងផ្ទាត់កំពុងរត់ ➜ ការកែថ្មីរង់ចាំជុំបន្ទាប់ចប់សិន · តម្លៃចាស់មិនដែលជាន់លើតម្លៃថ្មី', async () => {
  const RATE = 'zoew_settings/exchange_rate', sent: number[] = [], replies: any[] = [];
  const l = lab(vi.fn(), (_ref: any, updates: any) => new Promise((resolve, reject) => { sent.push(updates[RATE]); replies.push({ resolve, reject }); }));
  const reply = async (at: number) => { await vi.waitFor(() => expect(replies.length).toBeGreaterThan(at)); return replies[at]; };
  const slowRead = { hold: false, free: null as (() => void) | null };
  const nextSlowRead = async () => { slowRead.free = null; slowRead.hold = true; await vi.waitFor(() => expect(slowRead.free).toBeTypeOf('function')); return slowRead.free!; };
  vi.stubGlobal('fetch', async () => {
    if (slowRead.hold) { slowRead.hold = false; await new Promise<void>((free) => { slowRead.free = free; }); }
    return Response.json(null);
  });
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  let holdHash = false, freeHash: (() => void) | null = null;
  vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args: any) => {
    if (holdHash) { holdHash = false; await new Promise<void>((free) => { freeHash = free; }); }
    return (digest as any)(...args);
  });
  const save = (rate: number) => verdictOf(l.sdk.set(l.sdk.ref(l.db as any, RATE), rate));

  const first = save(4100);
  const lost = await reply(0);
  holdHash = true;
  const second = save(4150);
  await vi.waitFor(() => expect(freeHash).toBeTypeOf('function'));
  lost.reject(new Error('internal_error'));
  await first;
  const endFirstRound = await nextSlowRead();
  freeHash!();
  (await reply(1)).reject(new Error('internal_error'));
  await second;
  const third = save(4200);
  endFirstRound();
  (await reply(2)).resolve();
  const endSecondRound = await nextSlowRead();
  for (let turn = 0; turn < 50; turn++) await new Promise((next) => setTimeout(next, 0));
  endSecondRound();
  for (let at = 3; at < 5; at++) (await reply(at)).resolve();
  expect(await third).toBe('sent');
  await vi.waitFor(() => expect(nativeWriteRecoveryState(l.db as any).recovering).toBe(false));
  expect({ sent, rows: records().length, blocked: nativeWriteRecoveryState(l.db as any).blocked }).toEqual({ sent: [4100, 4150, 4100, 4150, 4200], rows: 0, blocked: 0 });
});
