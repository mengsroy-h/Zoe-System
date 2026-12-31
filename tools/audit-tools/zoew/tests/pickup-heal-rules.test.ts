/**
 * ⛔ ការកែ «យករួច» និងចំណូលតាមថ្ងៃយកដោយខ្លួនឯង (`pickup-heal`) ៖ កែតែអ្វីដែលកញ្ចប់មួយគត់បញ្ជាក់។
 *    barcode ដដែលនៅ ២ កន្លែង · កញ្ចប់កំពុងមានអ្នកធ្វើការ · Reset ដើររួច · អានមិនបាន ➜ មិនទាយ មិនសរសេរ។
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { DB_LISTENER_KEY_DAILY_COLLECTED, DB_LISTENER_KEY_DAILY_PICKUP, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { findPickupMismatches, settlePickupBeforeMove, settlePickupCopies } from '../../../../ZoeW/src/domain/pickup-heal';
import { SERVER_NOW as NOW, memoryServer } from './helpers/memory-server';

const HOUR = 3600000, DAY = '2027-01-15', PHONE = '012345678', OTHER = '098765432';
const HISTORY = 'zoew_scan_history_cod_dod/', TRASH = 'zoew_recently_deleted_cod_dod/', PICKUP = 'zoew_daily_pickup_cod_dod/' + DAY, MIRROR = 'zoew_daily_collected_cod_dod/';
const server = memoryServer('heal');
const barcode = (code: string, more: object = {}) => ({ code, createdAt: NOW - 5 * HOUR, closedAt: NOW - 3 * HOUR, cod: 2, dod: 1, isClosed: true, ...more });
const open = (code: string) => barcode(code, { isClosed: false, closedAt: undefined });
const row = (id: string, barcodes: any[], more: object = {}): any => ({ id, phone: PHONE, scanDate: DAY, createdAt: NOW - 5 * HOUR, barcodes, ...more });
const binned = (id: string, barcodes: any[], more: object = {}) => row(id, barcodes, { deletedAt: NOW - 1000, trashGeneration: 1, trashReason: 'pickup', ...more });
const counted = (keys: Record<string, string>, epoch = 0) => {
    const phones: Record<string, number> = {};
    Object.values(keys).forEach((phone) => { phones[phone] = (phones[phone] || 0) + 1; });
    return { pickupRevision: 3, pickupResetEpoch: epoch, packagesPickedUp: Object.keys(keys).length, pickedUpBarcodes: keys, pickedUpPhones: phones };
};
const leaf = { c: 2, d: 1 };

/** ដាក់ Server និងទិដ្ឋភាពរបស់ App ឲ្យដូចគ្នា។ */
function world({ history = [], trash = [], picked = {}, epoch = 0, collected = {} }: { history?: any[]; trash?: any[]; picked?: Record<string, string>; epoch?: number; collected?: Record<string, Record<string, any>> }) {
    history.forEach((item) => server.put(HISTORY + item.id, item)); trash.forEach((item) => server.put(TRASH + item.id, item));
    server.put(PICKUP, counted(picked, epoch)); Object.entries(collected).forEach(([day, leaves]) => server.put(MIRROR + day, leaves));
    Object.assign(dataState, { scanHistory: history, deletedItems: trash, dailyPickupData: { [DAY]: counted(picked, epoch) }, dailyCollectedData: collected });
}
const picked = () => server.at(PICKUP + '/pickedUpBarcodes');
const found = () => findPickupMismatches().map(({ id, inTrash, keys }) => ({ id, inTrash, keys }));
const settleFound = async () => { for (const { id, inTrash, day } of findPickupMismatches()) expect(await settlePickupCopies(day, [{ id, inTrash }])).toBe(true); };

beforeEach(() => { server.start(); });
afterEach(() => server.stop());

