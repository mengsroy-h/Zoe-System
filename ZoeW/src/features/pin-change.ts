import { fieldValue, focusField, setFieldValue } from '../app/refs';
import type { LifecycleScope } from '../platform/lifecycle-scope';
import { elapsedSince } from '../core/elapsed';
import { modalIsOpen } from '../core/modals';
import { securityState, sheetImportState } from '../core/state';
import { appLocalStore, safeStoreGet, safeStoreRemove } from '../core/storage';
import { SHEET_IMPORT_STORE_KEY } from '../core/storage-keys';
import { isMobileDevice } from '../core/timezone';
import { viewState } from '../core/view-state';
import { deriveLookupSecretKey, forgetStoredLookupSecretKey, hashPin, invalidateLookupKeyRestore, rememberLookupSecretKey } from '../services/crypto';
import { commitSignJobReseal, prepareSignJobReseal, signOutboxActivity, type SignReseal } from '../services/palm-sign-outbox-store';
import { closeModal, openModalHelper } from '../ui/modal';
import { drawerAction } from '../ui/drawer-state';
import { showToast } from '../ui/toast';
import { refreshAppLockUi } from './app-lock-screen';
import { clearBiometricRecord, isBiometricEnabled, refreshBiometricUi } from './biometric-state';
import { PIN_MIN_LENGTH, requestPinBeforeConfig } from './pin';
import { deriveSheetImportKey } from './sheet-key';
import { quietFailure, quietly } from '../core/quiet';
import { must } from '../core/check';

export const PIN_CHANGE_SESSION_MS = 300000;
const PIN_HASH_KEY = 'zoew_security_pin_hash';
const LOOKUP_CONFIG_KEY = 'zoew_lookup_api_config';
const LOOKUP_SEALED_FIELDS = ['headerValueEnc', 'palmTokenEnc', 'palmRefreshTokenEnc', 'urlKeyEnc'];
const SHEET_SEALED_FIELDS = ['u', 'p'];

type ChangeSession = { savedHash: string; oldKey: Promise<CryptoKey | null>; oldSheetKey: Promise<CryptoKey | null>; openedAt: number };
type ChangeOutcome = 'ok' | 'same' | 'busy' | 'changed' | 'failed';

const CHANGE_OUTCOME_TEXT: Record<Exclude<ChangeOutcome, 'ok'>, string> = {
    same: 'PIN ថ្មីដូច PIN បច្ចុប្បន្ន — សូមជ្រើស PIN ផ្សេង',
    busy: 'ការងារ Sign កំពុងផ្ញើ — សូមរង់ចាំបន្តិច រួចចុច «ប្តូរ PIN» ម្តងទៀត',
    changed: 'ការកំណត់បានប្រែពេលកំពុងប្តូរ — PIN មិនទាន់ប្តូរទេ។ សូមចុច «ប្តូរ PIN» ម្តងទៀត',
    failed: 'ប្តូរ PIN មិនបានទេ — PIN បច្ចុប្បន្ននៅប្រើដដែល។ សូមចុច «ប្តូរ PIN» ម្តងទៀត'
};

let changeSession: ChangeSession | null = null;
let changeInFlight = false;

function clearChangeFields() {
    setFieldValue('changePinNewInput', '');
    setFieldValue('changePinConfirmInput', '');
}

export function resetChangePin() {
    changeSession = null;
    viewState.changePinError = '';
    viewState.changePinBusy = false;
    clearChangeFields();
}

export function drawerChangePinFlow() {
    drawerAction(function () {
        if (!safeStoreGet(appLocalStore, PIN_HASH_KEY)) {
            refreshAppLockUi();
            showToast('ℹ️ ឧបករណ៍នេះមិនទាន់មាន PIN — PIN ត្រូវកំណត់ពេលប្រើមុខងារដែលការពារដោយ PIN ជាលើកដំបូង');
            return;
        }
        requestPinBeforeConfig(openChangePinModal, 'changePin');
    });
}

export function openChangePinModal(pin?: unknown) {
    const savedHash = safeStoreGet(appLocalStore, PIN_HASH_KEY);
    if (!savedHash || typeof pin !== 'string' || !pin) return;
    changeSession = { savedHash, oldKey: deriveLookupSecretKey(pin), oldSheetKey: deriveSheetImportKey(pin), openedAt: Date.now() };
    viewState.changePinError = '';
    viewState.changePinBusy = false;
    clearChangeFields();
    openModalHelper('changePinModal');
    if (!isMobileDevice()) focusField('changePinNewInput');
}

function endChangePin() {
    resetChangePin();
    closeModal('changePinModal');
}

export function cancelChangePinFlow() {
    if (changeInFlight) return;
    endChangePin();
}

