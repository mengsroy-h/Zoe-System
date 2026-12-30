import type vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { type Backend, type Device, type FaultKind, LAB_DAY, ROOTS, type ShopLab, bundleApp } from './shop-lab';
import { type Prepared, ROW, TASKS, fromScene, prepareScene, scanIn } from './shop-scenes';

/**
 * ទូរស័ព្ទ A ដាច់ (ខូច · បាត់) នៅគ្រប់ការហៅ Server នៃការងារលុយនីមួយៗ ហើយមិនបើកវិញទៀតទេ។ ទូរស័ព្ទ B នៅបើក។
 * ⛔ ក្រោយ B បើកបន្តិច ៖ គ្មានកញ្ចប់បាត់ ឬស្ទួន · លុយថ្ងៃ = លុយខែ = លុយដែលកញ្ចប់ និងការកែដោយដៃបញ្ជាក់ (មិនបូក មិនដកស្ទួន) · «យករួច» ត្រូវនឹងកញ្ចប់។
 */
type Json = any;
type App = Device['app'];
export const MINUTE = 60_000;
export type MoneyWork = { task?: keyof typeof TASKS; scene: string; run: (app: App) => unknown; ready?: (lab: ShopLab) => void };

const field = (app: App, name: string, value: string) => app.refTo(name)({ value, focus() {}, isConnected: true });
export const adjustStats = (app: App) => {
    const inputs = { manualDateInput: LAB_DAY, manualCodChangeInput: '4', manualDodChangeInput: '1', manualCountChangeInput: '2' };
    for (const name of Object.keys(inputs)) field(app, name, '');
    app.openManualAdjustModal();
    for (const [name, value] of Object.entries(inputs)) field(app, name, value);
    return app.submitManualAdjustment();
};
const editPrice = (app: App) => {
    for (const name of ['editBcCodInput', 'editBcDodInput']) field(app, name, '');
    app.openEditBarcodePriceModal(ROW, 'C1');
    field(app, 'editBcCodInput', '12'); field(app, 'editBcDodInput', '4');
    return app.saveEditedBarcodePrice();
};
const topTrash = (app: App) => app.dataState.deletedItems[0]?.id;
const restoreTop = (app: App) => { app.uiState.pendingRestoreId = topTrash(app); return app.executeRestoreItem(); };
const purgeTop = (app: App) => { app.uiState.pendingPermanentDeleteId = topTrash(app); return app.executePermanentDelete(); };
const fromSheet = (lab: ShopLab) => { const at = `${ROOTS.history}/${ROW}/barcodes`; for (const slot of Object.keys(lab.shop().raw(at))) lab.shop().seed(`${at}/${slot}/src`, 'sheet'); };
const OPEN = 'barcode មួយក្នុងចំណោមពីរ', CLOSED = 'barcode ដែលយករួច';

export const MONEY_WORK: Record<string, MoneyWork> = {
    'ដក': { scene: OPEN, run: (app) => app.removeSingleBarcode(ROW, 'C1') },
    'ដកកញ្ចប់យករួច': { scene: CLOSED, run: (app) => app.removeSingleBarcode(ROW, 'C1') },
    'លុប': { scene: CLOSED, run: (app) => app.deleteSingleItem(ROW) },
    'លុបទាំងអស់': { scene: CLOSED, run: (app) => app.clearHistory() },
    'ត្រឡប់មួយ': { scene: OPEN, run: (app) => app.claimAndCleanupItem(ROW, 'abandon', { codes: ['C1'] }) },
    'ត្រឡប់ទាំងអស់': { scene: OPEN, run: (app) => app.claimAndCleanupItem(ROW, 'abandon', { codes: ['C1', 'C2'] }) },
    'កែតម្លៃ': { scene: CLOSED, run: editPrice, ready: fromSheet },
    'កែស្ថិតិដោយដៃ': { scene: CLOSED, run: adjustStats },
    'យក': { scene: OPEN, run: (app) => app.applyBarcodeCloseChange(ROW, 'C1', true, { showModal: false }) },
    'បើកវិញ': { scene: CLOSED, run: (app) => app.applyBarcodeCloseChange(ROW, 'C1', false, { showModal: false }) },
    'យកទាំងជួរ': { scene: OPEN, run: (app) => app.toggleCloseStatus(ROW) },
    'ស្តារកញ្ចប់ដក': { task: 'restore', scene: 'ដក barcode មួយ', run: restoreTop },
    'ស្តារកញ្ចប់ដកដែលយករួច': { task: 'restore', scene: 'ដក barcode ដែលយករួច', run: restoreTop },
    'ស្តារកញ្ចប់ចុងក្រោយ': { task: 'restore', scene: 'ដក barcode ចុងក្រោយ', run: restoreTop },
    'ស្តារកញ្ចប់លុប': { task: 'restore', scene: 'លុបកញ្ចប់ដែលយករួច', run: restoreTop },
    'លុបជាអចិន្ត្រៃយ៍កញ្ចប់ដក': { task: 'restore', scene: 'ដក barcode មួយ', run: purgeTop },
    'លុបជាអចិន្ត្រៃយ៍កញ្ចប់លុប': { task: 'restore', scene: 'លុបកញ្ចប់ដែលយករួច', run: purgeTop },
    'ស្កេនអតិថិជនថ្មី': { task: 'scan', scene: 'អតិថិជនថ្មី', run: (app) => scanIn(app, 'C3', '0960003333') },
    'ស្កេនអតិថិជនចាស់': { task: 'scan', scene: 'អតិថិជនមានកញ្ចប់រួច', run: (app) => scanIn(app, 'C3', '0960001111') }
};

