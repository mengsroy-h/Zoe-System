/**
 * ⛔ Supabase ៖ «កែប្រែ COD, DOD & កញ្ចប់ដោយដៃ» ដែលដាច់ត្រង់ជំហានណាក៏ដោយ ➜ ថ្ងៃ និងខែស្មើគ្នា ហើយបូកម្តងគត់ (ឬមិនបូកទាំងពីរ) · គ្មានជួរសល់
 *    (A1011 · A1012)។ Lab ថតស្ថានភាព (Server + កំណត់ត្រាលើទូរស័ព្ទ) នៅ**គ្រប់**ជំហាន ៖ ដាក់ជួរ · ចុះលើ Server · លុបជួរ ➜ «បិទទូរស័ព្ទ» ត្រង់នោះ ➜
 *    ឧបករណ៍ផ្សេងសរសេរ 0 ឬ 13 ដង (ring រក្សា 12) ➜ បើក App វិញ ➜ បិទម្តងទៀតនៅគ្រប់ជំហាននៃការបញ្ចប់ការងារ។
 *    ដូចគ្នា ៖ ចាកចេញ · Server បញ្ចប់វគ្គ · វគ្គដដែលត្រូវទទួលស្គាល់ម្តងទៀត នៅគ្រប់ tick · ចម្លើយដំបូងបរាជ័យ/បាត់។
 *    ជួរថ្ងៃ និងខែដាក់ភ្លាមពេលចុច ក្នុងការងារ JS តែមួយ (A1015) ៖ ការសរសេរផ្សេងរបស់ទូរស័ព្ទដដែលដែលមិនទាន់ចប់ មិនពន្យារវាទេ។
 *    ⛔ មិនវាស់ ៖ Server បដិសេធមួយចំហៀង ហើយទូរស័ព្ទបិទមុន App ដាក់ជួរជួសជុល។
 */
import { describe, expect, it } from 'vitest';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { LEDGER_COMPANION_RULES, addRevenueToDailyAndMonthlyRecord, correctRevenueLedgerToActual, ledgerDeltaIntent, ledgerJournalUpdate } from '../../../../ZoeW/src/domain/ledger';
import { SbNetworkError, SbRpcError, createSupabaseDatabase } from '../../../../ZoeW/src/services/supabase-rtdb';

type Bucket = 'daily' | 'monthly';
type Fault = 'busy' | 'denied' | 'down' | 'lost' | null;
type State = { docs: Map<string, any>; done: Map<string, any>; rows: Map<string, any>; seq: number };
type Snap = { step: string; state: State };

const DAY = '2026-10-14', MONTH = '2026-10', MONTHS = 'zoew_monthly_revenue_cod_dod', DAILY = 'zoew_daily_revenue_cod_dod/' + DAY, MONTHLY = MONTHS + '/' + MONTH;
const dayBefore = { codDollar: 40, dodDollar: 0, totalCount: 2, op: 'op_prior_day', ops: { op_prior_day: 2 } };
const monthBefore = { codDollar: 90, dodDollar: 1, totalCount: 5, op: 'op_prior_mon', ops: { op_prior_mon: 3 } };
const copy = (value: any) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const copyState = (s: State): State => ({ docs: new Map([...s.docs].map(([k, v]) => [k, copy(v)])), done: new Map(s.done), rows: new Map([...s.rows].map(([k, v]) => [k, copy(v)])), seq: s.seq });
const freshState = (): State => ({ docs: new Map<string, any>([[DAILY, copy(dayBefore)], [MONTHLY, copy(monthBefore)]]), done: new Map(), rows: new Map(), seq: 1 });

