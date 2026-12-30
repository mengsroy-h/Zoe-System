/**
 * ទូរស័ព្ទ ២ កែលុយថ្ងៃចាស់ដដែលក្នុងវិនាទីតែមួយ (A1063) ៖ ខ អានថ្ងៃពី Server រួចការកែរបស់ ក ហើយ
 * តែសរុបខែក្នុងទូរស័ព្ទ ខ នៅចាស់ ➜ ការដកជាប់ 0 លើខែ ➜ ថ្ងៃ និងខែខុសគ្នា។ គ្រប់ពេលដែលជាន់គ្នា ➜ ថ្ងៃ = ខែ។ App ពិត លើ backend ទាំង ២។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, ROOTS, ShopLab, bundleApp } from './helpers/shop-lab';

type App = Device['app'];
const LONG = 60_000, OLD_DAY = '2026-08-11';
const script = bundleApp();

/** `supabase មុន A1072` ៖ Server បដិសេធការសរសេរថ្ងៃ និងខែព្រមគ្នា ➜ App ធ្វើពីរជំហាន ហើយថ្ងៃមកដល់មុនខែ។ */
describe.each<[string, Backend, boolean]>([['firebase', 'firebase', false], ['supabase', 'supabase', false], ['supabase មុន A1072', 'supabase', true]])('%s', (_name, backend, oldServer) => {
    let lab: ShopLab;
    afterEach(() => lab?.close());
    const adjust = (cod: number, dod: number, count: number) => (app: App) => {
        const fields = { manualDateInput: OLD_DAY, manualCodChangeInput: cod, manualDodChangeInput: dod, manualCountChangeInput: count };
        for (const name of Object.keys(fields)) app.refTo(name)({ value: '', focus() {}, isConnected: true });
        app.openManualAdjustModal();
        for (const [name, value] of Object.entries(fields)) app.refTo(name)({ value: String(value), focus() {}, isConnected: true });
        return app.submitManualAdjustment();
    };
    const money = (record: any) => [record?.codDollar || 0, record?.dodDollar || 0, record?.totalCount || 0].map((value) => Math.round(value * 100) / 100);

    const shop = async (seed: number) => {
        lab = new ShopLab(backend, script, seed);
        lab.refusesPairs = oldServer;
        lab.shop().seed('zoew_restore_policy/shop', { v: 1, mode: 'local', scope: backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a', branch: '', epoch: 1 });
        const phones = [await lab.open('A'), await lab.open('B')];
        for (const phone of phones) phone.disk.set('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/LAB/exec' }));
        await lab.run(5000);
        return phones;
    };
    const stored = () => [lab.shop().raw(`${ROOTS.daily}/${OLD_DAY}`), lab.shop().raw(`${ROOTS.monthly}/${OLD_DAY.slice(0, 7)}`)].map(money);

    it('ក បូក 6.89 · ខ ដក 6.81 ចំពេលថ្ងៃមកដល់អេក្រង់ ខ តែខែមិនទាន់ ➜ ថ្ងៃ និងខែស្មើគ្នា', async () => {
        let between = 0;
        for (let seed = 1; seed <= 24; seed++) {
            const [a, b] = await shop(seed), seen = (b.app as any).dataState;
            const first = a.start('adjust', adjust(6.89, 3, 2));
            for (let ms = 0; ms < 400 && !seen.dailyRevenueData[OLD_DAY]?.codDollar; ms++) await lab.run(1);
            if (!seen.monthlyRevenueData[OLD_DAY.slice(0, 7)]?.codDollar) between++;
            const second = b.start('adjust', adjust(-6.81, 0, 0));
            await lab.finish(first); await lab.finish(second); await lab.run(20_000);
            expect(stored(), 'seed ' + seed).toEqual([[0.08, 3, 2], [0.08, 3, 2]]);
            lab.close();
        }
        if (backend === 'supabase' && !oldServer) expect(between, 'ថ្ងៃ និងខែមកដល់ព្រមគ្នា').toBe(0);
        else expect(between, 'ករណីដែលវាស់ពិត').toBeGreaterThan(5);
    }, LONG);
});
