// A828 · ប្រអប់ស្វែងរកលេខទូរស័ព្ទទាំង ៦ (ទំព័រដើម · លេខស្នើ · បានបញ្ចូលថ្ងៃនេះ · ទីតាំង · ធុងសំរាម · តារាងអតិថិជន) ប្រើច្បាប់តែមួយ។
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { phoneSearchKeyDown, pickPhoneSuggestion } from '../../../../ZoeW/src/app/behaviors/phone-search';
import { dataState, firebaseState, lookupState, uiState } from '../../../../ZoeW/src/core/state';
import { filterCustomerDataTable } from '../../../../ZoeW/src/features/customer-table';
import { renderPhoneSuggestions, searchByPhone } from '../../../../ZoeW/src/features/phone-suggest';
import { renderRecentlyDeleted, trashGroupMatchesQuery } from '../../../../ZoeW/src/features/trash';
import { renderEntryList, renderLockerList } from '../../../../ZoeW/src/ui/entry-list';
import { collectPhoneSuggestions, phoneHasDigits, phoneQueryDigits } from '../../../../ZoeW/src/domain/phone-match';

const FIELDS = ['searchPhoneInput', 'entryListSearchInput', 'lockerListSearchInput', 'customerDataTableSearchInput'] as const;
const NOW = Date.parse('2026-12-24T15:00:00+07:00');
const TAIL = '0978554321', OTHER = '022000002', TWO = '012345678/0968550007';
const khmer = (digits: string) => digits.replace(/[0-9]/g, (d) => String.fromCharCode(0x17E0 + Number(d)));
const type = (name: typeof FIELDS[number], text: string) => { (document.getElementById(name) as HTMLInputElement).value = text; };
const phones = (rows: any[] | undefined) => (rows || []).map((row: any) => row.phone).sort();
const BOXES: Record<string, (query: string) => string[]> = {
    'ទំព័រដើម': (query) => { type('searchPhoneInput', query); searchByPhone(); return phones(uiState.historyView); },
    'លេខស្នើ': (query) => phones(collectPhoneSuggestions(query)),
    'បានបញ្ចូលថ្ងៃនេះ': (query) => { type('entryListSearchInput', query); renderEntryList(); return phones(uiState.entryListView); },
    'ទីតាំង': (query) => { type('lockerListSearchInput', query); renderLockerList(); return phones(uiState.lockerListView?.rows); },
    'ធុងសំរាម': (query) => phones(dataState.scanHistory.filter((item) => trashGroupMatchesQuery({ phone: item.phone, codes: item.barcodes.map((b: any) => b.code) } as any, query.trim().toLowerCase()))),
    'តារាងអតិថិជន': (query) => {
        lookupState.customerDataTableRows = dataState.scanHistory.map((item: any) => ({ barcode: item.barcodes[0].code, phone: item.phone, cod: 0, dod: 0 })) as any;
        type('customerDataTableSearchInput', query);
        filterCustomerDataTable();
        return phones(lookupState.customerTableView?.rows);
    }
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
    Object.assign(lookupState, { customerDataTableRows: null, customerTableView: null });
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
        ['+855 លេខទី ២ ក្នុងជួរតែមួយ', '+855 968 550 007', [TWO]],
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

describe('A1095 ៖ ជួរដែលមានលេខច្រើន ➜ លេខនីមួយៗវាស់ដាច់ពីគ្នា', () => {
    const PAIR = '012345678/098765432', COMMA = '011222333,077888999', SPACED = '010111222 089333444', ONE = '012-345 999';
    beforeEach(() => {
        dataState.scanHistory = [PAIR, COMMA, SPACED, ONE].map((phone, i) => ({ id: 'm' + i, phone, scanDate: '2026-12-24', time: '10:00:00', createdAt: NOW - i, cod: 0, dod: 0,
            barcodes: [{ code: 'ZTM' + i, cod: 0, dod: 0, locker: 'B-' + i }] })) as any;
    });

    describe.each(Object.entries(BOXES))('%s', (_name, search) => {
        it.each([
            ['ចុងលេខទី ១ តភ្ជាប់ដើមលេខទី ២', '7809', []],
            ['ចុងលេខទី ១ តភ្ជាប់ដើមលេខទី ២ (លេខខ្មែរ)', khmer('7809'), []],
            ['ឆ្លងសញ្ញាក្បៀស', '333077', []],
            ['ឆ្លងដកឃ្លារវាងលេខពេញ ២', '222089', []],
            ['កន្ទុយ ៤ ខ្ទង់នៃលេខទី ១', '5678', [PAIR]],
            ['កន្ទុយ ៣ ខ្ទង់នៃលេខទី ២', '432', [PAIR]],
            ['+855 លេខទី ២', '+855 98 765 432', [PAIR]],
            ['855 លេខទី ២ នៃជួរក្បៀស', '85577888999', [COMMA]],
            ['លេខទី ២ នៃជួរដកឃ្លា', '089333', [SPACED]],
            ['ដកឃ្លា និងសញ្ញាដក ក្នុងលេខតែមួយ នៅជាលេខតែមួយ', '345999', [ONE]]
        ])('%s ៖ «%s»', (_case, query, expected) => { expect(search(query)).toEqual(expected); });
    });

    it.each([['លេខទាំង ២ ដូចក្នុងជួរ', PAIR, [PAIR]], ['លេខទាំង ២ ប្តូរលំដាប់', '098765432/012345678', [PAIR]], ['+855 ទាំង ២', '+85512345678 / +85598765432', [PAIR]],
        ['លេខទី ១ ត្រូវ លេខទី ២ ខុស', '012345678/099999999', []]])('ប្រអប់ទំព័រដើម ៖ %s', (_case, query, expected) => { expect(BOXES['ទំព័រដើម'](query)).toEqual(expected); });

    it('ផ្លូវលឿន (ច្រានលេខដែលមិនអាចត្រូវចោលមុន) ឆ្លើយដូចការប្រៀបធៀបលេខម្តងមួយៗ', () => {
        const numbers = ['012345678', '098765432', '0967809123', '011222333', '7809', '855123456'], glue = ['/', ',', ' ', ' / ', ';', '-', '\n', ''];
        let seed = 7, found = 0;
        const next = (size: number) => ((seed = Math.imul(seed, 1103515245) + 12345 >>> 0) >>> 16) % size;
        for (let round = 0; round < 4000; round++) {
            const phone = numbers[next(6)] + glue[next(8)] + numbers[next(6)], at = next(12), from = next(2) ? phone : numbers[next(6)] + numbers[next(6)], wanted = phoneQueryDigits(next(4) ? from.replace(/[^0-9]/g, '').slice(at, at + 3 + next(6)) : from);
            const parts = phone.split(/[/,;|\n]+/).flatMap((part) => { const words = part.trim().split(/\s+/).map((word) => word.replace(/[^0-9]/g, '')); return words.length > 1 && words.every((word) => word.length >= 8) ? words : [words.join('')]; });
            const expected = wanted.some((query) => query.split('/').every((part) => parts.some((digits) => digits.includes(part))));
            expect(phoneHasDigits(phone, wanted), JSON.stringify([phone, wanted])).toBe(expected);
            if (expected) found++;
        }
        expect(found).toBeGreaterThan(500);
        expect(found).toBeLessThan(3500);
    });

    it('ជ្រើសលេខស្នើដែលមានលេខ ២ ➜ បញ្ជីនៅមានជួរនោះ · កន្ទុយនៃលេខណាមួយ ឡើងមុនលេខដែលត្រូវតែកណ្តាល', () => {
        dataState.scanHistory.push({ id: 'mid', phone: '015678000', createdAt: NOW + 9, barcodes: [{ code: 'ZTMID' }] } as any);
        const offered = collectPhoneSuggestions('5678');
        expect(offered.map((row) => row.phone)).toEqual([PAIR, '015678000']);
        renderPhoneSuggestions(offered);
        uiState.phoneSuggestOpen = true;
        pickPhoneSuggestion(0);
        expect(phones(uiState.historyView)).toEqual([PAIR]);
    });
});

describe('A945 ៖ Barcode វាយជាលេខខ្មែរ (keyboard ខ្មែរលើទូរស័ព្ទ ឬកុំព្យូទ័រ)', () => {
    const CODES = ['77161234567890', '77169999888877', 'SPXKH0277100555'];
    const trash = (query: string) => { uiState.deletedSearchQuery = query; renderRecentlyDeleted(); return phones(uiState.trashView?.rows?.map((row: any) => ({ phone: row.phone ?? row.group?.phone }))); };
    beforeEach(() => {
        dataState.scanHistory.forEach((item: any, i) => { item.barcodes[0].code = CODES[i]; });
        dataState.deletedItems = dataState.scanHistory.map((item: any, i) => ({ ...item, id: 'd' + i, trashReason: 'delete', isFromDeletion: true, deletedAt: NOW - i })) as any;
        uiState.trashReasonFilter = '';
    });
    afterEach(() => { dataState.deletedItems = []; uiState.deletedSearchQuery = ''; });

    it.each([['បានបញ្ចូលថ្ងៃនេះ', BOXES['បានបញ្ចូលថ្ងៃនេះ']], ['ធុងសំរាម', trash], ['តារាងអតិថិជន', BOXES['តារាងអតិថិជន']]] as Array<[string, (query: string) => string[]]>)('⛔ %s ៖ លេខពេញ · កន្ទុយ · អក្សរលាយលេខ ➜ រកឃើញដូចលេខឡាតាំង', (_name, search) => {
        const seen = (query: string) => [search(query), search(khmer(query))];
        expect(seen('77161234567890')).toEqual([[TAIL], [TAIL]]);
        expect(seen('99888877')).toEqual([[OTHER], [OTHER]]);
        expect(seen(' 7716')).toEqual([[OTHER, TAIL].sort(), [OTHER, TAIL].sort()]);
        expect(seen('spxkh02771')).toEqual([[TWO], [TWO]]);
        expect(seen('5550000')).toEqual([[], []]);
    });

    it('Barcode ចាស់ដែលរក្សាទុកជាលេខខ្មែរ ➜ នៅរកឃើញតាមលេខទាំង ២', () => {
        (dataState.scanHistory[0] as any).barcodes[0].code = khmer(CODES[0]);
        (dataState.deletedItems[0] as any).barcodes = [{ code: khmer(CODES[0]) }];
        for (const query of [CODES[0], khmer(CODES[0])]) expect([BOXES['បានបញ្ចូលថ្ងៃនេះ'](query), trash(query)]).toEqual([[TAIL], [TAIL]]);
    });
});

it.each(['+855 4321', '8554321', '4321'])('លេខស្នើ «%s» ៖ កន្ទុយត្រូវ ➜ មុន · ផ្តើមត្រូវ ➜ បន្ទាប់ · នៅកណ្តាល ➜ ក្រោយ ទោះកញ្ចប់ទាំងនោះថ្មីជាង', (query) => {
    const [tail, head, middle] = query === '4321' ? ['0978554321', '4321000111', '0104321055'] : query === '8554321' ? ['0978554321', '8554321001', '0185543219'] : ['0970004321', '0432100011', '0170432109'];
    dataState.scanHistory = [middle, head, tail].map((phone, i) => ({ id: 's' + i, phone, createdAt: NOW - i * 1000, barcodes: [{ code: 'ZTS' + i }] })) as any;
    expect(collectPhoneSuggestions(query).map((row: any) => row.phone)).toEqual([tail, head, middle]);
});

describe('ជ្រើសលេខស្នើក្រោមប្រអប់ស្វែងរក', () => {
    const press = (key: string) => { const prevented = vi.fn(); phoneSearchKeyDown({ key, preventDefault: prevented }); return prevented.mock.calls.length === 1; };
    const box = () => (document.getElementById('searchPhoneInput') as HTMLInputElement).value;
    const offer = (query: string) => { type('searchPhoneInput', query); uiState.historyView = null as any; renderPhoneSuggestions(collectPhoneSuggestions(query)); uiState.phoneSuggestOpen = true; };

    it('⬇️⬆️ រំកិលជាវង់ · Enter យកលេខដែលជ្រើស ➜ ប្រអប់ពេញលេខ បញ្ជីនៅតែលេខនោះ ហើយការស្នើបិទ', () => {
        offer('0');
        const offered = uiState.phoneSuggestItems.map((row: any) => row.phone);
        expect([...offered].sort()).toEqual([OTHER, TAIL, TWO].sort());
        const seen = ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp'].map((key) => [press(key), uiState.phoneSuggestActiveIndex]);
        expect(seen).toEqual([[true, 0], [true, 1], [true, 2], [true, 0], [true, 2], [true, 1]]);
        expect(press('Enter')).toBe(true);
        expect([box(), phones(uiState.historyView), uiState.phoneSuggestOpen, uiState.phoneSuggestItems]).toEqual([offered[1], [offered[1]], false, []]);
    });

    it('ចុចលើលេខស្នើ ➜ យកលេខនោះ · លេខរៀងក្រៅបញ្ជី ➜ មិនធ្វើអ្វី', () => {
        offer('0');
        const second = uiState.phoneSuggestItems[1].phone;
        pickPhoneSuggestion(9);
        expect([box(), uiState.phoneSuggestOpen]).toEqual(['0', true]);
        pickPhoneSuggestion(1);
        expect([box(), phones(uiState.historyView), uiState.phoneSuggestOpen]).toEqual([second, [second], false]);
    });

    it('Enter ដោយមិនជ្រើស ➜ ស្វែងរកតាមអ្វីដែលវាយ · Escape ➜ បិទការស្នើ មិនស្វែងរក', () => {
        offer('022');
        press('Escape');
        expect([uiState.phoneSuggestOpen, uiState.phoneSuggestItems, uiState.historyView]).toEqual([false, [], null]);
        offer('022');
        expect(press('Enter')).toBe(false);
        expect([box(), phones(uiState.historyView), uiState.phoneSuggestOpen]).toEqual(['022', [OTHER], false]);
        expect(press('ArrowDown'), 'គ្មានលេខស្នើ ➜ គ្រាប់ព្រួញដំណើរការធម្មតា').toBe(false);
    });
});
