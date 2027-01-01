/**
 * ការដក · លុប · សម្អាត ដែលដាច់កណ្តាលទី នៅ «គ្រប់» ការហៅ server ៖ ទូរស័ព្ទ A បិទ ឬដាច់បណ្តាញ · ទូរស័ព្ទ B បន្តការងារលើកញ្ចប់ដដែល
 * (ដក · ស្តារ · ដកម្តងទៀត · លុបជាអចិន្ត្រៃយ៍ · ទុកហួស 31 ថ្ងៃ) · រួច A ត្រឡប់មកវិញ
 *   ➜ លុយដកម្តងគត់ · barcode នៅកន្លែងតែមួយ · «យករួច» និង «ប្រមូលបាន» ត្រូវ · ⛔ គ្មានកំណត់ត្រាណាមួយនៅរង់ចាំជារៀងរហូត។
 * ចម្លើយត្រូវគិតពីប្រវត្តិការងាររបស់មនុស្ស និងកញ្ចប់លើ Server ដោយផ្ទាល់ មិនហៅកូដ App។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, type FaultKind, LAB_NOW, ROOTS, type ShopLab, bundleApp } from './shop-lab';
import { type Prepared, ROW, TASKS, fromScene, prepareScene } from './shop-scenes';
import { pickupShown, pickupTruth } from './shop-pickup-truth';

type Json = any;
type App = Device['app'];
type Step = 'back' | 'work' | 'purge' | 'restore' | 'age';
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, LONG = 300_000, CODES = ['C1', 'C2'];
const PRICES: Record<string, [number, number]> = { C1: [7, 2], C2: [3, 0] };
const OPEN = 'barcode មួយក្នុងចំណោមពីរ', CLOSED = 'barcode ដែលយករួច';
const WORK: Record<string, { scene: string; run: (app: App) => unknown }> = {
    'ដក barcode': { scene: OPEN, run: (app) => app.removeSingleBarcode(ROW, 'C1') },
    'ដក barcode ដែលយករួច': { scene: CLOSED, run: (app) => app.removeSingleBarcode(ROW, 'C1') },
    'លុបកញ្ចប់ដែលយករួចមួយ': { scene: CLOSED, run: (app) => app.deleteSingleItem(ROW) },
    'ត្រឡប់តាម ZTO': { scene: OPEN, run: (app) => app.claimAndCleanupItem(ROW, 'abandon', { codes: CODES }) }
};
/** ការងាររបស់ B ៖ មុន A ត្រឡប់បើអាច · បើ Server កំពុងកាន់កញ្ចប់នោះឲ្យ A ធ្វើបន្តក្រោយ A ត្រឡប់ ➜ ត្រូវតែធ្វើបាន។ */
const LIVES: Record<string, Step[]> = {
    'B ធ្វើដដែល': ['work'], 'B លុបជាអចិន្ត្រៃយ៍': ['work', 'purge'], 'B ស្តារ': ['work', 'restore'], 'B ស្តារ រួចធ្វើម្តងទៀត': ['work', 'restore', 'work'],
    'A ត្រឡប់មុន រួច B លុបជាអចិន្ត្រៃយ៍': ['back', 'work', 'purge'], 'ទុកហួស 31 ថ្ងៃ': ['work', 'age']
};
const HOW: FaultKind[] = ['close-before', 'close-after', 'cut-before', 'cut-after'];
const valuesOf = (record: unknown) => Object.values(record || {}) as Json[];

