import { fieldValue, setFieldChecked, setFieldValue } from '../app/refs';
import { modalIsOpen } from '../core/modals';
import { firebaseState, securityState, ztoState } from '../core/state';
import { viewState } from '../core/view-state';
import { elapsedSince } from '../core/elapsed';
import { shopScope } from '../core/shop-scope';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { resolveNativeApiUrl, ztoIdentityTargetTrusted } from '../platform/native';
import { decryptLookupSecret, encryptLookupSecret } from '../services/crypto';
import { fetchWithTimeout } from '../services/network';
import { getLookupApiConfig, refreshShopBoundUi, storeLookupApiConfig } from './lookup-config';
import { lookupApiIsPalm, safeLookupReason } from './customer-table-prefetch';
import { addZtoIdentityHeader } from './lookup-api';
import { showToast } from '../ui/toast';
import type { EncryptedSecret } from '../services/crypto';
import type { LookupConfig, LookupReplyBody, MaybeLookupConfig, PalmAccount } from '../services/lookup-types';

type PalmReply = LookupReplyBody & { account?: PalmAccount } | null | undefined;
type LookupConfigPatch = { [K in keyof LookupConfig]?: LookupConfig[K] | string };
type PalmLookupConfig = LookupConfig & { headerName: string };
type SentProxyKey = { key: string; typed: boolean };

let editGeneration = 0;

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

