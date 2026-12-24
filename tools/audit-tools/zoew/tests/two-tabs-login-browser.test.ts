// @vitest-environment node
/**
 * A893 · App បើកក្នុងផ្ទាំង browser ២ (Firebase) ៖ SDK ស្តារការចូលពី IndexedDB មុនគេ ហើយផ្លាស់ការចូលដែលនៅ localStorage ទៅទីនោះ។
 *        ការចូលដែលរក្សាក្នុង localStorage ➜ បើកផ្ទាំងថ្មី ឬ Refresh ផ្ទាំងមួយ ➜ ផ្ទាំងមួយទៀតត្រូវចាកចេញដោយខ្លួនឯង។
 * តេស្តប្រើ `firebase/auth` ពិត · IndexedDB និង localStorage ពិតរបស់ Chromium · `withFirebaseAuthOwnership()` ពិត។
 * ខ្សែបញ្ច្រាស ៖ មិនធីក «ចងចាំ» ➜ ផ្ទាំងថ្មីមិនចូល · ធីកវិញ ➜ ចងចាំពិត · IndexedDB បើកមិនបាន ➜ នៅចូលបានដដែល។
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { build } from 'esbuild';
import path from 'node:path';

const ORIGIN = 'http://two-tabs.test/';
const UID = 'two-tabs-user';
const SETTLE_MS = 2500;
let browser: Browser;
let bundle: string;
let context: BrowserContext | null = null;

beforeAll(async () => {
    const built = await build({
        stdin: {
            contents: `
                import { initializeApp } from 'firebase/app';
                import * as native from 'firebase/auth';
                import { authStorageAnswers, withFirebaseAuthOwnership } from './src/services/firebase-auth-owner';
                const sdk = withFirebaseAuthOwnership({ ...native });
                const auth = sdk.getAuth(initializeApp({ apiKey: 'two-tabs-key', projectId: 'two-tabs' }));
                const seen = [];
                sdk.onAuthStateChanged(auth, (user) => seen.push(user ? user.uid : null));
                window.lab = {
                    seen,
                    uid: () => auth.currentUser ? auth.currentUser.uid : null,
                    signIn: async (remember) => {
                        await sdk.setPersistence(auth, remember ? sdk.browserLocalPersistence : sdk.browserSessionPersistence);
                        await sdk.signInWithEmailAndPassword(auth, 'staff@example.invalid', 'synthetic-password');
                    },
                    signOut: () => sdk.signOut(auth),
                    storageAnswers: () => authStorageAnswers()
                };
            `,
            resolveDir: path.resolve('.'),
            loader: 'ts'
        },
        bundle: true, write: false, format: 'iife', platform: 'browser', define: { 'import.meta.env': '{}' }
    });
    bundle = built.outputFiles[0].text;
    browser = await chromium.launch({ executablePath: process.env.ZOEW_TEST_BROWSER || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
}, 30000);

afterAll(async () => { await browser?.close(); });
afterEach(async () => { await context?.close(); context = null; });

function identityAnswer(url: string) {
    const now = Math.floor(Date.now() / 1000);
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const idToken = part({ alg: 'none' }) + '.' + part({ sub: UID, user_id: UID, aud: 'two-tabs', iss: 'https://securetoken.google.com/two-tabs', iat: now, exp: now + 3600, auth_time: now }) + '.synthetic';
    if (url.includes('signInWithPassword')) return { localId: UID, idToken, refreshToken: 'synthetic-refresh', expiresIn: '3600' };
    if (url.includes('accounts:lookup')) return { users: [{ localId: UID, email: 'staff@example.invalid', emailVerified: false }] };
    return { access_token: idToken, id_token: idToken, refresh_token: 'synthetic-refresh', expires_in: '3600', token_type: 'Bearer', user_id: UID, project_id: 'two-tabs' };
}

async function openBrowser(init?: string) {
    context = await browser.newContext();
    if (init) await context.addInitScript(init);
    await context.route('**/*', (route) => {
        const url = route.request().url();
        if (url === ORIGIN) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>tab</title><script>' + bundle.replace(/<\/script/g, '<\\/script') + '</script>' });
        if (/googleapis\.com\//.test(url)) {
            return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(identityAnswer(url)) });
        }
        return route.abort();
    });
    return context;
}

