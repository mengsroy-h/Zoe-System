import { lookupAction } from '../core/action-registry';
import { modalMeta } from '../core/modals';
import { dataState } from '../core/state';
import { safeFocusScanner } from '../core/timezone';
import { barcodeEntriesOf } from '../domain/barcode';
import { collectedMoneyText, collectedRielText } from '../features/export';
import { closeModal } from './modal';
import { showToast } from './toast';

export function dismissModal(modalId) {
    const meta = modalId ? modalMeta(modalId) : null;
    if (!meta || meta.noDismiss) return;
    const closer = meta.close ? lookupAction(meta.close) : null;
    if (closer) {
        closer();
    } else {
        closeModal(modalId);
    }
}

export function buildStatCardItem(label, key, cod, dod, count, collectedValue, measurable) {
    const totalD = Math.round((cod + dod) * 100) / 100;
    const collected = (collectedValue && typeof collectedValue === 'object')
        ? collectedValue : { cod: 0, dod: 0, total: 0 };
    const pending = Math.round(Math.max(0, totalD - collected.total) * 100) / 100;
    return {
        label: label,
        key: key,
        count: count,
        codText: collectedMoneyText(collected.cod, measurable),
        dodText: collectedMoneyText(collected.dod, measurable),
        collectedText: collectedMoneyText(collected.total, measurable),
        collectedRielText: collectedRielText(collected.total, measurable),
        totalText: totalD.toFixed(2),
        pendingText: collectedMoneyText(pending, measurable)
    };
}

export function buildCollectedCardItem(day, totals, closers?) {
    const sums = (totals && typeof totals === 'object')
        ? totals : { cod: 0, dod: 0, total: 0, count: 0 };
    const devices = (Array.isArray(closers) ? closers : []).filter((row) => row && row.count > 0).map((row) => ({
        key: row.closer || 'unknown',
        name: row.name,
        detail: row.detail,
        count: row.count,
        total: row.total.toFixed(2),
        riel: Math.round(row.total * dataState.exchangeRateRiel).toLocaleString(),
        share: sums.count > 0 ? Math.round(row.count * 100 / sums.count) + '%' : '0%',
        known: row.known === true,
        closer: row.editable === true ? row.closer : ''
    }));
    return {
        day: day,
        count: sums.count,
        cod: sums.cod.toFixed(2),
        dod: sums.dod.toFixed(2),
        total: sums.total.toFixed(2),
        riel: Math.round(sums.total * dataState.exchangeRateRiel).toLocaleString(),
        devices: devices
    };
}

export function rejectScanAndRefocus(message) {
    closeModal('phoneModal');
    showToast(message);
    if (navigator.vibrate) navigator.vibrate([100, 60, 100]);
    safeFocusScanner();
}

export function rawSnapshotToItemList(data, label?) {
    if (!data || typeof data !== 'object') return [];
    const isRecord = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const records = Array.isArray(data)
        ? data.filter(isRecord)
        : Object.keys(data).filter((key) => isRecord(data[key])).map((key) => { const v = data[key]; if (!v.id) v.id = key; return v; });
    const total = Array.isArray(data) ? data.filter((item) => item !== null && item !== undefined).length : Object.keys(data).length;
    if (records.length !== total && window.ZoeErrors) {
        ZoeErrors.capture(new Error('Skipped non-object records in snapshot'), { zone: 'data', context: 'rawSnapshotToItemList ' + (label || ''), skipped: total - records.length });
    }
    const list = records.filter((item) => barcodeEntriesOf(item.barcodes).some((entry) => entry.barcode && typeof entry.barcode === 'object'));
    if (list.length !== records.length && window.ZoeErrors) {
        ZoeErrors.capture(new Error('Skipped records without barcodes in snapshot'), { zone: 'data', context: 'rawSnapshotToItemList ' + (label || ''), skipped: records.length - list.length });
    }
    return list;
}

export function recalcItemMoneyFromBarcodes(target) {
    target.cod = Math.round(target.barcodes.reduce((sum, b) => sum + (parseFloat(b.cod) || 0), 0) * 100) / 100;
    target.dod = Math.round(target.barcodes.reduce((sum, b) => sum + (parseFloat(b.dod) || 0), 0) * 100) / 100;
    target.price = Math.round((target.cod + target.dod) * 100) / 100;
}
