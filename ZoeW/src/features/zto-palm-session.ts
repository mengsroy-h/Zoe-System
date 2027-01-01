import { setFieldChecked, setFieldValue } from '../app/refs';
import { elapsedSince } from '../core/elapsed';
import { shopScope } from '../core/shop-scope';
import { firebaseState, securityState, ztoState } from '../core/state';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { viewState } from '../core/view-state';
import { ztoIdentityTargetTrusted } from '../platform/native';
import { decryptLookupSecret, encryptLookupSecret } from '../services/crypto';
import { getLookupApiConfig, lookupApiIsPalm, safeLookupReason } from '../services/lookup-mode';
import { addZtoIdentityHeader } from '../services/lookup-request';
import { fetchWithTimeout } from '../services/network';
import { showToast } from '../ui/toast';
import { storeLookupApiConfig } from './lookup-store';
import type { LookupConfig, LookupReplyBody, MaybeLookupConfig, PalmAccount } from '../services/lookup-types';

type PalmReply = LookupReplyBody & { account?: PalmAccount } | null | undefined;
export type LookupConfigPatch = { [K in keyof LookupConfig]?: LookupConfig[K] | string };
export type PalmLookupConfig = LookupConfig & { headerName: string };
export type SentProxyKey = { key: string; typed: boolean };
export const PALM_REFRESH_AGE_MS = 4 * 60 * 60 * 1000;
export const PALM_REFRESH_RETRY_MS = 2 * 60 * 1000;
export const PALM_REFRESH_REJECTED_GAP_MS = 60 * 1000;
export const PALM_REFRESH_TIMEOUT_MS = 15000;
export const PALM_REFRESH_CONFIG_RETRY_MS = 15 * 60 * 1000;
export const ZTO_BRANCH_UNSET_REASONS = ['site:missing', 'site:project-branch', 'branch:no-account-site', 'branch:project-mismatch'];
export const ZTO_BRANCH_UNSET_TEXT = 'គណនី ZoeW ដែលកំពុងចូលមិនទាន់មានលេខសាខា ZTO ត្រឹមត្រូវ — សូមប្រាប់អ្នកលក់ឲ្យកំណត់លេខសាខា';
export const PALM_REFRESH_FINAL_CODES = ['ZTO_PALM_REFRESH_INVALID', 'ZTO_PALM_LOGIN_REJECTED', 'ZTO_PALM_VERIFICATION_REQUIRED', 'ZTO_PALM_COUNTRY_UNSUPPORTED', 'ZTO_OTHER_BRANCH'];
let palmRefreshRun: Promise<string> | null = null;
let palmRefreshFailedAt = 0;
let palmRefreshRejectedAt = 0;
let palmRefreshHeldAt = 0;
let palmRefreshHeldFor = '';
let palmRefreshHeldNoted = '';
let palmRefreshDue = false;
const PALM_DEVICE_FIELDS = ['palmTokenEnc', 'palmExpiresAt', 'palmRefreshTokenEnc'];
export const PALM_CONFIG_FIELDS = ['palmTokenEnc', 'palmExpiresAt', 'palmAccount', 'palmRefreshTokenEnc', 'palmLoginAt', 'palmShared'];

