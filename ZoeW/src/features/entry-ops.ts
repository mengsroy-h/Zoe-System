import { captureConnectionOperation } from '../services/connection-flow';
import { captureTrashGenerationOwner, trashGenerationOwnerCurrent } from '../services/trash-generation';
import { rowOperationActive } from '../services/row-operation-lock';
import { modalIsOpen } from '../core/modals';
import { fieldValue, focusField, setFieldValue } from '../app/refs';
import { domText, viewState } from '../core/view-state';
import { dataState, firebaseState, uiState } from '../core/state';
import { captureClockOperation, getServerNow } from '../core/clock';
import { normalizeStoredPhone, TRASH_FINAL_CONFIRM_NOTE } from '../core/text';
import { getFormattedDate } from '../core/timezone';
import { applyBarcodeCloseState, barcodeEntriesOf, barcodeZtoSigned, itemHasRestoreMarkers, normalizeBarcodesOf, rowCodes, stampBarcodeCloser, stampTrashPolicy, stripHistoryOnlyMarkers, trashEntryIsFinal } from '../domain/barcode';
import { deviceCloserKey } from './device-info';
import { healPickupKeysLeftRow, reapplyPickupMarks, revertPickupMarks } from '../domain/collected';
import { beginTrashClaim, claimTrashBarcodes, trashClaimOwned, trashMoveWitness } from '../domain/trash-claim';
import { collectPickupMarks, getPickupPhoneKey } from '../domain/pickup-marks';
import { pickupIntentTracker } from '../domain/pickup';
import { markPickupBarcodes } from '../domain/pickup-day';
import { TRASH_WRITE_SLOW_NOTICE_MS } from '../domain/time-limits';
import { updateRecentPhonesList } from '../services/db-listeners';
import { patchHistoryItemFields } from '../services/history-write';
import { armLateCommit, dbOp, dbOpStalled, notifyIfSlow, retryAsync } from '../services/network';
import { refreshCurrentHistoryView, scheduleHistoryViewRefresh } from '../ui/history-refresh';
import { askInApp } from '../ui/ask';
import { closeModal, openModalHelper } from '../ui/modal';
import { showToast } from '../ui/toast';
import { getManualZtoTrashMode } from '../services/lookup-mode';
import { noteAppLockExcuse } from '../services/app-lock-state';
import { applyCurrentFilter } from '../core/app-calls';
import { beginCleanupOperation, CLEANUP_STAGE_SLOT, cleanupClaimJournaled, cleanupInFlight, clearCleanupJournalEntry, markCleanupJournalLive, noteCleanupJournalEntry, patchCleanupJournalEntry, readCleanupJournal, releaseCleanupOperation } from '../domain/cleanup-journal';
import { awaitReturnedItem, claimCleanupTrashSlot, prepareCleanupTrashGeneration, restoreClaimedItemToScanHistory, showTrashCopy, trashPartner, trashSendTracker } from '../domain/cleanup-trash-slot';
import { cleanupAdmissionMatches } from '../domain/cleanup-row';
import { quietFailure } from '../core/quiet';
import { failureOf, must } from '../core/check';
import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from '../domain/parcel';
import type { PickupApplied } from '../domain/statistics';
import type { BackendDatabase, BackendSdk, BackendTransactionPartner, BackendTransactionResult } from '../services/backend-types';
import type { HistoryPatchResult } from '../services/history-write';
import type { TrashGenerationOwner } from '../services/trash-generation';
import type { CleanupOperation } from '../domain/cleanup-types';
import { admitCloseMarks, beginCloseAttempt, closeRowOf, closeSession, keptFields, markCloseHere, openCloseRun, plannedClose, putFieldsBack, sendClose } from './close-flow';
import type { CloseRun, CloseWords } from './close-flow';

type RowFailure = { message?: string; txOutcome?: unknown; trashNotSent?: unknown } | null | undefined;
type RowResult = BackendTransactionResult<ParcelRow> | null | undefined;
type RowUpdater = { (current: ParcelRow | null): ParcelRow | null | undefined; txPartner?: BackendTransactionPartner; txOutcomeWitness?: (server: ParcelRow | null) => 'applied' | 'not-applied' | 'unknown' };
type RowFields = Record<string, unknown>;
type WholeCloseChange = { changing: ParcelBarcode[] | null; itemUnchanged: boolean };
type DeletedTrash = DeletedParcelRow & { id: string };
type DeletionOptions = { trashMode?: string; confirmed?: boolean; quiet?: boolean } | null;
type DeletionClaim = ReturnType<typeof beginTrashClaim>;
type DeletionClock = ReturnType<typeof captureClockOperation>;
type Deletion = {
    id: string;
    clock: DeletionClock;
    say: (message: string) => void;
    generationOwner: TrashGenerationOwner | null;
    deleteMode: string;
    deleteIsCurrent: () => boolean;
    trashClaim: DeletionClaim;
    claimToken: string;
    settleClaim: DeletionClaim['settle'];
    claimedWhole: ParcelRow | null;
    clearClaimBlocked: boolean;
    restoreClaimBlocked: boolean;
    claimBusy: boolean;
    preparedTrash: DeletedTrash | null;
    landedTrash: DeletedTrash | null;
    plannedSource: ParcelRow | null;
    shownRow: ParcelRow | undefined;
    operation: CleanupOperation | null;
};

export function handleCallAction(id?: string) {
    noteAppLockExcuse();
    const item = dataState.scanHistory.find(i => i.id === id);
    if (rowOperationActive(item)) { showToast('⏳ កញ្ចប់នេះកំពុងផ្ទៀងប្រាក់ — សូមរង់ចាំប្រតិបត្តិការបញ្ចប់។'); return; }
    if (item) {
        const patchFields: RowFields = { isCalled: true };
        const previousFields: RowFields = { isCalled: item.isCalled };
        if (item.callMark === 'no-answer' || item.callMark === 'no-connect') {
            previousFields.callMarkTime = item.callMarkTime;
            item.callMarkTime = getServerNow();
            patchFields.callMarkTime = item.callMarkTime;
        }
        item.isCalled = true;
        patchHistoryItemFields(item, patchFields, previousFields, null, { retryOnDisconnect: true });
        scheduleHistoryViewRefresh();
    }
}

