import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { parse } from 'acorn';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ROOT = resolve(__dirname, '../../../..');
const source = readFileSync(resolve(ROOT, 'ZoeKeyGen/app.js'), 'utf8');
const page = readFileSync(resolve(ROOT, 'ZoeKeyGen/index.html'), 'utf8');
// The whole shipped runtime (every declaration, no name list); only the start-up statements are left out.
const runtime = (parse(source, { ecmaVersion: 'latest' }) as any).body
    .filter((n: any) => n.type === 'FunctionDeclaration' || n.type === 'VariableDeclaration')
    .map((n: any) => source.slice(n.start, n.end)).join('\n');
const MARK = 'SECRET-LEFT-ON-SCREEN';

// What may stay after sign-out, with the reason. Everything else in the page must be empty again.
const MAY_STAY: Record<string, string> = {
    sbAdminUrlInput: 'address of the Supabase project, remembered on this device',
    sbAdminKeyInput: 'publishable key, public by design and remembered on this device',
    sbAdminEmailInput: 'account name, remembered on this device',
    setupLinkUrlInput: 'public address of the ZoeW site, remembered on this device',
    firebaseConfigInput: 'client configuration of the License project, public by design and saved on this device',
    signingKeyUsername: 'fixed account name for password managers',
    genDaysInput: 'default of the new Key form', genDevicesInput: 'default of the new Key form',
    genNoteInput: 'label of a device, no secret; emptied after each new Key',
    sbTenantDaysInput: 'default of the new shop form', noticeKindInput: 'choice of notice type',
    licenseInvitationTarget: 'choice of device slot', licenseInvitationHours: 'default of the invitation form',
    setupLookupHeaderInput: 'header name, never its value', setupLookupPhoneInput: 'field name', setupLookupCodInput: 'field name', setupLookupDodInput: 'field name'
};
let ctx: any;
let copied: string[];
const run = (code: string) => runInContext(code, ctx);
const fields = () => [...document.querySelectorAll<any>('input[id],textarea[id],select[id]')].filter((el) => el.type !== 'checkbox');
let outputs: HTMLElement[];

function fill(el: any) {
    if (el.tagName === 'SELECT') { const option = document.createElement('option'); option.value = '77'; el.appendChild(option); }
    el.value = el.tagName === 'SELECT' || el.type === 'number' ? '77' : MARK;
    expect(el.value, el.id + ' could not be filled').not.toBe('');
    el.dataset.filled = el.value;
}
const left = () => [...fields().filter((el) => el.value !== '' && el.value === el.dataset.filled), ...outputs.filter((el) => el.isConnected && el.textContent!.includes(MARK))].map((el) => el.id);

beforeEach(() => {
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(page)![1].replace(/<script\b[\s\S]*?<\/script>/g, '');
    localStorage.clear(); sessionStorage.clear();
    copied = [];
    ctx = createContext({ window, document, localStorage, sessionStorage, console, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Uint8Array, btoa, atob,
        crypto: globalThis.crypto, performance, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
        navigator: { onLine: true, clipboard: { writeText: async (text: string) => { copied.push(text); } } }, location: { href: 'https://keygen.example/' },
        history, alert: vi.fn(), confirm: () => true, fetch: vi.fn(async () => { throw new Error('offline'); }), matchMedia: () => ({ matches: false, addEventListener() {} }) });
    (window as any).ZoeLicense = { getServerNow: () => Date.now() };
    run(runtime);
    // Placeholders the shipped page leaves empty are the places where the app writes its results.
    outputs = [...document.querySelectorAll<HTMLElement>('[id]')].filter((el) => !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !el.children.length && !el.textContent!.trim());
    fields().forEach(fill);
    outputs.forEach((el) => { el.textContent = MARK; });
});
afterEach(() => { delete (window as any).ZoeLicense; document.body.innerHTML = ''; });

const hidden = (id: string) => document.getElementById(id)!.classList.contains('hidden');

