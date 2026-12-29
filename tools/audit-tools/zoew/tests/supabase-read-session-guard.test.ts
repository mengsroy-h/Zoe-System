// ការអានពី server ដែលកំពុងរង់ចាំ ពេលអ្នកប្រើចាកចេញ ហើយចូលហាងផ្សេង ៖ ចម្លើយមកយឺតជារបស់ហាងចាស់។
// ⛔ ចម្លើយនោះមិនត្រូវចូលទិដ្ឋភាព ឬ cache នៃហាងថ្មី ហើយកំហុសបណ្តាញរបស់វាមិនត្រូវធ្វើឲ្យហាងថ្មីបង្ហាញ «ក្រៅបណ្តាញ»។
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SbNetworkError } from '../../../../ZoeW/src/services/supabase-rtdb';

const H = 'zoew_scan_history_cod_dod';
const NOW = Date.UTC(2026, 11, 22, 3);
const URL_ = 'https://read-guard.supabase.co|';
const row = (id: string) => ({ id, phone: '0120000001', barcodes: [{ code: 'KH' + id }] });
const open: any[] = [];
afterEach(() => { open.splice(0).forEach((db) => db.close('test')); });

async function until(fn: () => boolean, label: string) {
    for (let i = 0; i < 400 && !fn(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(fn(), label).toBe(true);
}

async function boot() {
    let tenant = 'A', hold: ((value: any) => void) | null = null, fail: ((error: any) => void) | null = null;
    const connected: boolean[] = [];
    const db: any = createSupabaseDatabase({
        ping: async () => true,
        subscribe: () => () => {},
        rpc: (fn: string, args: any) => {
            if (fn === 'zoe_pull' || fn === 'zoe_pull_delta') return Promise.resolve({ seq: 5, more: false, reset: args.p_since === 0, head: 5, tenant, now: NOW,
                rows: args.p_since === 0 ? [{ r: H, k: 'of' + tenant, v: row('of' + tenant), s: 5 }] : [] });
            return new Promise((resolve, reject) => { hold = resolve; fail = reject; });
        }
    } as any, { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() } as any, { pollFallbackMs: 600000, rpcTimeoutMs: 5000 });
    open.push(db);
    const view: { value: any } = { value: 'unset' };
    const listen = () => { view.value = 'unset'; db.onValue(db.ref(H), (snap: any) => { view.value = snap.val(); }); };
    const enter = async (shop: string) => {
        tenant = shop;
        listen();
        db.setTenantTopic('zoe:' + shop);
        db.setAuthed(true, URL_ + 'user-' + shop);
        await until(() => db.isReady() && !!view.value?.['of' + shop], 'shop ' + shop + ' ready');
    };
    await enter('A');
    db.onValue(db.ref('.info/connected'), (snap: any) => { connected.push(snap.val()); });
    return { db, view, connected, enter, sent: () => hold !== null, reply: (value: any) => hold!(value), drop: (error: any) => fail!(error) };
}

const READS: [string, (db: any) => Promise<any>][] = [
    ['get (root)', (db) => db.get(db.ref(H))],
    ['get (ជួរមួយ)', (db) => db.get(db.ref(H + '/late'))],
    ['findBarcodeHolders', (db) => db.findBarcodeHolders('KHlate')],
    ['getForHealth', (db) => db.getForHealth(db.ref(H + '/late'), 5000)]
];
const late = () => ({ docs: [{ r: H, k: 'late', v: row('late'), s: 99 }], now: NOW });
const settled = (promise: Promise<any>) => promise.then((value) => ({ value, error: null as any }), (error) => ({ value: undefined, error }));

describe('Supabase ៖ ការអានដែលឆ្លងវគ្គ', () => {
    for (const [name, read] of READS) {
        it(name + ' ៖ ចម្លើយធម្មតា ➜ ប្រគល់តម្លៃ (control)', async () => {
            const t = await boot();
            const pending = settled(read(t.db));
            await until(t.sent, 'read sent');
            t.reply(late());
            const { value, error } = await pending;
            expect(error).toBeNull();
            expect(JSON.stringify(typeof value.val === 'function' ? value.val() : value)).toContain('KHlate');
        });

        for (const route of ['ចាកចេញ', 'ចូលហាងផ្សេង']) for (const outcome of ['ចម្លើយ', 'បណ្តាញដាច់']) {
            it(name + ' ៖ ' + route + ' ខណៈរង់ចាំ · ' + outcome + 'មកយឺត ➜ បដិសេធ · ហាងថ្មីមិនប៉ះពាល់', async () => {
                const t = await boot();
                const pending = settled(read(t.db));
                await until(t.sent, 'read sent');
                t.db.resetForSignOut();
                if (route === 'ចូលហាងផ្សេង') await t.enter('B');
                const before = { view: JSON.stringify(t.view.value), connected: t.connected.length };
                if (outcome === 'ចម្លើយ') t.reply(late()); else t.drop(new SbNetworkError('Load failed'));
                const { value, error } = await pending;
                await new Promise((resolve) => setTimeout(resolve, 30));
                expect(value).toBeUndefined();
                expect(error).toBeInstanceOf(Error);
                expect(error.message).not.toBe('Client is offline.');
                expect(JSON.stringify(t.view.value)).toBe(before.view);
                expect(t.connected.length, 'ស្ថានភាពតភ្ជាប់មិនប្រែ').toBe(before.connected);
                if (route === 'ចូលហាងផ្សេង') {
                    expect(t.view.value).toEqual({ ofB: row('ofB') });
                    expect(t.connected.at(-1)).toBe(true);
                }
            });
        }
    }

    it('database បិទរួច · ម្ចាស់លែងបច្ចុប្បន្ន · signal បោះបង់ ➜ បដិសេធ គ្មាន RPC', async () => {
        const stopped = await boot(), t = await boot(), gone = new AbortController();
        stopped.db.close('test'); gone.abort();
        for (const [name, read] of READS) {
            const { value, error } = await settled(Promise.race([read(stopped.db), new Promise((resolve) => setTimeout(resolve, 60, 'រង់ចាំ'))]));
            expect(error, name + ' ' + String(value)).toBeInstanceOf(Error);
        }
        expect((await settled(t.db.getForHealth(t.db.ref(H + '/late'), 5000, () => false))).error).toBeInstanceOf(Error);
        expect((await settled(t.db.getForHealth(t.db.ref(H + '/late'), 5000, () => true, gone.signal))).error).toBeInstanceOf(Error);
        expect([stopped.sent(), t.sent()]).toEqual([false, false]);
    });

    it('getForHealth ទទួលតែផ្លូវឯកសារមួយរបស់ database ដដែល', async () => {
        const t = await boot(), other = await boot();
        for (const ref of [t.db.ref(H), t.db.ref(H + '/a/b'), other.db.ref(H + '/late')]) {
            expect((await settled(t.db.getForHealth(ref, 5000))).error?.message).toBe('Health read requires a document reference');
        }
        expect([t.sent(), other.sent()]).toEqual([false, false]);
    });

    it('get(.info) ឆ្លើយពីស្ថានភាពក្នុងឧបករណ៍ គ្មាន RPC', async () => {
        const t = await boot();
        const answers = [await settled(t.db.get(t.db.ref('.info/connected'))), await settled(t.db.get(t.db.ref('.info/serverTimeOffset')))];
        expect(answers.map(({ value }) => value && typeof value.val())).toEqual(['boolean', 'number']);
        expect(answers[0].value.val()).toBe(true);
        expect(t.sent()).toBe(false);
    });

    it('update() ផ្លូវដដែលពីរដង ➜ បដិសេធមុនផ្ញើ', async () => {
        const t = await boot();
        expect(() => t.db.update(t.db.ref(), { 'zoew_settings/exchange_rate': 1, '/zoew_settings/exchange_rate': 2 })).toThrow('written twice');
        expect(t.sent()).toBe(false);
    });
});
