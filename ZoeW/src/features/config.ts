import { modalIsOpen } from '../core/modals';
import { fieldValue, focusField, setFieldValue } from '../app/refs';
import { firebaseState, securityState } from '../core/state';
import { viewState, type ConfigLinkSummary } from '../core/view-state';
import { appLocalStore, safeStoreGet, safeStoreSet, safeStoreRemove } from '../core/storage';
import { normalizeSetupLookup, decryptSetupLookup, lookupSetupCodeText } from '../services/setup-lookup';
import { lookupApiIsAppsScript } from './lookup-api';
import { encryptLookupSecret } from '../services/crypto';
import { sameShop, shopScope } from '../core/shop-scope';
import { storeLookupApiConfig, refreshShopBoundUi } from './lookup-config';
import { noteSetupLinkConnected } from './next-step';
import { prefetchCustomerDataTableRowsIfConfigured } from './customer-table';
import { cancelPendingLookupUnlock } from './auto-lookup';
import { applyPinPromptText, requestPinBeforeConfig } from './pin';
import { initFirebase } from '../services/firebase-init';
import { canonicalServerUrl, isSupabaseConfig, looksLikeSupabaseConfig, normalizeSupabaseConfig, supabaseConfigErrorMessage } from '../services/supabase-config';
import { rememberSetupInvite } from './account';
import { closeModal, openModalHelper } from '../ui/modal';
import { showLiveToast, showToast } from '../ui/toast';
import type { BackendConfig } from '../services/backend-types';
import type { LookupConfig } from '../services/lookup-types';
import { quietFailure } from '../core/quiet';
import { failureOf, must } from '../core/check';

type SetupLink = Omit<BackendConfig, 'supabaseUrl'> & { supabaseUrl?: string; dsn?: unknown; invite?: unknown; lookup?: ReturnType<typeof normalizeSetupLookup> };
type SetupLinkResult = { parsed?: SetupLink; error?: 'not-link' | 'bad' };
type ConfigFailure = { message?: unknown; missing?: string[] };
type NormalizedConfig = { config: BackendConfig; extras: string[] };

export function checkPinAndOpenConfig(_isFirstTime = false) {
    if (isPinFlowPending()) return;
    securityState.pinTargetAction = null;
    applyPinPromptText('config');
    let savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash');
    if (!savedPin) {
        securityState.pinFlowGeneration++;
        viewState.pinSetupError = '';
        openModalHelper('pinSetupModal');
    } else {
        requestPinBeforeConfig(null, 'config');
    }
}

