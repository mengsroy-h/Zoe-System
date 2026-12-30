/**
 * ការងារ «យករួច» ដែលមិនទាន់ចប់ (Server បដិសេធកំណត់ត្រាលុយតាមថ្ងៃយក · នាឡិកាទូរស័ព្ទមិនទាន់ផ្ទៀង) ៖ ទូរស័ព្ទសាកម្តងទៀតតាមចង្វាក់
 * ⛔ មិនសរសេរ និងទាញបញ្ជីទាំងមូលជាប់ៗគ្នា (ពីមុន ៖ ការសរសេរនីមួយៗដាស់ការសាកបន្ទាប់ ➜ ~៣ ដងក្នុងមួយវិនាទី មិនឈប់)។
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
    const revision = () => lab.shop().raw(`${ROOTS.pickup}/${LAB_DAY}`)?.pickupRevision || 0;

    it('Server បដិសេធលុយតាមថ្ងៃយក ➜ សាកម្តងៗ មិនជាប់ៗគ្នា · Server ទទួលវិញ ➜ ចប់ដោយខ្លួនឯង', async () => {
        lab = new ShopLab(backend, script, 9);
        const shop = lab.shop() as any, judge = shop.judge.bind(shop);
        let refuse = false;
        shop.judge = (uid: string, after: unknown, at: string[]) => judge(uid, after, refuse && at[0] === ROOTS.collected ? ['zoew_refused_root'] : at);
        const phone = await lab.open('A'), other = await lab.open('B');
        for (const n of [1, 2]) await act(phone, 'scan', (app) => scanIn(app, 'PACE00000' + n, '096000101' + n, '7', '2'));
        await lab.run(5000);
        const row = values(shop.raw(ROOTS.history)).find((item) => values(item.barcodes).some((barcode) => barcode.code === 'PACE000001'));
        refuse = true;
        await act(phone, 'close', (app) => app.applyBarcodeCloseChange(row.id, 'PACE000001', true, { showModal: false }));
        await lab.run(MINUTE);
        expect(phone.app.readPickupJournal()).toHaveLength(1);
        const calls = callsOf('A'), heard = callsOf('B'), written = revision();
        await lab.run(10 * MINUTE);
        expect(callsOf('A') - calls, 'ការហៅ server របស់ A ក្នុង 10 នាទី').toBeLessThan(150);
        expect(callsOf('B') - heard, 'ការហៅ server របស់ B ក្នុង 10 នាទី').toBeLessThan(100);
        expect(revision() - written, 'ការសរសេរថ្ងៃយកដែលគ្មានអ្វីប្តូរ').toBe(0);
        refuse = false;
        await lab.run(8 * MINUTE);
        expect(phone.app.readPickupJournal()).toEqual([]);
        expect(Object.keys(shop.raw(`${ROOTS.pickup}/${LAB_DAY}`).pickedUpBarcodes)).toEqual(['PACE000001']);
        expect(Object.keys(shop.raw(`${ROOTS.collected}/${LAB_DAY}`))).toEqual(['PACE000001']);
        void other;
    }, LONG);
});
