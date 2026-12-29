import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
/**
 * ⛔ ប្រភពកញ្ចប់ក្នុងប្រអប់បញ្ជី ZTO (សំណើម្ចាស់គម្រោង ៖ «ដឹងថាកញ្ចប់មកពីចិន វៀតណាម»)។
 * ZTO គ្មានវាលប្រទេស (`countryCode: null` គ្រប់ payload ពិត) ➜ Function ផ្ញើ `from` = `recSite` (ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ · Shopee SHPE · សាខាក្នុងស្រុក)
 * ➜ ជួរដេកបង្ហាញ «📍 …» លើបន្ទាត់ដាច់ ដូច ZTO សរសេរ (មិនទាយប្រទេស) · មិនរក្សាទុកក្នុងកញ្ចប់ (`addOrUpdateEntry` ទទួលវាលច្បាស់លាស់)។
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ztoListGroupModel } from '../../../../ZoeW/src/app/components/zto/model';
import { classifyZtoListRows, ztoListSkipText } from '../../../../ZoeW/src/features/zto-list-sync';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';

const today = () => getZoneDateKey(Date.now(), 0) + ' 08:00:00';
const daysAgo = (n: number) => getZoneDateKey(Date.now(), -n) + ' 08:00:00';

function rowOf(barcode: string, from: unknown) {
    return { barcode, phone: '081000001', cod: 1, dod: 0, at: today(), ztoClosed: null, skip: '', from };
}

describe('ប្រភពកញ្ចប់ ៖ Function `from` ➜ ជួរដេកប្រអប់បញ្ជី', () => {
    it('`from` ឆ្លងការចាត់ថ្នាក់ ➜ «🇨🇳 ចិន · …» លើបន្ទាត់ដាច់ក្នុងជួរដេក', () => {
        const out = classifyZtoListRows([rowOf('ZTF0000001', 'ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ'), rowOf('ZTF0000002', 'Shopee SHPE')], [], []);
        expect(out.fresh.map((r: any) => r.from)).toEqual(['ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ', 'Shopee SHPE']);
        const model = ztoListGroupModel('ថ្មី', out.fresh, 'zto-list-fresh');
        expect(model.rows[0].origin).toBe('🇨🇳 ចិន · ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ');
        expect(model.rows[1].origin).toBe('🇻🇳 វៀតណាម · Shopee SHPE');
        expect(model.rows[0].primary, 'ប្រភពនៅបន្ទាត់ដាច់ (មិនលាយជាមួយលេខទូរស័ព្ទ/លុយ)').not.toContain('📍');
    });

    it('ទិសផ្ទុយ ៖ គ្មាន/មិនមែនអត្ថបទ ➜ គ្មាន «📍» (Function ចាស់ · ZTO មិនផ្ញើ)', () => {
        const out = classifyZtoListRows([rowOf('ZTF0000003', undefined), rowOf('ZTF0000004', ''), rowOf('ZTF0000005', { x: 1 }),
            rowOf('ZTF0000006', 42)], [], []);
        expect(out.fresh.map((r: any) => r.from)).toEqual(['', '', '', '']);
        const model = ztoListGroupModel('ថ្មី', out.fresh, 'zto-list-fresh');
        expect(model.rows.every((r) => r.origin === '')).toBe(true);
    });

    it('⛔ ពិដាន ៦៤ តួ (Function ក្លែង/ចាស់មិនពង្រីកជួរដេក)', () => {
        const out = classifyZtoListRows([rowOf('ZTF0000007', 'ក'.repeat(300))], [], []);
        expect(out.fresh[0].from.length).toBe(64);
    });

    it('ជួរដេករំលង និងស្ទួន ក៏បង្ហាញប្រភពដែរ', () => {
        const old = { ...rowOf('ZTF0000008', 'Shopee SHPE'), skip: 'scan-type' };
        const out = classifyZtoListRows([old], [], []);
        const skipped = ztoListGroupModel('រំលង', out.skipped, 'zto-list-skip').rows[0];
        expect(skipped.origin).toBe('🇻🇳 វៀតណាម · Shopee SHPE');
        expect(skipped.notes.filter((n) => n.indexOf('📥 មកដល់ ៖ ') !== 0), 'មូលហេតុរំលងនៅបន្ទាត់ចំណាំដាច់ (ក្រៅពីបន្ទាត់ថ្ងៃមកដល់)')
            .toEqual([ztoListSkipText('scan-type')]);
    });
});

describe('A746 ៖ 📥 បញ្ចូលបញ្ជីរាប់ពេលទុកតាមប្រភព (ចិន ១០ ថ្ងៃ · វៀតណាម/មិនស្គាល់ ៧ ថ្ងៃ · ក្នុងស្រុកមិនកំណត់)', () => {
    const openRow = (barcode: string, from: unknown, n: number) => ({ ...rowOf(barcode, from), at: daysAgo(n), ztoClosed: false });
    it('ZTO មិនទាន់បិទ ៖ ចិនថ្ងៃទី ៩ ➜ បញ្ចូល · វៀតណាម/មិនស្គាល់ថ្ងៃទី ៩ ➜ រំលង · ចិនថ្ងៃទី ១១ ➜ រំលង · ក្នុងស្រុក ២០ ថ្ងៃ ➜ បញ្ចូល', () => {
        const out = classifyZtoListRows([
            openRow('ZTF0000101', 'ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ', 9),
            openRow('ZTF0000102', 'Shopee SHPE', 9),
            openRow('ZTF0000103', '', 9),
            openRow('ZTF0000104', 'ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ', 11),
            openRow('ZTF0000105', 'ZTO ភ្នំពេញ PP-01', 20)
        ], [], []);
        expect(out.fresh.map((r: any) => r.barcode).sort()).toEqual(['ZTF0000101', 'ZTF0000105']);
        expect(Object.fromEntries(out.skipped.map((r: any) => [r.barcode, r.skip]))).toEqual({
            ZTF0000102: 'too-old-open', ZTF0000103: 'too-old-open', ZTF0000104: 'too-old-open'
        });
    });
    it('ទិសផ្ទុយ ៖ ក្នុងស្រុកលើស ៣០ ថ្ងៃ ➜ នៅរំលង (ធុងសំរាមលុបរួច)', () => {
        const out = classifyZtoListRows([openRow('ZTF0000106', 'ZTO ភ្នំពេញ PP-01', 32)], [], []);
        expect(out.fresh).toEqual([]);
        expect(out.skipped.map((r: any) => r.skip)).toEqual(['too-old-purged']);
    });
});

beforeEach(() => {
    resetServerClock();
    acceptServerClockOffset(1, { epochMs: Date.now(), wallMs: Date.now(), monotonicMs: performance.now() } as any, false);
});
afterEach(() => resetServerClock());
