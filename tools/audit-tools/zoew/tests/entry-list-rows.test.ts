// បញ្ជី «បានបញ្ចូលថ្ងៃនេះ» · បញ្ជីទីតាំង · តម្រងថ្ងៃ ៖ លំដាប់ ចំនួន លេខ និងប្រាក់ដែលបុគ្គលិកឃើញ ត្រូវមកពីទិន្នន័យពិត។
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { getItemLatestLockerTs, renderEntryList, renderLockerList } from '../../../../ZoeW/src/ui/entry-list';
import { restoreDateFilter } from '../../../../ZoeW/src/features/more-menu';
import { getFilteredDataByDate } from '../../../../ZoeW/src/domain/date-filter';

const FIELDS = ['entryListSearchInput', 'lockerListSearchInput'] as const;
const at = (day: string, time: string) => Date.parse(day + 'T' + time + '+07:00');
const TODAY = '2026-12-24';
const row = (id: string, phone: string, day: string, time: string, barcodes: any[], extra = {}) => ({ id, phone, scanDate: day, time, createdAt: at(day, time),
    cod: barcodes.reduce((sum, b) => sum + (b?.cod || 0), 0), dod: barcodes.reduce((sum, b) => sum + (b?.dod || 0), 0), barcodes, ...extra });
const search = (name: typeof FIELDS[number], text: string) => { (document.getElementById(name) as HTMLInputElement).value = text; };
const entry = () => { renderEntryList(); return (uiState.entryListView || []).map((r: any) => [r.n, r.phone, r.codeText, r.total, r.time]); };
const locker = () => { renderLockerList(); return (uiState.lockerListView?.rows || []).map((r: any) => [r.n, r.phone, r.lockerText]); };

beforeEach(() => {
    vi.useFakeTimers({ now: at(TODAY, '15:00:00') });
    Object.assign(firebaseState, { serverClockTrusted: true, serverTimeOffsetMs: 0, isDatabaseInitialized: true });
    Object.assign(uiState, { currentFilterMode: 'today', customFilterDate: '', lockerFilterValue: '', entryListView: null, lockerListView: null });
    for (const name of FIELDS) { const field = document.createElement('input'); field.id = name; document.body.append(field); refTo(name)(field); }
});

afterEach(() => {
    for (const name of FIELDS) { refTo(name)(null); document.getElementById(name)?.remove(); }
    Object.assign(uiState, { currentFilterMode: 'today', customFilterDate: '', lockerFilterValue: '' });
    dataState.scanHistory = [];
    vi.useRealTimers();
});

it('បញ្ជីថ្ងៃនេះ ៖ ថ្មីមុន · ប្រាក់គិតដល់សេន · ចំនួនរាប់ Barcode · រកតាមលេខ (ខ្មែរ · +855) ឬ Barcode', () => {
    dataState.scanHistory = [
        row('a', '011000001', TODAY, '09:00:00', [{ code: 'AA1', cod: 0.1, dod: 0 }]),
        row('b', '022000002', TODAY, '14:00:00', [{ code: 'BB1', cod: 0.1, dod: 1 }, null, { code: 'BB2', cod: 0.2, dod: 0 }, { code: 'BB3', cod: 0, dod: 0 }]),
        row('c', '033000003', '2026-12-23', '10:00:00', [{ code: 'CC1', cod: 9, dod: 0 }]),
        null,
        row('d', '044000004', TODAY, '11:00:00', [])
    ] as any;
    expect(entry()).toEqual([[1, '022000002', 'BB1 +2', '1.30', '14:00:00'], [2, '044000004', '-', '0.00', '11:00:00'], [3, '011000001', 'AA1', '0.10', '09:00:00']]);
    expect(viewState.entryListCountText).toBe('5');
    expect(viewState.entryListEmpty).toBe(false);
    for (const text of ['bb3', '022000002']) {
        search('entryListSearchInput', text);
        expect(entry().map((r) => r[1]), text).toEqual(['022000002']);
    }
    search('entryListSearchInput', 'CC1');
    expect(entry()).toEqual([]);
    expect([viewState.entryListEmpty, viewState.entryListCountText]).toEqual([true, '0']);
});