/** barcode ពីការស្កេនបច្ចុប្បន្ន ៖ `scanIntent` · សោ v2 ក្នុងបញ្ជីលេខ · កំណត់ត្រាស្កេនដែលចប់ ➜ ការលុបចោលផ្ទៀងទាំងបី។ */
function scanned(lab: ShopLab, scope: string) {
    const row = lab.shop().raw(`${ROOTS.history}/${ROW}`);
    valuesOf(row?.barcodes).forEach((barcode, slot) => {
        const hex = barcode.code.toLowerCase().padEnd(32, '0'), intent = 'scan_' + hex, birth = barcode.createdAt;
        lab.shop().seed(`${ROOTS.history}/${ROW}/barcodes/${slot}/scanIntent`, intent);
        lab.shop().seed('zoew_barcode_registry/' + barcode.code, { v: 2, intent, actorUid: 'u1', birth });
        lab.shop().seed('zoew_scan_operations/' + intent, { v: 2, id: intent, actorUid: 'u1', scope, code: barcode.code, registryKey: barcode.code, birth, scanDate: row.scanDate, month: row.scanDate.slice(0, 7),
            cod: barcode.cod, dod: barcode.dod, count: 1, monthToken: 'op_m' + hex, phase: 'committed', targetId: ROW, payloadHash: hex.repeat(2), phone: row.phone, locker: barcode.locker || 'គ្មាន', closedAt: 0 });
    });
}

/** ការងារបីក្រុម ➜ ឯកសារតេស្តបីក្នុង backend មួយ ដើម្បីរត់ស្របគ្នា។ */
export const REMOVE = Object.keys(WORK).slice(0, 1), REMOVE_PICKED = Object.keys(WORK).slice(1, 2), CLEAR = Object.keys(WORK).slice(2);

