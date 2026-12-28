/** ឆាកនៃធុងសំរាម ដែល App ពិតបង្កើត (`shop-lab.ts`) ➜ តេស្តរំខាន និងអ្នកធៀបកូដចាស់/ថ្មី ប្រើរួមគ្នា។ */
import { isDeepStrictEqual } from 'node:util';
import type vm from 'node:vm';
import { type Backend, type Device, LAB_DAY, LAB_NOW, ROOTS, ShopLab } from './shop-lab';

export type Books = ReturnType<ShopLab['books']>;
export type Scene = { codes: string[]; ready: (device: Device) => Promise<void>; held: Partial<Books>; after: Partial<Books> };
export type Prepared = { lab: ShopLab; id: string; calls: number };

const ROW = 'id_1758000000001_aaaa1';
const BORN = LAB_NOW - 3600000;
const LEDGER = { codDollar: 100, dodDollar: 20, totalCount: 10 };
const FULL = { daily: [100, 20, 10], monthly: [100, 20, 10] };
const TAKEN = { daily: [93, 18, 9], monthly: [93, 18, 9] };
const PRICES: Record<string, [number, number]> = { C1: [7, 2], C2: [3, 0] };

const act = async (device: Device, name: string, ...args: unknown[]) => { await device.lab.finish(device.start(name, (app) => app[name](...args))); await device.lab.run(5000); };

export const RESTORE_SCENES: Record<string, Scene> = {
    'ដក barcode មួយ': { codes: ['C1', 'C2'], ready: (device) => act(device, 'removeSingleBarcode', ROW, 'C1'),
        held: { history: ['C2'], trash: ['C1'], ...TAKEN, pickup: [], picked: 0 }, after: { history: ['C1', 'C2'], ...FULL, pickup: [], picked: 0 } },
    'ដក barcode ដែលយករួច': { codes: ['C1', 'C2'], ready: async (device) => { await act(device, 'applyBarcodeCloseChange', ROW, 'C1', true, { showModal: false }); await act(device, 'removeSingleBarcode', ROW, 'C1'); },
        held: { history: ['C2'], trash: ['C1'], ...TAKEN, pickup: [], picked: 0 }, after: { history: ['C1', 'C2'], ...FULL, pickup: ['C1'], picked: 1 } },
    'ដក barcode ចុងក្រោយ': { codes: ['C1'], ready: (device) => act(device, 'removeSingleBarcode', ROW, 'C1'),
        held: { history: [], trash: ['C1'], ...TAKEN, pickup: [], picked: 0 }, after: { history: ['C1'], ...FULL, pickup: [], picked: 0 } },
    'លុបកញ្ចប់ដែលយករួច': { codes: ['C1', 'C2'], ready: async (device) => { await act(device, 'toggleCloseStatus', ROW); await act(device, 'deleteSingleItem', ROW); },
        held: { history: [], trash: ['C1', 'C2'], ...FULL, pickup: ['C1', 'C2'], picked: 2 }, after: { history: ['C1', 'C2'], ...FULL, pickup: ['C1', 'C2'], picked: 2 } }
};

export function must(books: Books, wanted: Partial<Books>, lab: ShopLab, note = '') {
    for (const [key, value] of Object.entries(wanted)) if (!isDeepStrictEqual(books[key as keyof Books], value)) {
        throw new Error(`${note} ${key} ៖ ${JSON.stringify(books[key as keyof Books])} ត្រូវជា ${JSON.stringify(value)}\n${lab.trace.map((line) => line.slice(0, 400)).join('\n')}`);
    }
}

function open(lab: ShopLab, name: string, backend: Backend, codes: string[]) {
    const shop = lab.shop(name);
    if (codes.length) {
        const barcodes = codes.map((code) => ({ code, time: `08:00:00 (${LAB_DAY})`, cod: PRICES[code][0], dod: PRICES[code][1], locker: 'N/A', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: BORN }));
        const cod = barcodes.reduce((sum, row) => sum + row.cod, 0), dod = barcodes.reduce((sum, row) => sum + row.dod, 0);
        shop.seed(`${ROOTS.history}/${ROW}`, { id: ROW, phone: '0960001111', scanDate: LAB_DAY, time: `08:00:00 (${LAB_DAY})`, createdAt: BORN, count: codes.length, cod, dod, price: cod + dod, isClosed: false, isCalled: false, barcode: codes[0], barcodes });
    }
    shop.seed(`${ROOTS.daily}/${LAB_DAY}`, LEDGER);
    shop.seed(`${ROOTS.monthly}/${LAB_DAY.slice(0, 7)}`, LEDGER);
    shop.seed('zoew_restore_policy/shop', { v: 1, mode: 'local', scope: backend === 'firebase' ? `https://shop-${name}.firebaseio.com` : `https://shop${name}abcdefghijklmnop.supabase.co#tenant-${name}`, branch: '', epoch: 1 });
}

/** ហាងថ្មីលើទិន្នន័យដូចឆាក ➜ រំខានម្តងមួយ ដោយមិនប៉ះឆាកដើម។ */
export function fromScene(scene: Prepared, script: vm.Script, seed: number) {
    const lab = new ShopLab(scene.lab.backend, script, seed);
    lab.now = scene.lab.now;
    lab.shop('a').copy(scene.lab.shop('a'));
    open(lab, 'b', lab.backend, []);
    return lab;
}

/** ធុងសំរាមពិត ➜ ហើយចំនួនការហៅ server នៃការស្តារធម្មតា (គ្មានរំខាន)។ */
export async function prepareScene(backend: Backend, title: string, script: vm.Script): Promise<Prepared> {
    const lab = new ShopLab(backend, script, 1), scene = RESTORE_SCENES[title];
    open(lab, 'a', backend, scene.codes);
    const maker = await lab.open('Z');
    await scene.ready(maker);
    maker.kill();
    must(lab.books(), { ...scene.held, half: 0 }, lab, title);
    const made = { lab, id: Object.keys(lab.shop().raw(ROOTS.trash))[0], calls: 0 }, plain = fromScene(made, script, 1), device = await plain.open('A');
    await plain.finish(device.restore(made.id));
    made.calls = device.calls;
    await plain.run(60000);
    must(plain.books(), { ...scene.after, trash: [], half: 0 }, plain, title);
    plain.close();
    return made;
}

/** ស្តារម្តងទៀតដូចបុគ្គលិក ៖ រង់ចាំ Sync ➜ សាក ➜ រង់ចាំ lease 2 នាទីផុត។ */
export async function finishRestore(device: Device, id: string) {
    for (let turn = 0; turn < 4 && device.shop.raw(`${ROOTS.trash}/${id}`); turn++) {
        await device.lab.finish(device.restore(id));
        await device.lab.run(turn ? 130000 : 20000);
    }
    await device.lab.run(300000);
}
