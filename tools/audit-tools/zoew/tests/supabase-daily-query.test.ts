/**
 * A695 ៖ listener ប្រចាំថ្ងៃប្រើ query (orderByKey + startAt / endBefore) ➜ adapter Supabase ត្រូវឆ្លើយដូច Firebase ៖
 *   · តម្រងតាមលំដាប់ key របស់ Firebase (`nameCompare` ៖ លេខគត់មុន តាមលេខ · បន្ទាប់ string)
 *   · ចន្លោះទទេ ➜ `val()` = null · `snapshot.ref` = ref មូលដ្ឋាន
 *   · `off(query)` ដកតែ query នោះ · `off(ref)` ដកទាំងអស់នៅទីតាំងនោះ · unsubscribe ដកតែ listener ខ្លួន
 *   · ការប្រែក្រៅចន្លោះមិនហៅ listener ឡើងវិញ
 * ហើយ proxy ម្ចាស់ការតភ្ជាប់ (`withConnectionOwnership`) មិនច្រឡំ query ពីរនៅទីតាំងតែមួយជាស្ទួនទេ។
 */
import { describe, expect, it, vi } from 'vitest';
import { nameCompare } from '../../../../ZoeW/src/core/rtdb-key';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import * as rtdb from '../../../../ZoeW/src/services/supabase-rtdb';
import { withConnectionOwnership } from '../../../../ZoeW/src/services/connection-flow';

const REV = 'zoew_daily_revenue_cod_dod';
const FROM = '2026-10-01';

function fakeTransport() {
    let seq = 0;
    const queue: any[][] = [];
    const initial = [
        { r: REV, k: '2026-06-10', v: { codDollar: 5, totalCount: 2 } },
        { r: REV, k: '2026-09-30', v: { codDollar: 3, totalCount: 1 } },
        { r: REV, k: '2026-10-01', v: { codDollar: 7, totalCount: 3 } },
        { r: REV, k: '2026-12-15', v: { codDollar: 10, totalCount: 4 } }
    ];
    const transport = {
        ping: async () => {},
        subscribe: () => () => {},
        rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_pull') {
                if (!args.p_since) {
                    const rows = initial.map((row) => ({ ...row, s: ++seq }));
                    return { seq, more: false, reset: true, head: seq, tenant: 't1', now: Date.now(), rows };
                }
                const rows = queue.shift() || [];
                for (const r of rows) seq = Math.max(seq, r.s);
                return { seq, more: false, reset: false, tenant: 't1', now: Date.now(), rows };
            }
            if (fn === 'zoe_write_v2') {
                const docs = args.p_ops.map((op: any) => ({ r: op.p[0], k: op.p[1], v: op.v, s: ++seq }));
                return { ok: true, seq, docs, now: Date.now() };
            }
            if (fn === 'zoe_read') return { docs: [], now: Date.now() };
            throw new Error('Unexpected RPC: ' + fn);
        }
    };
    return { transport, queue, nextSeq: () => ++seq };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean) {
    for (let i = 0; i < 400 && !fn(); i++) await sleep(5);
    expect(fn()).toBe(true);
}

async function open() {
    const fake = fakeTransport();
    const db = rtdb.createSupabaseDatabase(fake.transport as any, { onListenerError: () => {}, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown: () => {} } as any,
        { retryStepsMs: [5, 10, 20], pollFallbackMs: 600000, rpcTimeoutMs: 1000 });
    db.setTenantTopic('zoe:t1');
    db.setAuthed(true, 'scope');
    return { db, fake };
}

const windowQuery = (db: any) => rtdb.sbQuery(db.ref(REV), rtdb.sbOrderByKey(), rtdb.sbStartAt(FROM));
const archiveQuery = (db: any) => rtdb.sbQuery(db.ref(REV), rtdb.sbOrderByKey(), rtdb.sbEndBefore(FROM));

async function pullOnce(db: any) {
    db.goOnline();
    await sleep(40);
}

