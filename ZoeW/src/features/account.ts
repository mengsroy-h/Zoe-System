import { commitNow } from '../app/flush';
import { fieldValue, focusField, setFieldValue } from '../app/refs';
import { firebaseState } from '../core/state';
import { viewState } from '../core/view-state';
import { performLogin } from './auth';
import { forgetLoginPassword, syncRememberPasswordBox } from './password-memory';
import { showToast } from '../ui/toast';
import { failureOf } from '../core/check';
import { accountApp, clearPendingInvite, currentSupabaseScope, normalizeInviteText, noteInviteUsed, pendingInvite } from './pending-invite';
import type { AccountSdk } from './pending-invite';

export { INVITE_UNVERIFIED_TOAST, INVITE_USED_TOAST, USED_INVITES_KEY, USED_INVITES_MAX, checkInviteWithServer, clearPendingInvite, currentSupabaseScope, hasPendingInvite, inviteFingerprint, inviteKnownUsed, inviteScopeOf, normalizeInviteText, noteInviteUsed, openRegisterForm, readUsedInvites, rememberSetupInvite, routePendingInvite } from './pending-invite';

type AccountKind = 'register' | 'reset';

export const ACCOUNT_USERNAME_RE = /^[a-z0-9_.]{3,32}$/;

export const ACCOUNT_PASSWORD_MIN = 8;

export const ACCOUNT_REPLY_TEXT = {
    'invite-invalid': 'កូដអញ្ជើញមិនត្រឹមត្រូវ ប្រើរួច ឬផុតកំណត់ — សូមសុំកូដថ្មីពីអ្នកលក់',
    'username-invalid': 'ឈ្មោះគណនីត្រូវមាន ៣–៣២ តួ ៖ អក្សរ a–z លេខ 0–9 សញ្ញា . ឬ _ (គ្មានដកឃ្លា)',
    'password-short': 'ពាក្យសម្ងាត់ត្រូវមានយ៉ាងតិច ៨ តួ',
    'password-long': 'ពាក្យសម្ងាត់វែងពេក (អតិបរមា ៧២ byte)',
    'password-weak': 'ពាក្យសម្ងាត់នេះខ្សោយពេក ឬធ្លាប់លេចធ្លាយលើអ៊ីនធឺណិត — សូមជ្រើសពាក្យសម្ងាត់ផ្សេង (លាយអក្សរ និងលេខ)',
    'username-taken': 'ឈ្មោះគណនីនេះមានគេប្រើរួច — សូមជ្រើសឈ្មោះផ្សេង',
    'reset-code-invalid': 'កូដប្តូរពាក្យសម្ងាត់មិនត្រឹមត្រូវ ប្រើរួច ឬផុតកំណត់ — សូមសុំកូដថ្មីពីអ្នកលក់',
    'password-reset-unknown': 'មិនទាន់ដឹងលទ្ធផលនៃការប្តូរពាក្យសម្ងាត់ — សូមសាកចូលដោយពាក្យសម្ងាត់ថ្មីជាមុន។ បើចូលមិនបាន សូមទាក់ទងអ្នកលក់ដើម្បីសុំកូដថ្មី',
    'registration-unknown': 'មិនដឹងថាការចុះឈ្មោះបានសម្រេចឬអត់ — សូមសាកចូលប្រព័ន្ធដោយឈ្មោះ និងពាក្យសម្ងាត់ដដែល មុនចុះឈ្មោះម្តងទៀត',
    'registration-incomplete': 'ការចុះឈ្មោះមិនពេញលេញ — សូមទាក់ទងអ្នកលក់',
    'account-invalid': 'គណនីនេះមិនត្រឹមត្រូវ — សូមទាក់ទងអ្នកលក់',
    'origin-denied': 'Server មិនទាន់អនុញ្ញាតឲ្យ App នេះចុះឈ្មោះទេ — សូមប្រាប់អ្នកលក់ (ZOE_ALLOWED_ORIGINS)',
    'server-unconfigured': 'Server មិនទាន់កំណត់រួច — សូមប្រាប់អ្នកលក់',
    'network': 'ភ្ជាប់ Server មិនបានទេ — សូមពិនិត្យអ៊ីនធឺណិត ហើយសាកម្តងទៀត',
    'busy': 'Server រវល់ ឬមិនទាន់ឆ្លើយ — សូមសាកម្តងទៀតបន្តិចទៀត'
};