export function openCallMarkModal(id?: string) {
    uiState.markingItemId = id as string;
    const item = dataState.scanHistory.find(i => i.id === id);
    if (!item) return;

    viewState.callMarkPhoneText = domText(item.phone);

    openModalHelper('callMarkModal');
}

export function setCallMark(mark?: string) {
    const item = dataState.scanHistory.find(i => i.id === uiState.markingItemId);
    if (rowOperationActive(item)) { showToast('⏳ កញ្ចប់នេះកំពុងផ្ទៀងប្រាក់ — សូមរង់ចាំប្រតិបត្តិការបញ្ចប់។'); return; }
    let savePromise = null;
    const marked = !!uiState.markingItemId;
    if (item) {
        if (!firebaseState.dbRefHistory || !firebaseState.db || !firebaseState.fb) {
            showToast('⚠️ មិនទាន់ភ្ជាប់ Firebase ទេ — ការសម្គាល់មិនត្រូវបានផ្លាស់ប្តូរ។');
            return Promise.resolve(false);
        }
        const prevCallMark = item.callMark;
        const prevCallMarkTime = item.callMarkTime;
        const committedToast = mark
            ? '✅ បានសម្គាល់ និងរក្សាទុកទៅ Firebase រួចរាល់!'
            : '✅ បានសម្អាតការសម្គាល់ពី Firebase រួចរាល់!';
        if (mark) {
            item.callMark = mark;
            item.callMarkTime = getServerNow();
            savePromise = patchHistoryItemFields(item, { callMark: mark, callMarkTime: item.callMarkTime }, { callMark: prevCallMark, callMarkTime: prevCallMarkTime }, null, { retryOnDisconnect: true, queuedSuccessToast: committedToast });
        } else {
            delete item.callMark;
            delete item.callMarkTime;
            savePromise = patchHistoryItemFields(item, { callMark: null, callMarkTime: null }, { callMark: prevCallMark, callMarkTime: prevCallMarkTime }, null, { retryOnDisconnect: true, queuedSuccessToast: committedToast });
        }
        refreshCurrentHistoryView();
    }
    closeModal('callMarkModal');
    if (!savePromise) {
        if (marked) showToast('⚠️ កញ្ចប់នេះលែងមានក្នុងបញ្ជីទៀតហើយ (ប្រហែលត្រូវបានលុប ឬដកពីឧបករណ៍ផ្សេង) — ការសម្គាល់មិនត្រូវបានរក្សាទុកទេ។');
        return Promise.resolve(false);
    }
    return Promise.resolve(savePromise).then((saved) => {
        if (saved === 'pending') return saved;
        if (saved === 'queued') {
            showToast('⏳ ការសម្គាល់បានចូលជួររង់ចាំ — នឹងរក្សាទុកទៅ Firebase ពេលបណ្តាញត្រឡប់មកវិញ។');
            return saved;
        }
        if (saved) showToast(mark ? '✅ បានសម្គាល់ និងរក្សាទុកទៅ Firebase រួចរាល់!' : '✅ បានសម្អាតការសម្គាល់ពី Firebase រួចរាល់!');
        return saved;
    });
}

export function openEditModal(id?: string) {
    uiState.editingItemId = id as string;
    const item = dataState.scanHistory.find(i => i.id === id);
    if(!item) return;

    viewState.editPhoneBusy = null;
    uiState.editingPhoneShown = item.phone as string;
    viewState.editModalBarcodeText = domText(item.barcode);
    setFieldValue('editPhoneInput', item.phone === "គ្មានលេខ" ? "" : item.phone as string);

    openModalHelper('editPhoneModal');

    setTimeout(() => {
        focusField('editPhoneInput');
    }, 150);
}

