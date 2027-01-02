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
export type ZtoScan = 'arrive' | 'sign' | 'return' | 'send' | 'misplaced' | 'dispatch';
export type ZtoMode = 'palm' | 'cookie' | 'local';
export type ZtoParcel = { phone: string; cod: number; dod: number; from: string; scans: { kind: ZtoScan; at: number; site: string; seen?: number }[] };

export const ZTO_SITE = '881859';
const KEY = 'zto-world-proxy-key-0123456789abcdef';
const HOUR = 3600000, ZONE = 7 * HOUR;
const LIST_CODE: Record<ZtoScan, string> = { arrive: '03', sign: '05', return: '-710', send: '02', misplaced: '30', dispatch: '04' };
const TRACK_CODE: Record<ZtoScan, string> = { arrive: '3', sign: '5', return: '-710', send: '2', misplaced: '30', dispatch: '4' };
const PHOTO_HOST = 'zto-haiwai2025.oss-cn-hongkong.aliyuncs.com';
/** JPEG តូចបំផុតដែល Function ទទួល (រូបកញ្ចប់ពេល Sign)។ */
export const LAB_PHOTO = Buffer.from([255, 216, 255, 192, 0, 11, 8, 0, 1, 0, 1, 1, 1, 17, 0, 255, 218, 0, 8, 1, 1, 0, 0, 63, 0, 1, 255, 217]).toString('base64');
export type WebFault = { device: string; call: number; how: 'cut-before' | 'cut-after' | 'close-before' | 'close-after' | 'meanwhile'; meanwhile?: () => void; hit?: boolean };
type SignServer = { core: Json; died: Promise<{ statusCode: number; body: string }> };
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
    /** ZTO ដើរមិនស្អាត ៖ ផ្លូវដឹកនៃកញ្ចប់ខ្លះដាច់ ទទេ ម៉ោងអានមិនបាន ឬមិនស៊ីគ្នានឹងសញ្ញា Sign — ប្តូរវេនរៀងរាល់ 90 វិនាទី; បញ្ជី «ចុះហត្ថលេខា» ដាច់ 10 នាទីម្តងឆ្លាស់គ្នា។ */
    blur = false;
    blurred = 0;
    /** tab «ចុះហត្ថលេខា» របស់ ZTO Palm ឆ្លើយទទេ ទោះមានកញ្ចប់ Sign (ដូចដែលវាស់នៅហាងពិត) · track របស់កញ្ចប់នីមួយៗនៅត្រឹមត្រូវ។ */
    signTabEmpty = false;
    /** ZTO ទទួល Sign ហើយ តែបង្ហាញក្នុងបញ្ជី និង track ក្រោយពេលនេះ (ms) ➜ App និង Function មិនអាចពឹងលើ «ZTO មិនទាន់ Sign» ដើម្បីផ្ញើម្តងទៀត។ */
    signLag = 0;
    /** ZTO ឆ្លើយមិនស៊ីគ្នាលើកញ្ចប់ទាំងនេះ ៖ `flag` = សញ្ញា Sign មុនផ្លូវដឹក · `track` = ផ្លូវដឹកមុនសញ្ញា Sign · `time` = ម៉ោងអានមិនបាន។ */
    readonly unsure = new Map<string, 'flag' | 'track' | 'time'>();
    asked: Record<string, number> = {};
    /** ពិបត្តិពេលទូរស័ព្ទមួយហៅ Function លើកទី `call` (មុន ឬក្រោយ ZTO ទទួល)។ */
    webFaults: WebFault[] = [];
    private webCalls: Record<string, number> = {};
    /** អ្វីដែល App ផ្ញើទៅ ZTO ពេល Sign ៖ ស្កេន (ចែកចាយ · ចុះហត្ថលេខា) និងរូប · សារព្រមានដែល ZTO សួរបញ្ជាក់។ */
    readonly sentScans: { code: string; kind: 'dispatch' | 'sign'; man: string; at: number }[] = [];
    readonly photos = new Map<string, string>();
    readonly askConfirm = new Map<string, string>();
    private blobs = new Map<string, { value: string; etag: string }>();
    private tokens = new Map<string, string>();
    private core: Json;
    private restore: Json;
    private etags = 0;
    private lookupKey: Promise<Json> | null = null;
    private signing = new WeakSet<object>();
    /** Server ងាប់កណ្តាលការ Sign ៖ មុន ឬក្រោយប្រតិបត្តិការទី `op` (ZTO ឬ Blob) ➜ ទូរស័ព្ទឮ 502 ក្រោយ 10 វិនាទី។ */
    private serverFaults: { device: string; op: number; how: 'before' | 'after' | 'slow'; hit?: string }[] = [];
    private serverOps: Record<string, number> = {};
    private servers = new Map<string, SignServer>();
    private servable: Record<string, string> = {};
    constructor(readonly lab: ShopLab, readonly site = ZTO_SITE) {
        const env: Record<string, string> = { ZTO_PROXY_KEY: KEY, ZTO_COOKIE: 'SESSION=zto-world-cookie', ZTO_FIELD_SIGNED: 'billStatus', ZTO_SIGNED_VALUES: '5', ZTO_DETAIL_BRANCH_PATHS: 'dispSiteCode',
            ZTO_PALM_SESSION_SECRET: 'zto-world-session-secret-at-least-32-characters', ZTO_PALM_SIGN_KEY: 'zto-world-sign-key', ZTO_PALM_PASSWORD_KEY: 'zto-world-aes-16',
            FIREBASE_PROJECT_IDS: `shop-a:${site}`, SUPABASE_URL: this.supabaseUrl('a'), SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_lab',
            FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'shop-a', client_email: 'lab@shop-a.iam.gserviceaccount.com', private_key: fixture.TEST_KEY_PEM }), ZOE_ZTO_RESTORE_FIREBASE_DATABASE_URL: 'https://shop-a.firebaseio.com' };
        this.servable = env;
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
    private load(env: Record<string, string>, slow: null | { fetch: (url: Json, init: Json) => Promise<Json>; setTimeout: (run: () => void, ms: number) => number; clearTimeout: (id: number) => void } = null) {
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
            vm.compileFunction(readFileSync(full, 'utf8'), ['exports', 'require', 'module', '__filename', '__dirname', 'Date', 'fetch', 'process', 'setTimeout', 'clearTimeout'], { filename: full })(
                module.exports, near, module, full, FUNCTIONS, LabDate, slow?.fetch || ((url: Json, init: Json) => this.outside(String(url), init)), proc, slow?.setTimeout || soon, slow?.clearTimeout || clearTimeout);
            return module.exports;
        };
        return take;
    }
    /**
     * Server សម្រាប់ការហៅ Sign ដូច Netlify ពិត ៖ ទូរស័ព្ទនីមួយៗជួប instance ផ្សេង (គ្មានអង្គចងចាំរួម មានតែ Blob) ហើយ ZTO និង Blob ឆ្លើយយឺតតាមនាឡិកាហាង
     * ➜ ការ Sign ពីរជាន់គ្នាកណ្តាលទីបាន។ នាឡិកាឈប់តែពេលកូដកំពុងរត់ មិនមែនពេលវារង់ចាំ។
     */
    private signServer(device: Device) {
        const known = this.servers.get(device.name);
        if (known) return known;
        const lab = this.lab, name = device.name, never = () => new Promise<never>(() => {});
        const awake = () => { void lab.hold((async () => { for (let turn = 0; turn < 6; turn++) await new Promise<void>((done) => setImmediate(done)); })()); };
        const wait = (ms: number) => new Promise<void>((done) => lab.later(ms, () => { awake(); done(); }));
        let dead = false, die: (answer: { statusCode: number; body: string }) => void = () => {};
        const died = new Promise<{ statusCode: number; body: string }>((done) => { die = done; });
        const crash = (what: string) => { dead = true; this.servers.delete(name); lab.say(null, `server ${name} ងាប់ ${what}`); lab.later(10_000, () => die({ statusCode: 502, body: '{}' })); return never(); };
        const op = async <T>(what: string, work: () => Promise<T> | T): Promise<T> => {
            if (dead) return never();
            const at = this.serverOps[name] = (this.serverOps[name] || 0) + 1, fault = this.serverFaults.find((one) => !one.hit && one.device === name && one.op === at);
            await wait(lab.delay('sign server') + (fault?.how === 'slow' ? 1500 : 0));
            if (fault) fault.hit = `${fault.how} ${what}`;
            if (dead) return never();
            if (fault?.how === 'before') return crash('មុន ' + what);
            const out = await work();
            if (fault?.how === 'after') return crash('ក្រោយ ' + what);
            await wait(lab.delay('sign server'));
            return dead ? never() : out;
        };
        const core = this.load(this.servable, { fetch: (url, init) => op(new URL(String(url)).pathname, () => this.outside(String(url), init)),
            setTimeout: (run, ms) => lab.later(ms, () => { if (!dead) { awake(); run(); } }), clearTimeout: (id) => lab.cancel(id) })('zto-order-detail-core.cjs');
        const store = this.store() as Json, slow = Object.fromEntries(Object.keys(store).map((key) => [key, (...args: Json[]) => op('blob ' + key, () => store[key](...args))]));
        core.setBlobsModuleForTests({ connectLambda() {}, getStore: () => slow });
        const made = { core: { handler: (event: Json) => { awake(); return core.handler(event); } }, died };
        this.servers.set(name, made);
        return made;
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
    scan(code: string, kind: ZtoScan, at = this.now, site = this.site, seen?: number) { this.parcels.get(code)!.scans.push({ kind, at, site, ...(seen ? { seen } : {}) }); }
    private shown(scan: { at: number; seen?: number }) { return Math.max(scan.at, scan.seen || 0) <= this.now; }
    /** ZTO បង្ហាញ «Sign រួច» ៖ Sign ចុងក្រោយក្រោយស្កេនមកដល់ចុងក្រោយ។ */
    signedAt(code: string) {
        const scans = this.parcels.get(code)?.scans || [], last = (kind: ZtoScan) => Math.max(0, ...scans.filter((scan) => scan.kind === kind && this.shown(scan)).map((scan) => scan.at));
        const signed = last('sign');
        return signed && signed >= last('arrive') ? signed : 0;
    }
    private scans(kind: ZtoScan, from: string, to: string, only: string[] = []) {
        return [...this.parcels].flatMap(([code, parcel]) => parcel.scans.filter((scan) => scan.kind === kind && scan.site === this.site && this.shown(scan) && stampOf(scan.at) >= from && stampOf(scan.at) <= to)
            .map((scan) => ({ code, parcel, at: scan.at }))).filter((row) => !only.length || only.includes(row.code)).sort((a, b) => b.at - a.at || (a.code < b.code ? -1 : 1));
    }

    // ---- អ្វីដែល Function ហៅ
    private async outside(href: string, init: Json): Promise<Response> {
        const url = new URL(href), at = url.pathname, body = typeof init?.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : {};
        if (href.includes('/x509/')) return reply({ [fixture.TEST_KID]: fixture.TEST_CERT_PEM });
        if (url.hostname === 'oauth2.googleapis.com') return reply({ access_token: 'lab-service', expires_in: 3600 });
        if (url.hostname === 'identitytoolkit.googleapis.com') return reply({ users: body.localId.map((localId: string) => ({ localId, email: `u@zoew${this.site}.com`, validSince: '0' })) });
        if (/^shop-?a/.test(url.hostname)) return at.startsWith('/rest/v1/rpc/my_account') ? reply([{ tenant_id: 'tenant-a', branch_code: this.site, status: 'active' }]) : this.database(at, init);
        if (url.hostname === PHOTO_HOST) return new Response(new Uint8Array(Buffer.from(this.photos.get(/\/([A-Z0-9]+)_\d+\.jpg$/.exec(at)![1])!, 'base64')), { headers: { 'Content-Type': 'image/jpeg' } });
        if (!url.hostname.startsWith('aargus-api.ztoglobal.')) throw new Error('ZtoWorld ៖ មិនស្គាល់ ' + href);
        this.count(at);
        if (this.down) return reply({}, 503);
        if (this.rejected) return reply({ success: false, status: false, statusCode: 'token_expired' }, 401);
        if (at === '/zto/system/v1/doLogin') return reply({ status: true, result: { token: this.palmToken(), countryCode: 'KH', siteCode: this.site, siteName: 'សាខាសាកល្បង' } });
        if (at === '/getUserInfo') return reply({ success: true, data: { siteCode: this.site } });
        if (at === '/scan/page/scan') return this.scanPage(body);
        if (at === '/scan/get/order/detail') return this.detail(body.billCode);
        if (at === '/zto/dispatch/v1/queryDispatchList') {
            if (this.blur && Math.floor(this.now / 600_000) % 2) return reply({}, 503);
            const rows = this.signTabEmpty ? [] : this.scans('sign', body.signSiteDateFrom, body.signSiteDateTo).filter((row) => this.signedAt(row.code) === row.at);
            return reply({ status: true, statusCode: 'SYS000', result: this.page(rows, body, (row) => ({ billCode: row.code, billStatus: '5', consigneeMobile: row.parcel.phone, cod: String(row.parcel.cod), dod: String(row.parcel.dod) }), 'list') });
        }
        if (at === '/zto/locus/v1/queryTrackInfo') {
            const code = String(body.mailNos), parcel = this.parcels.get(code), seen = parcel?.scans.filter((scan) => this.shown(scan)) || [], turn = this.blur ? Math.imul(Number(code.replace(/\D/g, '').slice(-8)) + Math.floor(this.now / 90_000), 2654435761) >>> 28 : -1;
            const unsure = this.unsure.get(code) || (turn === 7 ? 'time' : turn > 7 && turn < 10 && this.signedAt(code) ? turn === 8 ? 'flag' : 'track' : undefined);
            if (unsure || turn >= 0 && turn < 7) this.blurred++;
            if (turn >= 0 && turn < 5) return reply({}, 503);
            if (turn === 5 || turn === 6) return reply({ status: true, statusCode: 'SYS000', result: [] });
            return reply({ status: true, statusCode: 'SYS000', result: seen.length ? [{ mail: { mailNo: code, isSign: (unsure && unsure !== 'time' ? unsure === 'flag' : this.signedAt(code)) ? 1 : 0 },
                tracks: seen.filter((scan) => unsure !== 'flag' || scan.kind !== 'sign').map((scan) => ({ mailNo: code, action: TRACK_CODE[scan.kind], siteCode: scan.site, siteName: 'សាខាសាកល្បង', time: unsure === 'time' ? 'ម៉ោងចម្លែក' : stampOf(scan.at), ...(scan.kind === 'misplaced' ? { problemReason: 'ទីតាំងមិនត្រឹមត្រូវ' } : {}) })) }] : [] });
        }
        const signed = this.signCall(at, body, init);
        if (signed) return signed;
        if (at === '/zto/basic/v1/billInfoQuery') {
            const parcel = this.parcels.get(String(body.billCode));
            return reply({ status: true, result: parcel ? { billCode: body.billCode, consigneeMobile: parcel.phone, cod: parcel.cod, dod: parcel.dod, recSite: parcel.from, dispSiteCode: this.site } : null });
        }
        throw new Error('ZtoWorld ៖ មិនស្គាល់ ' + href);
    }
    /** ការ Sign ពី App ៖ ស្កេនចែកចាយ និង Sign ចូល ZTO ភ្លាម · រូបអានមកវិញបាន។ */
    private signCall(at: string, body: Json, init: Json) {
        const answer = (result: Json) => reply({ status: true, statusCode: 'SYS000', result }), code = String(body.billCode || '');
        if (at === '/zto/collect/v1/queryPreOrderByBillCode') return answer(this.parcels.has(code) ? { billCode: code } : null);
        if (at === '/zto/basic/v2/newBusinessCheck') return answer(this.askConfirm.has(code) ? { message: this.askConfirm.get(code), whetherForce: false } : null);
        if (at === '/zto/picture/v1/querySignPic') return answer(this.photos.has(code) ? [{ billCode: code, savePos: `https://${PHOTO_HOST}/track/shortterm/bill/1/202609/${code}_1.jpg` }] : []);
        if (at === '/zto/basic/v1/saveBillPic') { this.photos.set(code, body.fileName); return answer(null); }
        if (at === '/zto/sign/log/v1/add' || at === '/zto/sign/log/v1/deleteByBillCode') return answer('log');
        if (at !== '/zto/basic/v1/saveScanInfo') return null;
        for (const one of JSON.parse(init.body)) {
            const kind = one.scanTypeCode === '05' ? 'sign' : 'dispatch', when = Date.parse(one.scanDate.replace(' ', 'T') + 'Z') - ZONE;
            this.scan(one.billCode, kind, when, this.site, kind === 'sign' && this.signLag ? this.now + this.signLag : undefined);
            this.sentScans.push({ code: one.billCode, kind, man: one.signMan || '', at: when });
        }
        return answer([]);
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
        const gone = () => new TypeError('Failed to fetch'), call = this.webCalls[device.name] = (this.webCalls[device.name] || 0) + 1, fault = this.webFaults.find((one) => !one.hit && one.device === device.name && one.call === call);
        if (fault) fault.hit = true;
        if (fault?.how === 'meanwhile') lab.later(0, () => fault.meanwhile!());
        if (fault?.how === 'close-before') lab.later(0, () => device.kill());
        if (fault?.how === 'cut-before') lab.later(0, () => device.drop());
        return device.exchange('web', name + url.search, init?.body ? JSON.parse(init.body) : undefined, () => true, () => gone(), () => true, false).then(async () => {
            const event = { httpMethod: method, headers, queryStringParameters: Object.fromEntries(url.searchParams), body: init?.body, blobs: 'lab' }, server = url.searchParams.get('palm') === 'sign' ? this.signServer(device) : null;
            const answer = server ? await Promise.race([server.core.handler(event), server.died]) : await lab.hold(name === 'zto-order-detail' ? this.core.handler(event) : this.restore(new Request(url.href, { method, headers: { ...headers, 'x-zoe-id-token': this.idToken(device, device.account, 'firebase') }, body: init.body })).then(async (out: Response) => ({ statusCode: out.status, body: await out.text() }))) as Json;
            if (fault?.how === 'close-after') { device.kill(); return new Promise<Response>(() => {}); }
            if (fault?.how === 'cut-after') device.drop();
            if (name === 'zto-restore-proof') lab.say(device, `web answer ${answer.statusCode} ${answer.body.slice(0, 160)}`);
            await new Promise<void>((resolve, reject) => device.later(lab.delay('web'), () => device.up ? resolve() : reject(gone())));
            return new Response(answer.statusCode === 204 ? null : answer.body, { status: answer.statusCode, headers: { 'Content-Type': 'application/json' } });
        });
    }

    /** ការហៅ Function លើកទី `after` ចាប់ពីពេលនេះ (1 = បន្ទាប់) របស់ទូរស័ព្ទនោះ ជួបពិបត្តិ។ */
    failWeb(device: Device, after: number, how: WebFault['how'], meanwhile?: () => void) {
        const fault: WebFault = { device: device.name, call: (this.webCalls[device.name] || 0) + after, how, ...(meanwhile ? { meanwhile } : {}) };
        this.webFaults.push(fault);
        return fault;
    }
    /** Server របស់ទូរស័ព្ទនោះងាប់ ឬយឺត 1.5 វិនាទី (`slow` ៖ ទូរស័ព្ទផ្សេងទាន់) នៅប្រតិបត្តិការ Sign ទី `after` ចាប់ពីពេលនេះ (1 = បន្ទាប់)។ */
    failServer(device: Device, after: number, how: 'before' | 'after' | 'slow') {
        const fault: (typeof this.serverFaults)[number] = { device: device.name, op: (this.serverOps[device.name] || 0) + after, how };
        this.serverFaults.push(fault);
        return fault;
    }
    clearFaults() { this.webFaults = []; this.serverFaults = []; }
    /** ទូរស័ព្ទអាច Sign ក្នុង App ៖ មាន IndexedDB (មុនបើកទូរស័ព្ទ) · ជួរ Sign ដើរដូច App ពិត។ */
    allowSign() { this.lab.vaults ||= new Map(); }
    /** «✍️ Sign» ដូចបុគ្គលិក ៖ បើកផ្ទាំង ➜ ស្កេន (ចាប់រូប) ➜ វាយឈ្មោះ ➜ បញ្ជូន (ZTO មិនឆ្លើយ ➜ «🔄 ពិនិត្យ ZTO» ដល់ 3 ដង) ➜ ផ្ទាំងបិទខ្លួនឯង (`រក្សាទុក`) · មិនដូច្នេះ ត្រឡប់អ្វីដែលផ្ទាំងបង្ហាញ។ */
    async signInApp(device: Device, itemId: string, code: string, man = 'សុខា') {
        const { app } = device, state = app.palmSignState, wait = (ms: number) => new Promise<void>((done) => device.later(ms, done));
        app.openZtoPalmSign(itemId, code);
        if (!app.modalIsOpen('ztoPalmSignModal')) return 'មិនបើក';
        app.acceptPalmSignBarcode(code, LAB_PHOTO);
        app.setPalmSignName(man);
        const busy = () => state.checking || state.busy || Object.keys(state.dispatching).length > 0;
        for (let turn = 0, tries = 0; turn < 400 && app.modalIsOpen('ztoPalmSignModal') && !app.palmSignReady(code); turn++) {
            if (state.confirmation) await app.confirmPalmSignWarning();
            else if (!busy()) { if (++tries > 3) break; await wait(3000); void app.checkZtoPalmSignStages(); }
            await wait(250);
        }
        if (app.palmSignReady(code)) await app.submitZtoPalmSign();
        for (let turn = 0; turn < 400 && app.modalIsOpen('ztoPalmSignModal') && busy(); turn++) await wait(250);
        if (!app.modalIsOpen('ztoPalmSignModal')) return 'រក្សាទុក';
        const last = state.results.find((row: Json) => row.code === code)?.state || state.message || 'គ្មាន';
        app.closeModal('ztoPalmSignModal');
        return last as string;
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
        if (lab.vaults && app.setupPalmSignOutbox && !this.signing.has(app)) { this.signing.add(app); app.registerModalMeta('ztoPalmSignModal', {}); app.refreshPalmSignMode(); app.setupPalmSignOutbox(app.createLifecycleScope()); }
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
/** ឈ្មោះសម្រាប់ Sign ក្នុង App ៖ `bundleApp(undefined, ENTRY + ZTO_ENTRY + SIGN_ENTRY)` ហើយ `zto.allowSign()`។ */
export const SIGN_ENTRY = `export { acceptPalmSignBarcode, checkZtoPalmSignStages, confirmPalmSignWarning, openZtoPalmSign, palmSignReady, refreshPalmSignMode, setPalmSignName, submitZtoPalmSign } from './src/features/zto-palm-sign'; export { palmSignState } from './src/core/palm-sign-state';
export { actOnQueuedSign, palmSignOutboxState, runPalmSignOutbox, setupPalmSignOutbox } from './src/features/palm-sign-outbox'; export { modalIsOpen, registerModalMeta } from './src/core/modals'; export { openSignJob } from './src/services/palm-sign-outbox-store';`;