const PALM_LOGIN_MESSAGES: Record<string, string> = {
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

async function palmLoginFailureText(body: PalmReply, status: number, sent?: SentProxyKey) {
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

function palmAccountOf(account: PalmAccount | null | undefined) {
    return {
        siteCode: String((account && account.siteCode) || '').slice(0, 64),
        siteName: String((account && account.siteName) || '').slice(0, 120)
    };
}

export const PALM_PROXY_KEY_ASK = 'សូមសុំ «សោភ្ជាប់ ZoeW» ពីអ្នកលក់ ហើយវាយក្នុងប្រអប់ «🔑 សោភ្ជាប់ ZoeW» (ឬបើក Link/QR ពីអ្នកលក់)។';

export function cancelZtoPalmLogin() {
    editGeneration++;
    setFieldValue('ztoPalmPasswordInput', '');
    setFieldValue('ztoPalmProxyKeyInput', '');
    viewState.palmLoginBusy = false;
}

export function palmIsShared(cfg: MaybeLookupConfig): cfg is LookupConfig & { palmShared: true } {
    return !!(cfg && lookupApiIsPalm(cfg) && cfg.palmShared === true);
}

function palmSiteText(account: PalmAccount | null | undefined) {
    return (account && (account.siteName || account.siteCode)) || '—';
}

export function refreshZtoPalmLogin() {
    cancelZtoPalmLogin();
    const cfg = getLookupApiConfig();
    viewState.palmLoginConnected = !!(lookupApiIsPalm(cfg) && (cfg.palmTokenEnc || cfg.palmShared));
    viewState.palmLoginStatus = !viewState.palmLoginConnected
        ? 'ចូលគណនី ZTO ម្តង ➜ ទូរស័ព្ទគ្រប់គ្រឿងក្នុងហាងដែលមានសោភ្ជាប់ដដែលប្រើបានដោយមិនបាច់ Login ទៀត។'
        : palmIsShared(cfg)
            ? '✅ ប្រើ Login ZTO របស់ហាង (ទុកលើ Server) · សាខា ' + palmSiteText(cfg.palmAccount)
            : '✅ បានភ្ជាប់ ZTO · សាខា ' + palmSiteText((cfg as LookupConfig).palmAccount);
    setFieldValue('ztoPalmUsernameInput', '');
    viewState.palmProxyKeyOpen = !(cfg && String(cfg.headerName || '').toLowerCase() === 'x-zoe-proxy-key' && cfg.headerValueEnc);
}

function palmConfigFor(url: string, headerValueEnc: EncryptedSecret, account: PalmAccount | undefined, shop: string, extra: LookupConfigPatch) {
    const next: PalmLookupConfig = {
        enabled: true, fastMode: true,
        url, headerName: 'X-Zoe-Proxy-Key', headerValueEnc, phoneField: 'phone', codField: 'cod', dodField: 'dod',
        palmAccount: palmAccountOf(account), shop, palmLoginAt: Date.now(), ...extra as Partial<LookupConfig>
    };
    return next;
}

function applyPalmConfig(next: PalmLookupConfig) {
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

function palmFunctionBase() {
    return new URL(resolveNativeApiUrl('/.netlify/functions/zto-order-detail'), window.location.href);
}

function palmLookupUrl(base: URL) {
    base.search = '?palm=1&barcode={barcode}';
    base.hash = '';
    return base.href.replace('%7Bbarcode%7D', '{barcode}');
}

function palmEditSession() {
    const generation = ++editGeneration;
    const shop = shopScope();
    const auth = firebaseState.authGeneration;
    const key = securityState.lookupSecretKey;
    const stored = safeStoreGet(appLocalStore, 'zoew_lookup_api_config');
    const current = () => generation === editGeneration && shopScope() === shop && firebaseState.authGeneration === auth
        && securityState.lookupSecretKey === key && modalIsOpen('lookupApiConfigModal')
        && safeStoreGet(appLocalStore, 'zoew_lookup_api_config') === stored;
    return { generation, shop, key, current };
}

async function palmProxyKey(cfg: MaybeLookupConfig): Promise<SentProxyKey> {
    const typedKey = fieldValue('ztoPalmProxyKeyInput').trim() || fieldValue('lookupApiHeaderValueInput').trim();
    if (typedKey) return { key: typedKey, typed: true };
    if (!cfg || String(cfg.headerName || '').toLowerCase() !== 'x-zoe-proxy-key') return { key: '', typed: false };
    return { key: cfg.headerValueEnc ? await decryptLookupSecret(cfg.headerValueEnc) : '', typed: false };
}

async function palmRequestCredentials(cfg: MaybeLookupConfig) {
    const base = palmFunctionBase();
    if (!ztoIdentityTargetTrusted(base.href)) throw new Error('host');
    const identityHeaders: Record<string, string> = {};
    const [sent] = await Promise.all([palmProxyKey(cfg), addZtoIdentityHeader({ url: base.href }, identityHeaders)]);
    return { base, sent, identityHeaders };
}

export async function submitZtoPalmLogin(event?: Event) {
    event?.preventDefault();
    if (viewState.palmLoginBusy) return;
    const { generation, shop, key, current } = palmEditSession();
    const cfg = getLookupApiConfig() || {};
    const dropped = () => {
        if (generation === editGeneration && modalIsOpen('lookupApiConfigModal')) {
            viewState.palmLoginStatus = 'ការកំណត់បានប្តូរខណៈកំពុងចូល — សូម Login ZTO ម្តងទៀត។';
        }
    };
    const username = fieldValue('ztoPalmUsernameInput').trim();
    const password = fieldValue('ztoPalmPasswordInput');
    setFieldValue('ztoPalmPasswordInput', '');
    if (!username || !password) { viewState.palmLoginStatus = 'សូមបញ្ចូលគណនី និងពាក្យសម្ងាត់ ZTO។'; return; }
    if (!key) { viewState.palmLoginStatus = 'សូមបើកការកំណត់នេះដោយ PIN ម្តងទៀត។'; return; }
    if (!shop) { viewState.palmLoginStatus = 'សូមចូលគណនី ZoeW ជាមុនសិន។'; return; }
    viewState.palmLoginBusy = true;
    viewState.palmLoginStatus = 'កំពុងចូល ZTO…';
    try {
        const { base, sent, identityHeaders } = await palmRequestCredentials(cfg);
        const proxyKey = sent.key;
        if (!current()) return dropped();
        if (!proxyKey) { viewState.palmLoginStatus = PALM_PROXY_KEY_ASK; viewState.palmProxyKeyOpen = true; return; }
        let deviceSn = safeStoreGet(appLocalStore, 'zoew_palm_device_id');
        if (!deviceSn || !/^[A-Za-z0-9-]{8,80}$/.test(deviceSn)) {
            deviceSn = 'zoew-' + crypto.randomUUID();
            if (!safeStoreSet(appLocalStore, 'zoew_palm_device_id', deviceSn)) throw new Error('storage');
        }
        base.search = '?palm=login';
        const headers = { ...identityHeaders, 'Content-Type': 'application/json', 'X-Zoe-Proxy-Key': proxyKey };
        if (!current()) return dropped();
        const out = await fetchWithTimeout(base.href, {
            method: 'POST', headers,
            body: JSON.stringify({ username, password, deviceSn })
        }, 15000, 'Palm login timed out', (response) => response.json().catch(() => null));
        if (!current()) return dropped();
        const body = out.body;
        if (!out.res.ok || !body?.success || typeof body.sessionToken !== 'string' || !body.sessionToken || !Number.isFinite(body.expiresAt)) {
            const text = await palmLoginFailureText(body, out.res.status, sent);
            if (current()) viewState.palmLoginStatus = text;
            else dropped();
            return;
        }
        const shared = body.shared === true;
        const refreshToken = !shared && typeof body.refreshToken === 'string' ? body.refreshToken : '';
        const [palmTokenEnc, headerValueEnc, palmRefreshTokenEnc] = await Promise.all([shared ? Promise.resolve('') : encryptLookupSecret(body.sessionToken),
            encryptLookupSecret(proxyKey), refreshToken ? encryptLookupSecret(refreshToken) : Promise.resolve('')]);
        if (!current()) return dropped();
        if ((!shared && !palmTokenEnc) || !headerValueEnc || (refreshToken && !palmRefreshTokenEnc)) throw new Error('encryption');
        const next = palmConfigFor(palmLookupUrl(base), headerValueEnc, body.account, shop, shared
            ? { palmShared: true }
            : { palmTokenEnc, palmExpiresAt: body.expiresAt, ...(palmRefreshTokenEnc ? { palmRefreshTokenEnc } : {}) });
        if (!applyPalmConfig(next)) return;
        viewState.palmLoginStatus = '✅ ចូល ZTO រួច · សាខា ' + palmSiteText(next.palmAccount) + ' · Lookup បានបើក'
            + (shared ? ' · ទូរស័ព្ទផ្សេងក្នុងហាងប្រើបានដោយមិនបាច់ Login' : '');
        refreshShopBoundUi();
    } catch (_) {
        if (current()) viewState.palmLoginStatus = 'ភ្ជាប់ ZTO មិនបាន។ សូមពិនិត្យបណ្ដាញ ហើយសាកម្ដងទៀត។';
        else dropped();
    } finally {
        if (generation === editGeneration) viewState.palmLoginBusy = false;
    }
}

function disconnectZtoPalmLocally(cfg: LookupConfig) {
    const next: LookupConfig & Record<string, unknown> = { ...cfg, enabled: false };
    for (const name of ['provider', ...PALM_CONFIG_FIELDS]) delete next[name];
    const url = new URL(next.url, window.location.href);
    url.searchParams.delete('palm');
    next.url = url.href.replace('%7Bbarcode%7D', '{barcode}');
    if (!storeLookupApiConfig(next)) return false;
    setFieldChecked('lookupApiEnabledCheckbox', false);
    setFieldValue('lookupApiUrlInput', next.url);
    refreshZtoPalmLogin();
    refreshShopBoundUi();
    return true;
}

export async function connectSharedZtoPalm() {
    if (viewState.palmLoginBusy) return;
    const { generation, shop, key, current } = palmEditSession();
    const cfg = getLookupApiConfig() || {};
    if (!key) { viewState.palmLoginStatus = 'សូមបើកការកំណត់នេះដោយ PIN ម្តងទៀត។'; return; }
    if (!shop) { viewState.palmLoginStatus = 'សូមចូលគណនី ZoeW ជាមុនសិន។'; return; }
    viewState.palmLoginBusy = true;
    viewState.palmLoginStatus = 'កំពុងរក Login ZTO របស់ហាងលើ Server…';
    try {
        const { base, sent, identityHeaders } = await palmRequestCredentials(cfg);
        const proxyKey = sent.key;
        if (!current()) return;
        if (!proxyKey) { viewState.palmLoginStatus = PALM_PROXY_KEY_ASK; viewState.palmProxyKeyOpen = true; return; }
        base.search = '?palm=status';
        const headers = { ...identityHeaders, 'X-Zoe-Proxy-Key': proxyKey };
        if (!current()) return;
        const out = await fetchWithTimeout(base.href, { headers }, 15000, 'Palm status timed out',
            (response) => response.json().catch(() => null));
        if (!current()) return;
        const body = out.body;
        if (!out.res.ok || !body?.success) {
            const text = await palmLoginFailureText(body, out.res.status, sent);
            if (current()) viewState.palmLoginStatus = text;
            return;
        }
        if (body.branchUnset) {
            const reason = safeLookupReason(body.reason);
            viewState.palmLoginStatus = ZTO_BRANCH_UNSET_TEXT + '។' + (reason ? ' (' + reason + ')' : '');
            return;
        }
        if (body.otherBranch) { viewState.palmLoginStatus = PALM_LOGIN_MESSAGES.ZTO_OTHER_BRANCH ?? ''; return; }
        if (body.branchUnknown) {
            viewState.palmLoginStatus = 'សោភ្ជាប់នេះមាន Login ZTO ច្រើនសាខា ហើយ Server មិនស្គាល់សាខារបស់គណនី ZoeW នេះ — សូម Login ZTO ដោយគណនីរបស់សាខានេះ។';
            return;
        }
        if (!body.shared) {
            viewState.palmLoginStatus = body.rejected
                ? 'ZTO បដិសេធ Login ZTO របស់ហាង — សូម Login ZTO ម្តងទៀតដោយគណនី និងពាក្យសម្ងាត់។'
                : 'ហាងនេះមិនទាន់ Login ZTO លើ Server — សូម Login ម្តងដោយគណនី និងពាក្យសម្ងាត់។';
            return;
        }
        const headerValueEnc = await encryptLookupSecret(proxyKey);
        if (!current()) return;
        if (!headerValueEnc) throw new Error('encryption');
        const next = palmConfigFor(palmLookupUrl(base), headerValueEnc, body.account, shop, { palmShared: true });
        if (!applyPalmConfig(next)) return;
        viewState.palmLoginStatus = '✅ ប្រើ Login ZTO របស់ហាង · សាខា ' + palmSiteText(next.palmAccount) + ' · Lookup បានបើក';
        refreshShopBoundUi();
    } catch (_) {
        if (current()) viewState.palmLoginStatus = 'ភ្ជាប់ ZTO មិនបាន។ សូមពិនិត្យបណ្ដាញ ហើយសាកម្ដងទៀត។';
    } finally {
        if (generation === editGeneration) viewState.palmLoginBusy = false;
    }
}

export function disconnectZtoPalm() {
    cancelZtoPalmLogin();
    const cfg = getLookupApiConfig();
    if (!lookupApiIsPalm(cfg)) return;
    const shared = palmIsShared(cfg);
    if (!disconnectZtoPalmLocally(cfg) || !shared) return;
    viewState.palmLoginStatus = 'បានផ្តាច់ ZTO លើទូរស័ព្ទនេះ · Login ZTO របស់សាខានៅលើ Server ➜ ទូរស័ព្ទផ្សេងប្រើបានដដែល · ចុច «ប្រើ Login ZTO របស់ហាង» ដើម្បីភ្ជាប់វិញ។';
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