it('បញ្ជីទីតាំង ៖ កញ្ចប់ដាក់ទីតាំងចុងក្រោយមុន (Barcode ណាមួយ · ជួរ · ពេលស្កេន · លេខសម្គាល់)', () => {
    const late = at(TODAY, '14:30:00');
    dataState.scanHistory = [
        row('byRow', '011000001', '2026-12-20', '08:00:00', [{ code: 'A1', locker: 'A-1' }], { lockerUpdatedAt: late - 60000 }),
        row('byCode', '022000002', '2026-12-19', '08:00:00', [{ code: 'B1', locker: 'A-10', lockerUpdatedAt: String(late) }, null, { code: 'B2', locker: 'A-2', lockerUpdatedAt: 5 }]),
        row('byScan', '033000003', TODAY, '14:00:00', [{ code: 'C1', locker: 'A-2' }, { code: 'C2', locker: 'A-2' }]),
        { ...row('x', '044000004', TODAY, '13:00:00', [{ code: 'D1', locker: 'A-1' }]), id: 'id_' + at(TODAY, '13:00:00') + '_1', createdAt: undefined },
        row('none', '055000005', TODAY, '14:59:00', [{ code: 'E1', locker: 'N/A' }]),
        null
    ] as any;
    expect(dataState.scanHistory.filter(Boolean).map((item) => getItemLatestLockerTs(item))).toEqual(
        [late - 60000, late, at(TODAY, '14:00:00'), at(TODAY, '13:00:00'), at(TODAY, '14:59:00')]);
    expect(getItemLatestLockerTs({ id: 'bad' })).toBe(0);
    expect(locker()).toEqual([[1, '022000002', 'A-10, A-2 (2 កន្លែង)'], [2, '011000001', 'A-1'], [3, '033000003', 'A-2'], [4, '044000004', 'A-1']]);
    expect(uiState.lockerFilterOptions).toEqual(['A-1', 'A-2', 'A-10']);
    uiState.lockerFilterValue = 'A-2';
    expect(locker().map((r) => r[1])).toEqual(['022000002', '033000003']);
    search('lockerListSearchInput', '33000');
    expect(locker().map((r) => r[1])).toEqual(['033000003']);
    uiState.lockerFilterValue = 'Z-9';
    search('lockerListSearchInput', '');
    expect(locker()).toHaveLength(4);
    expect(uiState.lockerFilterValue).toBe('');
});

it('តម្រងថ្ងៃ ៖ ថ្ងៃនេះ · ម្សិលមិញ · ម្សិលម្ងៃ · ថ្ងៃជ្រើស · ទាំងអស់ តាមថ្ងៃភ្នំពេញ', () => {
    vi.setSystemTime(Date.UTC(2026, 11, 23, 17, 30));
    dataState.scanHistory = ['2026-12-21', '2026-12-22', '2026-12-23', TODAY, '2026-12-25'].map((day) => row(day, '012', day, '10:00:00', [])) as any;
    const shown = (mode: string, day = '') => {
        Object.assign(uiState, { currentFilterMode: mode, customFilterDate: day });
        return getFilteredDataByDate().map((item: any) => item.id);
    };
    expect(shown('today')).toEqual([TODAY]);
    expect(shown('yesterday')).toEqual(['2026-12-23']);
    expect(shown('dayBefore')).toEqual(['2026-12-22']);
    expect(shown('custom', '2026-12-21')).toEqual(['2026-12-21']);
    expect(shown('custom', '2026-01-01')).toEqual([]);
    expect(shown('all')).toHaveLength(5);
});

it.each([['today', ''], ['custom', '2026-12-20']])('ដាក់តម្រងថ្ងៃដើមវិញ (%s %s) ➜ ទាំងប្រភេទ និងថ្ងៃ', (mode, date) => {
    for (const [nowMode, nowDate] of [['custom', '2026-12-01'], [mode, '2026-12-01'], ['yesterday', date]]) {
        Object.assign(uiState, { currentFilterMode: nowMode, customFilterDate: nowDate });
        restoreDateFilter(mode, date);
        expect([uiState.currentFilterMode, uiState.customFilterDate], nowMode + ' ' + nowDate).toEqual([mode, date]);
    }
});
