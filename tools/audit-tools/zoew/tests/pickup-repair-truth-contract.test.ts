// Checker audit (deep audit 8 · C4): `pickupTruthMarks()` had no behavioural guard (a mutation survived every test):
// a barcode is closed when any copy of it (history or trash) is closed — never «the last copy read wins» (a resume would
// delete a counted pickup key).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pickupBarcodeKey, pickupCollectedKeys, pickupCopyMarks, pickupTruthMarks, readPickupTruthViews } from '../../../../ZoeW/src/domain/pickup';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { TX_OUTCOME_READ_TIMEOUT_MS } from '../../../../ZoeW/src/services/tx-outcome';
import { acceptFixtureSession } from './helpers/accepted-session';

const DAY = '2026-10-20';
const bc = (code: string, closed: boolean) => ({ code, isClosed: closed, closedAt: closed ? 1760000000000 : undefined, cod: 1, dod: 0, isDeducted: false });
const item = (id: string, barcodes: any[], extra: any = {}) => ({ id, phone: '0961234567', scanDate: DAY, barcodes, ...extra });

describe('C4 ៖ Barcode បិទ ពេលច្បាប់ចម្លងណាមួយបិទ', () => {
    const key = pickupBarcodeKey('ZTC4X1');
    it('history copy closed · trash copy open ➜ closed', () => {
        const marks = pickupTruthMarks(DAY, [key], [item('h1', [bc('ZTC4X1', true)])], [item('t1', [bc('ZTC4X1', false)], { trashReason: 'remove' })]);
        expect(marks.map((m: any) => [m.key, m.closed])).toEqual([[key, true]]);
    });

    it('history copy open · trash copy closed ➜ closed', () => {
        const marks = pickupTruthMarks(DAY, [key], [item('h1', [bc('ZTC4X1', false)])], [item('t1', [bc('ZTC4X1', true)], { trashReason: 'pickup' })]);
        expect(marks.map((m: any) => [m.key, m.closed])).toEqual([[key, true]]);
    });
});

describe('ច្បាប់ចម្លងណាខ្លះរាប់ជា «យករួច»', () => {
    const states = (row: any, inTrash: boolean) => Object.fromEntries(pickupCopyMarks(row, inTrash).map((m: any) => [m.key, m.closed]));
    const rows = [bc('ZTK1', true), bc('ZTK2', false), bc('ZTK3', true)];
    it('ជួរកំពុងស្តារ ៖ barcode ដែលការស្តារទើបបញ្ចូលមិនទាន់រាប់ · barcode ដើមរបស់ជួរនៅរាប់ដដែល', () => {
        const restoring = item('h1', rows, { restoreClaimId: 't1', restoreClaimToken: 'tok', restoreAddedCodes: JSON.stringify(['ZTK3']) });
        expect(states(restoring, false)).toEqual({ ZTK1: true, ZTK2: false });
        expect(states({ ...restoring, restoreAddedCodes: '{ខូច' }, false), 'មិនដឹងថាការស្តារបញ្ចូលអ្វី ➜ មិនរាប់ទាំងអស់').toEqual({});
        expect(states(item('h1', rows), false)).toEqual({ ZTK1: true, ZTK2: false, ZTK3: true });
    });
    it('ធុងសំរាមដែលបានដកលុយ (ដក · ត្រឡប់) ➜ គ្មាន barcode ណាបិទ · លុប និងយករួច ➜ រក្សាដដែល', () => {
        for (const trashReason of ['remove', 'returned']) expect(states(item('t1', rows, { trashReason }), true), trashReason).toEqual({ ZTK1: false, ZTK2: false, ZTK3: false });
        for (const trashReason of ['delete', 'pickup']) expect(states(item('t1', rows, { trashReason }), true), trashReason).toEqual({ ZTK1: true, ZTK2: false, ZTK3: true });
        expect([pickupCopyMarks(null, false), pickupCopyMarks(undefined, true)]).toEqual([[], []]);
    });
    it('ស្ថានភាពសម្រាប់ចំណូលប្រមូល ៖ ជួរផ្ទាល់ (ប្រវត្តិ ឬធុងសំរាម) ឬច្បាប់ចម្លង «យករួច» ដែលបិទ', () => {
        const keys = ['ZTK1', 'ZTK2', 'ZTK3'];
        const pickedCopy = item('t9', [bc('ZTK3', true), bc('ZTK2', false)], { trashReason: 'pickup' });
        expect(pickupCollectedKeys('h1', keys, [item('h0', rows), item('h1', [bc('ZTK1', true), bc('ZTK2', false)])], []), 'កាន់ក្នុងប្រវត្តិ (បិទ ឬបើក)').toEqual(['ZTK1', 'ZTK2']);
        expect(pickupCollectedKeys('t1', keys, [item('h0', rows)], [item('t0', rows, { trashReason: 'delete' }), item('t1', [bc('ZTK2', true)], { trashReason: 'delete' })]), 'កាន់ក្នុងធុងសំរាម').toEqual(['ZTK2']);
        expect(pickupCollectedKeys('h1', keys, [item('h1', [bc('ZTK1', true)])], [pickedCopy]), 'ច្បាប់ចម្លងយករួច ៖ តែ barcode ដែលបិទ').toEqual(['ZTK1', 'ZTK3']);
        expect(pickupCollectedKeys('h1', keys, [], [{ ...pickedCopy, trashReason: 'delete' }]), 'ច្បាប់ចម្លងលុបរបស់ជួរផ្សេងមិនរាប់').toEqual([]);
        expect(pickupCollectedKeys('h1', keys, [], [])).toEqual([]);
    });
});

