import { beforeEach, describe, expect, it, vi } from 'vitest';

const pull = vi.hoisted(() => ({ sheet: true, fetch: async () => {}, scope: 'shop-A', enqueued: [] as string[][], toasts: [] as string[], fetches: 0 }));
vi.mock('../../../../ZoeW/src/services/lookup-mode', async (load) => ({ ...(await load<object>()), getLookupApiConfig: () => ({ enabled: true }) }));
vi.mock('../../../../ZoeW/src/services/lookup-request', () => ({ lookupSecretLocked: () => false }));
vi.mock('../../../../ZoeW/src/features/data-source', () => ({ sheetLookupConnected: () => pull.sheet }));
vi.mock('../../../../ZoeW/src/features/customer-table', () => ({
    fetchCustomerDataTableRows: () => { pull.fetches++; return pull.fetch(); } }));
vi.mock('../../../../ZoeW/src/features/customer-table-rows', () => ({ customerTableIsTrusted: () => true }));
vi.mock('../../../../ZoeW/src/features/scan-queue', () => ({
    SCAN_QUEUE_MAX: 3, openScanQueueModal: () => {},
    enqueueScannedBarcodes: (codes: string[]) => { pull.enqueued.push(codes); return { added: codes.length, used: 0, queued: 0, full: 0 }; } }));
vi.mock('../../../../ZoeW/src/features/scan-shared', () => ({ scanQueueActive: () => true, scanQueueState: { rows: [] } }));
vi.mock('../../../../ZoeW/src/core/session-verification', () => ({ sessionUserActionAllowed: () => true }));
vi.mock('../../../../ZoeW/src/core/shop-scope', () => ({ liveShopScope: () => pull.scope, shopScopePending: () => false }));
vi.mock('../../../../ZoeW/src/domain/registry', () => ({ isBarcodeAlreadyUsed: (code: string) => code === 'OLD1' }));
vi.mock('../../../../ZoeW/src/ui/toast', () => ({ showToast: (text: string) => { pull.toasts.push(text); } }));
vi.mock('../../../../ZoeW/src/ui/modal', () => ({ closeModal: () => {}, openModalHelper: () => {} }));
vi.mock('../../../../ZoeW/src/features/pin-flow', () => ({ isPinFlowPending: () => false, resumeInSameSession: (run: () => unknown) => run }));
vi.mock('../../../../ZoeW/src/features/pin', () => ({ requestPinBeforeConfig: () => {} }));

import { registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { firebaseState, lookupState, uiState } from '../../../../ZoeW/src/core/state';
import { pullSheetListToScanQueue } from '../../../../ZoeW/src/features/sheet-list-pull';
import { acceptAsk, dropAsk } from '../../../../ZoeW/src/ui/ask';

const freshRows = (rows: any[]) => async () => {
    lookupState.customerDataTableFetchGeneration++;
    lookupState.customerDataTableRows = rows;
    lookupState.customerDataTableLastFailedAt = 0;
};

describe('ទាញបញ្ជីពី Sheet ៖ លំហូរពេញ', () => {
    beforeEach(() => {
        Object.assign(pull, { sheet: true, scope: 'shop-A', enqueued: [], toasts: [], fetches: 0 });
        lookupState.customerDataTableRows = [{ barcode: 'STALE' }];
        lookupState.customerDataTableLastFailedAt = 0;
        globalThis.confirm = () => true;
    });
    it('ទាញបាន ➜ ដាក់តែកូដថ្មីចូលជួរ (ជួរចុងក្រោយ តាមកន្លែងទំនេរ)', async () => {
        pull.fetch = freshRows([{ barcode: 'OLD1' }, { barcode: 'N1' }, { barcode: 'N2' }, { barcode: 'N3' }, { barcode: 'N4' }]);
        await pullSheetListToScanQueue();
        expect(pull.enqueued).toEqual([['N2', 'N3', 'N4']]);
    });
    it('ទាញបរាជ័យ ឬមិនបានទាញថ្មី ➜ មិនប្រើតារាងចាស់ក្នុង cache ទេ', async () => {
        pull.fetch = async () => { lookupState.customerDataTableLastFailedAt = 1; };
        await pullSheetListToScanQueue();
        lookupState.customerDataTableLastFailedAt = 0;
        pull.fetch = async () => {};
        await pullSheetListToScanQueue();
        pull.fetch = async () => { lookupState.customerDataTableFetchGeneration++; lookupState.customerDataTableLastFailedAt = 1; };
        await pullSheetListToScanQueue();
        expect(pull.fetches).toBe(3);
        expect(pull.enqueued).toEqual([]);
        expect(pull.toasts.filter((text) => text.startsWith('❌'))).toHaveLength(3);
    });
    it('ប្តូរហាង ឬ Login ថ្មីពេលកំពុងទាញ ឬពេលសួរបញ្ជាក់ ➜ មិនដាក់កូដចូលជួរហាងថ្មី', async () => {
        pull.fetch = async () => { await freshRows([{ barcode: 'N1' }])(); pull.scope = 'shop-B'; };
        await pullSheetListToScanQueue();
        pull.scope = 'shop-A';
        pull.fetch = async () => { await freshRows([{ barcode: 'N1' }])(); firebaseState.authGeneration++; };
        await pullSheetListToScanQueue();
        pull.fetch = freshRows([{ barcode: 'N1' }]);
        globalThis.confirm = () => { firebaseState.authGeneration++; return true; };
        await pullSheetListToScanQueue();
        expect(pull.fetches).toBe(3);
        expect(pull.enqueued).toEqual([]);
    });
    /* សំណួរនេះលោតឡើងក្រោយរង់ចាំបណ្តាញ ➜ Enter ពីម៉ាស៊ីនស្កេនឆ្លើយ `confirm()` របស់ browser ជំនួសមនុស្ស */
    it('សំណួរមុនដាក់ចូលជួរ ជាផ្ទាំងរបស់ App ៖ រង់ចាំមនុស្សឆ្លើយ · «ត្រឡប់ក្រោយ» ➜ មិនដាក់', async () => {
        const native = vi.fn(() => true);
        globalThis.confirm = native;
        registerModalMeta('askModal', {});
        try {
            pull.fetch = freshRows([{ barcode: 'N1' }, { barcode: 'N2' }]);
            const refused = pullSheetListToScanQueue();
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(native).not.toHaveBeenCalled();
            expect(uiState.askQuestion.text).toMatch(/^ដាក់ 2 Barcode ពី Sheet ចូលជួរ/);
            expect(pull.enqueued).toEqual([]);
            dropAsk();
            await refused;
            expect(pull.enqueued).toEqual([]);

            const accepted = pullSheetListToScanQueue();
            await new Promise((resolve) => setTimeout(resolve, 0));
            acceptAsk();
            await accepted;
            expect(pull.enqueued).toEqual([['N1', 'N2']]);

            const otherShop = pullSheetListToScanQueue();
            await new Promise((resolve) => setTimeout(resolve, 0));
            pull.scope = 'shop-B';
            acceptAsk();
            await otherShop;
            expect(pull.enqueued).toHaveLength(1);
            expect(native).not.toHaveBeenCalled();
        } finally {
            unregisterModalMeta('askModal');
        }
    });
    it('មិនមែន Sheet Lookup (ឧ. ភ្ជាប់ ZTO) ➜ មិនទាញទេ', async () => {
        pull.sheet = false;
        pull.fetch = freshRows([{ barcode: 'N1' }]);
        await pullSheetListToScanQueue();
        expect(pull.fetches).toBe(0);
        expect(pull.enqueued).toEqual([]);
    });
    it('ចុចពីរដងជាប់ ➜ ទាញតែម្តង', async () => {
        let release = () => {};
        pull.fetch = () => new Promise<void>((resolve) => { release = () => { void freshRows([{ barcode: 'N1' }])().then(resolve); }; });
        const first = pullSheetListToScanQueue();
        await pullSheetListToScanQueue();
        release();
        await first;
        expect(pull.fetches).toBe(1);
        expect(pull.enqueued).toEqual([['N1']]);
    });
});
