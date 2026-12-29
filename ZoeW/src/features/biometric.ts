import { viewState } from '../core/view-state';
import { securityState } from '../core/state';
import { appLocalStore, safeStoreGet } from '../core/storage';
import { BIOMETRIC_STORAGE_KEY } from '../core/storage-keys';
import { capturePinFlow, completePinUnlock, requestPinBeforeConfig } from './pin';
import { verifyStoredPin } from '../services/crypto';
import { askInApp } from '../ui/ask';
import { showToast } from '../ui/toast';
import { isNativeApp } from '../platform/native';
import { endAppLockExcuse, noteAppLockExcuse } from '../services/app-lock-state';
import { quietly } from '../core/quiet';
import { must } from '../core/check';
export type BiometricRecord = { mode: string; credentialId: string; wrapped: { iv: string; data: string } };
type PrfResults = { prf?: { enabled?: boolean; results?: { first?: BufferSource | null } | null } | null } | null | undefined;

export const BIOMETRIC_PRF_SALT = 'zoew-biometric-pin-wrap-v1';

export function bytesToB64(buf: ArrayBuffer | Uint8Array) {
    const bytes = new Uint8Array(buf);
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return btoa(out);
}

export function b64ToBytes(b64: string) {
    const raw = atob(b64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
}

export function readBiometricRecord(): BiometricRecord | null {
    try {
        const raw = must(appLocalStore, 'appLocalStore').getItem(BIOMETRIC_STORAGE_KEY);
        if (!raw) return null;
        const rec = JSON.parse(raw);
        if (!rec || typeof rec.credentialId !== 'string' || !rec.credentialId) return null;
        if (rec.mode !== 'prf' && rec.mode !== 'native') return null;
        if (!rec.wrapped || typeof rec.wrapped.iv !== 'string' || typeof rec.wrapped.data !== 'string') return null;
        return rec;
    } catch (e) {
        return null;
    }
}

export function writeBiometricRecord(rec: BiometricRecord) {
    try {
        must(appLocalStore, 'appLocalStore').setItem(BIOMETRIC_STORAGE_KEY, JSON.stringify(rec));
        return true;
    } catch (e) {
        return false;
    }
}

export function clearBiometricRecord() {
    try {
        must(appLocalStore, 'appLocalStore').removeItem(BIOMETRIC_STORAGE_KEY);
        if (isNativeApp()) import('../platform/native-biometric').then((m) => m.nativeForgetPin(), quietly('biometric'));
        return true;
    } catch (e) {
        return false;
    }
}

export function isBiometricEnabled() {
    return !!readBiometricRecord();
}

export async function biometricPlatformAvailable() {
    if (isNativeApp()) return import('../platform/native-biometric').then((m) => m.nativeBiometricAvailable(), () => false);
    try {
        if (!window.isSecureContext) return false;
        if (!window.PublicKeyCredential || !navigator.credentials) return false;
        if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return false;
        return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch (e) {
        return false;
    }
}

export async function wrapPinWithRawKey(pin: string, rawKey: Uint8Array<ArrayBuffer>) {
    const key = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(pin));
    return { iv: bytesToB64(iv), data: bytesToB64(cipher) };
}

export async function unwrapPinWithRawKey(wrapped: BiometricRecord['wrapped'], rawKey: Uint8Array<ArrayBuffer>) {
    try {
        const key = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['decrypt']);
        const plain = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: b64ToBytes(wrapped.iv) },
            key,
            b64ToBytes(wrapped.data)
        );
        return new TextDecoder().decode(plain);
    } catch (e) {
        return '';
    }
}

export function biometricPrfFirst(results: PrfResults) {
    const first = results && results.prf && results.prf.results && results.prf.results.first;
    return first ? new Uint8Array(first as ArrayBuffer) : null;
}

export async function biometricPrfEval(credentialId: string) {
    const assertion = await navigator.credentials.get({
        publicKey: {
            challenge: crypto.getRandomValues(new Uint8Array(32)),
            rpId: window.location.hostname,
            allowCredentials: [{ type: 'public-key', id: b64ToBytes(credentialId), transports: ['internal'] }],
            userVerification: 'required',
            timeout: 60000,
            extensions: { prf: { eval: { first: new TextEncoder().encode(BIOMETRIC_PRF_SALT) } } }
        }
    });
    return biometricPrfFirst(assertion && (assertion as PublicKeyCredential).getClientExtensionResults());
}

