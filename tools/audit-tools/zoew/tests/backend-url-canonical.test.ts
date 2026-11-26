import { describe, expect, it } from 'vitest';
import { normalizeFirebaseConfig } from '../../../../ZoeW/src/features/config';
import { inviteScopeOf } from '../../../../ZoeW/src/features/account';
import { canonicalServerUrl } from '../../../../ZoeW/src/services/supabase-config';

// ⛔ scope ស្តារ (`zoew_restore_policy/shop.scope`) ត្រូវតែស្មើគ្នាត្រង់ៗ រវាង App (URL ក្នុង Config ដែលរក្សាទុក) ·
//    Function (`configuredOrigin()` ➜ `new URL(…).origin`) · ZoeKeyGen/firebase-provision (origin)។ URL ដែលវាយ/បិទភ្ជាប់
//    ជាអក្សរធំ · `:443` · «/» ចុង ត្រូវក្លាយជា origin ពេលរក្សាទុក ➜ មិនមែន 🔒 ស្តារ ដោយសារទម្រង់ URL។
const policyScopeBase = (url: string) => new URL(url).origin;

describe('URL server ក្នុង Config ក្លាយជា origin (scope ស្តារ ដូច Function និង ZoeKeyGen)', () => {
    it.each([
        'HTTPS://ABCDEFGHIJ.supabase.co',
        'https://abcdefghij.supabase.co/',
        'https://abcdefghij.supabase.co:443',
        ' https://AbcdefghiJ.supabase.co:443/ '
    ])('Supabase %j ➜ origin', (typed) => {
        const { config } = normalizeFirebaseConfig(JSON.stringify({ supabaseUrl: typed, supabaseKey: 'sb_publishable_fixture' }));
        expect(config.supabaseUrl).toBe('https://abcdefghij.supabase.co');
        expect(config.supabaseUrl).toBe(policyScopeBase(typed.trim()));
    });

    it.each([
        'https://Shop-Default-RTDB.asia-southeast1.firebasedatabase.app/',
        'HTTPS://shop-default-rtdb.asia-southeast1.firebasedatabase.app:443'
    ])('Firebase databaseURL %j ➜ origin', (typed) => {
        const { config } = normalizeFirebaseConfig(JSON.stringify({ apiKey: 'AIzaFixture', databaseURL: typed }));
        expect(config.databaseURL).toBe('https://shop-default-rtdb.asia-southeast1.firebasedatabase.app');
        expect(config.databaseURL).toBe(policyScopeBase(typed));
    });

    it('ទិសផ្ទុយ ៖ URL ដែលមាន query (emulator `?ns=`) ឬ path មិនត្រូវកាត់ចោល', () => {
        expect(normalizeFirebaseConfig(JSON.stringify({ apiKey: 'AIzaFixture', databaseURL: 'http://127.0.0.1:9000?ns=shop-fixture' })).config.databaseURL)
            .toBe('http://127.0.0.1:9000?ns=shop-fixture');
        expect(canonicalServerUrl('https://example.test/base/')).toBe('https://example.test/base');
        expect(canonicalServerUrl('not a url/')).toBe('not a url');
        expect(canonicalServerUrl(undefined)).toBe('');
    });

    it('URL ដែលស្តង់ដាររួច មិនប្រែ (Config ដែលមានស្រាប់ · journal ចងតាមហាងដដែល)', () => {
        for (const url of ['https://abcdefghij.supabase.co', 'http://127.0.0.1:54321', 'https://shop-default-rtdb.firebaseio.com']) {
            expect(canonicalServerUrl(url)).toBe(url);
        }
    });

    it('Link អញ្ជើញពី ZoeKeyGen ចាស់ (URL អក្សរធំ) ➜ ការអញ្ជើញនៅចងនឹង Config ដែលរក្សាទុក (មិនបាត់)', () => {
        const typed = 'HTTPS://ABCDEFGHIJ.supabase.co/';
        const saved = normalizeFirebaseConfig(JSON.stringify({ supabaseUrl: typed, supabaseKey: 'sb_publishable_fixture' })).config.supabaseUrl;
        expect(inviteScopeOf(typed)).toBe(saved);
        expect(inviteScopeOf('')).toBe('');
    });
});