export async function saveEditedPhone() {
    if (viewState.editPhoneBusy) return Promise.resolve(false);
    let newPhone = normalizeStoredPhone(fieldValue('editPhoneInput'));
    if (!newPhone) {
        newPhone = "គ្មានលេខ";
    }

    const item = dataState.scanHistory.find(i => i.id === uiState.editingItemId);
    if (rowOperationActive(item)) { showToast('⏳ កញ្ចប់នេះកំពុងផ្ទៀងប្រាក់ — សូមរង់ចាំប្រតិបត្តិការបញ្ចប់។'); return; }
    if (item) {
        if (!firebaseState.dbRefHistory || !firebaseState.db || !firebaseState.fb) {
            showToast('⚠️ មិនទាន់ភ្ជាប់ Firebase ទេ — លេខទូរស័ព្ទមិនត្រូវបានផ្លាស់ប្តូរ។');
            return Promise.resolve(false);
        }
        if (uiState.editingPhoneShown && item.phone !== uiState.editingPhoneShown && item.phone !== newPhone) {
            uiState.editingPhoneShown = item.phone as string;
            showToast(`⚠️ លេខទូរស័ព្ទកញ្ចប់នេះបានប្តូរទៅ «${item.phone || 'គ្មានលេខ'}» ពេលផ្ទាំងនេះបើក — មិនទាន់រក្សាទុកទេ។ បើចង់ជំនួស សូមចុចរក្សាទុកម្ដងទៀត។`);
            return Promise.resolve(false);
        }
        const phoneAuthGeneration = firebaseState.authGeneration;
        const phoneDatabase = firebaseState.db;
        const phoneSaveIsCurrent = () => phoneAuthGeneration === firebaseState.authGeneration && phoneDatabase === firebaseState.db;
        const phonePickupJournal = pickupIntentTracker(phoneSaveIsCurrent, item.id);
        const phonePickupKeys = collectPickupMarks(item).map((mark) => mark.key);
        const saving = {};
        viewState.editPhoneBusy = saving;
        const phonePickupContext = phonePickupKeys.length ? await phonePickupJournal.prepare(item.scanDate || getFormattedDate(), phonePickupKeys, true) : null;
        const windowStays = viewState.editPhoneBusy === saving && modalIsOpen('editPhoneModal');
        if (viewState.editPhoneBusy === saving) viewState.editPhoneBusy = null;
        if (!phoneSaveIsCurrent() || phonePickupKeys.length && (!phonePickupContext || !phonePickupJournal.startPhoneMove(getPickupPhoneKey({ ...item, phone: newPhone })))) { phonePickupJournal.release(); return false; }
        const prevPhone = item.phone;
        const patchFields: RowFields = { phone: newPhone };
        const previousFields: RowFields = { phone: prevPhone };
        if (newPhone !== prevPhone && item.callMark === 'wrong-number') {
            previousFields.callMark = item.callMark;
            previousFields.callMarkTime = item.callMarkTime;
            previousFields.isCalled = item.isCalled;
            delete item.callMark;
            delete item.callMarkTime;
            item.isCalled = false;
            patchFields.callMark = null;
            patchFields.callMarkTime = null;
            patchFields.isCalled = false;
        }
        const prevPickupKey = getPickupPhoneKey(item);
        const pickupDate = item.scanDate || getFormattedDate();
        item.phone = newPhone;
        const nextPickupKey = getPickupPhoneKey(item);
        let pickupMoved: PickupApplied | null | undefined = null;
        const closedPickupMarks = (source: ParcelRow | null) => collectPickupMarks(source, undefined, nextPickupKey).filter((mark) => mark.closed);
        const applyPickupRefMove = (source: ParcelRow) => {
            const marks = closedPickupMarks(source);
            if (!marks.length) return;
            pickupMoved = markPickupBarcodes(pickupDate, marks, true, phonePickupContext);
            phonePickupJournal.note(pickupMoved);
        };
        if (prevPickupKey !== nextPickupKey) applyPickupRefMove(item);
        const revertPickupRefMove = () => {
            if (!phoneSaveIsCurrent()) return;
            if (!pickupMoved) return;
            phonePickupJournal.note(revertPickupMarks(pickupMoved));
            pickupMoved = null;
        };
        let serverPickupSource: ParcelRow | null = null;
        let serverPickupKey: string | null = null;
        const reconcilePickupRefWithServer = () => {
            if (!serverPickupSource || (prevPickupKey === nextPickupKey && serverPickupKey === nextPickupKey)) return;
            pickupMoved = healPickupKeysLeftRow(item.id, reapplyPickupMarks(pickupMoved || { context: phonePickupContext }, closedPickupMarks(serverPickupSource), pickupDate, true));
            phonePickupJournal.note(pickupMoved);
        };
        let phoneNotApplied = false;
        const settlePhoneSave = async (saved: HistoryPatchResult) => {
            if (!phoneSaveIsCurrent()) { phonePickupJournal.release(); return; }
            if (saved) {
                phonePickupJournal.confirm([]);
                reconcilePickupRefWithServer();
                const pickupUnchanged = !pickupMoved && saved && typeof saved === 'object' && saved.id === item.id
                    && saved.scanDate === pickupDate && saved.phone === newPhone && Number.isFinite(saved.createdAt)
                    && saved.createdAt > 0 && saved.createdAt === item.createdAt && Array.isArray(saved.barcodes)
                    && saved.barcodes.length > 0 && closedPickupMarks(saved).length === 0;
                const pickupSaved = await phonePickupJournal.finish(pickupUnchanged ? true : undefined);
                if (phoneSaveIsCurrent()) showToast(pickupSaved ? '✅ កែប្រែលេខទូរស័ព្ទ និងរក្សាទុកទៅ Firebase រួចរាល់!' : '⏳ កែលេខទូរស័ព្ទរួច — ស្ថិតិយកនៅរង់ចាំផ្ទៀងផ្ទាត់។');
            } else {
                revertPickupRefMove();
                await phonePickupJournal.finish(phoneNotApplied || undefined);
                updateRecentPhonesList();
                applyCurrentFilter();
            }
        };
        const phoneSavePromise = patchHistoryItemFields(item, patchFields, previousFields, (serverItem) => {
            serverPickupSource = serverItem;
            serverPickupKey = getPickupPhoneKey(serverItem);
        }, { onLateSettled: settlePhoneSave, onNotApplied: () => { phoneNotApplied = phonePickupJournal.cancel(); } }).then(async (saved) => {
            if (!phoneSaveIsCurrent()) return false;
            if (saved !== 'pending') await settlePhoneSave(saved);
            return saved;
        }, async () => { revertPickupRefMove(); await phonePickupJournal.finish(); return false; }).catch((postErr) => {
            phonePickupJournal.release();
            console.error('saveEditedPhone post-patch handler failed: ', postErr);
            if (window.ZoeErrors) ZoeErrors.capture(postErr, { zone: 'data', context: 'saveEditedPhone post-patch handler' });
            return false;
        });
        updateRecentPhonesList();
        if (windowStays) {
            setFieldValue('searchPhoneInput', '');
            closeModal('editPhoneModal');
        }
        refreshCurrentHistoryView();
        return phoneSavePromise;
    }

    closeModal('editPhoneModal');
    showToast('⚠️ កញ្ចប់នេះលែងមានក្នុងបញ្ជីទៀតហើយ (ប្រហែលត្រូវបានលុប ឬដកពីឧបករណ៍ផ្សេង) — លេខទូរស័ព្ទមិនត្រូវបានកែទេ។');
    return Promise.resolve(false);
}

