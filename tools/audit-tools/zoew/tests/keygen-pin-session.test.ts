import { pbkdf2Sync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountKeygenPage } from './helpers/keygen-page';

// ZoeKeyGen ៖ PIN ការពារ Config និង Signing Key · Signing Key ក្នុង session ត្រូវ encrypt · Role ត្រូវអានបានពី Server ពិត
const ORIGIN = 'https://synthetic-zkg.firebaseio.com';
const CONFIG = { apiKey: 'synthetic', authDomain: 'a.example', databaseURL: ORIGIN, projectId: 'synthetic' };
const PIN = 'synthetic-pin';
const HASH_KEY = 'zoew_security_pin_hash', SIGNING = 'zoekeygen_signing_key_enc';
const JWK = { kty: 'EC', crv: 'P-256', d: 'synthetic-private-part', x: 'synthetic-x', y: 'synthetic-y' };
let ctx: any, run: (code: string) => any, copied: string[];
const el = (id: string) => document.getElementById(id) as any;
const open = () => [...document.querySelectorAll('.modal.active')].map((modal) => modal.id);
const toasts = () => [...document.querySelectorAll('#toastContainer .toast')].map((toast) => toast.textContent);
const alerts = () => ctx.alert.mock.calls.splice(0).map(([text]: [string]) => text);
const type = (id: string, value: string) => { el(id).value = value; };
const signedIn = (user: any = { uid: 'seller', getIdToken: async () => 'synthetic-token' }) => {
    ctx.user = user;
    run(`isSignedInUiActive = true; authButtonIsLoggedIn = true; auth = { currentUser: user, app: { options: { databaseURL: '${ORIGIN}' } } }; db = {};`);
};
const mount = (extra: Record<string, unknown> = {}) => { ({ ctx, run, copied } = mountKeygenPage(extra)); };
// A browser whose storage is full: reads work, every write throws. The page captures the stores when it opens.
const mountFull = () => {
    const refused = vi.fn(() => { throw new Error('QuotaExceededError'); });
    for (const name of ['localStorage', 'sessionStorage'] as const) {
        const store = window[name];
        vi.spyOn(window, name, 'get').mockReturnValue({ getItem: (key: string) => store.getItem(key), removeItem: (key: string) => store.removeItem(key), clear: () => store.clear(), setItem: refused } as any);
    }
    mount();
    return refused;
};

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (window as any).ZoeLicense = {
        signNewKey: vi.fn(async (jwk: any) => ({ keyString: jwk.d })), getServerNow: () => Date.now(), getTrustedServerNow: () => Date.now(), getServerTimeOffset: () => 0,
        verifyKeyString: vi.fn(async (key: string) => ({ valid: key === JWK.d })), generateKeyPair: vi.fn(async () => ({ publicKeyJwk: { x: 'pub' }, privateKeyJwk: JWK }))
    };
    mount();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); delete (window as any).ZoeLicense; delete (window as any).firebaseSDK; document.body.innerHTML = ''; });

const setPin = async (pin = PIN) => { type('newSecurityPinInput', pin); await run('saveNewSecurityPin()'); };
const enter = async (pin: string) => { type('securityPinInput', pin); await run('verifySecurityPin()'); };

