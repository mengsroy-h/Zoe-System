/** ឆាកនៃធុងសំរាម ដែល App ពិតបង្កើត (`shop-lab.ts`) ➜ តេស្តរំខាន និងអ្នកធៀបកូដចាស់/ថ្មី ប្រើរួមគ្នា។ */
import { isDeepStrictEqual } from 'node:util';
import type vm from 'node:vm';
import { type Backend, type Device, type Job, LAB_DAY, LAB_NOW, ROOTS, ShopLab } from './shop-lab';

export type Books = ReturnType<ShopLab['books']>;
export type Scene = { codes: string[]; ready: (device: Device) => Promise<void>; held: Partial<Books>; after: Partial<Books>; scan?: boolean; phone?: string };
export type Prepared = { lab: ShopLab; calls: number; whole: ReturnType<ShopLab['whole']>; start: (device: Device) => Job; left: (device: Device) => boolean };
/** ការងារមួយរបស់បុគ្គលិក ៖ ឆាក · របៀបចុចលើទិន្នន័យដែលឆាកបង្កើត · ពេលណានៅសល់ត្រូវធ្វើ។ */
export type Task = { title: string; scenes: Record<string, Scene>; on: (lab: ShopLab, scene: Scene) => Pick<Prepared, 'start' | 'left'> };

export const ROW = 'id_1758000000001_aaaa1';
const BORN = LAB_NOW - 3600000;
const LEDGER = { codDollar: 100, dodDollar: 20, totalCount: 10 };
const FULL = { daily: [100, 20, 10], monthly: [100, 20, 10] };
const TAKEN = { daily: [93, 18, 9], monthly: [93, 18, 9] };
const PRICES: Record<string, [number, number]> = { C1: [7, 2], C2: [3, 0] };

const act = async (device: Device, name: string, ...args: unknown[]) => { await device.lab.finish(device.start(name, (app) => app[name](...args))); await device.lab.run(5000); };

const RESTORE_SCENES: Record<string, Scene> = {
    'ដក barcode មួយ': { codes: ['C1', 'C2'], ready: (device) => act(device, 'removeSingleBarcode', ROW, 'C1'),
        held: { history: ['C2'], trash: ['C1'], ...TAKEN, pickup: [], picked: 0 }, after: { history: ['C1', 'C2'], ...FULL, pickup: [], picked: 0 } },
    'ដក barcode ដែលយករួច': { codes: ['C1', 'C2'], ready: async (device) => { await act(device, 'applyBarcodeCloseChange', ROW, 'C1', true, { showModal: false }); await act(device, 'removeSingleBarcode', ROW, 'C1'); },
        held: { history: ['C2'], trash: ['C1'], ...TAKEN, pickup: [], picked: 0 }, after: { history: ['C1', 'C2'], ...FULL, pickup: ['C1'], picked: 1 } },
    'ដក barcode ចុងក្រោយ': { codes: ['C1'], ready: (device) => act(device, 'removeSingleBarcode', ROW, 'C1'),
        held: { history: [], trash: ['C1'], ...TAKEN, pickup: [], picked: 0 }, after: { history: ['C1'], ...FULL, pickup: [], picked: 0 } },
    'លុបកញ្ចប់ដែលយករួច': { codes: ['C1', 'C2'], ready: async (device) => { await act(device, 'toggleCloseStatus', ROW); await act(device, 'deleteSingleItem', ROW); },
        held: { history: [], trash: ['C1', 'C2'], ...FULL, pickup: ['C1', 'C2'], picked: 2 }, after: { history: ['C1', 'C2'], ...FULL, pickup: ['C1', 'C2'], picked: 2 } }
};
for (const scene of Object.values(RESTORE_SCENES)) scene.after.trash = [];

const close = (device: Device) => act(device, 'applyBarcodeCloseChange', ROW, 'C1', true, { showModal: false });
const REMOVE_SCENES: Record<string, Scene> = {
    'barcode មួយក្នុងចំណោមពីរ': { codes: ['C1', 'C2'], ready: async () => {},
        held: { history: ['C1', 'C2'], trash: [], ...FULL, pickup: [], picked: 0 }, after: { history: ['C2'], trash: ['C1'], ...TAKEN, pickup: [], picked: 0 } },
    'barcode ដែលយករួច': { codes: ['C1', 'C2'], ready: close,
        held: { history: ['C1', 'C2'], trash: [], ...FULL, pickup: ['C1'], picked: 1 }, after: { history: ['C2'], trash: ['C1'], ...TAKEN, pickup: [], picked: 0 } },
    'ស្កេនដក barcode ចុងក្រោយដែលយករួច': { codes: ['C1'], scan: true, ready: close,
        held: { history: ['C1'], trash: [], ...FULL, pickup: ['C1'], picked: 1 }, after: { history: [], trash: ['C1'], ...TAKEN, pickup: [], picked: 0 } }
};