async function openTab() {
    const page = await context!.newPage();
    await page.goto(ORIGIN);
    await page.waitForFunction(() => (window as any).lab.seen.length > 0);
    return page;
}
const uid = (page: Page) => page.evaluate(() => (window as any).lab.uid());
const signIn = (page: Page, remember: boolean) => page.evaluate((keep) => (window as any).lab.signIn(keep), remember);
const signOut = (page: Page) => page.evaluate(() => (window as any).lab.signOut());
const refresh = async (page: Page) => { await page.reload(); await page.waitForFunction(() => (window as any).lab.seen.length > 0); };
const settle = (page: Page) => page.waitForTimeout(SETTLE_MS);

describe('A893 · ការចូលប្រើដែលចងចាំ នៅក្នុងផ្ទាំង browser ច្រើន', () => {
    it('បើកផ្ទាំងទី ២ ➜ ផ្ទាំងទី ១ នៅចូលដដែល ហើយផ្ទាំងទី ២ ក៏ចូល', async () => {
        await openBrowser();
        const first = await openTab();
        await signIn(first, true);
        const second = await openTab();
        await settle(first);
        expect([await uid(first), await uid(second)]).toEqual([UID, UID]);
        expect(await first.evaluate(() => (window as any).lab.seen)).toEqual([null, UID]);
    }, 30000);

    it('ចូលឡើងវិញក្នុងផ្ទាំងទាំង ២ រួច Refresh ផ្ទាំងណាក៏បាន ➜ គ្មានផ្ទាំងណាចាកចេញ', async () => {
        await openBrowser();
        const first = await openTab();
        await signIn(first, true);
        const second = await openTab();
        await signOut(first);
        await settle(first);
        expect([await uid(first), await uid(second)]).toEqual([null, null]);
        await signIn(first, true);
        await signIn(second, true);
        await refresh(first);
        await settle(first);
        expect([await uid(first), await uid(second)]).toEqual([UID, UID]);
        await refresh(second);
        await settle(first);
        expect([await uid(first), await uid(second)]).toEqual([UID, UID]);
    }, 30000);

    it('មិនធីក «ចងចាំ» ➜ ផ្ទាំងថ្មីមិនចូល · Refresh នៅចូល · ធីកវិញ ➜ ផ្ទាំងថ្មីចូល', async () => {
        await openBrowser();
        const first = await openTab();
        await signIn(first, false);
        const second = await openTab();
        await settle(first);
        expect([await uid(first), await uid(second)]).toEqual([UID, null]);
        await refresh(first);
        expect(await uid(first)).toBe(UID);
        await signOut(first);
        await signIn(first, true);
        const third = await openTab();
        expect(await uid(third)).toBe(UID);
    }, 30000);

    it.each([['គ្មាន Refresh', false], ['Refresh មុនធីកវិញ', true]])('មិនធីក «ចងចាំ» រួចធីកវិញក្នុងផ្ទាំងដដែល (%s) ➜ បើកផ្ទាំងថ្មី ➜ ផ្ទាំងចាស់នៅចូលដដែល', async (_label, refreshed) => {
        await openBrowser();
        const first = await openTab();
        await signIn(first, false);
        if (refreshed) await refresh(first);
        await signOut(first);
        await signIn(first, true);
        const rows = await first.evaluate(() => new Promise<string[]>((resolve, reject) => {
            const open = indexedDB.open('firebaseLocalStorageDb');
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
                const keys = open.result.transaction('firebaseLocalStorage', 'readonly').objectStore('firebaseLocalStorage').getAllKeys();
                keys.onsuccess = () => { open.result.close(); resolve(keys.result.map(String)); };
            };
        }));
        expect(rows, 'ការសាកសរសេរមិនទុកសំណល់ក្នុងឃ្លាំងរបស់ Firebase').toEqual([expect.stringMatching(/^firebase:authUser:/)]);
        const second = await openTab();
        await settle(first);
        expect([await uid(first), await uid(second)]).toEqual([UID, UID]);
        await refresh(first);
        await settle(first);
        expect([await uid(first), await uid(second)]).toEqual([UID, UID]);
    }, 30000);

    it('IndexedDB អានបាន តែសរសេរមិនបាន (ទូរស័ព្ទពេញ) ➜ ធីក «ចងចាំ» វិញនៅតែចូលបាន · Refresh នៅចូលដដែល', async () => {
        await openBrowser('Object.defineProperty(IDBObjectStore.prototype, "put", { value() { throw new DOMException("The quota has been exceeded.", "QuotaExceededError"); } });');
        const first = await openTab();
        await signIn(first, false);
        await signOut(first);
        await signIn(first, true);
        expect(await uid(first)).toBe(UID);
        await refresh(first);
        expect(await uid(first)).toBe(UID);
    }, 30000);

    it('IndexedDB បើកមិនបាន (ឃ្លាំងទូរស័ព្ទខូច ឬពេញ) ➜ ចូលបាន · Refresh និងផ្ទាំងទី ២ នៅចូលដដែល', async () => {
        await openBrowser('Object.defineProperty(IDBFactory.prototype, "open", { value() { throw new DOMException("Internal error opening backing store for indexedDB.open.", "UnknownError"); } });');
        const first = await openTab();
        await signIn(first, true);
        await refresh(first);
        expect(await uid(first)).toBe(UID);
        const second = await openTab();
        await settle(first);
        expect([await uid(first), await uid(second)]).toEqual([UID, UID]);
    }, 30000);
});

