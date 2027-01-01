import { loadDeviceInfo } from './device-info';
import { modalIsOpen } from '../core/modals';
import { healthPendingRow, healthRow, healthWaitingRow } from './health-rows';
import { createLifecycleScope } from '../platform/lifecycle-scope';
import { documentIsHidden } from '../platform/document-io';
import { viewState } from '../core/view-state';
import { firebaseState, securityState, uiState } from '../core/state';
import { appLocalStore, safeStoreGet } from '../core/storage';
import { decryptLookupSecret } from '../services/crypto';
import { fetchWithTimeout } from '../services/network';
import { openModalHelper } from '../ui/modal';
import { captureConnectionOperation } from '../services/connection-flow';
import { buildHealthAdvice } from './health-advice';
import { lookupApiIsPalm, lookupApiIsZto, safeLookupReason, getLookupApiConfig } from '../services/lookup-mode';
import type { LookupConfig } from '../services/lookup-types';
import { failureOf } from '../core/check';
import { ZTO_TEST_TIMEOUT_MS, addPalmSessionHeader, addZtoIdentityHeader, lookupApiIsAppsScript } from '../services/lookup-request';
import { closeSideDrawer } from '../ui/drawer-state';
import { healthClockRow, healthCustomerTableRow, healthDatabaseLiveRow, healthDatabaseRow, healthDatabaseWriteRow, healthLicenseRow, healthNetworkLiveRow, healthNetworkRow, healthServiceWorkerLiveRow, healthServiceWorkerRow, healthSheetScriptRow, healthStorageRow } from './health-live-rows';
import { durationText, ztoAccessText, ztoBlobAgeText, ztoCookieLifeText, ztoRenewalText, ztoSignedMismatchText, ztoUpstreamTimingText } from './health-zto-text';
import { ZTO_BRANCH_UNSET_TEXT, palmRefreshHeld, ztoBranchUnsetReason } from './zto-palm-session';

export { durationText, ztoBlobAgeText, ztoCookieLifeText, ztoRenewalText, ztoSignedMismatchText, ztoUpstreamTimingText } from './health-zto-text';
export { HEALTH_WRITE_SLOW_MS, LICENSE_DEFINITIVE_REASONS, LICENSE_NEAR_EXPIRY_DAYS, SHEET_SCRIPT_VERSION_EXPECTED, databaseHealthLabel, healthAgeText, healthBackendKind, healthClockRow, healthCustomerTableRow, healthDatabaseLiveRow, healthDatabaseRow, healthDatabaseWriteRow, healthKeyValidityText, healthLicenseRow, healthNetworkLiveRow, healthNetworkRow, healthServiceWorkerLiveRow, healthServiceWorkerRow, healthSheetScriptRow, healthStorageRow, healthStorageWritable, healthTenantLiveRow, healthTenantRow } from './health-live-rows';

let healthDatabaseMeasured: ReturnType<typeof healthRow> | null = null;

export function healthDatabaseShownRow() {
    const writes = healthDatabaseWriteRow();
    if (writes) return writes;
    const current = healthDatabaseRow();
    return current.state === 'ok' ? healthDatabaseMeasured || healthWaitingRow(current.label) : current;
}

export function forgetHealthDatabaseMeasure() {
    healthDatabaseMeasured = null;
}

export function ztoDiagnosticsUrl(cfg: LookupConfig) {
    const raw = String(cfg.url).trim();
    const marker = '/.netlify/functions/zto-order-detail';
    const markerAt = raw.toLowerCase().indexOf(marker);
    return (markerAt === -1 ? marker : raw.slice(0, markerAt) + marker) + (lookupApiIsPalm(cfg) ? '?palm=1&diag=1' : '?diag=1');
}

const HEALTH_LOOKUP_PREP_TIMEOUT_MS = 4000;
const HEALTH_LOOKUP_PREP_TIMEOUT_TEXT = 'ការរៀបចំសោ Lookup លើសពេលកំណត់ — សូមពិនិត្យម្តងទៀត';