function rowCloseWords(actionText: string): CloseWords {
    return {
        label: 'toggleCloseStatus',
        failed: 'Error toggling close status: ',
        busy: '⏳ បញ្ជីនេះកំពុងផ្ទៀងប្រាក់ — ស្ថានភាពថ្មីមិនត្រូវបានរក្សាទុក។ សូមរង់ចាំបន្តិច រួចសាកម្តងទៀត។',
        moved: '⚠️ បញ្ជីនេះត្រូវបានផ្លាស់ប្តូរ ឬលុបពីឧបករណ៍ផ្សេង — ស្ថានភាពថ្មីមិនត្រូវបានរក្សាទុក។',
        stalled: '⏳ បណ្តាញឆ្លើយមិនចេញ — ស្ថានភាពបញ្ជីនឹងធ្វើបច្ចុប្បន្នភាពពេលបណ្តាញត្រឡប់មកវិញ។',
        lateFailed: '⚠️ បរាជ័យក្នុងការ Save ស្ថានភាពបញ្ជីទៅ Firebase! ស្ថានភាពត្រូវបានត្រឡប់ដើមវិញ។',
        saved: (late) => (late
            ? `✅ បណ្តាញត្រឡប់មកវិញ — បាន${actionText}ស្ថានភាពបញ្ជីក្នុង Firebase រួចរាល់!`
            : `✅ បាន${actionText}ស្ថានភាពបញ្ជីក្នុង Firebase រួចរាល់!`)
    };
}

function closeChangeOf(target: ParcelRow, desiredClosed: boolean): WholeCloseChange {
    const barcodes = Array.isArray(target.barcodes) ? target.barcodes : null;
    const changing = barcodes ? barcodes.filter(b => b && (!!b.isClosed !== desiredClosed || desiredClosed && typeof b.closedAt !== 'number')) : null;
    const itemUnchanged = !!target.isClosed === desiredClosed && (!desiredClosed || typeof target.closedAt === 'number') && (!changing || !changing.length);
    return { changing, itemUnchanged };
}

function applyWholeClose(run: CloseRun, target: ParcelRow, change: WholeCloseChange, closer: string) {
    const { desiredClosed, journal } = run;
    target.isClosed = desiredClosed;
    if (!desiredClosed) {
        delete target.closedAt;
        if (change.changing) change.changing.forEach(b => applyBarcodeCloseState(b, false));
        return;
    }
    if (!change.itemUnchanged) target.closedAt = journal.closeTime();
    delete target.callMark;
    delete target.callMarkTime;
    if (change.changing) change.changing.forEach(b => { const wasClosed = b.isClosed === true; applyBarcodeCloseState(b, true, journal.closeTime()); stampBarcodeCloser(b, wasClosed, closer); });
}

function wholeCloseMarks(target: ParcelRow, change: WholeCloseChange, desiredClosed: boolean) {
    const phoneKey = getPickupPhoneKey(target);
    if (!desiredClosed) return collectPickupMarks(target, false, phoneKey);
    if (change.changing) return collectPickupMarks({ ...target, barcodes: change.changing }, true, phoneKey);
    return change.itemUnchanged ? [] : collectPickupMarks(target, true, phoneKey);
}

function closeRowHere(run: CloseRun, row: ParcelRow, closer: string) {
    run.scanDate = row.scanDate || getFormattedDate();
    const localChange = closeChangeOf(row, run.desiredClosed);
    applyWholeClose(run, row, localChange, closer);
    const localMarks = wholeCloseMarks(row, localChange, run.desiredClosed);
    run.journal.add(run.scanDate, localMarks.map((mark) => mark.key));
    markCloseHere(run, localMarks);
    refreshCurrentHistoryView();
}

function closedSlots(value: unknown) {
    const seen = new Map<string, number>();
    return barcodeEntriesOf(value).map(({ barcode }) => {
        const code = String(barcode && barcode.code);
        const nth = (seen.get(code) || 0) + 1;
        seen.set(code, nth);
        return { barcode, slot: code + '#' + nth };
    });
}

function closeRowOnServer(run: CloseRun, currentItem: ParcelRow | null, closer: string) {
    if (!beginCloseAttempt(run, currentItem)) return;
    const serverClosedBarcodes = new Set(closedSlots(currentItem?.barcodes).filter(({ barcode }) => barcode?.isClosed === true).map(({ slot }) => slot));
    const planned = plannedClose(run, currentItem);
    if (planned) {
        if (planned.conflict) return;
        closedSlots(planned.item?.barcodes).forEach(({ barcode, slot }) => stampBarcodeCloser(barcode, serverClosedBarcodes.has(slot), closer));
        return planned.item;
    }
    const row = closeRowOf(run, currentItem);
    if (!row) return row;
    if (!run.desiredClosed && Array.isArray(row.barcodes) && row.barcodes.some(barcodeZtoSigned)) {
        run.signedRefused = true;
        return;
    }
    const previousBarcodes = barcodeEntriesOf(row.barcodes).map(({ barcode }) => ({ ...barcode }));
    const serverChange = closeChangeOf(row, run.desiredClosed);
    if (!admitCloseMarks(run, row, wholeCloseMarks(row, serverChange, run.desiredClosed))) return;
    applyWholeClose(run, row, serverChange, closer);
    run.journal.stampTransition(row, previousBarcodes);
    run.serverApplied = true;
    return row;
}

function rowCloseUndo(row: ParcelRow | undefined) {
    if (!row) return () => {};
    const { isClosed } = row, rowStamps = keptFields(row, ['closedAt', 'callMark', 'callMarkTime']);
    const barcodes = (row.barcodes || []).map((b) => ({ isClosed: b.isClosed, stamps: keptFields(b, ['closedAt', 'closedBy']) }));
    return () => {
        const revertItem = dataState.scanHistory.find(i => i === row);
        if (!revertItem) return;
        revertItem.isClosed = isClosed;
        putFieldsBack(revertItem, rowStamps);
        if (Array.isArray(revertItem.barcodes)) revertItem.barcodes.forEach((b, i) => {
            const before = barcodes[i];
            if (!before || before.isClosed === undefined) return;
            b.isClosed = before.isClosed;
            putFieldsBack(b, before.stamps);
        });
        refreshCurrentHistoryView();
    };
}