let otherToken = 0;
function writeFromOthers(s: State, times: number, only?: Bucket) {
    for (let i = 0; i < times; i++) {
        otherToken++;
        if (only !== 'monthly') s.docs.set(DAILY, ledgerJournalUpdate(copy(s.docs.get(DAILY)), { ...ledgerDeltaIntent('daily', DAY, 0, 0, 0), token: 'op_other_d' + otherToken }));
        if (only !== 'daily') s.docs.set(MONTHLY, ledgerJournalUpdate({ [MONTH]: copy(s.docs.get(MONTHLY)) }, { ...ledgerDeltaIntent('monthly', MONTH, 0, 0, 0), token: 'op_other_m' + otherToken })[MONTH]);
        s.seq++;
    }
}

class Phone {
    snaps: Snap[] = [];
    session = 1;
    serverSession = 1;
    onRevoked: (() => void) | null = null;
    conflicts = { daily: 0, monthly: 0 };
    faults: Fault[] = [];
    ended = false;
    storageFull = false;
    constructor(public state: State, private readonly record = true) {}

    private snap(step: string) { if (this.record) this.snaps.push({ step, state: copyState(this.state) }); }

    journal = {
        put: (row: any) => { if (this.storageFull) return false; this.state.rows.set(row.opId, structuredClone(row)); this.snap('row ' + row.stage + ' ' + row.ops[0].p[0]); return true; },
        list: (scope: string, topic: string) => [...this.state.rows.values()].filter((x) => x.scope === scope && x.topic === topic).map((x) => structuredClone(x)),
        remove: (_scope: string, _topic: string, id: string) => { if (this.state.rows.delete(id)) this.snap('row gone'); return true; }
    };

    private land(args: any) {
        const prior = this.state.done.get(args.p_op_id);
        if (prior) return { ...prior, now: Date.now() };
        const op = args.p_ops[0], [root, key] = op.p, whole = op.p.length === 1, bucket: Bucket = root === MONTHS ? 'monthly' : 'daily';
        if (this.conflicts[bucket] > 0) { this.conflicts[bucket]--; writeFromOthers(this.state, 1, bucket); }
        const held = whole ? Object.fromEntries([...this.state.docs].filter(([k]) => k.startsWith(root + '/')).map(([k, v]) => [k.split('/')[1], v])) : this.state.docs.get(root + '/' + key) ?? null;
        if (JSON.stringify(op.x ?? null) !== JSON.stringify(held)) return { ok: false, conflict: true, now: Date.now(), value: copy(held) };
        const seq = ++this.state.seq, changed: [string, any][] = whole ? Object.entries(op.v) : [[key, op.v]];
        for (const [name, value] of changed) this.state.docs.set(root + '/' + name, copy(value));
        const reply = { ok: true, seq, now: Date.now(), docs: changed.map(([name, value]) => ({ r: root, k: name, v: copy(value), s: seq })) };
        this.state.done.set(args.p_op_id, reply);
        this.snap('landed ' + bucket);
        return reply;
    }

    private transport = {
        rpc: async (fn: string, args: any) => {
            const mine = this.serverSession;
            await tick(); await tick();
            if (fn === 'zoe_now') return Date.now();
            if (fn === 'zoe_pull') return { seq: this.state.seq, more: false, reset: true, head: this.state.seq, tenant: 't1', now: Date.now(), rows: [...this.state.docs].map(([k, v]) => ({ r: k.split('/')[0], k: k.split('/')[1], v: copy(v), s: this.state.seq })) };
            if (fn !== 'zoe_write_v2') throw new SbNetworkError('unexpected ' + fn);
            if (mine !== this.serverSession) {
                const revoked = this.onRevoked; this.onRevoked = null; revoked?.();
                throw new SbRpcError('session ended', 'session-ended', 401, '');
            }
            const fault = this.state.done.has(args.p_op_id) ? null : this.faults.shift() ?? null;
            if (fault === 'busy') throw new SbRpcError('could not serialize access', '40001', 409, '');
            if (fault === 'denied') throw new SbRpcError('permission_denied', '42501', 403, 'x');
            if (fault === 'down') throw new SbNetworkError('no route');
            const reply = this.land(args);
            await tick(); await tick();
            if (fault === 'lost') throw new SbNetworkError('answer lost');
            return reply;
        },
        ping: async () => true, subscribe: () => () => {}
    };

