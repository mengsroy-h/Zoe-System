/**
 * 🔬 ចម្លើយចុងក្រោយដែលបុគ្គលិកឃើញ និងហាងដែលត្រឹមត្រូវស្រាប់ (App ពិតលើ `helpers/shop-lab.ts`)។
 *   · ហាងត្រូវ ➜ ការពិនិត្យ «យករួច» រាល់នាទី មិនអាន និងមិនសរសេរអ្វីលើ Server (`domain/pickup-heal.ts` `owes()`)។
 *   · ការស្កេនដែល Server យឺតជាង ១៥ វិនាទី ➜ បុគ្គលិកទទួលចម្លើយចុងក្រោយ ✅ ឬ ⚠️ ម្តងគត់ (`followLateServerSave()`)។
 *   · «ដក» ដែលធុងសំរាមបដិសេធ ➜ កញ្ចប់ត្រឡប់ចូលបញ្ជី លុយដដែល ហើយបុគ្គលិកត្រូវបានប្រាប់ (`returnUnsavedRemoval()`)។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, LAB_DAY, ROOTS, type ShopLab, bundleApp } from './helpers/shop-lab';
import { ROW, TASKS, fromScene, prepareScene, scanIn } from './helpers/shop-scenes';

const MINUTE = 60_000, LONG = 120_000;
const script = bundleApp();
let lab: ShopLab;
afterEach(() => lab?.close());

const scene = async (backend: Backend, task: 'remove' | 'restore', title: string) => fromScene(await prepareScene(backend, TASKS[task], title, script), script, 1);
const said = (from: number, device = 'A') => lab.trace.slice(from).filter((line) => line.includes(` ${device} toast `)).map((line) => line.slice(line.indexOf(' toast ') + 7));
/** Server បដិសេធការសរសេរណាដែលប៉ះ root នេះ (ច្បាប់មិនស្គាល់ផ្លូវនោះ ➜ permission_denied ដូច Server ពិត)។ */
const refuse = (root: string, when: () => boolean = () => true) => {
    const shop = lab.shop(), write = shop.write.bind(shop);
    let refused = 0;
    shop.write = (uid, updates) => {
        const hit = when() && updates.some(([at, value]) => at[0] === root && value !== null);
        if (hit) refused++;
        return write(uid, hit ? [[['zoew_no_such_root', 'x'], 1 as never]] : updates);
    };
    return () => refused;
};