export async function toggleCloseStatus(id?: string) {
    const closeIsCurrent = closeSession();
    const item = dataState.scanHistory.find(i => i.id === id);
    if (rowOperationActive(item)) { showToast('⏳ កញ្ចប់នេះកំពុងផ្ទៀងប្រាក់ — សូមរង់ចាំប្រតិបត្តិការបញ្ចប់។'); return; }
    if (!item) return;
    const actionText = item.isClosed ? "បើក" : "បិទ";
    const desiredClosed = !item.isClosed;
    const asked = new Set(rowCodes(item));
    const askedRowHolds = () => {
        const row = dataState.scanHistory.find(i => i.id === id);
        return !!row && !rowOperationActive(row) && !row.isClosed === desiredClosed && rowCodes(row).every((code) => asked.has(code));
    };
    const parcels = barcodeEntriesOf(item.barcodes).filter(({ barcode }) => !barcode.isClosed === desiredClosed).length || item.count || 1;
    if (!await askInApp(`តើអ្នកប្រាកដជាចង់${actionText}បញ្ជី «${item.phone || 'គ្មានលេខ'}» (${parcels} កញ្ចប់) មែនទេ?`, item.isClosed ? '❌ បើក' : '✅ បិទ', askedRowHolds)) return;
    const closer = deviceCloserKey();
    if (!firebaseState.db || !firebaseState.fb || !/^[a-zA-Z0-9_-]+$/.test(id as string)) {
        showToast('⚠️ មិនទាន់ភ្ជាប់ Firebase ឬ ID មិនត្រឹមត្រូវ — ស្ថានភាពបញ្ជីមិនត្រូវបានផ្លាស់ប្តូរ។');
        return false;
    }

    const freshItem = dataState.scanHistory.find(i => i.id === id);
    const closeMarks = collectPickupMarks(freshItem);
    const keys = closeMarks.map((mark) => mark.key);
    const revertRow = rowCloseUndo(freshItem);
    const run = await openCloseRun(id, freshItem, desiredClosed, closeIsCurrent, {
        date: freshItem?.scanDate || getFormattedDate(), keys, adding: desiredClosed ? closeMarks.filter((mark) => !mark.closed).map((mark) => mark.key) : [], whole: true
    });
    if (!run) return false;
    if (freshItem) closeRowHere(run, freshItem, closer);
    return sendClose(run, { words: rowCloseWords(actionText), keys, revertRow }, (currentItem) => closeRowOnServer(run, currentItem, closer));
}

function openDeletion(id: string, opts: DeletionOptions | undefined, clock: DeletionClock, say: Deletion['say'], shownRow: ParcelRow | undefined): Deletion {
    const generationOwner = captureTrashGenerationOwner();
    const deleteDb = firebaseState.db;
    const deleteGeneration = firebaseState.authGeneration;
    const deleteMode = opts && ['palm', 'cookie', 'local'].includes(opts.trashMode as string) ? opts.trashMode as string : getManualZtoTrashMode();
    const deleteIsCurrent = () => trashGenerationOwnerCurrent(generationOwner) && firebaseState.db === deleteDb && firebaseState.authGeneration === deleteGeneration;
    const trashClaim = beginTrashClaim(id, cleanupClaimJournaled);
    return {
        id, clock, say, generationOwner, deleteMode, deleteIsCurrent, trashClaim, claimToken: trashClaim.token, settleClaim: trashClaim.settle,
        claimedWhole: null, clearClaimBlocked: false, restoreClaimBlocked: false, claimBusy: false,
        preparedTrash: null, landedTrash: null, plannedSource: null, shownRow, operation: null
    };
}

function noteDeleteSessionSwitch(deletion: Deletion) {
    const { id, preparedTrash, operation } = deletion;
    try { patchCleanupJournalEntry(preparedTrash?.id || id, { switchReported: true }, preparedTrash, operation?.scope); } catch (journalErr) { quietFailure('entry-ops', journalErr); }
    if (window.ZoeErrors) ZoeErrors.capture(new Error('Delete stopped after a database switch'), { zone: 'data', context: 'deleteSingleItem session switch', itemId: id });
}

function dropShownRow(deletion: Deletion) {
    const shownAt = dataState.scanHistory.indexOf(deletion.shownRow as ParcelRow);
    if (shownAt !== -1) dataState.scanHistory.splice(shownAt, 1);
}

function deletionUpdaterOf(deletion: Deletion) {
    const { clock, claimToken, deleteIsCurrent } = deletion;
    const deleteUpdater: RowUpdater = (currentItem) => {
        deletion.claimedWhole = null;
        if (!deleteIsCurrent() || !clock.current()) return;
        deletion.clearClaimBlocked = false;
        deletion.restoreClaimBlocked = false;
        deletion.claimBusy = false;
        if (!currentItem) return currentItem;
        if (rowOperationActive(currentItem)) { deletion.claimBusy = true; return; }
        if (currentItem.clearClaim) {
            deletion.clearClaimBlocked = true;
            return currentItem;
        }
        if (itemHasRestoreMarkers(currentItem)) {
            deletion.restoreClaimBlocked = true;
            return;
        }
        normalizeBarcodesOf(currentItem);
        const now = getServerNow();
        const list = barcodeEntriesOf(currentItem.barcodes).map(({ barcode }) => barcode);
        if (!list.every((b) => trashClaimOwned(b, claimToken, now))) {
            deletion.claimBusy = true;
            return;
        }
        if (!cleanupAdmissionMatches(deletion.plannedSource, currentItem)) { deletion.claimBusy = true; return; }
        deletion.claimedWhole = currentItem;
        return null;
    };
    deleteUpdater.txOutcomeWitness = trashMoveWitness(claimToken, () => barcodeEntriesOf(deletion.claimedWhole?.barcodes).map(({ barcode }) => barcode));
    deleteUpdater.txPartner = trashPartner(must(deletion.preparedTrash, 'prepared trash').id, () => (deletion.landedTrash = deletion.claimedWhole ? deletedTrashOf(deletion) : null));
    return deleteUpdater;
}

