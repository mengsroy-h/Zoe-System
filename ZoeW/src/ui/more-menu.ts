import type { MoreMenuItem } from './view-types';
import type { RefName } from '../app/refs';
import { commitNow } from '../app/flush';
import { elementSize, fieldValue, rectOfElement, setFieldValue } from '../app/refs';
import { dataState, uiState } from '../core/state';
import { getServerNow } from '../core/clock';
import { getZoneDateKey } from '../core/timezone';
import { openViewListModal } from '../features/barcode-ops';
import { requestPinBeforeClearHistory } from '../features/clear-history';
import { deleteSingleItem } from '../features/entry-ops';
import { requestEditExchangeRate, requestEditPhone } from '../features/protected-edits';
import { getCurrentFilterLabel, openExportDataModal } from '../features/export';
import { applyCurrentFilter, openMonthlyReportModal } from '../features/monthly-report';
import { requestPinBeforeConfig } from '../features/pin';
import { openManualAdjustModal } from '../features/stats-modals';
import { openRecentlyDeletedModal } from '../features/trash';
import { moneyEditBlockText } from '../features/data-source';
import { showToast } from './toast';
import { requestPinBeforeResetPickup } from '../features/pickup-reset-flow';

type MenuAnchor = Element | null | undefined;
type MenuEvent = { stopPropagation(): void } | null | undefined;
type AnchorRect = Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right'>;

const moreMenuOpening: { anchor: unknown; at: number; width: number; viewport: string } = { anchor: null, at: 0, width: 0, viewport: '' };

export function closeGlobalMoreMenu() {
    moreMenuOpening.anchor = null;
    uiState.moreMenuOpen = false;
}

export function moreMenuAnchor(): unknown {
    return moreMenuOpening.anchor;
}

export function moreMenuOpenedAt(): number {
    return moreMenuOpening.at;
}

export function moreMenuOpenedWidth(): number {
    return moreMenuOpening.width;
}

export function moreMenuViewportKey(): string {
    const view = window.visualViewport;
    return window.innerHeight + ':' + (view ? view.height : '') + ':' + uiState.dataPanelSearchFocus;
}

export function moreMenuOpenedViewport(): string {
    return moreMenuOpening.viewport;
}

export function moreMenuExport() { openExportDataModal(); closeGlobalMoreMenu(); }

export function moreMenuMonthlyReport() { openMonthlyReportModal(); closeGlobalMoreMenu(); }

export function moreMenuManualAdjust() {
    const blocked = moneyEditBlockText();
    if (blocked) showToast(blocked);
    else requestPinBeforeConfig(openManualAdjustModal, 'manualAdjust');
    closeGlobalMoreMenu();
}

export function moreMenuExchangeRate() { requestEditExchangeRate(); closeGlobalMoreMenu(); }

export function moreMenuRecentlyDeleted() { openRecentlyDeletedModal(); closeGlobalMoreMenu(); }

export function moreMenuResetPickup() { requestPinBeforeResetPickup(); closeGlobalMoreMenu(); }

export function moreMenuClearHistory() { requestPinBeforeClearHistory(); closeGlobalMoreMenu(); }

export function moreMenuViewList(id?: string) { openViewListModal(id); closeGlobalMoreMenu(); }

export function moreMenuEditPhone(id?: string) { requestEditPhone(id); closeGlobalMoreMenu(); }

export function moreMenuDelete(id?: string) { deleteSingleItem(id as string); closeGlobalMoreMenu(); }

export const MORE_MENU_FOLLOW_QUIET_MS = 1500;

export const MORE_MENU_FOLLOW_MAX_MS = 3000;

export function showGlobalMoreMenu(btn: MenuAnchor, event: MenuEvent, items: MoreMenuItem[]) {
    if (event) event.stopPropagation();
    const rect = rectOfElement(btn);
    if (!rect) return;
    moreMenuOpening.anchor = btn;
    moreMenuOpening.at = performance.now();
    moreMenuOpening.width = window.innerWidth;
    moreMenuOpening.viewport = moreMenuViewportKey();
    uiState.moreMenuItems = items;
    uiState.moreMenuOpen = true;
    uiState.touch();
    const size = positionMenuSafely('globalMoreMenu', rect);
    followMoreMenuAnchor(btn, rect, size);
}

export function moreMenuPlacement(rect: AnchorRect, size: { width: number; height: number }) {
    const menuHeight = size.height;
    const menuWidth = size.width;
    const windowHeight = window.innerHeight;
    const windowWidth = window.innerWidth;

    let topPos = rect.bottom + 4;
    if (topPos + menuHeight > windowHeight - 10) {
        topPos = rect.top - menuHeight - 4;
    }
    if (topPos < 10) topPos = 10;

    let leftPos = rect.right - menuWidth;
    if (leftPos < 10) leftPos = 10;
    if (leftPos + menuWidth > windowWidth - 10) {
        leftPos = windowWidth - menuWidth - 10;
    }
    if (leftPos < 10) leftPos = 10;
    return { top: topPos, left: leftPos };
}

