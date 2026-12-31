import { modalIsOpen } from '../core/modals';
import { dataState, ztoState } from '../core/state';
import { VIEW_NOT_MEASURABLE_NOTICE, VIEW_NOT_MEASURABLE_TEXT, ZTO_SYNC_VIEW_KEYS } from '../core/text';
import { viewState } from '../core/view-state';
import { anyDbListenerViewIsStale, emptyViewMessage } from '../services/listener-health';
import { closeModal, openModalHelper } from '../ui/modal';
import { ztoStatusPendingList, ztoStatusUnmeasuredCount } from './zto-status-queue';
import { ztoStatusFeatureConfig } from './zto-switches';
import type { ZtoRows } from './zto-status-queue';

export const ZTO_STATUS_BANNER_CODES = 3;

export function ztoStatusPendingCodes(dataToScan: ZtoRows = dataState.scanHistory, trashToScan: ZtoRows = dataState.deletedItems) {
    return ztoStatusPendingList(dataToScan, trashToScan).map((entry) => entry.code);
}

export function renderZtoSyncBanner(dataToScan = dataState.scanHistory, trashToScan = dataState.deletedItems) {
    const pending = ztoStatusPendingCodes(dataToScan, trashToScan);
    const codes = pending.length && ztoStatusFeatureConfig() ? pending : [];
    const waiting = codes.length ? ztoStatusUnmeasuredCount(dataToScan, trashToScan) : 0;
    const stale = anyDbListenerViewIsStale(ZTO_SYNC_VIEW_KEYS);
    const signature = codes.length + '|' + waiting + '|' + (stale ? '1' : '0') + '|'
        + codes.slice(0, ZTO_STATUS_BANNER_CODES).join(',');
    if (signature === ztoState.ztoStatusBannerSig) return;
    ztoState.ztoStatusBannerSig = signature;
    if (!codes.length) {
        ztoState.ztoBannerView = null;
        ztoState.touch();
        return;
    }
    const more = codes.length > ZTO_STATUS_BANNER_CODES
        ? ' · និង ' + (codes.length - ZTO_STATUS_BANNER_CODES) + ' ទៀត' : '';
    const waitingNote = waiting ? ' · កំពុងពិនិត្យបន្ត ' + waiting + ' ទៀត' : '';
    const staleNote = stale ? ' · ' + VIEW_NOT_MEASURABLE_TEXT : '';
    ztoState.ztoBannerView = {
        headline: codes.length + ' កញ្ចប់បិទក្នុង ZoeW តែ ZTO មិនទាន់បិទ',
        detail: codes.slice(0, ZTO_STATUS_BANNER_CODES).join(' · ') + more + waitingNote
            + staleNote + ' — ចុចដើម្បីពិនិត្យម្តងទៀត'
    };
    ztoState.touch();
}

export function ztoSyncModalIsOpen() {
    return modalIsOpen('ztoSyncModal');
}

export function renderZtoSyncModalList(dataToScan = dataState.scanHistory, trashToScan = dataState.deletedItems) {
    const entries = ztoStatusFeatureConfig()
        ? ztoStatusPendingList(dataToScan, trashToScan) : [];
    const waiting = ztoStatusUnmeasuredCount(dataToScan, trashToScan);
    const stale = anyDbListenerViewIsStale(ZTO_SYNC_VIEW_KEYS);
    const signature = waiting + '|' + (stale ? '1' : '0') + '|'
        + entries.map((entry) => entry.code + '~' + entry.phone + '~' + entry.locker).join(',');
    if (signature === ztoState.ztoStatusModalSig) return;
    ztoState.ztoStatusModalSig = signature;
    {
        const waitingNote = waiting ? ' កំពុងពិនិត្យបន្ត ' + waiting + ' ទៀត។' : '';
        viewState.ztoSyncModalNote = entries.length
            ? 'ស្កេនលេខខាងក្រោមចូល ZTO ដើម្បីបិទ។' + waitingNote
                + (stale ? ' ' + VIEW_NOT_MEASURABLE_NOTICE : '')
            : emptyViewMessage(ZTO_SYNC_VIEW_KEYS, 'កញ្ចប់ដែលពិនិត្យរួច ត្រូវគ្នានឹង ZTO ទាំងអស់។') + waitingNote;
    }
    ztoState.ztoSyncListView = entries.length
        ? { empty: null, entries: entries }
        : { empty: emptyViewMessage(ZTO_SYNC_VIEW_KEYS, '✅ គ្មានកញ្ចប់ណាដែល ZTO មិនទាន់បិទទេ'), entries: [] };
    ztoState.touch();
}

export function renderZtoSyncViews(dataToScan = dataState.scanHistory, trashToScan = dataState.deletedItems) {
    renderZtoSyncBanner(dataToScan, trashToScan);
    if (ztoSyncModalIsOpen()) renderZtoSyncModalList(dataToScan, trashToScan);
}

export function openZtoSyncModal(dataToScan = dataState.scanHistory, trashToScan = dataState.deletedItems) {
    if (!ztoStatusFeatureConfig()) return;
    ztoState.ztoStatusModalSig = '';
    renderZtoSyncModalList(dataToScan, trashToScan);
    openModalHelper('ztoSyncModal');
}

export function closeZtoSyncModal() {
    closeModal('ztoSyncModal');
}
