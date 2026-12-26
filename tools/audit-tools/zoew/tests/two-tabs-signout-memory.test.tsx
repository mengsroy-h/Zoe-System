/**
 * A896 ៖ ផ្ទាំង browser ២ ក្នុងហាងតែមួយ (វាស់ក្នុង browser ពិត ៖ qa lab twotabs) ៖
 * - ផ្ទាំង ១ ផុត ៤ ម៉ោង ➜ ផ្ទាំង ២ បិទវគ្គដែរ ⛔ ប៉ុន្តែមិនលុបឈ្មោះគណនី (និងពាក្យសម្ងាត់) ដែល App សន្យាបំពេញឲ្យ
 * - «ចាកចេញ» ឬ «ភ្លេច PIN» ➜ ឈ្មោះគណនីត្រូវបាត់ **មុន** ផ្ទាំង ២ ទទួលដំណឹង ⛔ ប្រអប់ចូលរបស់ផ្ទាំង ២ មិនបំពេញឈ្មោះអ្នកដែលទើបចាកចេញ
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../ZoeW/src/features/license', async (orig) => ({
    ...(await orig<typeof import('../../../../ZoeW/src/features/license')>()), proceedAfterLogin: vi.fn(async () => true)
}));

import { firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore, appSessionStore } from '../../../../ZoeW/src/core/storage';
import { modalIsOpen, registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { fieldValue, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { LoginModal } from '../../../../ZoeW/src/app/components/modals/LoginModal';
import { logoutApp, setupAuthListener } from '../../../../ZoeW/src/features/auth';
import { forgetAppLockPin } from '../../../../ZoeW/src/features/app-lock';
import { rememberLogin, rememberedLoginFor } from '../../../../ZoeW/src/features/login-memory';
import { createLocalLogoutIntentStore, localLogoutIntent, LOCAL_LOGOUT_INTENT_PREFIX } from '../../../../ZoeW/src/services/local-logout-intent';
import { mount, step, unmount } from './native/react-harness';

const LOGIN = 'staff@two-tabs.test';
const options = { databaseURL: 'https://two-tabs-shop.firebaseio.com' };
const SCOPE = 'fb:' + options.databaseURL;
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
let account: (user: any) => void;
let uid: string;
let turn = 0;

function otherTabSignsOut() {
    const own = new Map<string, string>();
    const session = { get length() { return own.size; }, key: (i: number) => [...own.keys()][i] ?? null, getItem: (k: string) => own.get(k) ?? null, setItem: (k: string, v: string) => { own.set(k, v); } };
    expect(createLocalLogoutIntentStore(appLocalStore, session).note(SCOPE, uid)).toBe(true);
    const key = Array.from({ length: appLocalStore.length }, (_, i) => String(appLocalStore.key(i))).find((k) => k.startsWith(LOCAL_LOGOUT_INTENT_PREFIX) && k.includes(uid) && !k.endsWith(':ack'))!;
    step(() => { window.dispatchEvent(new StorageEvent('storage', { key, oldValue: null, newValue: appLocalStore.getItem(key), storageArea: appLocalStore })); });
}
function arrives() {
    const user = { uid };
    (firebaseState.auth as any).currentUser = user;
    step(() => { account(user); });
    firebaseState.sessionExpiryCheck = 'live';
}
/** អ្វីដែលផ្ទាំងផ្សេងអាចអាន នៅវិនាទីដែលវាទទួលដំណឹងថាបានចាកចេញ */
function rememberedWhenOtherTabsLearn() {
    const seen: string[] = [];
    const real = localLogoutIntent.note;
    vi.spyOn(localLogoutIntent, 'note').mockImplementation((scope, who) => { seen.push(rememberedLoginFor(SCOPE)); return real(scope, who); });
    return seen;
}

