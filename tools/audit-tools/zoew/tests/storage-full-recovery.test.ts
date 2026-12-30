/**
 * ទូរស័ព្ទពេញទំហំ ពេលមានការងារមិនទាន់ចប់៖
 * · Supabase៖ ពេលបើកវិញ ការសរសេរចាស់រក្សាទុកមិនបាន ➜ ផ្អាកការសរសេរបណ្តោះអាសន្ន ហើយ *បន្តដោយខ្លួនឯង* ពេលមានទំហំវិញ
 *   (ពីមុន ៖ ការផ្អាកនៅជាប់រហូតដល់បិទបើក App ➜ គ្រប់ការស្កេន/យក/ដកត្រូវបដិសេធ)។
 * · ការកែតម្លៃដែលទូរស័ព្ទផ្សេងទុកចោល ➜ សាកម្តងៗ (ពីមុន ៖ លើ Supabase ~1,200 ការហៅក្នុង 1 នាទី គ្មានទីបញ្ចប់)។
 * App ពិត លើ backend ទាំងពីរ (`helpers/shop-lab.ts`)។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, LAB_DAY, ROOTS, ShopLab, bundleApp } from './helpers/shop-lab';
import { scanIn } from './helpers/shop-scenes';

const script = bundleApp(), MINUTE = 60_000, LONG = 60_000;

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
});
