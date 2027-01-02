/**
 * ZTO ក្លែងមួយសម្រាប់ `shop-lab.ts` ៖ កញ្ចប់ · ស្កេនមកដល់/Sign/ត្រឡប់/ផ្ញើចេញ នៅសាខា ➜ ឆ្លើយតាម API របស់ ZTO Palm និង Argus (Cookie)។
 *   · Function Netlify **ពិត** (`zto-order-detail-core.cjs` · `zto-palm.js` · `zto-restore-proof.cjs` · `zto-restore-firebase.cjs`) រត់ក្នុង Node
 *     ជាមួយនាឡិការបស់ហាងសាកល្បង ➜ App ពិត + Function ពិត · មានតែ ZTO, Google និង Database ដែលក្លែង។
 *   · Supabase ៖ `zoe_restore_attest_v1` ពិតវាស់លើ PostgreSQL (`zto-restore-protocol.pg.test.ts`) · ទីនេះភស្តុតាងស្តារឆ្លងផ្លូវ Firebase លើទិន្នន័យហាងដដែល។
 * ⛔ គ្មានការហៅចេញក្រៅ ៖ អាសយដ្ឋានណាដែលមិនស្គាល់ = throw។
 */
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { type Backend, type Device, LAB_NOW, type Shop, type ShopLab, canonical } from './shop-lab';

type Json = any;
export type ZtoScan = 'arrive' | 'sign' | 'return' | 'send' | 'misplaced';
export type ZtoMode = 'palm' | 'cookie' | 'local';
export type ZtoParcel = { phone: string; cod: number; dod: number; from: string; scans: { kind: ZtoScan; at: number; site: string }[] };

export const ZTO_SITE = '881859';
const KEY = 'zto-world-proxy-key-0123456789abcdef';
const HOUR = 3600000, ZONE = 7 * HOUR;
const LIST_CODE: Record<ZtoScan, string> = { arrive: '03', sign: '05', return: '-710', send: '02', misplaced: '30' };
const TRACK_CODE: Record<ZtoScan, string> = { arrive: '3', sign: '5', return: '-710', send: '2', misplaced: '30' };
const REPO = path.resolve(__dirname, '../../../../..');
const FUNCTIONS = path.join(REPO, 'ZoeW/netlify/functions/_shared');
const nodeRequire = createRequire(path.join(FUNCTIONS, 'x.cjs'));
const fixture = createRequire(path.join(REPO, 'tools/audit-tools/x.cjs'))('./idtoken-fixture.js');
const stampOf = (at: number) => new Date(at + ZONE).toISOString().slice(0, 19).replace('T', ' ');
const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