describe('A894 · ការពិនិត្យថា storage ចូលគណនីរបស់ browser ឆ្លើយឬអត់', () => {
    const answers = (page: Page) => page.evaluate(() => (window as any).lab.storageAnswers());
    const databases = (page: Page) => page.evaluate(async () => (await indexedDB.databases()).map((db) => db.name));

    it('ឃ្លាំងធម្មតា ➜ ឆ្លើយ ហើយការចូលប្រើនៅដដែល', async () => {
        await openBrowser();
        const page = await openTab();
        await signIn(page, true);
        expect(await answers(page)).toBe(true);
        await refresh(page);
        expect(await uid(page)).toBe(UID);
    }, 30000);

    it('គ្មានឃ្លាំង ➜ ឆ្លើយ (មិនគាំង) ហើយមិនបង្កើតឃ្លាំងទទេ', async () => {
        await openBrowser('const real = IDBFactory.prototype.open; window.withoutSdkStorage = () => { IDBFactory.prototype.open = real; }; IDBFactory.prototype.open = function () { throw new DOMException("off", "UnknownError"); };');
        const page = await openTab();
        await page.evaluate(() => (window as any).withoutSdkStorage());
        expect(await databases(page)).toEqual([]);
        expect(await answers(page)).toBe(true);
        expect(await databases(page)).toEqual([]);
    }, 30000);

    it('ឃ្លាំងជាប់គាំង (ផ្ទាំងផ្សេងកំពុងលុប ហើយនៅបើកចោល) ➜ មិនឆ្លើយ · បិទផ្ទាំងនោះ រួច Refresh ➜ ឆ្លើយវិញ', async () => {
        await openBrowser();
        const page = await openTab();
        const other = await openTab();
        await other.evaluate(() => new Promise<void>((resolve) => {
            const open = indexedDB.open('firebaseLocalStorageDb');
            open.onsuccess = () => { (window as any).held = open.result; indexedDB.deleteDatabase('firebaseLocalStorageDb').onblocked = () => resolve(); };
        }));
        expect(await answers(page)).toBe(false);
        await other.close();
        await refresh(page);
        expect(await answers(page)).toBe(true);
    }, 30000);
});
