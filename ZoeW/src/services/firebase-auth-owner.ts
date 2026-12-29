import { appSessionStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { LOGIN_TAB_ONLY_KEY } from '../core/storage-keys';
import type { BackendAuth, BackendPersistence, BackendSdk, BackendUser, CaughtFailure } from './backend-types';
import { quietFailure, quietly } from '../core/quiet';
import { must } from '../core/check';

type FirebaseAuthSdk = BackendSdk & { readonly __authOwnershipResolved?: boolean; readonly indexedDBLocalPersistence?: BackendPersistence };
type AuthOwner = { generation: number; tail: Promise<void>; tabOnly: boolean };

const AUTH_STORAGE_DB = 'firebaseLocalStorageDb';
const AUTH_STORAGE_ROWS = 'firebaseLocalStorage';
const AUTH_STORAGE_TRIAL_KEY = '__sak';

export const AUTH_STORAGE_CEILING_MS = 2000;

const CREDENTIAL_TEXT = 'អ៊ីមែល ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ';
const UNREACHABLE_TEXT = 'ភ្ជាប់ Server មិនបានទេ — សូមពិនិត្យអ៊ីនធឺណិត ហើយសាកម្តងទៀត';
const SESSION_MOVED_TEXT = 'វគ្គក្នុងឧបករណ៍នេះបានប្រែប្រួល — សូមចូលប្រព័ន្ធម្ដងទៀត។';
const SIGN_IN_FAILURE_TEXT: Record<string, string> = {
    'auth/invalid-credential': CREDENTIAL_TEXT,
    'auth/wrong-password': CREDENTIAL_TEXT,
    'auth/user-not-found': CREDENTIAL_TEXT,
    'auth/invalid-email': 'អ៊ីមែលសរសេរមិនត្រឹមត្រូវ — សូមពិនិត្យអក្សរ ហើយសាកម្តងទៀត',
    'auth/user-disabled': 'គណនីនេះត្រូវបានបិទ — សូមទាក់ទងអ្នកលក់',
    'auth/too-many-requests': 'ព្យាយាមញឹកពេក — សូមរង់ចាំបន្តិច ហើយសាកម្តងទៀត',
    'auth/network-request-failed': UNREACHABLE_TEXT,
    'auth/timeout': UNREACHABLE_TEXT,
    'auth/login-blocked': SESSION_MOVED_TEXT
};

function signInFailure(error: CaughtFailure) {
    const code = String((error && error.code) || '');
    return Object.assign(new Error(SIGN_IN_FAILURE_TEXT[code] || 'សូមសាកម្តងទៀត' + (code ? ' (' + code + ')' : '')), { code });
}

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
                const answered = (state: 'works' | 'refused') => {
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

function dropSignedOutUser(authInstance: BackendAuth | null | undefined, user: (BackendUser & { _stopProactiveRefresh?: () => void }) | null) {
    if (!authInstance || !user || authInstance.currentUser !== user) return;
    try {
        if (typeof user._stopProactiveRefresh === 'function') user._stopProactiveRefresh();
        authInstance.currentUser = null;
    } catch (e) { quietFailure('firebase-auth-owner', e); }
}

export function withFirebaseAuthOwnership<Sdk extends FirebaseAuthSdk | null | undefined>(sdk: Sdk): Sdk {
    if (!sdk || typeof sdk.beforeAuthStateChanged !== 'function' || sdk.__authOwnershipResolved) return sdk;
    const owners = new WeakMap<BackendAuth, AuthOwner>();
    const ownerFor = (auth: BackendAuth) => {
        let owner = owners.get(auth);
        if (!owner) { owner = { generation: 0, tail: Promise.resolve(), tabOnly: safeStoreGet(appSessionStore, LOGIN_TAB_ONLY_KEY) !== null }; owners.set(auth, owner); }
        return owner;
    };
    const ended = () => Object.assign(new Error(SESSION_MOVED_TEXT), { code: 'auth/session-ended' });
    return Object.assign({}, sdk, {
        __authOwnershipResolved: true,
        async setPersistence(auth: BackendAuth, persistence: BackendPersistence) {
            const owner = ownerFor(auth);
            const tabOnly = persistence === sdk.browserSessionPersistence;
            if (!tabOnly && !owner.tabOnly) return;
            const shared = !tabOnly && sdk.indexedDBLocalPersistence && await askAuthStorage('readwrite') === 'works';
            try { await sdk.setPersistence(auth, shared ? sdk.indexedDBLocalPersistence : persistence); }
            catch (error) { throw signInFailure(error as CaughtFailure); }
            owner.tabOnly = tabOnly;
            if (tabOnly) safeStoreSet(appSessionStore, LOGIN_TAB_ONLY_KEY, '1');
            else safeStoreRemove(appSessionStore, LOGIN_TAB_ONLY_KEY);
        },
        signInWithEmailAndPassword(auth: BackendAuth, email: string, password: string) {
            const owner = ownerFor(auth);
            const epoch = ++owner.generation;
            const task = owner.tail.then(async () => {
                if (epoch !== owner.generation) throw ended();
                const off = must(sdk.beforeAuthStateChanged, 'beforeAuthStateChanged').call(sdk, auth, (user) => {
                    if (user && epoch !== owner.generation) throw ended();
                });
                try {
                    return await sdk.signInWithEmailAndPassword(auth, email, password);
                } catch (error) {
                    throw signInFailure(error as CaughtFailure);
                } finally {
                    off();
                }
            });
            owner.tail = task.then(() => {}, quietly('firebase-auth-owner'));
            return task;
        },
        signOut(auth: BackendAuth) {
            ownerFor(auth).generation++;
            const user = auth.currentUser;
            const task = sdk.signOut(auth);
            dropSignedOutUser(auth, user);
            return task;
        }
    });
}
