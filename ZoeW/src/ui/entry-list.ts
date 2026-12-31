import { fieldValue } from '../app/refs';
import { viewState } from '../core/view-state';
import { dataState, uiState } from '../core/state';
import { getServerNow } from '../core/clock';
import { DB_LISTENER_KEY_HISTORY, sanitizePhoneNumber, searchText } from '../core/text';
import { getFormattedDate } from '../core/timezone';
import type { ParcelRow } from '../domain/parcel';
import { parseTimestampFromId } from '../domain/barcode';
import { parseParcelNumber } from '../domain/parcel-number';
import { phoneHasDigits, phoneQueryDigits, PHONE_QUERY_PATTERN } from '../domain/phone-match';
import { buildLockerBarcodeIndex } from '../domain/locker-index';
import { viewCountText } from '../services/listener-health';
import { roundMoney } from '../core/money';

const LIST_NO_MATCH_TEXT = 'រកមិនឃើញកញ្ចប់ដែលត្រូវនឹងការស្វែងរកនេះទេ';

export function entryPageIsVisible() {
    return uiState.currentAppPage === 'entry';
}

export function refreshEntryPagePanels() {
    if (uiState.currentAppPage !== 'entry' || !entryPageIsVisible()) return;
    if (uiState.entryScanMode === 'locker') {
        buildLockerBarcodeIndex();
        renderLockerList();
        return;
    }
    renderEntryList();
}

export function renderEntryList() {
    const search = searchText(fieldValue('entryListSearchInput'));
    const searchDigits = PHONE_QUERY_PATTERN.test(search) ? phoneQueryDigits(search) : [];
    const todayStr = getFormattedDate(new Date(getServerNow()));

    let rows = dataState.scanHistory.filter((it) => it && it.scanDate === todayStr);
    if (search) {
        rows = rows.filter((it) => {
            const phone = sanitizePhoneNumber(it.phone || '');
            if (phoneHasDigits(phone, searchDigits)) return true;
            const codes = (Array.isArray(it.barcodes) ? it.barcodes : []).map((b) => String((b && b.code) || ''));
            return codes.some((c) => searchText(c).includes(search));
        });
    }
    rows = rows.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    viewState.entryListCountText = viewCountText(rows.reduce((sum, it) => sum + (Array.isArray(it.barcodes) ? it.barcodes.length : 0), 0), [DB_LISTENER_KEY_HISTORY]);

    if (!rows.length) {
        uiState.entryListView = [];
        uiState.touch();
        viewState.entryListEmptyText = search ? LIST_NO_MATCH_TEXT : 'មិនទាន់មានកញ្ចប់បញ្ចូលថ្ងៃនេះទេ';
        viewState.entryListEmpty = true;
        return;
    }
    viewState.entryListEmpty = false;

    uiState.entryListView = rows.slice(0, ENTRY_LIST_MAX_ROWS).map((it, i) => {
        const codes = (Array.isArray(it.barcodes) ? it.barcodes : []).map((b) => String((b && b.code) || ''));
        const shown = codes.filter(Boolean);
        const total = roundMoney((parseParcelNumber(it.cod) || 0) + (parseParcelNumber(it.dod) || 0));
        return {
            n: i + 1,
            phone: sanitizePhoneNumber(it.phone || ''),
            time: it.time || '',
            codeText: shown.length > 1 ? shown[0] + ' +' + (shown.length - 1) : (shown[0] || '-'),
            total: total.toFixed(2)
        };
    });
    uiState.touch();
}

export function getItemLockerSummary(item: ParcelRow): string[] {
    const lockers: string[] = [];
    (Array.isArray(item.barcodes) ? item.barcodes : []).forEach((b) => {
        if (b && b.locker && b.locker !== 'N/A' && lockers.indexOf(b.locker) === -1) lockers.push(b.locker);
    });
    return lockers;
}

export function getItemLatestLockerTs(item: ParcelRow): number {
    let ts = 0;
    if (Array.isArray(item.barcodes)) item.barcodes.forEach((b) => { if (b && b.lockerUpdatedAt) ts = Math.max(ts, parseFloat(b.lockerUpdatedAt) || 0); });
    if (item.lockerUpdatedAt) ts = Math.max(ts, parseFloat(item.lockerUpdatedAt) || 0);
    if (ts) return ts;
    const created = parseFloat(item.createdAt);
    if (isFinite(created)) return created;
    return parseTimestampFromId(item.id) || 0;
}

export function renderLockerList() {
    const search = fieldValue('lockerListSearchInput').trim().toLowerCase();

    const allLockers = new Set<string>();
    let assigned: { item: ParcelRow; lockers: string[]; ts: number }[] = [];
    dataState.scanHistory.forEach((it) => {
        if (!it) return;
        const lockers = getItemLockerSummary(it);
        if (!lockers.length) return;
        lockers.forEach((l) => allLockers.add(l));
        assigned.push({ item: it, lockers: lockers, ts: getItemLatestLockerTs(it) });
    });

    const options = Array.from(allLockers).map(String).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    uiState.lockerFilterOptions = options;
    if (uiState.lockerFilterValue && options.indexOf(uiState.lockerFilterValue) === -1) uiState.lockerFilterValue = '';
    const lockerFilter = uiState.lockerFilterValue;

    const searchDigits = phoneQueryDigits(search);
    if (search) {
        assigned = assigned.filter((row) => {
            const phone = sanitizePhoneNumber(row.item.phone || '');
            if (!searchDigits.length) return phone.toLowerCase().includes(search);
            return phoneHasDigits(phone, searchDigits);
        });
    }
    if (lockerFilter) assigned = assigned.filter((row) => row.lockers.indexOf(lockerFilter) !== -1);

    assigned.sort((a, b) => b.ts - a.ts);

    if (!assigned.length) {
        uiState.lockerListView = { rows: [], overflow: 0 };
        uiState.touch();
        viewState.lockerListEmptyText = search || lockerFilter ? LIST_NO_MATCH_TEXT : 'មិនទាន់មានទិន្នន័យកំណត់ទីតាំងនៅឡើយទេ';
        viewState.lockerListEmpty = true;
        return;
    }
    viewState.lockerListEmpty = false;

    uiState.lockerListView = {
        rows: assigned.slice(0, LOCKER_LIST_MAX_ROWS).map((row, i) => ({
            n: i + 1,
            phone: sanitizePhoneNumber(row.item.phone || ''),
            lockerText: row.lockers.length > 1
                ? row.lockers.join(', ') + ' (' + row.lockers.length + ' កន្លែង)'
                : (row.lockers[0] || '')
        })),
        overflow: Math.max(0, assigned.length - LOCKER_LIST_MAX_ROWS)
    };
    uiState.touch();
}

export const ENTRY_LIST_MAX_ROWS = 200;

export const LOCKER_LIST_MAX_ROWS = 200;
