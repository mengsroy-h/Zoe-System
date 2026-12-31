import { captureConnectionOperation } from '../services/connection-flow';
import { viewState } from '../core/view-state';
import { lookupState, scanState, uiState } from '../core/state';
import { elapsedSince } from '../core/elapsed';
import { lookupApiIsPalm, lookupApiIsZto, getLookupApiConfig } from '../services/lookup-mode';
import { scheduleCustomerTableSoonRefresh } from './customer-table-prefetch';
import { ztoBarcodeShapeIsValid } from '../services/scan-formats';
import { requestPinBeforeConfig } from './pin';
import { confirmPhone } from './scan-action';
import { captureLookupOperation } from '../services/lookup-operation';
import { decryptLookupSecret } from '../services/crypto';
import { fetchWithTimeout, lookupFailureIsDefinitive, lookupResponseError, markLookupTimeoutNoRetry, retryAsync, retryTransientLookupResponse } from '../services/network';
import { lookupFailureCooldownMs } from '../core/app-calls';
import { showToast } from '../ui/toast';
import type { LookupConfig } from '../services/lookup-types';
import { AUTO_LOOKUP_TIMEOUT_MS, ZTO_AUTO_LOOKUP_TIMEOUT_MS, addPalmSessionHeader, addZtoIdentityHeader, lookupApiSendsHeader, lookupKeyedUrl, lookupSecretLocked, ztoIdentityRefusalIsTransient } from '../services/lookup-request';
import { autoLookupFailureAt, autoLookupInFlight, autoLookupQueueRetries, dropAutoLookupQueueEntry, fillEmptyLookupFields, getFastLookupRow, lookupAnswersHeldWhileSaving, lookupMoneyText, setFastLookupRow, setLookupStatus } from './auto-lookup-state';
import { findCustomerDataTableRow, getNestedField, rememberCustomerTableRow } from './customer-table-rows';
import { isPinFlowPending } from './pin-flow';
import { lookupFailureText, ztoOtherBranchText } from './lookup-answer-text';
import { noteZtoPalmSessionRejected, palmRefreshHeld } from './zto-palm-session';
import type { LookupScalar } from './customer-table-rows';
import type { LookupError, LookupFailureStanding } from './lookup-answer-text';

export { AUTO_LOOKUP_TIMEOUT_MS, LOOKUP_TEST_TIMEOUT_MS, ZTO_AUTO_LOOKUP_TIMEOUT_MS, ZTO_TEST_TIMEOUT_MS } from '../services/lookup-request';
export { LOOKUP_FAST_CACHE_MAX, LOOKUP_FAST_CACHE_TTL_MS, LOOKUP_FOCUS_GRACE_MS, LOOKUP_FOCUS_MAX_WAIT_MS, LOOKUP_MANUAL_FALLBACK_MS, armLookupFocus, autoLookupFailureAt, autoLookupInFlight, autoLookupQueueRetries, cancelPendingLookupUnlock, clearAutoLookupQueueRetries, clearLookupStatus, dropAutoLookupQueueEntry, fillEmptyLookupFields, getFastLookupRow, lookupAnswersHeldWhileSaving, lookupFastCache, lookupIsWorkingOn, setFastLookupRow, setLookupStatus, takeHeldLookupAnswer } from './auto-lookup-state';

type FillConfig = LookupConfig & { autoSubmit?: boolean };

export const AUTO_LOOKUP_FAIL_COOLDOWN_MS = 30 * 1000;

export const AUTO_LOOKUP_TRANSIENT_COOLDOWN_MS = 6 * 1000;

export const AUTO_LOOKUP_FAILURE_MAX = 100;

export const AUTO_LOOKUP_MAX_IN_FLIGHT = 2;

export const AUTO_LOOKUP_QUEUE_RETRY_MS = 400;

export const AUTO_LOOKUP_QUEUE_MAX_WAIT_MS = 20000;

export const ZTO_BARCODE_SHAPE_TEXT = '⚠️ Barcode នេះមិនមែនទម្រង់ ZTO — សូមបញ្ចូលព័ត៌មានដោយដៃ';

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

export interface LookupSink {
    status(kind: string, text: string): void;
    miss(text: string): void;
    fill(phone: LookupScalar, cod: LookupScalar, dod: LookupScalar, from: string): void;
    busy(): void;
    locked(): void;
}