function changeProblem(text: string, field: 'changePinNewInput' | 'changePinConfirmInput') {
    viewState.changePinError = text;
    focusField(field);
}

async function resealFields(raw: string | null, fields: string[], oldKey: CryptoKey, newKey: CryptoKey): Promise<string | null> {
    if (!raw) return raw;
    let parsed;
    try { parsed = JSON.parse(raw); } catch (e) { return raw; }
    if (!parsed || typeof parsed !== 'object') return raw;
    let changed = false;
    for (const field of fields) {
        const sealed = parsed[field];
        if (!sealed || !Array.isArray(sealed.iv) || !Array.isArray(sealed.data)) continue;
        let plain: ArrayBuffer;
        try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(sealed.iv) }, oldKey, new Uint8Array(sealed.data)); }
        catch (e) { continue; }
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, newKey, plain);
        parsed[field] = { iv: Array.from(iv), data: Array.from(new Uint8Array(data)) };
        changed = true;
    }
    return changed ? JSON.stringify(parsed) : raw;
}

function writeRaw(key: string, value: string | null) {
    if (value === null) must(appLocalStore, 'appLocalStore').removeItem(key);
    else must(appLocalStore, 'appLocalStore').setItem(key, value);
}

async function revertSignJobs(pairs: SignReseal[]) {
    try { await commitSignJobReseal(pairs, false); } catch (e) { quietFailure('pin-change', e); }
}

async function changeSecurityPin(session: ChangeSession, newPin: string, isCurrent: () => boolean): Promise<ChangeOutcome> {
    if (!appLocalStore) return 'failed';
    const [newHash, newKey, newSheetKey, oldKey, oldSheetKey] = await Promise.all([
        hashPin(newPin), deriveLookupSecretKey(newPin), deriveSheetImportKey(newPin), session.oldKey, session.oldSheetKey
    ]);
    if (!isCurrent()) return 'changed';
    if (!newHash || !newKey || !newSheetKey || !oldKey || !oldSheetKey) return 'failed';
    if (newHash === session.savedHash) return 'same';
    if (safeStoreGet(appLocalStore, PIN_HASH_KEY) !== session.savedHash) return 'changed';
    if (!signOutboxActivity.idle()) return 'busy';
    const heldKey = securityState.lookupSecretKey;
    let forgotten = false;
    const release = () => {
        if (!isCurrent() || securityState.lookupSecretKey !== null) return;
        securityState.lookupSecretKey = heldKey;
        if (forgotten && heldKey) void rememberLookupSecretKey(heldKey).catch(quietly('pin-change'));
    };
    securityState.lookupSecretKey = null;
    const lookupRaw = safeStoreGet(appLocalStore, LOOKUP_CONFIG_KEY);
    const sheetRaw = safeStoreGet(appLocalStore, SHEET_IMPORT_STORE_KEY);
    const untouched = () => isCurrent() && safeStoreGet(appLocalStore, LOOKUP_CONFIG_KEY) === lookupRaw
        && safeStoreGet(appLocalStore, SHEET_IMPORT_STORE_KEY) === sheetRaw && safeStoreGet(appLocalStore, PIN_HASH_KEY) === session.savedHash;
    let pairs: SignReseal[];
    let nextLookup: string | null;
    let nextSheet: string | null;
    try {
        nextLookup = await resealFields(lookupRaw, LOOKUP_SEALED_FIELDS, oldKey, newKey);
        nextSheet = await resealFields(sheetRaw, SHEET_SEALED_FIELDS, oldSheetKey, newSheetKey);
        const prepared = await prepareSignJobReseal(oldKey, newKey, Date.now());
        if (prepared === 'busy') { release(); return 'busy'; }
        pairs = prepared;
    } catch (e) {
        release();
        return 'failed';
    }
    if (!untouched()) { release(); return 'changed'; }
    forgotten = true;
    await forgetStoredLookupSecretKey();
    try {
        if (!await commitSignJobReseal(pairs, true)) { release(); return 'changed'; }
    } catch (e) {
        release();
        return 'failed';
    }
    if (!untouched()) {
        await revertSignJobs(pairs);
        release();
        return 'changed';
    }
    const written: [string, string | null][] = [];
    try {
        if (nextLookup !== lookupRaw) { written.push([LOOKUP_CONFIG_KEY, lookupRaw]); writeRaw(LOOKUP_CONFIG_KEY, nextLookup); }
        if (nextSheet !== sheetRaw) { written.push([SHEET_IMPORT_STORE_KEY, sheetRaw]); writeRaw(SHEET_IMPORT_STORE_KEY, nextSheet); }
        written.push([PIN_HASH_KEY, session.savedHash]);
        writeRaw(PIN_HASH_KEY, newHash);
    } catch (e) {
        for (const [key, value] of written.reverse()) { try { writeRaw(key, value); } catch (_) { quietFailure('pin-change', _); } }
        await revertSignJobs(pairs);
        release();
        return 'failed';
    }
    safeStoreRemove(appLocalStore, 'zoew_pin_fail_count');
    safeStoreRemove(appLocalStore, 'zoew_pin_lockout_until');
    invalidateLookupKeyRestore();
    securityState.lookupSecretKey = newKey;
    if (sheetImportState.sheetImportKey) sheetImportState.sheetImportKey = newSheetKey;
    clearBiometricRecord();
    refreshBiometricUi();
    refreshAppLockUi();
    void catchUpSignJobs(oldKey, newKey);
    await rememberLookupSecretKey(newKey);
    void signOutboxActivity.refresh().catch(quietly('pin-change'));
    return 'ok';
}