export const PALM_LOGIN_MESSAGES: Record<string, string> = {
    ZTO_PALM_LOGIN_REJECTED: 'Server ទទួលសោភ្ជាប់ ZoeW រួច តែ ZTO បដិសេធការចូល — គណនី ឬពាក្យសម្ងាត់ ZTO មិនត្រឹមត្រូវ ឬគណនីមិនមានសិទ្ធិ។',
    ZTO_PALM_VERIFICATION_REQUIRED: 'ZTO ស្នើការផ្ទៀងផ្ទាត់បន្ថែម។ សូមផ្ទៀងផ្ទាត់តាមកម្មវិធី ZTO ផ្លូវការ។',
    ZTO_PALM_NOT_CONFIGURED: 'Server មិនទាន់បានកំណត់ការភ្ជាប់ ZTO — សូមប្រាប់អ្នកលក់។',
    ZTO_PALM_COUNTRY_UNSUPPORTED: 'Lookup នេះគាំទ្រគណនី ZTO កម្ពុជា (KH)។',
    ZTO_PROXY_NOT_CONFIGURED: 'Server មិនទាន់បានកំណត់សោភ្ជាប់ ZoeW — សូមប្រាប់អ្នកលក់។',
    ZTO_CONFIG_INVALID: 'ការកំណត់ ZTO លើ Server មិនត្រឹមត្រូវ — សូមប្រាប់អ្នកលក់។',
    ZTO_IDENTITY_REQUIRED: 'Server ត្រូវការគណនី ZoeW ដែលកំពុងចូល — សូមចាកចេញ ហើយចូលគណនីម្តងទៀត។',
    ZTO_IDENTITY_UNAVAILABLE: 'ផ្ទៀងផ្ទាត់គណនី ZoeW ជាមួយ Server មិនបាន — សូមសាកម្ដងទៀត។',
    ZTO_RATE_LIMITED: 'ZTO កំណត់ល្បឿន — សូមរង់ចាំបន្តិច ហើយសាកម្ដងទៀត។',
    ZTO_TIMEOUT: 'ZTO ឆ្លើយតបយឺតពេក — សូមសាកម្ដងទៀត។',
    ZTO_OTHER_BRANCH: 'គណនី ZTO នេះជាសាខាផ្សេងពីគណនី ZoeW ដែលកំពុងចូល។',
    ZTO_PALM_STORE_UNAVAILABLE: 'Server រក្សាទុក Login ZTO មិនបានឥឡូវ — សូមសាកម្ដងទៀត។'
};

async function proxyKeyEvidence(sent: SentProxyKey | undefined) {
    if (!sent || !sent.key) return '';
    let print = '—';
    try {
        const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sent.key)));
        print = Array.from(bytes.slice(0, 4), (b) => b.toString(16).padStart(2, '0')).join('');
    } catch (_) {}
    return (sent.typed ? 'សោដែលទើបវាយ' : 'សោដែលរក្សាទុកក្នុងទូរស័ព្ទ') + ' · ' + sent.key.length + ' តួ · ស្នាមម្រាម ' + print
        + (/[^\x21-\x7e]/.test(sent.key) ? ' · មានតួអក្សរមើលមិនឃើញ ឬដកឃ្លា' : '');
}

export function ztoBranchUnsetReason(body: PalmReply) {
    if (!body || body.code !== 'ZTO_OTHER_BRANCH') return '';
    const reason = safeLookupReason(body.reason);
    return ZTO_BRANCH_UNSET_REASONS.indexOf(reason) !== -1 ? reason : '';
}

export async function palmLoginFailureText(body: PalmReply, status: number, sent?: SentProxyKey) {
    const code = body && typeof body.code === 'string' ? body.code : '';
    const reason = safeLookupReason(body && body.reason);
    let text = ztoBranchUnsetReason(body) ? ZTO_BRANCH_UNSET_TEXT + '។' : PALM_LOGIN_MESSAGES[code];
    if (!text && code) text = 'Server ZTO ឆ្លើយ ' + safeLookupReason(code) + ' (HTTP ' + status + ')។';
    if (!text && status === 401) {
        const evidence = await proxyKeyEvidence(sent);
        text = 'សោភ្ជាប់ ZoeW មិនត្រឹមត្រូវ — Server មិនស្គាល់សោដែលផ្ញើ' + (evidence ? ' (' + evidence + ')' : '')
            + '។ ' + PALM_PROXY_KEY_ASK;
        viewState.palmProxyKeyOpen = true;
    }
    if (!text) text = 'ភ្ជាប់ ZTO មិនបាន (HTTP ' + status + ')។ សូមសាកម្ដងទៀត។';
    return reason ? text + ' (' + reason + ')' : text;
}