function deletedTrashOf(deletion: Deletion) {
    const { claimedWhole, deleteMode } = deletion, preparedTrash = must(deletion.preparedTrash, 'prepared trash');
    const removed = stripHistoryOnlyMarkers({ ...claimedWhole, id: preparedTrash.id, trashGeneration: preparedTrash.trashGeneration } as DeletedTrash);
    removed.deletedAt = preparedTrash ? preparedTrash.deletedAt : getServerNow();
    removed.isFromDeletion = true;
    removed.trashReason = 'delete';
    stampTrashPolicy(removed, preparedTrash?.trashMode || deleteMode);
    if (Array.isArray(removed.barcodes)) {
        removed.barcodes = removed.barcodes.map(b => ({ ...b, isFromDeletion: true }));
    }
    return removed;
}

async function returnUnsavedDeletion(deletion: Deletion, removed: DeletedTrash, trashSend: ReturnType<typeof trashSendTracker>, trashErr: RowFailure) {
    const { id, say, claimedWhole, deleteIsCurrent } = deletion;
    const staleIdx = dataState.deletedItems.findIndex(i => i.id === removed.id);
    if (staleIdx !== -1) dataState.deletedItems.splice(staleIdx, 1);
    console.error('Trash write permanently failed for deleteSingleItem of', id, trashErr);
    if (!deleteIsCurrent()) { noteDeleteSessionSwitch(deletion); return; }
    if (trashSend.holds(trashErr)) {
        if (window.ZoeErrors) ZoeErrors.capture(new Error('Delete trash held after the history row was deleted'), { zone: 'data', context: 'deleteSingleItem trash held', itemId: id, cause: trashErr?.message });
        say('⏳ ការលុបកំពុងរង់ចាំការផ្ទៀងជំនាន់ធុងសំរាម។');
        return;
    }
    if (window.ZoeErrors) ZoeErrors.capture(trashErr, { zone: 'data', context: 'deleteSingleItem trash write failed after retries', itemId: id });
    const returned = (tell: (message: string) => unknown) => {
        refreshCurrentHistoryView();
        updateRecentPhonesList();
        tell("⚠️ លុបមិនបានជោគជ័យ! ទិន្នន័យត្រូវបានត្រឡប់មកវិញ សូមសាកល្បងម្តងទៀត។");
    };
    let restoreOk = false;
    try {
        await restoreClaimedItemToScanHistory(id, claimedWhole, null);
        restoreOk = true;
        clearCleanupJournalEntry(removed.id, removed);
    } catch (restoreErr) {
        if (awaitReturnedItem(restoreErr as RowFailure, removed, deleteIsCurrent, () => returned(showToast), 'deleteSingleItem')) {
            say('⏳ បណ្តាញឆ្លើយមិនចេញ — App នឹងលុបកញ្ចប់នេះឲ្យចប់ ឬដាក់វាត្រឡប់ចូលបញ្ជីដោយស្វ័យប្រវត្តិ ពេលបណ្តាញមកវិញ។ សូម Sync មុនលុបម្តងទៀត។');
            return;
        }
        console.error('Failed to restore item to scan history after trash write failure for', id, restoreErr);
        if (window.ZoeErrors) ZoeErrors.capture(restoreErr, { zone: 'data', context: 'deleteSingleItem restore-after-trash-failure also failed', itemId: id });
        showToast('⚠️ បញ្ហាធ្ងន់ធ្ងរ៖ ទិន្នន័យ ' + id + ' អាចនឹងបាត់! សូមប្រាប់ Admin ត្រួតពិនិត្យភ្លាមៗ');
    }
    if (restoreOk) returned(say);
}

function saveDeletedTrash(deletion: Deletion, removed: DeletedTrash, trashWrite: { saved: boolean }) {
    const { deleteIsCurrent } = deletion;
    const trashSend = trashSendTracker();
    return notifyIfSlow(retryAsync(() => (deleteIsCurrent() ? trashSend.claim(claimCleanupTrashSlot(removed, false, deletion.operation, deletion.generationOwner)) : Promise.reject(Object.assign(new Error('Delete session changed'), { noRetry: true }))), 4, 1500, captureConnectionOperation()),
        TRASH_WRITE_SLOW_NOTICE_MS,
        "⏳ បណ្តាញឆ្លើយមិនចេញ — កំពុងរក្សាទុកការលុប… សូមកុំបិទ App។").then(() => {
        trashWrite.saved = true;
    }).catch((trashErr) => returnUnsavedDeletion(deletion, removed, trashSend, trashErr));
}

