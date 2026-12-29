import { setModalDisplay } from '../core/modals';
import { buildTrashRowModel, buildTrashSummaryModel } from '../app/components/trash/model';
import { fieldValue, setFieldValue } from '../app/refs';
import { dataState, uiState } from '../core/state';
import { DB_LISTENER_KEY_DELETED, latinDigits, searchText } from '../core/text';
import { barcodeEntriesOf } from '../domain/barcode';
import { TRASH_REASON_META, trashReasonOf } from '../domain/trash-reason';
export { trashReasonOf } from '../domain/trash-reason';
import { DELETED_LIST_MAX_ROWS, expandedTrashGroups } from './locker';
import { PHONE_QUERY_PATTERN } from './phone-suggest';
import { emptyViewMessage } from '../services/db-listeners';
import { closeModal, openModalHelper } from '../ui/modal';
import { explainZtoRestoreBlock, trashItemMisplaced, trashItemSentOut, trashRestoreBlockOf } from './zto-final-marks';
import { phoneHasDigits, phoneQueryDigits } from '../domain/phone-match';
import type { DeletedParcelRow, ParcelRow } from '../domain/parcel';
import type { TrashReason } from '../domain/trash-reason';

export type TrashFilter = '' | keyof typeof TRASH_FILTER_META;
export type TrashGroup = {
    key: string;
    reason: TrashReason;
    phone: string;
    scanDate: string;
    time: string;
    items: DeletedParcelRow[];
    codes: string[];
    cod: number;
    dod: number;
    count: number;
    total: number;
    deletedAt: number;
};

export const TRASH_PAGE_ROWS = 20;

export const TRASH_FILTER_META = {
    deducted: { note: 'បង្ហាញតែ ➖ ដក + ត្រឡប់', empty: 'គ្មានកញ្ចប់ «ដក» ឬ «ត្រឡប់» ក្នុងធុងសំរាមទេ' },
    kept: { note: 'បង្ហាញតែ ✅ យករួច + លុប', empty: 'គ្មានកញ្ចប់ «យករួច» ឬ «លុប» ក្នុងធុងសំរាមទេ' }
};

export function trashFilterOf(value: unknown): TrashFilter {
    return value === 'deducted' || value === 'kept' ? value : '';
}

export function trashGroupInFilter(group: Pick<TrashGroup, 'reason'>, filter: string) {
    if (!filter) return true;
    const meta = TRASH_REASON_META[group && group.reason] || TRASH_REASON_META.delete;
    return (meta.deducted ? 'deducted' : 'kept') === filter;
}

export function trashDisplayReasonOf(item: DeletedParcelRow): TrashReason {
    const reason = trashReasonOf(item);
    if (reason !== 'returned') return reason;
    if (trashItemMisplaced(item)) return 'misplaced';
    return trashItemSentOut(item) ? 'sent' : reason;
}

export function trashItemTotals(item: ParcelRow | null | undefined) {
    const entries = barcodeEntriesOf(item && item.barcodes);
    let cod = 0;
    let dod = 0;
    entries.forEach(({ barcode }) => {
        cod += parseFloat(barcode && barcode.cod) || 0;
        dod += parseFloat(barcode && barcode.dod) || 0;
    });
    return { cod: Math.round(cod * 100) / 100, dod: Math.round(dod * 100) / 100, count: entries.length };
}

export function trashItemCodes(item: ParcelRow | null | undefined) {
    const codes: string[] = [];
    barcodeEntriesOf(item && item.barcodes).forEach(({ barcode }) => {
        const code = barcode && barcode.code;
        if (code && codes.indexOf(code) === -1) codes.push(code);
    });
    return codes;
}

export function trashGroupKeyOf(item: ParcelRow, reason: string) {
    return [reason, item.phone || '', item.scanDate || '', item.time || '']
        .map((part) => String(part).length + ':' + part).join('');
}

export function buildTrashGroups(items: unknown) {
    const groups: TrashGroup[] = [];
    const byKey = new Map<string, TrashGroup>();
    (Array.isArray(items) ? items : []).forEach((item: DeletedParcelRow | null | undefined) => {
        if (!item || !item.id) return;
        const reason = trashDisplayReasonOf(item);
        const key = trashGroupKeyOf(item, reason);
        let group = byKey.get(key) as TrashGroup;
        if (!group) {
            group = {
                key: key, reason: reason, phone: item.phone || 'គ្មានលេខ',
                scanDate: item.scanDate || '', time: item.time || '',
                items: [], codes: [], cod: 0, dod: 0, count: 0, total: 0, deletedAt: 0
            };
            byKey.set(key, group);
            groups.push(group);
        }
        const totals = trashItemTotals(item);
        group.items.push(item);
        group.cod += totals.cod;
        group.dod += totals.dod;
        group.count += totals.count;
        trashItemCodes(item).forEach((code) => { if (group.codes.indexOf(code) === -1) group.codes.push(code); });
        const deletedAt = parseFloat(item.deletedAt) || 0;
        if (deletedAt > group.deletedAt) group.deletedAt = deletedAt;
    });
    groups.forEach((group) => {
        group.cod = Math.round(group.cod * 100) / 100;
        group.dod = Math.round(group.dod * 100) / 100;
        group.total = Math.round((group.cod + group.dod) * 100) / 100;
        group.items.sort((a, b) => (parseFloat(b.deletedAt) || 0) - (parseFloat(a.deletedAt) || 0));
    });
    return groups.sort((a, b) => b.deletedAt - a.deletedAt);
}

