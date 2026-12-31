import { captureConnectionOperation } from '../services/connection-flow';
import { activeElementIsInModal, activeElementIsTextField, fieldValue, focusField, setFieldValue } from '../app/refs';
import { viewState } from '../core/view-state';
import { lookupState, scanState, uiState } from '../core/state';
import { elapsedSince } from '../core/elapsed';
import { normalizeStoredPhone } from '../core/text';
import { isPinFlowPending } from './config';
import { findCustomerDataTableRow, getNestedField, rememberCustomerTableRow } from './customer-table';
import { lookupApiIsPalm, lookupApiIsZto, safeLookupReason, scheduleCustomerTableSoonRefresh, ztoBarcodeShapeIsValid } from './customer-table-prefetch';
import { addPalmSessionHeader, addZtoIdentityHeader, lookupApiSendsHeader, ztoIdentityRefusalIsTransient } from './lookup-api';
import { ZTO_BRANCH_UNSET_TEXT, noteZtoPalmSessionRejected, palmRefreshHeld, palmSessionLostText, ztoBranchUnsetReason } from './zto-palm-login';
import { getLookupApiConfig, lookupKeyedUrl, lookupSecretLocked } from './lookup-config';
import { requestPinBeforeConfig } from './pin';
import { confirmPhone } from './scan-action';
import { captureLookupOperation } from '../services/lookup-operation';
import { decryptLookupSecret } from '../services/crypto';
import { fetchWithTimeout, lookupFailureCooldownMs, lookupFailureIsDefinitive, lookupResponseError, markLookupTimeoutNoRetry, retryAsync, retryTransientLookupResponse } from '../services/network';
import { showToast } from '../ui/toast';
import type { RefName } from '../app/refs';
import type { LookupConfig } from '../services/lookup-types';
import type { LookupFailure } from '../services/network';
import type { LookupScalar } from './customer-table';
import { roundMoney } from '../core/money';

type LookupTimer = ReturnType<typeof setTimeout> | null;
type LookupAnswer = { phone: LookupScalar; cod: LookupScalar; dod: LookupScalar };
type LookupQueueEntry = { timer: LookupTimer; pending?: boolean; armedAt: number };
type FillConfig = LookupConfig & { autoSubmit?: boolean };

export const AUTO_LOOKUP_FAIL_COOLDOWN_MS = 30 * 1000;

export const AUTO_LOOKUP_TRANSIENT_COOLDOWN_MS = 6 * 1000;

export const AUTO_LOOKUP_FAILURE_MAX = 100;

export const LOOKUP_FOCUS_GRACE_MS = 250;

export const LOOKUP_MANUAL_FALLBACK_MS = 1800;

export const LOOKUP_FOCUS_MAX_WAIT_MS = 15000;

export const AUTO_LOOKUP_MAX_IN_FLIGHT = 2;

export const AUTO_LOOKUP_QUEUE_RETRY_MS = 400;

export const AUTO_LOOKUP_QUEUE_MAX_WAIT_MS = 20000;

export const AUTO_LOOKUP_TIMEOUT_MS = 16000;

export const ZTO_AUTO_LOOKUP_TIMEOUT_MS = 13000;

export const LOOKUP_TEST_TIMEOUT_MS = 20000;

export const ZTO_TEST_TIMEOUT_MS = 11000;

export const LOOKUP_FAST_CACHE_TTL_MS = 10 * 60 * 1000;

export const LOOKUP_FAST_CACHE_MAX = 300;

export const ZTO_BARCODE_SHAPE_TEXT = '⚠️ Barcode នេះមិនមែនទម្រង់ ZTO — សូមបញ្ចូលព័ត៌មានដោយដៃ';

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