async function finishDeletion(deletion: Deletion, result: RowResult, late: boolean) {
    const { say, deleteIsCurrent, settleClaim } = deletion;
    if (result && result.committed && deletion.claimedWhole) settleClaim(true);
    if (!deleteIsCurrent()) {
        if (deletion.claimedWhole) noteDeleteSessionSwitch(deletion);
        return 'stale';
    }
    if (!deletion.claimedWhole) {
        if (deletion.preparedTrash) clearCleanupJournalEntry(deletion.preparedTrash.id, deletion.preparedTrash);
        if (!deletion.clearClaimBlocked) dropShownRow(deletion);
        refreshCurrentHistoryView();
        updateRecentPhonesList();
        say(deletion.clearClaimBlocked ? "⚠️ ធាតុនេះកំពុងត្រូវបានលុបជាក្រុមដោយសុវត្ថិភាព។ សូមរង់ចាំបន្តិច។" : "⚠️ ទិន្នន័យនេះត្រូវបានលុបដោយឧបករណ៍ផ្សេងរួចហើយ!");
        return deletion.clearClaimBlocked ? 'blocked' : 'missing';
    }
    dropShownRow(deletion);
    const landed = result?.partner === true;
    const removed = landed && deletion.landedTrash || deletedTrashOf(deletion);
    showTrashCopy(removed, landed);
    refreshCurrentHistoryView();
    updateRecentPhonesList();

    const trashWrite = { saved: landed };
    if (!landed) await saveDeletedTrash(deletion, removed, trashWrite);
    if (!trashWrite.saved) return 'failed';
    if (!deleteIsCurrent()) return 'stale';
    clearCleanupJournalEntry(removed.id, removed);
    if (late) showToast("✅ បណ្តាញត្រឡប់មកវិញ — បានលុបទៅធុងសំរាមបណ្តោះអាសន្ន!");
    else say("✅ បានលុបទៅធុងសំរាមបណ្តោះអាសន្ន!");
    return 'deleted';
}

function armLateDeletion(deletion: Deletion, deleteTx: Promise<BackendTransactionResult<ParcelRow>>) {
    const { id, deleteIsCurrent, settleClaim } = deletion;
    armLateCommit(deleteTx, async (late) => {
        try { return await finishDeletion(deletion, late, true); } finally { settleClaim(false); releaseCleanupOperation(id, deletion.operation); }
    }, (lateErr, lateResult) => {
        if (deleteIsCurrent() && (lateErr?.txOutcome === 'not-applied' || !lateErr && lateResult?.committed === false) && deletion.preparedTrash) {
            clearCleanupJournalEntry(deletion.preparedTrash.id, deletion.preparedTrash);
        }
        settleClaim(false);
        releaseCleanupOperation(id, deletion.operation);
        refreshCurrentHistoryView();
        updateRecentPhonesList();
        showToast(deletion.restoreClaimBlocked
            ? "⏳ កញ្ចប់នេះកំពុងស្តារពីធុងសំរាម — សូមបញ្ចប់ការស្តារ (⏳🔄 ក្នុង 🗑️) រួចសាកលុបម្តងទៀត។"
            : "⚠️ លុបមិនបានជោគជ័យ! សូមសាកល្បងម្តងទៀត។");
        if (lateErr && window.ZoeErrors) ZoeErrors.capture(lateErr, { zone: 'data', context: 'deleteSingleItem late transaction failed', itemId: id });
    }, 'deleteSingleItem');
}

function showDeletionRefused(deletion: Deletion, claim: Awaited<ReturnType<typeof claimTrashBarcodes>>) {
    const { say, settleClaim } = deletion;
    if (claim.state === 'none') {
        settleClaim(true);
        dropShownRow(deletion);
        refreshCurrentHistoryView();
        updateRecentPhonesList();
        say("⚠️ ទិន្នន័យនេះត្រូវបានលុបដោយឧបករណ៍ផ្សេងរួចហើយ!");
        return 'missing';
    }
    refreshCurrentHistoryView();
    if (claim.state === 'busy' || claim.blocked) {
        say(claim.reason === 'restore'
            ? "⏳ កញ្ចប់នេះកំពុងស្តារពីធុងសំរាម — សូមបញ្ចប់ការស្តារ (⏳🔄 ក្នុង 🗑️) រួចសាកលុបម្តងទៀត។"
            : "⏳ ទិន្នន័យនេះកំពុងដំណើរការ (ស្តារ · ដក · សម្អាត · លុបជាក្រុម) — សូមរង់ចាំបន្តិច រួចសាកលុបម្តងទៀត។");
        return 'blocked';
    }
    say("⚠️ លុបមិនបានជោគជ័យ! សូមសាកល្បងម្តងទៀត។");
    return 'failed';
}

function prepareDeletedTrash(deletion: Deletion) {
    const { id, plannedSource, operation } = deletion as Deletion & { plannedSource: ParcelRow; operation: CleanupOperation };
    const preparedTrash = deletion.preparedTrash = stripHistoryOnlyMarkers({ ...plannedSource, id: operation.trashTargetId, trashGeneration: operation.trashGeneration,
        deletedAt: operation.deletedAt, isFromDeletion: true, trashReason: 'delete',
        barcodes: Array.isArray(plannedSource.barcodes) ? plannedSource.barcodes.map(barcode => ({ ...barcode, isFromDeletion: true })) : plannedSource.barcodes } as DeletedTrash);
    stampTrashPolicy(preparedTrash, deletion.deleteMode);
    markCleanupJournalLive(preparedTrash.id, operation);
    noteCleanupJournalEntry({ id, reason: 'delete', journalId: operation.journalId, claim: operation.claim, journalAt: getServerNow(), stage: CLEANUP_STAGE_SLOT, trashItem: preparedTrash, revenue: null });
    if (!readCleanupJournal().some(entry => entry.trashItem.id === preparedTrash.id && entry.trashItem.trashGeneration === preparedTrash.trashGeneration && entry.trashItem.deletedAt === preparedTrash.deletedAt)) throw new Error('write_journal_unavailable');
}

