/**
 * ⛔ SCALE-3 ៖ `notify()` របស់ adapter Supabase គណនា និង serialize (`canonicalJson`) តម្លៃរបស់ **គ្រប់ listener** រាល់ពេលហៅ
 *    (រាល់ pull · poll ទទេ · ការសរសេរ · `get()`) ➜ root ធំ (ធុងសំរាម ៣០ ថ្ងៃ · ប្រវត្តិ) ត្រូវ serialize ឡើងវិញ ទោះគ្មានអ្វីប្រែក្នុងវា។
 * ⛔ listener ត្រូវគណនាឡើងវិញតែពេល root របស់វាប្រែពិត (doc server · overlay ការសរសេរកំពុងរង់ចាំ · ការប្តូរ scope/សម័យ) — វាស់តាម
 *    **ចំនួនការអាន** តម្លៃ doc (getter រាប់) មិនមែនតាមម៉ោង · ទិសផ្ទុយ ៖ ការប្រែក្នុង root ធំនៅតែទៅដល់ listener របស់វា។
 * ⛔ A939 ៖ root ដែលប្រែ ១ ជួរ ក៏ adapter បំប្លែងជួរទាំងអស់ជាអក្សរ ៣ ដង (ប្រៀបធៀប · ចម្លង · `val()`) ➜ ទូរស័ព្ទ (CPU ÷4) ដែលធុងសំរាមមាន
 *    3000 ជួរ គាំង 0.9 វិនាទីរាល់ជួរដែលសម្អាត (Firebase 0.04)។ ជួរក្នុង adapter មិនដែលត្រូវកែក្នុងកន្លែង ➜ ប្រៀបធៀបតាម reference
 *    ហើយ `val()` បង្កើត object ថ្មីម្តងគត់ ⛔ អ្នកអាននៅត្រូវបានតម្លៃដាច់ពីគ្នា (កែ `val()` មិនប៉ះអ្វីផ្សេង)។
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as rtdb from '../../../../ZoeW/src/services/supabase-rtdb';

const BIG = 60;
let reads = 0;
const countedDoc = (i: number) => {
    const o: any = {};
    Object.defineProperty(o, 'x', { enumerable: true, get() { reads++; return i; } });
    return o;
};

function fakeTransport() {
    let seq = 0;
    const queue: any[] = [];
    const writeMode = { value: 'ok' as 'ok' | 'reject' | 'hang' };
    const holdFull = { value: null as null | Promise<void> };
    const answers = { value: (_args: any): any[] => [] };
    let tenant = 't1';
    let pulls = 0;
    const full = () => {
        const rows: any[] = [];
        for (let i = 0; i < BIG; i++) rows.push({ r: 'big', k: 'd' + i, v: countedDoc(i), s: ++seq });
        rows.push({ r: 'small', k: 's1', v: { n: 1 }, s: ++seq });
        return rows;
    };
    const transport = {
        ping: async () => {},
        subscribe: () => () => {},
        rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_pull') {
                pulls++;
                if (!args.p_since) {
                    if (holdFull.value) await holdFull.value;
                    return { seq: seq + BIG + 1, more: false, reset: true, head: seq + BIG + 1, tenant, now: Date.now(), rows: full() };
                }
                const next = queue.shift() || [];
                if (next instanceof Error) throw next;
                const reset = !Array.isArray(next) && !!next.reset;
                if (!Array.isArray(next) && next.tenant) tenant = next.tenant;
                const rows = Array.isArray(next) ? next : next.rows;
                for (const r of rows) seq = Math.max(seq, r.s);
                return reset ? { seq, more: false, reset: true, head: seq, tenant, now: Date.now(), rows } : { seq, more: false, reset: false, tenant, now: Date.now(), rows };
            }
            if (fn === 'zoe_write_v2') { expect.soft(args.p_expected_tenant).toBe(tenant);
                if (writeMode.value === 'reject') throw new Error('check_violation');
                if (writeMode.value === 'hang') return new Promise(() => {});
                const docs = args.p_ops.map((op: any) => ({ r: op.p[0], k: op.p[1], v: op.v, s: ++seq }));
                return { ok: true, seq, docs, now: Date.now() };
            }
            if (fn === 'zoe_read') return { docs: answers.value(args), now: Date.now() };
            throw new Error('Unexpected RPC: ' + fn);
        },
    };
    return { transport, queue, writeMode, holdFull, answers, nextSeq: () => ++seq, pulls: () => pulls };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean) {
    for (let i = 0; i < 400 && !fn(); i++) await sleep(5);
    expect(fn()).toBe(true);
}

async function open() {
    const fake = fakeTransport();
    let rounds = 0;
    const db = rtdb.createSupabaseDatabase(fake.transport as any, { onListenerError: () => {}, onSynced: () => { rounds++; }, onForbidden: () => {}, onTxOutcomeUnknown: () => {} } as any,
        { retryStepsMs: [5, 10, 20], pollFallbackMs: 600000, rpcTimeoutMs: 1000 });
    db.setTenantTopic('zoe:t1');
    db.setAuthed(true, 'scope');
    const seen = { big: [] as any[], small: [] as any[] };
    db.onValue(db.ref('big'), (s: any) => seen.big.push(s.val()));
    db.onValue(db.ref('small'), (s: any) => seen.small.push(s.val()));
    await until(() => seen.big.length === 1 && seen.small.length === 1);
    await sleep(20);
    return { db, fake, seen, synced: () => rounds };
}

async function pullOnce(db: any, fake: any) {
    const before = fake.pulls();
    db.goOnline();
    await until(() => fake.pulls() > before);
    await sleep(20);
}

describe('SCALE-3 ៖ notify() គណនាឡើងវិញតែ root ដែលប្រែ', () => {
    it('ជាន់អប្បបរមា ៖ root ធំត្រូវបានអានពេលទទួលដំបូង (getter រាប់ពិត)', async () => {
        reads = 0;
        const { seen } = await open();
        expect(reads).toBeGreaterThanOrEqual(BIG);
        expect(Object.keys(seen.big[0]).length).toBe(BIG);
    });

    it('⛔ poll ទទេ (គ្មាន row) ➜ គ្មាន listener ណាត្រូវ serialize ឡើងវិញ', async () => {
        const { db, fake, seen } = await open();
        reads = 0;
        await pullOnce(db, fake);
        await pullOnce(db, fake);
        expect(reads).toBe(0);
        expect(seen.big.length).toBe(1);
        expect(seen.small.length).toBe(1);
    });

    it('⛔ pull ប្រែតែ root តូច ➜ listener តូចទទួលតម្លៃថ្មី · root ធំមិនត្រូវអាន', async () => {
        const { db, fake, seen } = await open();
        reads = 0;
        fake.queue.push([{ r: 'small', k: 's1', v: { n: 2 }, s: fake.nextSeq() }]);
        await pullOnce(db, fake);
        expect(seen.small[seen.small.length - 1]).toEqual({ s1: { n: 2 } });
        expect(reads).toBe(0);
        expect(seen.big.length).toBe(1);
    });

    it('⛔ ការសរសេរ (overlay ➜ ចម្លើយ server) លើ root តូច ➜ root ធំមិនត្រូវអាន', async () => {
        const { db, seen } = await open();
        reads = 0;
        const write = db.set(db.ref('small/s2'), { n: 3 });
        expect(seen.small[seen.small.length - 1]).toEqual({ s1: { n: 1 }, s2: { n: 3 } });
        await write;
        await sleep(20);
        expect(seen.small[seen.small.length - 1]).toEqual({ s1: { n: 1 }, s2: { n: 3 } });
        expect(reads).toBe(0);
        expect(seen.big.length).toBe(1);
    });

    it('⛔ ការសរសេរត្រូវបដិសេធ ➜ overlay ដកចេញពី listener វិញ (គ្មានតម្លៃខុសនៅលើអេក្រង់)', async () => {
        const { db, fake, seen } = await open();
        fake.writeMode.value = 'reject';
        const write = db.set(db.ref('small/bad'), { n: 9 });
        expect(seen.small[seen.small.length - 1]).toEqual({ s1: { n: 1 }, bad: { n: 9 } });
        await expect(write).rejects.toBeTruthy();
        expect(seen.small[seen.small.length - 1]).toEqual({ s1: { n: 1 } });
    });

    it('⛔ ការសរសេរកំពុងរង់ចាំរបស់គណនីមួយ ➜ scope ប្តូរ ➜ pull បន្ទាប់មិនបង្ហាញ overlay នោះទៀត', async () => {
        const { db, fake, seen } = await open();
        fake.writeMode.value = 'hang';
        db.set(db.ref('small/mine'), { n: 7 }).catch(() => {});
        expect(seen.small[seen.small.length - 1]).toEqual({ s1: { n: 1 }, mine: { n: 7 } });
        await sleep(20);
        expect(seen.small[seen.small.length - 1]).toEqual({ s1: { n: 1 }, mine: { n: 7 } });
        db.setAuthed(true, 'other');
        await pullOnce(db, fake);
        expect(seen.small[seen.small.length - 1]).toEqual({ s1: { n: 1 } });
    });

    it('ទិសផ្ទុយ ៖ pull ប្រែ doc ក្នុង root ធំ ➜ listener ធំទទួលតម្លៃថ្មី', async () => {
        const { db, fake, seen } = await open();
        fake.queue.push([{ r: 'big', k: 'd0', v: { x: 'new' }, s: fake.nextSeq() }]);
        await pullOnce(db, fake);
        expect(seen.big.length).toBe(2);
        expect(seen.big[1].d0).toEqual({ x: 'new' });
        expect(seen.small.length).toBe(1);
    });

    it('ទិសផ្ទុយ ៖ server ឆ្លើយ reset កណ្តាលសម័យ (pull ពេញ ➜ stage) ➜ listener ដែលធ្លាប់ទទួលរួចទទួលតម្លៃថ្មី', async () => {
        const { db, fake, seen } = await open();
        const rows: any[] = [];
        for (let i = 0; i < BIG; i++) rows.push({ r: 'big', k: 'd' + i, v: { x: i }, s: fake.nextSeq() });
        rows.push({ r: 'small', k: 's1', v: { n: 5 }, s: fake.nextSeq() });
        fake.queue.push({ reset: true, rows });
        await pullOnce(db, fake);
        expect(seen.small[seen.small.length - 1]).toEqual({ s1: { n: 5 } });
        expect(seen.big.length).toBe(1);
    });

    it('ទិសផ្ទុយ ៖ listener ថ្មីលើ root ទទេ ភ្ជាប់ក្រោយ permission_denied ➜ pull ជោគជ័យបន្ទាប់ផ្តល់ snapshot ដំបូង (null)', async () => {
        const { db, fake } = await open();
        fake.queue.push(new rtdb.SbRpcError('denied', '42501', 403, ''));
        await pullOnce(db, fake);
        const empty: any[] = [];
        db.onValue(db.ref('nothing'), (s: any) => empty.push(s.val()));
        await until(() => empty.length === 1);
        expect(empty).toEqual([null]);
    });

    it('⛔ pull ឆ្លើយហាងផ្សេង (tenant) ➜ ទិដ្ឋភាពចាស់ត្រូវសម្អាត ៖ notify ណាមួយខណៈ pull ពេញកំពុងរង់ចាំ មិនបង្ហាញទិន្នន័យហាងមុនទៀត', async () => {
        const { db, fake, seen } = await open();
        let release: () => void = () => {};
        fake.holdFull.value = new Promise<void>((r) => { release = r; });
        fake.queue.push({ tenant: 't2', rows: [] });
        db.goOnline();
        await sleep(30);
        await db.get(db.ref('small'));
        expect(seen.big[seen.big.length - 1]).toBe(null);
        fake.holdFull.value = null;
        release();
        await until(() => seen.big.length >= 3 && seen.big[seen.big.length - 1] !== null);
        expect(Object.keys(seen.big[seen.big.length - 1]).length).toBe(BIG);
    });

    it('ទិសផ្ទុយ ៖ resetForSignOut ➜ ចូលម្តងទៀត ➜ listener ទាំងពីរទទួលតម្លៃពី pull ពេញម្តងទៀត', async () => {
        const { db, seen } = await open();
        db.resetForSignOut();
        db.setTenantTopic('zoe:t1');
    db.setAuthed(true, 'scope');
        await until(() => seen.big.length === 2 && seen.small.length === 2);
        expect(Object.keys(seen.big[1]).length).toBe(BIG);
        expect(seen.small[1]).toEqual({ s1: { n: 1 } });
    });
});

describe('A939 ៖ root ធំប្រែ ១ ជួរ ➜ ជួរដែលមិនប្រែមិនត្រូវបំប្លែងឡើងវិញ', () => {
    afterEach(() => { vi.restoreAllMocks(); });
    const quiet = async () => {
        const lab = await open();
        const heard: any[] = [];
        lab.db.onValue(lab.db.ref('big'), (snap: any) => heard.push(snap));
        await until(() => heard.length === 1);
        return { ...lab, heard };
    };

    it('⛔ ជួរថ្មីមួយមកដល់ ➜ ការប្រៀបធៀបមិនអានជួរដែលមិនប្រែ (រាប់តាម getter)', async () => {
        const { db, fake } = await open();
        db.off(db.ref('big'));
        const heard: any[] = [];
        db.onValue(db.ref('big'), (snap: any) => heard.push(snap));
        await until(() => heard.length === 1);
        reads = 0;
        fake.queue.push([{ r: 'big', k: 'fresh', v: { x: 1 }, s: fake.nextSeq() }]);
        await pullOnce(db, fake);
        expect(heard.length).toBe(2);
        expect(reads).toBe(0);
        fake.queue.push([{ r: 'big', k: 'd7', v: { x: 'moved' }, s: fake.nextSeq() }]);
        await pullOnce(db, fake);
        expect(heard.length).toBe(3);
        expect(reads).toBeLessThanOrEqual(2);
        expect(heard[2].val().d7).toEqual({ x: 'moved' });
        expect(heard[1].val().d7).toEqual({ x: 7 });
    });

    it('⛔ `get()` លើ root ធំដែលជួរដូចដើម (seq ដដែល) ➜ គ្មានការបំប្លែងជាអក្សរ ហើយ listener មិនបាញ់', async () => {
        const { db, fake, heard } = await quiet();
        const rows = Array.from({ length: BIG }, (_, i) => ({ r: 'big', k: 'd' + i, v: { x: i }, s: 1 + i }));
        fake.answers.value = () => rows;
        const spy = vi.spyOn(JSON, 'stringify');
        const snap = await db.get(db.ref('big'));
        expect(spy.mock.calls.length).toBeLessThan(BIG / 4);
        expect(heard.length).toBe(1);
        expect(Object.keys(snap.val()).length).toBe(BIG);
    });

    it('⛔ មាតិកាដដែល (លំដាប់ key ផ្សេង · array ឬ map) ➜ មិនបាញ់ · ប្រែជ្រៅមួយកន្លែង ថែម ឬដក key ➜ បាញ់ម្តង', async () => {
        const { db, fake, seen } = await open();
        const put = async (v: any) => { fake.queue.push([{ r: 'small', k: 's1', v, s: fake.nextSeq() }]); await pullOnce(db, fake); return seen.small.length; };
        const start = await put({ a: 1, b: { c: [1, 2], d: 'x' } });
        expect(await put({ b: { d: 'x', c: [1, 2] }, a: 1 })).toBe(start);
        expect(await put({ b: { d: 'x', c: { 0: 1, 1: 2 } }, a: 1 })).toBe(start);
        expect(await put({ a: 1, b: { c: [1, 3], d: 'x' } })).toBe(start + 1);
        expect(await put({ a: 1, b: { c: [1, 3] } })).toBe(start + 2);
        expect(await put({ a: 1, b: { c: [1, 3], e: 'x' } })).toBe(start + 3);
        expect(await put({ a: '1', b: { c: [1, 3], e: 'x' } })).toBe(start + 4);
        expect(await put(null)).toBe(start + 5);
        expect(await put({ a: '1', b: { c: [1, 3], e: 'x' } })).toBe(start + 6);
        expect(seen.small.at(-1)).toEqual({ s1: { a: '1', b: { c: [1, 3], e: 'x' } } });
    });

    it('⛔ អ្នកអានកែតម្លៃពី `val()` ➜ អ្នកអានផ្សេង ការអានបន្ទាប់ transaction និងឯកសារក្នុង adapter នៅដដែល', async () => {
        const { db, fake } = await open();
        fake.queue.push([{ r: 'small', k: 's1', v: { n: 1, deep: { list: { 0: { code: 'A' }, 1: { code: 'B' } } } }, s: fake.nextSeq() }]);
        await pullOnce(db, fake);
        const spoil = (value: any) => { value.s1.n = 99; value.s1.deep.list[0].code = 'BAD'; delete value.s1.deep.list[1]; value.extra = 1; };
        const others: any[] = [], snaps: any[] = [];
        db.onValue(db.ref('small'), (snap: any) => { snaps.push(snap); spoil(snap.val()); });
        db.onValue(db.ref('small'), (snap: any) => others.push(snap.val()));
        db.onValue(db.ref('small/s1/deep'), (snap: any) => { const value = snap.val(); value.list.length = 0; others.push(snap.val()); });
        await until(() => others.length === 2);
        const good = { s1: { n: 1, deep: { list: [{ code: 'A' }, { code: 'B' }] } } };
        expect(others).toEqual([good, good.s1.deep]);
        expect(snaps[0].val()).toEqual(good);
        expect(snaps[0].child('s1/deep').val()).toEqual(good.s1.deep);
        const proposals: any[] = [];
        await db.runTransaction(db.ref('small/s1'), (current: any) => { proposals.push(JSON.parse(JSON.stringify(current))); current.deep.list.push({ code: 'C' }); return undefined; });
        expect(proposals).toEqual([good.s1]);
        let held: any = null;
        db.onValue(db.ref('small'), (snap: any) => { held ??= snap; });
        await until(() => held !== null);
        await db.set(db.ref('small/s1'), { ...good.s1, n: 2 });
        expect(held.val()).toEqual(good);
        expect(others.at(-1)).toEqual({ s1: { ...good.s1, n: 2 } });
    });

    it('⛔ លេខ -0 ក្នុងការសរសេររង់ចាំ ➜ `val()` = 0 (មិនបង្ហាញ «-0»)', async () => {
        const { db, seen } = await open();
        const write = db.set(db.ref('small/s1'), { n: -0, cents: { x: -0 } });
        expect([seen.small.at(-1).s1.n, seen.small.at(-1).s1.cents.x].map((n) => Object.is(n, 0))).toEqual([true, true]);
        await write;
        expect([seen.small.at(-1).s1.n, seen.small.at(-1).s1.cents.x].map((n) => Object.is(n, 0))).toEqual([true, true]);
    });

    it('⛔ ការប្តូរចៃដន្យ ២០០ ជំហាន ➜ listener បាញ់តែពេលមាតិកាប្រែពិត (ធៀបនឹង `canonicalJson`)', async () => {
        const { db, fake, synced } = await open();
        let state = 20261225;
        const next = (n: number) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state % n; };
        const value = (depth: number): any => {
            const kind = next(depth > 2 ? 4 : 7);
            if (kind < 4) return [next(3), 'x' + next(3), next(2) === 0, String(next(3))][kind];
            const keys = kind === 4 ? ['0', '1', '2'] : ['a', '__proto__', 'c', '10', '2'];
            const out: any = Object.create(null);
            for (const key of keys) if (next(3)) Object.defineProperty(out, key, { value: value(depth + 1), enumerable: true, writable: true, configurable: true });
            return Object.keys(out).length ? out : 1;
        };
        const shuffled = (node: any): any => {
            if (node === null || typeof node !== 'object') return node;
            const out: any = Object.create(null);
            for (const key of Object.keys(node).sort(() => next(3) - 1)) Object.defineProperty(out, key, { value: shuffled(node[key]), enumerable: true, writable: true, configurable: true });
            return out;
        };
        const docs = new Map<string, any>();
        const view = () => { const out: any = Object.create(null); docs.forEach((v, k) => { out[k] = v; }); return rtdb.canonicalJson(docs.size ? out : null); };
        const heard: string[] = [], texts: string[] = [];
        db.onValue(db.ref('wild'), (snap: any) => { heard.push(rtdb.canonicalJson(rtdb.toCanonical(snap.val(), 'wild'))); texts.push(JSON.stringify(snap.val())); });
        await until(() => heard.length === 1);
        const expected = ['null'];
        for (let step = 0; step < 200; step++) {
            const rows: any[] = [];
            for (let i = 0; i <= next(3); i++) {
                const key = 'k' + next(5);
                const turn = next(4);
                const v = turn === 0 ? null : turn === 1 && docs.has(key) ? shuffled(docs.get(key)) : value(0);
                if (v === null) docs.delete(key); else docs.set(key, v);
                rows.push({ r: 'wild', k: key, v, s: fake.nextSeq() });
            }
            fake.queue.push(rows);
            const before = synced();
            db.goOnline();
            for (let i = 0; i < 400 && (synced() === before || fake.queue.length); i++) await sleep(1);
            if (view() !== expected.at(-1)) expected.push(view());
        }
        expect(expected.length).toBeGreaterThan(80);
        expect(heard).toEqual(expected);
    }, 20000);
});
