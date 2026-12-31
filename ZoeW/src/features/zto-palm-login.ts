import { fieldValue, setFieldChecked, setFieldValue } from '../app/refs';
import { modalIsOpen } from '../core/modals';
import { firebaseState, securityState } from '../core/state';
import { viewState } from '../core/view-state';
import { shopScope } from '../core/shop-scope';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { resolveNativeApiUrl, ztoIdentityTargetTrusted } from '../platform/native';
import { decryptLookupSecret, encryptLookupSecret } from '../services/crypto';
import { fetchWithTimeout } from '../services/network';
import { getLookupApiConfig, lookupApiIsPalm, safeLookupReason } from '../services/lookup-mode';
import type { EncryptedSecret } from '../services/crypto';
import type { LookupConfig, MaybeLookupConfig, PalmAccount } from '../services/lookup-types';
import { addZtoIdentityHeader } from '../services/lookup-request';
import { storeLookupApiConfig } from './lookup-store';
import { refreshShopBoundUi } from './shop-bound-ui';
import { PALM_CONFIG_FIELDS, PALM_LOGIN_MESSAGES, PALM_PROXY_KEY_ASK, ZTO_BRANCH_UNSET_TEXT, applyPalmConfig, palmAccountOf, palmIsShared, palmLoginFailureText } from './zto-palm-session';
import type { LookupConfigPatch, PalmLookupConfig, SentProxyKey } from './zto-palm-session';

export { PALM_CONFIG_FIELDS, PALM_PROXY_KEY_ASK, PALM_REFRESH_AGE_MS, PALM_REFRESH_CONFIG_RETRY_MS, PALM_REFRESH_FINAL_CODES, PALM_REFRESH_REJECTED_GAP_MS, PALM_REFRESH_RETRY_MS, PALM_REFRESH_TIMEOUT_MS, ZTO_BRANCH_UNSET_REASONS, ZTO_BRANCH_UNSET_TEXT, notePalmSiteName, noteZtoPalmSessionRejected, palmIsShared, palmRefreshAvailable, palmRefreshHeld, palmSessionLostText, refreshZtoPalmSession, resetZtoPalmRefresh, ztoBranchUnsetReason } from './zto-palm-session';

let editGeneration = 0;

export function cancelZtoPalmLogin() {
    editGeneration++;
    setFieldValue('ztoPalmPasswordInput', '');
    setFieldValue('ztoPalmProxyKeyInput', '');
    viewState.palmLoginBusy = false;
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