async function catchUpSignJobs(oldKey: CryptoKey, newKey: CryptoKey) {
    try {
        const late = await prepareSignJobReseal(oldKey, newKey, Date.now());
        if (late !== 'busy' && late.length) await commitSignJobReseal(late, true);
    } catch (e) { quietFailure('pin-change', e); }
}

export async function saveChangedSecurityPin(event?: { preventDefault?(): void } | null) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    const session = changeSession;
    if (!session || changeInFlight || !modalIsOpen('changePinModal')) return;
    if (elapsedSince(session.openedAt) > PIN_CHANGE_SESSION_MS) {
        cancelChangePinFlow();
        showToast('⏳ ការផ្ទៀង PIN ផុតពេលហើយ — សូមចុច «🔑 ប្តូរ PIN» ហើយវាយ PIN បច្ចុប្បន្នម្តងទៀត');
        return;
    }
    const pinVal = fieldValue('changePinNewInput').trim();
    const confirmVal = fieldValue('changePinConfirmInput').trim();
    if (!pinVal) {
        changeProblem('សូមវាយ PIN ថ្មី (យ៉ាងតិច ៦ ខ្ទង់)', 'changePinNewInput');
        return;
    }
    if (!/^[0-9]+$/.test(pinVal)) {
        changeProblem('PIN ប្រើតែលេខ 0-9 (មិនមែនអក្សរ ឬលេខខ្មែរ)', 'changePinNewInput');
        return;
    }
    if (pinVal.length < PIN_MIN_LENGTH) {
        changeProblem('PIN ត្រូវមានយ៉ាងតិច ៦ ខ្ទង់ ដើម្បីសុវត្ថិភាព', 'changePinNewInput');
        return;
    }
    if (!confirmVal) {
        viewState.changePinError = '';
        focusField('changePinConfirmInput');
        return;
    }
    if (confirmVal !== pinVal) {
        setFieldValue('changePinConfirmInput', '');
        changeProblem('PIN ទាំង ២ មិនដូចគ្នា — សូមវាយ PIN ដដែលម្តងទៀត', 'changePinConfirmInput');
        return;
    }
    const isCurrent = () => changeSession === session;
    const biometricWasOn = isBiometricEnabled();
    viewState.changePinError = '';
    viewState.changePinBusy = true;
    changeInFlight = true;
    let outcome: ChangeOutcome;
    try {
        outcome = await changeSecurityPin(session, pinVal, isCurrent);
    } catch (e) {
        outcome = 'failed';
    } finally {
        changeInFlight = false;
        if (isCurrent()) viewState.changePinBusy = false;
    }
    if (outcome === 'ok') {
        changeSession = null;
        clearChangeFields();
        closeModal('changePinModal');
        showToast(biometricWasOn
            ? '✅ បានប្តូរ PIN រួចរាល់! ការចូលដោយក្រយៅដៃ ឬមុខត្រូវបិទ — សូមបើកវាម្តងទៀតដោយ PIN ថ្មី'
            : '✅ បានប្តូរ PIN រួចរាល់!');
        return;
    }
    if (!isCurrent()) return;
    if (outcome === 'same') {
        setFieldValue('changePinConfirmInput', '');
        changeProblem(CHANGE_OUTCOME_TEXT.same, 'changePinNewInput');
        return;
    }
    viewState.changePinError = CHANGE_OUTCOME_TEXT[outcome];
}

export function listenPinHashChanges(scope: LifecycleScope): void {
    scope.listen(window, 'storage', (event: StorageEvent) => {
        if (event.key !== PIN_HASH_KEY && event.key !== null) return;
        if (event.key === PIN_HASH_KEY && event.oldValue === event.newValue) return;
        invalidateLookupKeyRestore();
        securityState.lookupSecretKey = null;
        sheetImportState.sheetImportKey = null;
        if (changeSession) endChangePin();
        refreshBiometricUi();
        refreshAppLockUi();
    });
}