describe('A695 ៖ query របស់ adapter Supabase ដូច Firebase', () => {
    it('ពិនិត្យ constraint ៖ ref ពិត · orderByKey មុនព្រំដែន · ម្តងៗ · key string មិនទទេ · មិនលើ .info', async () => {
        const { db } = await open();
        const ref = db.ref(REV);
        expect(() => rtdb.sbQuery({} as any, rtdb.sbOrderByKey())).toThrow();
        expect(() => rtdb.sbQuery(db.ref('.info/connected'), rtdb.sbOrderByKey())).toThrow();
        expect(() => rtdb.sbQuery(ref, { type: 'startAt', value: FROM } as any)).toThrow();
        expect(() => rtdb.sbQuery(ref, rtdb.sbStartAt(FROM))).toThrow();
        expect(() => rtdb.sbQuery(ref, rtdb.sbOrderByKey(), rtdb.sbOrderByKey())).toThrow();
        expect(() => rtdb.sbQuery(ref, rtdb.sbOrderByKey(), rtdb.sbStartAt(FROM), rtdb.sbStartAt(FROM))).toThrow();
        expect(() => rtdb.sbQuery(ref, rtdb.sbOrderByKey(), rtdb.sbEndBefore(FROM), rtdb.sbEndBefore(FROM))).toThrow();
        for (const bad of ['', 5, null, undefined, {}]) {
            expect(() => rtdb.sbQuery(ref, rtdb.sbOrderByKey(), rtdb.sbStartAt(bad as any))).toThrow();
            expect(() => rtdb.sbQuery(ref, rtdb.sbOrderByKey(), rtdb.sbEndBefore(bad as any))).toThrow();
        }
        expect(() => rtdb.sbQuery(ref, rtdb.sbOrderByKey())).not.toThrow();
        expect(() => rtdb.sbQuery(ref, rtdb.sbOrderByKey(), rtdb.sbStartAt('a'), rtdb.sbEndBefore('b'))).not.toThrow();
        db.close?.();
    });

    it('startAt ➜ key ≥ ព្រំដែន · endBefore ➜ key < ព្រំដែន · ចន្លោះទទេ ➜ null · snapshot.ref = ref មូលដ្ឋាន', async () => {
        const { db } = await open();
        const seen = { window: [] as any[], archive: [] as any[], empty: [] as any[], refKey: '', refIsBase: false };
        db.onValue(windowQuery(db) as any, (s: any) => { seen.window.push(s.val()); seen.refKey = s.ref.key; seen.refIsBase = typeof s.ref.child === 'function' && s.ref.toString() === db.ref(REV).toString(); });
        db.onValue(archiveQuery(db) as any, (s: any) => seen.archive.push(s.val()));
        db.onValue(rtdb.sbQuery(db.ref(REV), rtdb.sbOrderByKey(), rtdb.sbStartAt('2027-01-01')) as any, (s: any) => seen.empty.push(s.val()));
        await until(() => seen.window.length === 1 && seen.archive.length === 1 && seen.empty.length === 1);
        expect(Object.keys(seen.window[0]).sort()).toEqual(['2026-10-01', '2026-12-15']);
        expect(Object.keys(seen.archive[0]).sort()).toEqual(['2026-06-10', '2026-09-30']);
        expect(seen.empty[0]).toBeNull();
        expect(seen.refKey).toBe(REV);
        expect(seen.refIsBase).toBe(true);
        db.close?.();
    });

    it('លំដាប់ key របស់ Firebase ៖ key លេខគត់មុន (តាមលេខ) បន្ទាប់ string', async () => {
        const keys = ['9', '10', '100', '2026-01-01', 'a', '-1', '2147483648'];
        const startAt = '10';
        const sorted = [...keys].sort(nameCompare);
        expect(sorted.slice(0, 4)).toEqual(['-1', '9', '10', '100']);
        const { db } = await open();
        const seen: any[] = [];
        const writes = keys.map((k) => db.set(db.ref('zoew_probe_keys/' + k), { n: 1 }));
        await Promise.all(writes);
        db.onValue(rtdb.sbQuery(db.ref('zoew_probe_keys'), rtdb.sbOrderByKey(), rtdb.sbStartAt(startAt)) as any, (s: any) => seen.push(s.val()));
        await until(() => seen.length >= 1);
        expect(Object.keys(seen[seen.length - 1]).sort(nameCompare)).toEqual(keys.filter((k) => nameCompare(k, startAt) >= 0).sort(nameCompare));
        db.close?.();
    });

    it('ការប្រែក្រៅចន្លោះមិនហៅ listener · ការប្រែក្នុងចន្លោះហៅតែ listener នោះ (pull និងការសរសេរ)', async () => {
        const { db, fake } = await open();
        const seen = { window: [] as any[], archive: [] as any[] };
        db.onValue(windowQuery(db) as any, (s: any) => seen.window.push(s.val()));
        db.onValue(archiveQuery(db) as any, (s: any) => seen.archive.push(s.val()));
        await until(() => seen.window.length === 1 && seen.archive.length === 1);
        fake.queue.push([{ r: REV, k: '2026-05-01', v: { codDollar: 1, totalCount: 1 }, s: fake.nextSeq() }]);
        await pullOnce(db);
        expect(seen.window).toHaveLength(1);
        expect(seen.archive).toHaveLength(2);
        expect(Object.keys(seen.archive[1]).sort()).toEqual(['2026-05-01', '2026-06-10', '2026-09-30']);
        await db.set(db.ref(REV + '/2026-12-16'), { codDollar: 2, totalCount: 1 });
        await sleep(20);
        expect(seen.window[seen.window.length - 1]['2026-12-16']).toEqual({ codDollar: 2, totalCount: 1 });
        expect(seen.archive).toHaveLength(2);
        db.close?.();
    });

    it('off(query) ដកតែ query នោះ · off(ref) ដកទាំងអស់ · unsubscribe ដកតែខ្លួន', async () => {
        const { db } = await open();
        const seen = { window: 0, archive: 0, plain: 0 };
        const unWindow = db.onValue(windowQuery(db) as any, () => { seen.window++; });
        db.onValue(archiveQuery(db) as any, () => { seen.archive++; });
        db.onValue(db.ref(REV), () => { seen.plain++; });
        await until(() => seen.window === 1 && seen.archive === 1 && seen.plain === 1);
        db.off(archiveQuery(db) as any);
        await db.set(db.ref(REV + '/2026-01-02'), { codDollar: 1, totalCount: 1 });
        await sleep(20);
        expect(seen).toEqual({ window: 1, archive: 1, plain: 2 });
        unWindow();
        await db.set(db.ref(REV + '/2026-12-20'), { codDollar: 1, totalCount: 1 });
        await sleep(20);
        expect(seen).toEqual({ window: 1, archive: 1, plain: 3 });
        db.onValue(windowQuery(db) as any, () => { seen.window++; });
        await until(() => seen.window === 2);
        db.off(db.ref(REV));
        await db.set(db.ref(REV + '/2026-12-21'), { codDollar: 1, totalCount: 1 });
        await sleep(20);
        expect(seen).toEqual({ window: 2, archive: 1, plain: 3 });
        db.close?.();
    });
});

