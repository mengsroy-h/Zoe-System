import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({ table: {} as Record<string, any> }));
vi.mock('../../../../ZoeW/src/core/action-registry', () => ({
    ACTION_REGISTRY: actions.table, ACTION_NAMES: [],
    lookupAction: (name: string) => actions.table[name] || null
}));

import { RecentlyDeletedModal } from '../../../../ZoeW/src/app/components/modals/RecentlyDeletedModal';
import { dataState, uiState } from '../../../../ZoeW/src/core/state';
import { expandedTrashGroups } from '../../../../ZoeW/src/features/locker';
import { buildTrashGroups, openRecentlyDeletedModal, renderRecentlyDeleted, toggleTrashGroup } from '../../../../ZoeW/src/features/trash';
import { mount, step, unmount } from './native/react-harness';

// Owner request: a «ត្រឡប់» trash row tells whether ZTO already holds the return scan (-710)
// of its parcels. The basis is the stored `ztoReturnedAt` stamp every device reads, never a
// guess from the trash reason: rows the 8-day rule removed without a ZTO return carry no note.
class FakeIo { observe() {} disconnect() {} }
const NOW = Date.UTC(2026, 11, 18, 8);
const SCANNED = 'ZTO ស្កេនត្រឡប់រួច';
const clone = <T,>(value: T): T => structuredClone(value);

function returned(id: string, mode: string, codes = 1, time = '08:00:00') {
    return { id, phone: '012345678', scanDate: '2026-12-10', time, createdAt: NOW - 8 * 86400000,
        deletedAt: NOW - 3600000, trashMode: mode, trashReason: 'returned', isFromDeletion: false, isClosed: false,
        count: codes, cod: 10 * codes, dod: 2 * codes, price: 12 * codes,
        barcodes: Array.from({ length: codes }, (_, i) => ({ code: `PARCEL_${id}_${i}`, createdAt: NOW - 8 * 86400000,
            cod: 10, dod: 2, isClosed: false, isDeducted: true, isFromDeletion: false })) } as any;
}
const stampReturn = (item: any, index = 0, at = NOW - 1800000) => { item.barcodes[index].ztoReturnedAt = at; return item; };
const rows = () => Array.from(document.querySelectorAll<HTMLTableRowElement>('#deletedTableBody .trash-group-row'));
const notes = (root: ParentNode) => Array.from(root.querySelectorAll('[data-zto-terminal]')).map(node => node.textContent);
const tag = (root: ParentNode) => root.querySelector('.trash-tag')?.textContent;
function show(items: any[]) {
    step(() => { dataState.deletedItems = clone(items); renderRecentlyDeleted(); });
}
function financialView() {
    return { summary: clone(uiState.trashSummary), groups: buildTrashGroups(dataState.deletedItems).map(group => ({
        key: group.key, reason: group.reason, codes: clone(group.codes), count: group.count, total: group.total
    })) };
}

actions.table.toggleTrashGroup = toggleTrashGroup;

beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', FakeIo);
    expandedTrashGroups.clear();
    dataState.exchangeRateRiel = 4000;
    dataState.deletedItems = [];
    uiState.deletedSearchQuery = ''; uiState.trashReasonFilter = '';
    mount(<RecentlyDeletedModal />);
    step(() => { openRecentlyDeletedModal(); });
});
afterEach(() => {
    unmount(); vi.unstubAllGlobals(); expandedTrashGroups.clear();
    dataState.deletedItems = []; uiState.trashView = null; uiState.trashSummary = null; uiState.trashReasonFilter = '';
});

it.each(['palm', 'cookie', 'local'] as const)('%s ៖ the 8-day rule removed it and ZTO holds no return scan ➜ «ត្រឡប់» without the note', mode => {
    show([returned('aged', mode)]);
    expect(rows()).toHaveLength(1);
    expect(tag(rows()[0])).toBe('ត្រឡប់');
    expect(notes(rows()[0])).toEqual([]);
});

