/**
 * ✍️ ZTO Palm ៖ tab «ចុះហត្ថលេខា» ឆ្លើយទទេ (`total` 0) ទោះកញ្ចប់បាន Sign រួច — ដូចដែលវាស់នៅហាងពិត (ទំហំចម្លើយដដែលរាល់ជុំ)។
 *   ➜ ភស្តុតាង Sign មានតែក្នុង track របស់កញ្ចប់នីមួយៗ ៖ ZoeW ត្រូវបិទតាម track ជាបាច់ ហើយច្បាប់ 7/10 ថ្ងៃ
 *   ⛔ មិនត្រូវយកបញ្ជីទទេជាភស្តុតាងថា «មិនទាន់ Sign» (លុយរបស់កញ្ចប់ដែលអតិថិជនយករួចនឹងត្រូវដកខុស)។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, ENTRY, LAB_DAY, LAB_NOW, ROOTS, ShopLab, bundleApp } from './helpers/shop-lab';
import { scanIn } from './helpers/shop-scenes';
import { ZTO_ENTRY, ZTO_SITE, ZtoWorld } from './helpers/zto-world';

const ENTRY_CLOSE = `export { toggleIndividualBarcodeClose } from './src/features/barcode-ops';`;
const script = bundleApp(undefined, ENTRY + ZTO_ENTRY + ENTRY_CLOSE), SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR, LONG = 240_000;
const values = (record: unknown) => Object.values(record || {}).filter(Boolean) as any[];

describe.each(['firebase', 'supabase'] as Backend[])('%s · palm · tab Sign ទទេ', (backend) => {
    let lab: ShopLab, zto: ZtoWorld, phones: Device[], open = 0;
    afterEach(() => lab?.close());
    const code = (n: number) => 'KH' + String(20000000 + n);
    const now = () => LAB_NOW + lab.now;
    const money = () => { const book = lab.shop().raw(`${ROOTS.daily}/${LAB_DAY}`); return [book.codDollar, book.dodDollar, book.totalCount]; };
    const parcelsIn = (root: 'history' | 'trash') => values(lab.shop().raw(ROOTS[root])).flatMap((row) => values(row.barcodes).map((one) => ({ ...one, reason: row.trashReason })));
    const find = (n: number) => [...parcelsIn('history').map((one) => ({ ...one, at: 'history' })), ...parcelsIn('trash').map((one) => ({ ...one, at: 'trash' }))].filter((one) => one.code === code(n));
    /** យករួច ៖ នៅបញ្ជី ឬចូលធុង «យករួច» តាមច្បាប់ 2 ម៉ោងរួច។ */
    const closed = () => parcelsIn('history').concat(parcelsIn('trash').filter((one) => one.reason === 'pickup')).filter((one) => one.isClosed).map((one) => one.code).sort();
    const asked = (kind: RegExp) => lab.trace.filter((line) => line.includes('web zto-order-detail') && kind.test(line)).length;
    const use = async (minutes: number) => { for (let turn = 0; turn < minutes * 2; turn++) { phones[0].app.noteZtoUserActivity(); await lab.run(30 * SECOND); } };
    const whole = [() => open * 10, () => open, () => open];
    const counted = (gone = 0) => whole.map((of, i) => of() - gone * [10, 1, 1][i]);
    const reopen = async () => { phones[0] = await lab.open('A'); await zto.arm(phones[0], 'palm'); };
    const refuse = (kind: RegExp, until: () => boolean) => {
        const web = lab.web!;
        lab.web = (device, url, init) => kind.test(url.search) && !until() ? Promise.resolve(new Response('{}', { status: 503 })) : web(device, url, init);
    };
    async function start(parcels: number, known: (n: number) => boolean = () => true) {
        lab = new ShopLab(backend, script, 7);
        zto = new ZtoWorld(lab);
        zto.signTabEmpty = true;
        open = parcels;
        lab.shop().seed('zoew_restore_policy/shop', { v: 1, mode: 'palm', scope: backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a', branch: ZTO_SITE, epoch: 1 });
        phones = [await lab.open('A')];
        for (let n = 1; n <= parcels; n++) {
            if (known(n)) zto.arrive(code(n), '09600' + (10000 + n), 10, 1, now() - HOUR, 'Shopee SHPE');
            await lab.finish(phones[0].start('scan', (app) => scanIn(app, code(n), '09600' + (10000 + n), '10', '1')));
        }
        await zto.arm(phones[0], 'palm');
        zto.backToList(phones[0]);
        await lab.run(6 * MINUTE);
    }

    it('Sign ក្នុង ZTO ពេល App បិទ (ម្សិលមិញ និងថ្ងៃនេះ) ➜ បើក App 1 នាទី ➜ បិទទាំងអស់ ចុះម៉ោង Sign ពិត · លុយដដែល', async () => {
        await start(70);
        phones[0].kill();
        lab.now += 2 * HOUR;
        const at: Record<number, number> = {};
        for (const n of [4, 37]) { at[n] = now(); zto.scan(code(n), 'sign'); lab.now += MINUTE; }
        lab.now += DAY;
        at[69] = now();
        zto.scan(code(69), 'sign');
        lab.now += 10 * MINUTE;
        await reopen();
        await lab.run(MINUTE);
        expect(closed()).toEqual([4, 37, 69].map(code));
        for (const n of [4, 37, 69]) expect(Math.abs(find(n)[0].closedAt - at[n]), 'ម៉ោង Sign ពិត').toBeLessThan(SECOND);
        expect(money()).toEqual(counted());
    }, LONG);

    it('App កំពុងប្រើ ➜ Sign ក្នុង ZTO បិទក្នុង 12 នាទី', async () => {
        await start(70);
        await use(2);
        zto.scan(code(8), 'sign');
        await use(12);
        expect(closed()).toEqual([code(8)]);
        expect(money()).toEqual(counted());
    }, LONG);

    it('របា «ZTO មិនទាន់បិទ» ៖ បិទក្នុង ZoeW រួច Sign ក្នុង App ZTO ➜ ចេញពីរបាក្នុង 12 នាទី ចុះម៉ោង Sign ពិត', async () => {
        await start(20);
        await lab.finish(phones[0].start('close', (app) => app.toggleIndividualBarcodeClose(Object.entries(lab.shop().raw(ROOTS.history) as any).find(([, row]: any) => values(row.barcodes)[0].code === code(6))![0], code(6))));
        await use(3);
        const bar = () => phones[0].app.ztoStatusPendingList().map((entry: any) => entry.code);
        expect(bar()).toEqual([code(6)]);
        const at = now();
        zto.scan(code(6), 'sign');
        await use(12);
        expect(bar()).toEqual([]);
        expect(Math.abs(find(6)[0].ztoSignedAt - at)).toBeLessThan(SECOND);
        expect(money()).toEqual(counted());
    }, LONG);

    it('លុយ ៖ អតិថិជនយករួច (Sign ក្នុង ZTO) មុនគ្រប់ 7 ថ្ងៃបន្តិច · App ទើបបើក ➜ បិទជា «យករួច» មិនមែន «ត្រឡប់» · កញ្ចប់មិន Sign ទើបចេញ', async () => {
        await start(45);
        phones[0].kill();
        lab.now += 7 * DAY - 20 * MINUTE;
        for (const n of [12, 30, 44]) zto.scan(code(n), 'sign');
        for (let n = 1; n <= 45; n++) if (![12, 30, 44, 2, 3].includes(n)) zto.scan(code(n), 'arrive');
        lab.now += HOUR;
        await reopen();
        await use(6);
        for (const n of [12, 30, 44]) {
            expect(find(n).map((one) => [one.at, !!one.isClosed, one.reason === 'returned']), code(n)).toEqual([[expect.any(String), true, false]]);
        }
        expect(find(2).map((one) => [one.at, one.reason])).toEqual([['trash', 'returned']]);
        expect(parcelsIn('trash').filter((one) => one.reason === 'returned').length).toBe(42);
        expect(money()).toEqual(counted(42));
    }, LONG);

    it('track អានមិនបាន ➜ ច្បាប់ 7 ថ្ងៃរង់ចាំ · អានបានវិញ ➜ Sign បិទ · មិន Sign ចេញ', async () => {
        await start(6);
        phones[0].kill();
        lab.now += 7 * DAY - 20 * MINUTE;
        zto.scan(code(3), 'sign');
        lab.now += HOUR;
        let back = false;
        refuse(/tracks=|status=1/, () => back);
        await reopen();
        await use(10);
        expect(money(), 'មិនទាន់ដកអ្វី').toEqual(counted());
        back = true;
        await use(10);
        expect(find(3).map((one) => [!!one.isClosed, one.reason === 'returned'])).toEqual([[true, false]]);
        expect(money()).toEqual(counted(5));
    }, LONG);

    it('ZTO មិនស្គាល់កញ្ចប់ (អីវ៉ាន់ក្នុងស្រុក/បញ្ចូលដោយដៃ) ➜ មិនធ្វើឲ្យកញ្ចប់ផ្សេងជាប់ · ចេញតាម 7 ថ្ងៃដដែល', async () => {
        await start(6, (n) => n !== 5);
        phones[0].kill();
        lab.now += 7 * DAY + HOUR;
        await reopen();
        const calls = asked(/tracks=/);
        await use(6);
        expect(parcelsIn('trash').length).toBe(6);
        expect(money()).toEqual(counted(6));
        expect(asked(/tracks=/) - calls).toBeLessThanOrEqual(4);
    }, LONG);

    it('Sign 24 កញ្ចប់ពេល App បិទ ➜ បិទទាំងអស់ក្នុង 3 នាទី (≤ 10 ក្នុងមួយជុំ) មិនរង់ចាំជុំ 10 នាទីបន្ទាប់', async () => {
        await start(40);
        phones[0].kill();
        lab.now += 30 * MINUTE;
        const signed = Array.from({ length: 24 }, (_, i) => i + 9);
        for (const n of signed) zto.scan(code(n), 'sign');
        lab.now += MINUTE;
        await reopen();
        await use(3);
        expect(closed()).toEqual(signed.map(code));
        expect(money()).toEqual(counted());
    }, LONG);

    it('លុយ ៖ 130 កញ្ចប់គ្រប់ 7 ថ្ងៃព្រមគ្នា · ទូរស័ព្ទ B គ្មាន ZTO ➜ B មិនដកកញ្ចប់ដែល A មិនទាន់ពិនិត្យ · Sign ទាំង 3 បិទជា «យករួច»', async () => {
        await start(130);
        phones[0].kill();
        lab.now += 7 * DAY - 2 * HOUR;
        for (const n of [1, 66, 129]) zto.scan(code(n), 'sign');
        lab.now += 3 * HOUR;
        await reopen();
        await lab.run(5 * SECOND);
        phones[1] = await lab.open('B');
        await use(8);
        expect(closed()).toEqual([1, 66, 129].map(code));
        expect(parcelsIn('trash').filter((one) => one.reason === 'returned').length).toBe(127);
        expect(money()).toEqual(counted(127));
    }, LONG);
});
