import { describe, expect, it } from 'vitest';
import { type Backend, LAB_DAY, ROOTS, type ShopLab, bundleApp } from './shop-lab';
import { type Prepared, ROW, TASKS, fromScene, prepareScene } from './shop-scenes';
import { MINUTE, adjustStats, balanceBooks, evidenceOf, moneyFaults, repairsOf } from './shop-lone-phone';

/** លុយថ្ងៃ ឬខែខុស (ដោយកំហុសណាក៏ដោយ) ➜ App ដែលបើកជួសជុលខ្លួនឯង ប្រាប់មូលហេតុ ហើយទុកកំណត់ត្រា ៖ កែតែពេល Server បញ្ជាក់គ្រប់ ⛔ មិនកែដោយស្មាន។ */
type Json = any;
const MONTH = LAB_DAY.slice(0, 7), DAY_AT = `${ROOTS.daily}/${LAB_DAY}`, MONTH_AT = `${ROOTS.monthly}/${MONTH}`;
const move = (lab: ShopLab, at: string, cod: number, dod: number, count: number) => {
    const record = lab.shop().raw(at);
    lab.shop().seed(at, { ...record, codDollar: record.codDollar + cod, dodDollar: record.dodDollar + dod, totalCount: record.totalCount + count });
};
const both = (lab: ShopLab, cod: number, dod: number, count: number) => { move(lab, DAY_AT, cod, dod, count); move(lab, MONTH_AT, cod, dod, count); };
const toasts = (lab: ShopLab) => lab.trace.filter((line) => line.includes(' toast ')).map((line) => line.slice(line.indexOf(' toast ') + 7));
const fixes = (lab: ShopLab) => Object.entries((lab.shop().raw(DAY_AT + '/ded') || {}) as Record<string, Json>).filter(([id]) => id.startsWith('fix_')).map(([, note]) => [note.back ? '+' : '-', note.cod, note.dod, note.count].join(' '));

