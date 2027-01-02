/**
 * ថ្ងៃធ្វើការចៃដន្យរបស់ហាងមួយ ៖ ទូរស័ព្ទ 2–3 គ្រឿង · ស្កេន បិទ បើកវិញ ដក លុប ស្តារ លុបអចិន្ត្រៃយ៍ កែតម្លៃ កែលេខ កែស្ថិតិ ជាន់គ្នា ·
 * បណ្តាញដាច់ និង App បិទកណ្តាលទី · រំលងម៉ោង និងថ្ងៃ (រហូត 33 ថ្ងៃ) ➜ បូកឡើងវិញពីជួរឆៅលើ Server ដោយ **មិនហៅកូដ App** ថាអ្វីត្រូវ ៖
 *   លុយតាមថ្ងៃ និងខែ · «យករួច» · អតិថិជន · barcode នៅកន្លែងតែមួយ · កំណត់ហេតុចប់ · អ្វីដែលអេក្រង់ របាយការណ៍ខែ និង Export បង្ហាញ · ZTO។
 * App ពិត (`shop-lab.ts`) · Function ZTO ពិត (`zto-world.ts`)។ seed ដដែល = ថ្ងៃដដែល ➜ កំហុសណាក៏ធ្វើឡើងវិញបាន។
 */
import { type Backend, type Device, ENTRY, type FaultKind, LAB_NOW, ROOTS, type Shop, ShopLab, bundleApp, canonical } from './shop-lab';
import { scanIn } from './shop-scenes';
import { SIGN_ENTRY, ZTO_ENTRY, ZTO_SITE, type ZtoMode, ZtoWorld } from './zto-world';

type Json = any;
export type DayPlan = { backend: Backend; mode?: ZtoMode; steps?: number; edits?: boolean; taps?: boolean; clocks?: boolean; full?: boolean; edge?: boolean; visits?: boolean; again?: boolean; wipes?: boolean; tabs?: boolean; more?: boolean; mixed?: boolean; blank?: boolean; sign?: boolean };
/** `signs` = ចំនួនស្កេន Sign ដែល App ផ្ញើដល់ ZTO។ */
export type DayResult = { seed: number; wrong: string[]; done: string[]; trace: string[]; signs: number };
type Life = { code: string; birth: number; where: '' | 'history' | 'trash'; reason: string; cod: number; dod: number; closed: boolean; closedAt: number; phone: string; day: string; gone: boolean; back: number; lost: boolean; row: string; deletedAt: number; cleared: boolean; unsure: boolean };
type Edit = { cod: number; dod: number; count: number; day: string; from: number; by: string; saved: boolean; refused: boolean };

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const CUTS: Exclude<FaultKind, 'project' | 'account'>[] = ['cut-before', 'cut-after', 'close-before', 'close-after'];
const LEFT_SHOP = /^(remove|returned)$/;
const WORK = ['scan', 'close', 'close', 'open', 'toggle', 'remove', 'remove', 'remove', 'delete', 'restore', 'restore', 'purge', 'price', 'phone', 'adjust'];
const AGAIN = ['rescan', 'rescan', 'rescan', 'clash', 'clash', 'purge', 'remove'], WIPES = ['clear', 'reset', 'reset', 'close', 'open'];
const SIGNS = ['sign', 'sign', 'sign', 'sign', 'sign'];
const MORE = ['queue', 'queue', 'queue', 'locker', 'locker', 'locker', 'call', 'call', 'scanout', 'scanout', 'list', 'list'], SHEET_HOST = 'script.google.com';
const KEPT_MS = 30 * DAY, RETURNED_KEPT_MS = 2 * DAY;
const list = (record: unknown) => Object.values(record || {}).filter(Boolean) as Json[];
const cents = (value: number) => Math.round(value * 100) / 100;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const dayOf = (at: number) => new Date(at + 7 * HOUR).toISOString().slice(0, 10);
const dice = (seed: number) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

export const randomDayScript = (edit?: (code: string) => string) => bundleApp(undefined, ENTRY + ZTO_ENTRY + SIGN_ENTRY
    + `export { buildMonthlyReport } from './src/features/monthly-report'; export { requestDailyArchive } from './src/services/db-listeners';
export { updateDailyScheduleStats } from './src/features/daily-stats'; export { buildExportRows } from './src/features/export'; export { getFilteredDataByDate } from './src/domain/date-filter'; export { resetPickupStats } from './src/features/pickup-reset-flow';
export { importScanQueue, retryScanQueueLookups, scanQueueState } from './src/features/scan-queue'; export { confirmLocationChange, handleLockerScan } from './src/features/locker-assign'; export { handleCallAction, openCallMarkModal, setCallMark } from './src/features/entry-ops';
export { pullSheetListToScanQueue } from './src/features/sheet-list-pull'; export { handleRemoveScan } from './src/features/scan-remove';`, edit);

export async function randomDay(seed: number, plan: DayPlan, script = randomDayScript(), spoil?: (shop: Shop, daily: string, zto: ZtoWorld | null) => void): Promise<DayResult> {
    const day = new RandomDay(seed, plan, script);
    try {
        await day.play();
        await day.evening();
        if (spoil) { spoil(day.lab.shop(), ROOTS.daily, day.zto); await day.lab.run(5000); }
        await day.judge();
    } catch (error) {
        day.wrong.push('ថ្ងៃមិនចប់ ៖ ' + String((error as Error)?.message || error).slice(0, 300));
    }
    day.lab.close();
    return { seed, wrong: day.wrong, done: day.done, trace: day.lab.trace, signs: (day.zto?.sentScans || []).filter((one) => one.kind === 'sign').length };
}

/** បុគ្គលិកចុច «⏳🔄» ៖ បញ្ចប់ការស្តារដែលទូរស័ព្ទមួយទុកចោលកណ្តាលទី (សញ្ញានៅជួរប្រវត្តិ ឬនៅតែក្នុងធុងសំរាម)។ */
export async function finishRestores(lab: ShopLab, phones: Device[]) {
    const rows = (root: string) => Object.entries(lab.shop().raw(root) || {}) as [string, Json][], codes = (row: Json) => list(row.barcodes).map((one) => one.code);
    for (let turn = 0; turn < 4; turn++) {
        const marked = new Set(rows(ROOTS.history).filter(([, row]) => row.restoreClaimId !== undefined || row.restoreClaimToken !== undefined).flatMap(([, row]) => codes(row)));
        for (const [id] of rows(ROOTS.trash).filter(([, row]) => row.restoreClaim || codes(row).some((code) => marked.has(code)))) {
            await lab.finish(phones[turn % phones.length].start('ស្តារបន្ត ' + id, (app: Json) => { app.uiState.pendingRestoreId = id; return app.executeRestoreItem(); }));
            await lab.run(2 * MINUTE);
        }
    }
}

/** បុគ្គលិកចុចប៊ូតុងដដែលច្រើនដងជាប់គ្នា ៖ ឈប់ពេលទូរស័ព្ទប្តូរទៅហាងផ្សេង ព្រោះអេក្រង់មុនលែងមាន។ */
export function pressAgain(phone: Device, press: () => Json, taps: number, gap: number) {
    const here = phone.shopName, pressed = [press()];
    for (let turn = 1; turn < taps; turn++) pressed.push(gap ? new Promise((done) => { phone.later(gap * turn, () => done(phone.shopName === here ? press() : undefined)); }) : press());
    return Promise.all(pressed);
}

class RandomDay {
    readonly wrong: string[] = [];
    readonly done: string[] = [];
    readonly lab: ShopLab;
    private readonly shop: Shop;
    readonly zto: ZtoWorld | null;
    private readonly mode: ZtoMode;
    private readonly roll: () => number;
    private readonly names: string[];
    private readonly phones: Record<string, Device> = {};
    private readonly asleep = new Map<string, number>();
    private readonly lives = new Map<string, Life>();
    private readonly gaps: [number, Record<string, number>][] = [];
    private readonly began = new Map<string, number[]>();
    private readonly epochs = new Map<string, { epoch: number; at: number }>();
    private readonly edits: Edit[] = [];
    private readonly queued = new Map<string, string>();
    private readonly sheet = new Map<string, Json>();
    private scans = 0;
    private visits = 0;
    private readonly looks: Record<string, number[]> = {};
    private readonly calm: [number, boolean][] = [];
    private readonly scope: string;

