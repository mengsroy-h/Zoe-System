/**
 * ⛔ «កែទឹកប្រាក់/កញ្ចប់» សរសេរ ledger ថ្ងៃ និងខែ ជា transaction ពីរដាច់គ្នា (intent `revenue-delta` គ្មាន `companion`)។
 *    ទូរស័ព្ទបិទក្រោយថ្ងៃចុះ មុនខែចុះ ➜ ពេលបើកវិញ recovery ត្រូវបញ្ចប់ពាក់កណ្តាលដែលនៅខ្វះ ម្តងគត់ ៖
 *    · Firebase (A997) ៖ SDK ពិតហៅ updater លើកទី ១ ដោយ `null` ពេលគ្មាន listener លើផ្លូវនោះ (វាស់លើ emulator ៖ `seen [null] committed false`)
 *      ➜ updater ដែលត្រឡប់ `undefined` បញ្ឈប់ transaction មុនសួរ server ➜ ជួរជាប់ `blocked` ហើយខែខ្វះជារៀងរហូត។
 *      ច្បាប់ ៖ replay រង់ចាំតម្លៃពិតពី server (`txHoldServerValue()`) មុនបើក transaction។
 *    · Supabase (A998) ៖ ផ្ញើ op ដើមវិញក្នុង window ➜ conflict (ឧបករណ៍ផ្សេងសរសេរ) ធ្លាប់ទម្លាក់ជួរ ➜ ខែខ្វះ · ហួស window ធ្លាប់ `blocked`
 *      ទោះ ring បង្ហាញថាចុះរួច។ ច្បាប់ ៖ conflict ក្នុង window = មិនដែលចុះ ➜ អនុវត្ត intent · ហួស window ➜ ring សម្រេច · ring រុញចេញ ➜ HOLD។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { LEDGER_COMPANION_RULES, LEDGER_OP_RING_MAX, addRevenueToDailyAndMonthlyRecord, ledgerDeltaCompanion, ledgerDeltaIntent, ledgerJournalUpdate } from '../../../../ZoeW/src/domain/ledger';
import { nativeWriteRecoveryState } from '../../../../ZoeW/src/services/native-write-recovery';
import { SB_OP_REPLAY_SAFE_MS, SbNetworkError, SbRpcError, createSupabaseDatabase } from '../../../../ZoeW/src/services/supabase-rtdb';
import { withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { acceptFixtureSession } from './helpers/accepted-session';

const DAY = '2026-10-14', MONTH = '2026-10';
const DAILY = 'zoew_daily_revenue_cod_dod/' + DAY, MONTHLY = 'zoew_monthly_revenue_cod_dod', ITEM = 'zoew_scan_history_cod_dod/item1';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const copy = (value: any) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const day = { codDollar: 40, dodDollar: 0, totalCount: 2, op: 'op_prior_day', ops: { op_prior_day: 3 } };
const months = { [MONTH]: { codDollar: 90, dodDollar: 1, totalCount: 5, op: 'op_prior_mon', ops: { op_prior_mon: 3 } } };
const delta = (bucket: 'daily' | 'monthly', token: string, companion?: any) => ({ ...ledgerDeltaIntent(bucket, bucket === 'daily' ? DAY : MONTH, 3.5, 1.25, 1, companion), token });
const dayIntent = delta('daily', 'op_mine_day_01'), monthIntent = delta('monthly', 'op_mine_mon_01');
const others = (value: any, bucket: 'daily' | 'monthly', count: number, tag = 'dev') => {
    let record = copy(value);
    for (let i = 0; i < count; i++) record = ledgerJournalUpdate(record, { ...ledgerDeltaIntent(bucket, bucket === 'daily' ? DAY : MONTH, 1, 0, 1), token: 'op_other_' + tag + '_' + String(i).padStart(2, '0') });
    return record;
};
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Firebase ៖ replay ពេលបើក App ត្រជាក់ (គ្មាន listener លើ ledger នៅឡើយ)', () => {
    const host = 'https://adjust.firebaseio.com';
    const pathOf = (ref: any) => String(ref).slice(host.length + 1);
    const rows = () => Object.keys(localStorage).filter((k) => k.startsWith('zoew_connection_writes_v1:')).map((k) => JSON.parse(localStorage.getItem(k)!));
    beforeEach(() => {
        localStorage.clear(); firebaseState.authGeneration++;
        const chains = new Map<string, Promise<any>>();
        vi.stubGlobal('navigator', { onLine: true, locks: { request: (name: string, options: any, callback?: any) => {
            const run = typeof options === 'function' ? options : callback;
            const next = (chains.get(name) || Promise.resolve()).then(() => run({ name }));
            chains.set(name, next.catch(() => {}));
            return next;
        } } });
    });

    /** SDK ក្លែងដែលមាន cache ដូច SDK ពិត ៖ គ្មាន listener ➜ updater ទទួល `null` · `undefined` ➜ បញ្ឈប់ភ្លាមដោយមិនសួរ server */
    function boot(server: Record<string, any>, journal: any[], readFails = false) {
        const live = new Map<string, number>(), writes: string[] = [], seen: Record<string, any[]> = {}, kept: any[] = [];
        vi.stubGlobal('fetch', async (url: string) => Response.json(server[decodeURIComponent(new URL(String(url)).pathname).replace(/^\/|\.json$/g, '')] ?? null));
        const app = { options: { databaseURL: host } }, auth = { app, currentUser: { uid: 'A', getIdToken: async () => 'fake-token' } }, db = { app };
        const raw = {
            getAuth: () => auth, getDatabase: () => db, ref: (_db: any, path = '') => ({ toString: () => host + '/' + path }),
            update: vi.fn(async () => {}), set: vi.fn(async () => {}), deleteApp: async () => {}, off: () => {},
            onValue: (ref: any, cb: any, fail: any) => {
                const path = pathOf(ref); let on = true;
                setTimeout(() => {
                    if (!on) return;
                    if (readFails) { fail(Object.assign(new Error('permission_denied at /' + path), { code: 'PERMISSION_DENIED' })); return; }
                    live.set(path, (live.get(path) || 0) + 1); cb({ val: () => copy(server[path] ?? null) });
                }, 5);
                return () => { on = false; live.set(path, Math.max(0, (live.get(path) || 0) - 1)); };
            },
            runTransaction: async (ref: any, updater: any) => {
                const path = pathOf(ref), cached = live.get(path) ? copy(server[path] ?? null) : null;
                (seen[path] ||= []).push(cached);
                let next = updater(copy(cached));
                if (next === undefined) return { committed: false, snapshot: { val: () => cached } };
                kept.push(...rows().filter((r) => r.intent && r.ops[0].p.join('/') === path));
                await wait(1);
                if (JSON.stringify(cached) !== JSON.stringify(server[path] ?? null)) {
                    next = updater(copy(server[path] ?? null));
                    if (next === undefined) return { committed: false, snapshot: { val: () => copy(server[path] ?? null) } };
                }
                server[path] = copy(next); writes.push(path);
                return { committed: true, snapshot: { val: () => copy(next) } };
            }
        };
        const sdk = withTransactionOutcomeResolution(raw as any); sdk.getAuth(app as any); sdk.getDatabase(app as any);
        Object.assign(firebaseState, { firebaseConfig: app.options, fb: sdk, auth, db, isDatabaseInitialized: true, isInitializingFirebase: false,
            firebaseSdkUnavailable: false, isDatabaseConnected: true, serverClockTrusted: true, sessionExpiryCheck: 'live', authLoginOperation: null });
        localStorage.setItem('zoew_firebase_config', JSON.stringify(app.options));
        acceptFixtureSession();
        const scope = host + '/|A', topic = 'firebase';
        journal.forEach((row, index) => {
            const opId = 'native_' + String(index).padStart(32, 'a');
            localStorage.setItem('zoew_connection_writes_v1:' + encodeURIComponent(scope) + ':' + encodeURIComponent(topic) + ':' + opId,
                JSON.stringify({ v: 1, scope, topic, opId, sentAfter: 0, stage: 'sent', queuedAt: Date.now() - 3 * 86400000, ...row }));
        });
        return { sdk, db, writes, seen, server, kept };
    }
    const row = (path: string, base: any, intent: any, stage = 'sent') => ({ stage, intent, ops: [{ k: 'cas', p: path.split('/'), x: base, v: ledgerJournalUpdate(copy(base), intent) }] });
    const settled = async (lab: any) => {
        const verdict = await lab.sdk.set(lab.sdk.ref(lab.db, 'zoew_settings/exchange_rate'), 4300).then(() => 'sent', (e: any) => e.code || e.message);
        return { verdict, rows: rows().length, blocked: nativeWriteRecoveryState(lab.db).blocked };
    };

    it('⛔ ថ្ងៃចុះរួច · ខែមិនទាន់ចុះ ➜ ខែទទួលការកែម្តងគត់ · ឧបករណ៍មិនជាប់', async () => {
        const lab = boot({ [DAILY]: ledgerJournalUpdate(copy(day), dayIntent), [MONTHLY]: copy(months) }, [row(DAILY, day, dayIntent), row(MONTHLY, months, monthIntent)]);
        expect(await settled(lab)).toEqual({ verdict: 'sent', rows: 0, blocked: 0 });
        expect(lab.writes).toEqual([MONTHLY]);
        expect(lab.server[DAILY]).toMatchObject({ codDollar: 43.5, dodDollar: 1.25, totalCount: 3 });
        expect(lab.server[MONTHLY][MONTH]).toMatchObject({ codDollar: 93.5, dodDollar: 2.25, totalCount: 6 });
        expect(lab.seen[MONTHLY][0], 'transaction ចាប់ផ្តើមពីតម្លៃពិតរបស់ server').toEqual(months);
    });

    it('ថ្ងៃ និងខែមិនទាន់ចុះ (ខែ `prepared`) ➜ ចុះទាំងពីរម្តង · journal ខែកត់ base ពិត មិនមែន null', async () => {
        const lab = boot({ [DAILY]: copy(day), [MONTHLY]: copy(months) }, [row(DAILY, day, dayIntent), row(MONTHLY, months, monthIntent, 'prepared')]);
        expect(await settled(lab)).toEqual({ verdict: 'sent', rows: 0, blocked: 0 });
        expect([...lab.writes].sort()).toEqual([DAILY, MONTHLY].sort());
        expect(lab.server[MONTHLY][MONTH]).toMatchObject({ codDollar: 93.5, totalCount: 6 });
        const kept = lab.kept.filter((r) => r.ops[0].p[0] === MONTHLY);
        expect(kept.length).toBeGreaterThan(0);
        expect(kept.every((r) => r.ops[0].x !== null), 'ទូរស័ព្ទបិទម្តងទៀតនៅចំណុចនេះ ➜ ជួរនៅសម្រេចបាន').toBe(true);
    });

    it('control ៖ ចុះរួចទាំងពីរ (ចម្លើយបាត់) ➜ គ្មានការសរសេរថែម', async () => {
        const lab = boot({ [DAILY]: ledgerJournalUpdate(copy(day), dayIntent), [MONTHLY]: ledgerJournalUpdate(copy(months), monthIntent) }, [row(DAILY, day, dayIntent), row(MONTHLY, months, monthIntent)]);
        expect(await settled(lab)).toEqual({ verdict: 'sent', rows: 0, blocked: 0 });
        expect(lab.writes).toEqual([]);
    });

    it('ឧបករណ៍ផ្សេងសរសេរខែនៅចន្លោះ (ring នៅមាន token មុន) ➜ ការកែបូកលើតម្លៃថ្មី', async () => {
        const lab = boot({ [DAILY]: ledgerJournalUpdate(copy(day), dayIntent), [MONTHLY]: others(months, 'monthly', 4) }, [row(MONTHLY, months, monthIntent)]);
        expect(await settled(lab)).toEqual({ verdict: 'sent', rows: 0, blocked: 0 });
        expect(lab.server[MONTHLY][MONTH]).toMatchObject({ codDollar: 97.5, dodDollar: 2.25, totalCount: 10 });
    });

    it('control ៖ ring រុញ token ចេញអស់ (១២ ការសរសេរក្រោយ) ➜ HOLD មិនទាយ', async () => {
        const lab = boot({ [MONTHLY]: others(months, 'monthly', LEDGER_OP_RING_MAX + 1) }, [row(MONTHLY, months, monthIntent)]);
        expect(await settled(lab)).toEqual({ verdict: 'write_recovery_pending', rows: 1, blocked: 1 });
        expect(lab.writes).toEqual([]);
    });

    it('ដកវិញ (barcode នៅតម្លៃចាស់) លើ cache ទទេ ➜ គណនាពីតម្លៃពិត មិនមែនពី null', async () => {
        const companion = ledgerDeltaCompanion('item1', 'B1', 15, 0, 10, 0);
        const intent = delta('monthly', 'op_mine_mon_02', companion);
        const lab = boot({ [MONTHLY]: ledgerJournalUpdate(copy(months), intent), [ITEM]: { id: 'item1', barcodes: [{ code: 'B1', cod: 10, dod: 0 }] } }, [row(MONTHLY, months, intent)]);
        expect(await settled(lab)).toEqual({ verdict: 'sent', rows: 0, blocked: 0 });
        expect(lab.server[MONTHLY][MONTH]).toMatchObject({ codDollar: 90, dodDollar: 1, totalCount: 5 });
        expect(lab.seen[MONTHLY][0]).not.toBeNull();
    });

    it('ជួរកំណែចាស់គ្មាន intent (CAS ថ្ងៃមាន token) លើ cache ទទេ ➜ ចុះម្តង', async () => {
        const next = ledgerJournalUpdate(copy(day), dayIntent);
        const lab = boot({ [DAILY]: copy(day) }, [{ ops: [{ k: 'cas', p: DAILY.split('/'), x: day, v: next }] }]);
        expect(await settled(lab)).toEqual({ verdict: 'sent', rows: 0, blocked: 0 });
        expect(lab.server[DAILY]).toEqual(next);
    });

    it('control ៖ rules បដិសេធការអានពេលរង់ចាំតម្លៃ ➜ HOLD ភ្លាម មិនព្យួរ', async () => {
        const lab = boot({ [MONTHLY]: copy(months) }, [row(MONTHLY, months, monthIntent)], true);
        expect(await settled(lab)).toEqual({ verdict: 'write_recovery_pending', rows: 1, blocked: 1 });
        expect(lab.writes).toEqual([]);
    });
});