export function savedConfigObject(): BackendConfig | null {
    const savedConfig = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    if (!savedConfig) return null;
    try {
        const parsed = JSON.parse(savedConfig);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch (e) {
        return null;
    }
}

export function fillConfigFields(config: BackendConfig) {
    if (isSupabaseConfig(config)) {
        viewState.configBackend = 'supabase';
        setFieldValue('sbUrlInput', String(config.supabaseUrl || ''));
        setFieldValue('sbKeyInput', String(config.supabaseKey || ''));
        setFieldValue('sbDomainInput', typeof config.loginDomain === 'string' ? config.loginDomain : '');
        return;
    }
    viewState.configBackend = 'firebase';
    setFieldValue('firebaseConfigInput', JSON.stringify(config, null, 2));
}

export function openConfigModal() {
    const savedConfig = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    const saved = savedConfigObject();
    if (saved && isSupabaseConfig(saved)) {
        fillConfigFields(saved);
    } else {
        viewState.configBackend = 'firebase';
        if (savedConfig) {
            setFieldValue('firebaseConfigInput', savedConfig);
        }
    }
    viewState.configManual = false;
    viewState.configPendingLink = null;
    setFieldValue('setupLinkInput', '');
    openModalHelper('configModal');
}

export function selectConfigBackend(kind: string) {
    viewState.configBackend = kind === 'supabase' ? 'supabase' : 'firebase';
}

export function toggleConfigManual() {
    viewState.configManual = !viewState.configManual;
}

export function configInputText() {
    if (viewState.configBackend !== 'supabase') return fieldValue('firebaseConfigInput').trim();
    const config: BackendConfig = { supabaseUrl: fieldValue('sbUrlInput').trim(), supabaseKey: fieldValue('sbKeyInput').trim() };
    const domain = fieldValue('sbDomainInput').trim();
    if (domain) config.loginDomain = domain;
    return JSON.stringify(config);
}

export const FIREBASE_CONFIG_KEYS = ['apiKey', 'authDomain', 'databaseURL', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];

export function stripJsCommentsOutsideStrings(source: string) {
    let out = '';
    let quote = '';
    let i = 0;
    while (i < source.length) {
        const ch = source[i];
        const next = source[i + 1];
        if (quote) {
            out += ch;
            if (ch === '\\') {
                if (next !== undefined) out += next;
                i += 2;
                continue;
            }
            if (ch === quote) quote = '';
            i++;
            continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') {
            quote = ch;
            out += ch;
            i++;
            continue;
        }
        if (ch === '/' && next === '/') {
            while (i < source.length && source[i] !== '\n') i++;
            continue;
        }
        if (ch === '/' && next === '*') {
            i += 2;
            while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
            i += 2;
            continue;
        }
        out += ch;
        i++;
    }
    return out;
}

export function matchingBraceIndex(source: unknown, start: unknown) {
    const text = typeof source === 'string' ? source : '';
    let from = Math.floor(Number(start));
    if (!Number.isFinite(from) || from < 0) from = 0;
    let depth = 0;
    let quote = '';
    for (let i = from; i < text.length; i++) {
        const ch = text[i];
        if (quote) {
            if (ch === '\\') {
                i++;
                continue;
            }
            if (ch === quote) quote = '';
            continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') {
            quote = ch;
            continue;
        }
        if (ch === '{') depth++;
        else if (ch === '}') {
            depth--;
            if (depth === 0) return i;
        }
    }
    return -1;
}

export function extractFirebaseConfigObject(source: string) {
    const marker = /firebaseConfig\s*=\s*\{/.exec(source);
    if (marker) {
        const open = source.indexOf('{', marker.index);
        const close = matchingBraceIndex(source, open);
        if (close !== -1) return source.slice(open, close + 1);
    }
    let from = source.indexOf('{');
    while (from !== -1) {
        const close = matchingBraceIndex(source, from);
        if (close !== -1) {
            const text = source.slice(from, close + 1);
            if (text.indexOf('apiKey') !== -1) return text;
        }
        from = source.indexOf('{', from + 1);
    }
    return '';
}

export function firebaseObjectTextToJson(text: string) {
    let out = '';
    let quote = '';
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quote) {
            if (ch === '\\') {
                out += ch + (text[i + 1] === undefined ? '' : text[i + 1]);
                i++;
                continue;
            }
            if (ch === quote) {
                out += '"';
                quote = '';
                continue;
            }
            if (ch === '"') {
                out += '\\"';
                continue;
            }
            out += ch;
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            out += '"';
            continue;
        }
        out += ch;
    }
    return out
        .replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)\s*:/g, '$1"$2":')
        .replace(/,(\s*[}\]])/g, '$1');
}