export function palmAccountOf(account: PalmAccount | null | undefined) {
    return {
        siteCode: String((account && account.siteCode) || '').slice(0, 64),
        siteName: String((account && account.siteName) || '').slice(0, 120)
    };
}

export const PALM_PROXY_KEY_ASK = 'សូមសុំ «សោភ្ជាប់ ZoeW» ពីអ្នកលក់ ហើយវាយក្នុងប្រអប់ «🔑 សោភ្ជាប់ ZoeW» (ឬបើក Link/QR ពីអ្នកលក់)។';

export function palmIsShared(cfg: MaybeLookupConfig): cfg is LookupConfig & { palmShared: true } {
    return !!(cfg && lookupApiIsPalm(cfg) && cfg.palmShared === true);
}

export function applyPalmConfig(next: PalmLookupConfig) {
    if (!storeLookupApiConfig(next)) return false;
    palmRefreshHeldAt = 0;
    palmRefreshHeldNoted = '';
    setFieldChecked('lookupApiEnabledCheckbox', true);
    setFieldChecked('lookupApiFastModeCheckbox', true);
    setFieldValue('lookupApiUrlInput', next.url);
    setFieldValue('lookupApiHeaderNameInput', next.headerName);
    setFieldValue('lookupApiHeaderValueInput', '');
    setFieldValue('ztoPalmProxyKeyInput', '');
    viewState.palmProxyKeyOpen = false;
    for (const [field, value] of [['lookupApiPhoneFieldInput', 'phone'], ['lookupApiCodFieldInput', 'cod'], ['lookupApiDodFieldInput', 'dod']] as const) setFieldValue(field, value);
    viewState.lookupHeaderValuePlaceholder = '•••••••• (មានរួច — ទុកទទេដើម្បីរក្សា)';
    viewState.palmLoginConnected = true;
    return true;
}

function addPalmSiteHeader(cfg: MaybeLookupConfig, headers: Record<string, string>) {
    const site = cfg && cfg.palmAccount && typeof cfg.palmAccount.siteCode === 'string' ? cfg.palmAccount.siteCode.trim() : '';
    if (/^[A-Za-z0-9_-]{1,32}$/.test(site)) headers['X-Zoe-Palm-Site'] = site;
    return headers;
}

const PALM_SESSION_LOST_TEXTS: Record<string, string> = {
    'palm:no-session': 'Login ZTO របស់សាខានេះមិនមាននៅលើ Server',
    'palm:login-rejected': 'ZTO បដិសេធ Login ZTO របស់សាខានេះ (ពាក្យសម្ងាត់ប្តូរ ឬ ZTO ស្នើផ្ទៀងផ្ទាត់)',
    'palm:unreadable': 'Server អាន Login ZTO របស់សាខានេះមិនបាន',
    'palm:branch-unknown': 'Server មិនស្គាល់សាខារបស់ទូរស័ព្ទនេះ (សោភ្ជាប់មាន Login ZTO ច្រើនសាខា)'
};

export function palmSessionLostText(cfg: MaybeLookupConfig, reason: string) {
    const text = palmIsShared(cfg) ? PALM_SESSION_LOST_TEXTS[reason] : '';
    return text || 'Session ZTO ផុតកំណត់';
}

export function palmRefreshAvailable(cfg?: MaybeLookupConfig): cfg is LookupConfig {
    const current = cfg || getLookupApiConfig();
    return !!(current && lookupApiIsPalm(current) && current.palmRefreshTokenEnc);
}

function palmHoldSignature(cfg: MaybeLookupConfig) {
    return JSON.stringify([shopScope(), cfg && cfg.palmRefreshTokenEnc || null]);
}

export function palmRefreshHeld(cfg?: MaybeLookupConfig) {
    return !!palmRefreshHeldAt && elapsedSince(palmRefreshHeldAt) < PALM_REFRESH_CONFIG_RETRY_MS
        && palmRefreshHeldFor === palmHoldSignature(cfg || getLookupApiConfig());
}

