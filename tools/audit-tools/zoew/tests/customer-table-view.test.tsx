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
