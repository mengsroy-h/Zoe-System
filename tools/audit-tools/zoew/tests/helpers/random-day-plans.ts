/**
 * ថ្ងៃធ្វើការចៃដន្យ (`random-days.ts`) ៖ ឯកសារតេស្តមួយក្នុង backend មួយ (`random-shop-days-firebase.test.ts` · `-supabase`) ដើម្បីរត់ស្របគ្នា · និង Lookup ទាំង 3 mode។
 *   រត់ច្រើន ៖ `RANDOM_DAYS=200 RANDOM_DAYS_FROM=5000 npx vitest run --config ../tools/audit-tools/zoew/vitest.config.mts random-shop-days` (ក្នុង `ZoeW/`)។
 *   ថ្ងៃមួយខុស ➜ សារប្រាប់ seed ➜ `RANDOM_DAYS=1 RANDOM_DAYS_FROM=<seed>`។
 * CI ៖ ថ្ងៃទី 1 ដដែលជានិច្ច និង ២ ថ្ងៃដែលគិតពីកូដ App (`ZoeW/src`) ➜ កូដប្តូរ = ថ្ងៃថ្មី · កូដដដែល = លទ្ធផលដដែល (មិនក្រហមម្តងបៃតងម្តង)។
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type DayPlan, randomDay, randomDayScript } from './random-days';

const APP = path.resolve(__dirname, '../../../../../ZoeW/src');
/** @param edit កែខ្លឹមសារឯកសារក្នុងចិត្ត ➜ តេស្តបញ្ជាក់ថាកូដប្តូរ = ថ្ងៃថ្មី។ */
export function daysOfCode(edit: (file: string, text: string) => string = (_file, text) => text) {
    const hash = createHash('sha256'), files = readdirSync(APP, { recursive: true, withFileTypes: true }).filter((one) => one.isFile())
        .map((one) => path.relative(APP, path.join(one.parentPath, one.name)).split(path.sep).join('/')).sort();
    for (const file of files) hash.update(file + '\n' + edit(file, readFileSync(path.join(APP, file), 'utf8').replace(/\r\n?/g, '\n')) + '\n');
    const first = 1000 + parseInt(hash.digest('hex').slice(0, 7), 16);
    return { files: files.length, seeds: [first, first + 1] };
}
const asked = Number(process.env.RANDOM_DAYS) || 0, from = Number(process.env.RANDOM_DAYS_FROM) || 1;
const SEEDS = asked ? Array.from({ length: asked }, (_, i) => from + i) : [1, ...daysOfCode().seeds];
export const script = randomDayScript();
const plans: [string, Omit<DayPlan, 'backend'>][] = [
    ['ថ្ងៃធម្មតា + កែលុយ ចំនួន និងថ្ងៃ', { edits: true }],
    ['នាឡិកាខុស · ទំហំពេញ · ឆ្លងថ្ងៃ ខែ ឆ្នាំ · ចុចជាប់គ្នា', { clocks: true, full: true, edge: true, taps: true }],
    ['ប្តូរហាងទៅមក · ចុចជាប់គ្នា', { visits: true, taps: true }],
    ['លេខដដែលលើទូរស័ព្ទពីរ · ស្កេនឡើងវិញក្រោយដក លុប ឬលុបអចិន្ត្រៃយ៍', { again: true }],
    ['លុបប្រវត្តិទាំងអស់ · Reset អ្នកយក · ស្កេនឡើងវិញ', { wipes: true, again: true }],
    ['ZTO Palm · បញ្ជី «ចុះហត្ថលេខា» ឆ្លើយទទេ', { mode: 'palm', blank: true }],
    ['ZTO Cookie', { mode: 'cookie' }],
    ['ជួរ «📥» · បញ្ជី Sheet · ស្កេនដក · Locker · ទូរស័ព្ទភ្ញៀវ លើ ២ ផ្ទាំង', { more: true, tabs: true, taps: true }],
    ['ZTO Palm · បញ្ជី ZTO · ជួរ «📥» · ស្កេនដក · លេខដដែល', { mode: 'palm', more: true, again: true }],
    ['ZTO Cookie · បញ្ជី ZTO · ជួរ «📥» · ប្តូរហាងទៅមក', { mode: 'cookie', more: true, visits: true }],
    ['ZTO Palm · Sign ក្នុង App ពេលខ្សែដាច់ ឬ App បិទ · ទូរស័ព្ទច្រើន', { mode: 'palm', sign: true }],
    ['ហាងលាយ ៖ ZTO Palm លើទូរស័ព្ទ A · ទូរស័ព្ទផ្សេងគ្មាន ZTO', { mode: 'palm', mixed: true }],
    ['ហាងលាយ ៖ ZTO Cookie លើទូរស័ព្ទ A · ទូរស័ព្ទផ្សេងគ្មាន ZTO', { mode: 'cookie', mixed: true }]
];

const FLAGS = ['edits', 'taps', 'clocks', 'full', 'edge', 'visits', 'again', 'wipes', 'tabs', 'more', 'mixed', 'blank', 'sign'] as const;
/** «លាយចៃដន្យ» ៖ លេខថ្ងៃជ្រើសរបៀប Lookup និងលក្ខខណ្ឌ 13 មុខដោយខ្លួនឯង ➜ ការប៉ះគ្នារវាងលក្ខខណ្ឌដែលផែនការខាងលើមិនដាក់ជាមួយគ្នា។ */
export function mixOf(seed: number): Omit<DayPlan, 'backend'> {
    const plan: Omit<DayPlan, 'backend'> = { mode: (['local', 'palm', 'cookie'] as const)[seed % 3] }, picks = Math.imul(seed, 2654435761) >>> 0;
    FLAGS.forEach((flag, bit) => { if (picks >>> bit & 1 && !(flag === 'mixed' && plan.mode === 'local') && !((flag === 'blank' || flag === 'sign') && plan.mode !== 'palm')) plan[flag] = true; });
    return plan;
}

export const randomDays = (backend: DayPlan['backend']) => describe(backend, () => {
    it.each([...plans, ['លាយចៃដន្យ', mixOf] as const])(`ថ្ងៃ ${SEEDS[0]}…${SEEDS[SEEDS.length - 1]} · %s ➜ លុយ ចំនួន កន្លែង និងអេក្រង់ ត្រូវគ្រប់ទូរស័ព្ទ`, async (_name, plan) => {
        const wrong: string[] = [];
        for (const seed of SEEDS) {
            const day = await randomDay(seed, { backend, ...(typeof plan === 'function' ? plan(seed) : plan) }, script);
            // 14 ជំហាន ៖ ជំហានដែលទូរស័ព្ទទាំងអស់បិទ មិនមានការងារ ➜ យ៉ាងតិចពាក់កណ្តាល
            expect(day.done.length, 'ថ្ងៃមានការងារពិត').toBeGreaterThanOrEqual(7);
            for (const text of day.wrong) wrong.push(`seed ${seed} ៖ ${text}`);
        }
        expect(wrong).toEqual([]);
    }, 60_000 * SEEDS.length);
});
