/**
 * ↩️ ZTO ស្កេនត្រឡប់ ពេលជួរកំពុងជាប់ការស្តារដែលទូរស័ព្ទមួយទុកចោលកណ្តាលទី ៖
 *   Cookie អានបញ្ជីត្រឡប់តាមចន្លោះថ្ងៃ ➜ ការស្កេននោះត្រូវនៅក្នុងចន្លោះ រហូតដល់កញ្ចប់ចេញពីបញ្ជីពិត
 *   ⛔ មិនត្រូវភ្លេចវា ព្រោះតែជួរជាប់នៅពេលអានលើកដំបូង (កញ្ចប់នៅបើករហូតដល់ច្បាប់ 7/10 ថ្ងៃ)។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, ENTRY, LAB_DAY, LAB_NOW, ROOTS, ShopLab, bundleApp } from './helpers/shop-lab';
import { scanIn } from './helpers/shop-scenes';
import { ZTO_ENTRY, ZTO_SITE, type ZtoScan, ZtoWorld } from './helpers/zto-world';

const script = bundleApp(undefined, ENTRY + ZTO_ENTRY), SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const values = (record: unknown) => Object.values(record || {}).filter(Boolean) as any[];

describe.each(['firebase', 'supabase'] as Backend[])('%s', (backend) => {
    let lab: ShopLab, zto: ZtoWorld, A: Device, B: Device;
    afterEach(() => lab?.close());
    const FIRST = 'KH30000001', SECOND_CODE = 'KH30000002', OTHER = 'KH30000003', PHONE = '0960012345';
    const rows = (root: 'history' | 'trash') => Object.entries(lab.shop().raw(ROOTS[root]) || {}) as [string, any][];
    const placeOf = (code: string) => (['history', 'trash'] as const).flatMap((root) => rows(root).filter(([, row]) => values(row.barcodes).some((one) => one.code === code)).map(([, row]) => root === 'trash' ? row.trashReason : 'history'));
    const money = () => { const book = lab.shop().raw(`${ROOTS.daily}/${LAB_DAY}`); return [book.codDollar, book.dodDollar, book.totalCount]; };
    const asked = () => lab.trace.filter((line) => line.includes('returned=1')).map((line) => /from=([\d-]+)/.exec(line)![1]);

    async function start(mode: 'palm' | 'cookie') {
        lab = new ShopLab(backend, script, 11);
        zto = new ZtoWorld(lab);
        lab.shop().seed('zoew_restore_policy/shop', { v: 1, mode, scope: backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a', branch: ZTO_SITE, epoch: 1 });
        [A, B] = [await lab.open('A'), await lab.open('B')];
        for (const [code, phone] of [[SECOND_CODE, PHONE], [FIRST, PHONE], [OTHER, '0960054321']]) {
            zto.arrive(code, phone, 10, 1, LAB_NOW + lab.now - HOUR, 'Shopee SHPE');
            await lab.finish(A.start('scan', (app) => scanIn(app, code, phone, '10', '1')));
            if (code === SECOND_CODE) { const [id] = rows('history')[0]; await lab.finish(A.start('delete', (app) => app.deleteSingleItem(id))); }
            await lab.run(5 * SECOND);
        }
        for (const phone of [A, B]) { await zto.arm(phone, mode); zto.backToList(phone); }
        await lab.run(2 * MINUTE);
    }

    /** ទូរស័ព្ទ A បិទកណ្តាលការស្តារ ➜ ជួរជាប់ 2 ថ្ងៃ ➜ ZTO ស្កេន ➜ ទូរស័ព្ទ B បញ្ចប់ការស្តារ។ */
    async function heldWhile(scans: ZtoScan[]) {
        expect([placeOf(FIRST), placeOf(SECOND_CODE), money()]).toEqual([['history'], ['delete'], [30, 3, 3]]);
        const [bin] = rows('trash')[0], held = () => rows('history').some(([, row]) => row.restoreClaimId !== undefined);
        A.restore(bin);
        await lab.run(MINUTE, held);
        A.kill();
        expect(held(), 'ការស្តារជាប់កណ្តាលទី').toBe(true);
        for (const scan of scans) { zto.scan(FIRST, scan); lab.now += SECOND; }
        await lab.run(65 * MINUTE);
        expect(placeOf(FIRST), 'ជួរជាប់ ➜ មិនប៉ះ').toEqual(['history']);
        lab.now += 2 * DAY;
        await lab.run(70 * MINUTE);
        await lab.finish(B.restore(bin));
        zto.backToList(B);
        expect(held(), 'ការស្តារចប់').toBe(false);
    }

    it.each([
        ['cookie', ['sign', 'return']], ['cookie', ['return', 'sign']], ['palm', ['sign', 'return']], ['palm', ['return', 'sign']],
    ] as ['palm' | 'cookie', ZtoScan[]][])('%s · %s ពេលជួរជាប់ ➜ Sign ឈ្នះ ៖ បិទជា «យករួច» · លុយមិនដក', async (mode, scans) => {
        await start(mode);
        await heldWhile(scans);
        await lab.run(3 * HOUR);
        expect([placeOf(FIRST), money()]).toEqual([['pickup'], [30, 3, 3]]);
    }, 120_000);

    it.each([
        ['cookie', 'ត្រឡប់', ['return']], ['cookie', 'បញ្ជូនចេញ', ['send']], ['cookie', 'ខុសទីតាំង', ['misplaced', 'send']], ['palm', 'ត្រឡប់', ['return']],
    ] as ['palm' | 'cookie', string, ZtoScan[]][])('%s · %s ពេលជួរជាប់ការស្តារ 2 ថ្ងៃ ➜ បញ្ចប់ការស្តារ ➜ ចេញក្នុង 1 ម៉ោង · លុយដក 1 ដង', async (mode, _name, scans) => {
        await start(mode);
        await heldWhile(scans);
        await lab.run(65 * MINUTE);
        expect([placeOf(FIRST), placeOf(SECOND_CODE), money()]).toEqual([['returned'], ['history'], [20, 2, 2]]);
        if (mode === 'palm') return;
        const before = asked().length;
        await lab.run(65 * MINUTE);
        const today = asked().slice(before);
        expect(today.length, 'នៅតែសួរ').toBeGreaterThan(0);
        expect(today.every((from) => from >= '2026-09-21'), 'កញ្ចប់ចេញរួច ➜ ឈប់អានថ្ងៃចាស់ ' + today).toBe(true);
    }, 120_000);
});
