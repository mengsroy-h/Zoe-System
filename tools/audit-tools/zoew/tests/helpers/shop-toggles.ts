/**
 * 🔬 ទូរស័ព្ទពីរបិទ ឬបើកបញ្ជីតែមួយ ក្នុងពេលអ៊ីនធឺណិតដាច់ (App ពិត និងច្បាប់ database ពិតលើ server ក្លែង `helpers/shop-lab.ts`) ➜
 * ចុងក្រោយ «យករួច» របស់ថ្ងៃ ដូចបញ្ជីពិតលើ Server ៖ barcode បិទ ➜ រាប់ · barcode បើក ➜ មិនរាប់ · លុយមិនប៉ះ។
 * ទូរស័ព្ទទី 2 លុប ឬដកកញ្ចប់ ខណៈការបិទរបស់ទូរស័ព្ទទី 1 មិនដល់ Server ➜ ទូរស័ព្ទទី 1 មិនទុកការរង់ចាំ «កំពុងផ្ទៀង»។
 */
import { afterEach, expect, it } from 'vitest';
import { type Backend, type Device, type FaultKind, type Job, ROOTS, type ShopLab, bundleApp } from './shop-lab';
import { type Books, ROW, type Task, fromScene, must, prepareScene } from './shop-scenes';

const MONEY = { daily: [100, 20, 10], monthly: [100, 20, 10] };
const LONG = 120_000;
const closedCodes = (lab: ShopLab) => Object.values(lab.shop('a').raw(`${ROOTS.history}/${ROW}/barcodes`) as Record<string, { code: string; isClosed?: boolean }>).filter((barcode) => barcode.isClosed).map((barcode) => barcode.code).sort();
const TOGGLE: Task = {
    title: 'បិទបញ្ជី', on: () => ({ start: (device) => device.start('toggle', (app) => app.toggleCloseStatus(ROW)), left: (device) => !closedCodes(device.lab).length }),
    scenes: { 'បញ្ជីបើក មាន barcode ពីរ': { codes: ['C1', 'C2'], ready: async () => {}, held: { history: ['C1', 'C2'], ...MONEY, pickup: [], picked: 0 }, after: { history: ['C1', 'C2'], ...MONEY, pickup: ['C1', 'C2'], picked: 2 } } }
};
const TITLE = Object.keys(TOGGLE.scenes)[0];

