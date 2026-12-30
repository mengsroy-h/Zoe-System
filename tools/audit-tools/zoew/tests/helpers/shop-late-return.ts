/**
 * កញ្ចប់ចេញពីប្រវត្តិហើយ តែអ៊ីនធឺណិតដាច់មុនធុងសំរាមរក្សាទុក ➜ App ដាក់កញ្ចប់ត្រឡប់វិញ ហើយសំណើនោះអាចចុះយឺត។
 * លក្ខខណ្ឌ ៖ barcode នៅកន្លែងតែមួយ · ប្រាក់កាត់តែពេលវានៅធុងសំរាម · ដកម្តងទៀតក្រោយនោះកាត់តែម្តង · journal ទទេ ហើយគ្មានសោនៅជាប់។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, ROOTS, type ShopLab, bundleApp } from './shop-lab';
import { type Prepared, ROW, TASKS, fromScene, must, prepareScene } from './shop-scenes';

type App = Device['app'];
/** `at` = សំណើទៅ Server ដែលដាច់ហើយ App ត្រូវដាក់កញ្ចប់ត្រឡប់ (តេស្ត «ផ្ញើតែម្តង» ក្រហមបើលេខនេះប្រែ)។ */
const WORK: Record<string, { run: (app: App) => unknown; at: number[]; gone: string[]; money: boolean }> = {
    'ដក barcode មួយ': { run: (app) => app.removeSingleBarcode(ROW, 'C1'), at: [8, 9, 10], gone: ['C1'], money: true },
    'លុបកញ្ចប់': { run: (app) => app.deleteSingleItem(ROW), at: [5, 6, 7], gone: ['C1', 'C2'], money: false },
    'សម្អាត «ZTO ត្រឡប់» barcode មួយ': { run: (app) => app.claimAndCleanupItem(ROW, 'abandon', { codes: ['C1'] }), at: [5, 6, 7], gone: ['C1'], money: true },
    'សម្អាត «ZTO ត្រឡប់» ទាំងកញ្ចប់': { run: (app) => app.claimAndCleanupItem(ROW, 'abandon', { codes: ['C1', 'C2'] }), at: [5, 6, 7], gone: ['C1', 'C2'], money: true }
};
const PRICES: Record<string, [number, number]> = { C1: [7, 2], C2: [3, 0] };
const less = (codes: string[]) => codes.reduce(([cod, dod, count], code) => [cod - PRICES[code][0], dod - PRICES[code][1], count - 1], [100, 20, 10]);
const LONG = 120_000, EVERY = Array.from({ length: 12 }, (_, index) => index + 1);
const SENT_BACK = /បានស្ដារមកក្នុងបញ្ជីវិញ|ត្រូវបានត្រឡប់មកវិញ/;
const said = (lab: ShopLab, words: RegExp) => lab.trace.filter((line) => line.includes(' toast ') && words.test(line)).length;

