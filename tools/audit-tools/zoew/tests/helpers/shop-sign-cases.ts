/**
 * ✍️ «Sign» ក្នុង App ប៉ះនឹងការងារផ្សេងរបស់ហាង ៖ App ពិត + Function ពិត (`helpers/zto-world.ts`) + ជួរ Sign ពិតលើទូរស័ព្ទ (`helpers/phone-vault.ts`)។
 *   ពិបត្តិគ្រប់ចំណុច (ខ្សែដាច់ · App បិទ មុន និងក្រោយ ZTO ទទួល) · ទូរស័ព្ទពីរ · កញ្ចប់ត្រូវដក លុប ឬស្តារខណៈកំពុង Sign ➜
 *   ZTO ទទួលស្កេន Sign តែម្តង · រូបដដែល · ប្រវត្តិបិទតែពេល ZTO Sign ពិត · លុយ និង «យករួច» ត្រូវ។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, type Device, ENTRY, LAB_DAY, LAB_NOW, ROOTS, ShopLab, bundleApp } from './shop-lab';
import { scanIn } from './shop-scenes';
import { LAB_PHOTO, SIGN_ENTRY, ZTO_ENTRY, ZTO_SITE, ZtoWorld } from './zto-world';

const script = bundleApp(undefined, ENTRY + ZTO_ENTRY + SIGN_ENTRY), SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, LONG = 240_000, LAG = 4 * MINUTE;
const CODE = 'KH30000001', OTHER = 'KH30000002', PHONE = '0960001001';
const values = (record: unknown) => Object.values(record || {}).filter(Boolean) as any[];

export const signCases = (backend: Backend) => describe(backend + ' · Sign ក្នុង App', () => {
    let lab: ShopLab, zto: ZtoWorld, phones: Device[];
    afterEach(() => lab?.close());
    const now = () => LAB_NOW + lab.now;
    const rows = (root: 'history' | 'trash') => Object.entries(lab.shop().raw(ROOTS[root]) || {}) as [string, any][];
    const parcels = (root: 'history' | 'trash') => rows(root).flatMap(([id, row]) => values(row.barcodes).map((one) => ({ ...one, id, reason: row.trashReason })));
    const money = () => { const book = lab.shop().raw(`${ROOTS.daily}/${LAB_DAY}`); return [book.codDollar, book.dodDollar, book.totalCount]; };
    const signs = (code = CODE) => zto.sentScans.filter((one) => one.kind === 'sign' && one.code === code);
    const idOf = (code = CODE) => parcels('history').find((one) => one.code === code)!.id;
    async function open(names = ['A']) {
        lab = new ShopLab(backend, script, 11);
        zto = new ZtoWorld(lab);
        zto.allowSign();
        lab.shop().seed('zoew_restore_policy/shop', { v: 1, mode: 'palm', scope: backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a', branch: ZTO_SITE, epoch: 1 });
        phones = [];
        for (const name of names) phones.push(await lab.open(name));
        for (const [code, phone] of [[CODE, PHONE], [OTHER, '0960001002']]) {
            zto.arrive(code, phone, 10, 1, now() - HOUR);
            await lab.finish(phones[0].start('scan', (app) => scanIn(app, code, phone, '10', '1')));
        }
        for (const phone of phones) { await zto.arm(phone, 'palm'); zto.backToList(phone); }
        await lab.run(20 * SECOND);
    }
    const sign = (phone: Device, code = CODE) => phone.start('sign ' + code, () => zto.signInApp(phone, idOf(code), code));

    it('បុគ្គលិក Sign ម្តង ➜ ZTO ទទួលម្តង មានរូប និងឈ្មោះ ➜ ប្រវត្តិបិទម្តង «យករួច» 1 លុយដដែល', async () => {
        await open();
        const job = sign(phones[0]);
        await lab.finish(job);
        expect(job.value).toBe('រក្សាទុក');
        await lab.run(30 * SECOND);
        expect(signs()).toMatchObject([{ man: 'សុខា' }]);
        expect(zto.photos.get(CODE)).toBe(LAB_PHOTO);
        expect(parcels('history').filter((one) => one.isClosed).map((one) => one.code)).toEqual([CODE]);
        expect(money()).toEqual([20, 2, 2]);
        expect(lab.books()).toMatchObject({ pickup: [CODE], picked: 1, collected: [CODE] });
    }, LONG);

    /** ហាងនៅធម្មតាវិញ ៖ ទូរស័ព្ទបិទ ➜ បើក · ជួរ Sign ដើរ 2 នាទី រួច 15 នាទី · កញ្ចប់នៅបើក ហើយគ្មានការងារជាប់ ➜ បុគ្គលិក Sign ម្តងទៀត។ */
    async function settle(again = true) {
        for (let turn = 0; turn < 3; turn++) {
            for (const [at, phone] of phones.entries()) if (phone.dead) { phones[at] = await lab.open(phone.name); await zto.arm(phones[at], 'palm'); }
            await lab.run((turn ? 15 : 2) * MINUTE);
            const open = parcels('history').find((one) => one.code === CODE && !one.isClosed), waiting = [...lab.vaults!.values()].reduce((sum, vault) => sum + vault.rows.size, 0);
            if (!open && again) break;
            if (!again || !open || waiting) continue;
            await lab.finish(sign(phones[0]));
        }
    }
    /** ZTO មិនទាន់ Sign ហើយ App មិនហ៊ានផ្ញើម្តងទៀតដោយខ្លួនឯង ៖ បុគ្គលិកលុបការងារ ➜ Sign ម្តងទៀត ➜ ចុចប៊ូតុងដែលបញ្ជី Sign ផ្តល់ឲ្យ។ */
    async function staffExit() {
        const did: string[] = [], view = () => { const left = phones[0].app.palmSignOutboxState; return [...left.rows, ...left.recoveryRows].find((job: any) => job.code === CODE) as any; };
        const press = async (action: string) => { did.push(action); const id = view().id; await lab.finish(phones[0].start('queue ' + action, (app) => app.actOnQueuedSign(id, action))); await lab.run(2 * MINUTE); };
        await press('delete');
        for (let turn = 0; turn < 8 && !signs().length; turn++) {
            const job = view();
            if (!job) { did.push('sign'); await lab.finish(sign(phones[0])); await lab.run(2 * MINUTE); }
            else if (job.recoveryContinuation) await press('resume');
            else if (job.continuationAllowed) await press('continue');
            else if (job.restartAllowed || job.restartPending) { await lab.run(15 * MINUTE); await press('restart'); }
            else await press(job.recovery ? 'recover' : 'retry');
        }
        await lab.run(2 * MINUTE);
        return did.join(' ➜ ');
    }
    const standing = () => ({ signs: signs().length, closed: parcels('history').filter((one) => one.isClosed).map((one) => one.code), picked: lab.books().pickup, money: money(), photo: zto.photos.get(CODE) === LAB_PHOTO });

    it.each(['cut-before', 'cut-after', 'close-before', 'close-after'] as const)('%s នៅការហៅ ZTO ណាមួយពេល Sign ➜ ZTO ទទួល Sign តែម្តង · បិទម្តង · លុយដដែល', async (how) => {
        const wrong: string[] = [], faults = { hit: 0 };
        for (let call = 1; call <= 9; call++) {
            await open();
            const fault = zto.failWeb(phones[0], call, how);
            await lab.finish(sign(phones[0]));
            await lab.run(MINUTE);
            await settle();
            if (fault.hit) faults.hit++;
            const got = standing();
            if (JSON.stringify(got) !== JSON.stringify({ signs: 1, closed: [CODE], picked: [CODE], money: [20, 2, 2], photo: true })) wrong.push(`ការហៅទី ${call} ${fault.hit} ៖ ${JSON.stringify(got)}\n` + lab.trace.filter((line) => /palm=sign|toast|threw|link|closed|>>/.test(line)).slice(-25).map((line) => line.slice(0, 230)).join('\n'));
            lab.close();
        }
        expect(wrong).toEqual([]);
        expect(faults.hit, 'ពិបត្តិចូលពិត').toBeGreaterThanOrEqual(4);
    }, LONG);

    it.each(['before', 'after'] as const)('Server ងាប់ %s ប្រតិបត្តិការណាមួយពេល Sign (ZTO ឬ Blob) ➜ ZTO មិនទទួល Sign ពីរដង · បិទតែពេល ZTO Sign · លុយដដែល', async (how) => {
        const wrong: string[] = [], exits: string[] = [];
        let hits = 0, at = 1;
        for (; at <= 60; at++) {
            await open();
            zto.signLag = LAG;
            const fault = zto.failServer(phones[0], at, how);
            await lab.finish(sign(phones[0]));
            await lab.run(MINUTE);
            await settle();
            const got = standing(), done = got.signs === 1;
            if (!fault.hit) { lab.close(); break; }
            hits++;
            const left = phones[0].app.palmSignOutboxState, jobs = [...left.rows, ...left.recoveryRows] as any[];
            if (JSON.stringify(got) !== JSON.stringify({ signs: done ? 1 : 0, closed: done ? [CODE] : [], picked: done ? [CODE] : [], money: [20, 2, 2], photo: got.photo })) wrong.push(`ប្រតិបត្តិការទី ${at} ${fault.hit} ៖ ${JSON.stringify(got)}\n` + lab.trace.filter((line) => /palm=sign|toast|threw|>>|server/.test(line)).slice(-25).map((line) => line.slice(0, 230)).join('\n'));
            else if (!done) {
                const unsure = jobs.some((job) => job.code === CODE), said = await staffExit();
                const then = standing();
                if (!unsure || JSON.stringify(then) !== JSON.stringify({ signs: 1, closed: [CODE], picked: [CODE], money: [20, 2, 2], photo: true })) wrong.push(`ប្រតិបត្តិការទី ${at} ${fault.hit} ៖ ការងារនៅជាប់ ${unsure} · ក្រោយបុគ្គលិកធ្វើ ${said} ${JSON.stringify(then)}`);
                else exits.push(`${at} ${said}`);
            }
            lab.close();
        }
        expect(wrong).toEqual([]);
        expect(hits, 'ពិបត្តិចូលពិត').toBeGreaterThan(15);
        expect(exits.length, 'បុគ្គលិកត្រូវធ្វើដោយដៃពិត').toBeGreaterThan(0);
    }, LONG);

    it('ទូរស័ព្ទពីរ Sign កញ្ចប់ដដែលព្រមគ្នា (ចន្លោះ 0…3 វិនាទី) ➜ ZTO ទទួលតែម្តង', async () => {
        const wrong: string[] = [];
        for (const gap of [0, 30, 90, 150, 220, 300, 450, 700, 1500, 3000]) {
            await open(['A', 'B']);
            zto.signLag = LAG;
            const first = sign(phones[0]);
            await lab.run(gap);
            await lab.finish(first, sign(phones[1]));
            await settle(false);
            const got = standing();
            if (JSON.stringify(got) !== JSON.stringify({ signs: 1, closed: [CODE], picked: [CODE], money: [20, 2, 2], photo: true })) wrong.push(`${gap} ms ៖ ${JSON.stringify(got)}\n` + lab.trace.filter((line) => /palm=sign|toast|threw|>>/.test(line)).slice(-25).map((line) => line.slice(0, 230)).join('\n'));
            lab.close();
        }
        expect(wrong).toEqual([]);
    }, LONG);

    it('ទូរស័ព្ទពីរ Sign ព្រមគ្នា ហើយ Server របស់មួយណាមួយយឺតនៅប្រតិបត្តិការណាមួយ ➜ ZTO ទទួលតែម្តង', async () => {
        const wrong: string[] = [];
        let hits = 0;
        for (const late of [0, 1]) for (let at = 1; at <= 40; at++) {
            await open(['A', 'B']);
            zto.signLag = LAG;
            const slow = zto.failServer(phones[late], at, 'slow');
            await lab.finish(sign(phones[0]), sign(phones[1]));
            await settle(false);
            const got = standing();
            if (JSON.stringify(got) !== JSON.stringify({ signs: 1, closed: [CODE], picked: [CODE], money: [20, 2, 2], photo: true })) wrong.push(`${'AB'[late]} ប្រតិបត្តិការទី ${at} ${slow.hit} ៖ ${JSON.stringify(got)}\n` + lab.trace.filter((line) => /palm=sign|toast|threw|>>/.test(line)).slice(-25).map((line) => line.slice(0, 230)).join('\n'));
            lab.close();
            if (!slow.hit) break;
            hits++;
        }
        expect(wrong).toEqual([]);
        expect(hits, 'ពិបត្តិចូលពិត').toBeGreaterThan(20);
    }, LONG);

    /** ទូរស័ព្ទ B ធ្វើការលើកញ្ចប់ដដែល ចំការហៅ ZTO ទី `call` របស់ A ➜ លុយតាមកន្លែងចុងក្រោយ · គ្មានការបិទ ឬ «យករួច» ដែល ZTO មិន Sign។ */
    const TASKS: Record<string, (app: any, id: string) => unknown> = {
        ដក: (app, id) => app.removeSingleBarcode(id, CODE), លុប: (app, id) => app.deleteSingleItem(id), បិទដោយដៃ: (app, id) => app.applyBarcodeCloseChange(id, CODE, true, { showModal: false })
    };
    it.each(Object.keys(TASKS))('B %s កញ្ចប់ខណៈ A កំពុង Sign ➜ លុយ និង «យករួច» តាមអ្វីដែលពិត', async (task) => {
        const wrong: string[] = [];
        let met = 0;
        for (let call = 1; call <= 7; call++) {
            await open(['A', 'B']);
            const id = idOf();
            let other: any = null;
            zto.failWeb(phones[0], call, 'meanwhile', () => { other = phones[1].start('B ' + task, (app) => TASKS[task](app, id)); });
            await lab.finish(sign(phones[0]));
            if (other) await lab.finish(other);
            await settle(false);
            if (other) { met++; await lab.finish(other); }
            const kept = parcels('history').find((one) => one.code === CODE), gone = parcels('trash').find((one) => one.code === CODE), one = kept || gone, signed = signs().length;
            const bad = !one || kept && gone ? 'កន្លែង' : signed > 1 ? 'Sign ច្រើនដង' : JSON.stringify(money()) !== JSON.stringify(gone?.reason === 'remove' ? [10, 1, 1] : [20, 2, 2]) ? 'លុយ ' + money()
                : one.isClosed && !signed && task !== 'បិទដោយដៃ' ? 'បិទដោយគ្មាន Sign' : kept && signed && !one.isClosed ? 'Sign តែបើក' : JSON.stringify(lab.books().pickup) !== JSON.stringify(one.isClosed && gone?.reason !== 'remove' ? [CODE] : []) ? '«យករួច» ' + lab.books().pickup : '';
            if (bad) wrong.push(`ការហៅទី ${call} ៖ ${bad} · ${JSON.stringify(one)} signs ${signed}\n` + lab.trace.filter((line) => /palm=sign|toast|threw|>>/.test(line)).slice(-25).map((line) => line.slice(0, 230)).join('\n'));
            lab.close();
        }
        expect(wrong).toEqual([]);
        expect(met, 'B ធ្វើពិតខណៈ A កំពុង Sign').toBeGreaterThanOrEqual(4);
    }, LONG);
});
