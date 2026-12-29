import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountKeygenPage } from './helpers/keygen-page';

const NOW = Date.UTC(2026, 8, 20, 5);
const DAY = 86400000;
let ctx: any;
let run: (code: string) => any;
const row = (id: string, expiresAt: number | null, changes: any = {}) => ({ id, note: 'note-' + id, scope: 'ZOE', paths: ['ZOE'], revoked: false, expiresAt, maxDevices: 1,
    seatDevices: [], inconsistent: false, ...changes, perApp: { ZOE: { revoked: changes.revoked === true, expiresAt, ...(changes.secure ? { seatProtocol: 2 } : {}) } } });
const chips = () => Object.fromEntries([...document.querySelectorAll('#keyFilterBar [data-filter]')].map((chip) => [chip.getAttribute('data-filter'), chip.querySelector('span')!.textContent]));
const chosen = () => [...document.querySelectorAll('#keyFilterBar [data-filter]')].filter((chip) => chip.classList.contains('on') || chip.getAttribute('aria-pressed') === 'true')
    .map((chip) => [chip.getAttribute('data-filter'), chip.classList.contains('on'), chip.getAttribute('aria-pressed')]);
const shown = () => [...document.querySelectorAll('#keyListBody .kg-item code')].map((el) => el.textContent);

beforeEach(() => {
    (window as any).ZoeLicense = { getServerNow: () => NOW, getServerTimeOffset: () => 40, syncServerTime: vi.fn(async () => true), getTrustedServerNow: () => NOW };
    ({ ctx, run } = mountKeygenPage());
    ctx.rows = [row('GOOD', NOW + 90 * DAY), row('SOON', NOW + 2 * DAY), row('PAST', NOW - DAY), row('CLOSED', NOW + 90 * DAY, { revoked: true }), row('SEATS', NOW - DAY, { secure: true })];
    run('keyListCache = rows; renderKeyList();');
});
afterEach(() => { delete (window as any).ZoeLicense; document.body.innerHTML = ''; });

describe('KeyGen ៖ បញ្ជី Key', () => {
    it('ចំនួនលើតម្រងរាប់ Key តាមស្ថានភាពពិត ៖ Key ជិតផុតនៅតែសកម្ម ហើយ Key ឧបករណ៍សុវត្ថិភាពដែលមិនទាន់អាន ចូលតែ «មិនទាន់ផ្ទៀង»', () => {
        expect(run('KG_SOON_MS')).toBeGreaterThan(2 * DAY);
        expect(chips()).toEqual({ all: '៥', active: '២', soon: '១', off: '២', unverified: '១' });
        expect(chosen()).toEqual([['all', true, 'true']]);
        expect(shown()).toEqual(['GOOD', 'SOON', 'PAST', 'CLOSED', 'SEATS']);
    });

    it.each([['active', ['GOOD', 'SOON']], ['soon', ['SOON']], ['off', ['PAST', 'CLOSED']], ['unverified', ['SEATS']], ['all', ['GOOD', 'SOON', 'PAST', 'CLOSED', 'SEATS']]])('តម្រង «%s» បង្ហាញតែ Key ក្នុងក្រុមនោះ ហើយប៊ូតុងតែមួយសម្គាល់ថាជ្រើស', (filter, ids) => {
        run(`setKeyFilter('off'); setKeyFilter('${filter}');`);
        expect(shown()).toEqual(ids);
        expect(chosen()).toEqual([[filter, true, 'true']]);
        expect([...document.querySelectorAll('#keyFilterBar [aria-pressed="false"]')]).toHaveLength(4);
    });

    it('Key ដែល Server សុវត្ថិភាពគ្រប់គ្រង ➜ មិនបង្ហាញថាផុត ឬសកម្មតាមបញ្ជីចាស់', () => {
        const item = [...document.querySelectorAll('#keyListBody .kg-item')].find((el) => el.querySelector('code')!.textContent === 'SEATS')!;
        expect(item.querySelector('.badge-expired')).toBeNull();
        expect(item.querySelector('.badge-active')).toBeNull();
        expect(item.querySelector('[data-action="secure-inventory"]')).not.toBeNull();
    });
});