export async function deleteSingleItem(id: string, opts?: DeletionOptions): Promise<string> {
    const clock = captureClockOperation();
    if (!clock.current()) return 'blocked';
    if (cleanupInFlight.has(id)) return 'blocked';
    const quiet = !!(opts && opts.quiet);
    const say = (message: string) => { if (!quiet) showToast(message); };
    const index = dataState.scanHistory.findIndex(i => i.id === id);
    if (index === -1) return 'missing';
    if (rowOperationActive(dataState.scanHistory[index])) { showToast('⏳ កញ្ចប់នេះកំពុងផ្ទៀងប្រាក់ — សូមរង់ចាំប្រតិបត្តិការបញ្ចប់។'); return 'blocked'; }

    const finalNote = trashEntryIsFinal(getManualZtoTrashMode(), dataState.scanHistory[index]) ? TRASH_FINAL_CONFIRM_NOTE : '';
    if (!(opts && opts.confirmed)) {
        const item = dataState.scanHistory[index];
        if (!item) return 'missing';
        const codes = rowCodes(item);
        const askedRowHolds = () => {
            const row = dataState.scanHistory.find(i => i.id === id);
            return !!row && !rowOperationActive(row) && !cleanupInFlight.has(id) && rowCodes(row).every((code) => codes.includes(code)) && (trashEntryIsFinal(getManualZtoTrashMode(), row) ? TRASH_FINAL_CONFIRM_NOTE : '') === finalNote;
        };
        if (!await askInApp(`តើអ្នកពិតជាចង់លុបបញ្ជី «${item.phone || 'គ្មានលេខ'}» (${codes.length || item.count || 1} កញ្ចប់) មែនទេ?${finalNote}`, '🗑️ លុប', askedRowHolds)) return 'cancelled';
        return deleteSingleItem(id, { ...opts, confirmed: true });
    }

    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) {
        const idErr = new Error('Unsafe id during deleteSingleItem');
        console.error(idErr.message, id);
        if (window.ZoeErrors) ZoeErrors.capture(idErr, { zone: 'data', context: 'deleteSingleItem' });
        say("⚠️ លុបមិនបានជោគជ័យ! (ID មិនត្រឹមត្រូវ)");
        return 'failed';
    }

    const deletion = openDeletion(id, opts, clock, say, dataState.scanHistory[index]);
    const { generationOwner, deleteIsCurrent, trashClaim, claimToken, settleClaim } = deletion;
    let pendingDelete = false;
    try {
        deletion.operation = beginCleanupOperation(id, claimToken);
        await trashClaim.start();
        if (!clock.current()) return 'blocked';
        const claim = await claimTrashBarcodes(id, claimToken, (current) => barcodeEntriesOf(current.barcodes).map(({ barcode }) => barcode && barcode.code).filter(Boolean), true);
        if (!deleteIsCurrent()) return 'stale';
        if (!clock.current()) return 'blocked';
        if (claim.state !== 'idle' && (claim.state !== 'claimed' || claim.blocked)) return showDeletionRefused(deletion, claim);
        if (!claim.source || !generationOwner) return 'blocked';
        deletion.plannedSource = JSON.parse(JSON.stringify(claim.source));
        if (!await prepareCleanupTrashGeneration({ ...deletion.plannedSource, id, trashReason: 'delete' }, deletion.operation, generationOwner) || !deleteIsCurrent() || !clock.current()) {
            if (deleteIsCurrent()) say('⏳ ការលុបកំពុងរង់ចាំការផ្ទៀងជំនាន់ធុងសំរាម។ សូម Sync រួចសាកម្ដងទៀត។');
            return deleteIsCurrent() ? 'blocked' : 'stale';
        }
        prepareDeletedTrash(deletion);
        deletion.shownRow = dataState.scanHistory.find(i => i.id === id);
        const deleteTx = must(firebaseState.fb, 'fb').runTransaction((firebaseState.fb as BackendSdk).ref<ParcelRow>(firebaseState.db as BackendDatabase, `zoew_scan_history_cod_dod/${id}`), deletionUpdaterOf(deletion));
        let result;
        try {
            result = await dbOp(deleteTx);
        } catch (txError) {
            if (dbOpStalled(txError)) {
                pendingDelete = true;
                armLateDeletion(deletion, deleteTx);
                say("⏳ បណ្តាញឆ្លើយមិនចេញ — ការលុបនឹងបញ្ចប់ដោយស្វ័យប្រវត្តិពេលបណ្តាញត្រឡប់មកវិញ។ សូមកុំលុបម្ដងទៀត។");
                return 'pending';
            }
            throw txError;
        }
        if (!result || !result.committed) {
            if (!deleteIsCurrent()) { if (deletion.preparedTrash) noteDeleteSessionSwitch(deletion); return 'stale'; }
            if (result && result.committed === false && deletion.preparedTrash) clearCleanupJournalEntry(deletion.preparedTrash.id, deletion.preparedTrash);
            if (deletion.restoreClaimBlocked) {
                say("⏳ កញ្ចប់នេះកំពុងស្តារពីធុងសំរាម — សូមបញ្ចប់ការស្តារ (⏳🔄 ក្នុង 🗑️) រួចសាកលុបម្តងទៀត។");
                return 'blocked';
            }
            if (deletion.claimBusy) {
                say("⏳ ទិន្នន័យនេះកំពុងដំណើរការ (ស្តារ · ដក · សម្អាត · លុបជាក្រុម) — សូមរង់ចាំបន្តិច រួចសាកលុបម្តងទៀត។");
                return 'blocked';
            }
            throw new Error('Delete item transaction was not committed');
        }
        return await finishDeletion(deletion, result, false);
    } catch (e) {
        console.error("Error deleting single item: ", e);
        if (e && failureOf(e).txOutcome === 'not-applied' && deletion.preparedTrash && deleteIsCurrent()) clearCleanupJournalEntry(deletion.preparedTrash.id, deletion.preparedTrash);
        if (window.ZoeErrors) ZoeErrors.capture(e, { zone: 'data', context: "Error deleting single item: " });
        refreshCurrentHistoryView();
        updateRecentPhonesList();
        say("⚠️ ការលុបមិនបានបញ្ចប់ទេ — មិនអាចបញ្ជាក់ថាទិន្នន័យបានផ្លាស់ប្តូរឡើយ។ សូមរង់ចាំ Sync រួចសាកល្បងម្តងទៀត។");
        return 'failed';
    } finally {
        if (!pendingDelete) await settleClaim(false);
        if (!pendingDelete) releaseCleanupOperation(id, deletion.operation);
    }
}