    witness = () => { const mine = this.session; return () => !this.ended && mine === this.session; };

    open(shop = true): any {
        const hooks = { onListenerError: (e: any) => { if (e instanceof TypeError || e instanceof ReferenceError) throw e; }, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown: () => {}, writeSessionWitness: this.witness };
        const db: any = createSupabaseDatabase(this.transport as any, hooks as any, { retryStepsMs: [1, 1, 600000], pollFallbackMs: 600000, rpcTimeoutMs: 1000, writeJournal: this.journal, ledgerCompanion: LEDGER_COMPANION_RULES } as any);
        if (shop) { db.setTenantTopic('zoe:t1'); db.setAuthed(true, 'scope'); }
        db.onValue(db.ref(DAILY), () => {}); db.onValue(db.ref(MONTHS), () => {});
        return db;
    }

    press(db: any, signedIn: () => boolean = () => true) {
        const ended = () => Object.assign(new Error('Connection session changed'), { code: 'CONNECTION_SCOPE_CHANGED', noRetry: true, txOutcome: 'not-applied' });
        const fb = { __supabase: true, ref: (_db: any, path: string) => db.ref(path), runTransaction: (ref: any, updater: any) => {
            const current = this.witness();
            if (!signedIn() || !current()) return Promise.reject(ended());
            return db.runTransaction(ref, Object.assign((value: any) => { if (!current()) throw ended(); return updater(value); }, updater));
        } };
        nextSignIn();
        Object.assign(firebaseState, { db, fb, dbRefDailyRevenue: db.ref('zoew_daily_revenue_cod_dod'), dbRefMonthlyRevenue: db.ref(MONTHS) });
        return correctRevenueLedgerToActual(DAY, addRevenueToDailyAndMonthlyRecord(DAY, 3.5, 1.25, 1) as any, 3.5, 1.25, 1);
    }

    /** ស្ថានភាពដែលចំហៀងទាំង 2 មានជួររួច (មុននោះ ៖ សូមមើលក្បាលឯកសារ) */
    cuts() { const first = this.snaps.findIndex((x) => x.state.rows.size === 2); return first === -1 ? [] : this.snaps.slice(first); }
}
const nextSignIn = () => { (firebaseState as any).authGeneration = ((firebaseState as any).authGeneration || 0) + 1; };

/** App ស្ងាត់ពិត ៖ គ្មានការងារ ១៤ tick ជាប់គ្នា ហើយគ្មានជួរនៅសល់ · មានជួរ ➜ អាចជាចន្លោះមុនការសាកឡើងវិញ (1 ms) ➜ រង់ចាំស្ងាត់ 40 ms
 *  ⛔ ម៉ាស៊ីនគាំងមិនរាប់ជាការស្ងាត់ ៖ មួយ tick រាប់យ៉ាងច្រើន 2 ms (CI រវល់ធ្លាប់វិនិច្ឆ័យមុន App ចប់) */
async function quiet(db: any, phone: Phone) {
    let calm = 0, still = 0, before = performance.now();
    for (const end = before + 3000; before < end;) {
        await tick();
        const now = db.recoveryState(), at = performance.now();
        if (now.recovering || now.pending) calm = still = 0;
        else { calm++; still += Math.min(at - before, 2); }
        before = at;
        if (calm >= 14 && (still >= 40 || !phone.state.rows.size)) return;
    }
}

