/**
 * ⛔ នាឡិកាដែល App ទុកចោល ត្រូវបិទពេលឯកសារតេស្តចប់ (A1014) ៖ តេស្តហៅ `focusFieldSoon()` ពិត រួចរត់ការងារចុងឯកសារដែល `setup.ts` ចុះឈ្មោះ។
 */
import { promisify } from 'node:util';
import { TestRunner, describe, expect, it, vi } from 'vitest';
import { focusFieldSoon } from '../../../../ZoeW/src/app/refs';
import { trackTimers } from './helpers/leftover-timers';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const host = () => ({ setTimeout: globalThis.setTimeout, setInterval: globalThis.setInterval, clearTimeout: globalThis.clearTimeout });

describe('នាឡិកាដែលនៅសល់ពេលឯកសារតេស្តចប់', () => {
    it('⛔ `setup.ts` បិទនាឡិការបស់ App មុនទំព័របាត់', async ({ task }) => {
        const early = vi.fn(() => false), late = vi.fn(() => false);
        focusFieldSoon('modalPhoneInput', 1, early);
        await vi.waitFor(() => expect(early, 'នាឡិកាដែលដល់ម៉ោងមុនឯកសារចប់ នៅលោតធម្មតា').toHaveBeenCalledTimes(1));
        focusFieldSoon('modalPhoneInput', 30, late);
        for (const end of TestRunner.getSuiteHooks(task.file).afterAll) await (end as () => unknown)();
        await wait(90);
        expect(late, 'នាឡិកាលោតក្រោយឯកសារចប់').not.toHaveBeenCalled();
    });

    it('នាឡិកាលោតដោយ `this` និងតម្លៃដដែល · បិទដោយខ្លួនឯងបាន · `promisify` នៅដើរ', async () => {
        const page = host(), stop = trackTimers(page), seen: unknown[] = [];
        const first = page.setTimeout(function (this: unknown, ...given: unknown[]) { seen.push(this === first, ...given); }, 1, 'a', 2);
        const cleared = vi.fn();
        clearTimeout(page.setTimeout(cleared, 1));
        await expect(promisify(page.setTimeout)(5, 'ចប់')).resolves.toBe('ចប់');
        await vi.waitFor(() => expect(seen).toEqual([true, 'a', 2]));
        expect(cleared).not.toHaveBeenCalled();
        stop();
    });

    it('ការបិទ បិទទាំង `setTimeout` និង `setInterval` ដែលនៅសល់', async () => {
        const page = host(), stop = trackTimers(page), once = vi.fn(), again = vi.fn();
        page.setInterval(again, 2);
        await vi.waitFor(() => expect(again.mock.calls.length).toBeGreaterThan(1));
        page.setTimeout(once, 10);
        stop();
        again.mockClear();
        await wait(50);
        expect([once.mock.calls.length, again.mock.calls.length]).toEqual([0, 0]);
    });
});
