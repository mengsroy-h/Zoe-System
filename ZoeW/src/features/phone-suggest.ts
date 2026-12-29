import { phoneSearchGlideRunning, positionPhoneSuggestBox, scrollPhoneSuggestRowIntoView } from '../app/behaviors/phone-search';
import { fieldValue, isFieldFocused, setFieldValue } from '../app/refs';
import { dataState, uiState } from '../core/state';
import { latinDigits, sanitizePhoneNumber } from '../core/text';
import { parseTimestampFromId } from '../domain/barcode';
import { readImageFileBarcode } from '../domain/registry';
import { updateDailyScheduleStats } from './daily-stats';
import { applyCurrentFilter } from './monthly-report';
import { renderHistory } from '../ui/history-render';
import type { PhoneSuggestion } from '../ui/view-types';

type PhoneMatch = Required<PhoneSuggestion>;
type FileEvent = { target: { files: ArrayLike<File> } };

export const PHONE_SUGGEST_MAX = 12;

export const RECENT_PHONES_MAX = 300;

export function normalizePhoneDigits(value: unknown) {
    return latinDigits(value === null || value === undefined ? '' : value as string).replace(/[^0-9]/g, '');
}

export const PHONE_QUERY_PATTERN = /^[0-9+().\s-]+$/;

export function phoneQueryDigits(query: string | null | undefined) {
    const typed = normalizePhoneDigits(query);
    const local = typed.replace(/^8550?/, '0');
    if (/^\s*\+/.test(query || '')) return local ? [local] : [];
    if (!typed) return [];
    return local === typed || local === '0' ? [typed] : [typed, local];
}

export function phoneHasDigits(phone: unknown, wanted: string[]) {
    const digits = normalizePhoneDigits(phone);
    return wanted.some((part) => digits.indexOf(part) !== -1);
}

export function collectPhoneSuggestions(rawQuery: string, limit?: number) {
    const wanted = phoneQueryDigits(rawQuery);
    const byPhone = new Map<string, PhoneMatch>();
    dataState.scanHistory.forEach((item) => {
        if (!item || !item.phone || item.phone === "គ្មានលេខ") return;
        const digits = normalizePhoneDigits(item.phone);
        if (!digits) return;
        if (wanted.length && !phoneHasDigits(digits, wanted)) return;
        const stamp = item.createdAt || parseTimestampFromId(item.id) || 0;
        const packages = (item.barcodes && item.barcodes.length) ? item.barcodes.length : 1;
        const found = byPhone.get(item.phone);
        if (found) {
            found.packages += packages;
            if (stamp > found.stamp) found.stamp = stamp;
        } else {
            byPhone.set(item.phone, { phone: item.phone, digits: digits, packages: packages, stamp: stamp });
        }
    });
    const rankOf = (digits: string) => {
        if (!wanted.length) return 1;
        if (wanted.some((part) => digits.endsWith(part))) return 0;
        if (wanted.some((part) => digits.startsWith(part))) return 1;
        return 2;
    };
    return Array.from(byPhone.values()).sort((a, b) => {
        const rankA = rankOf(a.digits);
        const rankB = rankOf(b.digits);
        if (rankA !== rankB) return rankA - rankB;
        return b.stamp - a.stamp;
    }).slice(0, limit || PHONE_SUGGEST_MAX);
}

export function renderPhoneSuggestions(matches: PhoneSuggestion[]) {
    uiState.phoneSuggestItems = matches;
    uiState.phoneSuggestActiveIndex = -1;
    uiState.touch();
}

export function showPhoneSuggestions() {
    if (uiState.phoneSuggestHideTimer) { clearTimeout(uiState.phoneSuggestHideTimer); uiState.phoneSuggestHideTimer = null; }
    if (!isFieldFocused('searchPhoneInput') || phoneSearchGlideRunning()) return;
    const matches = collectPhoneSuggestions(fieldValue('searchPhoneInput'));
    if (!matches.length) {
        hidePhoneSuggestions();
        return;
    }
    renderPhoneSuggestions(matches);
    uiState.phoneSuggestOpen = true;
    positionPhoneSuggestBox();
}

export function hidePhoneSuggestions() {
    if (uiState.phoneSuggestHideTimer) { clearTimeout(uiState.phoneSuggestHideTimer); uiState.phoneSuggestHideTimer = null; }
    uiState.phoneSuggestItems = [];
    uiState.phoneSuggestActiveIndex = -1;
    uiState.phoneSuggestOpen = false;
}

export function setPhoneSuggestActive(index: number) {
    const count = uiState.phoneSuggestItems.length;
    if (!count) return;
    let target = index;
    if (target < 0) target = count - 1;
    if (target >= count) target = 0;
    uiState.phoneSuggestActiveIndex = target;
    scrollPhoneSuggestRowIntoView(target);
}

export function applyPhoneSuggestion(phone: string) {
    setFieldValue('searchPhoneInput', phone);
    hidePhoneSuggestions();
    searchByPhone();
}

export function searchByPhone() {
    const typed = fieldValue('searchPhoneInput');
    const phoneQuery = sanitizePhoneNumber(typed);
    if (!phoneQuery) {
        applyCurrentFilter();
        return;
    }
    const wanted = phoneQueryDigits(typed);
    let searched = dataState.scanHistory.filter(item => {
        if (!item.phone) return false;
        if (!wanted.length) return item.phone.includes(phoneQuery);
        return phoneHasDigits(item.phone, wanted);
    });
    renderHistory(searched, 'search|' + (wanted.join('|') || phoneQuery));
    updateDailyScheduleStats(searched, true);
}

export function decodeImageFile(e?: { target: { files?: ArrayLike<File> | null } }) {
    if (!(e as FileEvent).target.files || (e as FileEvent).target.files.length === 0) return;
    const f = (e as FileEvent).target.files[0];
    setFieldValue('fileInput', '');
    readImageFileBarcode(f);
}
