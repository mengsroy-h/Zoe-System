/**
 * App បើក ២ ផ្ទាំងលើទូរស័ព្ទតែមួយ ៖ ផ្ទាំងទី ១ ចុច «📥 បញ្ចូល» ហើយខ្សែដាច់ ➜ ផ្ទាំងទី ២ ផ្ទៀងថាមិនបានរក្សាទុក ដាក់លេខចូលជួរវិញ រួចបិទ
 * ➜ ការបញ្ចូលដែលចប់យឺតក្នុងផ្ទាំងទី ១ មិនលុបលេខនោះចេញពីជួររួម។ App ពិត លើ backend ទាំង ២។
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type Backend, ENTRY, ROOTS, ShopLab, bundleApp } from './helpers/shop-lab';

const MINUTE = 60_000, CODES = ['QT100000001', 'QT100000002'], SHEET = 'script.google.com';
const script = bundleApp(undefined, `${ENTRY} export { importScanQueue, scanQueueState } from './src/features/scan-queue';`);
const values = (record: unknown) => Object.values(record || {}) as any[];

describe.each<Backend>(['firebase', 'supabase'])('%s', (backend) => {
    let lab: ShopLab;
    afterEach(() => lab?.close());

    it('ខ្សែដាច់នៅគ្រប់ជំហាន ➜ លេខនៅក្នុងជួរ ឬក្នុងប្រវត្តិ ⛔ មិនបាត់', async () => {
        const lost: string[] = [];
        let returned = 0;
        for (let call = 1; call <= (backend === 'firebase' ? 40 : 2); call++) {
            lab = new ShopLab(backend, script, 100 + call);
            const scope = backend === 'firebase' ? 'https://shop-a.firebaseio.com' : 'https://shopaabcdefghijklmnop.supabase.co#tenant-a';
            lab.shop().seed('zoew_restore_policy/shop', { v: 1, mode: 'local', scope, branch: '', epoch: 1 });
            lab.web = (device, url) => url.hostname === SHEET ? device.exchange('web', 'sheet', undefined, () => ({ found: true, phone: '096000101' + url.searchParams.get('code')!.slice(-1), cod: 7, dod: 2 }), () => new TypeError('Failed to fetch'), () => true, false)
                .then((out) => new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } })) : null;
            const lookup = JSON.stringify({ shop: scope, enabled: true, url: `https://${SHEET}/macros/s/LAB/exec?code={barcode}&key=k`, phoneField: 'phone', codField: 'cod', dodField: 'dod' });
            const other = await lab.open('A');
            other.disk.set('zoew_lookup_api_config', lookup);
            const phone = await lab.open('A+');
            await lab.run(5000);
            for (const code of CODES) phone.app.triggerScanAction(code);
            await lab.run(3000);
            expect(phone.app.scanQueueState.rows.map((row: any) => row.state)).toEqual(['found', 'found']);
            lab.faults = [{ device: 'A+', call, how: 'cut-before' }];
            const pressed = phone.start('📥', (app) => app.importScanQueue());
            await lab.run(5000);
            returned += other.app.scanQueueState.rows.length;
            await lab.finish(pressed);
            other.kill();
            phone.raise();
            await lab.run(4 * MINUTE);
            const saved = values(lab.shop().raw(ROOTS.history)).flatMap((row) => values(row.barcodes).map((barcode) => barcode.code));
            const kept = (JSON.parse(phone.disk.get('zoew_scan_queue_v1') || '{}').queues || []).flatMap((queue: any) => queue.codes);
            for (const code of CODES) if (!saved.includes(code) && !kept.includes(code)) lost.push(`${call} ${code}`);
            lab.close();
        }
        expect(lost, 'ការហៅ Server ទី… ដែលដាច់ ហើយលេខបាត់').toEqual([]);
        if (backend === 'firebase') expect(returned, 'លក្ខខណ្ឌមុន ៖ ផ្ទាំងទី ២ បានដាក់លេខចូលជួរវិញយ៉ាងហោច ១ ដង').toBeGreaterThan(0);
    }, 90_000);
});
