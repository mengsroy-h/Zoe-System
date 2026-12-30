/**
 * 🔬 អ៊ីនធឺណិតដាច់កណ្តាលការស្តារ ➜ App ប្រាប់ការពិត (App ពិត និងច្បាប់ database ពិតលើ server ក្លែង · `helpers/shop-lab.ts`) ៖
 *   · ការស្តារដែលនៅពាក់កណ្តាល ➜ រំលឹកម្តង ក្រោយភ្ជាប់វិញ ក្នុងវគ្គដដែល ⛔ មិនរង់ចាំបិទ ហើយបើក App វិញ
 *   · ការស្តារដែល Server បញ្ចប់ខ្លួនឯង ➜ មិនដែលប្រាប់ថា «❌ បរាជ័យ» ហើយមិនរំលឹកខុស
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, ROOTS, type ShopLab, bundleApp } from './helpers/shop-lab';
import { TASKS, finishTask, fromScene, must, prepareScene } from './helpers/shop-scenes';

const FAILED = 'ស្តារទិន្នន័យបរាជ័យ', REMINDER = 'មិនទាន់ចប់៖', UNKNOWN = 'មិនទាន់បានចម្លើយថាស្តារចប់ឬនៅ', HELD = 'ការស្តារត្រូវបានរក្សាទុករង់ចាំ Sync';
const LONG = 120_000;

describe.each<Backend>(['firebase', 'supabase'])('%s', (backend) => {
    const script = bundleApp();
    let lab: ShopLab | null = null;
    afterEach(() => lab?.close());
    const said = (words: string) => lab!.trace.filter((line) => line.includes(' toast ') && line.includes(words)).map((line) => Number(line.split(' ')[0]));
    const linkUp = () => Number(lab!.trace.find((line) => line.endsWith(' link up'))!.split(' ')[0]);

    describe.each(Object.keys(TASKS.restore.scenes))('%s', (title) => {
        it.each([8000, 60000])('ដាច់ %i មិល្លីវិនាទី នៅគ្រប់ការហៅ server', async (downMs) => {
            const scene = await prepareScene(backend, TASKS.restore, title, script), settled = { ...TASKS.restore.scenes[title].after, half: 0 };
            let half = 0, unknown = 0;
            for (const how of ['cut-before', 'cut-after'] as const) for (let call = 1; call <= scene.calls; call++) {
                const note = `${how} ការហៅ ${call}`;
                lab = fromScene(scene, script, call);
                const device = await lab.open('A');
                lab.faults = [{ device: 'A', call, how }];
                lab.downMs = downMs;
                await lab.finish(scene.start(device));
                const answered = lab.now, told = () => said(REMINDER);
                for (let step = 0; step < downMs / 1000 + 90 && !told().length; step++) await lab.run(1000);
                const row = Object.values(device.shop.raw(ROOTS.trash) || {})[0] as { restoreClaim?: object } | undefined;
                if (row?.restoreClaim) {
                    half++;
                    const back = Math.max(linkUp(), answered);
                    expect(told(), note + ' រំលឹកម្តងគត់\n' + lab.trace.join('\n')).toHaveLength(1);
                    expect(told()[0], note + ' ក្រោយភ្ជាប់វិញ').toBeGreaterThanOrEqual(linkUp());
                    expect(told()[0] - back, note + ' រំលឹកយឺត').toBeLessThanOrEqual(linkUp() > answered ? 10000 : 61000);
                    if (downMs === 8000) await lab.run(300000);
                    expect(told(), note + ' មិនរំលឹកដដែលៗ').toHaveLength(1);
                    await finishTask(scene, device);
                    must(lab.books(), settled, lab, note);
                    expect(told(), note + ' ចប់ហើយ ➜ លែងរំលឹក').toHaveLength(1);
                } else {
                    expect(told(), note + ' រំលឹកខុស\n' + lab.trace.join('\n')).toEqual([]);
                    if (row) expect(said(UNKNOWN), note + ' មិនទាន់ចាប់ស្តារ').toEqual([]);
                    else expect(said(FAILED), note + ' ស្តារចប់ តែប្រាប់ថាបរាជ័យ').toEqual([]);
                }
                unknown += said(UNKNOWN).length;
                lab.close();
            }
            expect(half).toBeGreaterThan(0);
            if (downMs === 60000) expect(unknown).toBeGreaterThan(1);
        }, LONG);
    });

    const TITLE = Object.keys(TASKS.restore.scenes)[0];

    const lateViews = (what = '') => (/pull|^watch|^get /.test(what) ? 3000 : 20), lateAnswers = () => 4000;

    it.each([
        ['ចម្លើយទាំងអស់យឺត', lateAnswers, false], ['បញ្ជីថ្មីមកក្រោយចម្លើយ', lateViews, false],
        ['Wi-Fi គ្មានអ៊ីនធឺណិត · ចម្លើយទាំងអស់យឺត', lateAnswers, true], ['Wi-Fi គ្មានអ៊ីនធឺណិត · បញ្ជីថ្មីមកក្រោយចម្លើយ', lateViews, true]
    ])('⛔ Server បញ្ចប់ការស្តារក្រោយភ្ជាប់វិញ ៖ %s ➜ មិនរំលឹកខុស', async (_name, slow, silent) => {
        const scene = await prepareScene(backend, TASKS.restore, TITLE, script);
        let landed = 0;
        for (const how of ['cut-before', 'cut-after'] as const) for (const downMs of [33000, 45000, 60000, 80000, 95000]) for (let call = scene.calls - 4; call <= scene.calls; call++) {
            const note = `${how} ការហៅ ${call} ដាច់ ${downMs}`;
            lab = fromScene(scene, script, call);
            const device = await lab.open('A');
            lab.faults = [{ device: 'A', call, how }];
            lab.downMs = downMs;
            lab.silentLink = silent;
            await lab.finish(scene.start(device));
            if (!said(UNKNOWN).length) { lab.close(); continue; }
            lab.delay = slow;
            await lab.run(downMs + 100000);
            expect(scene.left(device), note).toBe(false);
            landed++;
            expect(said(REMINDER), note + '\n' + lab.trace.join('\n')).toEqual([]);
            must(lab.books(), { ...TASKS.restore.scenes[TITLE].after, half: 0 }, lab, note);
            lab.close();
        }
        expect(landed).toBeGreaterThan(5);
    }, LONG);

    it('Wi-Fi នៅភ្ជាប់ តែគ្មានអ៊ីនធឺណិត ➜ រំលឹកម្តង មិនលើស 1 នាទីក្រោយអ៊ីនធឺណិតត្រឡប់មក', async () => {
        const scene = await prepareScene(backend, TASKS.restore, TITLE, script);
        let half = 0;
        for (let call = 1; call <= scene.calls; call++) {
            lab = fromScene(scene, script, call);
            const device = await lab.open('A');
            lab.faults = [{ device: 'A', call, how: 'cut-before' }];
            lab.downMs = 60000;
            lab.silentLink = true;
            await lab.finish(scene.start(device));
            await lab.run(200000);
            const told = said(REMINDER), note = `ការហៅ ${call}\n` + lab.trace.join('\n');
            if (lab.books().half) {
                half++;
                expect(told, note).toHaveLength(1);
                expect(told[0] - linkUp(), note).toBeLessThanOrEqual(61000);
                await finishTask(scene, device);
                must(lab.books(), { ...TASKS.restore.scenes[TITLE].after, half: 0 }, lab, note);
            } else expect(told, note).toEqual([]);
            lab.close();
        }
        expect(half).toBeGreaterThan(1);
    }, LONG);

    it('⛔ មិនទាន់បានចម្លើយចុងក្រោយ ហើយចុចស្តារម្តងទៀតពេលនៅដាច់ ➜ មិនប្រាប់ថាបរាជ័យ មិនរំលឹកខុស · ប្រាក់បូកតែម្តង', async () => {
        const scene = await prepareScene(backend, TASKS.restore, TITLE, script);
        let again = 0;
        for (let call = scene.calls - 4; call <= scene.calls; call++) {
            lab = fromScene(scene, script, call);
            const device = await lab.open('A');
            lab.faults = [{ device: 'A', call, how: 'cut-before' }];
            lab.downMs = 90000;
            await lab.finish(scene.start(device));
            if (said(UNKNOWN).length !== 1) { lab.close(); continue; }
            await lab.finish(scene.start(device));
            again++;
            const note = `ការហៅ ${call}\n` + lab.trace.join('\n');
            expect(lab.trace.some((line) => line.endsWith(' link up')), note).toBe(false);
            expect(said(UNKNOWN).length + said(HELD).length, note).toBe(2);
            lab.delay = () => 4000;
            await lab.run(200000);
            expect(said(FAILED), note).toEqual([]);
            expect(said(REMINDER), `ការហៅ ${call}\n` + lab.trace.join('\n')).toEqual([]);
            must(lab.books(), { ...TASKS.restore.scenes[TITLE].after, half: 0 }, lab, `ការហៅ ${call}`);
            lab.close();
        }
        expect(again).toBeGreaterThan(0);
    }, LONG);

    it('⛔ ស្តារចប់យឺត ➜ លុប ហើយស្តារកញ្ចប់ដដែលម្តងទៀត ៖ ការដាច់លើកថ្មីប្រាប់តាមលើកថ្មី', async () => {
        const title = 'លុបកញ្ចប់ដែលយករួច', scene = await prepareScene(backend, TASKS.restore, title, script);
        let first = 0, half = 0;
        for (let call = scene.calls; call > 0 && !first; call--) {
            lab = fromScene(scene, script, call);
            const device = await lab.open('A');
            lab.faults = [{ device: 'A', call, how: 'cut-before' }];
            lab.downMs = 60000;
            await lab.finish(scene.start(device));
            if (said(UNKNOWN).length) first = call;
            lab.close();
        }
        expect(first).toBeGreaterThan(0);
        for (let call = 1; call <= scene.calls; call++) {
            lab = fromScene(scene, script, call);
            const device = await lab.open('A');
            lab.faults = [{ device: 'A', call: first, how: 'cut-before' }];
            lab.downMs = 60000;
            await lab.finish(scene.start(device));
            await lab.run(200000);
            expect(scene.left(device)).toBe(false);
            await lab.finish(device.start('delete', (app) => app.deleteSingleItem('id_1758000000001_aaaa1')));
            await lab.run(20000);
            expect(scene.left(device)).toBe(true);
            lab.faults = [{ device: 'A', call, how: 'cut-after' }];
            await lab.finish(scene.start(device));
            await lab.run(200000);
            const note = `ការហៅ ${call}\n` + lab.trace.join('\n');
            if (lab.books().half || Object.values(device.shop.raw(ROOTS.trash) || {}).some((row) => (row as { restoreClaim?: object }).restoreClaim)) {
                half++;
                expect(said(REMINDER), note).toHaveLength(1);
                expect(said(FAILED), note).toHaveLength(1);
                expect(said(UNKNOWN), note).toHaveLength(1);
            } else expect(said(REMINDER), note).toEqual([]);
            await finishTask(scene, device);
            must(lab.books(), { ...TASKS.restore.scenes[title].after, half: 0 }, lab, note);
            lab.close();
        }
        expect(half).toBeGreaterThan(1);
    }, LONG);

    it('⛔ ចុច ⏳🔄 ហើយអ៊ីនធឺណិតដាច់ម្តងទៀត ➜ រំលឹកម្តងទៀត · ប្រាក់បូកតែម្តង', async () => {
        const scene = await prepareScene(backend, TASKS.restore, TITLE, script);
        let twice = 0;
        for (let call = 1; call <= scene.calls; call++) {
            lab = fromScene(scene, script, call);
            const device = await lab.open('A');
            lab.faults = [{ device: 'A', call, how: 'cut-before' }];
            lab.downMs = 60000;
            await lab.finish(scene.start(device));
            await lab.run(130000);
            const first = said(REMINDER).length;
            if (!first || !scene.left(device)) { lab.close(); continue; }
            lab.faults = [{ device: 'A', call: 1, how: 'cut-before' }];
            await lab.finish(scene.start(device));
            expect(lab.faults[0].hit, `ការហៅ ${call}`).toBe(true);
            await lab.run(130000);
            twice++;
            expect(first, `ការហៅ ${call}`).toBe(1);
            expect(said(REMINDER), `ការហៅ ${call}\n` + lab.trace.join('\n')).toHaveLength(2);
            await finishTask(scene, device);
            must(lab.books(), { ...TASKS.restore.scenes[TITLE].after, half: 0 }, lab, `ការហៅ ${call}`);
            lab.close();
        }
        expect(twice).toBeGreaterThan(1);
    }, LONG);
});