const cents = (value: number) => Math.round(value * 100) / 100;
const list = (record: Json) => Object.values(record || {}) as Json[];
const DEDUCTED = ['remove', 'returned'];

/** កញ្ចប់ក្នុងជួរ លើកលែងតែកញ្ចប់ដែលការស្តារនៅពាក់កណ្តាល (ប្រភពក្នុងធុងសំរាមនៅកាន់លុយ ➜ ⏳🔄 បញ្ចប់វា)។ */
const settledOf = (shop: Json, row: Json): Json[] => {
    const source = row.restoreClaimId ? shop.raw(`${ROOTS.trash}/${row.restoreClaimId}`) : null, half = list(source?.barcodes).map((barcode) => barcode.code);
    return list(row.barcodes).filter((barcode) => !half.includes(barcode.code));
};

/** លុយដែលទិន្នន័យបញ្ជាក់ ៖ កញ្ចប់ក្នុងបញ្ជី + ក្នុងធុងសំរាមដែលមិនត្រូវដក + ការកែដោយដៃ + កញ្ចប់លុបជាអចិន្ត្រៃយ៍ (លុយនៅ)។ */
export function evidenceOf(lab: ShopLab, purged: Json[] = []) {
    const shop = lab.shop(), sum = [0, 0, 0];
    const add = (barcode: Json, sign = 1) => { sum[0] += sign * Number(barcode.cod || 0); sum[1] += sign * Number(barcode.dod || 0); sum[2] += sign; };
    for (const row of list(shop.raw(ROOTS.history))) for (const barcode of settledOf(shop, row)) add(barcode);
    for (const row of list(shop.raw(ROOTS.trash))) if (!DEDUCTED.includes(row.trashReason)) for (const barcode of list(row.barcodes)) add(barcode);
    for (const barcode of purged) add(barcode);
    for (const [id, note] of Object.entries((shop.raw(`${ROOTS.daily}/${LAB_DAY}/ded`) || {}) as Record<string, Json>)) if (id.startsWith('man_')) {
        const sign = note.back ? 1 : -1;
        sum[0] += sign * note.cod; sum[1] += sign * note.dod; sum[2] += sign * note.count;
    }
    return sum.map(cents);
}