describe('រកកន្លែងដែលខុស (`findPickupMismatches`)', () => {
    it.each<[string, Parameters<typeof world>[0], Record<string, string> | null, Record<string, any> | null]>([
        ['បិទ តែមិនទាន់រាប់', { history: [row('r1', [barcode('A')])] }, { A: PHONE }, { A: leaf }],
        ['បើក តែនៅរាប់ជាយករួច', { history: [row('r1', [open('A')])], picked: { A: PHONE }, collected: { [DAY]: { A: leaf } } }, null, null],
        ['រាប់ក្រោមលេខទូរស័ព្ទផ្សេង', { history: [row('r1', [barcode('A')])], picked: { A: OTHER }, collected: { [DAY]: { A: leaf } } }, { A: PHONE }, { A: leaf }],
        ['ចំណូលតាមថ្ងៃយកខុសចំនួន', { history: [row('r1', [barcode('A')])], picked: { A: PHONE }, collected: { [DAY]: { A: { c: 9, d: 9 } } } }, { A: PHONE }, { A: leaf }],
        ['ដកលុយរួច ហើយនៅធុងសំរាម ➜ មិនរាប់', { trash: [binned('t1', [barcode('A')], { trashReason: 'remove' })], picked: { A: PHONE }, collected: { [DAY]: { A: leaf } } }, null, null]
    ])('%s ➜ កែតាមកញ្ចប់ ហើយជុំក្រោយគ្មានអ្វីខុស', async (_title, given, pickedAfter, leavesAfter) => {
        world(given);
        expect(found()).toHaveLength(1);
        await settleFound();
        expect([picked(), server.at(MIRROR + DAY)]).toEqual([pickedAfter, leavesAfter]);
        Object.assign(dataState, { dailyPickupData: { [DAY]: server.at(PICKUP) }, dailyCollectedData: { [DAY]: server.at(MIRROR + DAY) || {} } });
        expect(found()).toEqual([]);
    });

    it.each<[string, Parameters<typeof world>[0]]>([
        ['barcode ដដែលនៅ ២ កន្លែង', { history: [row('r1', [barcode('A')]), row('r2', [open('A')])] }],
        ['កញ្ចប់កំពុងស្តារ', { history: [row('r1', [barcode('A')], { restoreClaimId: 'x' })] }],
        ['កញ្ចប់កំពុងលុប', { history: [row('r1', [barcode('A')], { clearClaim: 'x' })] }],
        ['barcode កំពុងត្រូវយកចេញ', { history: [row('r1', [barcode('A', { trashClaim: 'x' })])] }],
        ['ច្បាប់ចម្លងកំពុងស្តារ', { trash: [binned('t1', [barcode('A')], { restoreClaim: { token: 'x' } })] }],
        ['Reset រួច ហើយគ្មានភស្តុតាងថាបិទក្រោយ Reset', { history: [row('r1', [barcode('A', { closedAt: undefined })])], epoch: 2 }],
        ['ជួរគ្មានថ្ងៃ ឬគ្មាន barcode', { history: [row('r1', [barcode('A')], { scanDate: undefined }), row('r2', [null, barcode('')])] }],
        ['បិទលើសរយៈពេលរក្សា ៧ ថ្ងៃ', { history: [row('r1', [barcode('A', { closedAt: NOW - 20 * 24 * HOUR })])], picked: { A: PHONE } }]
    ])('%s ➜ មិនប៉ះ', (_title, given) => {
        world(given);
        expect(found()).toEqual([]);
    });

    it('មានតែ barcode ដែលស្ទួនត្រូវទុក · barcode ផ្សេងក្នុងកញ្ចប់ដដែលនៅកែបាន', async () => {
        world({ history: [row('r1', [barcode('A'), barcode('B')]), row('r2', [open('A')])], picked: { A: PHONE }, collected: { [DAY]: { A: leaf } } });
        expect(found()).toEqual([{ id: 'r1', inTrash: false, keys: ['B'] }]);
        await settleFound();
        expect(picked()).toEqual({ A: PHONE, B: PHONE });
    });

    it('ចំណូលតាមថ្ងៃយកមិនទាន់ Sync ➜ កែតែ «យករួច»', () => {
        world({ history: [row('r1', [barcode('A')])] });
        dbListenerPendingPaths.add(DB_LISTENER_KEY_DAILY_COLLECTED);
        expect(findPickupMismatches().map((one) => JSON.parse(one.owed))).toEqual([{ marks: [{ key: 'A', phoneKey: PHONE, closed: true }], written: [], dropped: [] }]);
    });

    it('កំណត់ត្រាថ្ងៃខូចរាង ➜ មិនវាស់ «យករួច» របស់ថ្ងៃនោះ', () => {
        world({ history: [row('r1', [barcode('A')])], collected: { [DAY]: { A: leaf } } });
        dataState.dailyPickupData = { [DAY]: { ...counted({}), pickupRevision: -1 } } as any;
        expect(found()).toEqual([]);
    });
});

