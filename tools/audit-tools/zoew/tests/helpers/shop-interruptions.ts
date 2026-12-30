/**
 * ការងារលុយមួយ (ស្តារ · ដក · លុប · លុបប្រវត្តិ · ស្កេនចូល) ពេលមានរឿងរំខាននៅ «គ្រប់» ការហៅ server ៖
 *   · អ៊ីនធឺណិតដាច់ មុន ឬក្រោយ server ទទួល · ខ្លី ឬយូរជាងពិដានរង់ចាំរបស់ App
 *   · App បិទ មុន ឬក្រោយ server ទទួល ➜ បើកវិញលើទិន្នន័យទូរស័ព្ទដដែល
 *   · ប្តូរហាង (project) ឬប្តូរគណនី កណ្តាលទី ➜ ត្រឡប់មកវិញ
 *   · ឧបករណ៍ទី 2 ធ្វើការដដែលព្រមគ្នា ឬបន្តការងារដែលឧបករណ៍ទី 1 ទុកចោល
 *   · លេខទូរស័ព្ទរបស់កញ្ចប់គោលដៅប្តូរ
 * លក្ខខណ្ឌ ៖ ប្រាក់ប្តូរតែម្តង · barcode នៅកន្លែងតែមួយ · «យករួច» ត្រូវ · ហាងផ្សេងមិនប៉ះ · ចុងក្រោយការងារចប់ ហើយសភាពទាំងមូល
 * (ជួរអតិថិជន · ធុងសំរាម · បង្កាន់ដៃលើ Server · អ្វីដែលទូរស័ព្ទចាំ) ដូចពេលគ្មានរំខាន · ការងារដែលចប់ហើយ App មិនប្រាប់ថាបរាជ័យ។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Fault, type FaultKind, type Job, ROOTS, type ShopLab, bundleApp } from './shop-lab';
import { type Prepared, TASKS, type Task, finishTask, fromScene, must, prepareScene } from './shop-scenes';

const HOW: [FaultKind, string, number?][] = [
    ['cut-before', 'អ៊ីនធឺណិតដាច់មុន Server ទទួល'], ['cut-after', 'អ៊ីនធឺណិតដាច់ក្រោយ Server ទទួល'],
    ['cut-before', 'អ៊ីនធឺណិតដាច់យូរមុន Server ទទួល', 60000], ['cut-after', 'អ៊ីនធឺណិតដាច់យូរក្រោយ Server ទទួល', 60000],
    ['close-before', 'App បិទមុន Server ទទួល'], ['close-after', 'App បិទក្រោយ Server ទទួល'],
    ['project', 'ប្តូរហាងកណ្តាលទី'], ['account', 'ប្តូរគណនីកណ្តាលទី']
];

/** ការងារដែលដាក់ barcode ចូលធុងសំរាម ➜ សារពេលកន្លែងនោះមានកញ្ចប់ផ្សេងរួច។ */
const SLOT_TAKEN: Partial<Record<keyof typeof TASKS, string>> = { remove: 'ការដកកំពុងរង់ចាំការផ្ទៀងជំនាន់ធុងសំរាម', delete: 'ការលុបកំពុងរង់ចាំការផ្ទៀងជំនាន់ធុងសំរាម' };

const FAILURE = / toast .*(បរាជ័យ|មិនបានជោគជ័យ|មិនបានទេ|ត្រឡប់ដើមវិញ)/;

/** រាល់តេស្តរត់កញ្ចប់ពេញម្តងក្នុងមួយការហៅ server ➜ ម៉ាស៊ីន CI យឺតត្រូវការពេលច្រើនជាងលំនាំដើម។ */
const LONG = 120_000;

