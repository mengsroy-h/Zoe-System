/**
 * ដាច់/ត្រឡប់បណ្តាញ · លាក់/បើកអេក្រង់ · ប្តូរហាងទៅមក · ចេញ/ចូលគណនី ជាច្រើនដង ➜ អ្នកស្តាប់ Database, timer និងព្រឹត្តិការណ៍ទំព័រ
 * នៅចំនួនដដែល (មិនស្ទួន) ហើយហាងចាស់គ្មានអ្នកស្តាប់នៅសល់។ App ពិត លើ backend ទាំងពីរ។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, ShopLab, bundleApp } from './helpers/shop-lab';
import { scanIn } from './helpers/shop-scenes';

const script = bundleApp(), MINUTE = 60_000, LONG = 60_000;

describe.each<Backend>(['firebase', 'supabase'])('%s', (backend) => {
    let lab: ShopLab;
    afterEach(() => lab?.close());

    it('30 ជុំ ➜ អ្នកស្តាប់មិនកើន · ហាងចាស់ត្រូវដោះ · ការប្តូរនៅទូរស័ព្ទផ្សេងនៅតែឃើញ', async () => {
        lab = new ShopLab(backend, script, 5);
        const phone = await lab.open('A') as any, other = await lab.open('B'), page = new Map<string, number>();
        for (const [name, target] of [['window', phone.window], ['document', phone.window.document]] as [string, any][]) for (const how of ['addEventListener', 'removeEventListener']) {
            const real = target[how].bind(target);
            target[how] = (type: string, run: unknown, options: unknown) => { const key = name + ':' + type; page.set(key, (page.get(key) || 0) + (how[0] === 'a' ? 1 : -1)); return real(type, run, options); };
        }
        const count = () => ({
            here: [...lab.shop('a').watchers].filter((wake: any) => wake.device === phone).length,
            elsewhere: [...lab.shop('b').watchers].filter((wake: any) => wake.device === phone).length,
            timers: [...(lab as any).timers.values()].filter((timer: any) => timer.device === phone).length,
            link: phone.linkEvents.size,
            page: Math.max(0, ...page.values())
        });
        const hidden = (value: boolean) => {
            Object.defineProperty(phone.window.document, 'hidden', { value, configurable: true });
            phone.window.document.dispatchEvent(new phone.window.Event('visibilitychange'));
        };
        await lab.run(MINUTE);
        const first = count();
        expect(first.here).toBeGreaterThan(0);
        for (let turn = 0; turn < 30; turn++) {
            const kind = turn % 5;
            if (kind === 0) { lab.downMs = 4000; phone.drop(); await lab.run(9000); phone.networkReturned(); }
            if (kind === 1) { lab.downMs = 150000; phone.drop(); await lab.run(160000); phone.networkReturned(); }
            if (kind === 2) { hidden(true); await lab.run(3000); hidden(false); }
            if (kind === 3) { await phone.moveTo('project', 'b'); await lab.run(5000); await phone.moveTo('project', 'a'); }
            if (kind === 4) await phone.moveTo('account', 'u1');
            await lab.run(30_000);
        }
        await lab.run(2 * MINUTE);
        const last = count();
        expect(phone.ready()).toBe(true);
        expect({ here: last.here, elsewhere: last.elsewhere, link: last.link }).toEqual({ here: first.here, elsewhere: 0, link: first.link });
        expect(last.timers, 'timer ដែលកំពុងរង់ចាំ').toBeLessThanOrEqual(first.timers + 2);
        expect(last.page, 'អ្នកស្តាប់មួយប្រភេទលើទំព័រ').toBeLessThanOrEqual(1);
        await lab.finish(other.start('scan', (app) => scanIn(app, 'SOAK000001', '0960001012', '5', '1')));
        await lab.run(3000);
        expect(phone.app.dataState.scanHistory).toHaveLength(1);
    }, LONG);
});
