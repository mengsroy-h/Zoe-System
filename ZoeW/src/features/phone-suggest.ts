import { phoneSearchGlideRunning, positionPhoneSuggestBox, scrollPhoneSuggestRowIntoView } from '../app/behaviors/phone-search';
import { fieldValue, isFieldFocused, setFieldValue } from '../app/refs';
import { dataState, uiState } from '../core/state';
import { sanitizePhoneNumber } from '../core/text';
import { updateDailyScheduleStats } from './daily-stats';
import { applyCurrentFilter } from './monthly-report';
import { renderHistory } from '../ui/history-render';
import { readImageFileBarcode } from './scan-image';
import { phoneQueryDigits, phoneHasDigits, collectPhoneSuggestions } from '../domain/phone-match';
import type { PhoneSuggestion } from '../domain/phone-match';

type FileEvent = { target: { files: ArrayLike<File> } };

export const PHONE_QUERY_PATTERN = /^[0-9+().\s-]+$/;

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