describe('KeyGen ៖ អ្នកស្តាប់ការតភ្ជាប់ និងម៉ោង Server', () => {
    const listeners: Record<string, { next: (snap: any) => void }> = {};
    const off = vi.fn();
    const send = (path: string, value: unknown) => listeners[path].next({ val: () => value });
    beforeEach(() => {
        off.mockReset();
        ctx.sdk = { off, onValue: (ref: any, next: any) => { listeners[ref.path] = { next }; return () => {}; } };
        run("db = {}; fb = sdk; dbRefConnected = { path: 'connected' }; dbRefServerTimeOffset = { path: 'offset' }; auth = null;");
    });

    it('offset 0 មុនភ្ជាប់មិនមែនម៉ោង Server ៖ រង់ចាំដល់ភ្ជាប់ពិតទើបយកម៉ោង ហើយដាស់អ្នករង់ចាំ', async () => {
        const woken = vi.fn();
        ctx.woken = woken;
        run('serverTimeSyncWaiters = [woken]; attachInfoListeners();');
        send('offset', 0);
        expect((window as any).ZoeLicense.syncServerTime).not.toHaveBeenCalled();
        send('connected', true);
        send('offset', 0);
        await vi.waitFor(() => expect(woken).toHaveBeenCalledOnce());
        expect(run('[serverTimeSynced, serverTimeOffsetMs].join()')).toBe('true,40');
        run('clearReconnectWatchdog();');
    });

    it('ដោះអ្នកស្តាប់របស់ Config ចាស់ ➜ off ទាំងពីរ ហើយចម្លើយយឺតមិនប្រែថា «ភ្ជាប់»', () => {
        run('attachInfoListeners();');
        off.mockReset();
        run('detachInfoListeners();');
        expect(off.mock.calls.map(([ref]) => ref.path)).toEqual(['connected', 'offset']);
        send('connected', true);
        expect(run('isDatabaseConnected')).toBe(false);
        expect(run('hasEverConnectedToDatabase')).toBe(false);
    });
});

