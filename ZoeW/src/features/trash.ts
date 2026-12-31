import { setModalDisplay } from '../core/modals';
import { buildTrashRowModel, buildTrashSummaryModel, TRASH_FILTER_META, trashGroupInFilter, trashItemTotals, trashItemCodes } from './trash-rows';
import { fieldValue, setFieldValue } from '../app/refs';
import { dataState, uiState } from '../core/state';
import { DB_LISTENER_KEY_DELETED, latinDigits, searchText } from '../core/text';
import { trashReasonOf } from '../domain/trash-reason';
export { trashReasonOf } from '../domain/trash-reason';
import { DELETED_LIST_MAX_ROWS, expandedTrashGroups } from './locker';
import { closeModal, openModalHelper } from '../ui/modal';
import { explainZtoRestoreBlock, trashItemMisplaced, trashItemSentOut, trashRestoreBlockOf } from './zto-final-marks';
import { phoneHasDigits, phoneQueryDigits, PHONE_QUERY_PATTERN } from '../domain/phone-match';
import type { DeletedParcelRow, ParcelRow } from '../domain/parcel';
import type { TrashReason } from '../domain/trash-reason';
import type { TrashFilter, TrashGroup } from './trash-rows';
import { emptyViewMessage } from '../services/listener-health';
import { roundMoney } from '../core/money';

export const TRASH_PAGE_ROWS = 20;

export function trashFilterOf(value: unknown): TrashFilter {
    return value === 'deducted' || value === 'kept' ? value : '';
}

export function trashDisplayReasonOf(item: DeletedParcelRow): TrashReason {
    const reason = trashReasonOf(item);
    if (reason !== 'returned') return reason;
    if (trashItemMisplaced(item)) return 'misplaced';
    return trashItemSentOut(item) ? 'sent' : reason;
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
        group.cod = roundMoney(group.cod);
        group.dod = roundMoney(group.dod);
        group.total = roundMoney(group.cod + group.dod);
        group.items.sort((a, b) => (parseFloat(b.deletedAt) || 0) - (parseFloat(a.deletedAt) || 0));
    });
    return groups.sort((a, b) => b.deletedAt - a.deletedAt);
}

function trashPhoneDigits(query: string) {
    return PHONE_QUERY_PATTERN.test(latinDigits(query)) ? phoneQueryDigits(query) : [];
}

export function trashGroupMatchesQuery(group: TrashGroup, query: string, phoneDigits = trashPhoneDigits(query)) {
    if (!query) return true;
    if (String(group.phone).toLowerCase().indexOf(query) !== -1) return true;
    if (phoneHasDigits(group.phone, phoneDigits)) return true;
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
    const phoneDigits = trashPhoneDigits(query);
    const found = query ? allGroups.filter((group) => trashGroupMatchesQuery(group, query, phoneDigits)) : allGroups;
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
    uiState.pendingRestoreId = id ?? null;
    setModalDisplay('recentlyDeletedModal', 'none');
    openModalHelper('restoreWarningModal');
}

export function cancelRestoreItem() {
    uiState.pendingRestoreId = null;
    closeModal('restoreWarningModal');
    openRecentlyDeletedModal();
}
