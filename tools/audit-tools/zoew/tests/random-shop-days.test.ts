/**
 * ថ្ងៃធ្វើការចៃដន្យ (`helpers/random-days.ts`) លើ backend ទាំងពីរ និង Lookup ទាំង 3 mode។
 *   រត់ច្រើន ៖ `RANDOM_DAYS=200 RANDOM_DAYS_FROM=5000 npx vitest run --config ../tools/audit-tools/zoew/vitest.config.mts random-shop-days` (ក្នុង `ZoeW/`)។
 *   ថ្ងៃមួយខុស ➜ សារប្រាប់ seed ➜ `RANDOM_DAYS=1 RANDOM_DAYS_FROM=<seed>`។
 * CI ៖ ថ្ងៃទី 1 ដដែលជានិច្ច និង ២ ថ្ងៃដែលគិតពីកូដ App (`ZoeW/src`) ➜ កូដប្តូរ = ថ្ងៃថ្មី · កូដដដែល = លទ្ធផលដដែល (មិនក្រហមម្តងបៃតងម្តង)។
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type DayPlan, finishRestores, pressAgain, randomDay, randomDayScript } from './helpers/random-days';
import { ROOTS, ShopLab } from './helpers/shop-lab';
import { TASKS, fromScene, prepareScene } from './helpers/shop-scenes';

const APP = path.resolve(__dirname, '../../../../ZoeW/src');
/** @param edit កែខ្លឹមសារឯកសារក្នុងចិត្ត ➜ តេស្តបញ្ជាក់ថាកូដប្តូរ = ថ្ងៃថ្មី។ */
function daysOfCode(edit: (file: string, text: string) => string = (_file, text) => text) {
    const hash = createHash('sha256'), files = readdirSync(APP, { recursive: true, withFileTypes: true }).filter((one) => one.isFile())
        .map((one) => path.relative(APP, path.join(one.parentPath, one.name)).split(path.sep).join('/')).sort();
    for (const file of files) hash.update(file + '\n' + edit(file, readFileSync(path.join(APP, file), 'utf8').replace(/\r\n?/g, '\n')) + '\n');
    const first = 1000 + parseInt(hash.digest('hex').slice(0, 7), 16);
    return { files: files.length, seeds: [first, first + 1] };
}
const asked = Number(process.env.RANDOM_DAYS) || 0, from = Number(process.env.RANDOM_DAYS_FROM) || 1;
const SEEDS = asked ? Array.from({ length: asked }, (_, i) => from + i) : [1, ...daysOfCode().seeds];
const script = randomDayScript();
const plans: [string, Omit<DayPlan, 'backend'>][] = [
    ['ថ្ងៃធម្មតា + កែលុយ ចំនួន និងថ្ងៃ', { edits: true }],
    ['នាឡិកាខុស · ទំហំពេញ · ឆ្លងថ្ងៃ ខែ ឆ្នាំ · ចុចជាប់គ្នា', { clocks: true, full: true, edge: true, taps: true }],
    ['ប្តូរហាងទៅមក · ចុចជាប់គ្នា', { visits: true, taps: true }],
    ['លេខដដែលលើទូរស័ព្ទពីរ · ស្កេនឡើងវិញក្រោយដក លុប ឬលុបអចិន្ត្រៃយ៍', { again: true }],
    ['លុបប្រវត្តិទាំងអស់ · Reset អ្នកយក · ស្កេនឡើងវិញ', { wipes: true, again: true }],
    ['ZTO Palm', { mode: 'palm' }],
    ['ZTO Cookie', { mode: 'cookie' }],
    ['ជួរ «📥» · បញ្ជី Sheet · ស្កេនដក · Locker · ទូរស័ព្ទភ្ញៀវ លើ ២ ផ្ទាំង', { more: true, tabs: true, taps: true }],
    ['ZTO Palm · បញ្ជី ZTO · ជួរ «📥» · ស្កេនដក · លេខដដែល', { mode: 'palm', more: true, again: true }],
    ['ZTO Cookie · បញ្ជី ZTO · ជួរ «📥» · ប្តូរហាងទៅមក', { mode: 'cookie', more: true, visits: true }],
    ['ហាងលាយ ៖ ZTO Palm លើទូរស័ព្ទ A · ទូរស័ព្ទផ្សេងគ្មាន ZTO', { mode: 'palm', mixed: true }],
    ['ហាងលាយ ៖ ZTO Cookie លើទូរស័ព្ទ A · ទូរស័ព្ទផ្សេងគ្មាន ZTO', { mode: 'cookie', mixed: true }]
];

describe.each(['firebase', 'supabase'] as const)('%s', (backend) => {
    it.each(plans)(`ថ្ងៃ ${SEEDS[0]}…${SEEDS[SEEDS.length - 1]} · %s ➜ លុយ ចំនួន កន្លែង និងអេក្រង់ ត្រូវគ្រប់ទូរស័ព្ទ`, async (_name, plan) => {
        const wrong: string[] = [];
        for (const seed of SEEDS) {
            const day = await randomDay(seed, { backend, ...plan }, script);
            expect(day.done.length, 'ថ្ងៃមានការងារពិត').toBeGreaterThan(10);
            for (const text of day.wrong) wrong.push(`seed ${seed} ៖ ${text}`);
        }
        expect(wrong).toEqual([]);
    }, 60_000 * SEEDS.length);
});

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
    it('ថ្ងៃក្នុង CI តាមកូដ App ៖ កូដដដែល ➜ ថ្ងៃដដែល · កូដប្តូរមួយតួ ➜ ថ្ងៃថ្មី', () => {
        const { files, seeds } = daysOfCode();
        expect(files).toBeGreaterThan(200);
        expect(daysOfCode().seeds).toEqual(seeds);
        expect(daysOfCode((file, text) => file === 'domain/ledger.ts' ? text + ' ' : text).seeds).not.toEqual(seeds);
        expect(seeds.every((seed) => Number.isSafeInteger(seed) && seed > 1)).toBe(true);
    });
});
