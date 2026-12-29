import { afterAll, beforeAll } from 'vitest';
import type { AppCalls } from '../../../../ZoeW/src/core/app-calls';
import { trackTimers } from './helpers/leftover-timers';

/** បរិស្ថានតេស្តរបស់ React ៖ បើក `act()` ➜ ការព្រមាន «not configured» បាត់។ */
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** ចុះឈ្មោះមុនគេ ➜ រត់ក្រោយគេ ៖ ការសម្អាតរបស់ឯកសារតេស្តចប់មុន រួចទើបបិទនាឡិកាដែលនៅសល់។ */
afterAll(trackTimers(globalThis));

/**
 * ដូច `main.tsx` ៖ ស្រទាប់ App ចុះឈ្មោះ function មុនការហៅដំបូង។ រត់ក្រោយ `vi.mock()` របស់ឯកសារតេស្ត ➜ mock នៅមានឥទ្ធិពល។
 *
 * ⛔ ឯកសារតេស្តដែល mock ផ្នែកខ្លះនៃ App អាចធ្វើឲ្យស្រទាប់ App ទាំងមូលបើកមិនបាន។ ពេលនោះរាល់ការហៅ throw ហើយត្រូវបានកត់ទុក ➜
 *    ឯកសារតេស្តធ្លាក់ ទោះកូដ App លេប error នោះក៏ដោយ។ កែដោយបំពេញ mock (`importOriginal`) មិនមែនដោយបន្ធូរកន្លែងនេះទេ។
 * ម៉ាស៊ីនរវល់ ➜ ផ្ទុក App ទាំងមូលអាចលើស ១០ វិនាទី (លំនាំដើមរបស់ vitest) ➜ ៦០ វិនាទី។
 */
const missed = new Set<string>();
let connectError: unknown;

beforeAll(async () => {
    try {
        (await import('../../../../ZoeW/src/app/lifecycle/app-calls')).connectAppCalls();
    } catch (error) {
        connectError = error;
        const { registerAppCalls } = await import('../../../../ZoeW/src/core/app-calls');
        registerAppCalls(new Proxy({} as AppCalls, {
            get: (_table, name) => () => {
                missed.add(String(name));
                throw new Error('តេស្តនេះ mock មិនគ្រប់ ➜ ' + String(name) + ' មិនបានចុះឈ្មោះ');
            }
        }));
        return;
    }
    // ផ្ទាំងដែល App ផ្ទុកពេលក្រោយ ➜ តេស្តឃើញវាភ្លាម ដូចក្រោយ App ផ្ទុករួច (ផ្លូវផ្ទុកពិត ៖ `lazy-screens.test.tsx`)។ ឯកសារតេស្តដែល
    // mock ផ្នែកដែលផ្ទាំងទាំងនោះត្រូវការ ផ្ទុកវាមិនបាន ➜ App បង្ហាញសារផ្ទុកមិនបានពេលចុច ដូចឧបករណ៍ពិត
    await (await import('../../../../ZoeW/src/app/later-screens')).loadLaterScreens().catch(() => {});
}, 60_000);

afterAll(() => {
    if (missed.size) throw new Error('ការហៅទៅ App ដែលមិនបានចុះឈ្មោះ ៖ ' + [...missed].join(', '), { cause: connectError });
});