export function normalizeFirebaseConfig(raw: unknown): NormalizedConfig {
    const text = String(raw === null || raw === undefined ? '' : raw).trim();
    if (!text) throw new Error('EMPTY');
    let parsed: Record<string, unknown> | null = null;
    try {
        parsed = JSON.parse(text);
    } catch (strictErr) {
        const objectText = extractFirebaseConfigObject(stripJsCommentsOutsideStrings(text));
        if (!objectText) throw new Error('NO_OBJECT');
        try {
            parsed = JSON.parse(firebaseObjectTextToJson(objectText));
        } catch (looseErr) {
            throw new Error('BAD_SYNTAX');
        }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('NO_OBJECT');
    if (looksLikeSupabaseConfig(parsed)) return normalizeSupabaseConfig(parsed);
    const config: Record<string, string> = {};
    const extras: string[] = [];
    Object.keys(parsed).forEach((key) => {
        const value = parsed[key];
        if (FIREBASE_CONFIG_KEYS.indexOf(key) === -1) {
            extras.push(key);
            return;
        }
        if (value === null || value === undefined || value === '') return;
        config[key] = String(value);
    });
    const missing = [];
    if (!config.apiKey) missing.push('apiKey');
    if (!config.databaseURL) missing.push('databaseURL');
    if (missing.length) {
        const err: Error & { missing?: string[] } = new Error('MISSING');
        err.missing = missing;
        throw err;
    }
    config.databaseURL = canonicalServerUrl(config.databaseURL);
    return { config: config, extras: extras };
}

export function firebaseConfigErrorMessage(err: unknown) {
    const code = err && failureOf(err).message ? failureOf(err).message : '';
    const missing = err && failureOf(err).missing ? (err as ConfigFailure).missing as string[] : [];
    if (code === 'EMPTY') return 'សូមបញ្ចូល Firebase Config!';
    const supabaseText = supabaseConfigErrorMessage(code);
    if (supabaseText) return supabaseText;
    if (code === 'MISSING' && (missing.indexOf('supabaseUrl') !== -1 || missing.indexOf('supabaseKey') !== -1)) return 'Config Supabase ត្រូវមាន supabaseUrl និង supabaseKey (Publishable key)!';
    if (code === 'NO_OBJECT') return 'រកមិនឃើញ Firebase Config ក្នុងអត្ថបទដែលបានបិទភ្ជាប់ទេ។ សូម copy ទាំងស្រុងពី Firebase Console ➜ Project settings ➜ Your apps។';
    if (code === 'BAD_SYNTAX') return 'អានទម្រង់ Config មិនកើតទេ។ សូម copy ពី Firebase Console ម្តងទៀត ដោយកុំកែអ្វីសោះ។';
    if (code === 'MISSING' && missing.indexOf('databaseURL') !== -1) return 'Config នេះគ្មាន databaseURL ទេ។ Firebase មិនដាក់វាក្នុង snippet ទេ បើមិនទាន់បង្កើត Realtime Database — សូមបើក Firebase Console ➜ Realtime Database ➜ Create Database រួច copy Config ម្តងទៀត។';
    if (code === 'MISSING') return 'Config ត្រូវមាន apiKey និង databaseURL!';
    return 'Firebase Config មិនត្រឹមត្រូវទេ!';
}

export function saveFirebaseConfig() {
    const raw = configInputText();
    if (!raw) {
        alert("សូមបញ្ចូល Firebase Config!");
        return false;
    }
    let normalized;
    try {
        normalized = normalizeFirebaseConfig(raw);
    } catch (e) {
        alert(firebaseConfigErrorMessage(e));
        return false;
    }
    fillConfigFields(normalized.config);
    if (!safeStoreSet(appLocalStore, 'zoew_firebase_config', JSON.stringify(normalized.config))) {
        alert("រក្សាទុក Config មិនបានទេ! សូមពិនិត្យទំហំផ្ទុករបស់ browser។");
        return false;
    }
    if (normalized.extras.length) {
        showToast(normalized.config.supabaseUrl
            ? "ℹ️ រំលងវាលដែលមិនមែនរបស់ Supabase៖ " + normalized.extras.join(', ')
            : "ℹ️ រំលងវាលដែលមិនមែនរបស់ Firebase៖ " + normalized.extras.join(', '));
    }
    viewState.configPendingLink = null;
    closeModal('configModal');
    closeModal('loginModal');
    initFirebase();
    showLiveToast('config');
    return true;
}

export function decodeSetupPayload(setupParam: unknown): SetupLink {
    if (typeof setupParam !== 'string' || setupParam.length > 32000) throw new Error('bad setup length');
    const json = decodeURIComponent(escape(atob(setupParam)));
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('bad setup payload');
    delete parsed.dsn;
    if (parsed.lookup !== undefined) parsed.lookup = normalizeSetupLookup(parsed.lookup);
    if (parsed.supabaseUrl || parsed.supabaseKey) {
        if (!parsed.supabaseUrl || !parsed.supabaseKey) throw new Error('missing supabaseUrl/supabaseKey');
        return parsed;
    }
    if (!parsed.apiKey && !parsed.databaseURL && parsed.lookup) return { lookup: parsed.lookup };
    if (!parsed.apiKey || !parsed.databaseURL) throw new Error('missing apiKey/databaseURL');
    return parsed;
}

export function applySetupPayload(parsed: SetupLink) {
    const linkInvite = parsed.supabaseUrl && typeof parsed.invite === 'string' ? parsed.invite : '';
    const linkConfig = Object.assign({}, parsed);
    delete linkConfig.invite;
    delete linkConfig.lookup;
    if (!parsed.apiKey && !parsed.supabaseUrl) {
        setFieldValue('setupLinkInput', '');
        return;
    }
    rememberSetupInvite(linkInvite, linkInvite ? String(parsed.supabaseUrl) : '');
    fillConfigFields(linkConfig);
    setFieldValue('setupLinkInput', '');
}

export function setupParamFromText(text: unknown) {
    const value = String(text === null || text === undefined ? '' : text).trim();
    if (!value) return '';
    try {
        const link = new URL(value);
        const fromHash = /^#setup=([^&]+)/.exec(link.hash)?.[1];
        if (fromHash) return decodeURIComponent(fromHash);
        const fromUrl = link.searchParams.get('setup');
        if (fromUrl) return fromUrl;
    } catch (e) { quietFailure('config', e); }
    const bare = value.replace(/^[?#]?setup=/, '');
    if (!/^[A-Za-z0-9+/=_%-]{16,}$/.test(bare)) return '';
    try {
        return decodeURIComponent(bare);
    } catch (e) {
        return '';
    }
}

export function parseSetupLinkText(text: unknown): SetupLinkResult {
    const setupParam = setupParamFromText(text);
    if (!setupParam) return { error: 'not-link' };
    try {
        return { parsed: decodeSetupPayload(setupParam) };
    } catch (e) {
        return { error: 'bad' };
    }
}

export function applySetupLinkText(text: string) {
    const result = parseSetupLinkText(text);
    if (!result.parsed) {
        showToast("❌ Setup Link មិនត្រឹមត្រូវទេ!");
        return false;
    }
    return connectSetupPayload(result.parsed, 'Setup Link');
}

export const OFFICIAL_SUPABASE_HOST = /\.supabase\.co$/i;
export const OFFICIAL_FIREBASE_HOST = /\.(?:firebaseio\.com|firebasedatabase\.app)$/i;

export function setupLinkSummary(parsed: SetupLink | null | undefined): ConfigLinkSummary {
    const supabase = !!(parsed && parsed.supabaseUrl);
    const lookupOnly = !!(parsed && parsed.lookup && !parsed.apiKey && !supabase);
    const lookupHost = parsed && parsed.lookup ? new URL(parsed.lookup.url).host : '';
    const raw = String((supabase ? parsed.supabaseUrl : parsed && (parsed.databaseURL || parsed.projectId)) || '');
    let host = raw;
    let hostname = '';
    try {
        const url = new URL(raw);
        host = url.host || raw;
        hostname = url.hostname;
    } catch (e) { quietFailure('config', e); }
    return {
        backend: lookupOnly ? 'lookup' : supabase ? 'supabase' : 'firebase',
        lookupHost,
        host: lookupOnly ? lookupHost : host,
        invite: supabase && typeof parsed.invite === 'string' && !!parsed.invite,
        official: lookupOnly || (supabase ? OFFICIAL_SUPABASE_HOST : OFFICIAL_FIREBASE_HOST).test(hostname)
    };
}

export const SETUP_CODE_MISSING_TEXT = 'សូមបញ្ចូលកូដ ១៦ តួ ដែលអ្នកលក់ផ្ញើដាច់ពី Link/QR';

export const SETUP_CODE_SHAPE_TEXT = 'កូដត្រូវមាន ១៦ តួ (ឧ. 7K2M-9QXA-4F8T-WZ3H) — សូមពិនិត្យម្តងទៀត';

export const SETUP_CODE_WRONG_TEXT = 'កូដមិនត្រឹមត្រូវ ឬ Link ត្រូវបានកែ — សូមពិនិត្យកូដ ឬសុំ Link ថ្មីពីអ្នកលក់';

export function connectPendingSetupLink(event?: { preventDefault?(): void } | null) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    const link = viewState.configPendingLink;
    if (!link || !link.payload || !modalIsOpen('configModal')) return false;
    return connectSetupPayload(link.payload, 'Setup Link', link.lookupHost ? fieldValue('setupLookupCodeInput') : undefined);
}

function askSetupCode(parsed: SetupLink, codeError: string) {
    viewState.configPendingLink = Object.assign(setupLinkSummary(parsed), { payload: parsed, codeError });
    focusField('setupLookupCodeInput');
    return false;
}

export function connectSetupPayload(parsed: SetupLink, source: string, code?: string) {
    if (parsed && parsed.lookup) return connectLookupSetupPayload(parsed, source, code);
    viewState.configPendingLink = null;
    applySetupPayload(parsed);
    if (!saveFirebaseConfig()) {
        viewState.configManual = true;
        return false;
    }
    noteSetupLinkConnected();
    const host = setupLinkSummary(parsed).host;
    showToast('✅ ' + source + ' ត្រឹមត្រូវ ➜ បានរក្សាទុក Config' + (host ? ' ៖ ' + host : ''));
    return true;
}

export async function connectLookupSetupPayload(parsed: SetupLink, source: string, typedCode?: string) {
    if (!modalIsOpen('configModal') || !securityState.lookupSecretKey) return false;
    const previousLink = viewState.configPendingLink;
    if (previousLink && previousLink.busy) return false;
    let lookup;
    let backend: BackendConfig | undefined;
    try {
        lookup = normalizeSetupLookup(parsed.lookup);
        if (parsed.apiKey || parsed.databaseURL || parsed.supabaseUrl || parsed.supabaseKey) {
            const config = Object.assign({}, parsed);
            delete config.lookup;
            delete config.dsn;
            delete config.invite;
            backend = normalizeFirebaseConfig(JSON.stringify(config)).config;
        } else if (!savedConfigObject()) {
            showToast('⚠️ សូមភ្ជាប់ហាងជាមុនសិន មុនប្រើ Link ដែលមានតែ API។');
            return false;
        }
    } catch (e) {
        showToast('❌ Setup Link មិនត្រឹមត្រូវទេ!');
        return false;
    }
    if (typeof typedCode !== 'string') {
        askSetupCode(parsed, '');
        showToast('ℹ️ Link នេះភ្ជាប់ API ស្វែងរកផង — សូមបញ្ចូលកូដ ១៦ តួពីអ្នកលក់ ហើយចុច «✅ ភ្ជាប់»');
        return false;
    }
    if (!typedCode.trim()) return askSetupCode(parsed, SETUP_CODE_MISSING_TEXT);
    if (!lookupSetupCodeText(typedCode)) return askSetupCode(parsed, SETUP_CODE_SHAPE_TEXT);
    const owner = Object.assign(setupLinkSummary(parsed), { payload: parsed, busy: true });
    viewState.configPendingLink = owner;
    const pinKey = securityState.lookupSecretKey;
    const authEpoch = firebaseState.authGeneration;
    const current = () => securityState.lookupSecretKey === pinKey && firebaseState.authGeneration === authEpoch && viewState.configPendingLink === owner && modalIsOpen('configModal');
    let code = typedCode;
    let secret = '';
    let wrongCode = false;
    try {
        try {
            secret = await decryptSetupLookup(lookup, code);
        } catch (e) {
            wrongCode = true;
            throw e;
        }
        code = '';
        if (!current()) return false;
        const keyInUrl = lookup.secretParam === 'key';
        if (keyInUrl && !secret) throw new Error('missing lookup key');
        const sealed = secret ? await encryptLookupSecret(secret) : null;
        const hadSecret = !!secret;
        secret = '';
        if (!current() || (hadSecret && !sealed)) return false;
        const cfg: LookupConfig & { shop?: string; keyEnc?: unknown; secretParam?: unknown } = Object.assign({}, lookup, { url: lookup.url, headerValueEnc: keyInUrl ? null : sealed, autoSubmit: false });
        if (keyInUrl) cfg.urlKeyEnc = sealed;
        delete cfg.keyEnc;
        delete cfg.secretParam;
        const scope = backend ? (backend.databaseURL || '') : shopScope();
        if (scope) cfg.shop = scope;
        if (lookup.shop) {
            const project = backend || savedConfigObject();
            if (!project || !project.supabaseUrl || !sameShop(lookup.shop.split('#')[0], project.supabaseUrl)) {
                showToast('❌ Link API នេះចងទៅ Project Supabase ផ្សេង។ គ្មានការរក្សាទុក។');
                return false;
            }
            if (!backend && !sameShop(lookup.shop, shopScope())) {
                showToast('❌ សូមចូលហាងគោលដៅរបស់ Link នេះជាមុនសិន។');
                return false;
            }
            cfg.shop = lookup.shop;
        }
        const oldLookup = safeStoreGet(appLocalStore, 'zoew_lookup_api_config');
        if (!storeLookupApiConfig(cfg)) return false;
        setFieldValue('setupLookupCodeInput', '');
        if (backend) {
            applySetupPayload(parsed);
            if (!saveFirebaseConfig()) {
                if (oldLookup === null) safeStoreRemove(appLocalStore, 'zoew_lookup_api_config');
                else safeStoreSet(appLocalStore, 'zoew_lookup_api_config', oldLookup);
                return false;
            }
            noteSetupLinkConnected();
        } else {
            viewState.configPendingLink = null;
            setFieldValue('setupLinkInput', '');
            closeModal('configModal');
        }
        refreshShopBoundUi();
        prefetchCustomerDataTableRowsIfConfigured();
        showToast('✅ ' + source + ' ៖ បានរក្សាទុក API ស្វែងរកអតិថិជន។');
        if (cfg.headerName && lookupApiIsAppsScript(cfg)) showToast('ℹ️ Google Apps Script មិនទទួល Header ទេ។ Header នេះមិនត្រូវផ្ញើ។');
        return true;
    } catch (e) {
        if (current() && wrongCode) askSetupCode(parsed, SETUP_CODE_WRONG_TEXT);
        else if (current()) showToast('❌ រក្សាទុក API ស្វែងរកមិនបាន។ គ្មានការរក្សាទុក។');
        return false;
    } finally {
        code = '';
        secret = '';
        if (viewState.configPendingLink === owner) viewState.configPendingLink = previousLink;
    }
}

export function announceSetupApplied() {
    showToast('ℹ️ Setup Link ត្រឹមត្រូវ — ពិនិត្យ Server ខាងក្រោម ហើយចុច «✅ ភ្ជាប់»');
}

export function applySetupLinkFromInput() {
    if (!modalIsOpen('configModal')) return;
    applySetupLinkText(fieldValue('setupLinkInput'));
}

let urlSetupLink: { payload: unknown; open: () => void } | null = null;

function askPinForSetupLink() {
    requestPinBeforeConfig(must(urlSetupLink, 'urlSetupLink').open, 'setupLink');
}

export function applySetupLinkFromUrl() {
    const fromHash = /^#setup=([^&]*)/.exec(window.location.hash || '');
    let setupParam = new URLSearchParams(window.location.search).get('setup');
    if (fromHash) {
        try { setupParam = decodeURIComponent(fromHash[1] ?? ''); } catch (e) { setupParam = ''; }
    }
    if (!fromHash && !setupParam) return;

    history.replaceState(null, '', window.location.pathname + (fromHash ? '' : window.location.hash));
    if (!setupParam) {
        showToast("❌ Setup Link មិនត្រឹមត្រូវទេ!");
        return;
    }

    let parsed: SetupLink;
    try {
        parsed = decodeSetupPayload(setupParam);
    } catch (e) {
        showToast("❌ Setup Link មិនត្រឹមត្រូវទេ!");
        return;
    }

    urlSetupLink = {
        payload: parsed,
        open: () => {
            openConfigModal();
            if (!parsed.lookup) applySetupPayload(parsed);
            announceSetupApplied();
            viewState.configPendingLink = Object.assign(setupLinkSummary(parsed), { payload: parsed });
        }
    };
    askPinForSetupLink();
}

export function setupLinkInUse() {
    const pinWindow = ['pinModal', 'pinSetupModal'].find((id) => modalIsOpen(id));
    const inUse = urlSetupLink && (pinWindow ? securityState.pinTargetAction === urlSetupLink.open
        : modalIsOpen('configModal') && viewState.configPendingLink?.payload === urlSetupLink.payload);
    if (!inUse) urlSetupLink = null;
    return urlSetupLink && { pinWindow };
}

export function continueSetupLink(link: { pinWindow?: string | undefined }) {
    if (link.pinWindow) openModalHelper(link.pinWindow);
    else askPinForSetupLink();
}

export function cancelPinSetupFlow() {
    cancelPendingLookupUnlock();
    securityState.pinFlowGeneration++;
    securityState.pinTargetAction = null;
    setFieldValue('newSecurityPinInput', '');
    setFieldValue('confirmSecurityPinInput', '');
    viewState.pinSetupError = '';
    closeModal('pinSetupModal');
}

export function cancelPinEntryFlow() {
    cancelPendingLookupUnlock();
    securityState.pinFlowGeneration++;
    securityState.pinTargetAction = null;
    setFieldValue('securityPinInput', '');
    closeModal('pinModal');
}

export function isPinFlowPending() {
    return modalIsOpen('pinModal') || modalIsOpen('pinSetupModal');
}