interface LookupRun {
    readonly barcode: string;
    readonly key: string;
    readonly cfg: LookupConfig;
    readonly zto: boolean;
    readonly source: string;
    readonly sink: LookupSink | undefined;
    readonly operation: ReturnType<typeof captureLookupOperation>;
}

interface LookupRequest extends LookupRun {
    readonly token: object;
    readonly generation: number;
    readonly startedAt: number;
    loading: typeof viewState.lookupStatus;
    identity: string;
}

function tellLookup(run: LookupRun, kind: string, text: string) {
    if (run.sink) run.sink.status(kind, text);
    else setLookupStatus(run.barcode, kind, text);
}

function tellLookupMiss(run: LookupRun, text: string) {
    if (run.sink) run.sink.miss(text);
    else setLookupStatus(run.barcode, 'warn', text);
}

function fillLookup(run: LookupRun, phone: LookupScalar, cod: LookupScalar, dod: LookupScalar, from: string) {
    if (run.sink) run.sink.fill(phone, cod, dod, from);
    else applyLookupFillToModal(run.barcode, phone, cod, dod, run.cfg);
}

function answerFromDevice(run: LookupRun) {
    const fast = getFastLookupRow(run.barcode, run.cfg);
    const row = fast || findCustomerDataTableRow(run.barcode);
    if (!row) return false;
    dropAutoLookupQueueEntry(run.key);
    tellLookup(run, 'cache', fast ? '⚡ រកឃើញភ្លាមពី cache ក្នុងឧបករណ៍' : '⚡ រកឃើញភ្លាមពីតារាងអតិថិជន');
    fillLookup(run, row.phone, row.cod, row.dod, '');
    return true;
}

function waitForLookupPin(run: LookupRun) {
    dropAutoLookupQueueEntry(run.key);
    tellLookup(run, 'warn', '🔒 សូមវាយ PIN ដើម្បីដោះសោ ' + run.source + ' Lookup');
    if (run.sink) { run.sink.locked(); return undefined; }
    if (lookupState.pendingLookupUnlockResolve) lookupState.pendingLookupUnlockResolve();
    lookupState.pendingLookupUnlockBarcode = String(run.barcode || '');
    return new Promise((resolve) => {
        lookupState.pendingLookupUnlockResolve = resolve;
        if (!lookupState.lookupLockedNoticeShown) {
            lookupState.lookupLockedNoticeShown = true;
            showToast("🔒 សូមវាយ PIN ម្តង ដើម្បីដោះសោការស្វែងរកអតិថិជន");
        }
        if (!isPinFlowPending()) requestPinBeforeConfig(retryPendingLookupAfterUnlock, 'lookupUnlock');
    });
}

function lookupIsCoolingDown(run: LookupRun) {
    const record = autoLookupFailureAt.get(run.key);
    const failed = typeof record === 'object' ? record : { at: record || 0, ms: 0 };
    const cooldownMs = failed.ms || AUTO_LOOKUP_FAIL_COOLDOWN_MS;
    const elapsed = elapsedSince(failed.at || 0);
    if (elapsed >= cooldownMs) return false;
    dropAutoLookupQueueEntry(run.key);
    const waitSeconds = Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
    tellLookup(run, 'warn', '⏳ ' + run.source + ' ទើបខកខាន — សូមស្កេនម្ដងទៀតក្រោយ ' + waitSeconds + ' វិ.');
    return true;
}

function lookupLaneIsBusy(run: LookupRun) {
    const same = autoLookupInFlight.has(run.key);
    if (!same && autoLookupInFlight.size < AUTO_LOOKUP_MAX_IN_FLIGHT) return false;
    if (same) dropAutoLookupQueueEntry(run.key);
    if (run.sink) run.sink.busy();
    else if (same) setLookupStatus(run.barcode, 'loading', '🔎 កំពុងស្វែងរកពី ' + run.source + '...');
    else if (scheduleAutoLookupQueueRetry(run.barcode)) setLookupStatus(run.barcode, 'loading', '🔎 កំពុងរង់ចាំជួរ ' + run.source + '...');
    else setLookupStatus(run.barcode, 'warn', '⏳ Lookup រវល់យូរពេក — សូមស្កេនម្ដងទៀត');
    return true;
}