describe('A695 ៖ proxy ម្ចាស់ការតភ្ជាប់ និង query', () => {
    function rawSdk() {
        const app = { options: { databaseURL: 'https://shop.firebaseio.com' } };
        const auth = { app, currentUser: { uid: 'A' } };
        const db = { app };
        const offs: Record<string, ReturnType<typeof vi.fn>> = { window: vi.fn(), archive: vi.fn() };
        const raw: any = {
            getAuth: () => auth, getDatabase: () => db,
            ref: (_db: any, path: string) => ({ path }),
            query: (ref: any, ...constraints: any[]) => ({ path: ref.path, constraints }),
            orderByKey: () => ({ t: 'k' }), startAt: (v: string) => ({ t: 's', v }), endBefore: (v: string) => ({ t: 'e', v }),
            onValue: vi.fn((target: any) => (target.constraints?.[1]?.t === 's' ? offs.window : offs.archive)),
            off: vi.fn()
        };
        return { app, db, raw, offs };
    }

    it('query ពីរនៅទីតាំងតែមួយ (callback ផ្សេង) ➜ ទាំងពីរចុះឈ្មោះ · unsubscribe មួយមិនប៉ះមួយទៀត · off(ref) ដកទាំងអស់', () => {
        const { app, db, raw, offs } = rawSdk();
        const sdk: any = withConnectionOwnership(raw);
        sdk.getAuth(app);
        sdk.getDatabase(app);
        Object.assign(firebaseState, { fb: sdk, db });
        const base = sdk.ref(db, REV);
        sdk.onValue(sdk.query(base, sdk.orderByKey(), sdk.startAt(FROM)), () => {});
        const unArchive = sdk.onValue(sdk.query(base, sdk.orderByKey(), sdk.endBefore(FROM)), () => {});
        expect(raw.onValue).toHaveBeenCalledTimes(2);
        unArchive();
        expect(offs.archive).toHaveBeenCalledTimes(1);
        expect(offs.window).not.toHaveBeenCalled();
        sdk.off(base);
        expect(offs.window).toHaveBeenCalledTimes(1);
        expect(raw.off).toHaveBeenCalledWith(base);
    });

    it('off(query) ៖ ដកតែ query នោះ · query ផ្សេងនៅទីតាំងដដែលនៅដំណើរការ (ដូច adapter Supabase)', () => {
        const { app, db, raw, offs } = rawSdk();
        const sdk: any = withConnectionOwnership(raw);
        sdk.getAuth(app);
        sdk.getDatabase(app);
        Object.assign(firebaseState, { fb: sdk, db });
        const base = sdk.ref(db, REV);
        const seen: string[] = [];
        sdk.onValue(sdk.query(base, sdk.orderByKey(), sdk.startAt(FROM)), () => seen.push('window'));
        const archive = sdk.query(base, sdk.orderByKey(), sdk.endBefore(FROM));
        sdk.onValue(archive, () => seen.push('archive'));
        sdk.off(archive);
        expect(raw.off).toHaveBeenCalledWith(archive);
        expect(offs.archive).toHaveBeenCalledTimes(1);
        expect(offs.window, 'query ថ្ងៃថ្មីនៅដំណើរការ').not.toHaveBeenCalled();
        const deliverWindow = raw.onValue.mock.calls[0][1];
        deliverWindow({ val: () => ({}) });
        expect(seen, 'callback ថ្ងៃថ្មីនៅទទួលទិន្នន័យ').toEqual(['window']);
        sdk.off(base);
        expect(offs.window).toHaveBeenCalledTimes(1);
    });

    it('SDK គ្មាន query ➜ proxy មិនបង្កើត query ក្លែង', () => {
        const { raw } = rawSdk();
        delete raw.query;
        const sdk: any = withConnectionOwnership(raw);
        expect(sdk.query).toBeUndefined();
    });
});