function lookupUnreachableText(error: unknown) {
    const reason = safeLookupReason(error && failureOf(error).message);
    return 'ភ្ជាប់ទៅ Server មិនបាន' + (reason ? ' — ' + reason : '');
}

export async function healthLookupRow(verifyPalm = true, signal?: AbortSignal, current = () => !signal?.aborted) {
    const cfg = getLookupApiConfig(false);
    if (!cfg || !cfg.enabled || !cfg.url) {
        return healthRow('info', 'Lookup អតិថិជន', 'មិនទាន់បើក');
    }
    let host: string;
    try { host = new URL(String(cfg.url).trim()).hostname; } catch (e) { host = ''; }
    if (lookupApiIsAppsScript(cfg)) {
        return healthRow('info', 'Lookup អតិថិជន (Google Sheet)',
            'បើករួច · ' + (host || 'script.google.com') + ' · មិនផ្ញើ Header ផ្ទាល់ខ្លួន · នេះជាការកំណត់ មិនមែនលទ្ធផលវាស់សេវាផ្ទាល់');
    }
    if (!lookupApiIsZto(cfg)) {
        return healthRow('info', 'Lookup អតិថិជន', 'បើករួច · ' + (host || 'មិនស្គាល់ host'));
    }
    if (cfg.headerValueEnc && !securityState.lookupSecretKey) {
        return healthRow('info', 'Lookup អតិថិជន (ZTO)',
            'បើករួច តែពិនិត្យមិនបាន — សូមវាយ PIN ម្តងជាមុន រួចពិនិត្យម្តងទៀត');
    }
    if (navigator.onLine === false) {
        return healthRow('warn', 'Lookup អតិថិជន (ZTO)', 'បើករួច — ពិនិត្យមិនបានខណៈក្រៅបណ្ដាញ');
    }
    const palm = lookupApiIsPalm(cfg);
    const unverified = () => healthRow('info', 'Lookup អតិថិជន (ZTO)',
        'មិនទាន់ផ្ទៀងផ្ទាត់ជាមួយ ZTO — ចុច «ពិនិត្យម្តងទៀត» ដើម្បីផ្ទៀងផ្ទាត់');
    if (!current() || (palm && !verifyPalm)) return unverified();
    const headers: Record<string, string> = {};
    if (cfg.headerName) {
        let value: string;
        try {
            value = cfg.headerValueEnc ? (await settleHealthProbes(
                decryptLookupSecret(cfg.headerValueEnc), signal, HEALTH_LOOKUP_PREP_TIMEOUT_MS)) ?? '' : '';
        } catch (e) {
            return current() ? healthRow('warn', 'Lookup អតិថិជន (ZTO)', HEALTH_LOOKUP_PREP_TIMEOUT_TEXT) : unverified();
        }
        if (!current()) return unverified();
        if (!value) {
            return healthRow('warn', 'Lookup អតិថិជន (ZTO)', 'បើករួច តែស្រាយសោមិនបាន — សូមកំណត់ Header ម្តងទៀត');
        }
        headers[cfg.headerName] = value;
    }
    if (palm) return healthPalmLookupRow(cfg, headers, signal, current, unverified);
    try {
        const out = await fetchWithTimeout(ztoDiagnosticsUrl(cfg),
            { method: 'GET', headers, cache: 'no-store', credentials: 'same-origin', signal: signal ?? null },
            ZTO_TEST_TIMEOUT_MS, 'ZTO diagnostics timed out',
            (r) => (r.ok ? r.json() : null));
        const res = out && out.res;
        if (!res || !res.ok) {
            const status = Number(res && res.status);
            return healthRow('bad', 'Lookup អតិថិជន (ZTO)',
                'Server ឆ្លើយ HTTP ' + (Number.isFinite(status) ? status : 'មិនស្គាល់'));
        }
        const body = out.body;
        const source = safeLookupReason(body && body.cookie && body.cookie.source) || 'none';
        const fingerprint = safeLookupReason(body && body.cookie && body.cookie.fingerprint);
        if (source === 'none' || !fingerprint) {
            return healthRow('bad', 'Lookup អតិថិជន (ZTO)',
                'គ្មាន Cookie ➜ ការស្វែងរកនឹងធ្លាក់។ សូមរត់ឧបករណ៍ sync-zto-cookie លើ Windows');
        }
        const ageMs = body && body.cookie && body.cookie.ageMs;
        const reason = safeLookupReason(body && body.cookie && body.cookie.storeReason);
        const rejectedAgeMs = body && body.cookie && body.cookie.authRejectedAgeMs;
        const acceptedAgeMs = body && body.cookie && body.cookie.authAcceptedAgeMs;
        const mismatchText = ztoSignedMismatchText(body);
        const cookieText = 'Cookie ពី ' + source + ' · លេខសម្គាល់ ' + fingerprint
            + ztoBlobAgeText(body && body.cookie)
            + (typeof ageMs === 'number' ? ' · Server អានចុងក្រោយ ' + (durationText(ageMs) || '0 នាទី') + 'មុន' : '')
            + (reason ? ' · ' + reason : '')
            + ztoRenewalText(body)
            + ztoCookieLifeText(body)
            + ztoAccessText(body)
            + ztoUpstreamTimingText(body, false)
            + mismatchText;
        if (typeof rejectedAgeMs === 'number' && Number.isFinite(rejectedAgeMs) && rejectedAgeMs >= 0) {
            return healthRow('bad', 'Lookup អតិថិជន (ZTO)',
                'ZTO បដិសេធ Cookie នេះ — សូមចូល Argus ហើយរត់ឧបករណ៍ sync-zto-cookie លើ Windows '
                + 'ដើម្បីផ្ទៀងផ្ទាត់ និង Sync ម្ដងទៀត · ' + cookieText);
        }
        if (typeof acceptedAgeMs !== 'number' || !Number.isFinite(acceptedAgeMs) || acceptedAgeMs < 0) {
            return healthRow('warn', 'Lookup អតិថិជន (ZTO)',
                'មាន Cookie តែ ZTO មិនទាន់ដែលប្រើវា ➜ ពិនិត្យមិនបានថាវានៅសុពលភាព។ '
                + 'សូមស្កេនកញ្ចប់ ១ រួចពិនិត្យម្ដងទៀត · ' + cookieText);
        }
        return healthRow(mismatchText ? 'warn' : 'info', 'Lookup អតិថិជន (ZTO)', 'ZTO ធ្លាប់ទទួលយក ' + durationText(acceptedAgeMs) + 'មុន — សុពលភាពឥឡូវមិនទាន់ផ្ទៀងផ្ទាត់ · ' + cookieText);
    } catch (e) {
        return healthRow('bad', 'Lookup អតិថិជន (ZTO)', lookupUnreachableText(e));
    }
}