export class ZtoWorld {
    parcels = new Map<string, ZtoParcel>();
    /** ZTO ដាច់ (`down`) ឬបដិសេធការចូល (`rejected`)។ */
    down = false;
    rejected = false;
    /** tab «ចុះហត្ថលេខា» របស់ ZTO Palm ឆ្លើយទទេ ទោះមានកញ្ចប់ Sign (ដូចដែលវាស់នៅហាងពិត) · track របស់កញ្ចប់នីមួយៗនៅត្រឹមត្រូវ។ */
    signTabEmpty = false;
    asked: Record<string, number> = {};
    private blobs = new Map<string, { value: string; etag: string }>();
    private tokens = new Map<string, string>();
    private core: Json;
    private restore: Json;
    private etags = 0;
    private lookupKey: Promise<Json> | null = null;
    constructor(readonly lab: ShopLab, readonly site = ZTO_SITE) {
        const env: Record<string, string> = { ZTO_PROXY_KEY: KEY, ZTO_COOKIE: 'SESSION=zto-world-cookie', ZTO_FIELD_SIGNED: 'billStatus', ZTO_SIGNED_VALUES: '5', ZTO_DETAIL_BRANCH_PATHS: 'dispSiteCode',
            ZTO_PALM_SESSION_SECRET: 'zto-world-session-secret-at-least-32-characters', ZTO_PALM_SIGN_KEY: 'zto-world-sign-key', ZTO_PALM_PASSWORD_KEY: 'zto-world-aes-16',
            FIREBASE_PROJECT_IDS: `shop-a:${site}`, SUPABASE_URL: this.supabaseUrl('a'), SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_lab',
            FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'shop-a', client_email: 'lab@shop-a.iam.gserviceaccount.com', private_key: fixture.TEST_KEY_PEM }), ZOE_ZTO_RESTORE_FIREBASE_DATABASE_URL: 'https://shop-a.firebaseio.com' };
        const loaded = this.load(env);
        this.core = loaded('zto-order-detail-core.cjs');
        const store = { getStore: () => this.store() };
        this.core.setBlobsModuleForTests({ connectLambda() {}, ...store });
        const proof = loaded('zto-restore-proof.cjs'), backend = loaded('zto-restore-firebase.cjs');
        const lookup = this.core.createTrustedRestoreHandler(store);
        this.restore = proof.createRestoreProofHandler({ env, lookup, fetchImpl: (url: Json, init: Json) => this.outside(String(url), init), now: () => LAB_NOW + lab.now,
            firebaseBackend: backend.createFirebaseBackend({ verifyActor: this.core.verifyRestoreFirebaseActor, resolveOrigin: () => this.scope(lab.shop('a')) }) });
        lab.web = (device, url, init) => this.serve(device, url, init);
        lab.idToken = (device, uid) => this.idToken(device, uid);
        lab.shop('a').loginAt = () => this.loginAt();
    }
    private supabaseUrl(shop: string) { return `https://shop${shop}abcdefghijklmnop.supabase.co`; }
    private scope(shop: Shop) { return this.lab.backend === 'firebase' ? `https://shop-${shop.name}.firebaseio.com` : `${this.supabaseUrl(shop.name)}#tenant-${shop.name}`; }
    private get now() { return LAB_NOW + this.lab.now; }
    /** ចូលគណនីម្តងរៀងរាល់ 3 ម៉ោង (វិនាទី)។ */
    private loginAt() { return Math.floor(this.now / (3 * HOUR)) * 3 * 3600; }
    private count(what: string) { this.asked[what] = (this.asked[what] || 0) + 1; }

    /** Function ពិត ជាមួយ `Date` និង `fetch` របស់ហាងសាកល្បង (គ្មានការផ្លាស់ប្តូរកូដ)។ */
    private load(env: Record<string, string>) {
        const lab = this.lab, made = new Map<string, Json>();
        const LabDate = class extends Date { constructor(...args: Json[]) { super(...(args.length ? args : [LAB_NOW + lab.now]) as []); } static override now() { return LAB_NOW + lab.now; } };
        const proc = new Proxy(process, { get: (target, name) => name === 'env' ? env : (target as Json)[name] });
        // ការសម្រាក 250 ms មុនសួរ ZTO ម្តងទៀត ជានាឡិកាពិត ➜ 1 ms (លំដាប់ដដែល) · ពេលកំណត់ (≥ 3 វិនាទី) ដដែល
        const soon = (run: () => void, ms: number) => setTimeout(run, ms === 250 ? 1 : ms);
        const take = (file: string): Json => {
            if (made.has(file)) return made.get(file).exports;
            const module = { exports: {} as Json }, full = path.join(FUNCTIONS, file);
            made.set(file, module);
            const near = (name: string) => name.startsWith('./') ? take(/\.c?js$/.test(name) ? name.slice(2) : name.slice(2) + '.js') : nodeRequire(name);
            vm.compileFunction(readFileSync(full, 'utf8'), ['exports', 'require', 'module', '__filename', '__dirname', 'Date', 'fetch', 'process', 'setTimeout'], { filename: full })(
                module.exports, near, module, full, FUNCTIONS, LabDate, (url: Json, init: Json) => this.outside(String(url), init), proc, soon);
            return module.exports;
        };
        return take;
    }
    private store() {
        const blobs = this.blobs;
        return {
            getWithMetadata: async (key: string) => { const one = blobs.get(key); return one ? { data: one.value, etag: one.etag, metadata: {} } : null; },
            get: async (key: string) => blobs.get(key)?.value ?? null,
            set: async (key: string, value: string, options: Json) => {
                const one = blobs.get(key);
                if (options?.onlyIfMatch && one?.etag !== options.onlyIfMatch || options?.onlyIfNew && one) return { modified: false };
                const etag = `"e${++this.etags}"`;
                blobs.set(key, { value, etag });
                return { modified: true, etag };
            },
            delete: async (key: string) => { blobs.delete(key); }
        };
    }

    // ---- កញ្ចប់នៅ ZTO
    arrive(code: string, phone: string, cod: number, dod: number, at = this.now, from = 'ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ') {
        const parcel = this.parcels.get(code) || { phone, cod, dod, from, scans: [] };
        this.parcels.set(code, parcel);
        parcel.scans.push({ kind: 'arrive', at, site: this.site });
        return parcel;
    }
    scan(code: string, kind: ZtoScan, at = this.now, site = this.site) { this.parcels.get(code)!.scans.push({ kind, at, site }); }
    /** ZTO បង្ហាញ «Sign រួច» ៖ Sign ចុងក្រោយក្រោយស្កេនមកដល់ចុងក្រោយ។ */
    signedAt(code: string) {
        const scans = this.parcels.get(code)?.scans || [], last = (kind: ZtoScan) => Math.max(0, ...scans.filter((scan) => scan.kind === kind && scan.at <= this.now).map((scan) => scan.at));
        const signed = last('sign');
        return signed && signed >= last('arrive') ? signed : 0;
    }
    private scans(kind: ZtoScan, from: string, to: string, only: string[] = []) {
        return [...this.parcels].flatMap(([code, parcel]) => parcel.scans.filter((scan) => scan.kind === kind && scan.site === this.site && scan.at <= this.now && stampOf(scan.at) >= from && stampOf(scan.at) <= to)
            .map((scan) => ({ code, parcel, at: scan.at }))).filter((row) => !only.length || only.includes(row.code)).sort((a, b) => b.at - a.at || (a.code < b.code ? -1 : 1));
    }

    // ---- អ្វីដែល Function ហៅ
    private async outside(href: string, init: Json): Promise<Response> {
        const url = new URL(href), at = url.pathname, body = typeof init?.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : {};
        if (href.includes('/x509/')) return reply({ [fixture.TEST_KID]: fixture.TEST_CERT_PEM });
        if (url.hostname === 'oauth2.googleapis.com') return reply({ access_token: 'lab-service', expires_in: 3600 });
        if (url.hostname === 'identitytoolkit.googleapis.com') return reply({ users: body.localId.map((localId: string) => ({ localId, email: `u@zoew${this.site}.com`, validSince: '0' })) });
        if (/^shop-?a/.test(url.hostname)) return at.startsWith('/rest/v1/rpc/my_account') ? reply([{ tenant_id: 'tenant-a', branch_code: this.site, status: 'active' }]) : this.database(at, init);
        if (!url.hostname.startsWith('aargus-api.ztoglobal.')) throw new Error('ZtoWorld ៖ មិនស្គាល់ ' + href);
        this.count(at);
        if (this.down) return reply({}, 503);
        if (this.rejected) return reply({ success: false, status: false, statusCode: 'token_expired' }, 401);
        if (at === '/zto/system/v1/doLogin') return reply({ status: true, result: { token: this.palmToken(), countryCode: 'KH', siteCode: this.site, siteName: 'សាខាសាកល្បង' } });
        if (at === '/getUserInfo') return reply({ success: true, data: { siteCode: this.site } });
        if (at === '/scan/page/scan') return this.scanPage(body);
        if (at === '/scan/get/order/detail') return this.detail(body.billCode);
        if (at === '/zto/dispatch/v1/queryDispatchList') {
            const rows = this.signTabEmpty ? [] : this.scans('sign', body.signSiteDateFrom, body.signSiteDateTo).filter((row) => this.signedAt(row.code) === row.at);
            return reply({ status: true, statusCode: 'SYS000', result: this.page(rows, body, (row) => ({ billCode: row.code, billStatus: '5', consigneeMobile: row.parcel.phone, cod: String(row.parcel.cod), dod: String(row.parcel.dod) }), 'list') });
        }
        if (at === '/zto/locus/v1/queryTrackInfo') {
            const code = String(body.mailNos), parcel = this.parcels.get(code), seen = parcel?.scans.filter((scan) => scan.at <= this.now) || [];
            return reply({ status: true, statusCode: 'SYS000', result: seen.length ? [{ mail: { mailNo: code, isSign: this.signedAt(code) ? 1 : 0 },
                tracks: seen.map((scan) => ({ mailNo: code, action: TRACK_CODE[scan.kind], siteCode: scan.site, siteName: 'សាខាសាកល្បង', time: stampOf(scan.at), ...(scan.kind === 'misplaced' ? { problemReason: 'ទីតាំងមិនត្រឹមត្រូវ' } : {}) })) }] : [] });
        }
        if (at === '/zto/basic/v1/billInfoQuery') {
            const parcel = this.parcels.get(String(body.billCode));
            return reply({ status: true, result: parcel ? { billCode: body.billCode, consigneeMobile: parcel.phone, cod: parcel.cod, dod: parcel.dod, recSite: parcel.from, dispSiteCode: this.site } : null });
        }
        throw new Error('ZtoWorld ៖ មិនស្គាល់ ' + href);
    }
    private palmToken() { return ['eyJhbGciOiJSUzI1NiJ9', Buffer.from(JSON.stringify({ sub: JSON.stringify({ accessToken: 'lab-sso-' + Math.floor(this.now / 1000) }) })).toString('base64url'), 'signature'].join('.'); }
    private page<T>(rows: T[], body: Json, show: (row: T) => Json, key: string) {
        const size = Number(body.pageSize) || 20, page = Number(body.pageNum) || 1;
        return { [key]: rows.slice((page - 1) * size, page * size).map(show), pageNum: page, pageSize: size, pages: Math.ceil(rows.length / size), total: rows.length };
    }
    private scanPage(body: Json) {
        const ask = body.condition, kind = (Object.keys(LIST_CODE) as ZtoScan[]).find((one) => LIST_CODE[one] === ask.scanTypeCode)!;
        const rows = ask.scanSiteCode === this.site ? this.scans(kind, ask.scanStartTime, ask.scanEndTime, ask.mailNos || []) : [];
        return reply({ success: true, data: this.page(rows, body, (row) => ({ scanBillCode: row.code, scanTypeCode: ask.scanTypeCode, scanSiteCode: this.site, scanTime: stampOf(row.at), consigneeMobile: row.parcel.phone,
            agentAmount: row.parcel.cod, fcAmount: row.parcel.dod, recSite: row.parcel.from, ...(kind === 'misplaced' ? { problemReason: 'ទីតាំងមិនត្រឹមត្រូវ' } : {}) }), 'result') });
    }
    private detail(code: string) {
        const parcel = this.parcels.get(code);
        return reply({ success: true, data: parcel ? { billCode: code, consigneePhone: parcel.phone, agentAmount: parcel.cod, fcAmount: parcel.dod, billStatus: this.signedAt(code) ? '5' : '3', dispSiteCode: this.site } : null });
    }
    /** REST របស់ Firebase ដោយសិទ្ធិ Admin (ឆ្លងច្បាប់) ជាមួយ ETag។ */
    private database(at: string, init: Json) {
        const shop = this.lab.shop('a'), where = decodeURIComponent(at).replace(/^\//, '').replace(/\.json$/, ''), value = shop.get(where), etag = `"${Buffer.from(canonical(value)).toString('base64').replace(/=/g, '').slice(-200)}x"`;
        if (init?.method !== 'PUT') return reply(value, 200, { etag });
        if (init.headers['if-match'] && init.headers['if-match'] !== etag) return reply(value, 412, { etag });
        shop.seed(where, JSON.parse(init.body));
        return reply(shop.get(where));
    }

    // ---- App ហៅ Function
    private idToken(device: Device, uid: string, backend: Backend = this.lab.backend) {
        const slot = Math.floor(this.now / (20 * 60000)), key = [device.shop.name, uid, slot, this.loginAt(), backend].join('|');
        if (!this.tokens.has(key)) {
            const second = Math.floor(this.now / 1000), times = { sub: uid, iat: second - 5, exp: second + 3600, auth_time: this.loginAt() };
            this.tokens.set(key, backend === 'firebase' ? fixture.tokenFor(`u@zoew${this.site}.com`, { aud: 'shop-' + device.shop.name, claims: times })
                : [{ alg: 'ES256', typ: 'JWT', kid: 'k1' }, { ...times, iss: this.supabaseUrl(device.shop.name) + '/auth/v1', aud: 'authenticated', role: 'authenticated', session_id: '7c0a6f0e-1111-4222-8333-444455556666', amr: [{ method: 'password', timestamp: this.loginAt() }] }]
                    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.') + '.c2ln');
        }
        return this.tokens.get(key)!;
    }
    private serve(device: Device, url: URL, init: Json): Promise<Response> | null {
        const name = /^\/\.netlify\/functions\/(zto-order-detail|zto-restore-proof)$/.exec(url.pathname)?.[1];
        if (!name || url.hostname !== 'zoew.test') return null;
        const lab = this.lab, method = init?.method || 'GET', headers: Record<string, string> = {};
        for (const [key, value] of Object.entries(init?.headers || {})) headers[key.toLowerCase()] = String(value);
        const gone = () => new TypeError('Failed to fetch');
        return device.exchange('web', name + url.search, init?.body ? JSON.parse(init.body) : undefined, () => true, () => gone(), () => true, false).then(async () => {
            const answer = await lab.hold(name === 'zto-order-detail'
                ? this.core.handler({ httpMethod: method, headers, queryStringParameters: Object.fromEntries(url.searchParams), body: init?.body, blobs: 'lab' })
                : this.restore(new Request(url.href, { method, headers: { ...headers, 'x-zoe-id-token': this.idToken(device, device.account, 'firebase') }, body: init.body })).then(async (out: Response) => ({ statusCode: out.status, body: await out.text() }))) as Json;
            if (name === 'zto-restore-proof') lab.say(device, `web answer ${answer.statusCode} ${answer.body.slice(0, 160)}`);
            await new Promise<void>((resolve, reject) => device.later(lab.delay('web'), () => device.up ? resolve() : reject(gone())));
            return new Response(answer.statusCode === 204 ? null : answer.body, { status: answer.statusCode, headers: { 'Content-Type': 'application/json' } });
        });
    }

    /** បុគ្គលិកបិទផ្ទាំងដែលនៅបើក ហើយត្រឡប់មកបញ្ជី (ផ្ទាំងបើក ➜ App មិនសួរ ZTO ម្តងមួយកញ្ចប់)។ */
    backToList(device: Device) { if (!device.dead) for (const id of [...device.app.openModalIds(), 'recentlyDeletedModal'].reverse()) device.app.closeModal(id); }
    /** ZTO បដិសេធការចូល ➜ បុគ្គលិក Login ZTO ម្តងទៀត។ */
    async loginAgain(device: Device) { device.disk.delete('lab-lookup'); await this.arm(device, 'palm'); }
    /** កំណត់ «API ស្វែងរក» លើទូរស័ព្ទដែលបើករួច ដូចបុគ្គលិកបើក PIN (`local` = Google Sheet)។ */
    async arm(device: Device, mode: ZtoMode) {
        const app = device.app, lab = this.lab;
        this.lookupKey ||= (webcrypto.subtle as Json).generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
        app.securityState.lookupSecretKey = await lab.hold(this.lookupKey!);
        if (device.disk.get('lab-lookup') === mode) { app.refreshShopBoundUi(); app.scheduleZtoStatusSweep(1500); return; }
        const base = 'https://zoew.test/.netlify/functions/zto-order-detail?', shop = app.liveShopScope(), seal = (text: string) => lab.hold(app.encryptLookupSecret(text));
        let config: Json = { enabled: true, url: 'https://script.google.com/macros/s/LAB/exec?code={barcode}&key=k', phoneField: 'phone', codField: 'cod', dodField: 'dod', shop };
        if (mode !== 'local') config = { enabled: true, fastMode: true, url: `${base}${mode === 'palm' ? 'palm=1&' : ''}barcode={barcode}`, headerName: 'X-Zoe-Proxy-Key', headerValueEnc: await seal(KEY), phoneField: 'phone', codField: 'cod', dodField: 'dod', shop };
        if (mode === 'palm') {
            const login = await lab.hold(this.core.handler({ httpMethod: 'POST', headers: { 'x-zoe-proxy-key': KEY, 'x-zoe-id-token': this.idToken(device, device.account) }, queryStringParameters: { palm: 'login' }, blobs: 'lab',
                body: JSON.stringify({ username: 'lab-user', password: 'lab-pass', deviceSn: 'zoew-lab-device-1' }) })) as Json, opened = JSON.parse(login.body);
            if (login.statusCode !== 200) throw new Error('ZtoWorld ៖ Palm login ' + login.body);
            Object.assign(config, { palmTokenEnc: await seal(opened.sessionToken), palmRefreshTokenEnc: await seal(opened.refreshToken), palmExpiresAt: opened.expiresAt, palmLoginAt: this.now,
                palmAccount: { siteCode: this.site, siteName: 'សាខាសាកល្បង' } });
        }
        device.disk.set('zoew_lookup_api_config', JSON.stringify(config));
        device.disk.set('lab-lookup', mode);
        app.refreshShopBoundUi();
        app.scheduleZtoStatusSweep(1500);
    }
}

/** ឈ្មោះថែមលើ `ENTRY` ដែល ZtoWorld ត្រូវការពី App។ */
export const ZTO_ENTRY = `export { encryptLookupSecret } from './src/services/crypto'; export { refreshShopBoundUi } from './src/features/lookup-config'; export { scheduleZtoStatusSweep, runZtoStatusSweep, ztoStatusPendingList, ztoStatusUnmeasuredCount, noteZtoUserActivity, recheckZtoPickupStatus } from './src/features/zto-status';
export { openModalIds } from './src/core/modals'; export { closeModal } from './src/ui/modal'; export { trashDisplayReasonOf } from './src/features/trash'; export { trashRestoreBlockOf } from './src/features/zto-final-marks'; export { nearExpiryView, removedParcelsView } from './src/features/notifications'; export { runZtoListSyncPreview, importZtoListRows, drawerZtoListSyncFlow } from './src/features/zto-list-sync'; export { runScheduledCleanup } from './src/domain/cleanup';`;