describe.each(['firebase', 'supabase'] as const)('%s', (backend) => {
    it.each([['remove', 'barcode ដែលយករួច'], ['remove', 'barcode មួយក្នុងចំណោមពីរ'], ['restore', 'ដក barcode ដែលយករួច'], ['restore', 'លុបកញ្ចប់ដែលយករួច']] as const)(
        'ហាងត្រូវ (%s · %s) ➜ ៤០ នាទី គ្មានការអាន ឬសរសេរកញ្ចប់ និង «យករួច» ឡើយ', async (task, title) => {
            lab = await scene(backend, task, title);
            await lab.open('A');
            await lab.run(2 * MINUTE);
            const from = lab.trace.length, before = JSON.stringify(lab.shop().tree);
            await lab.run(40 * MINUTE);
            const touched = lab.trace.slice(from).filter((line) => / A #\d+ /.test(line) && [ROOTS.history, ROOTS.trash, ROOTS.pickup, ROOTS.collected].some((root) => line.includes(root)));
            expect(touched.map((line) => line.slice(0, 200))).toEqual([]);
            expect(JSON.stringify(lab.shop().tree)).toBe(before);
        }, LONG);

    /** Supabase ៖ ចេញពីបញ្ជី និងចូលធុងព្រមគ្នា ➜ កញ្ចប់មិនដែលចេញ ហើយសារប្រាប់ថាមិនបានដក។ ពីរជំហាន (Firebase ឬ Server មុន A1072) ➜ ត្រឡប់មកវិញ។ */
    it.each(backend === 'supabase' ? [false, true] : [false])('ធុងសំរាមបដិសេធ «ដក» ➜ កញ្ចប់នៅក្នុងបញ្ជី · លុយដដែល · សារប្រាប់ម្តងថាមិនបានដក (Server មុន A1072 ៖ %s)', async (oldServer) => {
        lab = await scene(backend, 'remove', 'barcode មួយក្នុងចំណោមពីរ');
        lab.refusesPairs = oldServer;
        const says = backend === 'supabase' && !oldServer ? 'ដកកញ្ចប់ (C1) មិនបានជោគជ័យ! គ្មានការដកដែលបានបញ្ជាក់ទេ' : 'ការដកត្រូវបានបោះបង់ ហើយកញ្ចប់បានស្ដារមកក្នុងបញ្ជីវិញ';
        const a = await lab.open('A'), books = lab.shop().raw(ROOTS.daily)[LAB_DAY], held = JSON.stringify(books), from = lab.trace.length;
        const refused = refuse(ROOTS.trash);
        const job = a.start('A', (app: Device['app']) => app.removeSingleBarcode(ROW, 'C1'));
        await lab.run(10 * MINUTE, () => said(from).some((text) => text.includes(says)));
        expect(refused(), 'ធុងសំរាមបដិសេធពិត').toBeGreaterThan(0);
        expect(said(from).filter((text) => text.includes(says)), said(from).join('\n')).toHaveLength(1);
        expect(said(from).some((text) => text.startsWith('✅'))).toBe(false);
        await lab.run(2 * MINUTE);
        expect(job.done).toBe(true);
        expect([lab.books().history, lab.books().trash]).toEqual([['C1', 'C2'], []]);
        expect(JSON.stringify([lab.shop().raw(ROOTS.daily)[LAB_DAY]].map(({ codDollar, dodDollar, totalCount }) => ({ codDollar, dodDollar, totalCount }))[0])).toBe(JSON.stringify((({ codDollar, dodDollar, totalCount }) => ({ codDollar, dodDollar, totalCount }))(JSON.parse(held))));
        expect(a.app.readCleanupJournal()).toEqual([]);
    }, LONG);
});

describe('supabase · ការស្កេនដែល Server ឆ្លើយយឺតជាង ១៥ វិនាទី', () => {
    const slowScan = async (before: () => void = () => {}) => {
        lab = await scene('supabase', 'remove', 'barcode មួយក្នុងចំណោមពីរ');
        const a = await lab.open('A'), delay = lab.delay.bind(lab);
        lab.delay = (what = '') => what.startsWith('zoe_scan_commit') ? 9000 : delay(what);
        before();
        const from = lab.trace.length;
        a.start('A', (app: Device['app']) => scanIn(app, 'C3', '0960003333'));
        await lab.run(16_000);
        expect(said(from).filter((text) => text.includes('(C3)')), 'មុនចម្លើយ').toEqual([expect.stringContaining('⏳ កំពុងរក្សាទុក (C3)')]);
        await lab.run(MINUTE);
        return said(from).filter((text) => text.includes('C3')).slice(1);
    };
    it('ចុះបាន ➜ ✅ ម្តងគត់', async () => {
        expect(await slowScan()).toEqual(['✅ (C3) រក្សាទុកបានជោគជ័យ!']);
        expect(lab.books().history).toEqual(['C1', 'C2', 'C3']);
    }, LONG);
    it('ទូរស័ព្ទផ្សេងស្កេនមុន ➜ ប្រាប់ថាមានរួច មិនមែន ✅', async () => {
        const answers = await slowScan(() => { lab.shop().seed('zoew_barcode_registry/C3', true as never); });
        expect(answers).toEqual([expect.stringContaining('ត្រូវបានបញ្ចូលរួចហើយ')]);
        expect(lab.books().history).toEqual(['C1', 'C2']);
    }, LONG);
    it('Server បដិសេធ ➜ ⚠️ ឲ្យស្កេនម្តងទៀត · គ្មានលុយ គ្មានកញ្ចប់', async () => {
        let refused = () => 0;
        const answers = await slowScan(() => { refused = refuse(ROOTS.history); });
        expect(refused()).toBeGreaterThan(0);
        expect(answers).toEqual([expect.stringContaining('⚠️ រក្សាទុកបរាជ័យ')]);
        expect([lab.books().history, lab.books().daily]).toEqual([['C1', 'C2'], [100, 20, 10]]);
    }, LONG);
});