// Re-audit A444 ៖ the pickup repair (resume · heal · rejected-close revert) reads both whole roots (history · trash, several MB in a big
// shop) within the 8 s outcome budget ➜ on a slow link it never finished and «យករួច» stayed unrepaired. Whole roots get the root budget.
describe('A444 ៖ ការអានការពិត «យករួច» ទាញឫសទាំងមូលក្នុងថវិកាឫស', () => {
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
    it('ឫសមកយឺតជាង TX_OUTCOME_READ_TIMEOUT_MS ➜ នៅតែអានបាន (មិនបរាជ័យនៅ ៨ វិនាទី)', async () => {
        const host = 'https://pickup-root-budget.firebaseio.com';
        const user = { uid: 'u1', getIdToken: async () => 'token' };
        localStorage.clear();
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: host }));
        Object.assign(firebaseState, { firebaseConfig: { databaseURL: host }, db: { app: { options: { databaseURL: host } } },
            fb: { ref: (_db: unknown, path: string) => ({ toString: () => host + '/' + path }) }, auth: { currentUser: user } });
        acceptFixtureSession();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const slowMs = TX_OUTCOME_READ_TIMEOUT_MS + 1500;
        vi.stubGlobal('fetch', async (url: string) => {
            const root = decodeURIComponent(new URL(String(url)).pathname).replace(/^\/|\.json$/g, '');
            await new Promise((r) => setTimeout(r, slowMs));
            return Response.json(root === 'zoew_scan_history_cod_dod' ? { h1: item('h1', [bc('ZTC4X1', true)]) } : {});
        });
        let out: any = null;
        let failed: any = null;
        readPickupTruthViews().then((v) => { out = v; }, (e) => { failed = e; });
        await vi.advanceTimersByTimeAsync(slowMs + 500);
        vi.useRealTimers();
        await vi.waitFor(() => expect(out || failed).toBeTruthy(), { timeout: 3000 }).catch(() => {});
        expect({ failed: failed && failed.message, history: out && out.history.map((i: any) => i.id) }).toEqual({ failed: null, history: ['h1'] });
    });
});
