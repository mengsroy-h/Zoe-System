/**
 * ការព្រមាន «ចំនួនកញ្ចប់ថ្ងៃ … មិនត្រូវគ្នា» ៖ កែចំនួនដោយដៃ និងលុបអចិន្ត្រៃយ៍ ជាការងារធម្មតា ➜ គ្មានទូរស័ព្ទណាព្រមាន
 * (រួមទូរស័ព្ទដែលបើកក្រោយ) · កញ្ចប់ដែលបាត់ពិត ➜ នៅតែព្រមាន។ App ពិត លើ backend ទាំង ២ គ្មាន rules ឬ SQL ថ្មី។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, LAB_DAY, ROOTS, ShopLab, bundleApp } from './helpers/shop-lab';
import { scanIn } from './helpers/shop-scenes';

type App = Device['app'];
const MINUTE = 60_000, LONG = 60_000;
const script = bundleApp();
const values = (record: unknown) => Object.values(record || {}) as any[];

describe.each<Backend>(['firebase', 'supabase'])('%s', (backend) => {
    let lab: ShopLab;
    afterEach(() => lab?.close());

    const act = async (device: Device, name: string, run: (app: App) => unknown) => { await lab.finish(device.start(name, run)); await lab.run(5000); };
    const adjust = (cod: number, dod: number, count: number) => (app: App) => {
        const fields = { manualDateInput: LAB_DAY, manualCodChangeInput: cod, manualDodChangeInput: dod, manualCountChangeInput: count };
        for (const name of Object.keys(fields)) app.refTo(name)({ value: '', focus() {}, isConnected: true });
        app.openManualAdjustModal();
        for (const [name, value] of Object.entries(fields)) app.refTo(name)({ value: String(value), focus() {}, isConnected: true });
        return app.submitManualAdjustment();
    };
    const shop = async () => {
        lab = new ShopLab(backend, script, 7);
        lab.shop().seed('zoew_restore_policy/shop', { v: 1, mode: 'local', scope: backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a', branch: '', epoch: 1 });
        const phone = await lab.open('A');
        phone.disk.set('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/LAB/exec' }));
        for (const n of [1, 2, 3]) await act(phone, 'scan', (app) => scanIn(app, 'DN10000000' + n, '096000101' + n, '7', '2'));
        return phone;
    };
    const rowOf = (root: string, code: string) => values(lab.shop().raw(root)).find((row) => values(row.barcodes).some((barcode) => barcode.code === code))?.id;
    const warned = async () => {
        for (let turn = 0; turn < 25; turn++) await lab.run(MINUTE);
        await lab.open('C');
        for (let turn = 0; turn < 15; turn++) await lab.run(MINUTE);
        return lab.trace.filter((line) => line.includes(' toast ') && line.includes('មិនត្រូវគ្នា')).map((line) => line.split(' ')[1]);
    };
    const totals = () => { const day = lab.shop().raw(`${ROOTS.daily}/${LAB_DAY}`); return [day.codDollar, day.dodDollar, day.totalCount]; };
    const notes = () => Object.entries(lab.shop().raw(`${ROOTS.daily}/${LAB_DAY}/ded`) || {}).map(([id, note]: [string, any]) => [id.split('_')[0], note.back ? '+' : '-', note.cod, note.dod, note.count]).sort();

    it.each([[4, 0, 2, [['man', '+', 4, 0, 2]]], [-3, 1, -1, [['man', '+', 0, 1, 0], ['man', '-', 3, 0, 1]]], [5, 0, 0, [['man', '+', 5, 0, 0]]]])('កែដោយដៃ COD %i · DOD %i · ចំនួន %i ➜ លុយត្រូវ · មានត្រា · គ្មានការព្រមាន', async (cod, dod, count, wanted) => {
        const phone = await shop();
        await act(phone, 'adjust', adjust(cod, dod, count));
        expect(totals()).toEqual([21 + cod, 6 + dod, 3 + count]);
        expect(notes()).toEqual(wanted);
        expect(await warned()).toEqual([]);
        expect(totals()).toEqual([21 + cod, 6 + dod, 3 + count]);
    }, LONG);

    it('លុបកញ្ចប់មិនទាន់យក រួចលុបអចិន្ត្រៃយ៍ ➜ លុយនៅ · គ្មានការព្រមាន', async () => {
        const phone = await shop();
        await act(phone, 'delete', (app) => app.deleteSingleItem(rowOf(ROOTS.history, 'DN100000001')));
        await lab.finish(phone.purge(rowOf(ROOTS.trash, 'DN100000001')));
        expect(rowOf(ROOTS.trash, 'DN100000001')).toBeUndefined();
        expect(totals()).toEqual([21, 6, 3]);
        expect(await warned()).toEqual([]);
    }, LONG);

    it('ដក រួចលុបអចិន្ត្រៃយ៍ ➜ គ្មានត្រាចំនួន · គ្មានការព្រមាន', async () => {
        const phone = await shop();
        await act(phone, 'remove', (app) => app.removeSingleBarcode(rowOf(ROOTS.history, 'DN100000001'), 'DN100000001'));
        await lab.finish(phone.purge(rowOf(ROOTS.trash, 'DN100000001')));
        expect(notes().filter(([kind]) => kind === 'gone')).toEqual([]);
        expect(await warned()).toEqual([]);
    }, LONG);

    it('ទូរស័ព្ទបិទកណ្តាលការដក រួចទូរស័ព្ទផ្សេងលុបអចិន្ត្រៃយ៍ ➜ ដកចំនួនតែម្តង · គ្មានការព្រមាន', async () => {
        let halfway = 0;
        for (let call = 6; call <= 30; call++) {
            const phone = await shop(), other = await lab.open('B');
            lab.faults.push({ device: 'A', call, how: 'close-after' });
            phone.start('remove', (app) => app.removeSingleBarcode(rowOf(ROOTS.history, 'DN100000001'), 'DN100000001'));
            await lab.run(20_000);
            const id = rowOf(ROOTS.trash, 'DN100000001');
            if (!id || !phone.dead) { lab.close(); continue; }
            const deducted = !!lab.shop().raw(`${ROOTS.daily}/${LAB_DAY}/ded/${id}`), flagged = values(lab.shop().raw(`${ROOTS.trash}/${id}/barcodes`))[0]?.isDeducted === true;
            await lab.finish(other.purge(id));
            if (deducted && !flagged && !lab.shop().raw(`${ROOTS.trash}/${id}`)) halfway++;
            await lab.run(MINUTE);
            await lab.open('A');
            expect(await warned(), `បិទក្រោយការហៅទី ${call}`).toEqual([]);
            expect(totals(), `លុយក្រោយការហៅទី ${call}`).toEqual([14, 4, 2]);
            lab.close();
        }
        expect(halfway, 'លុបអចិន្ត្រៃយ៍ពេលលុយកាត់រួច តែកញ្ចប់មិនទាន់បោះត្រា').toBeGreaterThan(0);
    }, LONG);

    it('លុបអចិន្ត្រៃយ៍មិនបានសម្រេច រួចស្តារ ➜ ត្រាចំនួនត្រូវដក · គ្មានការព្រមាន', async () => {
        const phone = await shop();
        await act(phone, 'delete', (app) => app.deleteSingleItem(rowOf(ROOTS.history, 'DN100000001')));
        const id = rowOf(ROOTS.trash, 'DN100000001');
        lab.shop().seed(`${ROOTS.daily}/${LAB_DAY}/ded/gone_${id}`, { at: 1, cod: 0, dod: 0, count: 1 });
        await lab.run(3000);
        await lab.finish(phone.restore(id));
        await lab.run(3000);
        expect(rowOf(ROOTS.history, 'DN100000001')).toBeTruthy();
        expect(notes()).toEqual([]);
        expect(await warned()).toEqual([]);
    }, LONG);

    it('លុបអចិន្ត្រៃយ៍ដាច់កណ្តាល រួចទូរស័ព្ទផ្សេងស្តារហើយបិទ App ➜ ត្រាចំនួនចាស់ត្រូវដក · គ្មានការព្រមាន', async () => {
        let stale = 0;
        for (let call = 4; call <= 40; call += 2) {
            const phone = await shop();
            await act(phone, 'delete', (app) => app.deleteSingleItem(rowOf(ROOTS.history, 'DN100000001')));
            const id = rowOf(ROOTS.trash, 'DN100000001');
            lab.shop().seed(`${ROOTS.daily}/${LAB_DAY}/ded/gone_${id}`, { at: 1, cod: 0, dod: 0, count: 1 });
            const other = await lab.open('B');
            lab.faults.push({ device: 'B', call, how: 'close-after' });
            other.restore(id);
            await lab.run(20_000);
            if (!rowOf(ROOTS.trash, 'DN100000001') && notes().length) stale++;
            if (rowOf(ROOTS.trash, 'DN100000001')) { lab.close(); continue; }
            expect(await warned(), `បិទក្រោយការហៅទី ${call}`).toEqual([]);
            expect(notes(), `ត្រាចំនួនក្រោយការហៅទី ${call}`).toEqual([]);
            expect(totals(), `លុយក្រោយការហៅទី ${call}`).toEqual([21, 6, 3]);
            lab.close();
        }
        expect(stale, 'ត្រាចំនួននៅសល់ក្រោយស្តារ').toBeGreaterThan(0);
    }, LONG);

    it('កញ្ចប់បាត់ពិត ក្រោយកែដោយដៃ និងលុបអចិន្ត្រៃយ៍ ➜ នៅតែព្រមាន', async () => {
        const phone = await shop();
        await act(phone, 'adjust', adjust(4, 0, 2));
        await act(phone, 'delete', (app) => app.deleteSingleItem(rowOf(ROOTS.history, 'DN100000001')));
        await lab.finish(phone.purge(rowOf(ROOTS.trash, 'DN100000001')));
        lab.shop().seed(`${ROOTS.history}/${rowOf(ROOTS.history, 'DN100000002')}`, null);
        expect((await warned()).sort()).toEqual(['A', 'C']);
    }, LONG);
});
