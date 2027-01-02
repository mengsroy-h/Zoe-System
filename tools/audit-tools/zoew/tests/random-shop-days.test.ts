/** ឧបករណ៍វាស់ថ្ងៃចៃដន្យចាប់កំហុសបាន (`helpers/random-days.ts`)។ ថ្ងៃខ្លួនវា ៖ `random-shop-days-firebase.test.ts` · `random-shop-days-supabase.test.ts`។ */
import { describe, expect, it } from 'vitest';
import { daysOfCode, mixOf, script } from './helpers/random-day-plans';
import { finishRestores, pressAgain, randomDay, randomDayScript } from './helpers/random-days';
import { ROOTS, ShopLab } from './helpers/shop-lab';
import { TASKS, fromScene, prepareScene, scanIn } from './helpers/shop-scenes';

describe('ឧបករណ៍វាស់ចាប់កំហុសបាន', () => {
    it.each(['firebase', 'supabase'] as const)('%s ៖ ការកែលុយដោយស្ងាត់លើ Server ➜ ក្រហម', async (backend) => {
        const clean = await randomDay(3, { backend, steps: 4 }, script);
        const broken = await randomDay(3, { backend, steps: 4 }, script, (shop, daily) => { for (const [day, book] of Object.entries(shop.raw(daily) || {}) as [string, { codDollar: number }][]) shop.seed(`${daily}/${day}`, { ...book, codDollar: book.codDollar + 1 }); });
        expect(clean.wrong).toEqual([]);
        expect(broken.wrong.some((text) => text.startsWith('លុយថ្ងៃ')) && broken.wrong.some((text) => text.includes('ខែ'))).toBe(true);
    }, 120_000);
    it.each(['firebase', 'supabase'] as const)('%s ៖ App ដែលភ្លេចលេខក្នុងជួរ «📥» ពេលបញ្ចូល ➜ ក្រហម', async (backend) => {
const seam = 'e.state === "saving" || !isBarcodeAlreadyUsed(e.code)';
        const forgets = randomDayScript((code) => { const parts = code.split(seam); if (parts.length !== 2) throw new Error('Queue seam moved'); return parts.join('false'); });
        const plan = { backend, steps: 14, more: true }, wrong = [];
        for (const seed of [1, 2, 3]) wrong.push(...(await randomDay(seed, plan, forgets)).wrong);
        expect(wrong.some((text) => text.includes('បាត់ពីជួរ «📥»'))).toBe(true);
    }, 120_000);
    it.each(['firebase', 'supabase'] as const)('%s ៖ បុគ្គលិក Sign ក្នុង App ពិត · ZTO ទទួលស្កេន Sign ដដែលពីរដង ➜ ក្រហម', async (backend) => {
        const days = [];
        for (const seed of [1, 2, 3, 4]) days.push(await randomDay(seed, { backend, mode: 'palm', sign: true }, script, (_shop, _daily, zto) => { const last = zto!.sentScans.findLast((one) => one.kind === 'sign'); if (last) zto!.sentScans.push({ ...last }); }));
        expect(days.reduce((sum, day) => sum + day.signs, 0), 'App ផ្ញើ Sign ពិត').toBeGreaterThan(4);
        for (const day of days) expect(day.wrong, 'ក្រហមតែព្រោះ Sign ពីរដង').toEqual(day.wrong.filter((text) => text.includes('ត្រូវ Sign ច្រើនដងក្នុង ZTO')));
        expect(days.filter((day) => day.signs).every((day) => day.wrong.length === 1)).toBe(true);
    }, 120_000);
    it('ZTO ដើរមិនស្អាត (ផ្លូវដឹកដាច់ ទទេ ឬមិនស៊ីគ្នា) កើតពិតក្នុងថ្ងៃ «បញ្ជីទទេ» ➜ លុយនៅត្រូវ', async () => {
        let blurred = 0;
        for (const seed of [1, 2, 3, 4]) expect((await randomDay(seed, { backend: 'firebase', mode: 'palm', blank: true }, script, (_shop, _daily, zto) => { blurred += zto!.blurred; })).wrong).toEqual([]);
        expect(blurred).toBeGreaterThan(20);
    }, 120_000);
    // ទូរស័ព្ទបិទ App ភ្លាមក្រោយយកជួរក្នុងធុងសំរាម មុនសរសេរប្រវត្តិ ➜ សញ្ញានៅតែក្នុងធុងសំរាម ➜ «បុគ្គលិក» ត្រូវចុច «⏳🔄» លើវាដែរ
    it.each(['firebase', 'supabase'] as const)('%s ៖ ការស្តារដែលទុកចោលមុនដល់ប្រវត្តិ ➜ បុគ្គលិកបញ្ចប់វា មុនវាស់', async (backend) => {
        const scene = await prepareScene(backend, TASKS.restore, 'លុបកញ្ចប់ដែលយករួច', script), rows = (lab: ShopLab, root: string) => Object.values(lab.shop().raw(root) || {}) as { restoreClaim?: unknown }[];
        let lab: ShopLab | null = null;
        for (let call = 1; call <= scene.calls && !lab; call++) {
            const tried = fromScene(scene, script, 1), phone = await tried.open('A');
            tried.faults = [{ device: 'A', call, how: 'close-after' }];
            await tried.finish(scene.start(phone));
            await tried.run(5000);
            if (phone.dead && rows(tried, ROOTS.trash).some((row) => row.restoreClaim) && !rows(tried, ROOTS.history).length) lab = tried;
            else tried.close();
        }
        if (!lab) throw new Error('រកមិនឃើញចន្លោះរវាងធុងសំរាម និងប្រវត្តិ');
        const books = lab.books();
        await finishRestores(lab, [await lab.open('B'), await lab.open('C')]);
        const after = lab.books();
        lab.close();
        expect(books).toMatchObject({ history: [], trash: ['C1', 'C2'], half: 1 });
        expect(after).toMatchObject({ history: ['C1', 'C2'], trash: [], half: 0, picked: 2, daily: books.daily, monthly: books.monthly });
    }, 120_000);
    it('ចុច 3 ដង ហើយទូរស័ព្ទប្តូរហាងនៅចន្លោះ ➜ បុគ្គលិកក្លែងឈប់ចុច (មិនស្កេនចូលហាងថ្មី)', async () => {
        const lab = new ShopLab('supabase', script, 1), phone = await lab.open('A');
        const presses = async (move: boolean) => {
            let count = 0;
            const job = phone.start('tap', () => pressAgain(phone, () => ++count, 3, 4000));
            await lab.run(1000);
            if (move) await phone.moveTo('project', 'b');
            await lab.finish(job);
            await lab.run(10_000);
            return count;
        };
        const counts = [await presses(false), await presses(true)];
        lab.close();
        expect(counts).toEqual([3, 1]);
    }, 60_000);
    // A1114 ៖ ក្នុង browser ពិត tab ទី ២ ឮ `storage` ហើយប្តូរហាងតាម · lab ដែលមិនប្រាប់វា ➜ App បោះទិន្នន័យចោលពេល Config មិនមែនរបស់ខ្លួន ហើយអេក្រង់ចាស់ជាប់ (ព្រមានខុស)
    it.each(['firebase', 'supabase'] as const)('%s ៖ ផ្ទាំងទី ២ លើទូរស័ព្ទដដែលប្តូរហាងតាម ហើយពេលត្រឡប់វិញ ឃើញអ្វីដែលទូរស័ព្ទផ្សេងធ្វើនៅចន្លោះ', async (backend) => {
        const lab = new ShopLab(backend, script, 1), phone = await lab.open('A'), tab = await lab.open('A+'), other = await lab.open('B');
        const shown = () => tab.app.dataState.scanHistory.flatMap((row: { barcodes: { code: string }[] }) => row.barcodes.map((one) => one.code)).sort();
        const scan = (device: typeof phone, code: string) => lab.finish(device.start('scan ' + code, (app) => scanIn(app, code, '0960001010', '5', '1')));
        await scan(other, 'KH90000001');
        await lab.run(5000);
        const before = shown();
        await phone.moveTo('project', 'b');
        await lab.run(20_000);
        const away = shown();
        await scan(other, 'KH90000002');
        await lab.run(5000);
        const late = shown();
        await phone.moveTo('project', 'a');
        await lab.run(20_000);
        const back = shown();
        lab.close();
        expect({ before, away, late, back }).toEqual({ before: ['KH90000001'], away: [], late: [], back: ['KH90000001', 'KH90000002'] });
    }, 120_000);
    it('«លាយចៃដន្យ» ៖ លេខថ្ងៃដដែល ➜ លក្ខខណ្ឌដដែល · គ្រប់លក្ខខណ្ឌចេញ · ហាងគ្មាន ZTO មិនលាយ', () => {
        const all = Array.from({ length: 300 }, (_, seed) => mixOf(seed + 1));
        expect(mixOf(5108)).toEqual({ mode: 'cookie', clocks: true, edge: true, visits: true, wipes: true, tabs: true, more: true, mixed: true });
        expect([...new Set(all.flatMap((plan) => Object.keys(plan)))].sort()).toEqual(['again', 'blank', 'clocks', 'edge', 'edits', 'full', 'mixed', 'mode', 'more', 'sign', 'tabs', 'taps', 'visits', 'wipes']);
        expect(all.filter((plan) => plan.mode === 'local' && plan.mixed)).toEqual([]);
        expect(all.filter((plan) => plan.mode !== 'palm' && (plan.blank || plan.sign))).toEqual([]);
    });
    it('ថ្ងៃក្នុង CI តាមកូដ App ៖ កូដដដែល ➜ ថ្ងៃដដែល · កូដប្តូរមួយតួ ➜ ថ្ងៃថ្មី', () => {
        const { files, seeds } = daysOfCode();
        expect(files).toBeGreaterThan(200);
        expect(daysOfCode().seeds).toEqual(seeds);
        expect(daysOfCode((file, text) => file === 'domain/ledger.ts' ? text + ' ' : text).seeds).not.toEqual(seeds);
        expect(seeds.every((seed) => Number.isSafeInteger(seed) && seed > 1)).toBe(true);
    });
});