/** កំហុសដែលឃើញក្នុងហាង (បញ្ជីទទេ = ស្អាត)។ `offset` = លុយក្នុងថ្ងៃដែលគ្មានកញ្ចប់ក្នុងឆាក។ */
export function moneyFaults(lab: ShopLab, offset: number[], purgeable: Json[] = []) {
    const shop = lab.shop(), books = lab.books(), faults: string[] = [], held = [...list(shop.raw(ROOTS.history)).flatMap((row) => settledOf(shop, row)).map((barcode) => barcode.code), ...books.trash];
    const keys = Object.keys(shop.raw('zoew_barcode_registry') || {});
    const lost = keys.filter((code) => !held.includes(code)), twice = held.filter((code, i) => held.indexOf(code) !== i), free = held.filter((code) => !keys.includes(code));
    if (lost.length) faults.push('កញ្ចប់បាត់ ' + lost);
    if (twice.length) faults.push('កញ្ចប់ស្ទួន ' + twice);
    if (free.length) faults.push('កញ្ចប់គ្មានសោ ' + free);
    const purged = purgeable.filter((barcode) => !held.includes(barcode.code));
    const want = evidenceOf(lab, purged).map((value, i) => cents(value + offset[i]));
    if (String(books.daily) !== String(want)) faults.push(`ថ្ងៃ ${books.daily} ត្រូវជា ${want}`);
    if (String(books.monthly) !== String(want)) faults.push(`ខែ ${books.monthly} ត្រូវជា ${want}`);
    const closed = [...list(shop.raw(ROOTS.history)).flatMap((row) => settledOf(shop, row)), ...list(shop.raw(ROOTS.trash)).filter((row) => !DEDUCTED.includes(row.trashReason)).flatMap((row) => list(row.barcodes))]
        .filter((barcode) => barcode.isClosed).map((barcode) => barcode.code);
    const picked = [...closed, ...purged.filter((barcode) => barcode.isClosed).map((barcode) => barcode.code)].sort();
    if (String([...books.pickup].sort()) !== String(picked) || books.picked !== picked.length) faults.push(`យករួច ${books.picked}/${books.pickup} ត្រូវជា ${picked}`);
    return faults;
}

const keptInTrash = (scene: Prepared) => list(scene.lab.shop().raw(ROOTS.trash)).filter((row) => !DEDUCTED.includes(row.trashReason)).flatMap((row) => list(row.barcodes));

/** លុយក្នុងថ្ងៃ និងខែ = លុយដែលកញ្ចប់បញ្ជាក់ (ដូចហាងពិត) ➜ ការជួសជុលខ្លួនឯងរបស់ App ដើរពិត។ */
export function balanceBooks(lab: ShopLab, purged: Json[] = []) {
    const shop = lab.shop(), [codDollar, dodDollar, totalCount] = evidenceOf(lab, purged), month = LAB_DAY.slice(0, 7);
    shop.seed(`${ROOTS.daily}/${LAB_DAY}`, { ...shop.raw(`${ROOTS.daily}/${LAB_DAY}`), codDollar, dodDollar, totalCount });
    shop.seed(`${ROOTS.monthly}/${month}`, { ...shop.raw(`${ROOTS.monthly}/${month}`), codDollar, dodDollar, totalCount });
}
export const repairsOf = (lab: ShopLab) => [...Object.keys(lab.shop().raw(`${ROOTS.daily}/${LAB_DAY}/ded`) || {}).filter((id) => id.startsWith('fix_')), ...lab.trace.filter((line) => / toast .*(🛠️|⚠️ លុយថ្ងៃ|មិនត្រូវគ្នា)/.test(line))];

