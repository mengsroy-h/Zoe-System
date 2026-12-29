import { cancelLicenseInvitation } from '../features/license-invitations';
import { viewState } from '../core/view-state';
import { cancelZtoPalmSign } from '../features/zto-palm-sign';
import { modalIsOpen, openModalIds, setModalDisplay } from '../core/modals';
import { scanState, uiState } from '../core/state';
import { safeFocusScanner } from '../core/timezone';
import { clearLookupStatus } from '../features/auto-lookup';
import { hidePhoneSuggestions } from '../features/phone-suggest';
import { cancelZtoPalmLogin } from '../features/zto-palm-login';
import { askInApp, dropAsk } from './ask';
import { resumeScanVideo, stopCurrentStream } from '../services/camera-stream';

export function openModalHelper(modalId: string) {
    uiState.isModalOpen = true;
    hidePhoneSuggestions();
    setModalDisplay(modalId, 'flex');
}

export function closeModal(modalId?: string | null) {
    if (modalId === 'activationModal' || !modalId) {
        cancelLicenseInvitation();
        viewState.seatEnrollmentEpoch++;
        viewState.seatEnrollmentBusy = false;
    }
    if (modalId === 'ztoPalmSignModal') cancelZtoPalmSign();
    if (modalId === 'lookupApiConfigModal') cancelZtoPalmLogin();
    setModalDisplay(modalId, 'none');
    if (modalId === 'phoneModal') clearLookupStatus();
    if (modalId === 'askModal') dropAsk();
    uiState.isModalOpen = openModalIds().length > 0;
    if (modalId === 'phoneModal' || !uiState.isModalOpen) scanState.pendingBarcode = "";
    if (modalId === 'editPhoneModal' || !uiState.isModalOpen) uiState.editingItemId = null;
    if (modalId === 'callMarkModal' || !uiState.isModalOpen) uiState.markingItemId = null;
    if (!uiState.isModalOpen) {
        safeFocusScanner();
        resumeScanVideo();
    }
}

export async function dismissPhoneModal() {
    if (!modalIsOpen('phoneModal')) return;
    const parcel = scanState.pendingBarcode;
    const confirmed = await askInApp("តើអ្នកពិតជាចង់បោះបង់កញ្ចប់នេះមែនទេ? ព័ត៌មានដែលបានវាយបញ្ចូល (លេខទូរស័ព្ទ, Locker, COD, DOD) នឹងបាត់ ហើយកញ្ចប់នេះនឹងមិនត្រូវបានរក្សាទុកទេ។",
        'បោះបង់កញ្ចប់', () => modalIsOpen('phoneModal') && scanState.pendingBarcode === parcel);
    resumeScanVideo();
    if (!confirmed) return;
    closeModal('phoneModal');
}

export function cleanupResources() {
    stopCurrentStream();
    if (scanState.codeReader && typeof scanState.codeReader.reset === 'function') {
        try {
            scanState.codeReader.reset();
        } catch(e) {}
    }
    if (uiState.globalAudioCtx && uiState.globalAudioCtx.state !== 'closed') {
        try {
            uiState.globalAudioCtx.close();
        } catch(e) {}
        uiState.globalAudioCtx = null;
    }
}
