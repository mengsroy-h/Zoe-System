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

        it('កញ្ចប់ថ្មីចូលចន្លោះការហៅ Server ណាមួយនៃការជួសជុល ➜ ⛔ មិនសរសេរជាន់លុយកញ្ចប់នោះ', async () => {
            const start = async () => { const { lab, phones: [a] } = await shop(['A']); both(lab, 7, 2, 1); await lab.run(4.5 * MINUTE); return { lab, a }; };
            const plain = await start(), from = plain.a.calls;
            await plain.lab.run(3 * MINUTE);
            const calls = plain.a.calls;
            expect(fixes(plain.lab)).toEqual(['- 7 2 1']);
            plain.lab.close();
            for (let call = from + 1; call <= calls; call++) {
                const { lab } = await start(), store = lab.shop();
                lab.faults = [{ device: 'A', call, how: 'meanwhile', meanwhile: () => {
                    store.seed('zoew_barcode_registry/C9', true);
                    store.seed(`${ROOTS.history}/${ROW}9`, { ...store.raw(`${ROOTS.history}/${ROW}`), id: ROW + '9', phone: '0960009999', count: 1, cod: 5, dod: 1, price: 6, barcode: 'C9', barcodes: { 0: { ...(Object.values(store.raw(`${ROOTS.history}/${ROW}/barcodes`)) as Json[])[0], code: 'C9', cod: 5, dod: 1 } } });
                    both(lab, 5, 1, 1);
                } }];
                await lab.run(25 * MINUTE);
                expect([lab.faults[0].hit, moneyFaults(lab, [0, 0, 0]), fixes(lab)], `ការហៅ ${call}`).toEqual([true, [], ['- 7 2 1']]);
                lab.close();
            }
        }, 240000);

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

        it.each<[string, (lab: ShopLab) => void, string]>([
            ['លុយលើស តែចំនួនកញ្ចប់ខ្វះ', (lab) => both(lab, 6, 0, -1), 'លុយខ្លះលើស ខ្លះខ្វះ'],
            ['កញ្ចប់ C1 នៅក្នុងបញ្ជីផង ក្នុងធុងសំរាមផង', (lab) => {
                const row = lab.shop().raw(`${ROOTS.history}/${ROW}`), copy = (Object.values(row.barcodes) as Json[]).filter((barcode) => barcode.code === 'C1');
                lab.shop().seed(`${ROOTS.trash}/${ROW}`, { ...row, barcodes: copy, count: 1, cod: 7, dod: 2, price: 9, barcode: 'C1', trashReason: 'delete', deletedAt: lab.now });
            }, 'C1']
        ])('%s ➜ ⛔ មិនកែដោយស្មាន ប្រាប់មូលហេតុម្តង', async (_title, spoil, why) => {
            const { lab } = await shop(['A', 'B']);
            spoil(lab);
            const money = [lab.books().daily, lab.books().monthly];
            await lab.run(40 * MINUTE);
            expect([lab.books().daily, lab.books().monthly, fixes(lab)]).toEqual([...money, []]);
            const said = toasts(lab).filter((text) => text.includes('App មិនកែដោយស្មានទេ'));
            expect(said.length, said.join('\n')).toBe(2);
            expect(said[0]).toContain(why);
            lab.close();
        }, 120000);

        // ⛔ A1093 ៖ កញ្ចប់ត្រូវបានប្តូរក្រៅពី App ➜ កំណត់ត្រាស្កេនដើមជាភស្តុតាង ៖ មិនបន្ថយលុយថ្ងៃតាមតម្លៃក្លែង
        const scanned = (lab: ShopLab, src?: string) => {
            const store = lab.shop(), row = store.raw(`${ROOTS.history}/${ROW}`), birth = Date.parse(`${LAB_DAY}T03:00:00Z`);
            for (const [slot, barcode] of Object.entries(row.barcodes) as [string, Json][]) {
                const id = 'scan_' + barcode.code.toLowerCase().replace(/[^a-f0-9]/g, '').padStart(32, '0');
                store.seed(`zoew_barcode_registry/${barcode.code}`, { v: 2, intent: id, actorUid: 'lab', birth });
                store.seed(`zoew_scan_operations/${id}`, { v: 2, id, actorUid: 'lab', scope: 'lab', code: barcode.code, registryKey: barcode.code, birth, scanDate: LAB_DAY, month: MONTH,
                    cod: barcode.cod, dod: barcode.dod, count: 1, monthToken: 'op_m' + id.slice(5), phase: 'committed', targetId: ROW, payloadHash: '0'.repeat(64), phone: row.phone, locker: 'N/A', closedAt: 0 });
                if (src) store.seed(`${ROOTS.history}/${ROW}/barcodes/${slot}/src`, src);
            }
        };
        const price = (lab: ShopLab, code: string, cod: number) => {
            const row = lab.shop().raw(`${ROOTS.history}/${ROW}`), slots = Object.entries(row.barcodes) as [string, Json][];
            const barcodes = Object.fromEntries(slots.map(([slot, barcode]) => [slot, barcode.code === code ? { ...barcode, cod } : barcode]));
            const sum = (Object.values(barcodes) as Json[]).reduce((total, barcode) => total + barcode.cod, 0);
            lab.shop().seed(`${ROOTS.history}/${ROW}`, { ...row, barcodes, cod: sum, price: sum + row.dod });
        };
        it.each<[string, string | undefined, (lab: ShopLab) => void, string]>([
            ['តម្លៃកញ្ចប់ ZTO ត្រូវបានប្តូរ', 'zto', (lab) => price(lab, 'C1', 1), 'តម្លៃ ឬស្ថានភាពកញ្ចប់ C1 មិនដូចពេលស្កេន'],
            ['តម្លៃកញ្ចប់គ្មានប្រភពត្រូវបានប្តូរ', undefined, (lab) => price(lab, 'C1', 1), 'តម្លៃ ឬស្ថានភាពកញ្ចប់ C1 មិនដូចពេលស្កេន'],
            ['តម្លៃកញ្ចប់ Sheet ត្រូវបានប្តូរ ដោយលុយថ្ងៃមិនប្រែ', 'sheet', (lab) => price(lab, 'C1', 1), 'តម្លៃ ឬស្ថានភាពកញ្ចប់ C1 មិនដូចពេលស្កេន'],
            ['កញ្ចប់ត្រូវបានដាក់ថា «ដករួច» ដោយមិនចូលធុងសំរាម', 'zto', (lab) => lab.shop().seed(`${ROOTS.history}/${ROW}/barcodes/0/isDeducted`, true), 'មិនដូចពេលស្កេន'],
            ['ថ្ងៃស្កេនត្រូវបានប្តូរទៅអនាគត', 'zto', (lab) => lab.shop().seed(`${ROOTS.history}/${ROW}/scanDate`, '2099-01-01'), 'ថ្ងៃរបស់កញ្ចប់ C1, C2 មិនដូចពេលស្កេន']
        ])('%s ➜ ⛔ មិនបន្ថយលុយ ប្រាប់លេខកញ្ចប់ម្តង', async (_title, src, spoil, why) => {
            const { lab } = await shop(['A', 'B']);
            scanned(lab, src);
            await lab.run(2 * MINUTE);
            spoil(lab);
            const money = [lab.books().daily, lab.books().monthly];
            await lab.run(40 * MINUTE);
            expect([lab.books().daily, lab.books().monthly, fixes(lab)]).toEqual([...money, []]);
            const said = toasts(lab).filter((text) => text.includes('App មិនកែដោយស្មានទេ'));
            expect(said.length, said.join('\n')).toBe(2);
            expect(said[0]).toContain(why);
            lab.close();
        }, 120000);

        it('កញ្ចប់ Sheet ដែលហាងកែតម្លៃធម្មតា រួចលុយថ្ងៃខុសដោយហេតុផ្សេង ➜ នៅតែជួសជុល', async () => {
            const { lab } = await shop(['A', 'B']);
            scanned(lab, 'sheet');
            price(lab, 'C1', 5); both(lab, -2, 0, 0);
            await lab.run(3 * MINUTE);
            both(lab, 7, 2, 1);
            await lab.run(25 * MINUTE);
            expect([moneyFaults(lab, [0, 0, 0]), fixes(lab)]).toEqual([[], ['- 7 2 1']]);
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

        it('លុបជាអចិន្ត្រៃយ៍ដោយគ្មានកំណត់ចំណាំ (App កំណែចាស់ ឬកំណត់ចំណាំបាត់តាមផ្លូវ) ➜ ⛔ មិនកាត់លុយ ទោះបើក App ម្តងទៀត', async () => {
            const { lab, phones: [a, b] } = await shop(['A', 'B'], 'លុបកញ្ចប់ដែលយករួច', 'restore');
            const money = [lab.books().daily, lab.books().monthly];
            await lab.finish(a.purge(Object.keys(lab.shop().raw(ROOTS.trash))[0]));
            for (const id of Object.keys(lab.shop().raw(DAY_AT + '/ded') || {})) if (/^(paid|gone)_/.test(id)) lab.shop().seed(`${DAY_AT}/ded/${id}`, null);
            await lab.run(25 * MINUTE);
            await lab.reopen(b);
            await lab.run(25 * MINUTE);
            expect(lab.books().trash).toEqual([]);
            expect([lab.books().daily, lab.books().monthly, repairsOf(lab)]).toEqual([...money, []]);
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
