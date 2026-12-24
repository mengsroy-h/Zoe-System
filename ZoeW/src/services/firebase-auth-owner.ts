import { appSessionStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { LOGIN_TAB_ONLY_KEY } from '../core/storage-keys';

const AUTH_STORAGE_DB = 'firebaseLocalStorageDb';
const AUTH_STORAGE_ROWS = 'firebaseLocalStorage';
const AUTH_STORAGE_TRIAL_KEY = '__sak';

export const AUTH_STORAGE_CEILING_MS = 2000;

function askAuthStorage(mode: IDBTransactionMode): Promise<'works' | 'refused' | 'silent'> {
    return new Promise((resolve) => {
        setTimeout(() => resolve('silent'), AUTH_STORAGE_CEILING_MS);
        try {
            const open = indexedDB.open(AUTH_STORAGE_DB);
            open.onupgradeneeded = () => open.transaction?.abort();
            open.onerror = (event) => {
                event.preventDefault();
                resolve('refused');
            };
            open.onsuccess = () => {
                const db = open.result;
                const answered = (state) => {
                    db.close();
                    resolve(state);
                };
                try {
                    const rows = db.transaction(AUTH_STORAGE_ROWS, mode).objectStore(AUTH_STORAGE_ROWS);
                    const asked = mode === 'readwrite' ? rows.put({ fbase_key: AUTH_STORAGE_TRIAL_KEY, value: '1' }) : rows.count();
                    asked.onsuccess = () => {
                        if (mode === 'readwrite') rows.delete(AUTH_STORAGE_TRIAL_KEY);
                        answered('works');
                    };
                    asked.onerror = () => answered('refused');
                } catch (e) { answered('refused'); }
            };
        } catch (e) { resolve('refused'); }
    });
}

export async function authStorageAnswers(): Promise<boolean> {
    return await askAuthStorage('readonly') !== 'silent';
}

export function withFirebaseAuthOwnership(sdk) {
    if (!sdk || typeof sdk.beforeAuthStateChanged !== 'function' || sdk.__authOwnershipResolved) return sdk;
    const owners = new WeakMap();
    const ownerFor = (auth) => {
        let owner = owners.get(auth);
        if (!owner) { owner = { generation: 0, tail: Promise.resolve(), tabOnly: safeStoreGet(appSessionStore, LOGIN_TAB_ONLY_KEY) !== null }; owners.set(auth, owner); }
        return owner as { generation: number; tail: Promise<void>; tabOnly: boolean };
    };
    const ended = () => Object.assign(new Error('Authentication operation ended'), { code: 'auth/session-ended' });
    return Object.assign({}, sdk, {
        __authOwnershipResolved: true,
        async setPersistence(auth, persistence) {
            const owner = ownerFor(auth);
            const tabOnly = persistence === sdk.browserSessionPersistence;
            if (!tabOnly && !owner.tabOnly) return;
            const shared = !tabOnly && sdk.indexedDBLocalPersistence && await askAuthStorage('readwrite') === 'works';
            await sdk.setPersistence(auth, shared ? sdk.indexedDBLocalPersistence : persistence);
            owner.tabOnly = tabOnly;
            if (tabOnly) safeStoreSet(appSessionStore, LOGIN_TAB_ONLY_KEY, '1');
            else safeStoreRemove(appSessionStore, LOGIN_TAB_ONLY_KEY);
        },
        signInWithEmailAndPassword(auth, email, password) {
            const owner = ownerFor(auth);
            const epoch = ++owner.generation;
            const task = owner.tail.then(async () => {
                if (epoch !== owner.generation) throw ended();
                const off = sdk.beforeAuthStateChanged(auth, (user) => {
                    if (user && epoch !== owner.generation) throw ended();
                });
                try {
                    return await sdk.signInWithEmailAndPassword(auth, email, password);
                } finally {
                    off();
                }
            });
            owner.tail = task.then(() => {}, () => {});
            return task;
        },
        signOut(auth) {
            ownerFor(auth).generation++;
            return sdk.signOut(auth);
        }
    });
}
