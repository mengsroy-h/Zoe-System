// A828 · ប្រអប់ស្វែងរកលេខទូរស័ព្ទទាំង ៥ (ទំព័រដើម · លេខស្នើ · បានបញ្ចូលថ្ងៃនេះ · ទីតាំង · ធុងសំរាម) ប្រើច្បាប់តែមួយ។
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { collectPhoneSuggestions, searchByPhone } from '../../../../ZoeW/src/features/phone-suggest';
import { trashGroupMatchesQuery } from '../../../../ZoeW/src/features/trash';
import { renderEntryList, renderLockerList } from '../../../../ZoeW/src/ui/entry-list';

const FIELDS = ['searchPhoneInput', 'entryListSearchInput', 'lockerListSearchInput'] as const;
const NOW = Date.parse('2026-12-24T15:00:00+07:00');
const TAIL = '0978554321', OTHER = '022000002', TWO = '012345678/0961855777';
const khmer = (digits: string) => digits.replace(/[0-9]/g, (d) => String.fromCharCode(0x17E0 + Number(d)));
const type = (name: typeof FIELDS[number], text: string) => { (document.getElementById(name) as HTMLInputElement).value = text; };
const phones = (rows: any[] | undefined) => (rows || []).map((row: any) => row.phone).sort();
const BOXES: Record<string, (query: string) => string[]> = {
    'ទំព័រដើម': (query) => { type('searchPhoneInput', query); searchByPhone(); return phones(uiState.historyView); },
    'លេខស្នើ': (query) => phones(collectPhoneSuggestions(query)),
    'បានបញ្ចូលថ្ងៃនេះ': (query) => { type('entryListSearchInput', query); renderEntryList(); return phones(uiState.entryListView); },
    'ទីតាំង': (query) => { type('lockerListSearchInput', query); renderLockerList(); return phones(uiState.lockerListView?.rows); },
    'ធុងសំរាម': (query) => phones(dataState.scanHistory.filter((item) => trashGroupMatchesQuery({ phone: item.phone, codes: item.barcodes.map((b: any) => b.code) }, query.trim().toLowerCase())))
};

beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    Object.assign(firebaseState, { serverClockTrusted: true, serverTimeOffsetMs: 0 });
    Object.assign(uiState, { currentFilterMode: 'today', lockerFilterValue: '', entryListView: null, lockerListView: null });
    for (const name of FIELDS) { const field = document.createElement('input'); field.id = name; document.body.append(field); refTo(name)(field); }
    dataState.scanHistory = [TAIL, OTHER, TWO].map((phone, i) => ({ id: 'r' + i, phone, scanDate: '2026-12-24', time: '10:00:00', createdAt: NOW - i, cod: 0, dod: 0,
        barcodes: [{ code: 'ZTX' + i, cod: 0, dod: 0, locker: 'A-' + i }] })) as any;
});

afterEach(() => {
    for (const name of FIELDS) { refTo(name)(null); document.getElementById(name)?.remove(); }
    dataState.scanHistory = [];
    vi.useRealTimers();
});

describe.each(Object.entries(BOXES))('%s', (_name, search) => {
    it.each([
        ['កន្ទុយលេខចាប់ផ្តើមដោយ 855', '8554321', [TAIL]],
        ['កន្ទុយ ៤ ខ្ទង់', '8554', [TAIL]],
        ['កន្ទុយ ៣ ខ្ទង់ 855 ➜ តែលេខដែលមាន 855 មិនមែនទាំងអស់', '855', [TWO, TAIL]],
        ['+855 មានដកឃ្លា', '+855 22 000 002', [OTHER]],
        ['855 គ្មានសញ្ញា +', '85522000002', [OTHER]],
        ['+855 (0)', '+855 (0)22-000-002', [OTHER]],
        ['+855 កំពុងវាយ', '+855 2', [OTHER]],
        ['+855 មិនទាន់មានលេខបន្ទាប់ ➜ បញ្ជីនៅដដែល', '+855', [TAIL, OTHER, TWO]],
        ['+855 លេខទី ២ ក្នុងជួរតែមួយ', '+855 961 855 777', [TWO]],
        ['លេខខ្មែរ', khmer('022 000'), [OTHER]],
        ['លេខខ្មែរ +855', '+' + khmer('855 22'), [OTHER]],
        ['លេខពេញ', TAIL, [TAIL]],
        ['គ្មានលេខនេះ', '099999999', []],
        ['+855 គ្មានលេខនេះ', '+855 99 999 999', []]
    ])('%s ៖ «%s»', (_case, query, expected) => {
        expect(search(query)).toEqual([...expected].sort());
    });
});

it('អត្ថបទដែលមិនមែនលេខទូរស័ព្ទ ➜ រកតាម Barcode តែប៉ុណ្ណោះ (បញ្ជីថ្ងៃនេះ · ធុងសំរាម)', () => {
    expect(BOXES['បានបញ្ចូលថ្ងៃនេះ']('ztx1')).toEqual([OTHER]);
    expect(BOXES['ធុងសំរាម']('ztx1')).toEqual([OTHER]);
    expect(BOXES['បានបញ្ចូលថ្ងៃនេះ']('zz022')).toEqual([]);
    expect(BOXES['ធុងសំរាម']('zz022')).toEqual([]);
});