const BUSY_CODES = ['db-unavailable', 'auth-unavailable', 'internal', 'rate-limited'];

export function accountReplyText(code: string) {
    if (Object.prototype.hasOwnProperty.call(ACCOUNT_REPLY_TEXT, code)) return ACCOUNT_REPLY_TEXT[code as keyof typeof ACCOUNT_REPLY_TEXT];
    if (BUSY_CODES.indexOf(code) !== -1) return ACCOUNT_REPLY_TEXT.busy;
    return 'មិនបានសម្រេច (' + (code || 'unknown') + ')';
}

export function normalizeAccountUsername(raw: unknown) {
    const text = String(raw === null || raw === undefined ? '' : raw).trim().toLowerCase();
    return ACCOUNT_USERNAME_RE.test(text) ? text : '';
}

function passwordProblem(password: string, confirm: string) {
    if (Array.from(password).length < ACCOUNT_PASSWORD_MIN) return ACCOUNT_REPLY_TEXT['password-short'];
    if (new TextEncoder().encode(password).length > 72) return ACCOUNT_REPLY_TEXT['password-long'];
    if (password !== confirm) return 'ពាក្យសម្ងាត់ទាំង ២ មិនដូចគ្នា';
    return '';
}

async function callAccountFunction(kind: AccountKind, body: Record<string, unknown>) {
    const app = accountApp();
    if (!app) return { ok: false, code: 'server-unconfigured' };
    try {
        const res = kind === 'register' ? await (firebaseState.fb as AccountSdk).registerAccount(app, body) : await (firebaseState.fb as AccountSdk).resetPassword(app, body);
        if (res?.status === 429) return { ok: false, code: 'rate-limited' };
        const out: Record<string, unknown> = res && res.body && typeof res.body === 'object' ? res.body : {};
        if (out.code === 'account-outcome-unknown') return { ok: false, code: unknownAccountOutcome(kind) };
        return { ok: out.ok === true, code: typeof out.code === 'string' ? out.code : 'bad-response' };
    } catch (e) {
        if (!accountCallTimedOut(e)) return { ok: false, code: 'network' };
        return { ok: false, code: unknownAccountOutcome(kind) };
    }
}

function unknownAccountOutcome(kind: AccountKind) {
    return kind === 'register' ? 'registration-unknown' : 'password-reset-unknown';
}

function accountCallTimedOut(e: unknown) {
    return !!e && failureOf(e).message === 'timeout';
}

export function openResetPasswordForm() {
    if (!accountApp()) return;
    const typed = fieldValue('loginEmailInput');
    viewState.loginMode = 'reset';
    commitNow();
    const username = normalizeAccountUsername(typed);
    if (username) setFieldValue('resetUsernameInput', username);
    focusField(username ? 'resetCodeInput' : 'resetUsernameInput');
}

export function backToLoginForm() {
    viewState.loginMode = 'login';
    commitNow();
    syncRememberPasswordBox();
}

let accountOperation: object | null = null;

function beginAccountOperation() {
    const operation = {};
    accountOperation = operation;
    const generation = firebaseState.authGeneration;
    const requestAuth = firebaseState.auth;
    const requestFb = firebaseState.fb;
    const scope = currentSupabaseScope();
    const app = accountApp();
    return () => accountOperation === operation && firebaseState.authGeneration === generation
        && firebaseState.auth === requestAuth && firebaseState.fb === requestFb
        && accountApp() === app && currentSupabaseScope() === scope;
}