/** `oldServer` ៖ Supabase មុន A1072 (បដិសេធ `cas` ពីរកន្លែង) ➜ App ធ្វើពីរជំហានដូច Firebase។ */
export function interruptions(name: keyof typeof TASKS, backend: Backend, oldServer = false) {
    const paired = backend === 'supabase' && !oldServer;
    const task: Task = TASKS[name];
    const script = bundleApp();
    let lab: ShopLab | null = null;
    afterEach(() => lab?.close());

    const singlePlace = (note: string) => {
        const books = lab!.books();
        if (!books.half && books.history.some((code) => books.trash.includes(code))) must(books, { trash: [] }, lab!, note + ' barcode នៅពីរកន្លែង');
    };

    describe.each(Object.keys(task.scenes))(`${backend} · %s ➜ ${task.title}`, (title) => {
        const settled = { ...task.scenes[title].after, half: 0 };
        let scene: Prepared;
        const same = (note: string) => expect(lab!.whole(), note + '\n' + lab!.trace.map((line) => line.slice(0, 300)).join('\n')).toEqual(scene.whole);
        const ready = async () => { scene ||= await prepareScene(backend, task, title, script, oldServer); expect(scene.calls).toBeGreaterThan(name === 'scan' && backend === 'supabase' ? 0 : { delete: paired ? 3 : 7, clear: 5 }[name as string] ?? 8); };

        it.each(HOW)('%s ៖ %s', async (how, _title, downMs = 4000) => {
            await ready();
            for (let call = 1; call <= scene.calls; call++) {
                lab = fromScene(scene, script, call);
                const untouched = lab.books('b');
                let device = await lab.open('A');
                const fault: Fault = { device: 'A', call, how };
                lab.faults = [fault];
                lab.downMs = downMs;
                await lab.finish(scene.start(device));
                expect(fault.hit, `ការហៅ ${call}`).toBe(true);
                await lab.run(20000);
                singlePlace(`ការហៅ ${call}`);
                if (device.dead) device = await lab.reopen(device);
                if (how === 'project') await device.moveTo('project', 'a');
                if (how === 'account') await device.moveTo('account', 'u1');
                await lab.run(16000 + downMs);
                singlePlace(`ការហៅ ${call} (ក្រោយត្រឡប់)`);
                if (how.startsWith('cut') && !scene.left(device)) expect(lab.trace.filter((line) => FAILURE.test(line)), `ការហៅ ${call} ចប់ហើយ តែប្រាប់ថាបរាជ័យ`).toEqual([]);
                await finishTask(scene, device);
                must(lab.books(), settled, lab, `ការហៅ ${call}`);
                same(`ការហៅ ${call}`);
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
                await lab.finish(scene.start(gone));
                await finishTask(scene, b);
                const { pickup: _keys, picked: _count, ...money } = settled;
                singlePlace(`ការហៅ ${call} (ឧបករណ៍ទី 1 មិនទាន់បើកវិញ)`);
                if (name === 'restore') must(lab.books(), money, lab, `ការហៅ ${call} (ឧបករណ៍ទី 1 មិនទាន់បើកវិញ)`);
                await finishTask(scene, await lab.reopen(gone));
                must(lab.books(), settled, lab, `ការហៅ ${call} (ឧបករណ៍ទី 1 បើកវិញ)`);
                same(`ការហៅ ${call} (ឧបករណ៍ទី 1 បើកវិញ)`);
                lab.close();
            }
        }, LONG);

        it('លេខទូរស័ព្ទរបស់កញ្ចប់ប្តូរកណ្តាលទី', async () => {
            await ready();
            for (let call = 1; call <= scene.calls; call++) {
                lab = fromScene(scene, script, call);
                const device = await lab.open('A'), shop = lab.shop('a');
                lab.faults = [{ device: 'A', call, how: 'meanwhile', meanwhile: () => {
                    /* App មិនឲ្យប្តូរលេខពេលលុយនៃការស្កេនលើកញ្ចប់នោះមិនទាន់ចប់ (`rowOperationActive`)។ */
                    for (const [row, held] of Object.entries(shop.raw(ROOTS.history) || {})) if (!(held as { scanPending?: object }).scanPending) shop.seed(`${ROOTS.history}/${row}/phone`, '0960002222');
                } }];
                await lab.finish(scene.start(device));
                await finishTask(scene, device);
                must(lab.books(), settled, lab, `ការហៅ ${call}`);
                lab.close();
            }
        }, LONG);

        const waits = SLOT_TAKEN[name];
        if (waits) it(`កន្លែងធុងសំរាមមានកញ្ចប់ផ្សេងរួច ➜ ${paired ? 'barcode នៅក្នុងបញ្ជី' : 'រង់ចាំ'} មិនប៉ះលុយ មិនដាក់ barcode ត្រឡប់ចូលបញ្ជី`, async () => {
            await ready();
            const { daily, monthly, history } = task.scenes[title].held;
            let taken = 0;
            for (let call = 1; call <= scene.calls; call++) {
                lab = fromScene(scene, script, call);
                const device = await lab.open('A'), shop = lab.shop('a');
                let other = false;
                lab.faults = [{ device: 'A', call, how: 'meanwhile', meanwhile: () => {
                    const [entry] = device.app.readCleanupJournal(), now = shop.raw(ROOTS.trash);
                    if (!entry || scene.left(device) !== paired || now && Object.keys(now).length) return;
                    other = true;
                    shop.seed(`${ROOTS.trash}/${entry.trashItem.id}`, { ...entry.trashItem, deletedAt: entry.trashItem.deletedAt - 1, barcode: 'C9', barcodes: { 0: { code: 'C9', cod: 1, dod: 0 } } });
                } }];
                await lab.finish(scene.start(device));
                if (other) {
                    taken++;
                    await lab.run(20000);
                    must(lab.books(), { history: paired ? history : settled.history, trash: ['C9'], daily, monthly }, lab, `ការហៅ ${call}`);
                    expect(lab.trace.some((line) => (paired ? FAILURE.test(line) || line.includes('ការលុបមិនបានបញ្ចប់ទេ') : line.includes(waits))), `ការហៅ ${call} សារ`).toBe(true);
                }
                lab.close();
            }
            expect(taken).toBeGreaterThan(0);
        }, LONG);

        it('ឧបករណ៍ពីរធ្វើព្រមគ្នា', async () => {
            await ready();
            for (let call = 1; call <= scene.calls; call++) {
                lab = fromScene(scene, script, call);
                const a = await lab.open('A'), b = await lab.open('B');
                let second: Job | null = null;
                lab.faults = [{ device: 'A', call, how: 'meanwhile', meanwhile: () => { second = scene.start(b); } }];
                await lab.finish(scene.start(a));
                await lab.finish(second!);
                singlePlace(`ការហៅ ${call}`);
                await finishTask(scene, b);
                must(lab.books(), settled, lab, `ការហៅ ${call}`);
                lab.close();
            }
        }, LONG);
    });
}
