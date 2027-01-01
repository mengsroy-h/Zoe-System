import { scheduleZtoStatusSweep } from '../core/app-calls';
import { securityState } from '../core/state';
import { appLocalStore, safeStoreGet, safeStoreRemove } from '../core/storage';
import { deriveLookupSecretKey, rememberLookupSecretKey } from '../services/crypto';
import { closeModal } from '../ui/modal';
import { openConfigModal } from './config-form';
import { capturePinFlow } from './pin-flow';
import { refreshZtoPalmSession } from './zto-palm-session';

async function keepLookupKeyInUse(key: CryptoKey | null) {
    const held = securityState.lookupSecretKey;
    try {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key as CryptoKey, await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, held as CryptoKey, iv));
        return held;
    } catch (e) {
        return key;
    }
}

export async function unlockLookupSecretForPin(pin: string, savedPin: string | null, isCurrent: () => boolean) {
    if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
    const key = await keepLookupKeyInUse(await deriveLookupSecretKey(pin));
    if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
    securityState.lookupSecretKey = key;
    await rememberLookupSecretKey(key);
    if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
    return true;
}

export async function completePinUnlock(pin: string, isCurrent = capturePinFlow(), savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash')) {
    if (!await unlockLookupSecretForPin(pin, savedPin, isCurrent)) return false;
    if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
    safeStoreRemove(appLocalStore, 'zoew_pin_fail_count');
    safeStoreRemove(appLocalStore, 'zoew_pin_lockout_until');
    closeModal('pinModal');
    scheduleZtoStatusSweep();
    refreshZtoPalmSession();
    (securityState.pinTargetAction || openConfigModal)(pin);
    return true;
}