describe('Security PIN', () => {
    it('PIN ថ្មី ៖ ខ្លីពេក ➜ បដិសេធ · ត្រឹមត្រូវ ➜ រក្សាតែ hash PBKDF2 (មិនមែន PIN) រួចបើក Config', async () => {
        run('openConfigFlow()');
        expect(open()).toEqual(['pinSetupModal']);
        for (const short of ['', '     ', '12345']) {
            await setPin(short);
            expect([localStorage.getItem(HASH_KEY), el('newSecurityPinInput').value, open()], short).toEqual([null, '', ['pinSetupModal']]);
        }
        expect(alerts()).toEqual(Array(3).fill('Security PIN ត្រូវមានយ៉ាងតិច ៦ តួអក្សរ ដើម្បីសុវត្ថិភាព!'));
        localStorage.setItem('zoew_firebase_config', '{"saved":1}');
        await setPin();
        expect(localStorage.getItem(HASH_KEY)).toBe('pbkdf2:' + pbkdf2Sync(PIN, 'zoekeygen_pin_verify_v1', 150000, 32, 'sha256').toString('hex'));
        expect(JSON.stringify({ ...localStorage })).not.toContain(PIN);
        expect([open(), el('newSecurityPinInput').value, el('firebaseConfigInput').value]).toEqual([['configModal'], '', '{"saved":1}']);
    });

    it('PIN ត្រូវ ➜ បើកអ្វីដែលបានសុំ · PIN ខុស ➜ មិនបើក ហើយរាប់', async () => {
        await setPin();
        run("closeModal('configModal')");
        const asked = vi.fn();
        ctx.asked = asked;
        run("requestPinBeforeConfig(asked, 'សាកល្បង')");
        expect([open(), el('pinModalMsg').textContent]).toEqual([['pinModal'], 'សាកល្បង']);
        await enter('synthetic-pim');
        expect([asked.mock.calls.length, open(), localStorage.getItem('zoew_pin_fail_count'), el('securityPinInput').value]).toEqual([0, ['pinModal'], '1', '']);
        expect(alerts()).toEqual(['លេខ PIN មិនត្រឹមត្រូវទេ!']);
        await enter(PIN);
        expect([asked.mock.calls, open(), localStorage.getItem('zoew_pin_fail_count')]).toEqual([[[PIN]], [], null]);
        run('openConfigFlow()');
        await enter(PIN);
        expect(open()).toEqual(['configModal']);
    });

    it('PIN ខុស ៥ ដង ➜ ចាក់សោ ១ នាទី ៖ PIN ត្រូវក៏មិនបើក · ផុតនាទី ➜ បើកវិញ ហើយរាប់ពីសូន្យ', async () => {
        const now = vi.fn(() => 1_800_000_000_000);
        class Clock extends Date { static override now() { return now(); } }
        mount({ Date: Clock });
        await setPin();
        run("closeModal('configModal'); openConfigFlow();");
        for (let i = 0; i < 5; i++) await enter('wrong-pin-' + i);
        expect(alerts()).toEqual([...Array(4).fill('លេខ PIN មិនត្រឹមត្រូវទេ!'), 'បញ្ចូល PIN ខុសច្រើនដងពេក! សូមរង់ចាំ ១ នាទី។']);
        now.mockReturnValue(1_800_000_059_999);
        await enter(PIN);
        expect([open(), alerts()]).toEqual([['pinModal'], ['បញ្ចូល PIN ខុសច្រើនដងពេក! សូមរង់ចាំ 1 វិនាទី។']]);
        now.mockReturnValue(1_800_000_060_000);
        await enter('wrong-again');
        expect(alerts()).toEqual(['លេខ PIN មិនត្រឹមត្រូវទេ!']);
        await enter(PIN);
        expect([open(), localStorage.getItem('zoew_pin_lockout_until')]).toEqual([['configModal'], null]);
    });

    it('PIN ខុស ៥ ដងពេលម៉ោងលឿន ៦ ម៉ោង ➜ ម៉ោងត្រូវវិញ ➜ ចាក់សោត្រឹម ១ នាទី', async () => {
        const REAL = 1_800_000_000_000;
        const now = vi.fn(() => REAL + 6 * 3_600_000);
        class Clock extends Date { static override now() { return now(); } }
        mount({ Date: Clock });
        await setPin();
        run("closeModal('configModal'); openConfigFlow();");
        for (let i = 0; i < 5; i++) await enter('wrong-pin-' + i);
        alerts();
        now.mockReturnValue(REAL);
        await enter(PIN);
        expect([open(), alerts()]).toEqual([['pinModal'], ['បញ្ចូល PIN ខុសច្រើនដងពេក! សូមរង់ចាំ 60 វិនាទី។']]);
        now.mockReturnValue(REAL + 60_000);
        await enter(PIN);
        expect([open(), localStorage.getItem('zoew_pin_lockout_until')]).toEqual([['configModal'], null]);
    });

    it('បិទប្រអប់ ឬចាកចេញក្នុងពេលកំពុងពិនិត្យ ➜ PIN ត្រូវក៏មិនបើកអ្វី', async () => {
        await setPin();
        run("closeModal('configModal')");
        const asked = vi.fn();
        ctx.asked = asked;
        run('requestPinBeforeConfig(asked)');
        type('securityPinInput', PIN);
        const checking = run('verifySecurityPin()');
        run('invalidateSensitiveSession()');
        await checking;
        expect(asked).not.toHaveBeenCalled();
        expect(run('isVerifyingPin')).toBe(false);
        expect(alerts()).toEqual([]);
    });
});

