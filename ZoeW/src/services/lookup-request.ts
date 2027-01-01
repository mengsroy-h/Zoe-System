import { firebaseState, securityState } from '../core/state';
import { ztoIdentityTargetTrusted } from '../platform/native';
import { decryptLookupSecret } from './crypto';
import { lookupApiIsPalm, lookupApiIsZto } from './lookup-mode';
import { withTimeout } from './network';
import { lookupUrlWithKey } from './setup-lookup';
import type { LookupConfig, MaybeLookupConfig } from './lookup-types';

export const AUTO_LOOKUP_TIMEOUT_MS = 16000;
export const ZTO_AUTO_LOOKUP_TIMEOUT_MS = 13000;
export const LOOKUP_TEST_TIMEOUT_MS = 20000;
export const ZTO_TEST_TIMEOUT_MS = 11000;

export function lookupApiIsAppsScript(cfg: MaybeLookupConfig) {
    if (!cfg || !cfg.url) return false;
    const raw = String(cfg.url).trim();
    let host = '';
    try {
        host = new URL(raw).hostname;
    } catch (e) {
        const m = raw.match(/^https?:\/\/([^/?#]+)/i);
        host = m?.[1] ?? '';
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

export function lookupSecretLocked(cfg: MaybeLookupConfig) {
    return !!cfg && ((lookupApiSendsHeader(cfg) && !!cfg.headerValueEnc) || !!cfg.urlKeyEnc) && !securityState.lookupSecretKey;
}

export async function lookupKeyedUrl(cfg: MaybeLookupConfig, url: string) {
    if (!cfg || !cfg.urlKeyEnc) return url;
    const key = await decryptLookupSecret(cfg.urlKeyEnc);
    return key ? lookupUrlWithKey(url, key) : url;
}