async function healthPalmLookupRow(cfg: LookupConfig, headers: Record<string, string>, signal: AbortSignal | undefined, current: () => boolean, unverified: () => ReturnType<typeof healthRow>) {
    const title = 'Lookup អតិថិជន (ZTO)';
    try {
        const identityHeaders = {};
        const prepared = await settleHealthProbes(Promise.all([addPalmSessionHeader(cfg, headers), addZtoIdentityHeader(cfg, identityHeaders)]),
            signal, HEALTH_LOOKUP_PREP_TIMEOUT_MS);
        if (!prepared || !current()) return unverified();
        Object.assign(headers, identityHeaders);
    } catch (e) {
        if (!current()) return unverified();
        return healthRow('warn', title, failureOf(e).message === 'Health round timed out' ? HEALTH_LOOKUP_PREP_TIMEOUT_TEXT
            : 'មិនទាន់មាន session ZTO — សូម Login ZTO ក្នុង «API ស្វែងរកអតិថិជន»');
    }
    if (!current()) return unverified();
    try {
        const out = await fetchWithTimeout(ztoDiagnosticsUrl(cfg) + '&verify=1',
            { method: 'GET', headers, cache: 'no-store', credentials: 'same-origin', signal: signal ?? null },
            ZTO_TEST_TIMEOUT_MS, 'ZTO diagnostics timed out',
            (r) => r.json().catch(() => null));
        const res = out && out.res;
        const body = out && out.body;
        const code = body && typeof body.code === 'string' ? body.code : '';
        const reason = safeLookupReason(body && body.reason);
        if (res && res.ok && body && body.provider === 'zto-palm') {
            const session = body.session && typeof body.session === 'object' ? body.session : null;
            if (session && session.source === 'none') {
                return healthRow('warn', title, session.rejected
                    ? 'ZTO បដិសេធ Login ZTO របស់ហាង — សូម Login ZTO ម្តងទៀតក្នុង «API ស្វែងរកអតិថិជន»'
                    : 'មិនទាន់មាន session ZTO — សូម Login ZTO ក្នុង «API ស្វែងរកអតិថិជន»');
            }
            if (body.success === true && body.configured === true && body.verified === true
                && session && (session.source === 'shared' || session.source === 'device') && session.rejected !== true) {
                return healthRow('ok', title, 'ZTO ទទួលយក session ZTO' + (session.source === 'shared' ? ' របស់ហាងលើ Server' : '') + ztoUpstreamTimingText(body, true));
            }
            if (Object.prototype.hasOwnProperty.call(body, 'verified') || body.success !== true || body.configured !== true) {
                return healthRow('warn', title, 'ចម្លើយពិនិត្យ Session ZTO មិនច្បាស់ — សូមពិនិត្យម្តងទៀត។');
            }
            return healthRow('info', title, (session && session.source === 'shared' ? 'មាន session ZTO របស់ហាងលើ Server' : 'មាន session ZTO')
                + ' — សូមស្កេនកញ្ចប់ ដើម្បីផ្ទៀងផ្ទាត់ជាមួយ ZTO' + ztoUpstreamTimingText(body, true));
        }
        if (code === 'ZTO_AUTH_EXPIRED' && palmRefreshHeld(cfg)) {
            return healthRow('warn', title, ZTO_BRANCH_UNSET_TEXT + ' — Login ZTO នៅរក្សាទុក ហើយដំណើរការវិញដោយខ្លួនឯង។');
        }
        if (code === 'ZTO_AUTH_EXPIRED') {
            return healthRow('warn', title, 'Session ZTO ផុតកំណត់ — សូម Login ZTO ម្តងទៀតក្នុង «API ស្វែងរកអតិថិជន»');
        }
        if (code === 'ZTO_OTHER_BRANCH') {
            return healthRow('warn', title, ztoBranchUnsetReason(body) ? ZTO_BRANCH_UNSET_TEXT + ' (' + reason + ')។'
                : 'Session ZTO ជាសាខាផ្សេង — សូម Login ZTO ដោយគណនីរបស់សាខានេះ។');
        }
        if (code === 'ZTO_RATE_LIMITED') return healthRow('warn', title, 'ZTO កំណត់ល្បឿន — សូមរង់ចាំបន្តិច ហើយពិនិត្យម្តងទៀត។');
        if (code === 'ZTO_PALM_NOT_CONFIGURED' || code === 'ZTO_CONFIG_INVALID' || code === 'ZTO_PROXY_NOT_CONFIGURED') {
            return healthRow('bad', title, 'Server មិនទាន់កំណត់ ZTO នៅ Netlify' + (reason ? ' — ជាប់ត្រង់ ' + reason : ''));
        }
        const status = Number(res && res.status);
        return healthRow('bad', title, 'Server ឆ្លើយ HTTP ' + (Number.isFinite(status) ? status : 'មិនស្គាល់'));
    } catch (e) {
        return healthRow('bad', title, lookupUnreachableText(e));
    }
}

