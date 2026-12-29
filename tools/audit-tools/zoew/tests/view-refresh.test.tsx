// ទិន្នន័យប្រែ ➜ បញ្ជីដែលបុគ្គលិកកំពុងមើលត្រូវប្រែតាម ៖ ខលវិញក្រោយ ៤ ម៉ោង · បញ្ជីថ្ងៃនេះ/ទូ តាមរបៀបស្កេន · ការស្នើច្រើនដងគូរតែម្តង
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageData } from '../../../../ZoeW/src/app/components/PageData';
import { PageEntry } from '../../../../ZoeW/src/app/components/PageEntry';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { applyCurrentFilter } from '../../../../ZoeW/src/features/monthly-report';
import { refreshEntryPagePanels, renderEntryList } from '../../../../ZoeW/src/ui/entry-list';
import { scheduleHistoryViewRefresh, sweepRecallHighlights } from '../../../../ZoeW/src/ui/history-refresh';
import { byId, mount, step, unmount } from './native/react-harness';
import { FOUR_HOURS_MS } from '../../../../ZoeW/src/domain/time-limits';

const at = (day: string, time: string) => Date.parse(day + 'T' + time + '+07:00');
const DAY = '2026-12-24';
const NOW = at(DAY, '15:00:00');
const parcel = (id: string, phone: string, extra: any = {}) => ({ id, phone, scanDate: DAY, time: '09:00:00 (' + DAY + ')', createdAt: at(DAY, '09:00:00'),
    count: 1, cod: 1, dod: 0, isClosed: false, barcodes: [{ code: 'A' + id, cod: 1, dod: 0, locker: 'A-' + id, isClosed: false }], ...extra });
const rows = (body: string) => [...byId(body).querySelectorAll('tr')].map((tr) => (tr.textContent || '').replace(/\s+/g, ' ').trim());
const recall = () => [...byId('historyTableBody').querySelectorAll('.call-btn-recall')].map((a) => a.getAttribute('href'));

beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    Object.assign(firebaseState, { serverClockTrusted: true, serverTimeOffsetMs: 0, isDatabaseInitialized: true });
    Object.assign(uiState, { currentFilterMode: 'today', customFilterDate: '', lockerFilterValue: '', lastRecallSignature: '', pendingHistoryViewRefresh: null, entryScanMode: 'parcel', currentAppPage: 'data' });
    dataState.scanHistory = [] as any;
    mount(<><PageData /><PageEntry /></>);
});

afterEach(() => {
    unmount();
    vi.clearAllTimers(); vi.useRealTimers();
    dataState.scanHistory = [] as any;
    Object.assign(uiState, { historyView: null, entryListView: null, lockerListView: null, lastRecallSignature: '', pendingHistoryViewRefresh: null, entryScanMode: 'parcel', currentAppPage: 'data', lockerBarcodeIndex: {} });
});

describe('ប៊ូតុងខលវិញ', () => {
    it('ខលអត់លើក ឬអត់ចូល គ្រប់ ៤ ម៉ោង ➜ ប៊ូតុងភ្លឹបភ្លែតដោយខ្លួនឯង · ខលម្តងទៀត ➜ ឈប់ · សញ្ញាផ្សេងមិនភ្លឹបភ្លែត', () => {
        const almost = NOW - FOUR_HOURS_MS + 60_000;
        step(() => {
            dataState.scanHistory = [
                parcel('1', '011000001', { isCalled: true, callMark: 'no-answer', callMarkTime: almost }),
                parcel('2', '022000002', { isCalled: true, callMark: 'no-connect', callMarkTime: almost }),
                parcel('3', '033000003', { isCalled: true, callMark: 'wrong-number', callMarkTime: 1 }),
                parcel('4', '044000004', { isCalled: true, callMark: 'no-answer' }),
                parcel('5', '055000005', { isCalled: true })
            ] as any;
            applyCurrentFilter();
        });
        expect([rows('historyTableBody').length, recall()]).toEqual([5, []]);
        step(() => { sweepRecallHighlights(); });
        expect(recall()).toEqual([]);
        vi.setSystemTime(NOW + 60_000);
        const drawn = uiState.historyRenderSeq;
        step(() => { sweepRecallHighlights(); });
        expect(recall().sort()).toEqual(['tel:011000001', 'tel:022000002']);
        expect(uiState.historyRenderSeq).toBe(drawn + 1);
        step(() => { sweepRecallHighlights(); });
        expect(uiState.historyRenderSeq, 'គ្មានអ្វីប្រែ ➜ មិនគូរតារាងឡើងវិញរាល់នាទី').toBe(drawn + 1);
        step(() => {
            (dataState.scanHistory[0] as any).callMarkTime = Date.now();
            sweepRecallHighlights();
        });
        expect(recall()).toEqual(['tel:022000002']);
    });

    it('គ្មានកញ្ចប់ ➜ មិនធ្វើអ្វី', () => {
        const drawn = uiState.historyRenderSeq;
        for (const value of [null, undefined, []]) { dataState.scanHistory = value as any; step(() => { sweepRecallHighlights(); }); }
        dataState.scanHistory = [] as any;
        expect(uiState.historyRenderSeq).toBe(drawn);
    });
});

