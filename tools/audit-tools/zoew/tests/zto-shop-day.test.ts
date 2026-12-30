/**
 * មួយថ្ងៃធម្មតារបស់ហាងដែលភ្ជាប់ ZTO ៖ App ពិត + Function Netlify ពិត (`helpers/zto-world.ts`) · 3 ទូរស័ព្ទ · Palm និង Cookie · backend ទាំងពីរ។
 *   Sign នៅ ZTO ➜ បិទដោយខ្លួនឯង · ស្កេនត្រឡប់/ផ្ញើចេញ/ខុសទីតាំង ➜ ធុងសំរាមមានត្រាត្រូវប្រភេទ ហើយដកលុយម្តង ·
 *   បិទលើ ZoeW តែ ZTO មិនទាន់ Sign ➜ នៅក្នុងបារំលឹករហូតដល់ Sign · Cleanup និងស្តារ តាម Mode · «ជិតត្រឡប់» ➜ ផុតថ្ងៃ ➜ ធុង។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, ENTRY, LAB_DAY, LAB_NOW, ROOTS, ShopLab, bundleApp } from './helpers/shop-lab';
import { scanIn } from './helpers/shop-scenes';
import { ZTO_ENTRY, ZTO_SITE, ZtoWorld } from './helpers/zto-world';

const script = bundleApp(undefined, ENTRY + ZTO_ENTRY), MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, LONG = 90_000;
const modes = (['firebase', 'supabase'] as Backend[]).flatMap((backend) => (['palm', 'cookie'] as const).map((mode) => [backend, mode] as const));
const values = (record: unknown) => Object.values(record || {}).filter(Boolean) as any[];

describe.each(modes)('%s · %s', (backend, mode) => {
    let lab: ShopLab, zto: ZtoWorld, phones: Device[];
    afterEach(() => lab?.close());
    const code = (n: number) => 'KH' + String(20000000 + n);
    const act = async (device: Device, name: string, run: (app: Device['app']) => unknown) => { await lab.finish(device.start(name, run)); zto.backToList(device); };
    const now = () => LAB_NOW + lab.now;
    const money = (day = LAB_DAY) => { const book = lab.shop().raw(`${ROOTS.daily}/${day}`); return [book.codDollar, book.dodDollar, book.totalCount]; };
    const rowOf = (n: number, root: 'history' | 'trash') => values(lab.shop().raw(ROOTS[root])).find((row) => values(row.barcodes).some((one) => one.code === code(n)));
    const parcelOf = (n: number, root: 'history' | 'trash') => values(rowOf(n, root)?.barcodes).find((one) => one.code === code(n));
    const bar = () => phones.map((phone) => phone.app.ztoStatusPendingList().map((one: any) => one.code).sort());
    async function open(parcels: number) {
        lab = new ShopLab(backend, script, 7);
        zto = new ZtoWorld(lab);
        lab.shop().seed('zoew_restore_policy/shop', { v: 1, mode, scope: backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a', branch: ZTO_SITE, epoch: 1 });
        phones = [];
        for (const name of ['A', 'B', 'C']) { const phone = await lab.open(name); await zto.arm(phone, mode); phones.push(phone); }
        for (let n = 1; n <= parcels; n++) {
            zto.arrive(code(n), '09600010' + (10 + n), 10 + n, 1, now() - HOUR);
            await act(phones[n % 3], 'scan', (app) => scanIn(app, code(n), '09600010' + (10 + n), String(10 + n), '1'));
        }
        await lab.run(5000);
    }
    const close = (n: number) => act(phones[0], 'close', (app) => app.applyBarcodeCloseChange(rowOf(n, 'history').id, code(n), true, { showModal: false }));
    const restore = (phone: Device, n: number) => act(phone, 'restore', (app) => { app.uiState.pendingRestoreId = rowOf(n, 'trash').id; return app.executeRestoreItem(); });
    const label = (n: number) => phones.map((phone) => phone.app.trashDisplayReasonOf(phone.app.dataState.deletedItems.find((row: any) => row.id === rowOf(n, 'trash').id)));

    it('Sign ➜ បិទតែម្តងលើគ្រប់ទូរស័ព្ទ · ត្រឡប់/ផ្ញើចេញ/ខុសទីតាំង ➜ ធុងមានត្រា ដកលុយម្តង · Cleanup ក្រោយ 2 ម៉ោង មិនអាចស្តារ', async () => {
        await open(5);
        expect(money()).toEqual([65, 5, 5]);
        await lab.run(3 * MINUTE);
        zto.scan(code(1), 'sign'); const signed = now();
        zto.scan(code(2), 'return'); const back = now();
        zto.scan(code(3), 'send');
        zto.scan(code(4), 'misplaced'); lab.now += 1000; zto.scan(code(4), 'send');
        await lab.run(75 * MINUTE);
        const second = (at: number) => Math.floor(at / 1000) * 1000;
        expect(parcelOf(1, 'history')).toMatchObject({ isClosed: true });
        expect(Math.abs((parcelOf(1, 'history').ztoSignedAt || signed) - signed)).toBeLessThan(mode === 'palm' ? 1000 : 75 * MINUTE);
        expect(rowOf(2, 'trash')).toMatchObject({ trashReason: 'returned' });
        expect(parcelOf(2, 'trash').ztoReturnedAt).toBe(second(back));
        expect(parcelOf(3, 'trash')).toMatchObject({ ztoSentOutAt: expect.any(Number) });
        expect(parcelOf(4, 'trash')).toMatchObject({ ztoMisplacedAt: expect.any(Number) });
        expect([label(2), label(3), label(4)]).toEqual([['returned', 'returned', 'returned'], ['sent', 'sent', 'sent'], ['misplaced', 'misplaced', 'misplaced']]);
        expect(money(), 'តែកញ្ចប់ 2 · 3 · 4 ដែលចេញពីហាង ដកម្តងក្នុងមួយកញ្ចប់').toEqual([26, 2, 2]);
        expect(lab.shop().raw(`${ROOTS.pickup}/${LAB_DAY}`)).toMatchObject({ packagesPickedUp: 1, pickedUpBarcodes: { [code(1)]: '0960001011' } });
        expect(parcelOf(5, 'history')).toMatchObject({ isClosed: false });
        expect(bar()).toEqual([[], [], []]);
        await lab.run(2 * HOUR);
        expect(rowOf(1, 'trash')).toMatchObject({ trashReason: 'pickup', restoreBlocked: true });
        expect(money(), 'Cleanup ក្រោយយក មិនប៉ះលុយ').toEqual([26, 2, 2]);
        await restore(phones[1], 1); await restore(phones[2], 2);
        await lab.run(MINUTE);
        expect([rowOf(1, 'history'), rowOf(2, 'history')], 'Sign ឬត្រឡប់រួច ➜ មិនអាចស្តារ').toEqual([undefined, undefined]);
        expect(money()).toEqual([26, 2, 2]);
    }, LONG);

    it('បិទលើ ZoeW តែ ZTO មិនទាន់ Sign ➜ បារំលឹកលើគ្រប់ទូរស័ព្ទ · Cleanup និងស្តារតាម Mode · Sign ➜ បាត់ពីបារ', async () => {
        await open(2);
        await close(1);
        await lab.run(20 * MINUTE);
        expect(bar()).toEqual([[code(1)], [code(1)], [code(1)]]);
        await lab.run(3 * HOUR);
        if (mode === 'palm') {
            expect(rowOf(1, 'trash'), 'Palm ៖ មិន Cleanup មុន ZTO Sign').toBeUndefined();
        } else {
            expect(rowOf(1, 'trash')).toMatchObject({ trashReason: 'pickup' });
            expect(bar(), 'Cookie ៖ នៅរំលឹក ទោះចូលធុងហើយ').toEqual([[code(1)], [code(1)], [code(1)]]);
            await restore(phones[1], 1);
            await lab.run(MINUTE);
            expect(parcelOf(1, 'history'), 'Cookie ៖ ZTO មិនទាន់ Sign ➜ ស្តារបាន').toMatchObject({ code: code(1) });
            expect(rowOf(1, 'trash')).toBeUndefined();
            await lab.run(3 * HOUR);
        }
        expect(money()).toEqual([23, 2, 2]);
        zto.scan(code(1), 'sign');
        await lab.run(3 * HOUR);
        expect(bar()).toEqual([[], [], []]);
        const cleaned = rowOf(1, 'trash');
        expect(cleaned).toMatchObject({ trashReason: 'pickup', restoreBlocked: true });
        await restore(phones[2], 1);
        await lab.run(MINUTE);
        expect(rowOf(1, 'history'), 'Sign រួច ➜ មិនអាចស្តារ').toBeUndefined();
        expect(money()).toEqual([23, 2, 2]);
    }, LONG);

    it('គ្មានអ្នកយក ➜ «ជិតត្រឡប់» លើគ្រប់ទូរស័ព្ទ ➜ ផុតថ្ងៃ ចូលធុង «ត្រឡប់» ដកលុយម្តង', async () => {
        await open(2);
        const hold = mode === 'palm' ? 10 : 7; // Palm ប្រាប់ថាកញ្ចប់មកពីចិន ➜ 10 ថ្ងៃ · Cookie គ្មានប្រភព ➜ 7 ថ្ងៃ
        const near = () => phones.map((phone) => phone.app.nearExpiryView(phone.app.dataState.scanHistory, now(), false).packages);
        expect(near()).toEqual([0, 0, 0]);
        lab.now += hold * DAY - 6 * HOUR; await lab.run(5 * MINUTE);
        expect(near(), 'នៅសល់មិនដល់មួយថ្ងៃ').toEqual([2, 2, 2]);
        lab.now += 8 * HOUR; await lab.run(20 * MINUTE);
        expect([rowOf(1, 'trash'), rowOf(2, 'trash')].map((row) => row?.trashReason)).toEqual(['returned', 'returned']);
        expect(parcelOf(1, 'trash').ztoReturnedAt, 'ផុតថ្ងៃ ≠ ស្កេនត្រឡប់នៅ ZTO').toBeUndefined();
        expect(near()).toEqual([0, 0, 0]);
        expect(money()).toEqual([0, 0, 0]);
    }, LONG);

    it('ហាងបិទ 4 ថ្ងៃ ហើយ ZTO ស្កេនត្រឡប់ពេលនោះ ➜ ចូលធុងមានត្រា ពេលបើកវិញ ទោះការអានបញ្ជីត្រឡប់លើកដំបូងបរាជ័យ', async () => {
        await open(6);
        await lab.run(5 * MINUTE);
        for (const phone of phones) phone.kill();
        lab.now += 20 * HOUR; zto.scan(code(1), 'return'); const back = now();
        zto.scan(code(2), 'send'); for (const n of [4, 5, 6]) zto.scan(code(n), 'return');
        lab.now += DAY; for (const n of [4, 5, 6]) zto.scan(code(n), 'arrive');
        lab.now += HOUR; zto.scan(code(6), 'misplaced');
        lab.now += HOUR; zto.scan(code(5), 'send'); zto.scan(code(6), 'send'); const left = now();
        lab.now += 2 * DAY + 2 * HOUR;
        const web = lab.web!, refused: Record<string, number> = {};
        lab.web = (device, url, init) => /[?&](returned|sent)=1/.test(url.search) && (refused[device.name] = (refused[device.name] || 0) + 1) <= 2 ? Promise.resolve(new Response('{}', { status: 503 })) : web(device, url, init);
        for (const name of ['A', 'B', 'C']) { const phone = await lab.open(name); await zto.arm(phone, mode); phones['ABC'.indexOf(name)] = phone; }
        await lab.run(3 * HOUR);
        expect(Object.values(refused).some((times) => times > 2), 'ទូរស័ព្ទណាមួយសាកម្តងទៀតក្រោយបរាជ័យ').toBe(mode === 'cookie');
        expect([rowOf(1, 'trash')?.trashReason, rowOf(2, 'trash')?.trashReason, rowOf(3, 'trash')?.trashReason]).toEqual(['returned', 'returned', undefined]);
        expect(parcelOf(4, 'history'), 'ត្រឡប់ហើយមកដល់វិញ ➜ នៅហាង').toMatchObject({ isClosed: false });
        expect(parcelOf(1, 'trash').ztoReturnedAt).toBe(Math.floor(back / 1000) * 1000);
        expect(parcelOf(2, 'trash')).toMatchObject({ ztoSentOutAt: expect.any(Number) });
        expect([rowOf(5, 'trash')?.trashReason, rowOf(6, 'trash')?.trashReason], 'ត្រឡប់ ➜ មកដល់វិញ ➜ ផ្ញើចេញ ៖ លែងនៅហាង').toEqual(['returned', 'returned']);
        expect(parcelOf(5, 'trash')).toMatchObject({ ztoSentOutAt: Math.floor(left / 1000) * 1000 });
        expect(parcelOf(6, 'trash')).toMatchObject({ ztoMisplacedAt: expect.any(Number) });
        expect(money(), 'ដកម្តងក្នុងមួយកញ្ចប់').toEqual([27, 2, 2]);
    }, LONG);

    it('ការស្តារដាច់កណ្តាល ➜ ទូរស័ព្ទផ្សេងសួរភស្តុតាងម្តងៗ មិនជាប់ៗគ្នា', async () => {
        await open(2);
        const row = rowOf(1, 'history').id;
        await act(phones[0], 'remove', (app) => app.removeSingleBarcode(row, code(1)));
        await lab.run(MINUTE);
        const target = rowOf(1, 'trash').id, job = phones[0].start('restore', (app) => { app.uiState.pendingRestoreId = target; return app.executeRestoreItem(); });
        for (let turn = 0; turn < 400 && !lab.shop().raw(`${ROOTS.trash}/${target}`)?.restoreClaim; turn++) await lab.run(20);
        expect(lab.shop().raw(`${ROOTS.trash}/${target}`)?.restoreClaim, 'ការស្តារចាប់ផ្តើមហើយ មិនទាន់ចប់').toBeTruthy();
        phones[0].kill();
        void job;
        const asked = () => lab.trace.filter((line) => line.includes('web zto-restore-proof')).length;
        const before = asked();
        await lab.run(5 * MINUTE);
        expect(asked() - before, 'ការហៅ Function ក្នុង 5 នាទីដំបូង').toBeLessThan(40);
        const early = asked();
        await lab.run(20 * MINUTE);
        expect(asked() - early, 'ការហៅ Function ក្នុង 20 នាទីបន្ទាប់').toBeLessThan(40);
    }, LONG);
});
