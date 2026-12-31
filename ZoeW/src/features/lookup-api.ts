import { setFieldValue } from '../app/refs';
import { firebaseState, lookupState } from '../core/state';
import { elapsedSince } from '../core/elapsed';
import { fetchCustomerDataTableRows } from './customer-table';
import { CUSTOMER_TABLE_SOON_BUSY_MS, CUSTOMER_TABLE_SOON_MAX_WAIT_MS, customerTablePrefetchAllowed, lookupApiIsPalm, lookupApiIsZto, warmZtoLookupProxyIfConfigured } from './customer-table-prefetch';
import { getLookupApiConfig } from './lookup-config';
import { decryptLookupSecret } from '../services/crypto';
import { withTimeout } from '../services/network';
import { openModalHelper } from '../ui/modal';
import { ztoIdentityTargetTrusted } from '../platform/native';
import type { LookupConfig, MaybeLookupConfig } from '../services/lookup-types';

export function clearZtoWarmSoon() {
    if (lookupState.ztoWarmSoonTimer) {
        clearTimeout(lookupState.ztoWarmSoonTimer);
        lookupState.ztoWarmSoonTimer = null;
    }
    lookupState.ztoWarmSoonArmedAt = 0;
}

export function scheduleZtoWarmSoon() {
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.enabled || !lookupApiIsZto(cfg)) {
        clearZtoWarmSoon();
        return false;
    }
    if (lookupState.ztoWarmSoonTimer) return true;
    lookupState.ztoWarmSoonArmedAt = Date.now();
    lookupState.ztoWarmSoonTimer = setTimeout(runZtoWarmSoon, CUSTOMER_TABLE_SOON_BUSY_MS);
    return true;
}

export function runZtoWarmSoon() {
    lookupState.ztoWarmSoonTimer = null;
    if (elapsedSince(lookupState.ztoWarmSoonArmedAt) >= CUSTOMER_TABLE_SOON_MAX_WAIT_MS) {
        lookupState.ztoWarmSoonArmedAt = 0;
        return;
    }
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.enabled || !lookupApiIsZto(cfg)) {
        clearZtoWarmSoon();
        return;
    }
    if (!customerTablePrefetchAllowed()) {
        lookupState.ztoWarmSoonTimer = setTimeout(runZtoWarmSoon, CUSTOMER_TABLE_SOON_BUSY_MS);
        return;
    }
    lookupState.ztoWarmSoonArmedAt = 0;
    warmZtoLookupProxyIfConfigured(cfg);
}

export function warmZtoLookupProxyNow() {
    try {
        const cfg = getLookupApiConfig();
        if (!cfg || !cfg.enabled) return false;
        if (!customerTablePrefetchAllowed()) {
            scheduleZtoWarmSoon();
            return false;
        }
        clearZtoWarmSoon();
        return warmZtoLookupProxyIfConfigured(cfg);
    } catch (e) {
        return false;
    }
}

