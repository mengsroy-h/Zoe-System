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
    const policy = (mode: string, epoch: number) => lab.shop().seed('zoew_restore_policy/shop', { v: 1, mode, scope: backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a', branch: ZTO_SITE, epoch });
    /** កែចម្លើយរបស់ Function មុនដល់ App (ឧ. ZTO ថា Sign តែគ្មានម៉ោង) ឬឃាត់វាសិន។ */
    const answers = (kind: RegExp, change: (text: string) => string | Promise<string>) => {
        const web = lab.web!;
        lab.web = (device, url, init) => {
            const asked = web(device, url, init);
            return asked && kind.test(url.search) ? asked.then(async (reply) => new Response(await change(await reply.text()), { status: reply.status, headers: reply.headers })) : asked;
        };
    };
    async function start(parcels: number, known: (n: number) => boolean = () => true, beforeLogin?: () => Promise<void>, mode: 'palm' | 'cookie' = 'palm', from: (n: number) => string = () => 'Shopee SHPE') {
        lab = new ShopLab(backend, script, 7);
        zto = new ZtoWorld(lab);
        zto.signTabEmpty = true;
        open = parcels;
        policy(beforeLogin ? 'local' : mode, 1);
        phones = [await lab.open('A')];
        for (let n = 1; n <= parcels; n++) {
            if (known(n)) zto.arrive(code(n), '09600' + (10000 + n), 10, 1, now() - HOUR, from(n));
            await lab.finish(phones[0].start('scan', (app) => scanIn(app, code(n), '09600' + (10000 + n), '10', '1')));
        }
        if (beforeLogin) await beforeLogin();
        await zto.arm(phones[0], mode);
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

    it.each([['សញ្ញា Sign មកមុនផ្លូវដឹក', 'flag'], ['ផ្លូវដឹកមកមុនសញ្ញា Sign', 'track'], ['ម៉ោងអានមិនបាន', 'time']] as const)('លុយ ៖ ZTO ឆ្លើយមិនច្បាស់លើកញ្ចប់គ្រប់ 7 ថ្ងៃ (%s) ➜ រង់ចាំ · ច្បាស់វិញ ➜ បិទជា «យករួច» · កញ្ចប់មិន Sign ចេញ', async (_why, first) => {
        await start(6);
        phones[0].kill();
        lab.now += 7 * DAY - 20 * MINUTE;
        zto.scan(code(3), 'sign');
        zto.unsure.set(code(3), first);
        lab.now += HOUR;
        await reopen();
        await use(12);
        expect(find(3).map((one) => [one.at, !!one.isClosed]), 'ZTO មិនច្បាស់ ➜ មិនទាន់ដក').toEqual([['history', false]]);
        expect(money(), 'កញ្ចប់ 5 ផ្សេងមិនជាប់តាម').toEqual(counted(5));
        zto.unsure.clear();
        await use(12);
        expect(find(3).map((one) => [!!one.isClosed, one.reason === 'returned'])).toEqual([[true, false]]);
        expect(money()).toEqual(counted(5));
    }, LONG);

    it('ZTO មិនច្បាស់រហូតលើកញ្ចប់មួយ ➜ រង់ចាំមិនលើស 30 នាទី រួចគ្រប់កញ្ចប់ចេញតាម 7 ថ្ងៃ (មិនជាប់) · មិនសួរ ZTO ញឹកញាប់', async () => {
        await start(6);
        phones[0].kill();
        zto.unsure.set(code(3), 'flag');
        lab.now += 7 * DAY + HOUR;
        await reopen();
        const calls = asked(/tracks=/);
        await use(36);
        expect(parcelsIn('trash').map((one) => one.reason)).toEqual(Array(6).fill('returned'));
        expect(money()).toEqual(counted(6));
        expect(asked(/tracks=/) - calls).toBeLessThanOrEqual(12);
    }, LONG);

    it('លុយ ៖ បញ្ជី Sign ដាច់រហូត ហើយកញ្ចប់ 70 គ្រប់ 7 ថ្ងៃព្រមគ្នា ➜ កញ្ចប់ដែល Sign រួចបិទជា «យករួច» ក្នុង 6 នាទី មុនច្បាប់ 7 ថ្ងៃដើរ', async () => {
        await start(70);
        phones[0].kill();
        lab.now += 7 * DAY - 20 * MINUTE;
        const signs = [1, 25, 50, 69];
        for (const n of signs) zto.scan(code(n), 'sign');
        lab.now += HOUR;
        refuse(/signed=1/, () => false);
        refuse(/status=1/, () => false);
        await reopen();
        await use(6);
        expect(closed()).toEqual(signs.map(code));
        expect(money(), 'មិនទាន់ដកអ្វី').toEqual(counted());
        await use(40);
        for (const n of signs) expect(find(n).map((one) => [!!one.isClosed, one.reason === 'returned']), code(n)).toEqual([[true, false]]);
        expect(money()).toEqual(counted(66));
    }, LONG);

    it('លុយ ៖ ZTO ឆ្លើយ «គ្មានផ្លូវដឹក» លើកញ្ចប់ដែលវាធ្លាប់ស្គាល់ពេលគ្រប់ 7 ថ្ងៃ ➜ មិនមែនភស្តុតាង «មិនទាន់ Sign» ៖ រង់ចាំ · ផ្លូវដឹកមកវិញ ➜ បិទជា «យករួច»', async () => {
        await start(6);
        phones[0].kill();
        lab.now += 5 * DAY;
        await reopen();
        await use(3);
        expect(values(lab.shop().raw(ROOTS.history)).filter((row) => Object.values(row.origins || {}).some(Boolean)).length, 'ZoeW ចាំប្រភពពី ZTO').toBe(6);
        phones[0].kill();
        lab.now += 2 * DAY - 20 * MINUTE;
        zto.scan(code(3), 'sign');
        lab.now += HOUR;
        let lost = true;
        answers(/tracks=/, (text) => {
            const body = JSON.parse(text), evidence = body.evidence.filter((one: any) => !lost || one.barcode !== code(3)), gone = evidence.length < body.evidence.length;
            return JSON.stringify(gone ? { ...body, evidence, unverified: [code(3)], unverifiedReasons: ['palm:track-empty'] } : body);
        });
        refuse(/status=1/, () => !lost);
        await reopen();
        await use(12);
        expect(find(3).map((one) => [one.at, !!one.isClosed]), 'មិនទាន់ដក').toEqual([['history', false]]);
        expect(money(), 'កញ្ចប់ 5 ផ្សេងមិនជាប់តាម').toEqual(counted(5));
        lost = false;
        await use(12);
        expect(find(3).map((one) => [!!one.isClosed, one.reason === 'returned'])).toEqual([[true, false]]);
        expect(money()).toEqual(counted(5));
    }, LONG);

    it('លុយ ៖ ហាង 2 សាខា · សាខាម្ខាងទៀត Sign មុនគ្រប់ 7 ថ្ងៃបន្តិច ➜ ទូរស័ព្ទសាខានេះមិនដកលុយវា · សាខានោះបិទ ➜ «យករួច»', async () => {
        await start(6, (n) => n !== 3);
        zto.arrive(code(3), '0960010003', 10, 1, now() - HOUR, 'Shopee SHPE').scans[0]!.site = 'KH00777';
        phones[0].kill();
        lab.now += 7 * DAY - 20 * MINUTE;
        zto.scan(code(3), 'sign', now(), 'KH00777');
        lab.now += HOUR;
        await reopen();
        await use(12);
        expect(find(3).map((one) => [one.at, !!one.isClosed])).toEqual([['history', false]]);
        expect(money(), 'កញ្ចប់ 5 ផ្សេងចេញរួច · កញ្ចប់នេះរង់ចាំតែឯង').toEqual(counted(5));
        await lab.finish(phones[0].start('close', (app) => app.toggleIndividualBarcodeClose(Object.entries(lab.shop().raw(ROOTS.history) as any).find(([, row]: any) => values(row.barcodes)[0].code === code(3))![0], code(3))));
        await use(12);
        expect(closed()).toEqual([code(3)]);
        expect(money()).toEqual(counted(5));
    }, LONG);

    it('ហាងបើក App ម្តង 10 នាទី ៖ កញ្ចប់មួយ ZTO មិនច្បាស់រហូត ➜ កញ្ចប់ 5 ផ្សេងចេញក្នុងការបើកលើកដំបូង · កញ្ចប់នោះរង់ចាំ 30 នាទីសរុប រួចចេញ', async () => {
        await start(6);
        phones[0].kill();
        zto.unsure.set(code(3), 'flag');
        lab.now += 7 * DAY + HOUR;
        for (let turn = 0; turn < 3; turn++) {
            await reopen();
            await use(10);
            expect(money(), 'លើកទី ' + (turn + 1)).toEqual(counted(5));
            expect(find(3).map((one) => one.at)).toEqual(['history']);
            phones[0].kill();
            lab.now += HOUR;
        }
        await reopen();
        await use(10);
        expect(parcelsIn('trash').map((one) => one.reason)).toEqual(Array(6).fill('returned'));
        expect(money()).toEqual(counted(6));
    }, LONG);

    it('លុយ ៖ App ដេក 8 ម៉ោងក្រោយចម្លើយមិនច្បាស់ ➜ ភ្ញាក់វិញរង់ចាំថ្មី មិនដកភ្លាម · ZTO ច្បាស់វិញ ➜ បិទជា «យករួច»', async () => {
        await start(6);
        phones[0].kill();
        zto.unsure.set(code(3), 'flag');
        lab.now += 7 * DAY + HOUR;
        await reopen();
        await use(5);
        expect(money()).toEqual(counted(5));
        lab.now += 5 * HOUR;
        zto.scan(code(3), 'sign');
        lab.now += 3 * HOUR;
        await use(5);
        expect(find(3).map((one) => [one.at, !!one.isClosed])).toEqual([['history', false]]);
        zto.unsure.clear();
        await use(12);
        expect(closed()).toEqual([code(3)]);
        expect(money()).toEqual(counted(5));
    }, LONG);

    it.each([['បញ្ជី Sign មកវិញក្នុងជុំដដែល', false], ['ZTO ដាច់ 40 នាទីភ្លាមក្រោយឆ្លើយថា Sign', true]] as const)('លុយ ៖ ZTO ធ្លាប់ថា «មិនទាន់ Sign» រួចឥឡូវថា Sign 24 កញ្ចប់ (បិទបាន 10 ក្នុងមួយជុំ) · %s ➜ គ្មានកញ្ចប់ Sign ណាត្រូវដក', async (_why, dead) => {
        await start(30);
        phones[0].kill();
        lab.now += 7 * DAY + HOUR;
        let list = false, cut = false, told = 0;
        refuse(/signed=1/, () => list && !cut);
        refuse(/status=1/, () => !cut);
        await reopen();
        await use(5);
        expect(money(), 'បញ្ជី Sign ដាច់ ➜ មិនទាន់ដកអ្វី').toEqual(counted());
        const signs = Array.from({ length: 24 }, (_, i) => i + 1);
        for (const n of signs) zto.scan(code(n), 'sign');
        refuse(/tracks=/, () => !cut);
        answers(/tracks=/, (text) => {
            if (JSON.parse(text).evidence?.some((one: any) => one.ztoClosed === true) && !told++) { list = true; cut = dead; }
            return text;
        });
        await use(50);
        expect(told, 'ZTO បានឆ្លើយថា Sign').toBeGreaterThan(0);
        for (const n of signs) expect(find(n).map((one) => one.reason === 'returned'), code(n)).toEqual([false]);
        cut = false;
        await use(15);
        expect(closed()).toEqual(signs.map(code));
        expect(money()).toEqual(counted(6));
    }, LONG);

    it('លុយ ៖ ZTO យឺត (អានបាន 8 ក្នុង 30 កញ្ចប់) ហើយកញ្ចប់ 130 គ្រប់ 7 ថ្ងៃព្រមគ្នា ➜ App សួរបន្តរហូតអានគ្រប់កញ្ចប់ក្នុង 12 នាទី មុនពេលរង់ចាំផុត', async () => {
        await start(130);
        phones[0].kill();
        lab.now += 7 * DAY - 20 * MINUTE;
        const signs = [5, 66, 129, 130], read = new Set<string>();
        for (const n of signs) zto.scan(code(n), 'sign');
        lab.now += HOUR;
        answers(/tracks=/, (text) => {
            const body = JSON.parse(text), evidence = body.evidence.slice(0, 8);
            evidence.forEach((one: any) => read.add(one.barcode));
            return JSON.stringify({ ...body, evidence, unverified: body.evidence.slice(8).map((one: any) => one.barcode), unverifiedReasons: ['palm:budget'] });
        });
        refuse(/status=1/, () => false);
        await reopen();
        await use(12);
        expect(read.size).toBe(130);
        expect(closed()).toEqual(signs.map(code));
        expect(money()).toEqual(counted(126));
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

    it.each([['palm', ''], ['palm', 'គ្មានម៉ោង Sign'], ['cookie', '']] as const)('លុយ · %s %s ៖ ហាងស្តារកញ្ចប់ដែល ZTO Sign រួច មុនភ្ជាប់ ZTO · App បិទផុត 7 ថ្ងៃ ➜ បិទជា «យករួច» មិនមែន «ត្រឡប់» · កញ្ចប់ផ្សេងចេញតាម 7 ថ្ងៃដដែល', async (mode, timeless) => {
        const again = [2, 23, 44];
        const rowOf = (root: 'history' | 'trash', n: number) => Object.entries(lab.shop().raw(ROOTS[root]) as Record<string, any>).find(([, row]) => values(row.barcodes).some((one) => one.code === code(n)))![0];
        await start(45, () => true, async () => {
            for (const n of again) {
                await lab.finish(phones[0].start('remove', (app) => app.removeSingleBarcode(rowOf('history', n), code(n))));
                zto.scan(code(n), 'sign');
                lab.now += 5 * MINUTE;
                await lab.finish(phones[0].restore(rowOf('trash', n)));
                expect(find(n).map((one) => [one.at, !!one.isClosed, one.restoredAt > 0]), 'លក្ខខណ្ឌដើម ៖ ស្តាររួច នៅបើក').toEqual([['history', false, true]]);
            }
            policy(mode, 2);
            await zto.arm(phones[0], mode);
            phones[0].kill();
            expect(closed(), 'លក្ខខណ្ឌដើម ៖ App បិទមុនដឹង Sign').toEqual([]);
            if (timeless) answers(/tracks=/, (text) => text.replace(/"signedAt":"[^"]+"/g, '"signedAt":""'));
            lab.now += 7 * DAY + HOUR;
            phones[0] = await lab.open('A');
        }, mode);
        await use(6);
        for (const n of again) expect(find(n).map((one) => [!!one.isClosed, one.reason === 'returned']), code(n)).toEqual([[true, false]]);
        expect(parcelsIn('trash').filter((one) => one.reason === 'returned').length).toBe(42);
        expect(money()).toEqual(counted(42));
    }, LONG);

    it.each(['palm', 'cookie'] as const)('លុយ · %s ៖ Sign ចាស់នៅក្នុងបញ្ជី ZTO តែកញ្ចប់មកដល់សាខាម្តងទៀត និងបានស្តារ ➜ គ្រប់ 7 ថ្ងៃ ត្រឡប់ ដកលុយម្តង ⛔ មិនជាប់ មិនបិទ', async (mode) => {
        const rowOf = (root: 'history' | 'trash', n: number) => Object.entries(lab.shop().raw(ROOTS[root]) as Record<string, any>).find(([, row]) => values(row.barcodes).some((one) => one.code === code(n)))![0];
        await start(12, () => true, async () => {
            await lab.finish(phones[0].start('remove', (app) => app.removeSingleBarcode(rowOf('history', 5), code(5))));
            zto.scan(code(5), 'sign');
            lab.now += 5 * MINUTE;
            zto.scan(code(5), 'arrive');
            lab.now += 5 * MINUTE;
            await lab.finish(phones[0].restore(rowOf('trash', 5)));
            policy(mode, 2);
            await zto.arm(phones[0], mode);
            phones[0].kill();
            lab.now += 7 * DAY + HOUR;
            phones[0] = await lab.open('A');
        }, mode);
        await use(6);
        expect(parcelsIn('trash').map((one) => [one.code, one.reason, !!one.isClosed]).sort()).toEqual(Array.from({ length: 12 }, (_, i) => [code(i + 1), 'returned', false]));
        expect(money()).toEqual(counted(12));
    }, LONG);

    it('Cookie · Sign ចាស់ជាងការស្តារ តែ ZTO ឆ្លើយមិនច្បាស់លើកញ្ចប់នោះ ➜ លុយមិនត្រូវដក · សួរម្តងទៀតរៀងរាល់ 2 នាទី ⛔ មិនមែនរាល់ជុំ · ZTO ឆ្លើយវិញ ➜ បិទ', async () => {
        const rowOf = (root: 'history' | 'trash', n: number) => Object.entries(lab.shop().raw(ROOTS[root]) as Record<string, any>).find(([, row]) => values(row.barcodes).some((one) => one.code === code(n)))![0];
        let unclear = true, asked = 0;
        await start(3, () => true, async () => {
            await lab.finish(phones[0].start('remove', (app) => app.removeSingleBarcode(rowOf('history', 2), code(2))));
            zto.scan(code(2), 'sign');
            lab.now += 5 * MINUTE;
            await lab.finish(phones[0].restore(rowOf('trash', 2)));
            policy('cookie', 2);
            await zto.arm(phones[0], 'cookie');
            phones[0].kill();
            answers(/barcode=KH20000002.*status=1/, (text) => { asked++; return unclear ? JSON.stringify({ ...JSON.parse(text), ztoClosed: null }) : text; });
            lab.now += 7 * DAY + HOUR;
            phones[0] = await lab.open('A');
        }, 'cookie');
        await use(6);
        expect(find(2).map((one) => [one.at, !!one.isClosed])).toEqual([['history', false]]);
        expect(money()).toEqual(counted());
        expect(asked).toBeGreaterThanOrEqual(3);
        expect(asked).toBeLessThanOrEqual(8);
        unclear = false;
        await use(6);
        expect(find(2).map((one) => [!!one.isClosed, one.reason === 'returned'])).toEqual([[true, false]]);
        expect(money()).toEqual(counted(2));
    }, LONG);

    it('ចម្លើយ ZTO មកយឺត ៖ បុគ្គលិកបើកកញ្ចប់វិញពេល ZTO កំពុងឆ្លើយ ➜ ចម្លើយចាស់មិនចាក់សោវា · Sign បិទវាក្នុង 12 នាទី', async () => {
        await start(20);
        const row = () => Object.entries(lab.shop().raw(ROOTS.history) as Record<string, any>).find(([, one]) => values(one.barcodes)[0].code === code(6))![0];
        const set = (close: boolean) => lab.finish(phones[0].start('set', (app) => app.applyBarcodeCloseChange(row(), code(6), close, { showModal: false })));
        await set(true);
        await use(3);
        zto.scan(code(6), 'sign');
        let held = 0, free = () => {};
        const gate = new Promise<void>((done) => { free = done; });
        answers(/tracks=/, async (text) => { if (text.includes(code(6)) && !held++) await gate; return text; });
        for (let minute = 0; minute < 12 && !held; minute++) await use(1);
        expect(held, 'លក្ខខណ្ឌដើម ៖ ចម្លើយកំពុងជាប់').toBe(1);
        await set(false);
        free();
        await use(12);
        expect(closed()).toEqual([code(6)]);
        expect(money()).toEqual(counted());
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

    it.each([['palm', 'ព្រឹកឡើង', 12 * HOUR], ['cookie', 'ព្រឹកឡើង', 12 * HOUR], ['palm', 'ក្រោយឈប់សម្រាក 9 ថ្ងៃ', 9 * DAY], ['cookie', 'ក្រោយឈប់សម្រាក 9 ថ្ងៃ', 9 * DAY]] as const)('លុយ · %s ៖ Sign ពេលល្ងាចក្រោយបិទ App · %s ទូរស័ព្ទ B គ្មាន ZTO បើកមុន A 5 នាទី ➜ B មិនដកលុយ · A បិទ Sign ទាំង 3 · កញ្ចប់ផ្សេងចេញធម្មតា', async (mode, _when, away) => {
        await start(20, () => true, undefined, mode);
        phones[0].kill();
        lab.now += 7 * DAY - 3 * HOUR;
        phones[0] = await lab.open('A');
        await zto.arm(phones[0], mode);
        await use(3);
        phones[0].kill();
        const signs = [2, 9, 20];
        for (const n of signs) zto.scan(code(n), 'sign');
        lab.now += away;
        phones[1] = await lab.open('B');
        await lab.run(5 * MINUTE);
        expect(parcelsIn('trash'), 'B រង់ចាំទូរស័ព្ទ ZTO').toEqual([]);
        phones[0] = await lab.open('A');
        await zto.arm(phones[0], mode);
        await use(8);
        expect(closed()).toEqual(signs.map(code));
        expect(parcelsIn('trash').filter((one) => one.reason === 'returned').length).toBe(17);
        expect(money()).toEqual(counted(17));
    }, LONG);

    it.each(['palm', 'cookie'] as const)('លុយ · %s ៖ ហាងបិទ App 40 ថ្ងៃ (លើសថ្ងៃដែលបញ្ជី ZTO មើលបាន) ➜ កញ្ចប់ Sign មុនបិទ នៅតែបិទ «យករួច» · កញ្ចប់ផ្សេងចេញធម្មតា', async (mode) => {
        await start(14, () => true, undefined, mode);
        phones[0].kill();
        const signs = [2, 9, 14];
        for (const n of signs) zto.scan(code(n), 'sign');
        lab.now += 40 * DAY;
        phones[0] = await lab.open('A');
        await zto.arm(phones[0], mode);
        await use(12);
        expect(closed()).toEqual(signs.map(code));
        expect(parcelsIn('trash').filter((one) => one.reason === 'returned').length).toBe(11);
        expect(money()).toEqual(counted(11));
    }, LONG);

    it('Cookie · កញ្ចប់ក្នុងស្រុកបើក 40 ថ្ងៃ (គ្មានថ្ងៃផុត) ហើយ ZTO មិនឆ្លើយលើវា និងលើកញ្ចប់ទី 6 ➜ កញ្ចប់ហួស 7 ថ្ងៃដែលបញ្ជី ZTO មើលឃើញ ចេញទាំងអស់ភ្លាម', async () => {
        await start(1, () => true, undefined, 'cookie');
        answers(/barcode=KH20000001/, (text) => JSON.stringify({ ...JSON.parse(text), from: 'ភ្នំពេញ' }));
        lab.now += 5 * DAY;
        await use(4);
        lab.now += 27 * DAY;
        await use(4);
        expect(parcelsIn('history').map((one) => one.code), 'ក្នុងស្រុកគ្មានថ្ងៃផុត').toEqual([code(1)]);
        for (let n = 2; n <= 6; n++) {
            zto.arrive(code(n), '09600' + (10000 + n), 10, 1, now() - HOUR, 'Shopee SHPE');
            await lab.finish(phones[0].start('scan', (app) => scanIn(app, code(n), '09600' + (10000 + n), '10', '1')));
        }
        await use(4);
        phones[0].kill();
        lab.now += 8 * DAY;
        refuse(/barcode=KH2000000[16].*status=1/, () => false);
        phones[0] = await lab.open('A');
        await zto.arm(phones[0], 'cookie');
        await use(6);
        expect(parcelsIn('trash').map((one) => one.code).sort()).toEqual([2, 3, 4, 5, 6].map(code));
        expect(parcelsIn('history').map((one) => one.code)).toEqual([code(1)]);
    }, LONG);

    it.each([['palm', 25, 2], ['cookie', 25, 2], ['palm', 3, 1], ['cookie', 3, 1]] as const)('លុយ · %s ៖ ដក ➜ ZTO Sign ➜ ស្តារវិញ %i ថ្ងៃក្រោយ មុនភ្ជាប់ ZTO (បញ្ជី %i កញ្ចប់) ➜ App បិទ 9 ថ្ងៃ ➜ Sign នៅក្រៅថ្ងៃដែលបញ្ជីអាន ហើយ ZTO ដាច់មួយនាទីដំបូង ➜ បិទ «យករួច» មិនដកលុយ', async (mode, days, parcels) => {
        const rowOf = (root: 'history' | 'trash', n: number) => Object.entries(lab.shop().raw(ROOTS[root]) as Record<string, any>).find(([, row]) => values(row.barcodes).some((one) => one.code === code(n)))![0];
        const from = (n: number) => n > 1 ? 'ភ្នំពេញ' : 'Shopee SHPE';
        await start(parcels, () => true, async () => {
            for (let n = 1; n <= parcels; n++) lab.shop().seed(`${ROOTS.history}/${rowOf('history', n)}/origins`, { [code(n)]: from(n) });
            await lab.finish(phones[0].start('remove', (app) => app.removeSingleBarcode(rowOf('history', 1), code(1))));
            zto.scan(code(1), 'sign');
            lab.now += days * DAY;
            await lab.finish(phones[0].restore(rowOf('trash', 1)));
            expect(find(1).map((one) => [one.at, !!one.isClosed, one.restoredAt > 0]), 'លក្ខខណ្ឌដើម ៖ ស្តាររួច នៅបើក').toEqual([['history', false, true]]);
            policy(mode, 2);
            await zto.arm(phones[0], mode);
            phones[0].kill();
            expect(closed(), 'លក្ខខណ្ឌដើម ៖ App បិទមុនដឹង Sign').toEqual([]);
            lab.now += 9 * DAY;
            const back = now() + MINUTE;
            refuse(/barcode=.*status=1|tracks=/, () => now() > back);
            phones[0] = await lab.open('A');
        }, mode, from);
        await use(8);
        expect(find(1).map((one) => [!!one.isClosed, one.reason === 'returned'])).toEqual([[true, false]]);
        expect(parcelsIn('history').length, 'ក្នុងស្រុកគ្មានថ្ងៃផុត').toBe(parcels);
    }, LONG);

    it('Cookie · កញ្ចប់ស្តារដែល ZTO មិនស្គាល់លេខ (គ្មានក្នុងបញ្ជី Sign) ➜ ហួស 7 ថ្ងៃចេញធម្មតា ហើយមិនទប់កញ្ចប់ផ្សេងរបស់ហាង', async () => {
        const rowOf = (root: 'history' | 'trash', n: number) => Object.entries(lab.shop().raw(ROOTS[root]) as Record<string, any>).find(([, row]) => values(row.barcodes).some((one) => one.code === code(n)))![0];
        await start(6, (n) => n > 1, async () => {
            await lab.finish(phones[0].start('remove', (app) => app.removeSingleBarcode(rowOf('history', 1), code(1))));
            lab.now += 3 * DAY;
            await lab.finish(phones[0].restore(rowOf('trash', 1)));
            for (let n = 1; n <= 6; n++) lab.shop().seed(`${ROOTS.history}/${rowOf('history', n)}/createdAt`, now());
            policy('cookie', 2);
            await zto.arm(phones[0], 'cookie');
            phones[0].kill();
            lab.now += 9 * DAY;
            phones[0] = await lab.open('A');
        }, 'cookie');
        await use(4);
        expect(parcelsIn('trash').filter((one) => one.reason === 'returned').map((one) => one.code).sort()).toEqual([1, 2, 3, 4, 5, 6].map(code));
        expect(money()).toEqual(counted(6));
    }, LONG);

    it('លុយ · Cookie ៖ ហាងបិទ App 40 ថ្ងៃ មានលេខ 24 ដែល ZTO មិនស្គាល់នៅខាងមុខ ➜ App សួរលេខនីមួយៗម្តង ហើយដល់វេនកញ្ចប់ Sign រួចក្នុងប៉ុន្មាននាទី', async () => {
        await start(26, (n) => n > 24, undefined, 'cookie');
        phones[0].kill();
        zto.scan(code(26), 'sign');
        lab.now += 40 * DAY;
        phones[0] = await lab.open('A');
        await zto.arm(phones[0], 'cookie');
        const before = asked(/status=1/);
        await use(6);
        expect(closed()).toEqual([code(26)]);
        expect(parcelsIn('trash').filter((one) => one.reason === 'returned').length).toBe(25);
        expect(asked(/status=1/) - before).toBeLessThanOrEqual(30);
    }, LONG);

    it.each(['palm', 'cookie'] as const)('លុយ · %s ៖ ដក ➜ ZTO Sign ➜ ស្តារវិញ 3 ថ្ងៃក្រោយ ➜ App បើក 5 នាទីមុនគ្រប់ 7 ថ្ងៃ (បញ្ជីវែងអានរួចមុនកញ្ចប់ហួសពេល) ហើយ ZTO ដាច់ 15 នាទី ➜ បិទ «យករួច» មិនដកលុយ', async (mode) => {
        const rowOf = (root: 'history' | 'trash', n: number) => Object.entries(lab.shop().raw(ROOTS[root]) as Record<string, any>).find(([, row]) => values(row.barcodes).some((one) => one.code === code(n)))![0];
        await start(1, () => true, async () => {
            await lab.finish(phones[0].start('remove', (app) => app.removeSingleBarcode(rowOf('history', 1), code(1))));
            zto.scan(code(1), 'sign');
            lab.now += 3 * DAY;
            await lab.finish(phones[0].restore(rowOf('trash', 1)));
            policy(mode, 2);
            await zto.arm(phones[0], mode);
            phones[0].kill();
            expect(closed(), 'លក្ខខណ្ឌដើម ៖ App បិទមុនដឹង Sign').toEqual([]);
            lab.now += find(1)[0].restoredAt + 7 * DAY - 5 * MINUTE - now();
            const back = now() + 15 * MINUTE;
            refuse(/barcode=.*status=1|tracks=/, () => now() > back);
            phones[0] = await lab.open('A');
        }, mode);
        await use(24);
        expect(find(1).map((one) => [!!one.isClosed, one.reason === 'returned'])).toEqual([[true, false]]);
    }, LONG);

    it('ទូរស័ព្ទ ZTO មិនបើកវិញ ➜ B រង់ចាំតែ 30 នាទី រួចច្បាប់ 7 ថ្ងៃដើរធម្មតា', async () => {
        await start(6);
        phones[0].kill();
        lab.now += 7 * DAY - 3 * HOUR;
        await reopen();
        await use(3);
        phones[0].kill();
        lab.now += 12 * HOUR;
        phones[1] = await lab.open('B');
        await lab.run(25 * MINUTE);
        expect(parcelsIn('trash')).toEqual([]);
        await lab.run(10 * MINUTE);
        expect(parcelsIn('trash').filter((one) => one.reason === 'returned').length).toBe(6);
        expect(money()).toEqual(counted(6));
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
