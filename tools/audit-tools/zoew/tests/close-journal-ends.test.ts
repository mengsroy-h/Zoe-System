/**
 * ការបិទ ឬបើកកញ្ចប់ដែលមិនបានចូល Server ៖
 *   · Server បដិសេធ ➜ App ប្រាប់ថាបរាជ័យ ហើយនៅដដែលពិត ⛔ មិនបិទខ្លួនឯងនៅនាទីក្រោយ (journal ធ្លាប់ធ្វើវាម្តងទៀត)
 *   · Server ឆ្លើយមិនច្បាស់ ➜ App មិននិយាយថា «ត្រឡប់ដើមវិញ» ព្រោះ journal នៅធ្វើបន្ត
 *   · ចុច «បើក» លើ barcode ដែលបើករួច ដាច់កណ្តាលទី ហើយកញ្ចប់នោះទៅកន្លែងផ្សេង ➜ journal ចប់ ⛔ មិនផ្ទៀងរៀងរាល់នាទីជារៀងរហូត
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, type FaultKind, LAB_DAY, ROOTS, type ShopLab, bundleApp } from './helpers/shop-lab';
import { type Prepared, ROW, TASKS, fromScene, prepareScene } from './helpers/shop-scenes';

type Json = any;
type App = Device['app'];
const MINUTE = 60_000, HOUR = 60 * MINUTE, OPEN = 'barcode មួយក្នុងចំណោមពីរ', CLOSED = 'barcode ដែលយករួច';
const REVERTED = 'ត្រឡប់ដើមវិញ', UNPROVEN = 'Server មិនទាន់បញ្ជាក់';
const script = bundleApp();
const scenes = new Map<string, Prepared>();
let lab: ShopLab;
afterEach(() => lab?.close());

const phones = async (backend: Backend, scene: string, seed = 1) => {
    const key = backend + scene;
    if (!scenes.has(key)) scenes.set(key, await prepareScene(backend, TASKS.remove, scene, script));
    lab = fromScene(scenes.get(key)!, script, seed);
    return { a: await lab.open('A'), b: await lab.open('B') };
};
const barcode = () => (Object.values(lab.shop().raw(`${ROOTS.history}/${ROW}`)?.barcodes || {}) as Json[]).find((one) => one.code === 'C1');
const picked = () => lab.shop().raw(`${ROOTS.pickup}/${LAB_DAY}`)?.packagesPickedUp || 0;
const told = (from: number) => lab.trace.slice(from).filter((line) => / A toast /.test(line)).join('\n');
const CLOSE: Record<string, { scene: string; closed: boolean; run: (app: App) => unknown }> = {
    'បិទ barcode': { scene: OPEN, closed: false, run: (app) => app.applyBarcodeCloseChange(ROW, 'C1', true, { showModal: false }) },
    'បើក barcode': { scene: CLOSED, closed: true, run: (app) => app.applyBarcodeCloseChange(ROW, 'C1', false, { showModal: false }) },
    'បិទទាំងកញ្ចប់': { scene: OPEN, closed: false, run: (app) => app.toggleCloseStatus(ROW) }
};

describe.each(['firebase', 'supabase'] as Backend[])('%s', (backend) => {
    /** Server បដិសេធ ឬខូចពេលសរសេរជួរប្រវត្តិ (រាប់ចំនួនដង)។ */
    const failing = async (title: string, how: 'refuse' | 'break', times: number) => {
        const work = CLOSE[title], { a } = await phones(backend, work.scene), shop = lab.shop() as Json, write = shop.write.bind(shop);
        let hits = 0;
        shop.write = (uid: string, updates: [string[], Json][]) => {
            if (!updates.some(([at]) => at[0] === ROOTS.history) || hits >= times) return write(uid, updates);
            hits++;
            if (how === 'break') throw new Error('internal');
            return write(uid, [[['zoew_nowhere'], 1]]);
        };
        const before = { closed: barcode()?.isClosed === true, picked: picked() }, from = lab.trace.length;
        await lab.finish(a.start('A', work.run));
        for (let minute = 0; minute < 5; minute++) await lab.run(MINUTE);
        return { before, after: { closed: barcode()?.isClosed === true, picked: picked() }, hits, text: told(from), left: a.app.readPickupJournal().length };
    };

    it.each(Object.keys(CLOSE))('%s ៖ Server បដិសេធម្តង ➜ «ត្រឡប់ដើមវិញ» ពិត មិនធ្វើខ្លួនឯងក្រោយ', async (title) => {
        const seen = await failing(title, 'refuse', 1);
        expect(seen.hits).toBe(1);
        expect(seen.before.closed).toBe(CLOSE[title].closed);
        expect(seen.after).toEqual(seen.before);
        expect(seen.text).toContain(REVERTED);
        expect(seen.left).toBe(0);
    });

    it.each(Object.keys(CLOSE))('%s ៖ Server បដិសេធរហូត ➜ ផ្ញើតែម្តង', async (title) => {
        const seen = await failing(title, 'refuse', 99);
        expect(seen.hits).toBe(1);
        expect(seen.after).toEqual(seen.before);
        expect(seen.left).toBe(0);
    });

    it.each(Object.keys(CLOSE))('%s ៖ Server ឆ្លើយមិនច្បាស់ម្តង ➜ ប្រាប់ថាកំពុងផ្ទៀង រួចបញ្ចប់ត្រឹមត្រូវ', async (title) => {
        const seen = await failing(title, 'break', 1);
        expect(seen.hits).toBe(1);
        expect(seen.text).toContain(UNPROVEN);
        expect(seen.text).not.toContain(REVERTED);
        expect(seen.after.closed).toBe(!CLOSE[title].closed);
        expect(seen.after.picked).toBe(title === 'បើក barcode' ? 0 : title === 'បិទទាំងកញ្ចប់' ? 2 : 1);
        expect(seen.left).toBe(0);
    });

    it('«បើក» លើ barcode ដែលបើករួច ដាច់នៅការហៅណាក៏ដោយ រួចកញ្ចប់ត្រូវដក ឬលុប ➜ គ្មាន journal នៅសល់', async () => {
        const wrong: string[] = [];
        let died = 0;
        for (const how of ['close-before', 'close-after', 'cut-before'] as FaultKind[]) for (const next of ['removeSingleBarcode', 'deleteSingleItem']) for (let call = 1; call < 12; call++) {
            const phone = await phones(backend, OPEN, call), { b } = phone;
            let { a } = phone;
            lab.faults = [{ device: 'A', call, how }];
            lab.downMs = 2 * HOUR;
            a.start('A', (app) => app.applyBarcodeCloseChange(ROW, 'C1', false, { showModal: false }));
            await lab.run(3000);
            if (!lab.faults[0].hit) break;
            died++;
            await lab.finish(b.start('B', (app) => app[next](ROW, 'C1')));
            await lab.run(MINUTE);
            if (how === 'cut-before') a.raise(); else a = await lab.reopen(a);
            for (let minute = 0; minute < 4; minute++) await lab.run(MINUTE);
            if (a.app.readPickupJournal().length || picked()) wrong.push(`${how} ការហៅ ${call} · ${next} ៖ journal ${a.app.readPickupJournal().map((one: Json) => one.hold)} យករួច ${picked()}`);
            lab.close();
        }
        expect(died).toBeGreaterThan(20);
        expect(wrong).toEqual([]);
    }, 60_000);
});