export function scheduleAutoLookupQueueRetry(barcode: string) {
    const key = String(barcode || '').trim().toUpperCase();
    if (!key) return false;
    const existing = autoLookupQueueRetries.get(key);
    const waiting = !!(existing && (existing.timer || existing.pending));
    const armedAt = (waiting && existing.armedAt) || Date.now();
    if (waiting && elapsedSince(armedAt) >= AUTO_LOOKUP_QUEUE_MAX_WAIT_MS) {
        dropAutoLookupQueueEntry(key);
        return false;
    }
    if (existing && existing.timer) return true;
    const timer = setTimeout(() => {
        const queued = autoLookupQueueRetries.get(key);
        if (queued) { queued.timer = null; queued.pending = true; }
        if (scanState.pendingBarcode !== barcode || !uiState.isModalOpen) {
            dropAutoLookupQueueEntry(key);
            return;
        }
        if (elapsedSince(armedAt) >= AUTO_LOOKUP_QUEUE_MAX_WAIT_MS) {
            dropAutoLookupQueueEntry(key);
            setLookupStatus(barcode, 'warn', '⏳ Lookup រវល់យូរពេក — សូមស្កេនម្ដងទៀត');
            return;
        }
        attemptAutoLookup(barcode);
    }, AUTO_LOOKUP_QUEUE_RETRY_MS);
    autoLookupQueueRetries.set(key, { timer, armedAt });
    return true;
}

