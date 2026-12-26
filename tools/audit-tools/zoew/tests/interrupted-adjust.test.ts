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
import { LEDGER_COMPANION_RULES, LEDGER_OP_RING_MAX, ledgerDeltaCompanion, ledgerDeltaIntent, ledgerJournalUpdate } from '../../../../ZoeW/src/domain/ledger';
import { nativeWriteRecoveryState } from '../../../../ZoeW/src/services/native-write-recovery';
import { SB_OP_REPLAY_SAFE_MS, SbNetworkError, createSupabaseDatabase } from '../../../../ZoeW/src/services/supabase-rtdb';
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
const others = (value: any, bucket: 'daily' | 'monthly', count: number) => {
    let record = copy(value);
    for (let i = 0; i < count; i++) record = ledgerJournalUpdate(record, { ...ledgerDeltaIntent(bucket, bucket === 'daily' ? DAY : MONTH, 1, 0, 1), token: 'op_other_dev_' + String(i).padStart(2, '0') });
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
        const sdk = withTransactionOutcomeResolution(raw); sdk.getAuth(app); sdk.getDatabase(app);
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
            const held = whole ? Object.fromEntries([...docs.entries()].filter(([name]) => name.startsWith(root + '/')).map(([name, v]) => [name.split('/')[1], v])) : docOf(k);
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
    async function open(server: ReturnType<typeof fakeServer>, journal: any, hooks: any = {}) {
        const db = createSupabaseDatabase(server.transport, { onListenerError: () => {}, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown: () => {}, ...hooks },
            { retryStepsMs: [5, 10, 600000], pollFallbackMs: 600000, rpcTimeoutMs: 1000, writeJournal: journal, ledgerCompanion: LEDGER_COMPANION_RULES });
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
});