export function openHealthCheck() {
    const alreadyOpen = modalIsOpen('healthCheckModal');
    closeSideDrawer();
    openModalHelper('healthCheckModal');
    loadDeviceInfo();
    runHealthCheck(!alreadyOpen, false);
}

let healthActiveRun = 0;
let healthCompletedRun = 0;
let lastPalmHealthEvidence: { verifiedAt: number; current: () => boolean } | null = null;

export function invalidateHealthCheck(clearPalm = false) {
    if (clearPalm || (lastPalmHealthEvidence && !lastPalmHealthEvidence.current())) lastPalmHealthEvidence = null;
    ++uiState.healthRunSeq;
    healthDatabaseMeasured = null;
    healthCheckTask?.controller.abort();
}

export function resetHealthCheck() {
    invalidateHealthCheck(true);
    healthActiveRun = 0;
    healthCompletedRun = 0;
    healthCheckTask = null;
    viewState.healthRecheckBusy = false;
    viewState.healthRecheckCanInterrupt = false;
    uiState.healthRows = null;
    uiState.healthAdvice = null;
}

export function healthCheckResultIsCurrent() {
    return healthCompletedRun > 0 && healthCompletedRun === uiState.healthRunSeq && uiState.healthRows !== null
        && (healthDatabaseMeasured !== null || healthDatabaseRow().state !== 'ok');
}

