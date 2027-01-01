import { must } from '../core/check';
import { quietly } from '../core/quiet';
import { appLocalStore } from '../core/storage';
import { BIOMETRIC_STORAGE_KEY } from '../core/storage-keys';
import { viewState } from '../core/view-state';
import { isNativeApp } from '../platform/native';

export type BiometricRecord = { mode: string; credentialId: string; wrapped: { iv: string; data: string } };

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

export function refreshBiometricUi() {
    const enabled = isBiometricEnabled();
    viewState.biometricToggleText = enabled ? 'បើក' : 'បិទ';
    viewState.biometricToggleOn = enabled;
    viewState.pinBiometricVisible = enabled;
}