export function trashGroupMatchesQuery(group: TrashGroup, query: string) {
    if (!query) return true;
    if (String(group.phone).toLowerCase().indexOf(query) !== -1) return true;
    if (PHONE_QUERY_PATTERN.test(latinDigits(query)) && phoneHasDigits(group.phone, phoneQueryDigits(query))) return true;
    return group.codes.some((code) => trashCodeMatchesQuery(code, query));
}

function trashCodeMatchesQuery(code: string, query: string) {
    return searchText(code).indexOf(query) !== -1;
}

function trashCodesFoundFirst(codes: string[], query: string) {
    if (!query) return codes;
    return codes.filter((code) => trashCodeMatchesQuery(code, query)).concat(codes.filter((code) => !trashCodeMatchesQuery(code, query)));
}

export function filterRecentlyDeleted() {
    uiState.deletedSearchQuery = fieldValue('deletedSearchInput');
    uiState.trashRenderLimit = TRASH_PAGE_ROWS;
    renderRecentlyDeleted();
}

export function toggleTrashGroup(key?: string) {
    if (!key) return;
    if (expandedTrashGroups.has(key)) expandedTrashGroups.delete(key);
    else expandedTrashGroups.add(key);
    renderRecentlyDeleted();
}

export function toggleTrashReasonFilter(bucket?: string) {
    const next = trashFilterOf(bucket);
    uiState.trashReasonFilter = trashFilterOf(uiState.trashReasonFilter) === next ? '' : next;
    uiState.trashRenderLimit = TRASH_PAGE_ROWS;
    renderRecentlyDeleted();
}

export function closeRecentlyDeletedModal() {
    uiState.deletedSearchQuery = '';
    uiState.trashReasonFilter = '';
    expandedTrashGroups.clear();
    setFieldValue('deletedSearchInput', '');
    closeModal('recentlyDeletedModal');
}

export function showMoreTrashRows() {
    uiState.trashRenderLimit = Math.min(DELETED_LIST_MAX_ROWS, trashRenderCap() + TRASH_PAGE_ROWS);
    renderRecentlyDeleted();
}

export function trashRenderCap() {
    const limit = Number(uiState.trashRenderLimit);
    return Math.min(DELETED_LIST_MAX_ROWS, Math.max(TRASH_PAGE_ROWS, Number.isFinite(limit) ? limit : TRASH_PAGE_ROWS));
}

export function openRecentlyDeletedModal() {
    setFieldValue('deletedSearchInput', uiState.deletedSearchQuery);
    uiState.trashRenderLimit = TRASH_PAGE_ROWS;
    renderRecentlyDeleted();
    openModalHelper('recentlyDeletedModal');
}

export function renderTrashSummary(groups: TrashGroup[], query: string, filter = '') {
    uiState.trashSummary = buildTrashSummaryModel(groups, query, filter);
    uiState.touch();
}

export function renderRecentlyDeleted() {
    const query = searchText(uiState.deletedSearchQuery || '');
    const filter = trashFilterOf(uiState.trashReasonFilter);
    const allGroups = buildTrashGroups(dataState.deletedItems);
    const found = query ? allGroups.filter((group) => trashGroupMatchesQuery(group, query)) : allGroups;
    const groups = filter ? found.filter((group) => trashGroupInFilter(group, filter)) : found;
    renderTrashSummary(found, query, filter);

    const liveKeys = new Set(allGroups.map((group) => group.key));
    Array.from(expandedTrashGroups).forEach((key) => { if (!liveKeys.has(key)) expandedTrashGroups.delete(key); });

    if (groups.length === 0) {
        uiState.trashView = {
            empty: emptyViewMessage([DB_LISTENER_KEY_DELETED], query
                ? 'រកមិនឃើញលេខ ឬ Barcode នេះក្នុងធុងសំរាមទេ' + (filter && found.length ? ' (' + TRASH_FILTER_META[filter].note + ')' : '')
                : filter ? TRASH_FILTER_META[filter].empty : 'គ្មានទិន្នន័យដែលបានលុបទេ'),
            rows: [],
            more: 0,
            overflow: 0
        };
        uiState.touch();
        return;
    }

    const cap = trashRenderCap();
    const listed = Math.min(groups.length, DELETED_LIST_MAX_ROWS);
    uiState.trashView = {
        empty: null,
        rows: groups.slice(0, cap).map((group) => buildTrashRowModel({ ...group, codes: trashCodesFoundFirst(group.codes, query) }, expandedTrashGroups)),
        more: Math.max(0, listed - cap),
        overflow: Math.max(0, groups.length - DELETED_LIST_MAX_ROWS)
    };
    uiState.touch();
}

export function promptRestoreDeletedItem(id?: string) {
    const block = trashRestoreBlockOf(dataState.deletedItems.find((item) => item && item.id === id));
    if (block) {
        explainZtoRestoreBlock(block);
        return;
    }
    uiState.pendingRestoreId = id as string;
    setModalDisplay('recentlyDeletedModal', 'none');
    openModalHelper('restoreWarningModal');
}

export function cancelRestoreItem() {
    uiState.pendingRestoreId = null;
    closeModal('restoreWarningModal');
    openRecentlyDeletedModal();
}