interface HealthCheckTask {
    run: number;
    owner: ReturnType<typeof captureConnectionOperation>;
    worker: ServiceWorker | null | undefined;
    lookupConfig: string | null;
    lookupSecret: typeof securityState.lookupSecretKey;
    tenant: string | undefined;
    branch: string | undefined;
    verifyPalm: boolean;
    quiet: boolean;
    controller: AbortController;
    promise: Promise<void>;
}

let healthCheckTask: HealthCheckTask | null = null;

function healthTaskIsCurrent(task: HealthCheckTask) {
    return !task.controller.signal.aborted && task.run === uiState.healthRunSeq && task.owner.current()
        && task.tenant === firebaseState.auth?._account?.tenant_id && task.branch === firebaseState.auth?._account?.branch_code
        && task.lookupConfig === safeStoreGet(appLocalStore, 'zoew_lookup_api_config')
        && task.lookupSecret === securityState.lookupSecretKey && modalIsOpen('healthCheckModal') && !documentIsHidden();
}

function showHealthPending() {
    uiState.healthRows = [healthPendingRow()];
    uiState.healthAdvice = null;
}

export function runHealthCheck(force = false, verifyPalm = true, quiet = false): Promise<void> {
    const worker = navigator.serviceWorker?.controller;
    const lookupConfig = safeStoreGet(appLocalStore, 'zoew_lookup_api_config');
    const previous = healthCheckTask;
    const lookup = getLookupApiConfig(false);
    const palm = !!lookup?.enabled && lookupApiIsPalm(lookup);
    const needsPalm = verifyPalm && palm;
    if (force !== true && previous && healthTaskIsCurrent(previous) && previous.worker === worker
        && (!needsPalm || previous.verifyPalm)) {
        if (previous.quiet && !quiet) {
            viewState.healthRecheckCanInterrupt = palm && !previous.verifyPalm;
            showHealthPending();
        }
        return previous.promise;
    }
    previous?.controller.abort();
    const task: HealthCheckTask = {
        run: ++uiState.healthRunSeq, owner: captureConnectionOperation(), worker, lookupConfig,
        lookupSecret: securityState.lookupSecretKey, tenant: firebaseState.auth?._account?.tenant_id,
        branch: firebaseState.auth?._account?.branch_code, verifyPalm, quiet: quiet && (uiState.healthRows?.length ?? 0) > 1,
        controller: new AbortController(), promise: Promise.resolve()
    };
    healthCheckTask = task;
    const stopOwner = task.owner.watch(() => task.controller.abort());
    task.promise = runHealthCheckRound(task, palm).finally(() => {
        stopOwner();
        if (healthCheckTask === task) healthCheckTask = null;
    });
    return task.promise;
}

const HEALTH_ROUND_TIMEOUT_MS = 30000;