export async function submitRegisterForm(event?: { preventDefault(): void }) {
    if (event) event.preventDefault();
    if (viewState.loginBusy) return;
    const invite = fieldValue('registerInviteInput').trim();
    const username = normalizeAccountUsername(fieldValue('registerUsernameInput'));
    const password = fieldValue('registerPasswordInput');
    const confirm = fieldValue('registerPasswordConfirmInput');
    if (!invite) { alert('សូមបញ្ចូលកូដអញ្ជើញពីអ្នកលក់!'); return; }
    if (!username) { alert(ACCOUNT_REPLY_TEXT['username-invalid']); return; }
    const problem = passwordProblem(password, confirm);
    if (problem) { alert(problem); return; }
    viewState.loginBusy = true;
    const isCurrent = beginAccountOperation();
    const scope = currentSupabaseScope();
    let reply;
    try {
        reply = await callAccountFunction('register', { invite, username, password });
    } finally {
        if (isCurrent()) viewState.loginBusy = false;
    }
    if (!isCurrent()) return;
    if (!reply.ok) {
        if (reply.code === 'invite-invalid') {
            await noteInviteUsed(invite, scope);
            if (!isCurrent()) return;
            if (normalizeInviteText(pendingInvite) === normalizeInviteText(invite)) clearPendingInvite();
        }
        alert((reply.code === 'registration-unknown' ? '' : 'ការចុះឈ្មោះមិនជោគជ័យ៖ ') + accountReplyText(reply.code));
        return;
    }
    await noteInviteUsed(invite, scope);
    if (!isCurrent()) return;
    clearPendingInvite();
    setFieldValue('registerPasswordInput', '');
    setFieldValue('registerPasswordConfirmInput', '');
    setFieldValue('registerInviteInput', '');
    viewState.loginMode = 'login';
    commitNow();
    syncRememberPasswordBox();
    showToast('✅ ចុះឈ្មោះជោគជ័យ! កំពុងចូលប្រព័ន្ធ...');
    performLogin(username, password, true);
}

export async function submitResetPasswordForm(event?: { preventDefault(): void }) {
    if (event) event.preventDefault();
    if (viewState.loginBusy) return;
    const username = normalizeAccountUsername(fieldValue('resetUsernameInput'));
    const resetCode = fieldValue('resetCodeInput').trim();
    const password = fieldValue('resetPasswordInput');
    const confirm = fieldValue('resetPasswordConfirmInput');
    if (!username) { alert(ACCOUNT_REPLY_TEXT['username-invalid']); return; }
    if (!resetCode) { alert('សូមបញ្ចូលកូដប្តូរពាក្យសម្ងាត់ពីអ្នកលក់!'); return; }
    const problem = passwordProblem(password, confirm);
    if (problem) { alert(problem); return; }
    viewState.loginBusy = true;
    const isCurrent = beginAccountOperation();
    let reply;
    try {
        reply = await callAccountFunction('reset', { username, resetCode, password });
    } finally {
        if (isCurrent()) viewState.loginBusy = false;
    }
    if (!isCurrent()) return;
    if (!reply.ok) {
        alert((reply.code === 'password-reset-unknown' ? '' : 'ប្តូរពាក្យសម្ងាត់មិនបាន៖ ') + accountReplyText(reply.code));
        return;
    }
    forgetLoginPassword();
    setFieldValue('resetCodeInput', '');
    setFieldValue('resetPasswordInput', '');
    setFieldValue('resetPasswordConfirmInput', '');
    viewState.loginMode = 'login';
    commitNow();
    syncRememberPasswordBox();
    setFieldValue('loginEmailInput', username);
    showToast(reply.code === 'password-reset-incomplete'
        ? '✅ បានប្តូរពាក្យសម្ងាត់ — ឧបករណ៍ចាស់ខ្លះអាចនៅចូលបានរហូតដល់វាចាកចេញ'
        : '✅ បានប្តូរពាក្យសម្ងាត់! សូមចូលប្រព័ន្ធដោយពាក្យសម្ងាត់ថ្មី');
    focusField('loginPasswordInput');
}
