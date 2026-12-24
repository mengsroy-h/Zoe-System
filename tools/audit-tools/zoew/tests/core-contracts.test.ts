/**
 * កិច្ចសន្យាតូចៗរបស់ស្នូល App ដែលគ្មានអ្នកយាម ៖ ការជាវ store ត្រូវផ្តាច់ពិត · ត្រាម៉ោងស្កេនចាស់ដាក់ថ្ងៃមុនម៉ោង
 */
import { describe, expect, it } from 'vitest';
import { createStore } from '../../../../ZoeW/src/core/store';
import { formatScanStamp } from '../../../../ZoeW/src/core/timezone';

describe('store', () => {
    it('អ្នកជាវដែលផ្តាច់ហើយ មិនត្រូវហៅទៀត · អ្នកជាវផ្សេងនៅទទួល · កែច្រើនក្នុងវេនមួយ ➜ ប្រាប់ម្តង', async () => {
        const store: any = createStore('contract-probe', { value: 0 });
        const seen: string[] = [];
        const stopA = store.subscribe(() => { seen.push('A' + store.value); });
        store.subscribe(() => { seen.push('B' + store.value); });
        store.value = 1; store.value = 2;
        await Promise.resolve(); await Promise.resolve();
        expect(seen).toEqual(['A2', 'B2']);
        stopA();
        store.value = 3;
        await Promise.resolve(); await Promise.resolve();
        expect(seen).toEqual(['A2', 'B2', 'B3']);
    });
});

describe('ត្រាម៉ោងស្កេន', () => {
    it('«ម៉ោង (ថ្ងៃ)» ➜ «ថ្ងៃ ម៉ោង» · អត្ថបទផ្សេងនៅដដែល · ទទេ ➜ ទទេ', () => {
        expect(formatScanStamp('08:05:09 (2026-10-09)')).toBe('2026-10-09 08:05:09');
        expect(formatScanStamp(' 8:05 (2026-10-09) ')).toBe('2026-10-09 8:05');
        expect(formatScanStamp('2026-10-09 08:05')).toBe('2026-10-09 08:05');
        expect([formatScanStamp(null), formatScanStamp(undefined), formatScanStamp('  ')]).toEqual(['', '', '']);
    });
});
