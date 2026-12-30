/**
 * «យករួច» កែខ្លួនឯង ៖ ទូរស័ព្ទ A បិទកណ្តាលទី នៅ «គ្រប់» ការហៅ server ហើយមិនត្រឡប់មកវិញសោះ (បាត់ · ខូច · លុប App)
 *   ➜ ទូរស័ព្ទ B ដែលបើកធម្មតា ធ្វើឲ្យចំនួនកញ្ចប់ · អតិថិជន · «ប្រមូលបាន» ត្រូវនឹងកញ្ចប់ដែល Server មាន
 *   ➜ Reset មិនត្រឡប់មកវិញ · ចំនួនដែលត្រូវរួចមិនត្រូវប៉ះ · ធុងសំរាមដែលហួសថ្ងៃលុបចោលតែក្រោយចំនួនត្រូវ។
 * ចម្លើយត្រូវ (`pickupTruth`) គិតពីកញ្ចប់លើ Server ដោយផ្ទាល់ មិនហៅកូដ App។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, type FaultKind, LAB_DAY, ROOTS, type ShopLab, bundleApp } from './shop-lab';
import { barcodesOf, pickupShown, pickupTruth, rowsOf } from './shop-pickup-truth';
import { type Prepared, ROW, TASKS, fromScene, prepareScene } from './shop-scenes';

type App = Device['app'];
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const LONG = 180_000;
/** B ត្រូវឃើញខុសជាប់គ្នាយូរជាងនេះទើបកែ ហើយកែរួចមុនការព្រមាន «ចំនួនកញ្ចប់មិនត្រូវគ្នា» (១០ នាទី)។ */
const HEALED_WITHIN = 9 * MINUTE;
function agree(lab: ShopLab, note: string) {
    const { known, ...truth } = pickupTruth(lab), { sums, wanted, ...shown } = pickupShown(lab, known), said = note + '\n' + lab.trace.map((line) => line.slice(0, 300)).join('\n');
    expect(shown, said).toEqual(truth);
    expect(sums, said).toEqual(wanted);
}

const type = (app: App, fields: Record<string, string>) => { for (const [name, value] of Object.entries(fields)) app.refTo(name)({ value, focus() {}, isConnected: true }); };
const editPhone = (app: App) => { type(app, { editPhoneInput: '' }); app.openEditModal(ROW); type(app, { editPhoneInput: '0960009999' }); return app.saveEditedPhone(); };
const trashOf = (lab: ShopLab) => Object.keys(lab.shop().raw(ROOTS.trash) || {})[0];
const restoreFirst = (app: App, lab: ShopLab) => { app.uiState.pendingRestoreId = trashOf(lab); return app.executeRestoreItem(); };
type Work = { task: keyof typeof TASKS; scene: string; run: (app: App, lab: ShopLab) => unknown };
const OPEN = 'barcode មួយក្នុងចំណោមពីរ', CLOSED = 'barcode ដែលយករួច';
const WORK: Record<string, Work> = {
    'បិទ barcode មួយ': { task: 'remove', scene: OPEN, run: (app) => app.applyBarcodeCloseChange(ROW, 'C1', true, { showModal: false }) },
    'បិទទាំងកញ្ចប់': { task: 'remove', scene: OPEN, run: (app) => app.toggleCloseStatus(ROW) },
    'បើក barcode វិញ': { task: 'remove', scene: CLOSED, run: (app) => app.applyBarcodeCloseChange(ROW, 'C1', false, { showModal: false }) },
    'ដក barcode ដែលយករួច': { task: 'remove', scene: CLOSED, run: (app) => app.removeSingleBarcode(ROW, 'C1') },
    'លុបកញ្ចប់ដែលយករួចមួយ': { task: 'remove', scene: CLOSED, run: (app) => app.deleteSingleItem(ROW) },
    'ស្តារ barcode ដែលដកក្រោយយករួច': { task: 'restore', scene: 'ដក barcode ដែលយករួច', run: restoreFirst },
    'ស្តារកញ្ចប់ដែលលុបក្រោយយករួច': { task: 'restore', scene: 'លុបកញ្ចប់ដែលយករួច', run: restoreFirst },
    'កែលេខទូរស័ព្ទ': { task: 'remove', scene: CLOSED, run: editPhone }
};
const HOW: FaultKind[] = ['close-before', 'close-after'];

