// បោះបង់ក្នុងផ្ទាំងកូន ➜ ត្រឡប់ទៅបញ្ជីដែលបើកវា ហើយមិនទុកគោលដៅចាស់ឲ្យការបញ្ជាក់លើកក្រោយ
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EditBarcodePriceModal } from '../../../../ZoeW/src/app/components/modals/EditBarcodePriceModal';
import { EditPhoneModal } from '../../../../ZoeW/src/app/components/modals/EditPhoneModal';
import { PermanentDeleteWarningModal } from '../../../../ZoeW/src/app/components/modals/PermanentDeleteWarningModal';
import { RecentlyDeletedModal } from '../../../../ZoeW/src/app/components/modals/RecentlyDeletedModal';
import { RestoreWarningModal } from '../../../../ZoeW/src/app/components/modals/RestoreWarningModal';
import { ViewListModal } from '../../../../ZoeW/src/app/components/modals/ViewListModal';
import { fieldValue } from '../../../../ZoeW/src/app/refs';
import { modalIsOpen } from '../../../../ZoeW/src/core/modals';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { closeEditBarcodeModal, openEditBarcodePriceModal, openViewListModal } from '../../../../ZoeW/src/features/barcode-ops';
import { cancelPermanentDelete, executePermanentDelete, executeRestoreItem, promptPermanentDelete } from '../../../../ZoeW/src/features/restore';
import { cancelRestoreItem, openRecentlyDeletedModal, promptRestoreDeletedItem } from '../../../../ZoeW/src/features/trash';
import { configureFixtureBackend } from './helpers/accepted-session';
import { mount, step, unmount } from './native/react-harness';

const CODE = '77130500000001';
const parcel = (id: string) => ({ id, phone: '000000001', cod: 3, dod: 1, createdAt: 1, timestamp: 1, barcodes: [{ code: CODE, cod: 3, dod: 1, src: 'sheet' }] });
const open = () => ['viewListModal', 'editBarcodePriceModal', 'recentlyDeletedModal', 'restoreWarningModal', 'permanentDeleteWarningModal'].filter(modalIsOpen);

beforeEach(() => {
    configureFixtureBackend('dialog-return-path');
    firebaseState.fb = { ref: vi.fn(), runTransaction: vi.fn(), update: vi.fn(), get: vi.fn() } as any;
    Object.assign(uiState, { modalDisplay: {}, modalStack: [], isModalOpen: false, activeParentItemId: null, activeEditingBarcode: null, pendingPermanentDeleteId: null });
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/TEST/exec?code={barcode}' }));
    Object.assign(dataState, { scanHistory: [parcel('row1')], deletedItems: [{ ...parcel('gone1'), deletedAt: 2, trashReason: 'delete' }] });
    mount(<><ViewListModal /><EditBarcodePriceModal /><EditPhoneModal /><RecentlyDeletedModal /><RestoreWarningModal /><PermanentDeleteWarningModal /></>);
});
afterEach(() => { unmount(); localStorage.clear(); Object.assign(dataState, { scanHistory: [], deletedItems: [] }); Object.assign(uiState, { modalDisplay: {}, modalStack: [], isModalOpen: false }); });

it('កែតម្លៃ ➜ បោះបង់ ➜ ត្រឡប់ទៅបញ្ជីកញ្ចប់របស់ភ្ញៀវដដែល', () => {
    step(() => openViewListModal('row1'));
    expect(open()).toEqual(['viewListModal']);
    step(() => openEditBarcodePriceModal('row1', CODE));
    expect([open(), fieldValue('editBcCodInput'), fieldValue('editBcDodInput')]).toEqual([['editBarcodePriceModal'], '3', '1']);
    step(closeEditBarcodeModal);
    expect(open()).toEqual(['viewListModal']);
    expect(document.getElementById('viewListModal')!.textContent).toContain(CODE);
});

it.each([['កែតម្លៃ', 'editPriceBusy', 'editBcSaveBtn'], ['កែលេខទូរស័ព្ទ', 'editPhoneBusy', 'editPhoneSaveBtn']] as const)(
    '%s ៖ កំពុងរក្សាទុក ➜ «រក្សាទុក» ចុចមិនបាន · ចប់ ➜ ចុចបានវិញ · ផ្ទាំងម្ខាងទៀតមិនប៉ះពាល់', (_name, field, button) => {
        const off = (id: string) => (document.getElementById(id) as HTMLButtonElement).disabled;
        const other = button === 'editBcSaveBtn' ? 'editPhoneSaveBtn' : 'editBcSaveBtn';
        expect([off(button), off(other)]).toEqual([false, false]);
        step(() => { viewState[field] = {}; });
        expect([off(button), off(other)]).toEqual([true, false]);
        step(() => { viewState[field] = null; });
        expect([off(button), off(other)]).toEqual([false, false]);
    });

it('លុបជាអចិន្ត្រៃយ៍ ➜ បោះបង់ ➜ ត្រឡប់ទៅធុងសំរាម · ការបញ្ជាក់យឺតមិនលុបកញ្ចប់ដែលបានបោះបង់', async () => {
    step(openRecentlyDeletedModal);
    step(() => promptPermanentDelete('gone1'));
    expect([open(), uiState.pendingPermanentDeleteId]).toEqual([['permanentDeleteWarningModal'], 'gone1']);
    step(cancelPermanentDelete);
    expect([open(), uiState.pendingPermanentDeleteId]).toEqual([['recentlyDeletedModal'], null]);
    await executePermanentDelete();
    step(() => {});
    expect(dataState.deletedItems.map((row) => row.id)).toEqual(['gone1']);
    for (const call of ['runTransaction', 'update', 'get'] as const) expect((firebaseState.fb as any)[call], call).not.toHaveBeenCalled();
});

it('ស្តារ ➜ បោះបង់ ➜ ត្រឡប់ទៅធុងសំរាម · ការបញ្ជាក់យឺតមិនស្តារកញ្ចប់', async () => {
    step(openRecentlyDeletedModal);
    step(() => promptRestoreDeletedItem('gone1'));
    expect([open(), uiState.pendingRestoreId]).toEqual([['restoreWarningModal'], 'gone1']);
    step(cancelRestoreItem);
    expect([open(), uiState.pendingRestoreId]).toEqual([['recentlyDeletedModal'], null]);
    await executeRestoreItem();
    step(() => {});
    expect([dataState.deletedItems.map((row) => row.id), dataState.scanHistory.map((row) => row.id)]).toEqual([['gone1'], ['row1']]);
    for (const call of ['runTransaction', 'update', 'get'] as const) expect((firebaseState.fb as any)[call], call).not.toHaveBeenCalled();
});

it('ផ្ទាំងដែលមិននៅលើទំព័រ ➜ មិនរាប់ថាបើក (App មិនរង់ចាំផ្ទាំងមើលមិនឃើញ)', () => {
    unmount();
    openViewListModal('row1');
    expect(open()).toEqual([]);
    mount(<ViewListModal />);
    step(() => openViewListModal('row1'));
    expect(open()).toEqual(['viewListModal']);
});
