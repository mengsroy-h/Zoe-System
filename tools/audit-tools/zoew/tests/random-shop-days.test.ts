/**
 * ថ្ងៃធ្វើការចៃដន្យ (`helpers/random-days.ts`) លើ backend ទាំងពីរ និង Lookup ទាំង 3 mode។
 *   រត់ច្រើន ៖ `RANDOM_DAYS=200 RANDOM_DAYS_FROM=5000 npx vitest run --config ../tools/audit-tools/zoew/vitest.config.mts random-shop-days` (ក្នុង `ZoeW/`)។
 *   ថ្ងៃមួយខុស ➜ សារប្រាប់ seed ➜ `RANDOM_DAYS=1 RANDOM_DAYS_FROM=<seed>`។
 */
import { describe, expect, it } from 'vitest';
import { type DayPlan, randomDay, randomDayScript } from './helpers/random-days';

const DAYS = Math.max(1, Number(process.env.RANDOM_DAYS) || 1), FROM = Number(process.env.RANDOM_DAYS_FROM) || 1;
const script = randomDayScript();
const plans: [string, Omit<DayPlan, 'backend'>][] = [
    ['ថ្ងៃធម្មតា + កែលុយ ចំនួន និងថ្ងៃ', { edits: true }],
    ['នាឡិកាខុស · ទំហំពេញ · ឆ្លងថ្ងៃ ខែ ឆ្នាំ · ចុចជាប់គ្នា', { clocks: true, full: true, edge: true, taps: true }],
    ['ប្តូរហាងទៅមក', { visits: true }],
    ['ZTO Palm', { mode: 'palm' }],
    ['ZTO Cookie', { mode: 'cookie' }]
];

describe.each(['firebase', 'supabase'] as const)('%s', (backend) => {
    it.each(plans)('%s ➜ លុយ ចំនួន កន្លែង និងអេក្រង់ ត្រូវគ្រប់ទូរស័ព្ទ', async (_name, plan) => {
        const wrong: string[] = [];
        for (let seed = FROM; seed < FROM + DAYS; seed++) {
            const day = await randomDay(seed, { backend, ...plan }, script);
            expect(day.done.length, 'ថ្ងៃមានការងារពិត').toBeGreaterThan(10);
            for (const text of day.wrong) wrong.push(`seed ${seed} ៖ ${text}`);
        }
        expect(wrong).toEqual([]);
    }, 60_000 * DAYS);
});

describe('ឧបករណ៍វាស់ចាប់កំហុសបាន', () => {
    it.each(['firebase', 'supabase'] as const)('%s ៖ ការកែលុយដោយស្ងាត់លើ Server ➜ ក្រហម', async (backend) => {
        const clean = await randomDay(3, { backend, steps: 4 }, script);
        const broken = await randomDay(3, { backend, steps: 4 }, script, (shop, daily) => { for (const [day, book] of Object.entries(shop.raw(daily) || {}) as [string, { codDollar: number }][]) shop.seed(`${daily}/${day}`, { ...book, codDollar: book.codDollar + 1 }); });
        expect(clean.wrong).toEqual([]);
        expect(broken.wrong.some((text) => text.startsWith('លុយថ្ងៃ')) && broken.wrong.some((text) => text.includes('ខែ'))).toBe(true);
    }, 120_000);
});