function settleHealthProbes<T>(probes: Promise<T>, signal?: AbortSignal, timeoutMs = HEALTH_ROUND_TIMEOUT_MS): Promise<T | null> {
    return new Promise((resolve, reject) => {
        const scope = createLifecycleScope();
        const clean = () => {
            clearTimeout(timer);
            scope.dispose();
        };
        const aborted = () => { clean(); resolve(null); };
        const timer = setTimeout(() => {
            clean();
            reject(new Error('Health round timed out'));
        }, timeoutMs);
        scope.listen(signal, 'abort', aborted, { once: true });
        probes.then(value => { clean(); resolve(value); }, error => { clean(); reject(error); });
        if (signal?.aborted) aborted();
    });
}

async function runHealthCheckRound(task: HealthCheckTask, palm: boolean) {
    const { run, worker, verifyPalm, controller: { signal }, owner, lookupConfig, lookupSecret, tenant, branch } = task;
    const current = () => healthTaskIsCurrent(task);
    const databaseAtStart = JSON.stringify(healthDatabaseRow());
    healthActiveRun = run;
    viewState.healthRecheckCanInterrupt = task.quiet || palm && !verifyPalm;
    viewState.healthRecheckBusy = true;
    if (!task.quiet) showHealthPending();
    uiState.touch();
    try {
        if (!current()) return;
        if (palm && verifyPalm) lastPalmHealthEvidence = null;
        const result = await settleHealthProbes(Promise.all([
            healthDatabaseLiveRow(signal), healthLicenseRow(signal), healthLookupRow(verifyPalm, signal, current),
            healthServiceWorkerLiveRow(signal), healthNetworkLiveRow(signal)
        ]), signal);
        if (!result || !current()) return;
        const [databaseRow, licenseRow, lookupRow, offlineRow, networkRow] = result;
        const rows = [healthNetworkRow(networkRow.state === 'ok'), healthClockRow(), healthStorageRow(), healthServiceWorkerRow(), healthCustomerTableRow(), healthSheetScriptRow()];
        rows[3] = worker === navigator.serviceWorker?.controller ? offlineRow : healthServiceWorkerRow();
        healthDatabaseMeasured = JSON.stringify(healthDatabaseRow()) === databaseAtStart ? databaseRow : null;
        rows.splice(1, 0, healthDatabaseShownRow());
        rows.splice(3, 0, licenseRow);
        const online = navigator.onLine !== false;
        if (palm && verifyPalm && online && lookupRow.state === 'ok') {
            lastPalmHealthEvidence = { verifiedAt: performance.now(), current: () => owner.current()
                && tenant === firebaseState.auth?._account?.tenant_id && branch === firebaseState.auth?._account?.branch_code
                && lookupSecret === securityState.lookupSecretKey
                && lookupConfig === safeStoreGet(appLocalStore, 'zoew_lookup_api_config') };
        }
        const evidence = lastPalmHealthEvidence;
        const age = evidence && evidence.current() ? performance.now() - evidence.verifiedAt : null;
        rows.push(palm && !verifyPalm && online && age !== null && age >= 0 && age < 300000 && lookupRow.state === 'info'
            ? healthRow('info', lookupRow.label, 'ការផ្ទៀងចុងក្រោយ៖ ZTO ទទួលយក session ZTO ' + durationText(age)
                + 'មុន — មិនបានផ្ទៀងផ្ទាត់ជាថ្មី។ ចុច «ពិនិត្យម្តងទៀត» ដើម្បីផ្ទៀងផ្ទាត់')
            : lookupRow);
        uiState.healthRows = rows;
        healthCompletedRun = run;
        uiState.healthAdvice = buildHealthAdvice(rows);
        uiState.touch();
    } catch (e) {
        if (current()) {
            uiState.healthRows = [healthRow('warn', 'ពិនិត្យសុខភាព', 'ពិនិត្យមិនបានពេញលេញ — សូមពិនិត្យម្តងទៀត')];
            healthCompletedRun = run;
            uiState.healthAdvice = null;
        }
        task.controller.abort();
    } finally {
        if (healthActiveRun === run) {
            viewState.healthRecheckCanInterrupt = false;
            viewState.healthRecheckBusy = false;
        }
    }
}
