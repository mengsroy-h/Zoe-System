/**
 * ទូរស័ព្ទពេញទំហំ ពេលមានការងារមិនទាន់ចប់៖
 * · Supabase៖ ពេលបើកវិញ ការសរសេរចាស់រក្សាទុកមិនបាន ➜ ផ្អាកការសរសេរបណ្តោះអាសន្ន ហើយ *បន្តដោយខ្លួនឯង* ពេលមានទំហំវិញ
 *   (ពីមុន ៖ ការផ្អាកនៅជាប់រហូតដល់បិទបើក App ➜ គ្រប់ការស្កេន/យក/ដកត្រូវបដិសេធ)។
 * · ការកែតម្លៃដែលទូរស័ព្ទផ្សេងទុកចោល ➜ សាកម្តងៗ (ពីមុន ៖ លើ Supabase ~1,200 ការហៅក្នុង 1 នាទី គ្មានទីបញ្ចប់)។
 * · កញ្ចប់ Sign រួចដែលបញ្ចូលពីបញ្ជី ZTO ហើយទូរស័ព្ទពេញទំហំមុនកត់ «យករួច» ➜ សាកម្តងក្នុង 1 នាទី (ពីមុន ៖ 8 ដងជាប់គ្នា អានប្រវត្តិ និងធុងសំរាមទាំងមូលរាល់ដង)។
 * App ពិត លើ backend ទាំងពីរ (`helpers/shop-lab.ts`)។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, LAB_DAY, LAB_NOW, ROOTS, ShopLab, bundleApp } from './helpers/shop-lab';
import { scanIn } from './helpers/shop-scenes';
import { randomDayScript } from './helpers/random-days';
import { ZtoWorld } from './helpers/zto-world';

const script = bundleApp(), ztoScript = randomDayScript(), MINUTE = 60_000, LONG = 60_000;

describe.each<Backend>(['firebase', 'supabase'])('%s', (backend) => {
    let lab: ShopLab;
    afterEach(() => lab?.close());
    const values = (record: unknown) => Object.values(record || {}) as any[];
    const act = async (device: Device, name: string, run: (app: Device['app']) => unknown) => { await lab.finish(device.start(name, run)); };
    const callsOf = (name: string) => lab.trace.filter((line) => new RegExp(`^\\d+ ${name} #\\d+ `).test(line)).length;
    const blocked = (device: Device) => device.app.firebaseState.fb.recoveryState?.(device.app.firebaseState.db)?.blocked || 0;
    const rowOf = (code: string) => values(lab.shop().raw(ROOTS.history)).find((item) => values(item.barcodes).some((barcode) => barcode.code === code));
    const editPrice = (app: Device['app'], id: string, code: string, cod: string, dod: string) => {
        const field = (name: string, value: string) => app.refTo(name)({ value, focus() {}, isConnected: true });
        field('editBcCodInput', ''); field('editBcDodInput', '');
        app.openEditBarcodePriceModal(id, code); field('editBcCodInput', cod); field('editBcDodInput', dod);
        return app.saveEditedBarcodePrice();
    };

    it('ពេញទំហំពេលបើកវិញ ➜ មានទំហំវិញ ការសរសេរដំណើរការដោយមិនបាច់បិទបើក', async () => {
        let held = 0;
        for (let call = 2; call <= 16; call++) {
            lab = new ShopLab(backend, script, 20 + call);
            let phone = await lab.open('A');
            await act(phone, 'scan', (app) => scanIn(app, 'ROOM000001', '0960001011', '7', '2'));
            await lab.run(5000);
            const row = rowOf('ROOM000001');
            lab.faults.push({ device: 'A', call, how: 'close-after' } as any);
            phone.start('remove', (app) => app.removeSingleBarcode(row.id, 'ROOM000001'));
            await lab.run(20_000);
            if (!phone.dead) phone.kill();
            lab.fullPhones.add('A');
            phone = await lab.open('A');
            await lab.run(MINUTE);
            held += blocked(phone) ? 1 : 0;
            lab.fullPhones.clear();
            await lab.run(8 * MINUTE);
            expect(blocked(phone), `បិទក្រោយការហៅទី ${call}`).toBe(0);
            await act(phone, 'scan', (app) => scanIn(app, 'ROOM000002', '0960001012', '5', '1'));
            await lab.run(5000);
            expect(rowOf('ROOM000002'), `ស្កេនក្រោយមានទំហំវិញ (ការហៅទី ${call})`).toBeTruthy();
            const day = lab.shop().raw(`${ROOTS.daily}/${LAB_DAY}`), kept = rowOf('ROOM000001') ? 1 : 0;
            expect([day.codDollar, day.dodDollar, day.totalCount], `លុយក្រោយការហៅទី ${call}`).toEqual([5 + 7 * kept, 1 + 2 * kept, 1 + kept]);
            lab.close();
        }
        if (backend === 'supabase') expect(held, 'យ៉ាងតិចមួយករណីត្រូវផ្អាកពេលពេញទំហំ').toBeGreaterThan(0);
    }, LONG);

    it('ការកែតម្លៃដែលទូរស័ព្ទផ្សេងទុកចោល ➜ ទូរស័ព្ទពេញទំហំមិនសាកជាប់ៗគ្នា', async () => {
        let left = 0;
        for (let call = 2; call <= 8; call++) {
            lab = new ShopLab(backend, script, 40 + call);
            const other = await lab.open('A');
            await lab.open('B');
            await act(other, 'scan', (app) => scanIn(app, 'EDIT000001', '0960001011', '7', '2'));
            await lab.run(5000);
            const row = rowOf('EDIT000001');
            lab.faults.push({ device: 'A', call, how: 'close-after' } as any);
            other.start('price', (app) => editPrice(app, row.id, 'EDIT000001', '12', '3'));
            await lab.run(20_000);
            if (!other.dead) other.kill();
            lab.fullPhones.add('B');
            left += rowOf('EDIT000001').pricePending ? 1 : 0;
            await lab.run(2 * MINUTE);
            const calls = callsOf('B');
            await act(await lab.open('C'), 'scan', (app) => scanIn(app, 'EDIT000002', '0960001012', '5', '1'));
            await lab.run(10 * MINUTE);
            expect(callsOf('B') - calls, `ការហៅ server ក្នុង 10 នាទី (A បិទក្រោយការហៅទី ${call})`).toBeLessThan(150);
            lab.fullPhones.clear();
            await lab.run(8 * MINUTE);
            const day = lab.shop().raw(`${ROOTS.daily}/${LAB_DAY}`), now = values(rowOf('EDIT000001').barcodes)[0];
            expect([day.codDollar, day.dodDollar], `លុយថ្ងៃ = តម្លៃលើ barcode (ការហៅទី ${call})`).toEqual([now.cod + 5, now.dod + 1]);
            expect(rowOf('EDIT000001').pricePending?.phase ?? 'settled', `ការកែចប់ (ការហៅទី ${call})`).toBe('settled');
            lab.close();
        }
        expect(left, 'ការកែដែលទូរស័ព្ទ A ទុកចោល').toBeGreaterThan(3);
    }, LONG);

    it('បញ្ជី ZTO ៖ ពេញទំហំមុនកត់ «យករួច» ➜ មិនអានប្រវត្តិទាំងមូលជាប់ៗគ្នា · មានទំហំវិញ ➜ រាប់ម្តងគត់', async () => {
        lab = new ShopLab(backend, ztoScript, 7);
        const zto = new ZtoWorld(lab), phone = await lab.open('A'), shop = lab.shop(), now = LAB_NOW + lab.now;
        await zto.arm(phone, 'cookie');
        zto.arrive('LIST000001', '0960001011', 7, 2, now - 200 * MINUTE);
        zto.scan('LIST000001', 'sign', now - 180 * MINUTE);
        await act(phone, 'pull', (app) => {
            for (const name of ['ztoListSyncFrom', 'ztoListSyncTo']) app.refTo(name)({ value: LAB_DAY, focus() {}, isConnected: true });
            return app.runZtoListSyncPreview();
        });
        phone.start('import', (app) => app.importZtoListRows());
        const book = () => shop.raw(`${ROOTS.pickup}/${LAB_DAY}`), paid = () => shop.raw(`${ROOTS.collected}/${LAB_DAY}`)?.LIST000001;
        for (let turn = 0; turn < 3000 && !paid(); turn++) await lab.run(5);
        // Supabase កត់លុយ និង «យករួច» ក្នុង transaction តែមួយ ➜ គ្មានចន្លោះនេះទេ
        expect([paid(), book().packagesPickedUp]).toEqual([{ c: 7, d: 2 }, backend === 'supabase' ? 1 : 0]);
        lab.fullPhones.add('A');
        const other = await lab.open('B');
        await zto.arm(other, 'cookie');
        const cleaned = () => values(shop.raw(ROOTS.trash)).map((row) => row.trashReason);
        for (let turn = 0; turn < 300 && !cleaned().length; turn++) await lab.run(1000);
        expect(cleaned(), 'B សម្អាតកញ្ចប់បិទលើស 2 ម៉ោង រួចបិទ App').toEqual(['pickup']);
        other.kill();
        const from = lab.trace.length, whole = / A #\d+ rest zoew_(scan_history|recently_deleted)_cod_dod$/;
        await lab.run(10 * MINUTE);
        expect(lab.trace.slice(from).filter((line) => whole.test(line)).length, 'A អានបញ្ជីទាំងមូលក្នុង 10 នាទី').toBeLessThanOrEqual(80);
        lab.fullPhones.clear();
        await lab.run(5 * MINUTE);
        const day = shop.raw(`${ROOTS.daily}/${LAB_DAY}`);
        expect([book().packagesPickedUp, book().pickedUpBarcodes], 'មានទំហំវិញ ➜ «យករួច»').toEqual([1, { LIST000001: '0960001011' }]);
        expect([day.codDollar, day.dodDollar, day.totalCount]).toEqual([7, 2, 1]);
        expect([...phone.disk.values()].some((value) => value.includes('collected-pending')), 'ភស្តុតាងស្កេនចប់').toBe(false);
    }, LONG);
});