describe('ក្រយៅដៃ ឬមុខ', () => {
    it('កំពុងស្កេន ➜ ប៊ូតុងបិទ មិនស្កេនជាន់គ្នា · PIN ដែលចងលែងត្រូវ ➜ ដកការចង', async () => {
        await setPin();
        run("closeModal('configModal')");
        localStorage.setItem(run('BIOMETRIC_STORAGE_KEY'), JSON.stringify({ mode: 'prf', credentialId: 'c', wrapped: { iv: 'i', data: 'd' } }));
        let answer!: (pin: string) => void;
        ctx.scan = vi.fn(() => new Promise((done) => { answer = done; }));
        run('biometricUnlockPin = () => scan(); openConfigFlow();');
        const button = el('pinBiometricBtn');
        expect([button.classList.contains('hidden'), button.disabled]).toEqual([false, true]);
        await run('runBiometricUnlock()');
        expect(ctx.scan).toHaveBeenCalledOnce();
        answer('');
        await vi.waitFor(() => expect(button.disabled).toBe(false));
        expect(open()).toEqual(['pinModal']);
        const wrong = run('runBiometricUnlock()');
        answer('old-pin-value');
        expect(await wrong).toBe(false);
        expect([localStorage.getItem(run('BIOMETRIC_STORAGE_KEY')), button.classList.contains('hidden'), open()]).toEqual([null, true, ['pinModal']]);
    });
});

