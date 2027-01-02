/**
 * ↩️ ព្រឹកពិតរបស់ហាង ZTO Palm ៖ កញ្ចប់បើក ~70 · បុគ្គលិកស្កេនត្រឡប់ក្នុង ZTO Palm · រួចបើក ZoeW ប្រើតែ 2–3 នាទី។
 *   App ពិត + Function ពិត (`helpers/zto-world.ts`) ➜ កញ្ចប់ត្រឡប់ទាំងអស់ត្រូវចូលធុងសំរាមមានត្រា ហើយលុយដកម្តង ក្នុងការបើកលើកនោះ
 *   ⛔ មិនមែនរង់ចាំវេនសួរម្តងមួយកញ្ចប់ (10 កញ្ចប់/20 វិនាទី · ម៉ោងម្តង) ដែលធ្វើឲ្យកញ្ចប់នៅបើកជាច្រើនម៉ោង។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, ENTRY, LAB_DAY, LAB_NOW, ROOTS, ShopLab, bundleApp } from './helpers/shop-lab';
import { scanIn } from './helpers/shop-scenes';
import { ZTO_ENTRY, ZTO_SITE, ZtoWorld } from './helpers/zto-world';

const script = bundleApp(undefined, ENTRY + ZTO_ENTRY), SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, LONG = 240_000;
const OPEN = 70;
const values = (record: unknown) => Object.values(record || {}).filter(Boolean) as any[];

describe.each(['firebase', 'supabase'] as Backend[])('%s · palm', (backend) => {
    let lab: ShopLab, zto: ZtoWorld, phones: Device[];
    afterEach(() => lab?.close());
    const code = (n: number) => 'KH' + String(20000000 + n);
    const now = () => LAB_NOW + lab.now;
    const money = () => { const book = lab.shop().raw(`${ROOTS.daily}/${LAB_DAY}`); return [book.codDollar, book.dodDollar, book.totalCount]; };
    const parcelsIn = (root: 'history' | 'trash') => values(lab.shop().raw(ROOTS[root])).flatMap((row) => values(row.barcodes).map((one) => ({ ...one, reason: row.trashReason })));
    const trashed = () => parcelsIn('trash').map((one) => one.code).sort();
    const asked = (kind: RegExp) => lab.trace.filter((line) => line.includes('web zto-order-detail') && kind.test(line)).length;
    const use = async (minutes: number) => { for (let turn = 0; turn < minutes * 2; turn++) { phones[0].app.noteZtoUserActivity(); await lab.run(30 * SECOND); } };
    const left = (gone: number[]) => { expect(trashed()).toEqual(gone.map(code).sort()); expect(money()).toEqual([(OPEN - gone.length) * 10, OPEN - gone.length, OPEN - gone.length]); };
    async function open(parcels: number, mode: 'palm' | 'cookie' = 'palm') {
        lab = new ShopLab(backend, script, 7);
        zto = new ZtoWorld(lab);
        lab.shop().seed('zoew_restore_policy/shop', { v: 1, mode, scope: backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a', branch: ZTO_SITE, epoch: 1 });
        phones = [await lab.open('A')];
        for (let n = 1; n <= parcels; n++) {
            zto.arrive(code(n), '09600' + (10000 + n), 10, 1, now() - HOUR);
            await lab.finish(phones[0].start('scan', (app) => scanIn(app, code(n), '09600' + (10000 + n), '10', '1')));
        }
        await zto.arm(phones[0], mode);
        zto.backToList(phones[0]);
        await lab.run(6 * MINUTE);
    }

    const reopen = async () => { phones[0] = await lab.open('A'); await zto.arm(phones[0], 'palm'); };
    const refuse = (kind: RegExp, times: number) => {
        const web = lab.web!, seen = { refused: 0 };
        lab.web = (device, url, init) => kind.test(url.search) && seen.refused < times ? (seen.refused++, Promise.resolve(new Response('{}', { status: 503 }))) : web(device, url, init);
        return seen;
    };

    it('ស្កេនត្រឡប់ពេល App បិទ ➜ បើក App 2 នាទី ➜ ទាំង 13 ចូលធុងមានត្រា ដកលុយម្តង', async () => {
        await open(OPEN);
        left([]);
        phones[0].kill();
        lab.now += 40 * MINUTE;
        const back = Array.from({ length: 13 }, (_, i) => 3 + i * 5);
        for (const n of back) { zto.scan(code(n), 'return'); lab.now += 20 * SECOND; }
        lab.now += 10 * MINUTE;
        await reopen();
        await lab.run(2 * MINUTE);
        left(back);
        expect(parcelsIn('trash').every((one) => one.reason === 'returned')).toBe(true);
        await lab.run(MINUTE);
        expect(parcelsIn('trash').every((one) => one.ztoReturnedAt > 0), 'ត្រា «ZTO ស្កេនត្រឡប់រួច»').toBe(true);
    }, LONG);

    it('App កំពុងប្រើ ហើយទើបសួរ ZTO រួច ➜ ស្កេនត្រឡប់ · ផ្ញើចេញ · ខុសទីតាំង ចូលធុងក្នុង 12 នាទី តាមត្រាត្រូវប្រភេទ · ត្រឡប់ហើយមកដល់វិញ ➜ នៅហាង', async () => {
        await open(OPEN);
        await use(2);
        zto.scan(code(5), 'return'); zto.scan(code(66), 'send'); zto.scan(code(33), 'misplaced'); zto.scan(code(7), 'return'); zto.scan(code(8), 'sign');
        lab.now += SECOND;
        zto.scan(code(33), 'send'); zto.scan(code(7), 'arrive');
        await use(12);
        left([5, 33, 66]);
        await use(1);
        const stamp = (n: number) => parcelsIn('trash').find((one) => one.code === code(n));
        expect(stamp(5)).toMatchObject({ ztoReturnedAt: expect.any(Number) });
        expect(stamp(66)).toMatchObject({ ztoSentOutAt: expect.any(Number) });
        expect(stamp(33)).toMatchObject({ ztoMisplacedAt: expect.any(Number) });
        expect(parcelsIn('history').filter((one) => one.isClosed).map((one) => one.code), 'Sign ➜ បិទ មិនមែនត្រឡប់').toEqual([code(8)]);
    }, LONG);

    it('ZTO Cookie ៖ App កំពុងប្រើ ហើយទើបអានបញ្ជីត្រឡប់រួច ➜ ត្រឡប់ · ផ្ញើចេញ ចូលធុងក្នុង 12 នាទី · សំណើតិចជាង 3 ជុំ', async () => {
        await open(OPEN, 'cookie');
        await use(2);
        zto.scan(code(5), 'return'); zto.scan(code(66), 'send'); zto.scan(code(8), 'sign');
        const before = asked(/returned=1/);
        await use(12);
        left([5, 66]);
        await use(1);
        const stamp = (n: number) => parcelsIn('trash').find((one) => one.code === code(n));
        expect(stamp(5)).toMatchObject({ reason: 'returned', ztoReturnedAt: expect.any(Number) });
        expect(stamp(66)).toMatchObject({ reason: 'returned', ztoSentOutAt: expect.any(Number) });
        expect(asked(/returned=1/) - before).toBeLessThanOrEqual(2);
    }, LONG);

    it('ផ្ទាំងនៅបើកជាប់ (បុគ្គលិកកំពុង Sign) ➜ ការត្រឡប់នៅតែចូលធុង', async () => {
        await open(OPEN);
        await use(1);
        phones[0].app.uiState.isModalOpen = true;
        zto.scan(code(40), 'return');
        await use(12);
        left([40]);
    }, LONG);

    it('ម៉ោងប្រើ 1 ➜ សំណើតិច ៖ 30 កញ្ចប់ក្នុងសំណើមួយ ⛔ មិនមែនសំណើមួយក្នុងមួយកញ្ចប់', async () => {
        await open(OPEN);
        const before = [asked(/status=1/), asked(/tracks=/)];
        await use(60);
        expect(asked(/status=1/) - before[0], 'សំណើម្តងមួយកញ្ចប់').toBeLessThan(10);
        expect(asked(/tracks=/) - before[1], 'សំណើជាបាច់ ៖ 3 × ≤ 7 ជុំ').toBeLessThanOrEqual(21);
        left([]);
    }, LONG);

    it('អេក្រង់បិទ (App នៅខាងក្រោយ) 1 ម៉ោង ➜ គ្មានសំណើជាបាច់ · បើកអេក្រង់វិញ ➜ ត្រឡប់ចូលធុងក្នុង 4 នាទី', async () => {
        await open(OPEN);
        Object.defineProperty((phones[0] as any).window.document, 'hidden', { configurable: true, get: () => hidden });
        let hidden = true;
        zto.scan(code(50), 'return');
        const calls = asked(/tracks=/);
        for (let turn = 0; turn < 60; turn++) { phones[0].app.scheduleZtoStatusSweep(1500); await lab.run(MINUTE); }
        expect(asked(/tracks=/) - calls).toBe(0);
        hidden = false;
        phones[0].app.scheduleZtoStatusSweep(1500);
        await use(4);
        left([50]);
    }, LONG);

    it('ការអានជាបាច់បរាជ័យ ➜ សាកម្តងទៀតក្នុងប៉ុន្មាននាទី · បរាជ័យរហូត ➜ ផ្លូវសួរម្តងមួយកញ្ចប់នៅធ្វើការ', async () => {
        await open(OPEN);
        phones[0].kill();
        lab.now += 2 * HOUR;
        zto.scan(code(50), 'return');
        const seen = refuse(/tracks=/, 2);
        await reopen();
        await use(4);
        expect(seen.refused).toBe(2);
        left([50]);
        refuse(/tracks=/, Infinity);
        zto.scan(code(51), 'return');
        lab.now += HOUR + MINUTE;
        const calls = asked(/tracks=/);
        await use(20);
        left([50, 51]);
        expect(asked(/tracks=/) - calls).toBe(0);
    }, LONG);

    it('App កំពុងប្រើ ហើយទើបសួររួច (ផ្លូវម្តងមួយកញ្ចប់មិនទាន់ដល់វេន) ៖ ជុំដែលបរាជ័យសាកម្តងទៀតក្នុង 4 នាទី ⛔ មិនរង់ចាំជុំ 10 នាទីបន្ទាប់', async () => {
        await open(OPEN);
        await use(2);
        zto.scan(code(50), 'return');
        const seen = refuse(/tracks=/, 2);
        for (let minute = 0; minute < 12 && !seen.refused; minute++) await use(1);
        expect(seen.refused).toBe(2);
        left([]);
        await use(4);
        left([50]);
    }, LONG);

    /** Function អានមិនទាន់គ្រប់បាច់ ៖ លេខដែល `cut` ជ្រើស ចេញជា `unverified` ជំនួសភស្តុតាង។ */
    const unread = (reason: string, cut: (codes: string[]) => string[]) => {
        const web = lab.web!, lost = new Set<string>();
        lab.web = (device, url, init) => {
            const asking = web(device, url, init), codes = url.searchParams.get('tracks')?.split(',');
            return asking && codes ? asking.then(async (reply) => {
                const body = await reply.json(), gone = cut(codes);
                gone.forEach((one) => lost.add(one));
                return new Response(JSON.stringify({ ...body, evidence: body.evidence.filter((one: any) => !gone.includes(one.barcode)), unverified: gone, unverifiedReasons: gone.length ? [reason] : [] }), { status: reply.status, headers: { 'Content-Type': 'application/json' } });
            }) : asking;
        };
        return lost;
    };

    it('ZTO យឺត ៖ Function អានទាន់តែ 20 ក្នុង 30 កញ្ចប់ ➜ កញ្ចប់ដែលសល់អានក្នុងនាទីបន្ទាប់ ⛔ មិនត្រូវកាត់ដដែលរាល់ជុំ', async () => {
        await open(OPEN);
        await use(2);
        const lost = unread('palm:budget', (codes) => codes.slice(20));
        for (let minute = 0; minute < 12 && !lost.size; minute++) await use(1);
        const n = Number([...lost].at(-1)!.slice(2)) - 20000000, calls = asked(/tracks=/);
        zto.scan(code(n), 'return');
        await use(14);
        left([n]);
        expect(asked(/tracks=/) - calls).toBeLessThanOrEqual(12);
    }, LONG);

    it.each([['កញ្ចប់មួយដែល ZTO ឆ្លើយមិនអាចអានបានរហូត', false], ['សំណើមួយក្នុងបីដែលដាច់រហូត', true]] as const)('%s ➜ កញ្ចប់ផ្សេងនៅតែត្រឡប់ទាន់ពេល ⛔ មិនអានទាំងហាងឡើងវិញរៀងរាល់នាទី', async (_name, broken) => {
        await open(OPEN);
        const calls = { all: 0 }, web = lab.web!;
        if (!broken) unread('palm:track-time', (codes) => codes.filter((one) => one === code(50)));
        const next = lab.web!;
        lab.web = (device, url, init) => {
            const codes = url.searchParams.get('tracks');
            if (codes) calls.all++;
            return codes && broken && codes.includes(code(50)) ? Promise.resolve(new Response('{}', { status: 503 })) : (codes ? next : web)(device, url, init);
        };
        await use(30);
        expect(calls.all, '30 នាទី ៖ 4 ជុំ × 3 សំណើ + ការសាកដែលថយញឹក').toBeLessThanOrEqual(24);
        zto.scan(code(5), 'return');
        await use(12);
        left([5]);
    }, LONG);

    it('កញ្ចប់បើក 200 · មួយអានមិនបានរហូត ➜ គ្រប់កញ្ចប់ផ្សេងនៅតែត្រូវពិនិត្យរាល់ 10 នាទី ⛔ មិនរង់ចាំពេលសម្រាករបស់កញ្ចប់នោះ', async () => {
        await open(200);
        unread('palm:track-time', (codes) => codes.filter((one) => one === code(150)));
        await use(25);
        const back = [5, 35, 65, 95, 125, 155, 185];
        for (const n of back) zto.scan(code(n), 'return');
        await use(13);
        expect(trashed()).toEqual(back.map(code));
    }, LONG);

    it('ហាងមានអីវ៉ាន់ក្នុងស្រុកលេខខ្លី (មិនមែនទម្រង់ ZTO) ➜ ចុច 🔄 រាល់លើក អានកញ្ចប់ទាំងអស់ភ្លាម ⛔ មិនរង់ចាំជុំ 10 នាទី', async () => {
        await open(OPEN);
        await lab.finish(phones[0].start('scan', (app) => scanIn(app, 'AB123', '0960012345', '10', '1')));
        zto.backToList(phones[0]);
        for (let minute = 0, calls = asked(/tracks=/); minute < 31 && asked(/tracks=/) === calls; minute++) await use(1);
        await use(1);
        for (const n of [33, 12]) {
            zto.scan(code(n), 'return');
            await lab.finish(phones[0].start('recheck', (app) => app.recheckZtoPickupStatus()));
            await use(1);
            expect(trashed(), 'ចុច 🔄').toContain(code(n));
        }
        expect(trashed()).toEqual([12, 33].map(code));
    }, LONG);

    it('បញ្ជី Sign របស់ ZTO ដាច់រហូត ➜ ត្រឡប់ចូលធុង និង Sign បិទជា «យករួច» ក្នុង 12 នាទីដដែល ⛔ មិនមែនរង់ចាំវេនម្តងមួយកញ្ចប់ (~1 ម៉ោង)', async () => {
        await open(OPEN);
        await use(2);
        refuse(/signed=1/, Infinity);
        for (const n of [5, 40, 66]) zto.scan(code(n), 'return');
        for (const n of [8, 33]) zto.scan(code(n), 'sign');
        const calls = asked(/tracks=/);
        await use(12);
        left([5, 40, 66]);
        expect(parcelsIn('history').filter((one) => one.isClosed).map((one) => one.code).sort(), 'Sign ➜ បិទ មិនដកលុយ').toEqual([8, 33].map(code));
        expect(asked(/tracks=/) - calls, '3 សំណើ × ≤ 2 ជុំ').toBeLessThanOrEqual(6);
        await use(48);
        expect(asked(/tracks=/) - calls, '3 សំណើ × ≤ 7 ជុំក្នុង 1 ម៉ោង').toBeLessThanOrEqual(21);
        left([5, 40, 66]);
    }, LONG);

    it('ZTO ដាច់ទាំងស្រុង 30 នាទី (បញ្ជី និងបាច់) ➜ សំណើបាច់ ≤ 12 · ZTO មកវិញ ➜ ត្រឡប់ចូលធុងក្នុង 12 នាទី', async () => {
        await open(OPEN);
        await use(2);
        zto.scan(code(5), 'return');
        const web = lab.web!, seen = { tracks: 0 };
        let down = true;
        lab.web = (device, url, init) => {
            if (!down || !/signed=1|tracks=|status=1/.test(url.search)) return web(device, url, init);
            if (/tracks=/.test(url.search)) seen.tracks++;
            return Promise.resolve(new Response('{}', { status: 503 }));
        };
        await use(30);
        left([]);
        expect(seen.tracks).toBeLessThanOrEqual(12);
        down = false;
        await use(12);
        left([5]);
    }, LONG);

    it('កញ្ចប់បើក 200 ➜ ទាំងអស់ត្រូវបានពិនិត្យក្នុងប៉ុន្មាននាទីដំបូង (≤ 4 សំណើក្នុងមួយជុំ)', async () => {
        await open(200);
        phones[0].kill();
        lab.now += 20 * MINUTE;
        for (const n of [1, 90, 199]) zto.scan(code(n), 'return');
        await reopen();
        const calls = asked(/tracks=/);
        await use(3);
        expect(trashed()).toEqual([1, 90, 199].map(code).sort());
        expect(asked(/tracks=/) - calls).toBe(7);
        expect(money()).toEqual([1970, 197, 197]);
    }, LONG);
});
