/**
 * តារាងអតិថិជន (☰ ➜ «តារាងអតិថិជន») ៖ អ្វីដែលបុគ្គលិកឃើញក្នុងប្រអប់ និងអ្វីដែលប្រអប់ស្វែងរករកឃើញ។
 * ជួរដេក · COD · DOD · លេខទូរស័ព្ទ ត្រូវចេញដូចទិន្នន័យដើម ហើយបញ្ជីវែងត្រូវប្រាប់ចំនួនដែលមិនទាន់បង្ហាញ។
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { CustomerTableBody } from '../../../../ZoeW/src/app/components/customer/CustomerTableBody';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { lookupState } from '../../../../ZoeW/src/core/state';
import { filterCustomerDataTable } from '../../../../ZoeW/src/features/customer-table';

const SEARCH = 'customerDataTableSearchInput';
let input: HTMLInputElement;

function shown(query = '') {
    input.value = query;
    filterCustomerDataTable();
    const table = document.createElement('table');
    table.innerHTML = '<tbody>' + renderToStaticMarkup(createElement(CustomerTableBody)) + '</tbody>';
    return [...table.querySelectorAll('tr')].map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent));
}

beforeEach(() => {
    input = document.createElement('input');
    refTo(SEARCH)(input);
    lookupState.customerDataTableRows = [
        { barcode: 'KH0000000001', phone: '012345678', cod: 12.5, dod: 0 },
        { barcode: 'kh0000000002', phone: '098765432', cod: 0, dod: 3.456 },
        { barcode: 'KH0000000003', phone: null, cod: '7', dod: undefined }
    ] as any;
});
afterEach(() => { refTo(SEARCH)(null); lookupState.customerDataTableRows = null; lookupState.customerTableView = null; });

it('ជួរដេកនីមួយៗបង្ហាញ Barcode · DOD · COD (២ ខ្ទង់) · លេខទូរស័ព្ទ តាមលំដាប់ដើម', () => {
    expect(shown()).toEqual([
        ['KH0000000001', '0.00', '12.50', '012345678'],
        ['kh0000000002', '3.46', '0.00', '098765432'],
        ['KH0000000003', '0.00', '7.00', '']
    ]);
});

it.each([['KH0000000002', 1], ['  kh0000000001 ', 0], ['98765', 1], ['12.5', 0], ['3.456', 1]])('ស្វែងរក «%s» ➜ តែជួរដែលត្រូវ', (query, index) => {
    const all = shown();
    expect(shown(query)).toEqual([all[index]]);
});

// A920 · លេខទូរស័ព្ទក្នុងប្រអប់នេះ ប្រើច្បាប់ដូចប្រអប់ ៥ ផ្សេងទៀត (phone-search-boxes.test.ts) ហើយការស្វែងរកតាមតម្លៃនៅដដែល
it.each([
    ['Sheet បានបាត់លេខ 0 ខាងមុខ (ក្រឡាជាចំនួន)', 12345678, '012345678'],
    ['Sheet បានបាត់លេខ 0 ខាងមុខ · +855', 12345678, '+855 12 345 678'],
    ['Sheet រក្សា +855', '+855 12 345 678', '012345678'],
    ['មានដកឃ្លាទាំង ២ ខាង', '012 345 678', '012-345-678'],
    ['ចំណុច', '012345678', '012.345.678'],
    ['លេខខ្មែរ', '012345678', '០១២ ៣៤៥'],
    ['ក្រឡា Sheet ជាលេខខ្មែរ', '០១២៣៤៥៦៧៨', '012345']
])('%s ➜ រកឃើញលេខនោះ', (_case, phone, query) => {
    lookupState.customerDataTableRows = [{ barcode: 'KH1', phone, cod: 0, dod: 0 }, { barcode: 'KH2', phone: '098765432', cod: 0, dod: 0 }] as any;
    expect(shown(query).map((row) => row[0])).toEqual(['KH1']);
});

it.each([['12.5', ['KH1']], ['12.', ['KH1']], ['១២.៥', ['KH1']], ['kh១', ['KH1']], ['kh២', ['KH2']], ['គ្មាន', ['KH3']]])('ស្វែងរក «%s» ➜ មិនយកលេខទូរស័ព្ទដែលមានលេខដូចតម្លៃ', (query, codes) => {
    lookupState.customerDataTableRows = [{ barcode: 'KH1', phone: '098000000', cod: 12.5, dod: 0 }, { barcode: 'KH2', phone: '0881250000', cod: 0, dod: 0 }, { barcode: 'KH3', phone: 'គ្មានលេខ', cod: 0, dod: 0 }] as any;
    expect(shown(query).map((row) => row[0])).toEqual(codes);
});

it('គ្មានទិន្នន័យ ខុសពី រកមិនឃើញ', () => {
    expect(shown('ZZZ')).toEqual([['រកមិនឃើញ']]);
    lookupState.customerDataTableRows = null;
    expect(shown()).toEqual([['មិនទាន់មានទិន្នន័យ']]);
});

it('បញ្ជីលើស ៥០០ ជួរ ➜ បង្ហាញ ៥០០ ហើយប្រាប់ចំនួនដែលនៅសល់ · ស្វែងរកនៅតែរកឃើញជួរចុងក្រោយ', () => {
    lookupState.customerDataTableRows = Array.from({ length: 503 }, (_, i) => ({ barcode: 'KH' + (1000000000 + i), phone: '0' + (10000000 + i), cod: i, dod: 0 })) as any;
    const rows = shown();
    expect(rows).toHaveLength(501);
    expect(rows[499][0]).toBe('KH1000000499');
    expect(rows[500][0]).toMatch(/និងមាន 3 ជួរដេកទៀត/);
    expect(shown('KH1000000502')).toEqual([['KH1000000502', '0.00', '502.00', '010000502']]);
});