export function interruptedWorkEnds(backend: Backend, titles: string[], script = bundleApp()) {
    const scenes = new Map<string, Prepared>();
    let lab: ShopLab;
    afterEach(() => lab?.close());

    /** ការដាច់មួយ + ជីវិតបន្តមួយ ➜ បញ្ជីអ្វីដែលខុស (`null` ៖ ការងារចប់មុនដល់ការហៅនោះ)។ */
    const live = async (title: string, how: FaultKind, call: number, steps: Step[]) => {
        const work = WORK[title], cut = how.startsWith('cut'), wrong: string[] = [], reasons = new Map<string, string>();
        if (!scenes.has(work.scene)) scenes.set(work.scene, await prepareScene(backend, TASKS.remove, work.scene, script));
        lab = fromScene(scenes.get(work.scene)!, script, call);
        let a = await lab.open('A'), home = false;
        if (call % 2) scanned(lab, a.app.liveShopScope());
        const b = await lab.open('B');
        lab.downMs = cut ? 90 * DAY : 4000;
        lab.faults = [{ device: 'A', call, how }];
        a.start('A', work.run);
        await lab.run(3000);
        if (!lab.faults[0].hit) return null;
        const trash = () => valuesOf(lab.shop().raw(ROOTS.trash)), holds = (row: Json, code: string) => valuesOf(row.barcodes).some((barcode) => barcode.code === code);
        const copy = () => trash().find((row) => holds(row, 'C1'))?.id, inHistory = () => valuesOf(lab.shop().raw(ROOTS.history)).some((row) => holds(row, 'C1'));
        const look = () => trash().forEach((row) => valuesOf(row.barcodes).forEach((barcode) => reasons.set(barcode.code, row.trashReason)));
        const wait = async (ms: number) => { for (let left = ms; left > 0; left -= MINUTE) { await lab.run(Math.min(left, MINUTE)); look(); } };
        const comeBack = async () => {
            if (home) return;
            home = true;
            if (cut) { lab.downMs = 1500; a.raise(); } else a = await lab.reopen(a);
            await wait(16 * MINUTE);
        };
        const tasks: Record<Step, { done: () => boolean; run: () => Promise<unknown> }> = {
            back: { done: () => home, run: comeBack },
            work: { done: () => !!copy() && !inHistory(), run: () => lab.finish(b.start('B', work.run)) },
            purge: { done: () => !copy() && !inHistory(), run: async () => { const id = copy(); if (id) await lab.finish(b.purge(id)); } },
            restore: { done: () => !copy() && inHistory(), run: async () => { const id = copy(); if (id) await lab.finish(b.restore(id)); } },
            age: { done: () => !copy() && !inHistory(), run: async () => { lab.now += 31 * DAY; await wait(3 * MINUTE); } }
        };
        const doing = async (step: Step) => {
            for (let turn = 0; turn < 3 && !tasks[step].done(); turn++) {
                if (turn === 2) { lab.now += 25 * HOUR; await wait(1.5 * MINUTE); }
                look();
                await tasks[step].run();
                await wait(turn ? 2.5 * MINUTE : MINUTE / 4);
            }
            return tasks[step].done();
        };
        for (const step of steps) {
            if (await doing(step)) continue;
            await comeBack();
            if (!await doing(step)) { wrong.push('B ' + step + ' មិនបាន'); break; }
        }
        await comeBack();

        const left = [...a.app.readCleanupJournal(), ...b.app.readCleanupJournal(), ...a.app.readPickupJournal(), ...b.app.readPickupJournal()];
        if (left.length) wrong.push('កំណត់ត្រានៅសល់ ' + left.map((entry: Json) => entry.stage || entry.phase).join());
        if (a.app.cleanupInFlight.size) wrong.push('សោនៅជាប់');
        const books = lab.books(), at = (codes: string[], code: string) => codes.filter((one) => one === code).length;
        for (const code of CODES) if (at(books.history, code) + at(books.trash, code) > 1 || !at(books.history, code) && !at(books.trash, code) && lab.shop().raw('zoew_barcode_registry/' + code) !== null) wrong.push(`${code} ៖ ប្រវត្តិ ${at(books.history, code)} ធុង ${at(books.trash, code)}`);
        const money = CODES.filter((code) => !at(books.history, code) && /^(remove|returned)$/.test(reasons.get(code) || '')).reduce(([cod, dod, count], code) => [cod - PRICES[code][0], dod - PRICES[code][1], count - 1], [100, 20, 10]);
        if (JSON.stringify([books.daily, books.monthly]) !== JSON.stringify([money, money])) wrong.push(`លុយ ${JSON.stringify([books.daily, books.monthly])} ត្រូវជា ${JSON.stringify(money)}`);
        const { known, keys, leaves } = pickupTruth(lab), shown = pickupShown(lab, known), kept = (days: Record<string, [string, number, number]>) => Object.keys(days).sort().join();
        if (JSON.stringify(shown.keys) !== JSON.stringify(keys)) wrong.push(`យករួច ${JSON.stringify(shown.keys)} ត្រូវជា ${JSON.stringify(keys)}`);
        if (JSON.stringify(shown.sums) !== JSON.stringify(shown.wanted)) wrong.push(`ផលបូកយករួច ${JSON.stringify(shown.sums)}`);
        if (lab.now - LAB_NOW < 6 * DAY && kept(shown.leaves) !== kept(leaves)) wrong.push(`ប្រមូលបាន ${kept(shown.leaves)} ត្រូវជា ${kept(leaves)}`);
        if (books.half) wrong.push('ការសរសេរពាក់កណ្តាល');
        lab.close();
        return wrong;
    };

    describe.each(titles)(`${backend} · %s ដែលដាច់កណ្តាលទី`, (title) => {
        it.each(Object.keys(LIVES))('%s ➜ លុយម្តងគត់ · គ្មានកំណត់ត្រានៅសល់', async (life) => {
            const wrong: string[] = [];
            let died = 0;
            for (const how of HOW) for (let call = 1; call < 40; call++) {
                const found = await live(title, how, call, LIVES[life]);
                if (!found) { lab.close(); break; }
                died++;
                if (found.length) wrong.push(`${how} ការហៅ ${call} ៖ ${found.join(' · ')}`);
            }
            expect(died).toBeGreaterThan(backend === 'supabase' ? 12 : 20);
            expect(wrong).toEqual([]);
        }, LONG);
    });
}
