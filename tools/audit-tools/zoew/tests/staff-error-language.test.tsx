/**
 * A919 · សារកំហុសដើមរបស់ browser · Firebase · Apps Script ជាអង់គ្លេស ➜ បុគ្គលិកត្រូវឃើញប្រយោគខ្មែរដែលប្រាប់អ្វីត្រូវធ្វើ
 *   ចូលគណនីលើហាង Firebase · «📊 តារាងអតិថិជន» · «🔌 API» សាកល្បង · «នាំចូល Excel ទៅ Sheet»
 * ⛔ ផ្នែកចុងក្រោយរាប់រាល់កន្លែងដែលកូដអាន `.message` របស់កំហុសដើម្បីបង្ហាញ ➜ កន្លែងថ្មីត្រូវមានហេតុផល
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginModal } from '../../../../ZoeW/src/app/components/modals/LoginModal';
import { LookupApiConfigModal } from '../../../../ZoeW/src/app/components/modals/LookupApiConfigModal';
import { SheetImportModal } from '../../../../ZoeW/src/app/components/modals/SheetImportModal';
import { setFieldValue } from '../../../../ZoeW/src/app/refs';
import { firebaseState, lookupState, sheetImportState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { performLogin } from '../../../../ZoeW/src/features/auth';
import { clearCustomerDataTableCache, fetchCustomerDataTableRows } from '../../../../ZoeW/src/features/customer-table';
import { selectLookupMode, testLookupApiConfig } from '../../../../ZoeW/src/features/lookup-config';
import { applySheetImportHeaderRow, clearSheetImportSession, refreshSheetImportStatus } from '../../../../ZoeW/src/features/sheet-import';
import { withFirebaseAuthOwnership } from '../../../../ZoeW/src/services/firebase-auth-owner';
import { fetchFailureText } from '../../../../ZoeW/src/services/network';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
import { byId, mount, step, unmount } from './native/react-harness';

const KHMER = /[\u1780-\u17FF]/;
// ឈ្មោះដែលបុគ្គលិកឃើញលើអេក្រង់ ឬកូដកំហុសសម្រាប់អ្នកជំនួយ មិនមែនប្រយោគអង់គ្លេស
const NAMES = /Google Sheet|Apps Script|API_KEY|README|Customers|invalid-money|Deploy|Web app|Who has access|Anyone|\(auth\/[a-z-]+\)|\b(?:API|URL|HTTP|PIN|COD|DOD|Sheet|Server|Barcode|Timeout|tab)\b/g;
const english = (text: string) => String(text).replace(NAMES, '').match(/[A-Za-z]{3,}/g) || [];
const forStaff = (text: string) => {
    expect(text).toMatch(KHMER);
    expect(english(text), text).toEqual([]);
};
// សារពិតរបស់ browser ៣ ពេល fetch មិនដល់ Server
const OFFLINE = [['Chrome', 'Failed to fetch'], ['Safari', 'Load failed'], ['Firefox', 'NetworkError when attempting to fetch resource.']];

afterEach(() => {
    unmount();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    clearCustomerDataTableCache();
    appLocalStore.clear();
});

describe('ចូលគណនីលើហាង Firebase', () => {
    const refusal = (code: string) => Object.assign(new Error('Firebase: Error (' + code + ').'), { code, name: 'FirebaseError' });
    const sdk = (fail: { persistence?: Error; signIn?: Error }) => withFirebaseAuthOwnership({
        beforeAuthStateChanged: () => () => {}, browserLocalPersistence: { type: 'LOCAL' }, browserSessionPersistence: { type: 'SESSION' },
        setPersistence: async () => { if (fail.persistence) throw fail.persistence; },
        signInWithEmailAndPassword: async () => { throw fail.signIn; }, signOut: async () => {}
    } as any);

    it.each([
        ['auth/invalid-credential', /ពាក្យសម្ងាត់មិនត្រឹមត្រូវ/], ['auth/wrong-password', /ពាក្យសម្ងាត់មិនត្រឹមត្រូវ/], ['auth/user-not-found', /ពាក្យសម្ងាត់មិនត្រឹមត្រូវ/],
        ['auth/invalid-email', /អ៊ីមែល/], ['auth/user-disabled', /ទាក់ទងអ្នកលក់/], ['auth/too-many-requests', /រង់ចាំបន្តិច/],
        ['auth/network-request-failed', /អ៊ីនធឺណិត/], ['auth/timeout', /អ៊ីនធឺណិត/], ['auth/login-blocked', /ចូលប្រព័ន្ធម្ដងទៀត/],
        ['auth/internal-error', /\(auth\/internal-error\)/]
    ])('%s ➜ ប្រយោគខ្មែរ · កូដនៅដដែលសម្រាប់កូដផ្សេង', async (code, says) => {
        const refused = await sdk({ signIn: refusal(code) }).signInWithEmailAndPassword({} as any, 'a@example.test', 'x').catch((e: any) => e);
        forStaff(refused.message);
        expect(refused.message).toMatch(says);
        expect(refused.code).toBe(code);
    });

    it('ចូលម្តងទៀតមុនលើកមុនចប់ ➜ លើកមុនបញ្ចប់ដោយសារខ្មែរ (កូដ auth/session-ended នៅដដែល)', async () => {
        const auth = {}, owned = sdk({ signIn: refusal('auth/invalid-credential') });
        const earlier = owned.signInWithEmailAndPassword(auth as any, 'a@example.test', 'x').catch((e: any) => e);
        const later = owned.signInWithEmailAndPassword(auth as any, 'b@example.test', 'x').catch((e: any) => e);
        expect([(await earlier).code, (await later).code]).toEqual(['auth/session-ended', 'auth/invalid-credential']);
        forStaff((await earlier).message);
    });

    it('កំហុសគ្មានកូដ ➜ នៅតែប្រាប់ជាខ្មែរ', async () => {
        const refused = await sdk({ signIn: new Error('Cannot read properties of undefined') }).signInWithEmailAndPassword({} as any, 'a@example.test', 'x').catch((e: any) => e);
        forStaff(refused.message);
        expect(refused.message).toMatch(/ម្តងទៀត$/);
    });

    it.each([['ពាក្យសម្ងាត់ខុស', { signIn: refusal('auth/invalid-credential') }], ['Storage បដិសេធ', { persistence: refusal('auth/unsupported-persistence-type') }]])(
        '%s ➜ សារលើអេក្រង់ជាខ្មែរ ហើយប៊ូតុងចូលប្រើបានវិញ', async (_name, fail) => {
            configureFixtureBackend('staff-error-language');
            firebaseState.fb = sdk(fail as any) as any;
            firebaseState.auth = { currentUser: null } as any;
            const says = vi.fn();
            vi.stubGlobal('alert', says);
            mount(<LoginModal />);
            await act(async () => { await performLogin('a@example.test', 'x', false, false); });
            expect(says).toHaveBeenCalledTimes(1);
            forStaff(says.mock.calls[0][0]);
            expect(viewState.loginBusy).toBe(false);
        });
});

describe('Google Sheet', () => {
    const SCRIPT = 'https://script.google.com/macros/s/AKfyStaffWords/exec';
    const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
    const unreachable = (text: string) => vi.fn(async () => { throw new TypeError(text); });

    beforeEach(() => {
        configureFixtureBackend('staff-error-language');
        firebaseState.auth = { currentUser: { uid: 'staff-1' } } as any;
        acceptFixtureSession();
        clearCustomerDataTableCache();
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: SCRIPT + '?code={barcode}', phoneField: 'phone', codField: 'cod', dodField: 'dod' }));
    });

    async function pullTable(reply: any) {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        vi.stubGlobal('fetch', reply);
        const pulled = fetchCustomerDataTableRows(true);
        await vi.advanceTimersByTimeAsync(5000);
        await pulled;
        expect(lookupState.customerDataTableLastFailedAt).toBeGreaterThan(0);
        return viewState.customerTableStatus;
    }

    it.each(OFFLINE)('តារាងអតិថិជន ៖ ភ្ជាប់មិនបាន (%s) ➜ ប្រាប់ឲ្យពិនិត្យអ៊ីនធឺណិត', async (_browser, text) => {
        const says = await pullTable(unreachable(text));
        forStaff(says);
        expect(says).toMatch(/អ៊ីនធឺណិត/);
    });

    it.each([['unauthorized', /API_KEY/], ['invalid-money', /COD\/DOD/], ['sheet-missing: tab Customers not found', /Customers/],
        ['API_KEY script property is not set - see step 2.3 in README.md', /API_KEY/]])('តារាងអតិថិជន ៖ Apps Script ឆ្លើយ «%s» ➜ ប្រាប់អ្វីត្រូវកែ', async (error, says) => {
        const shown = await pullTable(answer({ error, scriptVersion: 3 }));
        forStaff(shown);
        expect(shown).toMatch(says);
    });

    it('តារាងអតិថិជន ៖ Google ឆ្លើយជាទំព័រ «ចូលគណនី» ជំនួសទិន្នន័យ ➜ ប្រាប់ឲ្យពិនិត្យ Deploy', async () => {
        const says = await pullTable(vi.fn(async () => new Response('<!DOCTYPE html><html><title>Sign in - Google Accounts</title></html>')));
        forStaff(says);
        expect(says).toMatch(/«Who has access» ជា Anyone/);
    });

    it('តារាងអតិថិជន ៖ Google មិនឆ្លើយទាន់ពេល ➜ «អស់ពេល» · កំហុសទទេ ➜ អត្ថបទទទេ មិនគាំង', async () => {
        const says = await pullTable(vi.fn(async () => { throw new Error('Customer table fetch timed out'); }));
        expect(says).toMatch(/អស់ពេល \(Timeout\)/);
        expect(says).not.toMatch(/timed out/);
        expect([fetchFailureText(null), fetchFailureText(undefined)]).toEqual(['', '']);
    });

    it('«🔌 API» សាកល្បង ៖ Server មិនឆ្លើយទាន់ពេល ➜ ប្រាប់ថាអស់ពេល និងអ្វីត្រូវពិនិត្យ', async () => {
        const says = vi.fn();
        vi.stubGlobal('alert', says);
        vi.stubGlobal('prompt', () => 'PKG-1');
        vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Test API timed out'); }));
        mount(<LookupApiConfigModal />);
        step(() => selectLookupMode('custom'));
        setFieldValue('lookupApiUrlInput', SCRIPT + '?code={barcode}&key=synthetic');
        await act(async () => { await testLookupApiConfig(); });
        expect(says.mock.calls.map((call) => call[0])).toEqual([expect.stringMatching(/អស់ពេល \(Timeout\)/)]);
        expect(says.mock.calls[0][0]).not.toMatch(/timed out/);
    });

    it.each(OFFLINE)('«🔌 API» សាកល្បង ៖ ភ្ជាប់មិនបាន (%s) ➜ ប្រាប់ជាខ្មែរ', async (_browser, text) => {
        const says = vi.fn();
        vi.stubGlobal('alert', says);
        vi.stubGlobal('prompt', () => 'PKG-1');
        vi.stubGlobal('fetch', unreachable(text));
        mount(<LookupApiConfigModal />);
        step(() => selectLookupMode('custom'));
        setFieldValue('lookupApiUrlInput', SCRIPT + '?code={barcode}&key=synthetic');
        await act(async () => { await testLookupApiConfig(); });
        expect(says).toHaveBeenCalledTimes(1);
        forStaff(says.mock.calls[0][0]);
        expect(says.mock.calls[0][0]).toMatch(/អ៊ីនធឺណិត/);
    });

    it.each(OFFLINE)('«នាំចូល Excel ទៅ Sheet» ៖ ភ្ជាប់មិនបាន (%s) ➜ ការតភ្ជាប់ · ស្ថានភាព · Column', async (_browser, text) => {
        vi.stubGlobal('fetch', unreachable(text));
        mount(<SheetImportModal />);
        step(() => Object.assign(sheetImportState, { sheetImportUrl: SCRIPT, sheetImportPassword: 'synthetic', sheetImportBusy: false, sheetImportSheetRows: [['Barcode', 'COD']] }));
        setFieldValue('siHeaderRowInput', '1');
        await act(async () => { await refreshSheetImportStatus(); await applySheetImportHeaderRow(); });
        for (const id of ['siConfigMsg', 'siMapMsg']) {
            const shown = byId(id).textContent || '';
            forStaff(shown);
            expect(shown, id).toMatch(/អ៊ីនធឺណិត/);
        }
        step(() => clearSheetImportSession());
    });
});

describe('កន្លែងដែលបង្ហាញ `.message` របស់កំហុសផ្ទាល់លើអេក្រង់', () => {
    const SHOWS = /^(?:showToast|alert|askInApp|reannounceOrShowToast|setSheetImportMsg)$/;
    const ALLOWED: Record<string, string> = {
        'features/auth.ts performLogin': 'adapter ទាំងពីរបកប្រែរួច ៖ withFirebaseAuthOwnership() · authErrorMessage()',
        'features/export.ts exportRowsForRequest': 'buildExportRows() បោះតែប្រយោគខ្មែររបស់ខ្លួន',
        'features/license.ts submitActivationKey': 'កំហុសក្នុងកូដដែលមិននឹកស្មាន ៖ ប្រយោគខ្មែរនៅមុខ · អត្ថបទដើមសម្រាប់អ្នកលក់',
        'features/restore.ts resyncAfterFailedRestore': 'ប្រយោគខ្មែរប្រាប់អ្វីត្រូវធ្វើ · «មូលហេតុ» ដើមសម្រាប់អ្នកជំនួយ',
        'features/sheet-import.ts applySheetImportHeaderRow': 'callSheetImportApi() បោះតែប្រយោគខ្មែរ',
        'features/sheet-import.ts handleSheetImportFile': 'readSheetImportWorkbook() · validateSheetImportDelimitedBytes() បោះតែប្រយោគខ្មែរ',
        'features/sheet-import.ts refreshSheetImportStatus': 'callSheetImportApi() បោះតែប្រយោគខ្មែរ',
        'features/sheet-import.ts saveSheetImportConfig': 'callSheetImportApi() បោះតែប្រយោគខ្មែរ'
    };
    it('កន្លែងថ្មីត្រូវមានហេតុផលក្នុងបញ្ជីនេះ', () => {
        const src = resolve(process.cwd(), 'src');
        const found = new Set<string>();
        const bare = (node: ts.Expression): ts.Expression => ts.isParenthesizedExpression(node) || ts.isAsExpression(node) ? bare(node.expression) : node;
        for (const name of readdirSync(src, { recursive: true }) as string[]) {
            if (!/\.tsx?$/.test(name)) continue;
            const file = ts.createSourceFile(name, readFileSync(resolve(src, name), 'utf8'), ts.ScriptTarget.Latest, true);
            const raw = (node: ts.Node): boolean => {
                if (ts.isBinaryExpression(node) && /^[=!]==?$/.test(node.operatorToken.getText())) return false;
                const caught = (one: ts.Expression | undefined) => !!one && /^(?:e|err|error)$/.test(bare(one).getText());
                const reads = (one: ts.Expression, names: RegExp) => ts.isCallExpression(one) && names.test(one.expression.getText()) && caught(one.arguments[0]);
                if (ts.isPropertyAccessExpression(node) && node.name.text === 'message' && (caught(node.expression) || reads(bare(node.expression), /^(?:failureOf|fieldsOf)$/))) return true;
                if (ts.isCallExpression(node) && reads(node, /^failureText$/)) return true;
                return ts.forEachChild(node, (child) => raw(child) || undefined) === true;
            };
            const visit = (node: ts.Node, owner: string) => {
                const next = ts.isFunctionDeclaration(node) && node.name ? node.name.text : owner;
                const shown = ts.isCallExpression(node) && SHOWS.test(node.expression.getText()) ? [...node.arguments]
                    : ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && /^(?:viewState|\w+State)\.\w+$/.test(node.left.getText()) ? [node.right] : [];
                if (shown.some(raw)) found.add(name.replace(/\\/g, '/') + ' ' + next);
                ts.forEachChild(node, (child) => visit(child, next));
            };
            visit(file, '');
        }
        expect([...found].sort()).toEqual(Object.keys(ALLOWED).sort());
    }, 20000);
});