function verdict(s: State, blocked: number) {
    const day = s.docs.get(DAILY), month = s.docs.get(MONTHLY);
    const got = [day.codDollar - dayBefore.codDollar, day.totalCount - dayBefore.totalCount, month.codDollar - monthBefore.codDollar, month.totalCount - monthBefore.totalCount].join(' ');
    return (got === '0 0 0 0' || got === '3.5 1 3.5 1' ? '' : 'ថ្ងៃ · ខែ ៖ ' + got) + (s.rows.size || blocked ? ' · ជួរនៅសល់ ' + s.rows.size + ' blocked ' + blocked : '');
}

/** ស្ថានភាពដូចគ្នា (ជួរ · ring · លុយ) សាកតែម្តង */
const shape = (s: State) => JSON.stringify([[...s.rows.values()].map((r) => {
    const held = r.ops[0].p.length === 1 ? s.docs.get(MONTHLY) : s.docs.get(DAILY);
    return [r.ops[0].p[0], r.stage, !!r.uncertain, !!r.intent?.follows, s.done.has(r.opId), s.rows.has(r.intent?.follows), r.intent?.token in (held.ops || {}), JSON.stringify(r.ops[0].x).length];
}), verdict(s, 0)]);

async function reopenAt(snaps: Snap[], trail: string, again: number, seen: Set<string>, wrong: string[]) {
    let opened = 0;
    for (const { step, state } of snaps) for (const others of [0, 13]) {
        const start = copyState(state);
        if (others) writeFromOthers(start, others);
        const key = again + shape(start);
        if (seen.has(key)) continue;
        seen.add(key); opened++;
        const phone = new Phone(start, again > 0), where = trail + ' ➜ ' + step + (others ? ' +' + others : '');
        let blocked = 0;
        for (let round = 0; round < 2 && (round === 0 || phone.state.rows.size); round++) { const db = phone.open(); await quiet(db, phone); blocked = db.recoveryState().blocked; db.close('x'); }
        const bad = verdict(phone.state, blocked);
        if (bad) wrong.push(where + ' = ' + bad);
        if (again > 0) opened += await reopenAt(phone.snaps, where, again - 1, seen, wrong);
    }
    return opened;
}