beforeEach(() => {
    vi.useFakeTimers();
    registerModalMeta('loginModal', { noDismiss: true });
    uid = 'two-tabs-staff-' + (++turn);
    appLocalStore.clear(); appSessionStore.clear();
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    Object.assign(uiState, { toasts: [], modalDisplay: {}, modalStack: [], isModalOpen: false });
    Object.assign(firebaseState, { firebaseConfig: options, db: { app: { options } }, auth: { currentUser: null, app: { options } }, isInitializingFirebase: false, isDatabaseInitialized: false,
        serverClockTrusted: true, sessionExpiryCheck: 'live', authUnsubscribe: null, authRecoveryTimeout: null, authLoginOperation: null,
        fb: { signOut: vi.fn(async (auth: any) => { auth.currentUser = null; }), onAuthStateChanged: (_auth: any, listener: any) => { account = listener; return () => {}; } } });
    mount(<LoginModal />);
    setupAuthListener();
    rememberLogin(LOGIN, SCOPE);
    arrives();
    expect(rememberedLoginFor(SCOPE), 'លក្ខខណ្ឌមុន ៖ App ចងចាំឈ្មោះគណនី').toBe(LOGIN);
    expect(modalIsOpen('loginModal'), 'លក្ខខណ្ឌមុន ៖ បានចូលរួច').toBe(false);
});
afterEach(() => {
    unmount();
    firebaseState.authUnsubscribe?.();
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllTimers(); vi.useRealTimers();
    unregisterModalMeta('loginModal');
    Object.assign(firebaseState, { authUnsubscribe: null, isDatabaseInitialized: false, auth: null, db: null, fb: null });
    Object.assign(uiState, { toasts: [], modalDisplay: {}, modalStack: [], isModalOpen: false });
    appLocalStore.clear(); appSessionStore.clear();
});

describe('A896 ៖ ផ្ទាំង browser ២ និងឈ្មោះគណនីដែល App ចងចាំ', () => {
    it('⛔ ផ្ទាំងផ្សេងផុត ៤ ម៉ោង ➜ ផ្ទាំងនេះបិទវគ្គ · ឈ្មោះគណនីនៅចងចាំ និងបំពេញក្នុងប្រអប់ចូល', () => {
        setFieldValue('loginEmailInput', '');
        otherTabSignsOut();
        expect(modalIsOpen('loginModal')).toBe(true);
        expect(firebaseState.sessionExpiryCheck).toBe('signed-out');
        expect(rememberedLoginFor(SCOPE)).toBe(LOGIN);
        expect(fieldValue('loginEmailInput')).toBe(LOGIN);
    });

    it('⛔ «ចាកចេញ» ➜ ឈ្មោះគណនីបាត់មុនពេលផ្ទាំងផ្សេងទទួលដំណឹង', async () => {
        const seen = rememberedWhenOtherTabsLearn();
        step(() => { void logoutApp(); }); await settle();
        expect(seen).toEqual(['']);
        expect(rememberedLoginFor(SCOPE)).toBe('');
        expect(modalIsOpen('loginModal')).toBe(true);
    });

    it('ទិសផ្ទុយ ៖ ម៉ាស៊ីនគណនីមិនទាន់ផ្ទុក (គ្មានគណនីត្រូវចាកចេញ) ➜ ឈ្មោះគណនីនៅចងចាំ', async () => {
        (firebaseState as any).auth = null;
        step(() => { void logoutApp(); }); await settle();
        expect(rememberedLoginFor(SCOPE)).toBe(LOGIN);
    });

    it('⛔ «ភ្លេច PIN» ➜ ឈ្មោះគណនីបាត់មុនពេលផ្ទាំងផ្សេងទទួលដំណឹង', async () => {
        vi.stubGlobal('confirm', () => true);
        appLocalStore.setItem('zoew_security_pin_hash', 'synthetic');
        const seen = rememberedWhenOtherTabsLearn();
        step(() => { void forgetAppLockPin(); }); await settle();
        expect(seen).toEqual(['']);
        expect(rememberedLoginFor(SCOPE)).toBe('');
    });

    it('⛔ ផ្ទាំងនេះនៅប្រអប់ចូល ហើយផ្ទាំងផ្សេងចូលវិញ ➜ ឈ្មោះដែលផ្ទាំងផ្សេងទើបរក្សាទុក មិនត្រូវលុប', () => {
        otherTabSignsOut();
        rememberLogin('second@two-tabs.test', SCOPE);
        const user = { uid };
        (firebaseState.auth as any).currentUser = user;
        step(() => { account(user); });
        expect(modalIsOpen('loginModal'), 'ផ្ទាំងនេះនៅតែត្រូវចូលដោយខ្លួនឯង').toBe(true);
        expect(rememberedLoginFor(SCOPE)).toBe('second@two-tabs.test');
    });
});
