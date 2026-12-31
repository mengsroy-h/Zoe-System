import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeatStageService } from '../../../../ZoeW/netlify/lib/license-seat-stage.mjs';
import { mountKeygenPage } from './helpers/keygen-page';

// ZoeKeyGen ៖ Key សុវត្ថិភាព (`seatProtocol` 2) រាប់ ត្រង បិទស្លាក និងរំលឹកតាមស្ថានភាពពិតរបស់ license-seat-stage។
// App ពិតទាំងមូល + Service ពិត (ហត្ថលេខាពិត) ៖ មានតែ Firebase SDK និងបណ្ដាញប៉ុណ្ណោះដែលជារបស់សាក។
const DAY = 86400000, NOW = Date.UTC(2026, 8, 20, 5);
const BASE = 'https://synthetic-zkg.firebaseio.com';
const SEATS = 'https://zoew.netlify.app/.netlify/functions/license-seat-stage';
const INVITES = 'https://zoew.netlify.app/.netlify/functions/license-invitations';
const keyId = (name: string) => name.padEnd(16, '0');
const date = (ms: number) => new Date(ms).toLocaleDateString('km-KH', { timeZone: 'Asia/Phnom_Penh' });
const el = (id: string) => document.getElementById(id) as any;
const chips = () => Object.fromEntries([...document.querySelectorAll('#keyFilterBar [data-filter]')].map((chip) => [chip.getAttribute('data-filter'), chip.querySelector('span')!.textContent]));
const card = (id: string) => [...document.querySelectorAll('#keyListBody .kg-item')].find((item) => item.querySelector('code')!.textContent === id) as any;
const shown = () => [...document.querySelectorAll('#keyListBody .kg-item code')].map((code) => code.textContent);
const badge = (id: string) => card(id)?.querySelector('.kg-item-top .badge')?.textContent;
const meta = (id: string) => card(id)?.querySelector('.kg-item-meta')?.textContent;
const reminders = () => [...document.querySelectorAll('#kgAttentionList .kg-attn')].map((row) => [row.querySelector('button')!.dataset.kgId, row.querySelector('.kg-attn-text > span')!.textContent, row.querySelector('button')!.dataset.kgDo]);
const click = (target: Element) => target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const later = () => { let done!: (value?: unknown) => void; const promise = new Promise((yes) => { done = yes; }); return { promise, done }; };

let ctx: any, run: (code: string) => any, stop: () => void, clock: { now: number; trusted: boolean; generation: number };
let tree: any, stage: Map<string, any>, sent: Array<{ id: string; action: string; command: any }>, live: number, peak: number;
let gate: (command: any, answer: () => Promise<any>) => Promise<any>;
let jwk: JsonWebKey, service: any;

const state = (changes: any = {}) => ({ schema: 1, revision: 3, releaseEpoch: 0, mode: 'active', seats: {}, maxDevices: 1, licenseExpiresAt: NOW + 90 * DAY, revoked: false, ...changes });
// ជួរក្នុង license_keys មិនប្រែក្រោយបង្កើតទេ ➜ ដាក់តម្លៃដែលផ្ទុយពីស្ថានភាពពិតដើម្បីចាប់ការទាយ
const secureRow = (expiresAt = NOW + 90 * DAY) => ({ expiresAt, revoked: false, maxDevices: 1, seatProtocol: 2 });
const seed = (rows: Record<string, [any, any?]>) => {
    tree = { license_keys: { ZOE: {} }, license_keys_meta: { ZOE: {} } };
    stage.clear();
    Object.entries(rows).forEach(([name, [row, saved]], at) => {
        tree.license_keys.ZOE[keyId(name)] = row;
        tree.license_keys_meta.ZOE[keyId(name)] = { issuedAt: NOW - 100 * DAY - at * 1000, note: 'note-' + name, scope: 'ZOE', ...(row.seatProtocol === 2 ? { secureIssued: true } : {}) };
        if (saved) stage.set('ZOE/' + keyId(name), saved);
    });
};
const inspected = (name?: string) => sent.filter((entry) => entry.action === 'inspect' && (!name || entry.id === keyId(name))).length;
const signIn = async () => {
    run(`fb = sdk; db = { app: { options: { databaseURL: '${BASE}' } } }; auth = { currentUser: { uid: 'seller', email: 'seller@example.com' }, app: { options: { databaseURL: '${BASE}' } } };
        isSignedInUiActive = true; authButtonIsLoggedIn = true; keygenLastActivityAt = keygenIdleStamp();`);
    await run('refreshKeyList()');
};
const loadKey = async () => { el('privateKeyInput').value = JSON.stringify(jwk); await run('loadSigningKey()'); };
const settled = async () => {
    await vi.waitFor(() => { expect(live).toBe(0); expect(el('keyListBody').textContent).not.toMatch(/កំពុងផ្ទៀង|កំពុងផ្ទុក/); }, { timeout: 4000 });
};

beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    clock = { now: NOW, trusted: true, generation: 1 };
    (window as any).ZoeLicense = { getServerNow: () => clock.now, getTrustedServerNow: () => (clock.trusted ? clock.now : null), getServerTimeGeneration: () => clock.generation, getServerTimeOffset: () => 0,
        syncServerTime: vi.fn(async () => clock.trusted), signNewKey: async () => ({ keyString: 'KEY' }), verifyKeyString: async () => ({ valid: true }), parseKeyString: () => null, resetServerTime: () => {}, KEY_PREFIX: 'ZOE1-' };
    const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    jwk = await webcrypto.subtle.exportKey('jwk', pair.privateKey) as JsonWebKey;
    stage = new Map(); sent = []; live = peak = 0;
    gate = (_command, answer) => answer();
    service = createSeatStageService({ enabled: true, now: () => Math.floor(clock.now), publicKeys: [await webcrypto.subtle.exportKey('jwk', pair.publicKey)] as any, store: {
        getWithMetadata: async (path: string) => (stage.has(path) ? { data: structuredClone(stage.get(path)), etag: String(stage.get(path).revision) } : null),
        setJSON: async (path: string, next: any, options: any) => {
            const saved = stage.get(path);
            if (options.onlyIfNew ? saved : options.onlyIfMatch !== String(saved?.revision)) return { modified: false };
            stage.set(path, structuredClone(next));
            return { modified: true, etag: String(next.revision) };
        }
    } as any });
    let start: () => () => void;
    ({ ctx, run, start } = mountKeygenPage({ setInterval: () => 0, prompt: () => null }));
    const at = (path: string) => path.split('/').reduce((node: any, name) => node?.[name], tree) ?? null;
    ctx.sdk = { ref: (_db: unknown, path = '') => path, get: vi.fn(async (path: string) => ({ exists: () => at(path) !== null, val: () => structuredClone(at(path)) })),
        update: vi.fn(async () => {}), runTransaction: vi.fn(async () => { throw new Error('unexpected'); }), signOut: vi.fn(async () => {}) };
    ctx.fetch = vi.fn(async (url: string, init: any = {}) => {
        if (url.startsWith(BASE)) return new Response(JSON.stringify(at(url.slice(BASE.length + 1, -'.json'.length))));
        if (url !== SEATS) throw new Error('unexpected ' + url);
        const envelope = JSON.parse(init.body);
        const command = JSON.parse(Buffer.from(envelope.payload, 'base64url').toString());
        sent.push({ id: command.keyId, action: command.action, command });
        live++; peak = Math.max(peak, live);
        try {
            const out = await gate(command, () => service.execute(envelope));
            return new Response(JSON.stringify(out.body), { status: out.status });
        } finally { live--; }
    });
    stop = start();
    run('closeModal("pinSetupModal")');
});
afterEach(() => {
    vi.useRealTimers();
    // នាឡិកាគូររបស់ទំព័រចាស់ដែលនៅសល់ មិនត្រូវគូរលើទំព័ររបស់តេស្តបន្ទាប់
    run('isSignedInUiActive = false;');
    stop();
    delete (window as any).ZoeLicense;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

const mixed = () => seed({
    LIVE: [secureRow(NOW - DAY), state()],
    SOON: [secureRow(), state({ licenseExpiresAt: NOW + 3 * DAY })],
    PAST: [secureRow(), state({ licenseExpiresAt: NOW - 2 * DAY })],
    SHUT: [secureRow(), state({ revoked: true })],
    WAIT: [secureRow(), state({ mode: 'staged' })],
    FRESH: [secureRow()],
    DARK: [secureRow(), state()],
    BENT: [secureRow(), state()],
    OLDLIVE: [{ expiresAt: NOW + 60 * DAY, revoked: false }],
    OLDSOON: [{ expiresAt: NOW + DAY, revoked: false }],
    OLDPAST: [{ expiresAt: NOW - DAY, revoked: false }],
    OLDSHUT: [{ expiresAt: NOW + 60 * DAY, revoked: true }]
});
const broken = (command: any, answer: () => Promise<any>) => {
    if (command.keyId === keyId('DARK')) return Promise.resolve({ status: 503, body: { reason: 'state-unavailable' } });
    if (command.keyId === keyId('BENT')) return answer().then((out) => ({ ...out, body: { ...out.body, state: { ...out.body.state, licenseExpiresAt: 'ខូច' } } }));
    return answer();
};

describe('ZoeKeyGen ៖ Key សុវត្ថិភាពតាមស្ថានភាពពិត', () => {
    it('បញ្ជីលាយ Key ចាស់ និងថ្មី ៖ ចំនួន តម្រង ស្លាក ថ្ងៃផុត និងការរំលឹក ចេញពីស្ថានភាពតែមួយ · staged មិនសកម្ម · អានមិនបាន ➜ «មិនទាន់ផ្ទៀង»', async () => {
        mixed();
        gate = broken;
        await signIn();
        await loadKey();
        await settled();
        expect(chips()).toEqual({ all: '១២', active: '៤', soon: '២', off: '៤', unverified: '២' });
        const filtered = (filter: string) => { click(document.querySelector(`#keyFilterBar [data-filter="${filter}"]`)!); return shown().map((id) => id!.replace(/0+$/, '')); };
        expect(filtered('active')).toEqual(['LIVE', 'SOON', 'OLDLIVE', 'OLDSOON']);
        expect(filtered('soon')).toEqual(['SOON', 'OLDSOON']);
        expect(filtered('off')).toEqual(['PAST', 'SHUT', 'OLDPAST', 'OLDSHUT']);
        expect(filtered('unverified')).toEqual(['DARK', 'BENT']);
        expect(filtered('all')).toHaveLength(12);
        const badges = Object.fromEntries(['LIVE', 'SOON', 'PAST', 'SHUT', 'WAIT', 'FRESH', 'OLDLIVE', 'OLDSOON', 'OLDPAST', 'OLDSHUT'].map((name) => [name, badge(keyId(name))]));
        expect(badges).toMatchObject({ LIVE: 'Active', SOON: 'ផុតក្នុង ៣ ថ្ងៃ', PAST: 'ផុតកំណត់', SHUT: 'Revoked', OLDLIVE: 'Active', OLDSOON: 'ផុតក្នុង ១ ថ្ងៃ', OLDPAST: 'ផុតកំណត់', OLDSHUT: 'Revoked' });
        for (const name of ['WAIT', 'FRESH']) expect(badges[name], name).toContain('ត្រៀម');
        for (const name of ['DARK', 'BENT']) {
            expect(badge(keyId(name)), name).toContain('មិនទាន់ផ្ទៀង');
            expect(meta(keyId(name)), name).not.toContain(date(NOW + 90 * DAY));
        }
        expect(meta(keyId('LIVE'))).toContain('ផុត ' + date(NOW + 90 * DAY));
        expect(meta(keyId('PAST'))).toContain('ផុត ' + date(NOW - 2 * DAY));
        expect(reminders()).toEqual([
            [keyId('OLDSOON'), 'ផុតក្នុង ១ ថ្ងៃ (' + date(NOW + DAY) + ')', 'extend'],
            [keyId('SOON'), 'ផុតក្នុង ៣ ថ្ងៃ (' + date(NOW + 3 * DAY) + ')', 'extend']
        ]);
        expect(el('kgHomeKeyText').textContent).toBe('១២ Key · អតិថិជន Firebase · ២ មិនទាន់ផ្ទៀង');
        expect(ctx.sdk.update).not.toHaveBeenCalled();
    });

    it('Signing Key មិនទាន់បើក ➜ «មិនទាន់ផ្ទៀង» គ្មានសំណើទៅ Server · ទំព័រដើមមិនអះអាងថាគ្មានអ្វីត្រូវធ្វើ · Key ចាស់រាប់ដូចមុន', async () => {
        mixed();
        await signIn();
        expect(chips()).toEqual({ all: '១២', active: '២', soon: '១', off: '២', unverified: '៨' });
        expect(sent).toEqual([]);
        for (const name of ['LIVE', 'PAST', 'SHUT']) expect(badge(keyId(name)), name).toContain('មិនទាន់ផ្ទៀង');
        expect(el('kgAttentionList').textContent).toContain('មិនទាន់ផ្ទៀង');
        seed({ SOON: [secureRow(), state({ licenseExpiresAt: NOW + 3 * DAY })] });
        await run('refreshKeyList()');
        expect(reminders()).toEqual([]);
        expect(el('kgAttentionList').textContent).not.toContain('មិនទាន់មានអ្វីត្រូវធ្វើ');
        await loadKey();
        await settled();
        await vi.waitFor(() => expect(reminders().map(([id]) => id)).toEqual([keyId('SOON')]));
    });

    it('អានម្តងមិនលើស ៤ · បញ្ជីបង្ហាញមុនចម្លើយ · ចងចាំលទ្ធផលពេលគូរ ឬផ្ទុកបញ្ជីឡើងវិញ · ចុច 🔄 Refresh ➜ អានថ្មី', async () => {
        const names = Array.from({ length: 11 }, (_, i) => 'K' + String.fromCharCode(65 + i));
        seed(Object.fromEntries(names.map((name) => [name, [secureRow(), state()] as [any, any]])));
        const release: Array<() => void> = [];
        gate = async (_command, answer) => { const hold = later(); release.push(() => hold.done()); await hold.promise; return answer(); };
        await signIn();
        await loadKey();
        await vi.waitFor(() => expect(release).toHaveLength(4));
        expect(shown()).toHaveLength(11);
        expect(badge(keyId('KA'))).toContain('កំពុងផ្ទៀង');
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(live).toBe(4);
        while (inspected() < 11 || live) { release.splice(0).forEach((go) => go()); await new Promise((resolve) => setTimeout(resolve, 5)); }
        await settled();
        expect([peak, inspected(), chips().active]).toEqual([4, 11, '១១']);
        gate = (_command, answer) => answer();
        run('renderKeyList(); setKeyFilter("active"); setKeyFilter("all");');
        await run('refreshKeyList()');
        await settled();
        expect([inspected(), chips().active]).toEqual([11, '១១']);
        stage.set('ZOE/' + keyId('KB'), state({ revision: 4, revoked: true }));
        click(document.querySelector('[data-act="refreshKeyList"]')!);
        await vi.waitFor(() => expect(chips()).toMatchObject({ active: '១០', off: '១' }));
        await settled();
        expect(inspected()).toBe(22);
        expect(peak).toBe(4);
    });

    it('បិទ បន្ថែមថ្ងៃ កែចំនួន និងដោះឧបករណ៍ ➜ ផ្លូវ Server សុវត្ថិភាពដដែល រួចអានស្ថានភាពថ្មី', async () => {
        seed({ LIVE: [secureRow(), state({ licenseExpiresAt: NOW + 2 * DAY })], REST: [secureRow(), state()] });
        await signIn();
        await loadKey();
        await settled();
        expect(chips()).toMatchObject({ active: '២', soon: '១', off: '០' });
        const id = keyId('LIVE');
        await run(`toggleRevokeKey('${id}')`);
        await settled();
        expect([badge(id), chips().off, stage.get('ZOE/' + id).revoked]).toEqual(['Revoked', '១', true]);
        expect(reminders()).toEqual([]);
        await run(`toggleRevokeKey('${id}')`);
        await settled();
        expect([badge(id), reminders().length]).toEqual(['ផុតក្នុង ២ ថ្ងៃ', 1]);
        ctx.prompt = () => '3';
        await run(`setKeySeatLimit('${id}')`);
        await settled();
        await run(`releaseKeySeat('${id}')`);
        await settled();
        expect(stage.get('ZOE/' + id)).toMatchObject({ maxDevices: 3, releaseEpoch: 1, licenseExpiresAt: NOW + 2 * DAY });
        expect(badge(id)).toBe('ផុតក្នុង ២ ថ្ងៃ');
        expect(sent.filter((entry) => entry.action !== 'inspect').map((entry) => entry.action)).toEqual(['configure', 'configure', 'configure', 'release']);
        expect(ctx.alert).not.toHaveBeenCalled();
        expect(ctx.sdk.update).not.toHaveBeenCalled();
        expect(inspected('REST')).toBe(1);
    });

    it('ប៊ូតុង «បន្ថែម» ពីទំព័រដើម ➜ បន្ថែមថ្ងៃតាម Server សុវត្ថិភាព មិនប៉ះ license_keys · ការរំលឹកបាត់ក្រោយបញ្ជាក់', async () => {
        seed({ SOON: [secureRow(), state({ licenseExpiresAt: NOW + 3 * DAY })] });
        await signIn();
        await loadKey();
        await settled();
        await vi.waitFor(() => expect(reminders()).toHaveLength(1));
        click(document.querySelector('#kgAttentionList button')!);
        expect(el('extendModal').classList.contains('active')).toBe(true);
        expect(el('extendPreview').textContent).toContain(date(NOW + 33 * DAY));
        await run('confirmExtendKey()');
        await settled();
        expect(stage.get('ZOE/' + keyId('SOON')).licenseExpiresAt).toBe(NOW + 33 * DAY);
        expect(ctx.sdk.runTransaction).not.toHaveBeenCalled();
        await vi.waitFor(() => expect([reminders(), chips(), badge(keyId('SOON'))]).toEqual([[], { all: '១', active: '១', soon: '០', off: '០', unverified: '០' }, 'Active']));
        expect(el('kgAttentionList').textContent).toContain('មិនទាន់មានអ្វីត្រូវធ្វើ');
    });

    it('ចម្លើយអានចាស់មកក្រោយការបិទ ➜ មិនជាន់ស្ថានភាពថ្មី', async () => {
        seed({ LIVE: [secureRow(), state()] });
        const slow = later();
        let first = true;
        gate = async (command, answer) => {
            const out = await answer();
            if (command.action === 'inspect' && first) { first = false; await slow.promise; }
            return out;
        };
        await signIn();
        await loadKey();
        await vi.waitFor(() => expect(live).toBe(1));
        await run(`toggleRevokeKey('${keyId('LIVE')}')`);
        await vi.waitFor(() => expect(badge(keyId('LIVE'))).toBe('Revoked'));
        slow.done();
        await settled();
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect([badge(keyId('LIVE')), chips()]).toEqual(['Revoked', { all: '១', active: '០', soon: '០', off: '១', unverified: '០' }]);
    });

    it('ការបិទដែលបាត់ចម្លើយ ➜ «មិនទាន់ផ្ទៀង» មិនមែន «សកម្ម» រហូតដល់សំណើចាស់ផុតសុពលភាព ទើបអានឡើងវិញ', async () => {
        seed({ LIVE: [secureRow(), state()] });
        await signIn();
        await loadKey();
        await settled();
        expect(badge(keyId('LIVE'))).toBe('Active');
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        ctx.setTimeout = setTimeout; ctx.clearTimeout = clearTimeout;
        const land = later();
        // Server Function ឆ្លើយ 503 តាមពិដានផ្ទាល់ខ្លួន ខណៈការសរសេរនៅរត់ ➜ ចុះយឺត
        gate = async (command, answer) => {
            if (command.action !== 'configure') return answer();
            void land.promise.then(answer);
            return { status: 503, body: { reason: 'outcome-unverified' } };
        };
        const before = inspected();
        await run(`toggleRevokeKey('${keyId('LIVE')}')`);
        expect(ctx.alert).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(2000);
        expect(badge(keyId('LIVE'))).toContain('មិនទាន់ផ្ទៀង');
        expect(chips()).toMatchObject({ active: '០', unverified: '១' });
        expect(inspected()).toBe(before + 1);
        land.done();
        await vi.waitFor(() => expect(stage.get('ZOE/' + keyId('LIVE')).revoked).toBe(true));
        clock.now += 60000;
        await vi.advanceTimersByTimeAsync(60000);
        vi.useRealTimers();
        ctx.setTimeout = setTimeout; ctx.clearTimeout = clearTimeout;
        await vi.waitFor(() => expect(badge(keyId('LIVE'))).toBe('Revoked'));
        expect(sent.filter((entry) => entry.action === 'configure')).toHaveLength(1);
    });

    it('ការកែទី ២ បានចម្លើយ ខណៈការកែទី ១ នៅមិនច្បាស់ ➜ ស្ថានភាពថ្មីបង្ហាញ ហើយនៅបង្ហាញពេលអានបញ្ជាក់ម្តងទៀតក្រោយការកែទី ១ ផុតសុពលភាព', async () => {
        seed({ LIVE: [secureRow(), state()] });
        await signIn();
        await loadKey();
        await settled();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        ctx.setTimeout = setTimeout; ctx.clearTimeout = clearTimeout;
        let lost = true;
        gate = async (command, answer) => {
            if (command.action === 'configure' && lost) { lost = false; return { status: 503, body: { reason: 'outcome-unverified' } }; }
            return answer();
        };
        await run(`toggleRevokeKey('${keyId('LIVE')}')`);
        await vi.advanceTimersByTimeAsync(1000);
        expect(badge(keyId('LIVE'))).toContain('មិនទាន់ផ្ទៀង');
        await run(`toggleRevokeKey('${keyId('LIVE')}')`);
        await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(300); expect(badge(keyId('LIVE'))).toBe('Revoked'); });
        const reads = inspected();
        const slow = later();
        gate = async (_command, answer) => { await slow.promise; return answer(); };
        clock.now += 60000;
        await vi.advanceTimersByTimeAsync(60000);
        // ហត្ថលេខា WebCrypto រត់តាមម៉ោងពិត មិនតាមនាឡិកាសាក ➜ រង់ចាំការអានចេញដំណើរ រួចទើបរាប់
        await vi.waitFor(() => expect(live).toBe(1));
        expect([badge(keyId('LIVE')), inspected(), live]).toEqual(['Revoked', reads + 1, 1]);
        slow.done();
        await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(300); expect(live).toBe(0); });
        expect([badge(keyId('LIVE')), sent.filter((entry) => entry.action === 'configure').length]).toEqual(['Revoked', 2]);
        vi.useRealTimers();
        ctx.setTimeout = setTimeout; ctx.clearTimeout = clearTimeout;
    });

    it('ម៉ោងប្តូរជំនាន់កណ្តាលការអាន ➜ បោះចម្លើយនោះ ហើយអានម្តងទៀតដោយខ្លួនឯង មិនមែន «អានមិនបាន»', async () => {
        seed({ LIVE: [secureRow(), state()] });
        const slow = later();
        let first = true;
        gate = async (_command, answer) => { if (first) { first = false; await slow.promise; } return answer(); };
        await signIn();
        await loadKey();
        await vi.waitFor(() => expect(live).toBe(1));
        clock.generation++;
        slow.done();
        await vi.waitFor(() => expect(badge(keyId('LIVE'))).toBe('Active'));
        expect(inspected()).toBe(2);
    });

    it('ដកសោ ប្តូរគណនី ឬចេញ ➜ បោះលទ្ធផលចាស់ ហើយចម្លើយយឺតរបស់គណនីមុនមិនចុះ', async () => {
        seed({ LIVE: [secureRow(), state()], SOON: [secureRow(), state({ licenseExpiresAt: NOW + DAY })] });
        await signIn();
        await loadKey();
        await settled();
        await vi.waitFor(() => expect(chips()).toMatchObject({ active: '២', soon: '១' }));
        run('clearSigningKey(true)');
        await vi.waitFor(() => expect([chips().active, chips().unverified, reminders()]).toEqual(['០', '២', []]));
        await loadKey();
        await settled();
        expect(chips().active).toBe('២');
        const slow = later();
        gate = async (_command, answer) => { const out = await answer(); await slow.promise; return out; };
        click(document.querySelector('[data-act="refreshKeyList"]')!);
        await vi.waitFor(() => expect(live).toBe(2));
        await run('logoutApp(true)');
        expect(el('keyListBody').textContent).toBe('');
        run(`auth = { currentUser: { uid: 'other', email: 'other@example.com' }, app: { options: { databaseURL: '${BASE}' } } }; isSignedInUiActive = true; authButtonIsLoggedIn = true;`);
        await run('refreshKeyList()');
        slow.done();
        await vi.waitFor(() => expect(live).toBe(0));
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect([chips().active, chips().unverified, reminders()]).toEqual(['០', '២', []]);
        for (const name of ['LIVE', 'SOON']) expect(badge(keyId(name))).toContain('មិនទាន់ផ្ទៀង');
    });

    it.each([
        ['ដកសោ', 'clearSigningKey(true)'],
        ['សោទុកចោលយូរ', 'signingKeyLastUseAt = keygenIdleStamp(); signingKeyLastUseAt.mono -= 3600000; signingKeyLastUseAt.wall -= 3600000; expireIdleSigningKey()'],
        ['ចេញពីគណនី', 'showLoginModalWithPrefill()']
    ])('%s ➜ លទ្ធផល និងសោឯកជនមិននៅសល់ក្នុងសតិ', async (_label, leave) => {
        seed({ LIVE: [secureRow(), state()] });
        await signIn();
        await loadKey();
        await settled();
        run('globalThis.kept = secureKeyStore');
        expect(ctx.kept.privateKey).toBeTruthy();
        run(leave);
        expect([run('secureKeyStore'), ctx.kept.privateKey]).toEqual([null, null]);
    });

    it('គណនីប្តូរក្រោម App ដោយមិនឆ្លងការចាកចេញ ➜ លទ្ធផលរបស់គណនីមុនមិនបង្ហាញ', async () => {
        seed({ SOON: [secureRow(), state({ licenseExpiresAt: NOW + DAY })] });
        await signIn();
        await loadKey();
        await settled();
        await vi.waitFor(() => expect(reminders()).toHaveLength(1));
        run("auth.currentUser = { uid: 'other', email: 'other@example.com' }; renderKeyList(); refreshKgStatus();");
        expect([chips().active, chips().unverified, reminders()]).toEqual(['០', '១', []]);
    });

    it('ចម្លើយចាស់មកក្រោយការបិទ ខណៈការអានថ្មីមិនទាន់ឆ្លើយ ➜ នៅ «មិនទាន់ផ្ទៀង» មិនត្រឡប់ទៅ «Active»', async () => {
        const id = keyId('LIVE');
        seed({ LIVE: [secureRow(), state()] });
        const old = later(), fresh = later();
        let reads = 0;
        gate = async (command, answer) => {
            if (command.action !== 'inspect') return answer();
            const turn = ++reads, out = await answer();
            await (turn === 1 ? old.promise : turn > 3 ? fresh.promise : null);
            return out;
        };
        await signIn();
        await loadKey();
        await vi.waitFor(() => expect(live).toBe(1));
        run(`globalThis.change = seatSellerCommand(seatSellerContext(), '${id}', 'configure', 3, { maxDevices: 1, licenseExpiresAt: ${NOW + 90 * DAY}, revoked: true })`);
        reads = 3;
        await ctx.change;
        await vi.waitFor(() => expect(inspected()).toBe(2));
        old.done();
        await vi.waitFor(() => expect(live).toBe(1));
        run('renderKeyList()');
        expect(badge(id)).toContain('មិនទាន់ផ្ទៀង');
        fresh.done();
        await vi.waitFor(() => expect(badge(id)).toBe('Revoked'));
    });

    it('ការអានពីរស្របគ្នា ៖ ចម្លើយជំនាន់ចាស់ដែលមកក្រោយ មិនជាន់ជំនាន់ថ្មី', async () => {
        const id = keyId('LIVE');
        seed({ LIVE: [secureRow(), state()] });
        const old = later();
        let first = true;
        gate = async (_command, answer) => { const out = await answer(); if (first) { first = false; await old.promise; } return out; };
        await signIn();
        await loadKey();
        await vi.waitFor(() => expect(live).toBe(1));
        stage.set('ZOE/' + id, state({ revision: 9, revoked: true }));
        await run(`openSecureSeatInventory('${id}')`);
        await vi.waitFor(() => expect(badge(id)).toBe('Revoked'));
        old.done();
        await vi.waitFor(() => expect(live).toBe(0));
        run('renderKeyList()');
        expect([badge(id), chips().off]).toEqual(['Revoked', '១']);
    });

    it('ស្ដារ Signing Key ដែលបានចងចាំ ➜ ចាប់ផ្តើមអានដោយខ្លួនឯង', async () => {
        seed({ LIVE: [secureRow(), state()] });
        await signIn();
        const key = await webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        const iv = webcrypto.getRandomValues(new Uint8Array(12));
        const data = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(jwk)));
        ctx.remembered = key;
        run(`signingKeySessionKey = remembered; appSessionStore.setItem(SIGNING_KEY_SESSION_STORAGE_KEY, '${JSON.stringify({ iv: Array.from(iv), data: Array.from(new Uint8Array(data)) })}');`);
        await run('tryRestoreSigningKeyFromSession()');
        await vi.waitFor(() => expect(badge(keyId('LIVE'))).toBe('Active'));
    });

    it('បិទប្រអប់ PIN ពេលកំពុងអាន មិនបោះលទ្ធផល', async () => {
        seed({ LIVE: [secureRow(), state()] });
        const slow = later();
        gate = async (_command, answer) => { await slow.promise; return answer(); };
        await signIn();
        await loadKey();
        await vi.waitFor(() => expect(live).toBe(1));
        run('invalidateSensitiveSession()');
        slow.done();
        await settled();
        expect(badge(keyId('LIVE'))).toBe('Active');
        expect(inspected()).toBe(1);
    });

    it('ម៉ោង Server មិនទាន់ទុកចិត្តបាន ➜ មិនផ្ញើសំណើ មិនទាយ · បានម៉ោងវិញ ➜ អានដោយខ្លួនឯង', async () => {
        seed({ LIVE: [secureRow(), state()] });
        const listeners: Record<string, any> = {};
        ctx.sdk.off = () => {};
        ctx.sdk.onValue = (path: string, next: any) => { listeners[path] = next; return () => {}; };
        clock.trusted = false;
        await signIn();
        run("dbRefConnected = 'connected'; dbRefServerTimeOffset = 'offset'; attachInfoListeners();");
        run("signingPrivateKeyJwk = " + JSON.stringify(jwk) + "; updateSigningKeyBadge();");
        await new Promise((resolve) => setTimeout(resolve, 60));
        expect(sent).toEqual([]);
        expect(badge(keyId('LIVE'))).toContain('មិនទាន់ផ្ទៀង');
        clock.trusted = true;
        listeners.connected({ val: () => true });
        listeners.offset({ val: () => 5 });
        await vi.waitFor(() => expect(badge(keyId('LIVE'))).toBe('Active'));
        run('clearReconnectWatchdog();');
    });

    it('អានមិនបាន ➜ មិនសាកជាប់រហូត · បណ្ដាញត្រឡប់មកវិញ ឬ Refresh ➜ អានម្តងទៀត', async () => {
        seed({ LIVE: [secureRow(), state()] });
        gate = async () => { throw new Error('offline'); };
        await signIn();
        await loadKey();
        await settled();
        expect(badge(keyId('LIVE'))).toContain('អានមិនបាន');
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect(inspected()).toBe(1);
        gate = (_command, answer) => answer();
        await run('refreshKeyList()');
        await settled();
        expect([inspected(), badge(keyId('LIVE'))]).toEqual([2, 'Active']);
        gate = async () => { throw new Error('offline'); };
        click(document.querySelector('[data-act="refreshKeyList"]')!);
        await vi.waitFor(() => expect(badge(keyId('LIVE'))).toContain('អានមិនបាន'));
        expect(chips()).toMatchObject({ active: '០', unverified: '១' });
    });

    it('ចុចប៊ូតុងលើ Key ពេលលទ្ធផលមកដល់ ➜ ប៊ូតុងដែលកំពុងចុចមិនត្រូវប្តូរ រហូតដល់លែង', async () => {
        seed({ LIVE: [secureRow(), state()] });
        const slow = later();
        gate = async (_command, answer) => { await slow.promise; return answer(); };
        await signIn();
        await loadKey();
        await vi.waitFor(() => expect(live).toBe(1));
        const more = card(keyId('LIVE')).querySelector('[data-action="key-toggle"]');
        more.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        slow.done();
        await vi.waitFor(() => expect(live).toBe(0));
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect(more.isConnected).toBe(true);
        more.dispatchEvent(new Event('pointerup', { bubbles: true }));
        click(more);
        expect(card(keyId('LIVE')).dataset.open).toBe('true');
        await vi.waitFor(() => expect(badge(keyId('LIVE'))).toBe('Active'));
    });

    it('ការមើលឧបករណ៍ដោយផ្ទាល់ឃើញស្ថានភាពថ្មីជាង ➜ បញ្ជីប្រើស្ថានភាពនោះភ្លាម', async () => {
        seed({ LIVE: [secureRow(), state()] });
        await signIn();
        await loadKey();
        await settled();
        stage.set('ZOE/' + keyId('LIVE'), state({ revision: 9, revoked: true }));
        await run(`openSecureSeatInventory('${keyId('LIVE')}')`);
        await vi.waitFor(() => expect([badge(keyId('LIVE')), chips().off]).toEqual(['Revoked', '១']));
    });

    it('អនុម័តការអញ្ជើញ ➜ Key ត្រៀមក្លាយជាសកម្មដោយអានឡើងវិញ', async () => {
        const id = keyId('WAIT');
        seed({ WAIT: [secureRow(), state({ mode: 'staged' })] });
        await signIn();
        await loadKey();
        await settled();
        expect([badge(id), chips().active]).toEqual([expect.stringContaining('ត្រៀម'), '០']);
        const seats = ctx.fetch;
        ctx.fetch = vi.fn(async (url: string, init: any) => {
            if (url !== INVITES) return seats(url, init);
            stage.set('ZOE/' + id, state({ revision: 4 }));
            return new Response(JSON.stringify({ revision: 4 }));
        });
        run(`secureKeySetup = { id: '${id}', context: seatSellerContext() }`);
        await run("licenseInvitationCommand(secureKeySetup, 'approve', { inviteId: 'X' })");
        await vi.waitFor(() => expect([badge(id), chips().active]).toEqual(['Active', '១']));
        const reads = inspected();
        await run("licenseInvitationCommand(secureKeySetup, 'list')");
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(inspected()).toBe(reads);
    });
});