describe('Signing Key ក្នុង session', () => {
    const load = async (key: any = JWK) => { type('privateKeyInput', typeof key === 'string' ? key : JSON.stringify(key)); await run('loadSigningKey()'); };
    const badge = () => el('signingKeyStatusBadge').textContent;

    it('Load ➜ ពិនិត្យជាមួយ Public Key ដែលបានដាក់ · «ចងចាំ» ➜ រក្សាជា cipher ដែលបើកបានតែដោយ PIN ដដែល', async () => {
        signedIn();
        await setPin();
        run("closeModal('configModal')");
        el('rememberSigningKeyCheckbox').checked = true;
        expect(badge()).toBe('មិនទាន់ Load');
        await load();
        expect([badge(), el('privateKeyInput').value, el('signingKeyForm').classList.contains('hidden'), el('signingKeyHelp').classList.contains('hidden')]).toEqual(['Loaded ✓', '', true, true]);
        const kept = sessionStorage.getItem(SIGNING)!;
        expect(Object.keys(JSON.parse(kept))).toEqual(['iv', 'data']);
        expect(JSON.parse(kept).iv).toHaveLength(12);
        expect(Buffer.from(JSON.parse(kept).data).toString('latin1')).not.toContain(JWK.d);
        expect(run('signingKeySessionKey.extractable')).toBe(false);
        const hash = localStorage.getItem(HASH_KEY)!;

        for (const [pin, back] of [[PIN, true], ['another-pin', false]] as Array<[string, boolean]>) {
            mount();
            localStorage.setItem(HASH_KEY, back ? hash : 'pbkdf2:' + pbkdf2Sync(pin, 'zoekeygen_pin_verify_v1', 150000, 32, 'sha256').toString('hex'));
            sessionStorage.setItem(SIGNING, kept);
            signedIn();
            run('requestSessionSigningKeyRestoreIfEligible()');
            expect(open()).toEqual(['pinModal']);
            await enter(pin);
            await vi.waitFor(() => expect(toasts()).toHaveLength(1));
            expect([run('JSON.stringify(signingPrivateKeyJwk)'), badge(), el('rememberSigningKeyCheckbox').checked, sessionStorage.getItem(SIGNING) === kept], pin)
                .toEqual(back ? [JSON.stringify(JWK), 'Loaded ✓', true, true] : ['null', 'មិនទាន់ Load', false, false]);
        }
        expect(toasts()[0]).toContain('មិនអាចដោះសោ Signing Key');
    });

    it('«ចងចាំ» ពេលមិនទាន់វាយ PIN ➜ សុំ PIN រួចទើបរក្សា · រក្សាមិនបាន ➜ ប្រាប់ ហើយដោះសញ្ញា', async () => {
        signedIn();
        await setPin();
        run("closeModal('configModal'); signingKeySessionKey = null;");
        el('rememberSigningKeyCheckbox').checked = true;
        await load();
        expect([open(), sessionStorage.getItem(SIGNING)]).toEqual([['pinModal'], null]);
        await enter(PIN);
        await vi.waitFor(() => expect(sessionStorage.getItem(SIGNING)).toContain('"iv"'));
        const key = run('signingKeySessionKey');
        const refused = mountFull();
        ctx.jwk = JWK;
        for (const [fault, session] of [['no PIN key', null], ['storage full', key]]) {
            signedIn();
            el('toastContainer').innerHTML = '';
            el('rememberSigningKeyCheckbox').checked = true;
            ctx.session = session;
            await run('signingPrivateKeyJwk = jwk; signingKeySessionKey = session; persistSigningKeyForSession()');
            expect([sessionStorage.getItem(SIGNING), el('rememberSigningKeyCheckbox').checked, refused.mock.calls.length], fault).toEqual([null, false, session ? 1 : 0]);
            expect(toasts()[0], fault).toContain('មិនអាចចងចាំ Signing Key');
        }
    });

    it('Key ដែលមិនផ្គូផ្គងនឹង App · Public Key · អត្ថបទខុស ➜ មិន Load', async () => {
        signedIn();
        for (const [key, message] of [[{ ...JWK, d: 'other' }, 'មិនផ្គូផ្គងនឹង Public Key'], [{ ...JWK, d: undefined }, 'នេះជា Public Key'], [{ ...JWK, crv: 'P-384' }, 'ECDSA P-256'], ['hello', 'រកមិនឃើញ JSON JWK'], ['', 'សូមបិទភ្ជាប់']] as Array<[any, string]>) {
            await load(key);
            expect([run('signingPrivateKeyJwk'), alerts().join()], message).toEqual([null, expect.stringContaining(message)]);
        }
        await load('\u201Cignored\u201D ' + JSON.stringify(JWK).replace(/"/g, '\u201D') + '\n');
        expect(run('signingPrivateKeyJwk.d')).toBe(JWK.d);
        run('clearSigningKey()');
        expect([run('signingPrivateKeyJwk'), badge()]).toEqual([null, 'មិនទាន់ Load']);
    });

    it('Keypair ថ្មី ៖ បិទមុនចម្លង Private Key ➜ សួរ · ចម្លងរួច ➜ បិទភ្លាម ហើយលុបចេញពីទំព័រ', async () => {
        const confirm = vi.fn((_text: string) => true);
        mount({ confirm, setTimeout: () => 0 });
        signedIn();
        confirm.mockReturnValueOnce(false);
        await run('generateNewKeypair()');
        expect([(window as any).ZoeLicense.generateKeyPair.mock.calls.length, open()]).toEqual([0, []]);
        await run('generateNewKeypair()');
        expect([open(), JSON.parse(el('newPrivateKeyOutput').value), JSON.parse(el('newPublicKeyOutput').value)]).toEqual([['keypairModal'], JWK, { x: 'pub' }]);
        confirm.mockClear();
        confirm.mockReturnValueOnce(false);
        run('dismissKeypairModal()');
        expect([confirm.mock.calls.length, open()]).toEqual([1, ['keypairModal']]);
        const button = [...document.querySelectorAll('#keypairModal [data-act]')].find((b: any) => (b.dataset.arg || b.dataset.args || '').includes('newPrivateKeyOutput')) as any;
        await run(`${button.dataset.act}('newPrivateKeyOutput')`);
        await vi.waitFor(() => expect(copied).toEqual([JSON.stringify(JWK)]));
        confirm.mockClear();
        run('dismissKeypairModal()');
        expect([confirm.mock.calls.length, open(), el('newPrivateKeyOutput').value]).toEqual([0, [], '']);
    });
});

describe('Firebase Config', () => {
    const save = (text: string) => { type('firebaseConfigInput', text); run('saveFirebaseConfig()'); };
    beforeEach(() => { ctx.started = vi.fn(); run('initFirebase = () => { started(); }; openModalHelper("configModal");'); });

    it('បិទភ្ជាប់ snippet ពី Firebase Console ➜ រក្សាតែវាលដែលត្រូវការ រួចភ្ជាប់', () => {
        save(`// config\nconst firebaseConfig = {\n  apiKey: "synthetic", /* key */\n  authDomain: 'a.example',\n  databaseURL: "${ORIGIN}",\n  projectId: "synthetic", region: "asia",\n};\nconst app = initializeApp(firebaseConfig);`);
        expect(JSON.parse(localStorage.getItem('zoew_firebase_config')!)).toEqual(CONFIG);
        expect([open(), ctx.started.mock.calls.length, alerts()]).toEqual([[], 1, []]);
        expect(toasts()[0]).toBe('ℹ️ រំលងវាលដែលមិនមែនរបស់ Firebase៖ region');
    });

    it('Config ខុស ឬរក្សាមិនបាន ➜ ប្រាប់មូលហេតុ · Config ចាស់នៅដដែល · ប្រអប់មិនបិទ', () => {
        localStorage.setItem('zoew_firebase_config', 'old');
        for (const [text, message] of [['', 'សូមបញ្ចូល Firebase Config!'], ['hello', 'រកមិនឃើញ Firebase Config'], ['{apiKey: }', 'អានទម្រង់ Config មិនកើតទេ'], ['{"apiKey":"a"}', 'គ្មាន databaseURL'], [`{"databaseURL":"${ORIGIN}"}`, 'ត្រូវមាន apiKey']]) {
            save(text);
            expect([localStorage.getItem('zoew_firebase_config'), open(), alerts().join()], text).toEqual(['old', ['configModal'], expect.stringContaining(message)]);
        }
        expect(ctx.started).not.toHaveBeenCalled();
        mountFull();
        ctx.started = vi.fn();
        run('initFirebase = () => { started(); }; openModalHelper("configModal");');
        save(JSON.stringify(CONFIG));
        expect([open(), alerts().join(), ctx.started.mock.calls.length]).toEqual([['configModal'], expect.stringContaining('រក្សាទុក Config មិនបាន'), 0]);
    });
});

describe('ចូលគណនី ៖ សិទ្ធិ Admin អានពី Server', () => {
    const pending = () => new Promise(() => {});
    const role = async (sdk: () => Promise<unknown>, rest: (url: string) => Promise<unknown>, connected = false) => {
        const seen: string[] = [];
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        mount({ setTimeout, clearTimeout, fetch: vi.fn((url: string) => { seen.push(url); return rest(url); }) });
        (window as any).firebaseSDK = { ref: (_db: unknown, path: string) => path, get: vi.fn(sdk) };
        localStorage.setItem('zoew_firebase_config', JSON.stringify(CONFIG));
        signedIn();
        run(`isDatabaseConnected = ${connected}`);
        const result = run('readUserRole(user)').then((value: unknown) => ['role', value], (error: Error) => ['error', error.message]);
        return { seen, result };
    };
    const answer = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });
    const snap = (value: unknown) => async () => ({ val: () => value });

    it('WebSocket ជាប់គាំង ➜ អានតាម REST ជាមួយ token របស់អ្នកប្រើ', async () => {
        const { seen, result } = await role(pending, answer('admin'));
        expect(await result).toEqual(['role', 'admin']);
        expect(seen).toEqual([`${ORIGIN}/user_roles/seller.json?auth=synthetic-token`]);
        expect(run('lastRoleRestOutcome')).toBe('ok');
    });

    it('REST បដិសេធ ➜ រង់ចាំ SDK · SDK ឆ្លើយមុន ➜ ប្រើភ្លាម', async () => {
        let reply!: (value: unknown) => void;
        const late = await role(() => new Promise((done) => { reply = done; }), answer({ error: 'denied' }, 401));
        await vi.advanceTimersByTimeAsync(10);
        expect(run('lastRoleRestOutcome')).toBe('http 401');
        reply({ val: () => 'user' });
        expect(await late.result).toEqual(['role', 'user']);
        const fast = await role(snap('admin'), pending as any);
        expect(await fast.result).toEqual(['role', 'admin']);
    });

    it('ទាំងពីរបរាជ័យ ➜ កំហុសពិតភ្លាម · ទាំងពីរស្ងាត់ ➜ ប្រាប់ថាយឺត រួចអស់ពេល', async () => {
        const refused = await role(async () => { throw new Error('permission_denied'); }, answer(null, 503));
        expect(await refused.result).toEqual(['error', 'permission_denied']);
        const silent = await role(pending, pending as any);
        const done = vi.fn();
        void silent.result.then(done);
        await vi.advanceTimersByTimeAsync(run('SLOW_NETWORK_NOTICE_MS'));
        expect(toasts()).toEqual(['⚠️ បណ្ដាញយឺត! កំពុងភ្ជាប់ Server... សូមរង់ចាំបន្តិច']);
        expect(done).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(run('ROLE_CHECK_CONNECT_WAIT_MS'));
        expect(done).toHaveBeenCalledWith(['error', expect.stringContaining('timed out')]);
    });

    it('databaseURL ក្រៅ Firebase ➜ token មិនត្រូវផ្ញើទៅទេ', async () => {
        const { seen, result } = await role(snap('admin'), answer('admin'));
        await result;
        await vi.advanceTimersByTimeAsync(10);
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ ...CONFIG, databaseURL: 'https://firebaseio.com.example' }));
        await expect(run('readUserRoleViaRest(user)')).rejects.toThrow('unavailable');
        expect(seen.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
        expect(run('lastRoleRestOutcome')).toContain('non-firebase');
    });

    it('ផ្តាច់សំណើពីខាងក្រៅ ➜ AbortError ភ្លាម ហើយសំណើពិតត្រូវផ្តាច់', async () => {
        let inner!: AbortSignal;
        mount({ fetch: vi.fn((_url: string, opts: any) => { inner = opts.signal; return pending(); }) });
        const outer = new AbortController();
        ctx.outer = outer;
        const result = run("fetchWithTimeout('https://a.example', { signal: outer.signal }, 60000, 'late')").catch((error: Error) => error.name);
        outer.abort();
        expect([await result, inner.aborted]).toEqual(['AbortError', true]);
        expect(await run("fetchWithTimeout('https://a.example', { signal: outer.signal }, 60000, 'late')").catch((error: Error) => error.name)).toBe('AbortError');
        expect(ctx.fetch).toHaveBeenCalledOnce();
    });

    it('ចម្លើយដែលអានតួមិនបាន ➜ កំហុសភ្លាម មិនរង់ដល់អស់ពេល', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        mount({ setTimeout, clearTimeout, fetch: async () => new Response('{broken') });
        const failed = vi.fn();
        void run("fetchWithTimeout('https://a.example', {}, 60000, 'late', (res) => res.json())").catch(failed);
        await vi.waitFor(() => expect(failed).toHaveBeenCalled());
        expect(failed.mock.calls[0][0].name).toBe('SyntaxError');
        expect(vi.getTimerCount()).toBe(0);
    });

    it('ប៊ូតុង «ចូល/ចាកចេញ» ធ្វើតាមស្ថានភាពពិត · បើកប្រអប់ចូល ➜ សម្អាត PIN និងបំពេញអ៊ីមែលដែលបានចងចាំ', async () => {
        const out = vi.fn();
        ctx.out = out;
        run('logoutApp = () => { out(); }; updateAuthButton(true); navAuthFlow();');
        expect([el('navAuthBtn').textContent, out.mock.calls.length, open()]).toEqual(['🚪 ចាកចេញ', 1, []]);
        localStorage.setItem('remembered_email', 'seller@example.com');
        const lists = ['kgAttentionList', 'kgHomeShopText', 'kgHomeKeyText', 'kgLiveList', 'kgHomeLiveText', 'sbLiveLegend'];
        for (const id of lists) el(id).textContent = 'ហាងរបស់គណនីមុន';
        for (const id of ['kgLiveCard', 'kgHomeLiveText']) el(id).classList.remove('hidden');
        for (const id of ['securityPinInput', 'newSecurityPinInput', 'loginPasswordInput', 'keySearchInput', 'kgAskDaysInput']) type(id, 'secret');
        run('updateAuthButton(false); navAuthFlow();');
        expect([el('navAuthBtn').textContent, out.mock.calls.length, open()]).toEqual(['🔑 ចូល', 1, ['loginModal']]);
        expect(['securityPinInput', 'newSecurityPinInput', 'loginPasswordInput', 'keySearchInput', 'kgAskDaysInput'].map((id) => el(id).value)).toEqual(['', '', '', '', '']);
        expect([lists.filter((id) => el(id).textContent.includes('គណនីមុន')), el('kgLiveCard').classList.contains('hidden'), el('kgHomeLiveText').classList.contains('hidden')]).toEqual([[], true, true]);
        expect([el('loginEmailInput').value, el('rememberMeCheckbox').checked]).toEqual(['seller@example.com', true]);
        localStorage.removeItem('remembered_email');
        run('showLoginModalWithPrefill()');
        expect([el('loginEmailInput').value, el('rememberMeCheckbox').checked]).toEqual(['', false]);
    });
});
