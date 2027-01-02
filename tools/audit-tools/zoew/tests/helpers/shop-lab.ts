/**
 * ហាងសាកល្បង ៖ App ពិត (`src/**` ទាំងមូល) រត់ក្នុង context ដាច់ដោយឡែកម្នាក់មួយឧបករណ៍ លើ server តែមួយ និងនាឡិកាក្លែង។
 *   · បើកតាម `initFirebase()` និងការងាររាល់នាទី (`boot.ts`) ពិត ➜ ការចូលគណនី · listener · journal សង្គ្រោះ សុទ្ធតែជាកូដពិត។
 *   · Firebase ៖ SDK ក្លែងនៅក្រោម wrapper ពិត (`tx-outcome` · `connection-flow` · `native-write-recovery`)។
 *     ខ្សែដាច់ ➜ transaction ដែលផ្ញើរួច = «disconnect» · set/update/get ផ្ញើម្តងទៀតពេលខ្សែមកវិញ (ដូច SDK ពិត)។
 *   · Supabase ៖ `createSupabaseSdk` ពិត លើ transport ក្លែង · RPC មាន op id ដូច server ពិត (ផ្ញើពីរដង = អនុវត្តម្តង)។
 *     `zoe_scan_commit_v3` (ស្កេនចូល) ធ្វើតាមជំហាន 1–6 នៃ `private.zoe_scan_commit_item_v1` សម្រាប់កញ្ចប់មិនទាន់យក · ជំហានណាធ្លាក់ = ត្រឡប់ទាំងអស់។
 *     លុបចោលពិត និងសម្អាត «យករួច» ➜ `shop-lab-rpc.ts`។
 *   · ការសរសេរទាំងអស់ឆ្លង `firebase-database.rules.json` ពិត (ប្រភពច្បាប់របស់ backend ទាំងពីរ)។
 * ⛔ ម៉ាស៊ីនវាយតម្លៃច្បាប់ខាងក្រោមជាការធ្វើត្រាប់ ➜ ច្បាប់ពិតវាស់លើ emulator និង PostgreSQL ក្នុង `tools/audit-tools/emu/`។
 */
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { canonicalBarcodeRegistryKey } from '../../../../../ZoeW/src/domain/barcode-key';
import { type Vault, indexedDbOf, nextTurn } from './phone-vault';
import { ServerRefusal, cleanupPickup, purge } from './shop-lab-rpc';

export type Backend = 'firebase' | 'supabase';
export type FaultKind = 'cut-before' | 'cut-after' | 'close-before' | 'close-after' | 'project' | 'account' | 'meanwhile';
export type Fault = { device: string; call: number; how: FaultKind; meanwhile?: () => void; hit?: boolean };
type Json = any;

export const ROOTS = { history: 'zoew_scan_history_cod_dod', trash: 'zoew_recently_deleted_cod_dod', daily: 'zoew_daily_revenue_cod_dod',
    monthly: 'zoew_monthly_revenue_cod_dod', pickup: 'zoew_daily_pickup_cod_dod', collected: 'zoew_daily_collected_cod_dod' };
export const LAB_NOW = Date.UTC(2026, 8, 20, 3, 0, 0);
export const LAB_DAY = '2026-09-20';

const REPO = path.resolve(__dirname, '../../../../..');
const clone = (value: Json) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
/** mulberry32 ៖ សភាពជាលេខរាប់ ➜ លំដាប់នៃទូរស័ព្ទពីរមិនរួមគ្នា (រួមគ្នា ➜ op id ដូចគ្នា ហើយ Server ឆ្លើយ «ធ្លាប់ទទួល» ចំពោះការងារផ្សេង)។ */
const rng = (seed: number) => () => {
    seed = seed + 0x6D2B79F5 | 0;
    let mixed = Math.imul(seed ^ seed >>> 15, 1 | seed);
    mixed = mixed + Math.imul(mixed ^ mixed >>> 7, 61 | mixed) ^ mixed;
    return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296;
};
const segments = (at: string) => String(at || '').split('/').filter(Boolean);
const dig = (node: Json, segs: string[]): Json => segs.reduce((value, key) => value && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : null, node);

function normal(value: Json): Json {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'object') return typeof value === 'number' && !Number.isFinite(value) ? null : value;
    const out: Json = {};
    for (const key of Object.keys(value)) { const next = normal(value[key]); if (next !== null) out[key] = next; }
    return Object.keys(out).length ? out : null;
}

function placed(node: Json, segs: string[], value: Json): Json {
    if (!segs.length) return value;
    const out = node && typeof node === 'object' ? { ...node } : {};
    const next = placed(out[segs[0]] ?? null, segs.slice(1), value);
    if (next === null) delete out[segs[0]]; else out[segs[0]] = next;
    return Object.keys(out).length ? out : null;
}

/** ច្បាប់ចម្លងថ្មីនៃទិន្នន័យ ដូចដែល SDK ឲ្យ ៖ object និង array ថ្មីគ្រប់កម្រិត ➜ អ្នកហៅមិនចាំបាច់ `clone` ម្តងទៀត។ */
function served(node: Json): Json {
    if (!node || typeof node !== 'object') return node ?? null;
    const keys = Object.keys(node), list = keys.every((key) => /^(?:0|[1-9]\d*)$/.test(key)), top = list ? Math.max(...keys.map(Number)) : 0;
    if (list && keys.length * 2 > top) return Array.from({ length: top + 1 }, (_, i) => served(node[i]));
    return Object.fromEntries(keys.sort().map((key) => [key, served(node[key])]));
}

const RULE_WORLD = vm.createContext({});
vm.runInContext(`String.prototype.matches = function (re) { return re.test(this); };
String.prototype.replace = function (from, to) { return this.split(from).join(to); };`, RULE_WORLD);
const RULES = JSON.parse(readFileSync(path.join(REPO, 'firebase-database.rules.json'), 'utf8')).rules;
const compiled = new Map<string, (...args: any[]) => boolean>();

class RuleNode {
    constructor(private tree: Json, private segs: string[]) {}
    child(at: Json) { if (typeof at !== 'string') throw new TypeError('child'); return new RuleNode(this.tree, this.segs.concat(segments(at))); }
    parent() { if (!this.segs.length) throw new TypeError('parent'); return new RuleNode(this.tree, this.segs.slice(0, -1)); }
    val() { const value = dig(this.tree, this.segs); return value && typeof value === 'object' ? {} : value; }
    exists() { return dig(this.tree, this.segs) !== null; }
    hasChild(at: string) { return this.child(at).exists(); }
    hasChildren(names?: string[]) { const value = dig(this.tree, this.segs); return !!value && typeof value === 'object' && (names || []).every((name) => Object.hasOwn(value, name)); }
    isString() { return typeof this.val() === 'string'; }
    isNumber() { return typeof this.val() === 'number'; }
    isBoolean() { return typeof this.val() === 'boolean'; }
}

function allows(rule: Json, vars: Record<string, string>, auth: Json, now: number, before: Json, after: Json, segs: string[]) {
    if (typeof rule === 'boolean') return rule;
    const names = Object.keys(vars), key = names.join(',') + '|' + rule;
    let test = compiled.get(key);
    if (!test) compiled.set(key, test = vm.runInContext(`((auth,now,root,data,newData${names.map((name) => ',' + name).join('')})=>(${rule}))`, RULE_WORLD) as any);
    try { return test!(auth, now, new RuleNode(before, []), new RuleNode(before, segs), new RuleNode(after, segs), ...names.map((name) => vars[name])) === true; }
    catch { return false; }
}

class Refused extends Error {}