describe('KeyGen ៖ ចាកចេញ ➜ គ្មានកូដ លេខសម្ងាត់ ឬ Key នៅសល់ក្នុងទំព័រ', () => {
    it('ចាកចេញពេញលេញ ➜ គ្រប់ប្រអប់ និងគ្រប់កន្លែងបង្ហាញលទ្ធផលទទេ លើកលែងបញ្ជីដែលមានហេតុផល', () => {
        expect(fields().length).toBeGreaterThanOrEqual(35);
        expect(outputs.length).toBeGreaterThanOrEqual(25);
        for (const id of Object.keys(MAY_STAY)) expect(document.getElementById(id), id).not.toBeNull();
        expect(left()).toEqual(expect.arrayContaining(['genResultKey', 'sbInviteCodeText', 'sbResetCodeText', 'privateKeyInput', 'sbAdminPasswordInput', 'newPrivateKeyOutput']));
        for (const modal of document.querySelectorAll('.modal')) modal.classList.add('active');
        ['genResultBox', 'setupLinkResultBox', 'sbInviteResultBox', 'sbResetResultBox', 'sbAdminPanel', 'appContainer'].forEach((id) => document.getElementById(id)!.classList.remove('hidden'));
        localStorage.setItem('remembered_email', 'seller@example.com');
        run('showLoginModalWithPrefill()');
        expect(left().filter((id) => !(id in MAY_STAY) && !['toastContainer', 'statusDot'].includes(id))).toEqual([]);
        for (const id of ['genResultBox', 'setupLinkResultBox', 'sbInviteResultBox', 'sbResetResultBox', 'sbAdminPanel', 'appContainer']) expect(hidden(id), id).toBe(true);
        expect([...document.querySelectorAll('.modal.active')].map((el) => el.id)).toEqual(['loginModal']);
        expect((document.getElementById('loginEmailInput') as HTMLInputElement).value).toBe('seller@example.com');
    });

    it('ចាកចេញតែ Supabase Admin (ឬស្ងៀម ១៥ នាទី) ➜ ទិន្នន័យហាង និងកូដរបស់ហាងទទេ · ទម្រង់ចូលត្រឡប់មកវិញ', () => {
        ['sbInviteResultBox', 'sbResetResultBox', 'sbAdminPanel', 'sbAdminLogoutBtn'].forEach((id) => document.getElementById(id)!.classList.remove('hidden'));
        ['sbAdminLoginBtn', 'sbAdminForm'].forEach((id) => document.getElementById(id)!.classList.add('hidden'));
        run('sbAdminReset(false)');
        const shopOwned = (id: string) => /^sb/.test(id) || ['setupLinkResultText', 'setupLookupCodeOutput', 'setupLinkQrContainer', 'setupLookupTenantSelect'].includes(id);
        expect(left().filter((id) => shopOwned(id) && !(id in MAY_STAY)).sort()).toEqual(['sbTenantSearchInput']);
        for (const id of ['sbInviteResultBox', 'sbResetResultBox', 'sbAdminPanel', 'sbAdminLogoutBtn']) expect(hidden(id), id).toBe(true);
        for (const id of ['sbAdminLoginBtn', 'sbAdminForm']) expect(hidden(id), id).toBe(false);
    });

    it('Key · Setup Link · កូដប្តូរលេខសម្ងាត់ · Private Key ក្នុងអង្គចងចាំ ➜ ចម្លងបានតែពេលនៅក្នុងគណនី ហើយបាត់ពេលចាកចេញ', async () => {
        const copyAll = async () => { copied = []; await run('copyGeneratedKey()'); await run('copySetupLink()'); return copied; };
        const signIn = () => run("auth = { currentUser: { uid: 'seller' }, app: { options: { databaseURL: 'https://license.example.com' } } }; isSignedInUiActive = true;");
        run(`lastGeneratedKey = '${MARK}'; lastGeneratedSetupLink = 'https://zoew.example/#setup=${MARK}'; sbLastResetCode = '${MARK}'; signingPrivateKeyJwk = { d: '${MARK}' };`);
        signIn();
        expect(await copyAll()).toEqual([MARK, 'https://zoew.example/#setup=' + MARK]);
        run('showLoginModalWithPrefill()');
        expect(run('JSON.stringify([lastGeneratedKey, lastGeneratedSetupLink, sbLastResetCode, signingPrivateKeyJwk])')).toBe('["","","",null]');
        signIn();
        expect(await copyAll()).toEqual([]);
    });

    it.each([
        ['https://api.example.com/find?barcode={barcode}&token=abc&Api+Key=1&pass%77ord=2&lang=km&%zz=9#part', 'https://api.example.com/find?barcode={barcode}&lang=km&%zz=9#part'],
        ['https://script.google.com/macros/s/x/exec?key=abc', 'https://script.google.com/macros/s/x/exec'],
        ['https://api.example.com/find/{barcode}', 'https://api.example.com/find/{barcode}']
    ])('គណនីប្តូរ ➜ URL Lookup រក្សាតែផ្នែកដែលគ្មានសម្ងាត់ %s', (typed, kept) => {
        const url = document.getElementById('setupLookupUrlInput') as HTMLInputElement;
        url.value = typed;
        run('invalidateSensitiveSession()');
        expect(url.value).toBe(kept);
        expect((document.getElementById('setupLookupSecretInput') as HTMLInputElement).value).toBe('');
    });
});