export function lookupApiIsAppsScript(cfg: MaybeLookupConfig) {
    if (!cfg || !cfg.url) return false;
    const raw = String(cfg.url).trim();
    let host = '';
    try {
        host = new URL(raw).hostname;
    } catch (e) {
        const m = raw.match(/^https?:\/\/([^/?#]+)/i);
        host = m ? m[1] : '';
    }
    return /(^|\.)script\.google\.com$/i.test(host) || /(^|\.)script\.googleusercontent\.com$/i.test(host);
}

export function lookupApiSendsHeader(cfg: MaybeLookupConfig): cfg is LookupConfig & { headerName: string } {
    return !!(cfg && cfg.headerName) && !lookupApiIsAppsScript(cfg);
}

export async function buildLookupRequestHeaders(cfg: MaybeLookupConfig) {
    const headers: Record<string, string> = {};
    if (lookupApiIsPalm(cfg) && !ztoIdentityTargetTrusted(cfg.url)) throw new Error('Palm lookup host is not trusted');
    if (lookupApiSendsHeader(cfg) && cfg.headerValueEnc) {
        const decrypted = await decryptLookupSecret(cfg.headerValueEnc);
        if (decrypted) headers[cfg.headerName] = decrypted;
    }
    await addPalmSessionHeader(cfg, headers);
    return headers;
}

export async function addPalmSessionHeader(cfg: MaybeLookupConfig, headers: Record<string, string>) {
    if (!lookupApiIsPalm(cfg)) return;
    if (!ztoIdentityTargetTrusted(cfg.url)) throw new Error('Palm lookup host is not trusted');
    const site = cfg.palmAccount && typeof cfg.palmAccount.siteCode === 'string' ? cfg.palmAccount.siteCode.trim() : '';
    if (/^[A-Za-z0-9_-]{1,32}$/.test(site)) headers['X-Zoe-Palm-Site'] = site;
    const session = cfg.palmTokenEnc ? await decryptLookupSecret(cfg.palmTokenEnc) : '';
    if (session) headers['X-Zoe-Palm-Token'] = session;
}

export const ZTO_ID_TOKEN_TIMEOUT_MS = 8000;
export const ZTO_ID_TOKEN_LOOKUP_TIMEOUT_MS = 3000;

export async function ztoIdToken(timeoutMs?: number) {
    try {
        if (!firebaseState.fb || typeof firebaseState.fb.getIdTokenResult !== 'function' || !firebaseState.auth || !firebaseState.auth.currentUser) return '';
        const out = await withTimeout(firebaseState.fb.getIdTokenResult(firebaseState.auth.currentUser), timeoutMs || ZTO_ID_TOKEN_TIMEOUT_MS, 'ID token timed out');
        return out && typeof out.token === 'string' ? out.token : '';
    } catch (e) { return ''; }
}

export const ZTO_IDENTITY_RETRY_REASONS = ['idtoken:expired', 'idtoken:kid-unknown', 'idtoken:future'];

export function ztoAccountSignedIn() {
    try {
        return !!(firebaseState.auth && firebaseState.auth.currentUser);
    } catch (e) { return false; }
}

export async function addZtoIdentityHeader(cfg: MaybeLookupConfig, headers: Record<string, string>) {
    if (!lookupApiIsZto(cfg) || !ztoIdentityTargetTrusted(cfg && cfg.url)) return 'none';
    const token = await ztoIdToken(ZTO_ID_TOKEN_LOOKUP_TIMEOUT_MS);
    if (token) {
        headers['X-Zoe-Id-Token'] = token;
        return 'sent';
    }
    return ztoAccountSignedIn() ? 'unread' : 'none';
}

export function ztoIdentityRefusalIsTransient(reason: unknown, identity: string) {
    const text = String(reason === null || reason === undefined ? '' : reason);
    return (text === 'idtoken:missing' && identity === 'unread') || ZTO_IDENTITY_RETRY_REASONS.indexOf(text) !== -1;
}

export function lookupApiSupportsList(cfg: MaybeLookupConfig): cfg is LookupConfig {
    return !!(cfg && cfg.url && !lookupApiIsZto(cfg));
}

export function buildCustomerListApiUrl(cfg: MaybeLookupConfig, wantFresh?: unknown) {
    if (!lookupApiSupportsList(cfg)) return null;
    let url = cfg.url.trim();
    if (/[?&][^=&]*=\{barcode\}/.test(url)) {
        url = url.replace(/([?&])[^=&]*=\{barcode\}/, '$1list=1');
    } else if (/[?&]code=/.test(url)) {
        url = url.replace(/([?&])code=[^&]*/, '$1list=1');
    } else {
        url = url.replace('{barcode}', '');
        url += (url.indexOf('?') !== -1 ? '&' : '?') + 'list=1';
    }
    if (wantFresh) url += (url.indexOf('?') !== -1 ? '&' : '?') + 'fresh=1';
    return url;
}

export function openCustomerDataTableModal() {
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.url) {
        alert("សូមកំណត់ Config API ស្វែងរកអតិថិជនជាមុនសិន (⋯ ➜ 🔌 API ស្វែងរកអតិថិជន) មុននឹងបើកតារាងនេះ។");
        return;
    }
    if (!lookupApiSupportsList(cfg)) {
        alert("ZTO Lookup មិនមានតារាងទិន្នន័យទាំងមូលទេ។ សូមស្កេន Barcode ដើម្បីស្វែងរកផ្ទាល់ពី ZTO។");
        return;
    }
    setFieldValue('customerDataTableSearchInput', '');
    openModalHelper('customerDataTableModal');
    fetchCustomerDataTableRows(false);
}