function startLookup(run: LookupRun): LookupRequest {
    const token = {};
    autoLookupInFlight.set(run.key, token);
    dropAutoLookupQueueEntry(run.key);
    const request = { ...run, token, generation: lookupState.customerDataTableSessionGeneration, startedAt: Date.now(), loading: viewState.lookupStatus, identity: 'none' };
    tellLookup(run, 'loading', run.zto ? '🔎 កំពុងស្វែងរកពី ZTO...' : '🔎 កំពុងស្វែងរកព័ត៌មានអតិថិជន...');
    request.loading = viewState.lookupStatus;
    return request;
}

function settleStaleLookup(run: LookupRequest) {
    const text = '⚠️ ' + run.source + ' ត្រូវបានកំណត់ឡើងវិញ — សូមស្កេនម្ដងទៀត';
    if (run.sink) { run.sink.status('warn', text); return; }
    if ((autoLookupInFlight.get(run.key) === run.token && viewState.lookupStatus?.kind === 'lookup-status-loading')
        || (!autoLookupInFlight.has(run.key) && viewState.lookupStatus === run.loading)) setLookupStatus(run.barcode, 'warn', text);
}

async function lookupHeaders(run: LookupRequest) {
    const { cfg, operation } = run;
    const headers: Record<string, string> = {};
    if (lookupApiSendsHeader(cfg) && cfg.headerValueEnc) {
        const decrypted = await decryptLookupSecret(cfg.headerValueEnc);
        if (decrypted) headers[cfg.headerName] = decrypted;
    }
    operation.assertCurrent();
    await addPalmSessionHeader(cfg, headers);
    operation.assertCurrent();
    run.identity = await addZtoIdentityHeader(cfg, headers);
    return headers;
}

async function askLookupApi(run: LookupRequest) {
    const { cfg, operation } = run;
    const plainUrl = cfg.url.replace('{barcode}', encodeURIComponent(run.barcode));
    const targetUrl = await lookupKeyedUrl(cfg, run.sink && lookupApiIsPalm(cfg) ? plainUrl + (plainUrl.indexOf('?') === -1 ? '?' : '&') + 'origin=1' : plainUrl);
    const headers = await lookupHeaders(run);
    const unreadable = {};
    return retryAsync(
        () => {
            operation.assertCurrent();
            return fetchWithTimeout(targetUrl, { headers }, run.zto ? ZTO_AUTO_LOOKUP_TIMEOUT_MS : AUTO_LOOKUP_TIMEOUT_MS, 'Auto lookup timed out',
            (r) => r.json().catch(() => unreadable))
            .catch(markLookupTimeoutNoRetry)
            .then((out) => { operation.assertCurrent(); return retryTransientLookupResponse(out); })
            .then((o) => {
                if (o.res.ok && o.body === unreadable) throw lookupResponseError(o.res.status, { code: 'LOOKUP_BAD_BODY' }, true);
                return o;
            });
        },
        2, run.zto ? 350 : 1500, captureConnectionOperation()
    );
}

function settleLookupAnswer(run: LookupRequest, data: Awaited<ReturnType<typeof askLookupApi>>['body']) {
    const { barcode, cfg } = run;
    const phone = getNestedField(data, cfg.phoneField);
    const cod = getNestedField(data, cfg.codField);
    const dod = getNestedField(data, cfg.dodField);
    const hasPhone = phone !== null && phone !== undefined && String(phone) !== '';
    const found = !!(data && (data.success === true || data.found === true)) || hasPhone || !isNaN(parseFloat(cod)) || !isNaN(parseFloat(dod));
    autoLookupFailureAt.delete(run.key);
    if (!found) {
        tellLookupMiss(run, run.zto && data && data.code === 'ZTO_OTHER_BRANCH' ? ztoOtherBranchText(data) : '⚠️ ' + run.source + ' មិនឃើញទិន្នន័យសម្រាប់ Barcode នេះ');
        return;
    }
    const elapsedSeconds = Math.max(0.1, elapsedSince(run.startedAt) / 1000).toFixed(1);
    tellLookup(run, 'success', '✅ រកឃើញពី ' + run.source + ' (' + elapsedSeconds + ' វិ.)');
    setFastLookupRow(barcode, phone, cod, dod, cfg);
    rememberCustomerTableRow(barcode, phone, cod, dod);
    fillLookup(run, phone, cod, dod, run.zto && data && typeof data.from === 'string' ? data.from : '');
}