export function runMoneyHeal(backend: Backend) {
    const script = bundleApp(), scenes = new Map<string, Promise<Prepared>>();
    const scene = (title: string, task: keyof typeof TASKS = 'remove') => { const key = task + title; if (!scenes.has(key)) scenes.set(key, prepareScene(backend, TASKS[task], title, script)); return scenes.get(key)!; };
    const OPEN = 'barcode មួយក្នុងចំណោមពីរ';
    const shop = async (names: string[], title = OPEN, task: keyof typeof TASKS = 'remove') => {
        const lab = fromScene(await scene(title, task), script, 1);
        balanceBooks(lab);
        const phones = [];
        for (const name of names) phones.push(await lab.open(name));
        await lab.run(2 * MINUTE);
        return { lab, phones };
    };

    describe.concurrent(`លុយជួសជុលខ្លួនឯង · ${backend}`, () => {
        it.each([
            ['បូកកញ្ចប់ C1 ពីរដង', 7, 2, 1, '- 7 2 1', 'C1 ដែលបូកលើសម្តង'],
            ['កញ្ចប់ C1 មិនបានបូក', -7, -2, -1, '+ 7 2 1', 'C1 ដែលមិនទាន់បូក'],
            ['តម្លៃខុស តែចំនួនត្រូវ', 0.5, 0, 0, '- 0.5 0 0', 'តម្លៃកញ្ចប់ប្រែ'],
            ['លើសច្រើនកញ្ចប់', 13, 4, 3, '- 13 4 3', 'មិនស្មើកញ្ចប់ដែលមានពិត']
        ])('%s ➜ ថ្ងៃ និងខែត្រឡប់ត្រូវវិញម្តងគត់ ទោះទូរស័ព្ទបីបើកព្រមគ្នា', async (_title, cod, dod, count, note, why) => {
            const { lab } = await shop(['A', 'B', 'C']);
            both(lab, cod, dod, count);
            await lab.run(4 * MINUTE);
            expect(fixes(lab), 'មិនកែមុនផ្ទៀង 5 នាទី').toEqual([]);
            await lab.run(12 * MINUTE);
            expect(moneyFaults(lab, [0, 0, 0])).toEqual([]);
            expect(fixes(lab)).toEqual([note]);
            const said = toasts(lab).filter((text) => text.includes('🛠️'));
            expect(said.length, said.join('\n')).toBe(1);
            expect(said[0]).toContain(why);
            await lab.run(30 * MINUTE);
            expect([fixes(lab).length, moneyFaults(lab, [0, 0, 0])]).toEqual([1, []]);
            lab.close();
        }, 120000);

        it('ខែមិនស្មើផលបូកថ្ងៃ ➜ ខែត្រឡប់ត្រូវ ហើយថ្ងៃមិនប៉ះ', async () => {
            const { lab } = await shop(['A', 'B']);
            move(lab, MONTH_AT, 4, 1, 2);
            const day = JSON.stringify(lab.shop().raw(DAY_AT));
            await lab.run(15 * MINUTE);
            expect(moneyFaults(lab, [0, 0, 0])).toEqual([]);
            expect(JSON.stringify(lab.shop().raw(DAY_AT))).toBe(day);
            expect(toasts(lab).filter((text) => text.includes('🛠️ App បានជួសជុលលុយខែ')).length).toBe(1);
            lab.close();
        }, 120000);

        it('កញ្ចប់បាត់ពីបញ្ជី (លុយនៅ) ➜ ⛔ មិនដកលុយដោយស្មាន ប្រាប់លេខកញ្ចប់ម្តង', async () => {
            const { lab } = await shop(['A', 'B']);
            const row = lab.shop().raw(`${ROOTS.history}/${ROW}`), kept = (Object.values(row.barcodes) as Json[]).filter((barcode) => barcode.code !== 'C1');
            lab.shop().seed(`${ROOTS.history}/${ROW}`, { ...row, barcodes: kept, count: 1, cod: 3, dod: 0, price: 3, barcode: 'C2' });
            const money = [lab.books().daily, lab.books().monthly];
            await lab.run(25 * MINUTE);
            const whole = () => lab.trace.filter((line) => /zoe_read|\bget\b/.test(line) && line.includes(ROOTS.trash) && !/"p_key":"/.test(line)).length, reads = whole();
            await lab.run(180 * MINUTE);
            expect(whole(), 'អានហាងទាំងមូលម្តង មិនមែនរាល់ម៉ោង').toBe(reads);
            if (backend === 'supabase') expect(reads).toBe(2);
            expect([lab.books().daily, lab.books().monthly]).toEqual(money);
            expect(fixes(lab)).toEqual([]);
            const said = toasts(lab).filter((text) => text.includes('App មិនកែដោយស្មានទេ'));
            expect(said.length).toBe(2);
            expect(said[0]).toContain('C1');
            expect(toasts(lab).filter((text) => text.includes('ចំនួនកញ្ចប់ថ្ងៃ')), 'សារមួយដែលមានមូលហេតុ មិនមែនពីរ').toEqual([]);
            lab.close();
        }, 120000);

        it('ការកែស្ថិតិដោយដៃ ➜ ⛔ មិនរាប់ជាកំហុស មិនលុបវាចោល', async () => {
            const { lab, phones: [a] } = await shop(['A', 'B']);
            a.disk.set('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/LAB/exec' }));
            await lab.finish(a.start('adjust', adjustStats));
            await lab.run(25 * MINUTE);
            expect(lab.books().daily).toEqual([14, 3, 4]);
            expect([moneyFaults(lab, [0, 0, 0]), repairsOf(lab)]).toEqual([[], []]);
            lab.close();
        }, 120000);

        it('ទូរស័ព្ទដែលមិនធ្លាប់ឃើញថ្ងៃនោះត្រូវ ➜ ⛔ មិនកែ (មិនដឹងថាអ្វីជាលុយដើម)', async () => {
            const lab = fromScene(await scene(OPEN), script, 1);
            await lab.open('A'); await lab.run(25 * MINUTE);
            expect(lab.books().daily).toEqual([100, 20, 10]);
            expect(fixes(lab)).toEqual([]);
            lab.close();
        }, 120000);

        it('លុបកញ្ចប់យករួចជាអចិន្ត្រៃយ៍ ➜ លុយនៅ ហើយ App មិនរាប់ជាលុយលើស', async () => {
            const { lab, phones: [a] } = await shop(['A', 'B'], 'លុបកញ្ចប់ដែលយករួច', 'restore');
            const purged = (Object.values(lab.shop().raw(ROOTS.trash)) as Json[]).flatMap((row) => Object.values(row.barcodes) as Json[]);
            await lab.finish(a.start('purge', (app) => { app.uiState.pendingPermanentDeleteId = app.dataState.deletedItems[0].id; return app.executePermanentDelete(); }));
            await lab.run(25 * MINUTE);
            expect(lab.books().trash).toEqual([]);
            expect(lab.books().daily).toEqual(evidenceOf(lab, purged));
            expect(repairsOf(lab)).toEqual([]);
            both(lab, 5, 0, 0);
            await lab.run(12 * MINUTE);
            expect([lab.books().daily, fixes(lab)]).toEqual([evidenceOf(lab, purged), ['- 5 0 0']]);
            lab.close();
        }, 120000);
    });
}