/** ជីវិតក្រោយការដាច់របស់ A ➜ គ្រប់ផ្លូវត្រូវបូក ឬដកម្តងគត់ (`moneyLives`)។ `faults` ត្រូវទទេ · `repairs` = App ត្រូវជួសជុល (ត្រូវទទេដែរ)។ */
type Lived = { lab: ShopLab; a: Device; b: Device; work: MoneyWork; purged: Json[] };
export type Life = { how: FaultKind[]; downMs?: number; skew?: number; meanwhile?: boolean; after?: (one: Lived) => Promise<unknown> };
const HOUR = 60 * MINUTE;
const gone = ({ lab, purged }: Lived) => { for (const row of list(lab.shop().raw(ROOTS.trash))) if (!DEDUCTED.includes(row.trashReason)) purged.push(...list(row.barcodes).filter((barcode) => !purged.some((known) => known.code === barcode.code))); };
const back = (ms: number) => async (one: Lived) => { await one.lab.run(ms); one.a = await one.lab.reopen(one.a); };
const CLOSES: FaultKind[] = ['close-before', 'close-after'], CUTS: FaultKind[] = ['cut-before', 'cut-after'];
export const LIVES: Record<string, Life> = {
    'A មិនបើកវិញ': { how: CLOSES },
    'A បើកវិញ 2 នាទី': { how: CLOSES, after: back(2 * MINUTE) },
    'A បើកវិញ 12 នាទី': { how: CLOSES, after: back(12 * MINUTE) },
    'A បើកវិញ 3 ម៉ោង': { how: CLOSES, after: back(3 * HOUR) },
    'ដាច់អ៊ីនធឺណិត 4 វិនាទី': { how: CUTS, downMs: 4000 },
    'ដាច់អ៊ីនធឺណិត 1 នាទី': { how: CUTS, downMs: MINUTE },
    'ដាច់អ៊ីនធឺណិត 12 នាទី': { how: CUTS, downMs: 12 * MINUTE },
    'B ធ្វើដដែលព្រមគ្នា': { how: ['meanwhile'], meanwhile: true },
    'A មិនបើកវិញ · B ធ្វើដដែលម្តងទៀត': { how: CLOSES, after: async ({ lab, b, work }) => { await lab.run(20_000); await lab.finish(b.start('B', work.run)); } },
    'A បើកវិញ 12 នាទី · B ធ្វើដដែលមុន': { how: CLOSES, after: async (one) => { await one.lab.run(20_000); await one.lab.finish(one.b.start('B', one.work.run)); await back(12 * MINUTE)(one); } },
    'A បើកវិញ 12 នាទី · B ស្តារមុន': { how: CLOSES, after: async (one) => { await one.lab.run(7 * MINUTE); await one.lab.finish(one.b.start('B', restoreTop)); await one.lab.run(5 * MINUTE); one.a = await one.lab.reopen(one.a); } },
    'A បើកវិញ 12 នាទី · B លុបជាអចិន្ត្រៃយ៍មុន': { how: CLOSES, after: async (one) => { await one.lab.run(7 * MINUTE); gone(one); await one.lab.finish(one.b.start('B', purgeTop)); await one.lab.run(5 * MINUTE); one.a = await one.lab.reopen(one.a); } },
    'នាឡិកា A លឿន 26 ម៉ោង · បើកវិញ 12 នាទី': { how: CLOSES, skew: 26 * HOUR, after: back(12 * MINUTE) },
    'នាឡិកា A យឺត 9 ម៉ោង · ដាច់ 1 នាទី': { how: CUTS, skew: -9 * HOUR, downMs: MINUTE }
};

/** ការងារលុយ `title` ដាច់នៅការហៅ `first`, `first + every` … រួច `life` ➜ បញ្ជីករណីខុស និងចំនួនករណី។ */
export async function moneyLives(backend: Backend, title: string, life: Life, script: vm.Script, tune: (lab: ShopLab) => void = () => {}, every = 1, first = 1) {
    const work = MONEY_WORK[title], scene = await prepareScene(backend, TASKS[work.task || 'remove'], work.scene, script);
    const wrong: string[] = [], repairs: string[] = [];
    let cuts = 0;
    for (const how of life.how) for (let call = first; call < 60; call += every) {
        const lab = fromScene(scene, script, call);
        balanceBooks(lab);
        tune(lab);
        work.ready?.(lab);
        if (life.skew) lab.wallSkew.set('A', life.skew);
        const one: Lived = { lab, a: await lab.open('A'), b: await lab.open('B'), work, purged: keptInTrash(scene) };
        for (const phone of [one.a, one.b]) phone.disk.set('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/LAB/exec' }));
        await lab.run(70_000);
        lab.downMs = life.downMs || 4000;
        let other: { done: boolean; device: Device } | null = null;
        lab.faults = [{ device: 'A', call, how, ...(life.meanwhile ? { meanwhile: () => { other = one.b.start('B', work.run); } } : {}) }];
        const job = one.a.start(title, work.run);
        await lab.run(8000);
        const hit = lab.faults[0].hit;
        if (hit) {
            cuts++;
            if (life.after) await life.after(one);
            else if (!how.startsWith('close')) { await lab.finish(job); if (other) await lab.finish(other); }
            await lab.run(20 * MINUTE + (life.downMs || 0));
            const faults = moneyFaults(lab, [0, 0, 0], one.purged), left = [one.a, one.b].flatMap((phone) => (phone.dead ? [] : [...phone.app.readCleanupJournal(), ...phone.app.readPickupJournal()]));
            if (left.length) faults.push('កំណត់ត្រានៅសល់ ' + left.map((entry: Json) => entry.stage || entry.phase));
            if (faults.length) wrong.push(`${how} ${call} ៖ ${faults.join(' · ')}`);
            const fixed = repairsOf(lab);
            if (fixed.length) repairs.push(`${how} ${call} ៖ ${fixed.join(' · ')}`);
        }
        lab.close();
        if (!hit) break;
    }
    return { cuts, wrong, repairs };
}