/** `oldServer` ៖ Supabase មុន A1072 ➜ កញ្ចប់ចេញពីបញ្ជីមុន រួចចូលធុង (ពីរជំហាន) ៖ សាកតែករណីដែលកញ្ចប់កំពុងផ្លាស់។ */
export function toggles(backend: Backend, oldServer = false) {
    const paired = backend === 'supabase' && !oldServer;
    const script = bundleApp();
    let lab: ShopLab | null = null;
    afterEach(() => lab?.close());

    /** ទូរស័ព្ទទី 1 រំខាននៅការហៅ `call` · ទូរស័ព្ទទី 2 ចុចក្រោយ `gap` × 400 មិល្លីវិនាទី ហើយរំខានតាម `faults` */
    async function both(how: FaultKind, faults: (gap: number) => { call: number; how: FaultKind }[], gaps: number[], calls: (total: number) => number[]) {
        const scene = await prepareScene(backend, TOGGLE, TITLE, script, oldServer);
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

    if (!oldServer) it('ទាំងពីរដាច់អ៊ីនធឺណិត ➜ «យករួច» តាមបញ្ជីពិត', () => both('cut-after', (gap) => [{ call: gap, how: 'cut-before' }], [2, 3, 5], every), LONG);

    if (!oldServer) it('ទូរស័ព្ទទី 1 បិទ App · ទូរស័ព្ទទី 2 ដាច់អ៊ីនធឺណិត', () => both('close-after', (gap) => [{ call: gap, how: 'cut-before' }], [2, 3, 5], every), LONG);

    if (!oldServer) it.each([5, 6, 7, 8, 9, 10, 11, 12])('ការបើកវិញរបស់ទូរស័ព្ទទី 2 មិនដល់ Server រួច App របស់វាបិទនៅការហៅ %i', (closing) =>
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

    if (!oldServer) it.each(Object.keys(AWAY).flatMap((away) => Object.keys(CLOSE).map((close) => [away, close])))('ទូរស័ព្ទទី 2 %s ខណៈទូរស័ព្ទទី 1 បិទ %s ហើយដាច់អ៊ីនធឺណិត', async (away, close) => {
        const scene = await prepareScene(backend, TOGGLE, TITLE, script, oldServer), [leave, wanted] = AWAY[away];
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

    /** ទូរស័ព្ទទី 1 ដាច់មុន ឬក្រោយការបិទ ឬបើករបស់វាដល់ Server · ទូរស័ព្ទទី 2 បិទ (បើនៅបើក) រួចលុប ហើយដាច់រវាង «ចេញពីបញ្ជី» និង «ចូលធុង» ➜ ពេលទូរស័ព្ទទី 1 ត្រឡប់ កញ្ចប់មិននៅកន្លែងណាសោះ។ */
    const moving = Object.keys(CLOSE).flatMap((close) => ['បិទ', 'បើក'].flatMap((asked) => (['cut-before', 'cut-after'] as const).map((how) => [close, asked, how, ''] as const)));
    it.each([...moving, ...(['cut-before', 'cut-after'] as const).map((how) => ['ទាំងបញ្ជី', 'បិទ', how, ' ក្រោយដក C1'] as const)])('%s ៖ %s ដាច់ខ្សែ (%s) ហើយកញ្ចប់កំពុងផ្លាស់ចូលធុង%s', async (close, asked, how, removed) => {
        const scene = await prepareScene(backend, TOGGLE, TITLE, script, oldServer), reopen = asked === 'បើក';
        const press: (app: Device['app']) => unknown = !reopen ? CLOSE[close] : close === 'ទាំងបញ្ជី' ? CLOSE[close] : (app) => app.applyBarcodeCloseChange(ROW, 'C1', false, { showModal: false });
        let between = 0, refused = 0;
        for (const call of [3, 4, 5, 6]) for (const leaving of every(12)) {
            lab = fromScene(scene, script, call * 100 + leaving);
            const first = await lab.open('A'), second = await lab.open('B');
            if (reopen) { await lab.finish(second.start('close', CLOSE[close])); await lab.run(5000); }
            lab.downMs = 40000;
            lab.faults = [{ device: 'A', call, how }];
            const waits = first.start(asked, press);
            await lab.run(3000);
            if (!closedCodes(lab).length) { await lab.finish(second.start('close', CLOSE[close])); await lab.run(3000); }
            if (removed) { await lab.finish(second.start('ដក', (app) => app.removeSingleBarcode(ROW, 'C1'))); await lab.run(3000); }
            lab.faults = [{ device: 'B', call: leaving, how: 'cut-before' }];
            const away = second.start('លុប', (app) => app.deleteSingleItem(ROW));
            await lab.run(12000);
            const held = lab.books();
            if (!held.history.length && !held.trash.includes('C2')) between++;
            await lab.finish(waits);
            await lab.finish(away);
            await lab.run(400000);
            const note = `ការហៅ ${call} · លុបដាច់នៅ ${leaving}`, books = lab.books();
            must(books, removed ? { daily: [93, 18, 9], monthly: [93, 18, 9] } : { ...MONEY }, lab, note);
            const rows = [ROOTS.history, ROOTS.trash].flatMap((root) => Object.values((lab!.shop('a').raw(root) || {}) as Record<string, { trashReason?: string; barcodes: Record<string, { code: string; isClosed?: boolean }> }>));
            const closed = rows.filter((row) => row.trashReason !== 'remove').flatMap((row) => Object.values(row.barcodes)).filter((barcode) => barcode.isClosed).map((barcode) => barcode.code).sort();
            must(books, { pickup: closed, picked: closed.length }, lab, note);
            expect(books.collected, note).toEqual(closed);
            expect(waiting('A'), note).toEqual([]);
            const told = lab.trace.filter((line) => line.split(' ').slice(1, 3).join(' ') === 'A toast');
            const undone = told.some((line) => line.includes('ត្រូវបានត្រឡប់ដើមវិញ')), unproven = told.some((line) => line.includes('មិនទាន់បញ្ជាក់ស្ថានភាពនេះ'));
            if (undone || unproven) refused++;
            if (undone) expect(told.filter((line) => line.includes('ស្ថានភាពបានរក្សាទុក') || line.includes('មិនទាន់បញ្ជាក់ស្ថានភាពនេះ')), note + ' · សារពីរផ្ទុយគ្នា').toEqual([]);
            lab.close();
        }
        if (backend === 'firebase' || how === 'cut-before') expect(refused, 'ករណីដែលអេក្រង់ប្រាប់ថាមិនបានរក្សាទុក').toBeGreaterThan(0);
        else expect(refused, 'Supabase ផ្ញើ op ដដែលម្តងទៀត ➜ ដឹងថាចុះរួច').toBe(0);
        if (paired) expect(between, 'ចេញពីបញ្ជី និងចូលធុងព្រមគ្នា').toBe(0);
        else expect(between, 'ករណីដែលកញ្ចប់មិននៅកន្លែងណា').toBeGreaterThan(0);
    }, LONG);

    /** App របស់ទូរស័ព្ទទី 1 បិទក្រោយបញ្ជីបិទ តែមុនរាប់ «យករួច» · ភ្ញាក់ម្តងទៀតមួយម៉ោងក្រោយ ពេលទូរស័ព្ទទី 2 កំពុងផ្លាស់កញ្ចប់ចូលធុង ➜ ការរង់ចាំរាប់ពីពេលដែលវារកកញ្ចប់មិនឃើញ មិនមែនពីពេលចុចបិទ។ */
    it.each(Object.keys(CLOSE))('%s ៖ ទូរស័ព្ទទី 1 ភ្ញាក់មួយម៉ោងក្រោយ ហើយកញ្ចប់កំពុងផ្លាស់ចូលធុង', async (close) => {
        const scene = await prepareScene(backend, TOGGLE, TITLE, script, oldServer);
        let between = 0;
        for (const leaving of every(12)) {
            lab = fromScene(scene, script, leaving);
            let first = await lab.open('A');
            const second = await lab.open('B'), seen: string[] = [];
            lab.faults = every(12).map((call) => ({ device: 'A', call, how: 'meanwhile' as const, meanwhile: () => { if (!first.dead && closedCodes(lab!).length) first.kill(); } }));
            await lab.finish(first.start('បិទ', CLOSE[close]));
            expect([first.dead, closedCodes(lab).length > 0, lab.books().picked], 'លក្ខខណ្ឌមុន ៖ បញ្ជីបិទ តែមិនទាន់រាប់').toEqual([true, true, 0]);
            await lab.run(3600000);
            lab.downMs = 6 * 60000;
            lab.faults = [{ device: 'B', call: leaving, how: 'cut-before' }];
            const away = second.start('លុប', (app) => app.deleteSingleItem(ROW));
            await lab.run(20000);
            const gap = !lab.books().history.length && !lab.books().trash.length;
            first = await lab.reopen(first);
            await lab.run(150000);
            if (gap) { between++; seen.push(...waiting('A')); }
            await lab.finish(away);
            await lab.run(600000);
            const note = `លុបដាច់នៅ ${leaving}`, books = lab.books();
            must(books, { ...MONEY }, lab, note);
            expect([...books.history, ...books.trash].sort(), note + ' · barcode មួយនៅកន្លែងតែមួយ').toEqual(['C1', 'C2']);
            const closed = [ROOTS.history, ROOTS.trash].flatMap((root) => Object.values((lab!.shop('a').raw(root) || {}) as Record<string, { barcodes: Record<string, { code: string; isClosed?: boolean }> }>))
                .flatMap((row) => Object.values(row.barcodes)).filter((barcode) => barcode.isClosed).map((barcode) => barcode.code).sort();
            must(books, { pickup: closed, picked: closed.length }, lab, note);
            expect(books.collected, note).toEqual(closed);
            expect(waiting('A'), note).toEqual([]);
            if (gap) expect(seen.length, note + ' · រង់ចាំពេលរកមិនឃើញ').toBeGreaterThan(0);
            lab.close();
        }
        if (paired) expect(between, 'ចេញពីបញ្ជី និងចូលធុងព្រមគ្នា').toBe(0);
        else expect(between, 'ករណីដែលកញ្ចប់មិននៅកន្លែងណា').toBeGreaterThan(0);
    }, LONG);
}
