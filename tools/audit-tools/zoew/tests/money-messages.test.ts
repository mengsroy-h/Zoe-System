/**
 * ⛔ កូដលុយរាយ `MoneyOutcome` ហើយ `features/money-messages.ts` ប្រែវាជាអក្សរ។ អក្សរខាងក្រោមចម្លងពីកូដ 2.50.328 (មុនបំបែក) ៖
 *    អ្នកប្រើត្រូវឃើញសារដដែល ម្តងគត់ ក្នុងប្រភេទ (✅ ⚠️ ⏳) ដដែល។
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const shown = vi.hoisted(() => ({ toast: [] as string[], again: [] as string[] }));
vi.mock('../../../../ZoeW/src/ui/toast', () => ({
    showToast: (text: string) => { shown.toast.push(text); },
    reannounceOrShowToast: (text: string) => { shown.again.push(text); }
}));
const recovery = vi.hoisted(() => ({ resumeInterruptedCleanups: vi.fn() }));
vi.mock('../../../../ZoeW/src/domain/cleanup-recovery', () => recovery);

import type { MoneyOutcome } from '../../../../ZoeW/src/core/money-outcome';
import { STORAGE_FULL_TEXT } from '../../../../ZoeW/src/core/storage';
import { SCAN_EVIDENCE_EXIT_HINT } from '../../../../ZoeW/src/services/scan-pending';
import { resumeCleanups } from '../../../../ZoeW/src/features/cleanup-resume';
import { CLOSE_REVERTED_TEXT, moneyOutcomeText, tellMoneyOutcome } from '../../../../ZoeW/src/features/money-messages';

const OLD: [MoneyOutcome, string][] = [
    [{ kind: 'daily-unsaved' }, '⚠️ បរាជ័យក្នុងការ Save Daily Revenue!'],
    [{ kind: 'monthly-unsaved' }, '⚠️ បរាជ័យក្នុងការ Save Monthly Revenue!'],
    [{ kind: 'collected-unsaved' }, '⚠️ បរាជ័យក្នុងការ Save ចំណូលប្រចាំថ្ងៃ!'],
    [{ kind: 'collected-unsynced' }, '⚠️ ស្ថានភាពបានរក្សាទុក ប៉ុន្តែចំណូលប្រចាំថ្ងៃមិនទាន់ Sync ពេញលេញទេ!'],
    [{ kind: 'collected-pending' }, '⏳ ស្ថានភាពបានរក្សាទុក — ចំណូលប្រចាំថ្ងៃនឹង Sync ដោយស្វ័យប្រវត្តិពេលបណ្តាញត្រឡប់មកវិញ។'],
    [{ kind: 'collected-synced-late' }, '✅ បណ្តាញត្រឡប់មកវិញ — ចំណូលប្រចាំថ្ងៃបាន Sync រួចរាល់!'],
    [{ kind: 'pickup-pending' }, '⚠️ ស្ថិតិយកកំពុងរង់ចាំផ្ទៀងផ្ទាត់ — សូមរង់ចាំ Sync។'],
    [{ kind: 'pickup-unrecorded' }, '⏳ ស្ថិតិយកមិនទាន់អាចរក្សាទុកការងាររង់ចាំបាន — សូមពិនិត្យ Sync និងទំហំផ្ទុក។'],
    [{ kind: 'pickup-clock-unsure' }, '⏳ ម៉ោង server មិនទាន់ត្រឹមត្រូវ — សូម Sync/Refresh រួចសាកម្ដងទៀត។'],
    [{ kind: 'pickup-mismatch' }, '⏳ ស្ថានភាព និងស្ថិតិយកមិនទាន់ត្រូវគ្នា — សូម Sync/Refresh រួចសាកម្ដងទៀត។'],
    [{ kind: 'pickup-unverified' }, '⏳ មិនអាចផ្ទៀងផ្ទាត់ស្ថិតិយកពី server បាន — សូមភ្ជាប់បណ្តាញ រួចសាកម្តងទៀត។'],
    [{ kind: 'cleanup-waiting' }, '⏳ ការសម្អាតកំពុងរង់ចាំការផ្ទៀងជំនាន់ធុងសំរាម។'],
    [{ kind: 'cleanup-money-pending' }, '⏳ ការសម្អាតបានរក្សាទុក — ស្ថិតិប្រាក់នឹង Sync ស្វ័យប្រវត្តិ។'],
    [{ kind: 'cleanup-unverified' }, '⚠️ កញ្ចប់ត្រូវបានស្តារចូលធុងសំរាមវិញ ប៉ុន្តែស្ថិតិប្រាក់មិនអាចផ្ទៀងផ្ទាត់បានទេ! សូមប្រាប់ Admin ពិនិត្យ។'],
    [{ kind: 'purge-waiting' }, '⏳ ធុងសំរាមចាស់ខ្លះមិនទាន់បានផ្ទៀងការលុប។ ទិន្នន័យនៅរង់ចាំ Sync។'],
    [{ kind: 'cleanup-at-risk', itemId: 'id_7' }, '⚠️ បញ្ហាធ្ងន់ធ្ងរ៖ ទិន្នន័យកញ្ចប់ id_7 អាចនឹងបាត់! សូមប្រាប់ Admin ត្រួតពិនិត្យភ្លាមៗ'],
    [{ kind: 'cleanup-resumed', count: 3 }, '✅ បញ្ចប់ការសម្អាតស្វ័យប្រវត្តិដែលត្រូវរំខានពីមុនវិញ 3 កញ្ចប់។'],
    [{ kind: 'price-resumed', code: 'BC1' }, '✅ បានបញ្ចប់ការកែតម្លៃដែលនៅរង់ចាំ (BC1)'],
    [{ kind: 'price-not-resumed', code: 'BC1' }, '⚠️ ការកែតម្លៃដែលនៅរង់ចាំ (BC1) មិនបានរក្សាទុក — តម្លៃកញ្ចប់ និងស្ថិតិប្រាក់នៅដដែល'],
    [{ kind: 'scan-refunding', code: 'BC1' }, '⏳ (BC1) មិនបានរក្សាទុក។ កំពុងផ្ទៀងការសងប្រាក់ និងដោះសោ Barcode — សូមកុំស្កេនម្ដងទៀត។'],
    [{ kind: 'scan-refunded', code: 'BC1' }, '⚠️ (BC1) មិនបានរក្សាទុក។ ស្ថិតិប្រាក់បានផ្ទៀង និងសោ Barcode បានដោះរួច — អាចស្កេនម្ដងទៀត។'],
    [{ kind: 'scan-cancelled', code: 'BC1' }, '⚠️ (BC1) មិនបានរក្សាទុក។ បានផ្ទៀងថាមិនបូកប្រាក់ និងចំនួនកញ្ចប់ — អាចពិនិត្យហើយសាកម្ដងទៀត។'],
    [{ kind: 'scan-proof-expired', code: 'BC1' }, '⚠️ (BC1) បានផ្ទៀងការរក្សាទុក និងប្រាក់រួច។ ភស្តុតាង ZTO ចាស់ហួសរយៈរក្សា — ត្រូវពិនិត្យស្ថានភាព ZTO ថ្មី។'],
    [{ kind: 'scans-await-collected', count: 4, codes: ['A', 'B', 'C'] }, '⏳ កញ្ចប់ 4 បានរក្សាទុក និងផ្ទៀងប្រាក់រួច ប៉ុន្តែចំណូលយករួចនៅរង់ចាំផ្ទៀង៖ A, B, C។ App ផ្ទៀងម្ដងទៀតពេលភ្ជាប់ Server — ' + SCAN_EVIDENCE_EXIT_HINT],
    [{ kind: 'scans-unconfirmed', count: 2, codes: ['A', 'B'] }, '⏳ ការស្កេន 2 មិនទាន់មានភស្តុតាងបញ្ចប់៖ A, B។ វាអាចកំពុងរក្សាទុកក្នុងផ្ទាំងផ្សេង។ កុំស្កេនម្ដងទៀត រហូតដល់ផ្ទៀងប្រាក់ និងបញ្ជីបាន។ ' + SCAN_EVIDENCE_EXIT_HINT],
    [{ kind: 'adjustment-refused', day: '2026-12-29', cod: -5, dod: 2.5, count: 0 }, '⚠️ ការកែប្រែស្ថិតិថ្ងៃ 2026-12-29 (COD -$5.00 · DOD +$2.50) មិនបានរក្សាទុកទេ — Server មិនទទួល (ឧ. ចំនួនដែលដកលើសចំនួនដែលមាន)។ សូមពិនិត្យស្ថិតិថ្ងៃនោះ ហើយកែម្ដងទៀតបើនៅត្រូវការ។'],
    [{ kind: 'adjustment-refused', day: '2026-12-29', cod: 0, dod: 0, count: -2 }, '⚠️ ការកែប្រែស្ថិតិថ្ងៃ 2026-12-29 (កញ្ចប់ -2) មិនបានរក្សាទុកទេ — Server មិនទទួល (ឧ. ចំនួនដែលដកលើសចំនួនដែលមាន)។ សូមពិនិត្យស្ថិតិថ្ងៃនោះ ហើយកែម្ដងទៀតបើនៅត្រូវការ។'],
    [{ kind: 'adjustment-refused', day: '2026-12-29', cod: 0, dod: 0, count: 0 }, '⚠️ ការកែប្រែស្ថិតិថ្ងៃ 2026-12-29 មិនបានរក្សាទុកទេ — Server មិនទទួល (ឧ. ចំនួនដែលដកលើសចំនួនដែលមាន)។ សូមពិនិត្យស្ថិតិថ្ងៃនោះ ហើយកែម្ដងទៀតបើនៅត្រូវការ។']
];

beforeEach(() => { shown.toast.length = 0; shown.again.length = 0; recovery.resumeInterruptedCleanups.mockReset(); });

describe('លទ្ធផលលុយ ➜ សារដដែល', () => {
    it.each(OLD)('%o', (outcome, text) => {
        expect(moneyOutcomeText(outcome)).toBe(text);
        tellMoneyOutcome(outcome);
        expect(shown).toEqual({ toast: [text], again: [] });
    });

    it('ទំហំផ្ទុកពេញ ➜ រំលឹកសារដែលកំពុងបង្ហាញ មិនបង្កើតសារស្ទួន', () => {
        tellMoneyOutcome({ kind: 'storage-full' });
        expect(shown).toEqual({ toast: [], again: ['⚠️ ' + STORAGE_FULL_TEXT] });
    });

    it('ការបិទដែល server បដិសេធ', () => {
        expect(CLOSE_REVERTED_TEXT).toBe('⚠️ បរាជ័យក្នុងការ Save ទៅ Firebase! ស្ថានភាពក្នុង App ត្រូវបានត្រឡប់ដើមវិញ។');
    });
});

describe('ការបញ្ចប់ «ដក/លុប» ដែលដាច់កណ្តាលទី ៖ domain ត្រឡប់ចំនួន · អ្នកហៅប្រាប់', () => {
    it.each([
        [{ restored: 0, unverified: 0 }, []],
        [undefined, []],
        [{ restored: 2, unverified: 0 }, ['✅ បញ្ចប់ការសម្អាតស្វ័យប្រវត្តិដែលត្រូវរំខានពីមុនវិញ 2 កញ្ចប់។']],
        [{ restored: 0, unverified: 1 }, ['⚠️ កញ្ចប់ត្រូវបានស្តារចូលធុងសំរាមវិញ ប៉ុន្តែស្ថិតិប្រាក់មិនអាចផ្ទៀងផ្ទាត់បានទេ! សូមប្រាប់ Admin ពិនិត្យ។']],
        [{ restored: 1, unverified: 2 }, ['✅ បញ្ចប់ការសម្អាតស្វ័យប្រវត្តិដែលត្រូវរំខានពីមុនវិញ 1 កញ្ចប់។', '⚠️ កញ្ចប់ត្រូវបានស្តារចូលធុងសំរាមវិញ ប៉ុន្តែស្ថិតិប្រាក់មិនអាចផ្ទៀងផ្ទាត់បានទេ! សូមប្រាប់ Admin ពិនិត្យ។']]
    ])('%o', async (done, texts) => {
        recovery.resumeInterruptedCleanups.mockResolvedValue(done);
        await resumeCleanups();
        expect(shown.toast).toEqual(texts);
    });

    it('ការបរាជ័យនៅតែទៅដល់អ្នកហៅ (មិនលេប)', async () => {
        recovery.resumeInterruptedCleanups.mockRejectedValue(new Error('NETWORK'));
        await expect(resumeCleanups()).rejects.toThrow('NETWORK');
        expect(shown.toast).toEqual([]);
    });
});