export function pickupHeals(backend: Backend) {
    const script = bundleApp(), scenes = new Map<string, Prepared>();
    let lab: ShopLab | null = null;
    afterEach(() => lab?.close());
    const sceneOf = async (work: Work) => {
        const name = work.task + work.scene;
        if (!scenes.has(name)) scenes.set(name, await prepareScene(backend, TASKS[work.task], work.scene, script));
        return scenes.get(name)!;
    };
    const day = () => lab!.shop().raw(`${ROOTS.pickup}/${LAB_DAY}`) || {};
    /** Reset ដូច Server រក្សាទុក ៖ សំណុំទទេ · លេខ Reset ឡើងមួយ។ */
    const reset = () => { const before = day(); lab!.shop().seed(`${ROOTS.pickup}/${LAB_DAY}`, { packagesPickedUp: 0, pickupRevision: (before.pickupRevision || 0) + 1, pickupResetEpoch: (before.pickupResetEpoch || 0) + 1 }); };
    /** A ធ្វើការងារមួយ ហើយបិទនៅការហៅទី `call` ➜ បិទពិត = true។ */
    const die = async (work: Work, how: FaultKind, call: number, opened?: () => Promise<unknown>) => {
        lab = fromScene(await sceneOf(work), script, call);
        await opened?.();
        const a = await lab.open('A');
        lab.faults = [{ device: 'A', call, how }];
        a.start('A', (app) => work.run(app, lab!));
        await lab.run(4000);
        return a.dead ? a : null;
    };

    describe.each(Object.keys(WORK))(`${backend} · %s ➜ ទូរស័ព្ទ A បាត់ជារៀងរហូត`, (title) => {
        it.each(HOW)('%s ៖ ទូរស័ព្ទ B កែចំនួនឲ្យត្រូវ ហើយមិនប៉ះវាទៀត', async (how) => {
            let died = 0;
            for (let call = 1; call < 40; call++) {
                const a = await die(WORK[title], how, call, () => lab!.open('B'));
                if (!a) break;
                died++;
                await lab!.run(HEALED_WITHIN);
                agree(lab!, `${title} ការហៅ ${call}`);
                const still = JSON.stringify(day());
                await lab!.run(6 * MINUTE);
                expect(JSON.stringify(day()), `ការហៅ ${call} ៖ ចំនួនត្រូវហើយ មិនសរសេរទៀត`).toBe(still);
                const back = await lab!.reopen(a);
                await lab!.run(6 * MINUTE);
                agree(lab!, `${title} ការហៅ ${call} · A ត្រឡប់មកវិញ`);
                expect([back.app.readPickupJournal(), back.app.readCleanupJournal()], `ការហៅ ${call} ៖ A គ្មានកំណត់ត្រាសល់`).toEqual([[], []]);
                lab!.close();
            }
            expect(died).toBeGreaterThan(3);
        }, LONG);
    });

    /** A បិទក្រោយប្រវត្តិ/ធុងប្តូររួច តែមុន «យករួច» ប្តូរ ➜ ចំនួនខុស។ */
    const broken = async (title: string) => {
        for (let call = 1; call < 40; call++) {
            const a = await die(WORK[title], 'close-after', call), { keys, known } = pickupTruth(lab!);
            if (!a) break;
            if (JSON.stringify(pickupShown(lab!, known).keys) !== JSON.stringify(keys)) return a;
            lab!.close();
        }
        throw new Error(title + ' ៖ រកមិនឃើញការបិទកណ្តាលទីដែលធ្វើឲ្យចំនួនខុស');
    };
    const counted = () => Object.keys(day().pickedUpBarcodes || {}).sort();

    it(`${backend} · Reset ក្រោយពេល A បិទ ➜ ចំនួនដែល Reset ហើយមិនត្រឡប់មកវិញ`, async () => {
        const a = await broken('បិទ barcode មួយ');
        reset();
        await lab!.open('B');
        await lab!.run(HEALED_WITHIN);
        expect([counted(), day().packagesPickedUp, day().pickupResetEpoch]).toEqual([[], 0, 1]);
        await lab!.reopen(a);
        await lab!.run(HEALED_WITHIN);
        expect([counted(), day().packagesPickedUp]).toEqual([[], 0]);
    }, LONG);

    it(`${backend} · Reset មុន រួច A បិទ ហើយបាត់ ➜ បង្កាន់ដៃរបស់ A បញ្ជាក់ថាវាក្រោយ Reset ➜ រាប់បញ្ចូល`, async () => {
        const work = WORK['បិទ barcode មួយ'];
        let healed = 0;
        for (let call = 1; call < 40; call++) {
            const a = await die(work, 'close-after', call, async () => reset());
            if (!a) break;
            await lab!.open('B');
            await lab!.run(HEALED_WITHIN);
            const { known, ...truth } = pickupTruth(lab!), { sums: _sums, wanted: _wanted, ...shown } = pickupShown(lab!, known);
            expect(shown, `ការហៅ ${call}`).toEqual(truth);
            if (truth.keys.C1) healed++;
            lab!.close();
        }
        expect(healed).toBeGreaterThan(1);
    }, LONG);

    it(`${backend} · barcode បិទ គ្មានបង្កាន់ដៃ ៖ ថ្ងៃមិនធ្លាប់ Reset ➜ រាប់បញ្ចូល · ក្រោយ Reset ➜ មិនប៉ះ`, async () => {
        for (const wasReset of [false, true]) {
            lab = fromScene(await sceneOf(WORK['បើក barcode វិញ']), script, 1);
            const { pickedUpBarcodes: _keys, ...kept } = day();
            lab.shop().seed(`${ROOTS.pickup}/${LAB_DAY}`, { ...kept, packagesPickedUp: 0, pickedUpPhones: null, pickupResetEpoch: wasReset ? 1 : 0 });
            lab.shop().seed(`${ROOTS.history}/${ROW}/barcodes/0/pickupTransition`, null);
            await lab.open('B');
            await lab.run(HEALED_WITHIN);
            expect(counted(), wasReset ? 'ក្រោយ Reset' : 'មិនធ្លាប់ Reset').toEqual(wasReset ? [] : ['C1']);
            lab.close();
        }
    }, LONG);

    it(`${backend} · ធុងសំរាមហួសថ្ងៃ ៖ B បើកតែក្រោយ 31 ថ្ងៃ ➜ ចំនួនត្រូវមុនពេលលុបចោល`, async () => {
        for (const [title, wanted] of [['ដក barcode ដែលយករួច', []], ['លុបកញ្ចប់ដែលយករួចមួយ', ['C1']]] as [string, string[]][]) {
            if (title.startsWith('ដក')) await broken(title);
            else {
                lab = fromScene(await sceneOf(WORK[title]), script, 1);
                const { pickedUpBarcodes: _keys, ...kept } = day();
                lab.shop().seed(`${ROOTS.pickup}/${LAB_DAY}`, { ...kept, packagesPickedUp: 0, pickedUpPhones: null });
                const a = await lab.open('A');
                await lab.finish(a.start('A', (app) => WORK[title].run(app, lab!)));
                a.kill();
            }
            expect(counted(), title + ' ៖ មុន B បើក').not.toEqual(wanted);
            lab!.now += 31 * DAY;
            const b = await lab!.open('B');
            await lab!.run(6 * MINUTE);
            expect(rowsOf(lab!, ROOTS.trash).flatMap(barcodesOf).map((barcode) => barcode.code), title + ' ៖ ធុងសំរាមហួសថ្ងៃត្រូវលុបចោល').not.toContain('C1');
            expect(counted(), title).toEqual(wanted);
            expect(Object.values(day().pickedUpPhones || {}), title).toEqual(wanted.length ? [wanted.length] : []);
            expect(b.app.readPickupJournal()).toEqual([]);
            lab!.close();
        }
    }, LONG);

    it(`${backend} · A ដកចប់លុយ តែ «យករួច» មិនទាន់ប្តូរ · B ចុច ✖️ លុបជាអចិន្ត្រៃយ៍ភ្លាម ➜ ចំនួនត្រូវមុនពេលលុបចោល`, async () => {
        const work = WORK['ដក barcode ដែលយករួច'];
        lab = fromScene(await sceneOf(work), script, 1);
        const before = day(), a = await lab.open('A');
        await lab.finish(a.start('A', (app) => work.run(app, lab!)));
        a.kill();
        lab.shop().seed(`${ROOTS.pickup}/${LAB_DAY}`, { ...before, pickupRevision: day().pickupRevision });
        const b = await lab.open('B'), id = trashOf(lab);
        expect(counted()).toEqual(['C1']);
        await lab.finish(b.purge(id));
        expect(lab.shop().raw(`${ROOTS.trash}/${id}`) ?? null, 'ធុងសំរាម').toBeNull();
        expect([counted(), day().packagesPickedUp]).toEqual([[], 0]);
        agree(lab, '✖️');
    }, LONG);

    it(`${backend} · A បិទហើយបាត់ · B លុបភ្លាម · B ស្តារភ្លាម ➜ នៅតែរាប់ · A ត្រឡប់មកវិញគ្មានអ្វីសល់`, async () => {
        for (const wasReset of [false, true]) {
            let checked = 0;
            for (let call = 1; call < 40; call++) {
                const a = await die(WORK['បិទ barcode មួយ'], 'close-after', call, async () => { if (wasReset) reset(); });
                if (!a) break;
                if (!pickupTruth(lab!).keys.C1) { lab!.close(); continue; }
                const b = await lab!.open('B');
                await lab!.finish(b.start('B', (app) => app.deleteSingleItem(ROW)));
                await lab!.finish(b.start('B', (app) => restoreFirst(app, lab!)));
                await lab!.run(2 * MINUTE);
                expect(counted(), `ការហៅ ${call} Reset ${wasReset}`).toEqual(['C1']);
                const back = await lab!.reopen(a);
                await lab!.run(HEALED_WITHIN);
                expect(counted(), `ការហៅ ${call} Reset ${wasReset} ក្រោយ A ត្រឡប់`).toEqual(['C1']);
                expect(back.app.readPickupJournal(), `ការហៅ ${call} Reset ${wasReset}`).toEqual([]);
                checked++;
                lab!.close();
            }
            expect(checked).toBeGreaterThan(1);
        }
    }, LONG);

    it(`${backend} · A កំពុងធ្វើការលើបណ្តាញយឺត ➜ B មិនសរសេរអ្វីជំនួស A ឡើយ`, async () => {
        for (const title of ['បិទទាំងកញ្ចប់', 'បើក barcode វិញ', 'ដក barcode ដែលយករួច', 'ស្តារ barcode ដែលដកក្រោយយករួច']) {
            lab = fromScene(await sceneOf(WORK[title]), script, 1);
            await lab.open('B');
            const a = await lab.open('A');
            lab.delay = () => 2500;
            const before = lab.trace.length;
            await lab.finish(a.start('A', (app) => WORK[title].run(app, lab!)));
            await lab.run(MINUTE);
            const wrote = lab.trace.slice(before).filter((line) => / B /.test(line) && line.includes(ROOTS.pickup) && /(runTransaction|set|update|zoe_write)/.test(line));
            expect(wrote, title).toEqual([]);
            agree(lab, title);
            lab.close();
        }
    }, LONG);
}
