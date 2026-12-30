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
import { type DayPlan, randomDay, randomDayScript } from './helpers/random-days';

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
    ['ប្តូរហាងទៅមក', { visits: true }],
    ['ZTO Palm', { mode: 'palm' }],
    ['ZTO Cookie', { mode: 'cookie' }]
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
    it('ថ្ងៃក្នុង CI តាមកូដ App ៖ កូដដដែល ➜ ថ្ងៃដដែល · កូដប្តូរមួយតួ ➜ ថ្ងៃថ្មី', () => {
        const { files, seeds } = daysOfCode();
        expect(files).toBeGreaterThan(200);
        expect(daysOfCode().seeds).toEqual(seeds);
        expect(daysOfCode((file, text) => file === 'domain/ledger.ts' ? text + ' ' : text).seeds).not.toEqual(seeds);
        expect(seeds.every((seed) => Number.isSafeInteger(seed) && seed > 1)).toBe(true);
    });
});