    constructor(readonly seed: number, readonly plan: DayPlan, script: ReturnType<typeof bundleApp>) {
        this.roll = dice(seed * 7919 + 13);
        this.mode = plan.mode || 'local';
        this.lab = new ShopLab(plan.backend, script, seed);
        this.shop = this.lab.shop();
        this.zto = this.mode === 'local' ? null : new ZtoWorld(this.lab);
        if (this.zto) this.zto.signTabEmpty = !!plan.blank;
        if (plan.sign) this.zto?.allowSign();
        const scope = this.scope = plan.backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a';
        this.shop.seed('zoew_restore_policy/shop', { v: 1, mode: this.mode, scope, branch: this.zto ? ZTO_SITE : '', epoch: 1 });
        if (plan.edge) this.lab.now = this.pick([Date.UTC(2026, 11, 31, 14, 0), Date.UTC(2026, 11, 31, 16, 40), Date.UTC(2026, 8, 30, 16, 30), Date.UTC(2026, 8, 20, 16, 50)]) - LAB_NOW;
        this.names = plan.tabs ? ['A', 'A+', 'B'] : this.roll() < .5 ? ['A', 'B'] : ['A', 'B', 'C'];
        if (plan.clocks) for (const name of this.names) this.lab.wallSkew.set(name, this.skew());
        const web = this.lab.web;
        if (plan.more) this.lab.web = (device, url, init) => this.serveSheet(device, url) || web?.(device, url, init) || null;
        const commit = (this.shop as Json).commit.bind(this.shop);
        (this.shop as Json).commit = (change: Json) => { const out = commit(change); this.watch(); return out; };
    }
    /** Google Sheet ៖ ឆ្លើយម្តងមួយលេខ ឬបញ្ជីទាំងមូល ដូច `google-sheets-api/Code.gs`។ */
    private serveSheet(device: Device, url: URL): Promise<Response> | null {
        if (url.hostname !== SHEET_HOST) return null;
        const row = this.sheet.get(url.searchParams.get('code') || ''), body = url.searchParams.has('list') ? { rows: [...this.sheet.values()] } : row ? { found: true, ...row } : { found: false };
        return device.exchange('web', 'sheet' + url.search, undefined, () => body, () => new TypeError('Failed to fetch'), () => true, false).then((out) => new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    private get now() { return LAB_NOW + this.lab.now; }
    private pick<T>(from: T[]) { return from[Math.floor(this.roll() * from.length)]; }
    private skew() { return this.pick([0, 0, 7 * MINUTE, -40 * MINUTE, 9 * HOUR, -9 * HOUR, 26 * HOUR, -26 * HOUR, 400 * DAY, -400 * DAY]); }
    private rows(root: 'history' | 'trash') { return Object.entries(this.shop.raw(ROOTS[root]) || {}) as [string, Json][]; }
    private held() { return this.rows('history').flatMap(([id, row]) => list(row.barcodes).map((one) => ({ id, code: one.code as string, closed: !!one.isClosed }))); }
    private counted(life: Life) { return !(life.lost && !life.where) && (life.where === 'history' || !LEFT_SHOP.test(life.reason)); }

    /** រាល់ការសរសេរលើ Server ➜ កត់ជោគវាសនារបស់ barcode នីមួយៗ (ប្រវត្តិ · ធុង · លុបចោល)។ */
    private watch() {
        const seen = new Map<string, { id: string; where: 'history' | 'trash'; row: Json; one: Json }[]>();
        for (const where of ['history', 'trash'] as const) for (const [id, row] of this.rows(where)) for (const one of list(row.barcodes)) {
            const key = one.code + '@' + one.createdAt;
            seen.set(key, [...(seen.get(key) || []), { id, where, row, one }]);
        }
        for (const [key, places] of seen) {
            const { id, where, row, one } = places.find((place) => place.where === 'history') || places[0], first = !this.lives.has(key);
            const life = this.lives.get(key) || { code: one.code, birth: one.createdAt, gone: false, back: 0, closed: false, cleared: false, unsure: false } as Life;
            if (life.gone) { life.back++; life.gone = false; }
            if (one.isClosed && !life.closed) { life.cleared = false; life.unsure = this.now - (this.epochs.get(row.scanDate)?.at ?? -Infinity) < 3 * MINUTE; }
            Object.assign(life, { row: id, deletedAt: where === 'trash' ? +row.deletedAt || 0 : 0, where, reason: where === 'trash' ? row.trashReason : '', cod: +one.cod || 0, dod: +one.dod || 0, closed: !!one.isClosed, closedAt: +one.closedAt || 0, phone: row.phone, day: row.scanDate, lost: false });
            // ដក ហើយ Reset ក្នុងពេលតែមួយ ➜ លំដាប់លើ Server អាចទៅទិសណាក៏បាន ដូចកញ្ចប់ដែលដកមុន Reset បន្តិច
            if (life.cleared && where === 'trash' && LEFT_SHOP.test(row.trashReason) && this.now - (this.epochs.get(row.scanDate)?.at ?? -Infinity) < 3 * MINUTE) life.unsure = true;
            const began = this.began.get(one.code);
            if (first && began && !began.some((at) => row.scanDate === dayOf(LAB_NOW + at) && Math.abs(one.createdAt - LAB_NOW - at) <= 2 * MINUTE)) this.wrong.push(`${one.code} ស្កេនថ្ងៃ ${began.map((at) => dayOf(LAB_NOW + at))} តែចុះថ្ងៃ ${row.scanDate}`);
            this.lives.set(key, life);
        }
        for (const [key, life] of this.lives) if (!seen.has(key) && life.where) { if (life.where === 'trash') { life.gone = true; this.judgePurge(life); } else life.lost = true; life.where = ''; }
        for (const [day, book] of Object.entries(this.shop.raw(ROOTS.pickup) || {}) as [string, Json][]) {
            const epoch = +book?.pickupResetEpoch || 0;
            if (epoch <= (this.epochs.get(day)?.epoch || 0)) continue;
            this.epochs.set(day, { epoch, at: this.now });
            for (const life of this.lives.values()) if (life.day === day && life.closed) { life.unsure = life.where === 'trash' && LEFT_SHOP.test(life.reason); life.cleared = true; }
        }
        this.noteGaps();
    }
    /** ចំនួនខ្វះអាស្រ័យលើទូរស័ព្ទណាបើក និងទំហំផ្ទុកដែរ ➜ គណនាឡើងវិញពេលវាប្តូរ ទោះគ្មានការសរសេរលើ Server (ពេលកំពុងបើក `phones` នៅជាទូរស័ព្ទចាស់ដែលបិទ)។ */
    private noteGaps() { this.gaps.push([this.lab.now, this.trueGaps()]); }
    /** ការលុបអចិន្ត្រៃយ៍ ៖ បុគ្គលិកចុច ឬហួសពេលរក្សាទុក (30 ថ្ងៃ · «ត្រឡប់» 2 ថ្ងៃ) ប៉ុណ្ណោះ។ */
    private judgePurge(life: Life) {
        const kept = this.now - life.deletedAt, least = life.reason === 'returned' ? RETURNED_KEPT_MS : KEPT_MS;
        if (kept < least && !this.done.some((line) => line.includes(` purge ${life.row}`))) this.wrong.push(`${life.code} (${life.reason}) ចេញពីធុងសំរាមក្រោយ ${Math.round(kept / HOUR)} ម៉ោង ដោយគ្មានអ្នកចុច`);
    }
    /** ចំនួនដែលខ្វះ **ពិត** តាមថ្ងៃ (កញ្ចប់កណ្តាលទីលើទូរស័ព្ទដែលបិទ) ➜ សារ «មិនត្រូវគ្នា» ពេលនោះត្រឹមត្រូវ។ កញ្ចប់ដែលដករួច តែរង់ចាំកាត់លុយ មិនខ្វះទេ ៖ ធុងសំរាមបង្ហាញវា។ */
    private trueGaps() {
        const gap: Record<string, number> = {}, add = (day: string, n: number) => { if (n) gap[day] = (gap[day] || 0) + n; };
        const picked = (day: string, code: string) => !!this.shop.raw(`${ROOTS.pickup}/${day}`)?.pickedUpBarcodes?.[code];
        // ទូរស័ព្ទបើកទាំងអស់ពេញទំហំ ➜ គ្មានអ្នកណាអាចកត់ «យករួច» ➜ កញ្ចប់បិទដែល Cleanup រួច ខ្វះពិត រហូតមានទំហំវិញ
        const open = this.names.map((name) => this.phones[name]).filter((phone) => phone && !phone.dead && !this.asleep.has(phone.name)), stuck = open.length > 0 && open.every((phone) => this.lab.fullPhones.has(phone.phone));
        for (const life of this.lives.values()) if (life.lost && !picked(life.day, life.code)) add(life.day, 1);
        for (const [id, row] of this.rows('trash')) if (LEFT_SHOP.test(row.trashReason) && !this.shop.raw(`${ROOTS.daily}/${row.scanDate}`)?.ded?.[id]) add(row.scanDate, list(row.barcodes).filter((one) => !one.isDeducted && one.isClosed && !picked(row.scanDate, one.code)).length);
        for (const where of ['history', 'trash'] as const) for (const [, row] of this.rows(where)) for (const one of list(row.barcodes)) {
            if (one.isClosed && !picked(row.scanDate, one.code) && (where === 'history' || stuck && !LEFT_SHOP.test(row.trashReason))) add(row.scanDate, 1);
            if (picked(row.scanDate, one.code) && (where === 'history' ? !one.isClosed : one.isDeducted)) add(row.scanDate, -1);
        }
        return gap;
    }

    /** ហាងលាយ ៖ ទូរស័ព្ទ A ភ្ជាប់ ZTO តាមរបៀបហាង (ផ្ទាំង «A+» = ទូរស័ព្ទដដែល ➜ Config តែមួយ) · B និង C ម្នាក់ៗប្រើ ZTO ដូចគ្នា ឬគ្មាន ZTO (Sheet)។ */
    private modeOf(name: string): ZtoMode { return !this.plan.mixed || name[0] === 'A' || (this.seed + name.charCodeAt(0)) % 3 === 0 ? this.mode : 'local'; }

    /** ពេលទូរស័ព្ទនីមួយៗកំពុងបើក ➜ រាប់ការប្រើ App ក្រោយទូរស័ព្ទ ZTO បាត់។ */
    private look() { if (this.zto) this.calm.push([this.now, !this.zto.down && !this.zto.rejected && !this.zto.blur]); for (const name of this.names) if (this.phones[name] && !this.phones[name].dead && !this.asleep.has(name)) (this.looks[name] ||= []).push(this.now); }
    /** ទូរស័ព្ទ ZTO បើក ហើយ ZTO ឆ្លើយធម្មតា ទាំងមុន និងក្រោយពេលនេះ ➜ App ត្រូវដឹងការ Sign មុនដកលុយ (ក្រៅពីនេះ ការរង់ចាំមានពិដាន 30 នាទី)។ */
    private ztoClear(at: number) {
        const next = this.calm.findIndex(([time]) => time >= at), around = this.calm.slice(Math.max(0, next - 1), next + 1);
        return next > 0 && around.every(([time, calm]) => calm && this.names.some((name) => this.modeOf(name) === this.mode && this.looks[name]?.includes(time)));
    }
    /** ទូរស័ព្ទ ZTO បាត់លើស ៧ ថ្ងៃ ហើយទូរស័ព្ទមួយប្រើ App គ្រប់ ២៤ ម៉ោង (ចន្លោះមួយរាប់មិនលើស ១២ ម៉ោង) ➜ ហាងលែងជារបៀប ZTO។ */
    private ztoLeft(at: number) {
        const last = Math.max(0, ...this.names.filter((name) => this.modeOf(name) === this.mode).flatMap((name) => this.looks[name] || []).filter((seen) => seen <= at));
        return Object.values(this.looks).some((all) => [...all.filter((seen) => seen < at && seen > last + 7 * DAY), at].reduce((sum, seen, turn, times) => sum + (turn ? Math.min(seen - times[turn - 1], 12 * HOUR) : 0), 0) >= 23 * HOUR);
    }

    private async open(name: string) {
        this.lab.faults = [];
        if (this.zto) this.zto.clearFaults();
        const phone = this.phones[name] = await this.lab.open(name);
        this.noteGaps();
        if (this.zto) await this.zto.arm(phone, this.modeOf(name)); else phone.disk.set('zoew_lookup_api_config', JSON.stringify({ shop: this.scope, enabled: true, url: 'https://script.google.com/macros/s/LAB/exec' + (this.plan.more ? '?code={barcode}&key=k' : ''), phoneField: 'phone', codField: 'cod', dodField: 'dod' }));
    }

    /** ការងារមួយរបស់បុគ្គលិកម្នាក់ (អាចចុច 2–3 ដងជាប់គ្នា)។ */
    private job(phone: Device, same = '') {
        const have = this.held(), bin = this.rows('trash'), menu = [...WORK, ...(this.plan.edits ? ['adjust', 'adjust', 'adjust', 'price', 'price', 'price'] : []), ...(this.plan.again ? AGAIN : []), ...(this.plan.wipes ? WIPES : []), ...(this.signs(phone.name) ? SIGNS : []), ...(this.plan.more ? MORE : [])];
        let what = same ? 'scan' : have.length < 2 && !(this.plan.again && this.lives.size > 2 && this.roll() < .5) ? 'scan' : this.pick(menu);
        if ((what === 'restore' || what === 'purge') && !bin.length) what = have.length ? 'remove' : 'scan';
        const unpicked = what === 'sign' ? have.filter((one) => !one.closed) : [];
        const at = unpicked.length ? this.pick(unpicked) : have.length ? this.pick(have) : { id: 'none', code: 'none', closed: false }, trash = bin.length ? this.pick(bin)[0] : 'none';
        const cod = String(5 + Math.floor(this.roll() * 40)), dod = String(Math.floor(this.roll() * 6)), number = '09600010' + (10 + Math.floor(this.roll() * 5));
        const taps = this.plan.taps ? this.pick([1, 2, 2, 3]) : 1, gap = this.pick([0, 0, 1, 90, 400, 1500]);
        const tap = (press: () => Json) => pressAgain(phone, press, taps, gap);
        const field = (app: Json, name: string, value: string) => app.refTo(name)({ value, focus() {}, isConnected: true });
        const again = what === 'rescan' && this.lives.size ? this.pick([...this.lives.values()]).code : '';
        if (what === 'rescan' || what === 'clash') what = 'scan';
        const code = same || again || (this.zto ? 'KH10000' : 'PX10000') + String(what === 'scan' ? ++this.scans : 0).padStart(3, '0');
        this.done.push(`${phone.name} ${what} ${what === 'scan' ? code : what === 'restore' || what === 'purge' ? trash : at.code}${taps > 1 ? ` ×${taps}/${gap}` : ''}`);
        const age = Math.floor(this.roll() * 3 * HOUR), from = this.pick(['ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ', 'Shopee SHPE', 'ភ្នំពេញ', '']), edit = what === 'adjust' ? this.drawEdit(phone.name) : null, filter = this.plan.wipes ? this.pick(['today', 'today', 'all']) : 'today';
        return phone.start(this.done[this.done.length - 1], async (app: Json) => {
            switch (what) {
                case 'scan': {
                    this.began.set(code, [...(this.began.get(code) || []), this.lab.now]);
                    this.zto?.arrive(code, number, +cod, +dod, this.now - age, from);
                    const first = scanIn(app, code, number, cod, dod);
                    return taps === 1 ? first : Promise.all([first, tap(() => app.scanState.pendingBarcode === code ? app.confirmPhone(false) : scanIn(app, code, number, cod, dod))]);
                }
                case 'queue': return this.queue(phone, app, number, +cod, +dod, tap);
                case 'list': return this.zto && this.modeOf(phone.name) !== 'local' ? this.ztoList(app, number, +cod, +dod, tap) : this.sheetList(phone, app, number, +cod, +dod, tap);
                case 'scanout': return tap(() => { app.handleRemoveScan(at.code); return app.confirmScannedRemoval(); });
                case 'locker': app.uiState.activeLocker = this.lockerOf(taps + +cod); return tap(() => { app.handleLockerScan(at.code); if (app.uiState.pendingLockerCode) app.confirmLocationChange(); return new Promise<void>((done) => phone.later(3000, done)); });
                case 'call': app.openCallMarkModal(at.id); return tap(() => +cod % 3 ? app.setCallMark(+cod % 3 === 1 ? 'no-answer' : '') : app.handleCallAction(at.id));
                case 'close': case 'open': return tap(() => app.applyBarcodeCloseChange(at.id, at.code, what === 'close', { showModal: false }));
                case 'sign': {
                    // បុគ្គលិកភាគច្រើន Sign ពេល ZTO ដំណើរការ · ម្តងម្កាលពេល ZTO ដាច់
                    if (this.roll() < .8) this.zto!.down = this.zto!.rejected = false;
                    if (this.roll() < .4) this.zto!.failWeb(phone, 1 + Math.floor(this.roll() * 9), this.pick(CUTS));
                    // ZTO ម្តងម្កាលបង្ហាញ Sign យឺត 4 នាទី · Server ម្តងម្កាលងាប់ ឬយឺតកណ្តាលការ Sign
                    this.zto!.signLag = this.roll() < .5 ? 0 : 4 * MINUTE;
                    if (this.roll() < .3) this.zto!.failServer(phone, 1 + Math.floor(this.roll() * 22), this.pick(['before', 'after', 'slow'] as const));
                    return tap(() => this.zto!.signInApp(phone, at.id, at.code));
                }
                case 'toggle': return tap(() => app.toggleCloseStatus(at.id));
                case 'remove': return tap(() => app.removeSingleBarcode(at.id, at.code));
                case 'delete': return tap(() => app.deleteSingleItem(at.id));
                case 'restore': app.uiState.pendingRestoreId = trash; return tap(() => { if (gap >= 400 && !app.uiState.pendingRestoreId) app.uiState.pendingRestoreId = trash; return app.executeRestoreItem(); });
                case 'purge': app.uiState.pendingPermanentDeleteId = trash; return tap(() => { if (gap >= 400 && !app.uiState.pendingPermanentDeleteId) app.uiState.pendingPermanentDeleteId = trash; return app.executePermanentDelete(); });
                case 'clear': app.uiState.currentFilterMode = filter; return tap(() => app.clearHistory());
                case 'reset': app.uiState.currentFilterMode = filter; return tap(() => app.resetPickupStats());
                case 'price':
                    for (const name of ['editBcCodInput', 'editBcDodInput']) field(app, name, '');
                    app.openEditBarcodePriceModal(at.id, at.code);
                    field(app, 'editBcCodInput', cod); field(app, 'editBcDodInput', dod);
                    return tap(() => app.saveEditedBarcodePrice());
                case 'phone':
                    field(app, 'editPhoneInput', '');
                    app.openEditModal(at.id);
                    field(app, 'editPhoneInput', number);
                    return tap(() => app.saveEditedPhone());
                default: {
                    const inputs = { manualDateInput: edit!.day, manualCodChangeInput: String(edit!.cod), manualDodChangeInput: String(edit!.dod), manualCountChangeInput: String(edit!.count) };
                    for (const name of Object.keys(inputs)) field(app, name, '');
                    app.openManualAdjustModal();
                    for (const [name, value] of Object.entries(inputs)) field(app, name, value);
                    edit!.from = this.lab.trace.length;
                    let pressed = false;
                    return tap(() => { if (pressed && !app.modalIsOpen('manualAdjustModal')) return undefined; pressed = true; return app.submitManualAdjustment(); });
                }
            }
        });
    }
    /** ទូរស័ព្ទនេះ Sign ក្នុង App បាន (ZTO Palm)។ */
    private signs(name: string) { return !!this.plan.sign && this.modeOf(name) === 'palm'; }
    private lockerOf(n: number) { return 'A' + (1 + n % 9); }
    /** ជួរ «📥» ៖ ស្កេនជាប់ៗគ្នា ➜ App រកលេខទូរស័ព្ទ និងលុយពី Lookup ➜ «📥 បញ្ចូល»។ */
    private async queue(phone: Device, app: Json, number: string, cod: number, dod: number, tap: (press: () => Json) => Json) {
        const codes = Array.from({ length: 1 + cod % 6 }, () => (this.zto ? 'KH20000' : 'PX20000') + String(++this.scans).padStart(3, '0'));
        for (const [turn, code] of codes.entries()) {
            if (phone.dead) return;
            const to = number.slice(0, -1) + (turn % 3);
            this.zto?.arrive(code, to, cod + turn, dod, this.now - HOUR);
            this.sheet.set(code, { barcode: code, phone: to, cod: cod + turn, dod });
            app.triggerScanAction(code);
            if (!this.lab.fullPhones.has(phone.phone) && app.scanQueueState.rows.some((row: Json) => row.code === code)) this.queued.set(code, phone.phone);
            await new Promise<void>((done) => phone.later(400, done));
        }
        return this.queueReady(phone, app, tap);
    }
    private async queueReady(phone: Device, app: Json, tap: (press: () => Json) => Json) {
        for (let turn = 0; turn < 40 && app.scanQueueState.rows.some((row: Json) => row.state === 'wait' || row.state === 'looking'); turn++) await new Promise<void>((done) => phone.later(1000, done));
        return tap(() => this.importQueue(app));
    }
    /** «📗 ទាញបញ្ជីពី Sheet» ➜ ជួរ «📥» ➜ បញ្ចូល។ */
    private async sheetList(phone: Device, app: Json, number: string, cod: number, dod: number, tap: (press: () => Json) => Json) {
        for (let turn = 0; turn <= cod % 4; turn++) {
            const code = (this.zto ? 'KH30000' : 'PX30000') + String(++this.scans).padStart(3, '0'), to = number.slice(0, -1) + (turn % 3);
            this.zto?.arrive(code, to, cod + turn, dod, this.now - HOUR);
            this.sheet.set(code, { barcode: code, phone: to, cod: cod + turn, dod });
        }
        await app.pullSheetListToScanQueue();
        return this.queueReady(phone, app, tap);
    }
    /** «📋 បញ្ជី ZTO» ៖ កញ្ចប់មកដល់សាខា (ខ្លះ Sign ឬត្រឡប់រួចមុនបញ្ចូល) ➜ ទាញបញ្ជី ➜ «បញ្ចូល»។ */
    private async ztoList(app: Json, number: string, cod: number, dod: number, tap: (press: () => Json) => Json) {
        const zto = this.zto!, fresh = Array.from({ length: 1 + cod % 6 }, () => 'KH30000' + String(++this.scans).padStart(3, '0'));
        for (const [turn, code] of fresh.entries()) {
            const at = this.now - (1 + (cod * 7 + turn * 5) % 30) * HOUR;
            zto.arrive(code, number.slice(0, -1) + (turn % 3), cod + turn, dod, at);
            if ((cod + turn) % 5 === 0) zto.scan(code, 'sign', at + HOUR / 2); else if ((cod + turn) % 7 === 0) zto.scan(code, 'return', at + HOUR / 2);
        }
        for (const [name, back] of [['ztoListSyncFrom', 2], ['ztoListSyncTo', 0]] as const) app.refTo(name)({ value: dayOf(this.now - back * DAY), focus() {}, isConnected: true });
        await app.runZtoListSyncPreview();
        for (const [code, parcel] of zto.parcels) this.began.set(code, [...(this.began.get(code) || []), ...parcel.scans.map((scan) => scan.at - LAB_NOW)]);
        return tap(() => app.importZtoListRows());
    }
    private importQueue(app: Json) {
        for (const row of app.scanQueueState.rows) if (row.state === 'found') this.began.set(row.code, [...(this.began.get(row.code) || []), this.lab.now]);
        return app.importScanQueue();
    }
    /** ការកែស្ថិតិ ៖ បូក ឬដក ថ្ងៃនេះ ឬថ្ងៃមុន ⛔ មិនដកលើសពីអ្វីដែលមិនមែនជារបស់កញ្ចប់ (App ទប់ត្រឹម 0)។ */
    private drawEdit(by: string) {
        const edit: Edit = { cod: Math.floor(this.roll() * 9), dod: Math.floor(this.roll() * 4), count: Math.floor(this.roll() * 3), day: dayOf(this.now), from: this.lab.trace.length, by, saved: false, refused: false };
        if (this.plan.edits) {
            edit.day = dayOf(this.now - this.pick([0, 0, 1, 1, 2, 8, 40]) * DAY);
            edit.cod = cents(edit.cod + Math.floor(this.roll() * 100) / 100);
            const book = this.shop.raw(`${ROOTS.daily}/${edit.day}`) || {}, held = [...this.lives.values()].filter((life) => life.day === edit.day), mine = held.filter((life) => this.counted(life) || !life.where);
            const taken = Object.entries(book.ded || {}).reduce((sum, [id, note]: Json) => id.startsWith('man_') || id.startsWith('gone_') || note.back ? sum : sum + note.count, 0);
            const spare = held.length - mine.length > taken ? [0, 0, 0] : [cents((book.codDollar || 0) - mine.reduce((sum, life) => sum + life.cod, 0)), cents((book.dodDollar || 0) - mine.reduce((sum, life) => sum + life.dod, 0)), (book.totalCount || 0) - mine.length];
            if (this.roll() < .4 && edit.cod <= spare[0]) edit.cod = -edit.cod;
            if (this.roll() < .3 && edit.dod <= spare[1]) edit.dod = -edit.dod;
            if (this.roll() < .3 && edit.count <= spare[2]) edit.count = -edit.count;
        }
        if (!edit.cod && !edit.dod && !edit.count) edit.cod = 1;
        this.edits.push(edit);
        return edit;
    }
    private scanAtZto() {
        const zto = this.zto!, open = this.held().filter((one) => !one.closed).map((one) => one.code), known = [...zto.parcels.keys()], code = open.length && this.roll() < .8 ? this.pick(open) : known.length ? this.pick(known) : '';
        const what = this.pick(['sign', 'sign', 'sign', 'return', 'send', 'misplaced', 'arrive', 'down', 'reject', ...(this.plan.blank ? ['blur', 'blur'] as const : [])] as const);
        if (what === 'blur') zto.blur = !zto.blur;
        else if (what === 'down') zto.down = !zto.down;
        else if (what === 'reject') zto.rejected = !zto.rejected;
        else if (!code) return;
        else if (what === 'misplaced') { zto.scan(code, 'misplaced'); this.lab.now += 1000; zto.scan(code, 'send'); } else zto.scan(code, what);
        this.done.push(`ZTO ${what} ${what === 'down' || what === 'reject' || what === 'blur' ? '' : code}`);
    }

    async play() {
        const { lab, plan, names, asleep } = this;
        for (const name of names) await this.open(name);
        for (let step = 0; step < (plan.steps || 14); step++) {
            for (const name of names) if (asleep.has(name) && asleep.get(name)! <= step) { asleep.delete(name); await this.open(name); }
            const awake = names.filter((name) => !asleep.has(name));
            if (!awake.length) continue;
            const phone = this.phones[this.pick(awake)];
            lab.downMs = this.pick([1500, 4000, 45000]);
            lab.faults = this.roll() < .4 ? [{ device: phone.name, call: 1 + Math.floor(this.roll() * 20), how: this.pick(CUTS) }] : [];
            if (this.zto) this.zto.clearFaults();
            if (this.zto && this.roll() < .55) this.scanAtZto();
            const jobs = [this.job(phone)];
            if (plan.again && awake.length > 1 && / scan /.test(this.done[this.done.length - 1]) && this.roll() < .6) { const code = this.done[this.done.length - 1].split(' ')[2], other = this.phones[this.pick(awake.filter((name) => name !== phone.name))]; await lab.run(this.pick([0, 0, 40, 300, 3000])); jobs.push(this.job(other, code)); }
            else if (this.roll() < .35 && awake.length > 1) { const other = this.phones[this.pick(awake.filter((name) => name !== phone.name))]; await lab.run(Math.floor(this.roll() * 300)); jobs.push(this.job(other)); }
            await lab.finish(...jobs);
            this.closeModals();
            await lab.run(this.pick([100, 2000, 20000, 60000]));
            for (const name of names) if (!asleep.has(name) && this.phones[name].dead) {
                if (this.roll() < .4 && names.length - asleep.size > 1) { asleep.set(name, step + 1 + Math.floor(this.roll() * 6)); this.done.push(name + ' បិទចោល'); } else await this.open(name);
            }
            if (this.roll() < .2 && names.length - asleep.size > 1) { const name = this.pick(names.filter((one) => !asleep.has(one))); this.phones[name].kill(); asleep.set(name, step + 1 + Math.floor(this.roll() * 5)); this.done.push(name + ' បិទ App'); }
            if (plan.clocks && this.roll() < .12) { const name = this.pick(names); lab.wallSkew.set(name, this.skew()); this.done.push(`${name} នាឡិកាខុស ${lab.wallSkew.get(name)! / HOUR} ម៉ោង`); }
            if (plan.full && this.roll() < .2) { const name = this.pick(names); if (!lab.fullPhones.delete(name)) lab.fullPhones.add(name); this.noteGaps(); this.done.push(`${name} ${lab.fullPhones.has(name) ? 'ពេញទំហំ' : 'មានទំហំ'}`); }
            if (plan.edge && this.roll() < .25) await lab.run(this.pick([20, 60, 150]) * MINUTE);
            if (plan.visits && this.roll() < .2) await this.visit();
            this.look();
            if (this.roll() < .15) { const hours = this.pick([3, 25, 25, 74, 24 * 8, 24 * 10, 24 * 33]); this.done.push(`+${hours} ម៉ោង`); lab.now += hours * HOUR; await lab.run(4 * MINUTE); this.look(); }
        }
    }
    private closeModals() { for (const { app, dead } of Object.values(this.phones)) if (!dead) for (const id of [...app.openModalIds(), 'recentlyDeletedModal'].reverse()) app.closeModal(id); }
    /** ទូរស័ព្ទមួយប្តូរទៅហាងផ្សេង ស្កេនមួយកញ្ចប់ រួចត្រឡប់មកវិញ (ពេលខ្លះកណ្តាលការងារ)។ */
    /** ទៅហាង b ហើយមកវិញ ៖ App សួរ PIN ម្តង (សោ Lookup ចេញពីអង្គចងចាំពេលប្តូរហាង) ➜ បុគ្គលិកវាយ PIN។ */
    private async visit() {
        const awake = this.names.filter((name) => !this.asleep.has(name) && !this.phones[name].dead);
        if (!awake.length) return;
        const phone = this.phones[this.pick(awake)], busy = this.roll() < .5 ? this.job(phone) : null;
        this.done.push(phone.name + ' ទៅហាង b');
        if (busy) await this.lab.run(Math.floor(this.roll() * 400));
        this.lab.faults = [];
        await phone.moveTo('project', 'b');
        await this.lab.run(20000);
        if (!phone.dead) { const code = 'QB' + String(++this.visits).padStart(6, '0'); await this.lab.finish(phone.start('visitor', (app: Json) => scanIn(app, code, '0977000111', '3', '1'))); await this.lab.run(5000); }
        if (busy && !busy.done) await this.lab.finish(busy);
        if (!phone.dead) { await phone.moveTo('project', 'a'); await this.lab.run(20000); }
        // tab ផ្សេងលើទូរស័ព្ទដដែលប្តូរហាងតាម ➜ វាសួរ PIN ដែរ
        const tabs = this.names.map((name) => this.phones[name]).filter((one) => one === phone || one.phone === phone.phone);
        for (const tab of tabs) if (!tab.dead && this.zto) { await this.zto.arm(tab, this.modeOf(tab.name)); tab.app.retryScanQueueLookups(); await this.lab.run(5000); }
        if (phone.dead) { phone.chooseShop('a'); await this.open(phone.name); }
    }

    /** ចុងថ្ងៃ ៖ ទូរស័ព្ទទាំងអស់បើក មានទំហំ និងបណ្តាញ ➜ ការងារកណ្តាលទីត្រូវចប់ដោយខ្លួនឯង។ */
    async evening() {
        const { lab, names, phones } = this;
        lab.fullPhones.clear();
        lab.faults = [];
        if (this.zto) this.zto.clearFaults();
        for (const name of names) if (phones[name].dead) await this.open(name);
        for (let turn = 0; turn < 4; turn++) { await lab.run(12 * MINUTE); lab.now += this.pick([1, 25, 26]) * HOUR; await lab.run(3 * MINUTE); this.look(); }
        if (this.zto) {
            this.zto.down = this.zto.rejected = this.zto.blur = false;
            this.closeModals();
            if (this.mode === 'palm') for (const name of names) if (this.modeOf(name) === 'palm') await this.zto.loginAgain(phones[name]);
            this.look();
            await lab.run(60 * MINUTE);
        }
        this.look();
        for (let turn = 0; this.plan.more && turn < 5; turn++) for (const name of names) {
            const app = phones[name].app;
            if (!app.scanQueueState.rows.length) continue;
            app.retryScanQueueLookups();
            await lab.run(MINUTE);
            await lab.finish(phones[name].start('📥 ចុងថ្ងៃ', () => this.importQueue(app)));
            await lab.run(2 * MINUTE);
        }
        await finishRestores(lab, names.map((name) => phones[name]));
        if (this.zto) { lab.now += 30 * MINUTE; await lab.run(65 * MINUTE); }
        await lab.run(35 * MINUTE);
        for (const name of names) phones[name].app.requestDailyArchive();
        await lab.run(20000);
        this.look();
    }

    async judge() {
        this.judgePlaces();
        this.judgeQueues();
        this.judgeMoney();
        this.judgePhones();
        for (const name of this.names) this.judgeScreens(name, this.phones[name].app);
        if (this.zto) this.judgeZto();
        if (this.plan.visits) this.judgeOtherShop();
        for (const shop of this.lab.shops.values()) for (const text of shop.unproven) this.wrong.push('សោលុយបដិសេធការងារធម្មតា ៖ ' + text);
    }
    /** កញ្ចប់ក្នុងជួរ «📥» មិនដែលបាត់ ៖ ចូលប្រវត្តិ ឬនៅតែក្នុងជួរ · ទូរស័ព្ទទាំងអស់ឃើញជួរដូច Server គ្រប់វាល។ */
    private judgeQueues() {
        const known = new Set([...this.lives.values()].map((life) => life.code));
        for (const [code, phone] of this.queued) if (!known.has(code)) this.wrong.push(`${code} បាត់ពីជួរ «📥» របស់ ${phone}`);
        for (const name of this.names) {
            const app = this.phones[name].app, left = app.scanQueueState.rows;
            if (left.length) this.wrong.push(`${name} ជួរ «📥» នៅសល់ ${left.map((row: Json) => `${row.code}:${row.state}:${row.note}`)}`);
            for (const [root, shown] of [['history', app.dataState.scanHistory], ['trash', app.dataState.deletedItems]] as const) {
                const plain = (row: Json) => canonical({ ...row, id: undefined, barcodes: list(row.barcodes) }), server = new Map(this.rows(root).map(([id, row]) => [id, plain(row)])), mine = new Map((shown as Json[]).map((row) => [row.id as string, plain(row)]));
                const off = [...new Set([...server.keys(), ...mine.keys()])].filter((id) => server.get(id) !== mine.get(id));
                if (off.length) this.wrong.push(`${name} ${root} ខុសពី Server ${off.length} ជួរ ៖ ${off[0]} បង្ហាញ ${mine.get(off[0])} ត្រូវ ${server.get(off[0])}`);
            }
        }
    }
    private judgePlaces() {
        for (const life of this.lives.values()) {
            if (life.back) this.wrong.push(`${life.code} ត្រឡប់មកវិញក្រោយលុបអចិន្ត្រៃយ៍`);
            if (!life.where && life.lost) this.wrong.push(`${life.code} បាត់ ៖ ចេញពីប្រវត្តិ តែមិនដល់ធុងសំរាម`);
        }
        const places = new Map<string, number>();
        for (const where of ['history', 'trash'] as const) for (const [, row] of this.rows(where)) for (const one of list(row.barcodes)) places.set(one.code, (places.get(one.code) || 0) + 1);
        for (const [code, count] of places) if (count > 1) this.wrong.push(`${code} នៅ ${count} កន្លែង`);
        for (const [id, row] of this.rows('trash')) if (this.now - row.deletedAt > (row.trashReason === 'returned' ? RETURNED_KEPT_MS : KEPT_MS) + 4 * HOUR) this.wrong.push(`${id} (${row.trashReason}) នៅក្នុងធុងសំរាម ${Math.round((this.now - row.deletedAt) / DAY)} ថ្ងៃ`);
        const locked = Object.keys(this.shop.raw('zoew_barcode_registry') || {}).filter((key) => !key.startsWith('__')).sort(), standing = [...places.keys()].sort();
        if (!same(locked, standing)) this.wrong.push(`សោ barcode លើស [${locked.filter((key) => !places.has(key))}] ខ្វះ [${standing.filter((key) => !locked.includes(key))}]`);
        for (const [id, row] of [...this.rows('trash'), ...this.rows('history')]) if (row.restoreClaim || row.restoreClaimId !== undefined || row.restoreClaimToken !== undefined) this.wrong.push(`${id} ការស្តារនៅពាក់កណ្តាល`);
    }
    private judgeMoney() {
        const { trace } = this.lab, all = [...this.lives.values()].filter((life) => this.counted(life)), months: Record<string, number[]> = {};
        for (const edit of this.edits) {
            const next = this.edits.find((one) => one.by === edit.by && one.from > edit.from), asked = (line: string) => line.includes(` ${edit.by} toast `) && line.includes('⏳ កំពុងផ្ទៀងផ្ទាត់ការកែប្រែ');
            const at = trace.findIndex((line, index) => index >= edit.from && (!next || index < next.from) && asked(line));
            if (at < 0) { edit.refused = true; continue; }
            const again = trace.findIndex((line, index) => index > at && asked(line));
            edit.saved = trace.slice(at, again < 0 ? undefined : again).some((line) => line.includes(` ${edit.by} toast `) && line.includes('✅ កែប្រែស្ថិតិ'));
        }
        for (const day of new Set([...[...this.lives.values()].map((life) => life.day), ...Object.keys(this.shop.raw(ROOTS.daily) || {})])) {
            const book = this.shop.raw(`${ROOTS.daily}/${day}`), got = [book?.codDollar || 0, book?.dodDollar || 0, book?.totalCount || 0].map(cents), mine = all.filter((life) => life.day === day);
            const base = [mine.reduce((sum, life) => sum + life.cod, 0), mine.reduce((sum, life) => sum + life.dod, 0), mine.length], edits = this.edits.filter((edit) => edit.day === day && !edit.refused);
            for (const edit of edits) if (edit.saved) { base[0] += edit.cod; base[1] += edit.dod; base[2] += edit.count; }
            // ការកែដែល App មិនដឹងលទ្ធផល (ចម្លើយបាត់) ៖ ចុះ ឬមិនចុះ សុទ្ធតែត្រឹមត្រូវ ⛔ មិនមែនពាក់កណ្តាល
            const unsure = edits.filter((edit) => !edit.saved), possible = Array.from({ length: 1 << unsure.length }, (_, mask) => unsure.reduce((sum, edit, bit) => mask >> bit & 1 ? [sum[0] + edit.cod, sum[1] + edit.dod, sum[2] + edit.count] : sum, base).map(cents));
            if (!possible.some((sum) => same(sum, got))) this.wrong.push(`លុយថ្ងៃ ${day} គឺ ${got} ត្រូវ ${base.map(cents)}`);
            months[day.slice(0, 7)] = (months[day.slice(0, 7)] || [0, 0, 0]).map((sum, index) => cents(sum + got[index]));
            const pickup = this.shop.raw(`${ROOTS.pickup}/${day}`), marked = Object.keys(pickup?.pickedUpBarcodes || {}).sort(), want = this.pickedOf(mine, marked), codes = want.map((life) => life.code).sort();
            if (!same(marked, codes) || (pickup?.packagesPickedUp || 0) !== want.length) this.wrong.push(`យករួចថ្ងៃ ${day} គឺ [${Object.keys(pickup?.pickedUpBarcodes || {})}] (${pickup?.packagesPickedUp || 0}) ត្រូវ [${codes}]`);
            const customers = new Set(want.map((life) => life.phone)).size;
            if (Object.keys(pickup?.pickedUpPhones || {}).length !== customers) this.wrong.push(`អតិថិជនថ្ងៃ ${day} គឺ ${Object.keys(pickup?.pickedUpPhones || {}).length} ត្រូវ ${customers}`);
        }
        for (const [month, sum] of Object.entries(months)) {
            const book = this.shop.raw(`${ROOTS.monthly}/${month}`);
            if (book && !same([book.codDollar || 0, book.dodDollar || 0, book.totalCount || 0].map(cents), sum)) this.wrong.push(`ខែ ${month} គឺ ${[book.codDollar, book.dodDollar, book.totalCount]} ផលបូកថ្ងៃ ${sum}`);
        }
        const book = this.leaves(this.shop.raw(ROOTS.collected)), must = all.filter((life) => life.closed && this.recentDays().has(dayOf(life.closedAt)) && !this.takenOver(life, book)).map((life) => `${dayOf(life.closedAt)} ${life.code} ${life.cod}/${life.dod}`).sort();
        if (!same(book, must)) this.wrong.push(`លុយតាមថ្ងៃយក លើស [${book.filter((leaf) => !must.includes(leaf))}] ខ្វះ [${must.filter((leaf) => !book.includes(leaf))}]`);
    }
    /** «យករួច» ៖ កូនសោមួយក្នុងមួយលេខ ➜ លេខដែលស្កេនម្តងទៀតក្នុងថ្ងៃតែមួយ (ក្រោយលុបអចិន្ត្រៃយ៍) ជារបស់កញ្ចប់ចុងក្រោយ · ខណៈវានៅបើក កូនសោចាស់នៅ ឬចេញ សុទ្ធតែត្រូវ។ */
    private pickedOf(lives: Life[], marked: string[]) {
        const newest = new Map<string, Life>(), closed = new Map<string, Life>();
        for (const life of [...this.lives.values()].sort((a, b) => a.birth - b.birth)) if (life.day === lives[0]?.day) { newest.set(life.code, life); if (life.closed && lives.includes(life)) closed.set(life.code, life); }
        return [...closed.values()].filter((life) => life.unsure || newest.get(life.code) !== life ? marked.includes(life.code) : !life.cleared);
    }
    /** លេខដដែលស្កេនម្តងទៀតមុន ឬក្នុងថ្ងៃយកដដែល ៖ កត់ត្រាមួយក្នុង `<ថ្ងៃ>/<លេខ>` ជារបស់កញ្ចប់ថ្មី។ */
    private takenOver(life: Life, book: string[]) {
        const day = dayOf(life.closedAt), next = [...this.lives.values()].filter((other) => other.code === life.code && other.birth > life.birth && dayOf(other.birth) <= day);
        return next.length > 0 && (next.some((other) => other.closed && dayOf(other.closedAt) === day) || !book.includes(`${day} ${life.code} ${life.cod}/${life.dod}`));
    }
    private recentDays() { return new Set(Array.from({ length: 6 }, (_, back) => dayOf(this.now - back * DAY))); }
    private leaves(book: Json) {
        const recent = this.recentDays();
        return Object.entries(book || {}).filter(([day]) => recent.has(day)).flatMap(([day, record]) => Object.entries(record as Json).map(([code, leaf]: Json) => `${day} ${code} ${leaf.c}/${leaf.d}`)).sort();
    }
    /** កំណត់ហេតុចប់ · មិនជាប់សោ · គ្មានព្យុះការហៅ · មិនសួរ ZTO លើកញ្ចប់ដដែលញឹក (សួរឡើងវិញលឿនបំផុតរាល់ 2 នាទី) · គ្មានសារព្រមានចំនួនខុស · គ្មាន error ដែលគ្មានអ្នកចាប់។ */
    private judgePhones() {
        const { trace } = this.lab, calls: Record<string, number> = {}, questions: Record<string, number[]> = {};
        for (const name of this.names) {
            const app = this.phones[name].app, cleanup = app.readCleanupJournal(), pickup = app.readPickupJournal(), state = app.firebaseState.fb?.recoveryState?.(app.firebaseState.db);
            if (cleanup.length || pickup.length) this.wrong.push(`${name} កំណត់ហេតុមិនចប់ ៖ cleanup ${cleanup.length} · pickup ${pickup.length}`);
            if (state?.blocked) this.wrong.push(`${name} ការសរសេរជាប់គាំង`);
        }
        for (const line of trace) {
            const call = /^(\d+) (\w+) #\d+ /.exec(line);
            if (call) { const minute = call[2] + '@' + Math.floor(+call[1] / MINUTE); calls[minute] = (calls[minute] || 0) + 1; }
            const ask = /^(\d+) (\w+) .*web zto-order-detail\?(?:barcode=(\w+)&status=1|\S*[?&]tracks=([^&\s]+))/.exec(line);
            for (const code of ask ? decodeURIComponent(ask[3] || ask[4]).split(',') : []) (questions[ask![2] + ' ' + code] ||= []).push(+ask![1]);
            if (/ threw /.test(line)) this.wrong.push('error គ្មានអ្នកចាប់ ៖ ' + line.slice(0, 160));
            // Firebase ផ្លាស់កញ្ចប់ពីរជំហាន ➜ ទូរស័ព្ទបិទនៅចន្លោះលើស 5 នាទី = App ប្រាប់លេខកញ្ចប់ (ពិត) · ការកែលុយ = កំហុសលាក់ លើ backend ទាំងពីរ
            if ((this.plan.backend === 'firebase' ? / toast .*🛠️ App បានជួសជុលលុយ/ : / toast .*(🛠️ App បានជួសជុលលុយ|App មិនកែដោយស្មានទេ)/).test(line)) this.wrong.push('លុយធ្លាប់ខុស (App ជួសជុល ឬរង់ចាំ) ៖ ' + line.slice(0, 200));
            const alarm = line.includes(' toast ') && /ថ្ងៃ (\d{4}-\d\d-\d\d) មិនត្រូវគ្នា (−?\d+)/.exec(line);
            if (alarm) {
                const at = +line.split(' ')[0], gap = this.gaps.reduce((last, [when, state]) => when <= at ? state : last, {} as Record<string, number>);
                if ((gap[alarm[1]] || 0) !== +alarm[2].replace('−', '-')) this.wrong.push('ការព្រមានចំនួនខុស ៖ ' + line.slice(0, 160));
            }
        }
        for (const [who, at] of Object.entries(questions)) {
            const often = Math.max(...at.map((from) => at.filter((one) => one >= from && one < from + 30 * MINUTE).length));
            if (often > 20) this.wrong.push(`សួរ ZTO លើកញ្ចប់ដដែល ${often} ដងក្នុង 30 នាទី ៖ ${who}`);
        }
        const busiest = Math.max(0, ...Object.values(calls));
        if (busiest > (this.plan.more ? 520 : 260)) this.wrong.push(`ហៅ Server ${busiest} ដងក្នុង 1 នាទី`);
    }
    /** របាយការណ៍ខែ · សង្ខេបមុខ · Export · «ចំណូលតាមថ្ងៃយក» លើទូរស័ព្ទមួយ ធៀបនឹងជួរឆៅ។ */
    private judgeScreens(name: string, app: Json) {
        const daily = this.shop.raw(ROOTS.daily) || {}, pickup = this.shop.raw(ROOTS.pickup) || {}, all = [...this.lives.values()], today = dayOf(this.now), say = (text: string) => this.wrong.push(name + ' ' + text);
        for (const month of new Set([...Object.keys(daily), ...Object.keys(pickup)].map((day) => day.slice(0, 7)))) {
            const report = app.buildMonthlyReport(month);
            if (!report.loaded || !report.totals.collectedMeasurable || !report.totals.pickupMeasurable) { say(`របាយការណ៍ ${month} វាស់មិនបាន`); continue; }
            let sum = 0;
            for (const row of report.days) {
                const book = daily[row.date] || {}, open = all.filter((life) => life.day === row.date && life.where && this.counted(life) && !life.closed), left = (value: number, key: 'cod' | 'dod') => cents(Math.max(0, cents(value || 0) - cents(open.reduce((total, life) => total + life[key], 0))));
                const want = [book.totalCount || 0, cents(book.codDollar || 0), cents(book.dodDollar || 0), left(book.codDollar, 'cod'), left(book.dodDollar, 'dod'), pickup[row.date]?.packagesPickedUp || 0, Object.keys(pickup[row.date]?.pickedUpPhones || {}).length];
                const got = [row.count, row.cod, row.dod, row.collectedCod, row.collectedDod, row.picked, row.customers];
                sum += want[3] + want[4];
                if (!same(got, want)) say(`របាយការណ៍ ${row.date} បង្ហាញ ${got} ត្រូវ ${want}`);
            }
            if (Math.abs(sum - report.totals.collectedTotal) > .005 || report.mismatch) say(`របាយការណ៍ ${month} សរុប ${report.totals.collectedTotal} ត្រូវ ${cents(sum)}`);
        }
        // «ជិតត្រឡប់» ៖ ចិន 10 ថ្ងៃ · វៀតណាម និងមិនស្គាល់ 7 ថ្ងៃ · ក្នុងស្រុកមិនកំណត់ ➜ បង្ហាញតែ 24 ម៉ោងចុងក្រោយ
        for (const ahead of [0, 5 * DAY + 7 * HOUR, 6.5 * DAY, 9.5 * DAY]) {
            const at = this.now + ahead, near = (row: Json, one: Json) => {
                const from = String(row.origins?.[one.code] || ''), kept = !from ? 7 * DAY : /taobao|guangzhou|ក្វាងចូវ/i.test(from) ? 10 * DAY : /shopee/i.test(from) ? 7 * DAY : Infinity;
                const age = at - Math.max(+row.createdAt || 0, +one.restoredAt || 0);
                return !one.isClosed && !one.ztoSignedAt && age + DAY > kept;
            };
            const want = this.rows('history').map(([id, row]) => `${id}:${list(row.barcodes).filter((one) => near(row, one)).length}`).filter((text) => !text.endsWith(':0')).sort();
            const got = (app.nearExpiryView(app.dataState.scanHistory, at, false).rows as Json[]).map((row) => `${row.key}:${row.count}`).sort();
            if (!same(got, want)) say(`«ជិតត្រឡប់» +${Math.round(ahead / DAY)} ថ្ងៃ បង្ហាញ [${got}] ត្រូវ [${want}]`);
        }
        if (!same(this.leaves(app.dataState.dailyCollectedData), this.leaves(this.shop.raw(ROOTS.collected)))) say('«ចំណូលតាមថ្ងៃយក» ខុសពី Server');
        for (const filter of ['all', 'today']) {
            app.uiState.currentFilterMode = filter;
            app.updateDailyScheduleStats(app.getFilteredDataByDate());
            const shown = app.viewState.dataSummary, mine = all.filter((life) => life.where === 'history' && (filter === 'all' || life.day === today)), open = mine.filter((life) => !life.closed);
            const days = Object.keys(daily).filter((day) => filter === 'all' || day === today), picks = Object.keys(pickup).filter((day) => filter === 'all' || day === today);
            const want = [open.length, days.reduce((sum, day) => sum + (daily[day].totalCount || 0), 0), picks.reduce((sum, day) => sum + Object.keys(pickup[day].pickedUpPhones || {}).length, 0), picks.reduce((sum, day) => sum + (pickup[day].packagesPickedUp || 0), 0),
                '$' + cents(open.reduce((sum, life) => sum + life.cod, 0)).toFixed(2), '$' + cents(open.reduce((sum, life) => sum + life.dod, 0)).toFixed(2)].map(String);
            const got = [shown.grandTotalCount, shown.todayTotalCount, shown.todayClosedCount, shown.todayPackagesPickedUpCount, shown.summaryCodDollar, shown.summaryDodDollar];
            if (!same(got, want) && (filter === 'all' || days.length && picks.length)) say(`សង្ខេប ${filter} បង្ហាញ ${got} ត្រូវ ${want}`);
            const rows = app.buildExportRows().map((row: Json) => `${row.barcode} ${row.phone} ${row.cod}/${row.dod} ${row.status} ${row.scanDate}`).sort(), wanted = mine.map((life) => `${life.code} ${life.phone} ${life.cod}/${life.dod} ${life.closed ? 'យកហើយ' : 'នៅសល់'} ${life.day}`).sort();
            if (!same(rows, wanted)) say(`Export ${filter} លើស [${rows.filter((row: string) => !wanted.includes(row))}] ខ្វះ [${wanted.filter((row) => !rows.includes(row))}]`);
        }
    }
    /** អ្វីដែល ZTO ដឹង ធៀបនឹងប្រវត្តិ ធុង ត្រា និងបារំលឹក។ */
    /** A1087 ៖ ZTO ត្រឡប់មុនកញ្ចប់ចូល App ហើយផ្ញើចេញក្រោយ ➜ ការផ្ញើចេញគឺភស្តុតាង ➜ កញ្ចប់ត្រូវចេញ (មិនរង់ចាំច្បាប់ 7 ថ្ងៃ)។ */
    private judgeZto() {
        const zto = this.zto!, last = (code: string, kind: string) => Math.max(0, ...zto.parcels.get(code)!.scans.filter((scan) => scan.kind === kind && scan.at <= this.now).map((scan) => scan.at));
        const signs = (code: string) => zto.parcels.get(code)!.scans.filter((scan) => scan.kind === 'sign'), byStaff = new Set(this.done.filter((line) => / (close|toggle) /.test(line)).map((line) => line.split(' ')[2])), toggled = this.done.some((line) => line.includes(' toggle '));
        // កញ្ចប់មកដល់ម្តង ➜ App ផ្ញើស្កេន Sign យ៉ាងច្រើនម្តង ទោះខ្សែដាច់ App បិទ ឬទូរស័ព្ទពីរ
        for (const [code, { scans }] of zto.parcels) {
            const turns = zto.sentScans.filter((sent) => sent.code === code && sent.kind === 'sign').map((sent) => scans.filter((scan) => scan.kind === 'arrive' && Math.floor(scan.at / 1000) * 1000 <= sent.at).length);
            if (new Set(turns).size !== turns.length) this.wrong.push(`${code} ត្រូវ Sign ច្រើនដងក្នុង ZTO`);
        }
        for (const where of ['history', 'trash'] as const) for (const [, row] of this.rows(where)) for (const one of list(row.barcodes)) {
            if (!zto.parcels.has(one.code)) continue;
            const basis = Math.max(+one.restoredAt || 0, +row.restoredAt || 0), signed = zto.signedAt(one.code), home = last(one.code, 'return'), entered = Math.max(+one.createdAt || 0, basis), back = home && home >= last(one.code, 'arrive') && Math.floor(home / 1000) * 1000 >= entered ? home : Math.max(home, last(one.code, 'send')), stamp = Math.max(+one.ztoReturnedAt || 0, +one.ztoSentOutAt || 0, +one.ztoMisplacedAt || 0);
            const seen = signed && signed >= basis, gone = !signed && back > 0 && back >= last(one.code, 'arrive') && Math.floor(back / 1000) * 1000 >= entered, say = (text: string) => this.wrong.push(`${one.code} ${where} ${row.trashReason || ''} ៖ ${text}`);
            if (where === 'history' && !one.isClosed && seen) say('ZTO Sign រួច តែនៅបើក');
            if (where === 'history' && !one.isClosed && gone) say('ZTO ត្រឡប់រួច តែនៅបើក');
            if (one.ztoSignedAt && !signs(one.code).length) say('មានត្រា Sign ដែល ZTO គ្មាន');
            if (one.ztoSignedAt && one.ztoSignedExact === true && !signs(one.code).some((scan) => Math.abs(Math.floor(scan.at / 1000) * 1000 - one.ztoSignedAt) < 1000)) say('ពេល Sign ខុសពី ZTO');
            if (one.isClosed && !byStaff.has(one.code) && !toggled && !signs(one.code).length) say('បិទដោយគ្មានអ្នកបិទ');
            if (where === 'trash' && row.trashReason === 'pickup' && this.mode === 'palm' && !signs(one.code).length && !this.ztoLeft(row.deletedAt)) say('Palm Cleanup មុន Sign');
            // App សួរ ZTO អំពីកញ្ចប់ក្នុងធុងដែលចូលក្នុង 30 ថ្ងៃចុងក្រោយប៉ុណ្ណោះ (`ZTO_SIGNED_SWEEP_MAX_DAYS`)
            if (where === 'trash' && row.trashReason === 'returned' && gone && !stamp && back - entered < 30 * DAY && row.deletedAt - back < 7 * DAY) say('ត្រឡប់ តែគ្មានត្រា');
            if (where === 'trash' && one.ztoSignedAt && row.restoreBlocked !== true) say('Sign រួច តែនៅស្តារបាន');
            if (where === 'trash' && row.trashReason === 'returned' && seen && signed >= entered && signed < row.deletedAt - 30 * MINUTE && this.ztoClear(row.deletedAt)) say('ដកលុយក្រោយ ZTO Sign');
            if (where === 'history' && one.isClosed && one.closedAt && this.now - one.closedAt > 4 * HOUR && (this.mode === 'cookie' || seen)) say('បិទយូរហើយ តែមិន Cleanup');
        }
        for (const name of this.names) {
            const app = this.phones[name].app, waiting = new Set(app.ztoStatusPendingList().map((entry: Json) => String(entry.code)));
            for (const [, row] of this.rows('history')) for (const one of list(row.barcodes)) if (one.isClosed && zto.parcels.has(one.code) && waiting.has(one.code) && zto.signedAt(one.code) >= Math.max(1, +one.restoredAt || 0, +row.restoredAt || 0)) this.wrong.push(`${name} បារំលឹកកញ្ចប់ដែល Sign រួច ${one.code}`);
        }
    }
    private judgeOtherShop() {
        const other = this.lab.shop('b'), rows = (shop: Shop) => [ROOTS.history, ROOTS.trash].flatMap((root) => list(shop.raw(root))), codesOf = (row: Json) => list(row.barcodes).map((one) => one.code as string), codes = (shop: Shop) => rows(shop).flatMap(codesOf);
        const strayed = codes(this.shop).filter((code) => code.startsWith('QB')), leaked = codes(other).filter((code) => !code.startsWith('QB'));
        if (strayed.length || leaked.length) this.wrong.push(`ហាងលាយគ្នា ៖ a [${strayed}] b [${leaked}]`);
        const count = rows(other).filter((row) => !LEFT_SHOP.test(row.trashReason || '')).flatMap(codesOf).length, sum = list(other.raw(ROOTS.daily)).reduce((total, book) => [total[0] + (book.codDollar || 0), total[1] + (book.dodDollar || 0), total[2] + (book.totalCount || 0)], [0, 0, 0]);
        if (!same(sum, [3 * count, count, count])) this.wrong.push(`លុយហាង b គឺ ${sum} ត្រូវ ${[3 * count, count, count]}`);
    }
}
