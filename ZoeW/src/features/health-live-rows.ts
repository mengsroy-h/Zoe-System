import { must } from '../core/check';
import { cleanupClockIsTrustworthy, getServerNow, serverClockIsTrustworthy } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { quietFailure } from '../core/quiet';
import { firebaseState, lookupState } from '../core/state';
import { appLocalStore, appSessionStore, safeStoreGet, storeHasRoom } from '../core/storage';
import { DB_LISTENER_KEYS } from '../core/text';
import { getZoneDateKey } from '../core/timezone';
import { viewState } from '../core/view-state';
import { createLifecycleScope } from '../platform/lifecycle-scope';
import { isNativeApp } from '../platform/native';
import { captureConnectionOperation, connectionFlowSnapshot } from '../services/connection-flow';
import { FIREBASE_WEBSOCKET_BLOCKED_TEXT, firebaseWebsocketIsBlocked } from '../services/firebase-websocket-observation';
import { healthDatabaseRead } from '../services/health-database-read';
import { DB_LIVENESS_PROBE_TIMEOUT_MS, dbListenerViewIsStale } from '../services/listener-health';
import { getLookupApiConfig, safeLookupReason } from '../services/lookup-mode';
import { lookupApiIsAppsScript } from '../services/lookup-request';
import { fetchWithTimeout, withTimeout } from '../services/network';
import { isSupabaseConfig } from '../services/supabase-config';
import { HEALTH_ADVICE_LABELS, HEALTH_NO_BACKEND_TEXT } from './health-advice';
import { healthLicenseStatus } from './health-license-status';
import { healthRow } from './health-rows';
import { licenseFailureMessage } from './license';
import { SHOP_EXPIRY_PAY_TEXT, shopExpiryDaysLeft } from './shop-expiry';
import type { BackendAccount, BackendAuth } from '../services/backend-types';

type KeyValidity = { exp?: unknown; daysLeft?: unknown };
export const SHEET_SCRIPT_VERSION_EXPECTED = 3;

export function healthBackendKind() {
    const saved = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    if (!saved) return 'none';
    try { return isSupabaseConfig(JSON.parse(saved)) ? 'supabase' : 'firebase'; } catch (e) { quietFailure('health-check', e); }
    return viewState.backendKind === 'supabase' ? 'supabase' : 'firebase';
}

export function databaseHealthLabel() {
    const kind = healthBackendKind();
    return kind === 'none' ? HEALTH_ADVICE_LABELS.backend : kind === 'supabase' ? 'Supabase' : 'Firebase';
}

export function healthAgeText(mark: number) {
    const ms = elapsedSince(mark);
    if (!isFinite(ms)) return 'មិនស្គាល់';
    const sec = Math.round(ms / 1000);
    if (sec < 60) return sec + ' វិនាទីមុន';
    const min = Math.round(sec / 60);
    if (min < 60) return min + ' នាទីមុន';
    return Math.round(min / 60) + ' ម៉ោងមុន';
}

export function healthNetworkRow(serverVerified = false) {
    return navigator.onLine === false
        ? healthRow('bad', 'អ៊ីនធឺណិត', 'ក្រៅបណ្ដាញ — ការស្កេនចូលនៅដំណើរការ តែ Lookup និងការសរសេរនឹងចូលជួររង់ចាំ')
        : serverVerified === true
            ? healthRow('ok', 'អ៊ីនធឺណិត', 'ភ្ជាប់បាន — Server បានឆ្លើយក្នុងការពិនិត្យនេះ · សេវាទិន្នន័យ និង Lookup មានលទ្ធផលដាច់ដោយឡែកខាងក្រោម')
            : healthRow('info', 'អ៊ីនធឺណិត', 'ភ្ជាប់បណ្ដាញឧបករណ៍ តែមិនទាន់ផ្ទៀងផ្ទាត់ Server — នេះជាព័ត៌មាន មិនមែនកំហុស');
}