describe('Supabase ៖ ការកែដោយដៃដែលដាច់កណ្តាល', () => {
    function fakeServer() {
        let seq = 0;
        const docs = new Map<string, any>(), done = new Map<string, any>(), writes: { opId: string; k: string; ok: boolean }[] = [];
        const docOf = (k: string) => (docs.has(k) ? docs.get(k) : null);
        const apply = (args: any) => {
            const prior = done.get(args.p_op_id);
            if (prior) return { ...prior, replayed: true, now: Date.now() };
            const op = args.p_ops[0], k = op.p.join('/');
            const [root, key] = op.p, whole = op.p.length === 1;
            const children = [...docs.entries()].filter(([name]) => name.startsWith(root + '/')).map(([name, v]) => [name.split('/')[1], v]);
            const held = whole ? children.length ? Object.fromEntries(children) : null : docOf(k);
            if (JSON.stringify(op.x ?? null) !== JSON.stringify(held)) { writes.push({ opId: args.p_op_id, k, ok: false }); return { ok: false, conflict: true, now: Date.now(), value: held }; }
            seq++;
            const changed = whole ? Object.entries(op.v) : [[key, op.v]];
            for (const [name, v] of changed) docs.set(root + '/' + name, v);
            writes.push({ opId: args.p_op_id, k, ok: true });
            const result = { ok: true, seq, now: Date.now(), docs: changed.map(([name, v]: any) => ({ r: root, k: name, v, s: seq })) };
            done.set(args.p_op_id, result);
            return result;
        };
        const rows = () => [...docs.entries()].map(([k, v]) => ({ r: k.split('/')[0], k: k.split('/')[1], v, s: seq }));
        const transport = {
            rpc: async (fn: string, args: any) => {
                if (fn === 'zoe_pull') return { seq, more: false, reset: true, head: seq, tenant: 't1', now: Date.now(), rows: rows() };
                if (fn !== 'zoe_write_v2') throw new SbNetworkError('unexpected ' + fn);
                return apply(args);
            },
            ping: async () => true, subscribe: () => () => {}
        };
        return { transport, writes, done, set: (k: string, v: any) => { seq++; docs.set(k, v); }, get: docOf };
    }
    const makeJournal = () => {
        const rows = new Map<string, any>();
        return { rows, put: (row: any) => { rows.set(row.opId, structuredClone(row)); return true; },
            list: (scope: string, topic: string) => [...rows.values()].filter((x) => x.scope === scope && x.topic === topic),
            remove: (_scope: string, _topic: string, id: string) => rows.delete(id) };
    };
    const OP = 'operation_abcdefghijkl';
    const saved = (age: number) => ({ v: 1, writeProtocol: 2, scope: 'scope', topic: 'zoe:t1', opId: OP, stage: 'sent', uncertain: true,
        sentAfter: Date.now() - age, queuedAt: Date.now() - age, ops: [{ k: 'cas', p: DAILY.split('/'), x: day, v: ledgerJournalUpdate(copy(day), dayIntent) }], intent: dayIntent });
    async function open(server: ReturnType<typeof fakeServer>, journal: any, hooks: any = {}, rules: any = LEDGER_COMPANION_RULES) {
        const db = createSupabaseDatabase(server.transport as any, { onListenerError: () => {}, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown: () => {}, ...hooks },
            { retryStepsMs: [5, 10, 600000], pollFallbackMs: 600000, rpcTimeoutMs: 1000, writeJournal: journal, ledgerCompanion: rules });
        db.setTenantTopic('zoe:t1'); db.setAuthed(true, 'scope'); db.onValue(db.ref(DAILY), () => {});
        return db;
    }
    async function recover(onServer: any, age: number, landed = false) {
        const server = fakeServer(), journal = makeJournal();
        server.set(DAILY, onServer); journal.put(saved(age));
        if (landed) server.done.set(OP, { ok: true, seq: 1, now: Date.now(), docs: [] });
        const db = await open(server, journal);
        for (let i = 0; i < 100 && journal.rows.size; i++) await wait(5);
        for (let i = 0; i < 20; i++) await wait(5);
        const out = { cod: server.get(DAILY).codDollar, count: server.get(DAILY).totalCount, rows: journal.rows.size, blocked: db.recoveryState().blocked, landed: server.writes.filter((w) => w.ok).length };
        db.close('test');
        return out;
    }
    const FRESH = 60000, OLD = SB_OP_REPLAY_SAFE_MS + 3600000;

    it('⛔ បើកវិញភ្លាម តែឧបករណ៍ផ្សេងសរសេរនៅចន្លោះ ➜ ការកែមិនបាត់ (បូកលើតម្លៃថ្មីម្តង)', async () => {
        expect(await recover(others(day, 'daily', 3), FRESH)).toEqual({ cod: 46.5, count: 6, rows: 0, blocked: 0, landed: 1 });
    });
    it('⛔ បើកវិញភ្លាម ហើយ ring រុញ token ចេញអស់ ➜ conflict ក្នុង window បញ្ជាក់ថាមិនដែលចុះ ➜ បូកម្តង', async () => {
        expect(await recover(others(day, 'daily', LEDGER_OP_RING_MAX + 1), FRESH)).toEqual({ cod: 56.5, count: 16, rows: 0, blocked: 0, landed: 1 });
    });
    it('control ៖ ចុះរួច (ចម្លើយបាត់) ហើយបើកវិញភ្លាម ➜ server ឆ្លើយចម្លើយចាស់ · មិនបូកស្ទួន', async () => {
        expect(await recover(others(ledgerJournalUpdate(copy(day), dayIntent), 'daily', LEDGER_OP_RING_MAX + 1), FRESH, true)).toEqual({ cod: 56.5, count: 16, rows: 0, blocked: 0, landed: 0 });
    });
    it('⛔ ទុកលើស ២ ថ្ងៃ ៖ ring បង្ហាញថាចុះរួច ➜ ឧបករណ៍មិនជាប់ · មិនបូកស្ទួន', async () => {
        expect(await recover(others(ledgerJournalUpdate(copy(day), dayIntent), 'daily', 5), OLD)).toEqual({ cod: 48.5, count: 8, rows: 0, blocked: 0, landed: 0 });
    });
    it('⛔ ទុកលើស ២ ថ្ងៃ ៖ ring បង្ហាញថាមិនទាន់ចុះ ➜ បូកម្តង', async () => {
        expect(await recover(copy(day), OLD)).toEqual({ cod: 43.5, count: 3, rows: 0, blocked: 0, landed: 1 });
        expect(await recover(others(day, 'daily', 5), OLD)).toEqual({ cod: 48.5, count: 8, rows: 0, blocked: 0, landed: 1 });
    });
    it('control ៖ ទុកលើស ២ ថ្ងៃ ហើយ ring រុញ token ចេញអស់ ➜ HOLD មិនទាយ', async () => {
        expect(await recover(others(day, 'daily', LEDGER_OP_RING_MAX + 1), OLD)).toEqual({ cod: 53, count: 15, rows: 1, blocked: 1, landed: 0 });
    });
    it('⛔ ទូរស័ព្ទបិទម្តងទៀតក្រោយ conflict មុនបូក ➜ ជួរនៅ (មិនដែលផ្ញើ) · បើកវិញបូកម្តងគត់', async () => {
        const server = fakeServer(), journal = makeJournal();
        server.set(DAILY, others(day, 'daily', LEDGER_OP_RING_MAX + 1)); journal.put(saved(FRESH));
        let stopped = false;
        const cut: any = await open(server, journal, { onWriteRecovery: () => { stopped = true; cut.close('reload'); } });
        for (let i = 0; i < 100 && !stopped; i++) await wait(5);
        cut.close('test');
        expect(stopped).toBe(true);
        expect(server.writes.filter((w) => w.ok)).toHaveLength(0);
        expect([...journal.rows.values()].map((r) => [r.opId, r.stage, r.uncertain, r.sentAfter])).toEqual([[OP, 'queued', false, 0]]);
        for (let round = 0; round < 2; round++) {
            const db = await open(server, journal);
            for (let i = 0; i < 100 && journal.rows.size; i++) await wait(5);
            for (let i = 0; i < 20; i++) await wait(5);
            expect({ cod: server.get(DAILY).codDollar, rows: journal.rows.size, blocked: db.recoveryState().blocked }).toEqual({ cod: 56.5, rows: 0, blocked: 0 });
            db.close('test');
        }
    });

    /**
     * ⛔ ដាច់លើកទី ២ (A1011) ៖ recovery បូកការកែដោយ op ថ្មី ហើយទូរស័ព្ទបិទម្តងទៀតមុនចម្លើយមកដល់។ ធ្លាប់ ៖ ជួរដើមនិយាយថា «មិនដែលផ្ញើ» ហើយជួរ op ថ្មីគ្មាន intent
     *    ➜ ក្រោយឧបករណ៍ផ្សេងសរសេរ ≥ ១២ ដង (ring រុញ token ចេញ) ការកែត្រូវបូកម្តងទៀតដោយស្ងាត់ (លើ `main` ៖ 59.5 ➜ 63)។
     *    ច្បាប់ ៖ ជួរ op ថ្មីយក intent និង `follows` (ជួរដែលវាជំនួស) ➜ ពេលវានៅ ជួរដើមលែងសម្រេចអ្វី ៖ op id សម្រេចក្នុង window · ring ក្រោយនោះ · បើមិនដឹង ➜ HOLD។
     */
    const LATER = LEDGER_OP_RING_MAX + 1, DAYS = 3 * 86400000;
    const NEVER_SENT = { stage: 'queued', uncertain: false };
    const row = (companion?: any, extra: any = {}) => {
        const intent = delta('daily', 'op_mine_day_02', companion);
        return { ...saved(FRESH), intent, ops: [{ k: 'cas', p: DAILY.split('/'), x: day, v: ledgerJournalUpdate(copy(day), intent) }], ...extra };
    };
    const price = ledgerDeltaCompanion('item1', 'B1', 13.5, 1.25, 10, 0);
    type Cut = 'landed' | 'lost' | 'before' | 'offline';
    async function twice(first: any, cut: Cut, later: number, { age = 0, undo = false } = {}) {
        const server = fakeServer(), journal = makeJournal(), rpc = server.transport.rpc;
        server.set(DAILY, others(undo ? ledgerJournalUpdate(copy(day), first.intent) : day, 'daily', 3)); journal.put(first);
        if (first.intent.companion) server.set(ITEM, { id: 'item1', barcodes: [{ code: 'B1', cod: undo ? 10 : 13.5, dod: undo ? 0 : 1.25 }] });
        let closed = false;
        const die = () => { closed = true; page.close('reload'); };
        server.transport.rpc = async (fn: string, args: any) => {
            if (fn !== 'zoe_write_v2' || args.p_op_id === OP || closed) return rpc(fn, args);
            if (cut === 'landed') await rpc(fn, args);
            die();
            return new Promise<never>(() => {});
        };
        const page: any = await open(server, journal, cut === 'before' ? { onWriteRecovery: die } : {}, cut !== 'offline' ? undefined
            : { ...LEDGER_COMPANION_RULES, update: (value: any, intent: any) => { page.goOffline(); setTimeout(die, 20); return ledgerJournalUpdate(value, intent); } });
        for (let i = 0; i < 200 && !closed; i++) await wait(5);
        expect(closed).toBe(true);
        if (age) { server.done.clear(); for (const kept of journal.rows.values()) if (kept.sentAfter > 0) kept.sentAfter -= age; }
        server.transport.rpc = rpc;
        server.set(DAILY, others(server.get(DAILY), 'daily', later, 'late'));
        let blocked = 0;
        for (let round = 0; round < 2; round++) {
            const db = await open(server, journal);
            for (let i = 0; i < 60 && journal.rows.size; i++) await wait(5);
            for (let i = 0; i < 10; i++) await wait(5);
            blocked = db.recoveryState().blocked; db.close('test');
        }
        return { cod: server.get(DAILY).codDollar, count: server.get(DAILY).totalCount, rows: journal.rows.size, blocked };
    }
    const once = (later: number, counted = 1, held = 0) => ({ cod: 43 + later + 3.5 * counted, count: 5 + later + counted, rows: held, blocked: held });
    it.each<[string, any, Cut, number, any, any]>([
        ['⛔ កែដោយដៃ ៖ បូករួច តែចម្លើយមិនមក · ឧបករណ៍ផ្សេងសរសេរ ១៣ ➜ មិនបូកលើកទី ២', row(), 'landed', LATER, {}, once(LATER)],
        ['control ៖ ដូចគ្នា តែឧបករណ៍ផ្សេងសរសេរ ៥', row(), 'landed', 5, {}, once(5)],
        ['កែដោយដៃ ៖ ផ្ញើតែមិនដល់ server · ១៣ ➜ បូកម្តង', row(), 'lost', LATER, {}, once(LATER)],
        ['⛔ ទុក ៣ ថ្ងៃ ៖ បូករួច · ៥ ➜ ring សម្រេច · ឧបករណ៍មិនជាប់', row(), 'landed', 5, { age: DAYS }, once(5)],
        ['⛔ ទុក ៣ ថ្ងៃ ៖ មិនដល់ server · ៥ ➜ បូកម្តង · ឧបករណ៍មិនជាប់', row(), 'lost', 5, { age: DAYS }, once(5)],
        ['control ៖ ទុក ៣ ថ្ងៃ · បូករួច · ១៣ ➜ HOLD មិនទាយ', row(), 'landed', LATER, { age: DAYS }, once(LATER, 1, 1)],
        ['control ៖ ទុក ៣ ថ្ងៃ · មិនដល់ server · ១៣ ➜ HOLD មិនទាយ', row(), 'lost', LATER, { age: DAYS }, once(LATER, 0, 1)],
        ['control ៖ បិទមុនបូក · ១៣ ➜ បូកម្តង', row(), 'before', LATER, {}, once(LATER)],
        ['control ៖ បណ្តាញដាច់មុនផ្ញើ ហើយបិទ · ១៣ ➜ បូកម្តង · មិន HOLD', row(), 'offline', LATER, {}, once(LATER)],
        ['⛔ មិនដែលផ្ញើ ហើយទុក ២ ថ្ងៃ · បិទមុនបូក ➜ ការកែមិនបាត់', row(undefined, { ...NEVER_SENT, sentAfter: Date.now() - OLD, queuedAt: Date.now() - OLD }), 'before', 5, {}, once(5)],
        ['⛔ តម្លៃស្កេន (មិនដែលផ្ញើ) ៖ បូករួច · ១៣ ➜ មិនបូកលើកទី ២', row(price, NEVER_SENT), 'landed', LATER, {}, once(LATER)],
        ['⛔ តម្លៃស្កេន (ផ្ញើរួច) ៖ បូករួច · ១៣ ➜ op id សម្រេច · ឧបករណ៍មិនជាប់', row(price), 'landed', LATER, {}, once(LATER)],
        ['⛔ ដកវិញ (barcode នៅតម្លៃចាស់) ៖ មិនដល់ server · ១៣ ➜ ដកម្តង', row(price), 'lost', LATER, { undo: true }, once(LATER, 0)],
        ['control ៖ ដកវិញរួច · ១៣ ➜ មិនដកលើកទី ២', row(price), 'landed', LATER, { undo: true }, once(LATER, 0)],
    ])('ដាច់ ២ ដង · %s', async (_name, first, cut, later, how, want) => { expect(await twice(first, cut, later, how)).toEqual(want); });
    it('control ៖ App នៅបើក · ចម្លើយបាត់ · ១៣ ការសរសេរមុនបណ្តាញត្រឡប់ ➜ conflict បញ្ជាក់ថាមិនដែលចុះ ➜ បូកម្តង មិន HOLD', async () => {
        const server = fakeServer(), journal = makeJournal(), rpc = server.transport.rpc;
        server.set(DAILY, others(day, 'daily', 3)); journal.put(saved(FRESH));
        let lost = false;
        server.transport.rpc = async (fn: string, args: any) => {
            if (fn !== 'zoe_write_v2' || args.p_op_id === OP || lost) return rpc(fn, args);
            lost = true; server.set(DAILY, others(server.get(DAILY), 'daily', LATER, 'late'));
            throw new SbNetworkError('reply lost');
        };
        const db = await open(server, journal);
        for (let i = 0; i < 100 && journal.rows.size; i++) { await wait(5); if (i % 10 === 9) db.onBrowserOnline(); }
        expect({ lost, cod: server.get(DAILY).codDollar, rows: journal.rows.size, blocked: db.recoveryState().blocked }).toEqual({ lost: true, cod: 43 + LATER + 3.5, rows: 0, blocked: 0 });
        db.close('test');
    });
    it.each([
        ['ចុះរួច · ទូរស័ព្ទបិទភ្លាម ➜ ជួរដើមត្រូវដក · មិនបូកលើកទី ២', true, true],
        ['conflict · ទូរស័ព្ទបិទភ្លាម ➜ ជួរដើមនៅ · ការកែមិនបាត់', false, true],
        ['ចុះរួច · App នៅបើក ➜ ចប់ក្នុងទំព័រដដែល', true, false],
        ['conflict · App នៅបើក ➜ ជុំថ្មីបញ្ចប់ក្នុងទំព័រដដែល មិនរង់ចាំបើក App លើកក្រោយ', false, false],
    ])('⛔ ចាកចេញ ហើយចូលគណនីដដែលវិញ ពេល op ថ្មីកំពុងធ្វើដំណើរ · %s', async (_name, landed, dies) => {
        const server = fakeServer(), journal = makeJournal(), rpc = server.transport.rpc;
        server.set(DAILY, others(day, 'daily', 3)); journal.put(saved(FRESH));
        let answer: (() => void) | null = null, answered = false;
        server.transport.rpc = async (fn: string, args: any) => {
            if (answered && dies) return new Promise<never>(() => {});
            if (fn !== 'zoe_write_v2' || args.p_op_id === OP || answer) return rpc(fn, args);
            await new Promise<void>((resolve) => { answer = resolve; });
            if (!landed) server.set(DAILY, others(server.get(DAILY), 'daily', 1, 'between'));
            answered = true;
            return rpc(fn, args);
        };
        const first = await open(server, journal);
        for (let i = 0; i < 100 && !answer; i++) await wait(5);
        first.resetForSignOut(); first.setTenantTopic('zoe:t1'); first.setAuthed(true, 'scope');
        for (let i = 0; i < 20; i++) await wait(5);
        answer!();
        for (let i = 0; i < 20; i++) await wait(5);
        const cod = 43 + 3.5 + (landed ? 0 : 1);
        if (!dies) expect({ cod: server.get(DAILY).codDollar, rows: journal.rows.size }, 'ទំព័រដដែល').toEqual({ cod, rows: 0 });
        first.close('test'); server.transport.rpc = rpc;
        server.set(DAILY, others(server.get(DAILY), 'daily', LATER, 'late'));
        const db = await open(server, journal);
        for (let i = 0; i < 60 && journal.rows.size; i++) await wait(5);
        for (let i = 0; i < 10; i++) await wait(5);
        expect({ cod: server.get(DAILY).codDollar, rows: journal.rows.size, blocked: db.recoveryState().blocked }).toEqual({ cod: cod + LATER, rows: 0, blocked: 0 });
        db.close('test');
    });

    /**
     * ⛔ ថ្ងៃ និងខែ (A1012) ៖ Supabase ផ្ញើម្តងមួយ (write slot) ➜ ខែរង់ចាំចម្លើយរបស់ថ្ងៃ។ ធ្លាប់ ៖ ខែកត់ក្នុង journal តែពេលដល់វេនផ្ញើ ➜ ទូរស័ព្ទបិទពេលថ្ងៃ
     *    កំពុងធ្វើដំណើរ ➜ ថ្ងៃ +3.5 · ខែ +0 ជារៀងរហូត ដោយគ្មានសារ (វាស់លើ App ពិត + Postgres ពិត)។
     *    ច្បាប់ ៖ ការកែដោយដៃកត់ `queued` តាំងពី op កើត · App នៅបើក ហើយ transaction ចប់ដោយមិនបានផ្ញើ ➜ ជួរនោះត្រូវដក (domain កែតម្រូវខ្លួនឯង)។
     */
    const ended = () => Object.assign(new Error('Connection session changed'), { code: 'CONNECTION_SCOPE_CHANGED', noRetry: true, txOutcome: 'not-applied' });
    const press = (db: any, signedIn = () => true) => {
        Object.assign(firebaseState, { db, dbRefDailyRevenue: db.ref('zoew_daily_revenue_cod_dod'), dbRefMonthlyRevenue: db.ref(MONTHLY),
            fb: { __supabase: true, ref: (_db: any, path: string) => db.ref(path), runTransaction: (ref: any, updater: any) => signedIn() ? db.runTransaction(ref, updater) : Promise.reject(ended()) } });
        const applied: any = addRevenueToDailyAndMonthlyRecord(DAY, 3.5, 1.25, 1);
        return Promise.allSettled([applied.dailyServer, applied.monthlyServer]);
    };
    const stage = () => { const server = fakeServer(), journal = makeJournal(); server.set(DAILY, others(day, 'daily', 3)); server.set(MONTHLY + '/' + MONTH, others(months, 'monthly', 3)[MONTH]); return { server, journal, rpc: server.transport.rpc }; };
    const busy = (server: any, count: number) => { if (!count) return; server.set(DAILY, others(server.get(DAILY), 'daily', count, 'late')); server.set(MONTHLY + '/' + MONTH, others({ [MONTH]: server.get(MONTHLY + '/' + MONTH) }, 'monthly', count, 'late')[MONTH]); };
    const reopen = async (server: any, journal: any) => {
        let blocked = 0;
        for (let round = 0; round < 2; round++) {
            const db = await open(server, journal);
            for (let i = 0; i < 60 && journal.rows.size; i++) await wait(5);
            for (let i = 0; i < 10; i++) await wait(5);
            blocked = db.recoveryState().blocked; db.close('test');
        }
        return { day: server.get(DAILY).codDollar, month: server.get(MONTHLY + '/' + MONTH).codDollar, rows: journal.rows.size, blocked };
    };
    const both = (later: number, held = 0) => ({ day: 43 + later + 3.5, month: 93 + later + 3.5, rows: held, blocked: held });
    it.each<[string, boolean, number]>([
        ['⛔ ថ្ងៃចុះរួច តែចម្លើយមិនមក', true, 0],
        ['⛔ ថ្ងៃចុះរួច · ឧបករណ៍ផ្សេងសរសេរ ១៣', true, LATER],
        ['⛔ ថ្ងៃមិនដល់ server', false, 0],
        ['⛔ ថ្ងៃមិនដល់ server · ឧបករណ៍ផ្សេងសរសេរ ១៣', false, LATER],
    ])('ទូរស័ព្ទបិទពេលថ្ងៃកំពុងធ្វើដំណើរ ➜ ថ្ងៃ និងខែទទួលការកែម្តងគត់ដូចគ្នា · %s', async (_name, landed, later) => {
        const { server, journal, rpc } = stage();
        let kept: any = null;
        server.transport.rpc = async (fn: string, args: any) => {
            if (fn !== 'zoe_write_v2' || kept) return rpc(fn, args);
            if (landed) await rpc(fn, args);
            await wait(20); kept = makeJournal();
            for (const row of journal.rows.values()) kept.put(row);
            return new Promise<never>(() => {});
        };
        const page = await open(server, journal);
        void press(page);
        for (let i = 0; i < 200 && !kept; i++) await wait(5);
        expect([...kept.rows.values()].map((r: any) => [r.ops[0].p[0], r.stage]).sort(), 'ពេលដាច់ ៖ ទាំងពីរនៅក្នុង journal').toEqual([[DAILY.split('/')[0], 'sent'], [MONTHLY, 'queued']]);
        page.close('reload'); await wait(20);
        expect(journal.rows.size, 'ប្តូរ Config ឬបិទ database handle ➜ ជួរទាំងពីរនៅដដែល').toBe(2);
        server.transport.rpc = rpc; busy(server, later);
        expect(await reopen(server, kept)).toEqual(both(later));
    });
    it.each<[string, 'gone' | 'back' | 'accepted']>([
        ['ចាកចេញ ហើយបិទ App ➜ បើកវិញ', 'gone'],
        ['ចូលគណនីដដែលវិញភ្លាម ➜ ចប់ក្នុងទំព័រដដែល', 'back'],
        ['វគ្គដដែលត្រូវទទួលស្គាល់ម្តងទៀត ➜ ចប់ក្នុងទំព័រដដែល', 'accepted'],
    ])('⛔ វគ្គចប់ពេលថ្ងៃកំពុងធ្វើដំណើរ ➜ ថ្ងៃ និងខែទទួលការកែម្តងគត់ដូចគ្នា · %s', async (_name, next) => {
        const { server, journal, rpc } = stage();
        let answer: (() => void) | null = null, session = 1;
        server.transport.rpc = async (fn: string, args: any) => { if (fn === 'zoe_write_v2' && !answer) await new Promise<void>((resolve) => { answer = resolve; }); return rpc(fn, args); };
        const page = await open(server, journal, { writeSessionWitness: () => { const mine = session; return () => mine === session; } });
        const done = press(page, () => session === 1);
        for (let i = 0; i < 100 && !answer; i++) await wait(5);
        session++;
        if (next === 'accepted') expect(page.resumeAcceptedSession()).toBe(true); else page.resetForSignOut();
        if (next === 'back') { page.setTenantTopic('zoe:t1'); page.setAuthed(true, 'scope'); }
        for (let i = 0; i < 20; i++) await wait(5);
        answer!(); await done;
        for (let i = 0; i < 20; i++) await wait(5);
        expect([server.get(DAILY).codDollar, server.get(MONTHLY + '/' + MONTH).codDollar, journal.rows.size]).toEqual(next === 'gone' ? [46.5, 93, 2] : [46.5, 96.5, 0]);
        page.close('test');
        busy(server, LATER);
        expect(await reopen(server, journal)).toEqual(both(LATER));
    });
    it('⛔ ចូលគណនីដដែលវិញមុនការសាកចាស់ចប់ · domain ផ្ញើខែសារថ្មី ហើយទូរស័ព្ទបិទភ្លាម ➜ ជួរមិនទាន់ផ្ញើចាស់ត្រូវដក · មិនបូកលើកទី ២', async () => {
        const { server, journal, rpc } = stage();
        let answer: (() => void) | null = null, session = 1, kept: any = null;
        server.transport.rpc = async (fn: string, args: any) => {
            if (kept) return new Promise<never>(() => {});
            if (fn === 'zoe_write_v2' && !answer) await new Promise<void>((resolve) => { answer = resolve; });
            const reply = await rpc(fn, args);
            if (fn !== 'zoe_write_v2' || args.p_ops[0].p[0] !== MONTHLY) return reply;
            kept = makeJournal();
            for (const row of journal.rows.values()) kept.put(row);
            return new Promise<never>(() => {});
        };
        const page = await open(server, journal, { writeSessionWitness: () => { const mine = session; return () => mine === session; } });
        void press(page);
        for (let i = 0; i < 100 && !answer; i++) await wait(5);
        session++; page.resetForSignOut(); page.setTenantTopic('zoe:t1'); page.setAuthed(true, 'scope');
        for (let i = 0; i < 20; i++) await wait(5);
        answer!();
        for (let i = 0; i < 100 && !kept; i++) await wait(5);
        expect(server.get(MONTHLY + '/' + MONTH).codDollar, 'ការសាកសារថ្មីរបស់ខែចុះរួច').toBe(96.5);
        expect([...kept.rows.values()].filter((row: any) => row.ops[0].p[0] === MONTHLY).map((row: any) => row.stage), 'ជួរខែតែមួយ').toEqual(['sent']);
        page.close('test'); server.transport.rpc = rpc;
        busy(server, LATER);
        expect(await reopen(server, kept)).toEqual(both(LATER));
    });
    it.each([['ចុះរួច', true], ['មិនដល់ server', false]])('⛔ App នៅបើក · ថ្ងៃផ្ញើ ចម្លើយបាត់ (%s) · ការសួរឡើងវិញត្រូវបដិសេធ ➜ «មិនដឹង» ➜ ជួរនៅ រហូត recovery សម្រេចក្នុងវគ្គដដែល ➜ បូកម្តងគត់', async (_name, landed) => {
        const { server, journal, rpc } = stage();
        let first = '', refused = 0;
        server.transport.rpc = async (fn: string, args: any) => {
            if (fn !== 'zoe_write_v2' || args.p_ops[0].p[0] === MONTHLY || first && args.p_op_id !== first) return rpc(fn, args);
            if (first) { refused++; throw new SbRpcError('internal error', 'XX000', 500, ''); }
            first = args.p_op_id;
            if (landed) await rpc(fn, args);
            throw new SbNetworkError('reply lost');
        };
        const page = await open(server, journal), taken: string[] = [], remove = journal.remove;
        journal.remove = (scope: string, topic: string, id: string) => { if (id === first) taken.push(server.get(DAILY).codDollar + ''); return remove(scope, topic, id); };
        const done = press(page), online = setInterval(() => page.onBrowserOnline(), 10);
        const [day1] = await done;
        expect((day1 as any).value).toMatchObject({ unknown: true });
        expect(refused).toBeGreaterThan(0);
        for (let i = 0; i < 100 && journal.rows.size; i++) await wait(5);
        for (let i = 0; i < 10; i++) await wait(5);
        clearInterval(online);
        expect({ day: server.get(DAILY).codDollar, month: server.get(MONTHLY + '/' + MONTH).codDollar, rows: journal.rows.size, blocked: page.recoveryState().blocked }).toEqual(both(0));
        expect(taken.length && taken.every((cod) => cod === '46.5'), 'ភស្តុតាងត្រូវដកតែក្រោយលុយឈរក្នុងថ្ងៃ').toBe(true);
        page.close('test'); server.transport.rpc = rpc;
        expect(await reopen(server, journal)).toEqual(both(0));
    });
    it('control ៖ App នៅបើក ហើយ server បដិសេធមុនផ្ញើ ➜ គ្មានជួរនៅសល់ (បើកវិញមិនបូកអ្វីដែល App ប្រាប់ថាមិនបានរក្សាទុក)', async () => {
        const { server, journal, rpc } = stage();
        server.transport.rpc = async (fn: string, args: any) => { if (fn === 'zoe_now') throw new SbRpcError('not now', 'P0001', 400, ''); return rpc(fn, args); };
        const page = await open(server, journal);
        for (let i = 0; i < 20; i++) await wait(5);
        page.onBrowserOffline();
        expect((await press(page)).map((r: any) => r.value)).toEqual([null, { cod: 0, dod: 0, count: 0 }]);
        expect([journal.rows.size, server.writes.length]).toEqual([0, 0]);
        page.close('test'); server.transport.rpc = rpc;
        expect(await reopen(server, journal)).toEqual({ day: 43, month: 93, rows: 0, blocked: 0 });
    });
    it.each([['ក្នុងវគ្គដដែល ➜ domain ដោះស្រាយ · គ្មានជួរសល់', false], ['⛔ ពេលវគ្គចប់ ➜ ការចូលវិញបូកទាំងពីរ', true]])('បណ្តាញដាច់ រួច Server បដិសេធថ្ងៃ (បញ្ជាក់ថាមិនដែលចុះ) %s', async (_n, ends) => {
        const { server, journal, rpc } = stage();
        let session = 1, asked = 0;
        server.transport.rpc = async (fn: string, args: any) => {
            if (fn !== 'zoe_write_v2' || args.p_ops[0].p[0] === MONTHLY || ++asked > 2) return rpc(fn, args);
            if (asked === 1) throw new SbNetworkError('no route');
            if (ends) session = 2;
            throw new SbRpcError('permission_denied', '42501', 403, '');
        };
        const page = await open(server, journal, { writeSessionWitness: () => { const mine = session; return () => mine === session; } });
        const done = press(page, () => session === 1), online = setInterval(() => page.onBrowserOnline(), 10);
        await done; clearInterval(online);
        expect(asked).toBeGreaterThan(1);
        if (!ends) expect(journal.rows.size).toBe(0);
        page.close('test'); server.transport.rpc = rpc;
        if (ends) expect(await reopen(server, journal)).toEqual(both(0));
    });
    it('control ៖ delta ដែលមានម្ចាស់ផ្សេង (ស្កេន · ដក/ត្រឡប់) មិនមានជួរមុនវេនវាទេ (ម្ចាស់វាសម្រេច)', async () => {
        const { server, journal } = stage(), stages: string[] = [], put = journal.put;
        journal.put = (r: any) => { stages.push((r.intent?.companion ? 'companion' : r.intent?.kind) + ' ' + r.stage); return put(r); };
        const page = await open(server, journal);
        for (let i = 0; i < 20; i++) await wait(5);
        for (const intent of [delta('daily', 'op_mine_scan_1', price), { ...delta('daily', 'op_mine_event1'), kind: 'ledger-event', trashId: 't1', at: 1, mode: 'deduct' }, delta('daily', 'op_mine_plain1')]) {
            const updater = (value: any) => ({ ...value, codDollar: value.codDollar + 1, op: intent.token, ops: { ...value.ops, [intent.token]: 99 } });
            await page.runTransaction(page.ref(DAILY), Object.assign(updater, { connectionIntent: intent }));
        }
        page.close('test');
        expect(stages, 'ការកែដោយដៃ ៖ កត់ពេលចុច · កត់តម្លៃពិតពេលដល់វេន · ផ្ញើ').toEqual(['companion sent', 'ledger-event sent', 'revenue-delta queued', 'revenue-delta queued', 'revenue-delta sent']);
    });
    /**
     * ⛔ App នៅបើក តែគ្មានអ៊ីនធឺណិតលើស ២៤ ម៉ោង (A1067) ៖ ចម្លើយបាត់ ហើយលេខ op ផុតកំណត់ ➜ transaction ឆ្លើយ «មិនដឹង» ។
     *    ធ្លាប់ ៖ ជួរ journal រង់ចាំដល់បើក App ម្តងទៀត ➜ ថ្ងៃមានការកែ ខែគ្មាន។ ច្បាប់ ៖ ជួរដែលនៅសល់ក្នុងវគ្គរស់ ត្រូវ recovery
     *    សម្រេចភ្លាម ដូចពេលបើក App (ring បញ្ជាក់ ➜ បូកម្តងគត់ · ring បាត់ ➜ HOLD មិនទាយ)។
     */
    it.each<[string, { root: string, landed: boolean, fresh: boolean, later: number }, { day: number, month: number, rows: number, blocked: number }]>([
        ['⛔ ខែថ្មី · ខែមិនដល់ server', { root: MONTHLY, landed: false, fresh: true, later: 0 }, { day: 3.5, month: 3.5, rows: 0, blocked: 0 }],
        ['ខែថ្មី · ខែចុះរួច (ចម្លើយបាត់)', { root: MONTHLY, landed: true, fresh: true, later: 0 }, { day: 3.5, month: 3.5, rows: 0, blocked: 0 }],
        ['⛔ ថ្ងៃថ្មី · ថ្ងៃមិនដល់ server', { root: DAILY.split('/')[0], landed: false, fresh: true, later: 0 }, { day: 3.5, month: 3.5, rows: 0, blocked: 0 }],
        ['ខែចាស់ · មិនដល់ server · ឧបករណ៍ផ្សេងសរសេរ ៥', { root: MONTHLY, landed: false, fresh: false, later: 5 }, { ...both(5), rows: 0, blocked: 0 }],
        ['ខែចាស់ · ចុះរួច · ឧបករណ៍ផ្សេងសរសេរ ៥', { root: MONTHLY, landed: true, fresh: false, later: 5 }, { ...both(5), rows: 0, blocked: 0 }],
        ['⛔ ខែចាស់ · មិនដល់ server · ring រុញ token ចេញអស់ ➜ HOLD មិនទាយ', { root: MONTHLY, landed: false, fresh: false, later: LATER }, { day: 43 + LATER + 3.5, month: 93 + LATER, rows: 1, blocked: 1 }],
        ['⛔ ខែចាស់ · ចុះរួច · ring រុញ token ចេញអស់ ➜ HOLD មិនបូកលើកទី ២', { root: MONTHLY, landed: true, fresh: false, later: LATER }, { day: 43 + LATER + 3.5, month: 93 + LATER + 3.5, rows: 1, blocked: 1 }],
    ])('App នៅបើកដោយគ្មានអ៊ីនធឺណិតលើស ២៤ ម៉ោង ➜ ចប់ក្នុងវគ្គដដែល · %s', async (_name, { root, landed, fresh, later }, want) => {
        const { server, journal } = fresh ? (() => { const s = fakeServer(); return { server: s, journal: makeJournal() }; })() : stage();
        const rpc = server.transport.rpc;
        let asked = 0;
        server.transport.rpc = async (fn: string, args: any) => {
            if (fn === 'zoe_now') return Date.now();
            if (fn !== 'zoe_write_v2' || args.p_ops[0].p[0] !== root || asked) return rpc(fn, args);
            asked++;
            if (landed) await rpc(fn, args);
            vi.setSystemTime(Date.now() + OLD);
            server.done.clear(); busy(server, later);
            throw new SbNetworkError('reply lost');
        };
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            const page: any = await open(server, journal);
            page.onValue(page.ref(MONTHLY), () => {});
            for (let i = 0; i < 20; i++) await wait(5);
            const online = setInterval(() => page.onBrowserOnline(), 10);
            await press(page);
            for (let i = 0; i < 100 && journal.rows.size > want.rows; i++) await wait(5);
            for (let i = 0; i < 20; i++) await wait(5);
            clearInterval(online);
            const seen = () => ({ day: server.get(DAILY)?.codDollar ?? 0, month: server.get(MONTHLY + '/' + MONTH)?.codDollar ?? 0, rows: journal.rows.size });
            expect({ ...seen(), blocked: page.recoveryState().blocked }, 'វគ្គដដែល').toEqual(want);
            page.close('test');
            expect(await reopen(server, journal), 'បើកវិញ ➜ មិនបូកលើកទី ២').toEqual(want);
        } finally { vi.useRealTimers(); }
    });
    it.each([['មិនទាន់ដល់ Server', false], ['ចុះរួច (ចម្លើយបាត់)', true]])('⛔ បើកវិញ ៖ ជួរកែដោយដៃដែលកត់មុន (មិនដែលផ្ញើ) រង់ចាំការដករបស់ទូរស័ព្ទដដែលដែលផ្ញើរួច ➜ ការដកមិនបាត់ · ការដក %s', async (_name, landed) => {
        const { server, journal } = stage(), at = Date.now() - FRESH, base = { [MONTH]: server.get(MONTHLY + '/' + MONTH) };
        const removal = { ...ledgerDeltaIntent('monthly', MONTH, -7, 0, -1), token: 'op_mine_remove1' }, held = ledgerJournalUpdate(copy(base), removal);
        const kept = (opId: string, stageName: string, intent: any, v: any, queuedAt: number) => journal.put({ v: 1, writeProtocol: 2, scope: 'scope', topic: 'zoe:t1', opId, stage: stageName, uncertain: false,
            sentAfter: stageName === 'sent' ? at : 0, queuedAt, ops: [{ k: 'cas', p: [MONTHLY], x: copy(base), v }], intent });
        kept('adjusted_abcdefghijkl', 'queued', monthIntent, ledgerJournalUpdate(copy(base), monthIntent), at);
        kept('removal_abcdefghijklm', 'sent', { ...removal, kind: 'ledger-event', trashId: 't1', at: 1, mode: 'deduct' }, held, at + 1000);
        if (landed) { server.set(MONTHLY + '/' + MONTH, held![MONTH]); server.done.set('removal_abcdefghijklm', { ok: true, seq: 1, now: Date.now(), docs: [] }); }
        expect(await reopen(server, journal)).toEqual({ day: 43, month: 93 - 7 + 3.5, rows: 0, blocked: 0 });
    });
});
