/**
 * 🔬 ស្តារ barcode ដែលយករួច ខណៈឧបករណ៍ផ្សេងលុបកញ្ចប់នោះ ៖ នៅចន្លោះ «ដកចេញពីប្រវត្តិ» និង «ចូលធុងសំរាម» កញ្ចប់មិននៅកន្លែងណាសោះ។
 * key ក្នុង `zoew_barcode_registry` ប្រាប់ថា barcode នៅមាន ➜ «យករួច» រក្សាទុករហូតដល់កញ្ចប់ចូលធុងសំរាម។
 */
import { describe, expect, it } from 'vitest';
import { type Backend, bundleApp } from './helpers/shop-lab';
import { fromScene, prepareScene, ROW, TASKS } from './helpers/shop-scenes';

const CALLS = [9, 10, 11, 12, 14, 16, 17], WAITS = [150, 200, 300, 350, 400];

describe('ស្តារ ខណៈឧបករណ៍ផ្សេងលុបកញ្ចប់ដដែល ➜ «យករួច» គ្រប់', () => {
    it.each<Backend>(['firebase', 'supabase'])('%s', async (backend) => {
        const app = bundleApp(), scene = await prepareScene(backend, TASKS.restore, 'ដក barcode ដែលយករួច', app), short: string[] = [];
        let deleted = 0;
        for (const call of CALLS) for (const wait of WAITS) {
            const lab = fromScene(scene, app, call * 7 + wait), restorer = await lab.open('B'), closer = await lab.open('A'), deleter = await lab.open('C');
            lab.faults = [{ device: 'B', call, how: 'meanwhile', meanwhile: () => {
                closer.start('close', (shop) => shop.applyBarcodeCloseChange(ROW, 'C1', true, { showModal: false }));
                lab.later(wait, () => { deleter.start('delete', (shop) => shop.deleteSingleItem(ROW)); });
            } }];
            await lab.finish(scene.start(restorer));
            await lab.run(400000);
            const books = lab.books();
            expect([...books.history, ...books.trash].sort()).toEqual(['C1', 'C2']);
            if (books.trash.length === 2) deleted++;
            if (books.pickup.join() !== 'C1' || books.picked !== 1) short.push(`ការហៅ ${call} · ${wait} ms`);
            lab.close();
        }
        expect(short).toEqual([]);
        expect(deleted).toBeGreaterThan(CALLS.length * 2);
    }, 120_000);
});
