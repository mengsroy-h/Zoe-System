/**
 * 🔬 ទូរស័ព្ទពីរបិទ ឬបើកបញ្ជីតែមួយ ក្នុងពេលអ៊ីនធឺណិតដាច់ (App ពិត និងច្បាប់ database ពិតលើ server ក្លែង `helpers/shop-lab.ts`) ➜
 * ចុងក្រោយ «យករួច» របស់ថ្ងៃ ដូចបញ្ជីពិតលើ Server ៖ barcode បិទ ➜ រាប់ · barcode បើក ➜ មិនរាប់ · លុយមិនប៉ះ។
 * ទូរស័ព្ទទី 2 លុប ឬដកកញ្ចប់ ខណៈការបិទរបស់ទូរស័ព្ទទី 1 មិនដល់ Server ➜ ទូរស័ព្ទទី 1 មិនទុកការរង់ចាំ «កំពុងផ្ទៀង»។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, type FaultKind, type Job, ROOTS, type ShopLab, bundleApp } from './helpers/shop-lab';
import { type Books, ROW, type Task, fromScene, must, prepareScene } from './helpers/shop-scenes';

const MONEY = { daily: [100, 20, 10], monthly: [100, 20, 10] };
const LONG = 120_000;
const closedCodes = (lab: ShopLab) => Object.values(lab.shop('a').raw(`${ROOTS.history}/${ROW}/barcodes`) as Record<string, { code: string; isClosed?: boolean }>).filter((barcode) => barcode.isClosed).map((barcode) => barcode.code).sort();
const TOGGLE: Task = {
    title: 'បិទបញ្ជី', on: () => ({ start: (device) => device.start('toggle', (app) => app.toggleCloseStatus(ROW)), left: (device) => !closedCodes(device.lab).length }),
    scenes: { 'បញ្ជីបើក មាន barcode ពីរ': { codes: ['C1', 'C2'], ready: async () => {}, held: { history: ['C1', 'C2'], ...MONEY, pickup: [], picked: 0 }, after: { history: ['C1', 'C2'], ...MONEY, pickup: ['C1', 'C2'], picked: 2 } } }
};
const TITLE = Object.keys(TOGGLE.scenes)[0];

describe.each<Backend>(['firebase', 'supabase'])('%s', (backend) => {
    const script = bundleApp();
    let lab: ShopLab | null = null;
    afterEach(() => lab?.close());

    /** ទូរស័ព្ទទី 1 រំខាននៅការហៅ `call` · ទូរស័ព្ទទី 2 ចុចក្រោយ `gap` × 400 មិល្លីវិនាទី ហើយរំខានតាម `faults` */
    async function both(how: FaultKind, faults: (gap: number) => { call: number; how: FaultKind }[], gaps: number[], calls: (total: number) => number[]) {
        const scene = await prepareScene(backend, TOGGLE, TITLE, script);
        for (const call of calls(scene.calls)) for (const gap of gaps) for (const downMs of [8000, 45000]) {
            lab = fromScene(scene, script, call * 100 + gap);
            const phones: Device[] = [await lab.open('A'), await lab.open('B')];
            lab.faults = [{ device: 'A', call, how }, ...faults(gap).map((fault) => ({ device: 'B', ...fault }))];
            lab.downMs = downMs;
            const first = scene.start(phones[0]);
            await lab.run(gap * 400);
            const second = scene.start(phones[1]);
            await lab.finish(first);
            await lab.finish(second);
            for (let turn = 0; turn < 3; turn++) {
                await lab.run(65000 + downMs);
                for (const [index, phone] of phones.entries()) if (phone.dead) phones[index] = await lab.reopen(phone);
            }
            await lab.run(200000);
            const note = `ការហៅ ${call} · ${gap * 400} មិល្លីវិនាទី · ដាច់ ${downMs}`, closed = closedCodes(lab);
            must(lab.books(), { ...MONEY, history: ['C1', 'C2'], pickup: closed, picked: closed.length }, lab, note);
            expect(lab.books().collected, note).toEqual(closed);
            lab.close();
        }
    }

    const every = (total: number) => Array.from({ length: total }, (_, index) => index + 1);

    it('ទាំងពីរដាច់អ៊ីនធឺណិត ➜ «យករួច» តាមបញ្ជីពិត', () => both('cut-after', (gap) => [{ call: gap, how: 'cut-before' }], [2, 3, 5], every), LONG);

    it('ទូរស័ព្ទទី 1 បិទ App · ទូរស័ព្ទទី 2 ដាច់អ៊ីនធឺណិត', () => both('close-after', (gap) => [{ call: gap, how: 'cut-before' }], [2, 3, 5], every), LONG);

    it.each([5, 6, 7, 8, 9, 10, 11, 12])('ការបើកវិញរបស់ទូរស័ព្ទទី 2 មិនដល់ Server រួច App របស់វាបិទនៅការហៅ %i', (closing) =>
        both('cut-after', () => [{ call: 3, how: 'cut-before' }, { call: closing, how: 'close-before' }], [3], (total) => every(total).filter((call) => call > 2 && call < 9)), LONG);

    const waiting = (name: string) => [...lab!.disks.get(name)!.keys()].filter((key) => key.startsWith('zoew_pickup_journal_v2:'));
    const AWAY: Record<string, [(app: Device['app']) => unknown, Partial<Books>]> = {
        'លុប': [(app) => app.deleteSingleItem(ROW), { history: [], trash: ['C1', 'C2'], ...MONEY }],
        'ដក': [(app) => app.removeSingleBarcode(ROW, 'C1'), { history: ['C2'], trash: ['C1'], daily: [93, 18, 9], monthly: [93, 18, 9] }]
    };
    const CLOSE: Record<string, (app: Device['app']) => unknown> = {
        'barcode មួយ': (app) => app.applyBarcodeCloseChange(ROW, 'C1', true, { showModal: false }),
        'ទាំងបញ្ជី': (app) => app.toggleCloseStatus(ROW)
    };

    it.each(Object.keys(AWAY).flatMap((away) => Object.keys(CLOSE).map((close) => [away, close])))('ទូរស័ព្ទទី 2 %s ខណៈទូរស័ព្ទទី 1 បិទ %s ហើយដាច់អ៊ីនធឺណិត', async (away, close) => {
        const scene = await prepareScene(backend, TOGGLE, TITLE, script), [leave, wanted] = AWAY[away];
        for (const how of ['cut-before', 'cut-after'] as const) for (const call of [1, 2, 3, 4]) {
            lab = fromScene(scene, script, call);
            const first = await lab.open('A'), second = await lab.open('B'), jobs: Job[] = [];
            lab.faults = [{ device: 'A', call, how: 'meanwhile', meanwhile: () => { jobs.push(second.start(away, leave)); } }, { device: 'A', call: call + 2, how }];
            lab.downMs = 8000;
            await lab.finish(first.start(close, CLOSE[close]));
            for (const job of jobs) await lab.finish(job);
            await lab.run(400000);
            const note = `${how} · ការហៅ ${call}`, shop = lab.shop('a'), rows = [ROOTS.history, ROOTS.trash].flatMap((root) => Object.values((shop.raw(root) || {}) as Record<string, { trashReason?: string; barcodes: Record<string, { code: string; isClosed?: boolean }> }>));
            const closed = rows.filter((row) => row.trashReason !== 'remove').flatMap((row) => Object.values(row.barcodes)).filter((barcode) => barcode.isClosed).map((barcode) => barcode.code).sort();
            const { daily, monthly, history, trash } = lab.books();
            if (away === 'លុប' || trash.length) expect({ daily, monthly, history, trash }, note).toEqual(wanted);
            expect(lab.books().pickup, note).toEqual(closed);
            expect(waiting('A'), note).toEqual([]);
            lab.close();
        }
    }, LONG);
});