/** ទិន្នន័យហាងមួយ ៖ សរសេរបានតែតាមច្បាប់ពិត · `seq` និង op id ដូច `zoe_write_v2`។ */
export class Shop {
    tree: Json = null;
    seq = 0;
    docs = new Map<string, { v: Json; s: number }>();
    ops = new Map<string, Json>();
    watchers = new Set<() => void>();
    /** វិនាទីនៃការចូលគណនី (`auth_time` ក្នុង ID token) ➜ ច្បាប់ស្តារប្រៀបវាជាមួយភស្តុតាងរបស់ Server។ */
    loginAt = () => Math.floor(this.now() / 1000);
    /** ការសរសេររបស់ App ដែលសោលុយ (`zoe_barcode_evidence_lock`) បដិសេធ ៖ Supabase បដិសេធពិត · Firebase កត់ទុក ➜ ផ្លូវធម្មតាត្រូវនៅទទេ។ */
    unproven: string[] = [];
    sheetScans = new Set<string>();
    constructor(readonly name: string, private now: () => number, private locked = () => false) {}
    get(at: string) { return served(dig(this.tree, segments(at))); }
    raw(at: string) { return dig(this.tree, segments(at)); }
    seed(at: string, value: Json) { this.commit([[segments(at), normal(value)]]); }
    copy(from: Shop) { this.tree = clone(from.tree); this.seq = from.seq; this.docs = new Map(clone([...from.docs])); this.ops = new Map(clone([...from.ops])); this.sheetScans = new Set(from.sheetScans); }
    private resolve(at: string[], value: Json): Json {
        if (!value || typeof value !== 'object') return normal(value);
        const special = value['.sv'];
        if (special === 'timestamp') return this.now();
        if (special && typeof special.increment === 'number') return (Number(dig(this.tree, at)) || 0) + special.increment;
        return normal(Object.fromEntries(Object.keys(value).map((key) => [key, this.resolve(at.concat(key), value[key])])));
    }
    private judge(uid: string, after: Json, at: string[]) {
        const auth = { uid, token: { auth_time: this.loginAt() } };
        let rule = RULES, granted = false;
        const vars: Record<string, string> = {}, now = this.now();
        const step = (key: string) => {
            if (rule && Object.hasOwn(rule, key)) rule = rule[key];
            else { const wild = rule && Object.keys(rule).find((name) => name.startsWith('$')); if (wild) vars[wild] = key; rule = wild ? rule[wild] : null; }
        };
        const check = (segs: string[], validateOnly = false) => {
            if (!validateOnly && rule && rule['.write'] !== undefined && allows(rule['.write'], vars, auth, now, this.tree, after, segs)) granted = true;
            if (rule && rule['.validate'] !== undefined && dig(after, segs) !== null && !allows(rule['.validate'], vars, auth, now, this.tree, after, segs)) throw new Refused('permission_denied ' + segs.join('/'));
        };
        check([]);
        at.forEach((key, i) => { step(key); check(at.slice(0, i + 1)); });
        if (!granted) throw new Refused('permission_denied ' + at.join('/'));
        const below = (segs: string[], held: Json) => {
            const value = dig(after, segs);
            if (!value || typeof value !== 'object') return;
            for (const key of Object.keys(value)) {
                const kept = { ...vars }; rule = held; step(key);
                const own = rule; check(segs.concat(key), true); below(segs.concat(key), own);
                for (const name of Object.keys(vars)) if (!(name in kept)) delete vars[name];
                Object.assign(vars, kept);
            }
        };
        below(at, rule);
    }
    /** `private.zoe_barcode_source_guard_v1` · `zoe_row_day_guard_v1` · `zoe_ledger_key_guard_v1` (គ្មានការលើកលែងកញ្ចប់ចាស់តាមថ្ងៃ ➜ តឹងជាង Server) */
    private prove(at: string[], after: Json) {
        const [root, only] = at, keys = only === undefined ? Object.keys(dig(after, [root]) || {}) : [only];
        for (const key of keys) {
            const was = dig(this.tree, [root, key]), now = dig(after, [root, key]), refuse = (why: string) => {
                this.unproven.push(`${root}/${key} ៖ ${why}`);
                if (this.locked()) throw new Refused('permission_denied ' + root + '/' + key + ' ' + why);
            };
            if (!now) continue;
            if ((root === ROOTS.daily || root === ROOTS.monthly) && !was && (!/^20\d\d-(0[1-9]|1[0-2])(-\d\d)?$/.test(key) || key > new Date(this.now() + 31 * 3600000).toISOString().slice(0, key.length))) refuse('ថ្ងៃ ឬខែ');
            if (root !== ROOTS.history && root !== ROOTS.trash) continue;
            if (was?.scanDate !== undefined && was.scanDate !== now.scanDate) refuse('ថ្ងៃស្កេនប្តូរ');
            const left = (Object.values(was?.barcodes || {}) as Json[]).slice(), same = (x: Json, y: Json) => (x ?? 0) === (y ?? 0);
            for (const barcode of Object.values(now.barcodes || {}) as Json[]) {
                if (typeof barcode?.code !== 'string') continue;
                const spot = left.findIndex((one) => one?.code === barcode.code), held = spot < 0 ? null : left.splice(spot, 1)[0];
                if (held) { if (held.src !== barcode.src || held.src !== 'sheet' && !(same(held.cod, barcode.cod) && same(held.dod, barcode.dod))) refuse('លុយ ឬប្រភពប្តូរ ' + barcode.code); continue; }
                const scan = dig(this.tree, ['zoew_scan_operations', String(dig(after, ['zoew_barcode_registry', canonicalBarcodeRegistryKey(barcode.code)])?.intent)]);
                if (!scan) continue;
                if (barcode.src === 'sheet' && scan.phase === 'prepared' && now.scanPending?.intent === scan.id) this.sheetScans.add(scan.id);
                if (scan.scanDate !== now.scanDate || (barcode.src === 'sheet' ? !this.sheetScans.has(scan.id) : !(same(scan.cod, barcode.cod) && same(scan.dod, barcode.dod)))) refuse('មិនស្មើកំណត់ត្រាស្កេន ' + barcode.code);
            }
        }
    }
    private commit(updates: [string[], Json][]) {
        const touched = new Set<string>();
        const s = ++this.seq;
        for (const [at, value] of updates) {
            if (at.length === 1) for (const key of new Set([...Object.keys(dig(this.tree, at) || {}), ...Object.keys(value && typeof value === 'object' ? value : {})])) touched.add(at[0] + '/' + key);
            else if (at.length) touched.add(at[0] + '/' + at[1]);
            this.tree = placed(this.tree, at, value);
        }
        const docs = [...touched].map((name) => { const v = dig(this.tree, name.split('/')); this.docs.set(name, { v, s }); return { r: name.slice(0, name.indexOf('/')), k: name.slice(name.indexOf('/') + 1), v: clone(v), s }; });
        for (const wake of this.watchers) wake();
        return docs;
    }
    /** ជំហានច្រើនជា transaction តែមួយ ៖ ជំហានណាធ្លាក់ ➜ គ្មានអ្វីប្តូរ។ */
    atomic<T>(work: () => T): T {
        const { tree, seq } = this, docs = new Map(this.docs);
        try { return work(); } catch (e) { this.tree = tree; this.seq = seq; this.docs = docs; throw e; }
    }
    write(uid: string, updates: [string[], Json][]) {
        const values = updates.map(([at, value]) => [at, this.resolve(at, value)] as [string[], Json]);
        const after = values.reduce((tree, [at, value]) => placed(tree, at, value), this.tree);
        for (const [at] of values) this.judge(uid, after, at);
        for (const [at] of values) this.prove(at, after);
        return this.commit(values);
    }
}

export const ENTRY = `import { connectAppCalls } from './src/app/lifecycle/app-calls'; connectAppCalls();
export * from './src/core/state'; export { getServerNow } from './src/core/clock'; export { dbListenerFailedPaths } from './src/core/text'; export { liveShopScope } from './src/core/shop-scope';
export { initFirebase } from './src/services/firebase-init'; export { followStoredFirebaseConfig } from './src/services/firebase-sdk'; export { performLogin } from './src/features/auth'; export { executePermanentDelete, executeRestoreItem, restoreInFlight } from './src/features/restore';
export { removeSingleBarcode, applyBarcodeCloseChange, openEditBarcodePriceModal, saveEditedBarcodePrice } from './src/features/barcode-ops'; export { deleteSingleItem, openEditModal, saveEditedPhone, toggleCloseStatus } from './src/features/entry-ops'; export { confirmScannedRemoval } from './src/features/scan-remove'; export { clearHistory } from './src/features/clear-history';
export { confirmPhone, triggerScanAction } from './src/features/scan-action'; export { refTo } from './src/app/refs'; export { viewState } from './src/core/view-state'; export { resumePickupIntents, readPickupJournal } from './src/domain/pickup';
export { claimAndCleanupItem, cleanupInFlight, cleanupJournalLive, readCleanupJournal, resumeInterruptedCleanups } from './src/domain/cleanup';
export { createSupabaseSdk, SbNetworkError, SbRpcError } from './src/services/supabase-sdk'; export { createLifecycleScope } from './src/platform/lifecycle-scope'; export { bootApplication } from './src/app/lifecycle/boot'; export { setupConnectionRecovery } from './src/services/connection'; export { openManualAdjustModal, submitManualAdjustment } from './src/features/stats-modals';`;

/** ឈ្មោះដែលអ្នកតេស្តសុំពី App ៖ ឈ្មោះដែលឯកសារប្រភពគ្មាន = `undefined` ស្ងាត់ៗ ➜ ការងារនោះមិនរត់សោះ តែតេស្តនៅបៃតង។ */
const WANTED = new WeakMap<vm.Script, string[]>();
const wantedNames = (entry: string) => [...entry.matchAll(/export \{([^}]*)\} from/g)].flatMap((found) => found[1].split(',')).map((name) => name.trim().split(/\s+as\s+/).pop()!).filter(Boolean);

