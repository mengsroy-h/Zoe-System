import { activeElementIsInModal, activeElementIsTextField, fieldValue, focusField, setFieldValue } from '../app/refs';
import { elapsedSince } from '../core/elapsed';
import { roundMoney } from '../core/money';
import { lookupState, scanState, uiState } from '../core/state';
import { normalizeStoredPhone } from '../core/text';
import { viewState } from '../core/view-state';
import { isPinFlowPending } from './pin-flow';
import type { RefName } from '../app/refs';
import type { LookupConfig } from '../services/lookup-types';
import type { LookupScalar } from './customer-table-rows';

type LookupTimer = ReturnType<typeof setTimeout> | null;
type LookupAnswer = { phone: LookupScalar; cod: LookupScalar; dod: LookupScalar };
type LookupQueueEntry = { timer: LookupTimer; pending?: boolean; armedAt: number };
export const LOOKUP_FOCUS_GRACE_MS = 250;
export const LOOKUP_MANUAL_FALLBACK_MS = 1800;
export const LOOKUP_FOCUS_MAX_WAIT_MS = 15000;
export const LOOKUP_FAST_CACHE_TTL_MS = 10 * 60 * 1000;
export const LOOKUP_FAST_CACHE_MAX = 300;
export const autoLookupInFlight = new Map<string, object>();
export const autoLookupFailureAt = new Map<string, number | { at: number; ms: number }>();
export const autoLookupQueueRetries = new Map<string, LookupQueueEntry>();
export const lookupFastCache = new Map<string, { storedAt: number; row: LookupAnswer }>();
export const lookupAnswersHeldWhileSaving = new Map<string, LookupAnswer>();

export function takeHeldLookupAnswer(barcode: string) {
    const key = String(barcode || '').trim().toUpperCase();
    const held = lookupAnswersHeldWhileSaving.get(key) || null;
    lookupAnswersHeldWhileSaving.delete(key);
    return held;
}

export function clearAutoLookupQueueRetries() {
    autoLookupQueueRetries.forEach((queued) => {
        if (queued && queued.timer) clearTimeout(queued.timer);
    });
    autoLookupQueueRetries.clear();
}

export function dropAutoLookupQueueEntry(key: string) {
    const queued = autoLookupQueueRetries.get(key);
    if (!queued) return;
    if (queued.timer) clearTimeout(queued.timer);
    autoLookupQueueRetries.delete(key);
}

export function clearLookupStatus() {
    viewState.lookupStatus = { kind: '', text: '' };
    lookupAnswersHeldWhileSaving.clear();
}

export function setLookupStatus(barcode: string, kind: string, text: string) {
    if (barcode && (scanState.pendingBarcode !== barcode || !uiState.isModalOpen)) return false;
    const classes: Record<string, string> = {
        loading: 'lookup-status-loading',
        success: 'lookup-status-success',
        warn: 'lookup-status-warn',
        error: 'lookup-status-error',
        offline: 'lookup-status-offline',
        cache: 'lookup-status-cache'
    };
    viewState.lookupStatus = { kind: classes[kind] || 'lookup-status-warn', text: String(text || '') };
    return true;
}

export function getFastLookupRow(barcode: string, cfg: LookupConfig) {
    if (!cfg.fastMode) return null;
    const key = String(barcode || '').trim().toUpperCase();
    const entry = lookupFastCache.get(key);
    if (!entry) return null;
    if (elapsedSince(entry.storedAt) >= LOOKUP_FAST_CACHE_TTL_MS) {
        lookupFastCache.delete(key);
        return null;
    }
    lookupFastCache.delete(key);
    lookupFastCache.set(key, entry);
    return entry.row;
}

export function setFastLookupRow(barcode: string, phone: LookupScalar, cod: LookupScalar, dod: LookupScalar, cfg: Pick<LookupConfig, 'fastMode'>) {
    if (!cfg.fastMode) return;
    const key = String(barcode || '').trim().toUpperCase();
    if (!key) return;
    lookupFastCache.delete(key);
    lookupFastCache.set(key, {
        storedAt: Date.now(),
        row: { phone: phone, cod: cod, dod: dod }
    });
    while (lookupFastCache.size > LOOKUP_FAST_CACHE_MAX) {
        lookupFastCache.delete(lookupFastCache.keys().next().value as string);
    }
}