function lookupFailureStanding(run: LookupRequest, e: LookupError): LookupFailureStanding {
    const { cfg } = run;
    const palmExpired = !!(e && e.lookupCode === 'ZTO_AUTH_EXPIRED' && lookupApiIsPalm(cfg));
    const palmRenewing = palmExpired && noteZtoPalmSessionRejected(cfg);
    return {
        identityRetry: !!(e && e.lookupCode === 'ZTO_IDENTITY_REQUIRED' && ztoIdentityRefusalIsTransient(e.lookupReason, run.identity)),
        palmRenewing,
        palmHeld: palmExpired && !palmRenewing && palmRefreshHeld()
    };
}

function noteLookupFailure(run: LookupRequest, e: LookupError, standing: LookupFailureStanding) {
    const definitive = lookupFailureIsDefinitive(e) && !standing.identityRetry && !standing.palmRenewing && !standing.palmHeld;
    autoLookupFailureAt.set(run.key, { at: Date.now(), ms: lookupFailureCooldownMs(definitive ? 'definitive' : 'transient') });
    while (autoLookupFailureAt.size > AUTO_LOOKUP_FAILURE_MAX) {
        autoLookupFailureAt.delete(autoLookupFailureAt.keys().next().value as string);
    }
}

function failLookup(run: LookupRequest, e: LookupError) {
    if (!run.operation.current() || run.generation !== lookupState.customerDataTableSessionGeneration) { settleStaleLookup(run); return; }
    autoLookupFailureAt.delete(run.key);
    const standing = lookupFailureStanding(run, e);
    noteLookupFailure(run, e, standing);
    if (navigator.onLine === false) tellLookup(run, 'offline', '📴 បណ្ដាញបានដាច់ — សូមភ្ជាប់ ហើយស្កេនម្ដងទៀត');
    else if (e && e.lookupCode === 'ZTO_BARCODE_INVALID') { tellLookupMiss(run, ZTO_BARCODE_SHAPE_TEXT); return; }
    else tellLookup(run, 'error', lookupFailureText(run.cfg, run.source, e, standing));
    console.error("Lookup API error:", e);
    if (window.ZoeErrors) ZoeErrors.capture(e, { zone: 'lookup', context: "Lookup API error:" });
}

export async function attemptAutoLookup(barcode: string, sink?: LookupSink) {
    const key = String(barcode || '').trim().toUpperCase();
    getLookupApiConfig();
    const operation = captureLookupOperation();
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.enabled || !cfg.url) { dropAutoLookupQueueEntry(key); return; }
    const zto = lookupApiIsZto(cfg);
    const run: LookupRun = { barcode, key, cfg, zto, source: zto ? 'ZTO' : 'API', sink, operation };
    if (answerFromDevice(run)) return;
    if (zto && !ztoBarcodeShapeIsValid(barcode)) {
        dropAutoLookupQueueEntry(key);
        tellLookupMiss(run, ZTO_BARCODE_SHAPE_TEXT);
        return;
    }
    scheduleCustomerTableSoonRefresh();
    if (lookupSecretLocked(cfg)) return waitForLookupPin(run);
    if (navigator.onLine === false) {
        dropAutoLookupQueueEntry(key);
        tellLookup(run, 'offline', '📴 ក្រៅបណ្ដាញ — សូមភ្ជាប់បណ្ដាញ ហើយស្កេនម្ដងទៀត');
        return;
    }
    if (lookupIsCoolingDown(run) || lookupLaneIsBusy(run)) return;
    const request = startLookup(run);
    try {
        const out = await askLookupApi(request);
        operation.assertCurrent();
        const data = out.body;
        if (!out.res.ok) throw lookupResponseError(out.res.status, data, false);
        if (request.generation !== lookupState.customerDataTableSessionGeneration) { settleStaleLookup(request); return; }
        if (data && data.error) throw new Error('Lookup rejected');
        settleLookupAnswer(request, data);
    } catch (caught) {
        failLookup(request, caught as LookupError);
    } finally {
        if (autoLookupInFlight.get(key) === request.token) {
            autoLookupInFlight.delete(key);
        }
        pumpAutoLookupQueue();
    }
}