const DELETE_SCENES: Record<string, Scene> = {
    'កញ្ចប់មាន barcode ពីរ': { codes: ['C1', 'C2'], ready: async () => {},
        held: { history: ['C1', 'C2'], trash: [], ...FULL, pickup: [], picked: 0 }, after: { history: [], trash: ['C1', 'C2'], ...FULL, pickup: [], picked: 0 } },
    'កញ្ចប់ដែលយករួចមួយ': { codes: ['C1', 'C2'], ready: close,
        held: { history: ['C1', 'C2'], trash: [], ...FULL, pickup: ['C1'], picked: 1 }, after: { history: [], trash: ['C1', 'C2'], ...FULL, pickup: ['C1'], picked: 1 } }
};

const CLEAR_SCENES: Record<string, Scene> = {
    'ថ្ងៃនេះមានកញ្ចប់មួយ យករួចមួយ barcode': { codes: ['C1', 'C2'], ready: close,
        held: { history: ['C1', 'C2'], trash: [], ...FULL, pickup: ['C1'], picked: 1 }, after: { history: [], trash: ['C1', 'C2'], ...FULL, pickup: ['C1'], picked: 1 } }
};

const SCANNED = { daily: [105, 21, 11], monthly: [105, 21, 11] };
const SCAN_SCENES: Record<string, Scene> = {
    'អតិថិជនថ្មី': { codes: ['C1'], phone: '0960003333', ready: async () => {},
        held: { history: ['C1'], trash: [], ...FULL, pickup: [], picked: 0 }, after: { history: ['C1', 'C3'], trash: [], ...SCANNED, pickup: [], picked: 0 } },
    'អតិថិជនមានកញ្ចប់រួច': { codes: ['C1'], phone: '0960001111', ready: async () => {},
        held: { history: ['C1'], trash: [], ...FULL, pickup: [], picked: 0 }, after: { history: ['C1', 'C3'], trash: [], ...SCANNED, pickup: [], picked: 0 } }
};

/** ស្កេន ➜ បំពេញប្រអប់ ➜ «យល់ព្រម» (ឬ «រំលង») ដូចបុគ្គលិក។ */
export function scanIn(app: Device['app'], code: string, phone: string, cod = '5', dod = '1', say: (text: string) => void = () => {}) {
    const typed: Record<string, string> = { modalPhoneInput: phone, modalCodInput: cod, modalDodInput: dod, modalLockerInput: '' };
    for (const name of Object.keys(typed)) app.refTo(name)({ value: '', focus() {}, isConnected: true });
    app.triggerScanAction(code, (outcome: string) => say('report ' + code + ' ' + outcome));
    if (app.scanState.pendingBarcode !== code) return undefined;
    for (const [name, value] of Object.entries(typed)) app.refTo(name)({ value, focus() {}, isConnected: true });
    return app.confirmPhone(!phone);
}