export function fillEmptyLookupFields(phoneVal: LookupScalar, codVal: LookupScalar, dodVal: LookupScalar) {
    let filledAny = false;
    let phoneWasAutoFilled = false;

    if (phoneVal && !fieldValue('modalPhoneInput')) {
        setFieldValue('modalPhoneInput', normalizeStoredPhone(phoneVal));
        filledAny = true;
        phoneWasAutoFilled = true;
    }

    if (codVal !== null && codVal !== undefined && !isNaN(parseFloat(codVal)) && !fieldValue('modalCodInput')) {
        setFieldValue('modalCodInput', String(parseFloat(codVal)));
        filledAny = true;
    }

    if (dodVal !== null && dodVal !== undefined && !isNaN(parseFloat(dodVal)) && !fieldValue('modalDodInput')) {
        setFieldValue('modalDodInput', String(parseFloat(dodVal)));
        filledAny = true;
    }
    return { filledAny, phoneWasAutoFilled };
}

export function lookupMoneyText(value: LookupScalar) {
    const n = parseFloat(value);
    return Number.isFinite(n) ? String(roundMoney(n)) : '—';
}

export function cancelPendingLookupUnlock() {
    const resolve = lookupState.pendingLookupUnlockResolve;
    lookupState.pendingLookupUnlockBarcode = '';
    lookupState.pendingLookupUnlockResolve = null;
    lookupState.lookupLockedNoticeShown = false;
    if (resolve) resolve();
}

export function lookupIsWorkingOn(barcode: string) {
    const key = String(barcode || '').trim().toUpperCase();
    if (!key) return false;
    if (autoLookupInFlight.has(key)) return true;
    if (autoLookupQueueRetries.has(key)) return true;
    return String(lookupState.pendingLookupUnlockBarcode || '').trim().toUpperCase() === key;
}

export function armLookupFocus(phoneInputName: RefName, barcode: string, lookupPromise: unknown) {
    let focused = false;
    let fallbackTimer: LookupTimer = null;
    let waitingForPin = false;
    const armedAt = Date.now();
    const lookupStillWorking = () => elapsedSince(armedAt) < LOOKUP_FOCUS_MAX_WAIT_MS && lookupIsWorkingOn(barcode);
    const focusIfEmpty = () => {
        if (focused || isPinFlowPending()) return;
        if (!uiState.isModalOpen || scanState.pendingBarcode !== barcode) return;
        if (!phoneInputName || fieldValue(phoneInputName)) return;
        if (scanState.phoneModalTyped || (activeElementIsTextField() && activeElementIsInModal())) return;
        focused = true;
        focusField(phoneInputName);
    };
    const armFallback = (ms: number) => {
        if (fallbackTimer !== null) clearTimeout(fallbackTimer);
        fallbackTimer = setTimeout(runFallback, ms);
    };
    const runFallback = () => {
        fallbackTimer = null;
        if (focused) return;
        if (!uiState.isModalOpen || scanState.pendingBarcode !== barcode) return;
        if (isPinFlowPending()) {
            waitingForPin = true;
            armFallback(LOOKUP_FOCUS_GRACE_MS);
            return;
        }
        if (waitingForPin) {
            waitingForPin = false;
            armFallback(LOOKUP_MANUAL_FALLBACK_MS);
            return;
        }
        if (lookupStillWorking()) {
            armFallback(LOOKUP_FOCUS_GRACE_MS);
            return;
        }
        focusIfEmpty();
    };
    armFallback(isPinFlowPending() ? LOOKUP_FOCUS_GRACE_MS : LOOKUP_MANUAL_FALLBACK_MS);
    return Promise.resolve(lookupPromise).finally(() => {
        armFallback(LOOKUP_FOCUS_GRACE_MS);
    });
}
