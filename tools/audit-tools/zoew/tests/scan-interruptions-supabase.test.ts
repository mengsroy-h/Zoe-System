/** 🔬 ការស្កេនចូលពេលមានរឿងរំខាននៅគ្រប់ការហៅ server · App ពិត និងច្បាប់ database ពិតលើ server ក្លែង (`helpers/shop-lab.ts`)។ */
import { expect, it } from 'vitest';
import { bundleApp } from './helpers/shop-lab';
import { interruptions } from './helpers/shop-interruptions';
import { TASKS, fromScene, must, prepareScene } from './helpers/shop-scenes';

interruptions('scan', 'supabase');

/** Server ឆ្លើយក្រោយ ២២ វិនាទី ៖ App លែងរង់ចាំនៅវិនាទីទី ១៥ តែសំណើនៅរស់ ➜ ការសង្គ្រោះមិនត្រូវចាប់ស្កេននោះធ្វើស្ទួន។ */
it.each(Object.keys(TASKS.scan.scenes))('supabase · Server ឆ្លើយយឺត ហើយបណ្តាញទូរស័ព្ទត្រឡប់មកវិញ ➜ ស្កេនបញ្ជូនតែម្តង · %s', async (title) => {
    const script = bundleApp(), scene = await prepareScene('supabase', TASKS.scan, title, script), lab = fromScene(scene, script, 1);
    try {
        const device = await lab.open('A'), exchange = device.exchange.bind(device), delay = lab.delay.bind(lab);
        device.exchange = (...sent: Parameters<typeof exchange>) => {
            if (sent[0] === 'zoe_scan_commit_v3') lab.delay = () => { lab.delay = delay; return 22000; };
            return exchange(...sent);
        };
        scene.start(device);
        await lab.run(17000);
        const before = lab.trace.length;
        device.networkReturned();
        await lab.run(3000);
        const asked = lab.trace.slice(before).filter((line) => /zoew_scan_operations|zoe_scan_commit/.test(line));
        await lab.run(60000);
        expect(asked).toEqual([]);
        must(lab.books(), { ...TASKS.scan.scenes[title].after, half: 0 }, lab, title);
        expect(lab.trace.filter((line) => line.includes('zoe_scan_commit_v3'))).toHaveLength(1);
    } finally { lab.close(); }
}, 120_000);