/** `oldServer` ៖ Supabase មុន A1072 ➜ ការហៅដំបូងត្រូវបដិសេធ រួចធ្វើពីរជំហាន (លេខការហៅ +1)។ */
export function lateReturns(backend: Backend, oldServer = false) {
    const script = bundleApp(), paired = backend === 'supabase' && !oldServer;
    const callsOf = (work: typeof WORK[string]) => work.at.map((call) => call + (oldServer ? 1 : 0));
    let lab: ShopLab | null = null, scene: Prepared;
    afterEach(() => lab?.close());
    const ready = async () => { scene ||= await prepareScene(backend, TASKS.remove, 'barcode មួយក្នុងចំណោមពីរ', script, oldServer); };
    const sound = (device: Device, work: typeof WORK[string], note: string) => {
        const { history, trash } = lab!.books(), moved = trash.length > 0, money = less(moved && work.money ? work.gone : []);
        must(lab!.books(), { history: ['C1', 'C2'].filter((code) => !(moved && work.gone.includes(code))), trash: moved ? work.gone : [], daily: money, monthly: money, half: 0 }, lab!, note);
        expect([device.app.readCleanupJournal(), [...device.app.cleanupJournalLive.keys()], [...device.app.cleanupInFlight]], note + ' journal · សោ').toEqual([[], [], []]);
        return history;
    };

    describe.each(Object.keys(WORK))(`${backend} · %s ➜ ដាច់យូរ`, (title) => {
        const work = WORK[title];
        it.each([30000, 45000, 50000, 55000, 80000])('ដាច់ %i មិល្លីវិនាទី ➜ barcode នៅកន្លែងតែមួយ', async (downMs) => {
            await ready();
            for (const call of downMs === 50000 ? EVERY : callsOf(work)) {
                lab = fromScene(scene, script, call);
                const device = await lab.open('A');
                lab.faults = [{ device: 'A', call, how: 'cut-before' }];
                lab.downMs = downMs;
                await lab.finish(device.start(title, work.run));
                await lab.run(downMs + 200000);
                sound(device, work, `ការហៅ ${call}`);
                lab.close();
            }
        }, LONG);

        it('App បិទពេលសំណើដាក់ត្រឡប់នៅព្យួរ ➜ បើកវិញ barcode នៅកន្លែងតែមួយ', async () => {
            await ready();
            for (const closeAt of [28000, 40000, 58000, 70000]) for (const call of callsOf(work)) {
                lab = fromScene(scene, script, call);
                let device = await lab.open('A');
                lab.faults = [{ device: 'A', call, how: 'cut-before' }];
                lab.downMs = 50000;
                device.start(title, work.run);
                await lab.run(closeAt);
                device = await lab.reopen(device);
                await lab.run(300000);
                sound(device, work, `ការហៅ ${call} បិទនៅ ${closeAt}`);
                lab.close();
            }
        }, LONG);

        it('ប្តូរហាងពេលសំណើដាក់ត្រឡប់នៅព្យួរ ➜ ត្រឡប់មកវិញ barcode នៅកន្លែងតែមួយ · ហាងផ្សេងមិនប៉ះ', async () => {
            await ready();
            for (const stay of [3000, 100000]) for (const leaveAt of [28000, 58000, 66000, 72000]) for (const call of callsOf(work)) {
                lab = fromScene(scene, script, call);
                const device = await lab.open('A'), untouched = lab.books('b');
                lab.faults = [{ device: 'A', call, how: 'cut-before' }];
                lab.downMs = 50000;
                device.start(title, work.run);
                await lab.run(leaveAt);
                const before = said(lab, SENT_BACK);
                await device.switchTo('project', 'b');
                await lab.run(stay);
                expect(said(lab, SENT_BACK), `ការហៅ ${call} ប្តូរនៅ ${leaveAt} ៖ ហាងផ្សេងមិនឃើញសាររបស់ហាងដើម`).toBe(before);
                await device.moveTo('project', 'a');
                await lab.run(300000);
                sound(device, work, `ការហៅ ${call} ប្តូរនៅ ${leaveAt} ត្រឡប់ក្រោយ ${stay}`);
                must(lab.books('b'), untouched, lab, `ការហៅ ${call} ហាង b`);
                lab.close();
            }
        }, LONG);

        it('ដាក់ត្រឡប់ដែលរង់ចាំបណ្តាញ ➜ ផ្ញើតែម្តង · ប្រាប់ពេលរង់ចាំ និងពេលត្រឡប់ដល់បញ្ជី', async () => {
            await ready();
            for (const call of callsOf(work)) {
                lab = fromScene(scene, script, call);
                const device = await lab.open('A'), state = device.app.firebaseState, fb = state.fb;
                let failed = false, sent = 0;
                const runTransaction = (ref: any, ...rest: any[]) => {
                    failed ||= lab!.trace.some((line) => line.includes('trash write failed after retries'));
                    if (failed && String(ref).endsWith(`${ROOTS.history}/${ROW}`)) sent++;
                    return fb.runTransaction(ref, ...rest);
                };
                state.fb = new Proxy(fb, { get: (target, name) => (name === 'runTransaction' ? runTransaction : target[name]) });
                lab.faults = [{ device: 'A', call, how: 'cut-before' }];
                lab.downMs = 50000;
                await lab.finish(device.start(title, work.run));
                const early = said(lab, SENT_BACK), waiting = said(lab, /ត្រឡប់ចូលបញ្ជីដោយស្វ័យប្រវត្តិ/);
                await lab.run(250000);
                expect(failed, `ការហៅ ${call} ៖ App ត្រូវដាក់កញ្ចប់ត្រឡប់ (លើកលែងតែពេលចូលព្រមគ្នា)`).toBe(!paired);
                const loud = paired || title.startsWith('សម្អាត') ? 0 : 1, back = lab.books().trash.length ? 0 : loud;
                expect([sent, waiting, early, said(lab, SENT_BACK), said(lab, /អាចនឹងបាត់/)], `ការហៅ ${call}`).toEqual([paired ? 0 : 1, loud, 0, back, 0]);
                lab.close();
            }
        }, LONG);

        it('Server បដិសេធសំណើដាក់ត្រឡប់ដែលមកយឺត ➜ ការងារដើមបញ្ចប់ដោយស្វ័យប្រវត្តិ', async () => {
            await ready();
            for (const call of callsOf(work)) {
                lab = fromScene(scene, script, call);
                const device = await lab.open('A'), shop = lab.shop('a'), claim = `${ROOTS.history}/${ROW}/clearClaim`;
                lab.faults = [{ device: 'A', call, how: 'cut-before' }];
                lab.downMs = 50000;
                device.start(title, work.run);
                await lab.run(45000);
                shop.seed(claim, 'cc');
                await lab.run(60000);
                if (shop.raw(claim)) shop.seed(claim, null);
                await lab.run(400000);
                must(lab.books(), { trash: work.gone }, lab, `ការហៅ ${call}`);
                sound(device, work, `ការហៅ ${call}`);
                lab.close();
            }
        }, LONG);
    });

    it.each([45000, 50000, 55000])(`${backend} · ដក ហើយដាច់ %i មិល្លីវិនាទី ➜ ចុច «យករួច» ➜ ដកម្តងទៀត ➜ លុយកាត់តែម្តង`, async (downMs) => {
        await ready();
        const remove = WORK['ដក barcode មួយ'];
        for (const call of remove.at) {
            lab = fromScene(scene, script, call);
            const device = await lab.open('A');
            lab.faults = [{ device: 'A', call, how: 'cut-before' }];
            lab.downMs = downMs;
            await lab.finish(device.start('remove', remove.run));
            await lab.run(downMs + 200000);
            if (lab.books().history.includes('C1')) {
                await lab.finish(device.start('close', (app) => app.applyBarcodeCloseChange(ROW, 'C1', true, { showModal: false })));
                await lab.run(20000);
                await lab.finish(device.start('remove', remove.run));
                await lab.run(200000);
            }
            must(lab.books(), { history: ['C2'], trash: ['C1'], daily: less(['C1']), monthly: less(['C1']), pickup: [], picked: 0, half: 0 }, lab, `ការហៅ ${call}`);
            lab.close();
        }
    }, LONG);

    it(`${backend} · សំណើដាក់ត្រឡប់នៅព្យួរ ហើយឧបករណ៍ទី 2 លុបកញ្ចប់ ➜ barcode នៅកន្លែងតែមួយ`, async () => {
        await ready();
        for (const at of [30000, 50000, 62000, 68000, 74000, 80000]) for (const call of callsOf(WORK['ដក barcode មួយ'])) {
            lab = fromScene(scene, script, call);
            const a = await lab.open('A'), b = await lab.open('B');
            lab.faults = [{ device: 'A', call, how: 'cut-before' }];
            lab.downMs = 50000;
            a.start('remove', WORK['ដក barcode មួយ'].run);
            await lab.run(at);
            await lab.finish(b.start('delete', (app) => app.deleteSingleItem(ROW)));
            await lab.run(300000);
            const { history, trash } = lab.books();
            expect([...history, ...trash].sort(), `ការហៅ ${call} លុបនៅ ${at}\n${lab.trace.map((line) => line.slice(0, 300)).join('\n')}`).toEqual(['C1', 'C2']);
            const taken = Object.values(lab.shop().raw(ROOTS.trash) || {}).flatMap((row: any) => Object.values(row.barcodes)).filter((barcode: any) => barcode.isDeducted).map((barcode: any) => barcode.code);
            must(lab.books(), { daily: less(taken), monthly: less(taken) }, lab, `ការហៅ ${call} លុបនៅ ${at}`);
            lab.close();
        }
    }, LONG);
}