export function pumpAutoLookupQueue() {
    if (!autoLookupQueueRetries.size) return;
    if (autoLookupInFlight.size >= AUTO_LOOKUP_MAX_IN_FLIGHT) return;
    if (!uiState.isModalOpen || !scanState.pendingBarcode) return;
    const key = String(scanState.pendingBarcode).trim().toUpperCase();
    if (!autoLookupQueueRetries.has(key)) return;
    const barcode = scanState.pendingBarcode;
    dropAutoLookupQueueEntry(key);
    attemptAutoLookup(barcode);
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

function lookupMoneyText(value: LookupScalar) {
    const n = parseFloat(value);
    return Number.isFinite(n) ? String(roundMoney(n)) : '—';
}

export function applyLookupFillToModal(barcode: string, phoneVal: LookupScalar, codVal: LookupScalar, dodVal: LookupScalar, cfg: FillConfig) {
    if (scanState.pendingBarcode !== barcode || !uiState.isModalOpen) return false;
    if (viewState.phoneModalBusy) {
        lookupAnswersHeldWhileSaving.set(String(barcode || '').trim().toUpperCase(), { phone: phoneVal, cod: codVal, dod: dodVal });
        return false;
    }

    const { filledAny, phoneWasAutoFilled } = fillEmptyLookupFields(phoneVal, codVal, dodVal);
    const typed = scanState.phoneModalTyped === true;

    if (cfg.autoSubmit && phoneWasAutoFilled && !typed && scanState.pendingBarcode === barcode && uiState.isModalOpen) {
        showToast("⏳ បានរកឃើញអតិថិជន — កំពុងរក្សាទុកស្វ័យប្រវត្តិ...");
        confirmPhone(false);
    } else if (cfg.autoSubmit && phoneWasAutoFilled) {
        showToast(`ℹ️ រកឃើញអតិថិជន (COD ${lookupMoneyText(codVal)} · DOD ${lookupMoneyText(dodVal)}) — អ្នកបានវាយក្នុងផ្ទាំង ដូច្នេះមិនរក្សាទុកស្វ័យប្រវត្តិ។ សូមពិនិត្យ ហើយចុច «យល់ព្រម»។`);
    } else if (filledAny) {
        showToast("✅ បានទាញយកទិន្នន័យអតិថិជនស្វ័យប្រវត្តិ!");
    }
    return filledAny;
}

export function retryPendingLookupAfterUnlock() {
    const barcode = lookupState.pendingLookupUnlockBarcode;
    const resolve = lookupState.pendingLookupUnlockResolve;
    lookupState.pendingLookupUnlockBarcode = '';
    lookupState.pendingLookupUnlockResolve = null;
    lookupState.lookupLockedNoticeShown = false;
    if (!barcode || scanState.pendingBarcode !== barcode) {
        if (resolve) resolve();
        return;
    }
    Promise.resolve(attemptAutoLookup(barcode)).then(resolve, resolve);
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

export interface LookupSink {
    status(kind: string, text: string): void;
    miss(text: string): void;
    fill(phone: LookupScalar, cod: LookupScalar, dod: LookupScalar, from: string): void;
    busy(): void;
    locked(): void;
}

export async function attemptAutoLookup(barcode: string, sink?: LookupSink) {
    const lookupKey = String(barcode || '').trim().toUpperCase();
    getLookupApiConfig();
    const operation = captureLookupOperation();
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.enabled || !cfg.url) { dropAutoLookupQueueEntry(lookupKey); return; }
    const isZtoLookup = lookupApiIsZto(cfg);
    const lookupSource = isZtoLookup ? 'ZTO' : 'API';
    const status = sink ? (kind: string, text: string) => { sink.status(kind, text); return true; } : (kind: string, text: string) => setLookupStatus(barcode, kind, text);
    const miss = sink ? (text: string) => sink.miss(text) : (text: string) => { setLookupStatus(barcode, 'warn', text); };
    const fill: LookupSink['fill'] = sink ? (phone, cod, dod, from) => sink.fill(phone, cod, dod, from) : (phone, cod, dod) => { applyLookupFillToModal(barcode, phone, cod, dod, cfg); };

    const fastCachedRow = getFastLookupRow(barcode, cfg);
    if (fastCachedRow) {
        dropAutoLookupQueueEntry(lookupKey);
        status('cache', '⚡ រកឃើញភ្លាមពី cache ក្នុងឧបករណ៍');
        fill(fastCachedRow.phone, fastCachedRow.cod, fastCachedRow.dod, '');
        return;
    }

    const cachedRow = findCustomerDataTableRow(barcode);
    if (cachedRow) {
        dropAutoLookupQueueEntry(lookupKey);
        status('cache', '⚡ រកឃើញភ្លាមពីតារាងអតិថិជន');
        fill(cachedRow.phone, cachedRow.cod, cachedRow.dod, '');
        return;
    }

    if (isZtoLookup && !ztoBarcodeShapeIsValid(barcode)) {
        dropAutoLookupQueueEntry(lookupKey);
        miss(ZTO_BARCODE_SHAPE_TEXT);
        return;
    }

    scheduleCustomerTableSoonRefresh();

    if (lookupSecretLocked(cfg)) {
        dropAutoLookupQueueEntry(lookupKey);
        status('warn', '🔒 សូមវាយ PIN ដើម្បីដោះសោ ' + lookupSource + ' Lookup');
        if (sink) { sink.locked(); return; }
        if (lookupState.pendingLookupUnlockResolve) lookupState.pendingLookupUnlockResolve();
        lookupState.pendingLookupUnlockBarcode = String(barcode || '');
        return new Promise((resolve) => {
            lookupState.pendingLookupUnlockResolve = resolve;
            if (!lookupState.lookupLockedNoticeShown) {
                lookupState.lookupLockedNoticeShown = true;
                showToast("🔒 សូមវាយ PIN ម្តង ដើម្បីដោះសោការស្វែងរកអតិថិជន");
            }
            if (!isPinFlowPending()) requestPinBeforeConfig(retryPendingLookupAfterUnlock, 'lookupUnlock');
        });
    }

    if (navigator.onLine === false) {
        dropAutoLookupQueueEntry(lookupKey);
        status('offline', '📴 ក្រៅបណ្ដាញ — សូមភ្ជាប់បណ្ដាញ ហើយស្កេនម្ដងទៀត');
        return;
    }

    const failureRecord = autoLookupFailureAt.get(lookupKey);
    const failedAt = (failureRecord && typeof failureRecord === 'object' ? failureRecord.at : failureRecord as number) || 0;
    const failureCooldownMs = (failureRecord && typeof failureRecord === 'object' && failureRecord.ms)
        || AUTO_LOOKUP_FAIL_COOLDOWN_MS;
    const failedElapsed = elapsedSince(failedAt);
    if (failedElapsed < failureCooldownMs) {
        dropAutoLookupQueueEntry(lookupKey);
        const waitSeconds = Math.max(1, Math.ceil((failureCooldownMs - failedElapsed) / 1000));
        status('warn', '⏳ ' + lookupSource + ' ទើបខកខាន — សូមស្កេនម្ដងទៀតក្រោយ ' + waitSeconds + ' វិ.');
        return;
    }

    if (autoLookupInFlight.has(lookupKey)) {
        dropAutoLookupQueueEntry(lookupKey);
        if (sink) { sink.busy(); return; }
        setLookupStatus(barcode, 'loading', '🔎 កំពុងស្វែងរកពី ' + lookupSource + '...');
        return;
    }
    if (autoLookupInFlight.size >= AUTO_LOOKUP_MAX_IN_FLIGHT) {
        if (sink) { sink.busy(); return; }
        if (scheduleAutoLookupQueueRetry(barcode)) {
            setLookupStatus(barcode, 'loading', '🔎 កំពុងរង់ចាំជួរ ' + lookupSource + '...');
        } else {
            setLookupStatus(barcode, 'warn', '⏳ Lookup រវល់យូរពេក — សូមស្កេនម្ដងទៀត');
        }
        return;
    }
    const lookupRunToken = {};
    autoLookupInFlight.set(lookupKey, lookupRunToken);
    dropAutoLookupQueueEntry(lookupKey);

    const myGeneration = lookupState.customerDataTableSessionGeneration;
    const settleStaleLookup = () => {
        if (sink) { sink.status('warn', '⚠️ ' + lookupSource + ' ត្រូវបានកំណត់ឡើងវិញ — សូមស្កេនម្ដងទៀត'); return; }
        if ((autoLookupInFlight.get(lookupKey) === lookupRunToken && viewState.lookupStatus?.kind === 'lookup-status-loading')
            || (!autoLookupInFlight.has(lookupKey) && viewState.lookupStatus === loadingStatus)) setLookupStatus(barcode, 'warn', '⚠️ ' + lookupSource + ' ត្រូវបានកំណត់ឡើងវិញ — សូមស្កេនម្ដងទៀត');
    };
    const startedAt = Date.now();
    status('loading', isZtoLookup ? '🔎 កំពុងស្វែងរកពី ZTO...' : '🔎 កំពុងស្វែងរកព័ត៌មានអតិថិជន...');
    const loadingStatus = viewState.lookupStatus;
    let identity = 'none';
    try {
        const lookupUrl = cfg.url.replace('{barcode}', encodeURIComponent(barcode));
        const targetUrl = await lookupKeyedUrl(cfg, sink && lookupApiIsPalm(cfg) ? lookupUrl + (lookupUrl.indexOf('?') === -1 ? '?' : '&') + 'origin=1' : lookupUrl);
        const headers: Record<string, string> = {};
        if (lookupApiSendsHeader(cfg) && cfg.headerValueEnc) {
            const decrypted = await decryptLookupSecret(cfg.headerValueEnc);
            if (decrypted) headers[cfg.headerName] = decrypted;
        }
        operation.assertCurrent();
        await addPalmSessionHeader(cfg, headers);
        operation.assertCurrent();
        identity = await addZtoIdentityHeader(cfg, headers);

        const unreadable = {};
        const out = await retryAsync(
            () => {
                operation.assertCurrent();
                return fetchWithTimeout(targetUrl, { headers }, isZtoLookup ? ZTO_AUTO_LOOKUP_TIMEOUT_MS : AUTO_LOOKUP_TIMEOUT_MS, 'Auto lookup timed out',
                (r) => r.json().catch(() => unreadable))
                .catch(markLookupTimeoutNoRetry)
                .then((out) => { operation.assertCurrent(); return retryTransientLookupResponse(out); })
                .then((o) => {
                    if (o.res.ok && o.body === unreadable) throw lookupResponseError(o.res.status, { code: 'LOOKUP_BAD_BODY' }, true);
                    return o;
                });
            },
            2, isZtoLookup ? 350 : 1500, captureConnectionOperation()
        );
        operation.assertCurrent();
        const data = out.body;
        if (!out.res.ok) throw lookupResponseError(out.res.status, data, false);
        if (myGeneration !== lookupState.customerDataTableSessionGeneration) { settleStaleLookup(); return; }
        if (data && data.error) throw new Error('Lookup rejected');

        const phoneVal = getNestedField(data, cfg.phoneField);
        const codVal = getNestedField(data, cfg.codField);
        const dodVal = getNestedField(data, cfg.dodField);
        const hasPhone = phoneVal !== null && phoneVal !== undefined && String(phoneVal) !== '';
        const hasCod = codVal !== null && codVal !== undefined && !isNaN(parseFloat(codVal));
        const hasDod = dodVal !== null && dodVal !== undefined && !isNaN(parseFloat(dodVal));
        const found = !!(data && (data.success === true || data.found === true)) || hasPhone || hasCod || hasDod;
        autoLookupFailureAt.delete(lookupKey);
        if (!found) {
            if (isZtoLookup && data && data.code === 'ZTO_OTHER_BRANCH') {
                const branchReason = safeLookupReason(data.reason);
                if (!branchReason || branchReason === 'branch:other') {
                    miss('⚠️ កញ្ចប់នេះជារបស់សាខាផ្សេង — ZTO មិនបង្ហាញព័ត៌មានអតិថិជនទេ');
                } else if (branchReason === 'branch:palm-other-branch') {
                    miss('🏢 Login ZTO លើទូរស័ព្ទនេះជាសាខាផ្សេងពីគណនី ZoeW — សូម Login ZTO របស់សាខានេះក្នុង «API ស្វែងរកអតិថិជន»');
                } else if (ztoBranchUnsetReason(data)) {
                    miss('⚙️ ' + ZTO_BRANCH_UNSET_TEXT + ' (' + branchReason + ')');
                } else {
                    miss('⚙️ ផ្ទៀងសាខាកញ្ចប់នេះមិនបាន (Config សាខា ZTO នៅ Netlify) — ជាប់ត្រង់ ' + branchReason);
                }
                return;
            }
            miss('⚠️ ' + lookupSource + ' មិនឃើញទិន្នន័យសម្រាប់ Barcode នេះ');
            return;
        }
        const elapsedSeconds = Math.max(0.1, elapsedSince(startedAt) / 1000).toFixed(1);
        status('success', '✅ រកឃើញពី ' + (isZtoLookup ? 'ZTO' : 'API') + ' (' + elapsedSeconds + ' វិ.)');
        setFastLookupRow(barcode, phoneVal, codVal, dodVal, cfg);
        rememberCustomerTableRow(barcode, phoneVal, codVal, dodVal);
        fill(phoneVal, codVal, dodVal, isZtoLookup && data && typeof data.from === 'string' ? data.from : '');
    } catch (caught) {
        const e = caught as (LookupFailure & { lookupReason: string }) | null;
        if (!operation.current()) { settleStaleLookup(); return; }
        if (myGeneration !== lookupState.customerDataTableSessionGeneration) { settleStaleLookup(); return; }
        autoLookupFailureAt.delete(lookupKey);
        const identityRetry = !!(e && e.lookupCode === 'ZTO_IDENTITY_REQUIRED' && ztoIdentityRefusalIsTransient(e.lookupReason, identity));
        const palmRenewing = !!(e && e.lookupCode === 'ZTO_AUTH_EXPIRED' && lookupApiIsPalm(cfg) && noteZtoPalmSessionRejected(cfg));
        const palmHeld = !!(e && e.lookupCode === 'ZTO_AUTH_EXPIRED' && lookupApiIsPalm(cfg) && !palmRenewing && palmRefreshHeld());
        autoLookupFailureAt.set(lookupKey, {
            at: Date.now(),
            ms: lookupFailureCooldownMs(lookupFailureIsDefinitive(e) && !identityRetry && !palmRenewing && !palmHeld ? 'definitive' : 'transient')
        });
        while (autoLookupFailureAt.size > AUTO_LOOKUP_FAILURE_MAX) {
            autoLookupFailureAt.delete(autoLookupFailureAt.keys().next().value as string);
        }
        if ((navigator.onLine as boolean) === false) {
            status('offline', '📴 បណ្ដាញបានដាច់ — សូមភ្ជាប់ ហើយស្កេនម្ដងទៀត');
        } else if (e && e.message === 'Auto lookup timed out') {
            status('error', '⏱️ ' + lookupSource + ' ឆ្លើយតបយឺតពេក — សូមស្កេនម្ដងទៀត');
        } else if (palmHeld) {
            status('error', '⚙️ ' + ZTO_BRANCH_UNSET_TEXT + ' — Login ZTO នៅរក្សាទុក ហើយដំណើរការវិញដោយខ្លួនឯង');
        } else if (palmRenewing) {
            status('error', '🔄 Session ZTO ផុតកំណត់ — កំពុង Login ZTO ឡើងវិញ ➜ សូមស្កេនម្ដងទៀតបន្តិចទៀត');
        } else if (e && e.lookupCode === 'ZTO_AUTH_EXPIRED') {
            status('error', lookupApiIsPalm(cfg)
                ? '🔒 ' + palmSessionLostText(cfg, e.lookupReason) + ' — សូម Login ZTO ម្តងទៀតក្នុងការកំណត់ API ស្វែងរក'
                : '🔒 ZTO បដិសេធ Cookie — សូមចូល Argus ហើយរត់ ZTO Cookie Sync លើ Windows ដើម្បីផ្ទៀងផ្ទាត់ និង Sync ម្ដងទៀត');
        } else if (e && e.lookupCode === 'ZTO_IDENTITY_REQUIRED' && !identityRetry) {
            status('error', '🔒 ZTO ត្រូវការគណនីដែលកំពុងចូល — សូមចាកចេញ ហើយចូលគណនីម្តងទៀត');
        } else if (e && (e.lookupCode === 'ZTO_IDENTITY_UNAVAILABLE' || identityRetry)) {
            status('error', '⚠️ ផ្ទៀងផ្ទាត់គណនីជាមួយ Server មិនបាន — សូមស្កេនម្ដងទៀត');
        } else if (e && e.lookupCode === 'ZTO_AUTH_NOT_CONFIGURED') {
            status('error', '🔒 Netlify មិនទាន់មាន Cookie ឬ Token សម្រាប់ ZTO');
        } else if (e && (e.lookupCode === 'ZTO_CONFIG_INVALID' || e.lookupCode === 'ZTO_PROXY_NOT_CONFIGURED' || e.lookupCode === 'ZTO_PALM_NOT_CONFIGURED')) {
            status('error', '⚙️ Config ZTO នៅ Netlify មិនត្រឹមត្រូវ'
                + (e.lookupReason ? ' — ជាប់ត្រង់ ' + e.lookupReason : ''));
        } else if (e && e.lookupCode === 'ZTO_RATE_LIMITED') {
            status('error', '🚦 ZTO កំណត់ល្បឿន — សូមរង់ចាំបន្តិច ហើយស្កេនម្ដងទៀត');
        } else if (e && e.lookupCode === 'ZTO_TIMEOUT') {
            status('error', '⏱️ ZTO ឆ្លើយតបយឺតពេក — សូមស្កេនម្ដងទៀត');
        } else if (e && e.lookupCode === 'LOOKUP_BAD_BODY') {
            status('error', '⚠️ ' + lookupSource + ' ឆ្លើយមកខូច (មិនពេញលេញ) — សូមស្កេនម្ដងទៀត');
        } else if (e && e.lookupCode === 'ZTO_BARCODE_INVALID') {
            miss(ZTO_BARCODE_SHAPE_TEXT);
            return;
        } else if (e && e.lookupCode === 'ZTO_UPSTREAM_REJECTED' && lookupApiIsPalm(cfg)) {
            status('error', '⚠️ ZTO បដិសេធសំណើ' + (e.lookupReason ? ' — ជាប់ត្រង់ ' + e.lookupReason : '')
                + ' — សូមស្កេនម្ដងទៀត ឬ Login ZTO ម្តងទៀត');
        } else if (e && e.lookupCode === 'ZTO_UPSTREAM_UNAVAILABLE') {
            status('error', '📡 ZTO ឆ្លើយមិនចេញ — សូមស្កេនម្ដងទៀត');
        } else if (e && /^HTTP (401|403)$/.test(e.message || '')) {
            status('error', '🔒 ' + lookupSource + ' Secret មិនត្រឹមត្រូវ ឬផុតកំណត់');
        } else {
            status('error', '⚠️ មិនអាចភ្ជាប់ ' + lookupSource + ' បាន — សូមស្កេនម្ដងទៀត');
        }
        console.error("Lookup API error:", e);
        if (window.ZoeErrors) ZoeErrors.capture(e, { zone: 'lookup', context: "Lookup API error:" });
    } finally {
        if (autoLookupInFlight.get(lookupKey) === lookupRunToken) {
            autoLookupInFlight.delete(lookupKey);
        }
        pumpAutoLookupQueue();
    }
}