describe('Supabase ៖ ការកែស្ថិតិដោយដៃដាច់ត្រង់ជំហានណាក៏ដោយ ➜ ថ្ងៃ និងខែស្មើគ្នា · បូកម្តងគត់', () => {
    it.each([[0, 0], [1, 0], [0, 1], [1, 1], [2, 0]])('ទូរស័ព្ទបិទ ២ ដងជាប់គ្នា នៅគ្រប់ជំហាន · conflict ថ្ងៃ %i ខែ %i', async (daily, monthly) => {
        const phone = new Phone(freshState()), wrong: string[] = [];
        phone.conflicts = { daily, monthly };
        const db = phone.open(); await quiet(db, phone); phone.snaps = [];
        await phone.press(db); await quiet(db, phone); db.close('x');
        expect(verdict(phone.state, 0)).toBe('');
        expect(phone.snaps.slice(0, 2).map((x) => [x.step, x.state.rows.size]), 'ថ្ងៃ និងខែមានជួរទាំង 2 មុនផ្ញើអ្វីមួយ').toEqual([['row queued ' + DAILY.split('/')[0], 1], ['row queued ' + MONTHS, 2]]);
        const opened = await reopenAt(phone.cuts(), 'ចុចរក្សាទុក', 1, new Set(), wrong);
        expect(wrong).toEqual([]);
        expect(opened).toBeGreaterThan(20);
    }, 60000);

    it.each([['ចាកចេញ', 'out'], ['Server បញ្ចប់វគ្គ', 'revoked'], ['វគ្គដដែលត្រូវទទួលស្គាល់ម្តងទៀត', 'accepted']])('%s នៅគ្រប់ tick រួចប្រើបន្ត · ឬបិទទូរស័ព្ទបន្ទាប់', async (_name, how) => {
        const wrong: string[] = [];
        let runs = 0, added = 0;
        for (const daily of [0, 1]) for (let at = 0; at < 18; at++) for (const back of [0, 1, 3, 9]) {
            const phone = new Phone(freshState()), where = 'tick ' + at + ' ត្រឡប់ ' + back + ' conflict ' + daily;
            phone.conflicts = { daily, monthly: 0 };
            const db = phone.open(); await quiet(db, phone); phone.snaps = [];
            let signedIn = true;
            const leave = () => { signedIn = false; phone.session++; if (how !== 'accepted') { phone.serverSession++; nextSignIn(); db.resetForSignOut(); } };
            const pressed = phone.press(db, () => signedIn);
            for (let i = 0; i < at; i++) await tick();
            if (how === 'revoked') { phone.serverSession++; phone.onRevoked = leave; for (let i = 0; i < 12 && signedIn; i++) await tick(); if (signedIn) leave(); } else leave();
            for (let i = 0; i < back; i++) await tick();
            phone.session++; signedIn = true;
            if (how === 'accepted') db.resumeAcceptedSession(); else { nextSignIn(); db.setTenantTopic('zoe:t1'); db.setAuthed(true, 'scope'); }
            await quiet(db, phone); await pressed; await quiet(db, phone);
            const bad = verdict(phone.state, db.recoveryState().blocked);
            db.close('x');
            if (bad) wrong.push(where + ' = ' + bad);
            runs++; if (phone.state.docs.get(DAILY).codDollar !== dayBefore.codDollar) added++;
            await reopenAt(phone.cuts(), where, 0, new Set(), wrong);
        }
        expect(wrong).toEqual([]);
        expect({ runs, some: added > runs / 2 }).toEqual({ runs: 144, some: true });
    }, 60000);

    /** ការសរសេរផ្សេងរបស់ទូរស័ព្ទដដែល (ដក · ជួសជុល) លើថ្ងៃ ឬខែដដែល ដែលមិនទាន់ចប់ពេលចុច (បណ្តាញយឺត) */
    const earlier = (db: any, phone: Phone, which: Bucket[]) => {
        for (const bucket of which) {
            const intent = { ...ledgerDeltaIntent(bucket, bucket === 'daily' ? DAY : MONTH, 0, 0, 0), token: 'op_earlier_' + bucket };
            const updater = Object.assign((value: any) => ledgerJournalUpdate(value, intent), { connectionIntent: { ...intent, kind: 'ledger-event' } });
            db.runTransaction(db.ref(bucket === 'daily' ? DAILY : MONTHS), updater).catch(() => {});
        }
        return phone.snaps.length;
    };
    it.each<[string, Bucket[], number]>([
        ['ខែ', ['monthly'], 1], ['ថ្ងៃ និងខែ', ['daily', 'monthly'], 0], ['ថ្ងៃ និងខែ (រួចហើយ ១ tick)', ['daily', 'monthly'], 1], ['ថ្ងៃ និងខែ (រួចហើយ ៦ tick)', ['daily', 'monthly'], 6]
    ])('⛔ ការសរសេរមុនលើ%sមិនទាន់ចប់ ពេលចុចរក្សាទុក ➜ ជួរទាំង ២ ដាក់ភ្លាម · បិទទូរស័ព្ទនៅគ្រប់ជំហាន', async (_name, which, ticks) => {
        const phone = new Phone(freshState()), wrong: string[] = [];
        const db = phone.open(); await quiet(db, phone); phone.snaps = [];
        earlier(db, phone, which);
        for (let i = 0; i < ticks; i++) await tick();
        const from = phone.snaps.length, pressed = phone.press(db);
        const mine = () => [...phone.state.rows.values()].filter((r) => r.intent?.cod === 3.5).map((r) => r.ops[0].p[0] + ' ' + r.stage).sort();
        expect(mine(), 'មុន await ណាមួយ').toEqual([DAILY.split('/')[0] + ' queued', MONTHS + ' queued']);
        const day = [...phone.state.rows.values()].find((r) => r.intent?.cod === 3.5 && r.intent.bucket === 'daily').ops[0], held = phone.state.docs.get(DAILY);
        expect([day.x, day.v.codDollar, day.v.totalCount], 'ជួរកត់ពីតម្លៃពិតលើ Server').toEqual([ticks > 1 ? expect.objectContaining({ codDollar: 40 }) : held, 43.5, 3]);
        await pressed; await quiet(db, phone); db.close('x');
        expect(verdict(phone.state, 0)).toBe('');
        const opened = await reopenAt(phone.snaps.slice(from + 1), 'ចុចរក្សាទុក', 1, new Set(), wrong);
        expect(wrong).toEqual([]);
        expect(opened).toBeGreaterThan(20);
    }, 60000);

    it.each([['ចាកចេញ ហើយចូលវិញ', 'out'], ['វគ្គដដែលត្រូវទទួលស្គាល់ម្តងទៀត', 'accepted']])('⛔ គ្មានអ៊ីនធឺណិតពេលចុច (មិនទាន់ផ្ញើអ្វី) · %s ➜ បណ្តាញត្រឡប់ បូកម្តងគត់ទាំង ២', async (_name, how) => {
        for (const which of [[], ['monthly']] as Bucket[][]) {
            const phone = new Phone(freshState());
            const db = phone.open(); await quiet(db, phone); phone.snaps = [];
            db.goOffline(); earlier(db, phone, which);
            let signedIn = true;
            const pressed = phone.press(db, () => signedIn);
            for (let i = 0; i < 6; i++) await tick();
            signedIn = false; phone.session++;
            if (how === 'out') { phone.serverSession++; nextSignIn(); db.resetForSignOut(); }
            for (let i = 0; i < 3; i++) await tick();
            phone.session++; signedIn = true;
            if (how === 'accepted') db.resumeAcceptedSession(); else { nextSignIn(); db.setTenantTopic('zoe:t1'); db.setAuthed(true, 'scope'); }
            db.goOnline();
            await pressed; await quiet(db, phone);
            expect([verdict(phone.state, db.recoveryState().blocked), phone.state.docs.get(DAILY).codDollar], how + ' ' + which).toEqual(['', dayBefore.codDollar + 3.5]);
            db.close('x');
        }
    }, 60000);

    it('⛔ ចម្លើយត្រូវនឹងជួរ ៖ មានជួរនៅសល់ ➜ «មិនដឹង» (domain មិនបូកម្តងទៀត) · គ្មានជួរ ➜ «មិនចុះ»', async () => {
        const press = (db: any) => {
            const intent = { ...ledgerDeltaIntent('daily', DAY, 3.5, 1.25, 1), token: 'op_mine_answer1' };
            return db.runTransaction(db.ref(DAILY), Object.assign((value: any) => ledgerJournalUpdate(value, intent), { connectionIntent: intent })).then(() => 'ok', (e: any) => e.txOutcome ?? e.code);
        };
        const answers: Record<string, any> = {};
        for (const how of ['វគ្គចប់ក្រោយចុច', 'ទំព័របិទក្រោយចុច', 'វគ្គចប់មុនចុច', 'កន្លែងផ្ទុកពេញ', 'មិនទាន់ស្គាល់ហាង']) {
            const phone = new Phone(freshState()), db = phone.open(how !== 'មិនទាន់ស្គាល់ហាង');
            if (how !== 'មិនទាន់ស្គាល់ហាង') { await quiet(db, phone); db.goOffline(); }
            if (how === 'វគ្គចប់មុនចុច') phone.ended = true;
            if (how === 'កន្លែងផ្ទុកពេញ') phone.storageFull = true;
            const answer = press(db), born = phone.state.rows.size;
            for (let i = 0; i < 4; i++) await tick();
            if (how === 'ទំព័របិទក្រោយចុច' || how === 'មិនទាន់ស្គាល់ហាង') db.close('x'); else { phone.session++; db.goOnline(); }
            answers[how] = [born, await answer, phone.state.rows.size];
            if (how !== 'ទំព័របិទក្រោយចុច') db.close('x');
        }
        expect(answers).toEqual({ 'វគ្គចប់ក្រោយចុច': [1, 'unknown', 1], 'ទំព័របិទក្រោយចុច': [1, 'unknown', 1], 'វគ្គចប់មុនចុច': [0, 'not-applied', 0], 'កន្លែងផ្ទុកពេញ': [0, 'not-applied', 0], 'មិនទាន់ស្គាល់ហាង': [0, 'DISCONNECT', 0] });
    });

    it('បើកវិញ ៖ op ថ្មីដែលបញ្ចប់ការកែចាស់ កត់តែម្តង ពេលដល់វេនវា (ផ្ញើជួរចាស់ម្តងទៀត ➜ Server ថាមិនដែលចុះ ➜ ជួរចាស់រង់ចាំ ➜ op ថ្មី)', async () => {
        const phone = new Phone(freshState());
        const db = phone.open(); await quiet(db, phone); phone.snaps = [];
        await phone.press(db); db.close('x');
        const cut = copyState(phone.snaps.find((x) => x.step === 'row sent ' + MONTHS)!.state);
        writeFromOthers(cut, 1, 'monthly');
        const second = new Phone(cut), again = second.open();
        await quiet(again, second); again.close('x');
        expect(verdict(second.state, 0)).toBe('');
        expect(second.snaps.map((x) => x.step).filter((x) => x.endsWith(MONTHS))).toEqual(['row sent ' + MONTHS, 'row queued ' + MONTHS, 'row queued ' + MONTHS, 'row sent ' + MONTHS]);
    });

    it.each<[Fault]>([['busy'], ['denied'], ['down'], ['lost']])('បើកវិញ ៖ ការសរសេរទី ១ ឬទី ២ ឆ្លើយ %s ➜ បើកម្តងទៀតចប់ត្រឹមត្រូវ', async (fault) => {
        const phone = new Phone(freshState()), wrong: string[] = [], held: string[] = [];
        const db = phone.open(); await quiet(db, phone); phone.snaps = [];
        await phone.press(db); await quiet(db, phone); db.close('x');
        expect(phone.cuts().length, 'ចំហៀងទាំង 2 មានជួរ').toBeGreaterThan(5);
        for (const { step, state } of phone.cuts()) for (const others of [0, 13]) for (const faults of [[fault], [null, fault]]) {
            const start = copyState(state);
            if (others) writeFromOthers(start, others);
            const second = new Phone(start), again = second.open();
            second.faults = [...faults];
            await quiet(again, second);
            const neverSent = [...start.rows.values()].every((r) => r.stage === 'queued'), here = verdict(second.state, again.recoveryState().blocked);
            again.close('x');
            if (here && neverSent && faults[0] && (fault === 'busy' || fault === 'denied')) wrong.push('ទំព័រដដែល · ' + step + ' = ' + here.replace('blocked', 'ចាក់សោ'));
            await reopenAt([...second.snaps, { step: 'ចប់', state: second.state }], step + ' +' + others + ' ' + faults.join(','), 0, new Set(), wrong);
        }
        // ជួរ «ផ្ញើហើយ មិនដឹងលទ្ធផល» ដែល Server បដិសេធដោយហេតុផលមិនស្គាល់ ហើយ ring រុញចេញអស់ ➜ HOLD (មិនទាយ) ⛔ មិនមែនលុយខុស
        for (const line of wrong.splice(0)) (/blocked [1-9]/.test(line) ? held : wrong).push(line);
        expect(wrong).toEqual([]);
        expect(held.every((line) => line.includes('+13') && fault === 'busy'), held.join('\n')).toBe(true);
    }, 60000);
});