const LONG = 120_000;
/** ការងារដែលនៅពីរជំហាន (ចេញពីបញ្ជី រួចចូលធុង) លើ Firebase និង Server មុន A1072 ➜ ចំនួនករណីដែលកញ្ចប់បាត់ បើទូរស័ព្ទមិនដែលបើកវិញ។ */
const TWO_STEPS = ['ដក', 'ដកកញ្ចប់យករួច', 'លុប', 'ត្រឡប់មួយ', 'ត្រឡប់ទាំងអស់'];
const SCANS = ['ស្កេនអតិថិជនថ្មី', 'ស្កេនអតិថិជនចាស់'];

/** ទូរស័ព្ទដាច់នៅគ្រប់ចំណុច ហើយមិនដែលបើកវិញ។ */
export function lonePhones(backend: Backend, oldServer = false) {
    const script = bundleApp(), paired = backend === 'supabase' && !oldServer;
    const titles = Object.keys(MONEY_WORK).filter((title) => !oldServer || TWO_STEPS.includes(title) || title === 'កែស្ថិតិដោយដៃ');
    describe(`${backend}${oldServer ? ' មុន A1072' : ''} · ទូរស័ព្ទដាច់កណ្តាលការងារលុយ ហើយមិនបើកវិញ`, () => {
        it.each(titles)('%s ➜ កញ្ចប់នៅកន្លែងតែមួយ លុយម្តងគត់', async (title) => {
            const { cuts, wrong, repairs } = await moneyLives(backend, title, LIVES['A មិនបើកវិញ'], script, (lab) => { lab.refusesPairs = oldServer; });
            expect(cuts).toBeGreaterThan(1);
            if (!paired && TWO_STEPS.includes(title)) {
                expect(wrong.filter((line) => !line.includes('កញ្ចប់បាត់'))).toEqual([]);
                expect([wrong.length > 0, repairs.length]).toEqual([true, wrong.length]);
                expect(repairs.filter((line) => !/C1.* មិនមានក្នុងបញ្ជី និងធុងសំរាម/.test(line) || !line.includes('App មិនកែដោយស្មានទេ')), 'App ប្រាប់លេខកញ្ចប់ មិនកែដោយស្មាន').toEqual([]);
                return;
            }
            if (backend === 'firebase' && SCANS.includes(title)) {
                expect([wrong.length, repairs]).toEqual([title === SCANS[0] ? 30 : 28, []]);
                return;
            }
            if (oldServer) { expect([wrong.filter((line) => !/ខែ|ថ្ងៃ/.test(line)), repairs.length <= wrong.length + 4]).toEqual([[], true]); return; }
            expect([wrong, repairs]).toEqual([[], []]);
        }, LONG);
    });
}

/** ទូរស័ព្ទបើកវិញ · អ៊ីនធឺណិតដាច់ · ទូរស័ព្ទពីរព្រមគ្នា · នាឡិកាខុស ➜ បូក ឬដកម្តងគត់ជានិច្ច។ CI ដាច់រៀងរាល់ 8 ការហៅ (ប្តូរចំណុចតាមការងារ និងជីវិត) · `MONEY_LIVES_EVERY=1` ➜ គ្រប់ការហៅ។ */
export function moneyLivesSuite(backend: Backend, part: number, of: number) {
    const script = bundleApp(), every = Number(process.env.MONEY_LIVES_EVERY || 8);
    const lives = Object.keys(LIVES).filter((life) => life !== 'A មិនបើកវិញ' && (backend === 'supabase' || life !== 'A មិនបើកវិញ · B ធ្វើដដែលម្តងទៀត'));
    describe.each(lives.filter((_life, i) => i % of === part))(`${backend} · %s`, (life) => {
        it.each(Object.keys(MONEY_WORK))('%s ➜ កញ្ចប់នៅកន្លែងតែមួយ លុយម្តងគត់', async (title) => {
            const first = 1 + (lives.indexOf(life) + Object.keys(MONEY_WORK).indexOf(title)) % every;
            const few = await moneyLives(backend, title, LIVES[life], script, undefined, every, first), { cuts, wrong, repairs } = few.cuts ? few : await moneyLives(backend, title, LIVES[life], script);
            expect(cuts).toBeGreaterThan(0);
            expect(wrong).toEqual([]);
            if (backend === 'supabase') expect(repairs, 'App មិនចាំបាច់ជួសជុល').toEqual([]);
            else expect(repairs.filter((line) => line.includes('fix_') || line.includes('🛠️')), 'App មិនកែដោយស្មាន').toEqual([]);
        }, LONG);
    });
}
