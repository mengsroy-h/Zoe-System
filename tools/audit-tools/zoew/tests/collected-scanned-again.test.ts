/**
 * លេខដដែលស្កេនម្តងទៀតក្រោយលុបអចិន្ត្រៃយ៍ ៖ «ចំណូលតាមថ្ងៃយក» នៃថ្ងៃមុន ជារបស់ការស្កេនមុន ➜ គ្មានការងារណាលើការស្កេនថ្មីប៉ះវាឡើយ
 * (ទុកចោល · បិទ · កែតម្លៃ · បើកវិញ · ដក · លុប · Cleanup)។ App ពិត លើ backend ទាំង ២។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, ENTRY, LAB_DAY, ROOTS, ShopLab, bundleApp } from './helpers/shop-lab';
import { scanIn } from './helpers/shop-scenes';

type App = Device['app'];
const MINUTE = 60_000, HOUR = 60 * MINUTE, LONG = 60_000, CODE = 'SA100000001', NEXT_DAY = '2026-09-21';
const script = bundleApp(undefined, `${ENTRY} export { closeModal } from './src/ui/modal';`);
const values = (record: unknown) => Object.values(record || {}) as any[];

describe.each<Backend>(['firebase', 'supabase'])('%s', (backend) => {
    let lab: ShopLab;
    afterEach(() => lab?.close());

    const act = async (device: Device, name: string, run: (app: App) => unknown) => { await lab.finish(device.start(name, run)); await lab.run(5000); };
    const rowOf = (root: string) => values(lab.shop().raw(root)).find((row) => values(row.barcodes).some((barcode) => barcode.code === CODE))?.id;
    const paid = () => Object.fromEntries(Object.entries(lab.shop().raw(ROOTS.collected) || {}).filter(([, day]) => (day as any)?.[CODE]).map(([day, leaves]) => [day, [(leaves as any)[CODE].c, (leaves as any)[CODE].d]]));
    const setClosed = (closed: boolean) => (app: App) => app.applyBarcodeCloseChange(rowOf(ROOTS.history), CODE, closed, { showModal: false });
    const price = (cod: string, dod: string) => (app: App) => {
        const type = (fields: Record<string, string>) => { for (const [name, value] of Object.entries(fields)) app.refTo(name)({ value, focus() {}, isConnected: true }); };
        type({ editBcCodInput: '', editBcDodInput: '' });
        app.openEditBarcodePriceModal(rowOf(ROOTS.history), CODE);
        type({ editBcCodInput: cod, editBcDodInput: dod });
        return app.saveEditedBarcodePrice();
    };
    /** ថ្ងៃទី ១ ៖ ស្កេន 7/2 ➜ បិទ ➜ លុប ➜ លុបអចិន្ត្រៃយ៍ · ថ្ងៃទី ២ ៖ ស្កេនលេខដដែល 11/3។ */
    const scannedAgain = async () => {
        lab = new ShopLab(backend, script, 7);
        lab.shop().seed('zoew_restore_policy/shop', { v: 1, mode: 'local', scope: backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a', branch: '', epoch: 1 });
        const phone = await lab.open('A');
        await lab.open('B');
        await act(phone, 'scan', (app) => scanIn(app, CODE, '0960001011', '7', '2'));
        await act(phone, 'close', setClosed(true));
        await act(phone, 'delete', (app) => app.deleteSingleItem(rowOf(ROOTS.history)));
        await lab.finish(phone.purge(rowOf(ROOTS.trash)));
        phone.app.closeModal('recentlyDeletedModal');
        expect(paid()).toEqual({ [LAB_DAY]: [7, 2] });
        lab.now += 24 * HOUR;
        await lab.run(3 * MINUTE);
        await act(phone, 'scan', (app) => scanIn(app, CODE, '0960001012', '11', '3'));
        expect(rowOf(ROOTS.history)).toBeTruthy();
        return phone;
    };
    const settle = async () => { for (let turn = 0; turn < 20; turn++) await lab.run(MINUTE); };

    it('នៅបើក ➜ លុយថ្ងៃមុននៅដដែល', async () => {
        await scannedAgain();
        await settle();
        expect(paid()).toEqual({ [LAB_DAY]: [7, 2] });
    }, LONG);

    it('បិទ · កែតម្លៃ · បើកវិញ · បិទម្តងទៀត ➜ ប្តូរតែថ្ងៃថ្មី', async () => {
        const phone = await scannedAgain();
        await act(phone, 'close', setClosed(true));
        expect(paid()).toEqual({ [LAB_DAY]: [7, 2], [NEXT_DAY]: [11, 3] });
        await act(phone, 'price', price('13', '1'));
        expect(paid()).toEqual({ [LAB_DAY]: [7, 2], [NEXT_DAY]: [13, 1] });
        await act(phone, 'open', setClosed(false));
        expect(paid()).toEqual({ [LAB_DAY]: [7, 2] });
        await act(phone, 'toggle', (app) => app.toggleCloseStatus(rowOf(ROOTS.history)));
        await settle();
        expect(paid()).toEqual({ [LAB_DAY]: [7, 2], [NEXT_DAY]: [13, 1] });
    }, LONG);

    it.each([['នៅបើក', false], ['បិទរួច', true]])('ដក %s រួចស្តារ ➜ លុយថ្ងៃមុននៅដដែល', async (_title, closed) => {
        const phone = await scannedAgain(), kept = { [LAB_DAY]: [7, 2] };
        if (closed) await act(phone, 'close', setClosed(true));
        await act(phone, 'remove', (app) => app.removeSingleBarcode(rowOf(ROOTS.history), CODE));
        expect(paid()).toEqual(kept);
        await lab.finish(phone.restore(rowOf(ROOTS.trash)));
        await settle();
        expect(paid()).toEqual(closed ? { ...kept, [NEXT_DAY]: [11, 3] } : kept);
    }, LONG);

    it('មិនមកយកហួសថ្ងៃ ➜ Cleanup ចូលធុង «ត្រឡប់» ➜ លុយថ្ងៃមុននៅដដែល', async () => {
        await scannedAgain();
        lab.now += 3 * 24 * HOUR;
        const id = rowOf(ROOTS.history), slot = Object.keys(lab.shop().raw(`${ROOTS.history}/${id}/barcodes`))[0];
        const phone = await lab.open('C');
        await act(phone, 'returned', (app) => app.claimAndCleanupItem(id, 'abandon', { codes: [lab.shop().raw(`${ROOTS.history}/${id}/barcodes/${slot}/code`)] }));
        await settle();
        expect(rowOf(ROOTS.trash)).toBeTruthy();
        expect(paid()).toEqual({ [LAB_DAY]: [7, 2] });
    }, LONG);

    it('ស្កេនម្តងទៀតក្នុងថ្ងៃតែមួយ ៖ បើក · បិទ · ដក ➜ គ្មានសារ «ចំនួនមិនត្រូវគ្នា» ហើយ «យករួច» តាមកញ្ចប់ថ្មី', async () => {
        lab = new ShopLab(backend, script, 7);
        lab.shop().seed('zoew_restore_policy/shop', { v: 1, mode: 'local', scope: backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a', branch: '', epoch: 1 });
        const phone = await lab.open('A'), alarms = () => lab.trace.filter((line) => line.includes(' toast ') && line.includes('មិនត្រូវគ្នា'));
        const picked = () => Object.keys(lab.shop().raw(`${ROOTS.pickup}/${LAB_DAY}`)?.pickedUpBarcodes || {});
        await act(phone, 'scan', (app) => scanIn(app, CODE, '0960001011', '7', '2'));
        await act(phone, 'close', setClosed(true));
        await act(phone, 'delete', (app) => app.deleteSingleItem(rowOf(ROOTS.history)));
        await lab.finish(phone.purge(rowOf(ROOTS.trash)));
        phone.app.closeModal('recentlyDeletedModal');
        await act(phone, 'scan', (app) => scanIn(app, CODE, '0960001012', '11', '3'));
        await settle();
        await settle();
        expect(alarms()).toEqual([]);
        await act(phone, 'close', setClosed(true));
        await settle();
        expect([alarms(), picked()]).toEqual([[], [CODE]]);
        await act(phone, 'remove', (app) => app.removeSingleBarcode(rowOf(ROOTS.history), CODE));
        await settle();
        expect([alarms(), picked()]).toEqual([[], []]);
    }, LONG);
});
