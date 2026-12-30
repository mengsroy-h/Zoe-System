/**
 * លុបអចិន្ត្រៃយ៍ (✖️ និងស្វ័យប្រវត្តិ) ៖ ទាញតែអ្វីដែលត្រូវផ្ទៀង ⛔ មិនទាញប្រវត្តិ និងធុងសំរាមទាំងមូលរាល់កញ្ចប់ (ហាង 100 កញ្ចប់
 * ក្នុងមួយថ្ងៃ ៖ ពីមុន 2.3 MB ក្នុងមួយកញ្ចប់)។ barcode ដែលបញ្ជីផ្សេងនៅកាន់ ➜ មិនលុប ដូចមុន។ App ពិត លើ backend ទាំងពីរ (`helpers/shop-lab.ts`)។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, Device, LAB_NOW, ROOTS, ShopLab, bundleApp } from './helpers/shop-lab';

const script = bundleApp(), DAY = 86400000, LONG = 60_000, TRASH_ROWS = 400;
const dayOf = (at: number) => new Date(at + 7 * 3600000).toISOString().slice(0, 10);

describe.each<Backend>(['firebase', 'supabase'])('%s', (backend) => {
    let lab: ShopLab;
    afterEach(() => lab?.close());
    const scope = backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a';
    const row = (n: number, codes: string[], at: number, deletedAt = 0) => {
        const day = dayOf(at), id = `id_${at}_${String(n).padStart(9, 'x')}`, time = `10:00:00 (${day})`;
        const barcodes = codes.map((code) => ({ code, time, cod: 7, dod: 2, locker: 'N/A', isClosed: false, isDeducted: false, isFromDeletion: deletedAt > 0, createdAt: at }));
        const item = { id, phone: '096' + String(1000000 + n), createdAt: at, time, scanDate: day, barcodes, count: codes.length, barcode: codes[0], cod: 7 * codes.length, dod: 2 * codes.length, price: 9 * codes.length, isCalled: false, isClosed: false };
        for (const code of codes) lab.shop().seed('zoew_barcode_registry/' + code, true);
        lab.shop().seed(`${deletedAt ? ROOTS.trash : ROOTS.history}/${id}`, deletedAt ? { ...item, deletedAt, isFromDeletion: true, trashReason: 'delete', trashMode: 'local', trashGeneration: 1 } : item);
        return id;
    };
    const shop = (codes: string[]) => {
        lab = new ShopLab(backend, script, 5);
        lab.shop().seed('zoew_restore_policy/shop', { v: 1, mode: 'local', scope, branch: '', epoch: 1 });
        for (let n = 1; n <= TRASH_ROWS; n++) row(n, ['PT' + String(n).padStart(8, '0')], LAB_NOW - 5 * DAY - n * 60000, LAB_NOW - 4 * DAY - n * 60000);
        return row(9999, codes, LAB_NOW - 3 * DAY, LAB_NOW - 2 * DAY);
    };
    const purge = async (id: string, before: (app: Device['app']) => void = () => {}) => {
        const phone = await lab.open('A'), calls: string[] = [];
        await lab.run(5000);
        let bytes = 0;
        const exchange = (phone as any).exchange;
        (phone as any).exchange = function (kind: string, at: string, sent: any, apply: () => any, ...rest: any[]) {
            calls.push(`${kind} ${sent?.p_root ? sent.p_root + '/' + (sent.p_key ?? '') : at}`);
            return exchange.call(this, kind, at, sent, () => { const answer = apply(); bytes += JSON.stringify(answer ?? null).length; return answer; }, ...rest);
        };
        before(phone.app);
        await lab.finish(phone.purge(id));
        return { bytes, calls, left: lab.shop().raw(`${ROOTS.trash}/${id}`) != null };
    };

    it('លុបមួយកញ្ចប់ ➜ ទាញតិចជាង 30 KB ទោះធុងសំរាមមាន 400 បញ្ជី · លុបពិត និងដោះលែង barcode', async () => {
        const id = shop(['PURGEONE01', 'PURGEONE02']);
        expect(JSON.stringify(lab.shop().raw(ROOTS.trash)).length).toBeGreaterThan(150_000);
        const done = await purge(id);
        expect(done.left).toBe(false);
        expect(lab.shop().raw('zoew_barcode_registry/PURGEONE01') ?? null).toBeNull();
        expect(done.bytes, done.calls.join('\n')).toBeLessThan(30_000);
    }, LONG);

    it.each(['ប្រវត្តិ', 'ធុងសំរាម'])('⛔ barcode ដែលបញ្ជីផ្សេងក្នុង%sនៅកាន់ ➜ មិនលុប ទោះអេក្រង់ទូរស័ព្ទមិនទាន់ឃើញបញ្ជីនោះ', async (place) => {
        for (const hidden of [false, true]) {
            const id = shop(['PURGETWO01', 'PURGETWO02']);
            const other = row(777, ['PURGETWO02'], LAB_NOW - DAY, place === 'ប្រវត្តិ' ? 0 : LAB_NOW - DAY / 2);
            const done = await purge(id, (app) => {
                if (!hidden) return;
                app.dataState.scanHistory = app.dataState.scanHistory.filter((item: any) => item.id !== other);
                app.dataState.deletedItems = app.dataState.deletedItems.filter((item: any) => item.id !== other);
            });
            expect(done.left, done.calls.join('\n')).toBe(true);
            expect(lab.shop().raw('zoew_barcode_registry/PURGETWO02')).toBe(true);
            lab.close();
        }
    }, LONG);

    if (backend === 'firebase') it('⛔ listener របស់ប្រវត្តិ ឬធុងសំរាមមិនទាន់សម័យ ➜ អានបញ្ជីទាំងពីរពី server មិនជឿអ្វីដែលមានស្រាប់', async () => {
        for (const listener of ['history', 'deleted']) {
            const id = shop(['PURGETHREE']);
            const done = await purge(id, (app) => { app.dbListenerFailedPaths.add(listener); });
            expect(done.calls).toEqual(expect.arrayContaining([`rest ${ROOTS.history}`, `rest ${ROOTS.trash}`]));
            expect(done.left).toBe(false);
            lab.close();
        }
    }, LONG);

    it('បញ្ជីមាន barcode ច្រើនជាង 20 ➜ អានបញ្ជីទាំងមូលម្តង ⛔ មិនសួរម្តងមួយៗ', async () => {
        const id = shop(Array.from({ length: 21 }, (_, n) => 'PURGEBIG' + String(n).padStart(2, '0')));
        const done = await purge(id);
        expect(done.left).toBe(false);
        expect(done.calls.filter((call) => call.includes('zoe_find_barcode_holders'))).toEqual([]);
    }, LONG);
});
