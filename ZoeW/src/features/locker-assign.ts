import { rowOperationActive } from '../services/row-operation-lock';
import type { ParcelRow } from '../domain/parcel';
import { viewState } from '../core/view-state';
import { firebaseState, uiState } from '../core/state';
import { captureClockOperation, getServerNow } from '../core/clock';
import { DB_LISTENER_KEY_HISTORY, sanitizePhoneNumber } from '../core/text';
import { safeFocusScanner } from '../core/timezone';
import { barcodeEntriesOf, normalizeBarcodesOf } from '../domain/barcode';
import { findLockerOccupant, getEntryCurrentLocker, isValidLockerName, lockerErrorFeedback, lockerSuccessFeedback, openLockerPicker } from './locker';
import { withTimeout } from '../services/network';
import { renderLockerList } from '../ui/entry-list';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { closeModal, openModalHelper } from '../ui/modal';
import { showToast } from '../ui/toast';
import type { BackendTransactionResult } from '../services/backend-types';
import type { ParcelBarcode } from '../domain/parcel';
import { lockerCodeKey } from '../domain/locker-index';
import { dbListenerViewIsStale } from '../services/listener-health';
import { failureOf } from '../core/check';

export function handleLockerScan(code: unknown) {
    const key = lockerCodeKey(code);
    if (!key) return;
    if (!isValidLockerName(uiState.activeLocker)) {
        lockerErrorFeedback();
        showToast('⚠️ សូមជ្រើសរើសទីតាំង Locker សិន!');
        openLockerPicker();
        return;
    }
    if (!firebaseState.isDatabaseInitialized || dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY)) {
        lockerErrorFeedback();
        showToast(`⚠️ ទិន្នន័យកញ្ចប់មិនទាន់ Sync គ្រប់ — មិនអាចបញ្ជាក់ទីតាំង Barcode "${key}" បានទេ។ សូមរង់ចាំ ហើយស្កេនម្តងទៀត។`);
        safeFocusScanner();
        return;
    }
    const entry = uiState.lockerBarcodeIndex[key];
    if (!entry) {
        lockerErrorFeedback();
        showToast(`❌ រកមិនឃើញ Barcode "${key}" ក្នុងប្រព័ន្ធ! សូមបញ្ចូលកញ្ចប់នេះជាមុនសិន។`);
        safeFocusScanner();
        return;
    }
    const currentLocker = getEntryCurrentLocker(entry);
    const hasLocker = !!(currentLocker && currentLocker !== 'N/A');

    if (hasLocker && currentLocker === uiState.activeLocker) {
        lockerSuccessFeedback();
        showToast(`✅ កញ្ចប់នេះស្ថិតនៅ ${uiState.activeLocker} រួចហើយ`);
        safeFocusScanner();
        return;
    }

    if (hasLocker) {
        lockerErrorFeedback();
        uiState.pendingLockerCode = key;
        const phoneRaw = entry.item.phone ? sanitizePhoneNumber(entry.item.phone) : '';
        const who = phoneRaw ? ` (${phoneRaw})` : '';
        let msg = `កញ្ចប់ "${key}"${who} កំពុងស្ថិតនៅទីតាំង ${currentLocker} ។ តើអ្នកចង់ផ្លាស់ទីកញ្ចប់នេះទៅ ${uiState.activeLocker} មែនទេ?`;
        const occupant = findLockerOccupant(uiState.activeLocker, key, entry.itemId);
        if (occupant) {
            const occPhoneRaw = occupant.entry.item.phone ? sanitizePhoneNumber(occupant.entry.item.phone) : '';
            const occWho = occPhoneRaw ? ` (${occPhoneRaw})` : '';
            msg += ` (ចំណាំ៖ ទីតាំង ${uiState.activeLocker} មានកញ្ចប់ "${occupant.code}"${occWho} ស្ថិតនៅរួចហើយ)`;
        }
        viewState.locationWarningText = msg;
        openModalHelper('locationWarningModal');
        return;
    }

    assignLockerToEntry(key);
}

export function cancelLocationChange() {
    uiState.pendingLockerCode = null;
    closeModal('locationWarningModal');
    safeFocusScanner();
}

export function confirmLocationChange() {
    const code = uiState.pendingLockerCode;
    uiState.pendingLockerCode = null;
    closeModal('locationWarningModal');
    if (code) assignLockerToEntry(code);
}