export function noteZtoPalmSessionRejected(cfg: MaybeLookupConfig) {
    const current = getLookupApiConfig();
    if (!palmRefreshAvailable(current)) return false;
    if (cfg && JSON.stringify(cfg.palmTokenEnc) !== JSON.stringify(current.palmTokenEnc)) return true;
    if (!palmRefreshRun) {
        if (palmRefreshHeld(current)) return false;
        if (palmRefreshRejectedAt && elapsedSince(palmRefreshRejectedAt) < PALM_REFRESH_REJECTED_GAP_MS) return true;
        palmRefreshRejectedAt = Date.now();
        palmRefreshDue = true;
        palmRefreshFailedAt = 0;
    }
    refreshZtoPalmSession();
    return true;
}

function storedLookupConfigWith(stored: string | null, changes: LookupConfigPatch, drop: string[]) {
    let raw = null;
    try { raw = JSON.parse(stored as string); } catch (_) { raw = null; }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    const next = Object.assign(raw, changes);
    for (const name of drop) delete next[name];
    return safeStoreSet(appLocalStore, 'zoew_lookup_api_config', JSON.stringify(next));
}

export function refreshZtoPalmSession() {
    if (palmRefreshRun) return palmRefreshRun;
    palmRefreshRun = runZtoPalmRefresh().finally(() => { palmRefreshRun = null; });
    return palmRefreshRun;
}