export async function healthNetworkLiveRow(signal?: AbortSignal) {
    if (navigator.onLine === false) return healthNetworkRow();
    try {
        const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
        const out = await fetchWithTimeout('/.netlify/functions/health?nonce=' + nonce,
            { method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error', signal: signal ?? null },
            4000, 'Network health timed out', (res) => res.ok && !res.redirected ? res.json() : null);
        return healthNetworkRow(!!out && out.res.ok && !out.res.redirected && out.body?.nonce === nonce);
    } catch (e) { return healthNetworkRow(); }
}

export function healthDatabaseRow() {
    if (healthBackendKind() === 'none') return healthRow('bad', HEALTH_ADVICE_LABELS.backend, HEALTH_NO_BACKEND_TEXT);
    if (firebaseWebsocketIsBlocked()) return healthRow('bad', databaseHealthLabel(), FIREBASE_WEBSOCKET_BLOCKED_TEXT);
    if (!firebaseState.isDatabaseConnected) {
        return healthRow('bad', databaseHealthLabel(), firebaseState.hasEverConnectedToDatabase
            ? 'ដាច់ការតភ្ជាប់ — កំពុងព្យាយាមភ្ជាប់ឡើងវិញ'
            : 'មិនទាន់ភ្ជាប់ម្តងណាទេ — សូមពិនិត្យ Config');
    }
    const phase = connectionFlowSnapshot().phase;
    if (phase !== 'ready') return healthRow('warn', databaseHealthLabel(),
        phase === 'signed-out' || phase === 'expired' ? 'សូមចូលគណនី ដើម្បីផ្ទៀងផ្ទាត់ការតភ្ជាប់ និងទិន្នន័យ'
            : 'ការតភ្ជាប់ និងទិន្នន័យមិនទាន់រួចរាល់ — សូមរង់ចាំ ហើយពិនិត្យម្តងទៀត');
    const stale = DB_LISTENER_KEYS.filter((k) => dbListenerViewIsStale(k));
    if (stale.length) {
        return healthRow('warn', databaseHealthLabel(), 'ភ្ជាប់រួច តែទិន្នន័យ ' + stale.length
            + ' ផ្នែកមិនទាន់មកដល់ (' + stale.join(', ') + ')');
    }
    return healthRow('ok', databaseHealthLabel(), 'ភ្ជាប់ ហើយទិន្នន័យមកដល់គ្រប់ផ្នែក');
}

export const HEALTH_WRITE_SLOW_MS = 5000;

export function healthDatabaseWriteRow() {
    const flow = connectionFlowSnapshot(); const phase = flow.phase;
    if (phase === 'blocked') return healthRow('warn', databaseHealthLabel(), 'មានការសរសេរមិនទាន់ផ្ទៀងផ្ទាត់ — មិនទាន់អនុវត្តឡើងវិញ ដើម្បីការពារប្រាក់ស្ទួន។ សូមទាញចុះ Refresh ដើម្បីឲ្យ App ផ្ទៀងផ្ទាត់ម្តងទៀត · នៅតែជាប់ ➜ ពិនិត្យទិន្នន័យ រួចលុបវាតាម ☰ ឧបករណ៍ ➜ «លុបការសរសេររង់ចាំ» (PIN)។');
    if (flow.pendingWrites && firebaseState.isDatabaseConnected && performance.now() - Number(flow.pendingSince) >= HEALTH_WRITE_SLOW_MS) return healthRow('warn', databaseHealthLabel(), 'មានការសរសេរ ' + flow.pendingWrites + ' កំពុងដំណើរការ — សូមរង់ចាំលទ្ធផល។');
    return null;
}

export async function healthDatabaseLiveRow(signal?: AbortSignal) {
    const owner = captureConnectionOperation();
    const unverified = () => healthRow('warn', databaseHealthLabel(), 'មិនទាន់អាចផ្ទៀងផ្ទាត់ការតភ្ជាប់ Server ក្នុងគណនីនេះ — សូមពិនិត្យម្តងទៀត');
    if (!owner.current()) return unverified();
    const base = healthDatabaseRow();
    if (base.state !== 'ok') return base;
    const alive = await healthDatabaseRead(signal);
    if (!owner.current()) return unverified();
    const current = healthDatabaseRow();
    if (current.state !== 'ok') return current;
    if (alive === false) {
        return healthRow('bad', databaseHealthLabel(), 'ភ្ជាប់តែ Server មិនឆ្លើយក្នុង ' + Math.round(DB_LIVENESS_PROBE_TIMEOUT_MS / 1000)
            + ' វិនាទី — សូមពិនិត្យបណ្ដាញ ហើយសាកម្តងទៀត');
    }
    return alive === true ? current : unverified();
}

export function healthClockRow() {
    if (!serverClockIsTrustworthy()) {
        return healthRow('warn', 'នាឡិកា Server', 'មិនទាន់ sync — ការសម្អាតស្វ័យប្រវត្តិត្រូវបានផ្អាកដោយចេតនា');
    }
    const drift = Math.round(Math.abs(firebaseState.serverTimeOffsetMs) / 1000);
    const cleanupReady = cleanupClockIsTrustworthy();
    return healthRow(cleanupReady ? 'ok' : 'warn', 'នាឡិកា Server',
        'sync រួច · គម្លាតនឹងនាឡិកាឧបករណ៍ ' + drift + ' វិនាទី'
        + (cleanupReady ? '' : ' · ការសម្អាតផ្អាកព្រោះការតភ្ជាប់មិនរស់'));
}

export function healthTenantRow(account?: Partial<BackendAccount> | null, verified = false) {
    if (!account || !account.tenant_id) return healthRow('warn', 'ហាង (Supabase)', 'មិនទាន់ដឹងស្ថានភាពហាង — សូមចូលប្រព័ន្ធ ហើយភ្ជាប់អ៊ីនធឺណិត');
    const until = Date.parse(String(account.expires_at || ''));
    const untilText = Number.isFinite(until) ? getZoneDateKey(until, 0) : '—';
    const label = 'ហាង «' + String(account.tenant_name || '') + '» · សាខា ' + String(account.branch_code || '—') + ' · ផុត ' + untilText;
    if (!verified) return healthRow('info', 'ហាង (Supabase)', label + ' — ព័ត៌មានចុងក្រោយ មិនទាន់ផ្ទៀងផ្ទាត់ជាមួយ Server');
    if (account.status === 'revoked' || account.status === 'expired') return healthRow('bad', 'ហាង (Supabase)', label + ' — ' + (account.status === 'revoked' ? 'ត្រូវបានបិទ' : 'ផុតកំណត់'));
    if (account.status !== 'active' || !Number.isFinite(until) || (!serverClockIsTrustworthy() || !Number.isFinite(getServerNow()))) return healthRow('warn', 'ហាង (Supabase)', label + ' — ស្ថានភាព ឬពេលផុតមិនទាន់ផ្ទៀងផ្ទាត់បាន');
    const now = getServerNow();
    const days = shopExpiryDaysLeft(until, now);
    if (days >= 0 && days <= LICENSE_NEAR_EXPIRY_DAYS) return healthRow('warn', 'ហាង (Supabase)', label + ' — ជិតផុតកំណត់ (' + (days > 0 ? 'នៅសល់ ' + days + ' ថ្ងៃ' : 'ថ្ងៃនេះ') + ') · ' + SHOP_EXPIRY_PAY_TEXT);
    return healthRow(until > now ? 'ok' : 'bad', 'ហាង (Supabase)', label + (until > now ? ' — Server បានបញ្ជាក់ក្នុងការពិនិត្យនេះ' : ' — ផុតកំណត់'));
}

export async function healthTenantLiveRow(signal?: AbortSignal) {
    const owner = captureConnectionOperation();
    const account = firebaseState.fb && typeof firebaseState.fb.accountOf === 'function' ? firebaseState.fb.accountOf(firebaseState.auth as BackendAuth) : null;
    const transport = firebaseState.auth?._transport;
    if (!firebaseState.auth?.currentUser || !transport || typeof transport.rpc !== 'function' || navigator.onLine === false) return healthTenantRow(account);
    try {
        const rows = await withTimeout(transport.rpc('my_account', {}, 8000, { observational: true, current: () => !signal?.aborted && owner.current(), deadline: performance.now() + 8000, signal }), 8000, 'Shop health timed out');
        if (signal?.aborted || !owner.current()) return healthTenantRow();
        const row = Array.isArray(rows) ? rows[0] : null;
        if (account?.tenant_id && row?.tenant_id !== account.tenant_id) return healthTenantRow();
        return healthTenantRow(row, true);
    } catch (e) { return owner.current() ? healthTenantRow(account) : healthTenantRow(); }
}

export const LICENSE_NEAR_EXPIRY_DAYS = 7;
export const LICENSE_DEFINITIVE_REASONS = ['expired', 'expired-server', 'revoked', 'not-found', 'signature', 'app-mismatch', 'seat-taken', 'format'];

export function healthKeyValidityText(status: KeyValidity | null | undefined) {
    const exp = Number(status && status.exp);
    if (!Number.isFinite(exp) || exp <= 0) return '';
    const days = Number(must(status, 'status').daysLeft);
    return 'ផុត ' + getZoneDateKey(exp, 0) + (Number.isFinite(days) && days >= 0 ? ' (នៅសល់ ' + days + ' ថ្ងៃ)' : '');
}

export async function healthLicenseRow(signal?: AbortSignal) {
    const backend = healthBackendKind();
    if (backend === 'none') return healthRow('info', HEALTH_ADVICE_LABELS.license, 'អាស្រ័យលើ Server ៖ Firebase ➜ Activation Key ពីអ្នកលក់ · Supabase ➜ ស្ថានភាពហាង (គ្មាន Key) — កំណត់ Config សិន');
    if (backend === 'supabase') return healthTenantLiveRow(signal);
    if (!window.ZoeLicense || typeof ZoeLicense.checkOnline !== 'function') {
        return healthRow('warn', 'អាជ្ញាប័ណ្ណ', 'ម៉ូឌុល License មិនទាន់ផ្ទុក');
    }
    try {
        const status = await withTimeout(healthLicenseStatus(signal), 8000, 'License check timed out');
        const validity = healthKeyValidityText(status);
        if (status && status.state === 'active') {
            const days = Number(status.daysLeft);
            if (Number.isFinite(days) && days <= LICENSE_NEAR_EXPIRY_DAYS) {
                return healthRow('warn', 'អាជ្ញាប័ណ្ណ', 'Key សកម្ម · ' + validity + ' — ជិតផុតកំណត់ សូមទាក់ទងអ្នកលក់ដើម្បីពន្យារ');
            }
            return healthRow('ok', 'អាជ្ញាប័ណ្ណ', validity ? 'Key សកម្ម · ' + validity : 'Key សកម្ម');
        }
        if (status && status.state === 'offline-grace-exceeded') {
            const graceReason = safeLookupReason(status.reason);
            return healthRow('warn', 'អាជ្ញាប័ណ្ណ', (graceReason ? licenseFailureMessage(graceReason) : 'Key ត្រូវភ្ជាប់អ៊ីនធឺណិតដើម្បីផ្ទៀងផ្ទាត់ម្តងទៀត') + (validity ? ' · ' + validity : ''));
        }
        const reason = safeLookupReason(status && status.reason);
        if (status && status.state === 'required' && !reason) {
            return healthRow('bad', 'អាជ្ញាប័ណ្ណ', 'ឧបករណ៍នេះមិនទាន់មាន Activation Key');
        }
        if (status && status.state === 'required' && LICENSE_DEFINITIVE_REASONS.indexOf(reason) !== -1) {
            return healthRow('bad', 'អាជ្ញាប័ណ្ណ', licenseFailureMessage(reason));
        }
        return healthRow('warn', 'អាជ្ញាប័ណ្ណ', reason
            ? 'ផ្ទៀងផ្ទាត់ Key មិនបាន — ' + licenseFailureMessage(reason) + ' (មិនមែនមានន័យថា Key ខុសទេ)'
            : 'ស្ថានភាព ៖ ' + ((status && status.state) || 'មិនស្គាល់'));
    } catch (e) {
        return healthRow('warn', 'អាជ្ញាប័ណ្ណ', 'ពិនិត្យមិនបាន — មិនមែនមានន័យថា Key ខុសទេ');
    }
}

export function healthSheetScriptRow() {
    const cfg = getLookupApiConfig(false);
    if (!cfg || !cfg.enabled || !lookupApiIsAppsScript(cfg)) {
        return healthRow('info', 'កំណែ Apps Script (Lookup)', 'មិនពាក់ព័ន្ធ (Lookup មិនប្រើ Google Sheet)');
    }
    if (lookupState.sheetScriptVersionSeen === null) {
        return healthRow('info', 'កំណែ Apps Script (Lookup)',
            'មិនទាន់ដឹង — សូមស្កេនកញ្ចប់ ១ ដង ឬទាញតារាងអតិថិជន រួចពិនិត្យម្តងទៀត');
    }
    if (lookupState.sheetScriptVersionSeen === SHEET_SCRIPT_VERSION_EXPECTED) {
        return healthRow('ok', 'កំណែ Apps Script (Lookup)', 'ចម្លើយ Lookup ចុងក្រោយ៖ កំណែ ' + lookupState.sheetScriptVersionSeen + ' — ត្រូវគ្នានឹង App');
    }
    if (lookupState.sheetScriptVersionSeen < SHEET_SCRIPT_VERSION_EXPECTED) {
        return healthRow('warn', 'កំណែ Apps Script (Lookup)',
            'Script ដែល deploy ជាកំណែ ' + lookupState.sheetScriptVersionSeen + ' តែ App រំពឹង '
            + SHEET_SCRIPT_VERSION_EXPECTED + ' — សូម copy Code.gs ថ្មីចូល script.google.com រួច Deploy ជាកំណែថ្មី');
    }
    return healthRow('warn', 'កំណែ Apps Script (Lookup)',
        'Script ជាកំណែ ' + lookupState.sheetScriptVersionSeen + ' ថ្មីជាង App (' + SHEET_SCRIPT_VERSION_EXPECTED
        + ') — សូមទាញ App ចុះឡើងវិញ');
}

export function healthCustomerTableRow() {
    if (!Array.isArray(lookupState.customerDataTableRows)) {
        return healthRow('info', 'តារាងអតិថិជន', 'មិនទាន់ទាញមកទេ');
    }
    const state = lookupState.customerTableIsPartial ? 'warn' : 'ok';
    return healthRow(state, 'តារាងអតិថិជន',
        lookupState.customerDataTableRows.length + ' ជួរដេក · ទាញនៅ ' + healthAgeText(lookupState.customerDataTableFetchedAt)
        + (lookupState.customerTableIsPartial ? ' · មិនពេញលេញ' : ''));
}

export function healthStorageWritable(store: Storage | null) {
    if (!store) return false;
    const key = '__zoew_health_' + Math.random().toString(36).slice(2);
    let started = false;
    try {
        if (store.getItem(key) !== null) return false;
        started = true;
        store.setItem(key, key);
        if (store.getItem(key) !== key) return false;
        store.removeItem(key);
        return store.getItem(key) === null;
    } catch (e) { return false; }
    finally { if (started) { try { store.removeItem(key); } catch (e) { quietFailure('health-check', e); } } }
}

export function healthStorageRow() {
    const parts = [];
    if (!healthStorageWritable(appLocalStore) || !storeHasRoom(appLocalStore)) parts.push('localStorage');
    if (!healthStorageWritable(appSessionStore)) parts.push('sessionStorage');
    return parts.length
        ? healthRow('bad', 'ការផ្ទុកក្នុងឧបករណ៍', parts.join(' និង ') + ' អាន/សរសេរមិនបាន — សូមពិនិត្យទំហំទំនេរ និងការអនុញ្ញាតផ្ទុករបស់ Browser')
        : healthRow('ok', 'ការផ្ទុកក្នុងឧបករណ៍', 'បានផ្ទៀងផ្ទាត់ការអាន និងសរសេរ');
}

export function healthServiceWorkerRow() {
    if (isNativeApp()) {
        return healthRow('ok', 'របៀបក្រៅបណ្ដាញ', 'App Android ៖ សំបក App ស្ថិតក្នុងកម្មវិធីរួចហើយ ➜ បើកបានពេលបណ្ដាញដាច់');
    }
    if (!('serviceWorker' in navigator)) {
        return healthRow('warn', 'របៀបក្រៅបណ្ដាញ', 'Browser នេះមិនគាំទ្រ Service Worker');
    }
    return navigator.serviceWorker.controller
        ? healthRow('info', 'របៀបក្រៅបណ្ដាញ', 'Service Worker គ្រប់គ្រងទំព័រនេះ តែមិនទាន់ផ្ទៀងផ្ទាត់សំបក App ក្នុង cache — នេះជាព័ត៌មាន មិនមែនកំហុស')
        : healthRow('warn', 'របៀបក្រៅបណ្ដាញ', 'មិនទាន់គ្រប់គ្រងទំព័រនេះ — សូមទាញចុះ ១ ដងទៀត');
}

export async function healthServiceWorkerLiveRow(signal?: AbortSignal) {
    const base = healthServiceWorkerRow();
    if (signal?.aborted || base.state !== 'info' || typeof MessageChannel !== 'function') return base;
    const controller = navigator.serviceWorker.controller;
    try {
        return await new Promise<ReturnType<typeof healthRow>>((resolve) => {
            const channel = new MessageChannel();
            const scope = createLifecycleScope();
            let settled = false;
            const finish = (row: ReturnType<typeof healthRow>) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                scope.dispose();
                channel.port1.onmessage = null;
                channel.port1.close();
                channel.port2.close();
                resolve(row);
            };
            const abort = () => finish(base);
            const timer = setTimeout(abort, 2000);
            scope.listen(signal, 'abort', abort, { once: true });
            channel.port1.onmessage = (event) => {
                const data = event.data;
                if (navigator.serviceWorker.controller !== controller || !data
                    || data.type !== 'ZOEW_HEALTH_SHELL' || data.version !== __CACHE_VERSION__
                    || typeof data.ready !== 'boolean') { finish(base); return; }
                finish(data.ready
                    ? healthRow('ok', 'របៀបក្រៅបណ្ដាញ', 'បានផ្ទៀងផ្ទាត់សំបក App ក្នុង cache — ការទាញ និងផ្ញើទិន្នន័យទៅ Server នៅត្រូវការបណ្ដាញ')
                    : healthRow('warn', 'របៀបក្រៅបណ្ដាញ', 'សំបក App ក្នុង cache មិនទាន់ពេញលេញ — សូមបើក App ខណៈមានបណ្ដាញ រួចពិនិត្យម្តងទៀត'));
            };
            try { must(controller, 'controller').postMessage({ type: 'ZOEW_HEALTH_SHELL' }, [channel.port2]); }
            catch (e) { finish(base); }
        });
    } catch (e) { return base; }
}