/** ចង App ពីថតមួយ (`ZoeW/`) ➜ អ្នកប្រៀបធៀបអាចចងកូដចាស់ និងកូដថ្មីដាច់ពីគ្នា។ */
export function bundleApp(zoew = path.join(REPO, 'ZoeW'), entry = ENTRY, edit = (code: string) => code) {
    const esbuild = createRequire(path.join(REPO, 'ZoeW/package.json'))('esbuild');
    const built = esbuild.buildSync({ stdin: { contents: entry, resolveDir: zoew, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: 'APP',
        platform: 'browser', target: 'es2022', logLevel: 'silent',
        define: { __APP_VERSION__: '"lab"', __CACHE_VERSION__: '"lab"', __FCM_CONFIGURED__: 'false', 'import.meta.env.VITE_NATIVE_WEB_ORIGIN': '""' } });
    const make = 'createSupabaseSdk((cfg) => createSupabaseTransport(cfg)', code = edit(built.outputFiles[0].text);
    const toast = /function showToast\d*\(msg\b[^)]*\) \{/, minute = /function startPeriodicTasks\(\w+\) \{/;
    for (const seam of [make, toast, minute]) if (code.split(seam).length !== 2) throw new Error('Lab seam moved ' + seam);
    const script = new vm.Script(code.replace(make, 'createSupabaseSdk((cfg) => globalThis.__labTransport(cfg)')
        .replace(toast, (head) => head + 'globalThis.__labToast(msg);')
        .replace(minute, (head) => 'globalThis.__labMinute = (scope) => startPeriodicTasks(scope);' + head) + ';globalThis.APP=APP;');
    WANTED.set(script, wantedNames(entry));
    return script;
}

export type Job = { done: boolean; device: Device; error: Json; value: Json };
type Timer = { at: number; id: number; run: () => void; device: Device | null };
type Flight = { alive: () => boolean; drop: () => void };

export class ShopLab {
    now = 0;
    trace: string[] = [];
    faults: Fault[] = [];
    /** ទូរស័ព្ទដែលពេញទំហំ (តាមឈ្មោះ) ➜ ការរក្សាទុកដែលធំជាងមុនត្រូវ browser បដិសេធ (`QuotaExceededError`)។ */
    fullPhones = new Set<string>();
    /** នាឡិកាទូរស័ព្ទដែលខុស (ms ធៀបនឹងម៉ោងពិត តាមឈ្មោះទូរស័ព្ទ) ៖ `Date` របស់ទូរស័ព្ទនោះខុស តែ Server ត្រូវ។ */
    wallSkew = new Map<string, number>();
    shops = new Map<string, Shop>();
    devices: Device[] = [];
    disks = new Map<string, Map<string, string>>();
    /** Web Locks រួមនៃ tab ទាំងអស់លើទូរស័ព្ទតែមួយ។ */
    locks = new Map<string, Map<string, LockTurn[]>>();
    downMs = 4000;
    /** Wi-Fi នៅភ្ជាប់ តែគ្មានអ៊ីនធឺណិត ៖ App មិនទទួលសញ្ញាដាច់ ឬភ្ជាប់វិញទេ។ */
    silentLink = false;
    /** Server Supabase ដែលមិនទាន់មាន RPC ស្កេន និង RPC សម្អាត «យករួច» ➜ App ធ្វើតាមផ្លូវដូច Firebase។ */
    oldServer = false;
    /** Server Supabase មុន A1072 ៖ បដិសេធ `cas` ពីរកន្លែងក្នុងការសរសេរតែមួយ ➜ App ធ្វើពីរជំហានដូចមុន។ */
    refusesPairs = false;
    /** ផ្លូវ `/.netlify/functions/*` (ឧ. ZTO ក្លែង ➜ `zto-world.ts`) · `null` = មិនមែនរបស់វា ➜ «Failed to fetch»។ */
    web: null | ((device: Device, url: URL, init: Json) => Promise<Response> | null) = null;
    /** ជួរ Sign ក្នុង App (IndexedDB របស់ទូរស័ព្ទនីមួយៗ) · `null` = ទូរស័ព្ទគ្មាន IndexedDB ➜ App មិនឲ្យ Sign។ */
    vaults: Map<string, Vault> | null = null;
    /** ID token ដែល Function ពិតផ្ទៀងផ្ទាត់បាន (`null` = token សាមញ្ញរបស់ហាងសាកល្បង)។ */
    idToken: null | ((device: Device, uid: string) => string) = null;
    private held = 0;
    readonly random: () => number;
    private timers = new Map<number, Timer>();
    private nextId = 0;
    constructor(readonly backend: Backend, readonly script: vm.Script, readonly seed = 1) { this.random = rng(seed * 7919 + 17); }
    shop(name = 'a') {
        if (!this.shops.has(name)) this.shops.set(name, new Shop(name, () => LAB_NOW + this.now, () => this.backend === 'supabase' && !this.oldServer));
        return this.shops.get(name)!;
    }
    say(device: Device | null, text: string) { if (!device?.dead) this.trace.push(`${this.now} ${device ? device.name : '*'} ${text}`); }
    later(ms: number, run: () => void, device: Device | null = null) {
        const id = ++this.nextId;
        this.timers.set(id, { at: this.now + Math.max(0, Math.ceil(Number(ms) || 0)), id, run, device });
        return id;
    }
    cancel(id: number) { this.timers.delete(id); }
    cancelOf(device: Device) { for (const [id, timer] of this.timers) if (timer.device === device) this.timers.delete(id); }
    delay(_what = '') { return 4 + Math.floor(this.random() * 36); }
    async settle() { do await new Promise<void>((resolve) => setImmediate(resolve)); while (this.held); }
    /** ការងារ async ពិត (គូសម្ងាត់ · Function) ➜ នាឡិកាក្លែងឈប់រហូតវាចប់។ */
    hold<T>(work: Promise<T>) { this.held++; return work.finally(() => { this.held--; }); }
    async run(ms: number, done: () => boolean = () => false) {
        const end = this.now + Math.ceil(ms);
        let spins = 0;
        await this.settle();
        while (!done()) {
            let next: Timer | null = null;
            for (const timer of this.timers.values()) if (timer.at <= end && (!next || timer.at < next.at || timer.at === next.at && timer.id < next.id)) next = timer;
            if (!next) { this.now = end; break; }
            this.timers.delete(next.id);
            spins = next.at > this.now ? 0 : spins + 1;
            if (spins > 5000) throw new Error('Lab clock stopped moving\n' + this.trace.slice(-12).join('\n'));
            this.now = Math.max(this.now, next.at);
            next.run();
            await this.settle();
        }
    }
    /** រត់រហូតការងារទាំងនេះចប់ (ឬឧបករណ៍របស់វាបិទ) · ផុតពិដាន = កំហុសតេស្ត។ */
    async finish(...jobs: { done: boolean; device: Device }[]) {
        const over = () => jobs.every((job) => job.done || job.device.dead);
        await this.run(20 * 60000, over);
        if (!over()) throw new Error('Lab job never finished\n' + this.trace.slice(-12).join('\n'));
    }
    async open(name: string, account = 'u1', shop = 'a') {
        const device = new Device(this, name, account, shop);
        this.devices.push(device);
        await device.boot();
        return device;
    }
    async reopen(device: Device) { if (!device.dead) device.kill(); return this.open(device.name, device.account, device.shopName); }
    close() { for (const device of this.devices) device.kill(); this.timers.clear(); }
    /** សៀវភៅហាង ៖ barcode នៅណា · លុយ · «យករួច» · សំណល់នៃការស្តារ។ */
    books(name = 'a') {
        const shop = this.shop(name), rows = (root: string) => Object.values(shop.raw(root) || {}) as Json[];
        const codes = (root: string) => rows(root).flatMap((row) => Object.values(row.barcodes || {}).map((barcode: Json) => barcode.code)).sort();
        const money = (record: Json) => record ? [record.codDollar || 0, record.dodDollar || 0, record.totalCount || 0].map((value) => Math.round(value * 100) / 100) : null;
        const day = shop.raw(`${ROOTS.pickup}/${LAB_DAY}`);
        return { history: codes(ROOTS.history), trash: codes(ROOTS.trash), daily: money(shop.raw(`${ROOTS.daily}/${LAB_DAY}`)),
            monthly: money(shop.raw(`${ROOTS.monthly}/${LAB_DAY.slice(0, 7)}`)), pickup: Object.keys(day?.pickedUpBarcodes || {}).sort(), picked: day?.packagesPickedUp || 0,
            collected: Object.keys(shop.raw(`${ROOTS.collected}/${LAB_DAY}`)?.b || shop.raw(`${ROOTS.collected}/${LAB_DAY}`) || {}).sort(),
            half: [...rows(ROOTS.trash).filter((row) => row.restoreClaim), ...rows(ROOTS.history).filter((row) => row.restoreClaimId)].length };
    }
    /** សភាពចុងក្រោយទាំងមូល ៖ ជួរនីមួយៗក្នុងប្រវត្តិ និងធុងសំរាម (វាល · តម្លៃដែលបុគ្គលិកឃើញ) · បង្កាន់ដៃលើ Server · ការងារដែលទូរស័ព្ទនៅចាំ។ */
    whole(name = 'a') {
        const shop = this.shop(name), keys = (root: string) => Object.keys(shop.raw(root) || {});
        const rows = (root: string) => (Object.values(shop.raw(root) || {}) as Json[]).map((row) => ({ codes: Object.values(row.barcodes || {}).map((barcode: Json) => barcode.code).sort(),
            fields: Object.keys(row).sort(), phone: row.phone, locker: row.locker, timed: Object.values(row.barcodes || {}).some((barcode: Json) => barcode.time === row.time), count: row.count, cod: row.cod, dod: row.dod, isClosed: row.isClosed }))
            .sort((a, b) => a.codes.join().localeCompare(b.codes.join()));
        const kept = [...this.disks.values()].flatMap((disk) => ['zoew_restore_intents_v1', 'zoew_clear_receipts_v1'].flatMap((key) => Object.keys(JSON.parse(disk.get(key) || '{}'))));
        return { history: rows(ROOTS.history), trash: rows(ROOTS.trash), receipts: [...keys('zoew_restore_finalizations'), ...keys('zoew_clear_history_finalizations')], kept };
    }
}

const require = createRequire(path.join(REPO, 'ZoeW/package.json'));
const { Window } = require('happy-dom');

type LockTurn = { run: Json; ok: Json; no: Json; device: Device };

export class Device {
    dead = false;
    up = true;
    calls = 0;
    app: Json = null;
    private window: Json;
    private flights = new Set<Flight>();
    private waiting: (() => void)[] = [];
    private outage = 0;
    linkEvents = new Set<(up?: boolean) => void>();
    private life: number;
    /** ឈ្មោះចប់ដោយ `+` = tab ទី ២ លើទូរស័ព្ទដដែល (ឃ្លាំង សោ និងនាឡិការួមគ្នា)។ */
    readonly phone: string;
    constructor(readonly lab: ShopLab, readonly name: string, public account: string, public shopName: string) {
        this.life = lab.devices.filter((device) => device.name === name).length;
        this.phone = name.replace(/\+$/, '');
        if (!lab.disks.has(this.phone)) lab.disks.set(this.phone, new Map([['zoew_firebase_config', this.config(shopName)]]));
    }
    get shop() { return this.lab.shop(this.lab.backend === 'supabase' && this.account === 'u2' ? this.shopName + '-u2' : this.shopName); }
    get disk() { return this.lab.disks.get(this.phone)!; }
    config(shop: string) {
        return JSON.stringify(this.lab.backend === 'firebase' ? { apiKey: 'lab', databaseURL: `https://shop-${shop}.firebaseio.com`, projectId: 'shop-' + shop }
            : { supabaseUrl: `https://shop${shop}abcdefghijklmnop.supabase.co`, supabaseKey: 'sb_publishable_lab' });
    }
    later(ms: number, run: () => void) { return this.lab.later(ms, () => { if (!this.dead) run(); }, this); }
    kill() {
        if (this.dead) return;
        this.lab.say(this, 'closed');
        this.dead = true;
        this.lab.cancelOf(this);
        for (const shop of this.lab.shops.values()) for (const wake of [...shop.watchers]) if ((wake as Json).device === this) shop.watchers.delete(wake);
        this.window.happyDOM.close().catch(() => {});
        for (const key of [...this.held.keys()]) this.leave(key, (turn) => turn.device === this);
        const vault = this.lab.vaults?.get(this.phone);
        if (vault) nextTurn(vault);
    }
    private get held() { if (!this.lab.locks.has(this.phone)) this.lab.locks.set(this.phone, new Map()); return this.lab.locks.get(this.phone)!; }
    private grant(key: string) {
        const next = this.held.get(key)?.[0];
        if (!next) { this.held.delete(key); return; }
        Promise.resolve().then(() => next.run({ name: key })).then(next.ok, next.no).then(() => next.device.leave(key, (turn) => turn === next));
    }
    private leave(key: string, gone: (turn: LockTurn) => boolean) {
        const line = this.held.get(key), first = line?.[0];
        if (!line) return;
        for (const turn of line.filter(gone)) line.splice(line.indexOf(turn), 1);
        if (line[0] !== first) this.grant(key);
    }
    /** Web Locks API ៖ សោរួមរវាង tab · tab ដែលបិទ លែងកាន់សោ · `signal` បោះបង់ការរង់ចាំ។ */
    private lockApi = { request: (key: string, options: Json, run: Json) => new Promise((ok, no) => {
        if (typeof options === 'function') { run = options; options = {}; }
        const line = this.held.get(key);
        if (line && options.ifAvailable) { Promise.resolve().then(() => run(null)).then(ok, no); return; }
        const one: LockTurn = { run, ok, no, device: this };
        if (!line) { this.held.set(key, [one]); this.grant(key); return; }
        line.push(one);
        options.signal?.addEventListener('abort', () => { if ((this.held.get(key) || []).indexOf(one) > 0) { this.leave(key, (turn) => turn === one); no(new DOMException('aborted', 'AbortError')); } });
    }) };
    /** tab ផ្សេងលើទូរស័ព្ទដដែលឮ `storage` ពេលឃ្លាំងប្រែ។ */
    private wrote(key: string | null, oldValue: string | null, newValue: string | null) {
        for (const tab of this.lab.devices) if (tab !== this && !tab.dead && tab.phone === this.phone && tab.window) tab.later(1, () => tab.window.dispatchEvent(Object.assign(new tab.window.Event('storage'), { key, oldValue, newValue, storageArea: tab.window.localStorage })));
    }
    drop() {
        if (!this.up || this.dead) return;
        this.lab.say(this, 'link down');
        this.up = false;
        for (const flight of [...this.flights]) { this.flights.delete(flight); flight.drop(); }
        if (!this.lab.silentLink) for (const tell of this.linkEvents) tell();
        const outage = ++this.outage;
        this.later(this.lab.downMs, () => { if (outage === this.outage) this.raise(); });
    }
    /** ខ្សែត្រឡប់មកវិញឥឡូវនេះ (`drop()` លើកវាដោយខ្លួនឯងក្រោយ `downMs`)។ */
    raise() {
        if (this.up || this.dead) return;
        this.up = true;
        this.lab.say(this, 'link up');
        if (!this.lab.silentLink) for (const tell of this.linkEvents) tell();
        for (const go of this.waiting.splice(0)) go();
    }
    /** App បិទការភ្ជាប់ចាស់ ➜ សំណើដែលកំពុងផ្ញើបាត់ចម្លើយ (server អាចទទួលរួច)។ */
    cutOff() { for (const flight of [...this.flights]) if (!flight.alive()) { this.flights.delete(flight); flight.drop(); } }
    /** រក្សាទុក Config របស់ហាង `name` ➜ tab ផ្សេងលើទូរស័ព្ទដដែលឮ `storage` ហើយ App តាមទៅហាងនោះដែរ (`setupConnectionRecovery()` ក្នុង App ពិត)។ */
    chooseShop(name: string) {
        this.shopName = name;
        const newValue = this.config(name);
        this.disk.set('zoew_firebase_config', newValue);
        for (const tab of this.lab.devices) if (tab !== this && !tab.dead && tab.phone === this.phone && tab.app) tab.later(1, () => { tab.shopName = name; tab.app.followStoredFirebaseConfig({ key: 'zoew_firebase_config', newValue }); });
    }
    async switchTo(how: 'project' | 'account', name = 'b') {
        this.lab.say(this, 'switch ' + how + ' ' + name);
        if (how === 'project') {
            this.chooseShop(name);
            return this.app.initFirebase();
        }
        const { fb, auth } = this.app.firebaseState;
        await fb.signOut(auth);
        this.account = name;
        return this.app.performLogin(name + '@zoew.test', 'lab', true, false);
    }
    /** ការហៅ server មួយ ៖ `lost` = អ្វីដែលអ្នកហៅឃើញពេលខ្សែដាច់មុនចម្លើយមកដល់។ */
    exchange(kind: string, at: string, sent: Json, apply: () => Json, lost: 'resend' | ((sentAlready: boolean) => Error), alive: () => boolean, counted = true) {
        return new Promise<Json>((resolve, reject) => {
            const lab = this.lab, n = counted ? ++this.calls : 0;
            lab.say(this, `${n ? '#' + n : '-'} ${kind} ${at}${sent === undefined ? '' : ' ' + JSON.stringify(sent)}`);
            const fault = n ? lab.faults.find((one) => !one.hit && one.device === this.name && one.call === n) : null;
            if (fault) fault.hit = true;
            let vanish = fault?.how === 'cut-before' || fault?.how === 'close-before';
            const go = () => {
                if (this.dead || !alive()) return;
                if (!this.up) { if (lost === 'resend') this.waiting.push(go); else this.later(3, () => reject(lost(false))); return; }
                const flight: Flight = { alive, drop: () => { if (lost === 'resend') this.waiting.push(go); else this.later(1, () => reject(lost(true))); } };
                const swallow = vanish, cutAfter = fault?.how === 'cut-after' && !(fault as Json).cut;
                vanish = false;
                this.flights.add(flight);
                lab.later(lab.delay(kind + ' ' + at), () => {
                    if (swallow) return;
                    let value: Json, error: Json = null;
                    try { value = apply(); } catch (e) { error = e; }
                    if (cutAfter) { (fault as Json).cut = true; this.drop(); return; }
                    this.later(lab.delay(kind + ' ' + at), () => {
                        if (!this.flights.delete(flight) || !alive()) return;
                        if (error) reject(error); else resolve(clone(value));
                    });
                });
                if (swallow) this.later(0, () => this.drop());
            };
            go();
            if (fault?.how === 'close-before' || fault?.how === 'close-after') lab.later(0, () => this.kill());
            if (fault?.how === 'meanwhile') lab.later(0, () => fault.meanwhile!());
            if (fault?.how === 'project' || fault?.how === 'account') lab.later(0, () => { void this.switchTo(fault.how as 'project' | 'account', fault.how === 'project' ? 'b' : 'u2'); });
        });
    }
    watch(shop: Shop, wake: () => void) { (wake as Json).device = this; shop.watchers.add(wake); return () => shop.watchers.delete(wake); }

    async boot() {
        const lab = this.lab, closed = () => { if (this.dead) throw new Error('closed'); }, w = this.window = new Window({ url: 'https://zoew.test/', settings: { disableJavaScriptFileLoading: true, disableCSSFileLoading: true } });
        const room = (key: string, value: string, rows: Map<string, string>) => { if (lab.fullPhones.has(this.phone) && value.length > (rows.get(key) || '').length) throw new DOMException('quota', 'QuotaExceededError'); };
        const store = (rows: Map<string, string>, tell: (key: string, was: string | null, now: string | null) => void = () => {}) => ({ getItem: (key: string) => rows.get(String(key)) ?? null,
            setItem: (key: string, value: Json) => { closed(); room(String(key), String(value), rows); const was = rows.get(String(key)) ?? null; rows.set(String(key), String(value)); if (was !== String(value)) tell(String(key), was, String(value)); },
            removeItem(key: string) { closed(); const was = rows.get(String(key)) ?? null; rows.delete(String(key)); if (was !== null) tell(String(key), was, null); }, clear() { rows.clear(); }, key: (i: number) => [...rows.keys()][i] ?? null, get length() { return rows.size; } });
        const local = store(this.disk, (key, was, now) => this.wrote(key, was, now)), session = store(new Map());
        const random = rng((lab.seed + 1) * 1009 + this.life * 97 + [...this.name].reduce((sum, letter) => sum * 31 + letter.charCodeAt(0), 7));
        Object.defineProperty(w.navigator, 'locks', { value: this.lockApi });
        Object.defineProperty(w.navigator, 'onLine', { get: () => true });
        for (const [key, value] of Object.entries({ localStorage: local, sessionStorage: session })) Object.defineProperty(w, key, { value });
        const skew = () => lab.wallSkew.get(this.phone) || 0;
        const LabDate = class extends Date { constructor(...args: Json[]) { super(...(args.length ? args : [LAB_NOW + lab.now + skew()]) as []); } static override now() { return LAB_NOW + lab.now + skew(); } };
        const setLater = (run: Json, ms?: number, ...args: Json[]) => this.later(ms || 0, () => run(...args));
        const every = (run: Json, ms: number) => { const job = { id: 0 }; const again = () => { job.id = this.later(ms, () => { run(); again(); }); }; again(); return job; };
        const stop = (id: Json) => lab.cancel(id && typeof id === 'object' ? id.id : id);
        const bytes = (view: Json) => { for (let i = 0; i < view.length; i++) view[i] = Math.floor(random() * 2 ** 32); return view; };
        const uuid = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(random() * 16).toString(16));
        const digest = (_name: string, data: Json) => Promise.resolve(new Uint8Array(createHash('sha256').update(Buffer.from(data.buffer ?? data)).digest()).buffer);
        let seen = 0;
        const timed = () => Object.freeze({ source: 'nonce', generation: 1, observation: ++seen, uncertaintyMs: 0, epochMs: LAB_NOW + lab.now, wallMs: LAB_NOW + lab.now + skew(), monotonicMs: lab.now });
        let sample = timed();
        const license = { getServerTimeSample: () => sample, getServerTimeGeneration: () => 1, syncServerTime: async () => { if (!lab.wallSkew.has(this.phone)) return true; await new Promise<void>((done) => this.later(120, done)); if (this.up) sample = timed(); return this.up; }, getStatus: async () => ({ state: 'active' }), checkOnline: async () => ({ ok: true }), getTrustedServerNow: () => LAB_NOW + lab.now };
        const errors = { capture: (error: Json, extra: Json) => lab.say(this, 'capture ' + (extra?.zone || '') + ' ' + (extra?.context || '') + ' ' + String(error?.message || error).slice(0, 160)), setTag() {} };
        // REST តាមទំព័រ (`orderBy="$key"`) ដូច server ពិត
        const page = (body: Json, query: URLSearchParams) => {
            const from = query.get('startAt'), most = Number(query.get('limitToFirst')) || Infinity;
            if (query.get('orderBy') !== '"$key"' || !body || typeof body !== 'object') return body;
            const kept = Object.entries(body).sort(([a], [b]) => a < b ? -1 : 1).filter(([key]) => !from || key >= JSON.parse(from)).slice(0, most);
            return kept.length ? Object.fromEntries(kept) : null;
        };
        const fetchRest = (input: Json, init?: Json) => {
            const url = new URL(String(input), 'https://zoew.test/'), answer = lab.web?.(this, url, init);
            if (answer) return answer;
            const host = /^shop-(\w+)\.firebaseio\.com$/.exec(url.hostname);
            if (!host || lab.backend !== 'firebase') return Promise.reject(new TypeError('Failed to fetch'));
            const at = decodeURIComponent(url.pathname).replace(/^\//, '').replace(/\.json$/, '');
            return this.exchange('rest', at, undefined, () => ({ body: page(lab.shop(host[1]).get(at), url.searchParams) }), () => new TypeError('Failed to fetch'), () => true).then((out) => new Response(JSON.stringify(out.body), { status: 200 }));
        };
        const quiet = () => {}, mine: Json = {}, own = (bytes: Uint8Array) => mine.own(bytes) as Uint8Array;
        const shared = { setTimeout: setLater, clearTimeout: stop, setInterval: every, clearInterval: stop, fetch: fetchRest, queueMicrotask, requestAnimationFrame: () => 0, cancelAnimationFrame: quiet, confirm: () => true, alert: quiet };
        Object.assign(w, shared, { ZoeErrors: errors, ZoeLicense: license });
        const context: Json = vm.createContext({ window: w, document: w.document, navigator: w.navigator, location: w.location, localStorage: local, sessionStorage: session, Date: LabDate,
            performance: { now: () => lab.now, mark: quiet, measure: quiet }, crypto: { getRandomValues: bytes, randomUUID: uuid, subtle: lab.web ? { digest, encrypt: (...args: Json[]) => lab.hold((webcrypto.subtle as Json).encrypt(...args)).then((out: Json) => own(new Uint8Array(out)).buffer), decrypt: (...args: Json[]) => lab.hold((webcrypto.subtle as Json).decrypt(...args)) } : { digest } }, console: { log: quiet, warn: quiet, info: quiet, debug: quiet, error: quiet },
            URL, URLSearchParams, Response, Request, Headers, TextEncoder, TextDecoder, AbortController, AbortSignal, DOMException, Blob, atob, btoa, structuredClone, Event: w.Event, CustomEvent: w.CustomEvent,
            HTMLElement: w.HTMLElement, Element: w.Element, Node: w.Node, MutationObserver: w.MutationObserver, ...shared, ZoeErrors: errors, ZoeLicense: license, innerWidth: 390, innerHeight: 800,
            addEventListener: w.addEventListener.bind(w), removeEventListener: w.removeEventListener.bind(w), matchMedia: w.matchMedia.bind(w),
            __labToast: (msg: Json) => lab.say(this, 'toast ' + String(msg)), __labTransport: (cfg: Json) => supabaseTransport(this, cfg) });
        vm.runInContext('Math.random=__random', Object.assign(context, { __random: random }));
        Object.assign(mine, { own: vm.runInContext('(bytes) => Uint8Array.from(bytes)', context) });
        if (lab.vaults) {
            if (!lab.vaults.has(this.phone)) lab.vaults.set(this.phone, { rows: new Map(), line: [] });
            context.indexedDB = indexedDbOf(this, lab.vaults.get(this.phone)!, own, () => lab.fullPhones.has(this.phone));
        }
        lab.script.runInContext(context);
        this.app = context.APP;
        const absent = (WANTED.get(lab.script) || []).filter((name) => this.app[name] === undefined);
        if (absent.length) throw new Error('Lab entry names what the app does not export: ' + absent.join(' · '));
        if (lab.backend === 'firebase') w.firebaseSDK = firebaseSdk(this);
        const started = { done: false };
        this.app.initFirebase().then(() => { started.done = true; });
        context.__labMinute(this.app.createLifecycleScope());
        await lab.run(3000);
        if (!started.done || !this.ready()) throw new Error('Lab device did not open ' + this.standing() + '\n' + lab.trace.slice(-12).join('\n'));
    }
    /** ត្រឡប់ទៅហាង ឬគណនីវិញ ហើយរង់ចាំវាបើក។ */
    async moveTo(how: 'project' | 'account', name: string) { await this.lab.finish(this.start('switch', () => this.switchTo(how, name))); }
    /** App បើកពេញ ៖ ចូលគណនីរួច ហើយបញ្ជីលើអេក្រង់មកពី server។ */
    ready() { const { firebaseState } = this.app; return !!(firebaseState.isDatabaseInitialized && firebaseState.isDatabaseConnected && firebaseState.auth?.currentUser && firebaseState.sessionExpiryCheck === 'live'); }
    standing() { const at = this.app.firebaseState; return JSON.stringify({ initialized: at.isDatabaseInitialized, connected: at.isDatabaseConnected, uid: at.auth?.currentUser?.uid, session: at.sessionExpiryCheck, clock: at.serverClockTrusted }); }
    /** ទូរស័ព្ទប្រាប់ App ថាបណ្តាញត្រឡប់មកវិញ (ព្រឹត្តិការណ៍ `online`)។ */
    networkReturned() { const stop = this.app.setupConnectionRecovery(); this.window.dispatchEvent(new this.window.Event('online')); stop(); }
    /** ចាប់ផ្តើមការងារមួយ ដោយមិនរង់ចាំ ➜ `lab.finish(job)`។ */
    start(label: string, work: (app: Json) => Json) {
        const job: Job = { done: false, device: this, error: null, value: undefined };
        this.calls = 0;
        this.lab.say(this, '>> ' + label);
        Promise.resolve().then(() => work(this.app)).then((value) => { job.value = value; }, (error) => { job.error = error; this.lab.say(this, 'threw ' + (error?.message || error)); })
            .then(() => { job.done = true; this.lab.say(this, '<< ' + label); });
        return job;
    }
    restore(id: string) { return this.start('restore ' + id, (app) => { app.uiState.pendingRestoreId = id; return app.executeRestoreItem(); }); }
    /** ✖️ លុបចោលពិត (ក្រោយបញ្ជាក់)។ */
    purge(id: string) { return this.start('purge ' + id, (app) => { app.uiState.pendingPermanentDeleteId = id; return app.executePermanentDelete(); }); }
}

/** SDK Firebase ក្លែង ៖ អ្វីដែល App ហៅ ដូច SDK ពិត (transaction សាកក្នុង cache មុន · listener កម្រិតថ្ងៃ)។ */
function firebaseSdk(device: Device): Json {
    const lab = device.lab, apps: Json[] = [];
    const denied = (e: Json) => e instanceof Refused ? Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' }) : e;
    const shopOf = (app: Json) => lab.shop(/shop-(\w+)\./.exec(app.options.databaseURL)![1]);
    const userOf = (app: Json, uid: string) => ({ uid, email: uid + '@zoew.test', emailVerified: true, app, getIdToken: async () => lab.idToken?.(device, uid) ?? 'token-' + uid,
        getIdTokenResult: async () => ({ token: lab.idToken?.(device, uid) ?? 'token-' + uid, authTime: new Date(LAB_NOW + lab.now).toISOString(), claims: { aud: app.options.projectId, auth_time: Math.floor((LAB_NOW + lab.now) / 1000) } }) });
    const snap = (ref: Json, value: Json) => ({ ref, key: ref.key, exists: () => value !== null, val: () => clone(value), forEach: () => false });
    const pick = (ref: Json, value: Json) => {
        if (!ref.limits) return value;
        const kept = Object.fromEntries(Object.entries(value || {}).filter(([key, row]) => ref.limits.every((limit: Json) => limit.by ? (row as Json)?.[limit.by] === limit.value : limit.from ? key >= limit.value : key < limit.value)));
        return Object.keys(kept).length ? kept : null;
    };
    const listeners = new Set<Json>();
    const cached = (ref: Json) => {
        for (const one of listeners) {
            if (!one.live || !one.loaded || one.ref.app !== ref.app || one.ref.path && !(ref.path + '/').startsWith(one.ref.path + '/')) continue;
            const below = segments(ref.path).slice(segments(one.ref.path).length), held = normal(one.value);
            if (one.ref.limits && (!below.length || dig(held, below.slice(0, 1)) === null)) continue;
            return served(dig(held, below));
        }
        return null;
    };
    const heard = (ref: Json) => [...listeners].some((one) => one.live && one.loaded && !one.ref.limits && one.ref.app === ref.app && (ref.path + '/').startsWith(one.ref.path + '/'));
    // SDK ពិតបដិសេធ transaction ដោយ `new Error('permission_denied')` គ្មាន `code` ខុសពី set និង update
    const refusal = (kind: string, e: Json) => kind === 'tx' && e instanceof Refused ? new Error('permission_denied') : denied(e);
    const send = (ref: Json, kind: string, sent: Json, apply: () => Json, lost: Json) => device.exchange(kind, ref.path, sent, () => { try { return apply(); } catch (e) { throw refusal(kind, e); } }, lost, () => !ref.app.closed)
        .then((answer: Json) => { if (kind !== 'get') for (const one of [...listeners]) if (one.loaded && one.ref.app === ref.app) one.deliver(); return answer; });
    const uidOf = (ref: Json) => ref.app.auth?.currentUser?.uid || '';
    const makeRef = (app: Json, at: string, limits?: Json): Json => ({ app, path: segments(at).join('/'), key: segments(at).pop() || null, limits, toString: () => app.options.databaseURL + '/' + segments(at).join('/'),
        get parent() { return segments(at).length ? makeRef(app, segments(at).slice(0, -1).join('/')) : null; } });
    const limit = (row: Json) => row;
    const sdk: Json = {
        browserLocalPersistence: { type: 'LOCAL' }, browserSessionPersistence: { type: 'SESSION' },
        getApps: () => apps.slice(),
        initializeApp(options: Json) { const app = { name: '[DEFAULT]', options, closed: false }; apps.push(app); return app; },
        async deleteApp(app: Json) { app.closed = true; apps.splice(apps.indexOf(app), 1); for (const one of [...listeners]) if (one.ref.app === app) one.stop(); device.cutOff(); },
        getAuth(app: Json) { return app.auth ||= { app, currentUser: null, callbacks: new Set() }; },
        getDatabase(app: Json) { return app.db ||= { app }; },
        goOnline() { if (lab.wallSkew.size) for (const tell of [...device.linkEvents]) tell(); }, goOffline() { if (lab.wallSkew.size) for (const tell of [...device.linkEvents]) tell(false); },
        onAuthStateChanged(auth: Json, callback: Json) {
            auth.callbacks.add(callback);
            device.later(2, () => { if (!auth.ready) { auth.ready = true; auth.currentUser = device.account ? userOf(auth.app, device.account) : null; } if (auth.callbacks.has(callback)) callback(auth.currentUser); });
            return () => auth.callbacks.delete(callback);
        },
        async setPersistence() {}, getIdTokenResult: (user: Json) => user.getIdTokenResult(),
        async signInWithEmailAndPassword(auth: Json, email: string) {
            await new Promise<void>((resolve) => device.later(lab.delay(), resolve));
            auth.currentUser = userOf(auth.app, email.split('@')[0]);
            for (const callback of auth.callbacks) callback(auth.currentUser);
            return { user: auth.currentUser };
        },
        async signOut(auth: Json) { auth.currentUser = null; for (const callback of auth.callbacks) callback(null); },
        ref: (db: Json, at = '') => makeRef(db.app, at),
        query: (ref: Json, ...rows: Json[]) => { const by = rows.find((row) => row.child)?.child; return makeRef(ref.app, ref.path, rows.filter((row) => !row.child && !row.order).map((row) => ({ ...row, by }))); },
        orderByKey: () => ({ order: true }), orderByChild: (child: string) => ({ child }),
        startAt: (value: Json) => limit({ from: true, value }), endBefore: (value: Json) => limit({ value }), equalTo: (value: Json) => limit({ value }),
        increment: (by: number) => ({ '.sv': { increment: by } }), serverTimestamp: () => ({ '.sv': 'timestamp' }),
        // SDK ពិត (វាស់លើ emulator) ៖ `get` លើកន្លែងដែល listener កំពុងស្តាប់ ➜ ឆ្លើយពីអ្វីដែលមានស្រាប់ គ្មានសំណើទៅ server ·
        // ការសរសេររបស់ខ្លួនឯងចូលដល់ listener មុនចម្លើយ (`one.deliver()` ក្នុង `send`)
        get: async (ref: Json) => heard(ref) ? snap(ref, pick(ref, cached(ref))) : snap(ref, await send(ref, 'get', undefined, () => pick(ref, shopOf(ref.app).get(ref.path)), 'resend')),
        set: (ref: Json, value: Json) => { const uid = uidOf(ref), kept = clone(value ?? null); return send(ref, 'set', kept, () => { shopOf(ref.app).write(uid, [[segments(ref.path), kept]]); }, 'resend'); },
        update: (ref: Json, values: Json) => { const uid = uidOf(ref), kept = clone(values); return send(ref, 'update', kept, () => { shopOf(ref.app).write(uid, Object.keys(kept).map((key) => [segments(ref.path).concat(segments(key)), kept[key]])); }, 'resend'); },
        async runTransaction(ref: Json, updater: Json) {
            const uid = uidOf(ref);
            let guess = cached(ref);
            for (let turn = 0; turn < 25; turn++) {
                const next = updater(clone(guess));
                if (next === undefined) return { committed: false, snapshot: snap(ref, guess) };
                const kept = clone(next ?? null), base = JSON.stringify(normal(guess));
                const answer = await send(ref, 'tx', kept, () => {
                    const shop = shopOf(ref.app), current = shop.raw(ref.path);
                    if (canonical(current) !== canonical(JSON.parse(base))) return { stale: true, value: shop.get(ref.path) };
                    shop.write(uid, [[segments(ref.path), kept]]);
                    return { value: shop.get(ref.path) };
                }, () => new Error('disconnect'));
                if (!answer.stale) return { committed: true, snapshot: snap(ref, answer.value) };
                guess = answer.value;
            }
            throw new Error('maxretry');
        },
        onValue(ref: Json, callback: Json, failed?: Json) {
            const one: Json = { ref, live: true, loaded: false, value: null, stop: () => {}, deliver: () => {} };
            if (ref.path.startsWith('.info/')) {
                const tell = (up = true) => device.later(1, () => { if (one.live) callback(snap(ref, ref.path === '.info/connected' ? device.up && up : -(lab.wallSkew.get(device.phone) || 0))); });
                device.linkEvents.add(tell); tell();
                one.stop = () => { one.live = false; device.linkEvents.delete(tell); listeners.delete(one); };
                return one.stop;
            }
            // `placed()` មិនកែ object ចាស់ទេ ➜ object ដដែល = ទិន្នន័យដដែល
            const shop = shopOf(ref.app), deliver = () => { if (!one.live || !device.up) return; const raw = shop.raw(ref.path); if (one.loaded && one.raw === raw) return; one.raw = raw; const value = pick(ref, shop.get(ref.path)), text = JSON.stringify(value); if (one.loaded && one.text === text) return; one.loaded = true; one.text = text; one.value = value; callback(snap(ref, value)); };
            const wake = () => device.later(lab.delay('watch ' + ref.path), deliver), off = device.watch(shop, wake);
            one.deliver = deliver;
            device.linkEvents.add(wake); listeners.add(one); wake();
            one.stop = () => { one.live = false; off(); device.linkEvents.delete(wake); listeners.delete(one); };
            void failed;
            return one.stop;
        },
        off(ref: Json) { for (const one of [...listeners]) if (one.ref === ref) one.stop(); }
    };
    return sdk;
}

const shopDay = (at: number) => new Date(at + 7 * 3600000).toISOString().slice(0, 10);

/** `private.zoe_scan_inspect_v1` ៖ អ្វីដែលមានរួចលើ server សម្រាប់ស្កេនមួយ។ */
function inspectScan(shop: Shop, op: Json, pickupEpoch: Json, now: number): Json {
    const holders = [ROOTS.history, ROOTS.trash].flatMap((root) => Object.entries(shop.raw(root) || {} as Json).filter(([, row]: Json) => Object.values(row.barcodes || {}).some((one: Json) => one.code === op.code)).map(([id, row]: Json) => ({ root, id, row })));
    const [holder] = holders, own = holders.length === 1 && holder!.root === ROOTS.history && holder!.id === op.targetId ? (Object.values(holder!.row.barcodes) as Json[]).filter((one) => one.code === op.code) : [];
    const holderVerified = own.length === 1 && own[0].createdAt === op.birth && own[0].scanIntent === op.id && (op.closedAt ? own[0].isClosed === true && own[0].closedAt === op.closedAt : own[0].isClosed === false && !own[0].closedAt);
    if (!op.closedAt) return { holderVerified, collectedSaved: true, pickupSaved: true, pickupResetCancelled: false };
    const day = shopDay(op.closedAt), leaf = shop.raw(`${ROOTS.collected}/${day}/${op.registryKey}`), pickup = shop.raw(`${ROOTS.pickup}/${op.scanDate}`), epoch = typeof pickup?.pickupResetEpoch === 'number' ? pickup.pickupResetEpoch : 0;
    const pickupResetCancelled = pickupEpoch !== null && pickupEpoch !== undefined && epoch !== pickupEpoch;
    return { holderVerified, collectedSaved: day < shopDay(now - 6 * 86400000) || canonical(leaf) === canonical({ c: op.cod, d: op.dod }), pickupSaved: pickupResetCancelled || !!pickup?.pickedUpBarcodes?.[op.registryKey], pickupResetCancelled };
}

/** ស្កេនចូលមួយលើ server Supabase ➜ `private.zoe_scan_commit_signed_v1` និង `private.zoe_scan_commit_item_v1`។ */
function commitScan(shop: Shop, actorUid: string, sent: Json, now: number): Json {
    const { signedAt, signedExact, ...item } = sent, res = commitScanItem(shop, actorUid, item, now);
    if (signedAt === undefined || signedAt === null) return res;
    if (!item.closed) return { opId: item.opId, status: 'bad_request', reason: 'signedAt' };
    if (res.status !== 'applied' || res.holderVerified !== true) return { ...res, signSaved: false };
    const at = `${ROOTS.history}/${res.targetId}`, row = shop.raw(at), [slot, one] = Object.entries(row.barcodes as Json).find(([, one]: Json) => one.scanIntent === item.opId) as [string, Json];
    if (signedAt > now || one.ztoSignedAt > 0 || signedAt < Math.max(one.createdAt, +one.restoredAt || 0, +row.restoredAt || 0)) return { ...res, signSaved: false };
    try { shop.write(actorUid, [[segments(at), { ...row, barcodes: { ...row.barcodes, [slot]: { ...one, ztoSignedAt: signedAt, ...(signedExact ? { ztoSignedExact: true } : {}) } } }]]); }
    catch (e) { if (!(e instanceof Refused)) throw e; return { ...res, signSaved: false }; }
    return { ...res, signSaved: true };
}

function commitScanItem(shop: Shop, actorUid: string, item: Json, now: number): Json {
    const { opId, code, registryKey, birth, cod, dod, scanDate, phone, locker, payloadHash } = item, closed = item.closed === true, closedAt = Number(item.closedAt) || 0, month = scanDate.slice(0, 7), monthToken = 'op_m' + opId.slice(5);
    const at = (...segs: string[]) => dig(shop.tree, segs), said = (status: string, more: Json = {}) => ({ opId, status, ...more });
    if (closed !== closedAt > 0) return said('bad_request', { reason: 'closedAt' });
    const base = { v: 2, id: opId, actorUid, scope: item.scope, code, registryKey, birth, scanDate, month, cod, dod, count: 1, monthToken, phase: 'admitted' };
    const owner = { v: 2, intent: opId, actorUid, birth }, known = at('zoew_scan_operations', opId), claimed = at('zoew_barcode_registry', registryKey);
    if (known) {
        if (Object.entries(base).some(([key, value]) => key !== 'phase' && canonical(known[key]) !== canonical(value))) return said('conflict', { reason: 'base' });
        if (known.phase === 'committed') return known.payloadHash === payloadHash ? said('replayed', { replayed: true, code, registryKey, targetId: known.targetId, itemId: known.targetId, scanDate, ...inspectScan(shop, known, item.pickupEpoch, now) }) : said('conflict', { reason: 'payload' });
        if (known.phase === 'cancelled') return said('cancelled');
        if (known.phase !== 'admitted' || at('zoew_scan_pending', opId) !== actorUid || claimed && canonical(claimed) !== canonical(owner)) return said('in_progress');
    } else if (claimed) return said('taken', { reason: 'registry' });
    for (const root of [ROOTS.history, ROOTS.trash]) for (const row of Object.values(at(root) || {}) as Json[]) if (Object.values(row.barcodes || {}).some((barcode: Json) => barcode.code === code)) return said('taken', { reason: 'holder' });
    const months = [...new Set([...Object.keys(at(ROOTS.monthly) || {}), month])].sort().reverse();
    if (!months.slice(0, 3).includes(month)) return said('held', { reason: 'month_not_kept' });
    const rows = Object.entries(at(ROOTS.history) || {}) as [string, Json][];
    const found = phone === 'គ្មានលេខ' ? undefined : rows.filter(([, row]) => row.phone === phone && row.scanDate === scanDate && (row.isClosed === true) === closed).sort(([x], [y]) => x < y ? -1 : 1)[0];
    const targetId = found ? found[0] : item.newTargetId, row = found?.[1], list = Object.values(row?.barcodes || {}) as Json[];
    const settled = row?.pricePending?.phase === 'settled' && ['committed', 'compensated'].includes(row.pricePending.outcome);
    if (row && (row.pricePending != null && !settled || ['scanPending', 'clearClaim', 'restoreClaim', 'restoreClaimId', 'restoreClaimToken', 'restoreAddedCodes', 'trashClaim', 'trashClaimAt'].some((mark) => row[mark] != null)
        || list.some((barcode) => barcode.trashClaim != null || barcode.trashClaimAt != null))) return said('busy', { reason: 'row_active' });
    const time = new Date(birth + 7 * 3600000).toISOString().slice(11, 19) + ` (${scanDate})`;
    const barcode = { code, scanIntent: opId, time, cod, dod, locker, isClosed: closed, isDeducted: false, isFromDeletion: false, createdAt: birth, ...(closed ? { closedAt } : {}), ...(item.src ? { src: item.src } : {}) };
    const barcodes = [...list, barcode], sum = (key: string) => Math.round(barcodes.reduce((all, one) => all + (Number(one[key]) || 0), 0) * 100) / 100, allClosed = barcodes.every((one) => one.isClosed === true);
    const staged = { ...(row || { createdAt: birth, phone }), id: targetId, barcodes, count: barcodes.length, barcode: code, time, scanDate, isCalled: false, isClosed: allClosed, cod: sum('cod'), dod: sum('dod'), price: Math.round((sum('cod') + sum('dod')) * 100) / 100,
        scanPending: { intent: opId, actorUid, code, birth, slot: String(barcodes.length - 1), payloadHash }, closedAt: allClosed ? Math.max(...barcodes.map((one) => Number(one.closedAt) || 0)) : null };
    const bucket = at(ROOTS.monthly, month) || { codDollar: 0, dodDollar: 0, totalCount: 0 }, ring = (Object.entries(bucket.ops || {}) as [string, number][]).sort((x, y) => y[1] - x[1]);
    const prepared = { ...base, phase: 'prepared', targetId, payloadHash, phone, locker, closedAt }, plus = (by: number) => ({ '.sv': { increment: by } });
    const steps: [string[], Json][][] = [
        known ? [] : [[['zoew_scan_operations', opId], base], [['zoew_scan_pending', opId], actorUid]],
        claimed ? [] : [[['zoew_barcode_registry', registryKey], owner]],
        [[['zoew_scan_operations', opId], prepared]],
        [[[ROOTS.monthly, month], { ...bucket, op: monthToken, ops: Object.fromEntries([[monthToken, (ring[0]?.[1] || 1) + 1], ...ring].slice(0, 12)) }], ...months.slice(3).map((key) => [[ROOTS.monthly, key], null] as [string[], Json])],
        [[[ROOTS.history, targetId], staged]],
        [[['zoew_scan_operations', opId], { ...prepared, phase: 'committed' }], [['zoew_scan_pending', opId], null], [[ROOTS.history, targetId, 'scanPending'], null], [['zoew_barcode_registry', registryKey], owner],
            ...[[ROOTS.daily, scanDate], [ROOTS.monthly, month]].flatMap((book) => [[[...book, 'codDollar'], plus(cod)], [[...book, 'dodDollar'], plus(dod)], [[...book, 'totalCount'], plus(1)]] as [string[], Json][])]
    ];
    shop.atomic(() => { for (const step of steps) if (step.length) shop.write(actorUid, step); });
    let report = inspectScan(shop, prepared, item.pickupEpoch, now);
    if (!report.holderVerified) throw new Error('Lab scan commit holder unverified ' + code);
    const after = (path: string, value: Json) => { try { shop.write(actorUid, [[segments(path), value]]); } catch (e) { if (!(e instanceof Refused)) throw e; } };
    if (closed) {
        if (!report.collectedSaved) after(`${ROOTS.collected}/${shopDay(closedAt)}/${registryKey}`, { c: cod, d: dod });
        const pickup = at(ROOTS.pickup, scanDate) || {}, meta = pickup.pickupRevision !== undefined || pickup.pickupResetEpoch !== undefined, rev = meta ? pickup.pickupRevision : 0, epoch = meta ? pickup.pickupResetEpoch : 0;
        if (!report.pickupSaved && !report.pickupResetCancelled && Number.isInteger(rev) && Number.isInteger(epoch) && (!meta || rev >= 1)) {
            const keys = { ...(pickup.pickedUpBarcodes || {}), [registryKey]: phone === 'គ្មានលេខ' ? '__item_' + targetId : phone.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) } as Json;
            const phones = Object.values(keys).reduce((all: Json, one: Json) => ({ ...all, [one]: (all[one] || 0) + 1 }), {});
            after(`${ROOTS.pickup}/${scanDate}`, { pickupRevision: rev + 1, pickupResetEpoch: epoch, packagesPickedUp: Object.keys(keys).length, pickedUpPhones: phones, pickedUpBarcodes: keys, ...(pickup.pickupResetApplied ? { pickupResetApplied: pickup.pickupResetApplied } : {}) });
        }
        report = inspectScan(shop, prepared, item.pickupEpoch, now);
    }
    return said('applied', { replayed: false, code, registryKey, targetId, itemId: targetId, scanDate, merged: !!row, barcode, ...report });
}

/** ផ្លូវទៅ server Supabase ក្លែង ៖ RPC ដែល App ហៅ ជាមួយ op id។ */
function supabaseTransport(device: Device, cfg: Json): Json {
    const lab = device.lab, name = /https:\/\/shop(\w)/.exec(cfg.supabaseUrl)![1];
    const { SbNetworkError, SbRpcError } = device.app;
    let closed = false, uid = device.account;
    const shopOf = (caller: string) => lab.shop(caller === 'u2' ? name + '-u2' : name), sessions = new Set<Json>();
    const token = () => lab.idToken?.(device, uid) ?? 'x.' + Buffer.from(JSON.stringify({ sub: uid, aud: 'authenticated', amr: [{ method: 'password', timestamp: Math.floor((LAB_NOW + lab.now) / 1000) }] })).toString('base64url') + '.y';
    const session = () => ({ accessToken: token(), user: { id: uid, email: uid + '@zoew.test' } });
    const lost = (sent: boolean) => new SbNetworkError(sent ? 'lost' : 'offline', !sent);
    const serve = (caller: string, fn: string, args: Json): Json => {
        const shop = shopOf(caller), now = LAB_NOW + lab.now, docs = (test: (key: string) => boolean) => [...shop.docs].filter(([key]) => test(key)).map(([key, doc]) => ({ r: key.slice(0, key.indexOf('/')), k: key.slice(key.indexOf('/') + 1), v: clone(doc.v), s: doc.s }));
        if (fn === 'my_account') return [{ tenant_id: 'tenant-' + shop.name, status: 'active' }];
        if (fn === 'zoe_now') return now;
        if (fn === 'zoe_read') return { now, docs: docs((key) => args.p_key === null || args.p_key === undefined ? key.startsWith(args.p_root + '/') : key === args.p_root + '/' + args.p_key) };
        if (fn === 'zoe_pull') return { seq: shop.seq, head: shop.seq, more: false, reset: args.p_since === 0 && !args.p_full_head, tenant: 'tenant-' + shop.name, now,
            rows: docs((key) => shop.docs.get(key)!.s > args.p_since && (args.p_since > 0 || shop.docs.get(key)!.v !== null)).sort((x, y) => x.s - y.s) };
        if (fn === 'zoe_find_barcode_holders') return { now, docs: docs((key) => (key.startsWith(ROOTS.history + '/') || key.startsWith(ROOTS.trash + '/')) && !!shop.docs.get(key)!.v && JSON.stringify(shop.docs.get(key)!.v).includes(args.p_code)) };
        if (fn === 'zoe_write_v2') {
            if (args.p_expected_tenant !== 'tenant-' + shop.name) throw new SbRpcError('tenant-mismatch', 'PT409', 409, '');
            const seen = shop.ops.get(args.p_op_id), sent = canonical(args.p_ops);
            if (seen && seen.sent !== sent) throw new Error('Lab op id used by two different writes ' + args.p_op_id);
            if (seen) { const { sent: _sent, ...reply } = seen; return { ...clone(reply), replayed: true, now }; }
            const paired = args.p_ops.length === 2 && args.p_ops.every((op: Json) => op.k === 'cas');
            if (args.p_ops.length > 1 && args.p_ops.some((op: Json) => op.k === 'cas') && (!paired || lab.oldServer || lab.refusesPairs)) throw new SbRpcError('invalid_op', '22023', 400, '');
            for (const [at, op] of args.p_ops.entries()) if (op.k === 'cas' && canonical(shop.raw(op.p.join('/'))) !== canonical(normal(op.x))) return { ok: false, conflict: true, value: clone(shop.raw(op.p.join('/'))), now, ...(paired ? { at } : {}) };
            const startSeq = shop.seq;
            try {
                const written = shop.write(caller, args.p_ops.map((op: Json) => [op.p, op.k === 'inc' ? { '.sv': { increment: op.d } } : op.v ?? null]));
                const reply = { ok: true, seq: shop.seq, startSeq, now, docs: written };
                shop.ops.set(args.p_op_id, { ok: true, seq: shop.seq, docs: written.map(({ r, k, s }) => ({ r, k, s })), sent });
                return reply;
            } catch (e) { throw e instanceof Refused ? new SbRpcError(e.message, '42501', 403, '') : e; }
        }
        if ((fn === 'zoe_scan_commit_v3' || fn === 'zoe_pickup_cleanup_v1') && !lab.oldServer) {
            if (args.p_expected_tenant !== 'tenant-' + shop.name) throw new SbRpcError('tenant-mismatch', 'PT409', 409, '');
            const startSeq = shop.seq, one = (item: Json) => fn === 'zoe_scan_commit_v3' ? commitScan(shop, caller, item, now) : cleanupPickup(shop, caller, item, now);
            const results = args.p_items.map((item: Json) => { try { return one(item); } catch (e: Json) { if (!(e instanceof Refused)) throw e; return { opId: item.opId, status: 'failed', code: '42501', message: e.message }; } });
            return { ok: true, startSeq, seq: shop.seq, now, docs: docs((key) => shop.docs.get(key)!.s > startSeq).sort((x, y) => x.s - y.s), results };
        }
        if (fn === 'zoe_purge_execute_v1' || fn === 'zoe_purge_status_v1') {
            try { return purge(shop, caller, args, now, fn === 'zoe_purge_execute_v1'); }
            catch (e: Json) { throw e instanceof ServerRefusal ? new SbRpcError(e.message, e.code, e.status, '') : e instanceof Refused ? new SbRpcError(e.message, '42501', 403, '') : e; }
        }
        throw new SbRpcError('missing ' + fn, 'PGRST202', 404, '');
    };
    const background = /^(?:zoe_pull|zoe_now|my_account|note_|list_|zoe_evidence|ping)/;
    const rpc = (fn: string, args: Json) => {
        const quiet = background.test(fn), caller = uid;
        if (fn === 'zoe_pull_delta') return Promise.reject(new SbRpcError('missing', 'PGRST202', 404, ''));
        return device.exchange(fn, '', quiet ? undefined : args, () => serve(caller, fn, clone(args)), lost, () => !closed, !quiet);
    };
    return {
        rpc, ping: () => rpc('zoe_now', {}).then(() => true),
        restoreSession: async () => device.account ? session() : null,
        readAccount: () => JSON.parse(device.disk.get('lab-account') || 'null'), writeAccount: (row: Json) => { if (row) device.disk.set('lab-account', JSON.stringify(row)); else device.disk.delete('lab-account'); },
        onSession: (callback: Json) => { sessions.add(callback); return () => sessions.delete(callback); }, onForeignSession: () => () => {},
        signIn: async (email: string) => { await new Promise<void>((resolve) => device.later(lab.delay(), resolve)); uid = email.split('@')[0]; return session(); },
        signOut: async () => {}, setPersistence() {}, accessToken: async () => token(), close() { closed = true; device.cutOff(); }, callFunction: async () => { throw new SbNetworkError('none', true); },
        subscribe(_topic: string, event: Json, status: Json) {
            let live = true;
            const shop = shopOf(uid), off = device.watch(shop, () => { const seq = shop.seq; device.later(lab.delay(), () => { if (live && device.up) event({ seq }); }); });
            const tell = () => device.later(1, () => { if (live) status(device.up ? 'SUBSCRIBED' : 'CLOSED'); });
            device.linkEvents.add(tell); tell();
            return () => { live = false; off(); device.linkEvents.delete(tell); };
        }
    };
}

export function canonical(value: Json): string {
    if (value === null || value === undefined || typeof value !== 'object') return JSON.stringify(value ?? null);
    return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}