describe('ការស្នើគូរតារាងប្រវត្តិ', () => {
    it('ស្នើច្រើនដងជាប់គ្នា ➜ គូរតែម្តង ដោយទិន្នន័យចុងក្រោយ · ស្នើក្រោយទៀត ➜ គូរម្តងទៀត', () => {
        const drawn = uiState.historyRenderSeq;
        step(() => {
            dataState.scanHistory = [parcel('1', '011000001')] as any;
            scheduleHistoryViewRefresh();
            scheduleHistoryViewRefresh();
            dataState.scanHistory = [parcel('1', '011000001'), parcel('2', '022000002')] as any;
            scheduleHistoryViewRefresh();
        });
        expect(uiState.historyRenderSeq, 'មិនគូរក្នុងពេលកំពុងប៉ះទិន្នន័យ').toBe(drawn);
        step(() => { vi.advanceTimersByTime(0); });
        expect(uiState.historyRenderSeq).toBe(drawn + 1);
        expect(rows('historyTableBody')).toHaveLength(2);
        expect(viewState.historyCountText).toBe('2');
        step(() => { dataState.scanHistory = [] as any; scheduleHistoryViewRefresh(); vi.advanceTimersByTime(0); });
        expect(uiState.historyRenderSeq).toBe(drawn + 2);
        expect(viewState.historyCountText).toBe('0');
    });
});

describe('បញ្ជីក្រោមប្រអប់ស្កេន', () => {
    const phones = (body: string) => rows(body).map((text) => (text.match(/0\d{8}/) || [''])[0]).filter(Boolean);
    const arrive = (...list: any[]) => step(() => { dataState.scanHistory = list as any; refreshEntryPagePanels(); });

    it('កញ្ចប់ពីឧបករណ៍ផ្សេងមកដល់ ➜ បញ្ជីនៃរបៀបដែលកំពុងបើកប្រែ (កញ្ចប់ថ្ងៃនេះ · ទូ)', () => {
        step(() => { uiState.currentAppPage = 'entry'; renderEntryList(); });
        expect(phones('entryListTableBody')).toEqual([]);
        arrive(parcel('1', '011000001'));
        expect(phones('entryListTableBody')).toEqual(['011000001']);
        expect(phones('lockerListTableBody'), 'បញ្ជីទូមិនទាន់បើក').toEqual([]);
        step(() => { uiState.entryScanMode = 'locker'; });
        arrive(parcel('1', '011000001'), parcel('2', '022000002'));
        expect(phones('lockerListTableBody').sort()).toEqual(['011000001', '022000002']);
        expect(Object.keys(uiState.lockerBarcodeIndex).sort(), 'សន្ទស្សន៍ទូដែលការស្កេនប្រើ ក៏ថ្មីដែរ').toEqual(['A1', 'A2']);
        expect(phones('entryListTableBody'), 'បញ្ជីថ្ងៃនេះមិនគូរក្នុងរបៀបទូ').toEqual(['011000001']);
    });

    it('កំពុងនៅទំព័រផ្សេង ➜ បញ្ជីស្កេនមិនគូរ (គ្មានការងារឥតប្រយោជន៍រាល់ snapshot)', () => {
        arrive(parcel('1', '011000001'));
        expect([phones('entryListTableBody'), phones('lockerListTableBody')]).toEqual([[], []]);
        expect(uiState.entryListView).toBeNull();
    });
});
