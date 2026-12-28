/**
 * ការស្តារពីធុងសំរាម ពេលមានរឿងរំខាននៅ «គ្រប់» ការហៅ server ៖
 *   · អ៊ីនធឺណិតដាច់ មុន ឬក្រោយ server ទទួល
 *   · App បិទ មុន ឬក្រោយ server ទទួល ➜ បើកវិញលើទិន្នន័យទូរស័ព្ទដដែល
 *   · ប្តូរហាង (project) ឬប្តូរគណនី កណ្តាលទី ➜ ត្រឡប់មកវិញ
 *   · ឧបករណ៍ទី 2 ស្តារកញ្ចប់ដដែលព្រមគ្នា ឬបន្តការស្តារដែលឧបករណ៍ទី 1 ទុកចោល
 *   · លេខទូរស័ព្ទរបស់កញ្ចប់គោលដៅប្តូរ
 * លក្ខខណ្ឌ ៖ ប្រាក់ត្រឡប់តែម្តង · barcode នៅកន្លែងតែមួយ · «យករួច» ត្រូវ · ហាងផ្សេងមិនប៉ះ · ចុងក្រោយស្តារចប់។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, type Fault, type FaultKind, ROOTS, type ShopLab, bundleApp } from './shop-lab';
import { type Prepared, RESTORE_SCENES, finishRestore, fromScene, must, prepareScene } from './shop-scenes';

const HOW: Record<Exclude<FaultKind, 'meanwhile'>, string> = {
    'cut-before': 'អ៊ីនធឺណិតដាច់មុន Server ទទួល', 'cut-after': 'អ៊ីនធឺណិតដាច់ក្រោយ Server ទទួល',
    'close-before': 'App បិទមុន Server ទទួល', 'close-after': 'App បិទក្រោយ Server ទទួល',
    project: 'ប្តូរហាងកណ្តាលទី', account: 'ប្តូរគណនីកណ្តាលទី'
};

/** រាល់តេស្តរត់កញ្ចប់ពេញម្តងក្នុងមួយការហៅ server ➜ ម៉ាស៊ីន CI យឺតត្រូវការពេលច្រើនជាងលំនាំដើម។ */
const LONG = 120_000;

export function restoreInterruptions(backend: Backend) {
    const script = bundleApp();
    let lab: ShopLab | null = null;
    afterEach(() => lab?.close());

    const singlePlace = (note: string) => {
        const books = lab!.books();
        if (!books.half && books.history.some((code) => books.trash.includes(code))) must(books, { trash: [] }, lab!, note + ' barcode នៅពីរកន្លែង');
    };

    describe.each(Object.keys(RESTORE_SCENES))(`${backend} · %s ➜ ស្តារ`, (title) => {
        const settled = { ...RESTORE_SCENES[title].after, trash: [], half: 0 };
        let scene: Prepared;
        const ready = async () => { scene ||= await prepareScene(backend, title, script); expect(scene.calls).toBeGreaterThan(8); };

        it.each(Object.entries(HOW))('%s ៖ %s', async (how) => {
            await ready();
            for (let call = 1; call <= scene.calls; call++) {
                lab = fromScene(scene, script, call);
                const untouched = lab.books('b');
                let device = await lab.open('A');
                const fault: Fault = { device: 'A', call, how: how as FaultKind };
                lab.faults = [fault];
                await lab.finish(device.restore(scene.id));
                expect(fault.hit, `ការហៅ ${call}`).toBe(true);
                await lab.run(20000);
                singlePlace(`ការហៅ ${call}`);
                if (device.dead) device = await lab.reopen(device);
                if (how === 'project') await device.moveTo('project', 'a');
                if (how === 'account') await device.moveTo('account', 'u1');
                await lab.run(20000);
                singlePlace(`ការហៅ ${call} (ក្រោយត្រឡប់)`);
                await finishRestore(device, scene.id);
                must(lab.books(), settled, lab, `ការហៅ ${call}`);
                for (const other of ['b', 'a-u2']) if (lab.shops.has(other)) must(lab.books(other), other === 'b' ? untouched : { history: [], trash: [], daily: null, monthly: null }, lab, `ការហៅ ${call} ហាង ${other}`);
                lab.close();
            }
        }, LONG);

        it('ឧបករណ៍ទី 1 បាត់កណ្តាលទី ➜ ឧបករណ៍ទី 2 បន្តឲ្យចប់', async () => {
            await ready();
            for (let call = 1; call <= scene.calls; call++) {
                lab = fromScene(scene, script, call);
                const gone = await lab.open('A'), b = await lab.open('B');
                lab.faults = [{ device: 'A', call, how: 'close-after' }];
                await lab.finish(gone.restore(scene.id));
                await finishRestore(b, scene.id);
                const { pickup: _keys, picked: _count, ...money } = settled;
                must(lab.books(), money, lab, `ការហៅ ${call} (ឧបករណ៍ទី 1 មិនទាន់បើកវិញ)`);
                await lab.reopen(gone);
                await lab.run(300000);
                must(lab.books(), settled, lab, `ការហៅ ${call} (ឧបករណ៍ទី 1 បើកវិញ)`);
                lab.close();
            }
        }, LONG);

        it('លេខទូរស័ព្ទរបស់កញ្ចប់ប្តូរកណ្តាលទី', async () => {
            await ready();
            for (let call = 1; call <= scene.calls; call++) {
                lab = fromScene(scene, script, call);
                const device = await lab.open('A'), shop = lab.shop('a');
                lab.faults = [{ device: 'A', call, how: 'meanwhile', meanwhile: () => {
                    for (const row of Object.keys(shop.raw(ROOTS.history) || {})) shop.seed(`${ROOTS.history}/${row}/phone`, '0960002222');
                } }];
                await lab.finish(device.restore(scene.id));
                await finishRestore(device, scene.id);
                must(lab.books(), settled, lab, `ការហៅ ${call}`);
                lab.close();
            }
        }, LONG);

        it('ឧបករណ៍ពីរស្តារព្រមគ្នា', async () => {
            await ready();
            for (let call = 1; call <= scene.calls; call++) {
                lab = fromScene(scene, script, call);
                const a = await lab.open('A'), b = await lab.open('B');
                let second: ReturnType<Device['restore']> | null = null;
                lab.faults = [{ device: 'A', call, how: 'meanwhile', meanwhile: () => { second = b.restore(scene.id); } }];
                await lab.finish(a.restore(scene.id));
                await lab.finish(second!);
                singlePlace(`ការហៅ ${call}`);
                await finishRestore(b, scene.id);
                must(lab.books(), settled, lab, `ការហៅ ${call}`);
                lab.close();
            }
        }, LONG);
    });
}