export async function biometricPrfBytes(credentialId: string) {
    try {
        return await biometricPrfEval(credentialId);
    } catch (e) {
        return null;
    }
}

export async function enrollBiometricRecord(pin: string): Promise<BiometricRecord | null> {
    if (isNativeApp()) {
        const nativeBiometric = await import('../platform/native-biometric');
        await nativeBiometric.nativeStorePin(pin);
        return { mode: 'native', credentialId: nativeBiometric.NATIVE_BIOMETRIC_SERVER, wrapped: { iv: '', data: '' } };
    }
    const credential = await navigator.credentials.create({
        publicKey: {
            challenge: crypto.getRandomValues(new Uint8Array(32)),
            rp: { name: 'ZoeW', id: window.location.hostname },
            user: {
                id: crypto.getRandomValues(new Uint8Array(16)),
                name: 'zoew-device',
                displayName: 'ZoeW'
            },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
            authenticatorSelection: {
                authenticatorAttachment: 'platform',
                userVerification: 'required',
                residentKey: 'required',
                requireResidentKey: true
            },
            timeout: 60000,
            attestation: 'none',
            extensions: { prf: { eval: { first: new TextEncoder().encode(BIOMETRIC_PRF_SALT) } } }
        }
    });
    if (!credential) return null;
    const credentialId = bytesToB64((credential as PublicKeyCredential).rawId);
    let ext: NonNullable<PrfResults> = {};
    try {
        ext = (credential as PublicKeyCredential).getClientExtensionResults() || {};
    } catch (e) {
        ext = {};
    }
    if (!ext.prf || ext.prf.enabled === false) return null;
    const rawKey = biometricPrfFirst(ext) || await biometricPrfEval(credentialId);
    if (!rawKey) return null;
    return { mode: 'prf', credentialId, wrapped: await wrapPinWithRawKey(pin, rawKey) };
}

export async function biometricUnlockPin() {
    const rec = readBiometricRecord();
    if (!rec) return '';
    const excuse = noteAppLockExcuse();
    try {
        if (rec.mode === 'native') {
            const result = await (await import('../platform/native-biometric')).nativeUnlockPin();
            if (result.status === 'ok') return result.pin;
            if (result.status === 'invalidated') {
                clearBiometricRecord();
                refreshBiometricUi();
                showToast('⚠️ ក្រយៅដៃ/មុខក្នុងទូរស័ព្ទត្រូវបានប្តូរ ➜ ការចងចាស់លែងប្រើបាន! សូមវាយ PIN រួចបើកវាឡើងវិញក្នុងម៉ឺនុយការកំណត់។');
            }
            return '';
        }
        const rawKey = await biometricPrfBytes(rec.credentialId);
        if (!rawKey) return '';
        return await unwrapPinWithRawKey(rec.wrapped, rawKey);
    } finally {
        endAppLockExcuse(excuse);
    }
}

export function setBiometricLabel(target: string, busy: boolean) {
    if (target === 'pin') viewState.pinBiometricBusy = !!busy;
}

export function setBiometricBusy(busy: boolean) {
    setBiometricLabel('pin', busy);
}

export function refreshBiometricUi() {
    const enabled = isBiometricEnabled();
    viewState.biometricToggleText = enabled ? 'បើក' : 'បិទ';
    viewState.biometricToggleOn = enabled;
    viewState.pinBiometricVisible = enabled;
}