it.each(['palm', 'cookie', 'local'] as const)('%s ៖ ZTO holds the return scan ➜ «ត្រឡប់» with «ZTO ស្កេនត្រឡប់រួច» on every device, money unchanged', mode => {
    const aged = returned('scan', mode);
    show([aged]);
    const before = financialView();
    const scanned = stampReturn(clone(aged));
    for (const replica of ['A', 'B', 'C']) {
        show([scanned]);
        expect(rows(), replica).toHaveLength(1);
        expect(tag(rows()[0]), replica).toBe('ត្រឡប់');
        expect(rows()[0].querySelectorAll('.trash-tag'), replica).toHaveLength(1);
        expect(notes(rows()[0]), replica).toEqual([SCANNED]);
        expect(rows()[0].querySelector('.trash-restore-btn')?.textContent, replica + ': the return scan locks the restore').toBe('🔒');
        expect(financialView(), replica + ': the note never moves money, counts or groups').toEqual(before);
        expect(dataState.deletedItems).toEqual([scanned]);
    }
});

it('only one of two barcodes holds the return scan ➜ the note counts them', () => {
    show([stampReturn(returned('pair', 'cookie', 2), 1)]);
    expect(tag(rows()[0])).toBe('ត្រឡប់');
    expect(notes(rows()[0])).toEqual([SCANNED + ' 1/2']);
});

it('a grouped row with one scanned and one aged item counts its barcodes; each item shows its own state', () => {
    const scanned = stampReturn(returned('scanned', 'palm'));
    const aged = returned('aged', 'palm');
    show([scanned, aged]);
    expect(rows()).toHaveLength(1);
    expect(notes(rows()[0])).toEqual([SCANNED + ' 1/2']);
    step(() => { toggleTrashGroup(buildTrashGroups(dataState.deletedItems)[0].key); });
    const subRows = Array.from(document.querySelectorAll<HTMLTableRowElement>('.trash-sub-row'));
    expect(subRows).toHaveLength(2);
    expect(notes(subRows.find(row => row.textContent?.includes(scanned.barcodes[0].code))!)).toEqual([SCANNED]);
    expect(notes(subRows.find(row => row.textContent?.includes(aged.barcodes[0].code))!)).toEqual([]);
});

it.each(['misplaced', 'sent', 'sent-later'] as const)('%s ៖ a send-out is no return scan ➜ its own label and no note', kind => {
    const item = returned(kind, 'cookie');
    if (kind === 'misplaced') { item.barcodes[0].ztoReturnedAt = NOW - 1800000; item.barcodes[0].ztoMisplacedAt = NOW - 1800000; }
    else if (kind === 'sent') item.barcodes[0].ztoSentOutAt = NOW - 1800000;
    else { item.barcodes[0].ztoReturnedAt = NOW - 2000000; item.barcodes[0].ztoSentOutAt = NOW - 1800000; }
    show([item]);
    expect(tag(rows()[0])).toBe(kind === 'misplaced' ? 'ខុសទីតាំង' : 'បញ្ជូនចេញ');
    expect(notes(rows()[0])).toEqual([]);
});

it.each(['palm', 'local'] as const)('%s ៖ a return scan older than the restore of the barcode belongs to an earlier cycle ➜ no note', mode => {
    const item = returned('cycle', mode);
    item.barcodes[0].restoredAt = NOW - 2 * 86400000;
    stampReturn(item, 0, NOW - 3 * 86400000);
    show([item]);
    expect(tag(rows()[0])).toBe('ត្រឡប់');
    expect(notes(rows()[0])).toEqual([]);
});

it('local ៖ a Sign stored beside the return scan outranks it ➜ no return note (Sign wins, as on ZTO devices)', () => {
    const item = stampReturn(returned('signed', 'local'), 0, NOW - 2000000);
    item.barcodes[0].ztoSignedAt = NOW - 1800000;
    show([item]);
    expect(notes(rows()[0])).toEqual([]);
    expect(rows()[0].querySelector('.trash-restore-btn')?.textContent).toBe('🔒');
});

it.each(['delete', 'remove'] as const)('local %s ៖ only «ត្រឡប់» rows of a device without ZTO take the stored note', reason => {
    const item = stampReturn(returned('other', 'local'));
    item.trashReason = reason;
    item.isFromDeletion = reason === 'delete';
    show([item]);
    expect(tag(rows()[0])).toBe(reason === 'delete' ? 'លុប' : 'ដក');
    expect(notes(rows()[0])).toEqual([]);
});