async function runZtoPalmRefresh() {
    const cfg = getLookupApiConfig();
    if (!palmRefreshAvailable(cfg)) return 'skipped';
    const due = palmRefreshDue || !Number.isFinite(Number(cfg.palmLoginAt)) || elapsedSince(Number(cfg.palmLoginAt)) >= PALM_REFRESH_AGE_MS;
    if (!due) return 'fresh';
    if (palmRefreshFailedAt && elapsedSince(palmRefreshFailedAt) < PALM_REFRESH_RETRY_MS) return 'skipped';
    if (palmRefreshHeld(cfg)) return 'skipped';
    const key = securityState.lookupSecretKey;
    const shop = shopScope();
    if (!key || !shop || navigator.onLine === false || ztoState.ztoListSyncInFlight || viewState.palmLoginBusy) return 'skipped';
    const auth = firebaseState.authGeneration;
    const stored = safeStoreGet(appLocalStore, 'zoew_lookup_api_config');
    const current = () => shopScope() === shop && firebaseState.authGeneration === auth && securityState.lookupSecretKey === key
        && safeStoreGet(appLocalStore, 'zoew_lookup_api_config') === stored && !viewState.palmLoginBusy;
    const asked = palmRefreshDue;
    try {
        const base = new URL(String(cfg.url).replace('{barcode}', 'x'), window.location.href);
        base.search = '?palm=refresh';
        base.hash = '';
        if (!ztoIdentityTargetTrusted(base.href)) return 'skipped';
        const [proxyKey, refreshToken] = await Promise.all([cfg.headerValueEnc ? decryptLookupSecret(cfg.headerValueEnc) : Promise.resolve(''),
            decryptLookupSecret(cfg.palmRefreshTokenEnc)]);
        if (!current()) return 'skipped';
        if (!proxyKey || !refreshToken) {
            palmRefreshFailedAt = Date.now();
            return 'failed';
        }
        const headers = addPalmSiteHeader(cfg, { 'Content-Type': 'application/json', 'X-Zoe-Proxy-Key': proxyKey });
        await addZtoIdentityHeader({ url: base.href }, headers);
        if (!current()) return 'skipped';
        const out = await fetchWithTimeout(base.href, { method: 'POST', headers, body: JSON.stringify({ refreshToken }) },
            PALM_REFRESH_TIMEOUT_MS, 'Palm refresh timed out', (response) => response.json().catch(() => null));
        if (!current()) return 'skipped';
        const body = out.body;
        const code = body && typeof body.code === 'string' ? body.code : '';
        const site = cfg.palmAccount && typeof cfg.palmAccount.siteCode === 'string' ? cfg.palmAccount.siteCode : '';
        const ok = out.res.ok && body && body.success === true && typeof body.sessionToken === 'string' && body.sessionToken
            && typeof body.refreshToken === 'string' && body.refreshToken && Number.isFinite(body.expiresAt);
        const moved = ok && palmAccountOf(body.account).siteCode !== site;
        const unset = !out.res.ok ? ztoBranchUnsetReason(body) : '';
        if (unset) {
            palmRefreshHeldAt = Date.now();
            palmRefreshHeldFor = palmHoldSignature(cfg);
            if (palmRefreshHeldNoted !== shop + '|' + unset) {
                palmRefreshHeldNoted = shop + '|' + unset;
                showToast('⚠️ Login ZTO ស្វ័យប្រវត្តិរង់ចាំ — ' + ZTO_BRANCH_UNSET_TEXT + ' (' + unset + ')។ Login ZTO នៅរក្សាទុក ហើយដំណើរការវិញដោយខ្លួនឯង');
            }
            return 'held';
        }
        if (moved || (!out.res.ok && PALM_REFRESH_FINAL_CODES.indexOf(code) !== -1)) {
            storedLookupConfigWith(stored, {}, ['palmRefreshTokenEnc']);
            palmRefreshDue = false;
            showToast('⚠️ Login ZTO ស្វ័យប្រវត្តិមិនបាន — ' + (moved ? 'គណនី ZTO ជាសាខាផ្សេង។' : await palmLoginFailureText(body, out.res.status))
                + ' សូម Login ZTO ម្តងទៀតក្នុង «API ស្វែងរកអតិថិជន»');
            return 'rejected';
        }
        if (!ok) {
            palmRefreshFailedAt = Date.now();
            return 'failed';
        }
        const shared = body.shared === true;
        const [palmTokenEnc, palmRefreshTokenEnc] = shared ? ['', ''] : await Promise.all([encryptLookupSecret(body.sessionToken), encryptLookupSecret(body.refreshToken)]);
        if (!current()) return 'skipped';
        if (!shared && (!palmTokenEnc || !palmRefreshTokenEnc)) {
            palmRefreshFailedAt = Date.now();
            return 'failed';
        }
        const renewed = shared
            ? storedLookupConfigWith(stored, { palmShared: true, palmLoginAt: Date.now() }, PALM_DEVICE_FIELDS)
            : storedLookupConfigWith(stored, { palmTokenEnc, palmRefreshTokenEnc, palmExpiresAt: body.expiresAt, palmLoginAt: Date.now() }, []);
        if (!renewed) {
            palmRefreshFailedAt = Date.now();
            return 'failed';
        }
        palmRefreshFailedAt = 0;
        palmRefreshHeldAt = 0;
        palmRefreshHeldNoted = '';
        palmRefreshDue = false;
        if (asked) showToast('✅ Login ZTO ឡើងវិញរួច — សូមស្កេន ឬទាញម្តងទៀត');
        return 'renewed';
    } catch (_) {
        if (current()) palmRefreshFailedAt = Date.now();
        return current() ? 'failed' : 'skipped';
    }
}

export function notePalmSiteName(site: unknown, siteName: unknown) {
    const name = typeof siteName === 'string' ? siteName.trim().slice(0, 120) : '';
    const code = typeof site === 'string' ? site.trim() : '';
    const cfg = getLookupApiConfig();
    if (!name || !code || !lookupApiIsPalm(cfg) || !cfg.palmAccount || cfg.palmAccount.siteCode !== code || cfg.palmAccount.siteName) return false;
    const stored = safeStoreGet(appLocalStore, 'zoew_lookup_api_config');
    return storedLookupConfigWith(stored, { palmAccount: { siteCode: code, siteName: name } }, []);
}

export function resetZtoPalmRefresh() {
    palmRefreshFailedAt = 0;
    palmRefreshRejectedAt = 0;
    palmRefreshHeldAt = 0;
    palmRefreshHeldNoted = '';
    palmRefreshDue = false;
}