export async function assignLockerToEntry(code: unknown) {
    const key = lockerCodeKey(code);
    const entry = uiState.lockerBarcodeIndex[key];
    if (!entry) {
        lockerErrorFeedback();
        showToast(`❌ Barcode "${key}" លែងមានក្នុងប្រព័ន្ធទៀតហើយ! សូមស្កេនម្តងទៀត`);
        return;
    }
    if (rowOperationActive(entry.item)) { showToast('⏳ កញ្ចប់នេះកំពុងផ្ទៀងប្រាក់ — សូមរង់ចាំប្រតិបត្តិការបញ្ចប់។'); return; }
    const targetLocker = uiState.activeLocker;
    if (!isValidLockerName(targetLocker)) {
        lockerErrorFeedback();
        showToast('⚠️ សូមជ្រើសរើសទីតាំង Locker ពិតប្រាកដសិន។');
        openLockerPicker();
        return;
    }
    if (!firebaseState.db || !firebaseState.fb) {
        lockerErrorFeedback();
        showToast('⚠️ មិនទាន់ភ្ជាប់ Firebase ទេ! សូមសាកល្បងម្តងទៀត។');
        return;
    }
    const itemId = entry.itemId;
    if (!/^[a-zA-Z0-9_-]+$/.test(String(itemId || ''))) {
        lockerErrorFeedback();
        showToast('⚠️ លេខសម្គាល់កញ្ចប់មិនត្រឹមត្រូវទេ!');
        return;
    }

    const clock = captureClockOperation();
    if (!clock.current()) {
        showToast('⏳ ម៉ោងមិនទាន់ផ្ទៀងផ្ទាត់បាន។ សូមភ្ជាប់បណ្តាញ រួចសាកម្ដងទៀត។');
        return;
    }
    const ts = getServerNow();
    const updatedBy = (firebaseState.auth && firebaseState.auth.currentUser && (firebaseState.auth.currentUser.email || firebaseState.auth.currentUser.uid)) || '';
    const previousLocker = getEntryCurrentLocker(entry);
    const phoneRaw = entry.item.phone ? sanitizePhoneNumber(entry.item.phone) : '';
    const who = phoneRaw ? ` (${phoneRaw})` : '';
    const successMsg = (previousLocker && previousLocker !== 'N/A' && previousLocker !== targetLocker)
        ? `✅ ផ្លាស់ទីកញ្ចប់${who} ពី ${previousLocker} ➜ ${targetLocker}`
        : `✅ បានកំណត់ទីតាំង ${targetLocker}${who}`;

    const myGeneration = ++uiState.lockerAssignGeneration;
    const assignDb = firebaseState.db;
    const assignGeneration = firebaseState.authGeneration;
    const assignIsCurrent = () => firebaseState.db === assignDb && firebaseState.authGeneration === assignGeneration;
    let applied = false;
    let rowBusy = false;
    let reported = false;

    const applyLockerTo = (item: ParcelRow) => {
        const match = barcodeEntriesOf(item.barcodes).find((e) => e.barcode && typeof e.barcode === 'object' && lockerCodeKey(e.barcode.code) === key);
        if (!match) return item;
        normalizeBarcodesOf(item);
        const target = (item.barcodes as ParcelBarcode[]).find((b) => lockerCodeKey(b.code) === key);
        if (!target) return item;
        target.locker = targetLocker;
        target.lockerUpdatedAt = ts;
        if (updatedBy) target.lockerUpdatedBy = updatedBy;
        applied = true;
        return item;
    };

    const patchLocalEntry = () => {
        const liveEntry = uiState.lockerBarcodeIndex[key];
        if (!liveEntry || liveEntry.item !== entry.item) return;
        const barcode = Array.isArray(liveEntry.item.barcodes) ? liveEntry.item.barcodes[liveEntry.barcodeIdx] : null;
        if (!barcode) return;
        barcode.locker = targetLocker;
        barcode.lockerUpdatedAt = ts;
        if (updatedBy) barcode.lockerUpdatedBy = updatedBy;
    };

    const reportResult = (result: BackendTransactionResult<ParcelRow>, late: boolean) => {
        if (reported) return;
        reported = true;
        if (!assignIsCurrent()) return;
        if (!result || !result.committed || !applied) {
            lockerErrorFeedback();
            showToast(rowBusy ? '⏳ កញ្ចប់នេះកំពុងផ្ទៀងប្រាក់ — ទីតាំងមិនត្រូវបានរក្សាទុក។ សូមរង់ចាំបន្តិច រួចស្កេនម្តងទៀត។' : '⚠️ កញ្ចប់នេះបានផ្លាស់ប្តូរពីឧបករណ៍ផ្សេងរួចហើយ។ សូមស្កេនម្តងទៀត។');
            return;
        }
        patchLocalEntry();
        renderLockerList();
        refreshCurrentHistoryView();
        if (myGeneration === uiState.lockerAssignGeneration) lockerSuccessFeedback();
        showToast(late ? `✅ ទីតាំង ${targetLocker} បានចុះយឺត ប៉ុន្តែជោគជ័យ! មិនបាច់ស្កេនម្តងទៀតទេ។` : successMsg);
        safeFocusScanner();
    };

    const reportFailure = (err: unknown) => {
        if (reported) return;
        reported = true;
        if (!assignIsCurrent()) return;
        console.error('Locker assignment failed: ', err);
        if (window.ZoeErrors) ZoeErrors.capture(err, { zone: 'data', context: 'assignLockerToEntry' });
        lockerErrorFeedback();
        showToast('❌ មានបញ្ហា! មិនអាចរក្សាទុកទីតាំងបានទេ សូមព្យាយាមម្តងទៀត');
    };

    const writePromise = firebaseState.fb.runTransaction(firebaseState.fb.ref<ParcelRow>(firebaseState.db, `zoew_scan_history_cod_dod/${itemId}`), (currentItem) => {
        applied = false;
        rowBusy = false;
        if (!assignIsCurrent() || !clock.current()) return;
        if (!currentItem || typeof currentItem !== 'object') return currentItem;
        rowBusy = rowOperationActive(currentItem);
        if (rowBusy) return;
        if (currentItem.clearClaim) return currentItem;
        return applyLockerTo({ ...currentItem });
    });

    try {
        const result = await withTimeout(writePromise, 12000, 'Save timed out');
        reportResult(result, false);
    } catch (err) {
        if (err && failureOf(err).message === 'Save timed out') {
            writePromise.then((result) => reportResult(result, true), reportFailure);
            showToast('⏳ កំពុងរក្សាទុកទីតាំង… សូមកុំស្កេន Barcode នេះម្ដងទៀត។');
            return;
        }
        reportFailure(err);
    }
}