export async function runBiometricUnlock() {
    if (securityState.biometricUnlockInFlight || securityState.isVerifyingPin) return false;
    if (!isBiometricEnabled()) return false;
    const isCurrent = capturePinFlow();
    if (!isCurrent()) return false;
    const savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash');
    const lockoutUntil = parseInt(safeStoreGet(appLocalStore, 'zoew_pin_lockout_until') || '0');
    if (lockoutUntil && Date.now() < lockoutUntil) {
        const secondsLeft = Math.ceil((lockoutUntil - Date.now()) / 1000);
        showToast(`⚠️ បញ្ចូល PIN ខុសច្រើនដងពេក! សូមរង់ចាំ ${secondsLeft} វិនាទី។`);
        return false;
    }
    securityState.biometricUnlockInFlight = true;
    setBiometricBusy(true);
    try {
        const pin = await biometricUnlockPin();
        if (!pin || !isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
        if (!savedPin || !(await verifyStoredPin(pin, savedPin))) {
            if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
            clearBiometricRecord();
            refreshBiometricUi();
            showToast('⚠️ ការចងក្រយៅដៃ/មុខលែងត្រូវនឹង PIN បច្ចុប្បន្នទេ! សូមបើកវាឡើងវិញក្នុងម៉ឺនុយការកំណត់។');
            return false;
        }
        return await completePinUnlock(pin, isCurrent, savedPin);
    } catch (e) {
        return false;
    } finally {
        securityState.biometricUnlockInFlight = false;
        setBiometricBusy(false);
    }
}

export async function startBiometricEnrollment(verifiedPin?: string) {
    if (securityState.biometricUnlockInFlight) return;
    if (!verifiedPin) {
        alert('មិនអាចបើកបានទេ! សូមវាយលេខកូដ PIN ម្តងទៀត។');
        return;
    }
    if (!(await biometricPlatformAvailable())) {
        alert(isNativeApp()
            ? 'ទូរស័ព្ទនេះមិនទាន់បើកក្រយៅដៃ ឬមុខទេ។ សូមកំណត់វាក្នុង Settings របស់ Android ជាមុនសិន រួចសាកម្តងទៀត។'
            : 'ឧបករណ៍នេះមិនគាំទ្រការស្កេនក្រយៅដៃ ឬមុខទេ។ ត្រូវការ iPhone/iPad (Safari) ឬ Android (Chrome) ដែលបានបើក Face ID / Touch ID / ក្រយៅដៃរួច ហើយបើកគេហទំព័រតាម HTTPS។');
        return;
    }
    securityState.biometricUnlockInFlight = true;
    const excuse = noteAppLockExcuse();
    try {
        const rec = await enrollBiometricRecord(verifiedPin);
        if (!rec) {
            showToast('❌ មិនអាចចងក្រយៅដៃ ឬមុខបានទេ — ឧបករណ៍ ឬកម្មវិធីរុករកនេះមិនគាំទ្រការការពារ PIN ដោយជីវមាត្រ (WebAuthn PRF) ➜ សូមប្រើ PIN ជំនួស។ លើ Android ៖ រក្សា passkey ក្នុង Google Password Manager ឬប្រើ App ZoeW សម្រាប់ Android។');
            return;
        }
        if (!writeBiometricRecord(rec)) {
            showToast('❌ អង្គចងចាំឧបករណ៍ពេញ! មិនអាចរក្សាទុកបានទេ។');
            return;
        }
        refreshBiometricUi();
        showToast('✅ បើករួច! លើកក្រោយស្កេនក្រយៅដៃ ឬមុខ ជំនួសការវាយ PIN។');
    } catch (e) {
        showToast('❌ បានបោះបង់ ឬមិនអាចចងក្រយៅដៃ ឬមុខបានទេ!');
    } finally {
        endAppLockExcuse(excuse);
        securityState.biometricUnlockInFlight = false;
    }
}

export async function toggleBiometricUnlock() {
    if (isBiometricEnabled()) {
        if (!await askInApp('បិទការចូលដោយក្រយៅដៃ ឬមុខ?\n\nអ្នកនឹងត្រូវវាយលេខកូដ PIN ដូចមុនវិញ។', '🔒 បិទ', isBiometricEnabled)) return;
        if (!clearBiometricRecord()) {
            showToast('❌ មិនអាចបិទការចូលដោយក្រយៅដៃ ឬមុខបានទេ — ការកំណត់នៅដដែល។');
            return;
        }
        refreshBiometricUi();
        showToast('✅ បានបិទការចូលដោយក្រយៅដៃ ឬមុខ។');
        return;
    }
    requestPinBeforeConfig(startBiometricEnrollment, 'biometric');
}

export async function initBiometricUi() {
    refreshBiometricUi();
    const supported = await biometricPlatformAvailable();
    viewState.biometricUnsupported = !supported;
    if (!supported && !isBiometricEnabled()) viewState.biometricToggleText = 'មិនគាំទ្រ';
}