export function positionMenuSafely(menuName: RefName, rect: AnchorRect) {
    uiState.moreMenuPosition = { top: 0, left: 0 };
    const size = elementSize(menuName);
    uiState.moreMenuPosition = moreMenuPlacement(rect, size);
    commitNow();
    return size;
}

function followMoreMenuAnchor(btn: MenuAnchor, rect: AnchorRect, size: { width: number; height: number }) {
    if (typeof requestAnimationFrame !== 'function') return;
    const openedAt = moreMenuOpening.at;
    let shown = rect;
    let movedAt = openedAt;
    const step = () => {
        if (!uiState.moreMenuOpen || moreMenuOpening.anchor !== btn
            || moreMenuOpening.at !== openedAt || !btn || !btn.isConnected) return;
        const now = performance.now();
        const next = rectOfElement(btn);
        if (next && next.width > 0 && (next.top !== shown.top || next.left !== shown.left
            || next.bottom !== shown.bottom || next.right !== shown.right)) {
            shown = next;
            movedAt = now;
            uiState.moreMenuPosition = moreMenuPlacement(next, size);
            commitNow();
        }
        if (now - movedAt > MORE_MENU_FOLLOW_QUIET_MS || now - openedAt > MORE_MENU_FOLLOW_MAX_MS) return;
        requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
}

export function toggleHeaderMoreDropdown(btn?: MenuAnchor, event?: MenuEvent) {
    showGlobalMoreMenu(btn, event, [
        { label: '📤 Export Data', action: 'moreMenuExport' },
        { label: '📈 របាយការណ៍អាជីវកម្មប្រចាំខែ', action: 'moreMenuMonthlyReport' },
        { label: '✏️ កែទឹកប្រាក់/កញ្ចប់', action: 'moreMenuManualAdjust' },
        { label: '💱 អត្រាប្រាក់ (' + dataState.exchangeRateRiel + '៛)', action: 'moreMenuExchangeRate' },
        { label: '🗑️ ធុងសំរាម', action: 'moreMenuRecentlyDeleted' },
        { label: '♻️ Reset ចំនួនយករួច (' + getCurrentFilterLabel() + ')', action: 'moreMenuResetPickup' },
        { label: '❌ លុបទាំងអស់', action: 'moreMenuClearHistory', cls: 'delete-opt' }
    ]);
}

export function toggleMoreDropdown(btn?: MenuAnchor, event?: MenuEvent, id?: string) {
    const item = dataState.scanHistory.find(i => i.id === id);
    const items: MoreMenuItem[] = [];
    if (item && item.barcodes && item.barcodes.length > 0) {
        items.push({ label: '💵 កែតម្លៃកញ្ចប់', action: 'moreMenuViewList', args: [id as string] });
    }
    items.push({ label: '✏️ កែលេខទូរស័ព្ទ', action: 'moreMenuEditPhone', args: [id as string] });
    items.push({ label: '🗑️ លុប', action: 'moreMenuDelete', args: [id as string], cls: 'delete-opt' });
    showGlobalMoreMenu(btn, event, items);
}

export function filterDataByDate(mode?: string) {
    uiState.currentFilterMode = mode as string;
    uiState.customFilterDate = '';
    setFieldValue('customDateInput', '');

    applyCurrentFilter();
}

export function filterDataByCustomDate() {
    const val = fieldValue('customDateInput');
    if (!val) return;

    uiState.currentFilterMode = 'custom';
    uiState.customFilterDate = val;

    applyCurrentFilter();
}

export function restoreDateFilter(mode: string, date: string) {
    if (uiState.currentFilterMode === mode && uiState.customFilterDate === date) return;
    uiState.currentFilterMode = mode;
    uiState.customFilterDate = date;

    applyCurrentFilter();
}

export function getFilteredDataByDate() {
    const now = getServerNow();
    const todayStr = getZoneDateKey(now, 0);
    const yesterdayStr = getZoneDateKey(now, -1);
    const dayBeforeStr = getZoneDateKey(now, -2);

    if (uiState.currentFilterMode === 'today') {
        return dataState.scanHistory.filter(item => item.scanDate === todayStr);
    } else if (uiState.currentFilterMode === 'yesterday') {
        return dataState.scanHistory.filter(item => item.scanDate === yesterdayStr);
    } else if (uiState.currentFilterMode === 'dayBefore') {
        return dataState.scanHistory.filter(item => item.scanDate === dayBeforeStr);
    } else if (uiState.currentFilterMode === 'custom') {
        return dataState.scanHistory.filter(item => item.scanDate === uiState.customFilterDate);
    } else {
        return dataState.scanHistory;
    }
}
