import { firebaseState, securityState } from '../core/state';
import { LOOKUP_KEY_DB_NAME } from '../core/storage-keys';
import { appLocalStore, safeStoreGet } from '../core/storage';
import { openIdbStore } from '../core/idb-store';
import { appLockShouldArm, appLockUnlockedThisSession } from './app-lock-state';
import { quietFailure } from '../core/quiet';
import { fieldsOf } from '../core/check';

export async function hashPin(pin: string) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(pin), { name: 'PBKDF2' }, false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: enc.encode('zoeadmin_pin_verify_v2'), iterations: 150000, hash: 'SHA-256' },
        keyMaterial,
        256
    );
    return 'pbkdf2:' + Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyStoredPin(enteredPin: string, savedHash: string | null | undefined) {
    if (!savedHash) return false;
    return (await hashPin(enteredPin)) === savedHash;
}

export async function deriveLookupSecretKey(pin: string) {
    try {
        const enc = new TextEncoder();
        const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(pin), { name: 'PBKDF2' }, false, ['deriveKey']);
        return await crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: enc.encode('zoeadmin_lookup_api_secret_v1'), iterations: 150000, hash: 'SHA-256' },
            keyMaterial,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
    } catch (e) {
        return null;
    }
}

export const LOOKUP_KEY_STORE = 'k';

export const LOOKUP_KEY_ID = 'lookupSecretKey';

export const LOOKUP_KEY_DB_TIMEOUT_MS = 3000;

export function lookupKeyDbFactory() {
    try {
        return window.indexedDB || null;
    } catch (e) {
        return null;
    }
}

export function lookupKeyDbDeadline(done: (value: null) => void) {
    try {
        setTimeout(() => done(null), LOOKUP_KEY_DB_TIMEOUT_MS);
        return true;
    } catch (e) {
        return false;
    }
}

export function openLookupKeyDb() {
    return openIdbStore(LOOKUP_KEY_DB_NAME, LOOKUP_KEY_STORE, lookupKeyDbFactory, lookupKeyDbDeadline);
}

export function lookupKeyDbRun(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest | null | undefined): Promise<unknown> {
    return new Promise((resolve) => {
        let settled = false;
        const done = (value: unknown) => { if (!settled) { settled = true; resolve(value); } };
        if (!lookupKeyDbDeadline(done)) { done(null); return; }
        openLookupKeyDb().then((db) => {
            if (!db) { done(null); return; }
            const finish = (value: unknown) => {
                try { db.close(); } catch (e) { quietFailure('crypto', e); }
                done(value);
            };
            try {
                const tx = db.transaction(LOOKUP_KEY_STORE, mode);
                const req = action(tx.objectStore(LOOKUP_KEY_STORE));
                tx.onabort = () => finish(null);
                tx.onerror = () => finish(null);
                if (!req) { tx.oncomplete = () => finish(true); return; }
                req.onsuccess = () => finish(req.result === undefined ? true : req.result);
                req.onerror = () => finish(null);
            } catch (e) {
                finish(null);
            }
        }, () => done(null));
    });
}

export function rememberLookupSecretKey(key: CryptoKey | null | undefined) {
    if (!key) return Promise.resolve(false);
    try {
        return lookupKeyDbRun('readwrite', (store) => store.put(key, LOOKUP_KEY_ID)).then((r) => r !== null, () => false);
    } catch (e) {
        return Promise.resolve(false);
    }
}

export function forgetStoredLookupSecretKey() {
    invalidateLookupKeyRestore();
    try {
        return lookupKeyDbRun('readwrite', (store) => store.delete(LOOKUP_KEY_ID)).then(() => true, () => false);
    } catch (e) {
        return Promise.resolve(false);
    }
}

let lookupKeyRestoreOwner: object | null = null;

export function invalidateLookupKeyRestore() {
    lookupKeyRestoreOwner = null;
}

export function restoreLookupSecretKey(allowInitialAuthRetry = false): Promise<boolean> {
    if (securityState.lookupSecretKey) return Promise.resolve(true);
    const generation = firebaseState.authGeneration;
    const initialAuth = firebaseState.auth;
    const initialUser = initialAuth?.currentUser;
    const priorKey = securityState.lookupSecretKey;
    const savedConfig = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    const initiallyUnlocked = appLockUnlockedThisSession();
    try {
        if (appLockShouldArm()) return Promise.resolve(false);
        const owner = {};
        lookupKeyRestoreOwner = owner;
        return lookupKeyDbRun('readonly', (store) => store.get(LOOKUP_KEY_ID)).then((stored) => {
            if (lookupKeyRestoreOwner !== owner || securityState.lookupSecretKey !== priorKey
                || securityState.appIsLocked || appLockShouldArm()
                || initialAuth && (firebaseState.auth !== initialAuth || initialAuth.currentUser !== initialUser)
                || safeStoreGet(appLocalStore, 'zoew_firebase_config') !== savedConfig) return false;
            if (firebaseState.authGeneration !== generation) {
                if (allowInitialAuthRetry && !initialAuth && savedConfig && firebaseState.auth?.currentUser
                    && initiallyUnlocked && appLockUnlockedThisSession()) return restoreLookupSecretKey();
                return false;
            }
            if (!stored || typeof stored !== 'object' || fieldsOf(stored).type !== 'secret') return false;
            securityState.lookupSecretKey = stored as CryptoKey;
            return true;
        }, () => false).finally(() => {
            if (lookupKeyRestoreOwner === owner) lookupKeyRestoreOwner = null;
        });
    } catch (e) {
        return Promise.resolve(false);
    }
}

export async function encryptLookupSecret(plainText: string | null | undefined) {
    if (!securityState.lookupSecretKey || !plainText) return null;
    try {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, securityState.lookupSecretKey, new TextEncoder().encode(plainText));
        return { iv: Array.from(iv), data: Array.from(new Uint8Array(cipherBuf)) };
    } catch (e) {
        return null;
    }
}

export type EncryptedSecret = { iv: number[]; data: number[] };

export async function decryptLookupSecret(encObj: { iv?: unknown; data?: unknown } | null | undefined) {
    if (!securityState.lookupSecretKey || !encObj || !Array.isArray(encObj.data) || !Array.isArray(encObj.iv)) return '';
    try {
        const iv = new Uint8Array(encObj.iv);
        const data = new Uint8Array(encObj.data);
        const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, securityState.lookupSecretKey, data);
        return new TextDecoder().decode(plainBuf);
    } catch (e) {
        return '';
    }
}