describe('KeyGen ៖ បញ្ជី Key និងការកែ ពី Server', () => {
    const text = () => document.getElementById('keyListBody')!.textContent!;
    const toasts = () => [...document.querySelectorAll('#toastContainer .toast')].map((toast) => toast.textContent);
    const alerts = () => ctx.alert.mock.calls.splice(0).map(([message]: [string]) => message);
    const later = () => { let done!: (value?: unknown) => void, fail!: (error: Error) => void; const promise = new Promise((yes, no) => { done = yes; fail = no; }); return { promise, done, fail }; };
    const OLD = 'OLD0000000000000', NEW = 'NEW0000000000000', MID = 'MID0000000000000', BASE = 'https://synthetic-zkg.firebaseio.com';
    let tree: any;
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        tree = {
            license_keys: { ZOE: { [OLD]: { expiresAt: NOW + DAY, revoked: false, maxDevices: 1 }, [NEW]: { expiresAt: NOW + 90 * DAY, revoked: false, maxDevices: 2 }, [MID]: { expiresAt: NOW + 90 * DAY, revoked: true } } },
            license_keys_meta: { ZOE: { [OLD]: { issuedAt: NOW - 9 * DAY, note: 'ចាស់' }, [NEW]: { issuedAt: NOW - DAY, note: 'ថ្មី' }, [MID]: { issuedAt: NOW - 5 * DAY, note: 'កណ្តាល' } } }
        };
        const at = (path: string) => path.split('/').reduce((node: any, key) => node?.[key], tree) ?? null;
        ctx.sdk = { ref: (_db: unknown, path = '') => path, get: vi.fn(async (path: string) => ({ exists: () => at(path) !== null, val: () => at(path) })), update: vi.fn(async () => {}) };
        ctx.fetch = vi.fn(async (url: string) => new Response(JSON.stringify(at(url.slice(BASE.length + 1, -'.json'.length)))));
        (window as any).ZoeLicense.getServerTimeGeneration = () => 1;
        run(`fb = sdk; db = { app: { options: { databaseURL: '${BASE}' } } }; isSignedInUiActive = true; auth = { currentUser: { uid: 'seller' }, app: { options: { databaseURL: '${BASE}' } } };`);
    });
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

    it('Key ថ្មីបង្អស់នៅលើគេ ជាមួយកំណត់ចំណាំ និងស្ថានភាពពី Server · អានមិនបាន ➜ ប្រាប់ មិនមែនបញ្ជីទទេ', async () => {
        await run('refreshKeyList()');
        expect(shown()).toEqual([NEW, MID, OLD]);
        expect(text()).toMatch(/ថ្មី[\s\S]*កណ្តាល[\s\S]*ចាស់/);
        expect(chips()).toEqual({ all: '៣', active: '២', soon: '១', off: '១', unverified: '០' });
        ctx.sdk.get.mockRejectedValue(new Error('permission_denied'));
        await run('refreshKeyList()');
        expect(text()).toBe('មិនអាចផ្ទុកទិន្នន័យបានទេ');
    });

    it('Revoke ៖ Server បដិសេធ ➜ ប្រាប់ថាមិនបាន · Server ទទួល ➜ ប្រាប់ថាបាន', async () => {
        await run('refreshKeyList()');
        ctx.sdk.update.mockRejectedValueOnce(new Error('permission_denied'));
        await run(`toggleRevokeKey('${NEW}')`);
        expect([alerts(), toasts()]).toEqual([['មិនអាចធ្វើបច្ចុប្បន្នភាពបានទេ!'], []]);
        await run(`toggleRevokeKey('${NEW}')`);
        expect([alerts(), toasts(), ctx.sdk.update.mock.calls.at(-1)]).toEqual([[], ['✅ Key ត្រូវបាន Revoke!'], ['license_keys/ZOE/' + NEW, { revoked: true }]]);
        await run('refreshKeyList()');
        await run(`toggleRevokeKey('${MID}')`);
        expect(ctx.sdk.update.mock.calls.at(-1)).toEqual(['license_keys/ZOE/' + MID, { revoked: false }]);
    });

    it('កំណត់ចំនួនឧបករណ៍ដែលអស់ពេល ➜ «មិនទាន់បញ្ជាក់» · លទ្ធផលមកយឺត (បាន ឬបដិសេធ) ➜ អានបញ្ជីពិតឡើងវិញ', async () => {
        await run('refreshKeyList()');
        ctx.prompt = () => '4';
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        ctx.setTimeout = setTimeout;
        ctx.clearTimeout = clearTimeout;
        for (const lands of [true, false]) {
            const write = later();
            ctx.sdk.update.mockReturnValueOnce(write.promise);
            const setting = run(`setKeySeatLimit('${NEW}')`);
            await vi.advanceTimersByTimeAsync(15000);
            await setting;
            expect([alerts().join(), toasts()]).toEqual([expect.stringContaining('មិនទាន់បញ្ជាក់'), []]);
            ctx.sdk.get.mockClear();
            if (lands) write.done(); else write.fail(Object.assign(new Error('permission_denied'), { noRetry: true }));
            await vi.advanceTimersByTimeAsync(0);
            expect(ctx.sdk.get.mock.calls.map(([path]: [string]) => path), String(lands)).toEqual(['license_keys', 'license_keys_meta', 'license_seats']);
            expect(toasts()).toEqual(lands ? ['✅ Key នេះ Activate បានលើឧបករណ៍ 4 ហើយ (ចុះយឺត)!'] : []);
            document.getElementById('toastContainer')!.innerHTML = '';
        }
    });

    it('បង្កើត Key ដែលចុះយឺត តែមិនទាន់អាចបង្ហាញសោ ➜ ប្រាប់ឲ្យ Refresh មិនស្ងាត់', async () => {
        (window as any).ZoeLicense.signNewKey = async () => ({ keyString: 'KEY', payload: { id: 'LATE000000000000', exp: 9, iat: 1 } });
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        ctx.setTimeout = setTimeout;
        ctx.clearTimeout = clearTimeout;
        const write = later();
        ctx.sdk.update.mockReturnValueOnce(write.promise);
        run("signingPrivateKeyJwk = { d: 'x' }; document.getElementById('genDaysInput').value = '30';");
        const generating = run('generateLicenseKey()');
        await vi.advanceTimersByTimeAsync(25000);
        await generating;
        expect(alerts().join()).toContain('មិនទាន់បញ្ជាក់');
        write.done();
        await vi.advanceTimersByTimeAsync(0);
        expect(toasts()).toEqual(['⚠️ សូមចុច Refresh ហើយបន្តរៀបចំ Key សុវត្ថិភាពពីតារាង។']);
    });

    it('រូបភាព QR ៖ ការ៉េខ្មៅតាម QR ពិត មានគែមស · Link គ្មាន ឬគូរមិនបាន ➜ មិនអះអាងថារក្សារួច', () => {
        const drawn: any[] = [], saved: string[] = [];
        const paint: any = { fillStyle: '', fillRect: (...box: number[]) => drawn.push([paint.fillStyle, ...box]) };
        const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(paint);
        vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA');
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download + ' ' + this.href); });
        const make = () => ({ addData: vi.fn(), make: vi.fn(), getModuleCount: () => 2, isDark: (r: number, c: number) => r === 0 && c === 1 });
        (window as any).qrcode = ctx.qrcode = vi.fn(make);
        expect(run('saveSetupLinkQr()')).toBe(false);
        run("lastGeneratedSetupLink = 'https://shop.example/#setup=x'");
        expect(run('saveSetupLinkQr()')).toBe(true);
        expect([drawn, saved]).toEqual([[['#ffffff', 0, 0, 80, 80], ['#000000', 40, 32, 8, 8]], ['zoew-setup-link-qr.png data:image/png;base64,AA']]);
        context.mockReturnValue(null);
        expect(run('saveSetupLinkQr()')).toBe(false);
        expect(toasts()).toEqual(['⚠️ មិនទាន់មាន Link សម្រាប់ QR ទេ!', '✅ បានរក្សាទុក QR ជារូបភាព (PNG)', '❌ រក្សាទុក QR មិនបាន!']);
        delete (window as any).qrcode;
    });

    it('កូដ ១៦ តួ ៖ លេខខ្មែរ ដកឃ្លា និងអក្សរច្រឡំ ➜ កូដដដែល · ខ្វះតួ ➜ មិនទទួល', () => {
        expect(run("lookupSetupCodeText('១២៣៤-abcd efgh–jkOI')")).toBe('1234ABCDEFGHJK01');
        expect(run("lookupSetupCodeText('១២៣៤-abcd')")).toBe('');
    });

    it('កូដអញ្ជើញ ៖ ចម្លងកូដរបស់ជួរនោះ · បោះបង់តែការអញ្ជើញនោះ · ផ្ទាំងបិទ ➜ មិនចម្លង', async () => {
        const copied: string[] = [];
        ctx.navigator = { onLine: true, clipboard: { writeText: async (value: string) => { copied.push(value); } } };
        ctx.acted = vi.fn();
        ctx.invites = { revision: 1, invitations: [{ inviteId: 'KEY.ONE', target: 'pwa', status: 'open', requests: [] }, { inviteId: 'KEY.TWO', target: 'apk', status: 'open', requests: [] }, { inviteId: 'KEY.OLD', target: 'pwa', status: 'approved' }] };
        run("licenseInvitationCommand = async () => invites; secureKeyReceiptReady = async () => {}; actLicenseInvitation = (setup, invite, action) => { acted(invite.inviteId, action); }; secureKeySetup = { id: 'KEY', context: { current: () => true } };");
        await run('licenseInvitationList(secureKeySetup)');
        const cards = [...document.querySelectorAll('#licenseInvitationQueue .license-invitation-card')].map((card) => [...card.querySelectorAll('button')] as HTMLButtonElement[]);
        expect(cards.map((buttons) => buttons.length)).toEqual([2, 2, 0]);
        cards[1][0].click();
        await vi.waitFor(() => expect(copied).toEqual(['KEY.TWO']));
        await run('copyLicenseInvitation(true)');
        expect(copied).toEqual(['KEY.TWO']);
        cards[0][0].click();
        await run('copyLicenseInvitation(true)');
        expect(copied).toEqual(['KEY.TWO', 'KEY.ONE', 'https://zoew.netlify.app/#license-invite=KEY.ONE']);
        cards[1][1].click();
        expect(ctx.acted.mock.calls).toEqual([['KEY.TWO', 'cancel']]);
        expect(new Set(toasts())).toEqual(new Set(['✅ បានចម្លង']));
        run('secureKeySetup = null');
        cards[0][0].click();
        await run('copyLicenseInvitation(false)');
        expect(copied).toHaveLength(3);
    });

    it('បញ្ជាទៅ Server អាជ្ញាប័ណ្ណ ៖ ចុះហត្ថលេខាដោយ Signing Key · មានឈ្មោះ Key និងផុតក្នុង ៤៥ វិនាទី · អានចម្លើយពិត', async () => {
        const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
        ctx.jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
        run("signingPrivateKeyJwk = jwk; secureKeySetup = { id: 'KEY', context: { current: () => true, privateKey: jwk } };");
        const decode = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
        let reply: [number, unknown] = [200, { revision: 4, invitations: [] }];
        const sent: any[] = [];
        ctx.fetch = async (url: string, init: any) => {
            const body = JSON.parse(init.body);
            const signed = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, decode(body.signature), new TextEncoder().encode(body.payload));
            sent.push([url.split('/').at(-1), signed, JSON.parse(new TextDecoder().decode(decode(body.payload)))]);
            return new Response(JSON.stringify(reply[1]), { status: reply[0] });
        };
        const invitations = () => run("licenseInvitationCommand(secureKeySetup, 'list', { note: 'ក' })");
        const seats = () => run("seatSellerCommand(secureKeySetup.context, 'KEY', 'inspect', 3)");
        expect(await invitations()).toEqual({ revision: 4, invitations: [] });
        reply = [200, { state: { revision: 3 } }];
        expect(await seats()).toEqual({ state: { revision: 3 } });
        const common = { audience: 'https://zoew.netlify.app', app: 'ZOE', keyId: 'KEY', expiresAt: NOW + 45000 };
        expect(sent).toEqual([
            ['license-invitations', true, { ...common, note: 'ក', domain: 'zoe-license-invitation-v1', action: 'list' }],
            ['license-seat-stage', true, { ...common, domain: 'zoe-license-seat-stage-v1', action: 'inspect', revision: 3 }]
        ]);
        reply = [503, { reason: 'invitation-disabled' }];
        await expect(invitations()).rejects.toThrow('invitation-disabled');
        reply = [503, { reason: 'other' }];
        await expect(invitations()).rejects.toThrow('invitation-unverified');
        await expect(seats()).rejects.toThrow('seat-outcome-unverified');
        run('signingPrivateKeyJwk = null');
        await expect(invitations()).rejects.toThrow('invitation-session');
        await expect(seats()).rejects.toThrow('seat-signing-unavailable');
        expect(sent).toHaveLength(5);
    });
});