const inRow = (device: Device, code: string) => Object.values(device.shop.raw(`${ROOTS.history}/${ROW}/barcodes`) || {}).some((barcode) => (barcode as { code: string }).code === code);
const scanned = (app: Device['app']) => { app.uiState.pendingScannedRemoval = { itemId: ROW, barcodeCode: 'C1' }; return app.confirmScannedRemoval(); };
export const TASKS = {
    restore: { title: 'ស្តារ', scenes: RESTORE_SCENES, on: (lab) => {
        const id = Object.keys(lab.shop().raw(ROOTS.trash))[0];
        return { start: (device) => device.restore(id), left: (device) => !!device.shop.raw(`${ROOTS.trash}/${id}`) };
    } },
    remove: { title: 'ដក', scenes: REMOVE_SCENES, on: (_lab, scene) => ({
        start: (device) => device.start('remove C1', scene.scan ? scanned : (app) => app.removeSingleBarcode(ROW, 'C1')), left: (device) => inRow(device, 'C1')
    }) },
    delete: { title: 'លុប', scenes: DELETE_SCENES, on: () => ({ start: (device) => device.start('delete', (app) => app.deleteSingleItem(ROW)), left: (device) => !!device.shop.raw(`${ROOTS.history}/${ROW}`) }) },
    clear: { title: 'លុបប្រវត្តិ', scenes: CLEAR_SCENES, on: () => ({ start: (device) => device.start('clear', (app) => app.clearHistory()), left: (device) => !!device.shop.raw(`${ROOTS.history}/${ROW}`) }) },
    scan: { title: 'ស្កេនចូល', scenes: SCAN_SCENES, on: (_lab, scene) => ({
        start: (device) => device.start('scan C3', (app) => scanIn(app, 'C3', scene.phone!, '5', '1', (text) => device.lab.say(device, text))),
        left: (device) => !JSON.stringify(device.shop.raw(ROOTS.history) || {}).includes('"code":"C3"')
    }) }
} satisfies Record<string, Task>;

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
        for (const code of codes) shop.seed(`zoew_barcode_registry/${code}`, true as never);
    }
    shop.seed(`${ROOTS.daily}/${LAB_DAY}`, LEDGER);
    shop.seed(`${ROOTS.monthly}/${LAB_DAY.slice(0, 7)}`, LEDGER);
    shop.seed('zoew_restore_policy/shop', { v: 1, mode: 'local', scope: backend === 'firebase' ? `https://shop-${name}.firebaseio.com` : `https://shop${name}abcdefghijklmnop.supabase.co#tenant-${name}`, branch: '', epoch: 1 });
}

/** ហាងថ្មីលើទិន្នន័យដូចឆាក ➜ រំខានម្តងមួយ ដោយមិនប៉ះឆាកដើម។ */
export function fromScene(scene: Prepared, script: vm.Script, seed: number) {
    const lab = new ShopLab(scene.lab.backend, script, seed);
    lab.now = scene.lab.now;
    lab.refusesPairs = scene.lab.refusesPairs;
    lab.shop('a').copy(scene.lab.shop('a'));
    open(lab, 'b', lab.backend, []);
    return lab;
}

/** ឆាកពិត ➜ ហើយចំនួនការហៅ server នៃការងារធម្មតា (គ្មានរំខាន)។ */
export async function prepareScene(backend: Backend, task: Task, title: string, script: vm.Script, refusesPairs = false): Promise<Prepared> {
    const lab = new ShopLab(backend, script, 1), scene = task.scenes[title];
    lab.refusesPairs = refusesPairs;
    open(lab, 'a', backend, scene.codes);
    const maker = await lab.open('Z');
    await scene.ready(maker);
    maker.kill();
    must(lab.books(), { ...scene.held, half: 0 }, lab, title);
    const made: Prepared = { lab, calls: 0, whole: lab.whole(), ...task.on(lab, scene) }, plain = fromScene(made, script, 1), device = await plain.open('A');
    await plain.finish(made.start(device));
    made.calls = device.calls;
    await plain.run(60000);
    must(plain.books(), { ...scene.after, half: 0 }, plain, title);
    made.whole = plain.whole();
    if (made.whole.receipts.length || made.whole.kept.length) throw new Error(`${title} សល់ភស្តុតាងដោយគ្មានរំខាន ៖ ${JSON.stringify(made.whole)}`);
    plain.close();
    return made;
}

/** ធ្វើម្តងទៀតដូចបុគ្គលិក ៖ រង់ចាំ Sync ➜ សាក ➜ រង់ចាំ lease 2 នាទីផុត ➜ សោក្នុងឧបករណ៍ត្រូវដោះអស់ បើមិនដូច្នេះ ការងារបន្ទាប់លើកញ្ចប់នោះជាប់។ */
export async function finishTask(scene: Prepared, device: Device) {
    for (let turn = 0; turn < 4 && scene.left(device); turn++) {
        await device.lab.finish(scene.start(device));
        await device.lab.run(turn ? 130000 : 20000);
    }
    await device.lab.run(300000);
    const { cleanupInFlight, restoreInFlight, uiState, viewState } = device.app, held = [...cleanupInFlight, ...restoreInFlight, uiState.scanRemoveInFlight, viewState.phoneModalBusy].filter(Boolean);
    if (held.length) throw new Error(`ការងារចប់ តែសោនៅជាប់ ៖ ${JSON.stringify(held)}\n${device.lab.trace.slice(-60).join('\n')}`);
}