describe('កែ (`settlePickupCopies`)', () => {
    it('ជួរប្តូរថ្ងៃ ឬបាត់មុនកែ ➜ គ្មានការសរសេរ', async () => {
        world({ history: [row('r1', [barcode('A')])] });
        server.put(HISTORY + 'r1', row('r1', [barcode('A')], { scanDate: '2027-01-14' }));
        expect(await settlePickupCopies(DAY, [{ id: 'r1', inTrash: false }, { id: 'gone', inTrash: true }])).toBe(true);
        expect(server.writes).toEqual([]);
    });

    it('ប្តូរគណនីកណ្តាលទី ➜ ឈប់មុនសរសេរ', async () => {
        world({ history: [row('r1', [barcode('A')])] });
        server.onRead = (path) => { if (path === HISTORY + 'r1') firebaseState.authGeneration = 2; };
        expect(await settlePickupCopies(DAY, [{ id: 'r1', inTrash: false }])).toBe(false);
        expect(server.writes).toEqual([]);
    });

    it.each([[PICKUP, { A: leaf }, null], [MIRROR, { A: { c: 9, d: 9 } }, { A: PHONE }]])('Server បដិសេធ %s ➜ ប្រាប់ថាមិនទាន់ចប់ ហើយផ្នែកម្ខាងទៀតនៅត្រូវ', async (path, leaves, pickedAfter) => {
        world({ history: [row('r1', [barcode('A')])], collected: { [DAY]: { A: { c: 9, d: 9 } } } });
        server.denied.add(path);
        expect(await settlePickupCopies(DAY, [{ id: 'r1', inTrash: false }])).toBe(false);
        expect([picked(), server.at(MIRROR + DAY)]).toEqual([pickedAfter, leaves]);
    });
});

describe('មុនយកច្បាប់ចម្លងចេញពីធុងសំរាម (`settlePickupBeforeMove`)', () => {
    const copy = () => binned('t1', [barcode('A')]);
    it('គ្មានថ្ងៃ ឬគ្មាន id ➜ គ្មានអ្វីត្រូវកែ', async () => {
        for (const item of [null, { ...copy(), id: '' }, { ...copy(), scanDate: 'ចាស់' }]) expect(await settlePickupBeforeMove(item)).toBe(true);
        expect(server.writes).toEqual([]);
    });

    it('ត្រូវរួច ➜ ទៅមុខបានភ្លាម · ខុស ➜ កែសិន', async () => {
        world({ trash: [copy()], picked: { A: PHONE }, collected: { [DAY]: { A: leaf } } });
        expect([await settlePickupBeforeMove(copy()), server.writes]).toEqual([true, []]);
        world({ trash: [copy()] });
        server.put(MIRROR + DAY, null);
        expect(await settlePickupBeforeMove(copy())).toBe(true);
        expect([picked(), server.at(MIRROR + DAY)]).toEqual([{ A: PHONE }, { A: leaf }]);
    });

    it('បញ្ជី «យករួច» មិនទាន់ Sync · ថ្ងៃចាស់អានមិនបាន · ប្តូរគណនី ➜ មិនទាន់អនុញ្ញាត', async () => {
        world({ trash: [copy()] });
        dbListenerPendingPaths.add(DB_LISTENER_KEY_DAILY_PICKUP);
        expect(await settlePickupBeforeMove(copy())).toBe(false);
        dbListenerPendingPaths.clear();
        expect(await settlePickupBeforeMove(copy(), () => false)).toBe(false);
        Object.assign(firebaseState, { dailyWindowFrom: '2027-02-01', dailyArchiveState: 'idle' });
        try {
            server.unreadable.add(PICKUP);
            expect(await settlePickupBeforeMove(copy())).toBe(false);
            server.unreadable.clear();
            expect(await settlePickupBeforeMove(copy())).toBe(true);
            expect(picked()).toEqual({ A: PHONE });
        } finally { Object.assign(firebaseState, { dailyWindowFrom: '', dailyArchiveState: 'idle' }); }
    });
});
